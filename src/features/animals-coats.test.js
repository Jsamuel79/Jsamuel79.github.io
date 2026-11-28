import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { COATS, coatIndex, sizeFor, useFar, LOD_FAR, LOD_MARGIN } from './animals-coats.js';

const assets = new URL('../assets/', import.meta.url);
// partie JSON d'un GLB
function header(name) {
  const data = fs.readFileSync(new URL(`models/${name}.glb`, assets));
  return { size: data.length, json: JSON.parse(data.subarray(20, 20 + data.readUInt32LE(12)).toString()) };
}

test('chaque rang reçoit une robe qui existe, et toutes les robes servent', () => {
  for (const kind of Object.keys(COATS)) {
    const used = new Set();
    for (let n = 0; n < 12; n++) { const i = coatIndex(kind, n); assert.ok(COATS[kind][i], `${kind} ${n}`); used.add(i); }
    assert.equal(used.size, COATS[kind].length, kind);
  }
});

test('les textures de remplacement sont présentes', () => {
  for (const coat of Object.values(COATS).flat()) if (coat.map) assert.ok(fs.existsSync(new URL(coat.map, assets)), coat.map);
});

test('les tailles restent proches de 1', () => {
  for (let n = 0; n < 30; n++) assert.ok(sizeFor(n) >= 0.94 && sizeFor(n) <= 1.06);
});

test('niveau de détail : pas de clignotement autour du seuil', () => {
  assert.equal(useFar(5, true), false);
  assert.equal(useFar(120, false), true);
  assert.equal(useFar(LOD_FAR + LOD_MARGIN - 0.1, false), false);
  assert.equal(useFar(LOD_FAR - LOD_MARGIN + 0.1, true), true);
});

test('vache et cheval : poids, deux niveaux de détail, animations et os attendus par le code', () => {
  for (const name of ['vache', 'cheval']) {
    const { size, json } = header(name);
    assert.ok(size <= 600 * 1024, `${name} : ${size} octets`);
    assert.ok(json.extensionsRequired.includes('EXT_meshopt_compression'));
    const nodes = json.nodes.map((n) => n.name);
    for (const wanted of ['robe', 'robe_loin', 'Neck', 'Head']) assert.ok(nodes.includes(wanted), `${name} : nœud ${wanted}`);
    for (const anim of ['Idle', 'Walk', 'Run']) assert.ok(json.animations.some((a) => a.name === anim), `${name} : ${anim}`);
    const tris = (node) => json.meshes[json.nodes.find((n) => n.name === node).mesh].primitives.reduce((s, p) => s + json.accessors[p.indices].count / 3, 0);
    assert.ok(tris('robe') <= 10000 && tris('robe_loin') <= 2600, `${name} : ${tris('robe')} / ${tris('robe_loin')} triangles`);
  }
});
