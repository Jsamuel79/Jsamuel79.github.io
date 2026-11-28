// Lac : cabane de pêcheur en bois près du ponton, modelée en code (un maillage pour le bois, un pour les vitres). Veinage et
// nœuds du bois : une petite texture calculée ici (aucun fichier), qui module la couleur des sommets. La nuit, les fenêtres sont
// chaudes sans aucune lumière de plus : vitres émissives, halo et flaque de lumière (lake-night.js).
import * as THREE from 'three';
import { builder, place, rng } from './lake-build.js';
import { CABIN } from './lake-layout.js';

const WOODS = ['#8a5c36', '#9a6a3f', '#7c5030', '#a2754a'];
// bardeaux : rouge passé, quelques-uns grisés par le temps ; la mousse gagne le bas du toit
const ROOF = ['#6d3328', '#7d3d2e', '#5e2c24', '#74402f', '#6d3328', '#7d3d2e', '#6a4b3d', '#85503a', '#54312a'];
const MOSS = ['#5c4a2e', '#55482f']; // brun olive : une patine, pas des carreaux verts
const TRIM = '#e4d6b8', DARK = '#3f2a1a', STONE = '#8a857b', IRON = '#2f3032';
const DAY_GLASS = new THREE.Color('#2f4650'), LAMP_GLASS = new THREE.Color('#ffca70');

// Veinage du bois : multiplicateur gris (linéaire), répétable. Un motif couvre GRAIN.u m le long du fil et GRAIN.v m en travers.
export const GRAIN = { w: 256, h: 128, u: 1.6, v: 0.6 };
export function grainTexture() {
  const { w, h } = GRAIN, data = new Uint8Array(w * h * 4), r = rng(7);
  // bruit de valeur périodique : px cases le long du fil, py en travers
  const noise = (px, py) => {
    const grid = Array.from({ length: px * py }, r), at = (i, j) => grid[(j % py) * px + (i % px)];
    return (x, y) => {
      const fx = (x / w) * px, fy = (((y % h) + h) % h / h) * py, i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, s = u * u * (3 - 2 * u), t = v * v * (3 - 2 * v);
      return (at(i, j) * (1 - s) + at(i + 1, j) * s) * (1 - t) + (at(i, j + 1) * (1 - s) + at(i + 1, j + 1) * s) * t;
    };
  };
  const wave = noise(5, 6), fibre = noise(7, 46), fine = noise(64, 64), blot = noise(4, 3);
  const knots = [[40, 34, 7], [150, 92, 5], [214, 20, 4]];
  let sum = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let k = 1, bend = (wave(x, y) - 0.5) * 9;
    for (const [kx, ky, size] of knots) { // le fil contourne le nœud, qui est sombre
      const dx = (x - kx) / (size * 2.2), dy = (y - ky) / size, q = Math.hypot(dx, dy);
      if (q < 2.5) bend += Math.sign(dy) * (2.5 - q) * size * 0.5;
      if (q < 1) k *= 0.5 + 0.35 * q;
    }
    const line = fibre(x, y + bend); // veines sombres et fines
    k *= (0.8 + 0.36 * line) * (1 - 0.34 * Math.max(0, 1 - Math.abs(line - 0.34) * 14)) * (0.9 + 0.2 * fine(x, y)) * (0.86 + 0.28 * blot(x, y));
    const byte = Math.max(0, Math.min(255, Math.round(k * 220))), i = (y * w + x) * 4;
    data[i] = data[i + 1] = data[i + 2] = byte; data[i + 3] = 255; sum += byte;
  }
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  t.userData.mean = sum / (w * h) / 255;
  return t;
}
// coordonnées de texture à plat selon la face ; upright : fil vertical (poteaux, porte). Décalage propre à chaque pièce.
function grainUv(upright, du, dv) {
  return (p, n) => {
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    let along = ax > az ? p.z : p.x, across = p.y;
    if (ay > ax && ay > az) { along = p.x; across = p.z; }
    if (upright) [along, across] = [across, along];
    return [along / GRAIN.u + du, across / GRAIN.v + dv];
  };
}

export function makeCabin(geo, spot, night) {
  const b = builder({ uv: true }), glass = builder(), r = rng(61), { w, d, wall, roof } = CABIN, hw = w / 2, hd = d / 2;
  const pick = (list) => list[Math.floor(r() * list.length)];
  // hauteur du terrain sous un point de la cabane (repère du plancher)
  const ground = (x, z) => { const q = spot.world(x, z); return geo.height(q.x, q.z) - spot.floor; };
  // boîte (largeur, hauteur, profondeur) centrée en (x, y, z)
  const grain = rng(173), uvs = (upright) => grainUv(upright, grain(), grain());
  const box = (sx, sy, sz, x, y, z, color, rx = 0, ry = 0, rz = 0, uv = uvs(sy > Math.max(sx, sz) * 1.5)) => b.add(new THREE.BoxGeometry(sx, sy, sz), place(x, y, z, rx, ry, rz), color, uv);
  const rod = (r0, r1, len, x, y, z, color, rx = 0, ry = 0, rz = 0, seg = 5) => b.add(new THREE.CylinderGeometry(r0, r1, len, seg), place(x, y, z, rx, ry, rz), color, uvs(Math.abs(rx) < 0.5));
  // planche à clin : le bas est dans l'ombre de la planche du dessous, le haut prend le jour (dégradé porté par les sommets)
  const shades = new Map();
  const clap = (color, mid) => {
    if (!shades.has(color)) shades.set(color, [new THREE.Color(color).multiplyScalar(0.62), new THREE.Color(color).multiplyScalar(1.12)]);
    const [low, high] = shades.get(color);
    return (v) => (v.y < mid ? low : high);
  };

  // soubassement de pierre, jusque sous le terrain le plus bas
  const base = spot.floor - spot.low + 0.3;
  box(w + 0.12, base, d + 0.12, 0, -base / 2 - 0.02, 0, STONE);
  // terrasse devant la porte, et sa marche
  for (let i = 0; i < 6; i++) box(w + 0.2, 0.07, 0.15, 0, -0.035, hd + 0.1 + i * 0.16, pick(WOODS));
  for (const x of [-hw, 0, hw]) box(0.1, base, 0.1, x, -base / 2 - 0.05, hd + 0.95, DARK);
  box(0.9, 0.06, 0.28, -0.55, -0.17, hd + 1.18, pick(WOODS));

  // murs en planches à clin, en deux longueurs aboutées à des places différentes d'un rang à l'autre
  const rows = 10, step = wall / rows;
  for (let i = 0; i < rows; i++) {
    const y = step * (i + 0.5);
    for (const side of [-1, 1]) {
      const z = side * (hd - 0.035) + (r() - 0.5) * 0.008, cut = (r() - 0.5) * w * 0.7;
      for (const [from, to] of [[-hw, cut - 0.004], [cut + 0.004, hw]]) box(to - from, step - 0.008, 0.07, (from + to) / 2, y, z, clap(pick(WOODS), y));
      box(0.07, step - 0.008, d - 0.14, side * (hw - 0.035) + (r() - 0.5) * 0.008, y, 0, clap(pick(WOODS), y));
    }
  }
  for (const x of [-hw, hw]) for (const z of [-hd, hd]) box(0.12, wall, 0.12, x, wall / 2, z, DARK);
  // pignons
  const rise = roof - wall;
  for (let i = 0; i < 6; i++) {
    const y = wall + (rise / 6) * (i + 0.5), len = d * (1 - (i + 0.5) / 6);
    for (const side of [-1, 1]) box(0.07, rise / 6 - 0.006, len, side * (hw - 0.035), y, 0, clap(pick(WOODS), y));
  }
  // toit : rangées de bardeaux qui se recouvrent, et faîtière
  const over = 0.28, slope = Math.atan2(rise, hd), length = Math.hypot(hd + over, rise + over * (rise / hd));
  const courses = 7, wide = w + 0.4, shingle = rng(409);
  for (const side of [-1, 1]) {
    for (let i = 0; i < courses; i++) {
      // bardeaux de largeurs et de longueurs inégales, joints décalés d'un rang à l'autre
      for (let x = -wide / 2; x < wide / 2 - 0.01; ) {
        let sw = 0.26 + shingle() * 0.24;
        if (wide / 2 - x - sw < 0.18) sw = wide / 2 - x;
        const u = ((i + 0.5) / courses) * length + (shingle() - 0.5) * 0.05, z = side * u * Math.cos(slope), y = roof + 0.07 - u * Math.sin(slope);
        const mossy = i >= courses - 3 && shingle() < 0.14;
        const tone = new THREE.Color(mossy ? MOSS[Math.floor(shingle() * MOSS.length)] : ROOF[Math.floor(shingle() * ROOF.length)]).multiplyScalar(0.88 + shingle() * 0.26);
        const under = tone.clone().multiplyScalar(0.6), edge = tone.clone().multiplyScalar(1.15), mid = y; // sombre sous le rang du dessus, usé au bord
        const du = shingle(), dv = shingle();
        box(sw - 0.012, 0.045, length / courses + 0.07, x + sw / 2, y + shingle() * 0.012, z, (v) => (v.y > mid ? under : edge), side * slope + side * (0.05 + shingle() * 0.03), (shingle() - 0.5) * 0.03, 0,
          (p) => [p.z / GRAIN.u + du, p.x / GRAIN.v + dv]); // fil dans le sens de la pente
        x += sw;
      }
    }
    for (const x of [-hw - 0.2, hw + 0.2]) box(0.06, 0.09, length + 0.05, x, roof + 0.045 - (length / 2) * Math.sin(slope), side * (length / 2) * Math.cos(slope), DARK, side * slope);
  }
  box(w + 0.46, 0.08, 0.16, 0, roof + 0.1, 0, DARK);
  // tuyau de poêle
  rod(0.08, 0.08, 0.75, 0.75, roof - 0.05, -0.5, IRON, 0, 0, 0, 8);
  rod(0.13, 0.13, 0.05, 0.75, roof + 0.36, -0.5, IRON, 0, 0, 0, 8);

  // porte
  box(0.82, 1.72, 0.04, -0.55, 0.86, hd + 0.015, '#5c3a22');
  for (let i = 0; i < 4; i++) box(0.012, 1.68, 0.012, -0.83 + i * 0.187, 0.86, hd + 0.04, DARK);
  box(0.96, 0.08, 0.07, -0.55, 1.77, hd + 0.025, TRIM);
  for (const x of [-1, -0.1]) box(0.08, 1.76, 0.07, x, 0.88, hd + 0.025, TRIM);
  box(0.06, 0.06, 0.06, -0.25, 0.88, hd + 0.06, IRON);

  // fenêtres : façade, et pignon tourné vers l'arrivée
  const pane = (width, height, x, y, z, ry) => {
    const g = new THREE.PlaneGeometry(width, height);
    glass.add(g, place(x, y, z, 0, ry, 0), '#ffffff');
    const ax = Math.cos(ry), az = -Math.sin(ry), nx = Math.sin(ry), nz = Math.cos(ry); // le long de la vitre, et vers dehors
    const bar = (len, tall, u, v, color, out = 0.025) => box(len, tall, 0.045, x + ax * u + nx * out, y + v, z + az * u + nz * out, color, 0, ry, 0);
    for (const v of [-height / 2 - 0.03, height / 2 + 0.03]) bar(width + 0.14, 0.07, 0, v, TRIM);
    for (const u of [-width / 2 - 0.03, width / 2 + 0.03]) bar(0.07, height, u, 0, TRIM);
    bar(0.03, height, 0, 0, TRIM, 0.015); bar(width, 0.03, 0, 0, TRIM, 0.015);
    bar(width + 0.2, 0.05, 0, -height / 2 - 0.09, DARK, 0.06);
  };
  pane(0.78, 0.66, 0.62, 1.18, hd + 0.012, 0);
  pane(0.7, 0.62, -hw - 0.012, 1.18, 0.1, -Math.PI / 2);

  // banc, tonneaux, caisse
  box(0.9, 0.06, 0.26, 0.72, 0.42, hd + 0.24, pick(WOODS));
  for (const x of [0.35, 1.09]) box(0.08, 0.4, 0.22, x, 0.2, hd + 0.24, DARK);
  for (const [x, z, k] of [[hw + 0.34, 0.7, 1], [hw + 0.3, 0.16, 0.85]]) {
    const y = ground(x, z) + 0.34 * k;
    rod(0.24 * k, 0.22 * k, 0.72 * k, x, y, z, '#7a5230', 0, 0, 0, 10);
    for (const dy of [-0.22, 0.22]) rod(0.248 * k, 0.248 * k, 0.04, x, y + dy * k, z, IRON, 0, 0, 0, 10);
  }
  box(0.5, 0.34, 0.4, -hw + 0.25, 0.17, hd + 0.55, '#a5804f', 0, 0.35, 0);
  for (const y of [0.06, 0.28]) box(0.52, 0.04, 0.42, -hw + 0.25, y, hd + 0.55, DARK, 0, 0.35, 0);
  // cannes contre le mur, rame posée près de la porte
  for (const [x, tilt] of [[1.28, 0.05], [1.4, -0.04]]) {
    rod(0.008, 0.016, 2.3, x, 1.15, hd + 0.12, '#caa45e', -0.08, 0, tilt);
    rod(0.03, 0.03, 0.2, x + 0.02, 0.14, hd + 0.2, DARK, -0.08, 0, tilt, 6);
  }
  rod(0.022, 0.022, 1.7, 0.08, 0.86, hd + 0.1, '#b0825a', -0.06, 0, 0.05);
  box(0.16, 0.42, 0.025, 0.04, 1.78, hd + 0.05, '#b0825a', -0.06, 0, 0.05);
  // séchoir à filet, côté opposé à l'arrivée
  const rx = hw + 0.95;
  for (const z of [-1.05, 0.05]) rod(0.035, 0.045, 2.3, rx, 0.35, z - 0.1, DARK);
  rod(0.025, 0.025, 1.35, rx, 1.46, -0.6, DARK, Math.PI / 2);
  for (let i = 0; i <= 8; i++) { const z = -1.08 + i * 0.13; rod(0.005, 0.005, 0.9 + Math.sin((i / 8) * Math.PI) * 0.12, rx, 1.0, z, '#cfc4a0', 0, 0, 0, 3); }
  for (let i = 0; i < 6; i++) rod(0.005, 0.005, 1.04, rx, 1.36 - i * 0.16, -0.56, '#cfc4a0', Math.PI / 2, 0, 0, 3);
  // flotteurs
  for (let i = 0; i < 4; i++) b.add(new THREE.IcosahedronGeometry(0.06, 0), place(rx + 0.02, 0.52, -1 + i * 0.3), i % 2 ? '#d5452c' : '#e8e2d2');

  const grainMap = grainTexture(), woodMat = new THREE.MeshLambertMaterial({ vertexColors: true, map: grainMap }), glassMat = new THREE.MeshBasicMaterial({ color: DAY_GLASS.clone(), toneMapped: false });
  woodMat.color.setScalar(1 / grainMap.userData.mean); // la texture ne fait que moduler : la teinte moyenne ne change pas
  const woodGeo = b.build(), glassGeo = glass.build();
  const wood = new THREE.Mesh(woodGeo, woodMat); wood.castShadow = true; wood.receiveShadow = true; wood.name = 'lake-cabin-wood';
  const panes = new THREE.Mesh(glassGeo, glassMat); panes.name = 'lake-cabin-glass';
  const group = new THREE.Group(); group.name = 'lake-cabin';
  group.add(wood, panes);
  group.position.set(spot.x, spot.floor, spot.z); group.rotation.y = spot.yaw;

  // la nuit : lanterne près de la porte, lueur autour des fenêtres et flaque chaude sur la terrasse
  night.lit(woodMat, 0.09);
  const lamp = night.lantern(0.12); lamp.position.set(-1.18, 1.3, hd + 0.12);
  const spill = night.pool(1.7, 0.34); spill.position.set(0.45, 0.012, hd + 0.62);
  const glowFront = night.halo(1.5, '#ffb55c', 0.42); glowFront.position.set(0.62, 1.18, hd + 0.12);
  const glowSide = night.halo(1.3, '#ffb55c', 0.38); glowSide.position.set(-hw - 0.12, 1.18, 0.1);
  group.add(lamp, spill, glowFront, glowSide);

  let last = -1;
  function update(nightness) {
    // les fenêtres s'allument dès le crépuscule, plus vite que la nuit ne tombe
    const n = Math.round(Math.min(1, Math.max(0, nightness * 1.6)) * 100) / 100;
    if (n === last) return;
    last = n; glassMat.color.copy(DAY_GLASS).lerp(LAMP_GLASS, n);
  }
  return { group, panes, update, dispose() { for (const o of [woodGeo, glassGeo, woodMat, glassMat, grainMap]) o.dispose(); } };
}
