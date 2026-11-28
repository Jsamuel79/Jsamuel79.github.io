// node --test src/features/*.test.js
// Budget du décor refait : une seule primitive (un appel de dessin par sorte) et des triangles comptés.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { KINDS } from './desert-layout.js';

function header(name) {
  const data = fs.readFileSync(new URL(`../assets/models/${name}.glb`, import.meta.url));
  return { size: data.length, json: JSON.parse(data.subarray(20, 20 + data.readUInt32LE(12)).toString()) };
}

const BUDGET = { 'cactus-1': 1150, 'cactus-2': 1300, 'cactus-3': 1150, 'cactus-boule': 650, 'tronc-sec': 3100 };

for (const [name, max] of Object.entries(BUDGET)) {
  test(`${name} : une primitive, ${max} triangles au plus, fichier léger`, () => {
    const { size, json } = header(name);
    assert.equal(json.meshes.length, 1);
    assert.equal(json.meshes[0].primitives.length, 1);
    const tris = json.accessors[json.meshes[0].primitives[0].indices].count / 3;
    assert.ok(tris <= max, `${tris} triangles`);
    assert.ok(size <= 130 * 1024, `${size} octets`);
  });
}

test('les triangles de cactus à l’écran ne dépassent pas de beaucoup l’ancien total (67 700)', () => {
  const total = KINDS.filter((k) => k.file.startsWith('cactus')).reduce((s, k) => {
    const { json } = header(k.file);
    return s + (k.count * json.accessors[json.meshes[0].primitives[0].indices].count) / 3;
  }, 0);
  assert.ok(total <= 80000, `${total} triangles`);
});
