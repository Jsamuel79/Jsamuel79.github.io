import * as THREE from 'three';
import { Sky } from './sky.js';
import { makeHeightTexture, makeTerrain, Forest, makeRocks, makeGrass, makeMountains, loadGroundTextures, BLADE_FULL, BLADE_LIGHT } from './world.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Car, loadCarModel, gltfLoader } from './car.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { setupAudio } from './audio.js';
import { initFeatures, updateFeatures } from './features/index.js';
import * as terrainApi from './terrain.js';
import { Dust, Fireflies } from './particles.js';
import { Input } from './input.js';
import { height } from './terrain.js';
import { colliders } from './collide.js';
import { makeAdapt, pixelRatio } from './features/adapt-logic.js';

const params = new URLSearchParams(location.search);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarse = matchMedia('(pointer: coarse)').matches;
const $ = (id) => document.getElementById(id);
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const nextFrame = () => new Promise((r) => setTimeout(r, 0));

// ---------------------------------------------------------------- Niveaux de qualité
const TIERS = [
  { name: 'high', post: -1, dpr: Math.min(window.devicePixelRatio || 1, 1.75), shadow: 1536, grass: 62000, trees: 1400, hill: 3200, near: 120, lod: 33, dust: 1400, flies: 500, oct: 4, aa: true },
  // medium et low : brins d'herbe à 3 triangles, décor et ombres allégés (features/lean.js), textures réduites
  { name: 'medium', post: -1, dpr: Math.min(window.devicePixelRatio || 1, 1.25), shadow: 1024, grass: 55000, trees: 900, hill: 2600, near: 100, lod: 34, dust: 800, flies: 300, oct: 3, aa: false },
  { name: 'low', post: -1, dpr: 1, shadow: 0, grass: 24000, trees: 450, hill: 1600, near: 60, lod: 26, dust: 400, flies: 150, oct: 2, aa: false },
];
let tierIndex = params.has('tier') ? Math.max(0, Math.min(2, +params.get('tier'))) : (navigator.connection?.saveData || (navigator.deviceMemory && navigator.deviceMemory < 4)) ? 2 : coarse ? 1 : 0;
if (params.has('msaa')) TIERS.forEach((t) => { if (t.post >= 0) t.post = +params.get('msaa'); }); // essais : ?msaa=0|2|4, ?no=bloom
let tier = TIERS[tierIndex];
const tierBest = tierIndex; // niveau de départ : la qualité adaptative ne le dépasse jamais, la taille des textures en dépend
// écrans tactiles : budget de pixels dessinés par niveau (sans effet sur un téléphone, borne les tablettes)
const PIXELS = coarse ? [Infinity, 900000, 500000] : [Infinity, Infinity, Infinity];
let resScale = 1; // échelle de résolution dynamique (0.6 à 1)

const canvas = $('c');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: tier.aa, powerPreference: 'high-performance', alpha: false });
  if (!renderer.capabilities.isWebGL2) throw new Error('webgl2');
} catch (e) { $('load').hidden = true; $('fail').hidden = false; throw e; }
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.info.autoReset = false; // compteurs remis à zéro une fois par image (le post-traitement fait plusieurs rendus)
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, 1, 0.3, 2600);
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
// Ciel dessiné après le décor opaque, et seulement là où il se voit (il est au fond : z = w). Dessiné en premier, il était
// calculé sur tout l'écran avant d'être recouvert (environ 1 ms par image en 1080p). Les montagnes passent après lui (world.js).
sky.material.depthTest = true; sky.mesh.renderOrder = 1000;
const pmrem = new THREE.PMREMGenerator(renderer);
let envTarget = null, envTimer = 1e9;
function updateEnv() {
  const u = sky.uniforms, saved = u.uSunCol.value.clone(), oct = u.uOct.value;
  u.uSunCol.value.set(0, 0, 0); u.uOct.value = 0; // ambiance seule : le soleil est déjà une lumière directionnelle
  const t = pmrem.fromScene(sky.envScene, 0, 0.1, 2000);
  u.uSunCol.value.copy(saved); u.uOct.value = oct;
  if (envTarget) envTarget.dispose(); envTarget = t; scene.environment = t.texture;
}

// Reflets de jour sur la voiture : ciel HDR (Poly Haven, CC0), chargé après le démarrage (le jeu est jouable avant).
// Le soleil de l'image est repéré (pixel le plus lumineux) pour tourner la carte avec le soleil du jeu. La nuit et au crépuscule,
// la voiture reflète le ciel calculé (scene.environment).
const dayEnv = { target: null, az: 0 };
async function loadDayEnv() {
  const tex = await new HDRLoader().loadAsync(ASSETS + 'sky/day_1k.hdr');
  const d = tex.image.data, w = tex.image.width; let best = 0, bi = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i] > best) { best = d[i]; bi = i / 4; } // demi-flottants positifs : l'ordre des bits suit l'ordre des valeurs
  dayEnv.az = (((bi % w) + 0.5) / w - 0.5) * 2 * Math.PI;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  dayEnv.target = pmrem.fromEquirectangular(tex); tex.dispose();
}
function updateCarEnv(day) {
  const useDay = dayEnv.target && day > 0.6, tex = useDay ? dayEnv.target.texture : null;
  const rot = dayEnv.az - Math.atan2(sunDir.z, sunDir.x), k = useDay ? 0.15 + 0.7 * smooth(0.6, 1, day) * Math.min(1, sunDir.y * 2.2) + 0.1 : 1; // ciel HDR de plein jour : atténué quand le soleil est bas
  for (const m of Object.values(car.model.userData.mats)) {
    if (m.envMap !== tex) { m.envMap = tex; m.needsUpdate = true; }
    m.envMapRotation.y = useDay ? rot : 0; m.envMapIntensity = m.userData.env0 * k;
  }
}

// ---------------------------------------------------------------- Monde (généré par étapes, avec barre de chargement)
let heightTex, terrain, forest, rocks, grass, car, dust, flies, input, mountains, groundTex, features;
const bar = $('bar'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function load() {
  const step = async (p, fn) => { fn(); bar.style.transform = `scaleX(${p})`; await nextFrame(); };
  // textures et voiture demandées tout de suite : elles arrivent pendant la génération du monde (réseau lent)
  const textures = loadGroundTextures(ASSETS, Math.min([8, 4, 2][tierBest], renderer.capabilities.getMaxAnisotropy()), 10000, tierBest === 2 ? 512 : Infinity);
  const getCar = () => loadCarModel(ASSETS + 'car/car.glb');
  const carFile = getCar().catch(() => wait(1500).then(getCar)); // une seconde chance : sans voiture, pas de jeu
  carFile.catch(() => {}); // l'échec est traité à l'attente, plus bas
  await step(0.15, () => { heightTex = makeHeightTexture(); });
  groundTex = await textures;
  // sol dessiné après les autres opaques : ce que cachent la voiture, la cabane ou l'herbe n'est pas calculé
  await step(0.4, () => { terrain = makeTerrain(tierIndex === 2 ? 160 : 220, groundTex); terrain.traverse((o) => { o.renderOrder = 1; }); scene.add(terrain); mountains = makeMountains(); scene.add(mountains); });
  await step(0.55, () => { forest = new Forest({ renderer, count: TIERS[0].trees, hillCount: TIERS[0].hill, hillSteps: [TIERS[2].hill, TIERS[1].hill, TIERS[0].hill], nearMax: TIERS[0].near, a2c: renderer.getContextAttributes().antialias, anisotropy: Math.min(4, renderer.capabilities.getMaxAnisotropy()) }); scene.add(forest.group); rocks = makeRocks(90, (p) => carFile.catch(() => {}).then(() => gltfLoader.loadAsync(ASSETS + p))); scene.add(rocks); }); // après la voiture, qui bloque le jeu
  await step(0.7, () => { grass = makeGrass(TIERS[0].grass, heightTex, groundTex); scene.add(grass); });
  const carModel = await carFile;
  await step(0.85, () => { car = new Car(carModel); scene.add(car.model); for (const m of Object.values(carModel.userData.mats)) m.userData.env0 = m.envMapIntensity; dust = new Dust(TIERS[0].dust); scene.add(dust.points); flies = new Fireflies(TIERS[0].flies, heightTex); scene.add(flies.points); });
  await step(0.9, () => { input = new Input(); });
  makeCtx();
  // Le décor des modules a jusqu'à 8 s après l'ouverture de la page (3 s au plus, 0,3 s au moins) ; passé ce délai, le jeu
  // démarre et le reste arrive en route.
  features = initFeatures(ctx, () => running);
  await Promise.race([features, wait(Math.min(3000, Math.max(300, 8000 - performance.now())))]);
  await step(0.95, () => { setupHud(); applyTier(); sky.update(new THREE.Vector3(0.5, 0.8, 0.2).normalize(), 0); updateEnv(); renderer.compile(scene, camera); });
}

// ---------------------------------------------------------------- Contexte partagé avec les modules (src/features/)
const ASSETS = new URL('./assets/', document.baseURI).href;
const audio = setupAudio();
const listeners = {};
const ctx = { THREE, scene, camera, renderer, audio, terrain: terrainApi, colliders, reduced, params, inp: null, startTier: tierBest, env: { hour: 0, time: 0, fogColor: scene.fog.color, fogDensity: 0 },
  asset: (p) => ASSETS + p, loadGLTF: (p) => gltfLoader.loadAsync(ASSETS + p),
  on: (evt, fn) => { (listeners[evt] ||= []).push(fn); }, emit: (evt, data) => { for (const fn of listeners[evt] || []) fn(data); } };
// Prise de main par un module (barque, pêche...) : carActive=false gare la voiture (frein à main) et rawInp garde les commandes du joueur ;
// cameraOverride=true laisse le module placer la caméra ; focus={x,y,z} remplace la voiture comme centre des ombres et de l'herbe.
ctx.state = { carActive: true, cameraOverride: false, focus: null };
ctx.rawInp = { throttle: 0, brake: 0, steer: 0, hand: false };
function makeCtx() { Object.assign(ctx, { car, input, heightTex, sky, dust, tier, tierIndex }); }

// ---------------------------------------------------------------- Qualité adaptative
function applyTier() {
  tier = TIERS[tierIndex];
  sunLight.castShadow = tier.shadow > 0;
  if (tier.shadow > 0 && sunLight.shadow.mapSize.x !== tier.shadow) { sunLight.shadow.mapSize.set(tier.shadow, tier.shadow); if (sunLight.shadow.map) { sunLight.shadow.map.dispose(); sunLight.shadow.map = null; } }
  grass.geometry.instanceCount = tier.grass; grass.geometry.setDrawRange(...(tierIndex ? BLADE_LIGHT : BLADE_FULL));
  forest.setTier(tier.trees, tier.hill, tier.near, tier.lod); colliders.treeLimit = forest.trees.count; treeT = 1;
  flies.points.geometry.setDrawRange(0, tier.flies); dust.points.geometry.setDrawRange(0, tier.dust);
  sky.uniforms.uOct.value = tier.oct;
  ctx.tier = tier; ctx.tierIndex = tierIndex; ctx.emit('tier', { index: tierIndex });
  resize();
}
function resize() {
  // 1 au moins : un cadre réduit à rien annonce 0 x 0, et le rapport 0 / 0 mettait des NaN dans la caméra puis, pour de bon, dans le feuillage
  const w = Math.max(1, innerWidth), h = Math.max(1, innerHeight);
  renderer.setPixelRatio(pixelRatio(tier.dpr, w, h, PIXELS[tierIndex]) * resScale); renderer.setSize(w, h, false);
  setupPost(w, h);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  const scale = renderer.domElement.height / (2 * Math.tan((camera.fov * Math.PI) / 360));
  dust.uniforms.uScale.value = scale; flies.uniforms.uScale.value = scale;
}
addEventListener('resize', () => { if (car) resize(); });
// certains téléphones annoncent la rotation avant d'avoir les nouvelles dimensions : on repasse un peu après
addEventListener('orientationchange', () => setTimeout(() => { if (car) resize(); }, 300));
// tactile : ni zoom (double-tap, ou joystick et dérapage pris pour un pincement) ni menu contextuel sur appui long
if (coarse) for (const type of ['contextmenu', 'dblclick', 'gesturestart']) document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
// Les règles (seuils, hystérésis) sont dans features/adapt-logic.js.
const adapt = makeAdapt({ best: tierBest, skip: coarse });
let jsMs = 0; // travail JS de l'image précédente
function adaptStep(dtMs, dt) {
  if (params.has('noadapt')) return;
  const next = adapt(tierIndex, resScale, dtMs, dt, simTime, jsMs);
  if (next) { tierIndex = next.tier; resScale = next.res; applyTier(); }
}

// ---------------------------------------------------------------- Post-traitement
// Par défaut : rendu direct à l'écran, anticrénelage MSAA du navigateur (niveau high), tone mapping ACES dans les shaders, halos
// des phares et des feux en sprites (car.js). Mesuré sur ce PC : la chaîne ci-dessous (cible flottante MSAA x4 + bloom) coûte
// 15 à 20 ms par image à cause de l'herbe fine, elle reste donc désactivée ; ?msaa=0|2|4 l'active pour essai.
const post = { composer: null, bloom: null, samples: -1 };
function setupPost(w, h) {
  if (tier.post < 0 || params.get('no')?.split(',').includes('post')) { if (post.composer) { post.composer.dispose(); post.composer = null; post.samples = -1; } return; }
  const pr = renderer.getPixelRatio();
  if (!post.composer || post.samples !== tier.post) {
    if (post.composer) post.composer.dispose();
    const rt = new THREE.WebGLRenderTarget(Math.round(w * pr), Math.round(h * pr), { type: THREE.HalfFloatType, samples: tier.post });
    post.composer = new EffectComposer(renderer, rt); post.samples = tier.post;
    post.composer.addPass(new RenderPass(scene, camera));
    if (!params.get('no')?.split(',').includes('bloom')) { post.bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.2, 0.55, 1.15); post.composer.addPass(post.bloom); }
    post.composer.addPass(new OutputPass());
  }
  post.composer.setPixelRatio(pr); post.composer.setSize(w, h);
}

// ---------------------------------------------------------------- HUD
let hudSpeed, hudTime, lastSpeed = -1, lastTime = '';
const RATES = [1, 4, 0];
let rateIndex = 0;
function setupHud() {
  hudSpeed = $('speed'); hudTime = $('time');
  if (reduced) { $('note').hidden = false; setTimeout(() => ($('note').hidden = true), 8000); }
  // R : répare (les modules écoutent 'reset') et redresse la voiture, ou la dégage si elle est coincée (car.recover)
  input.onReset = () => { car.recover(!ctx.state.carActive); ctx.emit('reset'); };
  input.onTime = () => { if (reduced) hour = (hour + 3) % 24; else rateIndex = (rateIndex + 1) % RATES.length; };
  setTimeout(() => $('hint').classList.add('off'), 14000);
}
const fmtTime = (h) => { const hh = Math.floor(h) % 24, mm = Math.floor((h % 1) * 60); return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0'); };

// ---------------------------------------------------------------- Boucle
let hour = reduced ? 17.4 : 9.0; const DAY = 480; // secondes réelles pour 24 h
const VIEW = params.has('view') ? params.get('view').split(',').map(Number) : null;
const tmpC = new THREE.Color(), sunDir = new THREE.Vector3(), tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3(), camPos = new THREE.Vector3(), inp = { throttle: 0, brake: 0, steer: 0, hand: false };
let camYaw = 2.2, camY = 5, simTime = 0, running = false, last = 0, raf = 0;
const stats = { frames: 0, ms: 0, worst: 0, cpu: 0 };
const gpu = { ext: null, q: [], samples: [] };

function dustRate(dt) {
  const sp = Math.abs(car.speed), s = (sp > 3 ? sp * 0.55 : 0) + car.slip * 2.4 + (inp.hand && sp > 5 ? 14 : 0);
  if (!car.grounded || s <= 0) return;
  dust.carry += Math.min(s, 70) * dt * (tier.dust / 1400) * (reduced ? 0.4 : 1) * (car.surf.type === 'road' ? 0.3 : 1); // l'asphalte soulève peu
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
  const rawMs = now - last;
  // Firefox livre parfois deux images au même horodatage (et la première peut précéder start()). Un pas nul donnait des NaN
  // dans la physique et la caméra, sans retour possible : cette image est sautée.
  if (!(rawMs > 0)) { if (rawMs < 0) last = now; return; }
  last = now;
  const dt = Math.min(0.05, rawMs / 1000);
  if (rawMs < 400) { adaptStep(rawMs, dt); stats.frames++; stats.ms += rawMs; stats.worst = Math.max(stats.worst, rawMs); }
  simTime += dt;

  // temps et soleil
  if (!reduced) hour = (hour + (24 / DAY) * RATES[rateIndex] * dt) % 24;
  const a = ((hour - 6) / 12) * Math.PI;
  sunDir.set(Math.cos(a), Math.sin(a), 0.32).normalize();
  sky.update(sunDir, reduced ? 0 : simTime);
  sky.uniforms.uTwinkle.value = reduced ? 0 : 1;

  // voiture
  input.read(inp); Object.assign(ctx.rawInp, inp); if (!ctx.state.carActive) { inp.throttle = inp.brake = inp.steer = 0; inp.hand = true; }
  ctx.inp = inp; car.night = sky.nightness; car.update(dt, inp);
  // filet : une position devenue invalide (NaN) figerait la voiture et la caméra jusqu'au rechargement
  if (!Number.isFinite(car.x + car.y + car.z + car.yaw + car.speed)) { car.reset(); camYaw = car.yaw; camY = 5; }
  if (!Number.isFinite(camYaw + camY)) { camYaw = car.yaw; camY = 5; }
  if (wasGrounded === false && car.grounded && car.landing > 0.15) for (let i = 0; i < 14; i++) dust.spawn(simTime, car.x + (Math.random() - 0.5) * 2, car.y + 0.2, car.z + (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 6, 0.8 + Math.random() * 1.2, (Math.random() - 0.5) * 6, 1.1 + Math.random(), 0.8);
  const landed = wasGrounded === false && car.grounded ? car.landing : 0;
  if (landed > 0.05) ctx.emit('landing', { strength: landed });
  wasGrounded = car.grounded;
  const impact = car.hit > 1 ? Math.min(1, car.hit / 14) : 0;
  if (impact > 0) ctx.emit('impact', { strength: impact, x: car.x, z: car.z });
  audio.update({ throttle: inp.throttle, speed: car.speed, rpm: car.rpm, gear: car.gear, slip: Math.min(1, car.slip / 6), grounded: car.grounded, road: car.surf.type === 'road', impact: Math.max(impact, landed * 0.6), night: sky.nightness }, dt);
  if (car.hit > 2.5) { for (let i = 0; i < 10; i++) dust.spawn(simTime, car.x + car.fx * 2 + (Math.random() - 0.5) * 1.5, car.y + 0.5, car.z + car.fz * 2 + (Math.random() - 0.5) * 1.5, (Math.random() - 0.5) * 4, 0.6 + Math.random(), (Math.random() - 0.5) * 4, 0.9 + Math.random() * 0.8, 0.7); }
  car.hit = 0;
  dustRate(dt); dust.flush();

  // éclairage
  const e = sunDir.y, day = sky.daylight, night = sky.nightness;
  const sunI = 3.6 * smooth(-0.03, 0.22, e), moonI = 1.5 * smooth(-0.02, -0.22, e);
  const useSun = e >= -0.02;
  sunLight.intensity = useSun ? sunI : moonI;
  if (useSun) sunLight.color.copy(sky.sunColor); else sunLight.color.setRGB(0.55, 0.68, 1.0);
  tmpV.copy(sunDir).multiplyScalar(useSun ? 1 : -1);
  const focus = ctx.state.focus || car;
  const cx = Math.round(focus.x), cz = Math.round(focus.z), cy = Math.round(focus.y);
  sunLight.target.position.set(cx, cy, cz); sunLight.position.set(cx + tmpV.x * 140, cy + tmpV.y * 140, cz + tmpV.z * 140);
  sunLight.target.updateMatrixWorld();
  hemi.color.copy(sky.zenith).lerp(sky.horizon, 0.45).multiplyScalar(1.5); { const c = hemi.color, l = 0.3 * c.r + 0.55 * c.g + 0.15 * c.b; c.lerp(tmpC.setRGB(l, l, l), 0.45 * (1 - day)); } /* lumière ambiante moins teintée au crépuscule */ hemi.groundColor.setRGB(0.12, 0.15, 0.08).multiplyScalar(lerp(0.7, 1.2, day)); hemi.intensity = lerp(0.95, 1.15, day);
  scene.environmentIntensity = lerp(2.2, 0.65, day);
  renderer.toneMappingExposure = lerp(1.85, 0.82, smooth(-0.1, 0.35, e));
  scene.fog.color.copy(sky.horizon); scene.fog.density = lerp(0.0042, 0.0031, day);
  renderer.setClearColor(scene.fog.color);
  // phares
  const hl = night > 0.05 ? 1 : 0, fx = car.fx, fz = car.fz;
  headL.forEach((l, i) => {
    const s = i === 0 ? 0.6 : -0.6;
    l.position.set(car.x + fz * s + fx * 2.1, car.model.position.y + 0.56, car.z - fx * s + fz * 2.1);
    l.target.position.set(car.x + fz * s * 1.2 + fx * 22, car.model.position.y - 0.4, car.z - fx * s * 1.2 + fz * 22);
    l.intensity = 1050 * night * hl; l.target.updateMatrixWorld();
  });
  car.model.userData.headMat.emissiveIntensity = 0.25 + 5 * night;
  { const gl = car.model.userData.glow, b = car.braking ? 0.75 : 0.22 * night; for (const s of gl.head) { s.material.opacity = 0.85 * night; s.visible = night > 0.03; } for (const s of gl.tail) { s.material.opacity = b; s.visible = b > 0.02; } }
  updateCarEnv(day);
  
  // ciel et environnement
  // refaire la carte d'environnement coûte une pointe sur un GPU de téléphone : moins souvent en moyenne et basse
  if ((envTimer += dt) > (reduced ? 4 : tierIndex ? 3 : 1.2)) { envTimer = 0; updateEnv(); }

  // caméra
  let dy = car.yaw - camYaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); camYaw += dy * (1 - Math.exp(-3 * dt));
  // téléphone debout : le champ horizontal est étroit, la caméra recule, monte et ouvre l'angle pour que la voiture ne bouche pas l'écran
  const tall = Math.max(0, 1 - camera.aspect);
  const sp = Math.abs(car.speed), dist = (7.4 + Math.min(sp, 40) * 0.05) * (1 + 0.5 * tall);
  camPos.set(car.x - Math.sin(camYaw) * dist, 0, car.z - Math.cos(camYaw) * dist);
  const wantY = Math.max(car.y + 2.8 + sp * 0.01 + 2.2 * tall, height(camPos.x, camPos.z) + 1.2);
  camY += (wantY - camY) * (1 - Math.exp(-6 * dt)); camY = Math.max(camY, height(camPos.x, camPos.z) + 1.0);
  if (!ctx.state.cameraOverride) {
    camera.position.set(camPos.x, camY, camPos.z);
    tmpV2.set(car.x + Math.sin(camYaw) * 2.5, car.y + 1.1, car.z + Math.cos(camYaw) * 2.5);
    ctx.placeCamera?.(dt, camYaw, camera.position, tmpV2); // autres vues (features/view.js) : déplacent la caméra et la visée
    camera.lookAt(tmpV2);
  }
  if (VIEW) { // vues de contrôle pour les captures : ?view=angle,distance,hauteur[,visée] (angle en degrés autour de la voiture, visée = mètres au-dessus de la voiture)
    const an = car.yaw + (VIEW[0] * Math.PI) / 180;
    camera.position.set(car.x + Math.sin(an) * VIEW[1], car.model.position.y + VIEW[2], car.z + Math.cos(an) * VIEW[1]); camera.position.y = Math.max(camera.position.y, height(camera.position.x, camera.position.z) + 0.5); camera.lookAt(car.x, car.model.position.y + 0.6 + (VIEW[3] || 0), car.z);
  }
  const fov = VIEW ? 38 : 60 + 18 * tall + (reduced ? 0 : Math.min(sp / 46, 1) * 9);
  if (Math.abs(fov - camera.fov) > 0.05) { camera.fov = fov; camera.updateProjectionMatrix(); }

  // forêt : niveaux de détail autour de la caméra, ombres autour du centre d'intérêt, feuillage effacé entre la caméra et la voiture
  treeT += dt; if (treeT > 0.2) { treeT = 0; forest.update(camera.position, focus.x, focus.z); }
  camera.updateMatrixWorld(); forest.clear(camera.position, ctx.state.cameraOverride || (car.x - camera.position.x) ** 2 + (car.z - camera.position.z) ** 2 > 900 ? null : car, dt);
  { const l = Math.hypot(sunDir.x, sunDir.z) || 1; terrain.material.userData.sand.value.set(sunDir.x / l, sunDir.z / l, (1 - smooth(0.22, 0.4, e)) * smooth(-0.1, 0.03, e), 0); } // sable réchauffé au soleil bas (voir groundMaterial)
  // herbe, particules
  const gu = grass.material.uniforms;
  gu.uCenter.value.set(focus.x * 0.5 + camera.position.x * 0.5, focus.z * 0.5 + camera.position.z * 0.5); gu.uTime.value = simTime; gu.uSway.value = reduced ? 0 : 0.35;
  gu.uCarA.value.set(car.x + car.fx * 1.5, car.z + car.fz * 1.5); gu.uCarB.value.set(car.x - car.fx * 1.5, car.z - car.fz * 1.5);
  gu.uSunDir.value.copy(tmpV); gu.uSunCol.value.copy(sunLight.color).multiplyScalar(sunLight.intensity / Math.PI); // même éclairage que le sol (Lambert)
  // ambiance du sol = hémisphère + ciel de scene.environment (le sol Lambert reçoit les deux)
  gu.uAmb.value.copy(hemi.color).multiplyScalar(hemi.intensity / Math.PI).add(tmpC.copy(sky.zenith).lerp(sky.horizon, 0.5).multiplyScalar(scene.environmentIntensity * 0.9));
  { const fs = forest.shared; fs.uSunDir.value.copy(tmpV); fs.uSunCol.value.copy(gu.uSunCol.value); fs.uAmb.value.copy(gu.uAmb.value); fs.uFog.value.copy(scene.fog.color); fs.uFogD.value = scene.fog.density;
    fs.uHeadCol.value.copy(headL[0].color).multiplyScalar(headL[0].intensity / Math.PI);
    headL.forEach((l, i) => { fs.uHeadPos.value[i].copy(l.position); fs.uHeadDir.value[i].copy(l.target.position).sub(l.position).normalize(); }); }
  const mu = mountains.userData.uniforms; mu.uHaze.value.copy(sky.horizon); mu.uLight.value.copy(sunLight.color).multiplyScalar(sunLight.intensity * 0.3).add(gu.uAmb.value); gu.uFog.value.copy(scene.fog.color); gu.uFogD.value = scene.fog.density;
  dust.uniforms.uTime.value = simTime;
  dust.uniforms.uCol.value.fromArray(car.surf.dust).multiplyScalar(lerp(0.1, 1, smooth(-0.05, 0.35, e))).lerp(sky.sunColor, 0.08 * day);
  const fu = flies.uniforms; fu.uTime.value = simTime; fu.uNight.value = night * night; fu.uCenter.value.set(car.x, car.z); fu.uMotion.value = reduced ? 0 : 1;
  flies.points.visible = night > 0.08;

  ctx.env.hour = hour; ctx.env.time = simTime; ctx.env.fogDensity = scene.fog.density;
  updateFeatures(dt, ctx);
  sky.mesh.position.copy(camera.position); // après les modules, qui peuvent déplacer la caméra

  // rendu
  renderer.info.reset();
  if (gpu.ext) gpuBegin();
  if (post.composer && tier.post >= 0) post.composer.render(); else renderer.render(scene, camera);
  if (gpu.ext) gpuEnd();

  // HUD
  const kmh = Math.round(Math.abs(car.speed) * 3.6);
  if (kmh !== lastSpeed) { lastSpeed = kmh; hudSpeed.textContent = kmh; $('bar-speed').style.transform = `scaleX(${Math.min(1, kmh / 165)})`; }
  const tt = fmtTime(hour) + (reduced ? '' : RATES[rateIndex] === 0 ? ', paused' : RATES[rateIndex] === 4 ? ', 4×' : '');
  if (tt !== lastTime) { lastTime = tt; hudTime.textContent = tt; }
  jsMs = performance.now() - c0; stats.cpu += jsMs;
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
// ready : chargement terminé. Avant, ni voiture, ni commandes, ni compteurs : un onglet caché puis montré pendant le chargement
// lançait la boucle trop tôt (une exception à chaque image, sans fin si le chargement échouait).
let ready = false;
function start() { if (!ready || running || lost) return; running = true; last = performance.now(); raf = requestAnimationFrame(frame); }
function stop() { running = false; cancelAnimationFrame(raf); }
document.addEventListener('visibilitychange', () => { if (document.hidden) { stop(); audio.suspend(); } else if (!lost) { start(); audio.resume(); } });

// ---------------------------------------------------------------- Perte du contexte WebGL (courante sur téléphone : mémoire, veille)
// Perdu : la boucle s'arrête et un message propose de recharger. Rendu par le navigateur : three.js recrée programmes,
// géométries et textures ; restent à refaire ici les images calculées sur le GPU (environnement, ombres). Perdu pendant le
// chargement : des images calculées une seule fois peuvent être vides, seul le rechargement est proposé.
let lost = false, played = false, mustReload = false;
function lostMessage(text) { $('lost-msg').textContent = text; $('lost').hidden = false; }
$('reload').addEventListener('click', () => location.reload());
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault(); lost = true; mustReload ||= !played; stop(); audio.suspend();
  lostMessage(mustReload ? 'The graphics were interrupted by your device. Reload the page to continue.' : 'The graphics were interrupted by your device. The page should resume by itself; if it does not, reload it.');
});
canvas.addEventListener('webglcontextrestored', () => {
  if (mustReload) return; // le message reste, avec son bouton
  lost = false;
  try {
    envTarget = null; envTimer = 1e9; // refaite à la prochaine image
    if (sunLight.shadow.map) { sunLight.shadow.map = null; }
    if (post.composer) { post.composer = null; post.samples = -1; }
    if (dayEnv.target) { dayEnv.target = null; loadDayEnv().catch((e) => console.warn('day sky', e)); }
    resize();
    $('lost').hidden = true;
    if (!document.hidden) { start(); audio.resume(); }
  } catch (e) { console.error(e); lost = true; lostMessage('The page could not resume. Reload it to continue.'); }
});

// ---------------------------------------------------------------- Démarrage
load().then(() => {
  resize(); if (params.has('bench')) gpuInit();
  const no = (params.get('no') || '').split(',');
  if (no.includes('grass')) grass.visible = false; if (no.includes('trees')) { forest.group.visible = false; rocks.visible = false; }
  if (no.includes('shadow')) sunLight.castShadow = false; if (no.includes('dust')) { dust.points.visible = false; }
  if (no.includes('car')) car.model.visible = false;
  if (no.includes('terrain')) terrain.visible = false; if (no.includes('sky')) sky.mesh.visible = false;
  if (params.has('hour')) hour = +params.get('hour');
  if (params.has('freeze')) rateIndex = 2;
  played = !lost; ready = true; start();
  // le ciel HDR (1 Mo, pour les reflets) passe après les modèles, qui comptent plus
  if (tierIndex < 2 && !no.includes('hdr')) features.then(loadDayEnv).catch((e) => console.warn('day sky', e));
  requestAnimationFrame(() => requestAnimationFrame(() => { $('load').classList.add('done'); setTimeout(() => ($('load').hidden = true), 700); }));
}).catch((e) => { console.error(e); $('load').hidden = true; $('fail').querySelector('p').textContent = 'The page could not load. Check your connection and reload.'; $('fail').hidden = false; });

// Accès pour les mesures et captures (lecture / réglage ; sans effet sur la page).
window.__world = {
  get car() { return car; }, ctx, get renderer() { return renderer; }, get tier() { return tierIndex; }, get res() { return resScale; }, stats, gpu,
  setHour: (h) => { hour = h; rateIndex = 2; }, setTier: (i) => { tierIndex = i; applyTier(); }, setRes: (r) => { resScale = r; applyTier(); }, setRate: (i) => { rateIndex = i; },
  info: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures, programs: renderer.info.programs.length }),
  stop, start, resetStats: () => { stats.frames = 0; stats.ms = 0; stats.worst = 0; stats.cpu = 0; gpu.samples.length = 0; },
};
