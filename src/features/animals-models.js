// Cerf, renard et lapin modélisés en code (les modèles CC0 disponibles sont cubiques, façon jouet) : volumes à facettes
// assortis à la vache et au cheval, un seul maillage animé par squelette (un appel de dessin par animal). Avant : +Z.
import * as THREE from 'three';

const SIDES = 7;
const PAL = {
  deer: { coat: '#8c5a30', back: '#74481f', belly: '#c8a77c', white: '#e9e0cd', dark: '#241a14', horn: '#b79c74' },
  fox: { coat: '#c4571c', back: '#a8480f', belly: '#e8dccb', white: '#f1ebe0', dark: '#1f1512' },
  rabbit: { coat: '#8b7560', back: '#75614e', belly: '#c9baa4', white: '#efe9dd', dark: '#231b17', pink: '#b98276' },
};

// Squelettes : [nom, parent, position au repos dans le repère de l'animal]
function skeleton(neck, head, tail, front, back) {
  const bones = [['root', null, [0, 0, 0]], ['body', 'root', [0, neck[1], 0]], ['neck', 'body', neck], ['head', 'neck', head], ['tail', 'body', tail]];
  for (const [side, sx] of [['L', 1], ['R', -1]]) {
    bones.push([`f${side}`, 'body', [front[0] * sx, front[1], front[2]]], [`f${side}2`, `f${side}`, [front[0] * sx, front[3], front[4]]]);
    bones.push([`b${side}`, 'body', [back[0] * sx, back[1], back[2]]], [`b${side}2`, `b${side}`, [back[0] * sx, back[3], back[4]]]);
  }
  return bones;
}

// Un « tube » est une suite d'anneaux [x, y, z, rx, ry, couleur, os] ; les couleurs « belly » vont sur le dessous.
class Builder {
  constructor(bones, pal) {
    this.names = bones.map((b) => b[0]); this.pal = pal;
    this.P = []; this.C = []; this.J = []; this.I = [];
    this.c = new THREE.Color();
  }
  vertex(x, y, z, color, bone) {
    this.P.push(x, y, z); this.c.set(this.pal[color]); this.C.push(this.c.r, this.c.g, this.c.b); this.J.push(this.names.indexOf(bone));
    return this.J.length - 1;
  }
  tube(rings, belly = null, sides = SIDES) {
    const t = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3(), loops = [];
    rings.forEach(([x, y, z, rx, ry, color, bone], i) => {
      const a = rings[Math.max(0, i - 1)], b = rings[Math.min(rings.length - 1, i + 1)];
      t.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
      u.set(1, 0, 0); if (Math.abs(t.x) > 0.8) u.set(0, 0, 1);
      u.addScaledVector(t, -u.dot(t)).normalize(); v.crossVectors(t, u);
      const loop = [];
      for (let k = 0; k < sides; k++) {
        const an = (k / sides) * Math.PI * 2 + Math.PI / 2, cx = Math.cos(an) * rx, cy = Math.sin(an) * ry;
        const px = x + u.x * cx + v.x * cy, py = y + u.y * cx + v.y * cy, pz = z + u.z * cx + v.z * cy;
        loop.push(this.vertex(px, py, pz, belly && py < y - ry * 0.45 && color === 'coat' ? belly : color, bone));
      }
      loops.push(loop);
    });
    for (let i = 0; i + 1 < loops.length; i++) for (let k = 0; k < sides; k++) {
      const a = loops[i][k], b = loops[i][(k + 1) % sides], c = loops[i + 1][k], d = loops[i + 1][(k + 1) % sides];
      this.I.push(a, b, c, b, d, c);
    }
    for (const [end, loop, flip] of [[rings[0], loops[0], true], [rings[rings.length - 1], loops[loops.length - 1], false]]) {
      const mid = this.vertex(end[0], end[1], end[2], end[5], end[6]);
      for (let k = 0; k < sides; k++) {
        const a = loop[k], b = loop[(k + 1) % sides];
        if (flip) this.I.push(mid, b, a); else this.I.push(mid, a, b);
      }
    }
  }
  eye(x, y, z, r, bone) { this.tube([[x, y, z - r, r * 0.3, r * 0.3, 'dark', bone], [x, y, z, r, r, 'dark', bone], [x, y, z + r, r * 0.3, r * 0.3, 'dark', bone]], null, 5); }
  geometry() {
    const g = new THREE.BufferGeometry(), n = this.J.length, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { si[i * 4] = this.J[i]; sw[i * 4] = 1; }
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 3));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    g.setIndex(this.I); g.computeVertexNormals(); g.computeBoundingSphere();
    return g;
  }
}

function deer(b) {
  b.tube([[0, 0.94, -0.64, 0.07, 0.09, 'white', 'body'], [0, 0.93, -0.55, 0.17, 0.19, 'coat', 'body'], [0, 0.9, -0.34, 0.2, 0.23, 'coat', 'body'], [0, 0.87, 0.02, 0.17, 0.2, 'coat', 'body'], [0, 0.89, 0.3, 0.2, 0.25, 'coat', 'body'], [0, 0.93, 0.48, 0.16, 0.21, 'coat', 'body'], [0, 0.96, 0.58, 0.08, 0.11, 'coat', 'body']], 'belly', 9);
  b.tube([[0, 0.94, 0.4, 0.13, 0.17, 'coat', 'body'], [0, 1.1, 0.53, 0.09, 0.12, 'coat', 'neck'], [0, 1.29, 0.62, 0.065, 0.082, 'coat', 'neck'], [0, 1.45, 0.66, 0.07, 0.08, 'coat', 'head']]);
  b.tube([[0, 1.47, 0.6, 0.06, 0.065, 'coat', 'head'], [0, 1.49, 0.71, 0.088, 0.09, 'coat', 'head'], [0, 1.45, 0.84, 0.058, 0.064, 'back', 'head'], [0, 1.405, 0.95, 0.038, 0.038, 'belly', 'head'], [0, 1.39, 0.995, 0.028, 0.026, 'dark', 'head']]);
  for (const s of [1, -1]) {
    b.eye(0.079 * s, 1.505, 0.755, 0.017, 'head');
    b.tube([[0.055 * s, 1.53, 0.68, 0.024, 0.018, 'back', 'head'], [0.13 * s, 1.61, 0.66, 0.048, 0.016, 'coat', 'head'], [0.2 * s, 1.67, 0.64, 0.006, 0.004, 'dark', 'head']], null, 5);
    b.tube([[0.045 * s, 1.55, 0.71, 0.02, 0.02, 'dark', 'head'], [0.11 * s, 1.74, 0.65, 0.017, 0.017, 'horn', 'head'], [0.2 * s, 1.87, 0.69, 0.013, 0.013, 'horn', 'head'], [0.21 * s, 1.98, 0.8, 0.005, 0.005, 'white', 'head']], null, 5);
    b.tube([[0.1 * s, 1.71, 0.65, 0.012, 0.012, 'horn', 'head'], [0.11 * s, 1.82, 0.78, 0.004, 0.004, 'white', 'head']], null, 4);
    b.tube([[0.19 * s, 1.86, 0.69, 0.011, 0.011, 'horn', 'head'], [0.29 * s, 1.96, 0.63, 0.004, 0.004, 'white', 'head']], null, 4);
    const f = s > 0 ? 'fL' : 'fR', k = s > 0 ? 'bL' : 'bR';
    b.tube([[0.12 * s, 0.93, 0.37, 0.06, 0.1, 'coat', 'body'], [0.125 * s, 0.7, 0.39, 0.047, 0.058, 'coat', f], [0.125 * s, 0.46, 0.4, 0.031, 0.037, 'coat', `${f}2`], [0.125 * s, 0.24, 0.405, 0.022, 0.026, 'back', `${f}2`], [0.125 * s, 0.07, 0.41, 0.024, 0.028, 'back', `${f}2`], [0.125 * s, 0.0, 0.43, 0.032, 0.044, 'dark', `${f}2`]], null, 6);
    b.tube([[0.12 * s, 0.95, -0.42, 0.075, 0.16, 'coat', 'body'], [0.14 * s, 0.72, -0.4, 0.058, 0.09, 'coat', k], [0.135 * s, 0.5, -0.56, 0.032, 0.046, 'coat', `${k}2`], [0.135 * s, 0.27, -0.545, 0.022, 0.029, 'back', `${k}2`], [0.135 * s, 0.07, -0.5, 0.025, 0.029, 'back', `${k}2`], [0.135 * s, 0.0, -0.475, 0.032, 0.044, 'dark', `${k}2`]], null, 6);
  }
  b.tube([[0, 1.0, -0.59, 0.05, 0.035, 'coat', 'tail'], [0, 0.95, -0.7, 0.065, 0.045, 'white', 'tail'], [0, 0.86, -0.73, 0.014, 0.012, 'white', 'tail']], null, 6);
}

function fox(b) {
  b.tube([[0, 0.33, -0.3, 0.05, 0.06, 'coat', 'body'], [0, 0.325, -0.21, 0.11, 0.12, 'coat', 'body'], [0, 0.31, 0.0, 0.1, 0.11, 'coat', 'body'], [0, 0.325, 0.17, 0.118, 0.138, 'coat', 'body'], [0, 0.36, 0.27, 0.075, 0.095, 'coat', 'body']], 'white', 9);
  b.tube([[0, 0.34, 0.21, 0.085, 0.1, 'coat', 'body'], [0, 0.43, 0.31, 0.07, 0.075, 'coat', 'neck'], [0, 0.47, 0.36, 0.07, 0.07, 'coat', 'head']], 'white');
  b.tube([[0, 0.47, 0.32, 0.06, 0.058, 'coat', 'head'], [0, 0.475, 0.39, 0.098, 0.08, 'coat', 'head'], [0, 0.45, 0.47, 0.052, 0.048, 'coat', 'head'], [0, 0.432, 0.55, 0.026, 0.026, 'coat', 'head'], [0, 0.425, 0.59, 0.017, 0.017, 'dark', 'head']], 'white');
  for (const s of [1, -1]) {
    b.eye(0.058 * s, 0.495, 0.455, 0.013, 'head');
    b.tube([[0.052 * s, 0.52, 0.385, 0.04, 0.022, 'coat', 'head'], [0.072 * s, 0.59, 0.38, 0.028, 0.012, 'back', 'head'], [0.09 * s, 0.655, 0.37, 0.004, 0.003, 'dark', 'head']], null, 5);
    const f = s > 0 ? 'fL' : 'fR', k = s > 0 ? 'bL' : 'bR';
    b.tube([[0.07 * s, 0.34, 0.17, 0.04, 0.058, 'coat', 'body'], [0.075 * s, 0.18, 0.175, 0.027, 0.03, 'coat', `${f}2`], [0.075 * s, 0.1, 0.18, 0.021, 0.022, 'dark', `${f}2`], [0.075 * s, 0.03, 0.19, 0.021, 0.022, 'dark', `${f}2`], [0.075 * s, 0.0, 0.215, 0.027, 0.038, 'dark', `${f}2`]], null, 6);
    b.tube([[0.07 * s, 0.34, -0.2, 0.048, 0.09, 'coat', 'body'], [0.085 * s, 0.21, -0.16, 0.034, 0.045, 'coat', k], [0.082 * s, 0.11, -0.25, 0.022, 0.025, 'dark', `${k}2`], [0.082 * s, 0.03, -0.22, 0.021, 0.022, 'dark', `${k}2`], [0.082 * s, 0.0, -0.195, 0.027, 0.038, 'dark', `${k}2`]], null, 6);
  }
  b.tube([[0, 0.35, -0.27, 0.04, 0.04, 'coat', 'tail'], [0, 0.34, -0.42, 0.085, 0.085, 'coat', 'tail'], [0, 0.29, -0.58, 0.095, 0.095, 'coat', 'tail'], [0, 0.27, -0.69, 0.065, 0.065, 'white', 'tail'], [0, 0.265, -0.78, 0.008, 0.008, 'white', 'tail']], null, 8);
}

function rabbit(b) {
  b.tube([[0, 0.12, -0.17, 0.045, 0.055, 'coat', 'body'], [0, 0.132, -0.11, 0.1, 0.115, 'coat', 'body'], [0, 0.13, -0.02, 0.092, 0.108, 'coat', 'body'], [0, 0.13, 0.07, 0.068, 0.085, 'coat', 'body'], [0, 0.16, 0.11, 0.05, 0.062, 'coat', 'body']], 'belly', 9);
  b.tube([[0, 0.2, 0.085, 0.045, 0.045, 'coat', 'neck'], [0, 0.232, 0.14, 0.067, 0.065, 'coat', 'head'], [0, 0.215, 0.2, 0.045, 0.042, 'coat', 'head'], [0, 0.205, 0.235, 0.015, 0.014, 'pink', 'head']], 'belly');
  for (const s of [1, -1]) {
    b.eye(0.049 * s, 0.248, 0.175, 0.012, 'head');
    b.tube([[0.026 * s, 0.28, 0.125, 0.02, 0.011, 'coat', 'head'], [0.044 * s, 0.35, 0.095, 0.032, 0.012, 'back', 'head'], [0.058 * s, 0.43, 0.055, 0.009, 0.005, 'dark', 'head']], null, 6);
    const f = s > 0 ? 'fL' : 'fR', k = s > 0 ? 'bL' : 'bR';
    b.tube([[0.045 * s, 0.12, 0.07, 0.025, 0.032, 'coat', 'body'], [0.047 * s, 0.05, 0.095, 0.018, 0.02, 'coat', `${f}2`], [0.047 * s, 0.01, 0.125, 0.018, 0.012, 'belly', `${f}2`]], null, 6);
    b.tube([[0.065 * s, 0.125, -0.09, 0.04, 0.07, 'coat', k], [0.082 * s, 0.055, -0.075, 0.03, 0.045, 'coat', k], [0.082 * s, 0.018, -0.07, 0.024, 0.02, 'coat', `${k}2`], [0.082 * s, 0.012, 0.045, 0.022, 0.014, 'belly', `${k}2`]], null, 6);
  }
  b.tube([[0, 0.155, -0.165, 0.025, 0.025, 'white', 'tail'], [0, 0.17, -0.2, 0.044, 0.044, 'white', 'tail'], [0, 0.175, -0.235, 0.012, 0.012, 'white', 'tail']], null, 7);
}

// Allures : amplitude (rad) des pattes, longueur de foulée (m), rebond (m), angles de broutage (cou, tête).
export const CODE_SPECIES = {
  deer: { build: deer, pal: PAL.deer, scale: 1, stride: [0.95, 3.2], bob: [0.015, 0.13], graze: [2.05, -0.65], bones: skeleton([0, 0.97, 0.42], [0, 1.45, 0.65], [0, 1.0, -0.6], [0.125, 0.86, 0.38, 0.46, 0.4], [0.135, 0.88, -0.42, 0.5, -0.56]) },
  fox: { build: fox, pal: PAL.fox, scale: 1.12, stride: [0.5, 1.6], bob: [0.008, 0.07], graze: [1.15, -0.2], bones: skeleton([0, 0.36, 0.22], [0, 0.46, 0.35], [0, 0.35, -0.27], [0.075, 0.31, 0.17, 0.18, 0.175], [0.082, 0.32, -0.2, 0.19, -0.17]) },
  rabbit: { build: rabbit, pal: PAL.rabbit, scale: 1.15, stride: [0.35, 0.9], bob: [0.05, 0.16], hop: true, graze: [0.7, 0.1], bones: skeleton([0, 0.16, 0.08], [0, 0.22, 0.13], [0, 0.155, -0.165], [0.047, 0.11, 0.07, 0.055, 0.092], [0.075, 0.13, -0.09, 0.025, -0.07]) },
};

export function makeCodeGeometry(name) {
  const def = CODE_SPECIES[name], b = new Builder(def.bones, def.pal);
  def.build(b);
  return b.geometry();
}
export const makeCodeMaterial = () => new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.92, metalness: 0, side: THREE.DoubleSide });

// Un exemplaire : { root (à placer), pose(dt, vitesse, vitesse de course, broutage 0..1, temps) }
export function makeCodeAnimal(name, geometry, material, seed) {
  const def = CODE_SPECIES[name], byName = {}, bones = [], at = {};
  for (const [n, parent, pos] of def.bones) {
    const bone = new THREE.Bone(); bone.name = n; at[n] = pos;
    if (parent) { bone.position.set(pos[0] - at[parent][0], pos[1] - at[parent][1], pos[2] - at[parent][2]); byName[parent].add(bone); }
    else bone.position.set(pos[0], pos[1], pos[2]);
    byName[n] = bone; bones.push(bone);
  }
  const mesh = new THREE.SkinnedMesh(geometry, material);
  mesh.add(bones[0]); mesh.updateMatrixWorld(true); mesh.bind(new THREE.Skeleton(bones));
  mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.scale.setScalar(def.scale);
  const legs = ['fL', 'fR', 'bL', 'bR'].map((n) => [byName[n], byName[`${n}2`], n[0] === 'f', n[1] === 'L']);
  const bodyY = byName.body.position.y;
  let phase = seed % 6.28, run = 0;
  function pose(dt, speed, runSpeed, graze, time) {
    run += (Math.min(1, Math.max(0, (speed - runSpeed * 0.2) / (runSpeed * 0.35))) - run) * Math.min(1, dt * 8);
    const moving = Math.min(1, speed / 0.3);
    const stride = def.stride[0] + (def.stride[1] - def.stride[0]) * run;
    phase = (phase + (dt * speed * Math.PI * 2) / stride) % (Math.PI * 2);
    for (const [upper, lower, front, left] of legs) {
      // au pas : diagonales ensemble ; en course (et pour le lapin) : les deux avants puis les deux arrières
      const trot = (front === left ? 0 : Math.PI), bound = (front ? 0 : 2.4) + (left ? 0 : 0.25);
      const p = phase + (def.hop || run > 0.5 ? bound : trot), amp = (0.34 + 0.45 * run) * moving;
      upper.rotation.x = Math.sin(p) * amp;
      lower.rotation.x = Math.max(0, -Math.cos(p)) * amp * (front ? 1.7 : 1.25);
    }
    const air = def.hop ? Math.max(0, Math.sin(phase)) : Math.abs(Math.sin(phase));
    byName.body.position.y = bodyY + air * (def.bob[0] + (def.bob[1] - def.bob[0]) * run) * moving;
    byName.body.rotation.x = Math.cos(phase) * (def.hop ? 0.2 : 0.09 * run) * moving;
    const nibble = graze > 0.9 ? Math.sin(time * 7 + seed) * 0.05 : 0;
    const look = (1 - graze) * (1 - moving) * Math.sin(time * 0.45 + seed) * Math.max(0, Math.sin(time * 0.19 + seed * 2));
    byName.neck.rotation.set(def.graze[0] * graze + run * 0.35 + nibble, look * 0.7, 0);
    byName.head.rotation.set(def.graze[1] * graze - run * 0.25, look * 0.4, 0);
    byName.tail.rotation.x = -run * 1.1 + Math.sin(time * 2.3 + seed) * 0.06;
  }
  return { root: mesh, pose };
}
