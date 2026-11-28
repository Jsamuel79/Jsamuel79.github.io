// Arbres abattables : seuils, poussée prolongée, plus de collision, animation et niveaux de détail.
// node --test src/features/felling.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Car } from '../car.js';
import { colliders } from '../collide.js';
import { Forest } from '../world.js';
import { FALL_V, PUSH_T, TIMES, fellable, pushTime, fallCurve } from './felling-logic.js';
import felling, { MAX, startFall, stepFall } from './felling.js';

const model = () => ({ position: { set() {} }, rotation: { set() {} }, userData: { parts: {}, tailMat: {}, wheels: [0, 1, 2, 3].map(() => ({ pivot: { position: {}, rotation: {} }, spin: { rotation: {} }, dir: 1 })) } });
const IDLE = { throttle: 0, brake: 0, steer: 0, hand: false };
// Voiture à l'origine, cap +z, et un arbre dans son axe à gap mètres du contact (gap < 0 : derrière).
function scene({ gap = 0, tree = true, kind = 'tree', armed = true } = {}) {
  colliders.map.clear();
  const car = new Car(model()), fells = [];
  car.reset(0, 0, 0);
  if (armed) car.onFell = (c, dx, dz, speed) => fells.push({ c, dx, dz, speed });
  const r = 0.4, z = gap < 0 ? -(1.3 + r + 0.95 - gap) : 1.35 + r + 0.95 + gap;
  const c = colliders.add(0, z, r, kind, 0, 10);
  if (tree) c.tree = fellable([], 0);
  return { car, c, fells };
}
const present = (c) => { let found = false; colliders.query(c.x, c.z, (o) => { found ||= o === c; }); return found; };
// roule seconds secondes ; rend la plus forte valeur de car.hit (remise à zéro à chaque image, comme main.js)
function drive(car, seconds, inp = {}) {
  let hit = 0;
  for (let i = 0; i < Math.round(seconds * 60); i++) { car.update(1 / 60, { ...IDLE, ...inp }); hit = Math.max(hit, car.hit); car.hit = 0; }
  return hit;
}

test('choc assez fort : l’arbre tombe dans le sens du choc, la voiture est marquée, ralentie, et passe', () => {
  const { car, c, fells } = scene({ gap: 2 });
  car.vz = 12;
  const hit = drive(car, 0.5);
  assert.equal(fells.length, 1);
  assert.ok(!present(c), 'plus de collision');
  assert.ok(fells[0].speed >= FALL_V && fells[0].dz > 0, 'tombe vers l’avant');
  assert.ok(hit >= FALL_V, 'le choc reste signalé (dégâts)');
  assert.ok(car.vz > 2 && car.vz < 10, `ralentie sans rebondir : ${car.vz}`);
  drive(car, 1, { throttle: 1 });
  assert.ok(car.z > c.z + 3, 'elle est passée');
});

test('choc modéré : l’arbre tient et la voiture rebondit comme avant', () => {
  const { car, c, fells } = scene({ gap: 1 });
  car.vz = FALL_V - 2;
  assert.ok(drive(car, 1) > 1);
  assert.equal(fells.length, 0);
  assert.ok(present(c) && car.z < c.z - 2);
});

for (const [name, gap, inp, side] of [['accélérateur', 0, { throttle: 1 }, 1], ['marche arrière', -0.001, { brake: 1 }, -1]]) {
  test(`voiture à l’arrêt contre un tronc, ${name} tenu : l’arbre cède après environ ${PUSH_T} s, sans dégâts`, () => {
    const { car, c, fells } = scene({ gap });
    const early = drive(car, PUSH_T - 0.5, inp);
    assert.equal(fells.length, 0, 'pas avant quelques secondes');
    assert.ok(Math.abs(car.z) < 1, 'retenue par le tronc');
    const late = drive(car, 1.5, inp);
    assert.equal(fells.length, 1);
    assert.equal(fells[0].speed, 0);
    assert.ok(Math.sign(fells[0].dz) === side && !present(c));
    assert.ok(Math.max(early, late) < 2, 'aucun choc qui abîme');
    drive(car, 2, inp);
    assert.ok(car.z * side > 3, 'la voiture est libre');
  });
}

test('contre un tronc sans commande, ou au frein à main : rien ne tombe', () => {
  for (const inp of [{}, { throttle: 1, hand: true }]) {
    const { car, c, fells } = scene();
    drive(car, 6, inp);
    assert.ok(fells.length === 0 && present(c));
  }
});

test('rochers et constructions restent solides ; sans module d’abattage, les arbres aussi', () => {
  for (const opt of [{ tree: false, kind: 'rock' }, { tree: false, kind: 'desert-site' }, { armed: false }]) {
    const { car, c } = scene(opt);
    drive(car, 5, { throttle: 1 });
    car.reset(0, 0, 0); car.vz = 15; drive(car, 1);
    assert.ok(present(c) && car.z < c.z - 1.5);
  }
});

test('poussée : comptée une fois par pas, tolère les petits rebonds, s’oublie quand on s’éloigne', () => {
  const t = fellable([], 0), dt = 0.005;
  pushTime(t, 10, dt); pushTime(t, 10, dt);
  assert.ok(Math.abs(t.push - dt) < 1e-9);
  for (let i = 1; i <= 100; i++) pushTime(t, 10 + i * dt, dt);
  assert.ok(Math.abs(t.push - 101 * dt) < 1e-9);
  pushTime(t, 10.6, dt); // 0,1 s de rebond : comptées
  assert.ok(t.push > 0.59);
  pushTime(t, 30, dt);
  assert.ok(Math.abs(t.push - dt) < 1e-9, 'oubliée');
});

test('courbe de la chute : de 0 à 1, accélérée, rebond seulement s’il est demandé', () => {
  assert.equal(fallCurve(0, 1, 0.3), 0);
  assert.ok(fallCurve(0.5, 1, 0.3) < 0.5);
  assert.ok(fallCurve(1.15, 1, 0.3) < 1);
  assert.equal(fallCurve(1.15, 1, 0), 1);
  assert.equal(fallCurve(2, 1, 0.3), 1);
  assert.ok(TIMES.reduced.hit < TIMES.full.hit && TIMES.reduced.bounce === 0);
});

// ---------- animation
const instanced = (n, spots) => {
  const mesh = new THREE.InstancedMesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial(), n), m = new THREE.Matrix4();
  spots.forEach(([x, y, z], i) => mesh.setMatrixAt(i, m.makeTranslation(x, y, z)));
  return mesh;
};
const world = (reduced = false) => {
  const log = { sounds: [], dust: 0 };
  return { log, reduced, tierIndex: 0, env: { time: 0 }, car: { x: 0, z: 0, yaw: 0 }, terrain: { height: () => 0 },
    dust: { spawn: () => log.dust++ }, audio: { play: (name) => log.sounds.push(name) } };
};
const at = (mesh, i) => { const m = new THREE.Matrix4(); mesh.getMatrixAt(i, m); return { up: new THREE.Vector3().setFromMatrixColumn(m, 1), pos: new THREE.Vector3().setFromMatrixPosition(m), m }; };
const fallOf = (mesh, ctx, speed = 8) => startFall({ x: 5, z: 7, h: 10, tree: fellable([{ mesh, i: 1 }], 2) }, 1, 0, speed, ctx.terrain, ctx.reduced);

test('chute : bascule autour du pied dans le sens du choc, se couche, s’enfonce puis disparaît', () => {
  const mesh = instanced(3, [[0, 0, 0], [5, 2, 7], [9, 0, 9]]), ctx = world(), fall = fallOf(mesh, ctx);
  const run = (until) => { while (fall.t < until - 1e-9) assert.ok(stepFall(fall, 0.05, ctx)); };
  run(0.55);
  let s = at(mesh, 1);
  assert.ok(s.up.x > 0.1 && s.up.y > 0.5 && Math.abs(s.up.z) < 1e-6, 'penche vers +x');
  assert.ok(s.pos.distanceTo(new THREE.Vector3(5, 2, 7)) < 1e-6, 'le pied ne bouge pas');
  run(2);
  s = at(mesh, 1);
  assert.ok(s.up.x > 0.95, 'couché');
  const version = mesh.instanceMatrix.version;
  run(4);
  assert.equal(mesh.instanceMatrix.version, version, 'rien envoyé tant qu’il repose');
  run(fall.dur + fall.T.bounce + fall.T.rest + 1);
  assert.ok(at(mesh, 1).pos.y < 1.5, 's’enfonce');
  let n = 0; while (stepFall(fall, 0.05, ctx) && n++ < 400);
  assert.ok(at(mesh, 1).m.elements[0] === 0 && at(mesh, 1).m.elements[5] === 0, 'disparu');
  assert.deepEqual(ctx.log.sounds, ['prop_hit', 'prop_hit']);
  assert.ok(ctx.log.dust > 10);
  assert.ok(at(mesh, 0).up.y === 1 && at(mesh, 2).up.y === 1, 'les voisins ne bougent pas');
});

test('mouvement réduit : chute brève, sans enfoncement', () => {
  const mesh = instanced(2, [[0, 0, 0], [5, 2, 7]]), ctx = world(true), fall = fallOf(mesh, ctx);
  for (let i = 0; i < 12; i++) stepFall(fall, 0.05, ctx);
  assert.ok(at(mesh, 1).up.x > 0.95);
  let t = 0.6; while (stepFall(fall, 0.05, ctx)) { t += 0.05; assert.ok(at(mesh, 1).pos.y === 2); }
  assert.ok(t < 5);
});

test('module : s’arme sur la voiture, au plus MAX chutes suivies, rien ne reste à la fin', () => {
  const n = 40, mesh = instanced(n, Array.from({ length: n }, (_, i) => [i * 4, 0, 0])), ctx = world();
  felling.init(ctx);
  for (let i = 0; i < n; i++) ctx.car.onFell({ x: i * 4, z: 0, h: 8, tree: fellable([{ mesh, i }], 0) }, 0, 1, 7);
  assert.equal(felling.active, MAX);
  assert.equal(at(mesh, 0).m.elements[0], 0, 'les plus anciens sont terminés d’un coup');
  for (let i = 0; i < 600; i++) felling.update(0.05, ctx);
  assert.equal(felling.active, 0);
  for (let i = 0; i < n; i++) assert.equal(at(mesh, i).m.elements[0], 0);
  felling.dispose(ctx);
  assert.equal(ctx.car.onFell, null);
});

test('forêt : l’arbre abattu suit dans le niveau proche et l’ombre, et ne revient ni avec la LOD ni avec le palier', () => {
  const spots = [[2, 0, 0], [6, 0, 0], [10, 0, 0]];
  const forest = Object.create(Forest.prototype);
  const trees = instanced(3, spots), hill = instanced(1, [[300, 0, 0]]), near = instanced(8, []), casters = instanced(8, []);
  near.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(24), 3);
  for (const im of [trees, hill]) { im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(im.count * 3), 3); im.userData.max = im.count; }
  Object.assign(forest, { trees, hill, near, casters, nearMax: 8, range: 60, cand: [], casterSrc: new Int32Array(8), shared: { uLod: { value: new THREE.Vector2() } },
    hide: new THREE.InstancedBufferAttribute(new Float32Array(8), 1),
    hidden: new Map([[trees, new Float32Array(3)], [hill, new Float32Array(1)]]), fallState: new Map([[trees, new Uint8Array(3)], [hill, new Uint8Array(1)]]) });
  const cam = { x: 0, z: 0 }, xs = (mesh) => Array.from({ length: mesh.count }, (_, i) => (at(mesh, i).m.elements[0] ? at(mesh, i).pos.x : null)).filter((x) => x !== null);
  forest.update(cam, 0, 0);
  assert.deepEqual(xs(near), [2, 6, 10]);
  assert.deepEqual(xs(casters), [2, 6, 10]);

  const ctx = world(), fall = startFall({ x: 6, z: 0, h: 8, tree: fellable([{ mesh: trees, i: 1 }], 0, forest) }, 0, 1, 7, ctx.terrain, false);
  for (let i = 0; i < 20; i++) stepFall(fall, 0.05, ctx);
  for (const mesh of [near, casters]) assert.ok(at(mesh, 1).up.z > 0.3, 'penche sans attendre update()');
  assert.ok(at(near, 0).up.y === 1);
  forest.update(cam, 0, 0);
  assert.ok(at(near, 1).up.z > 0.3, 'recopie de la LOD : toujours penché');
  forest.clear(cam, { x: 12, z: 0 }, 1);
  assert.equal(forest.hide.array[1], 0, 'le feuillage de l’arbre qui tombe n’est pas replié');

  while (stepFall(fall, 0.05, ctx));
  assert.deepEqual(xs(near), [2, 10]);
  assert.deepEqual(xs(casters), [2, 10]);
  for (const count of [1, 3]) {
    forest.setTier.call(Object.assign(forest, { near }), count, 1, 8, 60);
    forest.update(cam, 0, 0);
    assert.ok(!xs(near).includes(6) && !xs(casters).includes(6), 'ne réapparaît pas');
    assert.equal(near.count, count === 1 ? 1 : 2);
  }
});
