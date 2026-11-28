// Le tracé de la route, en un seul endroit : module pur (ni three, ni DOM, ni relief). Une seule route, du parking du ponton à
// l'oasis en passant par le départ et sous l'arche. Utilisé par le relief (terrain.js : assise, surface), le sol dessiné
// (features/road-texture.js), l'herbe et les placements (rien sur la chaussée). Tests : node --test src/features/road*.test.js
// Distances en mètres ; s = abscisse le long de la route depuis le parking du lac.

// half : demi-largeur de l'asphalte ; edge : bord extérieur de l'accotement ; clear : rien de solide plus près de l'axe ;
// parking : rayon des aires aux deux bouts ; reach : au-delà, les distances valent FAR.
export const ROAD = { half: 2.3, edge: 3.2, clear: 3.8, parking: 4.4, reach: 12 };
export const FAR = 99;

// Points de passage. Côté lac : ceux de l’ancien chemin de terre, écartés d’un mètre de l’eau (le décor semé ne bouge pas).
const LAKE_POINTS = [[-102.3, 11], [-86, 10], [-78.7, 10.5], [-62, 11.3], [-55, 12.2], [-26, 8.8], [-16.3, 6.2]];
// Côté désert : contourne la colline par l'est (l'ancien chemin la gravissait à plus de 40 %), passe sous l'arche, finit à l'oasis.
const DESERT_POINTS = [[12.5, -8.6], [25, -9], [37, 3], [49, 16], [60, 19], [68, 10], [71.5, -4], [71.5, -19], [70, -32], [72.8, -42.6], [80, -48], [87.2, -50.6], [93.5, -49], [97, -43.5], [99, -39]];

// Catmull-Rom centripète (ni boucle ni débordement quand les points sont inégalement espacés), un échantillon par mètre environ.
function spline(points) {
  const P = [points[0].map((v, k) => 2 * v - points[1][k]), ...points, points.at(-1).map((v, k) => 2 * v - points.at(-2)[k])];
  const out = [], starts = [];
  const mix = (a, b, ta, tb, t) => [0, 1].map((k) => a[k] + (b[k] - a[k]) * ((t - ta) / (tb - ta)));
  for (let i = 1; i < P.length - 2; i++) {
    const [a, b, c, d] = [P[i - 1], P[i], P[i + 1], P[i + 2]];
    const knot = (p, q) => Math.sqrt(Math.hypot(q[0] - p[0], q[1] - p[1]));
    const t1 = knot(a, b), t2 = t1 + knot(b, c), t3 = t2 + knot(c, d);
    const n = Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]));
    starts.push(out.length);
    for (let j = 0; j < n; j++) {
      const t = t1 + ((t2 - t1) * j) / n;
      const A = mix(a, b, 0, t1, t), B = mix(b, c, t1, t2, t), C = mix(c, d, t2, t3, t);
      out.push(mix(mix(A, B, 0, t2, t), mix(B, C, t1, t3, t), t1, t2, t));
    }
  }
  starts.push(out.length);
  out.push(points.at(-1));
  return { out, starts };
}

const { out: samples, starts } = spline([...LAKE_POINTS, [0, 0], ...DESERT_POINTS]);
const startIndex = starts[LAKE_POINTS.length];
samples[startIndex] = [0, 0];

export const ROUTE = [];
for (let i = 0, s = 0; i < samples.length; i++) {
  if (i) s += Math.hypot(samples[i][0] - samples[i - 1][0], samples[i][1] - samples[i - 1][1]);
  ROUTE.push({ x: samples[i][0], z: samples[i][1], s });
}
export const START_INDEX = startIndex;
export const START_S = ROUTE[startIndex].s;
export const LENGTH = ROUTE.at(-1).s;
// Les deux branches vues du départ (points [x, z]) : panneaux et repères.
export const PATHS = {
  lake: samples.slice(0, startIndex + 1).reverse(),
  desert: samples.slice(startIndex),
};
const ENDS = [ROUTE[0], ROUTE.at(-1)];

// Rectangle de la route, élargi de la portée : la plupart des points du monde sont écartés sans calcul.
export const BOUNDS = ROUTE.reduce((b, p) => ({ x0: Math.min(b.x0, p.x - ROAD.reach), x1: Math.max(b.x1, p.x + ROAD.reach), z0: Math.min(b.z0, p.z - ROAD.reach), z1: Math.max(b.z1, p.z + ROAD.reach) }), { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity });

// Grille des segments : une case connaît ceux qui passent à moins de la portée.
const CELL = 6, COLS = Math.ceil((BOUNDS.x1 - BOUNDS.x0) / CELL), ROWS = Math.ceil((BOUNDS.z1 - BOUNDS.z0) / CELL);
const grid = Array.from({ length: COLS * ROWS }, () => []);
for (let i = 1; i < ROUTE.length; i++) {
  const a = ROUTE[i - 1], b = ROUTE[i];
  const i0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - ROAD.reach - BOUNDS.x0) / CELL)), i1 = Math.min(COLS - 1, Math.floor((Math.max(a.x, b.x) + ROAD.reach - BOUNDS.x0) / CELL));
  const j0 = Math.max(0, Math.floor((Math.min(a.z, b.z) - ROAD.reach - BOUNDS.z0) / CELL)), j1 = Math.min(ROWS - 1, Math.floor((Math.max(a.z, b.z) + ROAD.reach - BOUNDS.z0) / CELL));
  for (let j = j0; j <= j1; j++) for (let k = i0; k <= i1; k++) grid[j * COLS + k].push(i);
}

// Point de l'axe le plus proche de (x, z) : out = { d : distance, side : distance signée (+ à droite en allant vers l'oasis),
// s : abscisse }. null au-delà de la portée.
export function roadNearest(x, z, out = {}) {
  if (!(x >= BOUNDS.x0 && x < BOUNDS.x1 && z >= BOUNDS.z0 && z < BOUNDS.z1)) return null;
  const cell = grid[Math.floor((z - BOUNDS.z0) / CELL) * COLS + Math.floor((x - BOUNDS.x0) / CELL)];
  let best = ROAD.reach * ROAD.reach, seg = 0, at = 0;
  for (let n = 0; n < cell.length; n++) {
    const i = cell[n], a = ROUTE[i - 1], b = ROUTE[i], dx = b.x - a.x, dz = b.z - a.z;
    let t = ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const ex = x - a.x - dx * t, ez = z - a.z - dz * t, d2 = ex * ex + ez * ez;
    if (d2 < best) { best = d2; seg = i; at = t; }
  }
  if (!seg) return null;
  const a = ROUTE[seg - 1], b = ROUTE[seg];
  out.d = Math.sqrt(best);
  out.side = (x - a.x) * (b.z - a.z) - (z - a.z) * (b.x - a.x) > 0 ? -out.d : out.d;
  out.s = a.s + (b.s - a.s) * at;
  return out;
}

const _q = {};
// Distance à l'axe, aires des deux bouts comprises (dans une aire de rayon « parking », elle reste sous « half ») ; FAR au loin.
export function roadDistance(x, z) {
  const q = roadNearest(x, z, _q);
  if (!q) return FAR;
  let d = q.d;
  for (let i = 0; i < 2; i++) d = Math.min(d, Math.max(0, Math.hypot(x - ENDS[i].x, z - ENDS[i].z) - (ROAD.parking - ROAD.half)));
  return d;
}
// Rochers du monde écartés de la route (world.js les range ici) : les semis qui évitent les rochers (désert, oasis) les
// voient encore, pour garder les mêmes tirages.
export const removedRocks = [];
export const nearRemovedRock = (x, z, room) => removedRocks.some((c) => Math.hypot(x - c.x, z - c.z) < c.r + room);
// Vrai si un objet de rayon r posé en (x, z) empiète sur la route ou sa marge.
export const onRoad = (x, z, r = 0) => roadDistance(x, z) < ROAD.clear + r;
// Sur la chaussée (pour la physique, les traces et le son).
export const onAsphalt = (x, z) => roadDistance(x, z) < ROAD.half + 0.3;

// Point et cap (convention de la voiture : avant = sin yaw, cos yaw) à l'abscisse s ; side : décalage vers la droite.
export function roadPoint(s, side = 0) {
  let i = 1;
  while (i < ROUTE.length - 1 && ROUTE[i].s < s) i++;
  const a = ROUTE[i - 1], b = ROUTE[i], t = Math.max(0, Math.min(1, (s - a.s) / (b.s - a.s || 1))), yaw = Math.atan2(b.x - a.x, b.z - a.z);
  return { x: a.x + (b.x - a.x) * t - Math.cos(yaw) * side, z: a.z + (b.z - a.z) * t + Math.sin(yaw) * side, yaw };
}
