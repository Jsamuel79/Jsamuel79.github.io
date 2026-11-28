// node --test src/features/*.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import * as terrain from '../terrain.js';
import { makeGeography, pierNearest, PIER } from './lake-logic.js';
import { padLayout } from './lake-layout.js';
import { makePads, PAD_KEEP } from './lake-flora.js';
import { makeLife, JUMP_TIME, COUNTS } from './lake-life.js';

const geo = makeGeography(terrain), pads = makePads(geo, padLayout(geo));
const seeded = () => { let s = 777; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; };
const scene = (extra) => ({ focus: null, view: { x: 0, z: -1 }, boat: null, wave: () => 0, time: 1, daylight: 1, nightness: 0, close: true, ...extra });

test('plus de brume : aucun voile transparent, même au petit matin', () => {
  assert.equal(makeLife(geo, pads).group.getObjectByName('lake-mist'), undefined);
});

test('poisson : saute en eau libre, retombe, deux ronds ; jamais en mouvement réduit', () => {
  const rings = [], life = makeLife(geo, pads, { rnd: seeded(), splash: (x, z) => rings.push([x, z]) });
  const focus = { x: geo.LAKE.x, z: geo.LAKE.z };
  assert.ok(life.jump(focus, { x: 0, z: 1 }, null));
  for (let t = 0; t < JUMP_TIME + 0.1; t += 1 / 30) life.update(1 / 30, scene());
  assert.equal(rings.length, 2);
  for (const [x, z] of rings) assert.ok(geo.depth(x, z) > 0.8 && pierNearest(geo.pier, x, z).d > PIER.half + 1.6);
  assert.ok(life.jumps.every((j) => j.t < 0));
  const calm = [], quiet = makeLife(geo, pads, { reduced: true, splash: () => calm.push(1) });
  for (let t = 0; t < 20; t += 1 / 30) quiet.update(1 / 30, scene({ focus }));
  assert.equal(calm.length, 0);
});

test('grenouille : plonge quand la barque approche, revient quand elle est partie', () => {
  let splashes = 0;
  const life = makeLife(geo, pads, { rnd: seeded(), splash: () => splashes++ });
  assert.equal(life.frogs.length, COUNTS.frogs[0]);
  // en qualité moyenne aussi, chaque grenouille a sa feuille sous elle
  for (const f of life.frogs) assert.ok(pads.pads.indexOf(f.seat) < Math.round(pads.pads.length * PAD_KEEP[1]));
  const frog = life.frogs[0], boat = { x: frog.seat.x + 1, z: frog.seat.z };
  life.update(1 / 30, scene({ boat }));
  assert.equal(frog.state, 'hop');
  for (let i = 0; i < 30; i++) life.update(1 / 30, scene({ boat }));
  assert.equal(frog.state, 'gone');
  assert.ok(splashes >= 1);
  for (let i = 0; i < 30 * 25; i++) life.update(1 / 30, scene());
  assert.equal(frog.state, 'sit');
});

test('qualités et distance : rien en basse que les poissons, rien de près au loin', () => {
  const life = makeLife(geo, pads, { rnd: seeded() }), by = (n) => life.group.getObjectByName(n);
  life.setLevel(2);
  assert.equal(by('lake-frogs').count + by('lake-dragonflies').count, 0);
  life.setLevel(0);
  life.update(1 / 30, scene({ close: false }));
  assert.ok(!by('lake-frogs').visible && !by('lake-dragonflies').visible && !by('lake-jumpers').visible);
  life.update(1 / 30, scene({ nightness: 1 }));
  assert.ok(!by('lake-dragonflies').visible);
});
