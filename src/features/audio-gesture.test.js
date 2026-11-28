// Son : le contexte suspendu par le téléphone repart au geste suivant. node --test src/features/audio-gesture.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { setupAudio } from '../audio.js';

// Faux AudioContext : tout nœud et tout paramètre acceptent n'importe quel appel.
const node = () => new Proxy(function () {}, { get: (t, k) => (k in t ? t[k] : (t[k] = node())), apply: () => node() });
let resumes = 0, context;
class FakeContext {
  constructor() {
    context = this; this.state = 'running'; this.sampleRate = 8000; this.currentTime = 0; this.destination = node();
    for (const n of ['createGain', 'createDynamicsCompressor', 'createBiquadFilter', 'createWaveShaper', 'createOscillator', 'createBufferSource', 'createPeriodicWave']) this[n] = () => node();
  }
  createBuffer(channels, length, sampleRate) {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return { length, sampleRate, numberOfChannels: channels, duration: length / sampleRate, getChannelData: (i) => data[i] };
  }
  resume() { resumes++; this.state = 'running'; return Promise.resolve(); }
  suspend() { this.state = 'suspended'; return Promise.resolve(); }
}

test('son activé puis contexte suspendu : relancé au relâché du doigt (iOS), à l’appui et au clavier', (t) => {
  const page = new EventTarget();
  const saved = { window: globalThis.window, document: globalThis.document, addEventListener: globalThis.addEventListener, fetch: globalThis.fetch };
  t.after(() => Object.assign(globalThis, saved));
  Object.assign(globalThis, {
    window: { AudioContext: FakeContext }, document: { getElementById: () => null },
    addEventListener: page.addEventListener.bind(page), fetch: () => Promise.reject(new Error('hors ligne')),
  });
  setupAudio();
  const fire = (type, key) => page.dispatchEvent(Object.assign(new Event(type), { key }));
  fire('keydown', 'm'); // active le son
  for (const [type, key] of [['pointerup'], ['pointerdown'], ['keydown', 'w']]) {
    context.state = 'interrupted';
    const before = resumes;
    fire(type, key);
    assert.equal(resumes, before + 1, type);
  }
});

test('son : ouvert au premier geste, coupé par M, le choix tient pour la visite', (t) => {
  const saved = { window: globalThis.window, document: globalThis.document, addEventListener: globalThis.addEventListener, fetch: globalThis.fetch, sessionStorage: globalThis.sessionStorage };
  t.after(() => Object.defineProperty(globalThis, 'sessionStorage', { value: saved.sessionStorage, configurable: true, writable: true }));
  t.after(() => { const { sessionStorage, ...rest } = saved; Object.assign(globalThis, rest); });
  const memory = new Map();
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, writable: true, value: { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v) } });
  const load = () => {
    const page = new EventTarget(), attributes = {};
    const button = { setAttribute: (k, v) => { attributes[k] = v; }, addEventListener() {} };
    Object.assign(globalThis, {
      window: { AudioContext: FakeContext }, document: { getElementById: () => button },
      addEventListener: page.addEventListener.bind(page), fetch: () => Promise.reject(new Error('hors ligne')),
    });
    setupAudio();
    return { pressed: () => attributes['aria-pressed'], fire: (type, key) => page.dispatchEvent(Object.assign(new Event(type), { key })) };
  };

  let visit = load();
  visit.fire('keydown', 'Escape');
  assert.equal(visit.pressed(), 'false', 'Échap n’ouvre pas le son');
  visit.fire('pointerup');
  assert.equal(visit.pressed(), 'true', 'premier geste');
  visit.fire('pointerup');
  assert.equal(visit.pressed(), 'true', 'les gestes suivants ne le coupent pas');
  visit.fire('keydown', 'm');
  assert.equal(visit.pressed(), 'false');
  visit.fire('pointerup');
  assert.equal(visit.pressed(), 'false', 'coupé par le joueur');

  visit = load(); // page rechargée pendant la même visite
  visit.fire('pointerup');
  visit.fire('keydown', 'w');
  assert.equal(visit.pressed(), 'false');
});
