// node --test src/features/guide.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../terrain.js';
import { Car } from '../car.js';
import { landingStrength } from './damage.js';
import { signLayout, destinations, pathPoint, label, distanceText, screenAngle, unwrap } from './guide-logic.js';
import { freeSpot } from './guide.js';

test('direction à l\'écran : devant 0, droite positive, gauche négative', () => {
  assert.ok(Math.abs(screenAngle(0, 1, 0, 10)) < 1e-9);
  assert.ok(screenAngle(0, 1, -10, 0) > 1.5); // en regardant vers +z, la droite est vers -x
  assert.ok(screenAngle(0, 1, 10, 0) < -1.5);
  assert.ok(Math.abs(unwrap(3.1, -3.1) - 3.183) < 0.01); // pas de tour complet au passage de pi
});

test('libellés et distances', () => {
  assert.equal(label('lake', 120), 'Lake');
  assert.equal(label('lake', 30), 'Pier');
  assert.equal(distanceText(98, 14), '100 m');
  assert.equal(distanceText(9, 14), 'here');
});

test('les chemins partent du départ, vont au ponton et au désert, sans toucher l\'eau', () => {
  const dest = Object.fromEntries(destinations(T).map((d) => [d.id, d]));
  for (const path of Object.values(T.PATHS)) {
    assert.deepEqual(path[0], [0, 0]);
    for (const [x, z] of path) { assert.equal(T.biome(x, z).water, 0); assert.ok(T.trail(x, z) > 0.9); }
  }
  const [lx, lz] = T.PATHS.lake.at(-1), [dx, dz] = T.PATHS.desert.at(-1);
  assert.ok(Math.hypot(lx - dest.lake.x, lz - dest.lake.z) < 1);
  assert.ok(T.biome(dx, dz).desert > 0.05);
  assert.equal(T.trail(60, 90), 0);
});

test('panneaux : à côté des chemins, jamais dessus ni dans l\'eau', () => {
  const signs = signLayout(T.PATHS);
  assert.equal(signs.length, 4);
  for (const s of signs) {
    assert.ok(T.pathDistance(s.x, s.z) > 2.8, `sur le chemin : ${s.x}, ${s.z}`);
    assert.ok(T.pathDistance(s.x, s.z) < 6);
    assert.equal(T.biome(s.x, s.z).water, 0);
  }
  assert.ok(Math.abs(pathPoint([[0, 0], [0, 10]], 4).z - 4) < 1e-9);
});

test('panneaux : jamais à l\'endroit où se trouve la voiture, ni sur sa course immédiate', () => {
  const none = { query() {} };
  for (const s of signLayout(T.PATHS)) {
    assert.deepEqual(freeSpot(s, none, { x: 0, z: 0, vx: 0, vz: 0 }), s);
    const parked = freeSpot(s, none, { x: s.x, z: s.z, vx: 0, vz: 0 });
    assert.ok(Math.hypot(parked.x - s.x, parked.z - s.z) >= 4);
    const coming = freeSpot(s, none, { x: s.x - Math.sin(s.yaw) * 10, z: s.z - Math.cos(s.yaw) * 10, vx: Math.sin(s.yaw) * 12, vz: Math.cos(s.yaw) * 12 });
    assert.ok(Math.hypot(coming.x - s.x, coming.z - s.z) >= 4);
  }
});

test('tremplins : hors de l\'eau, loin du départ et des chemins, ancien relief intact', () => {
  for (const j of T.JUMPS) {
    assert.ok(Math.hypot(j.x, j.z) > 22);
    assert.ok(T.pathDistance(j.x, j.z) > 6);
    assert.equal(T.biome(j.x, j.z).water, 0);
    assert.ok(T.biome(j.x, j.z).lake < 0.05);
    assert.ok(T.jumpHeight(j.x, j.z) > 0.7);
    assert.equal(T.jumpHeight(j.x + 30, j.z), 0);
    assert.ok(T.cleared(j.x, j.z));
  }
  assert.equal(T.jumpHeight(0, 0), 0);
});

test('tremplins : la hauteur suit les triangles du maillage (physique = sol dessiné)', () => {
  const cell = (2 * T.HALF) / 220;
  for (const j of T.JUMPS) {
    const ix = Math.floor((j.x + T.HALF) / cell), iz = Math.floor((j.z + T.HALF) / cell), x = ix * cell - T.HALF, z = iz * cell - T.HALF;
    const mid = T.jumpHeight(x + cell * 0.5, z + cell * 0.5); // milieu de la diagonale
    assert.ok(Math.abs(mid - (T.jumpShape(x + cell, z) + T.jumpShape(x, z + cell)) / 2) < 1e-6);
  }
});

// Pilote : arrive droit sur le tremplin à la vitesse demandée et rend la plus forte réception du saut (80 m après la crête).
function jump(j, kmh) {
  const car = new Car({ position: { set() {} }, rotation: { set() {} }, userData: { parts: {}, tailMat: {}, wheels: [0, 1, 2, 3].map(() => ({ pivot: { position: {}, rotation: {} }, spin: { rotation: {} }, dir: 1 })) } });
  const v = kmh / 3.6;
  car.reset(j.x - j.fx * 18, j.z - j.fz * 18, j.yaw);
  car.vx = j.fx * v; car.vz = j.fz * v;
  let air = 0, longest = 0, landing = 0;
  for (let i = 0; i < 600; i++) {
    const s = (car.x - j.x) * j.fx + (car.z - j.z) * j.fz, was = car.grounded;
    if (s > 80) break;
    const err = Math.atan2(Math.sin(j.yaw - car.yaw), Math.cos(j.yaw - car.yaw));
    car.update(1 / 60, { throttle: car.speed < v ? 0.8 : 0, brake: 0, steer: s < -4 ? Math.max(-1, Math.min(1, err * 3)) : 0, hand: false });
    if (!car.grounded) air += 1 / 60;
    else { if (!was && s > -3) landing = Math.max(landing, landingStrength(car.landing, car.vyAir)); longest = Math.max(longest, air); air = 0; }
  }
  return { longest, landing };
}

test('tremplins : on décolle ; réception dans le bon sens sans casse jusqu’à la vitesse maximale (seuil de damage.js : 0,4)', () => {
  for (const j of T.JUMPS) {
    for (const kmh of [45, 60, 80, 90, 110, 130, 160]) {
      const { longest, landing } = jump(j, kmh);
      assert.ok(landing < 0.4, `casse à ${kmh} km/h : ${landing}`);
      if (kmh === 80) assert.ok(longest > 0.6, `pas de saut à 80 km/h : ${longest}`);
    }
  }
});

test('tremplins : pris à l’envers, une réception forte marque encore la voiture', () => {
  const back = T.JUMPS.map((j) => ({ ...j, yaw: j.yaw + Math.PI, fx: -j.fx, fz: -j.fz }));
  assert.ok(back.some((j) => [80, 110, 130].some((kmh) => jump(j, kmh).landing >= 0.4)));
});
