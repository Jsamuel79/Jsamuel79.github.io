import * as THREE from 'three';

// Ciel procédural : dégradé selon la hauteur et l'azimut du soleil, disque solaire et halo, lune, étoiles, nuages éclairés (bruit).
// Tout est calculé dans le shader : aucune texture, aucun asset.
const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * p;
  gl_Position.z = gl_Position.w; // toujours au fond
}`;
const FRAG = /* glsl */ `
precision highp float;
varying vec3 vDir;
uniform vec3 uSunDir, uZenith, uHorizon, uHorizonFar, uSunCol; uniform vec2 uSunAz;
uniform float uNight, uTime, uOct, uTwinkle, uCloudCover; uniform sampler2D uNoise;
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p) { p *= 0.35; float s = texture2D(uNoise, p).r * 0.52 + texture2D(uNoise, p * 2.3 + 0.37).r * 0.3; if (uOct > 2.5) s += texture2D(uNoise, p * 6.3 + 0.71).r * 0.18; else s += 0.09; return s; }
void main() {
  vec3 d = normalize(vDir);
  float up = max(d.y, 0.0);
  // l'horizon n'est chaud que du côté du soleil ; à l'opposé il reste froid (avant : orangé tout autour, d'où un monde rose)
  float az = dot(d.xz * inversesqrt(max(dot(d.xz, d.xz), 1e-4)), uSunAz), toSun = 0.5 + 0.5 * az; toSun *= toSun;
  // la lueur reste une bande basse (quelques degrés) : étalée sur tout le dégradé, orange + bleu donnait du mauve jusqu'à 40 degrés
  float glow = toSun * exp(-up * 6.0);
  vec3 hz = mix(uHorizonFar, uHorizon, toSun * 0.5);
  vec3 col = mix(mix(uHorizonFar, uZenith, pow(up, 0.42)), uHorizon, glow);
  col = mix(col, mix(uHorizonFar, uHorizon, toSun), smoothstep(0.0, -0.2, d.y)); // sous l'horizon : couleur de brume
  // halo autour du soleil, plus rouge près de l'horizon
  float sd = max(dot(d, uSunDir), 0.0);
  // halo large à demi désaturé (orangé pur sur bleu = rose), cœur à la couleur du soleil
  col += mix(uSunCol, vec3(dot(uSunCol, vec3(0.3, 0.55, 0.15))), 0.55) * pow(sd, 6.0) * 0.18 + uSunCol * pow(sd, 48.0) * 0.55;
  col += uSunCol * smoothstep(0.9993, 0.9998, sd) * 8.0; // disque
  // lune, à l'opposé du soleil
  vec3 md = -uSunDir;
  float mdot = max(dot(d, md), 0.0);
  col += vec3(0.75, 0.82, 1.0) * (smoothstep(0.99935, 0.99965, mdot) * 1.2 + pow(mdot, 90.0) * 0.12) * uNight;
  // étoiles
  if (uNight > 0.01 && d.y > 0.0) {
    vec2 sp = d.xz / (d.y + 0.35) * 70.0;
    vec2 cell = floor(sp);
    float r = h21(cell);
    vec2 c = fract(sp) - 0.5 + (vec2(h21(cell + 7.3), h21(cell + 1.7)) - 0.5) * 0.6;
    float star = smoothstep(0.985, 1.0, r) * smoothstep(0.16, 0.0, length(c));
    float tw = 1.0 - uTwinkle * 0.35 * (0.5 + 0.5 * sin(uTime * 2.0 + r * 60.0));
    col += vec3(0.9, 0.93, 1.0) * star * tw * uNight * smoothstep(0.0, 0.15, d.y) * 1.6;
  }
  // nuages : cumulus éclairés. La densité relue un peu plus loin vers le soleil dit si ce point est à l'ombre du nuage
  // (bord opposé, gris) ou face au soleil (bord clair) ; le cœur épais est plus sombre (ventre), le bord mince s'allume à
  // contre-jour. Deux lectures de texture de plus, seulement dans les nuages.
  if (uOct > 0.5 && d.y > 0.02) {
    vec2 p = d.xz / (d.y + 0.18) * 1.4 + vec2(uTime * 0.004, uTime * 0.0015);
    float n = fbm(p);
    float cl = smoothstep(uCloudCover, uCloudCover + 0.13, n) * smoothstep(0.02, 0.16, d.y);
    if (cl > 0.003) {
      vec2 q = (p + uSunAz * 0.3) * 0.35;
      float n2 = texture2D(uNoise, q).r * 0.52 + texture2D(uNoise, q * 2.3 + 0.37).r * 0.3 + 0.09;
      float thick = smoothstep(uCloudCover, uCloudCover + 0.42, n);
      float lit = clamp(0.6 + (n - n2) * 4.5, 0.0, 1.0) * (1.0 - 0.45 * thick);
      vec3 amb = mix(uZenith, hz, 0.55); amb = mix(amb, vec3(dot(amb, vec3(0.3, 0.55, 0.15))), 0.45) * 1.15 + vec3(0.012, 0.016, 0.028) * uNight;
      vec3 cloudCol = mix(amb, uSunCol * 1.12 + amb * 0.25, lit) + uSunCol * pow(sd, 10.0) * (1.0 - thick) * 0.7;
      cloudCol = mix(hz, cloudCol, smoothstep(0.02, 0.3, d.y)); // les nuages lointains se fondent dans la brume
      col = mix(col, cloudCol, cl * 0.94);
    }
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// Couleurs en espace linéaire (le shader écrit directement en linéaire ; le rendu applique le tone mapping).
// Paliers selon la hauteur du soleil e : [e, zénith, horizon côté soleil, horizon opposé]. Le passage du crépuscule au jour
// se fait par un or pâle (et non par le mélange direct orange -> bleu clair, qui donnait du rose partout).
const KEYS = [
  [-0.20, [0.002, 0.004, 0.014], [0.012, 0.018, 0.04], [0.012, 0.018, 0.04]],   // nuit
  [-0.07, [0.010, 0.024, 0.085], [0.40, 0.17, 0.07], [0.045, 0.062, 0.12]],     // crépuscule : lueur d'un seul côté
  [0.02, [0.035, 0.095, 0.32], [0.95, 0.52, 0.20], [0.27, 0.32, 0.45]],         // lever / coucher
  [0.13, [0.065, 0.18, 0.54], [0.86, 0.74, 0.54], [0.48, 0.60, 0.78]],          // heure dorée
  [0.36, [0.08, 0.22, 0.62], [0.62, 0.76, 0.92], [0.62, 0.76, 0.92]],           // jour
];
function keys(e) {
  let i = 0; while (i < KEYS.length - 2 && e > KEYS[i + 1][0]) i++;
  const a = KEYS[i], b = KEYS[i + 1], t = Math.min(1, Math.max(0, (e - a[0]) / (b[0] - a[0])));
  return [lerp3(a[1], b[1], t), lerp3(a[2], b[2], t), lerp3(a[3], b[3], t)];
}

// Bruit tuilable (somme de bruits de valeur périodiques) : lu par les nuages, à la place d'un fbm calculé pixel par pixel.
function noiseTexture() {
  const S = 256, d = new Uint8Array(S * S * 4);
  const h = (x, y, p) => { x = ((x % p) + p) % p; y = ((y % p) + p) % p; let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967295; };
  const vn = (x, y, p) => { const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy); return h(ix, iy, p) * (1 - u) * (1 - v) + h(ix + 1, iy, p) * u * (1 - v) + h(ix, iy + 1, p) * (1 - u) * v + h(ix + 1, iy + 1, p) * u * v; };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let s = 0, a = 0.5, f = 4; for (let o = 0; o < 4; o++) { s += a * vn((x / S) * f, (y / S) * f, f); f *= 2; a *= 0.5; }
    const k = (y * S + x) * 4, c = Math.max(0, Math.min(255, Math.round(s / 0.9375 * 255))); d[k] = d[k + 1] = d[k + 2] = c; d[k + 3] = 255;
  }
  const t = new THREE.DataTexture(d, S, S, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.generateMipmaps = false; t.needsUpdate = true; return t;
}
export class Sky {
  constructor() {
    this.uniforms = {
      uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uZenith: { value: new THREE.Vector3() }, uHorizon: { value: new THREE.Vector3() }, uHorizonFar: { value: new THREE.Vector3() }, uSunAz: { value: new THREE.Vector2(1, 0) },
      uSunCol: { value: new THREE.Vector3(1, 0.8, 0.6) }, uNight: { value: 0 }, uTime: { value: 0 }, uOct: { value: 4 }, uTwinkle: { value: 1 }, uCloudCover: { value: 0.52 }, uNoise: { value: noiseTexture() },
    };
    this.material = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: this.uniforms, side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false });
    this.geometry = new THREE.SphereGeometry(1, 32, 16);
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.scale.setScalar(900);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1000;
    // seconde instance, pour fabriquer la carte d'environnement (une mesh ne peut pas être dans deux scènes)
    this.envScene = new THREE.Scene();
    const m2 = new THREE.Mesh(this.geometry, this.material); m2.scale.setScalar(900); m2.frustumCulled = false;
    this.envScene.add(m2);
    this.horizon = new THREE.Color(); this.zenith = new THREE.Color(); this.sunColor = new THREE.Color(); this.sunDir = new THREE.Vector3(0, 1, 0);
    this.nightness = 1; this.daylight = 0;
  }

  // e = hauteur du soleil (sinus de l'élévation, -1..1)
  update(sunDir, time) {
    const e = sunDir.y;
    this.sunDir.copy(sunDir);
    const [z, hs, hf] = keys(e);
    // couleur de brume et d'ambiance (sky.horizon) : surtout l'horizon froid, un peu de la lueur
    let h = lerp3(hf, hs, 0.14); { const l = 0.3 * h[0] + 0.55 * h[1] + 0.15 * h[2]; h = lerp3(h, [l, l, l], 0.25); }
    this.zenith.setRGB(z[0], z[1], z[2]); this.horizon.setRGB(h[0], h[1], h[2]);
    // soleil : orangé au ras de l'horizon, doré vers 8 degrés, presque blanc dès 17 degrés (avant : encore orangé à 25 degrés)
    const warm = Math.pow(1 - smooth(0.0, 0.3, e), 1.3);
    const sc = lerp3([1.0, 0.96, 0.9], [1.0, 0.5, 0.2], warm);
    this.sunColor.setRGB(sc[0], sc[1], sc[2]);
    const u = this.uniforms, azl = Math.hypot(sunDir.x, sunDir.z) || 1;
    u.uSunDir.value.copy(sunDir); u.uSunAz.value.set(sunDir.x / azl, sunDir.z / azl);
    u.uZenith.value.set(z[0], z[1], z[2]); u.uHorizon.value.set(hs[0], hs[1], hs[2]); u.uHorizonFar.value.set(hf[0], hf[1], hf[2]);
    u.uSunCol.value.set(sc[0], sc[1], sc[2]).multiplyScalar(smooth(-0.08, 0.05, e));
    this.nightness = 1 - smooth(-0.22, 0.0, e);
    this.daylight = smooth(-0.04, 0.3, e);
    u.uNight.value = this.nightness; u.uTime.value = time;
  }
}
