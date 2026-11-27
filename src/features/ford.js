// Gué : rouler dans l'eau peu profonde du lac projette des gouttes et des ronds, avec le son 'splash' ; l'eau et la boue
// salissent le bas de la peinture (R relave). Gouttes : un seul nuage de points préalloué, animé par le shader ; ronds : ceux
// du lac. Hors de l'eau : rien n'est affiché (aucun appel de dessin) et la saleté ne coûte qu'un test dans le shader.
import * as THREE from 'three';
import { makeRipples } from './lake-scenery.js';
import { waveHeight } from './water.js';

const WHEELS = [[0.81, 1.38], [-0.81, 1.38], [0.81, -1.32], [-0.81, -1.32]]; // repère de la voiture (+x gauche, +z avant)
const DROPS = 420, LIFE = 1.1;

// Roues dans l'eau : écrit leurs positions dans out (x, z à la suite) et rend leur nombre.
export function wetWheels(car, terrain, out) {
  const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
  let n = 0;
  for (let i = 0; i < WHEELS.length; i++) {
    const lx = WHEELS[i][0], lz = WHEELS[i][1], x = car.x + fz * lx + fx * lz, z = car.z - fx * lx + fz * lz;
    if (terrain.WATER_Y - terrain.height(x, z) <= 0.02) continue;
    out[n * 2] = x; out[n * 2 + 1] = z; n++;
  }
  return n;
}
// Saleté (0..1) : monte avec la distance parcourue dans l'eau ou la boue, ne redescend qu'à la réparation.
export const addMud = (mud, speed, dt) => (speed > 1 ? Math.min(1, mud + speed * dt * 0.02) : mud);

// Ajoute la boue à la peinture : taches sous la ceinture de caisse, dans le repère de la voiture (elles ne glissent pas).
export function patchMud(material, uniforms) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = 'uniform mat4 uCarInv; varying vec3 vMudP;\n' + shader.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vMudP = (uCarInv * modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = `uniform float uMud; varying vec3 vMudP;
float mudHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float mudNoise(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(mudHash(i), mudHash(i + vec3(1,0,0)), f.x), mix(mudHash(i + vec3(0,1,0)), mudHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(mudHash(i + vec3(0,0,1)), mudHash(i + vec3(1,0,1)), f.x), mix(mudHash(i + vec3(0,1,1)), mudHash(i + vec3(1,1,1)), f.x), f.y), f.z); }
` + shader.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
  float mudK = 0.0;
  if (uMud > 0.001) {
    float n = mudNoise(vMudP * 9.0) * 0.6 + mudNoise(vMudP * 23.0 + vMudP.yzx * 11.0) * 0.4; // second grain en biais : pas de carrés
    float high = 0.4 + 0.32 * uMud - vMudP.y; // au-dessous de la ligne de projection ; au-dessus, de rares mouchetures
    float film = smoothstep(-0.15, 0.4, high + (n - 0.5) * 0.5), specks = smoothstep(0.64, 0.74, n) * smoothstep(-0.35, 0.0, high);
    mudK = max(film * 0.82, specks * 0.9) * min(1.0, uMud * 4.0);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.095, 0.064, 0.036) * (0.65 + 0.7 * n), mudK);
  }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix(roughnessFactor, 0.95, mudK);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n  metalnessFactor *= 1.0 - mudK;')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\n  material.clearcoat *= 1.0 - mudK;\n#endif');
  };
  material.needsUpdate = true;
}

// La boue est calculée dans le repère de la voiture : une pièce tombée prendrait des aplats selon l'endroit où est la voiture.
// mats.paintDry : jumelle sans boue (mêmes retouches, donc même programme), donnée aux pièces détachées par damage.js. Rangée
// dans mats, elle suit les reflets réglés par main.js et est libérée avec la voiture.
export function muddyPaint(mats, uniforms) {
  mats.paintDry = mats.paint.clone();
  patchMud(mats.paintDry, { uMud: { value: 0 }, uCarInv: { value: new THREE.Matrix4() } });
  patchMud(mats.paint, uniforms);
}

const VERT = /* glsl */ `
attribute vec3 aP, aV; attribute vec2 aT;
uniform float uTime, uScale, uFloor;
varying float vA;
void main() {
  float t = uTime - aT.x;
  vec3 p = aP + aV * t - vec3(0.0, 4.9 * t * t, 0.0);
  if (t < 0.0 || t > ${LIFE.toFixed(2)} || p.y < uFloor) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vA = 0.0; return; }
  vA = 0.85 * (1.0 - t / ${LIFE.toFixed(2)});
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = min(aT.y * uScale / max(-mv.z, 0.5), 20.0);
}`;
const FRAG = /* glsl */ `
precision highp float; uniform vec3 uCol; varying float vA;
void main() {
  float a = (1.0 - smoothstep(0.45, 1.0, length(gl_PointCoord - 0.5) * 2.0)) * vA;
  if (a < 0.01) discard;
  gl_FragColor = vec4(uCol, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function makeDrops(uScale, floor) {
  const P = new Float32Array(DROPS * 3), V = new Float32Array(DROPS * 3), T = new Float32Array(DROPS * 2);
  for (let i = 0; i < DROPS; i++) T[i * 2] = -1e6;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(DROPS * 3), 3)); // requis par three
  const attrs = [['aP', P, 3], ['aV', V, 3], ['aT', T, 2]].map(([name, a, size]) => {
    const attr = new THREE.BufferAttribute(a, size).setUsage(THREE.DynamicDrawUsage); geo.setAttribute(name, attr); return attr;
  });
  const uniforms = { uTime: { value: 0 }, uScale, uFloor: { value: floor }, uCol: { value: new THREE.Color(1, 1, 1) } };
  const material = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, transparent: true, depthWrite: false });
  const points = new THREE.Points(geo, material); points.name = 'ford-drops'; points.frustumCulled = false; points.renderOrder = 9; points.visible = false;
  let next = 0, dirty = false, until = 0;
  return {
    points, uniforms,
    spawn(time, x, y, z, vx, vy, vz, size) {
      const i = next; next = (next + 1) % DROPS;
      P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z; V[i * 3] = vx; V[i * 3 + 1] = vy; V[i * 3 + 2] = vz;
      T[i * 2] = time; T[i * 2 + 1] = size; dirty = true; until = time + LIFE;
    },
    update(time) {
      uniforms.uTime.value = time; points.visible = time < until;
      if (dirty) { for (let i = 0; i < attrs.length; i++) attrs[i].needsUpdate = true; dirty = false; }
    },
    dispose() { geo.dispose(); material.dispose(); },
  };
}

let S = null, waveTime = 0;
const wave = (x, z) => waveHeight(x, z, waveTime);
const WHITE = new THREE.Color(1, 1, 1);

// Une gerbe : gouttes parties d'une roue, vers l'extérieur et un peu avec la voiture.
function spray(time, x, z, car, speed, level) {
  const out = (x - car.x) * Math.cos(car.yaw) - (z - car.z) * Math.sin(car.yaw) > 0 ? 1 : -1; // côté gauche ou droit
  const side = out * (0.6 + Math.random() * (0.8 + speed * 0.14)), sx = Math.cos(car.yaw), sz = -Math.sin(car.yaw), k = 0.25 + Math.random() * 0.35;
  S.drops.spawn(time, x + (Math.random() - 0.5) * 0.4, level + 0.08, z + (Math.random() - 0.5) * 0.4,
    car.vx * k + sx * side + (Math.random() - 0.5), 1 + Math.random() * Math.min(3.4, 0.8 + speed * 0.3), car.vz * k + sz * side + (Math.random() - 0.5),
    0.05 + Math.random() * 0.09);
}

export default {
  name: 'ford',
  init(ctx) {
    const { scene, terrain } = ctx;
    const drops = makeDrops(ctx.dust.uniforms.uScale, terrain.WATER_Y), ripples = makeRipples(terrain, 48);
    ripples.mesh.name = 'ford-ripples'; ripples.mesh.visible = false;
    scene.add(drops.points, ripples.mesh);
    const mud = { uMud: { value: 0 }, uCarInv: { value: new THREE.Matrix4() } };
    const mats = ctx.car.model.userData.mats;
    if (mats?.paint) muddyPaint(mats, mud);
    const st = (S = { drops, ripples, mud, mats, wheels: new Float32Array(8), carry: 0, ring: 0, sound: 0, wet: false });
    ctx.on('reset', () => { if (S === st) st.mud.uMud.value = 0; });
  },

  update(dt, ctx) {
    const st = S; if (!st) return;
    const { car, terrain, env, sky } = ctx, time = env.time, LAKE = terrain.LAKE, level = terrain.WATER_Y;
    waveTime = time;
    const speed = Math.hypot(car.vx, car.vz);
    const near = (car.x - LAKE.x) ** 2 + (car.z - LAKE.z) ** 2 < (LAKE.r + 20) ** 2;
    const n = near && car.grounded ? wetWheels(car, terrain, st.wheels) : 0;
    st.ring -= dt; st.sound -= dt;
    if (n && speed > 1.2) {
      const entry = !st.wet && speed > 3.5; // entrée dans l'eau : une grande gerbe
      st.carry += dt * Math.min(180, speed * 18) * (n / 4) * (ctx.reduced ? 0.3 : 1) + (entry && !ctx.reduced ? Math.min(90, speed * 9) : 0);
      while (st.carry >= 1) {
        st.carry -= 1;
        const w = Math.floor(Math.random() * n);
        spray(time, st.wheels[w * 2], st.wheels[w * 2 + 1], car, speed, level);
      }
      if (st.ring <= 0 || entry) {
        st.ring = 0.14;
        const w = Math.floor(Math.random() * n), x = st.wheels[w * 2], z = st.wheels[w * 2 + 1];
        st.ripples.add(x, z, 0.2, entry ? 2.6 : 1.4, entry ? 1.8 : 1.3, entry ? 0.7 : 0.5);
      }
      if (st.sound <= 0 || entry) {
        st.sound = 0.45;
        ctx.audio.play?.('splash', { volume: Math.min(0.75, 0.15 + speed * (entry ? 0.08 : 0.035)), rate: entry ? 0.9 : 1.2 });
      }
    }
    st.wet = n > 0;

    if (car.grounded && near && (n || car.surf?.type === 'mud')) st.mud.uMud.value = addMud(st.mud.uMud.value, speed, dt);
    if (st.mud.uMud.value > 0) { car.model.updateMatrixWorld(); st.mud.uCarInv.value.copy(car.model.matrixWorld).invert(); }

    const day = sky?.daylight ?? 1;
    if (sky) st.ripples.color.copy(sky.horizon).lerp(WHITE, 0.45 * day).multiplyScalar(0.5 + 0.6 * day).addScalar(0.04);
    st.drops.uniforms.uCol.value.copy(st.ripples.color);
    st.drops.update(time);
    st.ripples.update(dt, wave);
  },

  dispose(ctx) {
    if (!S) return;
    ctx.scene.remove(S.drops.points, S.ripples.mesh); S.drops.dispose(); S.ripples.dispose();
    if (S.mats?.paint) { S.mats.paint.onBeforeCompile = () => {}; S.mats.paint.needsUpdate = true; S.mats.paintDry.dispose(); delete S.mats.paintDry; }
    S = null;
  },
};
