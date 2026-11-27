import * as THREE from 'three';
import { Sky } from './sky.js';
import { makeHeightTexture, makeTerrain, makeTrees, makeTreeCasters, updateTreeCasters, makeRocks, makeGrass } from './world.js';
import { Car } from './car.js';
import { Dust, Fireflies } from './particles.js';
import { Input } from './input.js';
import { height } from './terrain.js';
import { colliders } from './collide.js';
import { setupAudio } from './audio.js';

const params = new URLSearchParams(location.search);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarse = matchMedia('(pointer: coarse)').matches;
const $ = (id) => document.getElementById(id);
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const nextFrame = () => new Promise((r) => setTimeout(r, 0));

const audio = setupAudio();
// Régime et rapport déduits de la vitesse (la physique arcade n'a pas de boîte) : sert uniquement au son.
const GEARS = [0, 9, 16, 24, 31, 38, 47];
const audioState = { throttle: 0, speed: 0, rpm: 0, gear: 1, slip: 0, grounded: true, impact: 0, night: 0 };
function updateAudio(dt, landed) {
  const v = car.speed, sp = Math.abs(v), reverse = v < -0.4;
  let g = 1; while (g < 6 && sp > GEARS[g]) g++;
  const a = audioState;
  a.throttle = reverse ? inp.brake : inp.throttle; a.speed = v; a.gear = reverse ? -1 : g;
  a.rpm = Math.min(1, reverse ? sp / 14 : (g === 1 ? sp / GEARS[1] : 0.4 + 0.6 * (sp - GEARS[g - 1]) / (GEARS[g] - GEARS[g - 1])));
  a.slip = car.grounded ? Math.min(1, car.slip / 8) : 0; a.grounded = car.grounded;
  a.impact = Math.max(landed ? car.landing : 0, car.hit > 2.5 ? Math.min(1, car.hit / 14) : 0); a.night = sky.nightness;
  audio.update(a, dt);
}

// ---------------------------------------------------------------- Niveaux de qualité
const TIERS = [
  { name: 'high', dpr: Math.min(window.devicePixelRatio || 1, 1.75), shadow: 2048, grass: 52000, trees: 1400, dust: 1400, flies: 500, oct: 4, aa: true },
  { name: 'medium', dpr: Math.min(window.devicePixelRatio || 1, 1.25), shadow: 1024, grass: 30000, trees: 900, dust: 800, flies: 300, oct: 3, aa: false },
  { name: 'low', dpr: 1, shadow: 0, grass: 14000, trees: 450, dust: 400, flies: 150, oct: 2, aa: false },
];
let tierIndex = params.has('tier') ? Math.max(0, Math.min(2, +params.get('tier'))) : (navigator.connection?.saveData || (navigator.deviceMemory && navigator.deviceMemory < 4)) ? 2 : coarse ? 1 : 0;
let tier = TIERS[tierIndex];
let resScale = 1; // échelle de résolution dynamique (0.6 à 1)

const canvas = $('c');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: tier.aa, powerPreference: 'high-performance', alpha: false });
  if (!renderer.capabilities.isWebGL2) throw new Error('webgl2');
} catch (e) { $('load').hidden = true; $('fail').hidden = false; throw e; }
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, 1, 0.3, 1500);
scene.fog = new THREE.FogExp2(0x8fb0d8, 0.0034);

// ---------------------------------------------------------------- Lumières
const sunLight = new THREE.DirectionalLight(0xffffff, 3);
sunLight.castShadow = tier.shadow > 0;
sunLight.shadow.mapSize.set(tier.shadow || 1024, tier.shadow || 1024);
Object.assign(sunLight.shadow.camera, { left: -55, right: 55, top: 55, bottom: -55, near: 1, far: 320 });
sunLight.shadow.bias = -0.0005; sunLight.shadow.normalBias = 0.09;
scene.add(sunLight, sunLight.target);
const hemi = new THREE.HemisphereLight(0xaaccff, 0x3a4a2a, 0.2); scene.add(hemi);
const headL = [new THREE.SpotLight(0xfff0d0, 0, 130, 0.46, 0.7, 1.3), new THREE.SpotLight(0xfff0d0, 0, 130, 0.46, 0.7, 1.3)];
headL.forEach((l) => { scene.add(l, l.target); });

const sky = new Sky(); scene.add(sky.mesh);
const pmrem = new THREE.PMREMGenerator(renderer);
let envTarget = null, envTimer = 1e9;
function updateEnv() {
  const u = sky.uniforms, saved = u.uSunCol.value.clone(), oct = u.uOct.value;
  u.uSunCol.value.set(0, 0, 0); u.uOct.value = 0; // ambiance seule : le soleil est déjà une lumière directionnelle
  const t = pmrem.fromScene(sky.envScene, 0, 0.1, 2000);
  u.uSunCol.value.copy(saved); u.uOct.value = oct;
  if (envTarget) envTarget.dispose(); envTarget = t; scene.environment = t.texture;
}

// ---------------------------------------------------------------- Monde (généré par étapes, avec barre de chargement)
let heightTex, terrain, trees, casters, rocks, grass, car, dust, flies, input;
const bar = $('bar');
async function load() {
  const step = async (p, fn) => { fn(); bar.style.transform = `scaleX(${p})`; await nextFrame(); };
  await step(0.15, () => { heightTex = makeHeightTexture(); });
  await step(0.4, () => { terrain = makeTerrain(tierIndex === 2 ? 160 : 220); scene.add(terrain); });
  await step(0.55, () => { trees = makeTrees(TIERS[0].trees); trees.userData.max = trees.count; trees.count = Math.min(trees.count, tier.trees); colliders.treeLimit = trees.count; scene.add(trees); casters = makeTreeCasters(trees); scene.add(casters); rocks = makeRocks(90); scene.add(rocks); });
  await step(0.7, () => { grass = makeGrass(TIERS[0].grass, heightTex); scene.add(grass); });
  await step(0.85, () => { car = new Car(); scene.add(car.model); dust = new Dust(TIERS[0].dust); scene.add(dust.points); flies = new Fireflies(TIERS[0].flies, heightTex); scene.add(flies.points); });
  await step(0.95, () => { input = new Input(); setupHud(); applyTier(); sky.update(new THREE.Vector3(0.5, 0.8, 0.2).normalize(), 0); updateEnv(); renderer.compile(scene, camera); });
}

// ---------------------------------------------------------------- Qualité adaptative
function applyTier() {
  tier = TIERS[tierIndex];
  sunLight.castShadow = tier.shadow > 0;
  if (tier.shadow > 0 && sunLight.shadow.mapSize.x !== tier.shadow) { sunLight.shadow.mapSize.set(tier.shadow, tier.shadow); if (sunLight.shadow.map) { sunLight.shadow.map.dispose(); sunLight.shadow.map = null; } }
  grass.geometry.instanceCount = tier.grass;
  trees.count = Math.min(trees.userData.max, tier.trees); colliders.treeLimit = trees.count;
  flies.points.geometry.setDrawRange(0, tier.flies); dust.points.geometry.setDrawRange(0, tier.dust);
  sky.uniforms.uOct.value = tier.oct;
  resize();
}
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setPixelRatio(tier.dpr * resScale); renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  const scale = renderer.domElement.height / (2 * Math.tan((camera.fov * Math.PI) / 360));
  dust.uniforms.uScale.value = scale; flies.uniforms.uScale.value = scale;
}
addEventListener('resize', () => { if (car) resize(); });
let ema = 16.7, slowT = 0, fastT = 0;
function adapt(dtMs, dt) {
  if (params.has('noadapt')) return;
  ema += (dtMs - ema) * 0.08;
  if (ema > 22) { slowT += dt; fastT = 0; } else if (ema < 12.5) { fastT += dt; slowT = 0; } else { slowT = fastT = 0; }
  if (slowT > 1.5) { slowT = 0; if (resScale > 0.62) resScale = Math.max(0.6, resScale - 0.1); else if (tierIndex < 2) tierIndex++; else return; applyTier(); ema = 16.7; }
  else if (fastT > 6 && resScale < 1) { fastT = 0; resScale = Math.min(1, resScale + 0.1); applyTier(); }
}

// ---------------------------------------------------------------- HUD
let hudSpeed, hudTime, lastSpeed = -1, lastTime = '';
const RATES = [1, 4, 0];
let rateIndex = 0;
function setupHud() {
  hudSpeed = $('speed'); hudTime = $('time');
  if (reduced) $('note').hidden = false;
  input.onReset = () => car.reset();
  input.onTime = () => { if (reduced) hour = (hour + 3) % 24; else rateIndex = (rateIndex + 1) % RATES.length; };
  setTimeout(() => $('hint').classList.add('off'), 14000);
}
const fmtTime = (h) => { const hh = Math.floor(h) % 24, mm = Math.floor((h % 1) * 60); return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0'); };

// ---------------------------------------------------------------- Boucle
let hour = reduced ? 17.4 : 7.0; const DAY = 180; // secondes réelles pour 24 h
const sunDir = new THREE.Vector3(), tmpV = new THREE.Vector3(), camPos = new THREE.Vector3(), inp = { throttle: 0, brake: 0, steer: 0, hand: false };
let camYaw = 2.2, camY = 5, simTime = 0, running = false, last = 0, raf = 0;
const stats = { frames: 0, ms: 0, worst: 0, cpu: 0 };
const gpu = { ext: null, q: [], samples: [] };

function dustRate(dt) {
  const sp = Math.abs(car.speed), s = (sp > 3 ? sp * 0.55 : 0) + car.slip * 2.4 + (inp.hand && sp > 5 ? 14 : 0);
  if (!car.grounded || s <= 0) return;
  dust.carry += Math.min(s, 70) * dt * (tier.dust / 1400) * (reduced ? 0.4 : 1);
  const fx = car.fx, fz = car.fz;
  while (dust.carry >= 1) {
    dust.carry -= 1;
    const side = Math.random() < 0.5 ? 0.96 : -0.96, back = -1.25 + (Math.random() - 0.5) * 0.3;
    const x = car.x + fz * side + fx * back, z = car.z + (-fx) * side + fz * back;
    const k = 0.22;
    dust.spawn(simTime, x, height(x, z) + 0.12, z, car.vx * k + (Math.random() - 0.5) * 1.8, 0.5 + Math.random() * 0.9, car.vz * k + (Math.random() - 0.5) * 1.8, 1.0 + Math.random() * 1.1, 0.5 + Math.random() * 0.7);
  }
}
let wasGrounded = true, treeT = 1;

function frame(now) {
  raf = requestAnimationFrame(frame);
  const c0 = performance.now();
  const rawMs = now - last; last = now;
  const dt = Math.min(0.05, rawMs / 1000);
  if (rawMs > 0 && rawMs < 400) { adapt(rawMs, dt); stats.frames++; stats.ms += rawMs; stats.worst = Math.max(stats.worst, rawMs); }
  simTime += dt;

  // temps et soleil
  if (!reduced) hour = (hour + (24 / DAY) * RATES[rateIndex] * dt) % 24;
  const a = ((hour - 6) / 12) * Math.PI;
  sunDir.set(Math.cos(a), Math.sin(a), 0.32).normalize();
  sky.update(sunDir, reduced ? 0 : simTime);
  sky.uniforms.uTwinkle.value = reduced ? 0 : 1;

  // voiture
  input.read(inp); car.update(dt, inp);
  if (wasGrounded === false && car.grounded && car.landing > 0.15) for (let i = 0; i < 14; i++) dust.spawn(simTime, car.x + (Math.random() - 0.5) * 2, car.y + 0.2, car.z + (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 6, 0.8 + Math.random() * 1.2, (Math.random() - 0.5) * 6, 1.1 + Math.random(), 0.8);
  updateAudio(dt, wasGrounded === false && car.grounded && car.landing > 0.15);
  wasGrounded = car.grounded;
  if (car.hit > 2.5) { for (let i = 0; i < 10; i++) dust.spawn(simTime, car.x + car.fx * 2 + (Math.random() - 0.5) * 1.5, car.y + 0.5, car.z + car.fz * 2 + (Math.random() - 0.5) * 1.5, (Math.random() - 0.5) * 4, 0.6 + Math.random(), (Math.random() - 0.5) * 4, 0.9 + Math.random() * 0.8, 0.7); }
  car.hit = 0;
  dustRate(dt); dust.flush();

  // éclairage
  const e = sunDir.y, day = sky.daylight, night = sky.nightness;
  const sunI = 3.6 * smooth(-0.03, 0.22, e), moonI = 0.8 * smooth(-0.02, -0.22, e);
  const useSun = e >= -0.02;
  sunLight.intensity = useSun ? sunI : moonI;
  if (useSun) sunLight.color.copy(sky.sunColor); else sunLight.color.setRGB(0.55, 0.68, 1.0);
  tmpV.copy(sunDir).multiplyScalar(useSun ? 1 : -1);
  const cx = Math.round(car.x), cz = Math.round(car.z), cy = Math.round(car.y);
  sunLight.target.position.set(cx, cy, cz); sunLight.position.set(cx + tmpV.x * 140, cy + tmpV.y * 140, cz + tmpV.z * 140);
  sunLight.target.updateMatrixWorld();
  hemi.color.copy(sky.zenith).lerp(sky.horizon, 0.45).multiplyScalar(1.5); hemi.groundColor.setRGB(0.12, 0.15, 0.08).multiplyScalar(lerp(0.4, 1.2, day)); hemi.intensity = lerp(0.55, 1.15, day);
  scene.environmentIntensity = lerp(2.2, 0.65, day);
  renderer.toneMappingExposure = lerp(1.6, 0.82, smooth(-0.1, 0.35, e));
  scene.fog.color.copy(sky.horizon); scene.fog.density = lerp(0.0046, 0.0042, day);
  renderer.setClearColor(scene.fog.color);
  // phares
  const hl = night > 0.05 ? 1 : 0, fx = car.fx, fz = car.fz;
  headL.forEach((l, i) => {
    const s = i === 0 ? 0.62 : -0.62;
    l.position.set(car.x + fz * s + fx * 2.1, car.model.position.y + 0.62, car.z - fx * s + fz * 2.1);
    l.target.position.set(car.x + fz * s * 1.2 + fx * 22, car.model.position.y - 0.4, car.z - fx * s * 1.2 + fz * 22);
    l.intensity = 1600 * night * hl; l.target.updateMatrixWorld();
  });
  car.model.userData.headMat.emissiveIntensity = 0.2 + 3.2 * night;
  treeT += dt; if (treeT > 0.35) { treeT = 0; updateTreeCasters(casters, trees, car.x, car.z); }
  // ciel et environnement
  sky.mesh.position.copy(camera.position);
  if ((envTimer += dt) > (reduced ? 4 : 1.2)) { envTimer = 0; updateEnv(); }

  // caméra
  let dy = car.yaw - camYaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); camYaw += dy * (1 - Math.exp(-3 * dt));
  const sp = Math.abs(car.speed), dist = 7.4 + Math.min(sp, 40) * 0.05;
  camPos.set(car.x - Math.sin(camYaw) * dist, 0, car.z - Math.cos(camYaw) * dist);
  const wantY = Math.max(car.y + 2.8 + sp * 0.01, height(camPos.x, camPos.z) + 1.2);
  camY += (wantY - camY) * (1 - Math.exp(-6 * dt)); camY = Math.max(camY, height(camPos.x, camPos.z) + 1.0);
  camera.position.set(camPos.x, camY, camPos.z);
  camera.lookAt(car.x + Math.sin(camYaw) * 2.5, car.y + 1.1, car.z + Math.cos(camYaw) * 2.5);
  const fov = 60 + (reduced ? 0 : Math.min(sp / 46, 1) * 9);
  if (Math.abs(fov - camera.fov) > 0.05) { camera.fov = fov; camera.updateProjectionMatrix(); }

  // herbe, particules
  const gu = grass.material.uniforms;
  gu.uCenter.value.set(car.x * 0.5 + camera.position.x * 0.5, car.z * 0.5 + camera.position.z * 0.5); gu.uTime.value = simTime; gu.uSway.value = reduced ? 0 : 0.35;
  gu.uSunDir.value.copy(sunDir); gu.uSunCol.value.copy(sky.sunColor).multiplyScalar(smooth(-0.05, 0.12, e));
  gu.uAmb.value.copy(sky.zenith).lerp(sky.horizon, 0.5).multiplyScalar(0.5).addScalar(0.02 + 0.06 * day); gu.uFog.value.copy(scene.fog.color); gu.uFogD.value = scene.fog.density;
  dust.uniforms.uTime.value = simTime;
  dust.uniforms.uCol.value.setRGB(0.56, 0.48, 0.38).multiplyScalar(lerp(0.1, 1, smooth(-0.05, 0.35, e))).lerp(sky.sunColor, 0.08 * day);
  const fu = flies.uniforms; fu.uTime.value = simTime; fu.uNight.value = night * night; fu.uCenter.value.set(car.x, car.z); fu.uMotion.value = reduced ? 0 : 1;
  flies.points.visible = night > 0.08;

  // rendu
  if (gpu.ext) gpuBegin();
  renderer.render(scene, camera);
  if (gpu.ext) gpuEnd();

  // HUD
  const kmh = Math.round(Math.abs(car.speed) * 3.6);
  if (kmh !== lastSpeed) { lastSpeed = kmh; hudSpeed.textContent = kmh; $('bar-speed').style.transform = `scaleX(${Math.min(1, kmh / 165)})`; }
  const tt = fmtTime(hour) + (reduced ? '' : RATES[rateIndex] === 0 ? ', paused' : RATES[rateIndex] === 4 ? ', 4×' : '');
  if (tt !== lastTime) { lastTime = tt; hudTime.textContent = tt; }
  stats.cpu += performance.now() - c0;
}

// ---------------------------------------------------------------- Mesure GPU (uniquement avec ?bench)
function gpuInit() {
  const gl = renderer.getContext(); gpu.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'); gpu.gl = gl;
}
function gpuBegin() { const q = gpu.gl.createQuery(); gpu.gl.beginQuery(gpu.ext.TIME_ELAPSED_EXT, q); gpu.cur = q; }
function gpuEnd() {
  const gl = gpu.gl; gl.endQuery(gpu.ext.TIME_ELAPSED_EXT); gpu.q.push(gpu.cur);
  while (gpu.q.length && gl.getQueryParameter(gpu.q[0], gl.QUERY_RESULT_AVAILABLE)) {
    const q = gpu.q.shift(); if (!gl.getParameter(gpu.ext.GPU_DISJOINT_EXT)) gpu.samples.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6); gl.deleteQuery(q);
  }
  if (gpu.q.length > 8) gl.deleteQuery(gpu.q.shift());
}

// ---------------------------------------------------------------- Pause quand l'onglet est caché
function start() { if (running) return; running = true; last = performance.now(); raf = requestAnimationFrame(frame); }
function stop() { running = false; cancelAnimationFrame(raf); }
document.addEventListener('visibilitychange', () => { if (document.hidden) { stop(); audio.suspend(); } else { start(); audio.resume(); } });

// ---------------------------------------------------------------- Démarrage
load().then(() => {
  resize(); if (params.has('bench')) gpuInit();
  const no = (params.get('no') || '').split(',');
  if (no.includes('grass')) grass.visible = false; if (no.includes('trees')) { trees.visible = false; rocks.visible = false; }
  if (no.includes('shadow')) sunLight.castShadow = false; if (no.includes('dust')) { dust.points.visible = false; }
  if (no.includes('terrain')) terrain.visible = false; if (no.includes('sky')) sky.mesh.visible = false;
  if (params.has('hour')) hour = +params.get('hour');
  if (params.has('freeze')) rateIndex = 2;
  start();
  requestAnimationFrame(() => requestAnimationFrame(() => { $('load').classList.add('done'); setTimeout(() => ($('load').hidden = true), 700); }));
}).catch((e) => { console.error(e); $('load').hidden = true; $('fail').hidden = false; });

// Accès pour les mesures et captures (lecture / réglage ; sans effet sur la page).
window.__world = {
  get car() { return car; }, get renderer() { return renderer; }, get tier() { return tierIndex; }, get res() { return resScale; }, stats, gpu,
  setHour: (h) => { hour = h; rateIndex = 2; }, setTier: (i) => { tierIndex = i; applyTier(); }, setRes: (r) => { resScale = r; applyTier(); }, setRate: (i) => { rateIndex = i; },
  info: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures, programs: renderer.info.programs.length }),
  stop, start, resetStats: () => { stats.frames = 0; stats.ms = 0; stats.worst = 0; stats.cpu = 0; gpu.samples.length = 0; },
};
