// node --test src/features/*.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import * as terrain from '../terrain.js';
import { Grid } from '../collide.js';
import { makeGeography, parkingSpot, canBoard, pierNearest, PIER, BOAT } from './lake-logic.js';
import { cabinSpot, padLayout, shoreLayout, pierPoint, pierCoords, inBoatLane, insideCabin, cabinBlocks, CABIN, SECTORS } from './lake-layout.js';
import { rockLift, liftCamera } from './desert-sites.js';

const geo = makeGeography(terrain), cabin = cabinSpot(geo), pads = padLayout(geo), shore = shoreLayout(geo, cabin);
const solids = [...cabin.circles, ...shore.boulders];

test('repère du ponton : aller et retour ; la barque est à l\'est, la cabane à l\'ouest', () => {
  const p = pierPoint(geo, 3, 2), back = pierCoords(geo, p.x, p.z);
  assert.ok(Math.abs(back.s - 3) < 1e-9 && Math.abs(back.side - 2) < 1e-9);
  assert.ok(pierCoords(geo, geo.mooring.x, geo.mooring.z).side < 0);
  assert.ok(pierCoords(geo, cabin.x, cabin.z).side > 0);
});

test('la cabane est au sec, hors des chemins et des couloirs de saut, près du ponton', () => {
  assert.ok(cabin.floor > geo.WATER_Y + 0.1);
  assert.ok(Math.hypot(cabin.x - geo.pier.x, cabin.z - geo.pier.z) < 12);
  for (const c of cabin.circles) {
    assert.ok(geo.depth(c.x, c.z) < 0, 'les pieds au sec');
    assert.ok(terrain.pathDistance(c.x, c.z) > c.r + 2);
    if (c.r > 1) assert.ok(!terrain.jumpZone(c.x, c.z, c.r)); // la terrasse touche la toute fin (79 m) d'un couloir de saut
    assert.ok(c.h > 2.5);
  }
});

test('cabane et rochers ne gênent ni la place au ponton, ni l\'embarquement', () => {
  const grid = new Grid(12);
  for (const o of solids) grid.add(o.x, o.z, o.r, 'lake-solid', -1, o.h);
  const blocked = (x, z) => { let hit = false; grid.query(x, z, (c) => { if (Math.hypot(c.x - x, c.z - z) < c.r + 1.1) hit = true; }); return hit; };
  const spot = parkingSpot(geo, blocked);
  assert.deepEqual(spot, parkingSpot(geo), 'la place habituelle reste libre');
  assert.ok(canBoard({ ...spot, speed: 0 }, geo));
});

test('gros rochers : loin du ponton, des chemins et des sauts, hors de l\'eau navigable', () => {
  assert.ok(shore.boulders.length >= 12);
  for (const o of shore.boulders) {
    assert.ok(pierNearest(geo.pier, o.x, o.z).d > 5);
    assert.ok(terrain.pathDistance(o.x, o.z) > o.r + 3);
    assert.ok(!terrain.jumpZone(o.x, o.z, o.r));
    assert.ok(geo.depth(o.x, o.z) < BOAT.minDepth, 'la barque ne peut pas les traverser');
    assert.ok(o.h > 0 && o.r > 0);
  }
});

test('nénuphars : dans l\'eau, jamais sur le ponton ni sur le départ de la barque, en grandes nappes près du ponton', () => {
  assert.ok(pads.length > 400 && pads.length < 700);
  for (const p of pads) {
    assert.ok(geo.depth(p.x, p.z) >= 0.2);
    assert.ok(pierNearest(geo.pier, p.x, p.z).d >= PIER.half + 0.7);
    assert.ok(!inBoatLane(geo, p.x, p.z, p.s));
  }
  assert.ok(pads.filter((p) => p.near).length > 200);
  assert.ok(pads.filter((p) => p.flower).length > 40);
  // la liste est mélangée : sa première moitié garde des feuilles près du ponton comme au loin
  const half = pads.slice(0, pads.length >> 1);
  assert.ok(half.some((p) => p.near) && half.some((p) => !p.near));
});

test('rives : massettes les pieds dans l\'eau, accès au ponton dégagé, secteurs et couches valides', () => {
  assert.ok(shore.cattails.length > 40 && shore.tufts.length > 250);
  for (const c of shore.cattails) {
    assert.ok(geo.depth(c.x, c.z) > -0.1 && geo.depth(c.x, c.z) < 0.6);
    assert.ok(pierNearest(geo.pier, c.x, c.z).d > PIER.half + 1.5);
    assert.ok(!inBoatLane(geo, c.x, c.z));
  }
  for (const list of Object.values(shore)) for (const it of list) assert.ok(it.sector >= 0 && it.sector < SECTORS && [0, 1, 2].includes(it.layer));
});

// Pose de poursuite comme dans main.js ; tall : 0 en paysage, 0,54 sur un téléphone debout.
const chase = (x, z, yaw, tall) => {
  const car = { x, y: terrain.height(x, z), z }, d = 7.4 * (1 + 0.5 * tall), ax = x - Math.sin(yaw) * d, az = z - Math.cos(yaw) * d;
  return { car, at: { x: ax, y: Math.max(car.y + 2.8 + 2.2 * tall, terrain.height(ax, az) + 1.2), z: az } };
};

test('la caméra sort de la boîte de la cabane et voit la voiture, en paysage et en portrait', () => {
  assert.ok(insideCabin(cabin, cabin.x, cabin.floor + CABIN.wall, cabin.z));
  assert.ok(!insideCabin(cabin, cabin.x, cabin.floor + CABIN.roof + 1, cabin.z));
  let lifted = 0;
  for (const tall of [0, 0.54]) for (let x = -114; x <= -97; x += 1) for (let z = -3; z <= 15; z += 1) for (let yaw = 0; yaw < 6.28; yaw += 0.2) {
    if (cabin.circles.some((c) => [1.35, 0, -1.3].some((o) => Math.hypot(x + Math.sin(yaw) * o - c.x, z + Math.cos(yaw) * o - c.z) < c.r + 0.95))) continue;
    const { car, at } = chase(x, z, yaw, tall), inside = (a, b, c) => cabinBlocks(cabin, a, b, c, car);
    const lift = rockLift(at, car, null, inside), p = liftCamera(at, car, lift);
    assert.ok(!inside(p.x, p.y, p.z), `${x},${z},${yaw.toFixed(1)}`);
    if (lift) lifted++;
  }
  assert.ok(lifted > 0);
  const { car, at } = chase(-103.7, 8.2, 1.05, 0); // pose signalée
  assert.ok(rockLift(at, car, null, (a, b, c) => cabinBlocks(cabin, a, b, c, car)) > 0);
});

test('la terrasse, les tonneaux et le séchoir à filet arrêtent la voiture', () => {
  const hit = (lx, lz) => { const q = cabin.world(lx, lz); return cabin.circles.some((c) => Math.hypot(q.x - c.x, q.z - c.z) < c.r + 0.2); };
  for (let lx = -1.6; lx <= 1.6; lx += 0.2) assert.ok(hit(lx, 1.6) && hit(lx * 0.95, 1.9), `terrasse ${lx.toFixed(1)}`);
  for (const [lx, lz] of [[1.84, 0.7], [1.8, 0.16], [2.45, -1.05], [2.45, 0]]) assert.ok(hit(lx, lz), `${lx},${lz}`);
});
