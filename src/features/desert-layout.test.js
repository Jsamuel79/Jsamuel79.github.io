// node --test src/features/*.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import * as terrain from '../terrain.js';
import { KINDS, layoutDesert } from './desert-layout.js';

const layout = layoutDesert(terrain);
const all = KINDS.flatMap((k) => layout[k.name].map((it) => ({ ...it, kind: k })));

test('chaque sorte est posée, sur le sable', () => {
  const bio = {};
  for (const k of KINDS) assert.ok(layout[k.name].length >= k.count * 0.6, `${k.name} : ${layout[k.name].length}/${k.count}`);
  for (const it of all) assert.ok(terrain.biome(it.x, it.z, bio).desert >= 0.55, `${it.kind.name} hors du désert`);
});

test('placement identique d’un lancement à l’autre', () => {
  assert.deepEqual(layoutDesert(terrain), layout);
});

test('seuls les gros ont des collisions, et rien ne se chevauche', () => {
  for (const it of all) assert.equal(it.hits.length > 0, it.kind.hit > 0);
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) assert.ok(Math.hypot(all[i].x - all[j].x, all[i].z - all[j].z) > 0.7);
});

test('les emplacements déjà occupés sont évités', () => {
  const half = layoutDesert(terrain, (x) => x < terrain.DESERT.x);
  for (const k of KINDS) for (const it of half[k.name]) assert.ok(it.x >= terrain.DESERT.x);
});
