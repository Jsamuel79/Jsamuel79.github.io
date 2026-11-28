// node --test src/features/lean.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';
import { KEEP, textureCap, shrunkSize, setGeometryLevel, carSilhouette } from './lean.js';

await MeshoptSimplifier.ready;
const tris = (g) => (g.index ? g.index.count : g.attributes.position.count) / 3;

test('textures : intactes en qualité haute, plus petites en moyenne puis en basse, panneaux plus lisibles', () => {
  assert.equal(textureCap('desert', 0), Infinity);
  assert.equal(textureCap('desert', 1), 512);
  assert.equal(textureCap('desert', 1, 'normalMap'), 256);
  assert.equal(textureCap('desert', 2), 256);
  assert.equal(textureCap('signs', 2), 512);
  assert.equal(textureCap('sign-start', 1), 1024);
  assert.deepEqual(shrunkSize(1024, 512, 256), [256, 128]);
  assert.equal(shrunkSize(256, 256, 256), null);
  assert.equal(shrunkSize(128, 2048, 256), null); // bande de palette
});

test('décor : moins de triangles en moyenne et en basse, mêmes sommets, et retour exact en haute', () => {
  const geo = new THREE.SphereGeometry(1, 64, 48), full = geo.index, n = tris(geo), pos = geo.attributes.position;
  setGeometryLevel(geo, KEEP.rocks, 0);
  assert.equal(geo.index, full);
  setGeometryLevel(geo, KEEP.rocks, 1);
  const medium = tris(geo);
  setGeometryLevel(geo, KEEP.rocks, 2);
  const low = tris(geo);
  assert.ok(medium < n * 0.6 && low < medium, `${n} -> ${medium} -> ${low}`);
  assert.equal(geo.attributes.position, pos);
  for (const i of geo.index.array) assert.ok(i < pos.count);
  setGeometryLevel(geo, KEEP.rocks, 0);
  assert.equal(geo.index, full);
});

test('un petit maillage reste tel quel', () => {
  const geo = new THREE.BoxGeometry(1, 1, 1), full = geo.index;
  setGeometryLevel(geo, KEEP.props, 2);
  assert.equal(geo.index, full);
});

test('ombre de la voiture : un seul maillage léger, aux mêmes cotes', () => {
  const model = new THREE.Group(), body = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 48)), wheel = new THREE.Mesh(new THREE.SphereGeometry(0.4, 32, 24));
  body.scale.set(1, 0.6, 2.2); wheel.position.set(1, -0.5, 1.5); model.add(body, wheel); model.position.set(30, 2, -5);
  const proxy = carSilhouette(model, [body, wheel], 600);
  assert.ok(tris(proxy.geometry) <= 700 && tris(proxy.geometry) > 100);
  proxy.geometry.computeBoundingBox();
  const bb = proxy.geometry.boundingBox;
  assert.ok(Math.abs(bb.max.z - 2.2) < 0.2 && Math.abs(bb.min.z + 2.2) < 0.2, 'dans le repère de la voiture');
});
