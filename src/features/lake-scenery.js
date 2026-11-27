// Lac : ponton, roseaux, nénuphars (instanciés) et ronds dans l'eau.
import * as THREE from 'three';
import { PIER, pierNearest } from './lake-logic.js';

function rng(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
const meshes = (gltf) => { const out = []; gltf.scene.traverse((o) => { if (o.isMesh) out.push(o); }); return out; };

export function makePier(geo, gltf) {
  const group = new THREE.Group(); group.name = 'lake-pier';
  const deck = geo.WATER_Y + 0.32;
  for (let i = 0; i < 3; i++) {
    const m = gltf.scene.clone(true), s = PIER.module / 2 + i * PIER.step;
    m.position.set(geo.pier.x + geo.pier.dx * s, deck - 3.6 - i * 0.002, geo.pier.z + geo.pier.dz * s);
    m.rotation.y = geo.pier.yaw + Math.PI; // la paire de poteaux du module passe côté large
    m.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    group.add(m);
  }
  return group;
}
// Cercles de collision pour la voiture : pied du ponton et poteaux.
export function pierColliders(geo) {
  const { x, z, dx, dz } = geo.pier, out = [];
  const at = (s, side, r) => out.push([x + dx * s + dz * side, z + dz * s - dx * side, r]);
  for (const side of [-0.85, 0, 0.85]) at(0.3, side, 0.35);
  for (let i = 0; i < 3; i++) for (const side of [-1, 1]) at(PIER.module / 2 + i * PIER.step + 1.37, side, 0.15);
  return out;
}

function instanced(source, list, bounds) {
  const m = new THREE.InstancedMesh(source.geometry, source.material, list.length), mat = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3();
  list.forEach((it, i) => { mat.compose(p.set(it.x, it.y, it.z), q.setFromAxisAngle(up, it.a), s.set(it.s, it.sy ?? it.s, it.s)); m.setMatrixAt(i, mat); });
  m.boundingSphere = bounds; m.receiveShadow = true;
  return m;
}

export function makeReeds(geo, gltf) {
  const r = rng(41), list = [], { LAKE } = geo;
  for (let clump = 0; clump < 34; clump++) {
    const a = (clump / 34) * Math.PI * 2 + (r() - 0.5) * 0.12;
    if (Math.abs(Math.atan2(Math.sin(a - PIER.angle), Math.cos(a - PIER.angle))) < 0.36) continue; // l'accès au ponton reste dégagé
    const n = 2 + Math.floor(r() * 6), base = geo.shoreR(a) - 1.6; // les pieds dans l'eau peu profonde
    for (let i = 0; i < n; i++) {
      const aa = a + (r() - 0.5) * 0.09, d = base + (r() - 0.5) * 3, x = LAKE.x + Math.cos(aa) * d, z = LAKE.z + Math.sin(aa) * d;
      if (geo.depth(x, z) > 0.75) continue;
      list.push({ x, z, y: geo.height(x, z) - 0.1, a: r() * 6.28, s: 0.8 + r() * 0.5, sy: 0.75 + r() * 0.45 });
    }
  }
  const mesh = instanced(meshes(gltf)[0], list, new THREE.Sphere(new THREE.Vector3(LAKE.x, geo.WATER_Y, LAKE.z), LAKE.r + 8));
  mesh.name = 'lake-reeds';
  return mesh;
}

// Nénuphars : des bancs près de la berge ; la barque les écarte, ils reviennent lentement.
export function makePads(geo, flowerGltf, leafGltf) {
  const r = rng(97), { LAKE, WATER_Y } = geo, pads = [];
  const banks = [[80, 4.5, 20], [133, 4, 18], [160, 6, 14], [215, 4.5, 20], [262, 5, 16], [312, 4.5, 18], [45, 5, 14]];
  for (const [deg, back, n] of banks) {
    const a = (deg * Math.PI) / 180, d = geo.shoreR(a) - back, cx = LAKE.x + Math.cos(a) * d, cz = LAKE.z + Math.sin(a) * d;
    for (let i = 0, placed = 0; i < n * 5 && placed < n; i++) {
      const x = cx + (r() - 0.5) * 6.5, z = cz + (r() - 0.5) * 6.5, s = 0.75 + r() * 0.6;
      if (geo.depth(x, z) < 0.25 || pierNearest(geo.pier, x, z).d < PIER.half + 3 || pads.some((p) => Math.hypot(p.x - x, p.z - z) < (p.s + s) * 0.27)) continue;
      pads.push({ x, z, hx: x, hz: z, y: WATER_Y + 0.025, a: r() * 6.28, s, flower: placed % 4 === 0 }); placed++;
    }
  }
  const bounds = new THREE.Sphere(new THREE.Vector3(LAKE.x, WATER_Y, LAKE.z), LAKE.r + 8);
  const leaves = pads.filter((p) => !p.flower), flowers = pads.filter((p) => p.flower);
  const leafMesh = instanced(meshes(leafGltf)[0], leaves, bounds);
  const flowerMeshes = meshes(flowerGltf).map((m) => instanced(m, flowers, bounds));
  const group = new THREE.Group(); group.name = 'lake-pads'; group.add(leafMesh, ...flowerMeshes);

  const mat = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3();
  const write = (mesh, i, it) => { mat.compose(p.set(it.x, it.y, it.z), q.setFromAxisAngle(up, it.a), s.setScalar(it.s)); mesh.setMatrixAt(i, mat); mesh.instanceMatrix.needsUpdate = true; };
  let settled = true;
  // boat : barque (ou null si elle est loin) ; wave : hauteur de vague ; moving : vrai si la surface bouge
  function update(dt, boat, wave, moving) {
    if (!boat && settled && !moving) return; // eau immobile et nénuphars en place : rien à faire
    settled = true;
    const fx = boat ? Math.sin(boat.yaw) : 0, fz = boat ? Math.cos(boat.yaw) : 0;
    const one = (it) => {
      let changed = false;
      if (boat && Math.abs(it.x - boat.x) < 3 && Math.abs(it.z - boat.z) < 3) {
        const t = Math.max(-1.4, Math.min(1.4, (it.x - boat.x) * fx + (it.z - boat.z) * fz));
        const dx = it.x - boat.x - fx * t, dz = it.z - boat.z - fz * t, d = Math.hypot(dx, dz), min = 0.5 + it.s * 0.3;
        if (d < min) { it.x += (dx / (d || 1)) * (min - d); it.z += (dz / (d || 1)) * (min - d); it.a += (min - d) * 0.8; changed = true; settled = false; }
      }
      const hx = it.hx - it.x, hz = it.hz - it.z;
      if (!changed && Math.abs(hx) + Math.abs(hz) > 0.02 && (!boat || Math.hypot(it.hx - boat.x, it.hz - boat.z) > 3.5)) { const k = Math.min(1, dt * 0.12); it.x += hx * k; it.z += hz * k; changed = true; settled = false; }
      const y = WATER_Y + 0.025 + wave(it.x, it.z);
      if (Math.abs(y - it.y) > 0.002) { it.y = y; changed = true; }
      return changed;
    };
    leaves.forEach((it, i) => { if (one(it)) write(leafMesh, i, it); });
    flowers.forEach((it, i) => { if (one(it)) for (const m of flowerMeshes) write(m, i, it); });
  }
  return { group, pads, update, dispose() { for (const m of [leafMesh, ...flowerMeshes]) m.dispose(); } };
}

// Ronds dans l'eau (rames, sillage, bouchon, oiseaux) : un seul appel de dessin.
export function makeRipples(geo, count = 96) {
  const plane = new THREE.PlaneGeometry(1, 1); plane.rotateX(-Math.PI / 2);
  const alpha = new THREE.InstancedBufferAttribute(new Float32Array(count), 1); alpha.setUsage(THREE.DynamicDrawUsage);
  plane.setAttribute('aAlpha', alpha);
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { uColor: { value: new THREE.Color(1, 1, 1) } },
    vertexShader: 'attribute float aAlpha; varying float vA; varying vec2 vUv; void main() { vA = aAlpha; vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 uColor; varying float vA; varying vec2 vUv; void main() { float d = length(vUv); float ring = smoothstep(0.6, 0.84, d) * (1.0 - smoothstep(0.84, 1.0, d)); gl_FragColor = vec4(uColor, ring * vA); if (gl_FragColor.a < 0.004) discard;\n#include <colorspace_fragment>\n}',
  });
  const mesh = new THREE.InstancedMesh(plane, material, count); mesh.name = 'lake-ripples';
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.frustumCulled = false; mesh.renderOrder = 2;
  const items = Array.from({ length: count }, () => ({ life: 0, t: 0 }));
  const mat = new THREE.Matrix4(), zero = new THREE.Matrix4().makeScale(0, 0, 0), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3();
  for (let i = 0; i < count; i++) mesh.setMatrixAt(i, zero);
  let next = 0, alive = 0;
  function add(x, z, r0, r1, life = 1.4, a = 0.35, delay = 0, stretch = 1, yaw = 0) {
    const it = items[next]; next = (next + 1) % count;
    if (it.life <= 0) alive++;
    Object.assign(it, { x, z, r0, r1, life, t: -delay, a, stretch, yaw });
  }
  function update(dt, wave) {
    mesh.visible = alive > 0;
    if (!alive) return;
    items.forEach((it, i) => {
      if (it.life <= 0) return;
      it.t += dt;
      const k = it.t / it.life;
      if (k >= 1) { it.life = 0; alive--; mesh.setMatrixAt(i, zero); alpha.array[i] = 0; return; }
      if (k < 0) { mesh.setMatrixAt(i, zero); return; }
      const d = 2 * (it.r0 + (it.r1 - it.r0) * (1 - (1 - k) ** 2));
      mat.compose(p.set(it.x, geo.WATER_Y + wave(it.x, it.z) + 0.03, it.z), q.setFromAxisAngle(up, it.yaw), s.set(d, 1, d * it.stretch));
      mesh.setMatrixAt(i, mat); alpha.array[i] = it.a * (1 - k) * Math.min(1, k * 8);
    });
    mesh.instanceMatrix.needsUpdate = true; alpha.needsUpdate = true;
  }
  return { mesh, add, update, color: material.uniforms.uColor.value, dispose() { plane.dispose(); material.dispose(); mesh.dispose(); } };
}
