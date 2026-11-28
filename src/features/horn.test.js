// node --test src/features/horn.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeHorn, COOLDOWN } from './horn.js';
import { makeHornBuffer } from '../audio.js';
import { createAnimal, stepAnimal, scare, HORN_RADIUS } from './animals-brain.js';
import { makeBirds } from './lake-birds.js';
import { makeGeography } from './lake-logic.js';
import * as terrain from '../terrain.js';

const half = () => 0.5;

test('un coup : son et événement, puis un délai ; rien si la voiture est garée par un module', () => {
  const played = [], sent = [];
  const ctx = { state: { carActive: true }, car: { x: 3, z: 4 }, audio: { play: (n) => played.push(n) }, emit: (e, d) => sent.push([e, d]) };
  const horn = makeHorn(ctx);
  assert.ok(horn.press());
  assert.ok(!horn.press());
  horn.update(COOLDOWN + 0.01);
  ctx.state.carActive = false;
  assert.ok(!horn.press());
  assert.deepEqual(played, ['horn']);
  assert.deepEqual(sent, [['horn', { x: 3, z: 4 }]]);
});

test('son synthétisé : fini, sans écrêtage, commence et finit à zéro', () => {
  let data;
  makeHornBuffer({ sampleRate: 22050, createBuffer: (c, n) => { data = new Float32Array(n); return { getChannelData: () => data }; } });
  assert.ok(data.every((v) => Number.isFinite(v) && Math.abs(v) <= 0.601));
  assert.ok(Math.abs(data[0]) < 1e-3 && Math.abs(data.at(-1)) < 1e-3);
});

test('les animaux proches s’écartent un peu, puis se calment ; les lointains ne bougent pas', () => {
  const open = { free: () => true }, car = { x: 0, z: 0, vx: 0, vz: 0, yaw: 0 };
  const near = createAnimal('cow', 15, 0, half), far = createAnimal('cow', HORN_RADIUS + 5, 0, half);
  assert.ok(scare(near, 0, 0, half));
  assert.ok(!scare(far, 0, 0, half));
  assert.equal(far.state, 'graze');
  for (let i = 0; i < 60 * 4; i++) stepAnimal(near, 1 / 60, car, open, half);
  const d = Math.hypot(near.x, near.z);
  assert.ok(d > 17 && d < 30, `à ${d} m`);
  assert.notEqual(near.state, 'flee');
});

test('canards et cygnes proches s’éloignent du klaxon en restant sur l’eau', () => {
  const geo = makeGeography(terrain), birds = makeBirds(geo, { rnd: half });
  const b = birds.birds[0], from = { x: b.x + (b.x - geo.LAKE.x) * 0.5, z: b.z + (b.z - geo.LAKE.z) * 0.5 };
  const before = Math.hypot(b.x - from.x, b.z - from.z);
  assert.ok(birds.startle(from.x, from.z, 45) > 0);
  for (let i = 0; i < 60 * 3; i++) birds.update(1 / 60, i / 60, null, () => 0);
  assert.ok(Math.hypot(b.x - from.x, b.z - from.z) > before + 1.5);
  for (const o of birds.birds) assert.ok(geo.depth(o.x, o.z) > 0.2, `${o.name} échoué`);
  assert.equal(birds.startle(geo.LAKE.x + 500, geo.LAKE.z, 45), 0);
  birds.dispose();
});
