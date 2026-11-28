// node --test src/features/pop.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { BOOM_SPEED, DELAY, FAR, SEEN_FAR, FEEL, fastEnough, over, slowCar, counts, respawnDelay, respawnSpot } from './pop-logic.js';
import pop, { makeCloud, MAX } from './pop.js';
import { vanish, comeBack } from './animals.js';
import { createAnimal, SPECIES } from './animals-brain.js';
import { makeBirds, FLOCK } from './lake-birds.js';
import { makeGeography } from './lake-logic.js';
import * as terrain from '../terrain.js';
import { makePoufBuffer, SOUNDS } from '../audio.js';
import { rng } from './desert-layout.js';

const car = (o = {}) => ({ x: 0, z: 0, y: 0, vx: 0, vz: 0, yaw: 0, grounded: true, pitchRate: 0, ...o });
const anywhere = () => true, never = () => false;

test('toutes les espèces ont leur effet', () => {
  for (const kind of [...Object.keys(SPECIES), ...new Set(FLOCK.map((f) => f[0]))]) assert.ok(FEEL[kind], kind);
});

test('seuil : quelques km/h suffisent, en dessous rien n’éclate ; en plein saut non plus', () => {
  assert.ok(BOOM_SPEED * 3.6 >= 3 && BOOM_SPEED * 3.6 <= 8);
  assert.equal(fastEnough(car({ vz: BOOM_SPEED - 0.1 })), false);
  assert.equal(fastEnough(car({ vx: -BOOM_SPEED - 0.1 })), true);
  assert.equal(over(car({ grounded: false, y: 3 }), 0), true);
  assert.equal(over(car({ grounded: false, y: 1 }), 0), false);
});

test('freinage léger : à peine pour un lapin, un peu plus pour une vache, sans choc compté', () => {
  const small = car({ vz: 10 }), big = car({ vz: 10 }), calm = car({ vz: 10 });
  slowCar(small, 'rabbit', false); slowCar(big, 'cow', false); slowCar(calm, 'cow', true);
  assert.ok(small.vz > 9.7 && big.vz < small.vz && big.vz > 8);
  assert.equal(small.hit, undefined); assert.equal(big.hit, undefined);
  assert.equal(small.pitchRate, 0);
  assert.ok(big.pitchRate < 0);
  assert.equal(calm.pitchRate, 0); // mouvement réduit : pas de secousse
});

test('particules : moins en qualité basse et en mouvement réduit, jamais plus que la réserve', () => {
  const full = { ...counts('cow', 0, false, {}) }, low = counts('cow', 2, false, {}), calm = counts('cow', 0, true, {});
  assert.ok(low.puffs < full.puffs && low.bits < full.bits);
  assert.ok(calm.bits <= 6 && calm.stars === 0 && calm.puffs < full.puffs);
  for (const kind of Object.keys(FEEL)) { const n = counts(kind, 0, false, {}); assert.ok(n.puffs + n.bits + n.stars <= MAX / 3); }
});

test('retour : entre 20 et 40 s, loin de la voiture, hors de vue de préférence', () => {
  const rand = rng(11), out = {};
  for (let i = 0; i < 200; i++) { const d = respawnDelay(rand); assert.ok(d >= DELAY[0] && d <= DELAY[1] && d >= 20 && d <= 40); }
  for (let i = 0; i < 100; i++) {
    const c = car({ x: rand() * 20, z: rand() * 20 });
    assert.equal(respawnSpot(0, 0, c, anywhere, (x) => x > 0, rand, true, out), true);
    assert.ok(Math.hypot(out.x - c.x, out.z - c.z) >= FAR && out.x <= 0 && Math.hypot(out.x, out.z) <= 38);
  }
  assert.equal(respawnSpot(0, 0, car(), anywhere, anywhere, rand, true, out), false); // tout est visible : on patiente
  let found = false;
  for (let i = 0; i < 40 && !found; i++) found = respawnSpot(30, 0, car({ x: -10 }), anywhere, anywhere, rand, false, out);
  assert.ok(found && Math.hypot(out.x + 10, out.z) >= SEEN_FAR);
  assert.equal(respawnSpot(0, 0, car(), never, never, rand, false, out), false);
});

test('animal renversé : caché, puis de retour dans son coin, loin de la voiture', () => {
  const rand = rng(21), a = createAnimal('fox', 10, 10, rand);
  const o = { a, holder: { visible: true }, gone: 0, tries: 0 };
  vanish(o, rand);
  assert.ok(o.gone >= 20 && o.holder.visible === false);
  const c = car({ x: 10, z: 10 });
  let t = 0;
  a.state = 'flee'; a.speed = 4;
  while (!comeBack(o, 0.5, c, anywhere, never, rand)) assert.ok((t += 0.5) < 60);
  assert.ok(t >= 19 && o.gone === 0);
  assert.equal(a.state, 'graze'); assert.equal(a.speed, 0);
  assert.ok(Math.hypot(a.x - c.x, a.z - c.z) >= FAR && Math.hypot(a.x - a.homeX, a.z - a.homeZ) <= 38);
});

test('oiseau du lac : la voiture qui le touche le fait disparaître, il revient loin d’elle', () => {
  const geo = makeGeography(terrain), flock = makeBirds(geo, { rnd: rng(7) }), b = flock.birds[0];
  const c = car({ x: b.x, z: b.z - 2, vz: 8 });
  assert.equal(flock.hit(car({ x: b.x + 20, z: b.z })), null);
  assert.equal(flock.hit(c), b);
  assert.ok(b.gone >= 20);
  const m = flock.group.children[0].instanceMatrix.array;
  assert.deepEqual([m[0], m[5], m[10]], [0, 0, 0]); // plus rien à l'écran
  assert.notEqual(flock.hit(c), b); // plus de contact
  const where = { x: b.x, z: b.z };
  let calls = 0;
  flock.update(1 / 30, 0, null, () => 0, { call: (o) => { if (o === b) calls++; } });
  assert.deepEqual({ x: b.x, z: b.z }, where); // ni nage ni cri
  assert.equal(calls, 0);
  assert.equal(flock.startle(b.x, b.z, 0.01), 0);
  const clear = (x, z) => Math.hypot(x - c.x, z - c.z) >= 28;
  for (let t = 0; t < 60 && b.gone; t += 0.5) flock.revive(0.5, clear);
  assert.equal(b.gone, 0);
  assert.ok(clear(b.x, b.z) && geo.depth(b.x, b.z) > 0.7);
});

test('nuage : rien n’est affiché au repos ; il s’éteint de lui-même ; la réserve ne grandit pas', () => {
  const cloud = makeCloud();
  cloud.update(5, 1);
  assert.equal(cloud.points.visible, false);
  for (let i = 0; i < 20; i++) cloud.burst('cow', 10, 0, 0, 0, 10, 0, 0, false);
  assert.equal(cloud.points.visible, true);
  assert.equal(cloud.points.geometry.attributes.aP.count, MAX);
  assert.ok(cloud.points.geometry.attributes.aP.array.every(Number.isFinite));
  cloud.update(11, 1); assert.equal(cloud.points.visible, true);
  cloud.update(14, 1); assert.equal(cloud.points.visible, false);
  cloud.dispose();
});

test('module : deux images à vide, puis ctx.pop joue le son, freine la voiture et s’efface au retrait', () => {
  const played = [], added = [], dusty = [];
  const ctx = {
    scene: { add: (o) => added.push(o), remove: () => added.pop() }, car: car({ vz: 12 }), env: { time: 3 }, tierIndex: 0, reduced: false,
    terrain: { WATER_Y: -2.1, height: () => 0 }, sky: { daylight: 1 }, audio: { play: (n, o) => played.push([n, o]) },
    dust: { uniforms: { uScale: { value: 500 } }, spawn: () => dusty.push(1) },
  };
  pop.init(ctx);
  const points = added[0];
  assert.equal(points.visible, true); // dessiné à vide : programme compilé avant le premier choc
  pop.update(0.016, ctx); pop.update(0.016, ctx); assert.equal(points.visible, true);
  pop.update(0.016, ctx); assert.equal(points.visible, false);
  ctx.pop('rabbit', 0, 0.2, 2);
  assert.equal(points.visible, true);
  assert.equal(played[0][0], 'pouf');
  assert.ok(ctx.car.vz < 12 && ctx.car.vz > 11.5);
  assert.ok(dusty.length > 0 && dusty.length <= 10);
  pop.dispose(ctx);
  assert.equal(ctx.pop, undefined); assert.equal(added.length, 0);
});

test('« pouf » : synthétisé, court, sans saturation ni clic', () => {
  assert.equal(SOUNDS.pouf.synth, 'pouf');
  assert.ok(SOUNDS.pouf.level <= SOUNDS.horn.level);
  const ctx = { sampleRate: 8000, createBuffer: (c, length) => { const d = new Float32Array(length); return { length, getChannelData: () => d }; } };
  const d = makePoufBuffer(ctx, rng(3)).getChannelData(0);
  assert.ok(d.length <= 8000 * 0.6);
  let peak = 0;
  for (const v of d) peak = Math.max(peak, Math.abs(v));
  assert.ok(peak > 0.5 && peak <= 0.601);
  assert.equal(d[0], 0);
  assert.ok(Math.abs(d[d.length - 1]) < 1e-6);
});
