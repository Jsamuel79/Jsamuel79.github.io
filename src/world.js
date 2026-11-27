import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HALF, R_OPEN, height, fbm, vnoise, gradient, biome } from './terrain.js';
import { colliders } from './collide.js';

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function rng(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }

// --- Texture de hauteur (R = hauteur, G = densité d'herbe), lue par l'herbe et les lucioles dans les shaders.
export const HT_N = 512;
export function makeHeightTexture() {
  const data = new Float32Array(HT_N * HT_N * 2);
  const g = { x: 0, z: 0 }, bio = {};
  for (let j = 0; j < HT_N; j++) for (let i = 0; i < HT_N; i++) {
    const x = -HALF + (i / (HT_N - 1)) * 2 * HALF, z = -HALF + (j / (HT_N - 1)) * 2 * HALF;
    const h = height(x, z); gradient(x, z, g);
    const slope = Math.hypot(g.x, g.z);
    const r = Math.hypot(x, z);
    const dens = (1 - smooth(0.42, 0.7, slope)) * (1 - smooth(R_OPEN + 60, R_OPEN + 90, r)) * (0.55 + 0.45 * smooth(0.35, 0.6, fbm(x * 0.05 + 40, z * 0.05 + 7, 3)));
    biome(x, z, bio);
    const k = (j * HT_N + i) * 2; data[k] = h; data[k + 1] = dens * (1 - bio.desert * 0.97) * (1 - smooth(0.3, 0.6, bio.lake));
  }
  const t = new THREE.DataTexture(data, HT_N, HT_N, THREE.RGFormat, THREE.FloatType);
  t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true;
  return t;
}
// Chunk GLSL : hauteur bilinéaire et densité à partir de la texture.
export const GLSL_HEIGHT = /* glsl */ `
uniform sampler2D uHT;
vec2 hsample(vec2 xz) {
  vec2 f = (xz + ${HALF.toFixed(1)}) / ${(2 * HALF).toFixed(1)} * ${(HT_N - 1).toFixed(1)};
  f = clamp(f, vec2(0.0), vec2(${(HT_N - 1.001).toFixed(3)}));
  ivec2 i0 = ivec2(floor(f)); vec2 w = fract(f);
  vec2 a = texelFetch(uHT, i0, 0).rg, b = texelFetch(uHT, i0 + ivec2(1, 0), 0).rg;
  vec2 c = texelFetch(uHT, i0 + ivec2(0, 1), 0).rg, d = texelFetch(uHT, i0 + ivec2(1, 1), 0).rg;
  return mix(mix(a, b, w.x), mix(c, d, w.x), w.y);
}`;

// --- Texture de détail du sol (bruit tuilable), générée sur un canvas.
function detailTexture() {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const ctx = c.getContext('2d'), img = ctx.createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    // bruit tuilable : on mélange le bruit à ses versions décalées
    const n = (o) => vnoise(((x + o) % S) / S * 32, ((y + o) % S) / S * 32);
    const v = 0.5 * n(0) + 0.3 * vnoise(x / S * 64, y / S * 64) + 0.2 * vnoise(x / S * 128, y / S * 128);
    const k = 0.82 + v * 0.3, i = (y * S + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.min(255, k * 255); img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

// --- Terrain
export function makeTerrain(segs = 220) {
  const geo = new THREE.PlaneGeometry(2 * HALF, 2 * HALF, segs, segs);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position, n = pos.count;
  const col = new Float32Array(n * 3), tmp = new THREE.Color();
  const grassA = new THREE.Color('#37602a'), grassB = new THREE.Color('#6a8a39'), dry = new THREE.Color('#8f8a4c');
  const rock = new THREE.Color('#6d655b'), dirt = new THREE.Color('#7a6148'), high = new THREE.Color('#2f5128');
  const g = { x: 0, z: 0 }, bio = {};
  const sand = new THREE.Color('#c9a56d'), sandB = new THREE.Color('#b98f58'), mud = new THREE.Color('#4a4033');
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i), z = pos.getZ(i), h = height(x, z); pos.setY(i, h);
    gradient(x, z, g); const slope = Math.hypot(g.x, g.z);
    const nz = fbm(x * 0.03 + 5, z * 0.03 + 2, 3);
    tmp.copy(grassA).lerp(grassB, smooth(0.3, 0.7, nz));
    tmp.lerp(dry, smooth(0.62, 0.8, fbm(x * 0.02 + 90, z * 0.02 + 30, 2)) * 0.6);
    tmp.lerp(dirt, smooth(0.38, 0.55, slope) * 0.8);
    tmp.lerp(rock, smooth(0.62, 0.9, slope));
    tmp.lerp(high, smooth(R_OPEN + 10, R_OPEN + 70, Math.hypot(x, z)) * 0.85);
    biome(x, z, bio);
    if (bio.desert > 0) tmp.lerp(sandB.clone().lerp(sand, nz), smooth(0.15, 0.7, bio.desert));
    if (bio.lake > 0) tmp.lerp(mud, smooth(0.25, 0.6, bio.lake) * 0.85);
    col[i * 3] = tmp.r; col[i * 3 + 1] = tmp.g; col[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const tex = detailTexture(); tex.repeat.set(80, 80);
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, map: tex }); // Lambert : bien moins cher que PBR sur un écran couvert de sol
  const mesh = new THREE.Mesh(geo, mat); mesh.receiveShadow = true; mesh.name = 'terrain';
  return mesh;
}

// --- Arbres (pins) et rochers : un InstancedMesh chacun = un seul appel de dessin.
function pineGeometry() {
  const trunk = new THREE.CylinderGeometry(0.16, 0.24, 1.6, 5); trunk.translate(0, 0.8, 0);
  const parts = [trunk];
  const cols = [];
  const tc = new THREE.Color('#4a3524'); const nT = trunk.attributes.position.count;
  for (let i = 0; i < nT; i++) cols.push(tc.r, tc.g, tc.b);
  const fc = new THREE.Color('#2f5a2c');
  [[2.0, 1.55, 1.3], [1.5, 1.35, 2.35], [1.0, 1.15, 3.3]].forEach(([r, h, y]) => {
    const c = new THREE.ConeGeometry(r, h * 1.5, 9); c.translate(0, y, 0); parts.push(c);
    const k = c.attributes.position.count; for (let i = 0; i < k; i++) cols.push(fc.r, fc.g, fc.b);
  });
  const geo = mergeGeometries(parts.map((p) => p.toNonIndexed()));
  const cArr = new Float32Array(geo.attributes.position.count * 3);
  // couleurs par vertex après conversion en non indexé
  let o = 0; parts.forEach((p, pi) => { const cnt = p.index ? p.index.count : p.attributes.position.count; const c = pi === 0 ? tc : fc; for (let i = 0; i < cnt; i++) { cArr[o++] = c.r; cArr[o++] = c.g; cArr[o++] = c.b; } });
  geo.setAttribute('color', new THREE.BufferAttribute(cArr, 3));
  return geo;
}
export function makeTrees(count) {
  const geo = pineGeometry();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  const r = rng(1234), m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const c = new THREE.Color(); const g = { x: 0, z: 0 }, bio = {};
  let placed = 0, tries = 0;
  while (placed < count && tries < count * 40) {
    tries++;
    const a = r() * Math.PI * 2, d = 24 + Math.pow(r(), 0.5) * (R_OPEN + 62 - 24);
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    gradient(x, z, g); if (Math.hypot(g.x, g.z) > (d > 150 ? 0.7 : 0.42)) continue;
    // forêt par bosquets : le bruit décide où poussent les arbres
    if (fbm(x * 0.035 + 77, z * 0.035 + 13, 3) < 0.5 && r() > 0.12) continue;
    biome(x, z, bio); if (bio.lake > 0.12 || bio.desert > 0.3) continue;
    const sc = 0.5 + r() * 0.55;
    q.setFromAxisAngle(up, r() * 6.28); s.set(sc * (0.9 + r() * 0.2), sc, sc * (0.9 + r() * 0.2)); p.set(x, height(x, z) - 0.1, z);
    m.compose(p, q, s); mesh.setMatrixAt(placed, m); colliders.add(x, z, 1.25 * sc + 0.15, 'tree', placed);
    c.setHSL(0.3 + r() * 0.04, 0.4 + r() * 0.2, 0.75 + r() * 0.5); mesh.setColorAt(placed, c);
    placed++;
  }
  mesh.count = placed; mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.castShadow = false; mesh.receiveShadow = false; mesh.computeBoundingSphere();
  return mesh;
}
// Seuls les arbres proches de la voiture projettent une ombre : un petit mesh « ombre seule » (aucune couleur, aucune profondeur écrites) est mis à jour autour d'elle.
export function makeTreeCasters(trees, max = 170) {
  const m = new THREE.InstancedMesh(trees.geometry, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false }), max);
  m.castShadow = true; m.frustumCulled = false; m.count = 0; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.renderOrder = -5;
  m.userData.max = max; return m;
}
export function updateTreeCasters(c, trees, x, z, range = 72) {
  const src = trees.instanceMatrix.array, dst = c.instanceMatrix.array, r2 = range * range; let n = 0;
  for (let i = 0; i < trees.count && n < c.userData.max; i++) { const dx = src[i * 16 + 12] - x, dz = src[i * 16 + 14] - z; if (dx * dx + dz * dz < r2) { dst.set(src.subarray(i * 16, i * 16 + 16), n * 16); n++; } }
  c.count = n; c.instanceMatrix.needsUpdate = true;
}
export function makeRocks(count) {
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) { const k = 0.75 + vnoise(pos.getX(i) * 2.1 + 3, pos.getZ(i) * 2.1 + pos.getY(i) * 1.7) * 0.5; pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) * k * 0.7, pos.getZ(i) * k); }
  geo.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ color: '#6c665d', flatShading: true });
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  const bio = {}, r = rng(99), m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), e = new THREE.Euler();
  for (let i = 0; i < count; i++) {
    let a, d, x, z; do { a = r() * 6.28; d = 20 + r() * (R_OPEN - 20); x = Math.cos(a) * d; z = Math.sin(a) * d; } while (biome(x, z, bio).lake > 0.3);
    const sc = 0.5 + Math.pow(r(), 2.5) * 2.6;
    e.set(r() * 0.5, r() * 6.28, r() * 0.5); q.setFromEuler(e); s.set(sc, sc * (0.7 + r() * 0.5), sc); p.set(x, height(x, z) + sc * 0.15, z);
    m.compose(p, q, s); mesh.setMatrixAt(i, m); colliders.add(x, z, sc * 0.95, 'rock', i);
  }
  mesh.castShadow = true; mesh.receiveShadow = true; mesh.computeBoundingSphere();
  return mesh;
}

// --- Herbe : lames instanciées qui suivent la voiture (fenêtre glissante), hauteur lue dans la texture, vent dans le shader.
const GRASS_VERT = /* glsl */ `
${GLSL_HEIGHT}
attribute vec2 aOff; attribute vec3 aRnd;
uniform vec2 uCenter, uCarA, uCarB; uniform float uP, uRadius, uTime, uSway;
uniform vec3 uSunDir, uSunCol, uAmb, uFog, uBaseA, uBaseB;
uniform float uFogD;
varying vec3 vCol; varying float vFog;
void main() {
  vec2 w = uCenter + mod(aOff - uCenter + uP * 0.5, uP) - uP * 0.5;
  float d = length(w - uCenter);
  vec2 hs = hsample(w);
  float keep = step(fract(aRnd.y * 7.31 + aRnd.z), hs.g);
  float fade = 1.0 - smoothstep(uRadius * 0.62, uRadius, d);
  vec2 ab = uCarB - uCarA; float tc = clamp(dot(w - uCarA, ab) / dot(ab, ab), 0.0, 1.0);
  float crush = smoothstep(1.0, 1.9, length(w - uCarA - ab * tc)); // herbe couchée sous la voiture
  float hgt = (0.2 + aRnd.y * 0.42) * fade * keep * (0.12 + 0.88 * crush);
  float c = cos(aRnd.x * 6.2832), s = sin(aRnd.x * 6.2832);
  vec3 lp = position; lp.y *= hgt; lp.x *= 1.0;
  float bend = lp.y * lp.y;
  float sway = sin(uTime * 1.7 + w.x * 0.16 + w.y * 0.12 + aRnd.z * 6.28) * uSway + sin(uTime * 2.9 + w.y * 0.3) * uSway * 0.35;
  vec3 wp = vec3(w.x + c * lp.x + sway * bend * 0.9, hs.r + lp.y, w.y + s * lp.x + sway * bend * 0.45);
  vec4 mv = viewMatrix * vec4(wp, 1.0);
  gl_Position = projectionMatrix * mv;
  float t = clamp(position.y, 0.0, 1.0);
  vec3 base = mix(uBaseA, uBaseB, aRnd.z);
  vec3 col = mix(base * 0.8, base * 1.3, t);
  float lit = 0.45 + 0.55 * max(uSunDir.y, 0.0);
  vCol = col * (uAmb + uSunCol * lit * 0.75) * (0.45 + 0.55 * crush);
  float dist = length(mv.xyz);
  vFog = 1.0 - exp(-uFogD * uFogD * dist * dist);
  vCol = mix(vCol, uFog, vFog);
}`;
const GRASS_FRAG = /* glsl */ `
precision highp float;
varying vec3 vCol; varying float vFog;
void main() { gl_FragColor = vec4(vCol, 1.0); }`;

export function makeGrass(count, heightTex) {
  const W = [0.022, 0.018, 0.011, 0.0];
  const P = [], I = [];
  [0, 0.34, 0.68].forEach((y, k) => { P.push(-W[k], y, 0, W[k], y, 0); });
  P.push(0, 1, 0);
  I.push(0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4, 4, 5, 6);
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setIndex(I);
  const off = new Float32Array(count * 2), rnd = new Float32Array(count * 3), r = rng(7), PATCH = 72;
  for (let i = 0; i < count; i++) { off[i * 2] = r() * PATCH; off[i * 2 + 1] = r() * PATCH; rnd[i * 3] = r(); rnd[i * 3 + 1] = r(); rnd[i * 3 + 2] = r(); }
  geo.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 2)); geo.setAttribute('aRnd', new THREE.InstancedBufferAttribute(rnd, 3));
  geo.instanceCount = count;
  const mat = new THREE.ShaderMaterial({
    vertexShader: GRASS_VERT, fragmentShader: GRASS_FRAG, side: THREE.DoubleSide,
    uniforms: {
      uHT: { value: heightTex }, uCenter: { value: new THREE.Vector2() }, uCarA: { value: new THREE.Vector2() }, uCarB: { value: new THREE.Vector2(1, 0) }, uP: { value: PATCH }, uRadius: { value: 34 }, uTime: { value: 0 }, uSway: { value: 0.35 },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(1, 1, 1) }, uAmb: { value: new THREE.Color(0.3, 0.3, 0.3) }, uFog: { value: new THREE.Color() },
      uFogD: { value: 0.003 }, uBaseA: { value: new THREE.Color('#3e6e2a') }, uBaseB: { value: new THREE.Color('#86a443') },
    },
  });
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.name = 'grass';
  return mesh;
}
