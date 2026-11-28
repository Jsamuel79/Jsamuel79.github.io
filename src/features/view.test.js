// node --test src/features/view.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3, Euler } from 'three';
import { VIEWS, LABELS, BLEND, nextView, loadView, saveView, viewPose, makeViews } from './view.js';

const flat = () => 0;
const car = (over = {}) => ({ x: 10, y: 0, z: -4, speed: 0, model: { position: new Vector3(10, 0, -4), rotation: new Euler(0, 0, 0, 'YXZ') }, ...over });
const chase = (c) => ({ pos: new Vector3(c.x, 2.8, c.z - 7.4), look: new Vector3(c.x, 1.1, c.z + 2.5) });

test('les vues tournent en boucle et ont toutes un nom', () => {
  let v = 'chase';
  const seen = [v];
  for (let i = 1; i < VIEWS.length; i++) seen.push((v = nextView(v)));
  assert.deepEqual(seen, VIEWS);
  assert.equal(nextView(v), 'chase');
  for (const name of VIEWS) assert.ok(LABELS[name]);
});

test('mémoire : valeur inconnue ou stockage interdit = poursuite, sans erreur', () => {
  const data = new Map(), store = () => ({ getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) });
  assert.equal(loadView(store), 'chase');
  saveView('hood', store);
  assert.equal(loadView(store), 'hood');
  data.set('monde-vue', 'drone');
  assert.equal(loadView(store), 'chase');
  const blocked = () => { throw new Error('SecurityError'); };
  assert.equal(loadView(blocked), 'chase');
  assert.doesNotThrow(() => saveView('low', blocked));
});

test('poursuite intacte ; basse plus près et plus bas ; haute plus loin et plus haut ; capot sur la voiture', () => {
  const c = car(), base = chase(c);
  const pose = (view) => { const p = chase(c); viewPose(view, c, 0, flat, p.pos, p.look); return p; };
  assert.deepEqual(pose('chase'), base);
  const low = pose('low'), high = pose('high'), hood = pose('hood');
  const dist = (p) => Math.hypot(p.pos.x - c.x, p.pos.z - c.z);
  assert.ok(dist(low) < dist(base) && low.pos.y < base.pos.y && low.pos.y >= 0.75);
  assert.ok(dist(high) > dist(base) && high.pos.y > base.pos.y + 4);
  assert.ok(dist(hood) < 1 && hood.pos.y > 1.3 && hood.pos.y < 1.8);
  assert.ok(hood.look.z > c.z + 8);
});

test('changement de vue : aucun saut d’une image à l’autre, puis arrivée exacte ; en mouvement réduit, immédiat', () => {
  const c = car(), views = makeViews();
  const frame = (dt) => { const p = chase(c); views.place(dt, c, 0, flat, p.pos, p.look); return p.pos.clone(); };
  for (const expected of ['low', 'hood', 'high', 'chase']) {
    let last = frame(1 / 60);
    assert.equal(views.next(), expected);
    for (let i = 0; i < 60 * BLEND + 3; i++) {
      c.z += 40 / 60; c.model.position.z = c.z; // à 144 km/h
      const now = frame(1 / 60);
      assert.ok(Math.hypot(now.x - last.x, now.y - last.y, now.z - last.z - 40 / 60) < 0.9, `saut en vue ${expected}`);
      last = now;
    }
    const target = chase(c); viewPose(expected, c, 0, flat, target.pos, target.look);
    assert.ok(last.distanceTo(target.pos) < 1e-6);
  }
  const still = makeViews({ reduced: true }), p = chase(c);
  still.place(1 / 60, c, 0, flat, p.pos, p.look); still.next();
  const q = chase(c); still.place(1 / 60, c, 0, flat, q.pos, q.look);
  const low = chase(c); viewPose('low', c, 0, flat, low.pos, low.look);
  assert.ok(q.pos.distanceTo(low.pos) < 1e-6);
});

test('capot soulevé : la caméra et la visée montent', () => {
  const eye = (c) => { const p = chase(c); viewPose('hood', c, 0, flat, p.pos, p.look); return p; };
  const ok = eye(car()), up = eye(car({ hoodLift: 1 }));
  assert.ok(up.pos.y - ok.pos.y > 0.2 && up.pos.y - ok.pos.y < 0.6);
  assert.ok(up.look.y > ok.look.y);
});
