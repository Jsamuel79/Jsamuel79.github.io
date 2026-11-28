// Géométries du désert, construites en code : grès (arche, mesa, aiguille, murs, puits, cairns), palmiers, herbes,
// boules sèches, coffre. Aucun DOM : testé avec node --test.
import * as THREE from 'three';
import { vnoise } from '../terrain.js';
import { rng } from './desert-layout.js';
import { ARCH, WALLS, WELL, mesaRadius } from './desert-sites.js';

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const srgb = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
const noise3 = (x, y, z) => (vnoise(x + y * 0.71, z - y * 0.43) + vnoise(z * 1.31 + 17, y + x * 0.29)) / 2;

// Soupe de triangles : positions, couleurs, UV projetés selon la face, souplesse au vent. Normales par face (arêtes vives).
export class Soup {
  constructor() { this.pos = []; this.col = []; this.sway = []; this.uvs = []; }
  tri(a, b, c, ca, cb = ca, cc = ca, sa = 0, sb = sa, sc = sa) {
    this.pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    this.col.push(ca.r, ca.g, ca.b, cb.r, cb.g, cb.b, cc.r, cc.g, cc.b);
    this.sway.push(sa, sb, sc);
    this.uvs.push(a.uv, b.uv, c.uv); // coordonnées imposées (en mètres), sinon projection selon la face
  }
  quad(a, b, c, d, color, color2 = color, s1 = 0, s2 = s1) {
    this.tri(a, b, c, color, color, color2, s1, s1, s2); this.tri(a, c, d, color, color2, color2, s1, s2, s2);
  }
  get triangles() { return this.pos.length / 9; }
  // uvScale > 0 : coordonnées de texture par projection sur le plan le plus face au triangle (en mètres)
  // cliff : grande roche — attribut « band » (bancs dessinés par pixel dans le matériau), teinte de sommet réduite au grain,
  // normales adoucies sauf aux arêtes franches (ressauts, bord du plateau).
  geometry(uvScale = 0, cliff = false) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    geo.setAttribute('sway', new THREE.Float32BufferAttribute(this.sway, 1));
    geo.computeVertexNormals();
    if (uvScale) {
      const p = geo.attributes.position.array, n = geo.attributes.normal.array, uv = new Float32Array((p.length / 3) * 2);
      for (let i = 0; i < p.length / 3; i++) {
        const ax = Math.abs(n[i * 3]), ay = Math.abs(n[i * 3 + 1]), az = Math.abs(n[i * 3 + 2]);
        const [u, v] = this.uvs[i] ?? (ay > ax && ay > az ? [p[i * 3], p[i * 3 + 2]] : ax > az ? [p[i * 3 + 2], p[i * 3 + 1]] : [p[i * 3], p[i * 3 + 1]]);
        uv[i * 2] = u * uvScale; uv[i * 2 + 1] = v * uvScale;
      }
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    }
    if (cliff) {
      const p = this.pos, band = new Float32Array(p.length / 3), col = geo.attributes.color.array;
      for (let i = 0; i < band.length; i++) {
        const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
        band[i] = bandAt(x, y, z);
        col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = 0.86 + 0.28 * noise3(x * 0.9, y * 0.9, z * 0.9);
      }
      geo.setAttribute('band', new THREE.BufferAttribute(band, 1));
      soften(geo); // après les UV : la projection se choisit sur la normale de la face
    }
    geo.computeBoundingSphere(); geo.computeBoundingBox();
    return geo;
  }
}

// ---------------------------------------------------------------- Grès
// Strates horizontales : la même suite de bancs sur tous les rochers, ondulée par un bruit.
// (la texture de roche est déjà brun orangé : les bancs restent pâles, sinon le grès vire au rouge sombre)
const STRATA = [srgb(0.92, 0.82, 0.74), srgb(0.86, 0.71, 0.62), srgb(0.98, 0.93, 0.86), srgb(0.73, 0.62, 0.56), srgb(0.9, 0.79, 0.68), srgb(1, 0.99, 0.95), srgb(0.82, 0.67, 0.59)];
const bandAt = (x, y, z) => y * 0.78 + vnoise(x * 0.12 + 4, z * 0.12 + 9) * 1.5;
// Les mêmes bancs pour le matériau des grandes roches (desert-places.js) : couleur du banc d'après l'attribut « band ».
export const STRATA_GLSL = `vec3[${STRATA.length}](${STRATA.map((c) => `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`).join(', ')})`;
// Normales adoucies : en chaque point, moyenne (pondérée par l'aire) des faces voisines à moins de ~60° de la face du sommet.
// Les facettes du bruit disparaissent, les ressauts et le bord du plateau restent francs. Même nombre de sommets : coût GPU nul.
export function soften(geo, crease = 0.5) {
  const p = geo.attributes.position.array, n = geo.attributes.normal.array, count = p.length / 3;
  const area = new Float32Array(count), at = new Map(), out = new Float32Array(n.length);
  for (let i = 0; i < count; i += 3) {
    const ax = p[i * 3 + 3] - p[i * 3], ay = p[i * 3 + 4] - p[i * 3 + 1], az = p[i * 3 + 5] - p[i * 3 + 2];
    const bx = p[i * 3 + 6] - p[i * 3], by = p[i * 3 + 7] - p[i * 3 + 1], bz = p[i * 3 + 8] - p[i * 3 + 2];
    area[i] = area[i + 1] = area[i + 2] = Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx);
  }
  for (let i = 0; i < count; i++) {
    const key = `${Math.round(p[i * 3] * 500)},${Math.round(p[i * 3 + 1] * 500)},${Math.round(p[i * 3 + 2] * 500)}`;
    if (!at.has(key)) at.set(key, []);
    at.get(key).push(i);
  }
  for (const group of at.values()) for (const i of group) {
    let x = 0, y = 0, z = 0;
    for (const j of group) {
      if (n[i * 3] * n[j * 3] + n[i * 3 + 1] * n[j * 3 + 1] + n[i * 3 + 2] * n[j * 3 + 2] < crease) continue;
      x += n[j * 3] * area[j]; y += n[j * 3 + 1] * area[j]; z += n[j * 3 + 2] * area[j];
    }
    const l = Math.hypot(x, y, z);
    if (l > 1e-9) { out[i * 3] = x / l; out[i * 3 + 1] = y / l; out[i * 3 + 2] = z / l; } else { out[i * 3] = n[i * 3]; out[i * 3 + 1] = n[i * 3 + 1]; out[i * 3 + 2] = n[i * 3 + 2]; }
  }
  n.set(out); geo.attributes.normal.needsUpdate = true;
  return geo;
}
function strata(p, light = 1) {
  const band = bandAt(p.x, p.y, p.z);
  const i = Math.floor(band), f = band - i, at = (k) => STRATA[(((k * 3) % STRATA.length) + STRATA.length) % STRATA.length];
  return at(i).clone().lerp(at(i + 1), smooth(0.8, 1, f)).multiplyScalar(light * (0.88 + 0.24 * noise3(p.x * 0.9, p.y * 0.9, p.z * 0.9)));
}
// Relie deux anneaux de même longueur. Les faces regardent vers l'extérieur quand les anneaux tournent de x vers z en montant.
// Anneaux dépliés (uv posés sur les points) : la texture suit la roche sans cassure d'une facette à l'autre ; le dernier point
// d'un anneau répète le premier avec ses propres coordonnées.
function rings(soup, a, b, shade = 1) {
  for (let i = 0; i < a.length; i++) {
    const j = (i + 1) % a.length;
    const aj = j === 0 && a[0].seam ? a[0].seam : a[j], bj = j === 0 && b[0].seam ? b[0].seam : b[j];
    soup.tri(a[i], b[i], bj, strata(a[i], shade), strata(b[i], shade), strata(bj, shade));
    soup.tri(a[i], bj, aj, strata(a[i], shade), strata(bj, shade), strata(aj, shade));
  }
}
// Pose les coordonnées dépliées : u le long de l'anneau (de 0 à width), v donné.
function unwrap(ring, width, v) {
  ring.forEach((p, i) => { p.uv = [(i / ring.length) * width, v]; });
  const seam = ring[0].clone(); seam.uv = [width, v]; ring[0].seam = seam;
  return ring;
}

// Bloc de grès irrégulier (icosaèdre déformé), posé en (x, y, z).
export function addBoulder(soup, x, y, z, sx, sy, sz, seed, detail = 0) {
  const ico = new THREE.IcosahedronGeometry(1, detail), p = ico.attributes.position, v = [V(), V(), V()];
  const yaw = seed * 1.7, c = Math.cos(yaw), s = Math.sin(yaw);
  for (let i = 0; i < p.count; i += 3) {
    for (let k = 0; k < 3; k++) {
      const ox = p.getX(i + k), oy = p.getY(i + k), oz = p.getZ(i + k);
      const bump = 0.72 + 0.56 * noise3(ox * 1.7 + seed, oy * 1.7, oz * 1.7 + seed);
      const lx = ox * bump * sx, lz = oz * bump * sz;
      v[k] = V(x + lx * c + lz * s, y + oy * bump * sy, z - lx * s + lz * c);
    }
    soup.tri(v[0], v[1], v[2], strata(v[0]), strata(v[1]), strata(v[2]));
  }
  ico.dispose();
}

// Mesa ou aiguille : anneaux empilés suivant mesaRadius, dessus plat un peu bombé. base : altitude du pied (y = 0).
export function mesaGeometry(spec, base, around = spec.r > 4 ? 52 : 26) {
  const soup = new Soup();
  const levels = [-0.3, 0, 0.05, 0.11, 0.17, 0.22, 0.29, 0.36, 0.42, 0.46, 0.52, 0.59, 0.66, 0.7, 0.76, 0.81, 0.845, 0.87, 0.91, 0.955, 1];
  const at = (i, t) => {
    const a = (i / around) * Math.PI * 2, y = t * spec.h;
    const talus = 1 + 1.4 * (1 - smooth(0.15, 0.25, t));
    const rough = (noise3(Math.cos(a) * spec.r * 0.8, y * 1.3, Math.sin(a) * spec.r * 0.8) - 0.5) * Math.min(0.7, spec.r * 0.12) * talus;
    const r = mesaRadius(spec, a, Math.min(1, Math.max(0, t))) + rough;
    const top = t >= 1 ? (vnoise(a * 3 + spec.seed, 2) - 0.5) * 0.7 : 0;
    return V(spec.x + Math.cos(a) * r, base + y + top, spec.z + Math.sin(a) * r);
  };
  // Texture : un nombre entier de répétitions autour de la roche (pas de couture), et v qui suit la longueur réelle du profil
  // (pas d'étirement sur l'éboulis ni sur les ressauts).
  const UV = 0.16, width = Math.max(1, Math.round(2 * Math.PI * spec.r * UV)) / UV;
  let run = 0;
  const grid = levels.map((t, k, all) => {
    const ring = Array.from({ length: around }, (_, i) => at(i, t));
    if (k) { const below = Array.from({ length: around }, (_, i) => at(i, all[k - 1])); run += ring.reduce((sum, p, i) => sum + p.distanceTo(below[i]), 0) / around; }
    return unwrap(ring, width, run);
  });
  for (let k = 0; k + 1 < grid.length; k++) rings(soup, grid[k], grid[k + 1], levels[k] < 0.1 ? 0.94 : 1);
  // dessus (texture à plat)
  const top = grid[grid.length - 1].map((p) => p.clone()), mid = top.map((p) => V(lerp(p.x, spec.x, 0.55), base + spec.h + 0.45 + (vnoise(p.x, p.z) - 0.5) * 0.6, lerp(p.z, spec.z, 0.55)));
  rings(soup, top, mid, 1.05);
  const crown = V(spec.x, base + spec.h + 0.7, spec.z);
  for (let i = 0; i < around; i++) soup.tri(mid[i], crown, mid[(i + 1) % around], strata(mid[i]), strata(crown), strata(mid[(i + 1) % around]));
  // blocs éboulés au pied
  const r = rng(spec.seed * 97);
  for (let i = 0; i < Math.round(spec.r * 2); i++) {
    const a = r() * Math.PI * 2;
    if (spec.glyph && Math.abs(Math.atan2(Math.sin(a - 0.2), Math.cos(a - 0.2))) < 0.75) continue; // la face peinte reste dégagée
    const d = mesaRadius(spec, a, 0.04) + r() * 0.5, s = (0.35 + r() * 0.7) * Math.min(1, spec.r / 5);
    const x = spec.x + Math.cos(a) * d, z = spec.z + Math.sin(a) * d;
    addBoulder(soup, x, (spec.ground?.(x, z) ?? base) + s * 0.25, z, s, s * 0.7, s * 0.9, i + spec.seed);
  }
  // pierraille : petits éclats serrés contre le pied (même règle de distance que les blocs, plus petits : rien ne dépasse davantage)
  const g = rng(spec.seed * 131);
  for (let i = 0; i < Math.round(spec.r * 2.2); i++) {
    const a = g() * Math.PI * 2, d = mesaRadius(spec, a, 0.04) + (g() - 0.4) * 0.5, s = (0.14 + g() * 0.24) * Math.min(1, spec.r / 4);
    if (spec.glyph && Math.abs(Math.atan2(Math.sin(a - 0.2), Math.cos(a - 0.2))) < 0.75) continue;
    const x = spec.x + Math.cos(a) * d, z = spec.z + Math.sin(a) * d;
    addBoulder(soup, x, (spec.ground?.(x, z) ?? base) + s * 0.2, z, s, s * 0.6, s * 0.85, i * 3 + spec.seed);
  }
  return soup.geometry(UV, true);
}

// Arche : section arrondie balayée le long d'un cintre ; les pieds descendent sous le sable. base : sol au milieu du passage.
export function archGeometry(base, arch = ARCH, along = 52, around = 18) {
  const soup = new Soup(), S = arch.span / 2, H = arch.height;
  const spine = [];
  for (const y of [-5, -2.4, -0.7]) spine.push({ x: -S, y });
  for (let i = 0; i <= along; i++) {
    const phi = (i / along) * Math.PI, c = Math.cos(phi);
    spine.push({ x: -S * Math.sign(c) * Math.abs(c) ** 0.62, y: H * Math.max(0, Math.sin(phi)) ** 0.72 + (vnoise(i * 0.17, 8) - 0.5) * 0.5 * Math.sin(phi) });
  }
  for (const y of [-0.7, -2.4, -5]) spine.push({ x: S, y });
  const cy = Math.cos(arch.yaw), sy = Math.sin(arch.yaw);
  const world = (lx, ly, lz) => V(arch.x + lx * cy + lz * sy, base + ly, arch.z - lx * sy + lz * cy);
  const ring = spine.map((p, i) => {
    const a = spine[Math.max(0, i - 1)], b = spine[Math.min(spine.length - 1, i + 1)];
    const tx = b.x - a.x, ty = b.y - a.y, l = Math.hypot(tx, ty) || 1, nx = -ty / l, ny = tx / l; // normale vers l'extérieur du cintre
    const high = Math.min(1, Math.max(0, p.y / H)), flare = 0.75 * Math.exp(-Math.max(0, p.y) / 1.4);
    const w = lerp(1.65, 1.15, high) + flare, d = lerp(1.85, 1.3, high) + flare * 0.6;
    return Array.from({ length: around }, (_, k) => {
      const th = (k / around) * Math.PI * 2, c = Math.cos(th), s = Math.sin(th);
      const u = Math.sign(c) * Math.abs(c) ** 0.65 * w, v = Math.sign(s) * Math.abs(s) ** 0.65 * d;
      const q = world(p.x + nx * u, p.y + ny * u, v);
      const band = q.y * 0.78 + vnoise(q.x * 0.12 + 4, q.z * 0.12 + 9) * 1.5, ledge = Math.floor(band * 2) % 2 ? 0.09 : -0.05; // bancs saillants
      const bump = 1 + (noise3(q.x * 0.55, q.y * 0.55, q.z * 0.55) - 0.5) * 0.65 + (noise3(q.x * 1.8 + 9, q.y * 1.8, q.z * 1.8) - 0.5) * 0.25 + ledge;
      return world(p.x + nx * u * bump, p.y + ny * u * bump, v * bump);
    });
  });
  // la section tourne dans le sens inverse des anneaux de mesa : anneaux pris à rebours, puis dépliés le long du cintre
  let length = 0;
  const flat = ring.map((r, i) => {
    if (i) length += Math.hypot(spine[i].x - spine[i - 1].x, spine[i].y - spine[i - 1].y);
    return unwrap(r.slice().reverse(), 10, length);
  });
  for (let i = 0; i + 1 < flat.length; i++) rings(soup, flat[i], flat[i + 1]);
  const r = rng(5);
  for (const side of [-1, 1]) for (let i = 0; i < 6; i++) {
    const s = 0.3 + r() * 0.65, lx = side * (S + r() * 2.6), lz = (r() - 0.5) * 6;
    const q = world(lx, 0, lz);
    addBoulder(soup, q.x, (arch.ground?.(q.x, q.z) ?? base) + s * 0.2, q.z, s, s * 0.7, s * 0.9, i + side * 3);
  }
  return soup.geometry(0.2, true);
}

// Pierre de taille usée : boîte aux coins déplacés.
function addBlock(soup, center, along, w, h, d, seed, shade = 1) {
  const r = rng(seed), side = V(-along.z, 0, along.x);
  const c = [];
  for (const y of [-1, 1]) for (const [a, s] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const j = () => 1 - r() * 0.16;
    c.push(center.clone().addScaledVector(along, (a * w * j()) / 2).addScaledVector(side, (s * d * j()) / 2).add(V(0, (y * h * j()) / 2, 0)));
  }
  const tone = srgb(0.92, 0.84, 0.74).multiplyScalar(shade * (0.8 + r() * 0.3));
  const face = (i, j, k, l) => soup.quad(c[i], c[j], c[k], c[l], tone);
  face(0, 1, 2, 3); face(4, 7, 6, 5); face(0, 4, 5, 1); face(1, 5, 6, 2); face(2, 6, 7, 3); face(3, 7, 4, 0);
}

// Murs éboulés : assises décalées, hauteur qui décroît, quelques pierres tombées.
export function wallsGeometry(ground, walls = WALLS) {
  const soup = new Soup(), r = rng(41);
  walls.forEach(([x0, z0, x1, z1, h0, h1], wi) => {
    const along = V(x1 - x0, 0, z1 - z0), len = along.length(); along.normalize();
    for (let course = 0; course < 8; course++) {
      for (let s = course % 2 ? 0.4 : 0; s < len; s += 0.82) {
        const t = s / len, top = lerp(h0, h1, t) + (vnoise(s * 1.3 + wi * 9, 3) - 0.5) * 0.9;
        if (course * 0.32 + 0.16 > top) continue;
        const x = x0 + along.x * s, z = z0 + along.z * s;
        addBlock(soup, V(x + (r() - 0.5) * 0.05, ground(x, z) + course * 0.32 + 0.08, z + (r() - 0.5) * 0.05), along, 0.8, 0.33, 0.55, wi * 1000 + course * 50 + Math.round(s * 10), 1.12);
      }
    }
    for (let i = 0; i < 4; i++) {
      const t = r(), off = (r() < 0.5 ? -1 : 1) * (0.7 + r() * 0.9);
      const x = x0 + (x1 - x0) * t - along.z * off, z = z0 + (z1 - z0) * t + along.x * off, a = r() * Math.PI * 2;
      addBlock(soup, V(x, ground(x, z) + 0.05, z), V(Math.cos(a), 0, Math.sin(a)), 0.7, 0.3, 0.45, 900 + wi * 10 + i, 0.92);
    }
  });
  return soup.geometry(0.45);
}

// Margelle du puits (grès) et, à part, la charpente en bois avec sa corde et son seau, et l'eau sombre au fond.
export function wellGeometry(ground, well = WELL) {
  const stone = new Soup(), wood = new Soup();
  const base = ground(well.x, well.z), n = 14;
  for (let course = 0; course < 4; course++) for (let i = 0; i < n; i++) {
    const a = ((i + (course % 2) * 0.5) / n) * Math.PI * 2;
    addBlock(stone, V(well.x + Math.cos(a) * 0.9, base + course * 0.26 - 0.05, well.z + Math.sin(a) * 0.9), V(-Math.sin(a), 0, Math.cos(a)), 0.43, 0.27, 0.34, course * 100 + i, course === 3 ? 1.08 : 1);
  }
  const dark = srgb(0.09, 0.12, 0.13), disc = (i) => V(well.x + Math.cos((i / n) * 6.283) * 0.78, base + 0.34, well.z + Math.sin((i / n) * 6.283) * 0.78);
  for (let i = 0; i < n; i++) wood.tri(V(well.x, base + 0.34, well.z), disc(i + 1), disc(i), dark);
  const brown = srgb(0.52, 0.36, 0.22), pale = srgb(0.66, 0.5, 0.31), rope = srgb(0.78, 0.66, 0.44);
  const box = (cx, cy, cz, w, h, d, color) => {
    const p = (i, j, k) => V(cx + (i * w) / 2, cy + (j * h) / 2, cz + (k * d) / 2);
    wood.quad(p(1, -1, -1), p(1, 1, -1), p(1, 1, 1), p(1, -1, 1), color); wood.quad(p(-1, -1, 1), p(-1, 1, 1), p(-1, 1, -1), p(-1, -1, -1), color);
    wood.quad(p(-1, 1, -1), p(-1, 1, 1), p(1, 1, 1), p(1, 1, -1), color); wood.quad(p(-1, -1, 1), p(-1, -1, -1), p(1, -1, -1), p(1, -1, 1), color);
    wood.quad(p(-1, -1, 1), p(1, -1, 1), p(1, 1, 1), p(-1, 1, 1), color); wood.quad(p(1, -1, -1), p(-1, -1, -1), p(-1, 1, -1), p(1, 1, -1), color);
  };
  for (const s of [-1, 1]) box(well.x + s * 1.05, base + 1.15, well.z, 0.14, 2.4, 0.16, brown);
  box(well.x, base + 2.28, well.z, 2.45, 0.13, 0.14, pale);
  box(well.x + 0.18, base + 1.78, well.z, 0.03, 0.9, 0.03, rope);
  for (let i = 0; i < 8; i++) { // seau : douves
    const a = (i / 8) * Math.PI * 2, b = ((i + 1) / 8) * Math.PI * 2;
    const at = (ang, y, rad) => V(well.x + 0.18 + Math.cos(ang) * rad, base + y, well.z + Math.sin(ang) * rad);
    wood.quad(at(a, 1.05, 0.17), at(a, 1.4, 0.22), at(b, 1.4, 0.22), at(b, 1.05, 0.17), i % 2 ? brown : pale);
  }
  return { stone: stone.geometry(0.45), wood: wood.geometry() };
}

export function cairnsGeometry(ground, spots) {
  const soup = new Soup(), r = rng(61);
  spots.forEach(([x, z], c) => {
    let y = ground(x, z);
    [0.46, 0.36, 0.28, 0.2, 0.13].forEach((s, i) => {
      const h = s * 0.55;
      addBoulder(soup, x + (r() - 0.5) * 0.08, y + h * 0.75, z + (r() - 0.5) * 0.08, s, h, s * 0.9, c * 10 + i);
      y += h * 1.4;
    });
  });
  return soup.geometry(0.6);
}

// Feuillage vu des deux côtés : normales tournées vers le ciel, pour qu'aucune face ne tombe au noir.
export function liftNormals(geo, up = 0.8) {
  const n = geo.attributes.normal, v = V();
  for (let i = 0; i < n.count; i++) {
    v.fromBufferAttribute(n, i); if (v.y < 0) v.negate();
    v.y += up; v.normalize(); n.setXYZ(i, v.x, v.y, v.z);
  }
  return geo;
}

// ---------------------------------------------------------------- Palmier dattier
export const PALM_HEIGHT = 5.6;
// light : version des qualités moyenne et basse (moins de palmes et de folioles, plus larges).
export function palmGeometry(variant = 0, light = false) {
  const soup = new Soup(), r = rng(101 + variant * 13);
  const H = PALM_HEIGHT * (variant ? 0.82 : 1), lean = variant ? 1.15 : 0.55;
  const spine = (t) => V(lean * t * t, H * t, variant ? 0.25 * Math.sin(t * 3) : 0);
  // tronc écailleux : chaque tronçon s'évase vers le haut
  const sides = light ? 6 : 8, steps = light ? 9 : 17;
  const bark = [srgb(0.55, 0.4, 0.26), srgb(0.47, 0.33, 0.21)];
  const ring = (t, rad, twist) => { const c = spine(t); return Array.from({ length: sides }, (_, i) => { const a = ((i + twist) / sides) * Math.PI * 2; return V(c.x + Math.cos(a) * rad, c.y, c.z + Math.sin(a) * rad); }); };
  for (let k = 0; k < steps; k++) {
    const t0 = k / steps, t1 = (k + 1) / steps, rad = lerp(0.26, 0.17, t0) + (k === 0 ? 0.05 : 0);
    const a = ring(t0 - 0.006, rad * 0.93, k * 0.5), b = ring(t1, rad * 1.06, k * 0.5);
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      soup.tri(a[i], b[j], a[j], bark[1], bark[0], bark[1]); soup.tri(a[i], b[i], b[j], bark[1], bark[0], bark[0]);
    }
  }
  const crown = spine(1);
  // palmes : nervure arquée et folioles de part et d'autre
  const count = light ? 11 : 17, leaflets = light ? 11 : 24;
  for (let f = 0; f < count; f++) {
    const a = f * 2.39996 + r() * 0.3, age = f / count; // les jeunes montent, les vieilles retombent
    const lift = lerp(1.25, -0.15, age) + (r() - 0.5) * 0.25, L = lerp(2.5, 3.5, Math.min(1, age * 1.6)) * (0.9 + r() * 0.2);
    const dir = V(Math.cos(a), 0, Math.sin(a)), side = V(-dir.z, 0, dir.x);
    const rib = (s) => crown.clone().addScaledVector(dir, L * s * Math.cos(lift * 0.7)).add(V(0, L * (Math.sin(lift) * s - (0.45 + 0.2 * age) * s * s), 0));
    const old = age > 0.86;
    const green = old ? srgb(0.62, 0.56, 0.27) : srgb(0.24, 0.44, 0.18).lerp(srgb(0.45, 0.6, 0.22), r() * 0.8);
    const tip = green.clone().lerp(srgb(0.72, 0.74, 0.36), 0.45), stem = srgb(0.55, 0.5, 0.22);
    for (let k = 0; k < 7; k++) {
      const s0 = k / 7, s1 = (k + 1) / 7, p0 = rib(s0), p1 = rib(s1), w0 = 0.055 * (1 - s0) + 0.008, w1 = 0.055 * (1 - s1) + 0.008;
      soup.quad(p0.clone().addScaledVector(side, -w0), p0.clone().addScaledVector(side, w0), p1.clone().addScaledVector(side, w1), p1.clone().addScaledVector(side, -w1), stem, stem, s0 * s0, s1 * s1);
    }
    for (let i = 0; i < leaflets; i++) {
      const s = 0.12 + (0.88 * i) / leaflets, base = rib(s), ahead = rib(Math.min(1, s + 0.06)).sub(base).normalize();
      const len = (0.35 + 0.55 * Math.sin(Math.PI * Math.min(0.92, s * 0.9 + 0.08))) * (0.85 + r() * 0.3);
      const wide = (light ? 0.17 : 0.095) * (1 - s * 0.4);
      for (const sd of [-1, 1]) {
        const out = side.clone().multiplyScalar(sd * 0.75).addScaledVector(ahead, 0.7).add(V(0, -0.22 - 0.2 * r() - 0.2 * age, 0)).normalize();
        const end = base.clone().addScaledVector(out, len);
        const q = base.clone().addScaledVector(out, len * 0.35);
        const b0 = q.clone().addScaledVector(ahead, wide / 2).add(V(0, 0.02, 0));
        soup.tri(base, b0, end, green, green, tip, s * s, s * s, Math.min(1, s * s + 0.25));
        soup.tri(base, end, q.addScaledVector(ahead, -wide / 2), green, tip, green, s * s, Math.min(1, s * s + 0.25), s * s);
      }
    }
  }
  // régimes de dattes sous la couronne
  const date = srgb(0.8, 0.46, 0.1), ico = new THREE.IcosahedronGeometry(0.075, 0), p = ico.attributes.position;
  for (let c = 0; c < 3; c++) {
    const a = c * 2.1 + variant, anchor = crown.clone().add(V(Math.cos(a) * 0.33, -0.28, Math.sin(a) * 0.33));
    for (let n = 0; n < (light ? 3 : 7); n++) {
      const o = anchor.clone().add(V((r() - 0.5) * 0.2, -r() * 0.34, (r() - 0.5) * 0.2)), tone = date.clone().multiplyScalar(0.8 + r() * 0.35);
      for (let i = 0; i < p.count; i += 3) soup.tri(...[0, 1, 2].map((k) => V(p.getX(i + k), p.getY(i + k) * 1.4, p.getZ(i + k)).add(o)), tone);
    }
  }
  ico.dispose();
  return liftNormals(soup.geometry());
}

// Touffe d'herbe : brins effilés et courbés.
export function tuftGeometry(light = false) {
  const soup = new Soup(), r = rng(7), blades = light ? 14 : 34;
  for (let i = 0; i < blades; i++) {
    const a = r() * Math.PI * 2, spread = Math.sqrt(r()) * 0.26, h = 0.35 + r() * 0.6, bend = 0.1 + r() * 0.4 + spread * 0.6;
    const dir = V(Math.cos(a), 0, Math.sin(a)), side = V(-dir.z, 0, dir.x), root = dir.clone().multiplyScalar(spread);
    const w = (light ? 0.04 : 0.026) * (0.8 + r() * 0.5);
    const mid = root.clone().addScaledVector(dir, bend * 0.35).add(V(0, h * 0.65, 0)), end = root.clone().addScaledVector(dir, bend).add(V(0, h * (1 - bend * 0.25), 0));
    const low = srgb(0.28, 0.38, 0.14), high = r() < 0.28 ? srgb(0.82, 0.72, 0.4) : srgb(0.5, 0.64, 0.25).lerp(srgb(0.66, 0.7, 0.3), r());
    soup.quad(root.clone().addScaledVector(side, -w), root.clone().addScaledVector(side, w), mid.clone().addScaledVector(side, w * 0.7), mid.clone().addScaledVector(side, -w * 0.7), low, high.clone().lerp(low, 0.35), 0, 0.12);
    soup.tri(mid.clone().addScaledVector(side, -w * 0.7), mid.clone().addScaledVector(side, w * 0.7), end, high.clone().lerp(low, 0.35), high.clone().lerp(low, 0.35), high, 0.12, 0.12, 0.35);
  }
  return liftNormals(soup.geometry(), 1.6);
}

// Boule d'herbe sèche : rubans fins enroulés dans une sphère de rayon 1.
export function weedGeometry(light = false) {
  const soup = new Soup(), r = rng(13), arcs = light ? 22 : 48, steps = light ? 6 : 8;
  const unit = () => { const y = r() * 2 - 1, a = r() * Math.PI * 2, q = Math.sqrt(1 - y * y); return V(q * Math.cos(a), y, q * Math.sin(a)); };
  for (let i = 0; i < arcs; i++) {
    const axis = unit(), start = unit().cross(axis).normalize(), radius = 0.55 + r() * 0.45, sweep = 1.6 + r() * 2.8, offset = (r() - 0.5) * 0.45;
    const tone = srgb(0.86, 0.7, 0.44).lerp(srgb(0.6, 0.45, 0.26), r()), w = (light ? 0.04 : 0.024) * (0.7 + r() * 0.8);
    let prev = null;
    for (let k = 0; k <= steps; k++) {
      const wobble = 1 + (r() - 0.5) * 0.22;
      const p = start.clone().applyAxisAngle(axis, (k / steps) * sweep).multiplyScalar(radius * wobble).addScaledVector(axis, offset);
      if (p.length() > 1) p.setLength(1);
      if (prev) {
        const side = p.clone().cross(p.clone().sub(prev)).normalize().multiplyScalar(w);
        soup.quad(prev.clone().sub(side), prev.clone().add(side), p.clone().add(side), p.clone().sub(side), tone);
      }
      prev = p;
    }
  }
  return liftNormals(soup.geometry(), 1);
}

// ---------------------------------------------------------------- Coffre : caisse et couvercle bombé (repère : charnière à z = -D/2)
export const CHEST_SIZE = { w: 1.15, h: 0.52, d: 0.7 };
export function chestGeometry() {
  const { w, h, d } = CHEST_SIZE, body = new Soup(), lid = new Soup(), gold = new Soup();
  const wood = [srgb(0.5, 0.3, 0.16), srgb(0.42, 0.25, 0.13)], iron = srgb(0.3, 0.25, 0.2), brass = srgb(0.82, 0.62, 0.22), inside = srgb(0.22, 0.13, 0.07);
  const box = (soup, x0, y0, z0, x1, y1, z1, color, open = false) => {
    const p = (x, y, z) => V(x, y, z);
    soup.quad(p(x1, y0, z0), p(x1, y1, z0), p(x1, y1, z1), p(x1, y0, z1), color); soup.quad(p(x0, y0, z1), p(x0, y1, z1), p(x0, y1, z0), p(x0, y0, z0), color);
    soup.quad(p(x0, y0, z1), p(x1, y0, z1), p(x1, y1, z1), p(x0, y1, z1), color); soup.quad(p(x1, y0, z0), p(x0, y0, z0), p(x0, y1, z0), p(x1, y1, z0), color);
    if (!open) soup.quad(p(x0, y1, z0), p(x0, y1, z1), p(x1, y1, z1), p(x1, y1, z0), color);
  };
  // parois en planches, ouvertes sur le dessus
  const t = 0.06;
  for (let i = 0; i < 3; i++) {
    const y0 = (h * i) / 3, y1 = (h * (i + 1)) / 3 - 0.008;
    box(body, -w / 2, y0, d / 2 - t, w / 2, y1, d / 2, wood[i % 2]); box(body, -w / 2, y0, -d / 2, w / 2, y1, -d / 2 + t, wood[i % 2]);
    box(body, -w / 2, y0, -d / 2 + t, -w / 2 + t, y1, d / 2 - t, wood[(i + 1) % 2]); box(body, w / 2 - t, y0, -d / 2 + t, w / 2, y1, d / 2 - t, wood[(i + 1) % 2]);
  }
  box(body, -w / 2 + t, 0, -d / 2 + t, w / 2 - t, 0.12, d / 2 - t, inside);
  for (const x of [-0.38, 0.38]) { box(body, x - 0.05, -0.01, d / 2, x + 0.05, h, d / 2 + 0.018, iron); box(body, x - 0.05, -0.01, -d / 2 - 0.018, x + 0.05, h, -d / 2, iron); }
  box(body, -0.09, h - 0.2, d / 2, 0.09, h - 0.04, d / 2 + 0.035, brass);
  // couvercle : demi-cylindre, origine sur la charnière
  const seg = 8, at = (x, i, grow = 0) => V(x, Math.sin((i / seg) * Math.PI) * (0.26 + grow), d / 2 - Math.cos((i / seg) * Math.PI) * (d / 2 + grow));
  for (let i = 0; i < seg; i++) {
    lid.quad(at(-w / 2, i), at(-w / 2, i + 1), at(w / 2, i + 1), at(w / 2, i), wood[i % 2]);
    for (const x of [-0.38, 0.38]) lid.quad(at(x - 0.05, i, 0.015), at(x - 0.05, i + 1, 0.015), at(x + 0.05, i + 1, 0.015), at(x + 0.05, i, 0.015), iron);
    for (const x of [-w / 2, w / 2]) lid.tri(V(x, 0, d / 2), at(x, i + 1), at(x, i), wood[1]);
  }
  // pièces d'or en tas
  const r = rng(71), coin = new THREE.CylinderGeometry(0.06, 0.06, 0.016, 7).toNonIndexed(), p = coin.attributes.position, m = new THREE.Matrix4(), q = new THREE.Quaternion();
  for (let i = 0; i < 70; i++) {
    const x = (r() - 0.5) * (w - 0.3), z = (r() - 0.5) * (d - 0.28);
    const y = 0.18 + 0.22 * (1 - (x / (w / 2)) ** 2) * (1 - (z / (d / 2)) ** 2) + (r() - 0.5) * 0.04;
    m.compose(V(x, y, z), q.setFromEuler(new THREE.Euler((r() - 0.5) * 0.9, r() * 6.28, (r() - 0.5) * 0.9)), V(1, 1, 1));
    const tone = srgb(1, 0.8, 0.28).multiplyScalar(0.75 + r() * 0.35);
    for (let k = 0; k < p.count; k += 3) gold.tri(...[0, 1, 2].map((j) => V().fromBufferAttribute(p, k + j).applyMatrix4(m)), tone);
  }
  coin.dispose();
  return { body: body.geometry(), lid: lid.geometry(), gold: gold.geometry() };
}
