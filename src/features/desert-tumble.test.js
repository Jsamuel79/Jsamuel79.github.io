// Boules d'herbe sèche : vent, sol, voiture, retour au vent. node --test src/features/desert*.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../terrain.js';
import { rng } from './desert-layout.js';
import { makeWeed, stepWeed, windSpeed, bounceCircle, carHit, respawn, outside } from './desert-tumble.js';
import { WIND } from './desert-sites.js';

const flat = () => 0;
const run = (w, seconds, ground, wind) => { for (let i = 0; i < seconds * 60; i++) stepWeed(w, 1 / 60, ground, wind); };

test('le vent la pousse vers l’est, sans la faire passer sous le sol', () => {
  const w = makeWeed(0, 0, 0.4, flat);
  run(w, 5, flat, 3);
  assert.ok(w.x * WIND.x + w.z * WIND.z > 6);
  assert.ok(w.y >= 0.33);
  for (let t = 0; t < 40; t++) { const v = windSpeed(t * 3, t, t); assert.ok(v > 0.5 && v < 6); }
});

test('sans vent, elle reste en place sur le plat', () => {
  const w = makeWeed(3, 4, 0.4, flat);
  run(w, 6, flat, 0);
  assert.ok(Math.hypot(w.x - 3, w.z - 4) < 0.05);
});

test('sans vent sur une dune, elle ne dévale pas', () => {
  const slope = (x) => -x * 0.5, w = makeWeed(0, 0, 0.4, slope);
  run(w, 6, slope, 0);
  assert.ok(Math.hypot(w.x, w.z) < 0.2);
});

test('un obstacle l’arrête', () => {
  const w = makeWeed(-0.8, 0, 0.4, flat);
  w.vx = 3;
  assert.ok(bounceCircle(w, { x: 0, z: 0, r: 0.6 }));
  assert.ok(w.vx < 0 && w.x <= -0.87);
});

test('la voiture la bouscule et la fait voler ; trop haute ou trop loin, rien', () => {
  const car = { x: 0, y: 0, z: 0, yaw: 0, vx: 0, vz: 12 };
  const w = makeWeed(0.1, 2.5, 0.4, flat);
  assert.ok(carHit(w, car) > 8);
  assert.ok(w.vz > 12 && w.vy > 2);
  assert.equal(carHit(makeWeed(8, 8, 0.4, flat), car), 0);
  assert.equal(carHit(makeWeed(0, 1, 0.4, () => 6), car), 0);
});

test('sortie du désert, elle revient au vent, à l’intérieur', () => {
  const D = T.DESERT, rand = rng(5), w = makeWeed(0, 0, 0.4, T.height);
  assert.ok(outside(w, D));
  w.x = NaN; assert.ok(outside(w, D), 'une position invalide est replacée');
  for (let i = 0; i < 100; i++) {
    respawn(w, D, T.height, rand);
    assert.ok(!outside(w, D));
    assert.ok((w.x - D.x) * WIND.x + (w.z - D.z) * WIND.z < 0, 'côté d’où vient le vent');
  }
});

test('une longue course sur les dunes reste finie', () => {
  const w = makeWeed(T.DESERT.x, T.DESERT.z, 0.4, T.height);
  for (let i = 0; i < 60 * 60; i++) {
    stepWeed(w, 1 / 60, T.height, windSpeed(w.x, w.z, i / 60));
    if (outside(w, T.DESERT)) respawn(w, T.DESERT, T.height, rng(i));
    assert.ok(Number.isFinite(w.x + w.y + w.z) && w.y >= T.height(w.x, w.z) - 0.1);
  }
});
