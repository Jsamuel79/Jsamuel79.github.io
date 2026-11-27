// Lac : ce que la barque fait à l'eau : un sillage doux (un seul ruban continu) et la ligne de flottaison (ombre et liseré au contact).
import * as THREE from 'three';

const LIFE = 3.6, STEP = 0.14, POINTS = 28;

// ---------------------------------------------------------------- Sillage
export function makeWake(geo) {
  const pos = new Float32Array(POINTS * 2 * 3), data = new Float32Array(POINTS * 2 * 2); // data : (travers -1..1, intensité)
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('aData', new THREE.BufferAttribute(data, 2).setUsage(THREE.DynamicDrawUsage));
  const index = [];
  for (let i = 0; i < POINTS - 1; i++) { const a = i * 2; index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  g.setIndex(index);
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uColor: { value: new THREE.Color(1, 1, 1) } },
    vertexShader: 'attribute vec2 aData; varying vec2 vD; void main() { vD = aData; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
    // deux bords fondus et un cœur à peine visible : aucun trait net
    fragmentShader: 'uniform vec3 uColor; varying vec2 vD; void main() { float u = abs(vD.x); float edge = smoothstep(0.2, 0.72, u) * (1.0 - smoothstep(0.72, 1.0, u)); float core = 0.25 * (1.0 - smoothstep(0.0, 0.6, u)); gl_FragColor = vec4(uColor, (edge + core) * vD.y); if (gl_FragColor.a < 0.004) discard;\n#include <colorspace_fragment>\n}',
  });
  const mesh = new THREE.Mesh(g, material); mesh.name = 'lake-wake'; mesh.frustumCulled = false; mesh.renderOrder = 2; mesh.visible = false;
  let trail = [], since = 0; // du plus récent au plus ancien
  // stern : { x, z, dx, dz (direction de marche), strength 0..1 } ou null
  function update(dt, stern, wave) {
    for (const p of trail) p.age += dt;
    trail = trail.filter((p) => p.age < LIFE);
    if (stern) {
      const point = { x: stern.x, z: stern.z, nx: stern.dz, nz: -stern.dx, strength: stern.strength, age: 0 };
      since += dt;
      if (trail.length < 2 || since >= STEP) { trail.unshift(point); since = 0; } else trail[0] = point;
      if (trail.length > POINTS) trail.length = POINTS;
    }
    mesh.visible = trail.length > 1 && trail.some((p) => p.strength > 0.01);
    if (!mesh.visible) return;
    for (let i = 0; i < POINTS; i++) {
      const p = trail[Math.min(i, trail.length - 1)], k = p.age / LIFE, half = 0.34 + 0.9 * Math.sqrt(k);
      const y = geo.WATER_Y + wave(p.x, p.z) + 0.012;
      const a = i < trail.length ? p.strength * (1 - k) ** 1.6 * Math.min(1, p.age * 2.5) : 0;
      for (const [j, side] of [[0, -1], [1, 1]]) {
        const v = i * 2 + j;
        pos[v * 3] = p.x + p.nx * half * side; pos[v * 3 + 1] = y; pos[v * 3 + 2] = p.z + p.nz * half * side;
        data[v * 2] = side; data[v * 2 + 1] = a;
      }
    }
    g.attributes.position.needsUpdate = true; g.attributes.aData.needsUpdate = true;
  }
  return { mesh, update, color: material.uniforms.uColor.value, get length() { return trail.length; }, clear() { trail = []; mesh.visible = false; }, dispose() { g.dispose(); material.dispose(); } };
}

// ---------------------------------------------------------------- Ligne de flottaison
// Demi-largeur de la coque à la hauteur h, en `n` stations le long de z (coupe exacte des triangles de la coque).
export function waterlineOutline(geometries, h, n = 24) {
  const segments = [], a = new THREE.Vector3(), b = new THREE.Vector3();
  for (const geometry of geometries) {
    const p = geometry.attributes.position, index = geometry.index, count = index ? index.count : p.count;
    for (let t = 0; t < count; t += 3) {
      const cut = [];
      for (let e = 0; e < 3; e++) {
        a.fromBufferAttribute(p, index ? index.getX(t + e) : t + e); b.fromBufferAttribute(p, index ? index.getX(t + ((e + 1) % 3)) : t + ((e + 1) % 3));
        if ((a.y - h) * (b.y - h) < 0) { const k = (h - a.y) / (b.y - a.y); cut.push([a.x + (b.x - a.x) * k, a.z + (b.z - a.z) * k]); }
      }
      if (cut.length === 2) segments.push(cut);
    }
  }
  if (!segments.length) return [];
  const zs = segments.flat().map((p) => p[1]), z0 = Math.min(...zs), z1 = Math.max(...zs), out = [];
  for (let i = 0; i < n; i++) {
    const z = z0 + (z1 - z0) * (0.004 + 0.992 * (i / (n - 1)));
    let half = 0;
    for (const [[x1, za], [x2, zb]] of segments) {
      if ((za - z) * (zb - z) > 0 || za === zb) continue;
      half = Math.max(half, Math.abs(x1 + (x2 - x1) * ((z - za) / (zb - za))));
    }
    out.push([half, z]);
  }
  return out;
}

// anneaux : [écart à la coque (m), gris, opacité]
const RINGS = [[-0.06, 0, 0.5], [0.012, 0.16, 0.34], [0.05, 0, 0.32], [0.36, 0, 0]];

export function makeWaterline(geo, outline) {
  // contour fermé : un bord de l'arrière vers l'avant, l'autre au retour
  const loop = [...outline.map(([x, z]) => [x, z]), ...[...outline].reverse().map(([x, z]) => [-x, z])];
  const N = loop.length, base = new Float32Array(N * RINGS.length * 2), pos = new Float32Array(N * RINGS.length * 3), col = new Float32Array(N * RINGS.length * 4), index = [];
  for (let i = 0; i < N; i++) {
    const p = loop[(i + N - 1) % N], q = loop[(i + 1) % N], tx = q[0] - p[0], tz = q[1] - p[1], l = Math.hypot(tx, tz) || 1;
    const nx = tz / l, nz = -tx / l; // normale vers l'extérieur
    RINGS.forEach(([off, grey, alpha], r) => {
      const v = i * RINGS.length + r;
      base[v * 2] = loop[i][0] + nx * off; base[v * 2 + 1] = loop[i][1] + nz * off;
      col.set([grey, grey, grey, alpha], v * 4);
      if (r < RINGS.length - 1) { const a = v, b = ((i + 1) % N) * RINGS.length + r; index.push(a, b, a + 1, b, b + 1, a + 1); }
    });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('color', new THREE.BufferAttribute(col, 4)); g.setIndex(index);
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(g, material); mesh.name = 'lake-waterline'; mesh.frustumCulled = false; mesh.renderOrder = 2;
  function update(boat, wave) {
    const fx = Math.sin(boat.yaw), fz = Math.cos(boat.yaw);
    for (let v = 0; v < N * RINGS.length; v++) {
      const lx = base[v * 2], lz = base[v * 2 + 1], x = boat.x + fz * lx + fx * lz, z = boat.z - fx * lx + fz * lz;
      pos[v * 3] = x; pos[v * 3 + 1] = geo.WATER_Y + wave(x, z) + 0.008; pos[v * 3 + 2] = z;
    }
    g.attributes.position.needsUpdate = true;
  }
  return { mesh, update, color: material.color, dispose() { g.dispose(); material.dispose(); } };
}
