// Lac : règles sans rendu (géographie de la rive, physique de la barque, déroulé de la pêche). Testable sous node.

export const PIER = { angle: (105 * Math.PI) / 180, len: 9.19, half: 1.25, module: 3.39, step: 2.9 };
export const BOAT = { half: 1.7, beam: 0.45, draft: 0.19, minDepth: 0.3, maxSpeed: 2.6 };
export const STILL_SPEED = 0.35; // en dessous, on peut pêcher (m/s)

// Rive, ponton et mouillage, calculés à partir du relief (une seule source de vérité : terrain.height).
export function makeGeography(terrain) {
  const { LAKE, WATER_Y, height } = terrain;
  const depth = (x, z) => WATER_Y - height(x, z);
  const N = 144, shore = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    let r = 5; while (r < LAKE.r + 20 && depth(LAKE.x + c * r, LAKE.z + s * r) > 0) r += 0.25;
    shore[i] = r;
  }
  // rayon de la berge dans la direction a (radians, depuis le centre du lac)
  const shoreR = (a) => {
    const u = ((((a / (Math.PI * 2)) % 1) + 1) % 1) * N, i = Math.floor(u), f = u - i;
    return shore[i % N] * (1 - f) + shore[(i + 1) % N] * f;
  };
  const ox = Math.cos(PIER.angle), oz = Math.sin(PIER.angle), r0 = shoreR(PIER.angle) + 0.8;
  const pier = { x: LAKE.x + ox * r0, z: LAKE.z + oz * r0, dx: -ox, dz: -oz }; // racine sur la berge, axe vers le large
  pier.yaw = Math.atan2(pier.dx, pier.dz);
  const side = -1, rx = pier.dz * side, rz = -pier.dx * side, s = 6.6, off = PIER.half + BOAT.beam + 0.4;
  const mooring = { x: pier.x + pier.dx * s + rx * off, z: pier.z + pier.dz * s + rz * off, yaw: pier.yaw };
  return { LAKE, WATER_Y, height, depth, shoreR, pier, mooring };
}

// Point du ponton (segment) le plus proche de (x, z) : distance et direction de la sortie.
export function pierNearest(pier, x, z) {
  const s = Math.max(0, Math.min(PIER.len, (x - pier.x) * pier.dx + (z - pier.z) * pier.dz));
  const dx = x - (pier.x + pier.dx * s), dz = z - (pier.z + pier.dz * s), d = Math.hypot(dx, dz);
  return { d, s, nx: d > 1e-4 ? dx / d : pier.dz, nz: d > 1e-4 ? dz / d : -pier.dx };
}

export function makeBoat(mooring) {
  return { x: mooring.x, z: mooring.z, yaw: mooring.yaw, vx: 0, vz: 0, yawRate: 0, speed: 0, phase: 0, effort: 0, driveL: 0, driveR: 0, bumped: 0 };
}
export function resetBoat(boat, mooring) { Object.assign(boat, makeBoat(mooring)); }

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const PROBES = [[0, 1.6], [0, -1.6], [0.44, 0], [-0.44, 0], [0.3, 0.95], [-0.3, 0.95], [0.3, -0.95], [-0.3, -0.95]];

// inp = { fwd: -1..1, turn: -1..1 (+ = à gauche), hold: booléen (rames plantées) }
export function stepBoat(boat, inp, dt, geo) {
  const n = Math.max(1, Math.ceil(dt / (1 / 60))), h = dt / n;
  boat.bumped = 0;
  for (let i = 0; i < n; i++) subStep(boat, inp, h, geo);
}
function subStep(b, inp, dt, geo) {
  const fwd = clamp(inp.fwd, -1, 1), turn = clamp(inp.turn, -1, 1);
  b.driveL = clamp(fwd - turn, -1, 1); b.driveR = clamp(fwd + turn, -1, 1); // +x local = bâbord (gauche)
  const effort = Math.max(Math.abs(b.driveL), Math.abs(b.driveR));
  b.effort += (effort - b.effort) * (1 - Math.exp(-6 * dt));
  if (effort > 0.05) b.phase += dt * (2.6 + 1.6 * effort);
  const power = 0.45 + 1.1 * Math.max(0, Math.sin(b.phase)); // la poussée vient surtout pendant la passe dans l'eau
  const fx = Math.sin(b.yaw), fz = Math.cos(b.yaw), rx = fz, rz = -fx;
  let vl = b.vx * fx + b.vz * fz, vt = b.vx * rx + b.vz * rz;
  vl += fwd * (fwd > 0 ? 1.55 : 1.0) * power * dt;
  vl *= Math.exp(-(inp.hold ? 2.6 : (fwd ? 0.5 : 0.95) + 0.08 * Math.abs(vl)) * dt); // sans coup de rame, la coque s'arrête assez vite
  vt *= Math.exp(-2.4 * dt);
  vl = clamp(vl, -BOAT.maxSpeed * 0.6, BOAT.maxSpeed);
  b.yawRate += (turn * 0.85 - b.yawRate) * (1 - Math.exp(-(turn ? 2.2 : 1.4) * dt));
  b.vx = fx * vl + rx * vt; b.vz = fz * vl + rz * vt;
  b.yaw += b.yawRate * dt; b.x += b.vx * dt; b.z += b.vz * dt;
  confine(b, geo);
  b.speed = b.vx * Math.sin(b.yaw) + b.vz * Math.cos(b.yaw);
}
function push(b, nx, nz, d) { // repousse selon (nx, nz) et annule la vitesse contraire
  b.x += nx * d; b.z += nz * d;
  const vn = b.vx * nx + b.vz * nz;
  if (vn < 0) { b.vx -= 1.25 * vn * nx; b.vz -= 1.25 * vn * nz; b.bumped = Math.max(b.bumped, -vn); }
}
// La barque reste dans l'eau et ne traverse pas le ponton.
export function confine(b, geo) {
  const { LAKE, depth, pier } = geo;
  for (let pass = 0; pass < 3; pass++) {
    let moved = false;
    const fx = Math.sin(b.yaw), fz = Math.cos(b.yaw), rx = fz, rz = -fx;
    for (const [lx, lz] of PROBES) {
      const px = b.x + fx * lz + rx * lx, pz = b.z + fz * lz + rz * lx, d = depth(px, pz);
      if (d >= BOAT.minDepth) continue;
      const cx = LAKE.x - px, cz = LAKE.z - pz, l = Math.hypot(cx, cz) || 1;
      push(b, cx / l, cz / l, Math.min(0.3, 0.03 + (BOAT.minDepth - d) * 0.3)); moved = true;
    }
    const clear = PIER.half + BOAT.beam;
    for (const lz of [1.25, 0, -1.25]) {
      const p = pierNearest(pier, b.x + Math.sin(b.yaw) * lz, b.z + Math.cos(b.yaw) * lz);
      if (p.d < clear) { push(b, p.nx, p.nz, clear - p.d); moved = true; }
    }
    if (!moved) break;
  }
}
// Peut-on descendre à terre depuis ici ? (près du ponton ou de la berge, presque à l'arrêt)
export function canStepAshore(b, geo) {
  if (Math.hypot(b.vx, b.vz) > 1.2) return false;
  if (pierNearest(geo.pier, b.x, b.z).d < PIER.half + 1.6) return true;
  for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; if (geo.depth(b.x + Math.cos(a) * 4.6, b.z + Math.sin(a) * 4.6) < 0.15) return true; } // berge en pente douce : la coque touche loin du bord
  return false;
}
// Peut-on embarquer ? Voiture presque à l'arrêt (le frein à main du jeu finit de l'immobiliser), près de la barque ou (si elle est amarrée) du pied du ponton.
export function canBoard(car, boat, geo) {
  if (Math.abs(car.speed) > 2) return false;
  if (Math.hypot(car.x - boat.x, car.z - boat.z) < 9) return true;
  const moored = Math.hypot(boat.x - geo.mooring.x, boat.z - geo.mooring.z) < 3;
  return moored && Math.hypot(car.x - geo.pier.x, car.z - geo.pier.z) < 13;
}

// ---------------------------------------------------------------- Pêche
export const SPECIES = [
  { name: 'perch', min: 18, max: 36, weight: 4, deep: 1.3, tint: '#8f9e2c' },
  { name: 'roach', min: 12, max: 28, weight: 3, deep: 1.1, tint: '#c4c9cf' },
  { name: 'carp', min: 30, max: 62, weight: 2, deep: 1.5, tint: '#c78d28' },
  { name: 'trout', min: 24, max: 46, weight: 2, deep: 1, tint: '#c07a58' },
];
export function pickFish(rnd = Math.random) {
  let r = rnd() * SPECIES.reduce((s, f) => s + f.weight, 0), sp = SPECIES[0];
  for (const f of SPECIES) { r -= f.weight; if (r < 0) { sp = f; break; } }
  return { species: sp, cm: Math.round(sp.min + (sp.max - sp.min) * rnd() ** 1.4) };
}
export const TIMES = { casting: 0.9, reeling: 1.3, showing: 3.2, releasing: 0.9 };

// États : idle -> casting -> waiting -> bite -> reeling -> showing -> releasing -> idle.
// press() et update() rendent la liste des événements : cast, landed, nibble, bite, early, missed, moved, hooked, caught, release, released.
export function makeFishing({ rnd = Math.random, window = 1.25 } = {}) {
  const f = { state: 'idle', t: 0, wait: 0, nibbles: [], fish: null, count: 0, window };
  const go = (state) => { f.state = state; f.t = 0; };
  f.cancel = () => { go('idle'); f.fish = null; };
  f.press = () => {
    switch (f.state) {
      case 'idle': go('casting'); return ['cast'];
      case 'waiting': go('idle'); return ['early'];
      case 'bite': go('reeling'); return ['hooked'];
      case 'showing': if (f.t < 0.6) return []; go('releasing'); return ['release'];
      default: return [];
    }
  };
  f.update = (dt, still = true) => {
    f.t += dt;
    if (!still && (f.state === 'casting' || f.state === 'waiting' || f.state === 'bite')) { go('idle'); return ['moved']; }
    if (f.state === 'casting' && f.t >= TIMES.casting) {
      go('waiting'); f.wait = 3 + rnd() * 6;
      f.nibbles = rnd() < 0.6 ? [f.wait * (0.35 + rnd() * 0.4)] : [];
      return ['landed'];
    }
    if (f.state === 'waiting') {
      if (f.t >= f.wait) { go('bite'); return ['bite']; }
      if (f.nibbles.length && f.t >= f.nibbles[0]) { f.nibbles.shift(); return ['nibble']; }
    }
    if (f.state === 'bite' && f.t >= f.window) { go('idle'); return ['missed']; }
    if (f.state === 'reeling' && f.t >= TIMES.reeling) { go('showing'); f.fish = pickFish(rnd); f.count++; return ['caught']; }
    if (f.state === 'showing' && f.t >= TIMES.showing) { go('releasing'); return ['release']; }
    if (f.state === 'releasing' && f.t >= TIMES.releasing) { go('idle'); f.fish = null; return ['released']; }
    return [];
  };
  return f;
}
