// Démarrage de la boucle de jeu. node --test src/features/loop-start.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// main.js touche à la page dès l'import : on n'évalue ici que le démarrage et la visibilité, extraits du source.
const src = fs.readFileSync(new URL('../main.js', import.meta.url), 'utf8');
const cut = (from, to) => src.slice(src.indexOf(from), src.indexOf(to));
const body = cut('let ready = false;', '// ---------------------------------------------------------------- Perte du contexte');

test('fenêtre ou cadre de 0 x 0 : le rapport de la caméra reste un nombre positif', () => {
  for (const [w, h] of [[0, 0], [700, 0], [0, 400], [700, 400]]) {
    const camera = { aspect: 1, fov: 60, updateProjectionMatrix() {} }, uniforms = () => ({ uniforms: { uScale: { value: 0 } } });
    const renderer = { setPixelRatio() {}, setSize() {}, domElement: { height: h } };
    new Function('innerWidth', 'innerHeight', 'renderer', 'camera', 'pixelRatio', 'setupPost', 'dust', 'flies',
      `const tier = { dpr: 1 }, PIXELS = [1], tierIndex = 0, resScale = 1; ${cut('function resize() {', "addEventListener('resize'")} resize();`,
    )(w, h, renderer, camera, () => 1, () => {}, uniforms(), uniforms());
    assert.ok(camera.aspect > 0 && Number.isFinite(camera.aspect), `${w} x ${h} : ${camera.aspect}`);
  }
});

test('onglet caché puis montré pendant le chargement : la boucle attend la fin du chargement', () => {
  let asked = 0, visibility;
  const document = { hidden: false, addEventListener: (type, fn) => { visibility = fn; } };
  const game = new Function('document', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'audio', 'frame',
    `let running = false, lost = false, last = 0, raf = 0; ${body}; return { loaded() { ready = true; start(); }, get running() { return running; } };`,
  )(document, () => ++asked, () => {}, { now: () => 0 }, { suspend() {}, resume() {} }, () => {});
  const toggle = (hidden) => { document.hidden = hidden; visibility(); };
  toggle(true); toggle(false);
  assert.equal(asked, 0);
  assert.equal(game.running, false);
  game.loaded();
  assert.equal(asked, 1);
  toggle(true);
  assert.equal(game.running, false);
  toggle(false);
  assert.equal(asked, 2);
});
