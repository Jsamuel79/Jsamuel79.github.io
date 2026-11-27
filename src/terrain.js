// Relief : une seule fonction analytique height(x, z), utilisée par la physique de la voiture, le maillage,
// le placement des arbres et la texture de hauteur lue par l'herbe et les lucioles (une seule source de vérité).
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
export function height(x, z) { return relief(x, z, false); }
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
// out : { type: 'grass'|'sand'|'mud'|'water', grip (multiplie l'adhérence), drag (freinage de roulement, 1/s), dust: [r, v, b], water }
const _b = {};
export function surface(x, z, out = {}) {
  biome(x, z, _b); out.water = _b.water;
  if (_b.water > 0.02) { out.type = 'water'; out.grip = 0.55; out.drag = 0.6 + Math.min(_b.water, 1.2) * 2.4; out.dust = SPRAY; }
  else if (_b.desert > 0.5) { out.type = 'sand'; out.grip = 0.78; out.drag = 0.32; out.dust = SAND; }
  else if (_b.lake > 0.25) { out.type = 'mud'; out.grip = 0.7; out.drag = 0.3; out.dust = MUD; }
  else { out.type = 'grass'; out.grip = 1; out.drag = 0.11; out.dust = EARTH; }
  return out;
}
const EARTH = [0.56, 0.48, 0.38], SAND = [0.86, 0.72, 0.5], MUD = [0.3, 0.25, 0.2], SPRAY = [0.82, 0.88, 0.92];

// Pente (dérivées centrées), en m/m.
export function gradient(x, z, out = { x: 0, z: 0 }) {
  const e = 0.6;
  out.x = (height(x + e, z) - height(x - e, z)) / (2 * e);
  out.z = (height(x, z + e) - height(x, z - e)) / (2 * e);
  return out;
}
