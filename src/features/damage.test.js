import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { severity, landingStrength, creases, hitPoint, drawnGround, spread, vertexNormals } from './damage.js';
import { makeBody, stepDebris, liftOf, restFaces, supportPoints, objectPosition, pierSpace } from './damage-debris.js';
import { makeEngineBay, BAY } from './damage-engine.js';

// Pièce d'essai : tôle bombée (type capot) ou barre, sommets dans le repère de l'objet.
function shell(w = 1.4, h = 0.1, d = 1.2) {
  const g = new THREE.BoxGeometry(w, 0.02, d, 10, 1, 10), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + h * (1 - (2 * p.getX(i) / w) ** 2));
  return Float32Array.from(p.array);
}
const flatWorld = (ground = () => 0, extra = {}) => ({ ground, water: () => null, deck: () => null, deckExit: () => null, obstacles: () => {}, ...extra });
const drop = (world, { at = [0, 1.2, 0], vel = [1, 2, 0.5], spin = [3, 1, -4], euler = [0.7, 0.3, 1.1], floats } = {}) =>
  makeBody(shell(), new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...euler)), new THREE.Vector3(...vel), new THREE.Vector3(...spin), { floats });
function run(body, world, seconds, each) {
  for (let t = 0; t < seconds; t += 1 / 60) { stepDebris(body, 1 / 60, world); each?.(t); }
}
const gap = (body, world) => -liftOf(body, world, body.all);
const thinAxisUp = (body) => Math.abs(new THREE.Vector3(0, 1, 0).applyQuaternion(body.quat).y);

test('un frôlement ou une manœuvre n’abîme rien', () => {
  assert.equal(severity(2.9 / 14), 0); // 2,9 m/s
  assert.ok(severity(4 / 14) > 0);
});

test('réception : la valeur restée d’un saut précédent est ignorée après un petit décollement', () => {
  assert.ok(landingStrength(0.8, -0.3) < 0.4);
  assert.ok(Math.abs(landingStrength(0.8, -7.9) - 0.8) < 1e-9);
  assert.equal(landingStrength(0.6, undefined), 0.6);
});

test('plis visibles de dos : deux côtés pour un choc de face, aucun pour un choc léger ou arrière', () => {
  assert.equal(creases(hitPoint(0, 1), 0.2).length, 0);
  assert.equal(creases(hitPoint(0, -1), 0.9).length, 0);
  const front = creases(hitPoint(0, 1), 0.9);
  assert.ok(front.some((c) => c.at[0] > 0) && front.some((c) => c.at[0] < 0));
  assert.ok(front.some((c) => c.at[2] < -1), 'aile arrière');
  assert.ok(creases(hitPoint(0.9, 0.2), 0.9).every((c) => c.at[0] > 0));
});

test('faces d’appui : une tôle se couche sur une face large, pas sur la tranche', () => {
  const body = drop(flatWorld());
  const faces = restFaces(supportPoints(body.all));
  assert.ok(faces.length > 0);
  for (const f of faces) assert.ok(Math.abs(f.down.y) > 0.9, `direction ${f.down.toArray()}`);
});

test('au repos la pièce est posée à plat : ni flottante ni enfoncée', () => {
  const world = flatWorld();
  for (const euler of [[0.7, 0.3, 1.1], [1.55, 0, 0.1], [0, 0, 1.57], [3, 1, 0.2]]) {
    const body = drop(world, { euler });
    run(body, world, 12);
    assert.equal(body.state, 'rest');
    assert.ok(Math.abs(gap(body, world)) < 0.002, `écart ${gap(body, world)}`);
    assert.ok(thinAxisUp(body) > 0.95, `inclinaison ${thinAxisUp(body)}`);
  }
});

test('une tôle tombée à l’endroit reste peinture vers le ciel', () => {
  const world = flatWorld();
  for (const euler of [[0.9, 0.4, 0.3], [-0.8, 2, 0.9]]) {
    const body = makeBody(shell(), new THREE.Vector3(0, 1, 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(...euler)), new THREE.Vector3(), new THREE.Vector3(), { up: new THREE.Vector3(0, 1, 0) });
    run(body, world, 12);
    assert.ok(new THREE.Vector3(0, 1, 0).applyQuaternion(body.quat).y > 0.9);
  }
});

test('deux tôles confondues s’écartent', () => {
  const a = drop(flatWorld(), { at: [0, 0, 0] }), b = drop(flatWorld(), { at: [0.1, 0, 0] });
  for (let i = 0; i < 100; i++) spread(a, [a, b]);
  assert.ok(Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z) >= 0.6 * (a.radius + b.radius) - 1e-6);
});

test('relief : posée sur une pente avec des bosses, aucun sommet sous le sol', () => {
  const world = flatWorld((x, z) => 0.2 * x + 0.05 * Math.sin(5 * z));
  const body = drop(world, { at: [0, 1.5, 0], vel: [0, 0, 0] });
  run(body, world, 12);
  assert.equal(body.state, 'rest');
  assert.ok(Math.abs(gap(body, world)) < 0.002, `écart ${gap(body, world)}`);
});

test('la position donnée à l’objet replace les sommets là où le corps les calcule', () => {
  const flat = shell(), at = new THREE.Vector3(2, 3, 4), q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.2, 1, 0.4));
  const body = makeBody(flat, at, q, new THREE.Vector3(), new THREE.Vector3());
  assert.ok(objectPosition(body, new THREE.Vector3()).distanceTo(at) < 1e-5);
});

test('un tronc arrête la pièce et la renvoie', () => {
  const tree = { x: 4, z: 0, r: 0.9, kind: 'tree' }, world = flatWorld(() => 0, { obstacles: (x, z, fn) => fn(tree) });
  const body = drop(world, { at: [0, 1, 0], vel: [12, 1, 0] });
  let closest = Infinity;
  run(body, world, 8, () => {
    for (const p of body.hull) { const v = p.clone().applyQuaternion(body.quat).add(body.pos); closest = Math.min(closest, Math.hypot(v.x - tree.x, v.z - tree.z)); }
  });
  assert.ok(closest > tree.r * 0.7 - 0.12, `entre dans le tronc : ${closest}`);
  assert.ok(body.pos.x < tree.x, 'reste du bon côté');
});

test('dans le lac : flotte, puis coule et se pose au fond', () => {
  const world = flatWorld(() => -3, { water: () => 0 });
  const body = drop(world, { at: [0, 1, 0], vel: [0, 0, 0], floats: 3 });
  run(body, world, 2.5);
  assert.equal(body.state, 'float');
  assert.ok(body.pos.y > -0.4 && body.pos.y < 0.2, `à la surface : ${body.pos.y}`);
  run(body, world, 25);
  assert.equal(body.state, 'rest');
  assert.ok(Math.abs(gap(body, world)) < 0.002);
  assert.ok(body.pos.y < -2.5);
});

test('ponton : la pièce tombée dessus y reste, jamais dessous ; passée dessous, elle ressort', () => {
  const pier = pierSpace({ x: 0, z: 0, dx: 0, dz: 1 }, { len: 9, half: 1.25 }, 0.32);
  const world = flatWorld(() => -2, { water: () => 0, ...pier });
  const onTop = drop(world, { at: [0, 1.5, 4], vel: [0, 0, 0] });
  run(onTop, world, 12);
  assert.equal(onTop.state, 'rest');
  assert.ok(onTop.pos.y > 0.32, `sur le tablier : ${onTop.pos.y}`);
  const under = drop(world, { at: [0.2, -0.3, 4], vel: [0, 0, 0] });
  run(under, world, 25);
  assert.ok(Math.abs(under.pos.x) > 1.25, `sorti de sous le ponton : ${under.pos.x}`);
  assert.equal(pier.deck(2, 4), null);
});

test('sol dessiné : mêmes triangles que le maillage du terrain', () => {
  const height = (x, z) => Math.sin(x * 0.7) + Math.cos(z * 0.9) * x * 0.1;
  const geo = new THREE.PlaneGeometry(20, 20, 8, 8); geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, height(pos.getX(i), pos.getZ(i)));
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), ray = new THREE.Raycaster(), ground = drawnGround(mesh, height);
  for (const [x, z] of [[0.3, 0.2], [-6.1, 3.7], [4.4, -8.9], [2.2, 2.4], [-1.1, -1.2]]) {
    ray.set(new THREE.Vector3(x, 50, z), new THREE.Vector3(0, -1, 0));
    assert.ok(Math.abs(ray.intersectObject(mesh)[0].point.y - ground(x, z)) < 1e-4, `${x} ${z}`);
  }
  assert.equal(drawnGround(undefined, height), height);
});

test('compartiment moteur : caché au départ, sous le capot, en quelques appels de dessin', () => {
  const bay = makeEngineBay();
  assert.equal(bay.visible, false);
  assert.equal(bay.children.length, 4);
  const box = new THREE.Box3().setFromObject(bay);
  assert.ok(box.max.y <= 0.87 && box.min.y >= 0.25, `hauteur ${box.min.y}..${box.max.y}`);
  assert.ok(box.max.z <= BAY.zMax + 0.02 && box.min.z >= BAY.zMin - 0.02, `longueur ${box.min.z}..${box.max.z}`);
  assert.ok(Math.max(box.max.x, -box.min.x) <= BAY.halfWidth);
});

test('normales rapides : mêmes valeurs que computeVertexNormals, avec ou sans index', () => {
  const indexed = new THREE.TorusKnotGeometry(1, 0.3, 40, 8);
  for (const geo of [indexed, indexed.toNonIndexed()]) {
    const expected = geo.clone(); expected.computeVertexNormals();
    geo.attributes.normal.array.fill(7);
    vertexNormals(geo);
    const a = geo.attributes.normal.array, b = expected.attributes.normal.array;
    for (let i = 0; i < a.length; i++) assert.ok(Math.abs(a[i] - b[i]) < 1e-5, `composante ${i} : ${a[i]} / ${b[i]}`);
  }
});
