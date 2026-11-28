import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { solveElbow, makeRower, ARM, SEAT } from './lake-rower.js';

const v = (x, y, z) => new THREE.Vector3(x, y, z);

test('le coude garde les longueurs du bras et se plie du côté demandé', () => {
  const s = v(0.17, 0.4, 0), h = v(0.1, 0.2, 0.3), e = solveElbow(s, h, ARM.upper, ARM.fore, v(1, -1, 0));
  assert.ok(Math.abs(e.distanceTo(s) - ARM.upper) < 1e-6);
  assert.ok(Math.abs(e.distanceTo(h) - ARM.fore) < 1e-6);
  assert.ok(e.x > (s.x + h.x) / 2);
});

test('main hors de portée : le coude reste sur la droite, sans valeur invalide', () => {
  const e = solveElbow(v(0, 0, 0), v(0, 0, 3), ARM.upper, ARM.fore, v(1, 0, 0));
  assert.ok(Number.isFinite(e.x + e.y + e.z));
  assert.ok(Math.abs(e.length() - ARM.upper) < 1e-6);
});

test('le rameur se penche vers des mains lointaines et se tourne sur son banc', () => {
  const rower = makeRower(), hand = (x, z) => v(x, 0.7, z);
  rower.pose(1 / 60, hand(0.15, -0.14), hand(-0.15, -0.14), Math.PI, true); // prise d'eau : bras tendus vers la poupe
  const far = rower.state.lean;
  rower.pose(1 / 60, hand(-0.15, 0.24), hand(0.15, 0.24), Math.PI, true); // fin de passe : mains à la poitrine
  assert.ok(far > rower.state.lean + 0.2);
  // assis face à la poupe, sa gauche (+x local) est du côté -x de la barque
  assert.ok(rower.hands[0].x > 0 && rower.hands[1].x < 0);
  for (let i = 0; i < 120; i++) rower.pose(1 / 60, hand(0.1, SEAT.z + 0.3), hand(-0.1, SEAT.z + 0.3), 0);
  assert.ok(Math.abs(rower.group.rotation.y) < 0.05);
  rower.dispose();
});
