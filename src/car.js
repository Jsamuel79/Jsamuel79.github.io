import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { height, gradient, R_OPEN } from './terrain.js';
import { colliders } from './collide.js';

const G = 9.81;
const WHEELBASE = 2.6, TRACK = 2.0, WHEEL_R = 0.39, WZ_F = 1.35, WZ_R = -1.25, WX = 1.0;

// ---------------------------------------------------------------- Modèle (modélisé à la main, sans asset externe)
function profile(pts) {
  const s = new THREE.Shape(); pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y))); s.closePath(); return s;
}
function extrudeSide(shape, width, bevel) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: width - 2 * bevel, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 4, curveSegments: 8 });
  g.translate(0, 0, -(width - 2 * bevel) / 2);
  g.rotateY(-Math.PI / 2); // x (longueur du profil) -> +z (avant de la voiture)
  g.computeVertexNormals();
  return g;
}

export function buildCarModel() {
  const car = new THREE.Group(); car.name = 'car';
  const paint = new THREE.MeshPhysicalMaterial({ color: '#5a0a16', metalness: 0.35, roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.06 });
  const glass = new THREE.MeshPhysicalMaterial({ color: '#0b0f14', metalness: 0.2, roughness: 0.04, clearcoat: 1, clearcoatRoughness: 0.02 });
  const dark = new THREE.MeshStandardMaterial({ color: '#15161a', roughness: 0.6, metalness: 0.3 });
  const tyre = new THREE.MeshStandardMaterial({ color: '#0e0e10', roughness: 0.85 });
  const rim = new THREE.MeshStandardMaterial({ color: '#7d8087', roughness: 0.38, metalness: 0.9 });
  const headMat = new THREE.MeshStandardMaterial({ color: '#f5f3e8', emissive: '#fff2c8', emissiveIntensity: 0.2 });
  const tailMat = new THREE.MeshStandardMaterial({ color: '#3a0508', emissive: '#ff1a1a', emissiveIntensity: 0.5 });

  // carrosserie : profil vu de côté, extrudé sur la largeur
  const body = extrudeSide(profile([[-2.15, 0.3], [-2.2, 0.62], [-1.95, 0.82], [-1.15, 0.86], [1.0, 0.86], [1.95, 0.7], [2.22, 0.52], [2.18, 0.3]]), 1.84, 0.1);
  const bodyMesh = new THREE.Mesh(body, paint); bodyMesh.castShadow = true; car.add(bodyMesh);
  // habitacle vitré
  const cabin = extrudeSide(profile([[-1.2, 0.8], [-0.7, 1.28], [0.45, 1.3], [1.0, 0.82]]), 1.58, 0.08);
  const cabinMesh = new THREE.Mesh(cabin, glass); cabinMesh.castShadow = true; car.add(cabinMesh);
  // toit peint
  const roof = new RoundedBoxGeometry(1.4, 0.05, 1.05, 2, 0.02); roof.translate(0, 1.355, -0.12);
  const roofMesh = new THREE.Mesh(roof, paint); car.add(roofMesh);
  // bas de caisse, pare-chocs, aileron
  const skirt = new RoundedBoxGeometry(1.9, 0.12, 4.3, 2, 0.04); skirt.translate(0, 0.27, 0);
  car.add(new THREE.Mesh(skirt, dark));
  const spoiler = new RoundedBoxGeometry(1.6, 0.05, 0.36, 2, 0.02); spoiler.translate(0, 1.04, -2.12);
  const sm = new THREE.Mesh(spoiler, paint); sm.castShadow = true; car.add(sm);
  [-0.6, 0.6].forEach((x) => { const st = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.22, 0.12), dark); st.position.set(x, 0.93, -2.1); car.add(st); });
  // feux
  const head = new RoundedBoxGeometry(0.5, 0.11, 0.1, 2, 0.03);
  [-0.62, 0.62].forEach((x) => { const h = new THREE.Mesh(head, headMat); h.position.set(x, 0.62, 2.2); h.rotation.x = -0.2; car.add(h); });
  const tail = new RoundedBoxGeometry(1.55, 0.09, 0.08, 2, 0.03);
  const t = new THREE.Mesh(tail, tailMat); t.position.set(0, 0.7, -2.22); t.rotation.x = 0.25; car.add(t);

  // roues : pivot (direction) > rotation (roulis) ; les jantes tournent avec le pneu
  const wheels = [];
  const tyreGeo = new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, 0.34, 28); tyreGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(WHEEL_R * 0.52, WHEEL_R * 0.52, 0.352, 20); rimGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.BoxGeometry(0.32, 0.06, 0.5); // branches de jante
  [[WX, WZ_F, true], [-WX, WZ_F, true], [WX, WZ_R, false], [-WX, WZ_R, false]].forEach(([x, z, front]) => {
    const pivot = new THREE.Group(); pivot.position.set(x, WHEEL_R, z);
    const spin = new THREE.Group(); pivot.add(spin);
    const tm = new THREE.Mesh(tyreGeo, tyre); tm.castShadow = true; spin.add(tm);
    spin.add(new THREE.Mesh(rimGeo, rim));
    for (let i = 0; i < 3; i++) { const sp = new THREE.Mesh(hubGeo, dark); sp.rotation.x = (i * Math.PI) / 3; sp.position.x = x > 0 ? 0.01 : -0.01; spin.add(sp); }
    car.add(pivot); wheels.push({ pivot, spin, front, x, z });
  });
  // ombre de contact : ancre la voiture au sol (douce, sous la caisse)
  const cv = document.createElement('canvas'); cv.width = cv.height = 64; const cx = cv.getContext('2d');
  const gr = cx.createRadialGradient(32, 32, 4, 32, 32, 32); gr.addColorStop(0, 'rgba(0,0,0,0.85)'); gr.addColorStop(0.6, 'rgba(0,0,0,0.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  cx.fillStyle = gr; cx.fillRect(0, 0, 64, 64);
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 5.6), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, depthWrite: false, opacity: 0.55, polygonOffset: true, polygonOffsetFactor: -2 }));
  blob.rotation.x = -Math.PI / 2; blob.position.y = 0.04; blob.renderOrder = 2; car.add(blob);
  car.userData = { wheels, headMat, tailMat };
  return car;
}

// ---------------------------------------------------------------- Physique arcade
// Le véhicule garde sa vitesse monde quand il tourne : c'est ce qui donne la dérive (le grip rattrape ensuite la vitesse latérale).
export class Car {
  constructor() {
    this.model = buildCarModel();
    this.grad = { x: 0, z: 0 };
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
      a -= vl * 0.11 + Math.sign(vl) * Math.min(0.9, Math.abs(vl) * 2);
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
    const grip = ground ? (inp.hand ? 1.3 : 7.2) : 0.15;
    this.slip = Math.abs(vlat);
    vlat *= Math.exp(-grip * dt);
    this.vx = fx * vl + rx * vlat; this.vz = fz * vl + rz * vlat;
    this.x += this.vx * dt; this.z += this.vz * dt;
    // collisions : trois cercles (avant, centre, arrière) contre troncs et rochers
    for (const off of [1.4, 0, -1.4]) {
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
      w.spin.rotation.x = this.spin;
      if (w.front) w.pivot.rotation.y = this.steer;
      const wy = hAt(w.x, w.z) - m.position.y; // hauteur du sol sous la roue, dans le repère de la voiture
      w.pivot.position.y = this.grounded ? Math.max(0.14, Math.min(0.56, WHEEL_R + wy * 0.6)) : 0.22;
    }
    // feux de frein
    const { tailMat } = m.userData; tailMat.emissiveIntensity = this.braking ? 3 : 0.5;
  }
}
export const CAR_DIMS = { WHEELBASE, TRACK, WHEEL_R, WZ_F, WZ_R, WX };
