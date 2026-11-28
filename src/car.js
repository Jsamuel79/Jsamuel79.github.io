import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { height, gradient, surface, biome, R_OPEN, LAKE, JUMPS, JUMP } from './terrain.js';
import { colliders } from './collide.js';
import { FALL_V, PUSH_T, PUSH_V, PUSH_GAP, pushTime } from './features/felling-logic.js';

const G = 9.81;
// Cotes du modèle (blender/voiture.py) : empattement 2,70 m, demi-voies 0,80 / 0,815 m, roues de 0,34 m de rayon.
const WHEELBASE = 2.7, WHEEL_R = 0.34, WZ_F = 1.38, WZ_R = -1.32, WX = 0.81, WX_F = 0.8, WX_R = 0.815;

// ---------------------------------------------------------------- Modèle (assets/car/car.glb, produit par blender/voiture.py)
export const gltfLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

// Le vernis garde ses reflets même sur une vitre presque transparente : l'opacité suit la luminance du reflet.
function glassPatch(m) {
  m.onBeforeCompile = (sh) => {
    // Le soleil du ciel HDR et l'éclat direct de la lampe solaire se reflétaient dans la lunette en grosses taches blanches :
    // les deux reflets sont plafonnés en luminance (le ciel et le décor restent lisibles, le soleil devient un éclat doux).
    sh.fragmentShader = sh.fragmentShader.replace('vec3 totalSpecular = reflectedLight.directSpecular + reflectedLight.indirectSpecular;',
      'vec3 envSpec = reflectedLight.indirectSpecular; envSpec *= 0.32 / max(0.32, dot(envSpec, vec3(0.2126, 0.7152, 0.0722)));\n\tvec3 sunSpec = reflectedLight.directSpecular; sunSpec *= 0.12 / max(0.12, dot(sunSpec, vec3(0.2126, 0.7152, 0.0722)));\n\tvec3 totalSpecular = sunSpec + envSpec;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', 'diffuseColor.a = clamp(diffuseColor.a + dot(totalSpecular, vec3(0.12)), 0.0, 1.0);\n#include <opaque_fragment>');
  };
  return m;
}
function carMaterials() {
  const P = (o) => new THREE.MeshPhysicalMaterial({ vertexColors: true, ...o }), S = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, ...o });
  return {
    paint: P({ color: '#8a0a16', metalness: 0.45, roughness: 0.5, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 0.7 }),
    glass: glassPatch(S({ color: '#0a1013', metalness: 0, roughness: 0.05, transparent: true, opacity: 0.6, envMapIntensity: 1.8, vertexColors: false })),
    gap: S({ color: '#030303', roughness: 0.9 }),
    plastic: S({ color: '#141416', roughness: 0.58, metalness: 0.1 }),
    grille: S({ color: '#08080a', roughness: 0.5, metalness: 0.3 }),
    shell: S({ color: '#0d0d0f', roughness: 0.85 }),
    seat: S({ color: '#6b3a22', roughness: 0.62 }),
    mirror: S({ color: '#4a4e55', metalness: 1, roughness: 0.06, vertexColors: false }),
    chrome: S({ color: '#9a9ca2', metalness: 1, roughness: 0.18 }),
    trim: S({ color: '#0a0a0b', roughness: 0.35, metalness: 0.4 }),
    plate: S({ color: '#d6d4cc', roughness: 0.5 }),
    reflector: S({ color: '#7a0608', roughness: 0.22 }),
    head: P({ color: '#d9dde2', roughness: 0.08, metalness: 0.2, clearcoat: 1, emissive: '#fff1d0', emissiveIntensity: 0.25, vertexColors: false }),
    tail: P({ color: '#3a0306', roughness: 0.12, clearcoat: 1, emissive: '#ff1408', emissiveIntensity: 0.6, vertexColors: false }),
    tyre: S({ color: '#0c0c0d', roughness: 0.88, vertexColors: false }),
    rim: S({ color: '#b9bcc4', metalness: 1, roughness: 0.26, vertexColors: false }),
    rimdark: S({ color: '#17181a', metalness: 0.7, roughness: 0.5, vertexColors: false }),
    disc: S({ color: '#6f7074', metalness: 1, roughness: 0.38, vertexColors: false }),
    caliper: S({ color: '#b98a1c', metalness: 0.35, roughness: 0.42, vertexColors: false }),
  };
}
// Dessin 64 x 128 de l'ombre de contact. Le flou vient de l'ombre portée du canvas, pas de ctx.filter (ignoré par Safari) : la
// forme est tracée hors du cadre et seule son ombre, décalée de FAR, y tombe. shadowBlur vaut deux fois l'écart type.
export function drawContactShadow(c) {
  const FAR = 200;
  const soft = (sigma, alpha, path) => { c.shadowColor = `rgba(0,0,0,${alpha})`; c.shadowBlur = 2 * sigma; c.beginPath(); path(); c.fill(); };
  c.fillStyle = '#000'; c.shadowOffsetX = FAR;
  // roundRect manque avant Safari 16 : un rectangle suffit, le flou arrondit les coins
  soft(7, 0.78, () => (c.roundRect ? c.roundRect(15 - FAR, 16, 34, 96, 10) : c.rect(15 - FAR, 16, 34, 96)));
  for (const [x, y] of [[17, 28], [47, 28], [17, 98], [47, 98]]) soft(4, 0.5, () => c.ellipse(x - FAR, y, 5, 9, 0, 0, 7));
}
function contactShadow() {
  // ombre de contact : ancre la voiture au sol (rectangle arrondi très flou, plus dense sous les roues)
  const cv = document.createElement('canvas'); cv.width = 64; cv.height = 128;
  drawContactShadow(cv.getContext('2d'));
  const tex = new THREE.CanvasTexture(cv);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 5.8), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.8, polygonOffset: true, polygonOffsetFactor: -2 }));
  m.rotation.x = -Math.PI / 2; m.rotation.z = Math.PI; m.position.y = 0.035; m.renderOrder = 2; return m;
}

// Charge le GLB et monte la voiture : car > body (pièces nommées) + 4 x [pivot (direction) > spin (rotation) > roue] + étriers.
// userData : { wheels, parts { nom: Mesh }, mats, headMat, tailMat }
export async function loadCarModel(url) {
  const gltf = await gltfLoader.loadAsync(url);
  const mats = carMaterials(), car = new THREE.Group(), body = new THREE.Group(), parts = {}; car.name = 'car'; body.name = 'body';
  let wheelSrc, brakeSrc;
  for (const node of [...gltf.scene.children]) {
    node.traverse((o) => { if (o.isMesh) { const old = o.material; o.material = mats[old.name] || mats.plastic; old.dispose(); o.castShadow = o.material !== mats.glass; o.receiveShadow = false; } });
    if (node.name === 'wheel') wheelSrc = node; else if (node.name === 'brake') brakeSrc = node;
    else { parts[node.name] = node; body.add(node); }
  }
  for (const n of ['windshield', 'rear_window', 'window_L', 'window_R', 'quarter_window_L', 'quarter_window_R']) if (parts[n]) parts[n].traverse((o) => { o.renderOrder = 3; });
  car.add(body);
  const wheels = [];
  for (const [x, z, front] of [[WX_F, WZ_F, true], [-WX_F, WZ_F, true], [WX_R, WZ_R, false], [-WX_R, WZ_R, false]]) {
    const pivot = new THREE.Group(); pivot.position.set(x, WHEEL_R, z);
    const side = new THREE.Group(); if (x < 0) side.rotation.y = Math.PI; pivot.add(side); // la roue du GLB a sa face extérieure vers +x
    const spin = new THREE.Group(); side.add(spin); spin.add(wheelSrc.clone()); side.add(brakeSrc.clone());
    car.add(pivot); wheels.push({ pivot, spin, front, x, z, dir: x < 0 ? -1 : 1 });
  }
  car.add(contactShadow());
  // halos des optiques (sprites additifs) : remplacent un bloom plein écran, bien plus coûteux
  const cv = document.createElement('canvas'); cv.width = cv.height = 64; const c2 = cv.getContext('2d'), gr = c2.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.18, 'rgba(255,255,255,0.45)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  c2.fillStyle = gr; c2.fillRect(0, 0, 64, 64); const glowTex = new THREE.CanvasTexture(cv);
  const halo = (color, x, y, z, size) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0, fog: false })); s.position.set(x, y, z); s.scale.setScalar(size); s.renderOrder = 6; s.visible = false; body.add(s); return s; };
  const glow = { head: [halo('#fff0d0', 0.62, 0.56, 2.24, 1.5), halo('#fff0d0', -0.62, 0.56, 2.24, 1.5)], tail: [halo('#ff2a14', 0.63, 0.8, -2.29, 1.1), halo('#ff2a14', -0.63, 0.8, -2.29, 1.1)] };
  car.userData = { wheels, parts, mats, body, glow, headMat: mats.head, tailMat: mats.tail };
  return car;
}
export function disposeCarModel(car) {
  car.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); if (o.material.map) o.material.map.dispose(); } });
  for (const m of Object.values(car.userData.mats)) m.dispose();
}

// ---------------------------------------------------------------- Physique
// Corps suspendu à quatre ressorts amortis (pompage, tangage, roulis), posé sur le relief roue par roue. La charge de chaque
// roue vient de son ressort : accélérer, freiner ou virer déplace donc la masse, et l'adhérence de chaque pneu suit sa charge.
// Pneus : effort latéral selon l'angle de dérive (monte jusqu'à un pic puis glisse), effort moteur/frein, le tout borné par le
// cercle d'adhérence (mu x charge). Transmission intégrale à dominante arrière ; frein à main = roues arrière bloquées.
// Tangage et roulis sont traités en petits angles (la voiture ne se retourne pas : choix de jouabilité).
const MASS = 1400, I_YAW = 2300, I_PITCH = 1900, I_ROLL = 560, H_CG = 0.52;
const K_SPRING = 46000, C_DAMP = 4100, DROOP = 0.075, BUMP = 0.085, K_BUMP = 260000, K_ARB = 14000;
const P_MAX = 215000, F_MAX = 9800, F_BRAKE = 15500, MU = 1.05, A_PEAK = 0.15;
const WHEELS = [[WX_F, WZ_F], [-WX_F, WZ_F], [WX_R, WZ_R], [-WX_R, WZ_R]]; // +x = côté gauche
const STATIC = WHEELS.map(([, lz]) => (MASS * G * (lz > 0 ? -WZ_R : WZ_F) / (WZ_F - WZ_R) / 2) / K_SPRING); // écrasement au repos
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
// courbe d'adhérence : linéaire puis pic à s = 1, puis glisse (85 % du pic)
const tyre = (s) => { const a = Math.abs(s); return Math.sign(s) * (a < 1 ? a * (1.5 - 0.5 * a * a) : 1 - 0.15 * Math.min(1, (a - 1) / 2.5)); };
const OFFS = [1.35, 0, -1.3]; // les trois cercles de collision, le long de la voiture
const OVER = 0.2;             // m : marge au-dessus d'un obstacle pour passer par-dessus en vol
const SOFT_LANDING = 0.35;    // réception d'un tremplin pris dans le bon sens : sous le seuil de casse de damage.js (0,4)
const STUCK_T = 3, STUCK_R = 4;     // immobilisée : STUCK_T s de commande sans s’éloigner de STUCK_R m (creux de dune compris)

// Sur la butte d'un tremplin, en roulant dans le sens du saut (à 45 degrés près).
function onRamp(x, z, vx, vz) {
  const v = Math.hypot(vx, vz);
  return JUMPS.some((j) => {
    const s = (x - j.x) * j.fx + (z - j.z) * j.fz, t = Math.abs((x - j.x) * j.fz - (z - j.z) * j.fx);
    return s > -JUMP.up && s < JUMP.down && t < JUMP.side && vx * j.fx + vz * j.fz > 0.7 * v;
  });
}
// Place libre sur toute la course d'une manoeuvre : ni eau, ni pente raide, ni obstacle à moins de 2 m de l'axe.
function isFree(x, z, yaw) {
  if (Math.hypot(x, z) > R_OPEN + 20) return false;
  const fx = Math.sin(yaw), fz = Math.cos(yaw), g = { x: 0, z: 0 }, bio = {};
  for (const off of [-5, -2.5, 0, 2.5, 5]) {
    const px = x + fx * off, pz = z + fz * off;
    gradient(px, pz, g);
    if (biome(px, pz, bio).water > 0 || Math.hypot(g.x, g.z) > 0.25) return false;
    let hit = false;
    colliders.query(px, pz, (c) => { if (Math.hypot(px - c.x, pz - c.z) < c.r + 2) hit = true; });
    if (hit) return false;
  }
  return true;
}
// Le point libre le plus proche (à 3 m au moins), cap gardé si possible ; à défaut, le départ.
function freeSpot(x, z, yaw) {
  for (let d = 3; d <= 31; d += 2) for (let i = 0; i < 16; i++) {
    const a = yaw + Math.PI + (i * Math.PI) / 8, px = x + Math.sin(a) * d, pz = z + Math.cos(a) * d; // d'abord vers l'arrière
    for (const turn of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) if (isFree(px, pz, yaw + turn)) return { x: px, z: pz, yaw: yaw + turn };
  }
  return { x: 0, z: 0, yaw: 2.2 };
}

export class Car {
  constructor(model) {
    this.model = model; this.parts = model.userData.parts;
    this.grad = { x: 0, z: 0 }; this.surf = { type: 'grass', grip: 1, drag: 0.11, dust: [0.56, 0.48, 0.38], water: 0 };
    this.rpm = 0.12; this.gear = 1;
    this.onFell = null; // posé par features/felling.js : sans lui, les arbres restent solides
    this.clock = 0;     // s de physique, pour la poussée contre un arbre
    this.w = WHEELS.map(([lx, lz], i) => ({ lx, lz, front: lz > 0, g: 0, z: 0, load: 0, spin: 0, omega: 0, slip: 0, air: true, i }));
    this.reset();
  }
  // Remet la voiture au départ (ou en x, z donnés), à l'arrêt, neuve : power = 1, pull = 0.
  reset(x = 0, z = 0, yaw = 2.2) {
    this.x = x; this.z = z; this.yaw = yaw; this.vx = 0; this.vz = 0; this.yawRate = 0; this.steer = 0;
    this.by = height(x, z); this.y = this.by; this.vy = 0; this.grounded = true; this.landing = 0; this.airTime = 0;
    this.pitch = 0; this.roll = 0; this.pitchRate = 0; this.rollRate = 0; this.slip = 0; this.speed = 0; this.braking = false; this.reverse = false;
    this.hit = 0; this.sink = 0; this.vyAir = 0;
    this.soft = 0;                              // s de réception adoucie restantes (tremplin)
    this.blocked = 0; this.ax = x; this.az = z; // s de commande sans quitter les abords de (ax, az)
    this.power = 1; // 1 = neuve, 0.3 = très abîmée : borne la puissance et l'effort moteur (module de casse)
    this.pull = 0;  // -1..1 : la direction tire d'un côté (module de casse)
    // assiette posée sur la pente
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const hA = (lx, lz) => height(x + fx * lz + fz * lx, z + fz * lz - fx * lx);
    this.pitch = Math.atan2((hA(WX, WZ_F) + hA(-WX, WZ_F) - hA(WX, WZ_R) - hA(-WX, WZ_R)) / 2, WZ_F - WZ_R);
    this.roll = Math.atan2((hA(WX, WZ_F) + hA(WX, WZ_R) - hA(-WX, WZ_F) - hA(-WX, WZ_R)) / 2, 2 * WX);
    for (const w of this.w) { w.g = hA(w.lx, w.lz); w.fresh = true; w.spin = 0; }
  }
  get fx() { return Math.sin(this.yaw); }
  get fz() { return Math.cos(this.yaw); }

  // Un des trois cercles touche-t-il un obstacle ?
  touching() {
    return OFFS.some((off) => {
      const px = this.x + this.fx * off, pz = this.z + this.fz * off;
      let hit = false;
      colliders.query(px, pz, (c) => { if (Math.hypot(px - c.x, pz - c.z) < c.r + 1.15) hit = true; });
      return hit;
    });
  }

  // R : dans l'eau ou hors carte, retour au départ ; contre un obstacle ou immobilisée, point libre voisin ; sinon redressée
  // sur place. parked : voiture garée par un module (barque), jamais déplacée pour la dégager.
  recover(parked = false) {
    if (!(Math.hypot(this.x, this.z) < R_OPEN + 38) || biome(this.x, this.z, {}).water > 0.05) return this.reset();
    if (!parked && (this.blocked >= STUCK_T || this.touching())) {
      const p = freeSpot(this.x, this.z, this.yaw);
      return this.reset(p.x, p.z, p.yaw);
    }
    const { blocked, ax, az } = this;
    this.reset(this.x, this.z, this.yaw);
    Object.assign(this, { blocked, ax, az }); // pas encore jugée immobilisée : le compte continue
  }

  update(dt, inp) {
    if (!(dt > 0)) return; // pas nul : la vitesse du sol sous les roues vaudrait 0 / 0
    surface(this.x, this.z, this.surf); gradient(this.x, this.z, this.grad);
    const n = Math.max(1, Math.ceil(dt * 200)), h = dt / n;
    for (let i = 0; i < n; i++) this.step(h, inp);
    if (Math.hypot(this.x - this.ax, this.z - this.az) > STUCK_R) { this.ax = this.x; this.az = this.z; this.blocked = 0; }
    else if (!inp.hand && (inp.throttle > 0.3 || inp.brake > 0.3)) this.blocked += dt;
    this.applyVisual(dt, inp);
  }

  step(dt, inp) {
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), rx = fz, rz = -fx; // avant, gauche
    const vl = this.vx * fx + this.vz * fz, vlat = this.vx * rx + this.vz * rz, sp = Math.abs(vl), surf = this.surf;
    // --- commandes
    const steerMax = 0.56 / (1 + sp / 11) + 0.035;
    const target = clamp(inp.steer * steerMax + this.pull * 0.05 * Math.min(1, sp / 6), -0.6, 0.6);
    this.steer += clamp(target - this.steer, -2.6 * dt, 2.6 * dt);
    let drive = 0, brake = 0; this.braking = false; this.reverse = false;
    const pw = clamp(this.power, 0.15, 1);
    if (inp.throttle > 0.01) { if (vl < -1) { brake = inp.throttle; this.braking = true; } else drive = inp.throttle * Math.min(F_MAX * (0.55 + 0.45 * pw), (P_MAX * pw) / Math.max(sp, 4)); }
    if (inp.brake > 0.01) {
      if (vl > 0.8) { brake = Math.max(brake, inp.brake); this.braking = true; }
      else { drive = -inp.brake * F_MAX * 0.5 * pw * Math.max(0, 1 - Math.max(-vl, 0) / 12); this.reverse = true; }
    }
    const parked = drive === 0 && brake === 0 && sp < 0.5;
    const mu = MU * surf.grip, sinSt = Math.sin(this.steer), cosSt = Math.cos(this.steer);
    // --- roues : ressort, charge, pneu
    let Fx = 0, Fz = 0, Fy = 0, Tyaw = 0, Mpitch = 0, Mroll = 0, loaded = 0, slipSum = 0, FL = 0, FS = 0;
    const comp = [0, 0, 0, 0];
    for (const w of this.w) {
      const px = this.x + fx * w.lz + rx * w.lx, pz = this.z + fz * w.lz + rz * w.lx;
      const g = height(px, pz) - this.sink, gdot = w.fresh ? 0 : (g - w.g) / dt; w.g = g; w.fresh = false;
      const zb = this.by + w.lz * this.pitch + w.lx * this.roll - g;           // hauteur de caisse à cette roue (0 = repos sur sol plat)
      const zdot = this.vy + w.lz * this.pitchRate + w.lx * this.rollRate - gdot;
      const c = STATIC[w.i] - zb; comp[w.i] = c; w.z = zb;
      let N = c > 0 ? K_SPRING * c - C_DAMP * clamp(zdot, -3, 3) : 0;
      if (zb < -BUMP) N += K_BUMP * (-BUMP - zb) - C_DAMP * 2 * Math.min(0, zdot); // butée
      w.load = N = Math.max(0, N); w.air = N <= 0;
    }
    // barres antiroulis : report de charge entre les deux roues d'un essieu
    for (const a of [0, 2]) { const d = K_ARB * (comp[a] - comp[a + 1]); for (const [k, sg] of [[a, 1], [a + 1, -1]]) if (!this.w[k].air) this.w[k].load = Math.max(0, this.w[k].load + sg * d); }
    for (const w of this.w) {
      const N = w.load;
      Fy += N; Mpitch += N * w.lz; Mroll += N * w.lx;
      // vitesse du point de contact, dans le repère de la roue
      const ox = fx * w.lz + rx * w.lx, oz = fz * w.lz + rz * w.lx;      // bras de levier monde
      const pvx = this.vx + this.yawRate * oz, pvz = this.vz - this.yawRate * ox; // v + omega x r (lacet positif = vers la gauche)
      let hx = fx, hz = fz; if (w.front) { hx = fx * cosSt + rx * sinSt; hz = fz * cosSt + rz * sinSt; }
      const sx = hz, sz = -hx;                                              // gauche de la roue
      const vLong = pvx * hx + pvz * hz, vSide = pvx * sx + pvz * sz;
      if (N <= 0) { w.omega += (vLong / WHEEL_R - w.omega) * Math.min(1, dt * 1.5); w.slip = 0; w.spin += w.omega * dt; continue; }
      loaded++;
      const cap = mu * N;
      let fl, fs;
      const locked = (inp.hand && !w.front) || (brake > 0.98 && sp < 0.4);
      if (locked && Math.hypot(vLong, vSide) > 0.4) { // roue bloquée : le pneu frotte, la force s'oppose au glissement
        const v = Math.hypot(vLong, vSide), k = Math.min(1, v / 1.2) * 0.88; fl = (-vLong / v) * cap * k; fs = (-vSide / v) * cap * k; w.omega = 0; w.slip = 1;
      } else {
        fs = -cap * tyre(Math.atan2(vSide, Math.abs(vLong) + 1.6) / A_PEAK);
        fl = drive * (w.front ? 0.2 : 0.3);
        if (brake > 0) fl -= Math.sign(vLong) * Math.min(1, Math.abs(vLong) / 0.6) * brake * F_BRAKE * (w.front ? 0.31 : 0.19);
        if (locked || parked) fl = -clamp(vLong * 4000, -cap, cap);        // à l'arrêt : le pneu tient la voiture dans la pente
        fl -= vLong * surf.drag * MASS * 0.25 * (1 + (surf.type === 'sand' || surf.type === 'mud' ? 1.6 * Math.exp(-sp / 5) : 0)); // roulement (sable, boue : enlisement à basse vitesse)
        const over = Math.hypot(fl, fs) / cap;
        let spinX = 0;
        if (over > 1) { if (Math.abs(fl) > cap) spinX = Math.abs(fl) / cap - 1; fl /= over; fs /= over; }
        w.slip = clamp(over - 1 + Math.abs(vSide) / 9, 0, 1);
        const wTarget = vLong / WHEEL_R + Math.sign(drive) * Math.min(spinX, 1.5) * 14 * (brake > 0 ? 0 : 1);
        w.omega += (wTarget - w.omega) * Math.min(1, dt * 10);
      }
      w.spin += w.omega * dt; slipSum += w.slip;
      const wx = hx * fl + sx * fs, wz = hz * fl + sz * fs;
      Fx += wx; Fz += wz; Tyaw += oz * wx - ox * wz; FL += wx * fx + wz * fz; FS += wx * rx + wz * rz;
    }
    // --- forces de caisse
    const air = 0.42 * Math.hypot(this.vx, this.vz);
    Fx -= air * this.vx; Fz -= air * this.vz;
    Fx -= Fy * this.grad.x; Fz -= Fy * this.grad.z;                        // la réaction du sol est inclinée par la pente
    if (surf.water > 0.02) {                                               // eau : forte résistance ; au-delà de 0,4 m la voiture est repoussée vers la rive
      const kd = MASS * (0.5 + 2.2 * Math.min(surf.water, 1)); Fx -= kd * this.vx; Fz -= kd * this.vz;
      if (surf.water > 0.4) { const dx = this.x - LAKE.x, dz = this.z - LAKE.z, d = Math.hypot(dx, dz) || 1, k = MASS * Math.min(14, (surf.water - 0.4) * 30); Fx += (dx / d) * k; Fz += (dz / d) * k; }
    }
    this.vx += (Fx / MASS) * dt; this.vz += (Fz / MASS) * dt;
    this.vy += (Fy / MASS - G) * dt;
    Tyaw -= this.yawRate * (loaded ? 900 : 60);
    this.yawRate += (Tyaw / I_YAW) * dt;
    this.pitchRate += ((Mpitch + FL * H_CG) / I_PITCH - this.pitchRate * (loaded ? 0.6 : 0.3)) * dt;
    this.rollRate += ((Mroll + FS * H_CG) / I_ROLL - this.rollRate * (loaded ? 0.8 : 0.3)) * dt;
    if (!loaded) { this.pitchRate -= this.pitch * 1.2 * dt; this.rollRate -= this.roll * 2.5 * dt; } // en l'air : retour lent à plat
    // à l'arrêt sans commande : frottement statique, la voiture tient dans la pente tant que les pneus le peuvent
    if (parked && loaded >= 3 && Math.hypot(this.vx, this.vz) < 0.6 && Math.hypot(this.grad.x, this.grad.z) < mu * 0.8) { const k = Math.exp(-40 * dt); this.vx *= k; this.vz *= k; this.yawRate *= k; if (Math.hypot(this.vx, this.vz) < 0.05) this.vx = this.vz = 0; }
    this.yaw += this.yawRate * dt;
    this.x += this.vx * dt; this.z += this.vz * dt; this.by += this.vy * dt;
    this.pitch = clamp(this.pitch + this.pitchRate * dt, -0.75, 0.75); this.roll = clamp(this.roll + this.rollRate * dt, -0.6, 0.6);
    // sol sous la caisse : filet de sécurité si une butée est dépassée (atterrissage violent)
    const floor = height(this.x, this.z) - this.sink - 0.14;
    if (this.by < floor) { this.by = floor; if (this.vy < 0) this.vy *= -0.15; }
    // --- collisions : trois cercles (avant, centre, arrière) contre troncs et rochers
    this.clock += dt;
    const pushing = !inp.hand && (inp.throttle > 0.3 || inp.brake > 0.3) && Math.hypot(this.vx, this.vz) < PUSH_V;
    for (const off of OFFS) {
      const px = this.x + fx * off, pz = this.z + fz * off;
      colliders.query(px, pz, (c) => {
        const dx = px - c.x, dz = pz - c.z, d = Math.hypot(dx, dz), min = c.r + 0.95;
        if (d < min + PUSH_GAP && d > 1e-4) {
          // en vol, un obstacle nettement sous la voiture ne l'arrête pas
          if (!this.grounded && this.by + off * this.pitch > height(c.x, c.z) + c.h + OVER) return;
          if (c.tree && this.onFell && this.fell(c, dx / d, dz / d, off, d < min, pushing, dt)) return;
          if (d >= min) return;
          const nx = dx / d, nz = dz / d; this.x += nx * (min - d); this.z += nz * (min - d);
          const vn = this.vx * nx + this.vz * nz;
          if (vn < 0) {
            this.vx -= 1.25 * vn * nx; this.vz -= 1.25 * vn * nz; this.vx *= 0.92; this.vz *= 0.92; this.hit = Math.max(this.hit || 0, -vn);
            this.yawRate += clamp(off * (nx * rx + nz * rz) * -vn * 0.35, -1.8, 1.8); // le choc fait pivoter la voiture
            this.pitchRate -= Math.min(0.6, -vn * 0.03) * Math.sign(off || 1);
          }
        }
      });
    }
    // frontière : au-delà de la zone libre, une poussée douce vers le centre
    const r = Math.hypot(this.x, this.z), lim = R_OPEN + 40;
    if (r > lim) { const k = (r - lim) * 3 * dt, nx = this.x / r, nz = this.z / r; this.vx -= nx * k * 8; this.vz -= nz * k * 8; }
    // --- état lu par le reste du jeu
    this.speed = this.vx * fx + this.vz * fz; this.slip = Math.max(Math.abs(this.vx * rx + this.vz * rz) * 0.8, slipSum * 1.5);
    const was = this.grounded; this.grounded = loaded >= 2;
    if (!this.grounded) this.airTime += dt;
    else { // un petit décollement remet la réception à zéro (sinon l'ancienne était rejouée)
      if (!was) this.landing = this.airTime > 0.12 ? clamp((-this.vyAir - 1.5) / 8, 0, this.soft > 0 ? SOFT_LANDING : 1) : 0;
      this.airTime = 0;
      this.soft = onRamp(this.x, this.z, this.vx, this.vz) ? 0.8 : Math.max(0, this.soft - dt); // le compte ne court qu'au sol
    }
    if (!this.grounded) this.vyAir = this.vy;
    this.y = this.grounded ? height(this.x, this.z) : this.by;
  }

  // Un arbre cède sous un choc assez fort (la voiture est freinée et marquée, mais passe) ou sous une poussée prolongée.
  // (nx, nz) : du tronc vers le cercle de la voiture ; touch : contact réel, et non simple voisinage.
  fell(c, nx, nz, off, touch, pushing, dt) {
    const vn = this.vx * nx + this.vz * nz, hit = touch && -vn >= FALL_V;
    if (!hit && !(pushing && pushTime(c.tree, this.clock, dt) >= PUSH_T)) return false;
    colliders.remove(c);
    let dx = -nx, dz = -nz, speed = 0;
    if (hit) {
      const v = Math.hypot(this.vx, this.vz); dx += this.vx / v; dz += this.vz / v; speed = -vn;
      this.vx -= 0.4 * vn * nx; this.vz -= 0.4 * vn * nz; this.vx *= 0.9; this.vz *= 0.9; this.hit = Math.max(this.hit || 0, speed);
      this.yawRate += clamp(off * (nx * Math.cos(this.yaw) - nz * Math.sin(this.yaw)) * speed * 0.17, -0.9, 0.9);
      this.pitchRate -= Math.min(0.6, speed * 0.03) * Math.sign(off || 1);
    }
    this.onFell(c, dx, dz, speed);
    return true;
  }

  // Pose le modèle : caisse selon pompage / tangage / roulis, chaque roue sur son sol dans la limite de son débattement.
  applyVisual(dt, inp) {
    const m = this.model, soft = this.surf.type === 'sand' ? 0.07 : this.surf.type === 'mud' ? 0.05 : 0;
    this.sink += (soft * Math.exp(-Math.abs(this.speed) / 7) - this.sink) * Math.min(1, dt * 2.5); // les roues s'enfoncent à basse vitesse
    this.gearbox(dt, inp);
    m.position.set(this.x, this.by, this.z);
    m.rotation.order = 'YXZ'; m.rotation.set(-this.pitch, this.yaw, this.roll);
    const vw = m.userData.wheels;
    for (const w of this.w) {
      const v = vw[w.i];
      v.spin.rotation.x = w.spin * v.dir;
      if (w.front) v.pivot.rotation.y = this.steer;
      v.pivot.position.y = WHEEL_R - clamp(w.z, -BUMP - 0.01, DROOP);
    }
    const { tailMat } = m.userData; tailMat.emissiveIntensity = this.braking ? 4.5 : 0.6 + 0.9 * (this.night || 0);
  }

  // Boîte automatique à six rapports : donne le régime (0..1) et le rapport (-1 en marche arrière) au son.
  gearbox(dt, inp) {
    const v = Math.abs(this.speed), TOP = [0, 11, 18, 26, 34, 41, 48];
    if (this.reverse || this.speed < -0.5) { this.gear = -1; this.rpm += (Math.min(1, 0.12 + v / 11) - this.rpm) * Math.min(1, dt * 10); return; }
    if (this.gear < 1) this.gear = 1;
    let r = v / TOP[this.gear];
    if (r > 0.9 && this.gear < 6) this.gear++; else if (this.gear > 1 && v / TOP[this.gear - 1] < 0.52) this.gear--;
    r = v / TOP[this.gear];
    const launch = this.gear === 1 ? inp.throttle * 0.3 * Math.max(0, 1 - v / 6) : 0;
    this.rpm += (Math.min(1, Math.max(0.12, 0.12 + 0.88 * r + launch)) - this.rpm) * Math.min(1, dt * 12);
  }
}
export const CAR_DIMS = { WHEELBASE, WHEEL_R, WZ_F, WZ_R, WX };
