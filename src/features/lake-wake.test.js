import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry } from 'three';
import { makeWake, makeWaterline, waterlineOutline } from './lake-wake.js';

const geo = { WATER_Y: -2 }, flat = () => 0;

test('le sillage s\'allonge en ramant, reste borné puis s\'efface', () => {
  const wake = makeWake(geo);
  for (let i = 0; i < 600; i++) wake.update(1 / 60, { x: i * 0.03, z: 0, dx: 1, dz: 0, strength: 0.3 }, flat);
  assert.ok(wake.mesh.visible && wake.length > 10 && wake.length <= 28);
  for (let i = 0; i < 300; i++) wake.update(1 / 60, null, flat);
  assert.equal(wake.length, 0); assert.ok(!wake.mesh.visible);
  wake.dispose();
});

test('la ligne de flottaison suit la coupe de la coque à la hauteur voulue', () => {
  const hull = new BoxGeometry(1, 1, 3).translate(0, 0.5, 0);
  const outline = waterlineOutline([hull], 0.2, 8);
  assert.equal(outline.length, 8);
  for (const [half, z] of outline) { assert.ok(Math.abs(half - 0.5) < 1e-6); assert.ok(Math.abs(z) <= 1.5); }
  assert.deepEqual(waterlineOutline([hull], 5), []);
  const line = makeWaterline(geo, outline);
  line.update({ x: 10, z: 20, yaw: 0 }, flat);
  const p = line.mesh.geometry.attributes.position;
  for (let i = 0; i < p.count; i++) { assert.ok(Math.abs(p.getY(i) - (geo.WATER_Y + 0.008)) < 1e-5); assert.ok(Math.abs(p.getX(i) - 10) < 1.2); }
  line.dispose();
});
