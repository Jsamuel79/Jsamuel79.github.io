// node --test src/features/*.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { SPECIES, CAR, createAnimal, stepAnimal, keepClear, gapTo, closestSegments } from './animals-brain.js';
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

// Pire cas : le conducteur vise l'animal, impose sa vitesse et ignore le freinage ; l'animal est parfois coincé.
for (const species of Object.keys(SPECIES)) {
  for (const dt of [1 / 60, 0.05]) {
    test(`${species} : jamais de contact, même poursuivi (dt ${dt.toFixed(3)} s)`, () => {
      for (const [speed, stuck] of [[8, false], [25, false], [46, false], [46, true]]) {
        const rand = rng(speed * 7 + 1), a = createAnimal(species, 1.5, 40, rand), c = car();
        const world = stuck ? { free: () => false } : OPEN;
        for (let i = 0; i < 8 / dt; i++) {
          c.yaw = Math.atan2(a.x - c.x, a.z - c.z); c.vx = Math.sin(c.yaw) * speed; c.vz = Math.cos(c.yaw) * speed;
          c.x += c.vx * dt; c.z += c.vz * dt;
          stepAnimal(a, dt, c, world, rand);
          keepClear(a, c);
          assert.ok(gapTo(a, c) > 0.3, `contact à ${speed} m/s (jeu ${gapTo(a, c)})`);
        }
      }
    });
  }
}

test('la voiture en roue libre est arrêtée avant un animal immobile, sans le pousser', () => {
  const a = createAnimal('cow', 0, 30, rng(1)), c = car({ vz: 30 });
  for (let i = 0; i < 600; i++) { c.x += c.vx / 60; c.z += c.vz / 60; keepClear(a, c); }
  assert.ok(c.z < 30 - CAR.half - CAR.radius, `voiture à z = ${c.z}`);
  assert.equal(a.z, 30);
});

test('un animal à côté de la route ne freine pas la voiture', () => {
  const a = createAnimal('deer', 6, 8, rng(2)), c = car({ vz: 30 });
  keepClear(a, c);
  assert.equal(c.vz, 30);
});
