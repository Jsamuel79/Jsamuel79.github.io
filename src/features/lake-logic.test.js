// node --test src/features/*.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import * as terrain from '../terrain.js';
import { makeGeography, makeBoat, resetBoat, stepBoat, canBoard, nearPier, parkingSpot, makeFade, makeFishing, shownLength, SPECIES, PIER, BOAT, TIMES, RETURN_GUARD } from './lake-logic.js';

const geo = makeGeography(terrain);
const parked = (spot) => ({ x: spot.x, z: spot.z, speed: 0 });

test('la voiture est reposée à terre, face au lac, et peut réembarquer', () => {
  const spot = parkingSpot(geo);
  for (const l of [2, 0, -2]) assert.ok(geo.depth(spot.x + Math.sin(spot.yaw) * l, spot.z + Math.cos(spot.yaw) * l) < 0, 'les roues sont au sec');
  const toLake = [geo.LAKE.x - spot.x, geo.LAKE.z - spot.z];
  assert.ok((Math.sin(spot.yaw) * toLake[0] + Math.cos(spot.yaw) * toLake[1]) / Math.hypot(...toLake) > 0.9, 'le capot regarde le lac');
  assert.ok(Math.hypot(spot.x - geo.pier.x, spot.z - geo.pier.z) < 9);
  assert.ok(canBoard(parked(spot), geo));
});

test('une place occupée est évitée, et la voiture reste près du ponton', () => {
  const first = parkingSpot(geo);
  const other = parkingSpot(geo, (x, z) => Math.hypot(x - first.x, z - first.z) < 1.5);
  assert.ok(Math.hypot(other.x - first.x, other.z - first.z) > 1);
  assert.ok(canBoard(parked(other), geo));
});

test('« Board » : près du ponton oui, loin ou en roulant non', () => {
  for (const s of [0, PIER.len / 2, PIER.len]) assert.ok(canBoard({ x: geo.pier.x + geo.pier.dx * s, z: geo.pier.z + geo.pier.dz * s, speed: 0 }, geo));
  assert.ok(!canBoard({ x: 0, z: 0, speed: 0 }, geo));
  assert.ok(!canBoard({ ...parked(parkingSpot(geo)), speed: 8 }, geo));
});

test('deux trajets de suite : on rame loin, la barque revient à l\'amarrage et on réembarque', () => {
  const boat = makeBoat(geo.mooring);
  for (let trip = 0; trip < 2; trip++) {
    assert.ok(nearPier(boat, geo));
    for (let i = 0; i < 60 * 14; i++) stepBoat(boat, { fwd: 1, turn: 0, hold: false }, 1 / 60, geo);
    assert.ok(!nearPier(boat, geo), 'au large, le bouton propose le retour au ponton');
    resetBoat(boat, geo.mooring);
    assert.equal(boat.x, geo.mooring.x); assert.equal(boat.speed, 0);
    assert.ok(canBoard(parked(parkingSpot(geo)), geo));
  }
});

test('le fondu ne déplace qu\'une fois, écran noir, puis se termine', () => {
  const fade = makeFade({ out: 0.2, hold: 0.2, back: 0.2 });
  let swaps = 0, t = 0, step;
  do {
    step = fade.update(0.05); t += 0.05;
    if (step.swap) { swaps++; assert.equal(step.opacity, 1); }
    assert.ok(step.opacity >= 0 && step.opacity <= 1);
  } while (!step.done && t < 2);
  assert.equal(swaps, 1); assert.ok(step.done); assert.ok(step.opacity < 0.05);
});

test('annuler la pêche revient au repos sans poisson', () => {
  const f = makeFishing({ rnd: () => 0.5 });
  f.press(); f.update(1); assert.equal(f.state, 'waiting');
  f.cancel(); assert.equal(f.state, 'idle'); assert.equal(f.fish, null);
});

test('juste après une pêche, le bouton retour est ignoré un court instant', () => {
  const f = makeFishing({ rnd: () => 0.5, window: 1.6 });
  assert.ok(!f.justEnded(), 'au départ, rien à ignorer');
  const bite = () => { f.press(); f.update(TIMES.casting); f.update(10); assert.equal(f.state, 'bite'); assert.ok(!f.justEnded()); };
  bite(); assert.deepEqual(f.update(1.6), ['missed']); // toucher parti 0,15 s trop tard
  f.update(0.15); assert.ok(f.justEnded());
  f.update(RETURN_GUARD); assert.ok(!f.justEnded());
  bite(); f.press(); f.update(TIMES.reeling); f.update(TIMES.showing); assert.deepEqual(f.update(TIMES.releasing), ['released']);
  assert.ok(f.justEnded(), 'après le poisson relâché aussi');
  f.press(); assert.ok(!f.justEnded(), 'une nouvelle pêche lève la garde');
  f.cancel(); assert.ok(!f.justEnded(), 'quitter la barque ne la pose pas');
});

test('le poisson montré a une taille lisible, et chaque espèce ses couleurs', () => {
  for (const s of SPECIES) {
    for (const cm of [s.min, s.max]) assert.ok(shownLength(cm) >= 0.62 && shownLength(cm) <= 0.95);
    for (const key of ['back', 'belly', 'fins']) assert.match(s[key], /^#[0-9a-f]{6}$/);
  }
  assert.ok(BOAT.draft < 0.3);
});
