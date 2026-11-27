// Casse de la voiture : bosses et rayures, optiques et vitres brisées, pièces qui pendent puis tombent, fumée, effet sur la conduite.
//
// Écoute : 'impact' { strength 0..1, x, z } (x, z : point de contact monde ; s'il vaut le centre de la voiture, le côté est
//   déduit de l'obstacle voisin puis du changement de vitesse), 'landing' { strength }, 'reset' (réparation complète).
// Écrit pour la physique : car.power (1 neuf .. 0.35) et car.pull (-1..1, positif = tire à gauche, même signe que inp.steer).
//
// Repères : les pièces du GLB n'ont qu'une translation et une échelle uniforme (attributs quantifiés int16). Tout se calcule dans
// le repère « carrosserie » (parent des pièces : +z avant, +x gauche, y haut). On ne déforme jamais la géométrie d'origine mais
// une copie Float32, faite à la première bosse ; la réparation remet l'originale et libère la copie.
import * as THREE from 'three';

const HX = 0.98, HZ = 2.3; // demi-encombrement de la carrosserie (m)
const MIN_HIT = 0.17;      // en dessous (~2,4 m/s), rien
const COOLDOWN = 0.4;      // s : un même choc peut être signalé plusieurs images de suite
const MAX_DENT = 0.22;     // déplacement cumulé maximal d'un sommet (m)
const CRUSH = 0.9;         // profondeur sur laquelle une bosse s'amortit (m) ; > MAX_DENT : les tôles superposées ne se croisent pas
const MAX_DEBRIS = 6, SHARDS = 220, SMOKE = 90;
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
  hood: { kind: 'lid', reach: 0.8, link: { front: 0.6 }, a: 0.5, b: 1.55, open: -0.13, hinge: 'min', fly: 3.5 },
  trunk: { kind: 'lid', reach: 0.8, link: { rear: 0.6 }, a: 0.55, b: 1.65, open: 0.2, hinge: 'max', fly: 2.5 },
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

// Bruit continu : les sommets confondus de deux pièces bougent ensemble (pas de fente qui s'ouvre au hasard).
const noise = (x, y, z) => Math.sin(x * 7.3 + y * 3.1 + z * 2.7) * Math.sin(y * 8.9 - z * 6.1 + x * 3.3);

// ---------------------------------------------------------------- Géométrie
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const _e = new THREE.Euler(), _m = new THREE.Matrix4(), _s = new THREE.Vector3(), _col = new THREE.Color(), UP = new THREE.Vector3(0, 1, 0);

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

// Déplacement d'un point par un choc : fort sur la face touchée, amorti vers l'intérieur (s) et sur les côtés (lat).
export function dentWeight(hit, y, R, px, py, pz) {
  const ex = px - hit.x, ey = py - y, ez = pz - hit.z, s = ex * hit.nx + ez * hit.nz;
  const lat = Math.hypot(ex - s * hit.nx, ey * 0.8, ez - s * hit.nz);
  if (lat >= R || s >= CRUSH) return 0;
  const w = 1 - lat / R;
  return w * w * (3 - 2 * w) * (1 - Math.max(0, s) / CRUSH);
}

// Bosse : les sommets proches du point touché sont repoussés vers l'intérieur, un peu froissés et salis.
function dent(rec, hit, y, R, depth) {
  if (rec.box.distanceToPoint(_v.set(hit.x, y, hit.z)) > R + CRUSH) return;
  makeDeformable(rec);
  const { geo, car, rest, normals } = rec.dented, pos = geo.attributes.position, col = rec.paint ? geo.attributes.color : null;
  let touched = false;
  for (let i = 0; i < pos.count; i++) {
    const k = i * 3, rx = rest[k], ry = rest[k + 1], rz = rest[k + 2], w = dentWeight(hit, y, R, rx, ry, rz);
    if (w <= 0.001) continue;
    const n1 = noise(rx, ry, rz), n2 = noise(rz * 1.3, rx * 1.3, ry * 1.3), push = depth * w * (1 + 0.28 * n1);
    let dx = car[k] - rx + hit.nx * push, dy = car[k + 1] - ry + depth * w * 0.16 * n2, dz = car[k + 2] - rz + hit.nz * push;
    const len = Math.hypot(dx, dy, dz);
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
  pos.needsUpdate = true; if (col) col.needsUpdate = true;
  if (normals) { // normales recalculées là où la tôle a bougé, d'origine ailleurs (les arêtes du modèle sont conservées)
    geo.computeVertexNormals();
    const nor = geo.attributes.normal.array;
    for (let i = 0; i < pos.count; i++) {
      const k = i * 3, t = Math.min(1, Math.hypot(car[k] - rest[k], car[k + 1] - rest[k + 1], car[k + 2] - rest[k + 2]) / 0.03);
      for (let c = 0; c < 3; c++) nor[k + c] = normals[k + c] * (1 - t) + nor[k + c] * t;
    }
    geo.attributes.normal.needsUpdate = true;
  }
  geo.computeBoundingSphere(); geo.computeBoundingBox();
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
  spawn(p, vx, vy, vz, color) {
    const i = this.i, k = i * 3; this.i = (i + 1) % SHARDS;
    this.P[k] = p.x; this.P[k + 1] = p.y; this.P[k + 2] = p.z;
    this.V[k] = vx + (Math.random() - 0.5) * 3; this.V[k + 1] = vy + Math.random() * 2.2; this.V[k + 2] = vz + (Math.random() - 0.5) * 3;
    this.R[k] = Math.random() * 6; this.R[k + 1] = Math.random() * 6; this.R[k + 2] = Math.random() * 6;
    this.S[i] = 0.025 + Math.random() * 0.05; this.life[i] = 7 + Math.random() * 5;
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
  spawn(time, p, vx, vz, dark) {
    const i = this.i, k = i * 3; this.i = (i + 1) % SMOKE;
    this.P[k] = p.x + (Math.random() - 0.5) * 0.25; this.P[k + 1] = p.y; this.P[k + 2] = p.z + (Math.random() - 0.5) * 0.25;
    this.V[k] = vx + (Math.random() - 0.5) * 0.4; this.V[k + 1] = 0.5 + Math.random() * 0.5; this.V[k + 2] = vz + (Math.random() - 0.5) * 0.4;
    this.T[k] = time; this.T[k + 1] = 1.8 + Math.random() * 1.2; this.T[k + 2] = dark;
    for (let a = 0; a < 3; a++) this.attrs[a].needsUpdate = true;
    this.until = time + this.T[k + 1]; this.points.visible = true;
  }
  dispose() { this.points.geometry.dispose(); this.points.material.dispose(); }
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
    crackTex, crackMat: new THREE.MeshStandardMaterial({ map: crackTex, transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.35, emissive: '#ffffff', emissiveMap: crackTex, emissiveIntensity: 0.08, polygonOffset: true, polygonOffsetFactor: -2 }),
    deadHead: new THREE.MeshStandardMaterial({ color: '#17191b', roughness: 0.75, metalness: 0.5, flatShading: true }),
    deadTail: new THREE.MeshStandardMaterial({ color: '#1a0304', roughness: 0.7, metalness: 0.3, flatShading: true }),
    shards: new Shards(), smoke: new Smoke(ctx.dust?.uniforms.uScale ?? { value: 600 }),
    // projecteurs des phares créés par main.js : [gauche, droit]
    spots: scene.children.filter((o) => o.isSpotLight && o.color.getHex() === 0xfff0d0).slice(0, 2),
    ui: makeUi(), alive: true,
  };
  scene.add(S.shards.mesh, S.smoke.points);
  car.power = 1; car.pull = 0;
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

// La pièce quitte la voiture et devient un débris.
function detach(part, up = 2) {
  if (part.stage >= 9 || !part.obj.parent) return;
  const { car, ctx } = S;
  part.stage = 9; part.hinge = null;
  car.model.updateMatrixWorld(true);
  ctx.scene.attach(part.obj);
  _v.subVectors(part.obj.position, car.model.position).setY(0).normalize();
  const size = part.local.getSize(new THREE.Vector3()).multiply(part.obj.scale);
  const thin = size.x <= size.y && size.x <= size.z ? 0 : size.y <= size.z ? 1 : 2;
  S.debris.push({
    part, obj: part.obj, thin: new THREE.Vector3().setComponent(thin, 1), rest: 0, bounces: 0,
    vel: new THREE.Vector3(car.vx * 0.55 + _v.x * 2.2, up + Math.random() * 1.2, car.vz * 0.55 + _v.z * 2.2),
    spin: new THREE.Vector3((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 8),
  });
  if (S.debris.length > MAX_DEBRIS) S.debris.shift().obj.visible = false;
  play('metal_fall', 0.6);
}

function updateDebris(dt) {
  const { terrain } = S.ctx;
  for (let n = 0; n < S.debris.length; n++) {
    const d = S.debris[n];
    if (d.rest > 1.5) continue;
    const o = d.obj, { min, max } = d.part.local;
    d.vel.y -= 9.81 * dt; o.position.addScaledVector(d.vel, dt);
    const w = d.spin.length();
    if (w > 0.01) o.quaternion.premultiply(_q.setFromAxisAngle(_v.copy(d.spin).divideScalar(w), w * dt));
    let low = Infinity;
    for (let i = 0; i < 8; i++) {
      _v.set(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z).multiply(o.scale).applyQuaternion(o.quaternion);
      if (_v.y < low) low = _v.y;
    }
    const h = terrain.height(o.position.x, o.position.z);
    if (o.position.y + low > h + 0.02) { d.rest = 0; continue; }
    o.position.y = h - low;
    if (d.vel.y < -1.6) {
      if (d.bounces++ < 2) play('metal_fall', Math.min(0.6, -d.vel.y / 10), 1.1);
      d.vel.y *= -0.32; d.vel.x *= 0.7; d.vel.z *= 0.7; d.spin.multiplyScalar(0.6);
    } else {
      d.vel.y = 0;
      const f = Math.exp(-4 * dt); d.vel.x *= f; d.vel.z *= f; d.spin.multiplyScalar(Math.exp(-7 * dt));
      // se couche à plat sur la pente (face la plus large au sol)
      const eps = 0.4, gx = (terrain.height(o.position.x + eps, o.position.z) - h) / eps, gz = (terrain.height(o.position.x, o.position.z + eps) - h) / eps;
      _v.copy(d.thin).applyQuaternion(o.quaternion); _w.set(-gx, 1, -gz).normalize(); if (_v.dot(_w) < 0) _w.negate();
      _q2.setFromUnitVectors(_v, _w); _q.identity().slerp(_q2, 1 - Math.exp(-5 * dt)); o.quaternion.premultiply(_q);
      d.rest = Math.hypot(d.vel.x, d.vel.z) < 0.15 ? d.rest + dt : 0;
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
  const shake = Math.min(1, Math.abs(car.speed) / 14);
  for (const name in parts) {
    const part = parts[name], h = part.hinge;
    if (!h || (shake < 0.02 && Math.abs(h.a) < 0.002 && Math.abs(h.v) < 0.02)) continue;
    h.v += (-70 * h.a - 4 * h.v + (Math.random() - 0.5) * shake * h.loose * 160) * dt;
    h.a = clamp(h.a + h.v * dt, -h.loose, h.loose);
    poseHinge(part);
  }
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
  part.stage = 1;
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

// Applique un choc : bosse, dégâts des pièces voisines, retours.
function damageAt(hit, strength, y = 0.62) {
  const sev = severity(strength);
  if (!sev) return;
  S.zones[hit.zone] += sev;
  if (hit.zone !== 'rear') S.pullAcc = clamp(S.pullAcc + (sev * hit.x) / HX, -2, 2);
  const R = 0.65 + 0.45 * strength, depth = 0.04 + 0.13 * strength;
  for (const rec of S.meshes) if (rec.part.stage < 9) dent(rec, hit, y, R, depth);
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
  const s = clamp(+data?.strength || 0, 0, 1);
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
    rec.mesh.material = rec.srcMat;
    if (rec.dented) { rec.mesh.geometry = rec.srcGeo; rec.dented.geo.dispose(); rec.dented = null; }
  }
  for (const name in S.parts) {
    const p = S.parts[name];
    if (p.obj.parent !== p.parent) p.parent.add(p.obj);
    p.obj.position.copy(p.pos); p.obj.quaternion.copy(p.quat); p.obj.scale.copy(p.scale); p.obj.visible = true;
    p.dmg = 0; p.stage = 0; p.hinge = null;
  }
  S.debris.length = 0; S.shards.clear(); S.smoke.clear();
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

  // phares éteints : main.js règle l'intensité à chaque image, avant les modules
  if (S.spots.length === 2) {
    if (S.parts.headlight_L?.stage) S.spots[0].intensity = 0;
    if (S.parts.headlight_R?.stage) S.spots[1].intensity = 0;
  }

  // fumée du capot : plus épaisse et plus sombre quand le moteur souffre
  const smoke = S.smoke, bad = clamp((0.75 - S.power) / 0.4, 0, 1);
  smoke.uniforms.uTime.value = time;
  if (smoke.points.visible && time > smoke.until) smoke.points.visible = false;
  if (S.power < 0.75) {
    S.smokeCarry += dt * (6 + 16 * bad) * (ctx.reduced ? 0.35 : 1);
    while (S.smokeCarry >= 1) {
      S.smokeCarry -= 1;
      _v.set((Math.random() - 0.5) * 0.7, 0.88, 1.45).applyEuler(car.model.rotation).add(car.model.position);
      smoke.spawn(time, _v, car.vx * 0.35, car.vz * 0.35, 0.22 + 0.22 * bad);
    }
    const day = ctx.sky?.daylight ?? 1;
    smoke.uniforms.uCol.value.setScalar((0.06 + 0.42 * day) * (1 - 0.55 * bad));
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
}

export default {
  name: 'damage',
  init(ctx) {
    setup(ctx);
    ctx.on('impact', onImpact); ctx.on('landing', onLanding); ctx.on('reset', repair);
    window.__damage = () => this.state(); // lecture seule, pour les essais
  },
  update,
  dispose() {
    if (!S) return;
    repair(); S.alive = false; // ctx n'a pas de « off » : les écouteurs restants ne font plus rien
    S.ctx.scene.remove(S.shards.mesh, S.smoke.points); S.shards.dispose(); S.smoke.dispose();
    S.crackTex.dispose(); S.crackMat.dispose(); S.deadHead.dispose(); S.deadTail.dispose();
    S.ui.el.remove(); S.ui.style.remove();
    S = null; delete window.__damage;
  },
  state() {
    return S && { zones: { ...S.zones }, power: S.power, pull: S.pull, debris: S.debris.length, parts: Object.fromEntries(Object.entries(S.parts).filter(([, p]) => p.stage).map(([n, p]) => [n, p.stage])) };
  },
};
