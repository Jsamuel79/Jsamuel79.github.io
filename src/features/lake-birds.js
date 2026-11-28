// Lac : canards (colvert mâle et femelle) et cygnes modelés en code (sections lissées, cou en tube effilé),
// instanciés (corps + tête-cou, deux appels de dessin par variété ; un seul pour les petits), et leur nage. Deux familles
// (cane et canetons, cygne et cygneaux) et un couple restent près du joueur : autour du ponton, ou à distance de la barque.
// La voiture qui charge dans les hauts-fonds les fait éclater (hit, pop.js) ; ils reviennent plus tard ailleurs (revive).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { pierNearest, PIER } from './lake-logic.js';
import { pierPoint, pierCoords } from './lake-layout.js';
import { gapTo } from './animals-brain.js';
import { RETRY, PATIENCE, respawnDelay } from './pop-logic.js';

const C = (h) => new THREE.Color(h);
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const grain = (x, y, z) => { const s = Math.sin(x * 311.7 + y * 127.1 + z * 521.9) * 43758.5453; return s - Math.floor(s); };

function geometry(pos, col, idx) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
const catmull = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);

// Volume par sections le long de Z. stations : [z, demi-largeur, y du centre, haut, bas]. color(p, up) -> THREE.Color.
function loft(stations, color, { sub = 3, ring = 14, x = 0 } = {}) {
  const pos = [], col = [], idx = [], rows = [], at = (i) => stations[Math.max(0, Math.min(stations.length - 1, i))];
  for (let i = 0; i < stations.length - 1; i++) {
    for (let k = 0; k < sub + (i === stations.length - 2 ? 1 : 0); k++) {
      const t = k / sub;
      rows.push([0, 1, 2, 3, 4].map((j) => catmull(at(i - 1)[j], at(i)[j], at(i + 1)[j], at(i + 2)[j], t)));
    }
  }
  const p = new THREE.Vector3();
  for (const [z, w, cy, top, bot] of rows) {
    for (let k = 0; k < ring; k++) {
      const a = (k / ring) * Math.PI * 2, s = Math.sin(a), c = Math.cos(a);
      p.set(x + Math.max(0, w) * c, cy + Math.max(0, s > 0 ? top : bot) * s, z);
      pos.push(p.x, p.y, p.z); const cc = color(p, s); col.push(cc.r, cc.g, cc.b);
    }
  }
  for (let r = 0; r < rows.length - 1; r++) for (let k = 0; k < ring; k++) {
    const a = r * ring + k, b = r * ring + ((k + 1) % ring), c = a + ring, d = b + ring;
    idx.push(a, b, c, b, d, c);
  }
  return geometry(pos, col, idx);
}
// Tube de rayon variable le long d'une courbe (cou).
function neck(points, r0, r1, color, seg = 14, ring = 10) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const frames = curve.computeFrenetFrames(seg, false), pos = [], col = [], idx = [], p = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i <= seg; i++) {
    const t = i / seg, r = r0 + (r1 - r0) * smooth(0, 0.75, t);
    curve.getPointAt(t, c);
    for (let k = 0; k < ring; k++) {
      const a = (k / ring) * Math.PI * 2;
      p.copy(c).addScaledVector(frames.normals[i], Math.cos(a) * r).addScaledVector(frames.binormals[i], Math.sin(a) * r);
      pos.push(p.x, p.y, p.z); const cc = color(p, t); col.push(cc.r, cc.g, cc.b);
    }
  }
  for (let i = 0; i < seg; i++) for (let k = 0; k < ring; k++) {
    const a = i * ring + k, b = i * ring + ((k + 1) % ring), d = a + ring, e = b + ring;
    idx.push(a, b, d, b, e, d);
  }
  return geometry(pos, col, idx);
}
function dot(r, x, y, z, color, sx = 1, sy = 1, sz = 1) {
  const g = new THREE.SphereGeometry(r, 8, 6); g.deleteAttribute('uv'); g.scale(sx, sy, sz); g.translate(x, y, z);
  const n = g.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = color.r; col[i * 3 + 1] = color.g; col[i * 3 + 2] = color.b; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
function merge(list) { const g = mergeGeometries(list); for (const p of list) p.dispose(); return g; }

// ---------------------------------------------------------------- Canard colvert (environ 55 cm)
function duck(male) {
  const out = new THREE.Color();
  const body = male
    ? { flank: C('#a9a49a'), back: C('#6b5e50'), chest: C('#4e2418'), rear: C('#0e0f12'), tail: C('#e8e6e0'), wing: C('#7d7468'), tip: C('#3a342e') }
    : { flank: C('#9a7448'), back: C('#5a3f26'), chest: C('#8a6238'), rear: C('#6e5032'), tail: C('#c9b58f'), wing: C('#6f5030'), tip: C('#3d2a1a') };
  const speckle = (c, p) => { out.copy(c); if (!male) out.multiplyScalar(0.7 + 0.6 * grain(Math.round(p.x * 60), Math.round(p.y * 60), Math.round(p.z * 45))); return out; };
  const hull = loft([
    [-0.31, 0.004, 0.105, 0.004, 0.004], [-0.25, 0.048, 0.08, 0.026, 0.034], [-0.16, 0.095, 0.052, 0.066, 0.088], [-0.04, 0.122, 0.045, 0.092, 0.11],
    [0.08, 0.118, 0.045, 0.09, 0.11], [0.17, 0.088, 0.056, 0.074, 0.096], [0.225, 0.045, 0.07, 0.045, 0.062], [0.245, 0.003, 0.074, 0.003, 0.003],
  ], (p, up) => {
    const c = body.flank.clone().lerp(body.back, smooth(0.55, 0.95, up));
    c.lerp(body.chest, smooth(0.09, 0.13, p.z)).lerp(body.rear, smooth(-0.16, -0.19, p.z));
    c.lerp(body.tail, smooth(-0.235, -0.25, p.z));
    return speckle(c, p);
  }, { sub: 4, ring: 16 });
  const wing = (s) => loft([
    [-0.262, 0.003, 0.112, 0.003, 0.003], [-0.19, 0.017, 0.108, 0.022, 0.02], [-0.07, 0.026, 0.09, 0.045, 0.04], [0.05, 0.026, 0.082, 0.042, 0.04], [0.12, 0.003, 0.082, 0.004, 0.004],
  ], (p) => {
    const c = body.wing.clone().lerp(body.tip, smooth(-0.14, -0.24, p.z));
    if (p.z > -0.12 && p.z < -0.04 && p.y < 0.088) c.set('#2c3fae'); // miroir de l'aile
    return speckle(c, p);
  }, { x: s * 0.093, ring: 10 });

  // tête et cou, origine au pied du cou
  const green = C('#0f4a30'), white = C('#eeeae0'), brown = body.chest, face = male ? green : C('#a07c52'), crown = male ? green : C('#4a3320');
  const bill = male ? C('#d9a814') : C('#c8791f');
  const tube = neck([[0, -0.02, -0.035], [0, 0.045, 0.018], [0, 0.105, 0.03], [0, 0.145, 0.045]], 0.056, 0.031, (p) => {
    if (!male) return speckle(body.chest.clone().lerp(face, smooth(0.01, 0.07, p.y)), p);
    return p.y < 0.052 ? brown : p.y < 0.067 ? white : green;
  });
  const head = loft([
    [-0.004, 0.003, 0.15, 0.003, 0.003], [0.012, 0.03, 0.152, 0.03, 0.028], [0.045, 0.041, 0.156, 0.042, 0.035], [0.08, 0.035, 0.155, 0.036, 0.03], [0.105, 0.022, 0.148, 0.02, 0.019], [0.115, 0.004, 0.146, 0.004, 0.004],
  ], (p, up) => {
    const c = face.clone().lerp(crown, smooth(0.5, 0.9, up));
    if (!male && Math.abs(p.y - 0.164) < 0.007 && p.z > 0.03) c.set('#2e2014'); // trait sombre à travers l'œil
    return male ? c : speckle(c, p);
  });
  const beak = loft([
    [0.095, 0.018, 0.147, 0.016, 0.013], [0.125, 0.019, 0.14, 0.01, 0.008], [0.155, 0.018, 0.135, 0.006, 0.005], [0.172, 0.012, 0.134, 0.004, 0.003], [0.178, 0.002, 0.134, 0.001, 0.001],
  ], () => bill, { ring: 8 });
  const eye = C('#050505');
  return {
    body: merge([hull, wing(1), wing(-1)]),
    head: merge([tube, head, beak, dot(0.0065, 0.036, 0.167, 0.072, eye), dot(0.0065, -0.036, 0.167, 0.072, eye)]),
    pivot: new THREE.Vector3(0, 0.082, 0.17),
  };
}
// ---------------------------------------------------------------- Cygne tuberculé (environ 1,35 m)
function swan() {
  const white = C('#f4f3ee'), shade = C('#dcdbd6'), orange = C('#e0661a'), black = C('#101010');
  const plume = (p, up) => white.clone().lerp(shade, smooth(0.2, -0.5, up) * 0.8 + 0.12 * grain(Math.round(p.x * 25), Math.round(p.y * 40), Math.round(p.z * 14)));
  const hull = loft([
    [-0.74, 0.004, 0.3, 0.004, 0.004], [-0.62, 0.06, 0.235, 0.04, 0.055], [-0.45, 0.16, 0.15, 0.12, 0.16], [-0.2, 0.25, 0.1, 0.18, 0.22],
    [0.08, 0.265, 0.09, 0.18, 0.22], [0.28, 0.22, 0.09, 0.155, 0.21], [0.42, 0.13, 0.11, 0.11, 0.16], [0.5, 0.05, 0.13, 0.06, 0.08], [0.52, 0.003, 0.135, 0.003, 0.003],
  ], plume, { sub: 4, ring: 18 });
  const wing = (s) => loft([
    [-0.7, 0.004, 0.33, 0.004, 0.004], [-0.52, 0.035, 0.31, 0.055, 0.05], [-0.28, 0.065, 0.24, 0.13, 0.1], [-0.02, 0.072, 0.205, 0.13, 0.11], [0.18, 0.055, 0.17, 0.095, 0.09], [0.31, 0.004, 0.165, 0.004, 0.004],
  ], plume, { x: s * 0.17, ring: 10, sub: 3 });
  const tube = neck([[0, -0.07, -0.09], [0, 0.06, 0.1], [0, 0.2, 0.16], [0, 0.36, 0.1], [0, 0.5, 0.07], [0, 0.59, 0.11], [0, 0.605, 0.17]], 0.105, 0.035, () => white, 22);
  const head = loft([
    [0.13, 0.003, 0.6, 0.003, 0.003], [0.15, 0.036, 0.603, 0.036, 0.034], [0.19, 0.046, 0.6, 0.044, 0.038], [0.235, 0.036, 0.588, 0.034, 0.032], [0.262, 0.022, 0.578, 0.022, 0.022], [0.27, 0.003, 0.576, 0.003, 0.003],
  ], (p) => (p.z > 0.232 && p.y > 0.57 && Math.abs(p.x) > 0.008 ? black : white));
  const beak = loft([
    [0.235, 0.025, 0.584, 0.025, 0.022], [0.285, 0.022, 0.562, 0.018, 0.015], [0.335, 0.016, 0.538, 0.011, 0.009], [0.365, 0.01, 0.524, 0.007, 0.005], [0.374, 0.002, 0.52, 0.001, 0.001],
  ], (p) => (p.z > 0.352 ? black : orange), { ring: 8 });
  return {
    body: merge([hull, wing(1), wing(-1)]),
    head: merge([tube, head, beak, dot(0.019, 0, 0.61, 0.248, black, 0.8, 0.9, 1.1), dot(0.0075, 0.036, 0.61, 0.215, black), dot(0.0075, -0.036, 0.61, 0.215, black)]),
    pivot: new THREE.Vector3(0, 0.17, 0.37),
  };
}

// ---------------------------------------------------------------- Petits : caneton (duvet jaune, dos brun), cygneau (gris)
function chick({ down, back, bill }) {
  const hull = loft([
    [-0.12, 0.004, 0.05, 0.004, 0.004], [-0.08, 0.045, 0.036, 0.035, 0.04], [0, 0.066, 0.032, 0.055, 0.055], [0.07, 0.05, 0.038, 0.046, 0.048], [0.11, 0.004, 0.052, 0.004, 0.004],
  ], (p, up) => down.clone().lerp(back, smooth(0.35, 0.85, up)), { sub: 2, ring: 10 });
  const head = loft([
    [0.035, 0.004, 0.103, 0.004, 0.004], [0.055, 0.032, 0.103, 0.036, 0.034], [0.09, 0.043, 0.106, 0.043, 0.042], [0.125, 0.028, 0.102, 0.028, 0.028], [0.14, 0.004, 0.098, 0.004, 0.004],
  ], (p, up) => down.clone().lerp(back, smooth(0.6, 0.95, up)), { sub: 2, ring: 10 });
  const beak = loft([[0.13, 0.016, 0.094, 0.01, 0.008], [0.155, 0.012, 0.091, 0.005, 0.004], [0.17, 0.002, 0.09, 0.001, 0.001]], () => bill, { sub: 2, ring: 8 });
  const nape = dot(0.034, 0, 0.078, 0.062, down, 1, 1.1, 1.1); // le cou, trapu
  const eye = C('#050505');
  return { body: merge([hull, nape, head, beak, dot(0.0055, 0.037, 0.116, 0.1, eye), dot(0.0055, -0.037, 0.116, 0.1, eye)]) };
}

// ---------------------------------------------------------------- Nage
const KINDS = {
  drake: { make: () => duck(true), cruise: 0.34, flee: 1.5, turn: 1.8, size: 0.7, scare: 4.2, scale: 1.3, sound: 'duck' },
  hen: { make: () => duck(false), cruise: 0.36, flee: 1.5, turn: 2.0, size: 0.65, scare: 4.2, scale: 1.22, sound: 'duck' },
  swan: { make: swan, cruise: 0.3, flee: 1.2, turn: 0.9, size: 1.7, scare: 5.5, scale: 1.16, sound: 'swan' },
  duckling: { make: () => chick({ down: C('#f2cc45'), back: C('#6e4c1e'), bill: C('#b5652a') }), cruise: 0.4, flee: 1.6, turn: 4, size: 0.3, scare: 3.4, scale: 1.25, chick: true },
  cygnet: { make: () => chick({ down: C('#a39c90'), back: C('#6e675c'), bill: C('#2c2a28') }), cruise: 0.36, flee: 1.3, turn: 3, size: 0.42, scare: 4, scale: 1.5, chick: true },
};
// variété, angle autour du lac (degrés), recul depuis la berge (m) ; follow : rang de celui qu'il suit ; visit : reste près du joueur
const young = (kind, first, n) => Array.from({ length: n }, (_, i) => [kind, 0, 0, { follow: first + i }]);
export const FLOCK = [
  ['drake', 96, 9, { visit: true }], ['hen', 95, 10, { follow: 0 }], ['drake', 128, 7], ['hen', 131, 8, { follow: 2 }], ['drake', 200, 9], ['hen', 330, 8], ['drake', 20, 11],
  ['swan', 84, 16], ['swan', 80, 19, { follow: 7 }], ['swan', 285, 12],
  ['hen', 122, 9, { visit: true }], ...young('duckling', 10, 5),
  ['swan', 88, 12, { visit: true }], ...young('cygnet', 16, 3),
];

export function makeBirds(geo, { reduced = false, rnd = Math.random } = {}) {
  const group = new THREE.Group(); group.name = 'lake-birds';
  const { LAKE, WATER_Y } = geo;
  // plumage mat : éclairage de Lambert (le PBR coûtait des images face au lac), avec le même léger voile gris que le ponton
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => { shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb = diffuseColor.rgb * 1.03 + vec3(0.008, 0.009, 0.012);'); };
  const bounds = new THREE.Sphere(new THREE.Vector3(LAKE.x, WATER_Y, LAKE.z), LAKE.r + 8);
  const kinds = {};
  for (const [name, k] of Object.entries(KINDS)) {
    const n = FLOCK.filter((f) => f[0] === name).length, model = k.make();
    const meshes = [model.body, model.head].filter(Boolean).map((g) => {
      const m = new THREE.InstancedMesh(g, material, n); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      // pas d'ombre portée : l'eau n'en reçoit pas, les redessiner dans la carte d'ombre ne se voyait nulle part
      m.boundingSphere = bounds; group.add(m); return m;
    });
    kinds[name] = { ...k, meshes, pivot: model.pivot, n: 0 };
  }
  const birds = FLOCK.map(([name, deg, back, opts = {}]) => {
    const a = (deg * Math.PI) / 180, r = geo.shoreR(a) - back, k = kinds[name];
    return {
      name, k, index: k.n++, x: LAKE.x + Math.cos(a) * r, z: LAKE.z + Math.sin(a) * r, yaw: rnd() * 6.28, speed: 0, tx: 0, tz: 0, retarget: 0,
      phase: rnd() * 6.28, head: 0, headT: 0, dip: 0, dipT: 4 + rnd() * 10, call: k.sound ? rnd() * 20 : Infinity, scared: false, gone: 0, tries: 0, mate: null, visit: !!opts.visit, follow: opts.follow,
    };
  });
  for (const b of birds) {
    if (b.follow === undefined) continue;
    b.mate = birds[b.follow];
    if (b.k.chick) { b.yaw = b.mate.yaw; b.x = b.mate.x - Math.sin(b.yaw) * 0.55; b.z = b.mate.z - Math.cos(b.yaw) * 0.55; } // en file derrière
  }

  const pierEnd = pierPoint(geo, PIER.len + 1, 0);
  let player = null; // la barque, quand elle est occupée
  const fine = (x, z) => geo.depth(x, z) > 0.7 && pierNearest(geo.pier, x, z).d > PIER.half + 2;
  function target(b) {
    // ceux qui restent près du joueur : devant la barque à quelques mètres, ou autour du bout du ponton
    if (b.visit) for (let i = 0; i < 12; i++) {
      const a = player ? player.yaw + (rnd() - 0.5) * 2.6 : rnd() * 6.28, d = player ? 5.5 + rnd() * 4.5 : 3 + rnd() * 7;
      const from = player || pierEnd, x = from.x + Math.sin(a) * d, z = from.z + Math.cos(a) * d;
      if (fine(x, z)) { b.tx = x; b.tz = z; return; }
    }
    for (let i = 0; i < 12; i++) {
      const x = b.x + (rnd() - 0.5) * 22, z = b.z + (rnd() - 0.5) * 22;
      if (fine(x, z)) { b.tx = x; b.tz = z; return; }
    }
    b.tx = LAKE.x + (rnd() - 0.5) * 20; b.tz = LAKE.z + (rnd() - 0.5) * 20;
  }
  const m = new THREE.Matrix4(), mh = new THREE.Matrix4(), q = new THREE.Quaternion(), qh = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);

  // boat : { x, z } ou null ; wave : hauteur de vague (x, z) ; hooks : { call(bird), wake(bird) }
  function update(dt, time, boat, wave, hooks = {}) {
    player = boat;
    for (const b of birds) {
      if (b.gone) continue;
      const k = b.k;
      if (b.visit && boat && Math.hypot(b.tx - boat.x, b.tz - boat.z) > 14) b.retarget = 0; // la barque est partie : on la rejoint
      if ((b.retarget -= dt) <= 0 || Math.hypot(b.tx - b.x, b.tz - b.z) < 1) { target(b); b.retarget = b.visit ? 3 + rnd() * 6 : 6 + rnd() * 12; }
      let tx = b.tx, tz = b.tz, want = k.cruise * (0.35 + 0.65 * smooth(-0.3, 0.8, Math.sin(time * 0.21 + b.phase * 3)));
      if (b.visit && boat && Math.hypot(boat.x - b.x, boat.z - b.z) > 13) want = k.cruise * 2.2;
      if (b.mate && !b.mate.gone) { // la femelle suit son compagnon, les petits se suivent en file
        const gap = k.chick ? 0.52 : k.size * 1.6;
        tx = b.mate.x - Math.sin(b.mate.yaw) * gap; tz = b.mate.z - Math.cos(b.mate.yaw) * gap;
        const d = Math.hypot(tx - b.x, tz - b.z);
        want = k.chick ? Math.min(k.flee, d * 1.4) : Math.min(k.cruise * 1.7, d * 0.35);
      }
      // de l'autre côté du ponton : on en fait le tour par le bout
      const here = pierCoords(geo, b.x, b.z), there = pierCoords(geo, tx, tz);
      if (here.side * there.side < 0 && here.s < PIER.len + 2 && there.s < PIER.len + 2) {
        const round = pierPoint(geo, PIER.len + 3.5, Math.sign(here.side) * 0.5);
        tx = round.x; tz = round.z;
        if (Math.hypot(tx - b.x, tz - b.z) < 1.6) { const over = pierPoint(geo, PIER.len + 3.5, -Math.sign(here.side) * 2.5); tx = over.x; tz = over.z; }
      }
      let dx = tx - b.x, dz = tz - b.z; const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
      for (const o of birds) {
        if (o === b || o.gone || (o.k.chick && !k.chick)) continue; // un adulte ne s'écarte pas pour un petit
        const ox = b.x - o.x, oz = b.z - o.z, d = Math.hypot(ox, oz), min = (k.size + o.k.size) * (k.chick ? 0.45 : 0.75);
        if (d < min && d > 1e-3) { const w = (1 - d / min) * 2.5; dx += (ox / d) * w; dz += (oz / d) * w; want = Math.max(want, k.cruise); }
      }
      const pn = pierNearest(geo.pier, b.x, b.z), clear = PIER.half + k.size;
      if (pn.d < clear + 0.8) { dx += pn.nx * 3; dz += pn.nz * 3; want = Math.max(want, k.cruise); }
      let turn = k.turn, scared = false;
      if (boat) {
        const ox = b.x - boat.x, oz = b.z - boat.z, d = Math.hypot(ox, oz);
        if (d < k.scare) {
          const w = 2 + 5 * (1 - d / k.scare); dx += (ox / (d || 1)) * w; dz += (oz / (d || 1)) * w;
          want = k.cruise + (k.flee - k.cruise) * smooth(k.scare, 2, d); turn = k.turn * 2.2; scared = true;
          if (d < 2.6) { b.x += (ox / (d || 1)) * (2.6 - d) * Math.min(1, dt * 6); b.z += (oz / (d || 1)) * (2.6 - d) * Math.min(1, dt * 6); }
        }
      }
      if (b.alarm > 0) { // klaxon : s'éloigne un moment de la rive d'où il vient
        b.alarm -= dt;
        const ox = b.x - b.ax, oz = b.z - b.az, d = Math.hypot(ox, oz) || 1;
        dx += (ox / d) * 6; dz += (oz / d) * 6; want = Math.max(want, k.flee); turn = k.turn * 2.2; scared = true;
      }
      // pas vers les hauts-fonds : on regarde devant soi
      if (geo.depth(b.x + Math.sin(b.yaw) * 2, b.z + Math.cos(b.yaw) * 2) < 0.45) { const cx = LAKE.x - b.x, cz = LAKE.z - b.z, l = Math.hypot(cx, cz) || 1; dx += (cx / l) * 5; dz += (cz / l) * 5; turn = Math.max(turn, k.turn * 1.8); b.retarget = 0; }
      let dy = Math.atan2(dx, dz) - b.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      const step = Math.max(-turn * dt, Math.min(turn * dt, dy)); b.yaw += step;
      b.speed += (want - b.speed) * (1 - Math.exp(-(scared ? 3 : 0.9) * dt));
      b.x += Math.sin(b.yaw) * b.speed * dt; b.z += Math.cos(b.yaw) * b.speed * dt;
      if (geo.depth(b.x, b.z) < 0.28) { const cx = LAKE.x - b.x, cz = LAKE.z - b.z, l = Math.hypot(cx, cz) || 1; b.x += (cx / l) * dt * 1.2; b.z += (cz / l) * dt * 1.2; }
      const p2 = pierNearest(geo.pier, b.x, b.z); if (p2.d < PIER.half + 0.3) { b.x = b.x + p2.nx * (PIER.half + 0.3 - p2.d); b.z += p2.nz * (PIER.half + 0.3 - p2.d); }

      if (k.sound && scared && !b.scared && b.call < 6) { hooks.call?.(b); b.call = 8 + rnd() * 6; }
      b.scared = scared;
      if ((b.call -= dt) <= 0) { b.call = 14 + rnd() * 30; hooks.call?.(b); }
      if (!k.chick && b.speed > 0.25 && (b.wake = (b.wake || 0) + dt * b.speed) > 0.45) { b.wake = 0; hooks.wake?.(b); }
      // tête : regarde autour ; de temps en temps le bec va à l'eau
      if ((b.headT -= dt) <= 0) { b.headT = 1.5 + rnd() * 4; b.headGoal = (rnd() - 0.5) * 1.3; }
      b.head += ((scared || b.speed > 0.6 ? 0 : b.headGoal || 0) - b.head) * (1 - Math.exp(-2.5 * dt));
      if ((b.dipT -= dt) <= 0) { b.dipT = 7 + rnd() * 14; b.dip = scared ? 0 : 2.2; }
      b.dip = scared ? 0 : Math.max(0, b.dip - dt);
      const peck = smooth(0, 0.5, b.dip) * smooth(2.2, 1.7, b.dip) * (b.name === 'swan' ? 0.9 : 1.15);

      const bob = reduced ? 0 : Math.sin(time * 1.9 + b.phase) * 0.006;
      p.set(b.x, WATER_Y + wave(b.x, b.z) + bob, b.z);
      e.set(reduced ? 0 : Math.sin(time * 1.3 + b.phase) * 0.012 + peck * 0.12, b.yaw, reduced ? 0 : Math.sin(time * 1.6 + b.phase * 2) * 0.02, 'YXZ');
      m.compose(p, q.setFromEuler(e), s.setScalar(k.scale));
      k.meshes[0].setMatrixAt(b.index, m);
      if (!k.meshes[1]) continue;
      qh.setFromEuler(e.set(peck, b.head * (1 - Math.min(1, peck)), 0, 'YXZ'));
      mh.compose(k.pivot, qh, one);
      k.meshes[1].setMatrixAt(b.index, mh.premultiply(m));
    }
    for (const k of Object.values(kinds)) for (const mesh of k.meshes) mesh.instanceMatrix.needsUpdate = true;
  }
  // Bruit soudain en (x, z) : les oiseaux à moins de `radius` m s'en éloignent. Rend leur nombre.
  function startle(x, z, radius) {
    let n = 0;
    for (const b of birds) {
      if (b.gone || Math.hypot(b.x - x, b.z - z) > radius) continue;
      b.alarm = 2.5 + rnd() * 1.5; b.ax = x; b.az = z; if (b.k.sound) b.call = Math.min(b.call, rnd() * 1.2); n++;
    }
    return n;
  }
  const probe = { x: 0, z: 0, yaw: 0, side: 1, spec: { half: 0, radius: 0 } }, nothing = new THREE.Matrix4().makeScale(0, 0, 0);
  // Oiseau que la voiture touche : il disparaît (image, sons, nage) et il est rendu ; null s'il n'y en a pas.
  function hit(car) {
    for (let i = 0; i < birds.length; i++) {
      const b = birds[i];
      if (b.gone || Math.abs(b.x - car.x) > 6 || Math.abs(b.z - car.z) > 6) continue;
      probe.x = b.x; probe.z = b.z; probe.spec.radius = b.k.size * 0.3;
      if (gapTo(probe, car) >= 0) continue;
      b.gone = respawnDelay(rnd); b.tries = 0; b.alarm = 0; b.scared = false;
      for (const mesh of b.k.meshes) { mesh.setMatrixAt(b.index, nothing); mesh.instanceMatrix.needsUpdate = true; }
      return b;
    }
    return null;
  }
  // Comptes à rebours des disparus. clear(x, z, patient) : l'endroit est loin de la voiture (et hors de vue tant que patient).
  function revive(dt, clear) {
    for (let i = 0; i < birds.length; i++) {
      const b = birds[i];
      if (!b.gone || (b.gone -= dt) > 0) continue;
      b.gone = RETRY;
      for (let t = 0; t < 30; t++) {
        const x = LAKE.x + (rnd() - 0.5) * 1.6 * LAKE.r, z = LAKE.z + (rnd() - 0.5) * 1.6 * LAKE.r;
        if (!fine(x, z) || !clear(x, z, b.tries < PATIENCE)) continue;
        b.x = b.tx = x; b.z = b.tz = z; b.speed = 0; b.retarget = 0; b.dip = 0; b.gone = 0;
        break;
      }
      if (b.gone) b.tries++;
    }
  }
  function dispose() { for (const k of Object.values(kinds)) for (const mesh of k.meshes) { mesh.geometry.dispose(); mesh.dispose(); } material.dispose(); }
  update(0.001, 0, null, () => 0);
  return { group, birds, update, startle, hit, revive, dispose };
}
