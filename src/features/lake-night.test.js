import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { makeNight } from './lake-night.js';

test('la nuit allume halos, flaques et matières ; le jour les éteint, sans aucune lumière ajoutée', () => {
  const night = makeNight(), lantern = night.lantern(0.3), pool = night.pool(2, 0.4), wood = new THREE.MeshStandardMaterial({ color: '#804020' });
  night.lit(wood, 0.5);
  night.update(1);
  assert.ok(pool.visible && pool.material.opacity > 0.3);
  assert.ok(wood.emissive.r > 0 && wood.emissive.r < wood.color.r, 'un reflet, pas une matière brûlée');
  night.update(0);
  assert.ok(!pool.visible);
  assert.equal(wood.emissive.r + wood.emissive.g + wood.emissive.b, 0);
  let lights = 0, meshes = 0;
  lantern.traverse((o) => { if (o.isLight) lights++; if (o.isMesh) meshes++; });
  assert.equal(lights, 0); assert.equal(meshes, 2);
  night.dispose();
});
