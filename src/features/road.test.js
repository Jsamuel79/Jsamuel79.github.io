// La route : tracé, relief, surfaces, texture et surtout rien dessus. node --test src/features/road.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../terrain.js';
import { ROAD, ROUTE, PATHS, START_INDEX, LENGTH, FAR, roadDistance, roadNearest, roadPoint, onRoad, removedRocks } from '../road.js';
import { colliders } from '../collide.js';
import { makeRocks } from '../world.js';
import { ARCH, POND, CAIRNS, clearSites, siteHits, palmSpots, tuftSpots, footprint } from './desert-sites.js';
import { layoutDesert } from './desert-layout.js';
import { makeGeography } from './lake-logic.js';
import { shoreLayout, cabinSpot } from './lake-layout.js';
import { COURSE, TYPES, courseSpot } from './props.js';
import { signLayout, destinations } from './guide-logic.js';
import { bakeRoad, CELL, RANGE } from './road-texture.js';
import { rollMix } from '../audio.js';

const ground = (x, z) => T.height(x, z);
const clearOf = (x, z, r, what) => assert.ok(roadDistance(x, z) - r >= ROAD.edge + 0.3, `${what} sur la route : ${x.toFixed(1)}, ${z.toFixed(1)} (${(roadDistance(x, z) - r).toFixed(2)} m)`);

test('une route continue : du ponton au départ, sous l’arche, jusqu’à l’oasis', () => {
  for (let i = 1; i < ROUTE.length; i++) {
    const d = Math.hypot(ROUTE[i].x - ROUTE[i - 1].x, ROUTE[i].z - ROUTE[i - 1].z);
    assert.ok(d > 0.05 && d < 1.6, `trou ou doublon à ${i} : ${d}`);
  }
  assert.deepEqual(PATHS.lake[0], [0, 0]);
  assert.deepEqual(PATHS.desert[0], [0, 0]);
  assert.deepEqual([ROUTE[START_INDEX].x, ROUTE[START_INDEX].z], [0, 0]);
  const pier = destinations(T).find((d) => d.id === 'lake'), [lx, lz] = PATHS.lake.at(-1), [ex, ez] = PATHS.desert.at(-1);
  assert.ok(Math.hypot(lx - pier.x, lz - pier.z) < 1, 'parking du ponton');
  assert.ok(roadDistance(ARCH.x, ARCH.z) < 0.5, 'passe sous l’arche');
  assert.ok(T.biome(ex, ez).desert > 0.9 && Math.hypot(ex - POND.x, ez - POND.z) < POND.r + 9, 'finit à l’oasis');
});

test('courbes douces : au moins 6 m de rayon, et pas de lacet', () => {
  const heading = (i) => Math.atan2(ROUTE[i + 1].x - ROUTE[i].x, ROUTE[i + 1].z - ROUTE[i].z);
  for (let i = 0; i + 5 < ROUTE.length - 1; i++) {
    const turn = Math.abs(Math.atan2(Math.sin(heading(i + 5) - heading(i)), Math.cos(heading(i + 5) - heading(i))));
    assert.ok(turn < (ROUTE[i + 5].s - ROUTE[i].s) / 6, `virage serré à s = ${ROUTE[i].s.toFixed(0)} (${ROUTE[i].x.toFixed(1)}, ${ROUTE[i].z.toFixed(1)}) : ${turn.toFixed(2)} rad`);
  }
});

test('pente douce et pieds au sec sur toute la chaussée', () => {
  for (let s = 0; s <= LENGTH; s += 1) {
    const p = roadPoint(s), g = T.gradient(p.x, p.z), fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
    assert.ok(Math.abs(g.x * fx + g.z * fz) < 0.2, `pente en long à s = ${s} : ${(g.x * fx + g.z * fz).toFixed(2)}`);
    for (const side of [-ROAD.edge, -ROAD.half, 0, ROAD.half, ROAD.edge]) {
      const q = roadPoint(s, side);
      assert.equal(T.biome(q.x, q.z).water, 0, `eau à s = ${s}, côté ${side}`);
      // dévers : fort seulement sur la berge du lac, laissée telle quelle
      const tilt = Math.abs(T.height(q.x, q.z) - T.height(p.x, p.z)) / Math.max(1, Math.abs(side));
      assert.ok(tilt < (s < ROUTE[START_INDEX].s ? 0.25 : 0.1), `dévers à s = ${s}, côté ${side} : ${tilt.toFixed(2)}`);
    }
  }
});

test('l’assise adoucit sans marche, et ne touche ni le lac ni les lieux de l’oasis', () => {
  for (let s = ROUTE[START_INDEX].s; s <= LENGTH; s += 2) for (let side = -14; side <= 14; side += 1) {
    const a = roadPoint(s, side), b = roadPoint(s, side + 0.25);
    assert.ok(Math.abs(T.height(a.x, a.z) - T.height(b.x, b.z)) < 0.5, `marche à s = ${s}, côté ${side}`);
  }
  // le sol de l'oasis garde sa pente d'origine : la cuvette est celle d'avant la route
  for (let a = 0; a < 6.28; a += 0.2) {
    const x = POND.x + Math.cos(a) * POND.r, z = POND.z + Math.sin(a) * POND.r;
    assert.deepEqual(T.gradient(x, z), T.baseGradient(x, z));
  }
});

test('arbres : toute la route et sa marge sont déboisées (branches comprises)', () => {
  for (let s = 0; s <= LENGTH; s += 1) for (const side of [-ROAD.clear, -ROAD.half, 0, ROAD.half, ROAD.clear]) {
    const q = roadPoint(s, side);
    assert.ok(T.cleared(q.x, q.z), `${s} ${side}`);
  }
});

test('rochers, désert, lieux, rives, cabane, objets et panneaux : rien sur la route', () => {
  makeRocks(90, () => new Promise(() => {}));
  let rocks = 0;
  colliders.map.forEach((list) => list.forEach((c) => { if (c.kind === 'rock') { rocks++; clearOf(c.x, c.z, c.r, 'rocher'); } }));
  assert.ok(rocks > 60 && removedRocks.length < 12, `${rocks} rochers, ${removedRocks.length} écartés`);

  const decor = Object.values(clearSites(layoutDesert(T))).flat();
  for (const it of decor) clearOf(it.x, it.z, footprint(it), 'décor du désert');
  const palms = palmSpots(ground);
  assert.ok(palms.length >= 6);
  for (const h of siteHits(ground, palms, 6)) clearOf(h.x, h.z, h.r, 'lieu');
  for (const t of tuftSpots(ground)) clearOf(t.x, t.z, 0, 'herbe de l’oasis');
  for (const [x, z] of CAIRNS) clearOf(x, z, 0.34, 'cairn');

  const geo = makeGeography(T);
  for (const [key, list] of Object.entries(shoreLayout(geo))) for (const o of list) clearOf(o.x, o.z, o.r ?? 0, key);
  for (const c of cabinSpot(geo).circles) clearOf(c.x, c.z, c.r, 'cabane');

  for (const [type, ahead, side, turn] of COURSE) {
    const p = courseSpot(ahead, side, turn), size = TYPES[type].size;
    clearOf(p.x, p.z, Math.hypot(size[0], size[2]) / 2, type);
    assert.equal(T.jumpHeight(p.x, p.z), 0);
  }
  for (const s of signLayout(PATHS)) clearOf(s.x, s.z, 1, 'panneau');
});

test('tremplins : la route passe au large de chaque butte', () => {
  for (const j of T.JUMPS) assert.ok(roadDistance(j.x, j.z) > 9, `${j.x},${j.z}`);
});

test('le semis du désert est le même qu’avant la route (seul ce qui tombe dessus disparaît)', () => {
  const spots = (terrain) => Object.values(layoutDesert(terrain)).flat().map((it) => `${it.x.toFixed(3)},${it.z.toFixed(3)},${it.yaw.toFixed(3)}`);
  assert.deepEqual(spots(T), spots({ ...T, gradient: T.baseGradient, baseGradient: undefined }));
});

test('surface : la chaussée accroche et roule mieux que l’herbe et le sable ; à côté, rien ne change', () => {
  const grass = { type: 'grass', grip: 1, drag: 0.11 };
  for (let s = 2; s < LENGTH; s += 5) {
    const p = roadPoint(s), q = T.surface(p.x, p.z, {});
    assert.equal(q.type, 'road', `s = ${s}`);
    assert.ok(q.grip > grass.grip && q.grip < 1.15 && q.drag < grass.drag && q.drag > 0.05);
  }
  const off = roadPoint(115, 7);
  assert.equal(T.surface(off.x, off.z, {}).type, grass.type);
  const sand = roadPoint(LENGTH - 25, 9);
  assert.equal(T.surface(sand.x, sand.z, {}).type, 'sand');
  assert.ok(rollMix(true).pebbles < rollMix(false).pebbles && rollMix(true).tone > 1);
});

test('texture de la chaussée : distance, côté et bords loin de la route', () => {
  const { data, w, h, x0, z0 } = bakeRoad();
  const at = (x, z) => { const k = (Math.floor((z - z0) / CELL) * w + Math.floor((x - x0) / CELL)) * 4; return { d: (data[k] / 255) * RANGE, side: (data[k + 1] / 255 - 0.5) * RANGE, mark: data[k + 3] / 255 }; };
  const s = 140, p = roadPoint(s), right = roadPoint(s, 1.5), left = roadPoint(s, -1.5);
  assert.ok(at(p.x, p.z).d < 0.4 && at(p.x, p.z).mark === 1);
  assert.ok(at(right.x, right.z).side > 1 && at(left.x, left.z).side < -1);
  assert.ok(at(ROUTE[0].x, ROUTE[0].z).mark === 0, 'pas de marquage sur le parking');
  // le bord de la texture est répété au-delà : il doit être hors de la chaussée et de l'accotement
  for (let i = 0; i < w; i++) for (const j of [0, h - 1]) assert.ok(data[(j * w + i) * 4] / 255 * RANGE > 4.4);
  for (let j = 0; j < h; j++) for (const i of [0, w - 1]) assert.ok(data[(j * w + i) * 4] / 255 * RANGE > 4.4);
  assert.ok(w * h < 200000, `${w} x ${h}`);
});

test('distances : nulles à l’axe, lointaines au large', () => {
  assert.ok(roadDistance(0, 0) < 0.05);
  assert.equal(roadDistance(60, 90), FAR);
  assert.equal(roadNearest(-400, 0), null);
  assert.ok(onRoad(0, 0) && !onRoad(roadPoint(60, 9).x, roadPoint(60, 9).z));
});
