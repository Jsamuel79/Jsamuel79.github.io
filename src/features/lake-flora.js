// Lac : végétation et rochers. Nénuphars en nappes (deux appels de dessin : feuilles, fleurs) ; rives (cailloux, massettes,
// joncs, touffes, fleurs), modelées en code et fusionnées en un maillage par secteur, écarté hors champ ; gros rochers de rive :
// formes et textures des rochers moussus du monde, instanciées, en matière mate.
import * as THREE from 'three';
import { builder, place, rng, matteMaterial } from './lake-build.js';
import { SECTORS } from './lake-layout.js';

const C = (h) => new THREE.Color(h);
const PAD_LIFT = 0.022;
// part des nénuphars et des fleurs gardée : [haute, moyenne, basse]
export const PAD_KEEP = [1, 0.65, 0.4];

// ---------------------------------------------------------------- Nénuphars
// Feuille : disque échancré de 10 triangles, nervures dans la couleur des sommets (rayon 1).
function leafGeometry() {
  const b = builder(), up = [0, 1, 0], heart = C('#66862c'), rim = [C('#26491b'), C('#385f23')], n = 10;
  const at = (i) => { const a = 0.24 + (i / n) * (Math.PI * 2 - 0.48), r = i % 2 ? 1 : 0.95; return [Math.cos(a) * r, 0, Math.sin(a) * r]; };
  for (let i = 0; i < n; i++) b.tri([0, 0.004, 0], at(i + 1), at(i), [heart, rim[(i + 1) % 2], rim[i % 2]], up);
  return b.build();
}
// Fleur : deux couronnes de pétales pointus et un cœur jaune (rayon 1).
function flowerGeometry() {
  const b = builder(), white = C('#fbfaf4'), base = C('#e9e2d2'), gold = C('#ffc414');
  const petal = (a, len, lift, y, wide) => {
    const p = (r, da, h) => [Math.cos(a + da) * r, y + h, Math.sin(a + da) * r];
    const foot = p(0.08, 0, 0), left = p(len * 0.58, -wide, lift * 0.45), right = p(len * 0.58, wide, lift * 0.45), tip = p(len, 0, lift);
    b.blade(foot, left, tip, [base, white, white]); b.blade(foot, tip, right, [base, white, white]);
  };
  for (let i = 0; i < 8; i++) petal((i / 8) * Math.PI * 2, 1, 0.24, 0.06, 0.34);
  for (let i = 0; i < 6; i++) petal((i / 6) * Math.PI * 2 + 0.3, 0.68, 0.52, 0.1, 0.38);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2, c = ((i + 1) / 6) * Math.PI * 2;
    b.tri([0, 0.44, 0], [Math.cos(c) * 0.24, 0.24, Math.sin(c) * 0.24], [Math.cos(a) * 0.24, 0.24, Math.sin(a) * 0.24], gold);
  }
  return b.build();
}

const material = (extra) => new THREE.MeshLambertMaterial({ vertexColors: true, ...extra });

// Les nappes : la barque écarte les feuilles, elles reviennent lentement ; chaque fleur suit sa feuille.
export function makePads(geo, layout) {
  const { LAKE, WATER_Y } = geo;
  const pads = layout.map((p) => ({ ...p, hx: p.x, hz: p.z, y: WATER_Y + PAD_LIFT, flowerIndex: -1 }));
  const flowers = pads.filter((p) => p.flower);
  flowers.forEach((p, i) => { p.flowerIndex = i; });
  const mat = material(), petalMat = material({ emissive: '#2a2622' }); // un fond d'émissif : les fleurs se lisent à contre-jour
  const leaves = new THREE.InstancedMesh(leafGeometry(), mat, pads.length), blooms = new THREE.InstancedMesh(flowerGeometry(), petalMat, flowers.length);
  const bounds = new THREE.Sphere(new THREE.Vector3(LAKE.x, WATER_Y, LAKE.z), LAKE.r + 8);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3(), tint = new THREE.Color();
  const bloomSize = (it) => Math.min(0.24, it.s * 0.52);
  const write = (i, it) => {
    q.setFromAxisAngle(up, it.a);
    leaves.setMatrixAt(i, m.compose(p.set(it.x, it.y, it.z), q, s.setScalar(it.s)));
    if (it.flowerIndex >= 0) blooms.setMatrixAt(it.flowerIndex, m.compose(p.set(it.x, it.y + 0.005, it.z), q, s.setScalar(bloomSize(it))));
  };
  pads.forEach((it, i) => {
    write(i, it);
    // verts variés, quelques feuilles jaunies ou brunies
    leaves.setColorAt(i, it.tone > 0.93 ? tint.setRGB(1.65, 1.15, 0.55) : it.tone > 0.86 ? tint.setRGB(1.2, 0.8, 0.6) : tint.setScalar(0.8 + it.tone * 0.45));
    if (it.flowerIndex >= 0) blooms.setColorAt(it.flowerIndex, it.pink ? tint.setRGB(1, 0.5, 0.7) : tint.setRGB(1, 1, 1));
  });
  // aucune ombre reçue : sur des feuilles au ras de l'eau elle ne se voit guère et se paie à chaque pixel
  for (const mesh of [leaves, blooms]) { mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.boundingSphere = bounds; }
  leaves.name = 'lake-pad-leaves'; blooms.name = 'lake-pad-flowers';
  const group = new THREE.Group(); group.name = 'lake-pads'; group.add(leaves, blooms);

  let settled = true;
  // boat : barque (ou null si elle est loin) ; wave : hauteur de vague ; moving : vrai si la surface bouge
  function update(dt, boat, wave, moving) {
    if (!boat && settled && !moving) return; // eau immobile et nénuphars en place : rien à faire
    settled = true;
    const fx = boat ? Math.sin(boat.yaw) : 0, fz = boat ? Math.cos(boat.yaw) : 0, array = leaves.instanceMatrix.array, over = blooms.instanceMatrix.array;
    let dirty = false;
    for (let i = 0; i < pads.length; i++) {
      const it = pads[i];
      let moved = false;
      if (boat && Math.abs(it.x - boat.x) < 3 && Math.abs(it.z - boat.z) < 3) {
        const t = Math.max(-1.4, Math.min(1.4, (it.x - boat.x) * fx + (it.z - boat.z) * fz));
        const dx = it.x - boat.x - fx * t, dz = it.z - boat.z - fz * t, d = Math.hypot(dx, dz), min = 0.5 + it.s * 0.8;
        if (d < min) { it.x += (dx / (d || 1)) * (min - d); it.z += (dz / (d || 1)) * (min - d); it.a += (min - d) * 0.8; moved = true; settled = false; }
      }
      const hx = it.hx - it.x, hz = it.hz - it.z;
      if (!moved && Math.abs(hx) + Math.abs(hz) > 0.02 && (!boat || Math.hypot(it.hx - boat.x, it.hz - boat.z) > 3.5)) { const k = Math.min(1, dt * 0.12); it.x += hx * k; it.z += hz * k; moved = true; settled = false; }
      const y = WATER_Y + PAD_LIFT + wave(it.x, it.z);
      if (moved) { it.y = y; write(i, it); dirty = true; }
      else if (Math.abs(y - it.y) > 0.002) { // seule la hauteur change : une case de la matrice suffit
        it.y = y; array[i * 16 + 13] = y; if (it.flowerIndex >= 0) over[it.flowerIndex * 16 + 13] = y + 0.005; dirty = true;
      }
    }
    if (dirty) { leaves.instanceMatrix.needsUpdate = true; blooms.instanceMatrix.needsUpdate = true; }
  }
  // vrai si aucune feuille à moins de `margin` m de (x, z)
  const clear = (x, z, margin) => pads.every((it) => Math.hypot(it.x - x, it.z - z) > it.s + margin);
  function setLevel(level) {
    leaves.count = Math.round(pads.length * PAD_KEEP[level]);
    let n = 0; // les fleurs sont dans l'ordre de leurs feuilles
    for (const f of flowers) if (pads.indexOf(f) < leaves.count) n++;
    blooms.count = n;
  }
  return { group, pads, update, clear, setLevel, dispose() { for (const o of [leaves, blooms]) { o.geometry.dispose(); o.dispose(); } mat.dispose(); petalMat.dispose(); } };
}

// ---------------------------------------------------------------- Rives
// cailloux : teintes proches des rochers moussus (brun gris), pas du gris pur
const ROCK_TONES = ['#6d6450', '#5c5443', '#756a55', '#524c3d'];
function rockInto(b, it, r) {
  const g = new THREE.IcosahedronGeometry(1, 0), p = g.attributes.position, seen = new Map();
  for (let i = 0; i < p.count; i++) { // bosses : le même point reçoit le même écart (pas de fente)
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    if (!seen.has(key)) seen.set(key, 0.74 + r() * 0.5);
    const k = seen.get(key); p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
  }
  // normales radiales : un galet arrondi sous la lumière, pas des facettes
  const nm = g.attributes.normal, n0 = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { n0.fromBufferAttribute(p, i).normalize(); nm.setXYZ(i, n0.x, n0.y, n0.z); }
  const stone = C(ROCK_TONES[Math.floor(r() * ROCK_TONES.length)]), moss = C('#55602c'), wet = stone.clone().multiplyScalar(0.55), out = new THREE.Color();
  const low = it.y - 0.05;
  b.add(g, place(it.x, it.y + it.s * it.sy * 0.22, it.z, (r() - 0.5) * 0.3, it.a, (r() - 0.5) * 0.3, it.s, it.s * it.sy, it.s * (0.75 + r() * 0.4)), (v, n) => {
    out.copy(stone);
    if (n.y > 0.72) out.lerp(moss, 0.3);
    if (v.y < low + it.s * 0.2) out.lerp(wet, 0.7);
    return out;
  });
}
// Lame courbée : trois segments, du pied sombre à la pointe claire.
function leafBlade(b, x, y, z, a, h, w, lean, dark, light) {
  const dx = Math.cos(a), dz = Math.sin(a), side = [-dz * w, dx * w];
  const at = (t) => [x + dx * lean * h * t * t, y + h * t * (1 - 0.18 * t * lean), z + dz * lean * h * t * t];
  const edge = (p, k, s) => [p[0] + side[0] * k * s, p[1], p[2] + side[1] * k * s];
  const p0 = at(0), p1 = at(0.55), p2 = at(1), mid = dark.clone().lerp(light, 0.55);
  b.blade(edge(p0, 1, -1), edge(p0, 1, 1), edge(p1, 0.65, 1), [dark, dark, mid]);
  b.blade(edge(p0, 1, -1), edge(p1, 0.65, 1), edge(p1, 0.65, -1), [dark, mid, mid]);
  b.blade(edge(p1, 0.65, -1), edge(p1, 0.65, 1), p2, [mid, mid, light]);
}
const _head = C('#5a3319'), _tipHead = C('#7a4a22');
// Massettes : feuilles hautes et trois tiges à épi brun.
function cattailInto(b, it, r) {
  const dark = C('#3f5c1e'), light = C('#a6bd52'), straw = C('#c7b25c'), y = it.y - 0.05;
  for (let i = 0; i < 8; i++) leafBlade(b, it.x + (r() - 0.5) * 0.5 * it.s, y, it.z + (r() - 0.5) * 0.5 * it.s, r() * 6.28, (0.85 + r() * 0.6) * it.s, 0.028 * it.s, 0.1 + r() * 0.38, dark, r() < 0.2 ? straw : light);
  for (let i = 0; i < 3; i++) {
    const x = it.x + (r() - 0.5) * 0.45 * it.s, z = it.z + (r() - 0.5) * 0.45 * it.s, h = (1.25 + r() * 0.55) * it.s;
    for (const [ax, az] of [[0.024, 0], [0, 0.024]]) { b.blade([x - ax, y, z - az], [x + ax, y, z + az], [x, y + h, z], [dark, light, light]); }
    b.add(new THREE.CylinderGeometry(0.033 * it.s, 0.033 * it.s, 0.2 * it.s, 5, 1), place(x, y + h - 0.18 * it.s, z, 0, r() * 6.28, 0), (v, n) => (n.y > 0.5 ? _tipHead : _head));
    b.blade([x - 0.008, y + h - 0.09 * it.s, z], [x + 0.008, y + h - 0.09 * it.s, z], [x, y + h + 0.07 * it.s, z], straw);
  }
}
function rushInto(b, it, r) {
  const dark = C('#2f4a1c'), light = C('#8a9c46'), y = it.y - 0.04;
  for (let i = 0; i < 11; i++) {
    const x = it.x + (r() - 0.5) * 0.34 * it.s, z = it.z + (r() - 0.5) * 0.34 * it.s, h = (0.35 + r() * 0.45) * it.s, lx = (r() - 0.5) * 0.28 * h, lz = (r() - 0.5) * 0.28 * h;
    b.blade([x - 0.012, y, z], [x + 0.012, y, z], [x + lx, y + h, z + lz], [dark, dark, light]);
  }
}
function tuftInto(b, it, r) {
  const dark = C('#4e6426'), light = r() < 0.2 ? C('#b6a964') : C('#8ea244'), y = it.y - 0.02;
  for (let i = 0; i < 5; i++) {
    const a = r() * 6.28, h = (0.14 + r() * 0.18) * it.s, x = it.x + Math.cos(a) * 0.07 * it.s, z = it.z + Math.sin(a) * 0.07 * it.s;
    b.blade([x - Math.sin(a) * 0.025, y, z + Math.cos(a) * 0.025], [x + Math.sin(a) * 0.025, y, z - Math.cos(a) * 0.025], [x + Math.cos(a) * h * 0.55, y + h, z + Math.sin(a) * h * 0.55], [dark, dark, light]);
  }
}
const BLOOM_TONES = ['#f4f1e6', '#f2c21c', '#9a72d8'];
function bloomInto(b, it, r) {
  const petal = C(BLOOM_TONES[it.hue]), stem = C('#4e6a26');
  for (let i = 0; i < 5; i++) {
    const x = it.x + (r() - 0.5) * 0.4, z = it.z + (r() - 0.5) * 0.4, y = it.y + (0.1 + r() * 0.12) * it.s, s = 0.038 * it.s, a = r() * 6.28;
    b.blade([x - 0.006, it.y - 0.02, z], [x + 0.006, it.y - 0.02, z], [x, y, z], stem);
    const q = [0, 1, 2, 3].map((k) => [x + Math.cos(a + (k * Math.PI) / 2) * s, y + 0.004, z + Math.sin(a + (k * Math.PI) / 2) * s]);
    b.blade(q[0], q[2], q[1], petal); b.blade(q[0], q[3], q[2], petal);
  }
}

// ---------------------------------------------------------------- Gros rochers
// léger voile gris rendu à la couleur : la matière mate reste au ton des rochers du monde (PBR)
const ROCK_VEIL = 'diffuseColor.rgb = diffuseColor.rgb * 1.07 + vec3(0.0095, 0.0115, 0.0160);';
// Les maillages moussus du monde (decor/rocks.glb), une fois arrivés : ceux du groupe « rocks » de world.js qui ont une texture.
export const mossySources = (rocks) => rocks?.children.filter((o) => o.isInstancedMesh && o.material.map) || [];

// list : gros rochers de shoreLayout. En attendant les modèles (ou s'ils manquent), des blocs à facettes tiennent la place :
// aucun obstacle invisible. adopt(sources) les remplace ; géométries et textures restent celles du monde (rien de plus en
// mémoire du GPU) : dispose() ne libère que les matières mates faites ici.
export function makeBoulders(list) {
  const group = new THREE.Group(); group.name = 'lake-boulders';
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3();
  const mattes = new Map(); // matière du monde -> sa version mate
  let meshes = [], standGeo = new THREE.IcosahedronGeometry(1, 0), standMat = new THREE.MeshLambertMaterial({ color: '#6b6553', flatShading: true });
  function instanced(geometry, material, items, matrix) {
    const im = new THREE.InstancedMesh(geometry, material, items.length);
    items.forEach((it, i) => im.setMatrixAt(i, matrix(it)));
    im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere(); group.add(im); meshes.push(im);
  }
  const turn = (it) => q.setFromEuler(e.set(Math.sin(it.a * 7) * 0.14, it.a, Math.cos(it.a * 5) * 0.14));
  const clear = () => {
    for (const im of meshes) { group.remove(im); im.dispose(); }
    meshes = [];
    standGeo?.dispose(); standMat?.dispose(); standGeo = standMat = null;
  };
  instanced(standGeo, standMat, list, (it) => m.compose(p.set(it.x, it.y, it.z), turn(it), s.set(it.s * 0.95, it.s * it.sy, it.s * 0.95)));
  let adopted = false;
  function adopt(sources) {
    if (adopted || !sources.length) return adopted;
    clear(); adopted = true;
    sources.forEach(({ geometry, material }, v) => {
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      const bb = geometry.boundingBox, k = 2.1 / Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z); // même mise à l'échelle que world.js
      const mine = list.filter((_, i) => i % sources.length === v);
      // un peu enterré (45 % de la demi-hauteur du bas) et à la hauteur de l'obstacle
      if (!mattes.has(material)) mattes.set(material, matteMaterial(material, ROCK_VEIL));
      if (mine.length) instanced(geometry, mattes.get(material), mine, (it) => m.compose(p.set(it.x, it.y - bb.min.y * k * it.s * 0.55, it.z), turn(it), s.set(it.s * k, it.s * k * it.sy * 1.35, it.s * k)));
    });
    return true;
  }
  return { group, adopt, dispose() { clear(); for (const m of mattes.values()) m.dispose(); mattes.clear(); group.removeFromParent(); } };
}

const KINDS = [
  ['pebbles', rockInto],
  ['cattails', cattailInto], ['rushes', rushInto], ['tufts', tuftInto], ['blooms', bloomInto],
];

// Un maillage par secteur ; ses sommets sont rangés par couche (0, 1, 2) : une qualité plus basse n'en dessine que le début.
export function makeShore(layout) {
  const group = new THREE.Group(); group.name = 'lake-shore';
  const mat = material(), r = rng(911), meshes = [];
  for (let sector = 0; sector < SECTORS; sector++) {
    const b = builder(), ends = [];
    for (let layer = 0; layer < 3; layer++) {
      for (const [name, into] of KINDS) for (const it of layout[name]) if (it.sector === sector && it.layer === layer) into(b, it, r);
      ends.push(b.count);
    }
    if (!b.count) continue;
    const mesh = new THREE.Mesh(b.build(), mat); mesh.name = `lake-shore-${sector}`; mesh.matrixAutoUpdate = false;
    mesh.userData.ends = ends; group.add(mesh); meshes.push(mesh);
  }
  function setLevel(level) { for (const m of meshes) m.geometry.setDrawRange(0, m.userData.ends[2 - level]); }
  return { group, meshes, setLevel, dispose() { for (const m of meshes) m.geometry.dispose(); mat.dispose(); } };
}
