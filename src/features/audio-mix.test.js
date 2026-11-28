// Dosage du son (valeurs seulement ; les niveaux eux-mêmes se mesurent dans un navigateur).
// node --test src/features/audio-mix.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { engineMix, setupAudio, SOUNDS, AMBIENCES } from '../audio.js';

test('moteur : harmoniques et souffle remontés au ralenti seulement, volume croissant avec régime et charge', () => {
  const idle = engineMix(0.12, 0);
  assert.equal(idle.presence, 9);
  assert.ok(engineMix(0.4, 0).presence < idle.presence);
  assert.equal(engineMix(0.7, 0).presence, 0); // pas de bourdonnement aigu en roulant
  assert.equal(engineMix(1, 1).presence, 0);
  assert.ok(engineMix(0.12, 1).presence < idle.presence);
  assert.ok(engineMix(0.8, 0).gain > idle.gain && engineMix(0.8, 1).gain > engineMix(0.8, 0).gain);
  assert.ok(engineMix(1, 1).gain < 0.25);
});

test('table des sons : un rattrapage par fichier quand il y en a, ambiances en retrait', () => {
  for (const [name, s] of Object.entries(SOUNDS)) {
    if (!s.trim) continue;
    assert.equal(s.trim.length, s.files.length, name);
    assert.ok(s.trim.every((v) => v >= 0.5 && v <= 2), name); // au plus ± 6 dB
  }
  for (const [name, a] of Object.entries(AMBIENCES)) assert.ok(a.level > 0 && a.level <= 0.6, name);
});

test('page cachée puis revue : le volume est fondu avant la pause, et remonté à la reprise', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const targets = []; // valeurs visées par les paramètres sonores
  const node = () => new Proxy(function () {}, {
    get: (o, k) => (k in o ? o[k] : (o[k] = k === 'setTargetAtTime' ? (v) => targets.push(v) : node())),
    apply: () => node(),
  });
  let suspends = 0;
  class FakeContext {
    constructor() {
      this.state = 'running'; this.sampleRate = 8000; this.currentTime = 0; this.destination = node();
      for (const n of ['createGain', 'createDynamicsCompressor', 'createBiquadFilter', 'createWaveShaper', 'createOscillator', 'createBufferSource', 'createPeriodicWave']) this[n] = () => node();
    }
    createBuffer(channels, length, sampleRate) {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return { length, sampleRate, numberOfChannels: channels, duration: length / sampleRate, getChannelData: (i) => data[i] };
    }
    resume() { this.state = 'running'; return Promise.resolve(); }
    suspend() { suspends++; this.state = 'suspended'; return Promise.resolve(); }
  }
  const page = new EventTarget();
  const saved = { window: globalThis.window, document: globalThis.document, addEventListener: globalThis.addEventListener, fetch: globalThis.fetch };
  t.after(() => Object.assign(globalThis, saved));
  Object.assign(globalThis, {
    window: { AudioContext: FakeContext }, document: { getElementById: () => null },
    addEventListener: page.addEventListener.bind(page), fetch: () => Promise.reject(new Error('hors ligne')),
  });
  const audio = setupAudio();
  page.dispatchEvent(Object.assign(new Event('keydown'), { key: 'm' }));
  assert.equal(targets.at(-1), 1);

  audio.suspend();
  assert.equal(targets.at(-1), 0);
  assert.equal(suspends, 0); // pas de coupure avant la fin du fondu
  t.mock.timers.tick(150);
  assert.equal(suspends, 1);
  audio.resume();
  assert.equal(targets.at(-1), 1);

  audio.suspend();
  audio.resume(); // revenu avant la pause : elle est annulée
  t.mock.timers.tick(500);
  assert.equal(suspends, 1);
});
