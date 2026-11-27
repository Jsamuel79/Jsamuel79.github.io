// Son entièrement synthétisé en WebAudio (aucun fichier) : moteur quatre cylindres, roulement sur herbe et terre,
// vent, glisse, chocs, grillons la nuit. Coupé par défaut ; l'AudioContext n'est créé qu'au premier geste qui l'active.
// Tous les nœuds continus sont créés une fois ; seuls les chocs créent des nœuds, qui s'arrêtent d'eux-mêmes.

const IDLE_RPM = 850, MAX_RPM = 6400;
const SHIFT_TIME = 0.16; // creux de charge pendant un passage de rapport (s)
const IMPACT_GAP = 0.1; // délai minimal entre deux chocs (s)

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const num = (x) => (Number.isFinite(x) ? x : 0);
const unit = (x) => clamp(num(x), 0, 1);

// ---------------------------------------------------------------- Matière sonore (calculée une fois)
function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Boucle sans couture : la fin du signal est fondue dans son début (puissance constante).
function makeLoop(ctx, seconds, generate) {
  const sr = ctx.sampleRate, n = Math.floor(seconds * sr), f = Math.floor(0.08 * sr);
  const raw = new Float32Array(n + f);
  generate(raw, sr);
  const buf = ctx.createBuffer(1, n, sr), out = buf.getChannelData(0);
  out.set(raw.subarray(0, n));
  for (let i = 0; i < f; i++) {
    const w = (i / f) * (Math.PI / 2);
    out[i] = raw[i] * Math.sin(w) + raw[n + i] * Math.cos(w);
  }
  return buf;
}

const white = (rnd) => (d) => { for (let i = 0; i < d.length; i++) d[i] = rnd() * 2 - 1; };

// Bruit rose (filtre de Paul Kellet, version courte).
const pink = (rnd) => (d) => {
  let a = 0, b = 0, c = 0;
  for (let i = 0; i < d.length; i++) {
    const w = rnd() * 2 - 1;
    a = 0.99765 * a + w * 0.099046; b = 0.963 * b + w * 0.2965164; c = 0.57 * c + w * 1.0526913;
    d[i] = (a + b + c + w * 0.1848) * 0.2;
  }
};

// Cailloux et brindilles sous les pneus : grains brefs, d'intensités très inégales.
const gravel = (rnd) => (d, sr) => {
  const grains = Math.floor((d.length / sr) * 140);
  for (let g = 0; g < grains; g++) {
    const at = Math.floor(rnd() * d.length), len = Math.floor(sr * (0.001 + rnd() * 0.006)), amp = 0.08 + rnd() ** 3 * 0.9;
    for (let i = 0; i < len && at + i < d.length; i++) d[at + i] += (rnd() * 2 - 1) * amp * (1 - i / len) ** 2;
  }
  for (let i = 0; i < d.length; i++) d[i] = clamp(d[i], -1, 1);
};

// Valeurs aléatoires lentes (-1..1), pour les irrégularités du moteur et les rafales.
const wander = (rnd, rate) => (d, sr) => {
  const step = sr / rate;
  let a = rnd() * 2 - 1, b = rnd() * 2 - 1, k = 0;
  for (let i = 0; i < d.length; i++) {
    if (i - k * step >= step) { k++; a = b; b = rnd() * 2 - 1; }
    const t = (i - k * step) / step;
    d[i] = a + (b - a) * t * t * (3 - 2 * t);
  }
};

// Trois grillons ; chaque période divise la durée de la boucle, qui se raccorde donc exactement.
function makeCrickets(ctx, rnd) {
  const sr = ctx.sampleRate, seconds = 8, n = seconds * sr;
  const buf = ctx.createBuffer(2, n, sr), left = buf.getChannelData(0), right = buf.getChannelData(1);
  const voices = [
    { freq: 4350, chirps: 13, pulses: 3, level: 0.6, pan: 0.2 },
    { freq: 4780, chirps: 11, pulses: 4, level: 0.36, pan: 0.8 },
    { freq: 3980, chirps: 7, pulses: 3, level: 0.24, pan: 0.55 },
  ];
  const len = Math.floor(0.016 * sr), gap = Math.floor(0.031 * sr);
  for (const v of voices) {
    const offset = rnd() * (seconds / v.chirps);
    for (let c = 0; c < v.chirps; c++) {
      const start = Math.floor((offset + (c * seconds) / v.chirps + rnd() * 0.04) * sr);
      const amp = v.level * (0.75 + rnd() * 0.25);
      for (let p = 0; p < v.pulses; p++) {
        for (let i = 0; i < len; i++) {
          const env = Math.sin((Math.PI * i) / len) ** 2;
          const s = Math.sin((2 * Math.PI * v.freq * i) / sr) * env * amp;
          const j = (start + p * gap + i) % n;
          left[j] += s * (1 - v.pan); right[j] += s * v.pan;
        }
      }
    }
  }
  return buf;
}

// Spectre du moteur. La fondamentale est le cycle complet (deux tours) : sur un quatre cylindres, les harmoniques
// multiples de 4 sont l'allumage ; les autres, plus faibles, viennent des écarts entre cylindres (le « grain »).
function engineWave(ctx, rnd, { tilt, half, rough }) {
  const N = 96, re = new Float32Array(N), im = new Float32Array(N);
  for (let k = 1; k < N; k++) {
    const order = k / 4;
    const weight = k % 4 === 0 ? 1 : k % 2 === 0 ? half : rough;
    const amp = (weight * (0.7 + rnd() * 0.6)) / Math.max(1, order) ** tilt * Math.min(1, 0.3 + order);
    const phase = rnd() * Math.PI * 2;
    re[k] = amp * Math.cos(phase); im[k] = amp * Math.sin(phase);
  }
  return ctx.createPeriodicWave(re, im);
}

function softClip() {
  const n = 1024, curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(1.8 * (x + 0.08 * x * x)) / Math.tanh(1.8 * 1.08); // légère dissymétrie : harmoniques paires
  }
  return curve;
}

// ---------------------------------------------------------------- Paysage sonore
// Construit le graphe sur un contexte donné (AudioContext, ou OfflineAudioContext pour les essais).
export function createSoundscape(ctx) {
  const rnd = random(20261127);

  const gain = (value, to) => { const g = ctx.createGain(); g.gain.value = value; if (to) g.connect(to); return g; };
  const filter = (type, frequency, Q, to, db = 0) => {
    const f = ctx.createBiquadFilter();
    f.type = type; f.frequency.value = frequency; f.Q.value = Q; f.gain.value = db;
    if (to) f.connect(to);
    return f;
  };
  const loop = (buffer, ...to) => {
    const s = ctx.createBufferSource();
    s.buffer = buffer; s.loop = true;
    to.forEach((t) => s.connect(t));
    s.start(0, rnd() * buffer.duration);
    return s;
  };

  // sortie : volume général -> compresseur -> marge de sécurité
  const out = gain(0.8, ctx.destination);
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -16; comp.knee.value = 10; comp.ratio.value = 6; comp.attack.value = 0.003; comp.release.value = 0.22;
  comp.connect(out);
  const master = gain(0, comp);

  const noise = makeLoop(ctx, 3.1, white(rnd)), soft = makeLoop(ctx, 4.3, pink(rnd)), grit = makeLoop(ctx, 3.7, gravel(rnd));
  const jitter = makeLoop(ctx, 5.9, wander(rnd, 22)), gust = makeLoop(ctx, 11.3, wander(rnd, 1.6));

  // --- moteur : deux timbres (en charge, lâché) à la même fréquence, saturation douce, résonances d'échappement
  const engine = gain(0, master);
  const lowpass = filter('lowpass', 800, 0.6, engine);
  const body2 = filter('peaking', 380, 1.1, lowpass, 3);
  const body1 = filter('peaking', 115, 1.3, body2, 5);
  const rumbleCut = filter('highpass', 32, 0.7, body1);
  const shaperOut = gain(0.75, rumbleCut);
  const shaper = ctx.createWaveShaper();
  shaper.curve = softClip(); shaper.oversample = '2x'; shaper.connect(shaperOut);
  const drive = gain(0.8, shaper);
  const wobble = gain(1, drive); // irrégularité d'amplitude d'un cycle à l'autre
  const wobbleDepth = gain(0.12, wobble.gain);

  const cycle = IDLE_RPM / 120;
  const detune = gain(30); // irrégularité de fréquence, en cents
  const oscillator = (wave, frequency, to) => {
    const o = ctx.createOscillator();
    o.setPeriodicWave(wave); o.frequency.value = frequency;
    detune.connect(o.detune); o.connect(to); o.start();
    return o;
  };
  const loadMix = gain(0, wobble), coastMix = gain(1, wobble);
  const loadOsc = oscillator(engineWave(ctx, rnd, { tilt: 0.95, half: 0.3, rough: 0.14 }), cycle, loadMix);
  const coastOsc = oscillator(engineWave(ctx, rnd, { tilt: 1.15, half: 0.45, rough: 0.28 }), cycle, coastMix);
  loop(jitter, detune, wobbleDepth);

  // souffle d'admission et d'échappement, haché à la fréquence d'allumage
  const breath = gain(0, engine);
  const chuff = gain(0.4, breath);
  const breathBand = filter('bandpass', 500, 0.8, chuff);
  loop(noise, breathBand);
  const chuffDepth = gain(0.6, chuff.gain);
  const pulse = ctx.createPeriodicWave(new Float32Array([0, 1, 0.6, 0.35, 0.2, 0.1]), new Float32Array(6));
  const firing = oscillator(pulse, cycle * 4, chuffDepth);

  // --- roulement sur herbe et terre : grondement sourd + grains
  const roll = gain(0, master);
  const rollTone = filter('lowpass', 400, 0.5, roll);
  const rollSource = loop(soft, filter('highpass', 70, 0.7, rollTone));
  const pebbles = gain(0, master);
  const pebbleSource = loop(grit, filter('highpass', 600, 0.5, filter('lowpass', 4200, 0.5, pebbles)));

  // --- vent, avec de lentes rafales
  const wind = gain(0, master);
  const gusts = gain(1, wind);
  loop(gust, gain(0.3, gusts.gain));
  const windBand = filter('bandpass', 350, 0.6, gusts);
  loop(soft, windBand);

  // --- glisse : raclement large et un peu de crissement
  const skid = gain(0, master);
  const scrapeBand = filter('bandpass', 1150, 1.3, skid);
  const squealLevel = gain(1.5, skid);
  const squealBand = filter('bandpass', 780, 11, squealLevel);
  loop(noise, scrapeBand, squealBand);
  loop(jitter, gain(90, squealBand.detune));

  // --- grillons
  const night = gain(0, master);
  loop(makeCrickets(ctx, rnd), night);

  // Ne reprogramme un paramètre que s'il a vraiment changé : pas d'accumulation d'automations à chaque image.
  const targets = new Map();
  const to = (param, value, tc) => {
    const previous = targets.get(param);
    if (previous !== undefined && Math.abs(previous - value) <= Math.abs(value) * 0.004 + 1e-5) return;
    targets.set(param, value);
    param.setTargetAtTime(value, ctx.currentTime, tc);
  };

  function thump(strength) {
    const t = ctx.currentTime, end = t + 0.2 + 0.25 * strength;
    const hit = (source, nodes, peak, stopAt) => {
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(peak, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.001, stopAt);
      const chain = [source, ...nodes, g];
      chain.forEach((node, i) => node.connect(chain[i + 1] ?? master));
      source.onended = () => chain.forEach((node) => node.disconnect());
      source.stop(stopAt + 0.02);
    };
    const burst = ctx.createBufferSource();
    burst.buffer = noise;
    const dull = filter('lowpass', 300 + 1600 * strength, 0.8);
    burst.start(t, rnd() * (noise.duration - 0.6));
    hit(burst, [dull], 0.12 + 0.4 * strength, end);
    const low = ctx.createOscillator();
    low.frequency.setValueAtTime(105, t);
    low.frequency.exponentialRampToValueAtTime(40, t + 0.16);
    low.start(t);
    hit(low, [], 0.1 + 0.35 * strength, end);
  }

  let lastGear = null, shift = 0, load = 0, lastImpact = -1;

  function update(state, dt) {
    const step = clamp(num(dt), 0, 0.1);
    const rpm = unit(state.rpm), throttle = unit(state.throttle), slip = unit(state.slip), dark = unit(state.night);
    const speed = Math.min(Math.abs(num(state.speed)), 70);
    const grounded = state.grounded ? 1 : 0;

    if (lastGear !== null && state.gear !== lastGear && state.gear > 0 && lastGear > 0) shift = SHIFT_TIME;
    lastGear = state.gear;
    const shifting = shift > 0;
    shift = Math.max(0, shift - step);
    // la charge suit l'accélérateur avec un léger retard, et tombe pendant le passage de rapport
    load += ((shifting ? 0 : throttle) - load) * (1 - Math.exp(-step / 0.07));

    const f = (IDLE_RPM + (MAX_RPM - IDLE_RPM) * rpm) / 120;
    to(loadOsc.frequency, f, 0.045); to(coastOsc.frequency, f, 0.045); to(firing.frequency, f * 4, 0.045);
    to(loadMix.gain, load, 0.04); to(coastMix.gain, 1 - 0.75 * load, 0.04);
    to(drive.gain, 0.65 + 0.8 * load, 0.05);
    to(detune.gain, 14 + 34 * (1 - rpm) * (1 - 0.5 * load), 0.15);
    to(wobbleDepth.gain, 0.05 + 0.13 * (1 - load) * (1 - 0.6 * rpm), 0.15);
    to(lowpass.frequency, 700 + 1500 * rpm + 1900 * load * (0.4 + 0.6 * rpm), 0.06);
    to(breathBand.frequency, 320 + 1100 * rpm, 0.06);
    to(breath.gain, 0.12 + 0.5 * load * (0.35 + rpm) + 0.1 * rpm, 0.05);
    to(engine.gain, (0.13 + 0.09 * rpm + 0.11 * load) * (shifting ? 0.65 : 1), 0.035);

    const move = Math.min(1, speed / 28), contact = grounded ? 0.04 : 0.025;
    to(roll.gain, grounded * 0.34 * move ** 0.8, contact);
    to(rollTone.frequency, 260 + 22 * speed, 0.1);
    to(rollSource.playbackRate, 0.8 + 0.5 * move, 0.1);
    to(pebbles.gain, grounded * (0.11 * move + 0.16 * slip * Math.min(1, speed / 8)), contact);
    to(pebbleSource.playbackRate, 0.45 + Math.min(1.3, speed / 22), 0.08);

    const air = Math.min(1, speed / 45);
    to(wind.gain, 0.012 + 0.42 * air * air, 0.2);
    to(windBand.frequency, 260 + 17 * speed, 0.2);

    const sliding = grounded * slip ** 1.3 * Math.min(1, speed / 6 + 0.4 * throttle);
    to(skid.gain, 0.27 * sliding, 0.05);
    to(scrapeBand.frequency, 850 + 14 * speed + 250 * slip, 0.08);
    to(squealBand.frequency, 640 + 7 * speed, 0.1);

    to(night.gain, 0.075 * dark * dark * (1 - 0.65 * move), 0.8);

    const impact = unit(state.impact);
    if (impact > 0.03 && ctx.currentTime - lastImpact >= IMPACT_GAP) { lastImpact = ctx.currentTime; thump(impact); }
  }

  return { master, update };
}

// ---------------------------------------------------------------- Branchement à la page
const SILENT = { update() {}, suspend() {}, resume() {} };

export function setupAudio() {
  const button = document.getElementById('sound');
  const Context = window.AudioContext || window.webkitAudioContext;
  const unavailable = () => { if (button) button.hidden = true; };
  if (!Context) { unavailable(); return SILENT; }

  let ctx = null, scape = null, on = false, held = false, broken = false, timer = 0;
  const wake = () => { ctx.resume().catch(() => {}); };
  const sleep = () => { ctx.suspend().catch(() => {}); };

  function create() {
    try {
      ctx = new Context({ latencyHint: 'interactive' });
      scape = createSoundscape(ctx);
    } catch (error) {
      console.warn('Sound unavailable', error);
      ctx?.close().catch(() => {});
      ctx = scape = null; broken = true; unavailable();
    }
  }

  function toggle() {
    if (broken) return;
    if (!on && !ctx) { create(); if (broken) return; }
    on = !on;
    button?.setAttribute('aria-pressed', String(on));
    clearTimeout(timer);
    const level = scape.master.gain;
    level.cancelScheduledValues(ctx.currentTime);
    if (on) {
      held = false; wake();
      level.setTargetAtTime(1, ctx.currentTime, 0.12);
    } else {
      level.setTargetAtTime(0, ctx.currentTime, 0.025);
      timer = setTimeout(sleep, 200); // après le fondu, pour couper sans clic
    }
  }

  if (button) {
    button.setAttribute('aria-pressed', 'false');
    button.addEventListener('mousedown', (e) => e.preventDefault()); // un clic ne prend pas le focus : le clavier reste à la voiture
    button.addEventListener('click', toggle);
  }
  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    if (e.key === 'm' || e.key === 'M') toggle();
  });
  // certains téléphones suspendent le contexte d'eux-mêmes : le geste suivant le relance
  const nudge = () => { if (on && !held && ctx.state !== 'running') wake(); };
  addEventListener('pointerdown', nudge);
  addEventListener('keydown', nudge);

  return {
    update(state, dt) { if (on && !held && ctx.state === 'running') scape.update(state, dt); },
    suspend() { held = true; if (ctx) sleep(); },
    resume() { held = false; if (ctx && on) wake(); },
  };
}
