// Casse de la voiture : bosses et rayures, optiques et vitres brisées, pièces qui pendent puis tombent, fumée, effet sur la conduite.
//
// Écoute : 'impact' { strength 0..1, x, z } (x, z : point de contact monde ; s'il vaut le centre de la voiture, le côté est
//   déduit de l'obstacle voisin puis du changement de vitesse), 'landing' { strength } (bornée par la vitesse de chute
//   car.vyAir : un petit saut ne rejoue pas la réception précédente), 'reset' (réparation complète).
// Lisible depuis la caméra de conduite : capot qui se soulève (compartiment moteur : damage-engine.js), coffre et pare-chocs
//   arrière qui sautent, montants et ailes arrière pliés, éclats et vapeur au-dessus du toit.
// Pièces tombées : damage-debris.js (appui sur les vrais sommets, troncs et rochers, lac, ponton).
// Écrit pour la physique : car.power (1 neuf .. 0.35) et car.pull (-1..1, positif = tire à gauche, même signe que inp.steer).
// Écrit pour la vue capot (view.js) : car.hoodLift (0..1), capot soulevé.
//
// Repères : les pièces du GLB n'ont qu'une translation et une échelle uniforme (attributs quantifiés int16). Tout se calcule dans
// le repère « carrosserie » (parent des pièces : +z avant, +x gauche, y haut). On ne déforme jamais la géométrie d'origine mais
// une copie Float32, faite à la première bosse ; la réparation remet l'originale et libère la copie.
import * as THREE from 'three';
import { makeBody, stepDebris, objectPosition, liftOf, pierSpace } from './damage-debris.js';
import { makeEngineBay, disposeEngineBay } from './damage-engine.js';
import { makeGeography, PIER } from './lake-logic.js';

const HX = 0.98, HZ = 2.3; // demi-encombrement de la carrosserie (m)
const MIN_HIT = 0.22;      // en dessous (~3 m/s, 11 km/h), rien : un frôlement ou une manœuvre n'abîme pas
const COOLDOWN = 0.4;      // s : un même choc peut être signalé plusieurs images de suite
const MAX_DENT = 0.22;     // déplacement cumulé maximal d'un sommet (m)
const CRUSH = 0.9;         // profondeur sur laquelle une bosse s'amortit (m) ; > MAX_DENT : les tôles superposées ne se croisent pas
const MAX_DEBRIS = 6, SHARDS = 320, SMOKE = 150;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// reach : portée autour de l'impact (m) ; link : part transmise par toute la zone (la tôle porte le choc loin du point touché) ;
// a, b : paliers (fêlé / pend, puis brisé / tombe).
const RULES = {
  headlight_L: { kind: 'light', reach: 0.8, a: 0.2 }, headlight_R: { kind: 'light', reach: 0.8, a: 0.2 },
  taillight_L: { kind: 'light', reach: 0.8, a: 0.2 }, taillight_R: { kind: 'light', reach: 0.8, a: 0.2 },
  mirror_L: { kind: 'mirror', reach: 1.3, a: 0.28 }, mirror_R: { kind: 'mirror', reach: 1.3, a: 0.28 },
  windshield: { kind: 'glass', reach: 1, link: { front: 0.65 }, a: 0.3, b: 1.15 },
  rear_window: { kind: 'glass', reach: 1, link: { rear: 0.7 }, a: 0.25, b: 0.8 },
  window_L: { kind: 'glass', reach: 1.2, a: 0.2, b: 0.6 }, window_R: { kind: 'glass', reach: 1.2, a: 0.2, b: 0.6 },
  quarter_window_L: { kind: 'glass', reach: 1.2, a: 0.25, b: 0.7 }, quarter_window_R: { kind: 'glass', reach: 1.2, a: 0.25, b: 0.7 },
  bumper_front: { kind: 'bumper', reach: 0.8, link: { front: 0.85 }, a: 0.45, b: 1.05 },
  bumper_rear: { kind: 'bumper', reach: 0.8, link: { rear: 0.85 }, a: 0.45, b: 1.05 },
  hood: { kind: 'lid', reach: 0.8, link: { front: 0.6 }, a: 0.5, b: 1.55, open: -0.42, hinge: 'min', fly: 3.5 },
  trunk: { kind: 'lid', reach: 0.8, link: { rear: 0.6, front: 0.3 }, a: 0.55, b: 1.65, open: 0.32, hinge: 'max', fly: 2.5 },
  door_L: { kind: 'door', reach: 0.9, a: 0.7, b: 1.4 }, door_R: { kind: 'door', reach: 0.9, a: 0.7, b: 1.4 },
};

// ---------------------------------------------------------------- Logique pure (sans scène)
export const severity = (s) => (s < MIN_HIT ? 0 : 0.1 + 0.9 * clamp((s - MIN_HIT) / (1 - MIN_HIT), 0, 1));

// Direction (repère voiture) -> point touché sur le contour de la carrosserie, zone et normale rentrante.
export function hitPoint(lx, lz) {
  if (Math.hypot(lx, lz) < 1e-6) lz = 1;
  const k = Math.min(HX / Math.max(Math.abs(lx), 1e-6), HZ / Math.max(Math.abs(lz), 1e-6)), x = lx * k, z = lz * k;
  const side = Math.abs(x) / HX > Math.abs(z) / HZ;
  const zone = side ? (x > 0 ? 'left' : 'right') : z > 0 ? 'front' : 'rear';
  let nx = (side ? -Math.sign(x) : 0) - (0.4 * x) / HX, nz = (side ? 0 : -Math.sign(z)) - (0.4 * z) / HZ;
  const n = Math.hypot(nx, nz) || 1; nx /= n; nz /= n;
  return { x, z, nx, nz, zone };
}

// Zones cumulées -> conduite. pullAcc : somme signée des chocs (gauche positive).
export function drive(zones, pullAcc) {
  const engine = zones.front * 0.55 + (zones.rear + zones.left + zones.right) * 0.12;
  const power = clamp(1 - Math.max(0, engine - 0.15) * 0.6, 0.35, 1);
  const pull = Math.abs(pullAcc) < 0.12 ? 0 : clamp(pullAcc * 0.55, -1, 1);
  return { power, pull };
}

// Réception : la force annoncée est bornée par la vitesse de chute réelle (car.landing garde l'ancienne valeur après un
// décollement trop bref pour compter comme un saut).
export function landingStrength(strength, vyAir) {
  const s = clamp(+strength || 0, 0, 1);
  return typeof vyAir === 'number' ? Math.min(s, clamp((-vyAir - 1.5) / 8 + 0.05, 0, 1)) : s;
}

// Bruit continu : les sommets confondus de deux pièces bougent ensemble (pas de fente qui s'ouvre au hasard).
const noise = (x, y, z) => Math.sin(x * 7.3 + y * 3.1 + z * 2.7) * Math.sin(y * 8.9 - z * 6.1 + x * 3.3);

// ---------------------------------------------------------------- Géométrie
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion();
const _e = new THREE.Euler(), _m = new THREE.Matrix4(), _s = new THREE.Vector3(), _col = new THREE.Color();

function toFloat(attr, size = attr.itemSize) {
  const a = new Float32Array(attr.count * size), get = ['getX', 'getY', 'getZ', 'getW'];
  for (let i = 0; i < attr.count; i++) for (let k = 0; k < size; k++) a[i * size + k] = attr[get[k]](i); // get* rétablit les valeurs normalisées
  return new THREE.BufferAttribute(a, size);
}
export function floatGeometry(src) {
  const g = new THREE.BufferGeometry();
  for (const name of Object.keys(src.attributes)) g.setAttribute(name, toFloat(src.attributes[name]));
  if (src.index) g.setIndex(src.index.clone());
  for (const gr of src.groups) g.addGroup(gr.start, gr.count, gr.materialIndex);
  return g;
}

// Copie Float32 préparée au chargement (jamais affichée, donc rien sur le GPU) : le premier choc n'a plus qu'à la recopier.
function prepare(rec) {
  const geo = floatGeometry(rec.srcGeo), pos = geo.attributes.position, rest = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) _v.fromBufferAttribute(pos, i).applyMatrix4(rec.toBody).toArray(rest, i * 3);
  rec.base = { geo, rest };
}
function makeDeformable(rec) {
  if (rec.dented) return;
  const { geo: base, rest } = rec.base, geo = base.clone();
  rec.dented = { geo, car: rest.slice(), rest, normals: base.attributes.normal?.array };
  rec.mesh.geometry = geo;
}

// Math.hypot est plusieurs fois plus lent que la racine dans les boucles par sommet.
const len3 = (x, y, z) => Math.sqrt(x * x + y * y + z * z);

// Même résultat que geo.computeVertexNormals() sur les copies Float32 de la casse, sans accesseur par sommet : le calcul des
// normales faisait l'essentiel du temps d'un choc. L'attribut normal doit exister.
export function vertexNormals(geo) {
  const p = geo.attributes.position.array, n = geo.attributes.normal.array, index = geo.index?.array, count = index ? index.length : p.length / 3;
  n.fill(0);
  for (let f = 0; f < count; f += 3) {
    const a = (index ? index[f] : f) * 3, b = (index ? index[f + 1] : f + 1) * 3, c = (index ? index[f + 2] : f + 2) * 3;
    const ux = p[c] - p[b], uy = p[c + 1] - p[b + 1], uz = p[c + 2] - p[b + 2];
    const vx = p[a] - p[b], vy = p[a + 1] - p[b + 1], vz = p[a + 2] - p[b + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    n[a] += x; n[a + 1] += y; n[a + 2] += z;
    n[b] += x; n[b + 1] += y; n[b + 2] += z;
    n[c] += x; n[c + 1] += y; n[c + 2] += z;
  }
  for (let k = 0; k < n.length; k += 3) {
    const l = len3(n[k], n[k + 1], n[k + 2]) || 1;
    n[k] /= l; n[k + 1] /= l; n[k + 2] /= l;
  }
  geo.attributes.normal.needsUpdate = true;
}

// Déplacement d'un point par un choc : fort sur la face touchée, amorti vers l'intérieur (s) et sur les côtés (lat).
export function dentWeight(hit, y, R, px, py, pz) {
  const ex = px - hit.x, ey = py - y, ez = pz - hit.z, s = ex * hit.nx + ez * hit.nz;
  const lat = len3(ex - s * hit.nx, ey * 0.8, ez - s * hit.nz);
  if (lat >= R || s >= CRUSH) return 0;
  const w = 1 - lat / R;
  return w * w * (3 - 2 * w) * (1 - Math.max(0, s) / CRUSH);
}

// Déplace les sommets de poids non nul dans la direction (nx, ny, nz), un peu froissés et salis.
function deform(rec, center, reach, weight, nx, ny, nz, depth) {
  if (rec.box.distanceToPoint(center) > reach) return;
  makeDeformable(rec);
  const { geo, car, rest } = rec.dented, pos = geo.attributes.position, col = rec.paint ? geo.attributes.color : null;
  let touched = false;
  for (let i = 0; i < pos.count; i++) {
    const k = i * 3, rx = rest[k], ry = rest[k + 1], rz = rest[k + 2], w = weight(rx, ry, rz);
    if (w <= 0.001) continue;
    const n1 = noise(rx, ry, rz), n2 = noise(rz * 1.3, rx * 1.3, ry * 1.3), push = depth * w * (1 + 0.28 * n1);
    let dx = car[k] - rx + nx * push, dy = car[k + 1] - ry + ny * push + depth * w * 0.16 * n2, dz = car[k + 2] - rz + nz * push;
    const len = len3(dx, dy, dz);
    if (len > MAX_DENT) { const s = MAX_DENT / len; dx *= s; dy *= s; dz *= s; }
    car[k] = rx + dx; car[k + 1] = ry + dy; car[k + 2] = rz + dz;
    _v.set(car[k], car[k + 1], car[k + 2]).applyMatrix4(rec.fromBody); pos.setXYZ(i, _v.x, _v.y, _v.z);
    if (col) { // éraflures en bandes horizontales + salissure
      const scratch = Math.sin(ry * 38 + n1 * 3) > 0.6 ? 0.65 : 0.95, f = 1 - (1 - scratch) * w;
      col.setXYZ(i, Math.max(0.25, col.getX(i) * f), Math.max(0.25, col.getY(i) * f), Math.max(0.25, col.getZ(i) * f));
    }
    touched = true;
  }
  if (!touched) return;
  rec.dented.dirty = true;
  pos.needsUpdate = true; if (col) col.needsUpdate = true;
}
// Normales et volumes englobants, une seule fois par choc après tous les enfoncements.
function finishDents(rec) {
  if (!rec.dented?.dirty) return;
  rec.dented.dirty = false;
  const { geo, car, rest, normals } = rec.dented, pos = geo.attributes.position;
  if (normals) { // normales recalculées là où la tôle a bougé, d'origine ailleurs (les arêtes du modèle sont conservées)
    vertexNormals(geo);
    const nor = geo.attributes.normal.array;
    for (let i = 0; i < pos.count; i++) {
      const k = i * 3, t = Math.min(1, len3(car[k] - rest[k], car[k + 1] - rest[k + 1], car[k + 2] - rest[k + 2]) / 0.03);
      for (let c = 0; c < 3; c++) nor[k + c] = normals[k + c] * (1 - t) + nor[k + c] * t;
    }
  }
  geo.computeBoundingSphere(); geo.computeBoundingBox();
}
const _c = new THREE.Vector3();
// Bosse : les sommets proches du point touché sont repoussés vers l'intérieur.
function dent(rec, hit, y, R, depth) {
  deform(rec, _c.set(hit.x, y, hit.z), R + CRUSH, (x, py, z) => dentWeight(hit, y, R, x, py, z), hit.nx, 0, hit.nz, depth);
}

// Plis à distance du point touché, là où la caméra de conduite les voit (la caisse se vrille).
export function creases(hit, sev) {
  if (hit.zone === 'rear' || sev < 0.35) return [];
  const headOn = Math.abs(hit.x) < 0.35, sides = headOn ? [1, -1] : [Math.sign(hit.x)], k = headOn ? 0.7 : 1;
  return sides.flatMap((s) => [
    { at: [s * 0.68, 1.24, 0.3], radius: 0.5, dir: [-s * 0.55, -0.75, -0.35], depth: k * (0.04 + 0.09 * sev) }, // montant et bord du toit
    { at: [s * 0.9, 0.9, -1.5], radius: 0.55, dir: [-s * 0.95, -0.3, 0], depth: k * (0.05 + 0.09 * sev) },      // aile arrière
    ...(hit.zone === 'front' ? [{ at: [s * 0.86, 0.82, 1.15], radius: 0.45, dir: [s * 0.35, 0.93, 0], depth: k * (0.05 + 0.08 * sev) }] : []), // aile avant qui se bombe
  ]);
}
function crumple(rec, { at, radius, dir, depth }) {
  deform(rec, _c.set(...at), radius, (x, y, z) => {
    const w = 1 - Math.hypot(x - at[0], y - at[1], z - at[2]) / radius;
    return w <= 0 ? 0 : w * w * (3 - 2 * w);
  }, dir[0], dir[1], dir[2], depth);
}

// ---------------------------------------------------------------- Effets (réserves fixes, aucune allocation par image)
function crackTexture() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 256;
  const c = cv.getContext('2d'); let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  c.strokeStyle = 'rgba(235,242,246,0.9)'; c.lineCap = 'round';
  const rays = [];
  for (let i = 0; i < 17; i++) {
    const a = (i / 17) * 6.283 + r() * 0.25, pts = [[128, 128]]; let rad = 0, an = a;
    const len = 60 + r() * 66;
    while (rad < len) { rad += 9 + r() * 14; an = a + (r() - 0.5) * 0.22; pts.push([128 + Math.cos(an) * rad, 128 + Math.sin(an) * rad]); }
    c.lineWidth = 0.8 + r() * 1.4; c.beginPath(); pts.forEach(([x, y], j) => (j ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke(); rays.push(pts);
  }
  c.lineWidth = 0.9;
  for (const ring of [1, 2, 4]) for (let i = 0; i < rays.length; i++) {
    const a = rays[i][ring], b = rays[(i + 1) % rays.length][ring];
    if (a && b && r() < 0.8) { c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke(); }
  }
  c.fillStyle = 'rgba(235,242,246,0.55)'; c.beginPath(); c.arc(128, 128, 7, 0, 7); c.fill();
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}

class Shards {
  constructor() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0.6, 0, -0.55, -0.4, 0, 0.5, -0.25, 0]), 3)); geo.computeVertexNormals();
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.12, metalness: 0.6, side: THREE.DoubleSide, envMapIntensity: 1.6 }), SHARDS);
    this.mesh.frustumCulled = false; this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.P = new Float32Array(SHARDS * 3); this.V = new Float32Array(SHARDS * 3); this.R = new Float32Array(SHARDS * 3); this.S = new Float32Array(SHARDS); this.life = new Float32Array(SHARDS);
    this.i = 0; this.alive = 0;
    for (let i = 0; i < SHARDS; i++) this.mesh.setColorAt(i, _col.set('#ffffff'));
    this.clear();
  }
  clear() { this.life.fill(0); _m.makeScale(0, 0, 0); for (let i = 0; i < SHARDS; i++) this.mesh.setMatrixAt(i, _m); this.mesh.instanceMatrix.needsUpdate = true; this.alive = 0; this.mesh.visible = false; }
  spawn(p, vx, vy, vz, color, size = 1) {
    const i = this.i, k = i * 3; this.i = (i + 1) % SHARDS;
    this.P[k] = p.x; this.P[k + 1] = p.y; this.P[k + 2] = p.z;
    this.V[k] = vx + (Math.random() - 0.5) * 3; this.V[k + 1] = vy + Math.random() * 2.2; this.V[k + 2] = vz + (Math.random() - 0.5) * 3;
    this.R[k] = Math.random() * 6; this.R[k + 1] = Math.random() * 6; this.R[k + 2] = Math.random() * 6;
    this.S[i] = (0.025 + Math.random() * 0.05) * size; this.life[i] = 7 + Math.random() * 5;
    this.mesh.setColorAt(i, _col.set(color)); this.mesh.instanceColor.needsUpdate = true; this.mesh.visible = true; this.alive = 1;
  }
  update(dt, height) {
    if (!this.alive) return;
    let alive = 0;
    for (let i = 0; i < SHARDS; i++) {
      if (this.life[i] <= 0) continue;
      const k = i * 3; this.life[i] -= dt;
      this.V[k + 1] -= 9.81 * dt; this.P[k] += this.V[k] * dt; this.P[k + 1] += this.V[k + 1] * dt; this.P[k + 2] += this.V[k + 2] * dt;
      const h = height(this.P[k], this.P[k + 2]) + 0.015;
      if (this.P[k + 1] < h) {
        this.P[k + 1] = h; this.V[k] *= 0.5; this.V[k + 2] *= 0.5; this.V[k + 1] = this.V[k + 1] < -1 ? -this.V[k + 1] * 0.25 : 0;
        if (this.V[k + 1] === 0) { this.R[k] = -1.5708; this.R[k + 1] = 0; } // à plat
      } else { this.R[k] += dt * 9; this.R[k + 1] += dt * 7; }
      const s = this.life[i] <= 0 ? 0 : this.S[i] * Math.min(1, this.life[i]);
      _m.compose(_v.set(this.P[k], this.P[k + 1], this.P[k + 2]), _q.setFromEuler(_e.set(this.R[k], this.R[k + 1], this.R[k + 2])), _s.set(s, s, s));
      this.mesh.setMatrixAt(i, _m); if (this.life[i] > 0) alive++;
    }
    this.alive = alive; this.mesh.instanceMatrix.needsUpdate = true; if (!alive) this.mesh.visible = false;
  }
  dispose() { this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.mesh.dispose(); }
}

class Smoke {
  constructor(uScale) {
    const geo = new THREE.BufferGeometry();
    this.P = new Float32Array(SMOKE * 3); this.V = new Float32Array(SMOKE * 3); this.T = new Float32Array(SMOKE * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SMOKE * 3), 3));
    this.attrs = [this.P, this.V, this.T].map((a) => new THREE.BufferAttribute(a, 3).setUsage(THREE.DynamicDrawUsage));
    ['aP', 'aV', 'aT'].forEach((n, i) => geo.setAttribute(n, this.attrs[i]));
    this.uniforms = { uTime: { value: 0 }, uScale, uCol: { value: new THREE.Color(0.4, 0.4, 0.4) } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false,
      vertexShader: `attribute vec3 aP, aV, aT; uniform float uTime, uScale; varying float vA;
        void main() { float t = uTime - aT.x, u = t / aT.y;
          if (t < 0.0 || u > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vA = 0.0; return; }
          vec3 p = aP + aV * (1.0 - exp(-1.2 * t)) / 1.2 + vec3(0.25 * t, 0.55 * t, 0.1 * t);
          vec4 mv = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
          vA = aT.z * min(1.0, t * 5.0) * (1.0 - u) * smoothstep(0.8, 2.5, -mv.z);
          gl_PointSize = min(220.0, (0.22 + 1.1 * u) * uScale / max(-mv.z, 0.5)); }`,
      fragmentShader: `precision highp float; uniform vec3 uCol; varying float vA;
        void main() { float a = smoothstep(1.0, 0.1, length(gl_PointCoord - 0.5) * 2.0) * vA; if (a < 0.004) discard; gl_FragColor = vec4(uCol, a); }`,
    });
    this.points = new THREE.Points(geo, mat); this.points.frustumCulled = false; this.points.renderOrder = 12;
    this.i = 0; this.clear();
  }
  clear() { for (let i = 0; i < SMOKE; i++) this.T[i * 3] = -1e6; this.until = -1; this.points.visible = false; this.attrs[2].needsUpdate = true; }
  spawn(time, p, vx, vz, alpha, vy = 0.5 + Math.random() * 0.5, life = 1.8 + Math.random() * 1.2) {
    const i = this.i, k = i * 3; this.i = (i + 1) % SMOKE;
    this.P[k] = p.x + (Math.random() - 0.5) * 0.25; this.P[k + 1] = p.y; this.P[k + 2] = p.z + (Math.random() - 0.5) * 0.25;
    this.V[k] = vx + (Math.random() - 0.5) * 0.4; this.V[k + 1] = vy; this.V[k + 2] = vz + (Math.random() - 0.5) * 0.4;
    this.T[k] = time; this.T[k + 1] = life; this.T[k + 2] = alpha;
    for (let a = 0; a < 3; a++) this.attrs[a].needsUpdate = true;
    this.until = Math.max(this.until, time + life); this.points.visible = true;
  }
  dispose() { this.points.geometry.dispose(); this.points.material.dispose(); }
}

// ---------------------------------------------------------------- Préparation du premier choc
// Les matériaux qui n'apparaissent qu'au premier choc, et les effets cachés jusque-là, sont dessinés à taille nulle pendant les
// premières images (sous l'écran de chargement) : sinon leurs programmes se liaient pendant le choc (plusieurs centaines de ms à
// la première visite). Seules les fêlures demandent un programme de plus ; les autres matériaux reprennent ceux de la voiture et du
// moteur. Réarmé quand le niveau de qualité change (les ombres changent les programmes).
function makeWarmup(materials) {
  const group = new THREE.Group(), geo = new THREE.PlaneGeometry(1, 1);
  group.name = 'damage-warmup'; group.scale.setScalar(0);
  for (const mat of materials) { const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; group.add(m); }
  return { group, geo, frames: 0 };
}
function armWarmup() {
  if (!S?.alive) return;
  S.warm.frames = 3; S.ctx.scene.add(S.warm.group);
}
// Appelé en fin d'image, avant le rendu : force la visibilité deux images, puis rend à chaque effet la sienne.
function warmStep(time) {
  const w = S.warm, on = --w.frames > 0;
  if (!on) S.ctx.scene.remove(w.group);
  S.shards.mesh.visible = on || !!S.shards.alive;
  S.smoke.points.visible = on || S.smoke.until > time;
  S.bay.visible = on || !!S.parts.hood?.stage;
}

// ---------------------------------------------------------------- État du module
let S = null;

function setup(ctx) {
  const { car, scene } = ctx, meshes = [], parts = {};
  for (const [name, obj] of Object.entries(car.parts)) {
    const part = { name, obj, rule: RULES[name], parent: obj.parent, pos: obj.position.clone(), quat: obj.quaternion.clone(), scale: obj.scale.clone(), box: new THREE.Box3(), local: new THREE.Box3(), meshes: [], dmg: 0, stage: 0, hinge: null };
    obj.updateMatrix(); obj.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(obj.matrixWorld).invert();
    obj.traverse((o) => {
      if (!o.isMesh) return;
      const inObj = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld), toBody = new THREE.Matrix4().multiplyMatrices(obj.matrix, inObj);
      o.geometry.computeBoundingBox();
      const rec = { mesh: o, srcGeo: o.geometry, srcMat: o.material, toBody, fromBody: toBody.clone().invert(), box: o.geometry.boundingBox.clone().applyMatrix4(toBody), dented: null, paint: o.material.vertexColors && !!o.geometry.attributes.color, part };
      part.local.union(o.geometry.boundingBox.clone().applyMatrix4(inObj)); part.box.union(rec.box);
      prepare(rec); part.meshes.push(rec); meshes.push(rec);
    });
    parts[name] = part;
  }
  const crackTex = crackTexture();
  S = {
    ctx, car, parts, meshes,
    zones: { front: 0, rear: 0, left: 0, right: 0 }, pullAcc: 0, power: 1, pull: 0,
    cool: 0, coolStrength: 0, landCool: 0, shake: 0, clock: 0, smokeCarry: 0, prevVx: car.vx, prevVz: car.vz,
    debris: [], overlays: [],
    crackTex, crackMat: new THREE.MeshStandardMaterial({ map: crackTex, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, roughness: 0.35, emissive: '#ffffff', emissiveMap: crackTex, emissiveIntensity: 0.08, polygonOffset: true, polygonOffsetFactor: -2 }),
    deadHead: new THREE.MeshStandardMaterial({ color: '#17191b', roughness: 0.75, metalness: 0.5 }),
    deadTail: new THREE.MeshStandardMaterial({ color: '#1a0304', roughness: 0.7, metalness: 0.3 }),
    // envers des tôles ouvertes ou tombées : double face (même programme que le moteur), reculé pour que la peinture passe devant
    inner: new THREE.MeshStandardMaterial({ color: '#2a0d11', roughness: 0.7, metalness: 0.3, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 4 }),
    bay: makeEngineBay(), world: makeWorld(ctx),
    shards: new Shards(), smoke: new Smoke(ctx.dust?.uniforms.uScale ?? { value: 600 }),
    // projecteurs des phares créés par main.js : [gauche, droit]
    spots: scene.children.filter((o) => o.isSpotLight && o.color.getHex() === 0xfff0d0).slice(0, 2),
    ui: makeUi(), alive: true,
  };
  S.warm = makeWarmup([S.crackMat, S.deadHead, S.deadTail, S.inner]);
  scene.add(S.shards.mesh, S.smoke.points);
  (parts.hood?.parent ?? car.model).add(S.bay);
  armWarmup();
  car.power = 1; car.pull = 0;
}

// Hauteur du sol tel qu'il est dessiné (les triangles du maillage s'écartent de quelques centimètres de la fonction analytique).
export function drawnGround(mesh, height) {
  const { widthSegments: n, width } = mesh?.geometry?.parameters ?? {};
  if (!n) return height;
  const pos = mesh.geometry.attributes.position, half = width / 2, cell = width / n;
  return (x, z) => {
    const u = (x + half) / cell, v = (z + half) / cell, i = Math.floor(u), j = Math.floor(v);
    if (i < 0 || j < 0 || i >= n || j >= n) return height(x, z);
    const fu = u - i, fv = v - j, a = j * (n + 1) + i, b = a + n + 1;
    const h00 = pos.getY(a), h10 = pos.getY(a + 1), h01 = pos.getY(b), h11 = pos.getY(b + 1);
    return fu + fv <= 1 ? h00 + (h10 - h00) * fu + (h01 - h00) * fv : h11 + (h01 - h11) * (1 - fu) + (h10 - h11) * (1 - fv);
  };
}
// Ce que les pièces tombées voient du monde (voir damage-debris.js).
function makeWorld(ctx) {
  const { terrain } = ctx, { LAKE, WATER_Y } = terrain;
  const nearLake = (x, z) => !!LAKE && Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 14;
  let pier = null;
  const atPier = (x, z) => (nearLake(x, z) ? (pier ??= pierSpace(makeGeography(terrain).pier, PIER, WATER_Y + 0.32)) : null);
  return {
    ground: drawnGround(ctx.scene.getObjectByName?.('terrain'), terrain.height),
    water: (x, z) => (nearLake(x, z) ? ctx.water?.level(x, z) ?? WATER_Y : null),
    deck: (x, z) => atPier(x, z)?.deck(x, z) ?? null,
    deckExit: (x, z, y, r) => atPier(x, z)?.deckExit(x, z, y, r) ?? null,
    obstacles: (x, z, fn) => ctx.colliders?.query(x, z, fn),
  };
}

function makeUi() {
  const style = document.createElement('style');
  style.textContent = '#damage-note{position:fixed;left:50%;top:var(--top,14px);transform:translateX(-50%);margin:0;height:30px;display:flex;align-items:center;gap:8px;padding:0 12px;border-radius:15px;background:var(--glass,rgba(11,13,18,.38));color:var(--text,#f4f4f2);font-size:12.5px;white-space:nowrap;pointer-events:none}'
    + '#damage-note[hidden]{display:none}#damage-note i{width:7px;height:7px;border-radius:50%;background:#f0b429}#damage-note[data-level="2"] i{background:#ff5a48}'
    + '@media (pointer:coarse){#damage-note{top:calc(var(--top,14px) + 46px)}}';
  const el = document.createElement('p'); el.id = 'damage-note'; el.hidden = true; el.setAttribute('role', 'status');
  const dot = document.createElement('i'); dot.setAttribute('aria-hidden', 'true');
  const text = document.createElement('span'); el.append(dot, text);
  document.head.append(style); document.body.append(el);
  return { style, el, text, level: 0, how: matchMedia('(pointer: coarse)').matches ? 'Tap reset to repair' : 'Press R to repair' };
}
function showLevel() {
  const z = S.zones, total = z.front + z.rear + z.left + z.right;
  const level = total <= 0 ? 0 : total > 1.8 || S.power < 0.7 ? 2 : 1;
  if (level === S.ui.level) return;
  S.ui.level = level; S.ui.el.hidden = !level; S.ui.el.dataset.level = level;
  S.ui.text.textContent = level ? `${level === 2 ? 'Badly damaged' : 'Damaged'}. ${S.ui.how}` : '';
}

const play = (name, volume, rate = 1, pan = 0) => S.ctx.audio?.play?.(name, { volume: clamp(volume, 0, 1), rate: rate * (0.94 + Math.random() * 0.12), pan });

// Éclats tirés de points de la pièce (repère monde).
function burst(part, count, color) {
  const { car, shards } = S;
  car.model.updateMatrixWorld(true);
  for (let i = 0; i < count; i++) {
    const rec = part.meshes[i % part.meshes.length], pos = rec.mesh.geometry.attributes.position;
    _w.fromBufferAttribute(pos, (Math.random() * pos.count) | 0).applyMatrix4(rec.mesh.matrixWorld);
    shards.spawn(_w, car.vx * 0.6 + (_w.x - car.x) * 1.2, 0.3, car.vz * 0.6 + (_w.z - car.z) * 1.2, color);
  }
}

function breakLight(part) {
  const head = part.name.startsWith('head');
  for (const rec of part.meshes) rec.mesh.material = head ? S.deadHead : S.deadTail;
  burst(part, 16, head ? '#dfe8ee' : '#c4151a');
}

function crack(part, hit) {
  const front = part.name === 'windshield', back = part.name === 'rear_window', across = front || back;
  const size = part.box.getSize(_v), span = Math.max(across ? size.x : size.z, 0.5) * 1.15;
  const ca = across ? clamp(hit.x * 0.5 + (Math.random() - 0.5) * 0.3, -0.45, 0.45) : (part.box.min.z + part.box.max.z) / 2 + (Math.random() - 0.5) * 0.25;
  part.box.getCenter(_w);
  const proj = (y, z) => (front ? (y - z) * 0.707 : back ? (y + z) * 0.707 : y), cb = proj(_w.y, _w.z);
  for (const rec of part.meshes) {
    makeDeformable(rec);
    const { geo, car } = rec.dented, uv = new Float32Array(geo.attributes.position.count * 2);
    for (let i = 0; i < uv.length / 2; i++) {
      uv[i * 2] = ((across ? car[i * 3] : car[i * 3 + 2]) - ca) / span + 0.5;
      uv[i * 2 + 1] = (proj(car[i * 3 + 1], car[i * 3 + 2]) - cb) / span + 0.5;
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    const o = new THREE.Mesh(geo, S.crackMat); o.renderOrder = 4; rec.mesh.add(o); S.overlays.push(o);
  }
}

// Envers visible : les tôles n'ont qu'une face, une pièce ouverte ou retournée disparaîtrait vue de dessous.
function lineInside(part) {
  for (const rec of part.meshes) {
    if (rec.lined) continue;
    rec.lined = true; makeDeformable(rec);
    const o = new THREE.Mesh(rec.dented.geo, S.inner); rec.mesh.add(o); S.overlays.push(o);
  }
}
// Sommets (déformés) de la pièce dans le repère de son objet, échelle monde comprise.
function partVertices(part) {
  const inv = new THREE.Matrix4().copy(part.obj.matrixWorld).invert(), local = new THREE.Matrix4();
  const out = new Float32Array(3 * part.meshes.reduce((n, rec) => n + rec.mesh.geometry.attributes.position.count, 0));
  let k = 0;
  for (const rec of part.meshes) {
    const pos = rec.mesh.geometry.attributes.position;
    local.multiplyMatrices(inv, rec.mesh.matrixWorld);
    for (let i = 0; i < pos.count; i++, k += 3) _v.fromBufferAttribute(pos, i).applyMatrix4(local).multiply(part.obj.scale).toArray(out, k);
  }
  return out;
}
const FLOATS = { bumper: 6, lid: 3, door: 2, mirror: 4 }; // secondes à la surface avant de couler
// Deux tôles ne doivent pas finir l'une dans l'autre : celle qui bouge s'écarte des autres.
export function spread(body, others) {
  for (const o of others) {
    if (o === body) continue;
    const dx = body.pos.x - o.pos.x, dz = body.pos.z - o.pos.z, d = Math.hypot(dx, dz), min = 0.6 * (body.radius + o.radius);
    if (d >= min || Math.abs(body.pos.y - o.pos.y) > 0.5) continue;
    const step = Math.min(0.03, min - d), nx = d > 1e-4 ? dx / d : 1, nz = d > 1e-4 ? dz / d : 0;
    body.pos.x += nx * step; body.pos.z += nz * step; body.calm = 0;
  }
}

// La pièce quitte la voiture et devient un débris.
function detach(part, up = 2) {
  if (part.stage >= 9 || !part.obj.parent) return;
  const { car, ctx } = S;
  part.stage = 9; part.hinge = null;
  lineInside(part);
  const mats = car.model.userData.mats; // peinture sans boue : celle de la voiture suit son repère (ford.js)
  if (mats?.paintDry) for (const rec of part.meshes) if (rec.mesh.material === mats.paint) rec.mesh.material = mats.paintDry;
  car.model.updateMatrixWorld(true);
  ctx.scene.attach(part.obj); part.obj.updateMatrixWorld(true);
  _v.subVectors(part.obj.position, car.model.position).setY(0).normalize();
  const vel = new THREE.Vector3(car.vx * 0.55 + _v.x * 2.2, up + Math.random() * 1.2, car.vz * 0.55 + _v.z * 2.2);
  const spin = new THREE.Vector3((Math.random() - 0.5) * 4, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 4);
  // face peinte : le dessus pour un capot ou un pare-chocs, l'extérieur pour une porte (directions de la voiture droite)
  const side = part.name.endsWith('_L') ? 1 : -1, paint = part.rule.kind === 'door' ? new THREE.Vector3(side, 0, 0) : new THREE.Vector3(0, 1, 0);
  paint.applyQuaternion(_q.copy(part.quat).invert());
  const body = makeBody(partVertices(part), part.obj.position, part.obj.quaternion, vel, spin, { floats: FLOATS[part.rule.kind], up: paint });
  S.debris.push({ part, obj: part.obj, body, thuds: 0, splashed: false });
  if (S.debris.length > MAX_DEBRIS) S.debris.shift().obj.visible = false;
  play('metal_fall', 0.6);
}

function updateDebris(dt) {
  for (const d of S.debris) {
    if (d.body.state === 'rest') continue;
    const ev = stepDebris(d.body, Math.min(dt, 0.05), S.world);
    if (d.body.state === 'fly') spread(d.body, S.debris.map((o) => o.body));
    objectPosition(d.body, d.obj.position); d.obj.quaternion.copy(d.body.quat);
    if (ev.thud > 1.6 && d.thuds++ < 3) play('metal_fall', Math.min(0.6, ev.thud / 10), 1.1);
    if (ev.splash && !d.splashed) {
      d.splashed = true; play('splash', Math.min(0.8, 0.3 + ev.splash / 15));
      for (let i = 0; i < 24; i++) S.shards.spawn(d.body.pos, 0, 1.5, 0, '#d5e8ee', 0.8);
    }
  }
}

// Pièce qui tient encore par un côté : charnière + petit ressort excité par la route.
function hang(part, axis, pivot, base, loose, give = 0) {
  part.hinge = { axis: new THREE.Vector3().setComponent(axis, 1), pivot, base, loose, give, a: 0, v: 0 };
  poseHinge(part);
}
function poseHinge(part) {
  const h = part.hinge, o = part.obj;
  _q.setFromAxisAngle(h.axis, h.base + h.a);
  o.position.copy(part.pos).sub(h.pivot).applyQuaternion(_q).add(h.pivot);
  o.position.x += h.give * Math.sign(h.pivot.x);
  o.quaternion.copy(_q).multiply(part.quat);
}
function updateHinges(dt) {
  const { car, ctx, parts } = S;
  if (ctx.reduced) return;
  const shake = Math.min(1, Math.abs(car.speed) / 14), step = Math.min(dt, 0.05);
  for (const name in parts) {
    const part = parts[name], h = part.hinge;
    if (!h || (!h.temp && shake < 0.02 && Math.abs(h.a) < 0.002 && Math.abs(h.v) < 0.02)) continue;
    h.v += (-70 * h.a - 4 * h.v + (h.temp ? 0 : (Math.random() - 0.5) * shake * h.loose * 160)) * step;
    h.a = clamp(h.a + h.v * step, -h.loose, h.loose);
    if (h.temp && Math.abs(h.a) < 0.004 && Math.abs(h.v) < 0.05) { h.a = 0; poseHinge(part); part.hinge = null; continue; }
    poseHinge(part);
  }
}
// Contrecoup du choc sur l'arrière : le coffre et le pare-chocs sautent puis retombent.
function jolt(part, axis, pivot, kick, loose) {
  if (!part || part.stage >= 9) return;
  part.hinge ??= { axis: new THREE.Vector3().setComponent(axis, 1), pivot, base: 0, loose, give: 0, a: 0, v: 0, temp: true };
  part.hinge.v += kick;
}
function joltRear(hit, sev) {
  if (S.ctx.reduced || hit.zone === 'rear') return;
  const { trunk, bumper_rear: bumper } = S.parts, side = Math.sign(hit.x) || 1;
  if (trunk) jolt(trunk, 0, new THREE.Vector3(0, trunk.box.max.y, trunk.box.max.z), 1.5 + 2.5 * sev, 0.32);
  if (bumper) jolt(bumper, 2, new THREE.Vector3(side * bumper.box.max.x, bumper.pos.y, bumper.pos.z), side * (0.5 + 0.6 * sev), 0.08);
}

// Fait avancer une pièce selon ses dégâts cumulés.
function progress(part, hit) {
  const rule = part.rule, d = part.dmg, side = part.name.endsWith('_L') ? 1 : -1, box = part.box;
  if (part.stage >= 9 || d < rule.a) return false;
  if (rule.kind === 'light') { if (!part.stage) { part.stage = 1; breakLight(part); return true; } return false; }
  if (rule.kind === 'mirror') { detach(part, 1.5); return true; }
  if (rule.kind === 'glass') {
    if (d >= rule.b) { shatter(part); return true; }
    if (!part.stage) { part.stage = 1; crack(part, hit); return true; }
    return false;
  }
  if (d >= rule.b && part.stage === 1) { dropDoorExtras(part, side); detach(part, rule.fly ?? 1); return false; }
  if (part.stage) return false;
  part.stage = 1; part.hinge = null;
  if (rule.kind === 'lid') lineInside(part);
  if (rule.kind === 'bumper') {
    // le bout touché tombe, l'autre tient
    const s = Math.sign(hit.x) || 1;
    hang(part, 2, new THREE.Vector3(-s * box.max.x, part.pos.y, part.pos.z), -s * 0.11, 0.035);
  } else if (rule.kind === 'lid') {
    hang(part, 0, new THREE.Vector3(0, box.max.y, rule.hinge === 'min' ? box.min.z : box.max.z), rule.open, 0.06);
  } else { // porte : charnière à l'avant, entrouverte et affaissée
    dropDoorExtras(part, side);
    hang(part, 1, new THREE.Vector3(side * Math.abs(part.pos.x), part.pos.y, box.max.z), -side * 0.3, 0.16, 0.03);
  }
  return false;
}
// La vitre et le rétroviseur sont portés par la porte : ils partent quand elle lâche.
function dropDoorExtras(part, side) {
  if (part.rule.kind !== 'door') return;
  const s = side > 0 ? 'L' : 'R', win = S.parts[`window_${s}`], mirror = S.parts[`mirror_${s}`];
  if (win && win.stage < 9) { shatter(win); play('glass', 0.7); }
  if (mirror) detach(mirror, 1);
}
function shatter(part) {
  if (part.stage >= 9) return;
  part.stage = 9; burst(part, part.name.startsWith('quarter') ? 22 : 55, '#a9c8cf'); part.obj.visible = false;
}

// Éclats de peinture et de plastique projetés en hauteur, bouffée de poussière : visibles par-dessus le toit.
function impactSpray(hit, sev, y) {
  const { car, shards, smoke, ctx } = S, time = ctx.env.time;
  car.model.updateMatrixWorld(true);
  const p = car.model.localToWorld(new THREE.Vector3(hit.x, y + 0.2, hit.z));
  const out = new THREE.Vector3(-hit.nx, 0, -hit.nz).applyQuaternion(car.model.quaternion);
  for (let i = 0, n = Math.round(10 + 34 * sev); i < n; i++) {
    const speed = 1 + Math.random() * 3;
    shards.spawn(p, car.vx * 0.5 + out.x * speed, 1.5 + Math.random() * 2.5 * (0.5 + sev), car.vz * 0.5 + out.z * speed, i % 3 === 0 ? '#141416' : i % 3 === 1 ? '#a5101e' : '#c9d3d8', 1.7);
  }
  for (let i = 0, n = Math.round((6 + 14 * sev) * (ctx.reduced ? 0.4 : 1)); i < n; i++)
    smoke.spawn(time, p, car.vx * 0.3 + out.x + (Math.random() - 0.5) * 4, car.vz * 0.3 + out.z + (Math.random() - 0.5) * 4, 0.3 + 0.25 * sev, 0.8 + Math.random() * 1.8, 0.8 + Math.random() * 0.8);
}

// Applique un choc : bosse, dégâts des pièces voisines, retours.
function damageAt(hit, strength, y = 0.62) {
  const sev = severity(strength);
  if (!sev) return;
  S.zones[hit.zone] += sev;
  if (hit.zone !== 'rear') S.pullAcc = clamp(S.pullAcc + (sev * hit.x) / HX, -2, 2);
  const R = 0.65 + 0.45 * strength, depth = 0.04 + 0.13 * strength;
  const folds = creases(hit, sev);
  for (const rec of S.meshes) {
    if (rec.part.stage >= 9) continue;
    dent(rec, hit, y, R, depth);
    for (const fold of folds) crumple(rec, fold);
    finishDents(rec);
  }
  let glass = false;
  _w.set(hit.x, y, hit.z);
  for (const name in S.parts) {
    const part = S.parts[name], rule = part.rule;
    if (!rule) continue;
    const bx = Math.max(part.box.min.x - hit.x, 0, hit.x - part.box.max.x), bz = Math.max(part.box.min.z - hit.z, 0, hit.z - part.box.max.z);
    const weight = Math.max(1 - Math.hypot(bx, bz) / rule.reach, rule.link?.[hit.zone] ?? 0);
    if (weight <= 0) continue;
    part.dmg += sev * weight;
    if (progress(part, hit)) glass ||= rule.kind === 'glass' || rule.kind === 'light';
  }
  joltRear(hit, sev);
  impactSpray(hit, sev, y);
  const d = drive(S.zones, S.pullAcc);
  S.power = Math.min(S.power, d.power); S.pull = d.pull;
  S.car.power = S.power; S.car.pull = S.pull;
  const pan = clamp((-hit.x / HX) * 0.6, -0.6, 0.6); // la gauche de la voiture (+x) s'entend à gauche
  play(strength < 0.5 ? 'crash_light' : 'crash_heavy', 0.35 + 0.65 * strength, 1.08 - 0.2 * strength, pan);
  if (glass) play('glass', 0.4 + 0.5 * strength, 1, pan);
  if (!S.ctx.reduced) S.shake = Math.max(S.shake, 0.04 + 0.2 * strength);
  showLevel();
}

// Où la voiture a-t-elle été touchée ? Renvoie un point sur son contour.
function locate(data) {
  const { car, ctx } = S, fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
  let dx = (data?.x ?? car.x) - car.x, dz = (data?.z ?? car.z) - car.z;
  if (Math.hypot(dx, dz) < 0.3) { // pas de point de contact : obstacle le plus proche des trois cercles de collision
    let best = 0.5;
    for (const off of [1.35, 0, -1.3]) {
      const px = car.x + fx * off, pz = car.z + fz * off;
      ctx.colliders?.query(px, pz, (c) => { const gap = Math.hypot(c.x - px, c.z - pz) - c.r - 1; if (gap < best) { best = gap; dx = c.x - car.x; dz = c.z - car.z; } });
    }
  }
  if (Math.hypot(dx, dz) < 0.3) { dx = S.prevVx - car.vx; dz = S.prevVz - car.vz; } // la vitesse perdue pointe vers l'obstacle
  if (Math.hypot(dx, dz) < 0.3) { dx = car.vx || fx; dz = car.vz || fz; }
  return hitPoint(dx * fz - dz * fx, dx * fx + dz * fz);
}

function onImpact(data) {
  if (!S?.alive) return;
  const strength = clamp(+data?.strength || 0, 0, 1);
  if (strength < MIN_HIT || (S.cool > 0 && strength < S.coolStrength + 0.25)) return;
  S.cool = COOLDOWN; S.coolStrength = strength;
  damageAt(locate(data), strength);
}
function onLanding(data) {
  if (!S?.alive || S.landCool > 0) return;
  const s = landingStrength(data?.strength, S.car.vyAir);
  if (s < 0.4) return;
  S.landCool = 0.8;
  const k = (s - 0.4) * 0.8 + MIN_HIT; // réception : le dessous du nez, puis la poupe si c'est violent
  damageAt(hitPoint((Math.random() - 0.5) * 0.5, 1), k, 0.25);
  if (s > 0.7) damageAt(hitPoint((Math.random() - 0.5) * 0.5, -1), k * 0.8, 0.3);
}

// Réparation complète : tout revient à l'état d'origine, les copies de géométrie sont libérées.
function repair() {
  if (!S?.alive) return;
  for (const o of S.overlays.splice(0)) o.removeFromParent();
  for (const rec of S.meshes) {
    rec.mesh.material = rec.srcMat; rec.lined = false;
    if (rec.dented) { rec.mesh.geometry = rec.srcGeo; rec.dented.geo.dispose(); rec.dented = null; }
  }
  for (const name in S.parts) {
    const p = S.parts[name];
    if (p.obj.parent !== p.parent) p.parent.add(p.obj);
    p.obj.position.copy(p.pos); p.obj.quaternion.copy(p.quat); p.obj.scale.copy(p.scale); p.obj.visible = true;
    p.dmg = 0; p.stage = 0; p.hinge = null;
  }
  S.debris.length = 0; S.shards.clear(); S.smoke.clear(); S.bay.visible = false;
  S.zones.front = S.zones.rear = S.zones.left = S.zones.right = 0;
  S.pullAcc = 0; S.pull = 0; S.power = 1; S.car.power = 1; S.car.pull = 0;
  S.cool = S.landCool = S.shake = S.smokeCarry = 0; S.prevVx = S.car.vx; S.prevVz = S.car.vz;
  showLevel();
}

function update(dt, ctx) {
  if (!S) return;
  const { car, camera } = ctx, time = ctx.env.time;
  S.cool = Math.max(0, S.cool - dt); S.landCool = Math.max(0, S.landCool - dt); S.clock += dt;
  S.prevVx = car.vx; S.prevVz = car.vz;
  car.power = S.power; car.pull = S.pull;
  updateDebris(dt); updateHinges(dt); S.shards.update(dt, ctx.terrain.height);
  S.bay.visible = !!S.parts.hood?.stage;
  // capot soulevé devant la vue capot (view.js) : la caméra monte, en douceur
  car.hoodLift = (car.hoodLift || 0) + ((S.parts.hood?.stage === 1 ? 1 : 0) - (car.hoodLift || 0)) * Math.min(1, dt * 4);

  // phares éteints : main.js règle l'intensité à chaque image, avant les modules
  if (S.spots.length === 2) {
    if (S.parts.headlight_L?.stage) S.spots[0].intensity = 0;
    if (S.parts.headlight_R?.stage) S.spots[1].intensity = 0;
  }

  // vapeur du capot dès que l'avant est bien touché ; plus épaisse et plus sombre quand le moteur souffre
  const smoke = S.smoke, bad = clamp((0.75 - S.power) / 0.4, 0, 1), front = S.zones.front;
  smoke.uniforms.uTime.value = time;
  if (smoke.points.visible && time > smoke.until) smoke.points.visible = false;
  const day = ctx.sky?.daylight ?? 1;
  smoke.uniforms.uCol.value.setScalar((0.1 + 0.62 * day) * (1 - 0.7 * bad));
  if (front >= 0.45 || S.power < 0.75) {
    S.smokeCarry += dt * (5 + 4 * Math.min(1, front) + 14 * bad) * (ctx.reduced ? 0.35 : 1);
    while (S.smokeCarry >= 1) {
      S.smokeCarry -= 1;
      _v.set((Math.random() - 0.5) * 0.8, 0.9, 1.45).applyEuler(car.model.rotation).add(car.model.position);
      smoke.spawn(time, _v, car.vx * 0.55, car.vz * 0.55, 0.46 + 0.14 * bad, 0.9 + Math.random() * 0.7);
    }
  }

  // secousse de caméra (main.js replace la caméra à chaque image : rien ne s'accumule)
  if (S.shake > 0.002) {
    S.shake *= Math.exp(-7 * dt);
    if (!ctx.state?.cameraOverride) {
      const t = S.clock, k = S.shake;
      camera.position.x += Math.sin(t * 61) * k * 0.45; camera.position.y += Math.sin(t * 47 + 1) * k * 0.4;
      camera.rotateZ(Math.sin(t * 53) * k * 0.07);
    }
  }

  if (S.warm.frames > 0) warmStep(time); // en dernier : passe outre les visibilités réglées plus haut
}

export default {
  name: 'damage',
  init(ctx) {
    setup(ctx);
    ctx.on('impact', onImpact); ctx.on('landing', onLanding); ctx.on('reset', repair); ctx.on('tier', armWarmup);
    window.__damage = () => this.state(); // lecture seule, pour les essais
  },
  update,
  dispose() {
    if (!S) return;
    repair(); S.alive = false; // ctx n'a pas de « off » : les écouteurs restants ne font plus rien
    S.ctx.scene.remove(S.shards.mesh, S.smoke.points); S.shards.dispose(); S.smoke.dispose();
    S.crackTex.dispose(); S.crackMat.dispose(); S.deadHead.dispose(); S.deadTail.dispose(); S.inner.dispose(); disposeEngineBay(S.bay);
    S.ui.el.remove(); S.ui.style.remove();
    S.ctx.scene.remove(S.warm.group); S.warm.geo.dispose();
    S = null; delete window.__damage;
  },
  state() {
    // gap : écart entre le point le plus bas de la pièce et son appui (0 = posée ; > 0 en l'air ; < 0 enfoncée)
    return S && { zones: { ...S.zones }, power: S.power, pull: S.pull, debris: S.debris.length, parts: Object.fromEntries(Object.entries(S.parts).filter(([, p]) => p.stage).map(([n, p]) => [n, p.stage])),
      fallen: S.debris.map((d) => ({ name: d.part.name, state: d.body.state, x: d.body.pos.x, y: d.body.pos.y, z: d.body.pos.z, gap: -liftOf(d.body, S.world, d.body.all) })) };
  },
};
