// Géométries du cône de chantier et de la botte de paille (base posée à y = 0). Chaque objet tient dans un seul maillage
// et une seule texture (voir props-looks.js pour le découpage des UV). Sans DOM : testé par node --test.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const random = (seed) => () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };

// ------------------------------------------------------------------ cône
export const CONE = { height: 0.75, base: 0.4, plinth: 0.045, bands: [[0.29, 0.39], [0.47, 0.54]] };
// UV : le caoutchouc occupe le bas de la texture (v < RUBBER_V), le corps le reste, proportionnellement à la hauteur
export const RUBBER_V = 0.12;
export const coneV = (y) => 0.15 + 0.85 * Math.min(1, Math.max(0, (y - CONE.plinth) / (CONE.height - CONE.plinth)));

const radiusAt = (y) => 0.131 + (0.038 - 0.131) * ((y - 0.1) / (0.735 - 0.1));

function coneProfile() {
  const P = [[0.168, CONE.plinth - 0.004], [0.166, 0.058], [0.15, 0.066], [0.139, 0.08], [radiusAt(0.1), 0.1]];
  // les bandes rétroréfléchissantes sont des manchons très légèrement en relief
  for (const [a, b] of CONE.bands) P.push([radiusAt(a - 0.004), a - 0.004], [radiusAt(a) + 0.0025, a], [radiusAt((a + b) / 2) + 0.0025, (a + b) / 2], [radiusAt(b) + 0.0025, b], [radiusAt(b + 0.004), b + 0.004]);
  P.push([radiusAt(0.65), 0.65], [radiusAt(0.725), 0.725], [0.037, 0.744], [0.032, 0.75], [0.026, 0.748], [0.023, 0.73], [0.021, 0.7]);
  return P;
}

function roundedSquare(half, r) {
  const s = new THREE.Shape();
  s.moveTo(-half + r, -half);
  s.lineTo(half - r, -half); s.quadraticCurveTo(half, -half, half, -half + r);
  s.lineTo(half, half - r); s.quadraticCurveTo(half, half, half - r, half);
  s.lineTo(-half + r, half); s.quadraticCurveTo(-half, half, -half, half - r);
  s.lineTo(-half, -half + r); s.quadraticCurveTo(-half, -half, -half + r, -half);
  return s;
}

export function coneGeometry(segments = 28) {
  const profile = coneProfile();
  const body = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments);
  const uv = body.attributes.uv, pos = body.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setY(i, coneV(pos.getY(i)));

  const bevel = 0.008;
  const base = new THREE.ExtrudeGeometry(roundedSquare(CONE.base / 2 - bevel, 0.045), { depth: CONE.plinth - 2 * bevel, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 5 });
  base.rotateX(-Math.PI / 2); base.translate(0, bevel, 0);
  const bp = base.attributes.position, buv = base.attributes.uv;
  for (let i = 0; i < buv.count; i++) buv.setXY(i, bp.getX(i) / CONE.base + 0.5, RUBBER_V * (0.05 + 0.9 * (bp.getZ(i) / CONE.base + 0.5)));
  base.clearGroups();

  const out = mergeGeometries([body.toNonIndexed(), base]);
  body.dispose(); base.dispose();
  out.computeBoundingBox(); out.computeBoundingSphere();
  return out;
}

// ------------------------------------------------------------------ botte de paille
export const BALE = { size: [1.1, 0.55, 0.6], twines: [-0.15, 0.15] };
// UV : grands côtés u < 0,7 ; bouts coupés u > 0,7 ; ficelles v < TWINE_V
export const TWINE_V = 0.07;

// bruit lisse et déterministe de la position : les arêtes partagées entre faces restent jointes
const bump = (x, y, z) => Math.sin(x * 23.1 + y * 11.7 + z * 5.3) * 0.5 + Math.sin(x * 7.9 - y * 29.3 + z * 17.1) * 0.3 + Math.sin(x * 41.7 + y * 3.1 - z * 37.9) * 0.2;
const pinch = (z) => BALE.twines.reduce((s, t) => s + Math.exp(-(((z - t) / 0.028) ** 2)), 0);

// point de la botte (repère centré) à partir d'un point de la boîte exacte
function shape(v) {
  const [sx, sy, sz] = BALE.size, r = 0.07;
  const inner = new THREE.Vector3(Math.max(-sx / 2 + r, Math.min(sx / 2 - r, v.x)), Math.max(-sy / 2 + r, Math.min(sy / 2 - r, v.y)), Math.max(-sz / 2 + r, Math.min(sz / 2 - r, v.z)));
  const n = v.clone().sub(inner);
  if (n.lengthSq() < 1e-10) n.set(0, 1, 0);
  n.normalize();
  const out = inner.addScaledVector(n, r);
  out.addScaledVector(n, 0.014 * bump(v.x, v.y, v.z));
  // les ficelles serrent la paille autour de la longueur
  const p = 0.022 * pinch(v.z);
  out.x -= Math.sign(v.x) * p * Math.max(0, Math.abs(n.x));
  out.y -= Math.sign(v.y) * p * Math.max(0, Math.abs(n.y));
  return out;
}

// normales moyennées par position : pas de couture visible entre les faces de la boîte
function weldNormals(g) {
  const p = g.attributes.position, n = g.attributes.normal, sum = new Map();
  const key = (i) => `${Math.round(p.getX(i) * 2000)},${Math.round(p.getY(i) * 2000)},${Math.round(p.getZ(i) * 2000)}`;
  for (let i = 0; i < p.count; i++) {
    const k = key(i), s = sum.get(k) ?? sum.set(k, new THREE.Vector3()).get(k);
    s.x += n.getX(i); s.y += n.getY(i); s.z += n.getZ(i);
  }
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { v.copy(sum.get(key(i))).normalize(); n.setXYZ(i, v.x, v.y, v.z); }
}

function baleBlock() {
  const [sx, sy, sz] = BALE.size;
  const g = new THREE.BoxGeometry(sx, sy, sz, 16, 8, 20);
  const p = g.attributes.position, uv = g.attributes.uv, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const o = shape(v); p.setXYZ(i, o.x, o.y, o.z); }
  // faces dans l'ordre +x, -x, +y, -y, +z, -z : les deux premières sont les bouts coupés
  for (let f = 0; f < g.groups.length; f++) {
    const { start, count } = g.groups[f], done = new Set();
    for (let k = start; k < start + count; k++) {
      const i = g.index.getX(k);
      if (done.has(i)) continue;
      done.add(i);
      const u = uv.getX(i), w = TWINE_V + 0.01 + (0.99 - TWINE_V) * uv.getY(i);
      uv.setXY(i, f < 2 ? 0.705 + u * 0.29 : u * 0.695, w);
    }
  }
  g.clearGroups();
  g.computeVertexNormals(); weldNormals(g);
  return g;
}

function twine(z) {
  const [sx, sy] = BALE.size, pts = [], v = new THREE.Vector3();
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let c = 0; c < 4; c++) {
    const a = corners[c], b = corners[(c + 1) % 4], steps = 10;
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      v.set(((a[0] + (b[0] - a[0]) * t) * sx) / 2, ((a[1] + (b[1] - a[1]) * t) * sy) / 2, z);
      const o = shape(v);
      o.x *= 1.008; o.y *= 1.015;
      pts.push(o);
    }
  }
  const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 80, 0.007, 4, true);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i), TWINE_V * (0.15 + 0.7 * uv.getY(i)));
  return g;
}

// brins qui dépassent : triangles effilés
function stalks(count, seed) {
  const r = random(seed), [sx, sy, sz] = BALE.size, P = [], N = [], U = [];
  const v = new THREE.Vector3(), n = new THREE.Vector3(), dir = new THREE.Vector3(), side = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    const face = Math.floor(r() * 5); // pas le dessous
    const a = r() - 0.5, b = r() - 0.5;
    if (face === 0) { v.set(sx / 2, a * sy, b * sz); n.set(1, 0, 0); }
    else if (face === 1) { v.set(-sx / 2, a * sy, b * sz); n.set(-1, 0, 0); }
    else if (face === 2) { v.set(a * sx, sy / 2, b * sz); n.set(0, 1, 0); }
    else if (face === 3) { v.set(a * sx, b * sy, sz / 2); n.set(0, 0, 1); }
    else { v.set(a * sx, b * sy, -sz / 2); n.set(0, 0, -1); }
    const from = shape(v), len = 0.035 + r() * (face < 2 ? 0.075 : 0.055);
    // sur les bouts les brins sortent droit ; sur les côtés ils restent presque couchés
    dir.set((r() - 0.5) * 2, (r() - 0.5) * 1.4, (r() - 0.5) * 1.2).addScaledVector(n, face < 2 ? 1.6 : 0.45).normalize();
    side.crossVectors(dir, n);
    if (side.lengthSq() < 1e-4) side.set(0, 0, 1);
    side.normalize().multiplyScalar(0.0035);
    const tip = from.clone().addScaledVector(dir, len);
    tip.y = Math.max(tip.y, -sy / 2);
    P.push(from.x - side.x, from.y - side.y, from.z - side.z, from.x + side.x, from.y + side.y, from.z + side.z, tip.x, tip.y, tip.z);
    for (let k = 0; k < 3; k++) N.push(n.x, n.y, n.z);
    const u = r() * 0.65, w = 0.2 + r() * 0.7;
    U.push(u, w, u + 0.004, w, u + 0.002, w + 0.03);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  return g;
}

export function baleGeometry() {
  const parts = [baleBlock().toNonIndexed(), ...BALE.twines.map((z) => twine(z).toNonIndexed()), stalks(220, 5)];
  const out = mergeGeometries(parts);
  for (const g of parts) g.dispose();
  out.translate(0, BALE.size[1] / 2, 0);
  out.computeBoundingBox(); out.computeBoundingSphere();
  return out;
}
