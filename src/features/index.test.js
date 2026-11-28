import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// index.js importe tous les modules (navigateur) : on n'évalue ici que la boucle, extraite du source.
const src = fs.readFileSync(new URL('./index.js', import.meta.url), 'utf8');
const body = src.slice(src.indexOf('export function updateFeatures'), src.indexOf('export function disposeFeatures')).replace('export ', '');

test('un module qui lève une exception n\'arrête pas les autres et finit écarté', () => {
  let ok = 0, logged = 0;
  const active = [{ name: 'casse', update() { throw new Error('x'); } }, { name: 'bon', update() { ok++; } }];
  const run = new Function('active', 'console', `${body}; return updateFeatures;`)(active, { error: () => logged++ });
  for (let i = 0; i < 40; i++) run(0.016, {});
  assert.equal(ok, 40);
  assert.equal(logged, 1);
  assert.deepEqual(active.map((m) => m.name), ['bon']);
});
