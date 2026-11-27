import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HALF, R_OPEN, height, fbm, vnoise, gradient, biome } from './terrain.js';
import { colliders } from './collide.js';

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function rng(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }

// --- Texture de hauteur (R = hauteur, G = densité d'herbe), lue par l'herbe et les lucioles dans les shaders.
export const HT_N = 512;
// Plaques de terre nue (0..1) : le sol y montre la texture de chemin, l'herbe n'y pousse pas.
export const dirtPatch = (x, z) => smooth(0.6, 0.74, fbm(x * 0.055 + 13, z * 0.055 + 41, 3));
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
    const k = (j * HT_N + i) * 2; data[k] = h; data[k + 1] = dens * (1 - dirtPatch(x, z) * 0.9) * (1 - bio.desert * 0.97) * (1 - smooth(0.3, 0.6, bio.lake));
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

// --- Textures de sol (Poly Haven, CC0, préparées par outils/preparer-assets.mjs). Pour en changer : remplacer les fichiers.
export async function loadGroundTextures(base, anisotropy = 8) {
  const L = new THREE.TextureLoader();
  const one = async (f) => { const t = await L.loadAsync(base + f); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = anisotropy; return t; };
  const [grass, dirt, rock] = await Promise.all([one('textures/aerial_grass_rock.webp'), one('textures/rocky_trail.webp'), one('textures/rock_face.webp')]);
  return { grass, dirt, rock };
}

// --- Terrain : trois textures mélangées par sommet (herbe, terre/chemin, roche) + sable, chacune lue à deux échelles
// (près : le grain ; loin : les grandes taches, ce qui casse la répétition). Éclairage Lambert, ombres et brume de three.js.
export function makeTerrain(segs, tex) {
  const geo = new THREE.PlaneGeometry(2 * HALF, 2 * HALF, segs, segs);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position, n = pos.count;
  const col = new Float32Array(n * 3), mix = new Float32Array(n * 3), tmp = new THREE.Color();
  const dry = new THREE.Color(1.12, 1.05, 0.8), lush = new THREE.Color(0.8, 0.98, 0.78), far = new THREE.Color(0.62, 0.78, 0.6), mud = new THREE.Color(0.45, 0.4, 0.34);
  const g = { x: 0, z: 0 }, bio = {};
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i), z = pos.getZ(i), h = height(x, z); pos.setY(i, h);
    gradient(x, z, g); const slope = Math.hypot(g.x, g.z); biome(x, z, bio);
    tmp.setRGB(1, 1, 1).lerp(lush, smooth(0.35, 0.7, fbm(x * 0.03 + 5, z * 0.03 + 2, 3)));
    tmp.lerp(dry, smooth(0.6, 0.8, fbm(x * 0.02 + 90, z * 0.02 + 30, 2)) * 0.7);
    tmp.lerp(far, smooth(R_OPEN + 10, R_OPEN + 70, Math.hypot(x, z)) * 0.8);
    const wet = smooth(0.25, 0.6, bio.lake); tmp.lerp(mud, wet * 0.8);
    tmp.multiplyScalar(0.92 + 0.16 * vnoise(x * 0.4, z * 0.4));
    col[i * 3] = tmp.r; col[i * 3 + 1] = tmp.g; col[i * 3 + 2] = tmp.b;
    const sand = smooth(0.15, 0.7, bio.desert);
    mix[i * 3] = Math.max(smooth(0.3, 0.52, slope) * 0.9, dirtPatch(x, z), wet); mix[i * 3 + 1] = sand; mix[i * 3 + 2] = smooth(0.58, 0.85, slope) * (1 - sand);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.setAttribute('aMix', new THREE.BufferAttribute(mix, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true }); // Lambert : bien moins cher que PBR sur un écran couvert de sol
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.tGrass = { value: tex.grass }; sh.uniforms.tDirt = { value: tex.dirt }; sh.uniforms.tRock = { value: tex.rock };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aMix; varying vec3 vMix; varying vec3 vWp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMix = aMix; vWp = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D tGrass, tDirt, tRock; varying vec3 vMix; varying vec3 vWp;')
      .replace('#include <map_fragment>', /* glsl */ `
        float farK = smoothstep(14.0, 80.0, length(vViewPosition));
        vec3 cg = mix(texture2D(tGrass, vWp.xz * 0.16).rgb, texture2D(tGrass, vWp.xz * 0.023 + 0.3).rgb, 0.3 + 0.55 * farK) * vec3(0.78, 1.04, 0.66);
        // terre, sable et roche ne sont lus que là où ils apparaissent (la prairie plate ne paie que l'herbe) ;
        // les dérivées sont prises hors des branches pour garder des mipmaps corrects
        vec2 uvN = vWp.xz * 0.21, uvF = vWp.xz * 0.031 + 0.6, uvR = vWp.xz * 0.09;
        vec2 dNx = dFdx(uvN), dNy = dFdy(uvN), dFx = dFdx(uvF), dFy = dFdy(uvF), dRx = dFdx(uvR), dRy = dFdy(uvR);
        vec3 gcol = cg;
        if (vMix.x > 0.02 || vMix.y > 0.02) {
          vec3 cdN = textureGrad(tDirt, uvN, dNx, dNy).rgb, cdF = textureGrad(tDirt, uvF, dFx, dFy).rgb;
          vec3 cd = mix(cdN, cdF, 0.25 + 0.55 * farK);
          float grain = dot(cdN, vec3(0.6)), wave = 0.5 + 0.5 * sin(vWp.x * 2.3 + vWp.z * 0.7 + cdF.r * 5.0);
          vec3 cs = vec3(0.80, 0.62, 0.39) * (0.72 + 0.5 * grain) * (0.9 + 0.12 * wave * (1.0 - farK));
          // la terre apparaît d'abord dans les creux de la texture d'herbe : lisière irrégulière
          float wd = smoothstep(0.35, 0.65, vMix.x + (0.5 - dot(cg, vec3(0.6))) * 0.9) * smoothstep(0.02, 0.1, vMix.x);
          gcol = mix(gcol, cd * vec3(1.05, 0.98, 0.9), wd);
          gcol = mix(gcol, cs, smoothstep(0.2, 0.8, vMix.y + (grain - 0.5) * 0.3) * smoothstep(0.02, 0.1, vMix.y));
        }
        if (vMix.z > 0.02) gcol = mix(gcol, textureGrad(tRock, uvR, dRx, dRy).rgb * 0.9, smoothstep(0.3, 0.7, vMix.z));
        diffuseColor.rgb *= gcol * 0.95;`);
  };
  const mesh = new THREE.Mesh(geo, mat); mesh.receiveShadow = true; mesh.name = 'terrain';
  return mesh;
}

// --- Sapins : tronc + étages de branches retombantes, au contour en étoile irrégulière ; teinte sombre au cœur, claire aux pointes.
// Un InstancedMesh = un seul appel de dessin.
function pineGeometry() {
  const r = rng(4242), P = [], C = [], N = [], I = [];
  const dark = new THREE.Color('#0e2413'), light = new THREE.Color('#3f6b2e'), bark = new THREE.Color('#3b2a1d'), c = new THREE.Color();
  const push = (x, y, z, col, nx, ny, nz) => { P.push(x, y, z); C.push(col.r, col.g, col.b); const l = Math.hypot(nx, ny, nz) || 1; N.push(nx / l, ny / l, nz / l); return P.length / 3 - 1; };
  // tronc
  const TS = 6, TH = 2.2;
  for (let k = 0; k < TS; k++) { const a = (k / TS) * 6.2832, ca = Math.cos(a), sa = Math.sin(a); push(ca * 0.2, -0.3, sa * 0.2, bark, ca, 0, sa); push(ca * 0.1, TH, sa * 0.1, bark, ca, 0, sa); }
  for (let k = 0; k < TS; k++) { const a = k * 2, b = ((k + 1) % TS) * 2; I.push(a, a + 1, b, b, a + 1, b + 1); }
  // étages
  const TIERS = 10, H = 6.6, L = 9;
  for (let t = 0; t < TIERS; t++) {
    const u = t / (TIERS - 1), y = 1.0 + u * (H - 1.5), R = (2.0 * Math.pow(1 - u, 0.8) + 0.16) * (0.9 + r() * 0.2), rise = 0.62 + 0.25 * (1 - u), rot = r() * 6.2832;
    const apex = push(0, y + rise, 0, c.copy(dark).lerp(light, 0.1 + 0.25 * u), 0, 1, 0);
    const ring = [];
    for (let k = 0; k < 2 * L; k++) {
      const tip = k % 2 === 0, a = rot + (k / (2 * L)) * 6.2832 + (r() - 0.5) * 0.12, rr = R * (tip ? 0.82 + r() * 0.36 : 0.46 + r() * 0.16);
      const ca = Math.cos(a), sa = Math.sin(a), yy = y - (tip ? 0.34 + r() * 0.2 : 0.02) * (0.5 + R * 0.45);
      ring.push(push(ca * rr, yy, sa * rr, c.copy(dark).lerp(light, tip ? 0.75 + r() * 0.25 : 0.2), ca, tip ? 0.55 : 1.4, sa)); // normale : vers l'extérieur aux pointes, vers le haut dans les creux
    }
    for (let k = 0; k < 2 * L; k++) I.push(apex, ring[(k + 1) % (2 * L)], ring[k]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); geo.setIndex(I);
  return geo;
}
export function makeTrees(count) {
  const geo = pineGeometry();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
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
    const sc = 0.55 + r() * 0.6;
    q.setFromAxisAngle(up, r() * 6.28); s.set(sc * (0.85 + r() * 0.3), sc * (0.9 + r() * 0.35), sc * (0.85 + r() * 0.3)); p.set(x, height(x, z) - 0.1, z);
    m.compose(p, q, s); mesh.setMatrixAt(placed, m); colliders.add(x, z, 0.75 * sc + 0.2, 'tree', placed);
    c.setRGB(0.8 + r() * 0.45, 0.85 + r() * 0.35, 0.7 + r() * 0.4); mesh.setColorAt(placed, c);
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
// --- Rochers : six rochers moussus (Poly Haven, CC0) instanciés. Les emplacements et les collisions sont fixés tout de suite
// (même tirage qu'avant) ; les maillages arrivent quand decor/rocks.glb est chargé.
export function makeRocks(count, loadGLTF) {
  const group = new THREE.Group(); group.name = 'rocks';
  const bio = {}, r = rng(99), place = [];
  for (let i = 0; i < count; i++) {
    let a, d, x, z; do { a = r() * 6.28; d = 20 + r() * (R_OPEN - 20); x = Math.cos(a) * d; z = Math.sin(a) * d; } while (biome(x, z, bio).lake > 0.3);
    const sc = 0.5 + Math.pow(r(), 2.5) * 2.6;
    place.push({ x, z, sc, ry: r() * 6.28, tx: (r() - 0.5) * 0.3, tz: (r() - 0.5) * 0.3, sy: 0.8 + r() * 0.45 });
    colliders.add(x, z, sc * 0.95, 'rock', i);
  }
  loadGLTF('decor/rocks.glb').then((gltf) => {
    const src = []; gltf.scene.traverse((o) => { if (o.isMesh) src.push(o); });
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), e = new THREE.Euler();
    src.forEach((mesh0, v) => {
      const mine = place.filter((_, i) => i % src.length === v);
      mesh0.geometry.computeBoundingBox(); const bb = mesh0.geometry.boundingBox, k = 2.1 / Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z);
      const im = new THREE.InstancedMesh(mesh0.geometry, mesh0.material, mine.length);
      mine.forEach((pl, i) => { e.set(pl.tx, pl.ry, pl.tz); q.setFromEuler(e); s.set(pl.sc * k, pl.sc * k * pl.sy, pl.sc * k); p.set(pl.x, height(pl.x, pl.z) - bb.min.y * k * pl.sc * 0.55, pl.z); m.compose(p, q, s); im.setMatrixAt(i, m); });
      im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere(); group.add(im);
    });
  }).catch((e) => console.warn('rocks', e));
  return group;
}

// --- Montagnes lointaines : deux rideaux de crêtes au-delà du terrain, fondus dans la brume de l'horizon (aucune physique).
export function makeMountains() {
  const group = new THREE.Group(); group.name = 'mountains';
  const uniforms = { uHaze: { value: new THREE.Color() }, uLight: { value: new THREE.Color(1, 1, 1) } };
  [[620, 150, 0.52, 11], [1050, 300, 0.74, 37]].forEach(([R, H, haze, seed], li) => {
    const S = 220, P = [], A = [], I = [];
    for (let k = 0; k <= S; k++) {
      const a = (k / S) * 6.2832, u = Math.cos(a) * 3 + seed, v = Math.sin(a) * 3 + seed * 0.7;
      const ridge = 1 - Math.abs(2 * fbm(u * 1.3, v * 1.3, 4) - 1), top = H * (0.25 + 0.75 * ridge * fbm(u * 0.5 + 9, v * 0.5, 2) * 1.6);
      P.push(Math.cos(a) * R, -40, Math.sin(a) * R, Math.cos(a) * R, top, Math.sin(a) * R); A.push(0, 1);
      if (k < S) { const b = k * 2; I.push(b, b + 1, b + 2, b + 2, b + 1, b + 3); }
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('aT', new THREE.Float32BufferAttribute(A, 1)); geo.setIndex(I);
    const mat = new THREE.ShaderMaterial({ uniforms: { ...uniforms, uK: { value: haze } }, side: THREE.DoubleSide, depthWrite: false, fog: false,
      vertexShader: 'attribute float aT; varying float vT; varying float vY; void main() { vT = aT; vY = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 uHaze, uLight; uniform float uK; varying float vT; varying float vY;
        void main() { vec3 rock = mix(vec3(0.10, 0.15, 0.11), vec3(0.20, 0.21, 0.20), smoothstep(60.0, 240.0, vY)) * uLight;
          gl_FragColor = vec4(mix(rock, uHaze, clamp(uK + (1.0 - vT) * 0.22, 0.0, 1.0)), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` });
    const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = -900 + li * -1; group.add(mesh);
  });
  group.userData.uniforms = uniforms;
  return group;
}

// --- Herbe : lames instanciées qui suivent la voiture (fenêtre glissante), hauteur lue dans la texture, vent dans le shader.
const GRASS_VERT = /* glsl */ `
${GLSL_HEIGHT}
attribute vec2 aOff; attribute vec3 aRnd;
uniform vec2 uCenter, uCarA, uCarB; uniform float uP, uRadius, uTime, uSway;
uniform vec3 uSunDir, uSunCol, uAmb, uFog;
uniform float uFogD; uniform sampler2D tGrass;
varying vec3 vCol;
void main() {
  vec2 w = uCenter + mod(aOff - uCenter + uP * 0.5, uP) - uP * 0.5;
  float d = length(w - uCenter);
  vec2 hs = hsample(w);
  float keep = step(fract(aRnd.y * 7.31 + aRnd.z), hs.g);
  float fade = 1.0 - smoothstep(uRadius * 0.55, uRadius, d);
  vec2 ab = uCarB - uCarA; float tc = clamp(dot(w - uCarA, ab) / dot(ab, ab), 0.0, 1.0);
  float crush = smoothstep(1.0, 1.9, length(w - uCarA - ab * tc)); // herbe couchée sous la voiture
  // touffes : la hauteur varie par grandes taches, quelques brins dépassent
  float patchH = 0.55 + 0.6 * sin(w.x * 0.37 + sin(w.y * 0.23) * 2.0) * sin(w.y * 0.31 + 1.3);
  float hgt = (0.10 + aRnd.y * aRnd.y * 0.34) * (0.7 + 0.5 * patchH) * fade * keep * (0.15 + 0.85 * crush);
  float c = cos(aRnd.x * 6.2832), s = sin(aRnd.x * 6.2832);
  vec3 lp = position; lp.y *= hgt;
  float bend = position.y * position.y * hgt;
  float sway = sin(uTime * 1.7 + w.x * 0.16 + w.y * 0.12 + aRnd.z * 6.28) * uSway + sin(uTime * 2.9 + w.y * 0.3) * uSway * 0.35;
  vec2 lean = vec2(c, s) * (aRnd.z - 0.3) * 0.55 + vec2(sway * 0.9, sway * 0.45); // chaque brin penche d'un côté, le vent s'ajoute
  vec3 wp = vec3(w.x + c * lp.x + lean.x * bend, hs.r + lp.y * (1.0 - 0.15 * abs(aRnd.z - 0.3)), w.y + s * lp.x + lean.y * bend);
  vec4 mv = viewMatrix * vec4(wp, 1.0);
  gl_Position = projectionMatrix * mv;
  float t = clamp(position.y, 0.0, 1.0);
  // le brin prend la teinte du sol sous lui (même texture, lue de loin), plus claire et plus jaune vers la pointe
  vec3 ground = texture2D(tGrass, w * 0.023 + 0.3).rgb * vec3(0.78, 1.04, 0.66) * 0.95;
  vec3 base = mix(ground, ground.g * vec3(0.62, 1.0, 0.4), 0.45) * (0.75 + 0.45 * aRnd.x);
  base = mix(base, base.g * vec3(1.25, 1.1, 0.5), step(0.92, aRnd.z) * 0.6); // brins secs
  vec3 col = base * mix(0.5, 1.2, t);
  float lit = max(uSunDir.y, 0.0) * 0.8 + 0.2;
  col *= (uAmb + uSunCol * lit) * (0.4 + 0.6 * crush);
  float dist = length(mv.xyz);
  vCol = mix(col, uFog, 1.0 - exp(-uFogD * uFogD * dist * dist));
}`;
const GRASS_FRAG = /* glsl */ `
precision highp float;
varying vec3 vCol;
void main() {
  gl_FragColor = vec4(vCol, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function makeGrass(count, heightTex, tex) {
  const W = [0.015, 0.012, 0.007, 0.0];
  const P = [], I = [];
  [0, 0.34, 0.68].forEach((y, k) => { P.push(-W[k], y, 0, W[k], y, 0); });
  P.push(0, 1, 0);
  I.push(0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4, 4, 5, 6);
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setIndex(I);
  const off = new Float32Array(count * 2), rnd = new Float32Array(count * 3), r = rng(7), PATCH = 50;
  for (let i = 0; i < count; i++) { off[i * 2] = r() * PATCH; off[i * 2 + 1] = r() * PATCH; rnd[i * 3] = r(); rnd[i * 3 + 1] = r(); rnd[i * 3 + 2] = r(); }
  geo.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 2)); geo.setAttribute('aRnd', new THREE.InstancedBufferAttribute(rnd, 3));
  geo.instanceCount = count;
  const mat = new THREE.ShaderMaterial({
    vertexShader: GRASS_VERT, fragmentShader: GRASS_FRAG, side: THREE.DoubleSide,
    uniforms: {
      uHT: { value: heightTex }, uCenter: { value: new THREE.Vector2() }, uCarA: { value: new THREE.Vector2() }, uCarB: { value: new THREE.Vector2(1, 0) }, uP: { value: PATCH }, uRadius: { value: 24.5 }, tGrass: { value: tex.grass }, uTime: { value: 0 }, uSway: { value: 0.35 },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(1, 1, 1) }, uAmb: { value: new THREE.Color(0.3, 0.3, 0.3) }, uFog: { value: new THREE.Color() },
      uFogD: { value: 0.003 },
    },
  });
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.name = 'grass';
  return mesh;
}
