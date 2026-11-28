// Arbres abattus : bascule autour du pied dans le sens du choc, craquement, poussière, puis l'arbre couché s'enfonce et
// disparaît. Il n'a plus de collision dès le départ de la chute (car.js le retire de la grille avant d'appeler car.onFell).
// Rien ne s'accumule : au plus MAX chutes suivies, et chaque arbre disparu est une matrice nulle dans son maillage.
// ?no=felling : les arbres redeviennent tous solides.
import * as THREE from 'three';
import { TIMES, fallCurve } from './felling-logic.js';

export const MAX = 8;          // chutes suivies à la fois ; au-delà, la plus ancienne est terminée d'un coup
const FALLING = 1, GONE = 2;   // états transmis à la forêt (0 = debout)

const pivot = new THREE.Matrix4(), back = new THREE.Matrix4(), m = new THREE.Matrix4(), axis = new THREE.Vector3();

function write(fall, matrixOf) {
  const { parts, owner } = fall.tree;
  for (let k = 0; k < parts.length; k++) {
    const { mesh, i } = parts[k];
    matrixOf(k);
    mesh.setMatrixAt(i, m);
    mesh.instanceMatrix.needsUpdate = true;
    owner?.sync(mesh, i);
  }
}
// Rotation de angle autour du pied, puis descente de down mètres, appliquées à la pose debout.
function pose(fall, angle, down) {
  const { x, z } = fall, y = fall.tree.y;
  pivot.makeRotationAxis(axis.set(fall.dz, 0, -fall.dx), angle);
  pivot.multiply(back.makeTranslation(-x, -y, -z));
  pivot.premultiply(back.makeTranslation(x, y - down, z));
  write(fall, (k) => m.copy(fall.base[k]).premultiply(pivot));
}
function retire(fall) {
  for (const { mesh, i } of fall.tree.parts) fall.tree.owner?.setFallState(mesh, i, GONE);
  write(fall, () => m.makeScale(0, 0, 0).setPosition(fall.x, fall.tree.y, fall.z));
}

// Prépare la chute du collisionneur c vers (dx, dz) ; speed : vitesse du choc, 0 si l'arbre a cédé sous la poussée.
export function startFall(c, dx, dz, speed, terrain, reduced) {
  const tree = c.tree, l = Math.hypot(dx, dz) || 1, T = TIMES[reduced ? 'reduced' : 'full'];
  const fall = { tree, x: c.x, z: c.z, dx: dx / l, dz: dz / l, speed, length: Number.isFinite(c.h) ? c.h : 6, t: 0, T, dur: speed > 0 ? T.hit : T.push, started: false, landed: false, rested: false };
  // couché le long du sol : l'angle suit la pente entre le pied et la cime
  const reach = fall.length * 0.8, rise = terrain.height(c.x + fall.dx * reach, c.z + fall.dz * reach) - terrain.height(c.x, c.z);
  fall.angle = Math.min(2.2, Math.max(0.7, Math.PI / 2 - Math.atan2(rise, reach)));
  fall.base = tree.parts.map(({ mesh, i }) => { const b = new THREE.Matrix4(); mesh.getMatrixAt(i, b); return b; });
  for (const { mesh, i } of tree.parts) tree.owner?.setFallState(mesh, i, FALLING);
  return fall;
}

// Poussière : un anneau au pied au départ, puis le long du tronc quand il touche le sol.
function puff(ctx, fall, along, count, spread) {
  const { dust, terrain, env } = ctx;
  if (!dust) return;
  const n = Math.ceil(count * (ctx.reduced ? 0.4 : 1) * (ctx.tierIndex === 2 ? 0.5 : 1));
  for (let i = 0; i < n; i++) {
    const d = along * (i / n), x = fall.x + fall.dx * d + (Math.random() - 0.5) * spread, z = fall.z + fall.dz * d + (Math.random() - 0.5) * spread;
    dust.spawn(env.time, x, terrain.height(x, z) + 0.25, z, (Math.random() - 0.5) * 4, 0.5 + Math.random() * 1.3, (Math.random() - 0.5) * 4, 1 + Math.random(), 0.7 + Math.random() * 0.6);
  }
}
function sound(ctx, fall, volume, rate) {
  const car = ctx.car, dx = fall.x - car.x, dz = fall.z - car.z, d = Math.hypot(dx, dz) || 1;
  const pan = Math.max(-0.6, Math.min(0.6, ((dx * Math.cos(car.yaw) - dz * Math.sin(car.yaw)) / d) * -0.6));
  ctx.audio.play?.('prop_hit', { volume: volume * Math.max(0.2, 1 - d / 60), rate, pan });
}

// Avance une chute ; rend false quand elle est terminée.
export function stepFall(fall, dt, ctx) {
  const { T, dur } = fall;
  if (!fall.started) { fall.started = true; sound(ctx, fall, 1.3, 0.62); puff(ctx, fall, 0, 12, 1.4); }
  fall.t += dt;
  const sinkAt = dur + T.bounce + T.rest, end = sinkAt + T.sink;
  if (fall.t >= end) { retire(fall); return false; }
  if (!fall.landed && fall.t >= dur) { fall.landed = true; sound(ctx, fall, 1.5, 0.42); puff(ctx, fall, fall.length * 0.85, 24, 2.2); }
  if (fall.t > sinkAt) pose(fall, fall.angle, ((fall.t - sinkAt) / T.sink) * fall.length * 0.3);
  else if (!fall.rested) {
    pose(fall, fall.angle * fallCurve(fall.t, dur, T.bounce), 0);
    fall.rested = fall.t >= dur + T.bounce; // couché : plus rien à envoyer à la carte graphique jusqu'à l'enfoncement
  }
  return true;
}

let state = null;

export default {
  name: 'felling',
  init(ctx) {
    const st = (state = { falls: [] });
    ctx.car.onFell = (c, dx, dz, speed) => {
      if (st.falls.length >= MAX) retire(st.falls.shift());
      st.falls.push(startFall(c, dx, dz, speed, ctx.terrain, ctx.reduced));
    };
  },
  update(dt, ctx) {
    const falls = state?.falls; if (!falls) return;
    for (let i = 0; i < falls.length; i++) if (!stepFall(falls[i], dt, ctx)) falls.splice(i--, 1);
  },
  dispose(ctx) {
    if (!state) return;
    if (ctx.car) ctx.car.onFell = null;
    for (const fall of state.falls.splice(0)) retire(fall);
    state = null;
  },
  get active() { return state?.falls.length ?? 0; },
};
