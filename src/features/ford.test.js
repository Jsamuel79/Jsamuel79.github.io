// node --test src/features/ford.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { ShaderChunk, ShaderLib, MeshPhysicalMaterial } from 'three';
import { wetWheels, addMud, patchMud, muddyPaint } from './ford.js';
import * as terrain from '../terrain.js';

test('roues mouillées : aucune au départ, quatre au milieu des hauts-fonds, une partie sur la rive', () => {
  const out = new Float32Array(8);
  assert.equal(wetWheels({ x: 0, z: 0, yaw: 2.2 }, terrain, out), 0);
  const { LAKE } = terrain;
  assert.equal(wetWheels({ x: LAKE.x, z: LAKE.z, yaw: 0 }, terrain, out), 4);
  const half = { WATER_Y: 0, height: (x) => (x > 0 ? -0.2 : 0.2) };
  assert.equal(wetWheels({ x: 0, z: 0, yaw: 0 }, half, out), 2);
  assert.ok(out[0] > 0 && out[2] > 0);
});

test('la boue monte en roulant, pas à l’arrêt, et reste bornée', () => {
  assert.equal(addMud(0.2, 0.5, 1), 0.2);
  assert.ok(addMud(0.2, 8, 0.5) > 0.2);
  assert.equal(addMud(0.99, 20, 5), 1);
});

test('peinture : toutes les retouches du shader trouvent leur point d’accroche', () => {
  const material = new MeshPhysicalMaterial();
  patchMud(material, { uMud: { value: 0 }, uCarInv: { value: null } });
  const shader = { uniforms: {}, vertexShader: ShaderLib.physical.vertexShader, fragmentShader: ShaderLib.physical.fragmentShader };
  material.onBeforeCompile(shader);
  assert.ok(ShaderChunk.lights_physical_fragment.includes('material.clearcoat'));
  assert.ok(shader.vertexShader.includes('vMudP = ('));
  for (const piece of ['float mudK = 0.0;', 'roughnessFactor = mix', 'metalnessFactor *=', 'material.clearcoat *=']) assert.ok(shader.fragmentShader.includes(piece), piece);
  assert.ok(shader.uniforms.uMud);
});

test('pièces tombées : une peinture jumelle sans boue, au même programme', () => {
  const mats = { paint: new MeshPhysicalMaterial({ vertexColors: true }) }, mud = { uMud: { value: 0.8 }, uCarInv: { value: null } };
  muddyPaint(mats, mud);
  assert.notEqual(mats.paintDry, mats.paint);
  assert.equal(mats.paintDry.customProgramCacheKey(), mats.paint.customProgramCacheKey());
  const compile = (m) => { const s = { uniforms: {}, vertexShader: ShaderLib.physical.vertexShader, fragmentShader: ShaderLib.physical.fragmentShader }; m.onBeforeCompile(s); return s; };
  assert.equal(compile(mats.paint).uniforms.uMud.value, 0.8);
  assert.equal(compile(mats.paintDry).uniforms.uMud.value, 0);
});
