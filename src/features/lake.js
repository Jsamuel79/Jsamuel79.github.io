// Lac : ponton et barque à rames (E pour embarquer / débarquer), pêche sans violence (F), canards, cygnes et leurs petits,
// nappes de nénuphars, massettes et rochers, cabane de pêcheur, poissons sauteurs, libellules, grenouilles.
// Règles pures dans lake-logic.js et lake-layout.js ; le reste dans les autres lake-*.js (décor, flore, cabane, petite faune,
// oiseaux, canne, interface, rameur, sillage et flottaison, nuit). Débarquer, d'où que ce soit, ramène barque et voiture au ponton avec un court fondu. Tests : node --test src/features/lake*.test.js
import * as THREE from 'three';
import { waveHeight } from './water.js';
import { makeGeography, makeBoat, resetBoat, stepBoat, canBoard, nearPier, parkingSpot, makeFade, makeFishing, shownLength, pierNearest, PIER, BOAT, STILL_SPEED, TIMES } from './lake-logic.js';
import { makeRower, SEAT } from './lake-rower.js';
import { makeWake, makeWaterline, waterlineOutline } from './lake-wake.js';
import { makeNight } from './lake-night.js';
import { makeBirds } from './lake-birds.js';
import { fastEnough, over } from './pop-logic.js';
import { makePier, pierColliders, makeReeds, makeRipples } from './lake-scenery.js';
import { padLayout, shoreLayout, cabinSpot, cabinBlocks } from './lake-layout.js';
import { rockLift, liftCamera } from './desert-sites.js';
import { makePads, makeShore, makeBoulders, mossySources } from './lake-flora.js';
import { makeCabin } from './lake-cabin.js';
import { matteMaterial } from './lake-build.js';
import { makeLife } from './lake-life.js';
import { makeTackle } from './lake-tackle.js';
import { makeUI } from './lake-ui.js';

const SEE = 200, LIVE = 125; // distances au centre du lac : au-delà, le lac est masqué / figé
const FLORA = 125, CLOSE = 72; // nénuphars et rives, puis la petite vie : masqués au-delà (poissons, libellules, grenouilles)
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

let S = null; // état du module

// ---------------------------------------------------------------- Barque
function buildBoat(hull, oar, keep) {
  const group = new THREE.Group(); group.name = 'lake-boat'; group.rotation.order = 'YXZ';
  const body = hull.scene; group.add(body);
  // bois verni : coque brune, intérieur plus clair. Les modèles sont « unlit » (plats, sans ombre) : on les rend éclairés.
  const varnish = (o, color, roughness) => { const old = o.material; o.material = keep(new THREE.MeshStandardMaterial({ color, roughness, side: old.side })); old.dispose(); };
  const hullMats = [], hullGeos = [];
  // sous la flottaison, le bois est sombre et verdi : la coque s'enfonce dans l'eau au lieu d'avoir l'air posée dessus
  const wet = (material) => {
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace('void main() {', 'varying float vHullY;\nvoid main() {\n  vHullY = position.y;');
      shader.fragmentShader = shader.fragmentShader.replace('void main() {', 'varying float vHullY;\nvoid main() {')
        .replace('#include <color_fragment>', `#include <color_fragment>\n  diffuseColor.rgb *= mix(vec3(0.07, 0.13, 0.13), vec3(1.0), smoothstep(${(BOAT.draft - 0.005).toFixed(3)}, ${(BOAT.draft + 0.025).toFixed(3)}, vHullY));`);
    };
  };
  body.updateMatrixWorld(true);
  body.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = true; varnish(o, o.name.endsWith('_2') ? '#b07d4f' : '#8a5330', 0.6);
    wet(o.material);
    hullMats.push(o.material); hullGeos.push(keep(o.geometry.clone().applyMatrix4(o.matrixWorld)));
  });
  let oarMat = null;
  oar.scene.traverse((o) => { if (o.isMesh) { if (!oarMat) { varnish(o, '#b0825a', 0.7); oarMat = o.material; } else o.material = oarMat; } });
  const wood = keep(new THREE.MeshStandardMaterial({ color: '#7a5230', roughness: 0.75 })), iron = keep(new THREE.MeshStandardMaterial({ color: '#2b2d30', roughness: 0.45, metalness: 0.7 }));
  const add = (g, m, x, y, z) => { const mesh = new THREE.Mesh(keep(g), m); mesh.position.set(x, y, z); mesh.castShadow = true; group.add(mesh); return mesh; };
  add(new THREE.BoxGeometry(0.56, 0.035, 0.2), wood, 0, 0.43, -0.55); // bancs
  add(new THREE.BoxGeometry(0.54, 0.035, 0.18), wood, 0, 0.43, 0.56);
  // couvercle invisible (profondeur seule, dessiné après les opaques) : l'eau, même agitée, n'apparaît pas dans la coque
  const half = [[0.1, 1.11], [0.18, 0.84], [0.24, 0.56], [0.28, 0.28], [0.29, 0]];
  const outline = [[0, 1.36], ...half, ...half.slice(0, -1).reverse().map(([x, z]) => [x, -z]), [0, -1.36], ...half.map(([x, z]) => [-x, -z]), ...half.slice(0, -1).reverse().map(([x, z]) => [-x, z])];
  const lidGeo = new THREE.ShapeGeometry(new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, z)))); lidGeo.rotateX(Math.PI / 2);
  const lid = add(lidGeo, keep(new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide })), 0, 0.46, 0);
  lid.castShadow = false; lid.renderOrder = 10; lid.name = 'lake-boat-lid';
  const oars = [1, -1].map((side) => {
    add(new THREE.CylinderGeometry(0.014, 0.018, 0.08, 8), iron, side * 0.455, 0.56, 0.05); // dame de nage
    const fork = add(new THREE.TorusGeometry(0.032, 0.008, 8, 16, Math.PI), iron, side * 0.46, 0.625, 0.05); fork.rotation.set(0, Math.PI / 2, Math.PI);
    const pivot = new THREE.Group(); pivot.position.set(side * 0.46, 0.62, 0.05); pivot.rotation.order = 'YXZ';
    const blade = oar.scene.clone(true); blade.scale.setScalar(0.88); blade.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.position.y -= 0.06; } });
    const roll = new THREE.Group(); roll.position.z = 0.5; roll.add(blade); pivot.add(roll); group.add(pivot);
    return { side, pivot, roll };
  });
  return { group, oars, materials: [...hullMats, oarMat, wood], hullGeos };
}
const GRIP = 0.34; // du tolet à la poignée
function animateOars(dt) {
  const { boat, boatView } = S, rowing = S.aboard && S.fishing.state === 'idle';
  for (const o of boatView.oars) {
    if (!S.aboard) { // personne à bord : rames rentrées, posées à plat sur les bancs
      o.pivot.position.set(o.side * 0.17, 0.485, -0.5); o.pivot.rotation.set(0, 0, 0, 'YXZ'); o.roll.rotation.z = 0;
      o.sweep = o.dip = undefined; o.lift = 0;
      continue;
    }
    o.pivot.position.set(o.side * 0.46, 0.62, 0.05);
    const drive = rowing ? (o.side > 0 ? boat.driveL : boat.driveR) : 0;
    const k = rowing ? smooth(0.02, 0.4, boat.effort) * Math.min(1, Math.abs(drive) * 1.4) : 0;
    const dir = Math.sign(drive) || 1, inWater = Math.max(0, Math.sin(boat.phase));
    // en pêchant, les rames traînent le long de la coque : le rameur a les mains prises
    const sweep = lerp(rowing ? -0.35 : -1.35, 0.55 * Math.cos(boat.phase) * dir, k);
    const dip = lerp(rowing ? 0.1 : 0.07, inWater > 0 ? 0.1 + 0.27 * Math.min(1, inWater * 2.2) : 0.1 - 0.06 * Math.min(1, -Math.sin(boat.phase) * 2), k);
    const ease = 1 - Math.exp(-14 * dt);
    o.sweep = o.sweep === undefined ? sweep : o.sweep + (sweep - o.sweep) * ease;
    o.dip = o.dip === undefined ? dip : o.dip + (dip - o.dip) * ease;
    // au-dessus du ponton, la pale se relève au lieu de le traverser
    o.pivot.rotation.set(o.dip, o.side * (Math.PI / 2 - o.sweep), 0, 'YXZ');
    const over = pierNearest(S.geo.pier, bladePoint(o, _a).x, _a.z).d < PIER.half + 0.2;
    o.lift = (o.lift || 0) + ((over ? 1 : 0) - (o.lift || 0)) * ease;
    o.pivot.rotation.x = lerp(o.dip, -0.16, o.lift);
    o.roll.rotation.z = (Math.PI / 2) * k * smooth(0, 0.3, inWater); // pale à la verticale pendant la passe, à plat au retour
  }
}
// Rameur et canne : ses mains tiennent les rames, la canne ou le poisson ; il se tourne sur son banc pour pêcher.
const _hands = [new THREE.Vector3(), new THREE.Vector3()], _up = new THREE.Vector3(0, 1, 0);
const FISH_HOLD = new THREE.Vector3(-0.6, 0.95, 0.3); // où le poisson est présenté (repère de la barque) : à tribord, hors du visage
function animateRower(dt, ctx) {
  const { rower, boatView, tackle, fishing: f } = S, rod = tackle.rod;
  rower.group.visible = S.aboard;
  const stow = () => { rod.position.set(-0.28, 0.485, -1.05); rod.rotation.set(Math.PI / 2, 0.11, 0, 'YXZ'); tackle.bend(0); };
  if (!S.aboard) { stow(); return; }
  const [a, b] = _hands;
  if (f.state === 'casting' || f.state === 'waiting' || f.state === 'bite' || f.state === 'reeling') {
    const yaw = S.target.off - 0.05;
    // la canne suit le buste : talon devant la poitrine, tenue à deux mains
    const turned = rower.state.yaw;
    rod.position.set(-0.07, 0.19, 0.2).applyAxisAngle(_up, turned).add(SEAT);
    rod.rotation.set(S.rod.tilt, turned, 0, 'YXZ'); tackle.bend(S.rod.flex); rod.updateMatrix();
    a.set(0, 0.07, 0).applyMatrix4(rod.matrix); b.set(0, 0.3, 0).applyMatrix4(rod.matrix);
    rower.pose(dt, a, b, yaw);
    return;
  }
  stow();
  if (f.state === 'showing' || f.state === 'releasing') {
    const half = (S.fish.len || 0.6) * 0.3;
    const holding = f.state === 'showing' && f.t > 0.35;
    if (holding) { // les deux mains sous la moitié la plus proche, le buste tourné vers le poisson
      boatView.group.worldToLocal(a.copy(S.fishPos));
      b.set(a.x, a.y - 0.07, a.z); a.set(a.x + half, a.y - 0.07, a.z);
    } else { a.set(0.16, 0.78, 0.18); b.set(-0.16, 0.78, 0.18); }
    rower.pose(dt, a, b, holding ? Math.PI + 0.6 : Math.PI);
    return;
  }
  for (const [i, o] of boatView.oars.entries()) _hands[i].set(0, 0, -GRIP).applyEuler(o.pivot.rotation).add(o.pivot.position);
  rower.pose(dt, a, b, Math.PI);
}
function bladePoint(o, out) { return out.set(0, 0, 1.25).applyEuler(o.pivot.rotation).add(o.pivot.position).applyMatrix4(S.boatView.group.matrixWorld); }

// ---------------------------------------------------------------- Son et petits effets
function sound(ctx, name, x, z, volume = 1, rate = 1) {
  const cam = ctx.camera, dx = x - cam.position.x, dz = z - cam.position.z, d = Math.hypot(dx, dz) || 1;
  const e = cam.matrixWorld.elements, pan = clamp((dx * e[0] + dz * e[2]) / d, -1, 1) * 0.8;
  ctx.audio.play?.(name, { volume, rate, pan });
}
function splash(ctx, x, z, size = 1) {
  S.ripples.add(x, z, 0.05, 0.55 * size, 1.1, 0.7);
  S.ripples.add(x, z, 0.05, 0.9 * size, 1.5, 0.45, 0.12);
  S.ripples.add(x, z, 0.05, 1.3 * size, 1.9, 0.25, 0.28);
}

// ---------------------------------------------------------------- Caméra et cabane
// Même évitement que pour la roche du désert : la caméra monte en se rapprochant de la voiture, puis redescend en douceur.
function keepCameraOut(dt, ctx) {
  const { camera, car } = ctx, at = camera.position;
  // module qui tient la caméra, ou vue du capot (solidaire de la voiture) : on n'y touche pas
  if (ctx.state.cameraOverride || Math.hypot(at.x - car.x, at.z - car.z) < 3) { S.lift = 0; return; }
  const lift = (reach) => rockLift(at, car, null, (x, y, z) => cabinBlocks(S.spot, x, y, z, car, reach));
  // l'arrière visible si quelques crans suffisent ; sinon (voiture au pied du mur) au moins son milieu
  const rear = lift(2), need = rear <= 6 ? rear : lift(0);
  S.lift = need >= S.lift ? need : Math.max(need, S.lift - dt * 6);
  if (S.lift <= 0) return;
  liftCamera(at, car, S.lift, at);
  camera.lookAt(car.x + Math.sin(car.yaw) * 1.5, car.y + 1, car.z + Math.cos(car.yaw) * 1.5);
}

// ---------------------------------------------------------------- Embarquer / débarquer
function board(ctx) {
  if (S.aboard || S.trip || !canBoard(ctx.car, S.geo)) return;
  const b = S.boat;
  resetBoat(b, S.geo.mooring);
  S.aboard = true;
  ctx.state.carActive = false; ctx.state.cameraOverride = true; ctx.state.focus = S.focus;
  Object.assign(S.focus, { x: b.x, y: S.geo.WATER_Y, z: b.z });
  S.cam.yaw = b.yaw; S.cam.pos.copy(ctx.camera.position); S.cam.look.set(b.x, S.geo.WATER_Y + 0.5, b.z); S.cam.snap = ctx.reduced;
  S.rower.state.ready = false;
  sound(ctx, 'splash', b.x, b.z, 0.35, 0.9);
  splash(ctx, b.x, b.z, 1.6);
  S.ui.aboard(true, S.fishing.count);
}
function leave(ctx) {
  S.aboard = false;
  S.fishing.cancel(); hideTackle(); S.wake.clear();
  ctx.state.carActive = true; ctx.state.cameraOverride = false; ctx.state.focus = null;
  S.ui.aboard(false); S.ui.catch(null); S.ui.say(null); S.ui.fish(null); S.ui.board(null);
}
// Débarquer, d'où que ce soit : court fondu, puis barque à son amarrage et voiture garée au pied du ponton, face au lac.
function disembark(ctx) {
  const b = S.boat;
  if (!S.aboard || S.trip || S.fishing.state !== 'idle') return;
  S.trip = makeFade();
  b.vx = b.vz = b.yawRate = 0; b.effort = 0;
  S.ui.board(null); S.ui.fish(null); S.ui.say(null);
  sound(ctx, 'splash', b.x, b.z, 0.3, 1.1);
}
function blocked(ctx) {
  return (x, z) => { let hit = false; ctx.colliders.query(x, z, (c) => { if (c.r > 0 && Math.hypot(c.x - x, c.z - z) < c.r + 1.1) hit = true; }); return hit; };
}
function updateTrip(dt, ctx) {
  const step = S.trip.update(dt);
  if (step.swap) {
    leave(ctx);
    resetBoat(S.boat, S.geo.mooring);
    const spot = parkingSpot(S.geo, blocked(ctx));
    ctx.car.reset(spot.x, spot.z, spot.yaw);
    ctx.state.carActive = false; // la voiture ne repart qu'une fois l'image revenue
  }
  S.ui.fade(step.opacity);
  if (step.done) { S.trip = null; ctx.state.carActive = true; }
}
// ---------------------------------------------------------------- Pêche
function aim() { // un point d'eau libre, de préférence devant et un peu à droite
  const { boat: b, geo } = S;
  let covered = null; // à défaut d'eau libre, entre les nénuphars
  for (const dist of [6.4, 4.5, 3.2]) for (const off of [-0.32, 0.36, -0.75, 0.75, -1.5, 1.5, Math.PI]) {
    const a = b.yaw + off, x = b.x + Math.sin(a) * dist, z = b.z + Math.cos(a) * dist;
    if (geo.depth(x, z) <= 0.45 || pierNearest(geo.pier, x, z).d <= PIER.half + 0.5) continue;
    if (S.pads.clear(x, z, 0.25)) return { x, z, off };
    covered ||= { x, z, off };
  }
  return covered;
}
function hideTackle() { const t = S.tackle; t.bobber.visible = false; t.line.visible = false; S.fish.group.visible = false; S.bobGlow.visible = false; }
function handle(ctx, events) {
  const { fishing: f, ui, boat: b, target } = S, now = ctx.env.time, key = !S.coarse;
  for (const ev of events) {
    if (ev === 'cast') { S.released = false; sound(ctx, 'cast', b.x, b.z, 1); ui.say('Casting', 0.9); }
    else if (ev === 'landed') { splash(ctx, target.x, target.z, 0.45); sound(ctx, 'splash', target.x, target.z, 0.25, 1.5); ui.say('Wait for the bite', 2.5); }
    else if (ev === 'nibble') { S.nibble = now; S.ripples.add(target.x, target.z, 0.04, 0.3, 0.9, 0.45); }
    else if (ev === 'bite') { splash(ctx, target.x, target.z, 0.9); sound(ctx, 'bite', target.x, target.z, 1); ui.say(key ? 'Bite! Press F to strike' : 'Bite! Strike now', f.window); }
    else if (ev === 'early') { hideTackle(); ui.say('Too soon, nothing on the hook'); }
    else if (ev === 'missed') { hideTackle(); ui.say('It got away'); }
    else if (ev === 'moved') { hideTackle(); ui.say('Line reeled in'); }
    else if (ev === 'hooked') { splash(ctx, target.x, target.z, 0.7); sound(ctx, 'splash', target.x, target.z, 0.5); ui.say('Hooked', TIMES.reeling); }
    else if (ev === 'caught') {
      const { species, cm } = f.fish;
      showFish(species, cm);
      sound(ctx, 'catch', b.x, b.z, 0.9); splash(ctx, S.fishFrom.x, S.fishFrom.z, 0.8);
      ui.catch(`You caught a ${species.name}, ${cm} cm`, `Fish caught: ${f.count}. It goes back into the lake.`);
      ui.aboard(true, f.count);
    } else if (ev === 'release') { S.releaseFrom.copy(S.fishPos); }
    else if (ev === 'released') {
      splash(ctx, S.releaseTo.x, S.releaseTo.z, 0.8); sound(ctx, 'splash', S.releaseTo.x, S.releaseTo.z, 0.55, 1.2);
      hideTackle(); ui.catch(null); ui.say('Released', 1.4);
    }
  }
}
function pressFish(ctx) {
  if (!S.aboard || S.trip) return;
  if (S.fishing.state === 'idle') {
    if (!S.still) { S.ui.say('Stop the boat to fish'); return; }
    const t = aim();
    if (!t) { S.ui.say('No room to cast here'); return; }
    Object.assign(S.target, t);
  }
  handle(ctx, S.fishing.press());
}
function showFish(species, cm) {
  const f = S.fish;
  f.len = shownLength(cm);
  const k = f.len / f.length, colors = { Top: species.back, Bottom: species.belly, Fins: species.fins };
  for (const m of f.materials) { m.color.set(colors[m.name] || species.belly); f.tint(m); }
  f.group.visible = true; f.group.scale.set(k, k * species.deep, k);
  S.fishFrom.copy(S.tackle.bobber.position);
  S.tackle.bobber.visible = false;
}
const _a = new THREE.Vector3(), _b = new THREE.Vector3();
function animateTackle(dt, ctx, wave) {
  const { tackle, fishing: f, boat: b, target, geo, boatView } = S, W = geo.WATER_Y, t = f.t, time = ctx.env.time;
  const casting = f.state === 'casting';
  // canne : au repos, armée en arrière puis lancée, pliée quand le poisson tire (placée par animateRower)
  let tilt = 1.12, flex = 0.12;
  if (casting) tilt = t < 0.4 ? lerp(1.12, -0.55, smooth(0, 0.4, t)) : lerp(-0.55, 1.3, smooth(0.4, 0.62, t)) - 0.18 * smooth(0.62, 0.9, t);
  if (casting) flex = t < 0.4 ? -0.3 * smooth(0, 0.4, t) : 0.7 * smooth(0.4, 0.55, t) * (1 - smooth(0.6, 0.9, t));
  if (f.state === 'bite') flex = 0.55 + 0.2 * Math.sin(time * 22);
  if (f.state === 'reeling') { tilt = 0.7; flex = 1 + 0.2 * Math.sin(time * 17); }
  if (f.state === 'showing' || f.state === 'releasing') { tilt = 0.75; flex = 0.45; }
  const ease = 1 - Math.exp(-(casting ? 30 : 8) * dt);
  S.rod.tilt += (tilt - S.rod.tilt) * ease; S.rod.flex += (flex - S.rod.flex) * ease;
  if (f.state === 'idle') { tackle.line.visible = false; tackle.bobber.visible = false; S.bobGlow.visible = false; return; }
  boatView.group.updateWorldMatrix(true, true);
  const bob = tackle.bobber, level = W + wave(target.x, target.z);
  if (casting) {
    const k = clamp((t - 0.5) / (TIMES.casting - 0.5), 0, 1);
    tackle.tip.getWorldPosition(_a);
    bob.visible = t > 0.5;
    bob.position.set(lerp(_a.x, target.x, k), lerp(_a.y, level, k) + Math.sin(k * Math.PI) * 1.1, lerp(_a.z, target.z, k));
    if (bob.visible) tackle.drawLine(bob.position, 0.05, W); else tackle.line.visible = false;
  } else if (f.state === 'waiting' || f.state === 'bite') {
    const nib = clamp(1 - (time - S.nibble) / 0.35, 0, 1) * Math.sin((time - S.nibble) * 20);
    let y = level + (ctx.reduced ? 0 : Math.sin(time * 2.3) * 0.008) - Math.max(0, nib) * 0.07, x = target.x, z = target.z;
    if (f.state === 'bite') { // le bouchon plonge et tressaute
      y = level - 0.09 - 0.07 * Math.sin(time * 19); x += Math.sin(time * 13) * 0.07; z += Math.cos(time * 11) * 0.07;
      if ((S.biteRipple += dt) > 0.22) { S.biteRipple = 0; S.ripples.add(target.x, target.z, 0.1, 0.9, 0.9, 0.85); }
    }
    bob.visible = true; bob.position.set(x, y, z); bob.rotation.z = f.state === 'bite' ? Math.sin(time * 15) * 0.4 : 0;
    _b.copy(bob.position); _b.y += 0.17 * bob.scale.y;
    tackle.drawLine(_b, f.state === 'bite' ? 0.04 : 0.28, W + 0.01);
  } else if (f.state === 'reeling') {
    const k = smooth(0, TIMES.reeling, t) * 0.5;
    bob.position.set(lerp(target.x, b.x, k) + Math.sin(time * 9) * 0.18, level - 0.07, lerp(target.z, b.z, k) + Math.cos(time * 7) * 0.18);
    tackle.drawLine(bob.position, 0.02, W - 0.08); tackle.turnReel(dt * 14);
    if ((S.reelT += dt) > 0.35) { S.reelT = 0; sound(ctx, 'reel', b.x, b.z, 0.8); S.ripples.add(bob.position.x, bob.position.z, 0.08, 0.55, 1, 0.5); }
  } else { // poisson montré puis relâché
    const fx = Math.sin(b.yaw), fz = Math.cos(b.yaw), rx = -fz, rz = fx; // droite de la barque
    const pos = S.fishPos, cam = ctx.camera.matrixWorld.elements;
    if (f.state === 'showing') { // présenté à bout de bras, tout près
      const k = smooth(0, 0.7, t);
      boatView.group.localToWorld(_a.copy(FISH_HOLD));
      pos.lerpVectors(S.fishFrom, _a, k); pos.y += Math.sin(k * Math.PI) * 0.7;
      S.releaseTo.set(b.x + fx * 0.2 + rx * 1.15, W, b.z + fz * 0.2 + rz * 1.15);
      S.releaseFrom.copy(pos);
    } else {
      const k = clamp(t / TIMES.releasing, 0, 1);
      pos.lerpVectors(S.releaseFrom, S.releaseTo, k); pos.y += Math.sin(k * Math.PI) * 0.45; pos.y -= 0.12 * smooth(0.85, 1, k);
    }
    const g = S.fish.group;
    g.position.copy(pos);
    g.rotation.set(f.state === 'releasing' ? 1.0 * smooth(0.15, 0.8, t / TIMES.releasing) : -0.1, Math.atan2(cam[0], cam[2]), 0, 'YXZ'); // de profil, face à la caméra
    S.fish.mixer.update(dt * (f.state === 'showing' ? 1.4 : 2.2));
    tackle.line.visible = false; S.bobGlow.visible = false;
  }
  if (tackle.bobber.visible) { S.bobGlow.visible = ctx.sky.nightness > 0.03; S.bobGlow.position.copy(tackle.bobber.position); S.bobGlow.position.y += 0.17 * tackle.bobber.scale.y; }
  else S.bobGlow.visible = false;
}

// ---------------------------------------------------------------- Caméra de la barque
function followCamera(dt, ctx) {
  const { cam, boat: b, geo, fishing: f, target } = S, camera = ctx.camera;
  const portrait = camera.aspect < 0.9;
  let d = b.yaw - cam.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); cam.yaw += d * (1 - Math.exp(-2.2 * dt));
  const showing = f.state === 'showing' || f.state === 'releasing';
  const dist = (portrait ? 7.4 : 5.9) - (showing ? (portrait ? 3 : 2.5) : 0), high = (portrait ? 3.9 : 2.7) - (showing ? (portrait ? 1.6 : 1) : 0);
  const fx = Math.sin(cam.yaw), fz = Math.cos(cam.yaw);
  _a.set(b.x - fx * dist, geo.WATER_Y + high, b.z - fz * dist);
  _a.y = Math.max(_a.y, geo.height(_a.x, _a.z) + 0.9);
  _b.set(b.x + fx * 1.8, geo.WATER_Y + (portrait ? -0.5 : 0.4), b.z + fz * 1.8);
  if (showing) _b.set(b.x + fx * 0.3, geo.WATER_Y + (portrait ? 0.45 : 0.85), b.z + fz * 0.3);
  else if (f.state !== 'idle') { _b.x = lerp(b.x, target.x, 0.5); _b.z = lerp(b.z, target.z, 0.5); }
  if (cam.snap) { cam.pos.copy(_a); cam.look.copy(_b); cam.snap = false; }
  cam.pos.lerp(_a, 1 - Math.exp(-4.5 * dt)); cam.look.lerp(_b, 1 - Math.exp(-3.5 * dt));
  camera.position.copy(cam.pos); camera.position.y = Math.max(camera.position.y, geo.height(cam.pos.x, cam.pos.z) + 0.7);
  camera.lookAt(cam.look); camera.updateMatrixWorld();
}

// Remplace les matières PBR d'un modèle par des matières mates (lake-build.js), une par matière d'origine.
function matte(root, veil, color) {
  const done = new Map();
  root.traverse((o) => {
    if (!o.isMesh || !o.material.isMeshStandardMaterial) return;
    const old = o.material;
    if (!done.has(old)) {
      const m = matteMaterial(old, veil);
      if (color) m.color.set(color);
      done.set(old, m);
      old.dispose();
    }
    o.material = done.get(old);
  });
}

// Modèle de décor manquant : un maillage sans sommet, à la place du glTF.
function placeholder() {
  const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([], 3)), scene = new THREE.Group();
  scene.add(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial()));
  return { scene, animations: [] };
}

// ---------------------------------------------------------------- Module
export default {
  name: 'lake',
  async init(ctx) {
    const geo = makeGeography(ctx.terrain), root = new THREE.Group(); root.name = 'lake';
    // Barque, rames et ponton sont indispensables (sans eux, le module est écarté) ; le reste du décor peut manquer.
    const [hull, oar, pier, reeds, fishGltf] = await Promise.all(
      ['barque', 'rame', 'ponton', 'roseaux', 'poisson-1'].map((n, i) => {
        const file = ctx.loadGLTF(`models/${n}.glb`);
        return i < 3 ? file : file.catch((e) => { console.warn('lake model', n, e); return placeholder(); });
      }),
    );
    const owned = [], keep = (x) => { owned.push(x); return x; };
    // Ponton et roseaux sont mats : éclairage de Lambert, relief gardé (le PBR du glTF coûtait près d'une milliseconde par image en
    // barque, où le ponton remplit l'écran). Son léger voile de reflets est rendu à la couleur : ponton gris, roseaux non criards.
    matte(pier.scene, 'diffuseColor.rgb = diffuseColor.rgb * 1.07 + vec3(0.0095, 0.0115, 0.0140);');
    matte(reeds.scene, 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1))), 0.24);', '#94a876');
    const pierView = makePier(geo, pier), reedMesh = makeReeds(geo, reeds), pads = makePads(geo, padLayout(geo)), ripples = makeRipples(geo), birds = makeBirds(geo, { reduced: ctx.reduced });
    const boatView = buildBoat(hull, oar, keep), tackle = makeTackle(), coarse = matchMedia('(pointer: coarse)').matches;
    const rower = makeRower(), wake = makeWake(geo), waterline = makeWaterline(geo, waterlineOutline(boatView.hullGeos, BOAT.draft)), night = makeNight();
    const spot = cabinSpot(geo), banks = shoreLayout(geo, spot), shore = makeShore(banks), cabin = makeCabin(geo, spot, night);
    const boulders = makeBoulders(banks.boulders);
    shore.group.add(boulders.group); // masqués avec les rives
    // ronds (et petit bruit) des poissons qui sautent et des grenouilles qui plongent
    const life = makeLife(geo, pads, {
      reduced: ctx.reduced,
      splash: (x, z, size, down) => {
        splash(ctx, x, z, size);
        const d = Math.hypot(x - ctx.camera.position.x, z - ctx.camera.position.z);
        if (down && d < 22) sound(ctx, 'splash', x, z, 0.22 * (1 - d / 22), 1.7);
      },
    });
    rower.group.visible = false;
    boatView.group.add(tackle.rod, rower.group);
    tackle.bobber.scale.setScalar(coarse ? 2.4 : 1.8); // plus gros que nature : il doit se lire à six mètres, même sur un téléphone

    // poisson montré à la prise : un seul modèle (silhouette allongée), couleurs et hauteur selon l'espèce
    const fish = { group: new THREE.Group(), length: 0.49, len: 0.6, mixer: new THREE.AnimationMixer(fishGltf.scene), materials: [] };
    fishGltf.scene.position.y -= 0.08; fish.group.add(fishGltf.scene); fish.group.visible = false;
    fishGltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      o.frustumCulled = false;
      const m = o.material;
      Object.assign(m, { transparent: false, opacity: 1, depthWrite: true, roughness: 0.5, metalness: 0, envMapIntensity: 0.35 });
      if (!fish.materials.includes(m)) fish.materials.push(m);
    });
    // un œil de chaque côté : sans lui, la silhouette ne se lit pas comme un poisson (tête vers +z)
    const eyeGeo = keep(new THREE.SphereGeometry(0.014, 10, 8)), pupilGeo = keep(new THREE.SphereGeometry(0.008, 8, 6));
    const eyeMat = keep(new THREE.MeshBasicMaterial({ color: '#c9b36a' })), pupilMat = keep(new THREE.MeshBasicMaterial({ color: '#0a0a0a' }));
    for (const side of [1, -1]) {
      const eye = new THREE.Mesh(eyeGeo, eyeMat), pupil = new THREE.Mesh(pupilGeo, pupilMat);
      eye.position.set(side * 0.022, 0.012, 0.17); eye.scale.x = 0.5; pupil.position.set(side * 0.029, 0.012, 0.172); pupil.scale.x = 0.5;
      fish.group.add(eye, pupil);
    }
    // un fond d'émissif pour que la couleur reste franche à contre-jour ; plus fort sous la lanterne
    fish.tint = (m) => m.emissive.copy(m.color).multiplyScalar(0.14 + 0.3 * Math.max(0, ctx.sky?.nightness || 0));
    if (fishGltf.animations[0]) fish.mixer.clipAction(fishGltf.animations[0]).play();

    // nuit : lanternes à la poupe et au bout du ponton, flaques de lumière, matières qui les reçoivent
    const end = PIER.module / 2 + 2 * PIER.step + 1.37, deck = geo.WATER_Y + 0.32;
    const at = (s, side) => [geo.pier.x + geo.pier.dx * s + geo.pier.dz * side, geo.pier.z + geo.pier.dz * s - geo.pier.dx * side];
    const pierLantern = night.lantern(1.55, 0.035), [lx, lz] = at(end, 1.0), pierPool = night.pool(2.6, 0.4), pierWater = night.pool(3.4, 0.2);
    pierLantern.position.set(lx, geo.WATER_Y - 0.1, lz);
    pierPool.position.set(...[at(end - 0.8, 0)[0], deck + 0.03, at(end - 0.8, 0)[1]]);
    pierWater.position.set(...[at(end + 0.6, 0)[0], geo.WATER_Y + 0.06, at(end + 0.6, 0)[1]]);
    const boatLantern = night.lantern(0.32), boatPool = night.pool(3.2, 0.24);
    boatLantern.position.set(0, 0.44, -1.32); boatView.group.add(boatLantern);
    const bobGlow = night.halo(coarse ? 0.75 : 0.55, '#ffe27a', 0.95);
    for (const m of boatView.materials) night.lit(m, 0.55);
    night.lit(rower.material, 0.45);
    const seen = new Set();
    pierView.traverse((o) => { if (o.isMesh && !seen.has(o.material)) { seen.add(o.material); night.lit(o.material, 0.4); } });
    tackle.bobber.traverse((o) => { if (o.isMesh) night.lit(o.material, 1.1); });

    // amarre : du poteau du ponton à l'étrave
    const ropeGeo = keep(new THREE.BufferGeometry()); ropeGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(14 * 3), 3));
    const rope = new THREE.Line(ropeGeo, keep(new THREE.LineBasicMaterial({ color: '#c9b68a' }))); rope.frustumCulled = false;

    root.add(pierView, reedMesh, pads.group, shore.group, cabin.group, life.group, ripples.mesh, wake.mesh, waterline.mesh, birds.group, boatView.group, tackle.bobber, tackle.line, rope, fish.group, pierLantern, pierPool, pierWater, boatPool, bobGlow);
    ctx.scene.add(root);
    for (const [x, z, r] of pierColliders(geo)) ctx.colliders.add(x, z, r, 'dock', -1);
    // cabane et gros rochers de rive : obstacles pour la voiture, avec leur hauteur (un saut passe au-dessus)
    const solids = [...spot.circles, ...banks.boulders];
    for (const o of solids) ctx.colliders.add(o.x, o.z, o.r, 'lake-solid', -1, o.h);

    S = {
      geo, root, pierView, reedMesh, pads, ripples, birds, boatView, tackle, fish, rope, owned, coarse,
      shore, boulders, mossy: false, cabin, spot, lift: 0, life, solids, tier: -1, view: new THREE.Vector3(),
      rower, wake, waterline, night, boatPool, bobGlow, trip: null,
      beam: 1, headlights: ctx.scene.children.filter((o) => o.isSpotLight && o.color.getHex() === 0xfff0d0), // créés par main.js
      boat: makeBoat(geo.mooring), aboard: false, still: true,
      fishing: makeFishing({ window: coarse ? 1.6 : 1.25 }), target: { x: 0, z: 0, off: -0.2 },
      rod: { tilt: 1.12, flex: 0.12 }, nibble: -9, biteRipple: 0, reelT: 0, stroke: -1, ambience: -1, time: 0,
      focus: { x: 0, y: 0, z: 0 }, fishPos: new THREE.Vector3(), fishFrom: new THREE.Vector3(), releaseFrom: new THREE.Vector3(), releaseTo: new THREE.Vector3(),
      cam: { yaw: 0, pos: new THREE.Vector3(), look: new THREE.Vector3(), snap: false },
    };
    // bouton retour sourd juste après une pêche : un toucher parti en retard ne doit pas faire quitter la barque (la touche E reste active)
    S.ui = makeUI({ coarse, onBoard: () => { if (!S.aboard) board(ctx); else if (!S.fishing.justEnded()) disembark(ctx); }, onFish: () => pressFish(ctx) });
    S.onKey = (e) => {
      if (!S || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.code === 'KeyE') { if (S.aboard) disembark(ctx); else board(ctx); }
      else if (e.code === 'KeyF') pressFish(ctx);
    };
    addEventListener('keydown', S.onKey);
    const sight = new THREE.Frustum(), proj = new THREE.Matrix4(), ball = new THREE.Sphere(new THREE.Vector3(), 1);
    S.clearForBird = (x, z, patient) => {
      if (Math.hypot(x - ctx.car.x, z - ctx.car.z) < 28) return false;
      if (!patient) return true;
      sight.setFromProjectionMatrix(proj.multiplyMatrices(ctx.camera.projectionMatrix, ctx.camera.matrixWorldInverse));
      ball.center.set(x, geo.WATER_Y + 0.3, z);
      return !sight.intersectsSphere(ball);
    };
    ctx.on('horn', ({ x, z }) => { S?.birds.startle(x, z, 45); }); // klaxon : canards et cygnes s'éloignent
    ctx.on('reset', () => { // R : à terre, barque au ponton
      if (!S) return;
      if (S.trip) { S.trip = null; S.ui.fade(0); ctx.state.carActive = true; }
      if (S.aboard) leave(ctx); else S.ui.say(null);
      resetBoat(S.boat, S.geo.mooring);
    });
    placeBoat(ctx, () => 0);
  },

  update(dt, ctx) {
    if (!S) return;
    const { geo, boat: b, ui } = S, { LAKE, WATER_Y } = geo, time = (S.time += dt), wave = (x, z) => waveHeight(x, z, ctx.env.time);
    if (S.trip) updateTrip(dt, ctx);
    keepCameraOut(dt, ctx);
    const at = S.aboard ? b : ctx.car, far = Math.hypot(at.x - LAKE.x, at.z - LAKE.z);
    const near = Math.hypot(ctx.camera.position.x - LAKE.x, ctx.camera.position.z - LAKE.z);
    const level = clamp(1 - (far - LAKE.r) / 55, 0, 1);
    if (Math.abs(level - S.ambience) > 0.02 || (level === 0 && S.ambience !== 0)) { S.ambience = level; ctx.audio.ambience?.('lake', level); }
    S.root.visible = Math.min(far, near) < SEE;
    if (!S.mossy) S.mossy = S.boulders.adopt(mossySources(ctx.scene.getObjectByName('rocks'))); // arrivent après le démarrage
    const span = Math.min(far, near);
    S.pads.group.visible = S.shore.group.visible = span < FLORA;
    S.life.group.visible = span < FLORA;
    if (S.tier !== ctx.tierIndex) { S.tier = ctx.tierIndex; for (const part of [S.pads, S.shore, S.life]) part.setLevel(S.tier); }
    ui.update(dt);
    S.birds.revive(dt, S.clearForBird); // avant le gel au loin : les disparus reviennent même quand on est parti
    if (!S.aboard) {
      ui.board(!S.trip && S.root.visible && canBoard(ctx.car, geo) ? 'Board' : null);
      if (!S.root.visible || far > LIVE) return;
    }

    if (S.aboard && !S.trip) {
      const inp = ctx.rawInp, fwd = inp.throttle - inp.brake, rowing = Math.abs(fwd) + Math.abs(inp.steer) > 0.15;
      stepBoat(b, { fwd, turn: inp.steer, hold: inp.hand }, dt, geo);
      S.still = !rowing && Math.hypot(b.vx, b.vz) < STILL_SPEED;
      if (b.bumped > 0.5) { sound(ctx, 'splash', b.x, b.z, clamp(b.bumped / 3, 0.1, 0.5), 0.8); splash(ctx, b.x, b.z, 1.4); }
      handle(ctx, S.fishing.update(dt, S.still));
    }
    placeBoat(ctx, wave);
    animateOars(dt);
    S.boatView.group.updateWorldMatrix(true, true);
    animateRower(dt, ctx);

    let stern = null;
    if (S.aboard) {
      S.boatView.group.updateWorldMatrix(true, true);
      // coups de rame : son et ronds quand les pales entrent dans l'eau
      const cycle = Math.floor(b.phase / (Math.PI * 2));
      if (b.effort > 0.35 && cycle !== S.stroke && Math.sin(b.phase) > 0.45) {
        S.stroke = cycle; sound(ctx, 'paddle', b.x, b.z, 0.4 + 0.5 * b.effort, 0.95);
        for (const o of S.boatView.oars) if (Math.abs(o.side > 0 ? b.driveL : b.driveR) > 0.2) { bladePoint(o, _a); S.ripples.add(_a.x, _a.z, 0.06, 0.42, 1.1, 0.2); }
      }
      const v = Math.hypot(b.vx, b.vz), way = b.speed >= 0 ? 1 : -1, fx = Math.sin(b.yaw) * way, fz = Math.cos(b.yaw) * way; // sillage
      stern = { x: b.x - fx * 1.45, z: b.z - fz * 1.45, dx: v > 0.2 ? b.vx / v : fx, dz: v > 0.2 ? b.vz / v : fz, strength: clamp((v - 0.25) / 2, 0, 1) * 0.24 };
      Object.assign(S.focus, { x: b.x, y: WATER_Y, z: b.z });
      followCamera(dt, ctx);
      const f = S.fishing.state;
      ui.board(f === 'idle' && !S.trip ? (nearPier(b, geo) ? 'Step ashore' : 'Back to pier') : null);
      ui.help(f === 'idle');
      ui.fish(S.trip ? null : f === 'idle' ? (S.still ? 'Cast' : null) : f === 'waiting' ? 'Reel in' : f === 'bite' ? 'Strike' : f === 'showing' ? 'Release' : null, f === 'bite');
    } else ui.fish(null);

    animateTackle(dt, ctx, wave);
    S.wake.update(dt, stern, wave);
    S.waterline.update(b, wave);
    const boatNear = Math.hypot(b.x - LAKE.x, b.z - LAKE.z) < LAKE.r + 4;
    // la voiture dans les hauts-fonds : l'oiseau touché éclate
    if (!S.aboard && ctx.pop && fastEnough(ctx.car) && !over(ctx.car, WATER_Y)) {
      const hit = S.birds.hit(ctx.car);
      if (hit) ctx.pop(hit.name, hit.x, WATER_Y + 0.25, hit.z);
    }
    S.birds.update(dt, time, boatNear && S.aboard ? b : null, wave, {
      call: (bird) => { const d = Math.hypot(bird.x - ctx.camera.position.x, bird.z - ctx.camera.position.z); if (d < 40) sound(ctx, bird.k.sound, bird.x, bird.z, clamp(1 - d / 40, 0.1, 1), bird.name === 'hen' ? 1.08 : 1); },
      wake: (bird) => { const big = bird.name === 'swan' ? 1.8 : 1; S.ripples.add(bird.x - Math.sin(bird.yaw) * 0.25 * big, bird.z - Math.cos(bird.yaw) * 0.25 * big, 0.08 * big, 0.45 * big, 1.5, clamp(bird.speed, 0.15, 0.6) * 0.5, 0, 1.4, bird.yaw); },
    });
    S.pads.update(dt, b, wave, !ctx.reduced);
    const day = ctx.sky.daylight;
    ctx.camera.getWorldDirection(S.view);
    // le joueur au bord de l'eau (ou sur l'eau) : les poissons sautent devant lui, depuis la barque ou le bout du ponton
    const by = S.aboard ? b : Math.hypot(ctx.car.x - geo.pier.x, ctx.car.z - geo.pier.z) < 22 ? { x: geo.pier.x + geo.pier.dx * PIER.len, z: geo.pier.z + geo.pier.dz * PIER.len } : null;
    S.life.update(dt, {
      focus: by, view: S.view, boat: boatNear && S.aboard ? b : null, wave, time: ctx.env.time, close: span < CLOSE,
      daylight: day, nightness: ctx.sky.nightness,
    });
    S.cabin.update(ctx.sky.nightness);
    S.ripples.color.copy(ctx.sky.horizon).lerp(_white, 0.45 * day).multiplyScalar(0.5 + 0.6 * day).addScalar(0.04);
    S.ripples.update(dt, wave);
    S.wake.color.copy(S.ripples.color); S.waterline.color.setScalar(0.12 + 0.8 * day);
    S.boatPool.position.set(b.x - Math.sin(b.yaw) * 0.9, WATER_Y + wave(b.x, b.z) + 0.04, b.z - Math.cos(b.yaw) * 0.9);
    S.night.update(ctx.sky.nightness);
    // Phares (réglés par main.js à chaque image, avant les modules) : éteints quand on est dans la barque, en veilleuse quand la
    // voiture est arrêtée près du ponton. Tournés vers le lac, à pleine puissance ils noyaient le ponton et la barque en blanc.
    const parkedByPier = !S.aboard && Math.abs(ctx.car.speed) < 3 && pierNearest(geo.pier, ctx.car.x, ctx.car.z).d < 11;
    S.beam += ((S.aboard ? 0 : parkedByPier ? 0.06 : 1) - S.beam) * (1 - Math.exp(-4 * dt));
    if (S.aboard) S.beam = 0;
    for (const spot of S.headlights) spot.intensity *= S.beam;
  },

  dispose(ctx) {
    if (!S) return;
    if (S.aboard) leave(ctx);
    if (S.trip) { S.trip = null; ctx.state.carActive = true; }
    removeEventListener('keydown', S.onKey);
    ctx.audio.ambience?.('lake', 0);
    ctx.scene.remove(S.root);
    for (const [x, z] of pierColliders(S.geo)) ctx.colliders.query(x, z, (c) => { if (c.kind === 'dock') c.r = -2; }); // rayon neutre : plus de collision
    for (const o of S.solids) ctx.colliders.query(o.x, o.z, (c) => { if (c.kind === 'lake-solid') c.r = -2; });
    const gone = new Set();
    S.boulders.dispose(); // d'abord : géométries et textures des rochers sont celles du monde, à ne pas libérer
    S.root.traverse((o) => {
      if (o.geometry) gone.add(o.geometry);
      for (const m of [].concat(o.material || [])) { gone.add(m); if (m.map) gone.add(m.map); if (m.normalMap) gone.add(m.normalMap); }
    });
    for (const x of gone) x.dispose();
    for (const x of S.owned) x.dispose();
    S.birds.dispose(); S.pads.dispose(); S.ripples.dispose(); S.tackle.dispose(); S.ui.dispose();
    S.rower.dispose(); S.wake.dispose(); S.waterline.dispose(); S.night.dispose();
    S.shore.dispose(); S.cabin.dispose(); S.life.dispose();
    S = null;
  },
};
const _white = new THREE.Color(1, 1, 1);

function placeBoat(ctx, wave) {
  const { boat: b, geo, boatView, rope } = S, m = geo.mooring;
  // la barque suit la houle (hauteur, tangage, roulis) ; en mouvement réduit l'eau est immobile et la coque aussi
  const still = ctx.reduced ? 0 : 1, fx = Math.sin(b.yaw), fz = Math.cos(b.yaw);
  const bow = wave(b.x + fx * 1.2, b.z + fz * 1.2), stern = wave(b.x - fx * 1.2, b.z - fz * 1.2), port = wave(b.x + fz * 0.45, b.z - fx * 0.45), starboard = wave(b.x - fz * 0.45, b.z + fx * 0.45);
  boatView.group.position.set(b.x, geo.WATER_Y + wave(b.x, b.z) - BOAT.draft, b.z);
  boatView.group.rotation.set(Math.atan2(stern - bow, 2.4) + still * Math.sin(b.phase) * 0.008 * b.effort, b.yaw, Math.atan2(port - starboard, 0.9) - still * b.yawRate * 0.025, 'YXZ');
  const moored = !S.aboard && Math.hypot(m.x - b.x, m.z - b.z) < 0.6;
  rope.visible = moored;
  if (moored) {
    const post = { x: geo.pier.x + geo.pier.dx * (PIER.module / 2 + 2 * PIER.step + 1.37) - geo.pier.dz * 1.0, z: geo.pier.z + geo.pier.dz * (PIER.module / 2 + 2 * PIER.step + 1.37) + geo.pier.dx * 1.0 };
    const bx = b.x + Math.sin(b.yaw) * 1.5, bz = b.z + Math.cos(b.yaw) * 1.5, by = boatView.group.position.y + 0.52, a = rope.geometry.attributes.position;
    for (let i = 0; i < 14; i++) { const t = i / 13; a.setXYZ(i, lerp(post.x, bx, t), lerp(geo.WATER_Y + 0.5, by, t) - Math.sin(t * Math.PI) * 0.2, lerp(post.z, bz, t)); }
    a.needsUpdate = true;
  }
}
