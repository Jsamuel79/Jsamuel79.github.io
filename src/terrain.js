// Relief : une seule fonction analytique height(x, z), utilisée par la physique de la voiture, le maillage,
// le placement des arbres et la texture de hauteur lue par l'herbe et les lucioles (une seule source de vérité).
import { ROAD, ROUTE, START_S, PATHS, roadNearest, roadDistance, onAsphalt } from './road.js';

export { PATHS };
export const HALF = 230; // le terrain couvre [-230, 230] m
export const R_OPEN = 165; // zone libre ; au-delà le relief remonte en anneau de collines (frontière naturelle)
export const R_WALL = 232;

function hash2(ix, iz) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
export function vnoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x, z, oct = 4) {
  let s = 0, a = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { s += a * vnoise(x * f, z * f); f *= 2.03; a *= 0.5; }
  return s;
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const hill = (x, z, cx, cz, sigma, amp) => amp * Math.exp(-((x - cx) ** 2 + (z - cz) ** 2) / (2 * sigma * sigma));

// Bord du monde. Le pied des collines recule par endroits (anses), les versants portent des éperons et des ravines (bruit en
// crêtes), puis le relief continue de monter au-delà du terrain jouable : world.js en fait un arrière-plan de montagnes
// (jupe autour du carré), ce qui supprime l'arête nue du bord. Rien ne change à l'intérieur de R_OPEN.
function rim(x, z, r) {
  const foot = R_OPEN + 28 * smooth(0.3, 0.7, fbm(x * 0.006 + 70, z * 0.006 + 33, 2));
  const w = smooth(foot, R_WALL + 14, r);
  let h = w * w * (30 + 34 * fbm(x * 0.017 + 50, z * 0.017 + 20, 3));
  h += w * 9 * (1 - Math.abs(2 * fbm(x * 0.028 + 5, z * 0.028 + 61, 2) - 1));
  if (r > 225) {
    const m = smooth(225, 560, r), big = fbm(x * 0.0035 + 7, z * 0.0035 + 91, 3);
    const ridge = 1 - Math.abs(2 * fbm(x * 0.007 + 19, z * 0.007 + 3, 3) - 1);
    h += m * (30 + 260 * big * big * (0.4 + 0.6 * ridge));
  }
  return h;
}

// ---------------------------------------------------------------- Zones (biomes)
// Deux zones réservées dans la plaine : un lac (cuvette sous le niveau d'eau) et un désert de dunes.
// Tout le reste du code (physique, végétation, sons, modules de src/features/) lit ces constantes et biome()/surface().
export const LAKE = { x: -92, z: -28, r: 40, depth: 3.2 };   // centre, rayon de la berge, profondeur au centre (m)
export const DESERT = { x: 96, z: -58, r: 62 };              // centre, rayon ; fondu sur 22 m au bord
export const WATER_Y = -2.1;                                 // altitude de la surface du lac (plan horizontal)

function lakeW(x, z) { const d = Math.hypot(x - LAKE.x, z - LAKE.z) + (vnoise(x * 0.06 + 3, z * 0.06 + 8) - 0.5) * 9; return 1 - smooth(LAKE.r * 0.35, LAKE.r + 12, d); }
function desertW(x, z) { const d = Math.hypot(x - DESERT.x, z - DESERT.z) + (vnoise(x * 0.04 + 31, z * 0.04 + 17) - 0.5) * 16; return 1 - smooth(DESERT.r - 22, DESERT.r, d); }

// legacy = relief de la version précédente (voir heightV6)
function relief(x, z, legacy) {
  const r = Math.hypot(x, z);
  const calm = 0.2 + 0.8 * smooth(14, 55, r); // zone de départ presque plane
  let h = (fbm(x * 0.011 + 11.3, z * 0.011 + 4.7, 4) - 0.5) * 8 * calm;
  h += (fbm(x * 0.045 + 3.1, z * 0.045 + 9.4, 3) - 0.5) * 1.2 * calm; // petit détail
  // la colline ; son flanc est aplani autour du départ (la voiture démarrait sur une pente de 12 degrés)
  h += hill(x, z, 38, -52, 44, 19) * (legacy ? 1 : 0.12 + 0.88 * smooth(6, 72, r));
  h += hill(x, z, -78, 38, 30, 7);
  h += hill(x, z, 92, 72, 36, 11);
  h += hill(x, z, -40, -95, 28, 6);
  // lac : le sol est ramené vers une cuvette lisse sous le niveau d'eau
  // (large cuvette en pente douce jusqu'à la berge, puis fond sous l'eau : pas de falaise autour du lac)
  const ld = Math.hypot(x - LAKE.x, z - LAKE.z) + (vnoise(x * 0.06 + 3, z * 0.06 + 8) - 0.5) * 9;
  if (ld < LAKE.r + 60) {
    const bowl = 1 - smooth(LAKE.r - 6, LAKE.r + 60, ld);
    h += (WATER_Y + 0.6 + (h - WATER_Y) * 0.12 - h) * bowl * bowl * (3 - 2 * bowl);
    const inside = 1 - smooth(LAKE.r * 0.3, LAKE.r + 8, ld);
    h -= (LAKE.depth + 0.6) * inside;
  }
  // désert : le relief s'aplanit puis prend des dunes (crêtes dissymétriques, vent d'ouest)
  const dw = desertW(x, z);
  if (dw > 0) {
    const u = x * 0.045 + fbm(x * 0.012 + 60, z * 0.012 + 5, 2) * 3.2 + z * 0.012, f = u - Math.floor(u);
    const ridge = f < 0.72 ? f / 0.72 : (1 - f) / 0.28; // pente douce au vent, face raide sous le vent
    const dune = ridge * ridge * (3 - 2 * ridge) * (1.4 + 2.6 * vnoise(x * 0.018 + 9, z * 0.018 + 70));
    h += (h * 0.55 + dune - h) * dw;
  }
  if (r > R_OPEN) { if (legacy) { const w = smooth(R_OPEN, R_WALL, r); h += w * w * (26 + 30 * fbm(x * 0.017 + 50, z * 0.017 + 20, 3)); } else h += rim(x, z, r); }
  return h;
}
export function height(x, z) { return roadBed(x, z, relief(x, z, false)) + jumpHeight(x, z); }

// ---------------------------------------------------------------- Assise de la route
// Côté désert, la route traverse des dunes et le pied de la colline : le relief y prend le profil en long de l'axe, adouci
// (plat en travers sur la largeur de la chaussée, raccordé sur BED.blend m). C'est dans height() : sol dessiné, physique et
// placements voient la même chose. Le côté lac, presque plat, reste tel quel (rive, cabane et roseaux inchangés).
const BED = { flat: ROAD.edge + 0.4, blend: 8, from: 3, full: 17, window: 7, passes: 3 };
const OASIS = { x: 116, z: -33, r: 13.5 }; // la cuvette de l'oasis (niveau d'eau fixe) ne bouge pas
let bed = null;
function bedProfile() {
  let h = ROUTE.map((p) => relief(p.x, p.z, false));
  for (let pass = 0; pass < BED.passes; pass++) {
    h = h.map((_, i) => {
      const n = Math.min(BED.window, i, h.length - 1 - i); // fenêtre réduite aux bouts : ils gardent leur hauteur
      let sum = 0;
      for (let k = i - n; k <= i + n; k++) sum += h[k];
      return sum / (2 * n + 1);
    });
  }
  return h;
}
function profileAt(s) {
  let lo = 0, hi = ROUTE.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (ROUTE[mid].s <= s) lo = mid; else hi = mid; }
  const a = ROUTE[lo], b = ROUTE[hi];
  return bed[lo] + (bed[hi] - bed[lo]) * Math.min(1, Math.max(0, (s - a.s) / (b.s - a.s || 1)));
}
const _bq = {};
function roadBed(x, z, h) {
  const q = roadNearest(x, z, _bq);
  if (!q || q.d >= BED.flat + BED.blend || q.s <= START_S + BED.from) return h;
  const w = (1 - smooth(BED.flat, BED.flat + BED.blend, q.d)) * smooth(START_S + BED.from, START_S + BED.full, q.s) * smooth(OASIS.r, OASIS.r + 5, Math.hypot(x - OASIS.x, z - OASIS.z));
  if (w <= 0) return h;
  bed ||= bedProfile();
  return h + (profileAt(q.s) - h) * w;
}
// Pente sans l'assise : le semis du décor du désert s'en sert pour garder les mêmes tirages (comme heightV6 pour la plaine).
export function baseGradient(x, z, out = { x: 0, z: 0 }) {
  const e = 0.6;
  out.x = (relief(x + e, z, false) - relief(x - e, z, false)) / (2 * e);
  out.z = (relief(x, z + e, false) - relief(x, z - e, false)) / (2 * e);
  return out;
}

// ---------------------------------------------------------------- Anciens chemins et bosses de saut
// La route est dans road.js. Les anciens chemins de terre ne se voient plus ; leur tracé sert encore à écarter des tirages au
// hasard (arbres, décor des rives), pour que le reste du monde ne bouge pas.
const OLD_PATHS = {
  lake: smoothPath([[0, 0], [-16.3, 6.2], [-26, 8.8], [-55, 12.2], [-62, 11], [-78.7, 9.8], [-86, 9], [-102.3, 10.5]]),
  desert: smoothPath([[0, 0], [14, -10.2], [30, -22], [43, -31], [55, -37.5], [66, -43]]),
};
// Tremplins de terre. (x, z) = la crête ; yaw = sens du saut (même convention que la voiture) ; h = hauteur de la butte (m).
// Montée douce sur JUMP.up, face arrière sur JUMP.down, plat de 2 x JUMP.flat de large puis flancs jusqu'à JUMP.side.
export const JUMP = { up: 9, down: 7, flat: 2, side: 5, lip: 1.2 };
export const JUMPS = [
  { x: -29, z: 19.5, yaw: -1.72, h: 0.95 }, // au nord du chemin du lac
  { x: 10, z: 24.5, yaw: 0.9, h: 1.15 },    // prairie, entre le départ et l'est
  { x: -78, z: 23, yaw: -1.37, h: 1 },      // près du ponton
].map((j) => ({ ...j, fx: Math.sin(j.yaw), fz: Math.cos(j.yaw) }));

function smoothPath(p, n = 4) {
  const out = [];
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], d = p[Math.min(p.length - 1, i + 2)];
    for (let k = 0; k < n; k++) {
      const t = k / n;
      out.push([0, 1].map((j) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t * t)));
    }
  }
  out.push(p[p.length - 1]);
  return out;
}
// rectangle englobant : la plupart des points du monde sont écartés sans calcul
const BOX = Object.values(OLD_PATHS).flat().reduce((b, [x, z]) => [Math.min(b[0], x - 12), Math.max(b[1], x + 12), Math.min(b[2], z - 12), Math.max(b[3], z + 12)], [1e9, -1e9, 1e9, -1e9]);
// Distance (m) à l'axe de la route (99 au loin).
export const pathDistance = roadDistance;
// Distance à l'axe de l'ancien chemin le plus proche (99 à plus de 12 m de leur rectangle englobant).
export function legacyDistance(x, z) {
  if (x < BOX[0] || x > BOX[1] || z < BOX[2] || z > BOX[3]) return 99;
  let best = 99 * 99;
  for (const key in OLD_PATHS) {
    const p = OLD_PATHS[key];
    for (let i = 1; i < p.length; i++) {
      const ax = p[i - 1][0], az = p[i - 1][1], dx = p[i][0] - ax, dz = p[i][1] - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      const ex = x - ax - dx * t, ez = z - az - dz * t, d2 = ex * ex + ez * ez;
      if (d2 < best) best = d2;
    }
  }
  return Math.sqrt(best);
}
// Hauteur ajoutée par les tremplins (0 ailleurs). La butte est petite devant la maille du sol (environ 2 m) : on la lit aux
// sommets du maillage et on l'interpole comme les triangles dessinés, pour que les roues suivent exactement le sol visible.
let cell = (2 * HALF) / 220;
export function setTerrainGrid(segs) { cell = (2 * HALF) / segs; } // appelé par world.js avec la finesse du maillage
export function jumpHeight(x, z) {
  let near = false;
  for (let i = 0; i < JUMPS.length; i++) { const dx = x - JUMPS[i].x, dz = z - JUMPS[i].z; if (dx * dx + dz * dz < 200) near = true; }
  if (!near) return 0;
  const gx = (x + HALF) / cell, gz = (z + HALF) / cell, ix = Math.floor(gx), iz = Math.floor(gz), u = gx - ix, v = gz - iz;
  const x0 = ix * cell - HALF, z0 = iz * cell - HALF;
  const b = jumpShape(x0 + cell, z0), c = jumpShape(x0, z0 + cell);
  if (u + v <= 1) { const a = jumpShape(x0, z0); return a + (b - a) * u + (c - a) * v; }
  const d = jumpShape(x0 + cell, z0 + cell);
  return d + (c - d) * (1 - u) + (b - d) * (1 - v);
}
// Forme continue des buttes.
export function jumpShape(x, z) {
  let h = 0;
  for (let i = 0; i < JUMPS.length; i++) {
    const j = JUMPS[i], dx = x - j.x, dz = z - j.z;
    if (dx * dx + dz * dz > 110) continue; // au-delà de la butte (coin le plus éloigné : racine(81 + 25))
    const s = dx * j.fx + dz * j.fz, t = Math.abs(dx * j.fz - dz * j.fx);
    if (s <= -JUMP.up || s >= JUMP.down || t >= JUMP.side) continue;
    // deux cubiques raccordées : la pente à la crête (lip) est la même des deux côtés, la voiture décolle sans arête vive
    let p;
    if (s < 0) { const u = 1 + s / JUMP.up; p = u * u * (3 - 2 * u) + JUMP.lip * u * u * (u - 1); }
    else { const u = s / JUMP.down, m = (JUMP.lip * JUMP.down) / JUMP.up; p = 1 - u * u * (3 - 2 * u) + m * u * (1 - u) * (1 - u); }
    h += j.h * p * (1 - smooth(JUMP.flat, JUMP.side, t));
  }
  return h;
}
// Terre nue (0..1) : le bas-côté irrégulier de la route, et le dessus des tremplins.
export function trail(x, z) {
  let w = 0;
  const d = pathDistance(x, z);
  if (d < 6) w = 1 - smooth(ROAD.edge - 0.2, ROAD.edge + 1.3, d + (vnoise(x * 0.35, z * 0.35) - 0.5) * 1.6);
  for (let i = 0; i < JUMPS.length; i++) {
    const j = JUMPS[i], dx = x - j.x, dz = z - j.z;
    if (dx * dx + dz * dz > 196) continue;
    const s = dx * j.fx + dz * j.fz, t = Math.abs(dx * j.fz - dz * j.fx);
    w = Math.max(w, (1 - smooth(1.8, 4, t)) * smooth(-JUMP.up - 4, -JUMP.up + 1, s) * (1 - smooth(JUMP.down - 1, JUMP.down + 2, s)));
  }
  return w;
}
// Dégagement des tremplins, pour un obstacle de rayon r : large autour de la butte (une voiture sortie de travers doit pouvoir
// manœuvrer), puis un couloir jusqu'au bout du plus long saut (réception à pleine vitesse vers 70 m).
export function jumpZone(x, z, r = 0) {
  return JUMPS.some((j) => {
    const s = (x - j.x) * j.fx + (z - j.z) * j.fz, t = Math.abs((x - j.x) * j.fz - (z - j.z) * j.fx);
    return s > -18 && s < 80 && t < (s < 24 ? 8 : 6.5) + r; // 6,5 : un saut pris un peu de travers dérive d'autant
  });
}
// Vrai là où aucun arbre ne doit pousser : sur la route (et les anciens chemins) et dans le dégagement des tremplins.
export function cleared(x, z) {
  return roadDistance(x, z) < ROAD.clear + 0.8 || legacyDistance(x, z) < 4.2 || jumpZone(x, z); // les branches basses débordent d'environ 2 m
}
// Relief de la version précédente (anneau simple). Sert seulement à world.js pour garder le même tirage des arbres de la plaine.
export function heightV6(x, z) { return relief(x, z, true); }

// Zone à (x, z). Poids 0..1 (fondus aux lisières) ; id = zone dominante.
// out : { id: 'lake'|'desert'|'meadow'|'hills', lake, desert, water } ; water = profondeur d'eau en m (0 hors de l'eau).
export function biome(x, z, out = {}) {
  const lake = lakeW(x, z), desert = desertW(x, z), r = Math.hypot(x, z);
  out.lake = lake; out.desert = desert;
  out.water = lake > 0 ? Math.max(0, WATER_Y - height(x, z)) : 0;
  out.id = out.water > 0.02 ? 'lake' : desert > 0.5 ? 'desert' : r > R_OPEN + 20 ? 'hills' : 'meadow';
  return out;
}

// Type de sol à (x, z), pour la physique, les traces, les particules et les sons.
// out : { type: 'road'|'grass'|'sand'|'mud'|'water', grip (multiplie l'adhérence), drag (freinage de roulement, 1/s), dust: [r, v, b], water }
const _b = {};
export function surface(x, z, out = {}) {
  biome(x, z, _b); out.water = _b.water;
  if (_b.water > 0.02) { out.type = 'water'; out.grip = 0.55; out.drag = 0.6 + Math.min(_b.water, 1.2) * 2.4; out.dust = SPRAY; }
  else if (onAsphalt(x, z)) { out.type = 'road'; out.grip = 1.07; out.drag = 0.08; out.dust = ASPHALT; } // un peu mieux que l'herbe
  else if (_b.desert > 0.5) { out.type = 'sand'; out.grip = 0.78; out.drag = 0.32; out.dust = SAND; }
  else if (_b.lake > 0.25) { out.type = 'mud'; out.grip = 0.7; out.drag = 0.3; out.dust = MUD; }
  else { out.type = 'grass'; out.grip = 1; out.drag = 0.11; out.dust = EARTH; }
  return out;
}
const EARTH = [0.56, 0.48, 0.38], SAND = [0.86, 0.72, 0.5], MUD = [0.3, 0.25, 0.2], SPRAY = [0.82, 0.88, 0.92], ASPHALT = [0.46, 0.44, 0.41];

// Pente (dérivées centrées), en m/m.
export function gradient(x, z, out = { x: 0, z: 0 }) {
  const e = 0.6;
  out.x = (height(x + e, z) - height(x - e, z)) / (2 * e);
  out.z = (height(x, z + e) - height(x, z - e)) / (2 * e);
  return out;
}
