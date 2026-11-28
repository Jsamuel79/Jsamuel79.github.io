// Tux sur un morceau de banquise, modelé en code pour cette page.
// Tux : mascotte de Larry Ewing, dessinée avec The GIMP.
import * as THREE from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { noise2, light } from "./common.js";

// Profil du corps (rayon, hauteur), hauteur totale 1.
const PROFILE = [
  [0.0, 0.0], [0.17, 0.012], [0.272, 0.05], [0.335, 0.115], [0.362, 0.21], [0.358, 0.31],
  [0.334, 0.41], [0.297, 0.5], [0.268, 0.585], [0.258, 0.66], [0.26, 0.745], [0.248, 0.83],
  [0.212, 0.91], [0.14, 0.968], [0.06, 0.993], [0.0, 1.0],
];
const ZS = 0.9; // corps un peu aplati d'avant en arrière
const curve = new THREE.SplineCurve(PROFILE.map(([r, y]) => new THREE.Vector2(r, y)));
const pts = curve.getPoints(160);
function radiusAt(y) {
  for (let i = 1; i < pts.length; i++) if (pts[i].y >= y) { const a = pts[i - 1], b = pts[i]; return a.x + (b.x - a.x) * ((y - a.y) / (b.y - a.y || 1)); }
  return 0;
}
const bulge = (y, th) => 0.028 * Math.exp(-((y - 0.3) ** 2) / 0.03) * Math.max(0, Math.cos(th)) ** 2;
function surface(th, y, out = new THREE.Vector3()) {
  const r = radiusAt(y) + bulge(y, th);
  return out.set(Math.sin(th) * r, y, Math.cos(th) * r * ZS);
}

function bodyMaterial() {
  const m = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.5, clearcoat: 0.15, clearcoatRoughness: 0.45, sheen: 0.7, sheenRoughness: 0.55, sheenColor: new THREE.Color(0x3a3d44) });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vObj;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvObj = position;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>
      varying vec3 vObj;
      float lobe(float th, float y, float c, float yc, float a, float b){ return pow((th-c)/a,2.) + pow((y-yc)/b,2.) - 1.; }`)
      .replace("vec4 diffuseColor = vec4( diffuse, opacity );", `
      float th = atan(vObj.x, vObj.z / ${ZS.toFixed(2)});
      float y = vObj.y;
      float e = min(lobe(th, y, 0., 0.25, 1.14, 0.42), min(lobe(th, y, 0.245, 0.815, 0.3, 0.142), lobe(th, y, -0.245, 0.815, 0.3, 0.142)));
      float w = fwidth(e) * 1.2 + 0.006;
      float white = 1. - smoothstep(-w, w, e);
      vec3 base = mix(vec3(0.016, 0.017, 0.02), vec3(0.93, 0.93, 0.91), white);
      vec4 diffuseColor = vec4( base, opacity );`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(0.5, 0.66, white);");
  };
  return m;
}

function makeTux() {
  const group = new THREE.Group();
  const black = new THREE.MeshPhysicalMaterial({ color: 0x050506, roughness: 0.5, clearcoat: 0.15, clearcoatRoughness: 0.45, sheen: 0.7, sheenColor: new THREE.Color(0x3a3d44) });
  const orange = new THREE.MeshPhysicalMaterial({ color: 0xf0a514, roughness: 0.38, clearcoat: 0.6, clearcoatRoughness: 0.25 });
  const orangeDark = new THREE.MeshPhysicalMaterial({ color: 0xd98a0c, roughness: 0.42, clearcoat: 0.5, clearcoatRoughness: 0.3 });
  const glossBlack = new THREE.MeshPhysicalMaterial({ color: 0x020202, roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.05 });

  // Corps et tête : une seule surface de révolution, sans couture visible.
  let geo = new THREE.LatheGeometry(light ? pts.filter((_, i) => i % 2 === 0) : pts, light ? 96 : 160, Math.PI);
  geo.deleteAttribute("uv"); geo.deleteAttribute("normal");
  geo = mergeVertices(geo, 1e-5);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i); const th = Math.atan2(x, z); const r = Math.hypot(x, z);
    const k = r > 1e-6 ? (r + bulge(y, th)) / r : 1;
    pos.setXYZ(i, x * k, y, z * k * ZS);
  }
  geo.computeVertexNormals();
  const body = new THREE.Mesh(geo, bodyMaterial()); body.castShadow = body.receiveShadow = true; group.add(body);

  const ell = (sx, sy, sz, mat, seg = 48) => { const m = new THREE.Mesh(new THREE.SphereGeometry(1, seg, Math.round(seg * 0.75)), mat); m.scale.set(sx, sy, sz); m.castShadow = m.receiveShadow = true; return m; };

  const pupils = [];
  // Pupilles : posées sur les taches blanches, regard un peu vers le centre.
  for (const s of [-1, 1]) {
    const th = s * 0.15, y = 0.8; const p = surface(th, y);
    const n = new THREE.Vector3(Math.sin(th), 0.12, Math.cos(th) * 1.05).normalize();
    const pupil = ell(0.028, 0.045, 0.014, glossBlack, 32);
    pupil.position.copy(p).addScaledVector(n, 0.003); pupil.lookAt(pupil.position.clone().add(n)); group.add(pupil); pupils.push(pupil);
  }

  // Bec en deux parties.
  const by = 0.722, bz = radiusAt(by) * ZS;
  const upper = ell(0.135, 0.045, 0.115, orange); upper.position.set(0, by, bz + 0.03); upper.rotation.x = 0.12; group.add(upper);
  const lower = ell(0.112, 0.034, 0.095, orangeDark); lower.position.set(0, by - 0.046, bz + 0.012); lower.rotation.x = 0.05; group.add(lower);

  // Pieds : une plante large et trois doigts arrondis.
  for (const s of [-1, 1]) {
    const foot = new THREE.Group(); foot.position.set(s * 0.135, 0.022, 0.13); foot.rotation.y = s * 0.38;
    const pad = ell(0.12, 0.03, 0.15, orange); pad.position.z = 0.03; foot.add(pad);
    for (const k of [-1, 0, 1]) { const toe = ell(0.05, 0.028, 0.075, orange, 32); toe.position.set(k * 0.068, 0.002, 0.14 - Math.abs(k) * 0.025); toe.rotation.y = k * 0.25; foot.add(toe); }
    group.add(foot);
  }

  // Ailerons : pivot à l'épaule, pointe affinée et légèrement recourbée.
  const fGeo = new THREE.SphereGeometry(1, 48, 36); const fp = fGeo.attributes.position;
  for (let i = 0; i < fp.count; i++) {
    const x = fp.getX(i), y = fp.getY(i), z = fp.getZ(i); const t = (1 - y) / 2; // 0 en haut, 1 à la pointe
    const taper = 1 - 0.55 * t * t;
    fp.setXYZ(i, x * 0.045 * taper + t * t * 0.05, y * 0.25 - 0.22, z * 0.105 * taper + t * 0.02);
  }
  fGeo.computeVertexNormals();
  const flippers = [];
  for (const s of [-1, 1]) {
    const pivot = new THREE.Group(); pivot.position.set(s * 0.272, 0.585, -0.01);
    const m = new THREE.Mesh(fGeo, black); m.scale.x = s; m.castShadow = m.receiveShadow = true; pivot.add(m);
    pivot.rotation.z = s * 0.3; pivot.rotation.x = -0.08; group.add(pivot); flippers.push({ pivot, s });
  }
  return { group, flippers, pupils };
}

// Grain de neige (ou stries de glace si stretch > 1) : carte de normales calculée.
function grainNormal(size = 256, seed = 1, amp = 1, stretch = 1) {
  const n = noise2(seed), H = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size * Math.PI * 2, v = y / size * Math.PI * 2; // motif raccordable
    H[y * size + x] = n(Math.cos(u) * 6 + 40, Math.sin(u) * 6 + Math.cos(v) * 6 / stretch) * 0.6 + n(Math.cos(u) * 24 + 9, Math.sin(v) * 24 / stretch + Math.sin(u) * 24) * 0.4 * amp;
  }
  const c = document.createElement("canvas"); c.width = c.height = size; const g = c.getContext("2d"); const img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const h = (i, j) => H[((j + size) % size) * size + ((i + size) % size)];
    const dx = (h(x + 1, y) - h(x - 1, y)) * 4, dy = (h(x, y + 1) - h(x, y - 1)) * 4; const k = (y * size + x) * 4;
    img.data[k] = 128 - dx * 127; img.data[k + 1] = 128 - dy * 127; img.data[k + 2] = 255; img.data[k + 3] = 255;
  }
  g.putImageData(img, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}

function makeFloe() {
  const n = noise2(11), n2 = noise2(5);
  const SEG = light ? 120 : 180, RINGS = 22, SIDE = 7, DEPTH = 0.34;
  let sd = 23; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  const K = 12, ang = [], rad = [];
  for (let i = 0; i < K; i++) { ang.push((i + 0.15 + rnd() * 0.7) / K * Math.PI * 2); rad.push(0.84 + rnd() * 0.3); }
  const R = (th) => {
    let i = ang.findIndex((a) => a > th); if (i < 0) i = K; const i0 = (i - 1 + K) % K, i1 = i % K;
    const a0 = i === 0 ? ang[K - 1] - Math.PI * 2 : ang[i0], a1 = i === K ? ang[0] + Math.PI * 2 : ang[i1];
    const u = (th - a0) / (a1 - a0 || 1), c = Math.cos(th), sn = Math.sin(th);
    return rad[i0] + (rad[i1] - rad[i0]) * u + 0.022 * (n(c * 2.2 + 9, sn * 2.2 + 9) - 0.5) + 0.01 * (n2(c * 6 + 4, sn * 6 + 4) - 0.5);
  };
  const verts = [], cols = [], uvs = [], idxTop = [], idxSide = [];
  const top = (f, th) => {
    const r = R(th) * f, x = Math.sin(th) * r, z = Math.cos(th) * r * 0.82;
    let h = 0.022 * (n(x * 2.2, z * 2.2) - 0.5) + 0.01 * (n2(x * 7, z * 7) - 0.5);
    h -= 0.03 * Math.pow(Math.max(0, (f - 0.94) / 0.06), 2);
    return [x, h, z];
  };
  for (let i = 0; i <= RINGS; i++) for (let j = 0; j <= SEG; j++) {
    const f = i === 0 ? 0 : Math.pow(i / RINGS, 0.8); const v = top(f, (j / SEG) * Math.PI * 2);
    const tint = n2(v[0] * 3 + 9, v[2] * 3) * 0.6 + f * f * 0.5; uvs.push(v[0] * 1.4, v[2] * 1.4); verts.push(...v); cols.push(0.95 - 0.12 * tint, 0.97 - 0.06 * tint, 0.99 - 0.02 * tint);
  }
  for (let i = 0; i < RINGS; i++) for (let j = 0; j < SEG; j++) {
    const a = i * (SEG + 1) + j, b = a + SEG + 1; idxTop.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const base = verts.length / 3;
  for (let k = 0; k <= SIDE; k++) for (let j = 0; j <= SEG; j++) {
    const th = (j / SEG) * Math.PI * 2, e = top(1, th); const t = k / SIDE;
    const jag = 1 - 0.07 * t + 0.035 * (n(Math.cos(th) * 3 + 20 + t * 3, Math.sin(th) * 3) - 0.5) * (k ? 1 : 0);
    uvs.push((e[0] + e[2]) * 1.4, -t * 1.2); verts.push(e[0] * jag, e[1] - t * (DEPTH + 0.05 * n2(Math.cos(th) * 2 + 30, Math.sin(th) * 2)), e[2] * jag);
    const st = 0.12 * (n(Math.cos(th) * 14 + 50, Math.sin(th) * 14 + t * 2) - 0.5); cols.push(0.72 - 0.5 * t + st, 0.88 - 0.36 * t + st, 0.97 - 0.2 * t + st * 0.5);
  }
  for (let k = 0; k < SIDE; k++) for (let j = 0; j < SEG; j++) {
    const a = base + k * (SEG + 1) + j, b = a + SEG + 1; idxSide.push(a, a + 1, b, a + 1, b + 1, b);
  }
  const last = base + SIDE * (SEG + 1), center = verts.length / 3;
  verts.push(0, -DEPTH - 0.04, 0); cols.push(0.2, 0.45, 0.62); uvs.push(0, 0);
  for (let j = 0; j < SEG; j++) idxSide.push(last + j, center, last + j + 1);
  let geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex([...idxTop, ...idxSide]);
  geo = mergeVertices(geo, 1e-5);
  geo.clearGroups(); geo.addGroup(0, idxTop.length, 0); geo.addGroup(idxTop.length, idxSide.length, 1);
  geo.computeVertexNormals();
  const nm = grainNormal(); const nm2 = grainNormal(256, 3, 0.35, 8);
  const snow = new THREE.MeshPhysicalMaterial({ normalMap: nm, normalScale: new THREE.Vector2(0.55, 0.55), color: 0xf2f7fa, roughness: 0.62, clearcoat: 0.25, clearcoatRoughness: 0.5, vertexColors: true });
  const ice = new THREE.MeshPhysicalMaterial({ normalMap: nm2, normalScale: new THREE.Vector2(0.6, 0.6), color: 0xffffff, roughness: 0.1, clearcoat: 1, clearcoatRoughness: 0.05, vertexColors: true, emissive: 0x06283a, emissiveIntensity: 0.35, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geo, [snow, ice]); mesh.receiveShadow = true; mesh.castShadow = true;
  return mesh;
}

// Tux et sa banquise, animés : balancement, regard, clignement, ailerons, salut à l'arrivée.
export function createTux() {
  const root = new THREE.Group();
  const floe = makeFloe(); root.add(floe);
  const tux = makeTux(); tux.group.position.set(-0.05, -0.005, 0.02); root.add(tux.group);
  let waveAt = -10;
  return {
    root,
    wave(t) { waveAt = t; },
    update(t, still) {
      if (still) { tux.flippers.forEach(({ pivot, s }) => { pivot.rotation.z = s * 0.3; pivot.rotation.x = -0.08; }); return; }
      root.position.y = 0.025 * Math.sin(t * 0.9);
      root.rotation.x = 0.03 * Math.sin(t * 0.7 + 1); root.rotation.z = 0.025 * Math.sin(t * 0.55);
      const g = tux.group;
      g.rotation.y = 0.45 * Math.sin(t * 0.37) + 0.12 * Math.sin(t * 1.1);
      g.rotation.z = 0.05 * Math.sin(t * 2.2);
      g.position.y = -0.005 + 0.018 * Math.max(0, Math.sin(t * 4.4)) * (Math.sin(t * 0.37) > 0.6 ? 1 : 0);
      const blink = (t % 3.7) < 0.13 ? 0.12 : 1;
      tux.pupils.forEach((p) => (p.scale.y = 0.045 * blink));
      const w = t - waveAt;
      for (const { pivot, s } of tux.flippers) {
        const flap = Math.max(0, Math.sin(t * 3.1 + (s > 0 ? 0 : 0.6)));
        let z = 0.28 + 0.34 * flap * flap, x = -0.08 - 0.08 * flap;
        if (s > 0 && w >= 0 && w < 2.6) { // salut : l'aileron droit se lève et s'agite
          const up = Math.min(1, w / 0.35) * Math.min(1, (2.6 - w) / 0.4);
          z = z * (1 - up) + up * (1.85 + 0.32 * Math.sin(w * 11)); x = x * (1 - up) - 0.25 * up;
        }
        pivot.rotation.z = s * z; pivot.rotation.x = x;
      }
    },
  };
}
