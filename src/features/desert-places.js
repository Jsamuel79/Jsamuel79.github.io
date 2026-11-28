// Les lieux du désert, posés dans le monde : repères de grès, oasis, puits et ruine, peintures, coffre, barque ensablée,
// boules d'herbe qui roulent. Seuls les trois grands rochers se voient de loin ; le reste est masqué (et rien n'est calculé)
// quand la caméra est loin. Qualités moyenne et basse : géométries allégées, moins d'ombres et de boules.
import * as THREE from 'three';
import { Grains } from './desert-fx.js';
import { rng } from './desert-layout.js';
import { ARCH, MESA, SPIRE, POND, CHEST, BOAT, CAIRNS, GLYPH_ANGLE, mesaRadius, footLevel, footRadius, siteHits, palmSpots, tuftSpots, pondDepth, rockLift, liftCamera } from './desert-sites.js';
import { STRATA_GLSL, archGeometry, mesaGeometry, wallsGeometry, wellGeometry, cairnsGeometry, palmGeometry, tuftGeometry, weedGeometry, chestGeometry, CHEST_SIZE, PALM_HEIGHT } from './desert-geo.js';
import { fellable } from './felling-logic.js';
import { makeWeed, stepWeed, windSpeed, bounceCircle, carHit, respawn, outside } from './desert-tumble.js';
import { nearRemovedRock } from '../road.js';

const WEEDS = [14, 9, 5];   // boules par niveau de qualité
const TUFTS = [1, 0.6, 0.35];

// Palmes, herbes, bois et boules : couleurs de sommet, deux faces, balancement au vent pondéré par l'attribut sway.
// Éclairage calculé par sommet (soleil, ciel, phares), comme l'herbe et les épicéas du monde : les feuilles fines éclairées
// pixel par pixel coûtaient près d'une milliseconde de GPU à l'oasis.
function foliageMaterial(uniforms) {
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
      attribute float sway; uniform float uSwayT;
      uniform vec3 uSunDir, uSunCol, uAmb, uHeadCol, uHeadPos[2], uHeadDir[2];`)
      .replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
      #ifdef USE_INSTANCING
        float ph = instanceMatrix[3].x * 1.3 + instanceMatrix[3].z * 0.7;
      #else
        float ph = 0.0;
      #endif
      transformed += vec3(sin(uSwayT * 1.6 + ph + position.x) * 0.11, sin(uSwayT * 2.3 + ph * 2.0 + position.z) * 0.08, cos(uSwayT * 1.3 + ph) * 0.07) * sway;`)
      .replace('#include <project_vertex>', /* glsl */ `#include <project_vertex>
      vec4 wp = vec4(transformed, 1.0); vec3 wn = normal;
      #ifdef USE_INSTANCING
        wp = instanceMatrix * wp; wn = mat3(instanceMatrix) * wn;
      #endif
      wp = modelMatrix * wp; wn = normalize(mat3(modelMatrix) * wn);
      vec3 lit = uAmb * (0.88 + 0.17 * wn.y) + uSunCol * clamp(dot(wn, uSunDir) * 0.8 + 0.2, 0.0, 1.0); // un peu de jour à travers les feuilles
      for (int i = 0; i < 2; i++) {
        vec3 l = uHeadPos[i] - wp.xyz; float d = max(length(l), 1.0); l /= d;
        lit += uHeadCol * smoothstep(0.896, 0.99, dot(-l, uHeadDir[i])) * pow(max(d, 4.0), -1.3) * (0.15 + 0.35 * abs(dot(wn, l))); // moitié moins : des feuilles ne blanchissent pas
      }
      vColor.rgb *= lit;`);
  };
  return mat;
}
// Uniformes de cet éclairage, tenus à jour d'après les lumières de la scène (soleil ou lune, ciel, phares).
function foliageLights(scene) {
  const find = (test) => scene.children.filter(test);
  const sun = find((o) => o.isDirectionalLight)[0], hemi = find((o) => o.isHemisphereLight)[0], heads = find((o) => o.isSpotLight).slice(0, 2);
  const u = {
    uSwayT: { value: 0 }, uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.4).normalize() }, uSunCol: { value: new THREE.Color(0.9, 0.85, 0.8) },
    uAmb: { value: new THREE.Color(0.4, 0.45, 0.5) }, uHeadCol: { value: new THREE.Color(0, 0, 0) },
    uHeadPos: { value: [new THREE.Vector3(), new THREE.Vector3()] }, uHeadDir: { value: [new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, 1)] },
  };
  const half = new THREE.Color();
  return {
    uniforms: u,
    update(sky) {
      if (sun) { u.uSunDir.value.copy(sun.position).sub(sun.target.position).normalize(); u.uSunCol.value.copy(sun.color).multiplyScalar(sun.intensity / Math.PI); }
      if (hemi && sky?.zenith) u.uAmb.value.copy(hemi.color).multiplyScalar(hemi.intensity / Math.PI).add(half.copy(sky.zenith).lerp(sky.horizon, 0.5).multiplyScalar(scene.environmentIntensity * 0.9));
      heads.forEach((l, i) => { u.uHeadPos.value[i].copy(l.position); u.uHeadDir.value[i].copy(l.target.position).sub(l.position).normalize(); });
      if (heads[0]) u.uHeadCol.value.copy(heads[0].color).multiplyScalar(heads[0].intensity / Math.PI);
    },
  };
}

// ---------------------------------------------------------------- Eau de l'oasis
const WATER_VERT = /* glsl */ `
attribute float depth;
varying float vDepth; varying vec3 vWorld;
void main() {
  vDepth = depth; vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const WATER_FRAG = /* glsl */ `
uniform float uTime, uFogD, uDay;
uniform vec3 uHorizon, uZenith, uSunDir, uSunCol, uFog;
varying float vDepth; varying vec3 vWorld;
void main() {
  if (vDepth < -0.22) discard;
  float light = 0.06 + 0.94 * uDay;
  vec3 toEye = cameraPosition - vWorld; float dist = length(toEye); toEye /= dist;
  // rides lentes : deux ondes croisées
  float a = dot(vWorld.xz, vec2(2.1, 0.7)) + uTime * 0.9, b = dot(vWorld.xz, vec2(-0.9, 2.6)) - uTime * 0.7;
  float calm = 1.0 / (1.0 + dist * 0.06);
  vec3 n = normalize(vec3((cos(a) * 0.028 + cos(b * 1.7) * 0.012) * calm, 1.0, (cos(b) * 0.028 + cos(a * 1.9) * 0.012) * calm));
  vec3 r = reflect(-toEye, n); r.y = abs(r.y);
  vec3 sky = mix(uHorizon, uZenith, smoothstep(0.0, 0.6, r.y));
  // reflet des berges et des palmes : le bas du ciel est assombri près du bord
  float shore = 1.0 - smoothstep(0.05, 0.55, vDepth);
  sky = mix(sky, vec3(0.05, 0.075, 0.03) * light, shore * (1.0 - smoothstep(0.1, 0.5, r.y)) * 0.8);
  float fres = 0.16 + 0.84 * pow(1.0 - max(dot(n, toEye), 0.0), 3.0);
  vec3 deep = mix(vec3(0.16, 0.2, 0.09), vec3(0.012, 0.075, 0.072), smoothstep(0.02, 0.45, vDepth)) * light;
  vec3 col = mix(deep, sky, fres) + uSunCol * pow(max(dot(r, uSunDir), 0.0), 260.0) * 2.2 * uDay;
  float water = smoothstep(0.0, 0.05, vDepth);
  // liseré de sable mouillé autour de l'eau
  vec3 wet = vec3(0.12, 0.075, 0.032) * light;
  col = mix(wet, col, water);
  float alpha = mix(0.55 * smoothstep(-0.22, -0.02, vDepth), 0.68 + 0.28 * max(fres, smoothstep(0.0, 0.3, vDepth)), water);
  col = mix(col, uFog, 1.0 - exp(-uFogD * uFogD * dist * dist));
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function waterMesh(ground) {
  const step = 0.75, nx = Math.ceil((POND.r * 2) / step), nz = Math.ceil((POND.r * 2.4) / step);
  const pos = [], depth = [], index = [], id = new Map();
  const vertex = (i, j) => {
    const k = j * (nx + 1) + i;
    if (!id.has(k)) {
      const x = POND.x - POND.r + i * step, z = POND.z - POND.r * 1.2 + j * step;
      id.set(k, pos.length / 3); pos.push(x, POND.level, z); depth.push(pondDepth(ground, x, z));
    }
    return id.get(k);
  };
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = POND.x - POND.r + i * step, z = POND.z - POND.r * 1.2 + j * step;
    if (Math.max(pondDepth(ground, x, z), pondDepth(ground, x + step, z), pondDepth(ground, x, z + step), pondDepth(ground, x + step, z + step)) < -0.22) continue;
    const a = vertex(i, j), b = vertex(i + 1, j), c = vertex(i, j + 1), d = vertex(i + 1, j + 1);
    index.push(a, c, b, b, c, d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('depth', new THREE.Float32BufferAttribute(depth, 1)); geo.setIndex(index);
  geo.computeBoundingSphere();
  const material = new THREE.ShaderMaterial({
    vertexShader: WATER_VERT, fragmentShader: WATER_FRAG, transparent: true, depthWrite: false,
    uniforms: {
      uTime: { value: 0 }, uFogD: { value: 0.003 }, uDay: { value: 1 }, uHorizon: { value: new THREE.Color(0.5, 0.65, 0.8) }, uZenith: { value: new THREE.Color(0.2, 0.35, 0.7) },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(1, 1, 1) }, uFog: { value: new THREE.Color(0.5, 0.6, 0.7) },
    },
  });
  const mesh = new THREE.Mesh(geo, material); mesh.name = 'oasis-water'; mesh.renderOrder = 2;
  return mesh;
}

// ---------------------------------------------------------------- Peintures sur la face est de la mesa (dessinées au chargement)
function paintingTexture() {
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 512;
  const c = cv.getContext('2d'), r = rng(88);
  c.lineCap = c.lineJoin = 'round';
  const RED = '#7e2c1c', WHITE = '#d9bd92', DARK = '#45201a';
  const line = (pts, color = RED, w = 11) => {
    c.strokeStyle = color; c.lineWidth = w; c.beginPath();
    pts.forEach(([x, y], i) => { const px = x + (r() - 0.5) * 5, py = y + (r() - 0.5) * 5; if (i) c.lineTo(px, py); else c.moveTo(px, py); });
    c.stroke();
  };
  const dot = (x, y, rad, color) => { c.fillStyle = color; c.beginPath(); c.arc(x, y, rad, 0, 6.29); c.fill(); };
  // soleil en spirale
  line(Array.from({ length: 70 }, (_, i) => [180 + Math.cos(i * 0.33) * (6 + i * 0.95), 140 + Math.sin(i * 0.33) * (6 + i * 0.95)]), WHITE, 10);
  for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.283; line([[180 + Math.cos(a) * 88, 140 + Math.sin(a) * 88], [180 + Math.cos(a) * 118, 140 + Math.sin(a) * 118]], WHITE, 9); }
  // caravane
  const camel = (x, y, s, color) => {
    c.save(); c.translate(x, y); c.scale(s, s);
    line([[0, 0], [18, -34], [34, -8], [54, -38], [74, -6], [86, -12], [96, -52], [118, -54]], color, 13);
    line([[0, 0], [86, -4]], color, 13);
    for (const [lx, dx] of [[8, -10], [24, 6], [62, -4], [78, 12]]) line([[lx, -2], [lx + dx, 52]], color, 9);
    c.restore();
  };
  camel(380, 190, 1.25, DARK); camel(560, 175, 1, RED); camel(710, 165, 0.78, DARK);
  // palmier et eau : l'oasis
  line([[890, 400], [880, 330], [900, 260]], DARK, 14);
  for (const [dx, dy] of [[-80, -10], [-55, -62], [0, -80], [60, -55], [82, -6]]) line([[900, 260], [900 + dx * 0.55, 260 + dy * 0.8], [900 + dx, 260 + dy + 18]], DARK, 10);
  for (let k = 0; k < 3; k++) line(Array.from({ length: 14 }, (_, i) => [790 + i * 15, 425 + k * 24 + Math.sin(i * 1.4) * 8]), WHITE, 8);
  // mains en positif
  for (const [x, y, color, a] of [[110, 380, WHITE, -0.25], [215, 400, RED, 0.15], [320, 372, WHITE, 0.35]]) {
    c.save(); c.translate(x, y); c.rotate(a); c.fillStyle = color; c.beginPath(); c.ellipse(0, 0, 26, 31, 0, 0, 6.29); c.fill();
    for (const [fx, fy] of [[-34, -26], [-17, -56], [2, -63], [20, -56], [38, -8]]) line([[fx * 0.5, fy * 0.25], [fx, fy]], color, 13);
    c.restore();
  }
  // un clin d'œil : une petite auto parmi les dessins anciens, et une flèche vers le sol (le coffre est au pied)
  line([[430, 380], [440, 342], [486, 338], [505, 312], [570, 312], [596, 340], [640, 346], [648, 380], [430, 380]], WHITE, 9);
  dot(475, 386, 19, WHITE); dot(603, 386, 19, WHITE);
  line([[540, 408], [540, 486]], RED, 17); line([[506, 452], [540, 490], [574, 452]], RED, 17);
  // usure : des éclats manquent
  c.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 2600; i++) dot(r() * 1024, r() * 512, 0.8 + r() * 4.2, `rgba(0,0,0,${0.35 + r() * 0.65})`);
  c.fillStyle = 'rgba(0,0,0,0.16)'; c.fillRect(0, 0, 1024, 512); // pâlies par le temps
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
// Bande qui épouse la roche : chaque point est lancé contre la mesa depuis l'extérieur.
export function drapeOnRock(mesh, spec, angle, halfWidth, y0, y1, nu = 26, nv = 14) {
  const ray = new THREE.Raycaster(), from = new THREE.Vector3(), dir = new THREE.Vector3();
  const pos = [], uv = [], index = [];
  mesh.updateMatrixWorld(true);
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const y = y0 + ((y1 - y0) * j) / nv, a = angle + (0.5 - i / nu) * (2 * halfWidth) / spec.r; // vu de face, u va de gauche à droite
    dir.set(-Math.cos(a), 0, -Math.sin(a)); from.set(spec.x - dir.x * spec.r * 2, y, spec.z - dir.z * spec.r * 2);
    ray.set(from, dir);
    const hit = ray.intersectObject(mesh)[0];
    const p = hit ? hit.point.addScaledVector(dir, -0.09) : from.addScaledVector(dir, spec.r * 2 - mesaRadius(spec, a, 0.2));
    pos.push(p.x, p.y, p.z); uv.push(i / nu, j / nv);
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
    index.push(a, b, c, b, d, c);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(index);
  geo.computeVertexNormals(); geo.computeBoundingSphere();
  return geo;
}

async function loadRockTexture(ctx) {
  try {
    const t = await new THREE.TextureLoader().loadAsync(ctx.asset('textures/rock_face.webp'));
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = Math.min(4, ctx.renderer.capabilities.getMaxAnisotropy());
    return t;
  } catch (e) { console.warn('desert rock texture', e); return null; }
}

export async function makePlaces(ctx, ground) {
  const { colliders } = ctx, D = ctx.terrain.DESERT;
  const group = new THREE.Group(); group.name = 'desert-sites'; // « sites » : lean.js ne simplifie que « desert », les allègements sont ici
  const near = new THREE.Group(), oasis = new THREE.Group(), far = new THREE.Group();
  group.add(far, oasis, near);
  const lights = foliageLights(ctx.scene), swayT = lights.uniforms.uSwayT;
  const map = await loadRockTexture(ctx);
  const rockMat = new THREE.MeshLambertMaterial({ vertexColors: true, map, color: map ? new THREE.Color(2.9, 3, 3.1) : new THREE.Color(0.5, 0.28, 0.15) });
  const leafMat = foliageMaterial(lights.uniforms);
  // Grandes roches : les bancs de grès sont dessinés par pixel d'après l'attribut « band » (nets de près comme de loin, sans
  // dépendre du maillage). Qualités moyenne et basse (ROCK_LIGHT) : couleur des bancs seule, sans lits fins ni joints sombres.
  const cliffMat = rockMat.clone();
  cliffMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float band; varying float vBand;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBand = band;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying float vBand;\nconst vec3 BEDS[7] = ${STRATA_GLSL};`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
      float beds = vBand * 1.5 + 0.4 * sin(vBand * 1.9) + 0.12 * sin(vBand * 4.3 + 1.0); // bancs d'épaisseur inégale (toujours croissant)
      float bedI = floor(beds), bedF = beds - bedI;
      vec3 bed = mix(BEDS[int(mod(bedI * 3.0, 7.0) + 0.5)], BEDS[int(mod(bedI * 3.0 + 3.0, 7.0) + 0.5)], smoothstep(0.88, 1.0, bedF));
      bed = mix(bed, vec3(0.77, 0.59, 0.46), 0.22);
      #ifndef ROCK_LIGHT
        float bedW = fwidth(beds); // de loin, les détails plus fins que le pixel s'effacent au lieu de scintiller
        bed *= 1.0 - 0.2 * smoothstep(0.84, 0.94, bedF) * (1.0 - smoothstep(0.95, 1.0, bedF)) * clamp(1.0 - bedW * 6.0, 0.0, 1.0); // joint sombre sous chaque banc
        float lam = abs(fract(beds * 3.7 + 0.3 * sin(beds * 1.7)) - 0.5);
        bed *= 1.0 - 0.09 * (1.0 - smoothstep(0.05, 0.2, lam)) * clamp(1.0 - bedW * 15.0, 0.0, 1.0); // lits fins
      #endif
      diffuseColor.rgb *= bed;`);
  };
  const casters = []; // { mesh, max : niveau le plus bas qui garde l'ombre }
  const add = (parent, mesh, name, cast = 1) => {
    mesh.name = name; mesh.receiveShadow = true; parent.add(mesh);
    if (!mesh.material.transparent) mesh.renderOrder = -1; // dessiné avant le sol : le sol caché derrière n'est pas calculé
    if (cast >= 0) casters.push({ mesh, max: cast });
    return mesh;
  };

  // ---------- grands repères
  const bases = new Map([[MESA.seed, footLevel(ground, MESA)], [SPIRE.seed, footLevel(ground, SPIRE)]]);
  add(far, new THREE.Mesh(archGeometry(ground(ARCH.x, ARCH.z), { ...ARCH, ground }), cliffMat), 'desert-arch');
  const mesa = add(far, new THREE.Mesh(mesaGeometry({ ...MESA, ground }, bases.get(MESA.seed)), cliffMat), 'desert-mesa');
  add(far, new THREE.Mesh(mesaGeometry({ ...SPIRE, ground }, bases.get(SPIRE.seed)), cliffMat), 'desert-spire');

  // ---------- peintures
  const paintMat = new THREE.MeshLambertMaterial({ map: paintingTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const face = footRadius(MESA, GLYPH_ANGLE, ground), gy = ground(MESA.x + Math.cos(GLYPH_ANGLE) * face, MESA.z + Math.sin(GLYPH_ANGLE) * face);
  add(near, new THREE.Mesh(drapeOnRock(mesa, MESA, GLYPH_ANGLE, 2.5, gy + 0.9, gy + 3.2), paintMat), 'desert-painting', -1);

  // ---------- puits, ruine, cairns
  add(near, new THREE.Mesh(wallsGeometry(ground), rockMat), 'desert-ruin');
  const well = wellGeometry(ground);
  add(near, new THREE.Mesh(well.stone, rockMat), 'desert-well');
  add(near, new THREE.Mesh(well.wood, leafMat), 'desert-well-wood');
  add(near, new THREE.Mesh(cairnsGeometry(ground, CAIRNS), rockMat), 'desert-cairns', 0);

  // ---------- oasis
  const water = waterMesh(ground); oasis.add(water);
  const free = (x, z, r) => !blockedAt(colliders, x, z, r) && !nearRemovedRock(x, z, r);
  const palms = palmSpots(ground, free), m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const place = (it) => m.compose(p.set(it.x, it.y, it.z), q.setFromAxisAngle(up, it.yaw), s.setScalar(it.scale));
  const swaps = []; // maillages à deux géométries : [haute qualité, allégée]
  const instanced = (parent, spots, make, name, cast) => {
    const geos = [make(false), make(true)];
    const mesh = new THREE.InstancedMesh(geos[0], leafMat, spots.length);
    spots.forEach((it, i) => mesh.setMatrixAt(i, place(it)));
    mesh.computeBoundingSphere();
    swaps.push({ mesh, geos });
    return add(parent, mesh, name, cast);
  };
  for (const variant of [0, 1]) {
    const spots = palms.filter((it) => it.variant === variant);
    if (!spots.length) continue;
    const mesh = instanced(oasis, spots, (light) => palmGeometry(variant, light), `desert-palm-${variant}`, 1);
    spots.forEach((it, i) => { it.part = { mesh, i }; });
  }
  const tufts = tuftSpots(ground, free);
  const grass = instanced(oasis, tufts, (light) => tuftGeometry(light), 'desert-grass', -1);

  // ---------- coffre au pied des peintures
  const chestGeo = chestGeometry();
  const chest = new THREE.Group(); chest.name = 'desert-chest';
  chest.position.set(CHEST.x, ground(CHEST.x, CHEST.z) - 0.1, CHEST.z); chest.rotation.set(0.06, CHEST.yaw, -0.08, 'YXZ');
  add(chest, new THREE.Mesh(chestGeo.body, leafMat), 'chest-body');
  const lid = add(chest, new THREE.Mesh(chestGeo.lid, leafMat), 'chest-lid');
  lid.position.set(0, CHEST_SIZE.h, -CHEST_SIZE.d / 2);
  const goldMat = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: new THREE.Color(0.3, 0.18, 0.02) });
  const gold = add(chest, new THREE.Mesh(chestGeo.gold, goldMat), 'chest-gold', -1);
  gold.position.y = 0.04; gold.visible = false;
  near.add(chest);

  // ---------- barque échouée loin de toute eau
  let boatThere = false;
  try {
    const gltf = await ctx.loadGLTF('models/barque.glb');
    const boat = new THREE.Group(); boat.name = 'desert-boat';
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      // bois sec : les deux teintes du modèle (coque, bancs) sont assombries et grisées
      const tone = boat.children.length ? [0.36, 0.23, 0.13] : [0.2, 0.12, 0.065];
      const mat = new THREE.MeshLambertMaterial({ color: new THREE.Color(...tone), side: THREE.DoubleSide });
      add(boat, new THREE.Mesh(o.geometry, mat), 'boat-part');
    });
    const bx = Math.sin(BOAT.yaw) * 1.8, bz = Math.cos(BOAT.yaw) * 1.8, stern = ground(BOAT.x - bx, BOAT.z - bz), bow = ground(BOAT.x + bx, BOAT.z + bz);
    boat.position.set(BOAT.x, (stern + bow) / 2 - 0.08, BOAT.z); boat.rotation.set(Math.atan2(stern - bow, 3.6) - 0.06, BOAT.yaw, 0.3, 'YXZ'); boat.scale.setScalar(1.2);
    near.add(boat);
    boatThere = true;
  } catch (e) { console.warn('desert boat', e); }

  // les obstacles des lieux (jamais de mur invisible : pas de barque, pas d'obstacle)
  for (const c of siteHits(ground, palms, PALM_HEIGHT, boatThere)) {
    const hit = colliders.add(c.x, c.z, c.r, 'desert-site', 0, c.h);
    if (c.palm) hit.tree = fellable([c.palm.part], c.palm.y);
  }

  // ---------- boules d'herbe sèche
  const rand = rng(404);
  const weeds = Array.from({ length: WEEDS[0] }, () => {
    const w = makeWeed(D.x, D.z, 0.36 + rand() * 0.32, ground);
    for (let t = 0; t < 6; t++) {
      const a = rand() * 6.283, d = Math.sqrt(rand()) * (D.r - 14);
      w.x = D.x + Math.cos(a) * d; w.z = D.z + Math.sin(a) * d; w.y = ground(w.x, w.z) + w.r;
      if (!blockedAt(colliders, w.x, w.z, w.r)) break;
    }
    w.quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(rand() * 6, rand() * 6, rand() * 6));
    return w;
  });
  const weedGeos = [weedGeometry(false), weedGeometry(true)];
  const weedMesh = new THREE.InstancedMesh(weedGeos[0], leafMat, weeds.length);
  weedMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); weedMesh.frustumCulled = false;
  swaps.push({ mesh: weedMesh, geos: weedGeos });
  add(near, weedMesh, 'desert-tumbleweeds', 0);

  // ---------- éclaboussures et paillettes (dessinées seulement quand il y en a)
  const splash = new Grains(240), sparks = new Grains(160);
  splash.points.name = 'desert-splash'; sparks.points.name = 'desert-sparks';
  splash.points.visible = sparks.points.visible = false;
  near.add(splash.points, sparks.points);

  const st = {
    tier: -1, open: false, lidAngle: 0, splashUntil: 0, sparkUntil: 0, splashSound: 0, sparkCarry: 0, lift: 0,
    axis: new THREE.Vector3(), spin: new THREE.Quaternion(),
  };

  function setTier(tier) {
    st.tier = tier;
    for (const { mesh, geos } of swaps) mesh.geometry = geos[tier ? 1 : 0];
    for (const { mesh, max } of casters) mesh.castShadow = tier < 2 && tier <= max;
    if (!!cliffMat.defines?.ROCK_LIGHT !== tier > 0) { cliffMat.defines = tier ? { ROCK_LIGHT: 1 } : {}; cliffMat.needsUpdate = true; }
    grass.count = Math.ceil(tufts.length * (TUFTS[tier] ?? 0.6));
    weedMesh.count = WEEDS[tier] ?? 9;
  }

  const hit = (w, c) => { bounceCircle(w, c); };

  function updateWeeds(dt, c) {
    const { car, camera } = c, t = c.env.time, h = Math.min(dt, 0.05);
    for (let i = 0; i < weedMesh.count; i++) {
      const w = weeds[i];
      stepWeed(w, h, ground, c.reduced ? 0 : windSpeed(w.x, w.z, t)); // ground : le maillage dessiné, bien moins cher que le relief calculé
      colliders.query(w.x, w.z, (o) => hit(w, o));
      const bump = carHit(w, car);
      if (bump > 4) c.audio.play?.('prop_hit', { volume: Math.min(0.2, bump / 90), rate: 1.9 });
      if (outside(w, D)) {
        for (let k = 0; k < 4; k++) { respawn(w, D, ground, rand); if (Math.hypot(w.x - camera.position.x, w.z - camera.position.z) > 28) break; }
      }
      const v = Math.hypot(w.vx, w.vz);
      if (v > 0.05) w.quat.premultiply(st.spin.setFromAxisAngle(st.axis.set(w.vz / v, 0, -w.vx / v), (v * h) / w.r));
      const grow = Math.min(1, 0.2 + w.age * 0.9);
      weedMesh.setMatrixAt(i, m.compose(p.set(w.x, w.y, w.z), w.quat, s.setScalar(w.r * grow)));
    }
    weedMesh.instanceMatrix.needsUpdate = true;
  }

  function sparkle(t, n, speed) {
    const y = chest.position.y + CHEST_SIZE.h;
    for (let i = 0; i < n; i++) sparks.spawn(t, CHEST.x + (Math.random() - 0.5) * 0.7, y, CHEST.z + (Math.random() - 0.5) * 0.7, (Math.random() - 0.5) * speed, 0.8 + Math.random() * speed * 1.6, (Math.random() - 0.5) * speed, 0.35 + Math.random() * 0.6, 0.025 + Math.random() * 0.03);
    st.sparkUntil = t + 1.2;
  }

  function updateChest(dt, c) {
    const { car } = c, t = c.env.time, d = Math.hypot(car.x - CHEST.x, car.z - CHEST.z);
    if (!st.open && d < 4.6 && Math.abs(car.y - chest.position.y) < 2.5) {
      st.open = true; gold.visible = true;
      c.audio.play?.('catch', { volume: 0.8 });
      sparkle(t, 90, 2.6);
    } else if (st.open && d > 55) { st.open = false; } // refermé quand on est reparti loin : à redécouvrir
    const want = st.open ? 1.9 : 0;
    st.lidAngle += (want - st.lidAngle) * Math.min(1, dt * 3.5);
    lid.rotation.x = -st.lidAngle;
    if (!st.open && st.lidAngle < 0.05) gold.visible = false;
    if (st.open && d < 25 && !c.reduced) {
      st.sparkCarry += dt * 5;
      if (st.sparkCarry >= 1) { st.sparkCarry = 0; sparkle(t, 1, 0.3); }
    }
  }

  function updateSplash(dt, c) {
    const { car } = c, t = c.env.time, speed = Math.abs(car.speed);
    st.splashSound -= dt;
    if (speed < 1.2 || !car.grounded || Math.hypot(car.x - POND.x, car.z - POND.z) > POND.r + 3) return;
    const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
    let wet = 0;
    for (const [along, side] of [[1.32, 0.81], [1.32, -0.81], [-1.32, 0.81], [-1.32, -0.81]]) {
      const x = car.x + fx * along + fz * side, z = car.z + fz * along - fx * side;
      if (pondDepth(ground, x, z) < 0.02) continue;
      wet++;
      for (let i = Math.min(5, Math.ceil(speed * dt * 14)); i > 0; i--) {
        const out = Math.sign(side) * (0.6 + Math.random() * 2);
        splash.spawn(t, x, POND.level + 0.05, z, car.vx * 0.5 + fz * out, 1 + Math.random() * Math.min(4, speed * 0.35), car.vz * 0.5 - fx * out, 0.3 + Math.random() * 0.4, 0.03 + Math.random() * 0.04);
      }
    }
    if (!wet) return;
    st.splashUntil = t + 1;
    if (st.splashSound <= 0) { st.splashSound = 0.7; c.audio.play?.('splash', { volume: Math.min(0.6, 0.12 + speed * 0.035), rate: 1.2 }); }
  }

  // La caméra de poursuite n'entre pas dans la roche : elle monte en se rapprochant de la voiture, puis redescend en douceur.
  function keepCameraOut(dt, c) {
    const { camera, car } = c;
    if (c.state.cameraOverride) { st.lift = 0; return; }
    const need = rockLift(camera.position, car, bases);
    st.lift = need >= st.lift ? need : Math.max(need, st.lift - dt * 6);
    if (st.lift <= 0) return;
    liftCamera(camera.position, car, st.lift, camera.position);
    camera.lookAt(car.x + Math.sin(car.yaw) * 1.5, car.y + 1, car.z + Math.cos(car.yaw) * 1.5);
  }

  return {
    group, state: st, weeds,
    // vrai là où les roues sont dans l'eau (pas de trace de pneu)
    wet: (x, z) => Math.hypot(x - POND.x, z - POND.z) < POND.r + 3 && pondDepth(ground, x, z) > -0.05,
    update(dt, c, scale) {
      const { camera, env, sky } = c, t = env.time;
      const dist = Math.hypot(camera.position.x - D.x, camera.position.z - D.z);
      if (st.tier !== c.tierIndex) setTier(c.tierIndex);
      rockMat.emissive.setRGB(0.028, 0.013, 0.006).multiplyScalar(sky?.daylight ?? 1); cliffMat.emissive.copy(rockMat.emissive); // le sable renvoie du jour sur les faces à l'ombre
      oasis.visible = dist < D.r + 48;
      near.visible = dist < D.r + 40;
      keepCameraOut(dt, c);
      if (!c.reduced) swayT.value = t % 600;
      if (oasis.visible) {
        lights.update(sky);
        const u = water.material.uniforms;
        u.uTime.value = c.reduced ? 0 : t % 600; u.uFogD.value = env.fogDensity; u.uFog.value.copy(env.fogColor);
        u.uDay.value = sky?.daylight ?? 1;
        if (sky?.horizon) { u.uHorizon.value.copy(sky.horizon); u.uZenith.value.copy(sky.zenith); u.uSunDir.value.copy(sky.sunDir); u.uSunCol.value.copy(sky.sunColor); }
      }
      if (!near.visible) return;
      updateWeeds(dt, c);
      updateChest(dt, c);
      updateSplash(dt, c);
      const light = 0.06 + 0.94 * (sky?.daylight ?? 1);
      splash.points.visible = t < st.splashUntil; sparks.points.visible = t < st.sparkUntil;
      if (splash.points.visible || splash.dirty) { splash.material.uniforms.uCol.value.setRGB(0.55, 0.66, 0.66).multiplyScalar(light); splash.update(t, scale); }
      if (sparks.points.visible || sparks.dirty) { sparks.material.uniforms.uCol.value.setRGB(2.2, 1.5, 0.35); sparks.update(t, scale); }
    },
    dispose() {
      const geos = new Set(), mats = new Set();
      group.traverse((o) => { if (o.geometry) geos.add(o.geometry); if (o.material) mats.add(o.material); if (o.isInstancedMesh) o.dispose(); });
      for (const { geos: pair } of swaps) pair.forEach((g) => geos.add(g));
      for (const g of geos) g.dispose();
      for (const mat of mats) { mat.map?.dispose(); mat.dispose(); }
      group.removeFromParent();
    },
  };
}

function blockedAt(colliders, x, z, r) {
  let hit = false;
  colliders.query(x, z, (c) => { if (Math.hypot(x - c.x, z - c.z) < c.r + r + 0.3) hit = true; });
  return hit;
}
