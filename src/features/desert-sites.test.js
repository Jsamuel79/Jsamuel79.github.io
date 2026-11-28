// Lieux du désert : placement, obstacles et « R libère toujours ». node --test src/features/desert*.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../terrain.js';
import { Car } from '../car.js';
import { colliders } from '../collide.js';
import { ARCH, MESA, SPIRE, POND, WELL, CHEST, BOAT, CAIRNS, archFeet, footLevel, footRadius, siteHits, roundHit, inSite, clearSites, insideRock, palmSpots, tuftSpots, pondDepth, mesaRadius, rockLift, liftCamera } from './desert-sites.js';
import { KINDS, layoutDesert } from './desert-layout.js';
import { mesaGeometry } from './desert-geo.js';

const ground = T.height;
const palms = palmSpots(ground);
const hits = siteHits(ground, palms, 5.6);

test('tous les lieux sont dans le désert, et le décor semé les évite', () => {
  const points = [ARCH, MESA, SPIRE, POND, WELL, CHEST, BOAT, ...CAIRNS.map(([x, z]) => ({ x, z }))];
  for (const p of points) assert.ok(T.biome(p.x, p.z, {}).desert > 0.8, `${p.x},${p.z}`);
  const sown = layoutDesert(T), layout = clearSites(sown);
  for (const k of KINDS) {
    for (const it of layout[k.name]) assert.ok(sown[k.name].includes(it), 'le reste ne bouge pas');
    assert.ok(layout[k.name].length >= k.count * 0.5, k.name);
    for (const it of layout[k.name]) assert.ok(!inSite(it.x, it.z), `${k.name} sur un lieu`);
  }
});

test('assez d’obstacles précis : chaque cercle est fini et assez petit pour la grille de collisions', () => {
  for (const c of hits) assert.ok(Number.isFinite(c.x + c.z + c.r + c.h) && c.r > 0 && c.r <= 10, JSON.stringify(c));
});

test('le passage sous l’arche reste large', () => {
  const [a, b] = archFeet();
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) - a.r - b.r > 8);
  const dx = Math.sin(ARCH.yaw), dz = Math.cos(ARCH.yaw);
  for (let s = -7; s <= 7; s++) for (const c of hits) assert.ok(Math.hypot(ARCH.x + dx * s - c.x, ARCH.z + dz * s - c.z) > c.r + 1.9, `bouché à ${s}`);
});

test('la route du chemin à l’arche n’est barrée par rien (lieux et décor semé)', () => {
  const layout = clearSites(layoutDesert(T));
  const all = [...hits, ...Object.values(layout).flat().flatMap((it) => it.hits)];
  const [x0, z0] = T.PATHS.desert.at(-1);
  for (let k = 0; k <= 1; k += 0.05) {
    const x = x0 + (ARCH.x - x0) * k, z = z0 + (ARCH.z - z0) * k;
    for (const c of all) assert.ok(Math.hypot(x - c.x, z - c.z) > c.r + 1.2, `obstacle ${c.x.toFixed(1)},${c.z.toFixed(1)}`);
  }
});

test('oasis : de l’eau, des palmiers hors de l’eau, des herbes au bord', () => {
  assert.ok(pondDepth(ground, POND.x, POND.z) > 0.1);
  assert.ok(palms.length >= 6, `${palms.length} palmiers`);
  for (const p of palms) assert.ok(ground(p.x, p.z) > POND.level);
  const tufts = tuftSpots(ground);
  assert.ok(tufts.length > 90, `${tufts.length} touffes`);
  for (const t of tufts) assert.ok(ground(t.x, t.z) > POND.level - 0.11);
});

test('le coffre est au pied de la peinture, hors de la roche ; la caméra sait quand elle y entre', () => {
  const base = (spec) => footLevel(ground, spec);
  const a = Math.atan2(CHEST.z - MESA.z, CHEST.x - MESA.x), d = Math.hypot(CHEST.x - MESA.x, CHEST.z - MESA.z);
  const face = footRadius(MESA, a, ground);
  assert.ok(d - face > 0.7 && d - face < 3, `à ${(d - face).toFixed(2)} m de la roche`);
  assert.ok(!insideRock(CHEST.x, ground(CHEST.x, CHEST.z) + 1, CHEST.z, base));
  assert.ok(insideRock(MESA.x, base(MESA) + 5, MESA.z, base));
  assert.ok(!insideRock(MESA.x, base(MESA) + MESA.h + 5, MESA.z, base));
  assert.ok(mesaRadius(MESA, 0, 0) > mesaRadius(MESA, 0, 0.5));
});

test('dos à la mesa, la caméra monte hors de la roche sans coller à la voiture', () => {
  const bases = new Map([[MESA.seed, footLevel(ground, MESA)], [SPIRE.seed, footLevel(ground, SPIRE)]]);
  const car = { x: 127, y: ground(127, -77), z: -77 }, at = { x: 119.6, y: car.y + 2.8, z: -77 };
  const lift = rockLift(at, car, bases);
  assert.ok(lift > 0 && lift < 12, `${lift} crans`);
  const p = liftCamera(at, car, lift);
  assert.ok(!insideRock(p.x, p.y, p.z, (s) => bases.get(s.seed)));
  assert.ok(Math.hypot(p.x - car.x, p.z - car.z) > 3);
  assert.equal(rockLift({ x: 60, y: 10, z: -40 }, car, bases), 0);
});

// voiture sans rendu (comme dans car.test.js)
const model = () => ({ position: { set() {} }, rotation: { set() {} }, userData: { parts: {}, tailMat: {}, wheels: [0, 1, 2, 3].map(() => ({ pivot: { position: {}, rotation: {} }, spin: { rotation: {} }, dir: 1 })) } });
const drive = (car, seconds, inp) => { for (let i = 0; i < seconds * 60; i++) car.update(1 / 60, { throttle: 0, brake: 0, steer: 0, hand: false, ...inp }); };
const freedom = (car) => Math.max(...[{ throttle: 1 }, { brake: 1 }].map((inp) => {
  const { x, z, yaw } = car;
  car.reset(x, z, yaw); drive(car, 2.5, inp);
  const d = Math.hypot(car.x - x, car.z - z);
  car.reset(x, z, yaw);
  return d;
}));

test('R libère la voiture poussée contre chaque lieu', () => {
  colliders.map.clear();
  for (const c of hits) colliders.add(c.x, c.z, c.r, 'desert-site', 0, c.h);
  const targets = [...archFeet(), MESA, SPIRE, WELL, CHEST, BOAT, { x: 94.5, z: -86.5 }, { x: 93.5, z: -83 }, { x: 100, z: -78 }, ...palms.slice(0, 4), ...CAIRNS.slice(0, 2).map(([x, z]) => ({ x, z }))];
  const car = new Car(model());
  for (const t of targets) for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2 + 0.3, d = t === MESA ? 14 : 6;
    car.reset(t.x + Math.sin(a) * d, t.z + Math.cos(a) * d, a + Math.PI);
    drive(car, 3, { throttle: 0.7 });
    car.blocked = 10; // des secondes de commandes sans bouger
    car.recover();
    assert.ok(!car.touching(), `touche encore près de ${t.x},${t.z}`);
    assert.ok(freedom(car) > 2.5, `ne repart pas près de ${t.x},${t.z}`);
  }
  colliders.map.clear();
});

test('aiguille : tout le pied dessiné, à hauteur de voiture, est dans son cercle de collision', () => {
  const c = roundHit(SPIRE, ground), geometry = mesaGeometry({ ...SPIRE, ground }, footLevel(ground, SPIRE)), p = geometry.attributes.position;
  let out = -Infinity, n = 0;
  for (let i = 0; i < p.count; i++) {
    const h = p.getY(i) - ground(p.getX(i), p.getZ(i));
    if (h < 0.35 || h > 1.4) continue;
    n++; out = Math.max(out, Math.hypot(p.getX(i) - c.x, p.getZ(i) - c.z) - c.r);
  }
  assert.ok(n > 10 && out < 0.15, `${n} points, dépasse de ${out.toFixed(2)} m`);
  assert.ok(hits.some((o) => o.x === c.x && o.z === c.z && o.r === c.r));
});

test('aiguille : pas de poche — arrêtée contre elle, la voiture en repart d’une seule manœuvre', () => {
  colliders.map.clear();
  const decor = Object.values(clearSites(layoutDesert(T))).flat().flatMap((it) => it.hits);
  for (const c of [...hits, ...decor]) colliders.add(c.x, c.z, c.r, 'desert-site', 0, c.h);
  const car = new Car(model()), s = roundHit(SPIRE, ground), stuck = [];
  const moves = [{ throttle: 1 }, { brake: 1 }, { throttle: 1, steer: 1 }, { throttle: 1, steer: -1 }, { brake: 1, steer: 1 }, { brake: 1, steer: -1 }];
  for (let i = 0; i < 36; i++) for (const d of [s.r + 2.6, s.r + 4]) for (const turn of [-0.5, 0, 0.5]) {
    const a = (i / 36) * Math.PI * 2;
    car.reset(s.x + Math.sin(a) * d, s.z + Math.cos(a) * d, a + Math.PI + turn);
    if (car.touching()) continue;
    drive(car, 2, { throttle: 0.8 });
    const { x, z, yaw } = car;
    if (Math.hypot(x - s.x, z - s.z) > s.r + 3.6) continue;
    const free = moves.some((inp) => { car.reset(x, z, yaw); drive(car, 3, inp); return Math.hypot(car.x - x, car.z - z) > 4; });
    if (!free) stuck.push(`${x.toFixed(1)},${z.toFixed(1)}`);
  }
  colliders.map.clear();
  assert.deepEqual(stuck, []);
});
