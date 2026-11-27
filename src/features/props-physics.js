// Physique rigide maison des objets à bousculer : impulsions, rotation, gravité, rebond sur le relief, mise en sommeil,
// contact avec la voiture et entre objets. N'utilise de three que les maths (testé par node --test).
import { Vector3, Quaternion } from 'three';

export const GRAVITY = 9.81;
export const CAR_MASS = 1400;
const CAR_HALF_W = 0.96, CAR_HALF_L = 2.3, CAR_MID_Y = 0.72, CAR_HALF_H = 0.55;

const v = () => new Vector3();
const R = v(), P = v(), VP = v(), N = v(), T = v(), J = v(), A = v(), B = v(), C = v(), S = v(), S2 = v();
const iq = new Quaternion(), dq = new Quaternion();

// def : { mass, size: [x, y, z], com (hauteur du centre de masse depuis la base), shape: 'box' | 'cylinder' | 'cone', spheres: [[x, y, z, r]] (repère du centre de masse) }
export function makeBody(def) {
  const [sx, sy, sz] = def.size, m = def.mass, hx = sx / 2, hz = sz / 2, y0 = -def.com, y1 = sy - def.com;
  const points = [];
  if (def.shape === 'box') for (const x of [-hx, hx]) for (const y of [y0, y1]) for (const z of [-hz, hz]) points.push(new Vector3(x, y, z));
  else if (def.shape === 'cylinder') for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; for (const y of [y0, y1]) points.push(new Vector3(Math.cos(a) * hx, y, Math.sin(a) * hz)); }
  else { for (const x of [-hx, hx]) for (const z of [-hz, hz]) points.push(new Vector3(x, y0, z)); for (const [x, z] of [[0.07, 0], [-0.07, 0], [0, 0.07], [0, -0.07]]) points.push(new Vector3(x, y1, z)); }
  const spheres = def.spheres.map(([x, y, z, r]) => ({ x, y, z, r }));
  const bound = Math.max(...spheres.map((s) => Math.hypot(s.x, s.y, s.z) + s.r));
  return {
    def, mass: m, invMass: 1 / m, points, spheres, bound,
    invI: new Vector3(12 / (m * (sy * sy + sz * sz)), 12 / (m * (sx * sx + sz * sz)), 12 / (m * (sx * sx + sy * sy))),
    pos: v(), vel: v(), quat: new Quaternion(), ang: v(), asleep: true, calm: 0, hit: 0,
  };
}

// I⁻¹ (repère monde) appliqué à un vecteur
function invInertia(b, vec, out) {
  iq.copy(b.quat).invert();
  return out.copy(vec).applyQuaternion(iq).multiply(b.invI).applyQuaternion(b.quat);
}
// vitesse du point situé à r du centre de masse
const pointVelocity = (b, r, out) => out.crossVectors(b.ang, r).add(b.vel);
// inverse de la masse « vue » par une impulsion de direction n appliquée en r
function effective(b, r, n) {
  A.crossVectors(r, n); invInertia(b, A, B); C.crossVectors(B, r);
  return b.invMass + n.dot(C);
}
export function applyImpulse(b, j, r) {
  b.vel.addScaledVector(j, b.invMass);
  A.crossVectors(r, j); invInertia(b, A, B); b.ang.add(B);
}
export function wake(b) { b.asleep = false; b.calm = 0; }

const G = { x: 0, z: 0 };
// ground : { height(x, z), gradient(x, z, out) }. Retourne la violence du choc au sol (m/s) ou 0.
export function stepBody(b, dt, ground) {
  if (b.asleep) return 0;
  b.vel.y -= GRAVITY * dt;
  const speed = b.vel.length(), spin = b.ang.length();
  // freinage de l'air, plus fort pour les objets légers : un cône percuté ne traverse pas la carte
  b.vel.multiplyScalar(Math.exp(-(0.05 + (speed * 0.09) / Math.sqrt(b.mass)) * dt)); b.ang.multiplyScalar(Math.exp(-0.2 * dt));
  if (speed > 28) b.vel.multiplyScalar(28 / speed);
  if (spin > 22) b.ang.multiplyScalar(22 / spin);
  b.pos.addScaledVector(b.vel, dt);
  dq.set(b.ang.x * dt * 0.5, b.ang.y * dt * 0.5, b.ang.z * dt * 0.5, 0).multiply(b.quat);
  b.quat.x += dq.x; b.quat.y += dq.y; b.quat.z += dq.z; b.quat.w += dq.w; b.quat.normalize();

  ground.gradient(b.pos.x, b.pos.z, G);
  N.set(-G.x, 1, -G.z).normalize();
  let deepest = 0, contacts = 0, thud = 0;
  for (let i = 0; i < b.points.length; i++) {
    R.copy(b.points[i]).applyQuaternion(b.quat);
    const x = b.pos.x + R.x, z = b.pos.z + R.z, depth = ground.height(x, z) - (b.pos.y + R.y);
    if (depth <= 0) continue;
    contacts++; if (depth > deepest) deepest = depth;
    pointVelocity(b, R, VP);
    const vn = VP.dot(N);
    if (vn >= 0) continue;
    if (-vn > thud) thud = -vn;
    const jn = (-(vn < -2 ? 1.28 : 1) * vn) / effective(b, R, N);
    applyImpulse(b, J.copy(N).multiplyScalar(jn), R);
    // frottement
    pointVelocity(b, R, VP); T.copy(VP).addScaledVector(N, -VP.dot(N));
    const slide = T.length();
    if (slide > 1e-4) { T.divideScalar(slide); const jt = Math.min(0.65 * jn, slide / effective(b, R, T)); applyImpulse(b, J.copy(T).multiplyScalar(-jt), R); }
  }
  if (contacts) {
    b.pos.y += deepest * 0.85 * N.y; // sortie du sol
    b.vel.x *= Math.exp(-0.6 * dt); b.vel.z *= Math.exp(-0.6 * dt); b.ang.multiplyScalar(Math.exp(-1.4 * dt)); // résistance au roulement
    if (b.vel.lengthSq() < 0.09 && b.ang.lengthSq() < 0.5) {
      b.calm += dt;
      if (b.calm > 0.6) { b.asleep = true; b.vel.set(0, 0, 0); b.ang.set(0, 0, 0); }
    } else b.calm = Math.max(0, b.calm - dt * 0.5);
  }
  return thud > 2 ? thud : 0;
}

// car : { x, y, z, vx, vz, yaw }. Pousse l'objet, retire à la voiture la quantité de mouvement correspondante.
// Retourne l'impulsion (kg·m/s) la plus forte, 0 sans contact.
export function carContact(b, car) {
  const dx = b.pos.x - car.x, dz = b.pos.z - car.z, reach = b.bound + 2.6;
  if (dx * dx + dz * dz > reach * reach || b.pos.y - car.y > 3 || car.y - b.pos.y > 3) return 0;
  const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw), rx = fz, rz = -fx;
  let best = 0;
  for (let i = 0; i < b.spheres.length; i++) {
    const s = b.spheres[i];
    S.set(s.x, s.y, s.z).applyQuaternion(b.quat).add(b.pos);
    const ex = S.x - car.x, ez = S.z - car.z, lx = ex * rx + ez * rz, lz = ex * fx + ez * fz, ly = S.y - (car.y + CAR_MID_Y);
    const cx = Math.max(-CAR_HALF_W, Math.min(CAR_HALF_W, lx)), cz = Math.max(-CAR_HALF_L, Math.min(CAR_HALF_L, lz)), cy = Math.max(-CAR_HALF_H, Math.min(CAR_HALF_H, ly));
    let nx = lx - cx, ny = ly - cy, nz = lz - cz, d = Math.hypot(nx, ny, nz), pen = s.r - d;
    if (d >= s.r) continue;
    if (d > 1e-5) { nx /= d; ny /= d; nz /= d; }
    else if (CAR_HALF_W - Math.abs(lx) < CAR_HALF_L - Math.abs(lz)) { nx = Math.sign(lx) || 1; ny = 0; nz = 0; pen = CAR_HALF_W - Math.abs(lx) + s.r; }
    else { nx = 0; ny = 0; nz = Math.sign(lz) || 1; pen = CAR_HALF_L - Math.abs(lz) + s.r; }
    // l'objet sort de la carrosserie
    b.pos.x += (rx * nx + fx * nz) * pen; b.pos.z += (rz * nx + fz * nz) * pen; if (ny > 0) b.pos.y += ny * pen;
    N.set(rx * nx + fx * nz, Math.max(ny, 0.22), rz * nx + fz * nz).normalize(); // un peu soulevé par le pare-chocs
    R.copy(S).addScaledVector(N, -s.r).sub(b.pos);
    pointVelocity(b, R, VP); VP.x -= car.vx; VP.z -= car.vz;
    const vn = VP.dot(N);
    wake(b);
    if (vn >= 0) continue;
    const k = effective(b, R, N) + (N.x * N.x + N.z * N.z) / CAR_MASS;
    const jn = (-1.25 * vn) / k;
    applyImpulse(b, J.copy(N).multiplyScalar(jn), R);
    car.vx -= (N.x * jn) / CAR_MASS; car.vz -= (N.z * jn) / CAR_MASS;
    if (jn > best) best = jn;
  }
  return best;
}

// Contact entre deux objets (par leurs sphères). Réveille les deux s'ils se heurtent vraiment.
export function bodyContact(a, b) {
  const reach = a.bound + b.bound;
  if (a.pos.distanceToSquared(b.pos) > reach * reach) return;
  for (let i = 0; i < a.spheres.length; i++) {
    const s = a.spheres[i];
    S.set(s.x, s.y, s.z).applyQuaternion(a.quat).add(a.pos);
    for (let k = 0; k < b.spheres.length; k++) {
      const o = b.spheres[k];
      S2.set(o.x, o.y, o.z).applyQuaternion(b.quat).add(b.pos);
      const d = N.subVectors(S, S2).length(), pen = s.r + o.r - d;
      if (pen <= 0.015 || d < 1e-5) continue;
      N.divideScalar(d); // de b vers a
      const share = b.mass / (a.mass + b.mass);
      a.pos.addScaledVector(N, pen * share * 0.6); b.pos.addScaledVector(N, -pen * (1 - share) * 0.6);
      R.copy(S).addScaledVector(N, -s.r).sub(a.pos);
      P.copy(S2).addScaledVector(N, o.r).sub(b.pos);
      pointVelocity(a, R, VP); pointVelocity(b, P, T);
      const vn = VP.sub(T).dot(N);
      if (vn > -0.15) continue;
      wake(a); wake(b);
      const jn = (-1.15 * vn) / (effective(a, R, N) + effective(b, P, N));
      applyImpulse(a, J.copy(N).multiplyScalar(jn), R);
      applyImpulse(b, J.negate(), P);
      S.set(s.x, s.y, s.z).applyQuaternion(a.quat).add(a.pos);
    }
  }
}
