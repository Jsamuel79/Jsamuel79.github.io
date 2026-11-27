// Lac : ponton et barque à rames (E pour embarquer / débarquer), pêche sans violence (F), canards, cygnes, nénuphars, roseaux.
// Règles pures dans lake-logic.js ; décor, oiseaux, canne et interface dans les autres lake-*.js.
import * as THREE from 'three';
import { waveHeight } from './water.js';
import { makeGeography, makeBoat, resetBoat, stepBoat, canBoard, canStepAshore, makeFishing, pierNearest, PIER, BOAT, STILL_SPEED, TIMES } from './lake-logic.js';
import { makeBirds } from './lake-birds.js';
import { makePier, pierColliders, makeReeds, makePads, makeRipples } from './lake-scenery.js';
import { makeTackle } from './lake-tackle.js';
import { makeUI } from './lake-ui.js';

const SEE = 200, LIVE = 125; // distances au centre du lac : au-delà, le lac est masqué / figé
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

let S = null; // état du module

// ---------------------------------------------------------------- Barque
function buildBoat(hull, oar, keep) {
  const group = new THREE.Group(); group.name = 'lake-boat'; group.rotation.order = 'YXZ';
  const body = hull.scene; group.add(body);
  // bois verni : coque brune, intérieur plus clair (les teintes d'origine sont très pâles)
  body.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.material.color.set(o.name.endsWith('_2') ? '#a8744a' : '#7c4a2a'); o.material.roughness = 0.6; } });
  oar.scene.traverse((o) => { if (o.isMesh) o.material.color.set('#9c6e44'); });
  const wood = keep(new THREE.MeshStandardMaterial({ color: '#7a5230', roughness: 0.75 })), iron = keep(new THREE.MeshStandardMaterial({ color: '#2b2d30', roughness: 0.45, metalness: 0.7 }));
  const add = (g, m, x, y, z) => { const mesh = new THREE.Mesh(keep(g), m); mesh.position.set(x, y, z); mesh.castShadow = true; group.add(mesh); return mesh; };
  add(new THREE.BoxGeometry(0.56, 0.035, 0.2), wood, 0, 0.43, -0.55); // bancs
  add(new THREE.BoxGeometry(0.54, 0.035, 0.18), wood, 0, 0.43, 0.56);
  // couvercle invisible (profondeur seule, dessiné après les opaques) : l'eau, même agitée, n'apparaît pas dans la coque
  const half = [[0.1, 1.11], [0.18, 0.84], [0.24, 0.56], [0.28, 0.28], [0.29, 0]];
  const outline = [[0, 1.36], ...half, ...half.slice(0, -1).reverse().map(([x, z]) => [x, -z]), [0, -1.36], ...half.map(([x, z]) => [-x, -z]), ...half.slice(0, -1).reverse().map(([x, z]) => [-x, z])];
  const lidGeo = new THREE.ShapeGeometry(new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, z)))); lidGeo.rotateX(Math.PI / 2);
  const lid = add(lidGeo, keep(new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide })), 0, 0.46, 0);
  lid.castShadow = false; lid.renderOrder = 10; lid.name = 'lake-boat-lid';
  const oars = [1, -1].map((side) => {
    add(new THREE.CylinderGeometry(0.014, 0.018, 0.08, 8), iron, side * 0.455, 0.56, 0.05); // dame de nage
    const fork = add(new THREE.TorusGeometry(0.032, 0.008, 8, 16, Math.PI), iron, side * 0.46, 0.625, 0.05); fork.rotation.set(0, Math.PI / 2, Math.PI);
    const pivot = new THREE.Group(); pivot.position.set(side * 0.46, 0.62, 0.05); pivot.rotation.order = 'YXZ';
    const blade = oar.scene.clone(true); blade.scale.setScalar(0.88); blade.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.position.y -= 0.06; } });
    const roll = new THREE.Group(); roll.position.z = 0.5; roll.add(blade); pivot.add(roll); group.add(pivot);
    return { side, pivot, roll };
  });
  return { group, oars };
}
function animateOars(dt) {
  const { boat, boatView } = S;
  for (const o of boatView.oars) {
    const drive = S.aboard ? (o.side > 0 ? boat.driveL : boat.driveR) : 0;
    const k = S.aboard ? smooth(0.02, 0.4, boat.effort) * Math.min(1, Math.abs(drive) * 1.4) : 0;
    const dir = Math.sign(drive) || 1, inWater = Math.max(0, Math.sin(boat.phase));
    const sweep = lerp(S.aboard ? -0.35 : -1.5, 0.55 * Math.cos(boat.phase) * dir, k);
    const dip = lerp(S.aboard ? 0.1 : 0.06, inWater > 0 ? 0.1 + 0.27 * Math.min(1, inWater * 2.2) : 0.1 - 0.06 * Math.min(1, -Math.sin(boat.phase) * 2), k);
    const ease = 1 - Math.exp(-14 * dt);
    o.sweep = o.sweep === undefined ? sweep : o.sweep + (sweep - o.sweep) * ease;
    o.dip = o.dip === undefined ? dip : o.dip + (dip - o.dip) * ease;
    // au-dessus du ponton, la pale se relève au lieu de le traverser
    o.pivot.rotation.set(o.dip, o.side * (Math.PI / 2 - o.sweep), 0, 'YXZ');
    const over = pierNearest(S.geo.pier, bladePoint(o, _a).x, _a.z).d < PIER.half + 0.2;
    o.lift = (o.lift || 0) + ((over ? 1 : 0) - (o.lift || 0)) * ease;
    o.pivot.rotation.x = lerp(o.dip, -0.16, o.lift);
    o.roll.rotation.z = (Math.PI / 2) * k * smooth(0, 0.3, inWater); // pale à la verticale pendant la passe, à plat au retour
  }
}
function bladePoint(o, out) { return out.set(0, 0, 1.25).applyEuler(o.pivot.rotation).add(o.pivot.position).applyMatrix4(S.boatView.group.matrixWorld); }

// ---------------------------------------------------------------- Son et petits effets
function sound(ctx, name, x, z, volume = 1, rate = 1) {
  const cam = ctx.camera, dx = x - cam.position.x, dz = z - cam.position.z, d = Math.hypot(dx, dz) || 1;
  const e = cam.matrixWorld.elements, pan = clamp((dx * e[0] + dz * e[2]) / d, -1, 1) * 0.8;
  ctx.audio.play?.(name, { volume, rate, pan });
}
function splash(ctx, x, z, size = 1) {
  S.ripples.add(x, z, 0.05, 0.55 * size, 1.1, 0.7);
  S.ripples.add(x, z, 0.05, 0.9 * size, 1.5, 0.45, 0.12);
  S.ripples.add(x, z, 0.05, 1.3 * size, 1.9, 0.25, 0.28);
}

// ---------------------------------------------------------------- Embarquer / débarquer
function board(ctx) {
  if (S.aboard || !canBoard(ctx.car, S.boat, S.geo)) return;
  const b = S.boat;
  S.aboard = true; S.returning = false;
  ctx.state.carActive = false; ctx.state.cameraOverride = true; ctx.state.focus = S.focus;
  Object.assign(S.focus, { x: b.x, y: S.geo.WATER_Y, z: b.z });
  S.cam.yaw = b.yaw; S.cam.pos.copy(ctx.camera.position); S.cam.look.set(b.x, S.geo.WATER_Y + 0.5, b.z); S.cam.snap = ctx.reduced;
  sound(ctx, 'splash', b.x, b.z, 0.35, 0.9);
  splash(ctx, b.x, b.z, 1.6);
  S.ui.aboard(true, S.fishing.count);
}
function leave(ctx) {
  S.aboard = false;
  S.fishing.cancel(); hideTackle();
  ctx.state.carActive = true; ctx.state.cameraOverride = false; ctx.state.focus = null;
  S.ui.aboard(false); S.ui.catch(null); S.ui.fish(null); S.ui.board(null);
}
function disembark(ctx) {
  const b = S.boat;
  if (!S.aboard || !canStepAshore(b, S.geo)) { if (S.aboard) S.ui.say('Row closer to the shore'); return; }
  S.returning = pierNearest(S.geo.pier, b.x, b.z).d < PIER.half + 1.6; // près du ponton : la barque reprend son amarrage
  b.vx = b.vz = b.yawRate = 0; b.effort = 0;
  leave(ctx);
  sound(ctx, 'splash', b.x, b.z, 0.3, 1.1);
}
// ---------------------------------------------------------------- Pêche
function aim() { // un point d'eau libre, de préférence devant et un peu à droite
  const { boat: b, geo } = S;
  for (const dist of [6.4, 4.5, 3.2]) for (const off of [-0.32, 0.36, -0.75, 0.75, -1.5, 1.5, Math.PI]) {
    const a = b.yaw + off, x = b.x + Math.sin(a) * dist, z = b.z + Math.cos(a) * dist;
    if (geo.depth(x, z) > 0.45 && pierNearest(geo.pier, x, z).d > PIER.half + 0.5) return { x, z, off };
  }
  return null;
}
function hideTackle() { const t = S.tackle; t.bobber.visible = false; t.line.visible = false; S.fish.group.visible = false; }
function handle(ctx, events) {
  const { fishing: f, ui, boat: b, target } = S, now = ctx.env.time, key = !S.coarse;
  for (const ev of events) {
    if (ev === 'cast') { S.released = false; sound(ctx, 'cast', b.x, b.z, 1); ui.say('Casting', 0.9); }
    else if (ev === 'landed') { splash(ctx, target.x, target.z, 0.45); sound(ctx, 'splash', target.x, target.z, 0.25, 1.5); ui.say('Wait for the bite', 2.5); }
    else if (ev === 'nibble') { S.nibble = now; S.ripples.add(target.x, target.z, 0.04, 0.3, 0.9, 0.45); }
    else if (ev === 'bite') { splash(ctx, target.x, target.z, 0.9); sound(ctx, 'bite', target.x, target.z, 1); ui.say(key ? 'Bite! Press F to strike' : 'Bite! Strike now', f.window); }
    else if (ev === 'early') { hideTackle(); ui.say('Too soon, nothing on the hook'); }
    else if (ev === 'missed') { hideTackle(); ui.say('It got away'); }
    else if (ev === 'moved') { hideTackle(); ui.say('Line reeled in'); }
    else if (ev === 'hooked') { splash(ctx, target.x, target.z, 0.7); sound(ctx, 'splash', target.x, target.z, 0.5); ui.say('Hooked', TIMES.reeling); }
    else if (ev === 'caught') {
      const { species, cm } = f.fish;
      showFish(species, cm);
      sound(ctx, 'catch', b.x, b.z, 0.9); splash(ctx, S.fishFrom.x, S.fishFrom.z, 0.8);
      ui.catch(`You caught a ${species.name}, ${cm} cm`, `Fish caught: ${f.count}. It goes back into the lake.`);
      ui.aboard(true, f.count);
    } else if (ev === 'release') { S.releaseFrom.copy(S.fishPos); }
    else if (ev === 'released') {
      splash(ctx, S.releaseTo.x, S.releaseTo.z, 0.8); sound(ctx, 'splash', S.releaseTo.x, S.releaseTo.z, 0.55, 1.2);
      hideTackle(); ui.catch(null); ui.say('Released', 1.4);
    }
  }
}
function pressFish(ctx) {
  if (!S.aboard) return;
  if (S.fishing.state === 'idle') {
    if (!S.still) { S.ui.say('Stop the boat to fish'); return; }
    const t = aim();
    if (!t) { S.ui.say('No room to cast here'); return; }
    Object.assign(S.target, t);
  }
  handle(ctx, S.fishing.press());
}
const _tint = new THREE.Color();
function showFish(species, cm) {
  const f = S.fish, k = (Math.max(cm, 28) / 100 / f.length) * 2.4;
  for (const m of f.materials) { m.material.color.copy(m.base).lerp(_tint.set(species.tint), 0.8); m.material.emissive.copy(_tint).multiplyScalar(0.12); }
  f.group.visible = true; f.group.scale.set(k, k * species.deep, k);
  S.fishFrom.copy(S.tackle.bobber.position);
  S.tackle.bobber.visible = false;
}
const _a = new THREE.Vector3(), _b = new THREE.Vector3();
function animateTackle(dt, ctx, wave) {
  const { tackle, fishing: f, boat: b, target, geo, boatView } = S, W = geo.WATER_Y, t = f.t, time = ctx.env.time;
  const casting = f.state === 'casting';
  // canne : au repos, armée en arrière puis lancée, pliée quand le poisson tire
  let tilt = 1.12, flex = 0.12;
  if (casting) tilt = t < 0.4 ? lerp(1.12, -0.55, smooth(0, 0.4, t)) : lerp(-0.55, 1.3, smooth(0.4, 0.62, t)) - 0.18 * smooth(0.62, 0.9, t);
  if (casting) flex = t < 0.4 ? -0.3 * smooth(0, 0.4, t) : 0.7 * smooth(0.4, 0.55, t) * (1 - smooth(0.6, 0.9, t));
  if (f.state === 'bite') flex = 0.55 + 0.2 * Math.sin(time * 22);
  if (f.state === 'reeling') { tilt = 0.7; flex = 1 + 0.2 * Math.sin(time * 17); }
  if (f.state === 'showing' || f.state === 'releasing') { tilt = 0.75; flex = 0.45; }
  const ease = 1 - Math.exp(-(casting ? 30 : 8) * dt);
  S.rod.tilt += (tilt - S.rod.tilt) * ease; S.rod.flex += (flex - S.rod.flex) * ease;
  let off = f.state === 'idle' ? -0.12 : target.off - 0.05;
  off = clamp(Math.atan2(Math.sin(off), Math.cos(off)), -2.4, 2.4);
  S.rod.yaw += (off - S.rod.yaw) * (1 - Math.exp(-8 * dt));
  tackle.rod.rotation.set(S.rod.tilt, S.rod.yaw, 0, 'YXZ'); tackle.bend(S.rod.flex);
  if (f.state === 'idle') { tackle.line.visible = false; tackle.bobber.visible = false; return; }
  boatView.group.updateWorldMatrix(true, true);
  const bob = tackle.bobber, level = W + wave(target.x, target.z);
  if (casting) {
    const k = clamp((t - 0.5) / (TIMES.casting - 0.5), 0, 1);
    tackle.tip.getWorldPosition(_a);
    bob.visible = t > 0.5;
    bob.position.set(lerp(_a.x, target.x, k), lerp(_a.y, level, k) + Math.sin(k * Math.PI) * 1.1, lerp(_a.z, target.z, k));
    if (bob.visible) tackle.drawLine(bob.position, 0.05, W); else tackle.line.visible = false;
  } else if (f.state === 'waiting' || f.state === 'bite') {
    const nib = clamp(1 - (time - S.nibble) / 0.35, 0, 1) * Math.sin((time - S.nibble) * 20);
    let y = level + (ctx.reduced ? 0 : Math.sin(time * 2.3) * 0.008) - Math.max(0, nib) * 0.07, x = target.x, z = target.z;
    if (f.state === 'bite') { // le bouchon plonge et tressaute
      y = level - 0.09 - 0.07 * Math.sin(time * 19); x += Math.sin(time * 13) * 0.07; z += Math.cos(time * 11) * 0.07;
      if ((S.biteRipple += dt) > 0.22) { S.biteRipple = 0; S.ripples.add(target.x, target.z, 0.1, 0.9, 0.9, 0.85); }
    }
    bob.visible = true; bob.position.set(x, y, z); bob.rotation.z = f.state === 'bite' ? Math.sin(time * 15) * 0.4 : 0;
    _b.copy(bob.position); _b.y += 0.17 * bob.scale.y;
    tackle.drawLine(_b, f.state === 'bite' ? 0.04 : 0.28, W + 0.01);
  } else if (f.state === 'reeling') {
    const k = smooth(0, TIMES.reeling, t) * 0.5;
    bob.position.set(lerp(target.x, b.x, k) + Math.sin(time * 9) * 0.18, level - 0.07, lerp(target.z, b.z, k) + Math.cos(time * 7) * 0.18);
    tackle.drawLine(bob.position, 0.02, W - 0.08); tackle.turnReel(dt * 14);
    if ((S.reelT += dt) > 0.35) { S.reelT = 0; sound(ctx, 'reel', b.x, b.z, 0.8); S.ripples.add(bob.position.x, bob.position.z, 0.08, 0.55, 1, 0.5); }
  } else { // poisson montré puis relâché
    const fx = Math.sin(b.yaw), fz = Math.cos(b.yaw), rx = -fz, rz = fx; // droite de la barque
    const pos = S.fishPos, cam = ctx.camera.matrixWorld.elements;
    if (f.state === 'showing') {
      const k = smooth(0, 0.7, t);
      _a.set(b.x + fx * 0.4 + rx * 0.2, W + 1.4, b.z + fz * 0.4 + rz * 0.2);
      pos.lerpVectors(S.fishFrom, _a, k); pos.y += Math.sin(k * Math.PI) * 0.7;
      S.releaseTo.set(b.x + fx * 2.4 + rx * 1.4, W, b.z + fz * 2.4 + rz * 1.4);
      S.releaseFrom.copy(pos);
    } else {
      const k = clamp(t / TIMES.releasing, 0, 1);
      pos.lerpVectors(S.releaseFrom, S.releaseTo, k); pos.y += Math.sin(k * Math.PI) * 0.55; pos.y -= 0.12 * smooth(0.85, 1, k);
    }
    const g = S.fish.group;
    g.position.copy(pos);
    g.rotation.set(f.state === 'releasing' ? 1.0 * smooth(0.15, 0.8, t / TIMES.releasing) : -0.12, Math.atan2(cam[0], cam[2]), 0, 'YXZ'); // de profil, face à la caméra
    S.fish.mixer.update(dt * (f.state === 'showing' ? 1.4 : 2.2));
    if (f.state === 'showing') { _b.set(0, 0, S.fish.length * 0.5).applyEuler(g.rotation).multiplyScalar(g.scale.x).add(pos); tackle.drawLine(_b, 0.01, W); }
    else tackle.line.visible = false;
  }
}

// ---------------------------------------------------------------- Caméra de la barque
function followCamera(dt, ctx) {
  const { cam, boat: b, geo, fishing: f, target } = S, camera = ctx.camera;
  const portrait = camera.aspect < 0.9;
  let d = b.yaw - cam.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); cam.yaw += d * (1 - Math.exp(-2.2 * dt));
  const showing = f.state === 'showing' || f.state === 'releasing';
  const dist = (portrait ? 7.4 : 5.9) - (showing ? 1.1 : 0), high = (portrait ? 3.9 : 2.7) - (showing ? 0.5 : 0);
  const fx = Math.sin(cam.yaw), fz = Math.cos(cam.yaw);
  _a.set(b.x - fx * dist, geo.WATER_Y + high, b.z - fz * dist);
  _a.y = Math.max(_a.y, geo.height(_a.x, _a.z) + 0.9);
  _b.set(b.x + fx * 1.8, geo.WATER_Y + (portrait ? -0.5 : 0.4), b.z + fz * 1.8);
  if (showing) _b.set(b.x + fx * 0.8, geo.WATER_Y + (portrait ? 0.2 : 0.9), b.z + fz * 1.2);
  else if (f.state !== 'idle') { _b.x = lerp(b.x, target.x, 0.5); _b.z = lerp(b.z, target.z, 0.5); }
  if (cam.snap) { cam.pos.copy(_a); cam.look.copy(_b); cam.snap = false; }
  cam.pos.lerp(_a, 1 - Math.exp(-4.5 * dt)); cam.look.lerp(_b, 1 - Math.exp(-3.5 * dt));
  camera.position.copy(cam.pos); camera.position.y = Math.max(camera.position.y, geo.height(cam.pos.x, cam.pos.z) + 0.7);
  camera.lookAt(cam.look); camera.updateMatrixWorld();
}

// ---------------------------------------------------------------- Module
export default {
  name: 'lake',
  async init(ctx) {
    const geo = makeGeography(ctx.terrain), root = new THREE.Group(); root.name = 'lake';
    const [hull, oar, pier, reeds, flower, leaf, fishGltf] = await Promise.all(
      ['barque', 'rame', 'ponton', 'roseaux', 'nenuphar', 'nenuphar-feuille', 'poisson-1'].map((n) => ctx.loadGLTF(`models/${n}.glb`)),
    );
    const owned = [], keep = (x) => { owned.push(x); return x; };
    reeds.scene.traverse((o) => { if (o.isMesh) o.material.color.set('#a9c27a'); });
    const pierView = makePier(geo, pier), reedMesh = makeReeds(geo, reeds), pads = makePads(geo, flower, leaf), ripples = makeRipples(geo), birds = makeBirds(geo, { reduced: ctx.reduced });
    const boatView = buildBoat(hull, oar, keep), tackle = makeTackle();
    tackle.rod.position.set(-0.25, 0.42, -0.32); boatView.group.add(tackle.rod);
    tackle.bobber.scale.setScalar(1.8); // un peu plus gros que nature : il doit se lire à six mètres, même sur un téléphone

    // poisson montré à la prise : un seul modèle (silhouette allongée), teinte et hauteur selon l'espèce
    const fish = { group: new THREE.Group(), length: 0.49, mixer: new THREE.AnimationMixer(fishGltf.scene), materials: [] };
    fishGltf.scene.position.y -= 0.08; fish.group.add(fishGltf.scene); fish.group.visible = false;
    fishGltf.scene.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; fish.materials.push({ material: o.material, base: o.material.color.clone() }); } });
    if (fishGltf.animations[0]) fish.mixer.clipAction(fishGltf.animations[0]).play();

    // amarre : du poteau du ponton à l'étrave
    const ropeGeo = keep(new THREE.BufferGeometry()); ropeGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(14 * 3), 3));
    const rope = new THREE.Line(ropeGeo, keep(new THREE.LineBasicMaterial({ color: '#c9b68a' }))); rope.frustumCulled = false;

    root.add(pierView, reedMesh, pads.group, ripples.mesh, birds.group, boatView.group, tackle.bobber, tackle.line, rope, fish.group);
    ctx.scene.add(root);
    for (const [x, z, r] of pierColliders(geo)) ctx.colliders.add(x, z, r, 'dock', -1);

    const coarse = matchMedia('(pointer: coarse)').matches;
    S = {
      geo, root, pierView, reedMesh, pads, ripples, birds, boatView, tackle, fish, rope, owned, coarse,
      boat: makeBoat(geo.mooring), aboard: false, returning: false, still: true,
      fishing: makeFishing({ window: coarse ? 1.6 : 1.25 }), target: { x: 0, z: 0, off: -0.2 },
      rod: { tilt: 1.12, flex: 0.12, yaw: -0.12 }, nibble: -9, biteRipple: 0, reelT: 0, wakeT: 0, stroke: -1, ambience: -1, time: 0,
      focus: { x: 0, y: 0, z: 0 }, fishPos: new THREE.Vector3(), fishFrom: new THREE.Vector3(), releaseFrom: new THREE.Vector3(), releaseTo: new THREE.Vector3(),
      cam: { yaw: 0, pos: new THREE.Vector3(), look: new THREE.Vector3(), snap: false },
    };
    S.ui = makeUI({ coarse, onBoard: () => (S.aboard ? disembark(ctx) : board(ctx)), onFish: () => pressFish(ctx) });
    S.onKey = (e) => {
      if (!S || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.code === 'KeyE') { if (S.aboard) disembark(ctx); else board(ctx); }
      else if (e.code === 'KeyF') pressFish(ctx);
    };
    addEventListener('keydown', S.onKey);
    ctx.on('reset', () => { // R : à terre, barque au ponton
      if (!S) return;
      if (S.aboard) leave(ctx);
      resetBoat(S.boat, S.geo.mooring); S.returning = false;
    });
    placeBoat(0, ctx, () => 0);
  },

  update(dt, ctx) {
    if (!S) return;
    const { geo, boat: b, ui } = S, { LAKE, WATER_Y } = geo, time = (S.time += dt), wave = (x, z) => waveHeight(x, z, ctx.env.time);
    const at = S.aboard ? b : ctx.car, far = Math.hypot(at.x - LAKE.x, at.z - LAKE.z);
    const near = Math.hypot(ctx.camera.position.x - LAKE.x, ctx.camera.position.z - LAKE.z);
    const level = clamp(1 - (far - LAKE.r) / 55, 0, 1);
    if (Math.abs(level - S.ambience) > 0.02 || (level === 0 && S.ambience !== 0)) { S.ambience = level; ctx.audio.ambience?.('lake', level); }
    S.root.visible = Math.min(far, near) < SEE;
    ui.update(dt);
    if (!S.aboard) {
      if (!S.root.visible) { ui.board(null); return; }
      const dc = Math.hypot(ctx.car.x - b.x, ctx.car.z - b.z);
      if (dc > 60 && Math.hypot(b.x - geo.mooring.x, b.z - geo.mooring.z) > 0.1) { resetBoat(b, geo.mooring); S.returning = false; }
      ui.board(canBoard(ctx.car, b, geo) ? 'Board' : null);
      if (far > LIVE) return;
    }

    if (S.aboard) {
      const inp = ctx.rawInp, fwd = inp.throttle - inp.brake, rowing = Math.abs(fwd) + Math.abs(inp.steer) > 0.15;
      stepBoat(b, { fwd, turn: inp.steer, hold: inp.hand }, dt, geo);
      S.still = !rowing && Math.hypot(b.vx, b.vz) < STILL_SPEED;
      if (b.bumped > 0.5) { sound(ctx, 'splash', b.x, b.z, clamp(b.bumped / 3, 0.1, 0.5), 0.8); splash(ctx, b.x, b.z, 1.4); }
      handle(ctx, S.fishing.update(dt, S.still));
    }
    placeBoat(dt, ctx, wave);
    animateOars(dt);

    if (S.aboard) {
      S.boatView.group.updateWorldMatrix(true, true);
      // coups de rame : son et ronds quand les pales entrent dans l'eau
      const cycle = Math.floor(b.phase / (Math.PI * 2));
      if (b.effort > 0.35 && cycle !== S.stroke && Math.sin(b.phase) > 0.45) {
        S.stroke = cycle; sound(ctx, 'paddle', b.x, b.z, 0.4 + 0.5 * b.effort, 0.95);
        for (const o of S.boatView.oars) if (Math.abs(o.side > 0 ? b.driveL : b.driveR) > 0.2) { bladePoint(o, _a); S.ripples.add(_a.x, _a.z, 0.08, 0.55, 1.5, 0.34); S.ripples.add(_a.x, _a.z, 0.05, 0.3, 1, 0.28, 0.2); }
      }
      const v = Math.hypot(b.vx, b.vz); // sillage
      if (v > 0.3 && (S.wakeT += dt) > 0.11) {
        S.wakeT = 0;
        const fx = Math.sin(b.yaw), fz = Math.cos(b.yaw), end = b.speed >= 0 ? -1.5 : 1.5, a = clamp(v / 2.2, 0.15, 1) * 0.15;
        for (const side of [1, -1]) S.ripples.add(b.x + fx * end + fz * side * 0.3, b.z + fz * end - fx * side * 0.3, 0.03, 0.15, 1.7, a, 0, 6, b.yaw + side * 0.22); // deux traits fins en V
      }
      Object.assign(S.focus, { x: b.x, y: WATER_Y, z: b.z });
      followCamera(dt, ctx);
      const f = S.fishing.state;
      ui.board(canStepAshore(b, geo) && (f === 'idle') ? 'Step ashore' : null);
      ui.help(f === 'idle');
      ui.fish(f === 'idle' ? (S.still ? 'Cast' : null) : f === 'waiting' ? 'Reel in' : f === 'bite' ? 'Strike' : f === 'showing' ? 'Release' : null, f === 'bite');
    } else ui.fish(null);

    animateTackle(dt, ctx, wave);
    const boatNear = Math.hypot(b.x - LAKE.x, b.z - LAKE.z) < LAKE.r + 4;
    S.birds.update(dt, time, boatNear && (S.aboard || S.returning) ? b : null, wave, {
      call: (bird) => { const d = Math.hypot(bird.x - ctx.camera.position.x, bird.z - ctx.camera.position.z); if (d < 40) sound(ctx, bird.k.sound, bird.x, bird.z, clamp(1 - d / 40, 0.1, 1), bird.name === 'hen' ? 1.08 : 1); },
      wake: (bird) => { const big = bird.name === 'swan' ? 1.8 : 1; S.ripples.add(bird.x - Math.sin(bird.yaw) * 0.25 * big, bird.z - Math.cos(bird.yaw) * 0.25 * big, 0.08 * big, 0.45 * big, 1.5, clamp(bird.speed, 0.15, 0.6) * 0.5, 0, 1.4, bird.yaw); },
    });
    S.pads.update(dt, b, wave, !ctx.reduced);
    const day = ctx.sky.daylight;
    S.ripples.color.copy(ctx.sky.horizon).lerp(_white, 0.45 * day).multiplyScalar(0.5 + 0.6 * day).addScalar(0.04);
    S.ripples.update(dt, wave);
  },

  dispose(ctx) {
    if (!S) return;
    if (S.aboard) leave(ctx);
    removeEventListener('keydown', S.onKey);
    ctx.audio.ambience?.('lake', 0);
    ctx.scene.remove(S.root);
    for (const [x, z] of pierColliders(S.geo)) ctx.colliders.query(x, z, (c) => { if (c.kind === 'dock') c.r = -2; }); // rayon neutre : plus de collision
    const gone = new Set();
    S.root.traverse((o) => {
      if (o.geometry) gone.add(o.geometry);
      for (const m of [].concat(o.material || [])) { gone.add(m); if (m.map) gone.add(m.map); }
    });
    for (const x of gone) x.dispose();
    for (const x of S.owned) x.dispose();
    S.birds.dispose(); S.pads.dispose(); S.ripples.dispose(); S.tackle.dispose(); S.ui.dispose();
    S = null;
  },
};
const _white = new THREE.Color(1, 1, 1);

function placeBoat(dt, ctx, wave) {
  const { boat: b, geo, boatView, time, rope } = S, m = geo.mooring;
  if (S.returning && !S.aboard) { // retour en douceur à l'amarrage
    const k = 1 - Math.exp(-1.6 * dt);
    let dy = m.yaw - b.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    // si la barque est de l'autre côté du ponton, elle reprend directement sa place
    if (Math.hypot(m.x - b.x, m.z - b.z) > 4) resetBoat(b, m);
    else { b.x += (m.x - b.x) * k; b.z += (m.z - b.z) * k; b.yaw += dy * k; }
    if (Math.hypot(m.x - b.x, m.z - b.z) < 0.05) { resetBoat(b, m); S.returning = false; }
  }
  // la barque suit la houle (hauteur, tangage, roulis) ; en mouvement réduit l'eau est immobile et la coque aussi
  const still = ctx.reduced ? 0 : 1, fx = Math.sin(b.yaw), fz = Math.cos(b.yaw);
  const bow = wave(b.x + fx * 1.2, b.z + fz * 1.2), stern = wave(b.x - fx * 1.2, b.z - fz * 1.2), port = wave(b.x + fz * 0.45, b.z - fx * 0.45), starboard = wave(b.x - fz * 0.45, b.z + fx * 0.45);
  boatView.group.position.set(b.x, geo.WATER_Y + wave(b.x, b.z) - BOAT.draft, b.z);
  boatView.group.rotation.set(Math.atan2(stern - bow, 2.4) + still * Math.sin(b.phase) * 0.008 * b.effort, b.yaw, Math.atan2(port - starboard, 0.9) - still * b.yawRate * 0.025, 'YXZ');
  const moored = !S.aboard && Math.hypot(m.x - b.x, m.z - b.z) < 0.6;
  rope.visible = moored;
  if (moored) {
    const post = { x: geo.pier.x + geo.pier.dx * (PIER.module / 2 + 2 * PIER.step + 1.37) - geo.pier.dz * 1.0, z: geo.pier.z + geo.pier.dz * (PIER.module / 2 + 2 * PIER.step + 1.37) + geo.pier.dx * 1.0 };
    const bx = b.x + Math.sin(b.yaw) * 1.5, bz = b.z + Math.cos(b.yaw) * 1.5, by = boatView.group.position.y + 0.52, a = rope.geometry.attributes.position;
    for (let i = 0; i < 14; i++) { const t = i / 13; a.setXYZ(i, lerp(post.x, bx, t), lerp(geo.WATER_Y + 0.5, by, t) - Math.sin(t * Math.PI) * 0.2, lerp(post.z, bz, t)); }
    a.needsUpdate = true;
  }
}
