// Lac : le rameur, modelé en code (formes lisses), assis sur le banc. Ses mains suivent des cibles (poignées des rames, canne,
// poisson), le buste accompagne le geste et il se tourne sur son banc pour pêcher. Quatre appels de dessin.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const SEAT = { x: 0, y: 0.52, z: 0.52 }; // bassin, dans le repère de la barque
export const ARM = { upper: 0.28, fore: 0.29 };
const SHOULDER = { x: 0.17, y: 0.38 };
const UP = new THREE.Vector3(0, 1, 0);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// Coude d'un bras à deux segments : de `shoulder` vers `hand`, le coude plié du côté de `pole`.
export function solveElbow(shoulder, hand, upper, fore, pole, out = new THREE.Vector3()) {
  const dir = out.subVectors(hand, shoulder), d = clamp(dir.length(), Math.abs(upper - fore) + 1e-3, upper + fore - 1e-3);
  dir.normalize();
  const along = (upper * upper - fore * fore + d * d) / (2 * d), h = Math.sqrt(Math.max(0, upper * upper - along * along));
  const side = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize();
  return out.multiplyScalar(along).add(shoulder).addScaledVector(side, h);
}

// ---------------------------------------------------------------- Formes
function paint(g, color) {
  const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv');
  return g;
}
function ball(r, x, y, z, color, sx = 1, sy = 1, sz = 1) { const g = new THREE.SphereGeometry(r, 16, 12); g.scale(sx, sy, sz); g.translate(x, y, z); return paint(g, color); }
function limb(a, b, r0, r1, color) { // membre arrondi d'un point à l'autre, effilé
  const from = new THREE.Vector3(...a), dir = new THREE.Vector3(...b).sub(from), len = dir.length();
  const pts = [];
  for (let i = 0; i <= 4; i++) { const t = (i / 4) * (Math.PI / 2); pts.push(new THREE.Vector2(Math.max(1e-4, Math.sin(t) * r0), -Math.cos(t) * r0)); }
  for (let i = 0; i <= 4; i++) { const t = (i / 4) * (Math.PI / 2); pts.push(new THREE.Vector2(Math.max(1e-4, Math.cos(t) * r1), len + Math.sin(t) * r1)); }
  const g = new THREE.LatheGeometry(pts, 14);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize())); g.translate(from.x, from.y, from.z);
  return paint(g, color);
}
function lathe(profile, color, { y = 0, sz = 1 } = {}) { const g = new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r, h)), 24); g.scale(1, 1, sz); g.translate(0, y, 0); return paint(g, color); }
function merge(list) { const g = mergeGeometries(list); for (const p of list) p.dispose(); return g; }

const SHIRT = '#d9d2bf', SLEEVE = '#cbc3ad', TROUSERS = '#37465a', SKIN = '#c98e68', HAT = '#d8bd7a', BAND = '#5a3a24', SHOE = '#2e2620', HAIR = '#33231a';

export function makeRower() {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 });
  const group = new THREE.Group(); group.name = 'lake-rower'; group.position.set(SEAT.x, SEAT.y, SEAT.z); group.rotation.y = Math.PI;
  // bassin et jambes (repère local : le rameur regarde vers +z)
  const legs = [ball(0.13, 0, 0.01, 0, TROUSERS, 1.12, 0.75, 0.9)];
  for (const s of [1, -1]) {
    legs.push(limb([s * 0.08, 0, 0.02], [s * 0.12, 0.05, 0.33], 0.085, 0.062, TROUSERS), limb([s * 0.12, 0.05, 0.33], [s * 0.11, -0.3, 0.47], 0.06, 0.044, TROUSERS),
      ball(0.055, s * 0.11, -0.33, 0.52, SHOE, 1, 0.75, 1.8));
  }
  const lower = new THREE.Mesh(merge(legs), material);
  // buste, tête et chapeau : ils pivotent autour du bassin
  const body = merge([
    lathe([[1e-3, -0.02], [0.115, 0], [0.108, 0.1], [0.125, 0.2], [0.152, 0.3], [0.158, 0.37], [0.12, 0.43], [0.05, 0.465], [1e-3, 0.47]], SHIRT, { sz: 0.7 }),
    ball(0.068, SHOULDER.x - 0.025, SHOULDER.y, 0, SHIRT), ball(0.068, -SHOULDER.x + 0.025, SHOULDER.y, 0, SHIRT),
    limb([0, 0.43, 0], [0, 0.52, 0.012], 0.042, 0.04, SKIN),
    ball(0.092, 0, 0.585, 0.015, SKIN, 0.94, 1.08, 0.98), ball(0.094, 0, 0.605, -0.008, HAIR, 0.98, 0.98, 0.95),
    ball(0.016, 0, 0.575, 0.106, SKIN), ball(0.009, 0.031, 0.595, 0.098, SHOE), ball(0.009, -0.031, 0.595, 0.098, SHOE),
    lathe([[1e-3, 0.095], [0.065, 0.088], [0.09, 0.06], [0.096, 0.02], [0.175, -0.002], [0.17, -0.01], [0.092, 0.004]], HAT, { y: 0.642 }),
    lathe([[0.098, 0.016], [0.097, 0.042]], BAND, { y: 0.642 }),
  ]);
  const upper = new THREE.Group(); upper.add(new THREE.Mesh(body, material));
  // bras : deux segments instanciés, orientés à chaque image
  const upperGeo = limb([0, 0, 0], [0, ARM.upper, 0], 0.056, 0.04, SLEEVE);
  const foreGeo = merge([limb([0, 0, 0], [0, ARM.fore - 0.02, 0], 0.037, 0.026, SKIN), ball(0.04, 0, ARM.fore, 0, SKIN, 0.95, 1.15, 0.8)]);
  const uppers = new THREE.InstancedMesh(upperGeo, material, 2), fores = new THREE.InstancedMesh(foreGeo, material, 2);
  group.add(lower, upper, uppers, fores);
  group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; } });

  const state = { yaw: Math.PI, lean: 0.1, ready: false };
  const hands = [new THREE.Vector3(), new THREE.Vector3()], goal = [new THREE.Vector3(), new THREE.Vector3()];
  const shoulder = new THREE.Vector3(), elbow = new THREE.Vector3(), pole = new THREE.Vector3(), dir = new THREE.Vector3();
  const q = new THREE.Quaternion(), m = new THREE.Matrix4(), s = new THREE.Vector3();
  function segment(mesh, i, from, to, rest) {
    dir.subVectors(to, from); const len = dir.length() || rest;
    mesh.setMatrixAt(i, m.compose(from, q.setFromUnitVectors(UP, dir.divideScalar(len)), s.set(1, len / rest, 1)));
  }
  // a, b : cibles des deux mains dans le repère de la barque (l'ordre n'importe pas) ; yaw : direction regardée
  function pose(dt, a, b, yaw, snap = false) {
    const first = snap || !state.ready;
    const turn = Math.atan2(Math.sin(yaw - state.yaw), Math.cos(yaw - state.yaw));
    state.yaw = first ? yaw : state.yaw + turn * (1 - Math.exp(-7 * dt));
    group.rotation.y = state.yaw;
    for (const [i, p] of [a, b].entries()) goal[i].set(p.x - SEAT.x, p.y - SEAT.y, p.z - SEAT.z).applyAxisAngle(UP, -state.yaw);
    const [left, right] = goal[0].x >= goal[1].x ? goal : [goal[1], goal[0]]; // la main gauche (+x) prend la cible de gauche
    const lean = clamp(((goal[0].z + goal[1].z) / 2 - 0.36) * 1.6, -0.18, 0.5);
    state.lean = first ? lean : state.lean + (lean - state.lean) * (1 - Math.exp(-12 * dt));
    upper.rotation.x = state.lean;
    const ease = first ? 1 : 1 - Math.exp(-22 * dt);
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? 1 : -1;
      hands[i].lerp(i === 0 ? left : right, ease);
      shoulder.set(side * SHOULDER.x, SHOULDER.y * Math.cos(state.lean), SHOULDER.y * Math.sin(state.lean));
      solveElbow(shoulder, hands[i], ARM.upper, ARM.fore, pole.set(side * 0.7, -0.6, -0.4), elbow);
      segment(uppers, i, shoulder, elbow, ARM.upper); segment(fores, i, elbow, hands[i], ARM.fore);
    }
    uppers.instanceMatrix.needsUpdate = true; fores.instanceMatrix.needsUpdate = true;
    state.ready = true;
  }
  return { group, material, state, hands, pose, dispose() { for (const g of [lower.geometry, body, upperGeo, foreGeo]) g.dispose(); uppers.dispose(); fores.dispose(); material.dispose(); } };
}
