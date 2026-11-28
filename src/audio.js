// Son en WebAudio. Synthétisés : moteur quatre cylindres, roulement sur herbe et terre, vent, glisse, chocs sourds,
// grillons la nuit, cygne, moulinet, klaxon, « pouf » des animaux. Enregistrés (CC0, voir assets/PROVENANCE.md) : bruitages et ambiances, chargés seulement
// après activation du son. Activé au premier geste sur la page (aucun navigateur n'accepte de son avant) ; le bouton et M
// le coupent, choix retenu pour la visite. Le mode silencieux de l'iPhone n'est pas contourné.
// Les nœuds continus sont créés une fois (au plus une source par ambiance) ; les bruits brefs créent des nœuds qui
// s'arrêtent et se débranchent d'eux-mêmes.

const IDLE_RPM = 850, MAX_RPM = 6400;
const SHIFT_TIME = 0.16; // creux de charge pendant un passage de rapport (s)
const IMPACT_GAP = 0.1; // délai minimal entre deux chocs (s)

const SOUND_PATH = './assets/sounds/';
const MAX_VOICES = 16; // bruits brefs simultanés
const NAME_GAP = 0.05; // délai minimal entre deux fois le même nom (s)

// Nom public -> fichiers (variantes tirées au sort) et niveau dans le mélange. « swan », « reel », « horn », « pouf » : synthèse.
// « trim » rattrape l'écart de niveau d'un fichier avec ses voisins. Réglé aux mesures (dBA, rendu hors ligne) :
// choc lourd en tête, puis klaxon, puis les autres bruitages à quelques dB les uns des autres.
export const SOUNDS = {
  crash_light: { files: ['crash_light_1', 'crash_light_2'], level: 0.8, trim: [1.5, 1] },
  crash_heavy: { files: ['crash_heavy'], level: 1.35 },
  glass: { files: ['glass_1', 'glass_2'], level: 0.55, trim: [1, 1.8] },
  metal_fall: { files: ['metal_fall_1', 'metal_fall_2'], level: 0.55 },
  prop_hit: { files: ['prop_hit_1', 'prop_hit_2'], level: 1 },
  splash: { files: ['splash_1', 'splash_2'], level: 0.7 },
  paddle: { files: ['paddle_1', 'paddle_2'], level: 0.85 },
  cast: { files: ['cast'], level: 0.5 },
  reel: { synth: 'reel', level: 0.35, hold: 0.2 }, // relançable seulement dans les 0,2 dernières secondes
  bite: { files: ['bite'], level: 0.6 },
  catch: { files: ['catch'], level: 0.7 },
  duck: { files: ['duck_1', 'duck_2'], level: 0.3 },
  swan: { synth: 'swan', level: 0.3 },
  bird: { files: ['bird_1', 'bird_2', 'bird_3'], level: 0.3 },
  animal: { files: ['animal_1', 'animal_2'], level: 0.4, trim: [1, 0.65] },
  horn: { synth: 'horn', level: 0.55, hold: 0.1 },
  pouf: { synth: 'pouf', level: 0.5 },
};
// Ambiances : fichier et niveau à 1. En retrait : sous le moteur au ralenti.
export const AMBIENCES = {
  lake: { file: 'amb_lake', level: 0.55 },
  desert_wind: { file: 'amb_desert_wind', level: 0.16 },
  forest: { file: 'amb_forest', level: 0.42 },
};
const has = (table, name) => Object.prototype.hasOwnProperty.call(table, name);

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const num = (x) => (Number.isFinite(x) ? x : 0);
const unit = (x) => clamp(num(x), 0, 1);

// Dosage du moteur selon le régime (0..1) et la charge (0..1). Au ralenti l'énergie est surtout sous 120 Hz, que les
// petits haut-parleurs ne rendent pas : on y remonte les harmoniques vers 430 Hz et le souffle haché à l'allumage,
// qui disparaissent quand le régime monte (pas de bourdonnement aigu).
export function engineMix(rpm, load) {
  const low = clamp(1 - (rpm - 0.12) / 0.5, 0, 1) * (1 - 0.6 * load);
  return {
    gain: 0.14 + 0.025 * rpm + 0.065 * load,
    presence: 9 * low, // dB
    breath: 0.12 + 0.5 * load * (0.35 + rpm) + 0.1 * rpm + 0.3 * low,
  };
}

// Roulement selon le sol : sur l'asphalte, un chuintement plus clair et presque plus de cailloux.
export function rollMix(road) { return road ? { gain: 0.8, tone: 2.1, pebbles: 0.22 } : { gain: 1, tone: 1, pebbles: 1 }; }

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

// Moulinet : cliquet d'environ 26 dents par seconde, chaque clic étant un bref choc métallique amorti.
function makeReel(ctx, rand) {
  const sr = ctx.sampleRate, n = Math.floor(0.7 * sr), buffer = ctx.createBuffer(1, n, sr), d = buffer.getChannelData(0);
  for (let t = 0.005; t < 0.68; t += (1 / 26) * (0.92 + 0.16 * rand())) {
    const start = Math.floor(t * sr), pitch = 2600 + 500 * rand(), amp = 0.5 + 0.3 * rand();
    for (let i = 0; i < 0.012 * sr && start + i < n; i++) {
      const s = i / sr;
      d[start + i] += amp * Math.exp(-s * 520) * (0.6 * Math.sin(2 * Math.PI * pitch * s) + 0.4 * (rand() * 2 - 1));
    }
  }
  return buffer;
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

// ---------------------------------------------------------------- Fichiers et sons calculés
// Boucle sans clic quel que soit le codec : on écarte les bords (silence d'encodage du mp3) puis on fond la fin
// dans le début, à puissance constante.
export function seamless(ctx, source, fade = 1.5, trim = 0.08) {
  const sr = source.sampleRate, skip = Math.floor(trim * sr);
  const f = Math.floor(Math.min(fade, source.duration / 4) * sr), n = source.length - 2 * skip - f;
  if (n <= f) return source;
  const buf = ctx.createBuffer(source.numberOfChannels, n, sr);
  for (let c = 0; c < source.numberOfChannels; c++) {
    const raw = source.getChannelData(c), out = buf.getChannelData(c);
    out.set(raw.subarray(skip, skip + n));
    for (let i = 0; i < f; i++) {
      const w = (i / f) * (Math.PI / 2);
      out[i] = raw[skip + i] * Math.sin(w) + raw[skip + n + i] * Math.cos(w);
    }
  }
  return buf;
}

// Klaxon : deux trompes à la tierce (415 et 521 Hz), riches en harmoniques, attaque et chute brèves.
export function makeHornBuffer(ctx) {
  const sr = ctx.sampleRate, n = Math.floor(0.55 * sr);
  const buf = ctx.createBuffer(1, n, sr), out = buf.getChannelData(0);
  const partials = [1, 0.8, 0.65, 0.4, 0.3, 0.16, 0.1];
  let peak = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr, env = Math.min(1, t / 0.015, (n - 1 - i) / (0.08 * sr));
    let x = 0;
    for (const f of [415, 521]) for (let k = 0; k < partials.length; k++) x += partials[k] * Math.sin(2 * Math.PI * f * (k + 1) * t);
    out[i] = x * env;
    peak = Math.max(peak, Math.abs(out[i]));
  }
  for (let i = 0; i < n; i++) out[i] *= 0.6 / (peak || 1);
  return buf;
}

// Cygne (aucun enregistrement CC0 trouvé) : deux appels nasillards, dents de scie filtrées par des formants fixes.
function makeSwan(ctx, rnd) {
  const sr = ctx.sampleRate, n = Math.floor(0.85 * sr);
  const buf = ctx.createBuffer(1, n, sr), out = buf.getChannelData(0);
  const resonator = (freq, q) => {
    const w = (2 * Math.PI * freq) / sr, alpha = Math.sin(w) / (2 * q), a0 = 1 + alpha;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    return (x) => {
      const y = (alpha * (x - x2) + 2 * Math.cos(w) * y1 - (1 - alpha) * y2) / a0;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      return y;
    };
  };
  const formants = [[resonator(720, 5), 1], [resonator(1450, 6), 0.8], [resonator(2600, 8), 0.35]];
  for (const call of [{ at: 0.02, dur: 0.3, from: 330, to: 370 }, { at: 0.42, dur: 0.4, from: 390, to: 300 }]) {
    const start = Math.floor(call.at * sr), len = Math.floor(call.dur * sr);
    let phase = 0;
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const freq = (call.from + (call.to - call.from) * t) * (1 + 0.025 * Math.sin((2 * Math.PI * 31 * i) / sr));
      phase = (phase + freq / sr) % 1;
      const x = 2 * phase - 1 + 0.25 * (rnd() * 2 - 1);
      const env = Math.min(1, t / 0.12, (1 - t) / 0.3);
      for (const [band, level] of formants) out[start + i] += band(x) * level * env;
    }
  }
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]));
  for (let i = 0; i < n; i++) out[i] *= 0.65 / (peak || 1);
  return buf;
}

// « Pouf » comique : un « plop » qui descend, une bouffée d'air, puis un petit « boïng » qui remonte.
export function makePoufBuffer(ctx, rnd) {
  const sr = ctx.sampleRate, n = Math.floor(0.5 * sr);
  const buf = ctx.createBuffer(1, n, sr), out = buf.getChannelData(0);
  let plop = 0, boing = 0, air = 0, peak = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    plop += (2 * Math.PI * (110 + 420 * Math.exp(-t * 28))) / sr;
    const u = Math.max(0, t - 0.09);
    boing += (2 * Math.PI * (260 + 520 * u + 40 * Math.sin(2 * Math.PI * 17 * u))) / sr;
    air += (rnd() * 2 - 1 - air) * 0.18; // bruit adouci
    const x = Math.sin(plop) * Math.exp(-t * 16) + air * 1.6 * Math.exp(-t * 11) + (u > 0 ? 0.28 * Math.sin(boing) * Math.min(1, u / 0.02) * Math.exp(-u * 8) : 0);
    out[i] = x * Math.min(1, t / 0.004, (n - 1 - i) / (0.05 * sr));
    peak = Math.max(peak, Math.abs(out[i]));
  }
  for (let i = 0; i < n; i++) out[i] *= 0.6 / (peak || 1);
  return buf;
}

// ---------------------------------------------------------------- Paysage sonore
// Construit le graphe sur un contexte donné (AudioContext, ou OfflineAudioContext pour les essais).
export function createSoundscape(ctx, path = SOUND_PATH) {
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
  const presence = filter('peaking', 430, 0.8, engine); // gain réglé par engineMix
  const lowpass = filter('lowpass', 800, 0.6, presence);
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
    const mix = engineMix(rpm, load);
    to(presence.gain, mix.presence, 0.1);
    to(breath.gain, mix.breath, 0.05);
    to(engine.gain, mix.gain * (shifting ? 0.65 : 1), 0.035);

    const move = Math.min(1, speed / 28), contact = grounded ? 0.04 : 0.025;
    const tar = rollMix(!!state.road); // asphalte : un chuintement plus clair et presque plus de cailloux
    to(roll.gain, grounded * 0.28 * tar.gain * move ** 0.8, contact);
    to(rollTone.frequency, (260 + 22 * speed) * tar.tone, 0.1);
    to(rollSource.playbackRate, 0.8 + 0.5 * move, 0.1);
    to(pebbles.gain, grounded * (0.11 * move + 0.16 * slip * Math.min(1, speed / 8)) * tar.pebbles, contact);
    to(pebbleSource.playbackRate, 0.45 + Math.min(1.3, speed / 22), 0.08);

    const air = Math.min(1, speed / 45);
    to(wind.gain, 0.012 + 0.32 * air * air, 0.2);
    to(windBand.frequency, 260 + 17 * speed, 0.2);

    const sliding = grounded * slip ** 1.3 * Math.min(1, speed / 6 + 0.4 * throttle);
    to(skid.gain, 0.27 * sliding, 0.05);
    to(scrapeBand.frequency, 850 + 14 * speed + 250 * slip, 0.08);
    to(squealBand.frequency, 640 + 7 * speed, 0.1);

    to(night.gain, 0.12 * dark * dark * (1 - 0.65 * move), 0.8);

    const impact = unit(state.impact);
    if (impact > 0.03 && ctx.currentTime - lastImpact >= IMPACT_GAP) { lastImpact = ctx.currentTime; thump(impact); }
  }

  // --- bruitages et ambiances enregistrés
  const files = new Map(); // nom de fichier -> promesse
  const buffers = new Map(); // nom de fichier -> AudioBuffer décodé

  const decode = (data) => new Promise((resolve, reject) => { ctx.decodeAudioData(data, resolve, reject)?.catch(reject); });

  // Ne rejette jamais : un fichier absent ou illisible donne null et le son reste sans effet.
  function fetchSound(file) {
    let promise = files.get(file);
    if (!promise) {
      promise = fetch(`${path}${file}.mp3`)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.status))))
        .then(decode)
        .then((buffer) => { buffers.set(file, buffer); return buffer; })
        .catch(() => null);
      files.set(file, promise);
    }
    return promise;
  }

  let swan = null;
  const swanBuffer = () => (swan ??= makeSwan(ctx, random(7)));
  let reelClicks = null;
  const reelBuffer = () => (reelClicks ??= makeReel(ctx, random(11)));
  let horn = null;
  const hornBuffer = () => (horn ??= makeHornBuffer(ctx));
  let pouf = null;
  const poufBuffer = () => (pouf ??= makePoufBuffer(ctx, random(23)));
  const synths = { swan: swanBuffer, reel: reelBuffer, horn: hornBuffer, pouf: poufBuffer };
  const preload = () => (poufBuffer(), Promise.all(Object.values(SOUNDS).flatMap((s) => s.files ?? []).map(fetchSound)));

  const effects = gain(1, master);
  const voices = new Map(); // source en cours -> { name, end }
  const lastStart = new Map(), lastVariant = new Map();

  function play(name, { volume = 1, rate = 1, pan = 0 } = {}) {
    if (!has(SOUNDS, name)) return false;
    const sound = SOUNDS[name], t = ctx.currentTime;
    const level = clamp(Number.isFinite(volume) ? volume : 1, 0, 1.5) * sound.level;
    if (level <= 0 || voices.size >= MAX_VOICES || t - (lastStart.get(name) ?? -1) < NAME_GAP) return false;
    if (sound.hold !== undefined) for (const v of voices.values()) if (v.name === name && v.end - t > sound.hold) return false;

    let buffer, trim = 1;
    if (sound.synth) buffer = synths[sound.synth]();
    else {
      let i = Math.floor(Math.random() * sound.files.length);
      if (sound.files.length > 1 && i === lastVariant.get(name)) i = (i + 1) % sound.files.length;
      lastVariant.set(name, i);
      trim = sound.trim?.[i] ?? 1;
      buffer = buffers.get(sound.files[i]);
      if (!buffer) { fetchSound(sound.files[i]); return false; } // pas encore là : on ne joue pas en retard
    }

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const speed = clamp(Number.isFinite(rate) ? rate : 1, 0.25, 4) * (0.96 + 0.08 * Math.random());
    source.playbackRate.value = speed;
    const chain = [source, gain(level * trim)];
    if (ctx.createStereoPanner) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = clamp(num(pan), -1, 1);
      chain.push(panner);
    }
    chain.forEach((node, i) => node.connect(chain[i + 1] ?? effects));
    voices.set(source, { name, end: t + buffer.duration / speed });
    lastStart.set(name, t);
    source.onended = () => { voices.delete(source); chain.forEach((node) => node.disconnect()); };
    source.start(t);
    return true;
  }

  const beds = new Map(); // nom d'ambiance -> { level, node }

  // Niveau voulu (0..1) ; la source n'est créée qu'une fois, ensuite seul son volume change (fondu doux).
  function ambience(name, level0to1) {
    if (!has(AMBIENCES, name)) return Promise.resolve();
    let bed = beds.get(name);
    const level = unit(level0to1);
    if (!bed) {
      if (level === 0) return Promise.resolve();
      bed = { level, node: null };
      beds.set(name, bed);
      return fetchSound(AMBIENCES[name].file).then((buffer) => {
        if (!buffer) return;
        bed.node = gain(0, master);
        loop(seamless(ctx, buffer), bed.node);
        to(bed.node.gain, bed.level * AMBIENCES[name].level, 0.8);
      });
    }
    bed.level = level;
    if (bed.node) to(bed.node.gain, level * AMBIENCES[name].level, 0.8);
    return Promise.resolve();
  }

  return { master, update, play, ambience, preload };
}

// ---------------------------------------------------------------- Branchement à la page
const SILENT = { update() {}, suspend() {}, resume() {}, play() {}, ambience() {} };

export function setupAudio() {
  const button = document.getElementById('sound');
  const Context = window.AudioContext || window.webkitAudioContext;
  const unavailable = () => { if (button) button.hidden = true; };
  if (!Context) { unavailable(); return SILENT; }

  let ctx = null, scape = null, on = false, held = false, broken = false, timer = 0;
  const wanted = new Map(); // ambiances demandées, y compris son coupé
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

  // volume général : toujours par un fondu, jamais par un saut
  function fade(value, tc) {
    const level = scape.master.gain;
    level.cancelScheduledValues(ctx.currentTime);
    level.setTargetAtTime(value, ctx.currentTime, tc);
  }

  // choix du joueur, gardé le temps de la visite (le stockage peut être interdit)
  const KEY = 'sound';
  const stored = () => { try { return sessionStorage.getItem(KEY); } catch { return null; } };
  const store = (value) => { try { sessionStorage.setItem(KEY, value); } catch { /* le choix vaut alors jusqu'au rechargement */ } };
  let auto = stored() !== 'off';

  function toggle() {
    if (broken) return;
    auto = false;
    if (!on && !ctx) { create(); if (broken) return; }
    on = !on;
    store(on ? 'on' : 'off');
    button?.setAttribute('aria-pressed', String(on));
    clearTimeout(timer);
    if (on) {
      held = false; wake();
      fade(1, 0.12);
      scape.preload();
      wanted.forEach((value, name) => scape.ambience(name, value));
    } else {
      fade(0, 0.025);
      timer = setTimeout(sleep, 200); // après le fondu, pour couper sans clic
    }
  }

  if (button) {
    button.setAttribute('aria-pressed', 'false');
    button.addEventListener('mousedown', (e) => e.preventDefault()); // un clic ne prend pas le focus : le clavier reste à la voiture
    button.addEventListener('click', toggle);
  }
  // Premier geste : seuls ces événements ouvrent le son dans tous les navigateurs (au doigt, au relâché seulement).
  // Le bouton et M sont laissés à leur propre effet, sinon ils couperaient ce qui vient de s'ouvrir.
  function first(e) {
    if (!auto || e.target?.closest?.('#sound')) return;
    if (e.type === 'keydown' && (e.ctrlKey || e.metaKey || e.altKey || e.key === 'Escape' || e.key === 'm' || e.key === 'M')) return;
    toggle();
  }
  for (const type of ['pointerup', 'touchend', 'click', 'keydown']) addEventListener(type, first);
  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    if (e.key === 'm' || e.key === 'M') toggle();
  });
  // certains téléphones suspendent le contexte d'eux-mêmes : le geste suivant le relance
  const nudge = () => { if (on && !held && ctx.state !== 'running') wake(); };
  addEventListener('pointerdown', nudge);
  addEventListener('pointerup', nudge); // au doigt, iOS n'accepte la relance qu'au relâché, pas à l'appui
  addEventListener('keydown', nudge);

  return {
    update(state, dt) { if (on && !held && ctx.state === 'running') scape.update(state, dt); },
    // Bruit bref ; sans effet si le son est coupé, le nom inconnu ou le fichier pas (encore) là.
    play(name, options) { if (on && !held && ctx.state === 'running') scape.play(name, options ?? {}); },
    // Peut être appelé à chaque image ; le niveau est retenu et appliqué quand le son est activé.
    ambience(name, level0to1) {
      if (!has(AMBIENCES, name)) return;
      wanted.set(name, unit(level0to1));
      if (on) scape.ambience(name, level0to1);
    },
    suspend() { held = true; if (ctx) { clearTimeout(timer); fade(0, 0.015); timer = setTimeout(sleep, 120); } },
    resume() {
      held = false;
      if (ctx && on) { clearTimeout(timer); wake(); fade(1, 0.12); }
    },
  };
}
