// Réglages de rendu qui tiennent le lac à 60 i/s : matières mates, ciel et montagnes dessinés après le décor.
// node --test src/features/*.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { matteMaterial } from './lake-build.js';
import { makeMountains } from '../world.js';

test('matière mate : mêmes couleur, textures et relief ; le voile est ajouté au shader, avec son propre programme', () => {
  const old = new THREE.MeshStandardMaterial({ color: '#88aa66', map: new THREE.Texture(), normalMap: new THREE.Texture(), side: THREE.DoubleSide, vertexColors: true });
  old.normalScale.set(0.5, -0.5);
  const m = matteMaterial(old, 'diffuseColor.rgb *= 1.1;');
  assert.ok(m.isMeshLambertMaterial && m.map === old.map && m.normalMap === old.normalMap && m.vertexColors);
  assert.ok(m.color.equals(old.color) && m.color !== old.color && m.normalScale.equals(old.normalScale));
  assert.equal(m.side, THREE.DoubleSide);
  const shader = { fragmentShader: 'a\n#include <map_fragment>\nb' };
  m.onBeforeCompile(shader);
  assert.match(shader.fragmentShader, /#include <map_fragment>\n {2}diffuseColor\.rgb \*= 1\.1;/);
  assert.equal(m.customProgramCacheKey(), 'diffuseColor.rgb *= 1.1;');
  assert.notEqual(matteMaterial(old).customProgramCacheKey(), m.customProgramCacheKey());
});

test('montagnes : au fond (z = w) et après le ciel, la plus lointaine d\'abord', () => {
  const [near, far] = makeMountains().children;
  assert.ok(far.renderOrder > 1000 && near.renderOrder > far.renderOrder);
  for (const m of [near, far]) {
    assert.match(m.material.vertexShader, /gl_Position\.z = gl_Position\.w/);
    assert.ok(m.material.depthTest && !m.material.depthWrite);
  }
});
