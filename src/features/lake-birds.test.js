// node --test src/features/*.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import * as terrain from '../terrain.js';
import { makeGeography, pierNearest, PIER } from './lake-logic.js';
import { makeBirds, FLOCK } from './lake-birds.js';

const geo = makeGeography(terrain), still = () => 0;
const seeded = () => { let s = 12345; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; };
const run = (birds, seconds, boat = null, hooks = {}) => { for (let t = 0; t < seconds; t += 1 / 30) birds.update(1 / 30, t, boat, still, hooks); };
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

test('familles : cinq canetons et trois cygneaux suivent leur mère en file', () => {
  const flock = makeBirds(geo, { rnd: seeded() });
  const young = flock.birds.filter((b) => b.k.chick);
  assert.equal(young.filter((b) => b.name === 'duckling').length, 5);
  assert.equal(young.filter((b) => b.name === 'cygnet').length, 3);
  assert.equal(flock.birds.length, FLOCK.length);
  run(flock, 90);
  for (const b of young) assert.ok(dist(b, b.mate) < 2.5, `${b.name} à ${dist(b, b.mate).toFixed(1)} m`);
});

test('les petits ne poussent ni cri ni sillage ; tous restent dans l\'eau et hors du ponton', () => {
  const flock = makeBirds(geo, { rnd: seeded() }), heard = new Set();
  run(flock, 120, null, { call: (b) => heard.add(b.name), wake: (b) => heard.add(b.name) });
  assert.ok(!heard.has('duckling') && !heard.has('cygnet') && heard.size > 0);
  for (const b of flock.birds) {
    assert.ok(geo.depth(b.x, b.z) > 0.15);
    assert.ok(pierNearest(geo.pier, b.x, b.z).d >= PIER.half);
  }
});

test('près du joueur : les visiteurs rejoignent la barque sans se coller à elle', () => {
  const flock = makeBirds(geo, { rnd: seeded() }), boat = { x: geo.LAKE.x + 8, z: geo.LAKE.z - 8, yaw: 0 };
  run(flock, 90, boat);
  const visitors = flock.birds.filter((b) => b.visit);
  assert.ok(visitors.length >= 3);
  for (const b of visitors) {
    assert.ok(dist(b, boat) < 16, `${b.name} à ${dist(b, boat).toFixed(1)} m`);
    assert.ok(dist(b, boat) >= 2.5);
  }
});
