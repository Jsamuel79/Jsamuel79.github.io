// Compartiment moteur, visible seulement quand le capot est ouvert ou parti : bloc, caches, tuyaux, batterie, bocaux,
// radiateur, cloisons et passages de roues (sans eux on verrait une roue au travers). Quatre matériaux, quatre appels de dessin.
// Repère carrosserie : +z avant, +x gauche, y haut (0 au sol). Tout reste sous la surface du capot fermé (0,85 m au niveau
// de l'essieu, 0,70 m au nez) et en arrière de la face avant enfoncée.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const WHEEL_Z = 1.38, WHEEL_Y = 0.34, HUMP_R = 0.445; // la roue monte au plus à 0,775 m (débattement compris)
export const BAY = { zMin: 0.78, zMax: 2.0, halfWidth: 0.8 };
// Bord intérieur des ailes, d'arrière en avant : [z, demi-largeur, hauteur sous le capot]
const SIDE = [[0.8, 0.755, 0.855], [1.02, 0.775, 0.85], [1.38, 0.785, 0.815], [1.6, 0.775, 0.775], [1.8, 0.765, 0.725], [2.0, 0.715, 0.66]];

const box = (w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) => place(new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz);
const cyl = (r, len, x, y, z, rx = 0, ry = 0, rz = 0, seg = 14) => place(new THREE.CylinderGeometry(r, r, len, seg), x, y, z, rx, ry, rz);
function place(geo, x, y, z, rx = 0, ry = 0, rz = 0) {
  geo.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
  return geo;
}
const hose = (r, pts) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), 16, r, 8);

// Flanc intérieur : du plancher jusqu'au bord de l'aile, des deux côtés.
function sideWall(side) {
  const pos = [], index = [];
  SIDE.forEach(([z, x, y], i) => {
    pos.push(side * x, 0.3, z, side * x, y, z);
    if (i) { const k = i * 2; index.push(k - 2, k - 1, k, k - 1, k + 1, k); }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  geo.setIndex(index); geo.computeVertexNormals();
  return geo;
}

function parts() {
  const metal = [], black = [], liner = [], accent = [];
  // cloisons : tablier, plancher, traverse avant, flancs
  liner.push(box(1.52, 0.56, 0.025, 0, 0.575, 0.8), box(1.5, 0.02, 1.2, 0, 0.3, 1.4), box(1.4, 0.07, 0.04, 0, 0.62, 1.99), sideWall(1), sideWall(-1));
  for (const side of [1, -1]) {
    // passage de roue : demi-tambour au-dessus de la roue, fermé vers l'intérieur
    const drum = new THREE.CylinderGeometry(HUMP_R, HUMP_R, 0.285, 22, 1, false, -Math.PI / 2, Math.PI);
    drum.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0))); // axe selon x, bombé vers le haut
    liner.push(place(drum, side * 0.6325, WHEEL_Y, WHEEL_Z));
    metal.push(cyl(0.085, 0.022, side * 0.62, WHEEL_Y + HUMP_R + 0.006, WHEEL_Z), cyl(0.028, 0.03, side * 0.62, WHEEL_Y + HUMP_R + 0.018, WHEEL_Z, 0, 0, 0, 8)); // tête d'amortisseur
    black.push(box(0.1, 0.05, 0.94, side * 0.69, 0.755, 1.3, 0.04));
  }
  // bloc, culasse et cache moteur
  metal.push(box(0.54, 0.24, 0.52, 0, 0.45, 1.36), box(0.44, 0.07, 0.48, 0, 0.6, 1.36));
  black.push(box(0.4, 0.07, 0.46, 0, 0.665, 1.36), box(0.3, 0.025, 0.36, 0, 0.71, 1.36));
  accent.push(box(0.07, 0.012, 0.3, -0.07, 0.728, 1.36), box(0.07, 0.012, 0.3, 0.07, 0.728, 1.36));
  // collecteur d'admission et ses quatre conduits
  black.push(cyl(0.065, 0.5, 0, 0.66, 1.0, 0, 0, Math.PI / 2));
  for (let i = 0; i < 4; i++) { const x = -0.165 + i * 0.11; metal.push(hose(0.032, [[x, 0.67, 1.02], [x, 0.735, 1.1], [x, 0.68, 1.19]])); }
  // radiateur, ventilateur, courroie
  black.push(box(1.0, 0.3, 0.06, 0, 0.45, 1.94), place(new THREE.TorusGeometry(0.13, 0.016, 6, 20), 0, 0.47, 1.9));
  metal.push(cyl(0.035, 0.03, 0, 0.47, 1.9, Math.PI / 2), cyl(0.07, 0.04, 0.12, 0.48, 1.65, Math.PI / 2), cyl(0.05, 0.04, -0.12, 0.56, 1.65, Math.PI / 2));
  for (let i = 0; i < 6; i++) metal.push(box(0.22, 0.012, 0.028, 0, 0.47, 1.9, 0, 0, (i * Math.PI) / 6));
  // durites et câbles
  black.push(
    hose(0.034, [[0.14, 0.62, 1.6], [0.22, 0.65, 1.74], [0.34, 0.6, 1.86], [0.36, 0.55, 1.93]]),
    hose(0.028, [[-0.2, 0.45, 1.62], [-0.3, 0.5, 1.75], [-0.38, 0.48, 1.92]]),
    hose(0.055, [[-0.2, 0.68, 1.0], [-0.34, 0.7, 1.1], [-0.37, 0.66, 1.5], [-0.28, 0.58, 1.82]]),
    hose(0.012, [[0.46, 0.6, 1.88], [0.38, 0.66, 1.65], [0.3, 0.62, 1.2], [0.24, 0.66, 0.92]]),
  );
  // batterie (avant gauche), bocaux (avant droit), maître-cylindre et boîte à fusibles au tablier
  black.push(box(0.24, 0.17, 0.15, 0.54, 0.52, 1.87), box(0.24, 0.12, 0.14, -0.5, 0.74, 0.9), cyl(0.1, 0.09, 0.45, 0.66, 0.86, Math.PI / 2));
  accent.push(cyl(0.018, 0.03, 0.46, 0.62, 1.87, 0, 0, 0, 8), cyl(0.032, 0.02, -0.52, 0.635, 1.86), cyl(0.026, 0.02, 0.14, 0.715, 1.54, 0, 0, 0, 8));
  metal.push(cyl(0.018, 0.03, 0.62, 0.62, 1.87, 0, 0, 0, 8), cyl(0.075, 0.13, -0.52, 0.56, 1.86), cyl(0.035, 0.12, 0.45, 0.66, 0.95, Math.PI / 2));
  return { metal, black, liner, accent };
}

export function makeEngineBay() {
  const group = new THREE.Group(); group.name = 'engine-bay';
  const materials = {
    metal: new THREE.MeshStandardMaterial({ color: '#8b9098', metalness: 0.75, roughness: 0.45 }),
    black: new THREE.MeshStandardMaterial({ color: '#17181b', metalness: 0.15, roughness: 0.55 }),
    liner: new THREE.MeshStandardMaterial({ color: '#2a0d11', metalness: 0.35, roughness: 0.6, side: THREE.DoubleSide }),
    accent: new THREE.MeshStandardMaterial({ color: '#c8871c', metalness: 0.2, roughness: 0.45 }),
  };
  for (const [name, list] of Object.entries(parts())) {
    const flat = list.map((g) => (g.index ? g.toNonIndexed() : g)), merged = mergeGeometries(flat);
    for (const g of new Set([...list, ...flat])) g.dispose();
    const mesh = new THREE.Mesh(merged, materials[name]); mesh.receiveShadow = true; mesh.name = `engine-${name}`;
    group.add(mesh);
  }
  group.visible = false;
  return group;
}
export function disposeEngineBay(group) {
  group.removeFromParent();
  for (const m of group.children) { m.geometry.dispose(); m.material.dispose(); }
}
