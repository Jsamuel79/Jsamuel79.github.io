// Panneau du départ renversable. node --test src/features/loose-sign.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import * as terrain from '../terrain.js';
import { signLayout } from './guide-logic.js';
import { LOOSE_SIGN } from './guide.js';
import { settle, COURSE, TYPES } from './props.js';
import { makeBody, stepBody, carContact } from './props-physics.js';

const sign = signLayout(terrain.PATHS)[0];
const make = () => { const b = makeBody(LOOSE_SIGN); settle(b, sign.x, sign.z, sign.yaw + Math.PI, terrain); return b; };
const upright = (b) => new Vector3(0, 1, 0).applyQuaternion(b.quat).y;

test('debout et endormi au départ, loin des objets du parcours', () => {
  const b = make();
  assert.ok(b.asleep && upright(b) > 0.98);
  const fx = Math.sin(2.2), fz = Math.cos(2.2);
  for (const [type, ahead, side] of COURSE) {
    const x = fx * ahead - fz * side, z = fz * ahead + fx * side;
    assert.ok(Math.hypot(x - sign.x, z - sign.z) > 1.2 + TYPES[type].size[0] / 2, type);
  }
});

test('percuté à 30 km/h : il tombe, reste près, ne traverse pas le sol et s’endort', () => {
  const b = make(), v = 8.5, fx = Math.sin(sign.yaw), fz = Math.cos(sign.yaw);
  const car = { x: sign.x - fx * 5, z: sign.z - fz * 5, y: terrain.height(sign.x, sign.z), vx: fx * v, vz: fz * v, yaw: sign.yaw };
  let hit = 0;
  for (let i = 0; i < 120 * 10; i++) {
    if (i < 120 * 1.2) { car.x += car.vx / 120; car.z += car.vz / 120; }
    hit = Math.max(hit, carContact(b, car));
    stepBody(b, 1 / 120, terrain);
  }
  assert.ok(hit > 12, 'pas touché');
  assert.ok(upright(b) < 0.5, `encore debout : ${upright(b)}`);
  assert.ok(b.asleep);
  assert.ok(b.pos.y > terrain.height(b.pos.x, b.pos.z) - 0.05);
  assert.ok(Math.hypot(b.pos.x - sign.x, b.pos.z - sign.z) < 30);
  assert.ok(Math.hypot(car.vx, car.vz) > v * 0.9, 'la voiture ne doit pas être arrêtée');
});
