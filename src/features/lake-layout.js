// Lac : où poser quoi (cabane, nappes de nénuphars, rives). Règles sans rendu, testables sous node.
// Repère du ponton : s le long du ponton (vers le large), side en travers (+ = ouest, côté cabane ; - = est, côté barque).
import { rng } from './lake-build.js';
import { PIER, BOAT, pierNearest } from './lake-logic.js';
import { legacyDistance, jumpZone } from '../terrain.js';
import { onRoad } from '../road.js';

export function pierPoint(geo, s, side) {
  const { x, z, dx, dz } = geo.pier;
  return { x: x + dx * s + dz * side, z: z + dz * s - dx * side };
}
// inverse : coordonnées (s, side) d'un point du monde
export function pierCoords(geo, x, z) {
  const { pier } = geo, rx = x - pier.x, rz = z - pier.z;
  return { s: rx * pier.dx + rz * pier.dz, side: rx * pier.dz - rz * pier.dx };
}
// Couloir de départ de la barque, de son amarrage vers le large : aucun nénuphar n'y pousse.
export function inBoatLane(geo, x, z, margin = 0) {
  const m = pierCoords(geo, geo.mooring.x, geo.mooring.z), p = pierCoords(geo, x, z);
  return p.s > m.s - 4 && p.s < m.s + 11 && Math.abs(p.side - m.side) < 2 + margin;
}
export const angleGap = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

// ---------------------------------------------------------------- Cabane de pêcheur
export const CABIN = { w: 3, d: 2.4, wall: 2.05, roof: 3.05 };
// À l'ouest du ponton, sur la berge, la façade tournée vers le bout du ponton.
export function cabinSpot(geo) {
  const p = pierPoint(geo, -1.4, 7.8), end = pierPoint(geo, PIER.len, 0);
  const yaw = Math.atan2(end.x - p.x, end.z - p.z), c = Math.cos(yaw), s = Math.sin(yaw);
  const world = (lx, lz) => ({ x: p.x + c * lx + s * lz, z: p.z - s * lx + c * lz });
  // plancher au-dessus du point le plus haut du terrain sous la cabane
  const corners = [-1, 1].flatMap((a) => [-1, 1].map((b) => world(a * CABIN.w * 0.5, b * CABIN.d * 0.5)));
  const hs = corners.map((q) => geo.height(q.x, q.z));
  const floor = Math.max(...hs, geo.height(p.x, p.z), geo.WATER_Y) + 0.12;
  // [lx, lz, rayon] : le corps, la terrasse (banc, caisse, cannes), les deux tonneaux, le séchoir à filet
  const circles = [
    [-0.75, 0, 1.3], [0.75, 0, 1.3],
    [-1.1, 1.75, 0.55], [0, 1.75, 0.55], [1.1, 1.75, 0.55],
    [1.84, 0.7, 0.26], [1.8, 0.16, 0.22],
    [2.45, -1.05, 0.15], [2.45, -0.52, 0.15], [2.45, 0, 0.15],
  ].map(([lx, lz, r]) => ({ ...world(lx, lz), r, h: floor + CABIN.roof - geo.height(p.x, p.z) }));
  return { x: p.x, z: p.z, yaw, floor, low: Math.min(...hs), circles, world };
}
// Emprise du toit (demi-largeur, demi-profondeur) dans le repère de la cabane.
const EAVE = { x: CABIN.w / 2 + 0.2, z: CABIN.d / 2 + 0.28 };
function inCabinBox(spot, x, y, z, margin, top) {
  const dx = x - spot.x, dz = z - spot.z, c = Math.cos(spot.yaw), s = Math.sin(spot.yaw);
  const lx = c * dx - s * dz, lz = s * dx + c * dz;
  return Math.abs(lx) <= EAVE.x + margin && Math.abs(lz) <= EAVE.z + margin && y <= spot.floor + top(Math.abs(lz));
}
// La caméra est-elle dans la boîte orientée de la cabane (toit et tuyau compris, avec une marge) ?
export const insideCabin = (spot, x, y, z) => inCabinBox(spot, x, y, z, 0.45, () => CABIN.roof + 0.55);
// Position de caméra à éviter : dans la boîte, ou d'où le toit à deux pentes cache la voiture.
// reach : on vise à cette distance de la voiture, côté caméra (2 : l'arrière doit se voir aussi, pas seulement le centre).
export function cabinBlocks(spot, x, y, z, car, reach = 0) {
  if (insideCabin(spot, x, y, z)) return true;
  const slope = (CABIN.roof - CABIN.wall) / (CABIN.d / 2), roof = (lz) => CABIN.roof - lz * slope;
  const d = Math.hypot(x - car.x, z - car.z) || 1, tx = car.x + ((x - car.x) / d) * reach, tz = car.z + ((z - car.z) / d) * reach;
  for (let k = 0.05; k <= 1; k += 0.05) {
    if (inCabinBox(spot, x + (tx - x) * k, y + (car.y + 1.2 - y) * k, z + (tz - z) * k, 0, roof)) return true;
  }
  return false;
}

// ---------------------------------------------------------------- Nénuphars
// [s, side, rayon, nombre] : quatre grandes nappes autour du ponton
const PIER_SHEETS = [[2.6, 6, 3.6, 75], [8.6, 6.4, 4.2, 90], [2.2, -8.4, 3.6, 70], [9.5, -9, 4, 80]];
// [angle autour du lac (degrés), recul depuis la berge (m), rayon, nombre]
const BANK_SHEETS = [[48, 4.6, 3.2, 38], [78, 4.5, 3.4, 40], [150, 5.5, 3.8, 48], [215, 4.8, 3.6, 40], [262, 5, 3.8, 44], [312, 4.6, 3.6, 40], [352, 5, 3, 30]];

// Liste mélangée (une qualité plus basse en garde le début : les nappes s'éclaircissent partout à la fois).
export function padLayout(geo) {
  const r = rng(97), { LAKE } = geo, pads = [];
  const sheets = PIER_SHEETS.map(([s, side, radius, n]) => ({ ...pierPoint(geo, s, side), radius, n, near: true }));
  for (const [deg, back, radius, n] of BANK_SHEETS) {
    const a = (deg * Math.PI) / 180, d = geo.shoreR(a) - back;
    sheets.push({ x: LAKE.x + Math.cos(a) * d, z: LAKE.z + Math.sin(a) * d, radius, n, near: false });
  }
  for (const sheet of sheets) {
    for (let i = 0, placed = 0; i < sheet.n * 8 && placed < sheet.n; i++) {
      // plus serré au cœur de la nappe, bords effilochés
      const a = r() * Math.PI * 2, d = Math.pow(r(), 0.62) * sheet.radius * (0.8 + 0.35 * Math.sin(a * 3 + sheet.x));
      const x = sheet.x + Math.cos(a) * d, z = sheet.z + Math.sin(a) * d, s = 0.2 + r() * r() * 0.26;
      if (geo.depth(x, z) < 0.2 || pierNearest(geo.pier, x, z).d < PIER.half + 0.7 || inBoatLane(geo, x, z, s)) continue;
      if (pads.some((p) => Math.hypot(p.x - x, p.z - z) < (p.s + s) * 0.82)) continue;
      pads.push({ x, z, s, a: r() * 6.28, tone: r(), near: sheet.near, flower: s > 0.25 && r() < (sheet.near ? 0.36 : 0.22), pink: r() < 0.45 });
      placed++;
    }
  }
  for (let i = pads.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [pads[i], pads[j]] = [pads[j], pads[i]]; }
  return pads;
}

// ---------------------------------------------------------------- Rives
export const SECTORS = 6;
// Chaque élément : { x, z, y, a, s, sector, layer } ; layer 0 = toujours, 1 = qualité moyenne et haute, 2 = haute seulement.
// Les gros rochers portent aussi r et h (collision de la voiture).
export function shoreLayout(geo, cabin = cabinSpot(geo)) {
  const r = rng(523), { LAKE } = geo;
  const out = { boulders: [], pebbles: [], cattails: [], rushes: [], tufts: [], blooms: [] };
  const spot = (a, back) => { const d = geo.shoreR(a) + back; return { x: LAKE.x + Math.cos(a) * d, z: LAKE.z + Math.sin(a) * d }; };
  const item = (list, p, a, layer, more) => list.push({
    x: p.x, z: p.z, y: geo.height(p.x, p.z), a: r() * 6.28, layer, sector: Math.floor(((((a / (Math.PI * 2)) % 1) + 1) % 1) * SECTORS) % SECTORS, ...more,
  });
  const nearCabin = (p, d) => Math.hypot(p.x - cabin.x, p.z - cabin.z) < d;
  const layerOf = (i) => (i % 5 < 3 ? 0 : i % 5 === 3 ? 1 : 2);

  // gros rochers : jamais sur un chemin, un couloir de saut, l'accès au ponton ou la cabane, ni là où la barque navigue
  for (let i = 0, n = 0; i < 400 && n < 24; i++) {
    const a = r() * Math.PI * 2, size = 0.5 + r() * r() * 0.7, p = spot(a, -0.5 + r() * 2.4);
    if (angleGap(a, PIER.angle) < 0.55 || nearCabin(p, 5) || legacyDistance(p.x, p.z) < size + 3.5 || jumpZone(p.x, p.z, size + 1) || geo.depth(p.x, p.z) > BOAT.minDepth - 0.1) continue;
    if (out.boulders.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < 3.5)) continue;
    const sy = 0.6 + r() * 0.35;
    item(out.boulders, p, a, 0, { s: size, sy, r: size * 0.85, h: size * sy });
    n++;
    // quelques cailloux au pied
    for (let k = 0; k < 3; k++) { const q = { x: p.x + (r() - 0.5) * size * 3.4, z: p.z + (r() - 0.5) * size * 3.4 }; item(out.pebbles, q, a, k ? 1 : 0, { s: 0.14 + r() * 0.2, sy: 0.55 + r() * 0.3 }); }
  }
  for (let i = 0, n = 0; i < 600 && n < 90; i++) {
    const a = r() * Math.PI * 2, p = spot(a, -1.1 + r() * 2.6);
    if (angleGap(a, PIER.angle) < 0.17 || nearCabin(p, 2.8) || legacyDistance(p.x, p.z) < 2.2) continue;
    item(out.pebbles, p, a, layerOf(n), { s: 0.1 + r() * r() * 0.26, sy: 0.5 + r() * 0.35 });
    n++;
  }
  // massettes : les pieds dans l'eau peu profonde, par groupes ; deux touffes de part et d'autre du ponton
  const reedOk = (a, p) => angleGap(a, PIER.angle) > 0.34 && geo.depth(p.x, p.z) > -0.08 && geo.depth(p.x, p.z) < 0.55 && !nearCabin(p, 2.6)
    && legacyDistance(p.x, p.z) > 2.5 && pierNearest(geo.pier, p.x, p.z).d > PIER.half + 1.5 && !inBoatLane(geo, p.x, p.z);
  const groups = [PIER.angle - 0.42, PIER.angle + 0.44];
  for (let i = 0; i < 26; i++) groups.push((i / 26) * Math.PI * 2 + (r() - 0.5) * 0.16);
  let c = 0;
  for (const g of groups) {
    for (let i = 0, n = 2 + Math.floor(r() * 4), tries = 0; i < n && tries < 24; tries++) {
      const a = g + (r() - 0.5) * 0.1, p = spot(a, -2.4 + r() * 2.2);
      if (!reedOk(a, p)) continue;
      item(out.cattails, p, a, layerOf(c++), { s: 0.8 + r() * 0.45 }); i++;
    }
  }
  for (let i = 0, n = 0; i < 500 && n < 100; i++) {
    const a = r() * Math.PI * 2, p = spot(a, -1.6 + r() * 2);
    if (!reedOk(a, p)) continue;
    item(out.rushes, p, a, layerOf(n), { s: 0.7 + r() * 0.7 }); n++;
  }
  // touffes d'herbe et fleurs sur la berge nue
  const bankOk = (a, p) => geo.depth(p.x, p.z) < -0.04 && !nearCabin(p, 2.4) && legacyDistance(p.x, p.z) > 2 && !(angleGap(a, PIER.angle) < 0.12);
  for (let i = 0, n = 0; i < 1600 && n < 450; i++) {
    const a = r() * Math.PI * 2, p = spot(a, 0.2 + r() * r() * 6);
    if (!bankOk(a, p)) continue;
    item(out.tufts, p, a, layerOf(n), { s: 0.7 + r() * 0.8 }); n++;
  }
  for (let i = 0, n = 0; i < 600 && n < 110; i++) {
    const a = r() * Math.PI * 2, p = spot(a, 0.8 + r() * 4.5);
    if (!bankOk(a, p)) continue;
    item(out.blooms, p, a, layerOf(n), { s: 0.8 + r() * 0.5, hue: Math.floor(r() * 3) }); n++;
  }
  // la route, après les tirages : le reste de la rive ne bouge pas
  const room = { boulders: (o) => o.r, pebbles: (o) => o.s, cattails: () => 0.4, rushes: () => 0.4, tufts: () => 0.3, blooms: () => 0.3 };
  for (const key in out) out[key] = out[key].filter((o) => !onRoad(o.x, o.z, room[key](o)));
  return out;
}
