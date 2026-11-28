// Lac : la petite vie, sans violence. Poissons qui sautent près du joueur, libellules, grenouilles sur les nénuphars (elles
// plongent quand la barque approche). Trois appels de dessin au plus, aucun hors de portée. (La brume du matin, de grands voiles
// transparents, a été retirée : elle coûtait des images face au lac pour une bande à peine visible.)
import * as THREE from 'three';
import { builder, place, rng } from './lake-build.js';
import { PIER, pierNearest } from './lake-logic.js';
import { PAD_KEEP } from './lake-flora.js';

const C = (h) => new THREE.Color(h);
// par qualité : [haute, moyenne, basse]
export const COUNTS = { dragonflies: [7, 4, 0], frogs: [6, 4, 0] };
export const JUMP_TIME = 0.9;

// ---------------------------------------------------------------- Modèles
function fishGeometry() {
  const b = builder(), back = C('#44553f'), side = C('#aebbb4'), belly = C('#eef0e4'), fin = C('#8a6a3a');
  const rings = [[-0.2, 0.014], [-0.12, 0.036], [0, 0.064], [0.1, 0.06], [0.18, 0.04], [0.25, 0.006]], n = 8;
  const at = (i, k) => { const a = (k / n) * Math.PI * 2; return [Math.cos(a) * rings[i][1] * 0.55, Math.sin(a) * rings[i][1], rings[i][0]]; };
  const tone = (p) => (p[1] > 0.02 ? back : p[1] < -0.02 ? belly : side);
  for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < n; k++) {
    const p = at(i, k), q = at(i, k + 1), u = at(i + 1, k), v = at(i + 1, k + 1);
    b.tri(p, q, u, [tone(p), tone(q), tone(u)]); b.tri(q, v, u, [tone(q), tone(v), tone(u)]);
  }
  b.blade([0, 0, -0.19], [0, 0.085, -0.31], [0, 0, -0.26], fin); b.blade([0, 0, -0.19], [0, 0, -0.26], [0, -0.085, -0.31], fin);
  b.blade([0, 0.055, 0.05], [0, 0.115, -0.03], [0, 0.045, -0.08], fin);
  return b.build();
}
function dragonflyGeometry() {
  const b = builder(), body = C('#1593b0'), dark = C('#0c3a4c'), wing = C('#cfe8ee');
  b.add(new THREE.OctahedronGeometry(1, 0), place(0, 0, -0.045, 0, 0, 0, 0.009, 0.009, 0.075), (v) => (Math.floor(v.z * 60) % 2 ? body : dark));
  b.add(new THREE.OctahedronGeometry(1, 0), place(0, 0.002, 0.04, 0, 0, 0, 0.016, 0.015, 0.022), body);
  for (const s of [1, -1]) for (const [z, len, back] of [[0.035, 0.095, -0.012], [0.012, 0.082, -0.034]]) {
    b.blade([s * 0.01, 0.008, z], [s * len, 0.008, z + back + 0.022], [s * len, 0.008, z + back - 0.004], wing);
    b.blade([s * 0.01, 0.008, z], [s * len, 0.008, z + back - 0.004], [s * 0.01, 0.008, z - 0.012], wing);
  }
  return b.build();
}
function frogGeometry() {
  const b = builder(), skin = C('#5c9a2c'), spot = C('#2f5a18'), pale = C('#c9cf7a'), gold = C('#e8c62a'), black = C('#0b0b08');
  const hide = (v) => (v.y < 0.018 ? pale : Math.sin(v.x * 190) * Math.sin(v.z * 150) > 0.35 ? spot : skin);
  const blob = (x, y, z, sx, sy, sz, color, rx = 0, ry = 0, detail = 1) => b.add(new THREE.IcosahedronGeometry(1, detail), place(x, y, z, rx, ry, 0, sx, sy, sz), color);
  blob(0, 0.037, -0.008, 0.043, 0.032, 0.062, hide, -0.28);
  blob(0, 0.055, 0.05, 0.034, 0.022, 0.032, hide);
  for (const s of [1, -1]) {
    blob(s * 0.02, 0.075, 0.056, 0.012, 0.012, 0.012, gold, 0, 0, 0);
    blob(s * 0.027, 0.078, 0.063, 0.0055, 0.0055, 0.0055, black, 0, 0, 0);
    blob(s * 0.047, 0.022, -0.035, 0.018, 0.018, 0.042, hide, 0, s * 0.35, 0); // cuisse
    blob(s * 0.058, 0.008, 0, 0.012, 0.007, 0.034, skin, 0, -s * 0.2, 0); // patte arrière
    blob(s * 0.03, 0.018, 0.048, 0.008, 0.024, 0.01, skin, -0.3, 0, 0); // patte avant
  }
  return b.build();
}

// ---------------------------------------------------------------- Ensemble
// pads : nappes (lake-flora.js) ; splash(x, z, taille) : ronds dans l'eau ; rnd : hasard (tests)
export function makeLife(geo, pads, { reduced = false, rnd = Math.random, splash = () => {} } = {}) {
  const { LAKE, WATER_Y } = geo, group = new THREE.Group(); group.name = 'lake-life';
  const owned = [], keep = (x) => { owned.push(x); return x; };
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3(), zero = new THREE.Matrix4().makeScale(0, 0, 0);
  const instanced = (geometry, mat, count, name) => {
    const mesh = new THREE.InstancedMesh(keep(geometry), keep(mat), count); mesh.name = name; mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); for (let i = 0; i < count; i++) mesh.setMatrixAt(i, zero);
    group.add(mesh); keep(mesh); return mesh;
  };
  const write = (mesh, i, x, y, z, pitch, yaw, roll, size, sy = size) => { mesh.setMatrixAt(i, m.compose(p.set(x, y, z), q.setFromEuler(e.set(pitch, yaw, roll, 'YXZ')), s.set(size, sy, size))); mesh.instanceMatrix.needsUpdate = true; };
  const open = (x, z) => geo.depth(x, z) > 0.8 && pierNearest(geo.pier, x, z).d > PIER.half + 1.6 && pads.clear(x, z, 0.4);

  // ---- poissons qui sautent
  const fishMesh = instanced(fishGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true, emissive: '#1c241f' }), 3, 'lake-jumpers');
  const jumps = Array.from({ length: 3 }, () => ({ t: -1 }));
  let nextJump = 1.5;
  // un saut : devant la caméra, à quelques mètres du joueur, en eau libre
  function jump(focus, view, boat) {
    const slot = jumps.find((j) => j.t < 0);
    if (!slot) return false;
    const ahead = Math.atan2(view.x, view.z);
    for (let i = 0; i < 12; i++) {
      const a = ahead + (rnd() - 0.5) * 1.5, d = 5 + rnd() * 10, x = focus.x + Math.sin(a) * d, z = focus.z + Math.cos(a) * d;
      const yaw = a + (rnd() < 0.5 ? 1.4 : -1.4) + (rnd() - 0.5), len = 0.8 + rnd() * 0.6, x1 = x + Math.sin(yaw) * len, z1 = z + Math.cos(yaw) * len;
      if (!open(x, z) || !open(x1, z1) || (boat && (Math.hypot(boat.x - x, boat.z - z) < 3.2 || Math.hypot(boat.x - x1, boat.z - z1) < 3.2))) continue;
      Object.assign(slot, { t: 0, x, z, yaw, len, high: 0.55 + rnd() * 0.4, size: 0.85 + rnd() * 0.4 });
      splash(x, z, 0.55, false);
      return true;
    }
    return false;
  }
  function updateJumps(dt, o) {
    if (!reduced && o.focus && (nextJump -= dt) <= 0) {
      nextJump = jump(o.focus, o.view, o.boat) ? 2 + rnd() * 4.5 : 0.7;
    }
    let alive = false;
    jumps.forEach((j, i) => {
      if (j.t < 0) return;
      j.t += dt;
      const k = j.t / JUMP_TIME;
      if (k >= 1) { j.t = -1; fishMesh.setMatrixAt(i, zero); fishMesh.instanceMatrix.needsUpdate = true; splash(j.x + Math.sin(j.yaw) * j.len, j.z + Math.cos(j.yaw) * j.len, 0.85, true); return; }
      alive = true;
      const x = j.x + Math.sin(j.yaw) * j.len * k, z = j.z + Math.cos(j.yaw) * j.len * k;
      write(fishMesh, i, x, WATER_Y + o.wave(x, z) - 0.14 + Math.sin(k * Math.PI) * j.high, z, -Math.atan2(Math.cos(k * Math.PI) * Math.PI * j.high, j.len), j.yaw, Math.sin(k * 9) * 0.25, j.size);
    });
    fishMesh.visible = alive;
  }

  // ---- libellules : près des nénuphars du ponton
  const flap = { value: 0 };
  const flyMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  flyMat.onBeforeCompile = (shader) => {
    shader.uniforms.uFlap = flap;
    shader.vertexShader = 'uniform float uFlap;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  transformed.y += abs(transformed.x) * uFlap;');
  };
  const r = rng(307), near = pads.pads.filter((it) => it.near);
  const pierEnd = { x: geo.pier.x + geo.pier.dx * PIER.len, z: geo.pier.z + geo.pier.dz * PIER.len };
  const flyMesh = instanced(dragonflyGeometry(), flyMat, COUNTS.dragonflies[0], 'lake-dragonflies');
  const flies = Array.from({ length: COUNTS.dragonflies[0] }, () => {
    const a = near[Math.floor(r() * near.length)] || pierEnd;
    return { ax: a.x, az: a.z, x: a.x, y: WATER_Y + 0.5, z: a.z, tx: a.x, ty: WATER_Y + 0.5, tz: a.z, yaw: r() * 6.28, wait: r(), phase: r() * 6.28 };
  });
  function updateFlies(dt, o) {
    flyMesh.visible = flyMesh.count > 0 && o.nightness < 0.3;
    if (!flyMesh.visible) return;
    flap.value = reduced ? 0 : Math.sin(o.time * 55) * 0.45;
    flyMat.color.setScalar(0.25 + 0.85 * o.daylight);
    for (let i = 0; i < flyMesh.count; i++) {
      const f = flies[i];
      if (!reduced && (f.wait -= dt) <= 0) { // vol sur place, puis brusque détente
        f.wait = 0.5 + rnd() * 1.8;
        f.tx = f.ax + (rnd() - 0.5) * 3; f.tz = f.az + (rnd() - 0.5) * 3; f.ty = WATER_Y + 0.22 + rnd() * 0.65;
        f.yaw = Math.atan2(f.tx - f.x, f.tz - f.z);
      }
      const k = 1 - Math.exp(-4.5 * dt);
      f.x += (f.tx - f.x) * k; f.y += (f.ty - f.y) * k; f.z += (f.tz - f.z) * k;
      write(flyMesh, i, f.x, f.y + (reduced ? 0 : Math.sin(o.time * 7 + f.phase) * 0.012), f.z, 0.05, f.yaw, 0, 1.25);
    }
  }

  // ---- grenouilles : sur de grandes feuilles des nappes du ponton
  const frogMesh = instanced(frogGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), COUNTS.frogs[0], 'lake-frogs');
  const kept = new Set(pads.pads.slice(0, Math.floor(pads.pads.length * PAD_KEEP[1]))); // feuilles aussi affichées en moyenne
  const seats = near.filter((it) => kept.has(it) && !it.flower && it.s > 0.3).sort((a, b) => Math.hypot(a.x - pierEnd.x, a.z - pierEnd.z) - Math.hypot(b.x - pierEnd.x, b.z - pierEnd.z));
  const frogs = [];
  for (const seat of seats) {
    if (frogs.length === COUNTS.frogs[0]) break;
    if (frogs.some((f) => Math.hypot(f.seat.x - seat.x, f.seat.z - seat.z) < 2.2)) continue;
    frogs.push({ seat, state: 'sit', t: 0, wait: 14 + r() * 40, yaw: r() * 6.28, x: seat.x, z: seat.z });
  }
  function updateFrogs(dt, o) {
    frogMesh.visible = frogMesh.count > 0;
    frogs.forEach((f, i) => {
      if (i >= frogMesh.count) return;
      const close = o.boat && Math.hypot(o.boat.x - f.seat.x, o.boat.z - f.seat.z) < 2.8;
      if (f.state === 'gone') {
        if ((f.wait -= dt) <= 0 && !close) { f.state = 'sit'; f.wait = 20 + rnd() * 40; }
        else { frogMesh.setMatrixAt(i, zero); frogMesh.instanceMatrix.needsUpdate = true; return; }
      }
      if (f.state === 'sit') {
        if (!reduced && (close || (f.wait -= dt) <= 0)) { // plongeon : à l'opposé de la barque si c'est elle qui dérange
          f.state = 'hop'; f.t = 0; f.x = f.seat.x; f.z = f.seat.z;
          if (close) f.yaw = Math.atan2(f.seat.x - o.boat.x, f.seat.z - o.boat.z);
        } else {
          const breath = reduced ? 1 : 1 + Math.max(0, Math.sin(o.time * 2.3 + i * 1.7)) * 0.07;
          write(frogMesh, i, f.seat.x, f.seat.y + 0.006, f.seat.z, 0, f.yaw, 0, 1.35, 1.35 * breath);
          return;
        }
      }
      f.t += dt;
      const k = f.t / 0.55, x = f.x + Math.sin(f.yaw) * 0.95 * k, z = f.z + Math.cos(f.yaw) * 0.95 * k;
      if (k >= 1) { f.state = 'gone'; f.wait = 9 + rnd() * 10; frogMesh.setMatrixAt(i, zero); splash(x, z, 0.4, true); }
      else write(frogMesh, i, x, f.seat.y + Math.sin(k * Math.PI) * 0.32 - 0.08 * k, z, -0.7 + 1.4 * k, f.yaw, 0, 1.35);
      frogMesh.instanceMatrix.needsUpdate = true;
    });
  }

  const all = [[fishMesh, [3, 3, 3]], [flyMesh, COUNTS.dragonflies], [frogMesh, COUNTS.frogs]];
  function setLevel(level) { for (const [mesh, n] of all) mesh.count = n[level]; }
  // o : { focus {x,z} | null, view {x,z} (visée de la caméra), boat | null, wave, time, daylight, nightness, close }
  // close : faux au loin, rien n'est dessiné
  function update(dt, o) {
    if (!o.close) { fishMesh.visible = flyMesh.visible = frogMesh.visible = false; return; }
    updateJumps(dt, o); updateFlies(dt, o); updateFrogs(dt, o);
  }
  return { group, update, setLevel, jump, jumps, frogs, dispose() { for (const o of owned) o.dispose(); } };
}
