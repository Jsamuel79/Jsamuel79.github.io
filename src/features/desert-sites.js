// Lieux du désert : positions, formes de collision et tirages. Fonctions pures (ni three ni DOM), testées avec node --test.
// Convention : cap « yaw » comme la voiture (avant = sin yaw, cos yaw) ; angle polaire a autour d'un centre : x = cos a, z = sin a.
import { vnoise } from '../terrain.js';
import { onRoad } from '../road.js';
import { rng } from './desert-layout.js';

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

export const WIND = { x: 0.96, z: 0.28 }; // même vent d'ouest que les dunes et le sable qui file

// L'arche s'ouvre dans l'axe d'arrivée du chemin ; la mesa se voit à travers, depuis le bout du chemin.
export const ARCH = { x: 80, z: -48, yaw: Math.atan2(0.94, -0.34), span: 13, height: 8.4 };
export const MESA = { x: 113, z: -77, r: 7.2, h: 20, seed: 3, glyph: true }; // glyph : peintures sur sa face est
// à l'écart du pied de dune à l'ouest : plus près, la voiture restait prise entre la roche devant et la pente derrière
export const SPIRE = { x: 132, z: -62, r: 2.1, h: 10, seed: 11 };
export const POND = { x: 116, z: -33, r: 11, level: 1.55 }; // cuvette naturelle entre deux dunes
export const WELL = { x: 90, z: -81, r: 1.15 };
// pans de mur en ruine : [x0, z0, x1, z1, hauteur au début, hauteur à la fin]
export const WALLS = [
  [94.5, -86.5, 101.5, -84.5, 2.4, 0.7],
  [94.5, -86.5, 93.2, -82.6, 2.4, 1.2],
  [100.2, -79.6, 99.2, -76.4, 0.9, 1.7],
];
export const GLYPH_ANGLE = 0.12;   // face de la mesa peinte, tournée vers l'est : il faut en faire le tour
export const CHEST = { x: 127.1, z: -74.9, yaw: Math.PI / 2 + 0.25 }; // au pied de la peinture
export const BOAT = { x: 131, z: -43.5, yaw: 0.7 };
export const CAIRNS = [[67.3, -43], [88.5, -56], [102, -45], [104, -34], [97, -62], [105, -69]]; // au bord de la route, jamais dessus

// ---------------------------------------------------------------- Roches en colonne (mesa, aiguille)
// Rayon à l'angle a et à la hauteur t (0 = pied, 1 = sommet) : éboulis, falaise à ressauts, chapeau en surplomb.
export function mesaRadius(spec, a, t) {
  let p;
  if (t < 0.2) p = lerp(1.32, 1.02, smooth(0, 0.2, t)) - Math.min(0, t) * 0.9; // sous le pied, l'éboulis continue de s'étaler
  else p = 1.02 - 0.1 * smooth(0.42, 0.46, t) - 0.08 * smooth(0.66, 0.7, t) - 0.05 * smooth(0.2, 0.9, t) + 0.1 * smooth(0.84, 0.87, t) - 0.07 * smooth(0.95, 1, t);
  const c = Math.cos(a), s = Math.sin(a), k = spec.seed;
  const flute = (vnoise(c * 2.1 + k, s * 2.1 + k * 3) - 0.5) * 0.5 + (vnoise(c * 6.5 + k * 7, s * 6.5 + t * 2.5) - 0.5) * 0.2;
  return spec.r * p * (1 + flute);
}

// Altitude du pied d'une colonne : près du point le plus bas du pourtour (côté haut, la roche sort du sable).
export function footLevel(ground, spec) {
  let low = Infinity;
  for (let i = 0; i < 16; i++) low = Math.min(low, ground(spec.x + Math.cos(i * 0.3927) * spec.r, spec.z + Math.sin(i * 0.3927) * spec.r));
  return low + 0.9;
}
// Rayon de la roche là où elle sort du sable (à « up » mètres au-dessus), dans la direction a.
export function footRadius(spec, a, ground, base = footLevel(ground, spec), up = 0.7) {
  let r = spec.r;
  for (let i = 0; i < 8; i++) {
    const h = ground(spec.x + Math.cos(a) * r, spec.z + Math.sin(a) * r);
    r = (r + mesaRadius(spec, a, Math.min(0.9, (h + up - base) / spec.h))) / 2;
  }
  return r;
}

// Cercles de collision qui suivent le pied de la forme (mesuré à hauteur de voiture).
export function columnHits(spec, ground, around = 16, circle = spec.r > 4 ? 1.9 : spec.r * 0.55) {
  const out = [], base = footLevel(ground, spec);
  let inner = Infinity;
  for (let i = 0; i < around; i++) {
    const a = (i / around) * Math.PI * 2, r = footRadius(spec, a, ground, base);
    inner = Math.min(inner, r);
    const d = Math.max(0, r - circle - 0.1);
    out.push({ x: spec.x + Math.cos(a) * d, z: spec.z + Math.sin(a) * d, r: circle, h: spec.h });
  }
  out.push({ x: spec.x, z: spec.z, r: Math.min(inner - 0.6, 9), h: spec.h });
  return out;
}

// Un seul cercle autour du pied d'une colonne étroite : tout le bas de la roche est dedans (le nez ou l'arrière n'y entre pas)
// et son contour rond ne fait pas de creux où la voiture se coincerait.
export function roundHit(spec, ground, around = 48) {
  const base = footLevel(ground, spec), rim = [];
  for (let i = 0; i < around; i++) {
    const a = (i / around) * Math.PI * 2;
    const r = Math.max(...[0.35, 0.7, 1.05, 1.4].map((up) => footRadius(spec, a, ground, base, up)));
    rim.push({ x: spec.x + Math.cos(a) * r, z: spec.z + Math.sin(a) * r });
  }
  const far = (c) => rim.reduce((m, p) => (Math.hypot(p.x - c.x, p.z - c.z) > Math.hypot(m.x - c.x, m.z - c.z) ? p : m));
  const c = { x: spec.x, z: spec.z }; // plus petit cercle englobant, par approches successives
  for (let i = 1; i <= 200; i++) { const p = far(c); c.x += (p.x - c.x) / (i + 1); c.z += (p.z - c.z) / (i + 1); }
  const p = far(c);
  return { x: c.x, z: c.z, r: Math.hypot(p.x - c.x, p.z - c.z) + 0.1, h: spec.h }; // 0,1 m : grain de la roche dessinée
}

// ---------------------------------------------------------------- Arche
// Pieds de l'arche : deux de part et d'autre du passage (axe local X).
export function archFeet(a = ARCH) {
  const cx = Math.cos(a.yaw), cz = -Math.sin(a.yaw);
  return [-1, 1].map((side) => ({ x: a.x + cx * side * a.span / 2, z: a.z + cz * side * a.span / 2, r: 2.15, h: a.height + 1 }));
}

export function wallHits(walls = WALLS, step = 0.75) {
  const out = [];
  for (const [x0, z0, x1, z1, h0, h1] of walls) {
    const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / step);
    for (let i = 0; i <= n; i++) out.push({ x: lerp(x0, x1, i / n), z: lerp(z0, z1, i / n), r: 0.4, h: lerp(h0, h1, i / n) });
  }
  return out;
}

// ---------------------------------------------------------------- Zones réservées : le décor semé (cactus, rochers) les évite
// (128, -63) : ancienne place de l'aiguille, gardée dégagée pour que rien ne reforme un cul-de-sac au pied de la dune.
const ZONES = [
  ...archFeet().map((f) => [f.x, f.z, 4]),
  [ARCH.x, ARCH.z, 6], [MESA.x, MESA.z, MESA.r * 1.5], [SPIRE.x, SPIRE.z, 5], [128, -63, 5], [POND.x, POND.z, POND.r + 2], [POND.x + 3, POND.z - 8, 6],
  [WELL.x, WELL.z, 5], ...WALLS.map(([x0, z0, x1, z1]) => [(x0 + x1) / 2, (z0 + z1) / 2, Math.hypot(x1 - x0, z1 - z0) / 2 + 2]),
  [CHEST.x, CHEST.z, 5], [BOAT.x, BOAT.z, 5], ...CAIRNS.map(([x, z]) => [x, z, 2]),
];
export function inSite(x, z, room = 0) { return ZONES.some(([cx, cz, r]) => (x - cx) ** 2 + (z - cz) ** 2 < (r + room) ** 2); }
// Encombrement d'un élément semé : ses cercles de collision, ou sa taille visible s'il se traverse.
export const footprint = (it) => it.hits.reduce((m, h) => Math.max(m, Math.hypot(h.x - it.x, h.z - it.z) + h.r), 0.8 * it.scale);
// Retire du décor semé (layoutDesert) ce qui tombe sur un lieu ou sur la route. Après coup, pour ne pas déplacer les autres : un nouveau tirage
// avait amené de gros blocs devant la caméra à l'entrée du désert (plus de 1 ms de GPU).
export function clearSites(layout) {
  return Object.fromEntries(Object.entries(layout).map(([name, items]) => [name, items.filter((it) => !inSite(it.x, it.z, 0.8 * it.scale) && !onRoad(it.x, it.z, footprint(it)))]));
}

// ---------------------------------------------------------------- Oasis : palmiers et herbes posés selon la hauteur du sol
// ground(x, z) : hauteur du sol dessiné ; free(x, z, r) : faux si un obstacle déjà posé gêne (rochers du monde).
export function palmSpots(ground, free = () => true, count = 8, seed = 19) {
  const r = rng(seed), out = [];
  for (let tries = 0; out.length < count && tries < 3000; tries++) {
    const a = r() * Math.PI * 2, d = 3 + r() * (POND.r + 0.5);
    const x = POND.x + 1 + Math.cos(a) * d, z = POND.z - 2 + Math.sin(a) * d * 1.15;
    const above = ground(x, z) - POND.level;
    if (above < 0.12 || above > 1.5 || !free(x, z, 1) || out.some((p) => Math.hypot(p.x - x, p.z - z) < 4.4)) continue;
    out.push({ x, y: ground(x, z) - 0.15, z, yaw: r() * Math.PI * 2, scale: 0.8 + r() * 0.38, variant: out.length % 2 });
  }
  return out.filter((p) => !onRoad(p.x, p.z, 0.5)); // après le tirage : les autres palmiers ne bougent pas
}
// Herbes : serrées au bord de l'eau, quelques touffes plus loin sur le sable humide.
export function tuftSpots(ground, free = () => true, count = 150, seed = 23) {
  const r = rng(seed), out = [];
  for (let tries = 0; out.length < count && tries < count * 40; tries++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * (POND.r + 4);
    const x = POND.x + Math.cos(a) * d, z = POND.z - 1.5 + Math.sin(a) * d * 1.2;
    const above = ground(x, z) - POND.level;
    if (above < -0.1 || above > 1.1 || r() > (above < 0.3 ? 1 : 0.12) || !free(x, z, 0.2)) continue;
    // des brèches dans la ceinture d'herbe laissent voir l'eau et passer la voiture
    if (vnoise(x * 0.28 + 5, z * 0.28 + 9) < 0.43) continue;
    if (out.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < 0.16)) continue;
    out.push({ x, y: ground(x, z) - 0.04, z, yaw: r() * Math.PI * 2, scale: (0.55 + r() * 0.75) * (above < 0.3 ? 1 : 0.7) });
  }
  return out.filter((p) => !onRoad(p.x, p.z, 0.4));
}
// Profondeur d'eau (m) vue par la nappe : le bord du disque la ramène à zéro, la forme reste celle de la cuvette.
export function pondDepth(ground, x, z) {
  const d = Math.hypot(x - POND.x, (z - POND.z) * 0.85);
  const shore = (vnoise(x * 0.9 + 2, z * 0.9 + 7) - 0.5) * 0.08; // berge irrégulière
  return Math.min(POND.level - ground(x, z) + shore, (POND.r - d) * 0.14);
}

// Tous les obstacles des lieux (cercles { x, z, r, h }) ; palms : résultat de palmSpots, palmHeight : hauteur d'un palmier à l'échelle 1.
export function siteHits(ground, palms, palmHeight, boat = true) {
  return [
    ...archFeet(), ...columnHits(MESA, ground), roundHit(SPIRE, ground), ...wallHits(),
    { x: WELL.x, z: WELL.z, r: WELL.r, h: 2.4 },
    ...CAIRNS.map(([x, z]) => ({ x, z, r: 0.34, h: 0.9 })),
    ...palms.map((p) => ({ x: p.x, z: p.z, r: 0.34 * p.scale, h: palmHeight * 0.8 * p.scale, palm: p })), // palm : abattable
    { x: CHEST.x, z: CHEST.z, r: 0.62, h: 0.8 },
    ...(boat ? [-1.3, 0, 1.3] : []).map((o) => ({ x: BOAT.x + Math.sin(BOAT.yaw) * o, z: BOAT.z + Math.cos(BOAT.yaw) * o, r: 0.55, h: 0.7 })),
  ];
}

// ---------------------------------------------------------------- Caméra : jamais à l'intérieur de la roche
export const SOLIDS = [
  ...archFeet().map((f) => ({ x: f.x, z: f.z, r: 2.3, spec: null, h: ARCH.height })),
  { x: MESA.x, z: MESA.z, r: MESA.r * 2, spec: MESA, h: MESA.h },
  { x: SPIRE.x, z: SPIRE.z, r: SPIRE.r * 2, spec: SPIRE, h: SPIRE.h },
];
// base(spec) : altitude du pied de la forme.
export function insideRock(x, y, z, base) {
  for (const s of SOLIDS) {
    const dx = x - s.x, dz = z - s.z, d = Math.hypot(dx, dz);
    if (d > s.r) continue;
    if (!s.spec) return true;
    const t = (y - base(s.spec)) / s.spec.h;
    if (t < 1.05 && d < mesaRadius(s.spec, Math.atan2(dz, dx), Math.min(1, t)) + 0.5) return true;
  }
  return false;
}
// Position remontée de « lift » crans (0 = inchangée) : vers la voiture (à mi-chemin au plus) et vers le haut. out peut être at.
export function liftCamera(at, car, lift, out = {}) {
  const t = Math.min(0.5, lift * 0.1);
  out.x = at.x + (car.x - at.x) * t; out.z = at.z + (car.z - at.z) * t;
  out.y = at.y + lift * 0.8;
  return out;
}
// Nombre de crans nécessaires pour sortir la caméra de la roche. bases : Map graine -> altitude du pied.
// inside(x, y, z, base) : autre volume à éviter (la cabane du lac).
const _p = {};
export function rockLift(at, car, bases, inside = insideRock) {
  const base = (spec) => bases.get(spec.seed);
  let lift = 0;
  while (lift < 12) {
    liftCamera(at, car, lift, _p);
    if (!inside(_p.x, _p.y, _p.z, base)) break;
    lift++;
  }
  return lift;
}
