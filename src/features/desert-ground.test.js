// node --test src/features/*.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { PlaneGeometry, Mesh } from 'three';
import { makeGroundY } from './desert.js';

const f = (x, z) => Math.sin(x * 0.9) + x * z * 0.05;

test('la hauteur lue suit le maillage dessiné, triangle par triangle', () => {
  const geo = new PlaneGeometry(20, 20, 10, 10).rotateX(-Math.PI / 2), pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, f(pos.getX(i), pos.getZ(i)));
  const y = makeGroundY(new Mesh(geo), f, 10), index = geo.index;
  for (let t = 0; t < index.count; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => index.getX(t + k));
    const mid = (get) => (get(a) + get(b) + get(c)) / 3;
    assert.ok(Math.abs(y(mid((i) => pos.getX(i)), mid((i) => pos.getZ(i))) - mid((i) => pos.getY(i))) < 1e-4);
  }
});

test('sans maillage en grille, on retombe sur la fonction de relief', () => {
  assert.equal(makeGroundY(undefined, () => 2, 10)(0, 0), 2.03);
});
