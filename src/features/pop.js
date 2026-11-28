// Éclatement des animaux, façon dessin animé : nuage, poussière, plumes ou touffes, quelques étoiles et un « pouf ».
// Un seul nuage de points préalloué ; tout le mouvement est dans le shader. Affiché seulement tant qu'une particule vit.
// Fournit ctx.pop(espèce, x, y, z), appelé par animals.js et lake.js ; ?no=pop : les animaux sont seulement poussés de côté.
import * as THREE from 'three';
import { FEEL, counts, slowCar } from './pop-logic.js';

export const MAX = 256;
const PUFF = 0, FEATHER = 1, TUFT = 2, STAR = 3;
const LIFT = 0.35; // m : le nuage naît un peu haut, sinon la voiture cache celui des petits

const VERT = /* glsl */ `
attribute vec3 aP; attribute vec3 aV; attribute vec3 aT; attribute vec3 aC; attribute float aK;
uniform float uTime, uScale;
varying vec3 vCol; varying float vA, vKind, vAng;
void main() {
  float t = uTime - aT.x, life = aT.y;
  if (t < 0.0 || t > life) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vCol = vec3(0.0); vA = 0.0; vKind = 0.0; vAng = 0.0; return; }
  float u = t / life, seed = fract(aP.x * 13.17 + aV.x * 7.31 + aV.z * 3.7) * 6.2832;
  float k = aK < 0.5 ? 4.0 : aK < 2.5 ? 2.2 : 3.0;
  float damp = (1.0 - exp(-k * t)) / k;
  vec3 pos = aP + aV * damp;
  float size = aT.z, ang = seed;
  vA = 1.0 - smoothstep(0.65, 1.0, u);
  if (aK < 0.5) {        // nuage : gonfle d'un coup, monte un peu, puis se ratatine
    size *= (0.45 + 0.55 * min(1.0, t * 12.0)) * (1.0 + 0.3 * u) * (1.0 - 0.45 * smoothstep(0.55, 1.0, u));
    pos.y += 0.35 * t;
  } else if (aK < 1.5) { // plume : retombe en se balançant
    pos.y -= 1.1 * (t - damp);
    pos.x += sin(t * 5.0 + seed) * 0.18 * min(1.0, t); pos.z += cos(t * 4.3 + seed) * 0.18 * min(1.0, t);
    ang = seed + sin(t * 5.0 + seed) * 1.1;
  } else if (aK < 2.5) { // touffe : retombe plus vite, tourne
    pos.y -= 3.2 * (t - damp);
    ang = seed + t * 5.0;
  } else {               // étoile
    ang = seed + t * 7.0;
    size *= 1.0 - 0.5 * u;
  }
  vCol = aC; vKind = aK; vAng = ang;
  vec4 mv = viewMatrix * vec4(pos, 1.0);
  vA *= smoothstep(1.6, 3.6, -mv.z); // la caméra qui traverse le nuage ne se retrouve pas dans du blanc
  gl_Position = projectionMatrix * mv;
  gl_PointSize = size * uScale / max(-mv.z, 0.5);
}`;
const FRAG = /* glsl */ `
precision highp float;
uniform float uLight;
varying vec3 vCol; varying float vA, vKind, vAng;
void main() {
  vec2 q = vec2(gl_PointCoord.x - 0.5, 0.5 - gl_PointCoord.y) * 2.0;
  float c = cos(vAng), s = sin(vAng);
  vec2 p = mat2(c, -s, s, c) * q;
  float d; vec3 col = vCol; // d < 0 : dans la forme
  if (vKind < 0.5) {        // nuage de bande dessinée : réunion de cinq ronds, contour et dessous ombrés
    d = min(length(p) - 0.62, length(p - vec2(-0.45, -0.12)) - 0.46);
    d = min(d, min(length(p - vec2(0.46, -0.08)) - 0.46, length(p - vec2(-0.14, 0.42)) - 0.47));
    d = min(d, length(p - vec2(0.3, 0.36)) - 0.43);
    col *= mix(0.76, 1.0, smoothstep(-0.7, 0.35, q.y));
    col *= 1.0 - 0.2 * smoothstep(-0.1, -0.04, d);
  } else if (vKind < 1.5) { // plume : fuseau et tige
    d = abs(p.x) - 0.3 * (1.0 - p.y * p.y);
    col *= 1.0 - 0.35 * step(abs(p.x), 0.05);
  } else if (vKind < 2.5) { // touffe : mèche de trois poils courbes (une tache pleine se lirait comme une éclaboussure)
    float bend = p.x - 0.3 * p.y * p.y + 0.12, w = 0.13 * max(0.0, 1.0 - p.y * p.y);
    d = min(abs(bend) - w, min(abs(bend - 0.34 - 0.18 * p.y) - 0.7 * w, abs(bend + 0.34 + 0.18 * p.y) - 0.7 * w));
    d = max(d, abs(p.y) - 0.95);
  } else {                  // étoile à cinq branches
    float a = atan(p.x, p.y);
    d = length(p) - mix(0.38, 0.98, pow(abs(cos(a * 2.5)), 5.0));
  }
  float alpha = (1.0 - smoothstep(-0.05, 0.0, d)) * vA;
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(col * uLight, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// Réserve de particules : anneau préalloué, les plus anciennes sont reprises.
export function makeCloud(uScale = { value: 600 }) {
  const geometry = new THREE.BufferGeometry();
  const attr = (n) => new THREE.BufferAttribute(new Float32Array(MAX * n), n).setUsage(THREE.DynamicDrawUsage);
  const P = attr(3), V = attr(3), T = attr(3), C = attr(3), K = attr(1);
  for (let i = 0; i < MAX; i++) T.array[i * 3] = -1e6; // jamais née
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX * 3), 3)); // requis par three (non utilisé)
  geometry.setAttribute('aP', P); geometry.setAttribute('aV', V); geometry.setAttribute('aT', T); geometry.setAttribute('aC', C); geometry.setAttribute('aK', K);
  const uniforms = { uTime: { value: 0 }, uScale, uLight: { value: 1 } };
  const material = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, transparent: true, depthWrite: false });
  const points = new THREE.Points(geometry, material);
  points.name = 'pop'; points.frustumCulled = false; points.renderOrder = 12;
  const colors = Object.fromEntries(Object.entries(FEEL).map(([kind, f]) => [kind, f.colors.map((c) => new THREE.Color(c))]));
  const white = new THREE.Color('#ffffff'), cream = new THREE.Color('#f1e9da'), gold = new THREE.Color('#ffc928'), n = { puffs: 0, bits: 0, stars: 0 };
  let next = 0, until = 0;

  function spawn(time, x, y, z, vx, vy, vz, life, size, color, kind) {
    const i = next; next = (i + 1) % MAX; const k = i * 3;
    P.array[k] = x; P.array[k + 1] = y; P.array[k + 2] = z; V.array[k] = vx; V.array[k + 1] = vy; V.array[k + 2] = vz;
    T.array[k] = time; T.array[k + 1] = life; T.array[k + 2] = size; C.array[k] = color.r; C.array[k + 1] = color.g; C.array[k + 2] = color.b;
    K.array[i] = kind;
    until = Math.max(until, time + life);
  }
  // (vx, vz) : vitesse de la voiture, dont le nuage garde une part pour rester visible devant elle
  function burst(kind, time, x, y, z, vx, vz, tierIndex, reduced) {
    const f = FEEL[kind];
    if (!f) return 0;
    counts(kind, tierIndex, reduced, n);
    const quick = reduced ? 0.4 : 1, cx = vx * 0.4 * quick, cz = vz * 0.4 * quick;
    for (let i = 0; i < n.puffs; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()), dx = Math.sin(a) * r, dz = Math.cos(a) * r;
      spawn(time, x + dx * f.spread, y + LIFT + Math.random() * f.size * 0.7, z + dz * f.spread,
        cx + dx * 4.5 * f.size * quick, (1.2 + Math.random() * 2.4 * f.size) * quick, cz + dz * 4.5 * f.size * quick,
        reduced ? 0.55 : 0.85 + Math.random() * 0.55, f.size * (0.75 + Math.random() * 0.6), i % 3 ? white : cream, PUFF);
    }
    const kinds = colors[kind], shape = f.feather ? FEATHER : TUFT;
    for (let i = 0; i < n.bits; i++) {
      const a = Math.random() * Math.PI * 2, out = (2 + Math.random() * 4) * quick;
      spawn(time, x, y + 0.2 + Math.random() * f.size * 0.6, z,
        vx * 0.55 * quick + Math.sin(a) * out, (3 + Math.random() * 4.5) * quick, vz * 0.55 * quick + Math.cos(a) * out,
        reduced ? 0.7 : f.feather ? 1.8 + Math.random() : 1.1 + Math.random() * 0.5, (f.feather ? 0.34 : 0.3) * (0.75 + 0.5 * f.size) * (0.8 + Math.random() * 0.5), kinds[i % kinds.length], shape);
    }
    for (let i = 0; i < n.stars; i++) {
      const a = (i / n.stars) * Math.PI * 2 + Math.random(), out = 3 + Math.random() * 2;
      spawn(time, x, y + f.size, z, vx * 0.55 + Math.sin(a) * out, 3.5 + Math.random() * 2.5, vz * 0.55 + Math.cos(a) * out, 0.8, 0.3 + 0.2 * f.size, gold, STAR);
    }
    P.needsUpdate = V.needsUpdate = T.needsUpdate = C.needsUpdate = K.needsUpdate = true;
    points.visible = true;
    uniforms.uTime.value = time;
    return n.puffs + n.bits + n.stars;
  }
  function update(time, daylight) {
    points.visible = time < until;
    if (!points.visible) return;
    uniforms.uTime.value = time; uniforms.uLight.value = 0.3 + 1.2 * daylight;
  }
  const dispose = () => { geometry.dispose(); material.dispose(); };
  return { points, burst, update, dispose };
}

let state = null;

export default {
  name: 'pop',
  init(ctx) {
    const cloud = makeCloud(ctx.dust?.uniforms.uScale);
    ctx.scene.add(cloud.points);
    // deux images dessinées à vide : le programme et les tampons sont prêts avant le premier choc (pas de saccade)
    state = { cloud, warm: 2 };
    ctx.pop = (kind, x, y, z) => {
      const f = FEEL[kind], st = state;
      if (!f || !st) return;
      const { car, env, terrain, dust } = ctx;
      st.cloud.burst(kind, env.time, x, y, z, car.vx, car.vz, ctx.tierIndex, ctx.reduced);
      st.cloud.update(env.time, ctx.sky?.daylight ?? 1);
      // poussière du sol (pas sur l'eau)
      if (dust && !(terrain.WATER_Y > terrain.height(x, z))) {
        for (let i = 0, count = ctx.reduced ? 3 : ctx.tierIndex === 2 ? 5 : 10; i < count; i++) {
          dust.spawn(env.time, x + (Math.random() - 0.5) * f.spread, terrain.height(x, z) + 0.15, z + (Math.random() - 0.5) * f.spread,
            (Math.random() - 0.5) * 6, 0.4 + Math.random(), (Math.random() - 0.5) * 6, 0.8 + Math.random() * 0.7, 0.4 + 0.4 * f.size);
        }
        dust.flush?.(); // main.js a déjà envoyé la poussière de cette image
      }
      slowCar(car, kind, ctx.reduced);
      const dx = x - car.x, dz = z - car.z, d = Math.hypot(dx, dz) || 1;
      const pan = Math.max(-0.6, Math.min(0.6, ((dx * Math.cos(car.yaw) - dz * Math.sin(car.yaw)) / d) * -0.6));
      ctx.audio.play?.('pouf', { volume: 0.75 + 0.25 * Math.min(1, f.size), rate: f.rate, pan });
    };
  },
  update(dt, ctx) {
    const st = state; if (!st) return;
    if (st.warm > 0) { st.warm--; return; }
    if (st.cloud.points.visible) st.cloud.update(ctx.env.time, ctx.sky?.daylight ?? 1);
  },
  dispose(ctx) {
    if (!state) return;
    ctx.scene.remove(state.cloud.points);
    state.cloud.dispose();
    state = null;
    delete ctx.pop;
  },
};
