import * as THREE from 'three';
import { GLSL_HEIGHT } from './world.js';

// Poussière : anneau de particules préalloué ; après l'apparition, tout le mouvement est calculé dans le shader (aucun travail CPU par particule).
const DUST_VERT = /* glsl */ `
attribute vec3 aP; attribute vec3 aV; attribute vec3 aT;
uniform float uTime, uScale;
varying float vA, vSeed;
void main() {
  float t = uTime - aT.x, life = aT.y;
  if (t < 0.0 || t > life) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vA = 0.0; vSeed = 0.0; return; }
  float k = 2.0;
  float u = t / life, size = aT.z * (1.0 + u * 3.2);
  // le nuage monte avec sa taille : sinon sa moitié basse passe sous le sol, qui la coupe en ligne droite
  vec3 pos = aP + aV * (1.0 - exp(-k * t)) / k + vec3(0.0, 0.3 * t + size * 0.28, 0.0);
  vA = (1.0 - u) * (1.0 - u) * min(1.0, t * 14.0) * 0.55;
  vSeed = fract(aT.x * 7.31 + aP.x * 3.7);
  vec4 mv = viewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = size * uScale / max(-mv.z, 0.5);
}`;
const DUST_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uCol; varying float vA, vSeed;
float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y); }
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  // contour irrégulier propre à chaque nuage, et bas fondu pour ne pas dessiner d'arête au contact du sol
  float n = noise(gl_PointCoord * 4.0 + vSeed * 31.0);
  float a = smoothstep(1.0, 0.1, d + (n - 0.5) * 0.8) * smoothstep(1.0, 0.55, gl_PointCoord.y) * vA;
  if (a < 0.004) discard;
  gl_FragColor = vec4(uCol, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Dust {
  constructor(max) {
    this.max = max; this.i = 0; this.carry = 0;
    const geo = new THREE.BufferGeometry();
    this.P = new Float32Array(max * 3); this.V = new Float32Array(max * 3); this.T = new Float32Array(max * 3);
    for (let i = 0; i < max; i++) this.T[i * 3] = -1e6; // jamais née
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(max * 3), 3)); // requis par three (non utilisé)
    this.aP = new THREE.BufferAttribute(this.P, 3); this.aV = new THREE.BufferAttribute(this.V, 3); this.aT = new THREE.BufferAttribute(this.T, 3);
    [this.aP, this.aV, this.aT].forEach((a) => a.setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aP', this.aP); geo.setAttribute('aV', this.aV); geo.setAttribute('aT', this.aT);
    this.uniforms = { uTime: { value: 0 }, uScale: { value: 600 }, uCol: { value: new THREE.Color(0.6, 0.52, 0.42) } };
    this.material = new THREE.ShaderMaterial({ vertexShader: DUST_VERT, fragmentShader: DUST_FRAG, uniforms: this.uniforms, transparent: true, depthWrite: false });
    this.points = new THREE.Points(geo, this.material); this.points.frustumCulled = false; this.points.renderOrder = 10;
    this.dirty = false;
  }
  spawn(time, x, y, z, vx, vy, vz, life, size) {
    const i = this.i; this.i = (i + 1) % this.max; const k = i * 3;
    this.P[k] = x; this.P[k + 1] = y; this.P[k + 2] = z; this.V[k] = vx; this.V[k + 1] = vy; this.V[k + 2] = vz;
    this.T[k] = time; this.T[k + 1] = life; this.T[k + 2] = size; this.dirty = true;
  }
  flush() { if (this.dirty) { this.aP.needsUpdate = this.aV.needsUpdate = this.aT.needsUpdate = true; this.dirty = false; } }
}

// Lucioles : points flottants qui suivent la fenêtre autour de la voiture ; visibles la nuit seulement.
const FF_VERT = /* glsl */ `
${GLSL_HEIGHT}
attribute vec3 aS;
uniform float uTime, uScale, uNight, uSize, uMotion; uniform vec2 uCenter; uniform float uR;
varying float vA;
void main() {
  vec2 w = uCenter + mod(aS.xy * uR * 2.0 - uCenter + uR, uR * 2.0) - uR;
  float ph = aS.z * 6.2832;
  w += vec2(sin(uTime * 0.31 * uMotion + ph), cos(uTime * 0.27 * uMotion + ph * 1.3)) * 1.6;
  float h = hsample(w).r + 0.5 + 1.8 * fract(aS.z * 13.7) + sin(uTime * 0.5 * uMotion + ph) * 0.4;
  vec4 mv = viewMatrix * vec4(w.x, h, w.y, 1.0);
  gl_Position = projectionMatrix * mv;
  float blink = 0.55 + 0.45 * sin(uTime * (0.8 + aS.z) * uMotion + ph * 3.0);
  float d = length(w - uCenter) / uR;
  vA = uNight * blink * (1.0 - smoothstep(0.6, 1.0, d)) * smoothstep(2.0, 6.0, -mv.z); // s'efface près de la caméra (sinon : gros disques blancs)
  gl_PointSize = min(uSize * uScale / max(-mv.z, 0.5) * (0.6 + 0.4 * blink), 12.0);
}`;
const FF_FRAG = /* glsl */ `
precision highp float; varying float vA;
void main() { float d = length(gl_PointCoord - 0.5) * 2.0; float a = pow(max(1.0 - d, 0.0), 2.0) * vA; if (a < 0.01) discard; gl_FragColor = vec4(vec3(0.85, 1.0, 0.45) * a * 2.6, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Fireflies {
  constructor(count, heightTex) {
    const geo = new THREE.BufferGeometry(); const S = new Float32Array(count * 3);
    let s = 5; const r = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
    for (let i = 0; i < count; i++) { S[i * 3] = r(); S[i * 3 + 1] = r(); S[i * 3 + 2] = r(); }
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3)); geo.setAttribute('aS', new THREE.BufferAttribute(S, 3));
    this.uniforms = { uHT: { value: heightTex }, uTime: { value: 0 }, uScale: { value: 600 }, uNight: { value: 0 }, uSize: { value: 0.12 }, uMotion: { value: 1 }, uCenter: { value: new THREE.Vector2() }, uR: { value: 30 } };
    this.material = new THREE.ShaderMaterial({ vertexShader: FF_VERT, fragmentShader: FF_FRAG, uniforms: this.uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.points = new THREE.Points(geo, this.material); this.points.frustumCulled = false; this.points.renderOrder = 11;
  }
}
