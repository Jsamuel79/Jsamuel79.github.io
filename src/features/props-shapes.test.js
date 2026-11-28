import test from 'node:test';
import assert from 'node:assert/strict';
import { coneGeometry, baleGeometry, CONE, BALE } from './props-shapes.js';
import { TYPES } from './props.js';

const check = (g) => {
  for (const name of ['position', 'normal', 'uv']) for (const v of g.attributes[name].array) assert.ok(Number.isFinite(v), name);
  for (const v of g.attributes.uv.array) assert.ok(v >= -1e-6 && v <= 1 + 1e-6, `uv ${v}`);
};

test('cône : cotes réelles, posé au sol, parois lisses, budget de triangles', () => {
  const g = coneGeometry(), b = g.boundingBox;
  check(g);
  assert.ok(Math.abs(b.min.y) < 1e-6 && Math.abs(b.max.y - CONE.height) < 1e-6);
  assert.ok(Math.abs(b.max.x - b.min.x - CONE.base) < 0.01);
  assert.ok(g.attributes.position.count / 3 < 3000);
  assert.deepEqual(TYPES.cone.size, [CONE.base, CONE.height, CONE.base]);
});

test('botte de paille : tient dans ses cotes (brins compris), budget de triangles', () => {
  const g = baleGeometry(), b = g.boundingBox, [sx, sy, sz] = BALE.size;
  check(g);
  assert.ok(b.min.y > -0.05 && b.max.y < sy + 0.1);
  assert.ok(b.max.x - b.min.x < sx + 0.25 && b.max.x - b.min.x > sx - 0.05);
  assert.ok(b.max.z - b.min.z < sz + 0.2);
  assert.ok(g.attributes.position.count / 3 < 5000);
});
