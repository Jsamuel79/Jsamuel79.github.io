// Sable : texture calculée et teinte des dunes. node --test src/features/desert*.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { PlaneGeometry, BufferAttribute } from 'three';
import * as T from '../terrain.js';
import { sandData, duneTint, dampness, paintDunes, makeSandTexture } from './desert-sand.js';
import { POND } from './desert-sites.js';

const N = 128, data = sandData(N);
const channel = (c, i, j) => data[(((j + N) % N) * N + ((i + N) % N)) * 4 + c];

test('rides, grain et taches restent centrés : de loin la teinte ne change pas', () => {
  for (const c of [0, 1, 2]) {
    let sum = 0;
    for (let i = 0; i < N * N; i++) sum += data[i * 4 + c];
    assert.ok(Math.abs(sum / (N * N) - 128) < 14, `canal ${c} : ${sum / (N * N)}`);
  }
});

test('la texture se raccorde à elle-même', () => {
  for (const c of [0, 2]) {
    let inside = 0, seam = 0;
    for (let k = 0; k < N; k++) {
      inside += Math.abs(channel(c, 61, k) - channel(c, 60, k)) + Math.abs(channel(c, k, 61) - channel(c, k, 60));
      seam += Math.abs(channel(c, 0, k) - channel(c, N - 1, k)) + Math.abs(channel(c, k, 0) - channel(c, k, N - 1));
    }
    assert.ok(seam < inside * 2.5 + N * 4, `canal ${c} : couture ${seam}, intérieur ${inside}`);
  }
  const t = makeSandTexture(4, 64);
  assert.equal(t.image.width, 64);
  assert.ok(t.generateMipmaps);
});

test('crêtes éclaircies, faces sous le vent assombries', () => {
  const flat = duneTint(() => 3, 0, 0);
  assert.deepEqual(flat, [1, 1, 1]);
  const crest = duneTint((x) => -Math.abs(x) * 0.2, 0, 0, [0, 0, 0]);
  assert.ok(crest[0] > 1.1);
  const lee = duneTint((x) => -x * 0.7, 0, 0, [0, 0, 0]);   // le sol descend vers l'est, sous le vent
  const windward = duneTint((x) => x * 0.7, 0, 0, [0, 0, 0]);
  assert.ok(lee[0] < 0.95 && lee[2] < lee[0] && windward[0] === 1);
});

test('humide près de l’oasis seulement', () => {
  assert.ok(dampness(POND.x, POND.z, POND.level - 0.2) > 0.9);
  assert.equal(dampness(POND.x + 40, POND.z, 0), 0);
});

test('la peinture des dunes ne touche que le désert, une seule fois', () => {
  const geo = new PlaneGeometry(460, 460, 120, 120).rotateX(-Math.PI / 2);
  geo.setAttribute('color', new BufferAttribute(new Float32Array(geo.attributes.position.count * 3).fill(1), 3));
  const touched = paintDunes(geo, T);
  assert.ok(touched > 100);
  const pos = geo.attributes.position, color = geo.attributes.color;
  for (let i = 0; i < pos.count; i++) {
    if (Math.hypot(pos.getX(i) - T.DESERT.x, pos.getZ(i) - T.DESERT.z) > T.DESERT.r + 12) assert.equal(color.getX(i), 1);
    assert.ok(color.getX(i) > 0.25 && color.getX(i) < 1.3);
  }
  assert.equal(paintDunes(geo, T), 0);
});
