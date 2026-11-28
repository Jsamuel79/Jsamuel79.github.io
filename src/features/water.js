// Eau du lac : houle légère, reflet du ciel (Fresnel), éclat du soleil, couleur et transparence selon la profondeur, liseré d'écume à la rive.
// Pour les autres modules (barque, oiseaux, nénuphars) :
//   import { waveHeight } from './water.js';   waveHeight(x, z, t) -> hauteur de la vague en m (autour de 0), t = ctx.env.time
//   ctx.water = { level(x, z) -> altitude de la surface à cet instant, waveHeight }
import { GLSL_HEIGHT } from '../world.js';

// Trois ondes : [direction x, direction z, nombre d'onde (rad/m), pulsation (rad/s), amplitude (m)]. Les mêmes dans le shader.
const WAVES = [[0.8, 0.6, 0.55, 0.9, 0.045], [-0.5, 0.86, 0.95, 1.3, 0.028], [0.25, -0.97, 1.7, 1.9, 0.014]];
let amp = 1; // 0 si prefers-reduced-motion (eau immobile)
export function waveHeight(x, z, t) {
  let h = 0; for (const [dx, dz, k, w, a] of WAVES) h += a * Math.sin((x * dx + z * dz) * k + t * w);
  return h * amp;
}
const GLSL_WAVES = WAVES.map(([dx, dz, k, w, a], i) => `{ float ph = (p.x * ${dx.toFixed(3)} + p.y * ${dz.toFixed(3)}) * ${k.toFixed(3)} + uTime * ${w.toFixed(3)}; h += ${a.toFixed(4)} * sin(ph); g += ${(a * k).toFixed(5)} * cos(ph) * vec2(${dx.toFixed(3)}, ${dz.toFixed(3)}); }`).join('\n  ');

const VERT = /* glsl */ `
uniform float uTime, uAmp; varying vec3 vWp; varying vec2 vGrad;
void main() {
  vec3 wp = (modelMatrix * vec4(position, 1.0)).xyz; vec2 p = wp.xz; float h = 0.0; vec2 g = vec2(0.0);
  ${GLSL_WAVES}
  wp.y += h * uAmp; vGrad = g * uAmp; vWp = wp;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`;
const FRAG = /* glsl */ `
precision highp float;
${GLSL_HEIGHT}
uniform float uTime, uAmp, uLevel, uFogD; uniform vec3 uZenith, uHorizon, uSunDir, uSunCol, uAmb, uFog, uNightGlow;
varying vec3 vWp; varying vec2 vGrad;
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
// même bruit avec sa pente exacte (x : valeur, yz : dérivées) : un seul calcul par couche au lieu de trois (différences finies)
vec3 vnd(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f), du = 6.0 * f * (1.0 - f);
  float a = h21(i), b = h21(i + vec2(1, 0)), c = h21(i + vec2(0, 1)), k = a - b - c + h21(i + vec2(1, 1));
  return vec3(a + (b - a) * u.x + (c - a) * u.y + k * u.x * u.y, du * (vec2(b - a, c - a) + k * u.yx));
}
void main() {
  vec3 V = normalize(cameraPosition - vWp); float dist = length(cameraPosition - vWp);
  // rides : deux bruits qui glissent en sens opposés, estompés au loin (évite le scintillement)
  float rip = (1.0 - smoothstep(25.0, 120.0, dist)) * uAmp;
  vec2 q = vWp.xz * 1.6;
  vec3 r1 = vnd(q + uTime * vec2(0.35, 0.2)), r2 = vnd(q * 2.3 - uTime * vec2(0.3, 0.42));
  float n0 = r1.x + r2.x * 0.5;
  vec2 slope = (r1.yz + r2.yz * (0.5 * 2.3)) * (0.12 * 0.55 * rip);
  vec3 N = normalize(vec3(-vGrad.x - slope.x, 1.0, -vGrad.y - slope.y));
  float depth = max(uLevel - hsample(vWp.xz).r, 0.0);
  float fres = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
  vec3 R = reflect(-V, N); R.y = abs(R.y);
  vec3 skyc = mix(uHorizon, uZenith, pow(R.y, 0.45));
  vec3 glint = uSunCol * (pow(max(dot(R, uSunDir), 0.0), 700.0) * 14.0 + pow(max(dot(R, uSunDir), 0.0), 40.0) * 0.25);
  vec3 body = mix(vec3(0.16, 0.26, 0.20), vec3(0.015, 0.07, 0.09), 1.0 - exp(-depth * 1.1)) * (uAmb + uSunCol * max(uSunDir.y, 0.0) * 0.6);
  // liseré d'écume : calculé seulement sur la frange peu profonde
  float foam = depth < 0.16 ? (1.0 - smoothstep(0.02, 0.16, depth)) * smoothstep(0.35, 0.75, vn(vWp.xz * 3.0 + uTime * 0.3) + 0.25 * sin(depth * 60.0 - uTime * 1.5)) : 0.0;
  vec3 col = mix(body, skyc, fres) + glint;
  col += uNightGlow * (0.7 + fres + rip * (n0 - 0.75)); // la nuit seulement (nul le jour) : reflet pâle, ridé, pour que l'eau se lise
  col = mix(col, (uAmb + uSunCol * 0.5) * 0.9, foam * 0.7);
  float alpha = clamp(max(mix(1.0 - exp(-depth * 2.4), 1.0, fres), foam * 0.8) * smoothstep(0.0, 0.03, depth), 0.0, 1.0);
  alpha = max(alpha, min(uNightGlow.b * 20.0, 0.45) * smoothstep(0.0, 0.1, depth)); // sinon le reflet de nuit disparaît en eau peu profonde
  col = mix(col, uFog, 1.0 - exp(-uFogD * uFogD * dist * dist));
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

let mesh, uniforms;
export default {
  name: 'water',
  init(ctx) {
    const { THREE, scene, terrain } = ctx, { LAKE, WATER_Y } = terrain;
    amp = ctx.reduced ? 0 : 1;
    const geo = new THREE.RingGeometry(0, LAKE.r + 14, ctx.tierIndex === 2 ? 32 : 72, ctx.tierIndex === 2 ? 8 : 28); geo.rotateX(-Math.PI / 2);
    uniforms = { uHT: { value: ctx.heightTex }, uTime: { value: 0 }, uAmp: { value: amp }, uLevel: { value: WATER_Y }, uFogD: { value: 0.004 },
      uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color() }, uAmb: { value: new THREE.Color() }, uFog: { value: new THREE.Color() }, uNightGlow: { value: new THREE.Color() } };
    const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, transparent: true, depthWrite: false });
    mesh = new THREE.Mesh(geo, mat); mesh.position.set(LAKE.x, WATER_Y, LAKE.z); mesh.name = 'water'; mesh.renderOrder = 1; mesh.frustumCulled = false;
    scene.add(mesh);
    ctx.water = { waveHeight, level: (x, z) => WATER_Y + waveHeight(x, z, ctx.env.time) };
  },
  update(dt, ctx) {
    const s = ctx.sky, day = s.daylight;
    uniforms.uTime.value = ctx.env.time;
    uniforms.uZenith.value.copy(s.zenith); uniforms.uHorizon.value.copy(s.horizon);
    uniforms.uSunDir.value.copy(s.sunDir); uniforms.uSunCol.value.copy(s.sunColor).multiplyScalar(Math.min(1, Math.max(0, s.sunDir.y * 8 + 0.2)));
    uniforms.uAmb.value.copy(s.zenith).lerp(s.horizon, 0.5).multiplyScalar(0.6).addScalar(0.01 + 0.05 * day);
    uniforms.uFog.value.copy(ctx.env.fogColor); uniforms.uFogD.value = ctx.env.fogDensity;
    uniforms.uNightGlow.value.setRGB(0.007, 0.013, 0.024).multiplyScalar(s.nightness);
  },
  dispose(ctx) { if (mesh) { ctx.scene.remove(mesh); mesh.geometry.dispose(); mesh.material.dispose(); mesh = null; ctx.water = null; } },
};
