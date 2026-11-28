// Géométries du désert : budgets de triangles, faces tournées vers l'extérieur, versions allégées. node --test src/features/desert*.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import * as T from '../terrain.js';
import { MESA, SPIRE, ARCH, WALLS, CAIRNS, footLevel } from './desert-sites.js';
import { archGeometry, mesaGeometry, wallsGeometry, wellGeometry, cairnsGeometry, palmGeometry, tuftGeometry, weedGeometry, chestGeometry } from './desert-geo.js';

const ground = T.height;
const tris = (g) => g.attributes.position.count / 3;
const finite = (g) => g.attributes.position.array.every(Number.isFinite) && g.attributes.normal.array.every(Number.isFinite);
// volume signé : positif si les faces regardent vers l'extérieur
function volume(g, c) {
  const p = g.attributes.position, a = new Vector3(), b = new Vector3(), d = new Vector3();
  let v = 0;
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i).sub(c); b.fromBufferAttribute(p, i + 1).sub(c); d.fromBufferAttribute(p, i + 2).sub(c);
    v += a.dot(b.cross(d)) / 6;
  }
  return v;
}

test('grands rochers : peu de triangles, texture dépliée, faces vers l’extérieur', () => {
  const mesa = mesaGeometry({ ...MESA, ground }, footLevel(ground, MESA)), spire = mesaGeometry({ ...SPIRE, ground }, footLevel(ground, SPIRE));
  const arch = archGeometry(ground(ARCH.x, ARCH.z));
  for (const [g, max] of [[mesa, 3000], [spire, 1500], [arch, 3000]]) {
    assert.ok(tris(g) <= max, `${tris(g)} triangles`);
    assert.ok(finite(g) && g.attributes.uv.array.every(Number.isFinite));
    g.computeBoundingBox();
    assert.ok(volume(g, g.boundingBox.getCenter(new Vector3())) > 0);
  }
  mesa.computeBoundingBox();
  assert.ok(mesa.boundingBox.max.y > 20, 'la mesa se voit de loin');
});

test('murs, puits, cairns, coffre', () => {
  const well = wellGeometry(ground), chest = chestGeometry();
  const all = [wallsGeometry(ground, WALLS), well.stone, well.wood, cairnsGeometry(ground, CAIRNS), chest.body, chest.lid, chest.gold];
  for (const g of all) assert.ok(finite(g) && tris(g) > 10 && tris(g) < 3200, `${tris(g)}`);
  assert.ok(volume(wallsGeometry(ground, [WALLS[0]]), new Vector3(98, ground(98, -85), -85)) > 0);
});

test('végétation : budgets, versions allégées, normales vers le ciel', () => {
  for (const [full, light, max] of [[palmGeometry(0), palmGeometry(0, true), 2600], [palmGeometry(1), palmGeometry(1, true), 2600], [tuftGeometry(), tuftGeometry(true), 110], [weedGeometry(), weedGeometry(true), 800]]) {
    assert.ok(finite(full) && finite(light));
    assert.ok(tris(full) <= max, `${tris(full)} triangles`);
    assert.ok(tris(light) < tris(full) * 0.65, `${tris(light)} contre ${tris(full)}`);
    const n = full.attributes.normal;
    for (let i = 0; i < n.count; i++) assert.ok(n.getY(i) > 0);
    assert.equal(full.attributes.sway.count, full.attributes.position.count);
  }
});
