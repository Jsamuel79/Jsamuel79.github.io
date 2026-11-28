// node --test src/features/*.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { SPECIES, createAnimal, stepAnimal, makeRoom, gapTo, closestSegments } from './animals-brain.js';
import { rng } from './desert-layout.js';

const OPEN = { free: () => true };
const car = (o = {}) => ({ x: 0, z: 0, vx: 0, vz: 0, yaw: 0, ...o });

test('closestSegments : segments croisés, parallèles et réduits à un point', () => {
  const o = {};
  assert.equal(closestSegments(-1, 0, 1, 0, 0, -1, 0, 1, o).d, 0);
  assert.equal(closestSegments(0, 0, 4, 0, 1, 2, 3, 2, o).d, 2);
  assert.equal(closestSegments(0, 0, 0, 0, 3, 4, 3, 4, o).d, 5);
  assert.equal(closestSegments(0, 0, 2, 0, 5, 0, 5, 0, o).d, 3);
});

test('un animal au repos loin de la voiture broute ou marche près de chez lui', () => {
  const rand = rng(3), a = createAnimal('cow', 0, 0, rand), far = car({ x: 500, z: 500 });
  for (let i = 0; i < 60 * 120; i++) stepAnimal(a, 1 / 60, far, OPEN, rand);
  assert.notEqual(a.state, 'flee');
  assert.ok(Math.hypot(a.x, a.z) < 30, `parti à ${Math.hypot(a.x, a.z)} m`);
});

test('la voiture qui approche fait fuir', () => {
  const rand = rng(5), a = createAnimal('deer', 0, 20, rand);
  stepAnimal(a, 1 / 60, car({ vz: 20 }), OPEN, rand);
  assert.equal(a.state, 'flee');
  assert.equal(a.startled, true);
});

test('un animal ne fuit pas dans une zone interdite', () => {
  const rand = rng(8), a = createAnimal('horse', 3, 0, rand), world = { free: (x) => x < 6 };
  for (let i = 0; i < 240; i++) stepAnimal(a, 1 / 60, car(), world, rand);
  assert.ok(a.x < 6, `x = ${a.x}`);
});

// Un conducteur ordinaire : vitesse tenue, volant tourné vers l'animal (lacet borné à ce qu'une voiture fait à cette vitesse).
function chase(species, speed, seed, seconds = 12) {
  const rand = rng(seed), a = createAnimal(species, 4 * (rand() - 0.5), 40, rand), c = car(), dt = 1 / 60;
  const turn = Math.min(1.1, 9 / speed); // rad/s : environ 0,9 g
  for (let i = 0; i < seconds / dt; i++) {
    let d = Math.atan2(a.x - c.x, a.z - c.z) - c.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
    c.yaw += Math.max(-turn * dt, Math.min(turn * dt, d)); c.vx = Math.sin(c.yaw) * speed; c.vz = Math.cos(c.yaw) * speed;
    c.x += c.vx * dt; c.z += c.vz * dt;
    stepAnimal(a, dt, c, OPEN, rand);
    if (gapTo(a, c) < 0) return i * dt;
  }
  return null;
}

for (const species of Object.keys(SPECIES)) {
  test(`${species} : un conducteur qui le vise le rattrape (30 à 55 km/h)`, () => {
    for (const speed of [8.5, 12, 15]) for (let seed = 1; seed <= 6; seed++) assert.notEqual(chase(species, speed, seed), null, `${speed} m/s, graine ${seed}`);
  });
}

test('il fuit quand même : au trot devant la voiture, jamais plus vite que son allure d’esquive', () => {
  const rand = rng(4), a = createAnimal('deer', 0, 20, rand), c = car({ vz: 10 });
  for (let i = 0; i < 60; i++) { c.z += c.vz / 60; stepAnimal(a, 1 / 60, c, OPEN, rand); assert.ok(a.speed <= SPECIES.deer.dodge + 1e-9); }
  assert.ok(Math.hypot(a.x, a.z - 20) > 1.5, 'il s’est écarté');
});

test('voiture presque à l’arrêt : l’animal est poussé de côté, la voiture n’est pas touchée', () => {
  const a = createAnimal('cow', 0.2, 2, rng(1)), c = car({ vz: 1 });
  assert.ok(gapTo(a, c) < 0);
  makeRoom(a, c);
  assert.ok(gapTo(a, c) >= 0.04);
  assert.equal(c.vz, 1);
});

test('un animal à côté de la voiture n’est pas déplacé', () => {
  const a = createAnimal('deer', 6, 8, rng(2));
  makeRoom(a, car());
  assert.deepEqual([a.x, a.z], [6, 8]);
});
