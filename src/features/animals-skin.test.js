// node --test src/features/*.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { skinWeights, skinVolumes } from './animals-skin.js';
import { SMALL_SPECIES } from './animals-models.js';
import { useFar } from './animals-coats.js';

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

async function load(def) {
  const doc = await io.read(new URL(`../assets/models/${def.file}.glb`, import.meta.url).pathname);
  const meshes = {};
  for (const node of doc.getRoot().listNodes()) {
    const prims = node.getMesh()?.listPrimitives();
    if (prims) meshes[node.getName()] = prims;
  }
  return meshes;
}

for (const [kind, def] of Object.entries(SMALL_SPECIES)) {
  test(`${kind} : deux niveaux de détail d'une seule primitive, dans le budget`, async () => {
    const meshes = await load(def);
    for (const [name, max] of [['robe', 4000], ['robe_loin', 1300]]) {
      assert.equal(meshes[name]?.length, 1, name);
      assert.ok(meshes[name][0].getIndices().getCount() / 3 <= max, `${name} : ${meshes[name][0].getIndices().getCount() / 3} triangles`);
    }
  });

  test(`${kind} : chaque sommet suit des os cohérents avec sa place`, async () => {
    const meshes = await load(def), names = def.bones.map((b) => b[0]);
    for (const level of ['robe', 'robe_loin']) {
      const prim = meshes[level][0], P = prim.getAttribute('POSITION').getArray();
      const { indices, weights } = skinWeights(P, prim.getIndices().getArray(), def.bones, def.skin);
      const top = Math.max(...P.filter((_, i) => i % 3 === 1)), seen = new Map();
      let feet = 0, wrong = 0;
      for (let i = 0; i < P.length / 3; i++) {
        const [x, y, z] = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], w = weights.slice(i * 4, i * 4 + 4);
        assert.ok(Math.abs(w[0] + w[1] + w[2] + w[3] - 1) < 1e-5);
        const main = names[indices[i * 4]];
        if (y > top - 0.03) assert.equal(main, 'head', `${level} : le haut de la tête suit « ${main} »`);
        if (y < 0.012) { feet++; if (!new RegExp(`^[fb]${x > 0 ? 'L' : 'R'}2?$`).test(main)) wrong++; }
        // les coutures de texture ne doivent pas s'ouvrir
        const key = `${x.toFixed(4)},${y.toFixed(4)},${z.toFixed(4)}`, value = `${indices.slice(i * 4, i * 4 + 4)}|${w}`;
        if (seen.has(key)) assert.equal(value, seen.get(key)); else seen.set(key, value);
      }
      assert.ok(feet > 0 && wrong <= feet * 0.05, `${level} : ${wrong}/${feet} sommets de pied mal attachés`);
    }
  });
}

test('un os de patte ne prend rien de l’autre côté', () => {
  const def = SMALL_SPECIES.deer, names = def.bones.map((b) => b[0]);
  const { indices, weights } = skinWeights(new Float32Array([0.11, 0.2, 0.4]), [], def.bones, def.skin);
  for (let j = 0; j < 4; j++) if (weights[j] > 0) assert.ok(!/R2?$/.test(names[indices[j]]), names[indices[j]]);
  assert.equal(skinVolumes(def.bones, def.skin).filter(([n]) => n === 'head').length, 2);
});

test('seuil de détail propre à l’espèce', () => {
  assert.equal(useFar(16, false, SMALL_SPECIES.rabbit.far), false);
  assert.equal(useFar(17, false, SMALL_SPECIES.rabbit.far), true);
  assert.equal(useFar(17, false, SMALL_SPECIES.deer.far), false);
});
