// node --test src/features/adapt-logic.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeAdapt, pixelRatio } from './adapt-logic.js';

// Fait tourner le jeu : cost(tier, res, now) = durée d'une image en ms sur l'appareil simulé. Rend la liste des changements.
function run({ best = 1, skip = true, cost, js = 4, seconds = 60 }) {
  const adapt = makeAdapt({ best, skip });
  let tier = best, res = 1, now = 0;
  const changes = [];
  while (now < seconds) {
    const ms = cost(tier, res, now), dt = Math.min(0.05, ms / 1000);
    now += ms / 1000;
    const next = adapt(tier, res, ms, dt, now, js);
    if (next) { ({ tier, res } = next); changes.push({ at: now, tier, res }); }
  }
  return { tier, res, changes };
}

test('appareil à 40 ms : qualité basse en moins de 7 s, puis plancher et plus rien', () => {
  const r = run({ cost: () => 40, seconds: 120 });
  const low = r.changes.find((c) => c.tier === 2);
  assert.ok(low.at < 7, `basse à ${low.at.toFixed(1)} s`);
  assert.equal(r.tier, 2);
  assert.equal(r.res, 0.6);
  assert.ok(r.changes.at(-1).at < 25, `dernier changement à ${r.changes.at(-1).at.toFixed(1)} s`);
});

test('sans saut (ordinateur, qualité haute) : un palier à la fois, comme avant', () => {
  const r = run({ best: 0, skip: false, cost: () => 40, seconds: 12 });
  assert.deepEqual(r.changes.slice(0, 3).map((c) => [c.tier, +c.res.toFixed(1)]), [[0, 0.9], [0, 0.8], [0, 0.7]]);
});

test('lent mais pas très lent (25 ms) : la résolution baisse d’abord, pas de saut', () => {
  const r = run({ cost: () => 25, seconds: 7 });
  assert.deepEqual([r.changes[0].tier, +r.changes[0].res.toFixed(1)], [1, 0.9]);
});

test('appareil fluide en basse mais pas en moyenne : les essais de remontée s’espacent (pas de yoyo)', () => {
  const r = run({ cost: (tier) => (tier === 2 ? 16.7 : 33.4), seconds: 900 });
  const ups = r.changes.filter((c, i) => c.tier === 1 && r.changes[i - 1]?.tier === 2).map((c) => c.at);
  const gaps = ups.slice(1).map((t, i) => t - ups[i]);
  assert.ok(ups.length <= 11, `${ups.length} remontées en 15 min`);
  assert.ok(gaps.at(-1) > 100, `dernier écart ${gaps.at(-1)?.toFixed(0)} s`);
  const inMedium = r.changes.reduce((s, c, i) => s + (c.tier === 1 ? (r.changes[i + 1]?.at ?? 900) - c.at : 0), 0);
  assert.ok(inMedium < 900 * 0.12, `${inMedium.toFixed(0)} s passées en moyenne`);
});

test('appareil fluide : rien ne bouge', () => {
  assert.equal(run({ cost: () => 16.7, seconds: 120 }).changes.length, 0);
});

const state = (c) => [c.tier, +c.res.toFixed(1)];
const jitter = (now) => 33.3 + Math.sin(now * 97) * 0.8; // un plafond à 30 i/s, avec la gigue d'un vrai appareil

test('plafond à 30 i/s dès le départ : un essai au plancher, puis la qualité est rétablie et gardée', () => {
  const r = run({ cost: (_t, _r, now) => jitter(now), seconds: 600 });
  assert.deepEqual(r.changes.map(state), [[2, 0.6], [1, 1]]);
  assert.ok(r.changes[1].at - r.changes[0].at < 4, `${(r.changes[1].at - r.changes[0].at).toFixed(1)} s au plancher`);
});

test('plafond à 30 i/s puis retour à 60 : rien ne bouge, et un vrai ralentissement ensuite est traité', () => {
  const r = run({ cost: (tier, _r, now) => (now < 60 ? 33.3 : now < 120 ? 16.7 : 45), seconds: 160 });
  assert.deepEqual(r.changes.filter((c) => c.at < 120).map(state), [[2, 0.6], [1, 1]]);
  assert.deepEqual([r.tier, r.res], [2, 0.6]);
});

test('plafond qui arrive en cours de jeu : qualité gardée', () => {
  const r = run({ cost: (_t, _r, now) => (now < 60 ? 16.7 : 33.3), seconds: 300 });
  assert.deepEqual([r.tier, r.res], [1, 1]);
  assert.equal(r.changes.length, 2);
});

test('30 i/s dus au GPU (la baisse de qualité change la durée) : la descente reprend', () => {
  const r = run({ cost: (tier) => (tier === 2 ? 16.7 : 33.3), seconds: 12 });
  assert.deepEqual(r.changes.map(state), [[2, 0.6], [2, 1]]);
});

test('appareil vraiment lent, même à 33 ms réguliers : pas pris pour un plafond si le JS est chargé', () => {
  const r = run({ cost: () => 33.3, js: 22, seconds: 60 });
  assert.deepEqual([r.tier, r.res], [2, 0.6]);
});

test('appareil vraiment lent et irrégulier : plancher, comme avant', () => {
  let i = 0;
  const r = run({ cost: () => [33.3, 50, 33.3, 66.7][i++ % 4], seconds: 60 });
  assert.deepEqual([r.tier, r.res], [2, 0.6]);
});

test('lent en haut, 33 ms réguliers seulement au plancher : un rétablissement, pas de va-et-vient', () => {
  const r = run({ cost: (tier, res) => (tier === 2 && res <= 0.62 ? 33.3 : 50), seconds: 600 });
  assert.deepEqual([r.tier, r.res], [2, 0.6]);
  assert.ok(r.changes.length <= 12, `${r.changes.length} changements`);
  assert.ok(r.changes.at(-1).at < 60, `dernier changement à ${r.changes.at(-1).at.toFixed(0)} s`);
});

test('ordinateur (pas tactile) : la règle du plafond ne s’applique pas', () => {
  const r = run({ best: 0, skip: false, cost: () => 33.3, seconds: 8 });
  assert.deepEqual(state(r.changes[0]), [0, 0.9]);
});

test('plafond de pixels : sans effet sur un téléphone, borne une tablette', () => {
  assert.equal(pixelRatio(1.25, 390, 844, 900000), 1.25);
  const k = pixelRatio(1.25, 820, 1180, 900000);
  assert.ok(k < 1 && Math.abs(820 * 1180 * k * k - 900000) < 1);
  assert.equal(pixelRatio(1.75, 1920, 1080), 1.75);
});
