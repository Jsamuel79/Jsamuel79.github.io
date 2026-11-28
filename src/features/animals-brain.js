// Comportement des animaux : brouter, marcher, s'arrêter, fuir la voiture. Pur (ni three ni DOM), testé par node --test.
// La voiture peut les atteindre : ils s'écartent au petit trot (dodge), assez lentement pour être rattrapés. Au contact, ils
// éclatent façon dessin animé (pop.js) ; voiture presque à l'arrêt, ils sont seulement poussés de côté (makeRoom).

// walk / run : m/s ; dodge : m/s devant la voiture ; half / radius : encombrement (segment le long du corps + rayon) ; alert : distance d'alerte (m)
export const SPECIES = {
  cow: { walk: 0.9, run: 6.5, dodge: 2.2, accel: 9, turn: 6, half: 0.95, radius: 0.45, alert: 12 },
  horse: { walk: 1.5, run: 11, dodge: 3.8, accel: 14, turn: 8, half: 1.05, radius: 0.45, alert: 17 },
  deer: { walk: 1.1, run: 12.5, dodge: 4, accel: 20, turn: 10, half: 0.6, radius: 0.28, alert: 28 },
  fox: { walk: 1.0, run: 10, dodge: 3.4, accel: 20, turn: 11, half: 0.45, radius: 0.18, alert: 19 },
  rabbit: { walk: 0.7, run: 8.5, dodge: 3.8, accel: 30, turn: 14, half: 0.15, radius: 0.16, alert: 13 },
};
export const CAR = { half: 1.45, radius: 1.02 }; // segment avant-arrière + rayon
const ROOM = 0.05; // jeu (m) gardé entre la voiture presque arrêtée et un animal

export function createAnimal(species, x, z, rand) {
  return { species, spec: SPECIES[species], x, z, homeX: x, homeZ: z, yaw: rand() * Math.PI * 2, speed: 0, state: 'graze', timer: 1 + rand() * 6, fleeT: 0, side: rand() < 0.5 ? -1 : 1, dirX: 0, dirZ: 1, aimT: 0, tx: x, tz: z, horn: false, startled: false };
}

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const TURNS = [0, 0.5, -0.5, 1.05, -1.05, 1.7, -1.7, 2.4, -2.4, Math.PI];

// Cherche, à partir du cap voulu, un cap dont le point devant soit praticable.
function steer(a, wx, wz, ahead, world) {
  const base = Math.atan2(wx, wz);
  for (let i = 0; i < TURNS.length; i++) {
    const h = base + TURNS[i] * a.side, dx = Math.sin(h), dz = Math.cos(h);
    if (world.free(a.x + dx * ahead, a.z + dz * ahead, a.spec.radius)) { a.dirX = dx; a.dirZ = dz; return true; }
  }
  return false;
}

export const HORN_RADIUS = 30; // m : portée du klaxon
// Klaxon en (x, z) : l'animal proche s'écarte un court moment (la fuite de stepAnimal l'éloigne de la voiture). Vrai s'il réagit.
export function scare(a, x, z, rand) {
  const dx = a.x - x, dz = a.z - z;
  if (dx * dx + dz * dz > HORN_RADIUS * HORN_RADIUS) return false;
  a.state = 'flee'; a.aimT = 0; a.horn = true;
  a.fleeT = Math.max(a.fleeT, 0.9 + rand() * 0.7);
  return true;
}

// car : { x, z, vx, vz, yaw } ; world : { free(x, z, radius) } ; rand : () => 0..1
export function stepAnimal(a, dt, car, world, rand) {
  const s = a.spec, rx = a.x - car.x, rz = a.z - car.z, dist = Math.hypot(rx, rz) || 1e-3, v = Math.hypot(car.vx, car.vz);
  // danger : la trajectoire de la voiture passe près de l'animal dans les prochaines secondes
  let tca = Infinity, lat = 0, ux = 0, uz = 0;
  if (v > 1) {
    ux = car.vx / v; uz = car.vz / v;
    const along = rx * ux + rz * uz;
    lat = rx * -uz + rz * ux;
    if (along > -2.5) tca = Math.max(0, along) / v;
  }
  const danger = tca < 0.9 && Math.abs(lat) < 4; // réaction tardive : on peut les avoir
  const near = dist < s.alert * (v > 2.5 ? 1 : 0.4) || dist < 5.5;
  a.startled = false;
  if (danger || near) {
    if (a.state !== 'flee') { a.state = 'flee'; a.startled = true; a.aimT = 0; }
    a.fleeT = 1.8 + rand() * 1.5;
    a.horn = false;
  }

  let target = 0;
  if (a.state === 'flee') {
    a.fleeT -= dt;
    if (a.fleeT <= 0) { a.state = 'idle'; a.timer = 1 + rand() * 2; }
    else {
      // loin du côté où l'on est déjà par rapport à la trajectoire, un peu à l'opposé de la voiture
      let wx = rx / dist, wz = rz / dist;
      if (danger) {
        if (Math.abs(lat) > 0.4) a.side = lat > 0 ? 1 : -1;
        wx = -uz * a.side * 0.6 + wx * 0.8; wz = ux * a.side * 0.6 + wz * 0.8; // en biais
      }
      a.aimT -= dt;
      if (a.aimT <= 0 || danger) { a.aimT = 0.12; steer(a, wx, wz, 2.2, world); }
      target = a.horn && !near && !danger ? s.run * 0.6 : s.dodge; // le klaxon les fait filer ; la voiture, trotter
    }
  } else {
    a.timer -= dt;
    if (a.state === 'walk') {
      const dx = a.tx - a.x, dz = a.tz - a.z, d = Math.hypot(dx, dz);
      if (d < 0.8 || a.timer <= 0) { a.state = rand() < 0.65 ? 'graze' : 'idle'; a.timer = 3 + rand() * 8; }
      else {
        a.aimT -= dt;
        if (a.aimT <= 0) { a.aimT = 0.3; if (!steer(a, dx / d, dz / d, 1.4, world)) a.timer = 0; }
        target = s.walk;
      }
    } else if (a.timer <= 0) {
      a.state = 'walk'; a.timer = 6 + rand() * 12; a.aimT = 0;
      // petite balade autour de son coin ; s'il s'en est éloigné (fuite), il y revient
      const away = Math.hypot(a.x - a.homeX, a.z - a.homeZ) > 18;
      a.tx = a.homeX + (rand() - 0.5) * (away ? 6 : 18); a.tz = a.homeZ + (rand() - 0.5) * (away ? 6 : 18);
      if (away) a.timer = 40;
    }
  }

  const fleeing = a.state === 'flee';
  a.speed += Math.max(-s.accel * dt, Math.min(s.accel * dt, target - a.speed));
  if (a.speed > 0.01) {
    const want = Math.atan2(a.dirX, a.dirZ);
    a.yaw = wrap(a.yaw + wrap(want - a.yaw) * (1 - Math.exp(-s.turn * (fleeing ? 1.4 : 0.5) * dt)));
    // en fuite le déplacement suit tout de suite le cap voulu ; au pas il suit le corps
    const hx = fleeing ? a.dirX : Math.sin(a.yaw), hz = fleeing ? a.dirZ : Math.cos(a.yaw);
    const nx = a.x + hx * a.speed * dt, nz = a.z + hz * a.speed * dt;
    if (world.free(nx, nz, s.radius) || !world.free(a.x, a.z, s.radius)) { a.x = nx; a.z = nz; }
    else { a.aimT = 0; a.speed *= 0.5; }
  }
}

// Points les plus proches de deux segments dans le plan. out : { d, px, pz (sur le 1er), qx, qz (sur le 2d) }
export function closestSegments(ax, az, bx, bz, cx, cz, dx, dz, out) {
  const ux = bx - ax, uz = bz - az, vx = dx - cx, vz = dz - cz, wx = ax - cx, wz = az - cz;
  const A = ux * ux + uz * uz, E = vx * vx + vz * vz, F = vx * wx + vz * wz, clamp = (t) => Math.max(0, Math.min(1, t));
  let s = 0, t = 0;
  if (A < 1e-9) t = E < 1e-9 ? 0 : clamp(F / E);
  else {
    const C = ux * wx + uz * wz;
    if (E < 1e-9) s = clamp(-C / A);
    else {
      const B = ux * vx + uz * vz, den = A * E - B * B;
      s = den > 1e-9 ? clamp((B * F - C * E) / den) : 0;
      t = (B * s + F) / E;
      if (t < 0) { t = 0; s = clamp(-C / A); } else if (t > 1) { t = 1; s = clamp((B - C) / A); }
    }
  }
  out.px = ax + ux * s; out.pz = az + uz * s; out.qx = cx + vx * t; out.qz = cz + vz * t;
  out.d = Math.hypot(out.px - out.qx, out.pz - out.qz);
  return out;
}

const C = { d: 0, px: 0, pz: 0, qx: 0, qz: 0 };

// Jeu (m) entre la carrosserie et l'animal ; négatif = contact. Laisse les points proches dans C.
export function gapTo(a, car) {
  const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw), hx = Math.sin(a.yaw), hz = Math.cos(a.yaw), L = a.spec.half;
  closestSegments(car.x - fx * CAR.half, car.z - fz * CAR.half, car.x + fx * CAR.half, car.z + fz * CAR.half, a.x - hx * L, a.z - hz * L, a.x + hx * L, a.z + hz * L, C);
  return C.d - CAR.radius - a.spec.radius;
}

// Voiture presque à l'arrêt contre un animal (ou revenue sur lui) : il est poussé de côté, la voiture n'est pas touchée.
export function makeRoom(a, car) {
  let gap = gapTo(a, car);
  if (gap >= ROOM) return gap;
  let nx = C.qx - C.px, nz = C.qz - C.pz, d = Math.hypot(nx, nz);
  if (d < 0.05) { nx = Math.cos(car.yaw) * a.side; nz = -Math.sin(car.yaw) * a.side; d = 1; } // superposés : sortie par le côté
  nx /= d; nz /= d;
  for (let i = 0; i < 12 && gap < ROOM - 1e-3; i++) { a.x += nx * (ROOM - gap); a.z += nz * (ROOM - gap); gap = gapTo(a, car); }
  return gap;
}
