import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HALF, R_OPEN, R_WALL, height, heightV6, fbm, vnoise, gradient, biome, trail, pathDistance, cleared, jumpZone, setTerrainGrid } from './terrain.js';
import { ROAD, onRoad, roadDistance, removedRocks } from './road.js';
import { makeRoadTexture, ROAD_UNIFORMS_GLSL, ROAD_GLSL, ROAD_APPLY_GLSL } from './features/road-texture.js';
import { colliders } from './collide.js';
import { makeSandTexture } from './features/desert-sand.js';
import { fellable } from './features/felling-logic.js';

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function rng(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }

// --- Texture de hauteur (R = hauteur, G = densité d'herbe), lue par l'herbe et les lucioles dans les shaders.
export const HT_N = 512;
// Plaques de terre nue (0..1), chemins et tremplins compris : le sol y montre la texture de chemin, l'herbe n'y pousse pas.
// (pas de plaque au hasard le long des chemins : bordé d'herbe, un chemin se lit de loin)
export const dirtPatch = (x, z) => Math.max(trail(x, z), smooth(0.6, 0.74, fbm(x * 0.055 + 13, z * 0.055 + 41, 3)) * smooth(4, 10, pathDistance(x, z)));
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
    const paved = smooth(ROAD.edge + 0.5, ROAD.edge + 1.6, roadDistance(x, z)); // aucun brin sur la chaussée ni l'accotement
    const k = (j * HT_N + i) * 2; data[k] = h; data[k + 1] = dens * paved * (1 - dirtPatch(x, z) * 0.9) * (1 - smooth(0.04, 0.4, bio.desert)) * (1 - smooth(0.3, 0.6, bio.lake));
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
// Image absente ou trop lente (patience, en ms) : le sol prend une couleur unie, remplacée si l'image finit par arriver.
export async function loadGroundTextures(base, anisotropy = 8, patience = 10000, maxSize = Infinity) {
  const L = new THREE.ImageLoader();
  const one = (f, color) => new Promise((done) => {
    const flat = document.createElement('canvas'); flat.width = flat.height = 4;
    const c = flat.getContext('2d'); c.fillStyle = color; c.fillRect(0, 0, 4, 4);
    const t = new THREE.Texture(flat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = anisotropy; t.needsUpdate = true;
    const timer = setTimeout(() => done(t), patience), settle = () => { clearTimeout(timer); done(t); };
    // qualité basse : image réduite avant d'aller sur le GPU
    const fit = (img) => { if (img.width <= maxSize) return img; const cv = document.createElement('canvas'); cv.width = cv.height = maxSize; cv.getContext('2d').drawImage(img, 0, 0, maxSize, maxSize); return cv; };
    L.load(base + f, (img) => { t.dispose(); t.image = fit(img); t.needsUpdate = true; settle(); }, undefined, (e) => { console.warn('ground texture', f, e); settle(); }); // dispose : la taille change
  });
  const [grass, dirt, rock] = await Promise.all([one('textures/aerial_grass_rock.webp', '#6f7443'), one('textures/rocky_trail.webp', '#86735a'), one('textures/rock_face.webp', '#7c766d')]);
  return { grass, dirt, rock };
}

// --- Terrain : textures mélangées par sommet (herbe, terre/chemin ou éboulis, sable, roche, sous-bois des versants), chacune lue
// à deux échelles (près : le grain ; loin : les grandes taches, ce qui casse la répétition). Éclairage Lambert, ombres et brume de three.js.
// Le carré jouable est prolongé par une jupe (makeSkirt) : versants boisés puis montagnes, même matériau, sans physique.
const lerp = (a, b, t) => a + (b - a) * t;
const _g = { x: 0, z: 0 }, _bio = {}, _c = new THREE.Color();
const DRY = new THREE.Color(1.12, 1.05, 0.8), LUSH = new THREE.Color(0.8, 0.98, 0.78), FAR = new THREE.Color(0.62, 0.78, 0.6), MUD = new THREE.Color(0.45, 0.4, 0.34);
const WOOD = new THREE.Color(0.5, 0.6, 0.44), ALP = new THREE.Color(0.95, 0.9, 0.7), TRACK = new THREE.Color(0.8, 0.6, 0.42); // terre battue
// Couleur et mélange d'un sommet. col : teinte (multiplie les textures) ; mix : x terre/éboulis, y sable, z roche, w versant boisé.
function groundVertex(x, z, h, col, mix, k, nor) {
  gradient(x, z, _g); const slope = Math.hypot(_g.x, _g.z), r = Math.hypot(x, z); biome(x, z, _bio);
  if (nor) { const l = Math.hypot(_g.x, 1, _g.z); nor[k * 3] = -_g.x / l; nor[k * 3 + 1] = 1 / l; nor[k * 3 + 2] = -_g.z / l; }
  const hillW = Math.max(smooth(R_OPEN + 5, R_OPEN + 40, r) * smooth(0.12, 0.35, slope), smooth(R_WALL - 20, R_WALL + 6, r));
  const alp = hillW * smooth(120, 185, h + 60 * (vnoise(x * 0.02, z * 0.02) - 0.5)); // au-dessus de la limite des arbres
  _c.setRGB(1, 1, 1).lerp(LUSH, smooth(0.35, 0.7, fbm(x * 0.03 + 5, z * 0.03 + 2, 3)));
  _c.lerp(DRY, smooth(0.6, 0.8, fbm(x * 0.02 + 90, z * 0.02 + 30, 2)) * 0.7);
  _c.lerp(FAR, smooth(R_OPEN + 10, R_OPEN + 70, r) * 0.8 * (1 - hillW));
  _c.lerp(WOOD, hillW * (0.75 + 0.25 * smooth(0.3, 0.7, fbm(x * 0.012 + 3, z * 0.012 + 44, 2)))).lerp(ALP, alp * 0.8);
  const wet = smooth(0.25, 0.6, _bio.lake); _c.lerp(MUD, wet * 0.8);
  _c.lerp(TRACK, trail(x, z) * 0.75 * (1 - _bio.desert)); // chemins plus bruns que les plaques de terre
  _c.multiplyScalar(0.92 + 0.16 * vnoise(x * 0.4, z * 0.4));
  col[k * 3] = _c.r; col[k * 3 + 1] = _c.g; col[k * 3 + 2] = _c.b;
  const sand = smooth(0.15, 0.7, _bio.desert), n2 = fbm(x * 0.045 + 3, z * 0.045 + 8, 2);
  const scree = hillW * smooth(0.52, 0.68, fbm(x * 0.03 + 21, z * 0.03 + 4, 2)) * smooth(0.4, 0.8, slope) * 0.95;
  mix[k * 4] = Math.max(smooth(0.3, 0.52, slope) * 0.9 * (1 - hillW * 0.9) * (1 - 0.8 * smooth(R_OPEN - 8, R_OPEN + 20, r) * smooth(0.6, 0.4, n2 + 0.1)), dirtPatch(x, z) * (1 - hillW), wet, scree);
  mix[k * 4 + 1] = sand;
  // roche : partout sur les fortes pentes de la plaine ; sur les versants, seulement en affleurements (pente + bruit) et en altitude
  mix[k * 4 + 2] = Math.max(lerp(smooth(0.58, 0.85, slope), smooth(1.2, 1.75, slope + (n2 - 0.45) * 1.3), hillW), alp * smooth(0.35, 0.9, slope + (n2 - 0.5))) * (1 - sand);
  mix[k * 4 + 3] = hillW * (1 - alp);
}
function groundMaterial(tex) {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true }); // Lambert : bien moins cher que PBR sur un écran couvert de sol
  // Sable au soleil bas (main.js remplit : xy = direction horizontale du soleil, z = poids, nul en plein jour et la nuit).
  // À 17-18 h le sol plat ne reçoit presque plus de soleil direct (Lambert : 12 % à 7 degrés) et l'ambiance bleue du ciel, réglée
  // pour la prairie, grisait le sable orangé. Le sable seul est réchauffé, et ses pentes sont éclaircies face au soleil, assombries
  // et refroidies à l'opposé : les dunes se lisent comme sous une lumière rasante. Les ombres portées restent (on module la teinte).
  mat.userData.sand = { value: new THREE.Vector4(1, 0, 0, 0) };
  const sandTex = makeSandTexture(tex.dirt.anisotropy); // rides et grain du désert (calculés, aucun fichier)
  const road = makeRoadTexture(); // distance à l'axe de la route, cuite une fois
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.tSand = { value: sandTex }; sh.uniforms.tGrass = { value: tex.grass }; sh.uniforms.tDirt = { value: tex.dirt }; sh.uniforms.tRock = { value: tex.rock }; sh.uniforms.uSand = mat.userData.sand;
    sh.uniforms.tRoad = { value: road.texture }; sh.uniforms.uRoadBox = { value: road.box };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aMix; varying vec4 vMix; varying vec3 vWp; varying vec3 vNw;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMix = aMix; vWp = position; vNw = normal;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D tGrass, tDirt, tRock, tSand; uniform vec4 uSand; varying vec4 vMix; varying vec3 vWp; varying vec3 vNw;\n' + ROAD_UNIFORMS_GLSL)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + ROAD_APPLY_GLSL) // après la teinte par sommet : la route n'en prend rien
      .replace('#include <map_fragment>', /* glsl */ `
        // une seule paire de dérivées (celle de la position), dont toutes les autres se déduisent
        vec3 dWx = dFdx(vWp), dWy = dFdy(vWp);
        ` + ROAD_GLSL + /* glsl */ `
        if (roadA < 0.995) { // sous la route, le sol n'est pas lu
        float farK = smoothstep(14.0, 80.0, length(vViewPosition));
        vec3 cgF = textureGrad(tGrass, vWp.xz * 0.023 + 0.3, dWx.xz * 0.023, dWy.xz * 0.023).rgb;
        vec3 cg = mix(textureGrad(tGrass, vWp.xz * 0.16, dWx.xz * 0.16, dWy.xz * 0.16).rgb, cgF, 0.3 + 0.55 * farK) * vec3(0.78, 1.04, 0.66);
        // versants : sous-bois sombre, tacheté à grande échelle
        cg = mix(cg, cg * vec3(0.5, 0.58, 0.46) * (0.55 + 1.1 * cgF.g), vMix.w);
        // terre, sable et roche ne sont lus que là où ils apparaissent (la prairie plate ne paie que l'herbe) ;
        // les dérivées sont prises hors des branches pour garder des mipmaps corrects
        vec2 uvN = vWp.xz * 0.21, uvF = vWp.xz * 0.031 + 0.6, uvR = vWp.xz * 0.09, uvX = vWp.zy * 0.09, uvZ = vWp.xy * 0.09;
        vec2 dNx = dWx.xz * 0.21, dNy = dWy.xz * 0.21, dFx = dWx.xz * 0.031, dFy = dWy.xz * 0.031, dRx = dWx.xz * 0.09, dRy = dWy.xz * 0.09;
        vec2 dXx = dWx.zy * 0.09, dXy = dWy.zy * 0.09, dZx = dWx.xy * 0.09, dZy = dWy.xy * 0.09;
        vec3 gcol = cg;
        // sous le sable plein, la terre ne se voit plus : elle n'est pas lue, et les rides ne coûtent rien de plus
        if (vMix.x > 0.02 && vMix.y < 0.98) {
          vec3 cdN = textureGrad(tDirt, uvN, dNx, dNy).rgb, cdF = textureGrad(tDirt, uvF, dFx, dFy).rgb;
          vec3 cd = mix(cdN, cdF, 0.25 + 0.55 * farK);
          // la terre apparaît d'abord dans les creux de la texture d'herbe : lisière irrégulière
          float wd = smoothstep(0.35, 0.65, vMix.x + (0.5 - dot(cg, vec3(0.6))) * 0.9) * smoothstep(0.02, 0.1, vMix.x);
          gcol = mix(gcol, cd * mix(vec3(1.05, 0.98, 0.9), vec3(0.6, 0.6, 0.6), vMix.w), wd); // sur les versants : éboulis gris
        }
        if (vMix.y > 0.02) {
          // rides en travers du vent (7 m par motif) ; le même motif, bien plus grand, donne les taches et fait varier leur force
          mat2 wind = mat2(0.137, -0.04, 0.04, 0.137);
          vec2 dSx = wind * dWx.xz, dSy = wind * dWy.xz;
          vec2 uvS = wind * vWp.xz;
          vec3 sN = textureGrad(tSand, uvS, dSx, dSy).rgb, sF = textureGrad(tSand, uvS * 0.137 + 0.31, dSx * 0.137, dSy * 0.137).rgb;
          float rip = (sN.r - 0.5) * (0.25 + 1.1 * sF.b);
          vec3 cs = vec3(0.535, 0.305, 0.128) * (0.9 + 0.4 * rip + 0.2 * (sN.g - 0.5) * (1.0 - farK) + 0.22 * (sF.b - 0.5));
          if (uSand.z > 0.0) {
            float rake = dot(normalize(vNw).xz, uSand.xy); // > 0 : pente tournée vers le soleil
            vec3 lit = vec3(1.58, 1.09, 0.7) * (1.0 + clamp(rake * 3.4, -0.27, 0.7)); lit = mix(lit, lit * vec3(0.9, 0.96, 1.12), smoothstep(0.0, -0.12, rake));
            cs *= mix(vec3(1.0), lit, uSand.z);
          }
          gcol = mix(gcol, cs, smoothstep(0.2, 0.8, vMix.y + (sF.b - 0.5) * 0.5 + (sN.g - 0.5) * 0.15) * smoothstep(0.02, 0.1, vMix.y));
        }
        if (vMix.z > 0.02) {
          // roche projetée selon la face (les parois ne sont plus striées par l'étirement de la texture)
          vec3 an = vNw * vNw; an.y *= 0.7; an /= an.x + an.y + an.z;
          vec3 cr = textureGrad(tRock, uvR, dRx, dRy).rgb * an.y + textureGrad(tRock, uvX, dXx, dXy).rgb * an.x + textureGrad(tRock, uvZ, dZx, dZy).rgb * an.z;
          float wr = smoothstep(0.3, 0.7, vMix.z + (dot(cr, vec3(0.5)) - 0.35) * 0.5 * vMix.w);
          gcol = mix(gcol, mix(cr * 0.9, mix(cr, vec3(dot(cr, vec3(0.6))), 0.7) * vec3(1.0, 0.99, 0.96), vMix.w), wr); // versants : roche grise
        }
        diffuseColor.rgb *= gcol * 0.95;
        }`);
  };
  return mat;
}
export function makeTerrain(segs, tex) {
  setTerrainGrid(segs);
  const geo = new THREE.PlaneGeometry(2 * HALF, 2 * HALF, segs, segs);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position, n = pos.count, col = new Float32Array(n * 3), mix = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { const x = pos.getX(i), z = pos.getZ(i), h = height(x, z); pos.setY(i, h); groundVertex(x, z, h, col, mix, i); }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.setAttribute('aMix', new THREE.BufferAttribute(mix, 4));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, groundMaterial(tex)); mesh.receiveShadow = true; mesh.name = 'terrain';
  mesh.add(makeSkirt(segs, mesh.material));
  return mesh;
}
// Jupe : du bord du carré jusqu'à 780 m, en anneaux de plus en plus larges. Le premier anneau reprend exactement les sommets du
// bord du terrain (pas de fente).
function makeSkirt(segs, material) {
  const RINGS = 26, ROUT = 780, edge = [];
  for (let i = 0; i < segs; i++) edge.push([-HALF + (i / segs) * 2 * HALF, -HALF]);
  for (let i = 0; i < segs; i++) edge.push([HALF, -HALF + (i / segs) * 2 * HALF]);
  for (let i = 0; i < segs; i++) edge.push([HALF - (i / segs) * 2 * HALF, HALF]);
  for (let i = 0; i < segs; i++) edge.push([-HALF, HALF - (i / segs) * 2 * HALF]);
  const E = edge.length, n = E * (RINGS + 1), P = new Float32Array(n * 3), N = new Float32Array(n * 3), col = new Float32Array(n * 3), mix = new Float32Array(n * 4), I = [];
  for (let j = 0; j <= RINGS; j++) for (let e = 0; e < E; e++) {
    const [ex, ez] = edge[e], r0 = Math.hypot(ex, ez), t = Math.pow(j / RINGS, 1.7), rr = r0 + (ROUT - r0) * t, x = (ex / r0) * rr, z = (ez / r0) * rr, k = j * E + e;
    const h = j === RINGS ? height(x, z) - 60 : height(x, z); // le dernier anneau plonge : pas de bord flottant
    P[k * 3] = x; P[k * 3 + 1] = h; P[k * 3 + 2] = z; groundVertex(x, z, h, col, mix, k, N);
  }
  for (let j = 0; j < RINGS; j++) for (let e = 0; e < E; e++) { const a = j * E + e, b = j * E + ((e + 1) % E), c = a + E, d = b + E; I.push(a, b, c, b, d, c); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.setAttribute('aMix', new THREE.BufferAttribute(mix, 4)); geo.setIndex(I);
  const mesh = new THREE.Mesh(geo, material); mesh.name = 'skirt'; mesh.frustumCulled = false; mesh.receiveShadow = false;
  return mesh;
}

const slopeV6 = (x, z) => Math.hypot(heightV6(x + 0.6, z) - heightV6(x - 0.6, z), heightV6(x, z + 0.6) - heightV6(x, z - 0.6)) / 1.2;
// --- Épicéas. Trois géométries pour le même arbre (10 m à l'échelle 1, houppier à partir de 1,5 m) :
//   près  : tronc + ~75 rameaux (cartes en toit, texture de rameau à aiguilles découpée par alpha) + cœur sombre opaque ;
//   loin  : la même construction en 7 verticilles (~170 triangles), même texture, donc même teinte et même silhouette ;
//   ombre : étages pleins (les cartes projetteraient des rectangles).
// L'atlas (rameau vu de dessus, écorce, aiguilles serrées) est dessiné au chargement : aucun fichier.
export function makeTreeAtlas(anisotropy = 4) {
  const S = 512, cv = document.createElement('canvas'); cv.width = cv.height = S; const c = cv.getContext('2d'), r = rng(77);
  const BW = 384, cx = BW / 2, segs = [];
  const seg = (x, y, ang, len, lw) => { const x1 = x + Math.sin(ang) * len, y1 = y - Math.cos(ang) * len; segs.push([x, y, x1, y1, ang, len, lw]); return [x1, y1]; };
  seg(cx, 508, 0, 494, 4.5);
  for (let s = 0.03; s < 0.975; s += 0.027) for (const side of [-1, 1]) {
    const prof = s < 0.12 ? 0.5 + (s / 0.12) * 0.5 : Math.pow(1 - s, 0.72) * 1.02 + 0.02;
    const len = 176 * prof * (0.86 + r() * 0.2), ang = side * ((62 - 24 * s) * Math.PI / 180 + (r() - 0.5) * 0.14);
    const x0 = cx, y0 = 508 - (s + (side > 0 ? 0.012 : 0)) * 494;
    seg(x0, y0, ang, len, 2.2);
    for (let d = Math.max(14, len * 0.16); d < len * 0.86; d += 15 + r() * 5) for (const s2 of [-1, 1]) {
      if (r() < 0.12) continue;
      seg(x0 + Math.sin(ang) * d, y0 - Math.cos(ang) * d, ang + s2 * (0.55 + r() * 0.3), (len - d) * (0.3 + r() * 0.16) + 5, 1.4);
    }
  }
  c.lineCap = 'round';
  const needles = (lw, pick, skip, lenK) => {
    c.lineWidth = lw;
    for (const [x0, y0, x1, y1, ang, len] of segs) for (let d = 1; d < len + 3; d += 2.1) {
      const t = d / len, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
      for (const sd of [-1, 1]) {
        if (r() < skip) continue;
        const a = ang + sd * (0.62 + r() * 0.42), L = (7.5 + r() * 5.5) * lenK * (t > 1 ? 0.7 : 1);
        c.strokeStyle = pick(t); c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.sin(a) * L, y - Math.cos(a) * L); c.stroke();
      }
    }
  };
  needles(3.0, () => '#0e1f15', 0, 1.08);
  for (const [x0, y0, x1, y1, , , lw] of segs) { c.strokeStyle = '#2e2218'; c.lineWidth = lw; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); }
  const MID = ['#1f3524', '#253f2a', '#2c4a2b', '#1a2f21', '#33522f'], TIP = ['#446534', '#52733c', '#5f7f45'];
  needles(1.5, () => MID[(r() * MID.length) | 0], 0.15, 1);
  needles(1.1, (t) => (t > 0.55 || r() < 0.2 ? TIP[(r() * TIP.length) | 0] : MID[4]), 0.62, 0.95);
  // écorce (en haut à droite) et aiguilles serrées (en bas à droite, pour le cœur du houppier)
  c.fillStyle = '#3a2d24'; c.fillRect(392, 0, 120, 256);
  for (let i = 0; i < 420; i++) { c.strokeStyle = ['#2a1f18', '#4a3a2e', '#55463a', '#221a14', '#5d5146'][(r() * 5) | 0]; c.lineWidth = 0.8 + r() * 2.2; const x = 394 + r() * 116, y = r() * 256; c.beginPath(); c.moveTo(x, y); c.lineTo(x + (r() - 0.5) * 4, y + 8 + r() * 30); c.stroke(); }
  c.fillStyle = '#16301f'; c.fillRect(392, 256, 120, 256);
  for (let i = 0; i < 2600; i++) { c.strokeStyle = r() < 0.2 ? MID[(r() * 5) | 0] : ['#1a3622', '#203f27', '#12261a'][(r() * 3) | 0]; c.lineWidth = 1.3; const x = 394 + r() * 116, y = 258 + r() * 252, a = r() * 6.28; c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.sin(a) * 9, y + Math.cos(a) * 9); c.stroke(); }
  // Les pixels transparents prennent la teinte moyenne des aiguilles : pas de liseré noir au filtrage ni dans les mipmaps.
  const img = c.getImageData(0, 0, S, S), d = img.data; let n = 0, mr = 0, mg = 0, mb = 0;
  for (let i = 0; i < d.length; i += 4) if ((i / 4) % S < BW && d[i + 3] > 200) { mr += d[i]; mg += d[i + 1]; mb += d[i + 2]; n++; }
  mr /= n; mg /= n; mb /= n;
  for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 12) { d[i] = mr; d[i + 1] = mg; d[i + 2] = mb; } else if (d[i + 3] < 255) { const a = d[i + 3] / 255; d[i] = d[i] * a + mr * (1 - a); d[i + 1] = d[i + 1] * a + mg * (1 - a); d[i + 2] = d[i + 2] * a + mb * (1 - a); } }
  return coverageTexture(d, S, S, BW / S, anisotropy);
}
// Texture RGBA découpée par alpha, avec des mipmaps faits à la main : à chaque niveau l'alpha est rehaussé pour que la part de
// pixels au-dessus du seuil reste celle du niveau 0 (sinon le feuillage s'amincit puis disparaît avec la distance).
// frac : part de la largeur où l'alpha compte (le reste de l'atlas est opaque).
function coverageTexture(d, W, H, frac, anisotropy) {
  const THR = ALPHA_CUT * 255, cover = (a, w, h, k) => { const bw = Math.max(1, Math.round(w * frac)); let n = 0; for (let y = 0; y < h; y++) for (let x = 0; x < bw; x++) if (a[(y * w + x) * 4 + 3] * k > THR) n++; return n / (h * bw); };
  const target = cover(d, W, H, 1), mips = [{ data: new Uint8Array(d), width: W, height: H }];
  let prev = new Float32Array(d), w = W, h = H;
  while (w > 1 || h > 1) {
    const nw = Math.max(1, w >> 1), nh = Math.max(1, h >> 1), sx = w > 1 ? 1 : 0, sy = h > 1 ? 1 : 0, cur = new Float32Array(nw * nh * 4);
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) for (let ch = 0; ch < 4; ch++) { const i = ((y << sy) * w + (x << sx)) * 4 + ch; cur[(y * nw + x) * 4 + ch] = (prev[i] + prev[i + 4 * sx] + prev[i + w * 4 * sy] + prev[i + (w * sy + sx) * 4]) / 4; }
    let lo = 1, hi = 6; for (let it = 0; it < 12; it++) { const mid = (lo + hi) / 2; if (cover(cur, nw, nh, mid) < target) lo = mid; else hi = mid; }
    const out = new Uint8Array(nw * nh * 4), bw = Math.max(1, Math.round(nw * frac));
    for (let i = 0; i < nw * nh; i++) { out[i * 4] = cur[i * 4]; out[i * 4 + 1] = cur[i * 4 + 1]; out[i * 4 + 2] = cur[i * 4 + 2]; out[i * 4 + 3] = Math.min(255, cur[i * 4 + 3] * (i % nw < bw ? hi : 1)); }
    mips.push({ data: out, width: nw, height: nh }); prev = cur; w = nw; h = nh;
  }
  const tex = new THREE.DataTexture(mips[0].data, W, H, THREE.RGBAFormat); tex.mipmaps = mips;
  tex.colorSpace = THREE.SRGBColorSpace; tex.generateMipmaps = false; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter; tex.anisotropy = anisotropy; tex.needsUpdate = true;
  return tex;
}
// Arbre entier vu de côté, rendu une fois au chargement à partir du modèle détaillé (couleur et ombrage propre, sans éclairage).
// Sert aux arbres des versants : deux plans croisés, 4 triangles par arbre au lieu d'une centaine.
const IMP = { x: 2.9, y0: -0.5, y1: 10.4 };
function bakeImpostor(renderer, geo, atlas) {
  const W = 256, H = 512, rt = new THREE.WebGLRenderTarget(W, H), scene = new THREE.Scene();
  const cam = new THREE.OrthographicCamera(-IMP.x, IMP.x, IMP.y1, IMP.y0, 0.1, 30); cam.position.set(0, 0, 12); cam.lookAt(0, 0, 0);
  // racine carrée en sortie : garde de la précision dans les verts sombres sur 8 bits
  const mat = new THREE.ShaderMaterial({ uniforms: { map: { value: atlas } }, vertexColors: true, side: THREE.DoubleSide,
    vertexShader: 'varying vec2 vUv; varying vec3 vC; void main() { vUv = uv; vC = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D map; varying vec2 vUv; varying vec3 vC; void main() { vec4 t = texture2D(map, vUv); if (t.a < ${ALPHA_CUT.toFixed(2)}) discard; gl_FragColor = vec4(sqrt(t.rgb * vC), 1.0); }` });
  scene.add(new THREE.Mesh(geo, mat));
  const prevTarget = renderer.getRenderTarget(), prevColor = renderer.getClearColor(new THREE.Color()), prevAlpha = renderer.getClearAlpha();
  renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(scene, cam);
  const d = new Uint8Array(W * H * 4); renderer.readRenderTargetPixels(rt, 0, 0, W, H, d);
  renderer.setRenderTarget(prevTarget); renderer.setClearColor(prevColor, prevAlpha); rt.dispose(); mat.dispose();
  const enc = (b) => { const l = (b / 255) ** 2; return 255 * (l <= 0.0031308 ? l * 12.92 : 1.055 * Math.pow(l, 1 / 2.4) - 0.055); };
  let n = 0, mr = 0, mg = 0, mb = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 128) { d[i] = enc(d[i]); d[i + 1] = enc(d[i + 1]); d[i + 2] = enc(d[i + 2]); d[i + 3] = 255; mr += d[i]; mg += d[i + 1]; mb += d[i + 2]; n++; } else d[i + 3] = 0;
  mr /= n || 1; mg /= n || 1; mb /= n || 1;
  for (let i = 0; i < d.length; i += 4) if (!d[i + 3]) { d[i] = mr; d[i + 1] = mg; d[i + 2] = mb; }
  return coverageTexture(d, W, H, 1, 2);
}
function impostorGeometry() {
  const P = [], N = [], U = [], C = [], I = [];
  for (const [ax, az] of [[1, 0], [0, 1]]) {
    const b = P.length / 3;
    for (const [sx, y, u, v] of [[-1, IMP.y0, 0, 0], [1, IMP.y0, 1, 0], [-1, IMP.y1, 0, 1], [1, IMP.y1, 1, 1]]) { P.push(ax * sx * IMP.x, y, az * sx * IMP.x); N.push(ax * sx, 0.55, az * sx); U.push(u, v); C.push(0.8, 0.8, 0.8); } // teinte réglée à l'œil sur le niveau lointain
    I.push(b, b + 1, b + 2, b + 2, b + 1, b + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); geo.setIndex(I);
  return geo;
}
const ALPHA_CUT = 0.42, UV_BOUGH = 0.75, UV_BARK = [0.80, 0.03, 0.97, 0.47], UV_CORE = [0.80, 0.53, 0.97, 0.97];
function spruceGeometry({ whorls, per, segs, coreK, coreG, wide, seed }) {
  const r = rng(seed), P = [], N = [], U = [], C = [], I = [];
  const H = 10, Y0 = 1.5;
  const push = (x, y, z, nx, ny, nz, u, v, g) => { P.push(x, y, z); const l = Math.hypot(nx, ny, nz) || 1; N.push(nx / l, ny / l, nz / l); U.push(u, v); C.push(g, g, g); return P.length / 3 - 1; };
  const radius = (u) => 2.3 * Math.pow(1 - u, 0.8) + 0.2;
  // tronc
  const TS = 6;
  for (let k = 0; k <= TS; k++) { const a = (k / TS) * 6.2832, ca = Math.cos(a), sa = Math.sin(a), u = UV_BARK[0] + (UV_BARK[2] - UV_BARK[0]) * (k / TS);
    push(ca * 0.24, -0.5, sa * 0.24, ca, 0, sa, u, UV_BARK[3], 0.85); push(ca * 0.04, H - 0.6, sa * 0.04, ca, 0, sa, u, UV_BARK[1], 0.6); }
  for (let k = 0; k < TS; k++) { const a = k * 2, b = a + 2; I.push(a, a + 1, b, b, a + 1, b + 1); }
  // cœur du houppier : cônes sombres en étoile, opaques (on ne voit pas à travers l'arbre)
  const CS = 8, CT = Math.max(2, Math.round(whorls / 4));
  for (let t = 0; t < CT; t++) {
    const u0 = t / CT, y = Y0 + 0.5 + u0 * (H - Y0 - 1.2), R = radius(u0) * coreK, top = y + (H - Y0) / CT * 1.5, rot = r() * 6.28;
    const apex = push(0, Math.min(top, H - 0.15), 0, 0, 1, 0, (UV_CORE[0] + UV_CORE[2]) / 2, UV_CORE[1], coreG * 1.15), ring = [];
    for (let k = 0; k < CS; k++) { const a = rot + (k / CS) * 6.2832, rr = R * (k % 2 ? 0.7 : 1.05), ca = Math.cos(a), sa = Math.sin(a);
      ring.push(push(ca * rr, y - (k % 2 ? 0 : 0.25), sa * rr, ca, 0.7, sa, UV_CORE[0] + (UV_CORE[2] - UV_CORE[0]) * (k / CS), UV_CORE[3], coreG)); }
    for (let k = 0; k < CS; k++) I.push(apex, ring[(k + 1) % CS], ring[k]);
  }
  // rameaux : carte en toit (arête au centre, bords tombants), qui part du tronc, monte un peu puis retombe
  // sections le long du rameau : position (0 = tronc, 1 = pointe) et demi-largeur, d'après le contour dessiné dans l'atlas
  const KT = segs >= 4 ? [0, 0.12, 0.3, 0.66, 1] : [0, 0.3, 1], KW = segs >= 4 ? [0.46, 0.74, 0.97, 0.64, 0.22] : [0.5, 0.97, 0.22];
  segs = KT.length - 1;
  const bough = (y, a, L, up, droop, shade, tilt) => {
    const ca = Math.cos(a), sa = Math.sin(a), tx = -sa, tz = ca, W = L * wide, base = P.length / 3;
    for (let j = 0; j <= segs; j++) {
      const t = KT[j], hw = KW[j], d = L * (0.04 + 0.96 * t), yy = y + L * (up * t - droop * t * t) + 0.06 * L * Math.max(0, t - 0.8) * 5 * 0.2;
      const g = shade * (0.42 + 0.58 * Math.pow(t, 0.7)), w = W * hw, drop = Math.sin(tilt) * w, ww = Math.cos(tilt) * w, du = (UV_BOUGH / 2) * hw;
      const ny = 0.4 + 0.4 * t, v = 0.99 - 0.965 * t; // normales surtout radiales : un côté de l'arbre au soleil, l'autre à l'ombre
      push(ca * d - tx * ww, yy - drop, sa * d - tz * ww, ca - tx * 0.5, ny * 0.8, sa - tz * 0.5, UV_BOUGH / 2 - du, v, g * 0.9);
      push(ca * d, yy, sa * d, ca, ny, sa, UV_BOUGH / 2, v, g);
      push(ca * d + tx * ww, yy - drop, sa * d + tz * ww, ca + tx * 0.5, ny * 0.8, sa + tz * 0.5, UV_BOUGH / 2 + du, v, g * 0.9);
    }
    for (let j = 0; j < segs; j++) { const b = base + j * 3; I.push(b, b + 1, b + 3, b + 3, b + 1, b + 4, b + 1, b + 2, b + 4, b + 4, b + 2, b + 5); }
  };
  for (let i = 0; i < whorls; i++) {
    const u = i / (whorls - 1), y = Y0 + Math.pow(u, 0.92) * (H - Y0 - 0.9), R = radius(u), n = Math.max(3, Math.round(per * (1 - 0.3 * u))), rot = r() * 6.2832;
    for (let k = 0; k < n; k++) bough(y + (r() - 0.5) * 0.25, rot + ((k + (r() - 0.5) * 0.5) / n) * 6.2832, R * (0.82 + r() * 0.34), 0.06 + 0.42 * u, 0.5 * (1 - u) + 0.14, (0.78 + 0.22 * u) * (0.86 + r() * 0.24), 0.42 + r() * 0.25);
  }
  // flèche : deux cartes verticales croisées
  for (const a of [0.4, 1.97]) { const ca = Math.cos(a) * 0.3, sa = Math.sin(a) * 0.3, b = P.length / 3;
    push(-ca, H - 1.1, -sa, -ca, 0.6, -sa, 0.1, 0.5, 0.9); push(ca, H - 1.1, sa, ca, 0.6, sa, UV_BOUGH - 0.1, 0.5, 0.9); push(-ca * 0.3, H + 0.25, -sa * 0.3, 0, 1, 0, 0.25, 0.03, 1); push(ca * 0.3, H + 0.25, sa * 0.3, 0, 1, 0, UV_BOUGH - 0.25, 0.03, 1);
    I.push(b, b + 1, b + 2, b + 2, b + 1, b + 3); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); geo.setIndex(I);
  return geo;
}
// Géométrie d'ombre : étages pleins en étoile, aux cotes de l'épicéa.
function spruceShadowGeometry() {
  const r = rng(4242), P = [], I = [];
  for (let k = 0; k < 5; k++) { const a = (k / 5) * 6.2832; P.push(Math.cos(a) * 0.22, -0.3, Math.sin(a) * 0.22, Math.cos(a) * 0.1, 3, Math.sin(a) * 0.1); }
  for (let k = 0; k < 5; k++) { const a = k * 2, b = ((k + 1) % 5) * 2; I.push(a, a + 1, b, b, a + 1, b + 1); }
  const TIERS = 6, L = 7;
  for (let t = 0; t < TIERS; t++) {
    const u = t / (TIERS - 1), y = 1.3 + u * 7.2, R = (2.3 * Math.pow(1 - u, 0.8) + 0.25) * (0.9 + r() * 0.2), rot = r() * 6.2832, apex = P.length / 3; P.push(0, Math.min(10.2, y + 2.4), 0);
    for (let k = 0; k < 2 * L; k++) { const a = rot + (k / (2 * L)) * 6.2832, rr = R * (k % 2 ? 0.55 : 1); P.push(Math.cos(a) * rr, y - (k % 2 ? 0 : 0.5), Math.sin(a) * rr); }
    for (let k = 0; k < 2 * L; k++) I.push(apex, apex + 1 + ((k + 1) % (2 * L)), apex + 1 + k);
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setIndex(I); return geo;
}
// Matériau des arbres. near = true : niveau de détail proche. Aucun tramage (il se voyait comme une moustiquaire, surtout au
// téléphone où l'image est agrandie) : tout se fait dans le vertex shader, en resserrant l'arbre sur son axe.
//   relais des niveaux (uLod = début et fin, distance arbre-caméra) : l'arbre détaillé s'ouvre à l'intérieur de l'arbre simple
//   encore entier, puis l'arbre simple se referme à l'intérieur de l'arbre détaillé. L'un des deux est toujours plein.
//   arbre contre la caméra ou entre la caméra et la voiture (aHide, par arbre, calculé par Forest.clear) : le feuillage se replie
//   en un cinquième de seconde et il ne reste que le tronc, qui est l'obstacle réel ; le tronc ne s'efface que contre l'objectif ou dans l'axe même de la visée.
// Éclairage calculé par sommet (soleil ou lune enveloppant, ciel, phares) : le fragment ne fait qu'une lecture de texture, ce qui
// compte car le feuillage se recouvre beaucoup. main.js remplit shared (mêmes valeurs que l'herbe).
function treeMaterial(atlas, near, shared, a2c) {
  return new THREE.ShaderMaterial({
    uniforms: { map: { value: atlas }, ...shared }, vertexColors: true, side: THREE.DoubleSide, alphaToCoverage: a2c,
    defines: { ALPHA_CUT: ALPHA_CUT.toFixed(2), ...(near ? { NEAR_LOD: 1 } : {}), ...(a2c ? { A2C: 1 } : {}) },
    vertexShader: /* glsl */ `
      uniform vec2 uLod; uniform vec3 uSunDir, uSunCol, uAmb, uHeadCol; uniform vec3 uHeadPos[2]; uniform vec3 uHeadDir[2]; uniform float uFogD;
      #ifdef NEAR_LOD
        attribute float aHide;
      #endif
      varying vec2 vUv; varying vec3 vCol; varying float vFog;
      void main() {
        float lod = smoothstep(uLod.x, uLod.y, distance(instanceMatrix[3].xz, cameraPosition.xz));
        #ifdef NEAR_LOD
          float open = 1.0 - smoothstep(0.5, 1.0, lod);
          open *= 1.0 - clamp(uv.x < 0.78 || uv.y > 0.5 ? aHide : aHide - 1.0, 0.0, 1.0); // 0..1 : le feuillage se replie ; 1..2 : le tronc aussi (il est repéré par sa place dans l'atlas)
        #else
          float open = smoothstep(0.0, 0.5, lod);
        #endif
        vec4 wp = instanceMatrix * vec4(position.x * open, position.y, position.z * open, 1.0);
        vec3 n = normalize(mat3(instanceMatrix) * normal);
        vec4 mv = viewMatrix * wp; vUv = uv;
        gl_Position = open < 0.02 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
        // soleil enveloppant (le feuillage laisse passer un peu de lumière), ciel plus fort vers le haut
        vec3 light = uAmb * (0.5 + 0.5 * n.y) + uSunCol * max(dot(n, uSunDir) * 0.8 + 0.2, 0.0);
        if (uHeadCol.r > 0.0) for (int i = 0; i < 2; i++) {
          vec3 L = uHeadPos[i] - wp.xyz; float d = length(L); L /= d;
          float cone = smoothstep(0.896, 0.985, dot(-L, uHeadDir[i])), q = min(d / 130.0, 1.0); q *= q;
          light += uHeadCol * cone * pow(max(d, 0.5), -1.3) * (1.0 - q * q) * max(dot(n, L) * 0.7 + 0.3, 0.0);
        }
        vCol = color * instanceColor * light * 1.2;
        float dist = length(mv.xyz); vFog = 1.0 - exp(-uFogD * uFogD * dist * dist);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D map; uniform vec3 uFog;
      varying vec2 vUv; varying vec3 vCol; varying float vFog;
      void main() {
        vec4 t = texture2D(map, vUv);
        #ifdef A2C
          float a = clamp((t.a - ALPHA_CUT) / max(fwidth(t.a), 0.0001) + 0.5, 0.0, 1.0); if (a < 0.02) discard; // contour net d'un pixel : pleine couverture à l'intérieur, même de loin
        #else
          float a = 1.0; if (t.a < ALPHA_CUT) discard;
        #endif
        gl_FragColor = vec4(t.rgb * vCol, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb = mix(gl_FragColor.rgb, uFog, vFog); // brume après le tone mapping, comme three.js le fait pour le sol (sinon les arbres blanchissent plus vite que lui)
      }`,
  });
}
// Forêt : arbres de la plaine (collisions, mêmes emplacements qu'avant) + forêt des versants et des crêtes (hors d'atteinte, sans
// collision). main.js appelle update() avec la caméra : les arbres proches passent en niveau détaillé, et ceux qui entourent le
// centre d'intérêt projettent une ombre.
export class Forest {
  constructor({ renderer, count, hillCount, hillSteps, nearMax = 220, casterMax = 170, a2c = false, anisotropy = 4 }) {
    const atlas = makeTreeAtlas(anisotropy);
    this.shared = { uLod: { value: new THREE.Vector2(50, 60) },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(1, 1, 1) }, uAmb: { value: new THREE.Color(0.3, 0.3, 0.3) }, uFog: { value: new THREE.Color() }, uFogD: { value: 0.003 },
      uHeadCol: { value: new THREE.Color(0, 0, 0) }, uHeadPos: { value: [new THREE.Vector3(), new THREE.Vector3()] }, uHeadDir: { value: [new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, 1)] } };
    const farGeo = spruceGeometry({ whorls: 5, per: 4, segs: 2, coreK: 0.66, coreG: 0.8, wide: 0.56, seed: 11 });
    const nearGeo = spruceGeometry({ whorls: 12, per: 6, segs: 4, coreK: 0.5, coreG: 0.55, wide: 0.44, seed: 5 });
    const hillGeo = impostorGeometry(), hillMat = treeMaterial(bakeImpostor(renderer, nearGeo, atlas), false, this.shared, a2c);
    const farMat = treeMaterial(atlas, false, this.shared, a2c), nearMat = treeMaterial(atlas, true, this.shared, a2c);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
    const g = { x: 0, z: 0 }, bio = {};
    // plaine : même tirage qu'avant (emplacements et rayons de collision inchangés), arbres plus grands
    const r = rng(1234); this.trees = new THREE.InstancedMesh(farGeo, farMat, count);
    let placed = 0, tries = 0;
    while (placed < count && tries < count * 40) {
      tries++;
      const a = r() * Math.PI * 2, d = 24 + Math.pow(r(), 0.5) * (R_OPEN + 62 - 24);
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      if (slopeV6(x, z) > (d > 150 ? 0.7 : 0.42)) continue; // pente de l'ancien relief : le tirage, donc les emplacements, ne changent pas
      if (fbm(x * 0.035 + 77, z * 0.035 + 13, 3) < 0.5 && r() > 0.12) continue; // forêt par bosquets
      biome(x, z, bio); if (bio.lake > 0.12 || bio.desert > 0.3) continue;
      const sc = 0.55 + r() * 0.6, k = 0.72 + (sc - 0.55) * 1.2, ry = r() * 6.28, s1 = r(), s2 = r(), s3 = r(), c1 = r(), c2 = r(), c3 = r();
      if (d > R_OPEN) { gradient(x, z, g); if (Math.hypot(g.x, g.z) > 0.8) continue; }
      if (bio.desert > 0.02) continue; // pas d'épicéa au bord des dunes
      if (cleared(x, z)) continue; // chemins, tremplins et leur réception restent dégagés
      q.setFromAxisAngle(up, ry); s.set(k * (0.88 + s1 * 0.24), k * (0.9 + s2 * 0.3), k * (0.88 + s3 * 0.24)); p.set(x, height(x, z) - 0.1, z);
      m.compose(p, q, s); this.trees.setMatrixAt(placed, m); colliders.add(x, z, 0.3 * k + 0.12, 'tree', placed, 10.25 * s.y).tree = fellable([{ mesh: this.trees, i: placed }], p.y, this); // tronc (0,24 m x échelle) + marge : plus de mur invisible sous les branches
      c.setRGB(0.84 + c1 * 0.3, 0.86 + c2 * 0.26, 0.8 + c3 * 0.3); this.trees.setColorAt(placed, c);
      placed++;
    }
    this.trees.count = placed; this.trees.userData.max = placed;
    // versants et crêtes, au-delà de la limite de la voiture
    const r2 = rng(808), hm = [], steps = hillSteps || [hillCount]; this.hill = new THREE.InstancedMesh(hillGeo, hillMat, hillCount);
    placed = 0; tries = 0;
    while (placed < hillCount && tries < hillCount * 40) {
      tries++;
      const a = r2() * Math.PI * 2, d = 206 + Math.pow(r2(), 1.25) * 255, x = Math.cos(a) * d, z = Math.sin(a) * d, h = height(x, z);
      if (fbm(x * 0.021 + 7, z * 0.021 + 3, 3) < 0.4 && r2() > 0.1) continue;
      if (h > 150 + 50 * vnoise(x * 0.02, z * 0.02)) continue; // limite des arbres
      gradient(x, z, g); if (Math.hypot(g.x, g.z) > 1.7) continue;
      const k = 0.85 + r2() * 0.75 + (d > 300 ? 0.25 : 0);
      q.setFromAxisAngle(up, r2() * 6.28); s.set(k, k * (0.9 + r2() * 0.3), k); p.set(x, h - 0.3, z); m.compose(p, q, s);
      const v = 0.8 + r2() * 0.3; c.setRGB(v * (0.92 + r2() * 0.16), v, v * (0.9 + r2() * 0.2));
      // au bord de la zone atteignable : tronc solide (arbres présents à tous les niveaux)
      const col = d < 224 && placed < steps[0] ? colliders.add(x, z, 0.3 * k + 0.12, 'tree', -1, 10.25 * s.y) : null;
      hm.push({ d, g: steps.findIndex((n) => placed < n), m: m.toArray(), c: c.toArray(), y: p.y, col });
      placed++;
    }
    // rangés par niveau de qualité (préfixes), puis du centre vers l'extérieur : à peu près d'avant en arrière vu de la plaine
    hm.sort((a, b) => a.g - b.g || a.d - b.d).forEach((t, i) => { this.hill.instanceMatrix.array.set(t.m, i * 16); this.hill.setColorAt(i, c.fromArray(t.c)); if (t.col) t.col.tree = fellable([{ mesh: this.hill, i }], t.y, this); });
    this.hill.count = placed; this.hill.userData.max = placed;
    for (const im of [this.trees, this.hill]) { im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true; im.castShadow = false; im.receiveShadow = false; im.frustumCulled = false; }
    this.near = new THREE.InstancedMesh(nearGeo, nearMat, nearMax); this.near.count = 0; this.near.frustumCulled = false;
    this.near.renderOrder = -3; this.trees.renderOrder = -2; this.hill.renderOrder = -1; // du plus proche au plus lointain, avant le sol
    this.near.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.near.setColorAt(0, c); this.near.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.hide = new THREE.InstancedBufferAttribute(new Float32Array(nearMax), 1); this.hide.setUsage(THREE.DynamicDrawUsage); nearGeo.setAttribute('aHide', this.hide);
    this.hidden = new Map([[this.trees, new Float32Array(this.trees.userData.max)], [this.hill, new Float32Array(this.hill.userData.max)]]); // repli en cours, par arbre
    this.fallState = new Map([[this.trees, new Uint8Array(this.trees.userData.max)], [this.hill, new Uint8Array(this.hill.userData.max)]]); // 0 debout, 1 abattu, 2 disparu
    this.casterSrc = new Int32Array(casterMax); // arbre recopié dans chaque ombre
    this.casters = new THREE.InstancedMesh(spruceShadowGeometry(), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false }), casterMax);
    this.casters.castShadow = true; this.casters.frustumCulled = false; this.casters.count = 0; this.casters.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.casters.renderOrder = -5;
    this.nearMax = nearMax; this.range = 62; this.cand = [];
    this.group = new THREE.Group(); this.group.name = 'forest'; this.group.add(this.trees, this.hill, this.near, this.casters);
  }
  setTier(count, hillCount, nearMax, range) {
    this.trees.count = Math.min(this.trees.userData.max, count); this.hill.count = Math.min(this.hill.userData.max, hillCount);
    this.nearMax = Math.min(this.near.instanceMatrix.count, nearMax); this.range = range;
  }
  setFallState(im, i, state) { this.fallState.get(im)[i] = state; }
  // Recopie la matrice d'un arbre (en train de tomber) vers son niveau proche et son ombre, sans attendre update().
  sync(im, i) {
    const src = im.instanceMatrix.array, cand = this.cand;
    const copy = (to, n) => { const dst = to.instanceMatrix.array; for (let k = 0; k < 16; k++) dst[n * 16 + k] = src[i * 16 + k]; to.instanceMatrix.needsUpdate = true; };
    for (let n = 0; n < cand.length; n++) if (cand[n].i === i && cand[n].im === im) copy(this.near, n);
    if (im === this.trees) for (let n = 0; n < this.casters.count; n++) if (this.casterSrc[n] === i) copy(this.casters, n);
  }
  // cam : position de la caméra ; fx, fz : centre des ombres. À appeler quelques fois par seconde.
  update(cam, fx, fz) {
    const MARGIN = 12, cand = this.cand, sel = (this.range + MARGIN) ** 2; cand.length = 0;
    for (const im of [this.trees, this.hill]) { const a = im.instanceMatrix.array, fallen = this.fallState.get(im); for (let i = 0; i < im.count; i++) { if (fallen[i] === 2) continue; const dx = a[i * 16 + 12] - cam.x, dz = a[i * 16 + 14] - cam.z, d2 = dx * dx + dz * dz; if (d2 < sel) cand.push({ im, i, d2, x: a[i * 16 + 12], z: a[i * 16 + 14], s: Math.hypot(a[i * 16], a[i * 16 + 2]) }); } }
    let R1 = this.range; cand.sort((a, b) => a.d2 - b.d2);
    if (cand.length > this.nearMax) { R1 = Math.max(14, Math.sqrt(cand[this.nearMax].d2) - MARGIN); cand.length = this.nearMax; }
    this.shared.uLod.value.set(R1 - 5, R1);
    const dm = this.near.instanceMatrix.array, dc = this.near.instanceColor.array;
    cand.forEach(({ im, i }, n) => { dm.set(im.instanceMatrix.array.subarray(i * 16, i * 16 + 16), n * 16); dc.set(im.instanceColor.array.subarray(i * 3, i * 3 + 3), n * 3); });
    this.near.count = cand.length; this.near.instanceMatrix.needsUpdate = true; this.near.instanceColor.needsUpdate = true;
    // ombres : arbres autour du centre d'intérêt
    const src = this.trees.instanceMatrix.array, dst = this.casters.instanceMatrix.array, max = this.casters.instanceMatrix.count; let n = 0;
    for (let i = 0; i < this.trees.count && n < max; i++) { if (this.fallState.get(this.trees)[i] === 2) continue; const dx = src[i * 16 + 12] - fx, dz = src[i * 16 + 14] - fz; if (dx * dx + dz * dz < 72 * 72) { dst.set(src.subarray(i * 16, i * 16 + 16), n * 16); this.casterSrc[n] = i; n++; } }
    this.casters.count = n; this.casters.instanceMatrix.needsUpdate = true;
    this.clear(this.lastCam || cam, this.lastCar, 0);
  }
  // Feuillage replié (aHide) pour les arbres dont l'axe est trop près de la caméra ou du segment caméra -> voiture, vu de dessus.
  // Le rayon suit la taille du houppier : large autour de la caméra (aucune branche dans l'objectif), plus étroit vers la
  // voiture ; le dernier cinquième du segment est exclu (un arbre derrière la voiture ne la cache pas). car = null : caméra seule.
  // À appeler à chaque image (120 arbres au plus, quelques opérations chacun).
  clear(cam, car, dt) {
    this.lastCam = cam; this.lastCar = car;
    const h = this.hide.array, k = 1 - Math.exp(-9 * dt), bx = car ? car.x - cam.x : 0, bz = car ? car.z - cam.z : 0, l2 = bx * bx + bz * bz; let dirty = false;
    this.cand.forEach((t, n) => {
      const px = t.x - cam.x, pz = t.z - cam.z, u = l2 > 0.01 ? Math.min(0.8, Math.max(0, (px * bx + pz * bz) / l2)) : 0;
      const d = Math.hypot(px - bx * u, pz - bz * u), r = (2.6 - 1.25 * u) * t.s + 1.2 - u;
      const dc = Math.min(Math.hypot(px, pz) - 2.8, d), trunk = dc < 0.7 ? 1 : dc > 1.4 ? 0 : (1.4 - dc) / 0.7; // tronc : à moins de 4 m de la caméra, ou dans l'axe même de la visée
      const leaves = d < r ? 1 : d > r + 0.8 ? 0 : 1 - (d - r) / 0.8;
      // un tronc nu près de l'objectif dresse un poteau noir en plein écran : il s'efface aussi, sauf s'il est assez près de la voiture pour être heurté
      const pole = leaves >= 1 && Math.hypot(px, pz) < 9 && (!car || Math.hypot(t.x - car.x, t.z - car.z) > 3.5) ? 1 : 0;
      const want = this.fallState.get(t.im)[t.i] ? 0 : leaves + Math.max(trunk, pole); // un arbre abattu reste entier : on le voit tomber
      const mem = this.hidden.get(t.im);
      let v = mem[t.i]; v += (want - v) * k; if (Math.abs(want - v) < 0.02) v = want; mem[t.i] = v;
      if (h[n] !== v) { h[n] = v; dirty = true; }
    });
    if (dirty) this.hide.needsUpdate = true;
  }
}
// --- Rochers : six rochers moussus (Poly Haven, CC0) instanciés. Les emplacements et les collisions sont fixés tout de suite
// (même tirage qu'avant) ; les maillages arrivent quand decor/rocks.glb est chargé.
export function makeRocks(count, loadGLTF) {
  const group = new THREE.Group(); group.name = 'rocks';
  const bio = {}, r = rng(99), place = [];
  for (let i = 0; i < count; i++) {
    let a, d, x, z; do { a = r() * 6.28; d = 20 + r() * (R_OPEN - 20); x = Math.cos(a) * d; z = Math.sin(a) * d; } while (biome(x, z, bio).lake > 0.3);
    const sc = 0.5 + Math.pow(r(), 2.5) * 2.6;
    const pl = { i, x, z, sc, ry: r() * 6.28, tx: (r() - 0.5) * 0.3, tz: (r() - 0.5) * 0.3, sy: 0.8 + r() * 0.45 };
    if (jumpZone(x, z, sc * 0.95)) continue; // après le tirage : les autres rochers ne bougent pas
    if (onRoad(x, z, sc * 1.15)) { removedRocks.push({ x, z, r: sc * 0.95 }); continue; } // 1,15 : le modèle dépasse son cercle de collision
    place.push(pl);
    colliders.add(x, z, sc * 0.95, 'rock', i, sc * (0.5 + 0.9 * pl.sy)); // hauteur : sommet du plus haut des six modèles
  }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), e = new THREE.Euler();
  // En attendant rocks.glb (ou s'il manque) : des blocs à facettes, pour qu'aucun rocher ne soit un mur invisible.
  const stand = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshLambertMaterial({ color: '#77736a', flatShading: true }), place.length);
  place.forEach((pl, i) => { e.set(pl.tx, pl.ry, pl.tz); q.setFromEuler(e); s.set(pl.sc * 0.95, pl.sc * 0.65 * pl.sy, pl.sc * 0.95); p.set(pl.x, height(pl.x, pl.z), pl.z); stand.setMatrixAt(i, m.compose(p, q, s)); });
  stand.castShadow = true; stand.receiveShadow = true; stand.computeBoundingSphere(); group.add(stand);
  loadGLTF('decor/rocks.glb').then((gltf) => {
    const src = []; gltf.scene.traverse((o) => { if (o.isMesh) src.push(o); });
    if (!src.length) return;
    group.remove(stand); stand.geometry.dispose(); stand.material.dispose(); stand.dispose();
    src.forEach((mesh0, v) => {
      const mine = place.filter((pl) => pl.i % src.length === v);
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
      // z = w, comme le ciel : toujours derrière tout le décor (la jupe du sol les dépasse), et calculées là seulement où elles se voient
      vertexShader: 'attribute float aT; varying float vT; varying float vY; void main() { vT = aT; vY = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w; }',
      fragmentShader: `uniform vec3 uHaze, uLight; uniform float uK; varying float vT; varying float vY;
        void main() { vec3 rock = mix(vec3(0.10, 0.15, 0.11), vec3(0.20, 0.21, 0.20), smoothstep(60.0, 240.0, vY)) * uLight;
          gl_FragColor = vec4(mix(rock, uHaze, clamp(uK + (1.0 - vT) * 0.22, 0.0, 1.0)), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` });
    // après le ciel (renderOrder 1000, voir main.js), le plus lointain d'abord
    const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 1002 - li; group.add(mesh);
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

// Plages d'index d'un brin : complet (5 triangles, qualité haute), puis allégé (3 triangles, même silhouette à quelques mm).
export const BLADE_FULL = [0, 15], BLADE_LIGHT = [15, 9];
export function makeGrass(count, heightTex, tex) {
  const W = [0.015, 0.012, 0.007, 0.0];
  const P = [], I = [];
  [0, 0.34, 0.68].forEach((y, k) => { P.push(-W[k], y, 0, W[k], y, 0); });
  P.push(0, 1, 0);
  I.push(0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4, 4, 5, 6);
  I.push(0, 1, 4, 1, 5, 4, 4, 5, 6); // brin allégé
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setIndex(I); geo.setDrawRange(...BLADE_FULL);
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
