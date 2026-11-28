// Sable : texture de rides et de grain calculée au chargement (aucun fichier), et teinte des dunes peinte dans les couleurs
// de sommet du terrain (crêtes claires, faces sous le vent plus sombres, sable humide autour de l'oasis). Rien de tout cela
// n'ajoute de lumière ni de travail par image.
import * as THREE from 'three';
import { WIND, POND } from './desert-sites.js';

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function hash(x, y, k) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(k, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
// bruit de valeur périodique (u, v dans 0..1 ; n cellules par côté) : la texture se raccorde à elle-même
function tiled(u, v, n, k) {
  const x = u * n, y = v * n, ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const at = (i, j) => hash(((i % n) + n) % n, ((j % n) + n) % n, k);
  const a = at(ix, iy), b = at(ix + 1, iy), c = at(ix, iy + 1), d = at(ix + 1, iy + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

export const RIPPLES = 11; // rides par largeur de texture

// R : rides (dos au vent clair, face sous le vent sombre, moyenne 128 : de loin la texture s'efface sans changer la teinte) ;
// G : grain ; B : grandes taches. Les rides courent en travers de l'axe u (le vent).
export function sandData(n = 256) {
  const data = new Uint8Array(n * n * 4), ripple = new Float32Array(n * n);
  let mean = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const u = i / n, v = j / n;
    const warp = (tiled(u, v, 4, 1) - 0.5) * 1.5 + (tiled(u, v, 9, 2) - 0.5) * 0.7;
    const f = (((u * RIPPLES + warp) % 1) + 1) % 1;
    const s = f < 0.72 ? smooth(0, 0.72, f) : 1 - smooth(0.72, 1, f); // montée douce, retombée raide
    const lee = f >= 0.72 ? 1 : 0;
    const value = s - lee * 0.55 * Math.sin((Math.PI * (f - 0.72)) / 0.28);
    ripple[j * n + i] = value; mean += value;
  }
  mean /= n * n;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const u = i / n, v = j / n, k = j * n + i;
    const grain = 0.5 + (hash(i, j, 3) - 0.5) * 0.75 + (tiled(u, v, 64, 4) - 0.5) * 0.45;
    const broad = tiled(u, v, 3, 5) * 0.55 + tiled(u, v, 7, 6) * 0.3 + tiled(u, v, 17, 7) * 0.15;
    data[k * 4] = Math.min(255, Math.max(0, Math.round(128 + (ripple[k] - mean) * 150)));
    data[k * 4 + 1] = Math.min(255, Math.max(0, Math.round(grain * 255)));
    data[k * 4 + 2] = Math.min(255, Math.max(0, Math.round(128 + (broad - 0.5) * 340)));
    data[k * 4 + 3] = 255;
  }
  return data;
}

export function makeSandTexture(anisotropy = 4, n = 256) {
  const t = new THREE.DataTexture(sandData(n), n, n, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = anisotropy; t.needsUpdate = true;
  return t;
}

// Multiplicateur de teinte (r, v, b) du sol à (x, z) dans le désert : height(x, z) est la fonction de relief.
export function duneTint(height, x, z, out = [1, 1, 1]) {
  const h = height(x, z);
  const west = height(x - WIND.x * 3, z - WIND.z * 3), east = height(x + WIND.x * 3, z + WIND.z * 3);
  const crest = h - (west + east) / 2;                 // > 0 sur une crête, < 0 dans un creux
  const fall = (west - east) / 6;                      // > 0 : le sol descend sous le vent
  const lit = smooth(0.05, 0.55, crest), hollow = smooth(0.05, 0.6, -crest), lee = smooth(0.12, 0.62, fall);
  const k = 1 + 0.2 * lit - 0.1 * hollow;
  out[0] = k * (1 - 0.1 * lee);
  out[1] = k * (1 - 0.18 * lee - 0.015 * hollow);
  out[2] = k * (1 - 0.27 * lee - 0.03 * hollow + 0.06 * lit);
  return out;
}
// Autour de l'oasis : sable humide, puis verdi près de l'eau. Rend le poids 0..1.
export function dampness(x, z, h) {
  const d = Math.hypot(x - POND.x, (z - POND.z + 1.5) * 0.85);
  if (d > POND.r + 6) return 0;
  return (1 - smooth(POND.r - 1, POND.r + 6, d)) * (1 - smooth(0.15, 1.5, h - POND.level));
}

// Peint les sommets du maillage du terrain (une fois). Rend le nombre de sommets touchés.
export function paintDunes(geometry, terrain) {
  const pos = geometry?.attributes?.position, color = geometry?.attributes?.color;
  if (!pos || !color || geometry.userData.dunes) return 0;
  geometry.userData.dunes = true;
  const D = terrain.DESERT, bio = {}, tint = [1, 1, 1];
  let n = 0;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    if (Math.abs(x - D.x) > D.r + 8 || Math.abs(z - D.z) > D.r + 8) continue;
    const w = smooth(0.15, 0.8, terrain.biome(x, z, bio).desert);
    if (w <= 0) continue;
    duneTint(terrain.height, x, z, tint);
    const damp = dampness(x, z, pos.getY(i));
    const mud = 1 - 0.42 * damp, green = smooth(0.35, 0.9, damp);
    color.setXYZ(i,
      color.getX(i) * (1 + (tint[0] * mud * (1 - 0.3 * green) - 1) * w),
      color.getY(i) * (1 + (tint[1] * mud * (1 + 0.06 * green) - 1) * w),
      color.getZ(i) * (1 + (tint[2] * mud * (1 - 0.28 * green) - 1) * w));
    n++;
  }
  color.needsUpdate = true;
  return n;
}
