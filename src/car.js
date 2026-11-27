import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { height, gradient, surface, R_OPEN } from './terrain.js';
import { colliders } from './collide.js';

const G = 9.81;
// Cotes du modèle (blender/voiture.py) : empattement 2,70 m, demi-voies 0,80 / 0,815 m, roues de 0,34 m de rayon.
const WHEELBASE = 2.7, WHEEL_R = 0.34, WZ_F = 1.38, WZ_R = -1.32, WX = 0.81, WX_F = 0.8, WX_R = 0.815;

// ---------------------------------------------------------------- Modèle (assets/car/car.glb, produit par blender/voiture.py)
export const gltfLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

// Le vernis garde ses reflets même sur une vitre presque transparente : l'opacité suit la luminance du reflet.
function glassPatch(m) {
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', 'diffuseColor.a = clamp(diffuseColor.a + dot(totalSpecular, vec3(0.12)), 0.0, 1.0);\n#include <opaque_fragment>');
  };
  return m;
}
function carMaterials() {
  const P = (o) => new THREE.MeshPhysicalMaterial({ vertexColors: true, ...o }), S = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, ...o });
  return {
    paint: P({ color: '#8a0a16', metalness: 0.45, roughness: 0.5, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 0.7 }),
    glass: glassPatch(S({ color: '#0a1013', metalness: 0, roughness: 0.03, transparent: true, opacity: 0.6, envMapIntensity: 0.9, vertexColors: false })),
    gap: S({ color: '#030303', roughness: 0.9 }),
    plastic: S({ color: '#141416', roughness: 0.58, metalness: 0.1 }),
    grille: S({ color: '#08080a', roughness: 0.5, metalness: 0.3 }),
    shell: S({ color: '#0d0d0f', roughness: 0.85 }),
    seat: S({ color: '#6b3a22', roughness: 0.62 }),
    mirror: S({ color: '#e8eaee', metalness: 1, roughness: 0.03, vertexColors: false }),
    chrome: S({ color: '#9a9ca2', metalness: 1, roughness: 0.18 }),
    trim: S({ color: '#0a0a0b', roughness: 0.35, metalness: 0.4 }),
    head: P({ color: '#d9dde2', roughness: 0.08, metalness: 0.2, clearcoat: 1, emissive: '#fff1d0', emissiveIntensity: 0.25, vertexColors: false }),
    tail: P({ color: '#3a0306', roughness: 0.12, clearcoat: 1, emissive: '#ff1408', emissiveIntensity: 0.6, vertexColors: false }),
    tyre: S({ color: '#0c0c0d', roughness: 0.88, vertexColors: false }),
    rim: S({ color: '#b9bcc4', metalness: 1, roughness: 0.26, vertexColors: false }),
    rimdark: S({ color: '#17181a', metalness: 0.7, roughness: 0.5, vertexColors: false }),
    disc: S({ color: '#6f7074', metalness: 1, roughness: 0.38, vertexColors: false }),
    caliper: S({ color: '#b98a1c', metalness: 0.35, roughness: 0.42, vertexColors: false }),
  };
}
function contactShadow() {
  // ombre de contact : ancre la voiture au sol (rectangle arrondi très flou, plus dense sous les roues)
  const cv = document.createElement('canvas'); cv.width = 64; cv.height = 128; const c = cv.getContext('2d');
  c.filter = 'blur(7px)'; c.fillStyle = 'rgba(0,0,0,0.78)'; c.beginPath(); c.roundRect(15, 16, 34, 96, 10); c.fill();
  c.filter = 'blur(4px)'; c.fillStyle = 'rgba(0,0,0,0.5)'; for (const [x, y] of [[17, 28], [47, 28], [17, 98], [47, 98]]) { c.beginPath(); c.ellipse(x, y, 5, 9, 0, 0, 7); c.fill(); }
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
  car.userData = { wheels, parts, mats, body, headMat: mats.head, tailMat: mats.tail };
  return car;
}
export function disposeCarModel(car) {
  car.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); if (o.material.map) o.material.map.dispose(); } });
  for (const m of Object.values(car.userData.mats)) m.dispose();
}

// ---------------------------------------------------------------- Physique arcade
// Le véhicule garde sa vitesse monde quand il tourne : c'est ce qui donne la dérive (le grip rattrape ensuite la vitesse latérale).
export class Car {
  constructor(model) {
    this.model = model; this.parts = model.userData.parts;
    this.grad = { x: 0, z: 0 }; this.surf = { type: 'grass', grip: 1, drag: 0.11, dust: [0.56, 0.48, 0.38], water: 0 };
    this.rpm = 0.12; this.gear = 1;
    this.reset();
  }
  reset() {
    this.x = 0; this.z = 0; this.yaw = 2.2; this.vx = 0; this.vz = 0; this.yawRate = 0; this.steer = 0;
    this.y = height(0, 0); this.vy = 0; this.grounded = true; this.landing = 0;
    this.pitch = 0; this.roll = 0; this.bounce = 0; this.bounceV = 0; this.slip = 0; this.speed = 0; this.braking = false; this.reverse = false;
    this.spin = 0; this.hit = 0;
  }
  get fx() { return Math.sin(this.yaw); }
  get fz() { return Math.cos(this.yaw); }

  update(dt, inp) {
    const n = Math.max(1, Math.ceil(dt / (1 / 90))); const h = dt / n;
    for (let i = 0; i < n; i++) this.step(h, inp);
    this.applyVisual(dt, inp);
  }

  step(dt, inp) {
    let fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), rx = fz, rz = -fx;
    let vl = this.vx * fx + this.vz * fz, vlat = this.vx * rx + this.vz * rz;
    const ground = this.grounded;
    // moteur, frein, marche arrière
    let a = 0; this.braking = false; this.reverse = false;
    if (ground) {
      if (inp.throttle > 0.01) a += inp.throttle * 15.5 * Math.max(0, 1 - Math.max(vl, 0) / 46) * (vl < -0.5 ? 3 : 1);
      if (inp.brake > 0.01) {
        if (vl > 0.8) { a -= inp.brake * 27; this.braking = true; }
        else { a -= inp.brake * 7.5 * Math.max(0, 1 - Math.max(-vl, 0) / 11); this.reverse = true; }
      }
      surface(this.x, this.z, this.surf);
      a -= vl * this.surf.drag + Math.sign(vl) * Math.min(0.9, Math.abs(vl) * 2);
      if (inp.throttle < 0.01 && inp.brake < 0.01 && Math.abs(vl) < 0.6) vl *= Math.exp(-4 * dt);
      gradient(this.x, this.z, this.grad);
      a -= G * 0.9 * (this.grad.x * fx + this.grad.z * fz);
      vlat -= G * 0.9 * (this.grad.x * rx + this.grad.z * rz) * dt;
    }
    vl += a * dt;
    // direction : angle de braquage lissé, réduit avec la vitesse
    const sp = Math.abs(vl);
    const target = inp.steer * 0.58 / (1 + sp / 13);
    this.steer += (target - this.steer) * (1 - Math.exp(-9 * dt));
    let yr = ground ? (vl / WHEELBASE) * Math.tan(this.steer) : this.yawRate * 0.98;
    if (ground && inp.hand && sp > 6) yr *= 1.45;
    yr = Math.max(-2.3, Math.min(2.3, yr));
    this.yawRate += (yr - this.yawRate) * (1 - Math.exp(-14 * dt));
    // la vitesse monde est conservée pendant la rotation
    let wx = fx * vl + rx * vlat, wz = fz * vl + rz * vlat;
    this.yaw += this.yawRate * dt;
    fx = Math.sin(this.yaw); fz = Math.cos(this.yaw); rx = fz; rz = -fx;
    vl = wx * fx + wz * fz; vlat = wx * rx + wz * rz;
    const grip = ground ? (inp.hand ? 1.3 : 7.2 * this.surf.grip) : 0.15;
    this.slip = Math.abs(vlat);
    vlat *= Math.exp(-grip * dt);
    this.vx = fx * vl + rx * vlat; this.vz = fz * vl + rz * vlat;
    this.x += this.vx * dt; this.z += this.vz * dt;
    // collisions : trois cercles (avant, centre, arrière) contre troncs et rochers
    for (const off of [1.35, 0, -1.3]) {
      const px = this.x + fx * off, pz = this.z + fz * off;
      colliders.query(px, pz, (c) => {
        const dx = px - c.x, dz = pz - c.z, d = Math.hypot(dx, dz), min = c.r + 1.0;
        if (d < min && d > 1e-4) {
          const nx = dx / d, nz = dz / d; this.x += nx * (min - d); this.z += nz * (min - d);
          const vn = this.vx * nx + this.vz * nz;
          if (vn < 0) { this.vx -= 1.3 * vn * nx; this.vz -= 1.3 * vn * nz; this.vx *= 0.9; this.vz *= 0.9; this.hit = Math.max(this.hit || 0, -vn); }
        }
      });
    }
    // frontière : au-delà de la zone libre, une poussée douce vers le centre
    const r = Math.hypot(this.x, this.z), lim = R_OPEN + 40;
    if (r > lim) { const k = (r - lim) * 3 * dt, nx = this.x / r, nz = this.z / r; this.vx -= nx * k * 8; this.vz -= nz * k * 8; this.x -= nx * (r - lim) * 0.5 * dt * 10; this.z -= nz * (r - lim) * 0.5 * dt * 10; }
    this.speed = vl;
    // vertical : suit le sol, décolle sur une crête, retombe
    const g = height(this.x, this.z);
    if (this.grounded) {
      const yFree = this.y + this.vy * dt - 0.5 * G * dt * dt;
      if (yFree > g + 0.06) { this.grounded = false; this.vy -= G * dt; this.y = yFree; }
      else { this.vy = (g - this.y) / dt; this.y = g; }
    } else {
      this.vy -= G * dt; this.y += this.vy * dt;
      if (this.y <= g) { this.landing = Math.min(1, Math.max(0, -this.vy - 2) / 9); this.y = g; this.vy = 0; this.grounded = true; this.bounceV -= this.landing * 3; }
    }
  }

  // Assiette (tangage / roulis) et roues à partir de la hauteur du sol sous chaque roue.
  applyVisual(dt, inp) {
    const m = this.model, fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), rx = fz, rz = -fx; // rx,rz = côté +x local
    const hAt = (lx, lz) => height(this.x + fx * lz + rx * lx, this.z + fz * lz + rz * lx);
    this.gearbox(dt, inp);
    const hF = (hAt(WX, WZ_F) + hAt(-WX, WZ_F)) / 2, hR = (hAt(WX, WZ_R) + hAt(-WX, WZ_R)) / 2;
    const hL = (hAt(WX, WZ_F) + hAt(WX, WZ_R)) / 2, hRt = (hAt(-WX, WZ_F) + hAt(-WX, WZ_R)) / 2;
    let pT = -Math.atan2(hF - hR, WZ_F - WZ_R), rT = Math.atan2(hL - hRt, 2 * WX);
    // tangage dû à l'accélération / au freinage, roulis dû au braquage
    pT += (inp.throttle > 0.1 ? 0.012 : 0) - (this.braking ? 0.035 : 0);
    rT += this.steer * Math.min(1, Math.abs(this.speed) / 25) * 0.07;
    if (!this.grounded) { pT = -Math.atan2(this.vy, Math.max(8, Math.abs(this.speed))) * 0.6; rT = 0; }
    const k = 1 - Math.exp(-(this.grounded ? 12 : 2.5) * dt);
    this.pitch += (pT - this.pitch) * k; this.roll += (rT - this.roll) * k;
    // rebond de suspension (ressort amorti)
    this.bounceV += (-90 * this.bounce - 11 * this.bounceV) * dt; this.bounce += this.bounceV * dt;
    const ymean = (hF + hR) / 2;
    m.position.set(this.x, (this.grounded ? ymean : this.y) + this.bounce * 0.5, this.z);
    m.rotation.order = 'YXZ'; m.rotation.set(this.pitch, this.yaw, this.roll);
    this.spin += (this.speed / WHEEL_R) * dt;
    for (const w of m.userData.wheels) {
      w.spin.rotation.x = this.spin * w.dir;
      if (w.front) w.pivot.rotation.y = this.steer;
      const wy = hAt(w.x, w.z) - m.position.y; // hauteur du sol sous la roue, dans le repère de la voiture
      w.pivot.position.y = this.grounded ? Math.max(0.27, Math.min(0.41, WHEEL_R + wy * 0.6)) : 0.27;
    }
    // feux de frein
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
