// Désert : cactus, rochers, arbres carquois et broussailles instanciés sur les dunes (les gros arrêtent la voiture),
// traces de pneus qui restent un moment sur le sable, grains projetés, sable au vent et son du vent selon la distance.
// Lieux à découvrir (desert-places.js) : arche et mesa de grès, oasis, puits et ruine, peintures, coffre, barque,
// boules d'herbe sèche. Teinte des dunes : desert-sand.js. Tests : node --test src/features/desert*.test.js
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { KINDS, layoutDesert, rng } from './desert-layout.js';
import { fellable } from './felling-logic.js';
import { Tracks, Grains, makeWindSand } from './desert-fx.js';
import { clearSites } from './desert-sites.js';
import { nearRemovedRock } from '../road.js';
import { paintDunes } from './desert-sand.js';
import { makePlaces } from './desert-places.js';

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// Hauteur du sol tel qu'il est dessiné : le maillage est une grille plus grossière que height(x, z), les traces
// posées sur la fonction analytique passeraient sous le sol. Si le maillage n'est plus une grille simple, on retombe sur height.
export function makeGroundY(mesh, height, half) {
  const pos = mesh?.geometry?.attributes?.position, n = pos ? Math.round(Math.sqrt(pos.count)) : 0;
  const grid = n > 1 && n * n === pos.count && Math.abs(pos.getX(0) + half) < 0.01 && Math.abs(pos.getZ(0) + half) < 0.01;
  if (!grid) return (x, z) => height(x, z) + 0.03;
  const step = (2 * half) / (n - 1);
  return (x, z) => {
    const gx = Math.min(n - 1.001, Math.max(0, (x + half) / step)), gz = Math.min(n - 1.001, Math.max(0, (z + half) / step));
    const ix = Math.floor(gx), iz = Math.floor(gz), u = gx - ix, v = gz - iz, a = iz * n + ix;
    const h00 = pos.getY(a), h10 = pos.getY(a + 1), h01 = pos.getY(a + n), h11 = pos.getY(a + n + 1);
    return u + v <= 1 ? h00 + (h10 - h00) * u + (h01 - h00) * v : h11 + (h01 - h11) * (1 - u) + (h10 - h11) * (1 - v);
  };
}

const WHITE = [1, 1, 1];

// Ombre d'un modèle lourd : une forme de quelques dizaines de triangles, invisible, aux mêmes emplacements.
function makeCaster(shape, root, source, count) {
  const box = new THREE.Box3().setFromObject(root), size = box.getSize(new THREE.Vector3());
  let geo;
  if (shape === 'rock') geo = new THREE.IcosahedronGeometry(0.5, 1).scale(size.x * 0.88, size.y * 0.9, size.z * 0.88).translate(0, size.y * 0.45, 0);
  else if (shape === 'post') geo = new THREE.CylinderGeometry(size.x * 0.18, size.x * 0.28, size.y, 5).translate(0, size.y / 2, 0);
  else {
    const trunk = new THREE.CylinderGeometry(size.x * 0.07, size.x * 0.12, size.y * 0.65, 5).translate(0, size.y * 0.32, 0).toNonIndexed();
    const crown = new THREE.IcosahedronGeometry(0.5, 1).scale(size.x * 0.8, size.y * 0.34, size.z * 0.8).translate(0, size.y * 0.79, 0);
    geo = mergeGeometries([trunk, crown]);
    trunk.dispose(); crown.dispose();
  }
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false }), count);
  mesh.instanceMatrix.copy(source.instanceMatrix); mesh.instanceMatrix.needsUpdate = true; mesh.computeBoundingSphere();
  mesh.renderOrder = -5; mesh.name = 'desert-shadow';
  return mesh;
}

let state = null;

async function build(ctx, group) {
  const { terrain, colliders } = ctx;
  // on évite les obstacles déjà posés par le monde (rochers)
  const blocked = (x, z, room) => { let hit = false; colliders.query(x, z, (c) => { if (Math.hypot(x - c.x, z - c.z) < c.r + room * 0.6) hit = true; }); return hit || nearRemovedRock(x, z, room * 0.6); };
  const layout = clearSites(layoutDesert(terrain, blocked)); // les lieux à découvrir sont dégagés après le tirage : le reste ne bouge pas
  const gltfs = await Promise.all(KINDS.map((k) => ctx.loadGLTF(`models/${k.file}.glb`).catch((e) => { console.warn('desert model', k.file, e); return null; })));
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), qy = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0), n = new THREE.Vector3(), color = new THREE.Color(), r = rng(31);
  const sets = [];
  KINDS.forEach((kind, ki) => {
    const items = layout[kind.name], gltf = gltfs[ki];
    if (!gltf || !items.length) return;
    const tints = items.map(() => 0.88 + r() * 0.2), first = sets.length;
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      // feuillage découpé : un seuil plus bas évite qu'il se réduise à quelques points avec la distance
      if (o.material.alphaTest > 0) o.material.alphaTest = 0.22;
      const mesh = new THREE.InstancedMesh(o.geometry, o.material, items.length);
      items.forEach((it, i) => {
        n.set(it.nx, 1, it.nz).normalize();
        q.setFromUnitVectors(up, n); qy.identity(); q.slerpQuaternions(qy, q, it.tilt);
        q.multiply(qy.setFromAxisAngle(up, it.yaw));
        p.set(it.x, it.y, it.z); s.setScalar(it.scale);
        mesh.setMatrixAt(i, m.compose(p, q, s).multiply(o.matrixWorld));
        mesh.setColorAt(i, color.fromArray(kind.tint ?? WHITE).multiplyScalar(tints[i]));
      });
      mesh.instanceMatrix.needsUpdate = true; mesh.computeBoundingSphere();
      mesh.receiveShadow = true; mesh.name = `desert-${kind.name}`;
      group.add(mesh);
      sets.push({ mesh, kind, total: items.length, cast: kind.shadow === true });
    });
    if (typeof kind.shadow === 'string') {
      const proxy = makeCaster(kind.shadow, gltf.scene, sets[sets.length - 1].mesh, items.length);
      group.add(proxy); sets.push({ mesh: proxy, kind, total: items.length, cast: true, proxy: true });
    }
    // la collision n'est posée que pour ce qui est visible
    const meshes = sets.slice(first); // modèle et ombre
    items.forEach((it, i) => {
      for (const h of it.hits) {
        const c = colliders.add(h.x, h.z, h.r, 'desert', i, h.h);
        if (kind.fells) c.tree = fellable(meshes.map(({ mesh }) => ({ mesh, i })), it.y);
      }
    });
  });
  return sets;
}

export default {
  name: 'desert',
  async init(ctx) {
    const { scene, terrain } = ctx;
    const group = new THREE.Group(); group.name = 'desert';
    const sets = await build(ctx, group);
    const ground = scene.getObjectByName('terrain');
    paintDunes(ground?.geometry, terrain);
    const groundY = makeGroundY(ground, terrain.height, terrain.HALF);
    // makeGroundY ajoute 3 cm sans maillage en grille : sans importance pour poser le décor
    const places = await makePlaces(ctx, groundY).catch((e) => { console.error('desert places', e); return null; });
    const tracks = new Tracks(groundY), grains = new Grains();
    const wind = ctx.heightTex ? makeWindSand(ctx.heightTex, terrain.HALF, terrain.DESERT) : null;
    scene.add(group, tracks.mesh, grains.points); if (wind) scene.add(wind);
    if (places) scene.add(places.group);
    const st = (state = { places, group, sets, tracks, grains, wind, surf: {}, dir: new THREE.Vector3(), soundT: 1, air: 0, small: true, tier: -1 });
    ctx.on('reset', () => { if (state === st) { st.tracks.lift(0); st.tracks.lift(1); } });
  },

  update(dt, ctx) {
    const st = state, { car, camera, terrain, env, sky } = ctx, D = terrain.DESERT;
    if (!st) return;
    const dist = Math.hypot(camera.position.x - D.x, camera.position.z - D.z), small = dist < D.r + 125;
    // qualité et distance : les petits éléments disparaissent de loin, et se raréfient en qualité basse
    if (st.tier !== ctx.tierIndex || st.small !== small) {
      st.tier = ctx.tierIndex; st.small = small;
      for (const set of st.sets) {
        set.mesh.visible = set.proxy ? st.tier < 2 : small || !set.kind.small;
        set.mesh.count = set.kind.small ? Math.ceil(set.total * ([1, 0.75, 0.45][st.tier] ?? 1)) : set.total;
        set.mesh.castShadow = set.cast && st.tier < 2;
      }
      if (st.wind) st.wind.geometry.setDrawRange(0, [2600, 1400, 600][st.tier] ?? 1400);
    }

    // traces et grains : roues arrière sur le sable
    const t = env.time, fx = Math.sin(car.yaw), fz = Math.cos(car.yaw), speed = Math.abs(car.speed);
    let onSand = 0;
    st.air = car.grounded ? 0 : st.air + dt; // un bref décollement sur une bosse ne coupe pas la trace
    for (let w = 0; w < 2; w++) {
      const side = w === 0 ? 0.81 : -0.81, x = car.x + fz * side - fx * 1.32, z = car.z - fx * side - fz * 1.32;
      if (st.air > 0.12 || speed < 0.4 || terrain.surface(x, z, st.surf).type !== 'sand' || st.places?.wet(x, z)) { st.tracks.lift(w); continue; }
      if (!car.grounded) continue;
      onSand++;
      st.tracks.add(w, x, z, t, Math.min(1, 0.6 + car.slip * 0.1 + (car.braking ? 0.25 : 0)));
    }
    if (onSand) {
      const throttle = ctx.inp?.throttle ?? 0;
      const rate = Math.min(420, speed * 4 + car.slip * 40 + (speed < 10 ? throttle * 90 : 0));
      st.grains.carry = Math.min(40, st.grains.carry + rate * dt * (ctx.reduced ? 0.3 : 1) * (ctx.tierIndex === 2 ? 0.5 : 1));
      while (st.grains.carry >= 1) {
        st.grains.carry -= 1;
        const side = (Math.random() < 0.5 ? 0.88 : -0.88) + (Math.random() - 0.5) * 0.25;
        const x = car.x + fz * side - fx * 1.65, z = car.z - fx * side - fz * 1.65;
        const kick = (car.speed >= 0 ? -1 : 1) * (1 + Math.random() * 3.5), out = Math.sign(side) * Math.random() * (0.5 + car.slip * 0.4);
        st.grains.spawn(t, x, terrain.height(x, z) + 0.1, z, car.vx * 0.45 + fx * kick + fz * out, 0.8 + Math.random() * 2.4, car.vz * 0.45 + fz * kick - fx * out, 0.35 + Math.random() * 0.5, 0.02 + Math.random() * 0.03);
      }
    }
    const light = 0.05 + 0.95 * (sky?.daylight ?? 1); // couleurs en linéaire
    const scale = ctx.renderer.domElement.height / (2 * Math.tan((camera.fov * Math.PI) / 360));
    st.tracks.update(t, env.fogDensity);
    st.grains.material.uniforms.uCol.value.setRGB(0.74, 0.5, 0.24).multiplyScalar(light);
    st.grains.update(t, scale);
    st.places?.update(dt, ctx, scale);

    if (st.wind) {
      st.wind.visible = !ctx.reduced && dist < D.r + 30;
      if (st.wind.visible) {
        const u = st.wind.material.uniforms;
        camera.getWorldDirection(st.dir);
        u.uCenter.value.set(camera.position.x + st.dir.x * 16, camera.position.z + st.dir.z * 16);
        u.uTime.value = t % 600; u.uScale.value = scale; u.uFogD.value = env.fogDensity;
        u.uCol.value.setRGB(0.95, 0.7, 0.4).multiplyScalar(light);
      }
    }

    if ((st.soundT += dt) > 0.3) {
      st.soundT = 0;
      ctx.audio.ambience?.('desert_wind', 1 - smooth(D.r * 0.55, D.r + 55, dist));
    }
  },

  dispose(ctx) {
    const st = state; if (!st) return;
    state = null;
    const geos = new Set(), mats = new Set();
    for (const { mesh } of st.sets) { geos.add(mesh.geometry); mats.add(mesh.material); mesh.dispose(); }
    for (const g of geos) g.dispose();
    for (const mat of mats) { for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) mat[key]?.dispose(); mat.dispose(); }
    ctx.scene.remove(st.group, st.tracks.mesh, st.grains.points);
    st.places?.dispose();
    st.tracks.dispose(); st.grains.dispose();
    if (st.wind) { ctx.scene.remove(st.wind); st.wind.geometry.dispose(); st.wind.material.dispose(); }
    ctx.audio.ambience?.('desert_wind', 0);
  },
};
