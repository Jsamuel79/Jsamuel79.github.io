// Pièces détachées : petit corps rigide appuyé sur ses vrais sommets (pas sur sa boîte englobante).
// Au repos, la pièce est couchée sur une face stable de son enveloppe convexe et touche le sol ; elle rebondit contre les
// troncs et les rochers, flotte puis coule dans le lac, et peut se poser sur le ponton (jamais dessous).
// Aucune dépendance à la scène : le « monde » est donné par l'appelant, ce qui rend la physique testable sous node.
//   world = { ground(x, z), water(x, z) -> altitude de l'eau | null, deck(x, z) -> altitude du ponton | null,
//             deckExit(x, z, y, r) -> { x, z } (pas qui sort de dessous le ponton) | null, obstacles(x, z, fn) }
import * as THREE from 'three';
import { ConvexHull } from 'three/addons/math/ConvexHull.js';

const G = 9.81, DIRECTIONS = 160, SUBSTEP = 1 / 60;
const _v = new THREE.Vector3(), _n = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion(), _t = new THREE.Quaternion(), _qi = new THREE.Quaternion();
const DOWN = new THREE.Vector3(0, -1, 0);

// Sommets extrêmes dans des directions réparties sur la sphère : l'enveloppe de la pièce, en ~100 points.
export function supportPoints(flat, n = DIRECTIONS) {
  const picked = new Set(), golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), x = Math.cos(golden * i) * r, z = Math.sin(golden * i) * r;
    let best = -Infinity, at = 0;
    for (let k = 0; k < flat.length; k += 3) { const s = flat[k] * x + flat[k + 1] * y + flat[k + 2] * z; if (s > best) { best = s; at = k; } }
    picked.add(at);
  }
  return [...picked].map((k) => new THREE.Vector3(flat[k], flat[k + 1], flat[k + 2]));
}

// Faces de l'enveloppe sur lesquelles la pièce tient (le centre de gravité, à l'origine, se projette dans le triangle).
// down : direction locale à tourner vers le sol ; height : hauteur du centre de gravité dans cette pose.
export function restFaces(points) {
  if (points.length < 4) return [];
  const hull = new ConvexHull().setFromPoints(points), out = [];
  for (const f of hull.faces) {
    const n = f.normal, height = n.dot(f.midpoint), v = [];
    let e = f.edge;
    do { v.push(e.head().point); e = e.next; } while (e !== f.edge);
    _v.copy(n).multiplyScalar(height); // projection du centre de gravité sur le plan de la face
    const inside = v.every((a, i) => _n.subVectors(v[(i + 1) % v.length], a).cross(_d.subVectors(_v, a)).dot(n) >= -1e-5);
    if (inside) out.push({ down: n.clone(), height, area: f.area });
  }
  const area = Math.max(0, ...out.map((o) => o.area)), large = out.filter((o) => o.area >= 0.2 * area);
  const low = Math.min(...large.map((o) => o.height));
  return large.filter((o) => o.height <= low * 1.7 + 0.03);
}

// flat : positions de tous les sommets dans le repère de l'objet (mise à l'échelle comprise), position / quaternion : monde.
// opts : floats (s à la surface de l'eau), up (direction locale de la face peinte : préférée comme dessus au repos).
export function makeBody(flat, position, quaternion, vel, spin, opts = {}) {
  const com = new THREE.Vector3();
  for (let k = 0; k < flat.length; k += 3) com.x += flat[k], com.y += flat[k + 1], com.z += flat[k + 2];
  com.multiplyScalar(3 / flat.length);
  const all = new Float32Array(flat.length);
  let radius = 0;
  for (let k = 0; k < flat.length; k += 3) {
    all[k] = flat[k] - com.x; all[k + 1] = flat[k + 1] - com.y; all[k + 2] = flat[k + 2] - com.z;
    radius = Math.max(radius, Math.hypot(all[k], all[k + 1], all[k + 2]));
  }
  const hull = supportPoints(all);
  return {
    all, hull, faces: restFaces(hull), com, radius, quat: quaternion.clone(), pos: com.clone().applyQuaternion(quaternion).add(position),
    vel: vel.clone(), spin: spin.clone(), state: 'fly', face: null, calm: 0, ground: 0, wet: 0, floats: opts.floats ?? 3, up: opts.up?.clone().normalize() ?? null,
  };
}
// Position à donner à l'objet three.js (son origine n'est pas son centre de gravité).
export const objectPosition = (body, out) => out.copy(body.com).applyQuaternion(body.quat).negate().add(body.pos);

// Appui sous un point : le ponton ne porte que ce qui vient de dessus.
function support(body, world, x, z) {
  const ground = world.ground(x, z), deck = world.deck?.(x, z);
  return deck != null && body.pos.y > deck - 0.05 ? Math.max(ground, deck) : ground;
}
// De combien remonter (> 0) ou descendre (< 0) la pièce pour que son point le plus engagé touche l'appui.
export function liftOf(body, world, points = body.hull) {
  let lift = -Infinity;
  const q = body.quat, p = body.pos;
  if (points === body.all) {
    for (let k = 0; k < points.length; k += 3) {
      _v.set(points[k], points[k + 1], points[k + 2]).applyQuaternion(q);
      lift = Math.max(lift, support(body, world, p.x + _v.x, p.z + _v.z) - (p.y + _v.y));
    }
  } else {
    for (const pt of points) { _v.copy(pt).applyQuaternion(q); lift = Math.max(lift, support(body, world, p.x + _v.x, p.z + _v.z) - (p.y + _v.y)); }
  }
  return lift;
}
// Emprise du ponton (rectangle orienté, de la berge vers le large) : appui sur le dessus, sortie par le côté en dessous.
export function pierSpace(pier, { len, half }, top) {
  const local = (x, z) => ({ s: (x - pier.x) * pier.dx + (z - pier.z) * pier.dz, lat: (x - pier.x) * pier.dz - (z - pier.z) * pier.dx });
  return {
    deck(x, z) { const { s, lat } = local(x, z); return s >= 0 && s <= len && Math.abs(lat) <= half ? top : null; },
    deckExit(x, z, y, r) {
      if (y > top - 0.05) return null;
      const { s, lat } = local(x, z), over = half + r - Math.abs(lat);
      if (s < -r || s > len + r || over <= 0) return null;
      const step = Math.min(0.05, over) * (lat < 0 ? -1 : 1);
      return { x: pier.dz * step, z: -pier.dx * step };
    },
  };
}

function lowest(body) {
  let low = Infinity;
  for (const pt of body.hull) { _v.copy(pt).applyQuaternion(body.quat); low = Math.min(low, _v.y); }
  return low;
}

// Orientation visée : une face stable (la plus proche de la pose actuelle) à plat sur la normale (nx, 1, nz).
function targetQuat(body, normal, out) {
  if (!body.face) {
    _d.copy(DOWN).applyQuaternion(_qi.copy(body.quat).invert());
    let best = -Infinity;
    for (const f of body.faces) {
      const s = f.down.dot(_d) - (body.up ? 0.9 * f.down.dot(body.up) : 0); // peinture vers le ciel, sauf franc retournement
      if (s > best) { best = s; body.face = f; }
    }
    if (!body.face) body.face = { down: _d.clone() };
  }
  _d.copy(body.face.down).applyQuaternion(body.quat);
  return out.setFromUnitVectors(_d, _n.copy(normal).negate()).multiply(body.quat);
}
function groundNormal(body, world, out) {
  const e = Math.max(0.15, body.radius * 0.6), { x, z } = body.pos;
  return out.set(support(body, world, x - e, z) - support(body, world, x + e, z), 2 * e, support(body, world, x, z - e) - support(body, world, x, z + e)).normalize();
}
const UP_ = new THREE.Vector3();

function rest(body, world, normal) {
  if (normal) body.quat.copy(targetQuat(body, normal, _t));
  body.pos.y += liftOf(body, world, body.all); // dernier ajustement sur tous les sommets
  body.vel.set(0, 0, 0); body.spin.set(0, 0, 0); body.state = 'rest';
}

// Troncs et rochers : on teste les points de l'enveloppe (et le centre) contre les cercles de collision.
function bounceOff(body, world, ev) {
  if (!world.obstacles) return;
  world.obstacles(body.pos.x, body.pos.z, (c) => {
    if (c.kind === 'dock') return; // le ponton est traité à part
    const cx = body.pos.x - c.x, cz = body.pos.z - c.z, d = Math.hypot(cx, cz), r = c.kind === 'tree' ? c.r * 0.7 : c.r;
    if (d > r + body.radius) return;
    if (c.kind !== 'tree' && body.pos.y + lowest(body) > world.ground(c.x, c.z) + c.r * 1.2) return; // passe au-dessus du rocher
    const nx = d > 1e-4 ? cx / d : 1, nz = d > 1e-4 ? cz / d : 0;
    let pen = r - d;
    for (const pt of body.hull) {
      _v.copy(pt).applyQuaternion(body.quat);
      const px = cx + _v.x, pz = cz + _v.z;
      if (Math.hypot(px, pz) < r) pen = Math.max(pen, r - (px * nx + pz * nz));
    }
    if (pen <= 0) return;
    body.pos.x += nx * pen; body.pos.z += nz * pen;
    const vn = body.vel.x * nx + body.vel.z * nz;
    if (vn < 0) {
      body.vel.x -= 1.45 * vn * nx; body.vel.z -= 1.45 * vn * nz; body.spin.multiplyScalar(0.7); body.spin.y += vn * 0.6;
      if (vn < -1.5) ev.thud = Math.max(ev.thud, -vn);
    }
  });
}

function inWater(body, world) {
  const level = world.water?.(body.pos.x, body.pos.z);
  if (level == null || world.ground(body.pos.x, body.pos.z) > level - 0.04) return null;
  return body.pos.y + lowest(body) < level + (body.state === 'fly' ? 0 : 0.1) ? level : null;
}

function step(body, dt, world, ev) {
  const level = inWater(body, world);
  if (level != null && body.state === 'fly') {
    body.state = 'float'; body.wet = 0; body.face = null;
    ev.splash = Math.max(ev.splash, Math.hypot(body.vel.x, body.vel.y, body.vel.z));
    body.vel.multiplyScalar(0.35); body.spin.multiplyScalar(0.3);
  }
  if (level == null && body.state !== 'fly') { body.state = 'fly'; body.face = null; }

  const wet = body.state !== 'fly';
  if (wet) {
    body.wet += dt;
    if (body.wet > body.floats) body.state = 'sink';
    const drag = Math.exp(-1.8 * dt);
    body.vel.x *= drag; body.vel.z *= drag; body.spin.multiplyScalar(Math.exp(-3 * dt));
    // flotte à fleur d'eau (visible entre les vagues), puis s'enfonce lentement
    const vy = body.state === 'float' ? (level + 0.05 - body.pos.y) * 3 : -0.28;
    body.vel.y += (vy - body.vel.y) * (1 - Math.exp(-7 * dt));
  } else body.vel.y -= G * dt;

  body.pos.addScaledVector(body.vel, dt);
  const w = body.spin.length();
  if (w > 0.01) body.quat.premultiply(_q.setFromAxisAngle(_v.copy(body.spin).divideScalar(w), w * dt));
  if (wet) body.quat.slerp(targetQuat(body, UP_.set(0, 1, 0), _t), 1 - Math.exp(-3 * dt));

  bounceOff(body, world, ev);
  const out = world.deckExit?.(body.pos.x, body.pos.z, body.pos.y, body.radius * 0.8);
  if (out) { body.pos.x += out.x; body.pos.z += out.z; body.calm = 0; }

  const lift = liftOf(body, world);
  if (lift < -0.02) { body.calm = 0; return; } // en l'air (ou entre deux eaux)
  body.pos.y += Math.max(0, lift);
  body.ground += dt;
  if (body.vel.y < -1.6) {
    ev.thud = Math.max(ev.thud, -body.vel.y);
    body.vel.y *= -0.3; body.vel.x *= 0.7; body.vel.z *= 0.7; body.spin.multiplyScalar(0.6); body.face = null;
    return;
  }
  body.vel.y = Math.max(0, body.vel.y);
  const f = Math.exp(-4 * dt); body.vel.x *= f; body.vel.z *= f; body.spin.multiplyScalar(Math.exp(-7 * dt));
  groundNormal(body, world, UP_);
  targetQuat(body, UP_, _t);
  const off = body.quat.angleTo(_t);
  body.quat.slerp(_t, 1 - Math.exp(-6 * dt));
  body.pos.y += liftOf(body, world); // la rotation ne doit ni enfoncer ni décoller la pièce
  body.calm = Math.hypot(body.vel.x, body.vel.z) < 0.15 && off < 0.04 ? body.calm + dt : 0;
  if (body.calm > 0.25 || body.ground > 8) rest(body, world, UP_);
}

// Avance une pièce ; renvoie { thud: vitesse du choc, splash: vitesse d'entrée dans l'eau } (0 sinon).
export function stepDebris(body, dt, world) {
  const ev = { thud: 0, splash: 0 };
  const n = Math.max(1, Math.ceil(dt / SUBSTEP - 1e-6));
  for (let i = 0; i < n && body.state !== 'rest'; i++) step(body, dt / n, world, ev);
  return ev;
}
