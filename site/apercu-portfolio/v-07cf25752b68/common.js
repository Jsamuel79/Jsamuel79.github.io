import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
export const params = new URLSearchParams(location.search);
// Téléphone et tablette : géométrie, ciel et ombres allégés, résolution adaptative. Le bureau garde tout.
export const light = matchMedia("(max-width: 760px), (pointer: coarse)").matches;

// Fusionne les pièces immobiles d'un groupe, une géométrie par matériau : même image, bien moins d'appels de dessin.
// keep : objets animés, laissés tels quels avec tout leur contenu.
export function mergeStatic(group, keep = new Set()) {
  group.updateMatrixWorld(true);
  const inv = group.matrixWorld.clone().invert(), bins = new Map(), merged = [];
  const visit = (o) => {
    if (keep.has(o)) return;
    o.children.forEach(visit);
    if (!o.isMesh || o.isInstancedMesh || o.children.length || o.renderOrder || !o.visible) return;
    const m = inv.clone().multiply(o.matrixWorld);
    if (m.determinant() < 0) return; // un miroir retournerait les faces
    const geo = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(m);
    const mats = [o.material].flat(), parts = Array.isArray(o.material) ? geo.groups : [{ start: 0, count: geo.attributes.position.count, materialIndex: 0 }];
    for (const { start, count, materialIndex } of parts) {
      const part = new THREE.BufferGeometry(), mat = mats[materialIndex];
      for (const [name, a] of Object.entries(geo.attributes)) part.setAttribute(name, new THREE.BufferAttribute(a.array.slice(start * a.itemSize, (start + count) * a.itemSize), a.itemSize, a.normalized));
      const key = [mat.uuid, o.castShadow, o.receiveShadow, Object.keys(geo.attributes).sort()].join();
      if (!bins.has(key)) bins.set(key, { mat, cast: o.castShadow, receive: o.receiveShadow, geos: [] });
      bins.get(key).geos.push(part);
    }
    merged.push(o);
  };
  group.children.forEach(visit);
  merged.forEach((o) => o.removeFromParent());
  for (const { mat, cast, receive, geos } of bins.values()) {
    const mesh = new THREE.Mesh(mergeGeometries(geos), mat); mesh.castShadow = cast; mesh.receiveShadow = receive; group.add(mesh);
  }
}

// Version allégée d'un maillage indexé : les sommets d'une même case de grille sont confondus (attributs inchangés).
export function simplify(geo, cell) {
  const pos = geo.attributes.position, index = geo.index, first = new Map(), map = new Uint32Array(pos.count), out = [];
  for (let i = 0; i < pos.count; i++) {
    const key = [pos.getX(i), pos.getY(i), pos.getZ(i)].map((v) => Math.floor(v / cell)).join();
    if (!first.has(key)) first.set(key, i);
    map[i] = first.get(key);
  }
  for (let i = 0; i < index.count; i += 3) {
    const a = map[index.getX(i)], b = map[index.getX(i + 1)], c = map[index.getX(i + 2)];
    if (a !== b && b !== c && c !== a) out.push(a, b, c);
  }
  const g = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(geo.attributes)) g.setAttribute(name, attr);
  g.setIndex(out);
  return g;
}

// Feuille d'or froissée (MLI) : carte de normales dessinée par calcul.
export function foilNormal(size = 512, seed = 7, count = 900) {
  const c = document.createElement("canvas"); c.width = c.height = size; const g = c.getContext("2d");
  let s = seed; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  g.fillStyle = "rgb(128,128,255)"; g.fillRect(0, 0, size, size);
  for (let i = 0; i < count; i++) {
    const x = r() * size, y = r() * size, k = size * (0.012 + r() * 0.05), a = r() * Math.PI * 2;
    g.fillStyle = `rgb(${128 + (r() - .5) * 170 | 0},${128 + (r() - .5) * 170 | 0},${195 + r() * 60 | 0})`;
    g.beginPath();
    for (let j = 0; j < 5; j++) { const t = a + j * 1.256 + r() * .7; const rr = k * (0.5 + r()); g.lineTo(x + Math.cos(t) * rr, y + Math.sin(t) * rr); }
    g.closePath(); g.fill();
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}

// Bruit de valeur 2D, pour la banquise.
export function noise2(seed = 1) {
  const p = new Uint8Array(512); let s = seed;
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) { s = (s * 16807) % 2147483647; const j = s % (i + 1); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 256; i++) p[i + 256] = p[i];
  const f = (t) => t * t * (3 - 2 * t);
  const h = (x, y) => p[p[x & 255] + (y & 255)] / 255;
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = f(x - xi), yf = f(y - yi);
    const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
    return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf;
  };
}

// Bruit 3D partagé par les shaders (ciel, Lune).
export const GLSL_NOISE = `
  float h1(vec3 p){ p=fract(p*0.3183099+0.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
  vec3 h3(vec3 p){ return vec3(h1(p),h1(p+19.19),h1(p+47.7)); }
  float vn(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.-2.*f);
    return mix(mix(mix(h1(i),h1(i+vec3(1,0,0)),f.x),mix(h1(i+vec3(0,1,0)),h1(i+vec3(1,1,0)),f.x),f.y),
               mix(mix(h1(i+vec3(0,0,1)),h1(i+vec3(1,0,1)),f.x),mix(h1(i+vec3(0,1,1)),h1(i+vec3(1,1,1)),f.x),f.y),f.z); }
  float fbm(vec3 p){ float s=0., a=.5; for(int i=0;i<5;i++){ s+=a*vn(p); p=p*2.07+3.1; a*=.5; } return s; }
`;
