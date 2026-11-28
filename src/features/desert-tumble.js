// Boules d'herbe sèche : physique d'une sphère légère poussée par le vent, qui roule sur les dunes, rebondit, bute contre les
// obstacles et se fait bousculer par la voiture. Fonctions pures (testées avec node --test).
import { WIND } from './desert-sites.js';

const CAR_R = 0.95, CAR_OFFS = [1.4, 0, -1.4]; // les trois cercles de la voiture (voir car.js)

export function makeWeed(x, z, r, ground) {
  return { x, y: ground(x, z) + r, z, vx: 0, vy: 0, vz: 0, r, still: 0, age: 0 };
}

// Vitesse du vent (m/s) au point (x, z) à l'instant t : rafales qui traversent le désert.
export function windSpeed(x, z, t) {
  const along = x * WIND.x + z * WIND.z, across = z * WIND.x - x * WIND.z;
  const gust = Math.sin(along * 0.07 - t * 0.9) + 0.6 * Math.sin(across * 0.11 + t * 0.37);
  return 2.6 + 1.7 * Math.max(-1, gust);
}

// ground(x, z) hauteur du sol ; wind = vitesse du vent (0 : calme, mouvement réduit). Rend la violence du choc au sol (m/s).
export function stepWeed(w, dt, ground, wind) {
  const gy = ground(w.x, w.z) + w.r * 0.85, onGround = w.y <= gy + 0.03;
  // l'air entraîne la boule ; au sol les brindilles accrochent et la freinent
  const k = Math.min(1, dt * (onGround ? 0.9 : 0.55));
  w.vx += (WIND.x * wind - w.vx) * k; w.vz += (WIND.z * wind - w.vz) * k;
  // sans vent, une boule presque arrêtée s'accroche au sable : elle ne dévale pas la dune sans fin
  if (onGround && wind === 0 && Math.hypot(w.vx, w.vz) < 1) { w.vx = 0; w.vz = 0; }
  else if (onGround) {
    const e = 0.5, sx = (ground(w.x + e, w.z) - ground(w.x - e, w.z)) / (2 * e), sz = (ground(w.x, w.z + e) - ground(w.x, w.z - e)) / (2 * e);
    w.vx -= sx * 4 * dt; w.vz -= sz * 4 * dt;
  }
  w.vy -= 8.5 * dt; w.vy *= Math.exp(-0.7 * dt);
  w.x += w.vx * dt; w.y += w.vy * dt; w.z += w.vz * dt;
  w.age += dt;
  let thud = 0;
  const floor = ground(w.x, w.z) + w.r * 0.85;
  if (w.y < floor) {
    w.y = floor;
    if (w.vy < -0.9) { thud = -w.vy; w.vy *= -0.5; } else w.vy = 0;
  }
  w.still = Math.hypot(w.vx, w.vz) < 0.4 ? w.still + dt : 0;
  // coincée alors que le vent souffle : une rafale la soulève
  if (w.still > 2.5 && wind > 1) { w.still = 0; w.vy = 3.4; w.vx += WIND.x * 1.5; w.vz += WIND.z * 1.5; }
  return thud;
}

// Obstacle rond (cercle de la grille de collisions).
export function bounceCircle(w, c) {
  const dx = w.x - c.x, dz = w.z - c.z, d = Math.hypot(dx, dz), min = c.r + w.r * 0.7;
  if (d >= min || d < 1e-4) return false;
  const nx = dx / d, nz = dz / d, vn = w.vx * nx + w.vz * nz;
  w.x = c.x + nx * min; w.z = c.z + nz * min;
  if (vn < 0) { w.vx -= 1.4 * vn * nx; w.vz -= 1.4 * vn * nz; }
  return true;
}

// car : { x, y, z, yaw, vx, vz }. La boule est très légère : la voiture ne la sent pas. Rend la vitesse du choc (m/s) ou 0.
export function carHit(w, car) {
  const dy = w.y - car.y;
  if (dy > 1.9 + w.r || dy < -1) return 0;
  const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw), min = CAR_R + w.r * 0.8;
  let best = 0;
  for (const off of CAR_OFFS) {
    const dx = w.x - (car.x + fx * off), dz = w.z - (car.z + fz * off), d = Math.hypot(dx, dz);
    if (d >= min) continue;
    const nx = d > 1e-4 ? dx / d : fz, nz = d > 1e-4 ? dz / d : -fx;
    w.x += nx * (min - d); w.z += nz * (min - d);
    const vn = (w.vx - car.vx) * nx + (w.vz - car.vz) * nz;
    if (vn >= 0) continue;
    w.vx -= 1.5 * vn * nx; w.vz -= 1.5 * vn * nz;
    w.vy = Math.max(w.vy, Math.min(6, 1.2 - vn * 0.35)); // elle s'envole
    best = Math.max(best, -vn);
  }
  return best;
}

// Replace la boule au vent du désert (elle y rentre et le retraverse). rand() dans 0..1.
export function respawn(w, desert, ground, rand) {
  const back = -(desert.r - 24) + rand() * 14, side = (rand() - 0.5) * (desert.r * 1.1);
  w.x = desert.x + WIND.x * back - WIND.z * side;
  w.z = desert.z + WIND.z * back + WIND.x * side;
  w.y = ground(w.x, w.z) + w.r + rand();
  w.vx = WIND.x * 2; w.vz = WIND.z * 2; w.vy = 0; w.still = 0; w.age = 0;
}
// Sortie du désert (ou partie trop loin) : à replacer.
export function outside(w, desert) { return !(Math.hypot(w.x - desert.x, w.z - desert.z) < desert.r - 8); }
