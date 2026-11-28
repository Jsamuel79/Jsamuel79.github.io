// Animaux des prairies : vaches et chevaux (squelettes CC0 animés, peau lisse de outils/faune-blender.py), cerfs, renards et lapins (outils/petits-blender.py), oiseaux.
// Ils broutent, marchent, s'arrêtent et s'écartent de la voiture (voir animals-brain.js). Renversés, ils éclatent façon dessin
// animé (ctx.pop, pop.js) et reviennent 20 à 38 s plus tard dans leur coin, loin de la voiture (pop-logic.js).
import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { createAnimal, stepAnimal, gapTo, makeRoom, scare } from './animals-brain.js';
import { RETRY, PATIENCE, fastEnough, over, respawnDelay, respawnSpot } from './pop-logic.js';
import { COATS, coatIndex, sizeFor, useFar } from './animals-coats.js';
import { SMALL_SPECIES, prepareSmall, disposeSmall, makeSmallAnimal } from './animals-models.js';
import { makeBirds } from './animals-birds.js';
import { rng } from './desert-layout.js';

// [espèce, x, z, nombre] : les premiers troupeaux sont dans la vue de départ (voiture en 0,0, cap vers +x -z).
const HERDS = [
  ['cow', 36, -6, 4], ['horse', 12, -34, 3], ['rabbit', 20, 10, 4], ['deer', -44, 42, 4], ['fox', -28, -62, 1],
  ['cow', -24, 74, 3], ['deer', 40, 48, 3], ['fox', 62, 22, 1], ['rabbit', -30, 8, 3], ['horse', -62, -88, 2],
];
const FLOCKS = [{ x: 25, z: -20, height: 30, radius: 26, speed: 7, count: 7 }, { x: -60, z: 60, height: 36, radius: 34, speed: 8, count: 6 }];
// graze : rotations (rad, autour de X) des os à ajouter pour que le mufle atteigne l'herbe
const GLB = {
  cow: { file: 'vache', walkAt: 1.0, runAt: 5.5, graze: { Shoulders: -0.35, Neck: -1.2, Head: 0.8 } },
  horse: { file: 'cheval', walkAt: 1.5, runAt: 9, graze: { Shoulders: -0.75, Neck: -1.05, Head: 0.9 } },
};
const VOICE = { cow: 0.82, horse: 1.0, deer: 1.25, fox: 1.5, rabbit: 0 };

// blocked(x, z, r) : obstacles mobiles des autres modules (objets à bousculer)
export function makeWorld(terrain, colliders, blocked = () => false) {
  const bio = {};
  let px = 0, pz = 0, pr = 0, hit = false;
  const test = (c) => { const dx = px - c.x, dz = pz - c.z, m = c.r + pr; if (dx * dx + dz * dz < m * m) hit = true; };
  return {
    free(x, z, radius) {
      if (x * x + z * z > (terrain.R_OPEN + 6) ** 2) return false;
      terrain.biome(x, z, bio);
      if (bio.lake > 0.08 || bio.desert > 0.3) return false;
      px = x; pz = z; pr = radius; hit = false;
      colliders.query(x, z, test);
      return !hit && !blocked(x, z, radius);
    },
  };
}

// Une matière par robe, partagée entre les animaux. La première est celle du GLB.
async function makeCoats(ctx, kind, gltf) {
  let base = null;
  gltf.scene.traverse((o) => { if (o.isMesh) base ??= o.material; });
  base.shadowSide = THREE.BackSide; // peau double face (crin) : seules les faces arrière portent l'ombre, sans moirage
  return Promise.all(COATS[kind].map(async (coat, i) => {
    if (i === 0) return base;
    const material = base.clone();
    if (coat.tint) material.color.setRGB(...coat.tint);
    if (coat.map) {
      try {
        const map = await new THREE.TextureLoader().loadAsync(ctx.asset(coat.map));
        map.flipY = false; map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = base.map.anisotropy;
        map.wrapS = base.map.wrapS; map.wrapT = base.map.wrapT;
        material.map = map;
      } catch (e) { console.warn('animal coat', coat.map, e); }
    }
    return material;
  }));
}

function glbActor(kind, gltf, material, size) {
  const def = GLB[kind], scene = clone(gltf.scene), root = new THREE.Group();
  root.add(scene); root.scale.setScalar(size);
  const meshes = [];
  scene.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; o.receiveShadow = true; o.material = material; meshes.push(o); } });
  // deux niveaux de détail sur le même squelette : « robe » de près, « robe_loin » au-delà
  const near = scene.getObjectByName('robe'), far = scene.getObjectByName('robe_loin');
  let isFar = false;
  if (far) far.visible = false;
  function detail(distance) {
    if (!near || !far) return;
    isFar = useFar(distance, isFar);
    near.visible = !isFar; far.visible = isFar;
  }
  const mixer = new THREE.AnimationMixer(scene);
  const action = (name) => { const a = mixer.clipAction(THREE.AnimationClip.findByName(gltf.animations, name) ?? gltf.animations[0]); a.play(); a.time = Math.random() * a.getClip().duration; return a; };
  const idle = action('Idle'), walk = action('Walk'), run = action('Run');
  // le broutage s'ajoute par-dessus l'animation : on garde la pose du squelette pour ne pas cumuler d'une image à l'autre
  const bones = Object.entries(def.graze).map(([name, angle]) => ({ bone: scene.getObjectByName(name), angle })).filter((x) => x.bone);
  for (const x of bones) x.keep = x.bone.quaternion.clone();
  const turn = new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0);
  let wm = 0, wr = 0;
  function pose(dt, speed, runSpeed, graze) {
    const k = Math.min(1, dt * 7);
    wm += (Math.min(1, speed / (def.walkAt * 0.6)) - wm) * k;
    wr += (Math.min(1, Math.max(0, (speed - def.walkAt * 1.3) / (def.walkAt * 1.5))) - wr) * k;
    idle.setEffectiveWeight(1 - wm); walk.setEffectiveWeight(wm * (1 - wr)); run.setEffectiveWeight(wm * wr);
    walk.setEffectiveTimeScale(Math.min(2.2, Math.max(0.5, speed / def.walkAt)));
    run.setEffectiveTimeScale(Math.min(1.8, Math.max(0.6, speed / def.runAt)));
    for (let i = 0; i < bones.length; i++) bones[i].bone.quaternion.copy(bones[i].keep);
    mixer.update(dt);
    for (let i = 0; i < bones.length; i++) {
      const x = bones[i];
      x.keep.copy(x.bone.quaternion); x.bone.quaternion.multiply(turn.setFromAxisAngle(X, x.angle * graze));
    }
  }
  return { root, meshes, pose, mixer, detail };
}

function smallActor(kind, prepared, seed, size) {
  const c = makeSmallAnimal(kind, prepared, seed), root = new THREE.Group();
  root.add(c.root); root.scale.setScalar(size);
  let isFar = false;
  const detail = (distance) => { isFar = useFar(distance, isFar, SMALL_SPECIES[kind].far); c.detail(isFar); };
  return { root, meshes: [c.root], pose: c.pose, detail };
}

// L'animal disparaît : plus d'image, d'ombre, de son ni de contact jusqu'à son retour.
export function vanish(o, rand) { o.gone = respawnDelay(rand); o.tries = 0; o.holder.visible = false; }

// Compte à rebours d'un animal disparu ; vrai quand il vient de revenir. ok / seen : voir respawnSpot.
export function comeBack(o, dt, car, ok, seen, rand) {
  if ((o.gone -= dt) > 0) return false;
  const a = o.a, spot = comeBack.spot;
  if (!respawnSpot(a.homeX, a.homeZ, car, ok, seen, rand, o.tries < PATIENCE, spot)) { o.gone = RETRY; o.tries++; return false; }
  a.x = spot.x; a.z = spot.z; a.yaw = rand() * Math.PI * 2; a.speed = 0; a.state = 'graze'; a.timer = 2 + rand() * 5; a.fleeT = 0; a.horn = a.startled = false;
  o.gone = 0; o.idleDt = 0; o.poseDt = 1; o.graze = 1; o.pitch = 0;
  return true;
}
comeBack.spot = { x: 0, z: 0 };

let state = null;

export default {
  name: 'animals',
  async init(ctx) {
    const { scene, terrain } = ctx;
    const world = makeWorld(terrain, ctx.colliders, (x, z, r) => ctx.propBlocks?.(x, z, r) ?? false), rand = rng(2027);
    const group = new THREE.Group(); group.name = 'animals';
    const gltfs = {}, coats = {}, rank = {};
    await Promise.all(Object.entries(GLB).map(async ([kind, def]) => {
      gltfs[kind] = await ctx.loadGLTF(`models/${def.file}.glb`).catch((e) => { console.warn('animal model', def.file, e); return null; });
      if (gltfs[kind]) coats[kind] = await makeCoats(ctx, kind, gltfs[kind]);
    }));
    const small = {};
    await Promise.all(Object.entries(SMALL_SPECIES).map(async ([kind, def]) => {
      try { small[kind] = prepareSmall(kind, await ctx.loadGLTF(`models/${def.file}.glb`)); } catch (e) { console.warn('animal model', def.file, e); }
    }));

    const list = [], g = { x: 0, z: 0 };
    for (const [kind, hx, hz, count] of HERDS) {
      for (let n = 0; n < count; n++) {
        let x = 0, z = 0, found = false;
        for (let t = 0; t < 80 && !found; t++) {
          const spread = 5 + t * 0.35;
          x = hx + (rand() - 0.5) * 2 * spread; z = hz + (rand() - 0.5) * 2 * spread;
          terrain.gradient(x, z, g);
          found = world.free(x, z, 1.4) && Math.hypot(g.x, g.z) < 0.4 && Math.hypot(x, z) > 11 && !list.some((o) => Math.hypot(o.a.x - x, o.a.z - z) < 2.6);
        }
        if (!found) continue;
        let actor;
        if (GLB[kind]) {
          if (!gltfs[kind]) continue;
          const k = rank[kind] = (rank[kind] ?? -1) + 1;
          actor = glbActor(kind, gltfs[kind], coats[kind][coatIndex(kind, k)], sizeFor(k));
        }
        else { if (!small[kind]) continue; actor = smallActor(kind, small[kind], list.length * 1.7, sizeFor(n)); }
        const holder = new THREE.Group(); holder.rotation.order = 'YXZ'; holder.add(actor.root); holder.name = kind;
        group.add(holder);
        const a = createAnimal(kind, x, z, rand);
        // n°2 et suivants de chaque troupeau : un sur deux disparaît en qualité basse
        list.push({ a, actor, holder, extra: n % 2 === 1, idleDt: 0, poseDt: 0, graze: a.state === 'graze' ? 1 : 0, pitch: 0, on: true, gone: 0, tries: 0 });
      }
    }
    const birds = makeBirds(FLOCKS, terrain.height);
    scene.add(group, birds.mesh);
    state = { group, list, birds, world, gltfs, coats, small, frustum: new THREE.Frustum(), proj: new THREE.Matrix4(), sphere: new THREE.Sphere(new THREE.Vector3(), 2.2), right: new THREE.Vector3(), soundT: 0, callT: 6, birdT: 3, quiet: 0 };
    const st = state;
    const slope = { x: 0, z: 0 };
    st.ok = (x, z) => {
      terrain.gradient(x, z, slope);
      return world.free(x, z, 1.4) && Math.hypot(slope.x, slope.z) < 0.4 && !list.some((o) => !o.gone && Math.hypot(o.a.x - x, o.a.z - z) < 2.6);
    };
    st.seen = (x, z) => {
      if (Math.hypot(x - ctx.camera.position.x, z - ctx.camera.position.z) > 150) return false;
      st.sphere.center.set(x, terrain.height(x, z) + 0.8, z);
      return st.frustum.intersectsSphere(st.sphere);
    };
    ctx.on('horn', ({ x, z }) => { // klaxon : ils s'écartent, et le plus proche se fait entendre
      if (state !== st) return;
      let nearest = null, best = 40;
      for (const o of st.list) {
        if (!o.on || o.gone || !scare(o.a, x, z, Math.random)) continue;
        const d = Math.hypot(o.a.x - x, o.a.z - z);
        if (d < best && VOICE[o.a.species]) { best = d; nearest = o.a; }
      }
      if (nearest) call(ctx, st, nearest, 0.9);
    });
  },

  update(dt, ctx) {
    const st = state; if (!st) return;
    const { car, camera, terrain, env, sky } = ctx, t = env.time, day = sky?.daylight ?? 1;
    camera.updateMatrixWorld();
    st.frustum.setFromProjectionMatrix(st.proj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const e = camera.matrixWorld.elements; st.right.set(e[0], e[1], e[2]);
    st.quiet -= dt;

    // 1) comportement (ralenti pour les animaux loin de tout)
    const list = st.list;
    for (let i = 0; i < list.length; i++) {
      const o = list[i], a = o.a;
      o.on = !(o.extra && ctx.tierIndex === 2);
      if (!o.on) o.holder.visible = false;
      if (o.gone) { comeBack(o, dt, car, st.ok, st.seen, Math.random); continue; }
      if (!o.on) continue;
      const far = Math.abs(a.x - car.x) + Math.abs(a.z - car.z) > 140 && Math.abs(a.x - camera.position.x) + Math.abs(a.z - camera.position.z) > 160;
      o.idleDt += dt;
      if (far && o.idleDt < 0.25) continue;
      stepAnimal(a, Math.min(o.idleDt, 0.3), car, st.world, Math.random);
      o.idleDt = 0;
      if (a.startled && VOICE[a.species] && st.quiet <= 0) { st.quiet = 1.4; call(ctx, st, a, 0.9); }
    }
    // 2) ils ne se montent pas dessus
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      if (list[i].gone || list[j].gone) continue;
      const a = list[i].a, b = list[j].a, dx = b.x - a.x, dz = b.z - a.z, min = a.spec.radius + b.spec.radius + (a.spec.half + b.spec.half) * 0.55;
      if (dx > min || dx < -min || dz > min || dz < -min) continue;
      const d = Math.hypot(dx, dz);
      if (d < min && d > 1e-4) { const k = ((min - d) / d) * 0.5 * Math.min(1, dt * 6); a.x -= dx * k; a.z -= dz * k; b.x += dx * k; b.z += dz * k; }
    }
    // 3) contact avec la voiture (toujours en dernier) : assez vite, il éclate ; sinon il est poussé de côté
    for (let i = 0; i < list.length; i++) {
      const o = list[i], a = o.a;
      if (!o.on || o.gone || Math.abs(a.x - car.x) > 8 || Math.abs(a.z - car.z) > 8) continue;
      const ground = terrain.height(a.x, a.z);
      if (over(car, ground)) continue;
      if (ctx.pop && fastEnough(car)) {
        if (gapTo(a, car) >= 0) continue;
        ctx.pop(a.species, a.x, ground + a.spec.radius, a.z);
        vanish(o, Math.random);
      } else makeRoom(a, car);
    }
    // 4) affichage et animation, seulement dans le champ
    for (let i = 0; i < list.length; i++) {
      const o = list[i], a = o.a;
      if (!o.on || o.gone) continue;
      o.poseDt += dt;
      o.graze += ((a.state === 'graze' && a.speed < 0.05 ? 1 : 0) - o.graze) * Math.min(1, dt * (a.state === 'flee' ? 9 : 1.8));
      const dCam = Math.hypot(a.x - camera.position.x, a.z - camera.position.z), dCar = Math.hypot(a.x - car.x, a.z - car.z);
      const cast = dCar < 50 && ctx.tierIndex < 2;
      if (dCam > 190) { o.holder.visible = false; continue; }
      const y = terrain.height(a.x, a.z);
      st.sphere.center.set(a.x, y + 0.8, a.z);
      // un animal proche hors champ garde son ombre portée
      o.holder.visible = cast ? dCar < 28 || st.frustum.intersectsSphere(st.sphere) : st.frustum.intersectsSphere(st.sphere);
      if (!o.holder.visible) continue;
      for (const m of o.actor.meshes) m.castShadow = cast;
      o.actor.detail?.(dCam * (1 + 0.4 * ctx.tierIndex)); // qualité moyenne ou basse : maillage allégé plus tôt
      const hx = Math.sin(a.yaw), hz = Math.cos(a.yaw), L = Math.max(0.3, a.spec.half);
      const pitch = -Math.atan2(terrain.height(a.x + hx * L, a.z + hz * L) - terrain.height(a.x - hx * L, a.z - hz * L), 2 * L);
      o.pitch += (pitch - o.pitch) * Math.min(1, dt * 8);
      o.holder.position.set(a.x, y, a.z); o.holder.rotation.set(o.pitch, a.yaw, 0);
      if (dCam > 70 && o.poseDt < 0.066) continue; // au loin : animation à demi-cadence
      o.actor.pose(Math.min(o.poseDt, 0.1), a.speed, a.spec.run, o.graze, t);
      o.poseDt = 0;
    }

    st.birds.mesh.visible = day > 0.25 && !ctx.reduced;
    if (st.birds.mesh.visible) st.birds.update(t, env.fogColor, env.fogDensity, 0.2 + 0.8 * day);

    // sons : appels épars, chants d'oiseaux, ambiance de forêt dans les prairies
    if ((st.callT -= dt) <= 0) {
      st.callT = 8 + Math.random() * 12;
      for (let i = 0, k = Math.floor(Math.random() * list.length); i < list.length; i++) {
        const o = list[(i + k) % list.length], a = o.a;
        if (!o.gone && VOICE[a.species] && Math.hypot(a.x - car.x, a.z - car.z) < 45) { call(ctx, st, a, 0.5); break; }
      }
    }
    if ((st.birdT -= dt) <= 0) {
      st.birdT = 4 + Math.random() * 8;
      if (day > 0.4) ctx.audio.play?.('bird', { volume: 0.25 + Math.random() * 0.35, pan: Math.random() * 1.6 - 0.8 });
    }
    if ((st.soundT += dt) > 0.4) {
      st.soundT = 0;
      terrain.biome(camera.position.x, camera.position.z, st.bio ??= {});
      ctx.audio.ambience?.('forest', Math.max(0, 1 - st.bio.desert * 1.4 - st.bio.lake * 0.8) * (0.15 + 0.5 * day));
    }
  },

  dispose(ctx) {
    const st = state; if (!st) return;
    state = null;
    ctx.scene.remove(st.group, st.birds.mesh);
    for (const o of st.list) { o.actor.mixer?.stopAllAction(); for (const m of o.actor.meshes) m.skeleton?.dispose(); }
    for (const gltf of Object.values(st.gltfs)) gltf?.scene.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
    for (const m of Object.values(st.coats).flat()) { m.map?.dispose(); m.dispose(); }
    for (const prepared of Object.values(st.small)) disposeSmall(prepared);
    st.birds.dispose();
    ctx.audio.ambience?.('forest', 0);
  },
};

function call(ctx, st, a, level) {
  const dx = a.x - ctx.camera.position.x, dz = a.z - ctx.camera.position.z, d = Math.hypot(dx, dz) || 1;
  const volume = level * Math.max(0, 1 - d / 60);
  if (volume > 0.03) ctx.audio.play?.('animal', { volume, rate: VOICE[a.species], pan: Math.max(-1, Math.min(1, (dx * st.right.x + dz * st.right.z) / d)) });
}
