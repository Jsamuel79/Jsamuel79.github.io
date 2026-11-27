// Effets du désert : traces de pneus (bande en tampon circulaire), grains projetés par les roues, sable qui file au vent.
// Aucune allocation par image ; après l'apparition, le mouvement et le vieillissement sont calculés dans les shaders.
import * as THREE from 'three';

// ---------------------------------------------------------------- Traces de pneus
// La couleur sort en « multiplicateur » du sol déjà dessiné : la trace suit l'éclairage et le brouillard sans les recalculer.
// Les shaders de ce fichier écrivent en linéaire : les chunks tonemapping / colorspace ne font rien quand la scène passe
// par le post-traitement, et convertissent quand elle est dessinée directement à l'écran.
const TRACK_LIFE = 55, TRACK_FADE = 18;
const TRACK_VERT = /* glsl */ `
attribute vec4 aI; // travers (-1..1), longueur parcourue (m), naissance (s), force
varying vec4 vI; varying float vDist;
void main() {
  vI = aI;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vDist = length(mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;
const TRACK_FRAG = /* glsl */ `
uniform float uTime, uFogD;
varying vec4 vI; varying float vDist;
void main() {
  float age = uTime - vI.z;
  float a = vI.w * (1.0 - smoothstep(${(TRACK_LIFE - TRACK_FADE).toFixed(1)}, ${TRACK_LIFE.toFixed(1)}, age));
  float u = abs(vI.x);
  float edge = 1.0 - smoothstep(0.62, 1.0, u);
  float tread = 0.72 + 0.28 * smoothstep(0.35, 0.65, abs(fract(vI.y * 5.0 + u * 0.7) * 2.0 - 1.0)); // chevrons
  a *= edge * tread * exp(-uFogD * uFogD * vDist * vDist * 2.0);
  gl_FragColor = vec4(mix(vec3(1.0), vec3(0.32, 0.24, 0.17), clamp(a, 0.0, 1.0)), 1.0);
  #include <colorspace_fragment>
}`;

export class Tracks {
  // groundY(x, z) : hauteur du sol tel qu'il est dessiné
  constructor(groundY, segments = 1600) {
    this.groundY = groundY; this.max = segments; this.i = 0;
    const geo = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(segments * 12), 3).setUsage(THREE.DynamicDrawUsage);
    this.info = new THREE.BufferAttribute(new Float32Array(segments * 16), 4).setUsage(THREE.DynamicDrawUsage);
    for (let k = 0; k < segments * 4; k++) this.info.array[k * 4 + 2] = -1e6;
    const index = new Uint16Array(segments * 6);
    for (let s = 0; s < segments; s++) { const v = s * 4; index.set([v, v + 2, v + 1, v + 1, v + 2, v + 3], s * 6); }
    geo.setAttribute('position', this.pos); geo.setAttribute('aI', this.info); geo.setIndex(new THREE.BufferAttribute(index, 1));
    this.material = new THREE.ShaderMaterial({
      vertexShader: TRACK_VERT, fragmentShader: TRACK_FRAG, uniforms: { uTime: { value: 0 }, uFogD: { value: 0.004 } },
      transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
      blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor,
    });
    this.mesh = new THREE.Mesh(geo, this.material); this.mesh.frustumCulled = false; this.mesh.renderOrder = 1;
    this.last = [0, 1].map(() => ({ on: false, x: 0, z: 0, lx: 0, lz: 0, rx: 0, rz: 0, len: 0, a: 0 }));
    this.dirty = false;
  }
  lift(wheel) { this.last[wheel].on = false; }
  // wheel : 0 ou 1 ; strength 0..1
  add(wheel, x, z, time, strength, half = 0.15) {
    const w = this.last[wheel];
    if (!w.on) { w.on = true; w.x = x; w.z = z; w.lx = NaN; w.a = 0; return; }
    const dx = x - w.x, dz = z - w.z, d = Math.hypot(dx, dz);
    if (d < 0.45) return;
    if (d > 3) { w.x = x; w.z = z; w.lx = NaN; w.a = 0; return; } // téléportation (reset) : on ne relie pas
    const px = (-dz / d) * half, pz = (dx / d) * half;
    if (Number.isNaN(w.lx)) { w.lx = w.x + px; w.lz = w.z + pz; w.rx = w.x - px; w.rz = w.z - pz; }
    const lx = x + px, lz = z + pz, rx = x - px, rz = z - pz;
    const s = this.i; this.i = (s + 1) % this.max;
    this.corner(s * 4, w.lx, w.lz, -1, w.len, time, w.a);
    this.corner(s * 4 + 1, w.rx, w.rz, 1, w.len, time, w.a);
    this.corner(s * 4 + 2, lx, lz, -1, w.len + d, time, strength);
    this.corner(s * 4 + 3, rx, rz, 1, w.len + d, time, strength);
    w.x = x; w.z = z; w.lx = lx; w.lz = lz; w.rx = rx; w.rz = rz; w.len = (w.len + d) % 1000; w.a = strength;
    this.dirty = true;
  }
  corner(v, x, z, u, len, time, a) {
    const p = this.pos.array, i = this.info.array;
    p[v * 3] = x; p[v * 3 + 1] = this.groundY(x, z) + 0.025; p[v * 3 + 2] = z;
    i[v * 4] = u; i[v * 4 + 1] = len; i[v * 4 + 2] = time; i[v * 4 + 3] = a;
  }
  update(time, fogDensity) {
    this.material.uniforms.uTime.value = time; this.material.uniforms.uFogD.value = fogDensity;
    if (this.dirty) { this.pos.needsUpdate = this.info.needsUpdate = true; this.dirty = false; }
  }
  dispose() { this.mesh.geometry.dispose(); this.material.dispose(); }
}

// ---------------------------------------------------------------- Grains projetés par les roues
const GRAIN_VERT = /* glsl */ `
attribute vec3 aP, aV, aT;
uniform float uTime, uScale;
varying float vA;
void main() {
  float t = uTime - aT.x, life = aT.y;
  if (t < 0.0 || t > life) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vA = 0.0; return; }
  vec3 pos = aP + aV * t + vec3(0.0, -4.9 * t * t, 0.0);
  vA = 1.0 - smoothstep(0.6, 1.0, t / life);
  vec4 mv = viewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(aT.z * uScale / max(-mv.z, 0.5), 1.0, 5.0);
}`;
const GRAIN_FRAG = /* glsl */ `
uniform vec3 uCol; varying float vA;
void main() {
  if (length(gl_PointCoord - 0.5) > 0.5) discard;
  gl_FragColor = vec4(uCol, vA * 0.85);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Grains {
  constructor(max = 700) {
    this.max = max; this.i = 0; this.carry = 0; this.dirty = false;
    const geo = new THREE.BufferGeometry();
    const attr = () => new THREE.BufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.P = attr(); this.V = attr(); this.T = attr();
    for (let i = 0; i < max; i++) this.T.array[i * 3] = -1e6;
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(max * 3), 3)); // requis par three (non utilisé)
    geo.setAttribute('aP', this.P); geo.setAttribute('aV', this.V); geo.setAttribute('aT', this.T);
    this.material = new THREE.ShaderMaterial({ vertexShader: GRAIN_VERT, fragmentShader: GRAIN_FRAG, uniforms: { uTime: { value: 0 }, uScale: { value: 600 }, uCol: { value: new THREE.Color() } }, transparent: true, depthWrite: false });
    this.points = new THREE.Points(geo, this.material); this.points.frustumCulled = false; this.points.renderOrder = 9;
  }
  spawn(time, x, y, z, vx, vy, vz, life, size) {
    const k = this.i * 3; this.i = (this.i + 1) % this.max;
    const P = this.P.array, V = this.V.array, T = this.T.array;
    P[k] = x; P[k + 1] = y; P[k + 2] = z; V[k] = vx; V[k + 1] = vy; V[k + 2] = vz; T[k] = time; T[k + 1] = life; T[k + 2] = size;
    this.dirty = true;
  }
  update(time, scale) {
    const u = this.material.uniforms; u.uTime.value = time; u.uScale.value = scale;
    if (this.dirty) { this.P.needsUpdate = this.V.needsUpdate = this.T.needsUpdate = true; this.dirty = false; }
  }
  dispose() { this.points.geometry.dispose(); this.material.dispose(); }
}

// ---------------------------------------------------------------- Sable au vent : fenêtre de grains qui suit la vue
const WIND_VERT = /* glsl */ `
uniform sampler2D uHT;
uniform float uHalf, uTime, uScale, uFogD, uR;
uniform vec2 uCenter, uDesert, uWind; uniform float uDesertR;
attribute vec3 aS;
varying float vA;
float ground(vec2 xz) {
  float n = float(textureSize(uHT, 0).x) - 1.0;
  vec2 f = clamp((xz + uHalf) / (2.0 * uHalf) * n, vec2(0.0), vec2(n - 0.001));
  ivec2 i = ivec2(floor(f)); vec2 w = fract(f);
  float a = texelFetch(uHT, i, 0).r, b = texelFetch(uHT, i + ivec2(1, 0), 0).r;
  float c = texelFetch(uHT, i + ivec2(0, 1), 0).r, d = texelFetch(uHT, i + ivec2(1, 1), 0).r;
  return mix(mix(a, b, w.x), mix(c, d, w.x), w.y);
}
void main() {
  float ph = aS.z * 6.2832;
  vec2 side = vec2(-uWind.y, uWind.x);
  vec2 w = aS.xy * uR * 2.0 + uWind * uTime * (4.5 + 3.5 * fract(aS.z * 5.1)) + side * sin(uTime * 1.3 + ph) * 0.5;
  w = uCenter + mod(w - uCenter + uR, uR * 2.0) - uR;
  float low = fract(aS.z * 17.3);
  float y = ground(w) + 0.04 + 0.75 * low * low * low + 0.04 * sin(uTime * 4.0 + ph);
  float gust = smoothstep(-0.2, 0.9, sin(dot(w, uWind) * 0.19 - uTime * 1.35) + 0.6 * sin(dot(w, side) * 0.11 + uTime * 0.4));
  float inside = 1.0 - smoothstep(uDesertR - 22.0, uDesertR - 6.0, distance(w, uDesert));
  float rim = 1.0 - smoothstep(uR * 0.65, uR, distance(w, uCenter));
  vec4 mv = viewMatrix * vec4(w.x, y, w.y, 1.0);
  gl_Position = projectionMatrix * mv;
  float dist = length(mv.xyz);
  vA = gust * inside * rim * exp(-uFogD * uFogD * dist * dist) * smoothstep(1.0, 3.0, dist) * (1.0 - smoothstep(12.0, 30.0, dist));
  gl_PointSize = vA < 0.01 ? 0.0 : clamp((0.15 + 0.2 * low) * uScale / max(-mv.z, 0.5), 1.0, 30.0);
}`;
const WIND_FRAG = /* glsl */ `
uniform vec3 uCol; varying float vA;
void main() {
  vec2 p = (gl_PointCoord - 0.5) * vec2(2.0, 16.0); // traînée couchée, très fine : un voile, pas des pastilles
  float a = max(0.0, 1.0 - length(p)) * vA * 0.38;
  if (a < 0.008) discard;
  gl_FragColor = vec4(uCol, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function makeWindSand(heightTex, half, desert, count = 2600) {
  const geo = new THREE.BufferGeometry(), S = new Float32Array(count * 3);
  let s = 11; const r = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  for (let i = 0; i < count * 3; i++) S[i] = r();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geo.setAttribute('aS', new THREE.BufferAttribute(S, 3));
  const material = new THREE.ShaderMaterial({
    vertexShader: WIND_VERT, fragmentShader: WIND_FRAG, transparent: true, depthWrite: false,
    uniforms: {
      uHT: { value: heightTex }, uHalf: { value: half }, uTime: { value: 0 }, uScale: { value: 600 }, uFogD: { value: 0.004 }, uR: { value: 24 },
      uCenter: { value: new THREE.Vector2() }, uDesert: { value: new THREE.Vector2(desert.x, desert.z) }, uDesertR: { value: desert.r },
      uWind: { value: new THREE.Vector2(0.96, 0.28) }, uCol: { value: new THREE.Color() },
    },
  });
  const points = new THREE.Points(geo, material); points.frustumCulled = false; points.renderOrder = 8;
  return points;
}
