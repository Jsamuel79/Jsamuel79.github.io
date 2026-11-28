// Voiture : dégagement quand elle est coincée (R) et obstacles survolés. node --test src/features/car.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../terrain.js';
import { Car, drawContactShadow } from '../car.js';
import { colliders } from '../collide.js';

const model = () => ({ position: { set() {} }, rotation: { set() {} }, userData: { parts: {}, tailMat: {}, wheels: [0, 1, 2, 3].map(() => ({ pivot: { position: {}, rotation: {} }, spin: { rotation: {} }, dir: 1 })) } });
const drive = (car, seconds, inp) => { for (let i = 0; i < seconds * 60; i++) car.update(1 / 60, { throttle: 0, brake: 0, steer: 0, hand: false, ...inp }); };
const fresh = (x, z, yaw) => { colliders.map.clear(); const car = new Car(model()); car.reset(x, z, yaw); return car; };
// distance parcourue, au mieux, en marche avant puis arrière depuis la pose actuelle
const freedom = (car) => Math.max(...[{ throttle: 1 }, { brake: 1 }].map((inp) => {
  const { x, z, yaw } = car;
  car.reset(x, z, yaw); drive(car, 2, inp);
  const d = Math.hypot(car.x - x, car.z - z);
  car.reset(x, z, yaw);
  return d;
}));
const gap = (x, z) => { let best = Infinity; colliders.query(x, z, (c) => { best = Math.min(best, Math.hypot(x - c.x, z - c.z) - c.r); }); return best; };

test('dégagement des tremplins : large autour de la butte, couloir jusqu’au bout du saut', () => {
  assert.ok(T.cleared(16.65, 22.02), 'arbre qui coinçait la voiture près du tremplin 2');
  for (const j of T.JUMPS) for (const [s, t] of [[-10, 7], [4, -7], [23, 7], [60, 6], [78, -6]]) {
    assert.ok(T.jumpZone(j.x + j.fx * s + j.fz * t, j.z + j.fz * s - j.fx * t), `${s} ${t}`);
  }
  assert.ok(!T.jumpZone(0, 0));
});

test('R contre un obstacle : la voiture passe à un point libre, d’où elle roule', () => {
  const car = fresh(14.37, 23.55, 2.13);
  colliders.add(16.65, 22.02, 0.45, 'tree', 0, 10);
  drive(car, 2, { throttle: 1 });
  assert.ok(car.touching());
  car.recover();
  assert.ok(!car.touching() && gap(car.x, car.z) > 2);
  assert.ok(Math.hypot(car.x - 14.37, car.z - 23.55) < 12, 'reste dans le coin');
  assert.ok(freedom(car) > 3);
});

test('R sans obstacle au contact : redressée sur place, sauf après quelques secondes de commandes sans bouger', () => {
  const car = fresh(0, 0, 0);
  for (const z of [3.6, -3.55]) colliders.add(0, z, 0.8, 'rock', 0, 2); // 50 cm de jeu devant et derrière
  const nudge = () => { drive(car, 0.6, { throttle: 0.5 }); drive(car, 0.6, { brake: 0.5 }); drive(car, 1.5, {}); };
  nudge();
  car.x = 0; car.z = 0; car.vx = car.vz = 0;
  assert.ok(!car.touching());
  car.recover();
  assert.ok(Math.hypot(car.x, car.z) < 0.1, 'pas encore jugée immobilisée');
  nudge(); nudge();
  car.x = 0; car.z = 0; car.vx = car.vz = 0;
  assert.ok(!car.touching());
  car.recover();
  assert.ok(Math.hypot(car.x, car.z) > 2.9, 'le compte continue après un premier R');
  assert.ok(freedom(car) > 3);
});

test('R en roulant normalement ou voiture garée : sur place', () => {
  const car = fresh(0, 0, 2.2);
  drive(car, 4, { throttle: 0.6 });
  const { x, z } = car;
  car.recover();
  assert.deepEqual([car.x, car.z], [x, z]);
  colliders.add(car.x + car.fx * 2.5, car.z + car.fz * 2.5, 0.5, 'dock', -1);
  car.recover(true);
  assert.deepEqual([car.x, car.z], [x, z]);
});

test('point de dégagement : jamais dans l’eau ni sur un obstacle', () => {
  const { LAKE } = T;
  let tried = 0;
  for (let a = 0; a < 6.28; a += 0.2) {
    let r = 20;
    while (T.biome(LAKE.x + Math.cos(a) * r, LAKE.z + Math.sin(a) * r).water > 0) r += 0.5;
    const x = LAKE.x + Math.cos(a) * (r + 0.5), z = LAKE.z + Math.sin(a) * (r + 0.5), car = fresh(x, z, a);
    colliders.add(x + car.fx * 2.5, z + car.fz * 2.5, 0.5, 'rock', 0, 1);
    assert.ok(car.touching());
    car.recover(); tried++;
    assert.equal(T.biome(car.x, car.z).water, 0);
    assert.ok(gap(car.x, car.z) > 2);
  }
  assert.ok(tried > 20);
});

// Voiture lancée vers un rocher de 2 m, à `lift` m au-dessus du sol.
function towardsRock(lift, h = 2) {
  const car = fresh(0, 0, 0);
  colliders.add(0, 6, 1.5, 'rock', 0, h);
  car.vz = 15;
  if (lift) { car.by += lift; car.grounded = false; car.vy = 3; }
  let hit = 0;
  for (let i = 0; i < 36; i++) { car.update(1 / 60, { throttle: 0, brake: 0, steer: 0, hand: false }); hit = Math.max(hit, car.hit); }
  return { hit, z: car.z };
}

test('en vol nettement au-dessus d’un obstacle : pas de choc ; au sol ou trop bas : choc', () => {
  const over = towardsRock(5);
  assert.equal(over.hit, 0);
  assert.ok(over.z > 7, `arrêtée à ${over.z}`);
  assert.ok(towardsRock(0).hit > 5);
  assert.ok(towardsRock(0.6).hit > 5, 'en vol mais plus bas que le sommet');
  assert.ok(towardsRock(5, Infinity).hit > 5, 'sans hauteur connue, l’obstacle arrête toujours');
});

test('pas de temps nul ou négatif (images au même horodatage sous Firefox) : état inchangé, aucun NaN', () => {
  const car = fresh(0, 0, 2.2);
  drive(car, 2, { throttle: 1 });
  const state = () => [car.x, car.z, car.yaw, car.vx, car.vz, car.speed, car.by, car.vy, ...car.w.map((w) => w.omega)];
  const before = state();
  for (const dt of [0, -0.004, NaN]) car.update(dt, { throttle: 1, brake: 0, steer: 0, hand: false });
  assert.deepEqual(state(), before);
  drive(car, 1, { throttle: 1 });
  assert.ok(state().every(Number.isFinite));
});

test('ombre de contact : sans ctx.filter (Safari) ni roundRect obligatoire, formes tracées hors du cadre', () => {
  for (const round of [true, false]) {
    const calls = [], c = { beginPath() {}, fill() { calls.push(['fill', c.shadowBlur, c.shadowColor]); }, rect: (...a) => calls.push(['rect', ...a]), ellipse: (...a) => calls.push(['ellipse', ...a]) };
    if (round) c.roundRect = (...a) => calls.push(['roundRect', ...a]);
    drawContactShadow(c);
    assert.equal(c.filter, undefined);
    const shapes = calls.filter(([n]) => n !== 'fill');
    assert.deepEqual(shapes.map(([n]) => n), [round ? 'roundRect' : 'rect', 'ellipse', 'ellipse', 'ellipse', 'ellipse']);
    for (const [, x] of shapes) assert.ok(x + c.shadowOffsetX > 0 && x + 34 < 0, 'forme hors cadre, ombre dans le cadre');
    assert.deepEqual(calls.filter(([n]) => n === 'fill').map(([, blur]) => blur), [14, 8, 8, 8, 8]);
  }
});
