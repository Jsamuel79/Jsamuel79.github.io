// node --test src/features/*.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import * as terrain from '../terrain.js';
import { makeGeography } from './lake-logic.js';
import { cabinSpot, padLayout, shoreLayout } from './lake-layout.js';
import { makePads, makeShore, makeBoulders, mossySources } from './lake-flora.js';
import { makeCabin, grainTexture } from './lake-cabin.js';
import { makeNight } from './lake-night.js';

const geo = makeGeography(terrain), still = () => 0;
const tris = (g) => g.attributes.position.count / 3;

test('la barque écarte les nénuphars, qui reviennent ; la fleur suit sa feuille', () => {
  const pads = makePads(geo, padLayout(geo));
  const target = pads.pads.find((p) => p.flower), boat = { x: target.x + 0.1, z: target.z, yaw: 0 };
  pads.update(1 / 60, boat, still, false);
  assert.ok(Math.hypot(target.x - boat.x, target.z - boat.z) > 0.4);
  const flower = pads.group.getObjectByName('lake-pad-flowers').instanceMatrix.array;
  assert.ok(Math.abs(flower[target.flowerIndex * 16 + 12] - target.x) < 1e-3);
  for (let i = 0; i < 60 * 60; i++) pads.update(1 / 60, null, still, true);
  assert.ok(Math.hypot(target.x - target.hx, target.z - target.hz) < 0.05);
  assert.ok(!pads.clear(target.x, target.z, 0.1));
  assert.ok(pads.clear(0, 0, 1));
});

test('nénuphars : la houle ne change que la hauteur', () => {
  const pads = makePads(geo, padLayout(geo)), leaves = pads.group.getObjectByName('lake-pad-leaves').instanceMatrix.array;
  const before = leaves.slice(0, 16);
  pads.update(1 / 60, null, () => 0.05, true);
  assert.ok(Math.abs(leaves[13] - before[13] - 0.05) < 1e-4);
  assert.equal(leaves[12], before[12]);
});

test('qualités : moins de feuilles, de fleurs et de rive en moyenne puis en basse', () => {
  const pads = makePads(geo, padLayout(geo)), shore = makeShore(shoreLayout(geo));
  const [leaves, flowers] = pads.group.children;
  const seen = [0, 1, 2].map((level) => {
    pads.setLevel(level); shore.setLevel(level);
    return [leaves.count, flowers.count, shore.meshes.reduce((s, m) => s + m.geometry.drawRange.count, 0)];
  });
  for (let k = 0; k < 3; k++) assert.ok(seen[0][k] > seen[1][k] && seen[1][k] > seen[2][k]);
  assert.equal(seen[0][2] / 3, shore.meshes.reduce((s, m) => s + tris(m.geometry), 0));
});

test('budget : rives, nénuphars et cabane restent légers', () => {
  const shore = makeShore(shoreLayout(geo)), pads = makePads(geo, padLayout(geo)), cabin = makeCabin(geo, cabinSpot(geo), makeNight());
  assert.ok(shore.meshes.length <= 6);
  assert.ok(shore.meshes.reduce((s, m) => s + tris(m.geometry), 0) < 45000);
  assert.ok(pads.group.children.reduce((s, m) => s + tris(m.geometry) * m.count, 0) < 12000);
  assert.ok(tris(cabin.group.getObjectByName('lake-cabin-wood').geometry) < 4000);
});

test('cabane : fenêtres sombres le jour, chaudes la nuit, sans aucune lumière ajoutée', () => {
  const cabin = makeCabin(geo, cabinSpot(geo), makeNight()), glass = cabin.panes.material.color;
  cabin.update(0);
  const day = glass.r + glass.g;
  cabin.update(1);
  assert.ok(glass.r + glass.g > day + 0.5 && glass.r > glass.b);
  cabin.group.traverse((o) => assert.ok(!o.isLight));
});

test('gros rochers : blocs d\'attente, puis les rochers moussus du monde, partagés et jamais libérés ici', () => {
  const list = shoreLayout(geo).boulders, boulders = makeBoulders(list), count = () => boulders.group.children.reduce((s, m) => s + m.count, 0);
  assert.equal(count(), list.length, 'aucun obstacle invisible');
  assert.equal(boulders.adopt([]), false);
  assert.equal(boulders.group.children.length, 1);
  let freed = 0;
  const material = new THREE.MeshStandardMaterial({ map: new THREE.Texture() });
  const sources = [0, 1, 2].map(() => new THREE.BoxGeometry(2, 1, 2));
  for (const x of [material, material.map, ...sources]) x.addEventListener('dispose', () => freed++);
  const world = new THREE.Group();
  world.add(new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshLambertMaterial(), 1), ...sources.map((g) => new THREE.InstancedMesh(g, material, 1)));
  const found = mossySources(world);
  assert.equal(found.length, 3, 'le bloc d\'attente du monde (sans texture) est ignoré');
  assert.deepEqual(mossySources(undefined), []);
  assert.equal(boulders.adopt(found), true);
  assert.equal(count(), list.length);
  const matte = boulders.group.children[0].material;
  assert.ok(matte.isMeshLambertMaterial && matte.map === material.map, 'même texture, matière mate');
  assert.ok(boulders.group.children.every((m) => m.material === matte && sources.includes(m.geometry) && m.castShadow));
  let own = 0;
  matte.addEventListener('dispose', () => own++);
  // chaque rocher reste sur son obstacle, un peu au-dessus du fond
  const m = new THREE.Matrix4(), p = new THREE.Vector3();
  boulders.group.children[0].getMatrixAt(0, m); p.setFromMatrixPosition(m);
  assert.ok(Math.hypot(p.x - list[0].x, p.z - list[0].z) < 1e-4 && p.y > list[0].y);
  boulders.dispose();
  assert.equal(freed, 0);
  assert.equal(own, 1, 'seule la matière faite ici est libérée');
  assert.equal(boulders.group.children.length, 0);
});

test('cabane : bois veiné (texture répétable, teinte moyenne gardée), un seul maillage', () => {
  const a = grainTexture(), b = grainTexture(), { data, width, height } = a.image;
  assert.deepEqual(data, b.image.data, 'même tirage à chaque fois');
  const values = Array.from({ length: width * height }, (_, i) => data[i * 4]);
  assert.ok(Math.max(...values) - Math.min(...values) > 80, 'le veinage se voit');
  assert.ok(a.userData.mean > 0.6 && a.userData.mean < 0.9);
  assert.equal(a.wrapS, THREE.RepeatWrapping);
  const wood = makeCabin(geo, cabinSpot(geo), makeNight()).group.getObjectByName('lake-cabin-wood');
  assert.equal(wood.geometry.attributes.uv.count, wood.geometry.attributes.position.count);
  assert.ok(wood.geometry.attributes.uv.array.every(Number.isFinite));
  assert.ok(Math.abs(wood.material.color.r * wood.material.map.userData.mean - 1) < 1e-6);
});
