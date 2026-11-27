// Repères : panneaux de bois (un seul maillage, une seule petite texture peinte ici) et petit repère à l'écran qui donne la
// direction et la distance du lac (puis du ponton), du désert et du départ. Masqué dans la barque. Règles : guide-logic.js.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { signLayout, destinations, label, distanceText, screenAngle, unwrap } from './guide-logic.js';

// ---------------------------------------------------------------- Texture : 8 bandes de 512 x 128 (2 colonnes, 4 rangées)
const SLOTS = { 'desert-up': 0, 'lake-left': 1, 'lake-up': 2, 'pier-up': 3, wood: 4, back: 5, post: 6, end: 7 };
const TEXT = { 'desert-up': ['DESERT', 'up'], 'lake-left': ['LAKE', 'left'], 'lake-up': ['LAKE', 'up'], 'pier-up': ['PIER', 'up'] };
const W = 1024, H = 512, SW = 512, SH = 128;

function rng(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }

function paintWood(c, x, y, r, tone) {
  c.save(); c.beginPath(); c.rect(x, y, SW, SH); c.clip();
  c.fillStyle = tone; c.fillRect(x, y, SW, SH);
  for (let i = 0; i < 150; i++) { // veines
    const yy = y + r() * SH, dark = r() < 0.65;
    c.strokeStyle = dark ? `rgba(40,22,10,${0.12 + r() * 0.3})` : `rgba(214,170,115,${0.08 + r() * 0.2})`;
    c.lineWidth = 0.6 + r() * 2.2; c.beginPath(); c.moveTo(x - 10, yy);
    c.bezierCurveTo(x + SW * 0.3, yy + (r() - 0.5) * 12, x + SW * 0.65, yy + (r() - 0.5) * 12, x + SW + 10, yy + (r() - 0.5) * 8); c.stroke();
  }
  for (let i = 0; i < 3; i++) { // nœuds
    const kx = x + r() * SW, ky = y + r() * SH;
    for (let k = 3; k > 0; k--) { c.strokeStyle = `rgba(35,18,8,${0.5 - k * 0.1})`; c.fillStyle = 'rgba(45,25,12,0.7)'; c.beginPath(); c.ellipse(kx, ky, k * 5, k * 2.4, 0, 0, 7); if (k === 1) c.fill(); else c.stroke(); }
  }
  const g = c.createLinearGradient(0, y, 0, y + SH); g.addColorStop(0, 'rgba(0,0,0,0.3)'); g.addColorStop(0.12, 'rgba(0,0,0,0)'); g.addColorStop(0.86, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.38)');
  c.fillStyle = g; c.fillRect(x, y, SW, SH);
  c.restore();
}
function arrow(c, x, y, dir) { // flèche peinte, centrée en (x, y)
  c.save(); c.translate(x, y); if (dir === 'left') c.rotate(-Math.PI / 2);
  c.beginPath(); c.moveTo(0, -42); c.lineTo(32, -4); c.lineTo(13, -6); c.lineTo(11, 40); c.lineTo(-11, 40); c.lineTo(-13, -6); c.lineTo(-32, -4); c.closePath(); c.fill(); c.restore();
}
function makeAtlas(anisotropy) {
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const c = cv.getContext('2d'), r = rng(23);
  const origin = (i) => [(i % 2) * SW, Math.floor(i / 2) * SH];
  for (const [name, i] of Object.entries(SLOTS)) {
    const [x, y] = origin(i);
    paintWood(c, x, y, r, name === 'post' || name === 'end' ? '#6a4a30' : name === 'back' ? '#7c5736' : '#85603c');
    const t = TEXT[name];
    if (!t) continue;
    const [word, dir] = t;
    c.fillStyle = '#f1e9d6'; c.font = '700 78px system-ui, "Segoe UI", Roboto, Arial, sans-serif'; c.textBaseline = 'middle'; c.textAlign = 'center';
    arrow(c, x + (dir === 'left' ? 96 : 436), y + SH / 2, dir);
    c.fillText(word, x + (dir === 'left' ? 308 : 216), y + SH / 2 + 4, 300);
    // peinture usée : de fines éraflures couleur bois par-dessus
    for (let k = 0; k < 260; k++) { c.fillStyle = `rgba(122,88,54,${0.35 + r() * 0.5})`; c.fillRect(x + r() * SW, y + 16 + r() * (SH - 32), 1 + r() * 9, 0.8 + r() * 1.4); }
    // clous
    for (const nx of [30, SW - 30]) for (const ny of [22, SH - 22]) { if (dir === 'left' && nx < 100) continue; c.fillStyle = '#26211c'; c.beginPath(); c.arc(x + nx, y + ny, 6, 0, 7); c.fill(); c.fillStyle = 'rgba(220,215,205,0.5)'; c.beginPath(); c.arc(x + nx - 1.5, y + ny - 1.5, 2, 0, 7); c.fill(); }
  }
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = anisotropy;
  return tex;
}
// coordonnées de texture (0..1 dans la bande), avec une petite marge contre les bavures des mipmaps
function slotUV(slot, u, v) {
  const i = SLOTS[slot], m = 3;
  return [((i % 2) * SW + m + u * (SW - 2 * m)) / W, 1 - (Math.floor(i / 2) * SH + m + (1 - v) * (SH - 2 * m)) / H];
}

// ---------------------------------------------------------------- Géométrie
// Planche : contour 2D convexe (vu de face, sens trigonométrique) extrudé sur son épaisseur.
function plank(outline, z, depth, front, back) {
  const P = [], U = [];
  const xs = outline.map((p) => p[0]), ys = outline.map((p) => p[1]);
  const x0 = Math.min(...xs), w = Math.max(...xs) - x0, y0 = Math.min(...ys), h = Math.max(...ys) - y0;
  const vert = (x, y, zz, slot, u, v) => { P.push(x, y, zz); U.push(...slotUV(slot, u, v)); };
  for (let i = 1; i < outline.length - 1; i++) {
    for (const k of [0, i, i + 1]) { const [x, y] = outline[k]; vert(x, y, z + depth / 2, front, (x - x0) / w, (y - y0) / h); }
    for (const k of [0, i + 1, i]) { const [x, y] = outline[k]; vert(x, y, z - depth / 2, back, 1 - (x - x0) / w, (y - y0) / h); }
  }
  for (let i = 0; i < outline.length; i++) {
    const [ax, ay] = outline[i], [bx, by] = outline[(i + 1) % outline.length], f = z + depth / 2, r = z - depth / 2;
    vert(ax, ay, f, 'end', 0, 0.3); vert(ax, ay, r, 'end', 0, 0.7); vert(bx, by, r, 'end', 1, 0.7);
    vert(ax, ay, f, 'end', 0, 0.3); vert(bx, by, r, 'end', 1, 0.7); vert(bx, by, f, 'end', 1, 0.3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  geo.computeVertexNormals();
  return geo;
}
function post(x, z, bottom, top, r) {
  const cyl = new THREE.CylinderGeometry(0.075, 0.095, top - bottom, 7), uv = cyl.attributes.uv;
  // le fil du bois suit la hauteur : la bande est couchée le long du poteau
  for (let i = 0; i < uv.count; i++) { const [u, v] = slotUV('post', uv.getY(i), uv.getX(i)); uv.setXY(i, u, v); }
  cyl.rotateY(r() * 6.28); cyl.translate(x, (top + bottom) / 2, z);
  const flat = cyl.toNonIndexed(); cyl.dispose();
  return flat;
}

const HALF_POSTS = 0.8; // demi-écartement des poteaux (m) : près des bouts, pour ne pas cacher le texte au dos
// Un panneau dans son repère (x vers la droite du lecteur, face avant vers +z), puis posé dans le monde (placed = false : reste
// dans son repère, pied à l'origine, pour le panneau renversable).
function signGeometry(sign, height, r, placed = true) {
  const fx = Math.sin(sign.yaw), fz = Math.cos(sign.yaw), y = height(sign.x, sign.z), parts = [];
  for (const side of [-1, 1]) {
    const px = sign.x - fz * side * HALF_POSTS, pz = sign.z + fx * side * HALF_POSTS;
    parts.push(post(side * HALF_POSTS, -0.09, height(px, pz) - y - 0.4, 2.12 + (r() - 0.5) * 0.06, r));
  }
  sign.boards.forEach((b, k) => {
    const cy = 1.8 - k * 0.52, j = () => (r() - 0.5) * 0.035, L = -0.9, R = 0.9, h = 0.22;
    const outline = b.front.endsWith('-left')
      ? [[L + 0.25, cy - h + j()], [R, cy - h + j()], [R, cy + h + j()], [L + 0.25, cy + h + j()], [L - 0.1, cy]]
      : [[L, cy - h + j()], [R, cy - h + j()], [R + j(), cy + h + j()], [L + j(), cy + h + j()]];
    const g = plank(outline, 0.02, 0.07, b.front, b.back || 'back');
    g.translate(0, -cy, 0); g.rotateZ((r() - 0.5) * 0.035); g.translate(0, cy, 0); // posée un peu de travers
    parts.push(g);
  });
  const geo = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  if (placed) { geo.rotateY(sign.yaw + Math.PI); geo.translate(sign.x, y, sign.z); }
  return geo;
}

// Le panneau du départ, renversable (physique des objets, props.js) : mêmes cotes que la géométrie ci-dessus.
export const LOOSE_SIGN = {
  mass: 28, size: [1.9, 2.12, 0.2], com: 1.2, shape: 'box', rate: 1.2,
  spheres: [
    ...[-0.8, 0.8].flatMap((x) => [0.2, 0.6, 1].map((y) => [x, y - 1.2, -0.05, 0.11])),
    ...[1.28, 1.8].flatMap((y) => [-0.65, 0, 0.65].map((x) => [x, y - 1.2, 0, 0.22])),
  ],
};

const CAR_ROOM = 4.2; // m entre un panneau et la voiture (demi-longueur 2,3 m + demi-panneau 0,9 m + marge)
// Distance du point à la course de la voiture dans la seconde qui vient.
function fromCar(x, z, car) {
  if (!car) return Infinity;
  const dx = x - car.x, dz = z - car.z, vx = car.vx || 0, vz = car.vz || 0, t = Math.max(0, Math.min(1, (dx * vx + dz * vz) / (vx * vx + vz * vz || 1)));
  return Math.hypot(dx - vx * t, dz - vz * t);
}
// Écarte un panneau des obstacles déjà posés (troncs, rochers, décor), en s'éloignant du chemin. Il n'apparaît jamais là où se
// trouve la voiture (module arrivé en route).
export function freeSpot(sign, colliders, car) {
  const fx = Math.sin(sign.yaw), fz = Math.cos(sign.yaw);
  let far = null, best = -1;
  for (const [side, ahead] of [[0, 0], [0, 2], [0, -2], [1.2, 0], [1.2, 2.5], [0, 4], [0, -4], [2.4, 0], [0, 8], [0, -8], [0, 12], [0, -12]]) {
    const x = sign.x - fz * side + fx * ahead, z = sign.z + fx * side + fz * ahead, d = fromCar(x, z, car);
    if (d > best) { best = d; far = { ...sign, x, z }; }
    if (d < CAR_ROOM) continue;
    let hit = false;
    colliders.query(x, z, (c) => { if (Math.hypot(c.x - x, c.z - z) < c.r + 1.4) hit = true; });
    if (!hit) return { ...sign, x, z };
  }
  return fromCar(sign.x, sign.z, car) < CAR_ROOM ? far : sign;
}

// ---------------------------------------------------------------- Repère à l'écran
const CSS = `
#guide { position: fixed; right: var(--right, 16px); top: calc(var(--top, 14px) + 52px); z-index: 1; margin: 0; padding: 5px 10px; list-style: none; display: grid; grid-template-columns: 14px auto auto; gap: 1px 7px; align-items: center; border-radius: 10px; background: var(--glass, rgba(11,13,18,.38)); color: var(--text, #f4f4f2); font-size: 12.5px; line-height: 1.45; font-variant-numeric: tabular-nums; pointer-events: none; text-shadow: 0 1px 3px rgba(0,0,0,.6); }
#guide li { display: contents; }
#guide li[hidden], #guide[hidden], body.lake-aboard #guide { display: none !important; }
#guide svg { width: 14px; height: 14px; fill: currentColor; stroke: none; }
#guide b { font-weight: 400; }
#guide span { text-align: right; color: var(--text-2, rgba(244,244,242,.72)); min-width: 3.2em; }
@media (pointer: coarse) { #guide { background: rgba(11,13,18,.46); } }
/* écran étroit : sous le compteur et l'avertissement de casse, au-dessus des boutons */
@media (max-width: 600px) { #guide { top: calc(var(--top, 14px) + 112px); font-size: 12px; } }
`;
const ARROW = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 2l7.5 19L12 16.5 4.500 21z"/></svg>';

function makeCompass(targets) {
  const style = document.createElement('style'); style.textContent = CSS; document.head.append(style);
  const list = document.createElement('ul'); list.id = 'guide'; list.setAttribute('aria-label', 'Directions');
  const rows = targets.map((target) => {
    const li = document.createElement('li'); li.innerHTML = ARROW;
    const name = document.createElement('b'), far = document.createElement('span'); li.append(name, far); list.append(li);
    return { target, li, arrow: li.firstChild, name, far, angle: 0, deg: null, text: '', word: '' };
  });
  document.body.append(list);
  return { style, list, rows };
}

let S = null;
const DIR = new THREE.Vector3();

function refresh(ctx) {
  const { car, camera } = ctx;
  camera.getWorldDirection(DIR);
  const len = Math.hypot(DIR.x, DIR.z) || 1, fx = DIR.x / len, fz = DIR.z / len;
  for (const row of S.ui.rows) {
    const t = row.target, dx = t.x - car.x, dz = t.z - car.z, d = Math.hypot(dx, dz);
    const hidden = t.id === 'start' && d < t.near;
    if (row.li.hidden !== hidden) row.li.hidden = hidden;
    if (hidden) continue;
    row.angle = unwrap(row.angle, screenAngle(fx, fz, dx, dz));
    const deg = Math.round((row.angle * 180) / Math.PI / 3) * 3;
    if (deg !== row.deg) { row.deg = deg; row.arrow.style.transform = `rotate(${deg}deg)`; }
    const word = label(t.id, d), text = distanceText(d, t.near);
    if (word !== row.word) row.name.textContent = row.word = word;
    if (text !== row.text) row.far.textContent = row.text = text;
  }
}

export default {
  name: 'guide',
  init(ctx) {
    const { scene, terrain, colliders } = ctx, r = rng(5);
    const atlas = makeAtlas(Math.min(4, ctx.renderer.capabilities.getMaxAnisotropy()));
    const signs = signLayout(terrain.PATHS).map((s) => freeSpot(s, colliders, ctx.car));
    const material = new THREE.MeshLambertMaterial({ map: atlas });
    // le premier (au départ) se renverse si le module des objets est là ; les autres arrêtent la voiture
    const loose = ctx.addProp ? 1 : 0;
    const parts = signs.map((s, i) => signGeometry(s, terrain.height, r, i >= loose));
    if (loose) ctx.addProp({ name: 'sign-start', def: LOOSE_SIGN, geometry: parts[0], material, x: signs[0].x, z: signs[0].z, yaw: signs[0].yaw + Math.PI });
    const fixed = parts.slice(loose), geometry = mergeGeometries(fixed);
    for (const p of fixed) p.dispose();
    const mesh = new THREE.Mesh(geometry, material); mesh.name = 'signs'; mesh.castShadow = true; mesh.receiveShadow = true;
    scene.add(mesh);
    // les deux poteaux arrêtent la voiture
    signs.forEach((s, i) => { if (i >= loose) for (const side of [-1, 1]) colliders.add(s.x - Math.cos(s.yaw) * side * HALF_POSTS, s.z + Math.sin(s.yaw) * side * HALF_POSTS, 0.12, 'sign', i, 2.15); });
    S = { mesh, atlas, signs, ui: makeCompass(destinations(terrain)), t: 1 };
  },
  update(dt, ctx) {
    if (!S) return;
    const away = ctx.state.cameraOverride; // barque, pêche : le repère s'efface
    if (S.ui.list.hidden !== away) S.ui.list.hidden = away;
    if (away || (S.t += dt) < 0.12) return;
    S.t = 0; refresh(ctx);
  },
  dispose(ctx) {
    if (!S) return;
    ctx.scene.remove(S.mesh); S.mesh.geometry.dispose(); S.mesh.material.dispose(); S.atlas.dispose();
    S.ui.list.remove(); S.ui.style.remove(); S = null;
  },
};
