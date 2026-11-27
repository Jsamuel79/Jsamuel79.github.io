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

export function height(x, z) {
  const r = Math.hypot(x, z);
  const calm = 0.2 + 0.8 * smooth(14, 55, r); // zone de départ presque plane
  let h = (fbm(x * 0.011 + 11.3, z * 0.011 + 4.7, 4) - 0.5) * 8 * calm;
  h += (fbm(x * 0.045 + 3.1, z * 0.045 + 9.4, 3) - 0.5) * 1.2 * calm; // petit détail
  h += hill(x, z, 38, -52, 44, 19); // la colline
  h += hill(x, z, -78, 38, 30, 7);
  h += hill(x, z, 92, 72, 36, 11);
  h += hill(x, z, -40, -95, 28, 6);
  const w = smooth(R_OPEN, R_WALL, r);
  h += w * w * (26 + 30 * fbm(x * 0.017 + 50, z * 0.017 + 20, 3)); // anneau de collines, aux crêtes irrégulières
  return h;
}

// Pente (dérivées centrées), en m/m.
export function gradient(x, z, out = { x: 0, z: 0 }) {
  const e = 0.6;
  out.x = (height(x + e, z) - height(x - e, z)) / (2 * e);
  out.z = (height(x, z + e) - height(x, z - e)) / (2 * e);
  return out;
}
