// node --test src/features/*.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import * as terrain from '../terrain.js';
import { TYPES, COURSE, settle } from './props.js';
import { makeBody, stepBody, carContact, bodyContact, wake, CAR_MASS } from './props-physics.js';

const FLAT = { height: () => 0, gradient: (x, z, o) => { o.x = 0; o.z = 0; return o; } };
const place = (type, x, y, z) => { const b = makeBody(TYPES[type]); b.pos.set(x, y, z); return b; };
const run = (b, seconds, ground = FLAT) => { for (let i = 0; i < seconds * 120; i++) stepBody(b, 1 / 120, ground); };
const lowest = (b) => Math.min(...b.points.map((p) => p.clone().applyQuaternion(b.quat).add(b.pos).y));

for (const type of Object.keys(TYPES)) {
  test(`${type} : lâché de travers, il retombe, ne traverse pas le sol et s'endort`, () => {
    const b = place(type, 0, 2, 0);
    b.quat.setFromAxisAngle(b.pos.clone().set(1, 0, 1).normalize(), 0.7); b.pos.set(0, 2, 0); b.vel.set(3, 0, 1); b.ang.set(2, 1, 3); wake(b);
    run(b, 12);
    assert.ok(b.asleep, `encore éveillé, v = ${b.vel.length()} w = ${b.ang.length()}`);
    assert.ok(lowest(b) > -0.08 && lowest(b) < 0.08, `point bas à ${lowest(b)}`);
    assert.ok(Math.hypot(b.pos.x, b.pos.z) < 15);
  });
}

test('la voiture pousse l’objet et perd la quantité de mouvement correspondante', () => {
  const b = place('crateLow', 0, 0.175, 2.4), car = { x: 0, y: 0, z: 0, vx: 0, vz: 20, yaw: 0 };
  const j = carContact(b, car);
  assert.ok(j > 0);
  assert.ok(b.vel.z > 10, `objet à ${b.vel.z} m/s`);
  assert.ok(car.vz < 20 && car.vz > 18, `voiture à ${car.vz} m/s`);
  assert.ok(Math.abs((20 - car.vz) * CAR_MASS - b.vel.z * b.mass) < j * 0.4);
});

test('la barrière lourde freine bien plus que le cône', () => {
  const loss = (type) => { const car = { x: 0, y: 0, z: 0, vx: 0, vz: 20, yaw: 0 }; carContact(place(type, 0, TYPES[type].com, 2.4), car); return 20 - car.vz; };
  assert.ok(loss('barrier') > 8 * loss('cone'));
});

test('un objet loin de la voiture n’est pas touché et reste endormi', () => {
  const b = place('cone', 6, 0.22, 0), car = { x: 0, y: 0, z: 0, vx: 0, vz: 20, yaw: 0 };
  assert.equal(carContact(b, car), 0);
  assert.equal(b.asleep, true);
});

test('un objet lancé en heurte un autre et le réveille', () => {
  const a = place('barrelMetal', 0, 0.47, 0), b = place('barrelMetal', 0.6, 0.47, 0);
  wake(a); a.vel.set(5, 0, 0);
  bodyContact(a, b);
  assert.equal(b.asleep, false);
  assert.ok(b.vel.x > 1 && a.vel.x < 5);
});

test('au départ, aucun objet du parcours n’en chevauche un autre', () => {
  const fx = Math.sin(2.2), fz = Math.cos(2.2);
  const bodies = COURSE.map(([type, ahead, side, turn = 0]) => { const b = makeBody(TYPES[type]); settle(b, fx * ahead - fz * side, fz * ahead + fx * side, 2.2 + turn, terrain); return b; });
  for (let i = 0; i < bodies.length; i++) for (let k = i + 1; k < bodies.length; k++) {
    for (const s of bodies[i].spheres) for (const o of bodies[k].spheres) {
      const p = bodies[i].pos.clone().set(s.x, s.y, s.z).applyQuaternion(bodies[i].quat).add(bodies[i].pos);
      const q = bodies[k].pos.clone().set(o.x, o.y, o.z).applyQuaternion(bodies[k].quat).add(bodies[k].pos);
      assert.ok(p.distanceTo(q) > s.r + o.r - 0.06, `${COURSE[i]} chevauche ${COURSE[k]}`);
    }
  }
});

test('un cône percuté très vite retombe à quelques dizaines de mètres', () => {
  const b = place('cone', 0, 0.22, 2.4), car = { x: 0, y: 0, z: 0, vx: 0, vz: 40, yaw: 0 };
  carContact(b, car);
  run(b, 15);
  assert.ok(Math.hypot(b.pos.x, b.pos.z) < 55, `à ${Math.hypot(b.pos.x, b.pos.z)} m`);
});
