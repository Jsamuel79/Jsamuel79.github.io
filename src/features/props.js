// Objets à bousculer : caisses, tonneaux, barrières (modèles CC0), cônes et bottes de paille (en code), avec la physique
// de props-physics.js. Un maillage instancié par sorte ; les objets au repos ne coûtent rien.
import * as THREE from 'three';
import { makeBody, stepBody, carContact, bodyContact } from './props-physics.js';
import { makeCodeProp } from './props-looks.js';
import { CONE, BALE } from './props-shapes.js';
import { START_S, roadPoint } from '../road.js';

const row = (n, step, y, r) => Array.from({ length: n }, (_, i) => [(i - (n - 1) / 2) * step, y, 0, r]);
export const TYPES = {
  cone: { file: null, mass: 3.5, size: [CONE.base, CONE.height, CONE.base], com: 0.22, shape: 'cone', rate: 1.5, spheres: [[0, -0.02, 0, 0.17], [0, 0.3, 0, 0.08]] },
  crateLong: { file: 'caisse-1', mass: 22, size: [0.53, 0.46, 1.17], com: 0.23, shape: 'box', rate: 1, spheres: [[0, 0, -0.34, 0.25], [0, 0, 0, 0.25], [0, 0, 0.34, 0.25]] },
  crateLow: { file: 'caisse-2', mass: 14, size: [0.82, 0.35, 0.41], com: 0.175, shape: 'box', rate: 1.15, spheres: row(3, 0.22, 0, 0.19) },
  barrelWood: { file: 'tonneau-bois', mass: 45, size: [0.74, 0.87, 0.76], com: 0.435, shape: 'cylinder', rate: 0.8, spheres: [[0, -0.14, 0, 0.35], [0, 0.14, 0, 0.35]] },
  barrelMetal: { file: 'tonneau-metal', mass: 24, size: [0.63, 0.93, 0.64], com: 0.465, shape: 'cylinder', rate: 0.9, spheres: [[0, -0.18, 0, 0.31], [0, 0.18, 0, 0.31]] },
  barrier: { file: 'barriere-beton', mass: 260, size: [1.56, 1.11, 0.44], com: 0.42, shape: 'box', rate: 0.6, spheres: [...row(5, 0.3, -0.2, 0.21), ...row(5, 0.3, 0.32, 0.17)] },
  bale: { file: null, mass: 20, size: BALE.size, com: 0.275, shape: 'box', rate: 0.7, spheres: row(3, 0.28, 0, 0.27) },
};

// [sorte, distance le long de la route depuis le départ (vers le désert), décalage vers la droite, cap relatif à la route].
// Tout est au bord : les cônes jalonnent la chaussée, le reste est sur l'herbe à côté (rien à moins de ROAD.clear de l'axe).
export const COURSE = [
  ['cone', 12, 4.2], ['cone', 17, -4.2], ['cone', 22, 4.2], ['cone', 27, -4.2], ['cone', 32, 4.2], ['cone', 37, -4.2], ['cone', 42, 4.2], ['cone', 42, -4.2],
  ['barrelMetal', 46, -5.6], ['barrelMetal', 46.2, -6.6], ['barrelWood', 47.4, -6], ['barrelWood', 46, 4.9],
  ['crateLong', 49.6, -5.4, 1.57], ['crateLow', 46, 6.3, 0.3], ['crateLow', 48.4, 6.5, 1.2], ['crateLong', 50, 5.3, 0.4],
  ['bale', 20, 9], ['bale', 21.6, 9.1, 0.1], ['bale', 23.2, 8.9, -0.1], ['bale', 24.8, 9.2], ['bale', 22.4, 11, 1.2], ['bale', 26.6, 10, 0.8],
  ['barrier', 22, -9, 1.35], ['barrier', 24.4, -9.4, 1.5], ['barrier', 26.8, -9.6, 1.65],
  ['cone', 20, -7.4], ['cone', 29, -7.8], ['barrelMetal', 15, -11], ['crateLong', 33, 8.5, 0.9],
];
// Place et cap d'un objet de la liste.
export const courseSpot = (ahead, side, turn = 0) => { const p = roadPoint(START_S + ahead, side); return { x: p.x, z: p.z, yaw: p.yaw + turn }; };

async function loadModel(ctx, type) {
  const def = TYPES[type];
  if (def.file) {
    try {
      const gltf = await ctx.loadGLTF(`models/${def.file}.glb`);
      let mesh = null;
      gltf.scene.updateMatrixWorld(true);
      gltf.scene.traverse((o) => { if (o.isMesh && !mesh) mesh = o; });
      if (mesh) return { geometry: mesh.geometry, material: mesh.material };
    } catch (e) { console.warn('prop model', def.file, e); return null; }
    return null;
  }
  return makeCodeProp(type);
}

// Pose un objet debout sur le relief, endormi.
export function settle(body, x, z, yaw, terrain) {
  const g = terrain.gradient(x, z, { x: 0, z: 0 });
  const up = new THREE.Vector3(0, 1, 0), n = new THREE.Vector3(-g.x, 1, -g.z).normalize();
  body.quat.setFromUnitVectors(up, n).multiply(new THREE.Quaternion().setFromAxisAngle(up, yaw));
  body.pos.set(x, terrain.height(x, z), z).addScaledVector(n, body.def.com);
  body.vel.set(0, 0, 0); body.ang.set(0, 0, 0); body.asleep = true; body.calm = 0; body.moved = false; body.dirty = true;
}

let state = null;
const M = new THREE.Matrix4(), OFF = new THREE.Vector3(), POS = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1);

function write(item) {
  const b = item.body;
  OFF.set(0, -b.def.com, 0).applyQuaternion(b.quat);
  item.set.mesh.setMatrixAt(item.index, M.compose(POS.copy(b.pos).add(OFF), b.quat, ONE));
  item.set.changed = true; b.dirty = false;
}

export default {
  name: 'props',
  async init(ctx) {
    const { scene, terrain } = ctx;
    const group = new THREE.Group(); group.name = 'props';
    const sets = {};
    await Promise.all(Object.keys(TYPES).map(async (type) => {
      const model = await loadModel(ctx, type), count = COURSE.filter((c) => c[0] === type).length;
      if (!model || !count) return;
      const mesh = new THREE.InstancedMesh(model.geometry, model.material, count);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.castShadow = true; mesh.receiveShadow = true; mesh.name = type;
      group.add(mesh);
      sets[type] = { mesh, used: 0, changed: false };
    }));

    const items = [], tint = new THREE.Color();
    for (const [type, ahead, side, turn = 0] of COURSE) {
      const set = sets[type];
      if (!set) continue;
      let { x, z, yaw } = courseSpot(ahead, side, turn);
      // décalé si un arbre ou un rocher occupe la place
      for (let t = 0; t < 8; t++) {
        let hit = null;
        ctx.colliders.query(x, z, (c) => { if (Math.hypot(x - c.x, z - c.z) < c.r + 0.8) hit = c; });
        if (!hit) break;
        const d = Math.hypot(x - hit.x, z - hit.z) || 1;
        x += ((x - hit.x) / d || 1) * 1.1; z += ((z - hit.z) / d) * 1.1;
      }
      const body = makeBody(TYPES[type]);
      settle(body, x, z, yaw, terrain);
      const item = { type, body, set, index: set.used++, home: { x, z, yaw }, sound: 0, thud: 0 };
      items.push(item);
      write(item);
      // chaque cône et chaque botte a sa propre usure : teinte légèrement différente
      if (!TYPES[type].file) set.mesh.setColorAt(item.index, tint.setScalar(0.84 + 0.16 * ((item.index * 0.618034) % 1)));
    }
    for (const set of Object.values(sets)) { set.mesh.instanceMatrix.needsUpdate = true; set.mesh.computeBoundingSphere(); set.changed = false; }
    scene.add(group);
    const st = (state = { group, sets: Object.values(sets), items, pendingReset: false, shake: 0, frustum: new THREE.Frustum(), proj: new THREE.Matrix4(), sphere: new THREE.Sphere(new THREE.Vector3(), 1.5) });
    ctx.on('reset', () => { if (state === st) st.pendingReset = true; });
    // Objet ajouté par un autre module (panneau du départ) : géométrie posée sur sa base (y = 0), def comme dans TYPES. Il se
    // renverse et revient avec R comme les autres. Ajouté à la scène même, pour être compilé avec le module qui l'apporte.
    ctx.addProp = ({ name, def, geometry, material, x, z, yaw }) => {
      if (state !== st) return false;
      const mesh = new THREE.InstancedMesh(geometry, material, 1);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.castShadow = true; mesh.receiveShadow = true; mesh.name = name;
      const set = { mesh, used: 1, changed: false }, body = makeBody(def);
      settle(body, x, z, yaw, terrain);
      const item = { type: name, body, set, index: 0, home: { x, z, yaw }, sound: 0, thud: 0 };
      st.sets.push(set); items.push(item);
      write(item); set.changed = false; mesh.computeBoundingSphere();
      scene.add(mesh);
      return true;
    };
    // les autres modules (animaux) contournent les objets
    ctx.propBlocks = (x, z, r) => {
      for (let i = 0; i < items.length; i++) { const p = items[i].body.pos, dx = x - p.x, dz = z - p.z, m = r + 0.6; if (dx * dx + dz * dz < m * m) return true; }
      return false;
    };
  },

  update(dt, ctx) {
    const st = state; if (!st) return;
    const { car, terrain, camera, colliders } = ctx, items = st.items;
    let awake = false;
    // contact avec la voiture
    for (let i = 0; i < items.length; i++) {
      const it = items[i], b = it.body;
      it.sound -= dt;
      const j = carContact(b, car);
      if (j > 0) {
        b.moved = true;
        if (j > 12) {
          hitSound(ctx, it, Math.min(1, 0.2 + j / 600));
          st.shake = Math.max(st.shake, Math.min(0.11, j / 7000));
          if (b.mass > 100 && j > 1500) ctx.emit('impact', { strength: Math.min(0.7, j / 6000), x: b.pos.x, z: b.pos.z });
        }
      }
      if (!b.asleep) awake = true;
    }
    // mouvement, par petits pas
    if (awake) {
      const n = Math.min(6, Math.max(1, Math.ceil(dt * 120))), h = Math.min(dt, 0.05) / n;
      for (let s = 0; s < n; s++) {
        for (let i = 0; i < items.length; i++) {
          const it = items[i], b = it.body;
          if (b.asleep) continue;
          b.moved = b.dirty = true;
          const thud = stepBody(b, h, terrain);
          if (thud > it.thud) it.thud = thud;
          for (let k = 0; k < items.length; k++) if (k !== i) bodyContact(b, items[k].body);
        }
      }
    }
    for (let i = 0; i < items.length; i++) {
      const it = items[i], b = it.body;
      if (it.thud > 2.5) hitSound(ctx, it, Math.min(0.6, it.thud / 14));
      it.thud = 0;
      if (!b.asleep) {
        // troncs et rochers arrêtent aussi les objets
        colliders.query(b.pos.x, b.pos.z, (c) => {
          const dx = b.pos.x - c.x, dz = b.pos.z - c.z, d = Math.hypot(dx, dz), min = c.r + 0.35;
          if (d >= min || d < 1e-4) return;
          const nx = dx / d, nz = dz / d, vn = b.vel.x * nx + b.vel.z * nz;
          b.pos.x = c.x + nx * min; b.pos.z = c.z + nz * min;
          if (vn < 0) { b.vel.x -= 1.35 * vn * nx; b.vel.z -= 1.35 * vn * nz; }
        });
      }
      if (b.dirty) write(it);
    }

    if (st.pendingReset) restore(ctx, st);

    for (let i = 0; i < st.sets.length; i++) {
      const set = st.sets[i];
      if (!set.changed) continue;
      set.changed = false; set.mesh.instanceMatrix.needsUpdate = true; set.mesh.computeBoundingSphere();
    }

    // légère secousse de caméra
    if (st.shake > 0.002) {
      if (!ctx.reduced && !ctx.state.cameraOverride) {
        const t = ctx.env.time;
        camera.position.x += Math.sin(t * 53) * st.shake * 0.6; camera.position.y += Math.sin(t * 71) * st.shake;
      }
      st.shake *= Math.exp(-9 * dt);
    }
  },

  dispose(ctx) {
    const st = state; if (!st) return;
    state = null;
    delete ctx.propBlocks; delete ctx.addProp;
    ctx.scene.remove(st.group);
    for (const { mesh } of st.sets) mesh.removeFromParent();
    for (const { mesh } of st.sets) { mesh.geometry.dispose(); mesh.material.map?.dispose(); mesh.material.normalMap?.dispose(); mesh.material.roughnessMap?.dispose(); mesh.material.metalnessMap?.dispose(); mesh.material.dispose(); mesh.dispose(); }
  },
};

function hitSound(ctx, item, volume) {
  if (item.sound > 0) return;
  item.sound = 0.18;
  const p = item.body.pos, e = ctx.camera.matrixWorld.elements, dx = p.x - ctx.camera.position.x, dz = p.z - ctx.camera.position.z, d = Math.hypot(dx, dz) || 1;
  const v = volume * Math.max(0, 1 - d / 70);
  if (v > 0.03) ctx.audio.play?.('prop_hit', { volume: v, rate: item.body.def.rate, pan: Math.max(-1, Math.min(1, (dx * e[0] + dz * e[2]) / d)) });
}

// Après « reset » : chaque objet déplacé revient à sa place dès que ni lui ni sa place ne sont en vue.
function restore(ctx, st) {
  const { camera, car, terrain } = ctx;
  camera.updateMatrixWorld();
  st.frustum.setFromProjectionMatrix(st.proj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const seen = (x, y, z) => {
    st.sphere.center.set(x, y, z);
    return Math.hypot(x - camera.position.x, z - camera.position.z) < 90 && st.frustum.intersectsSphere(st.sphere);
  };
  let waiting = false;
  for (const it of st.items) {
    const b = it.body, h = it.home;
    if (!b.moved) continue;
    if (seen(b.pos.x, b.pos.y, b.pos.z) || seen(h.x, terrain.height(h.x, h.z), h.z) || Math.hypot(h.x - car.x, h.z - car.z) < 6) { waiting = true; continue; }
    settle(b, h.x, h.z, h.yaw, terrain);
    write(it);
  }
  st.pendingReset = waiting;
}
