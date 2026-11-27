// Cerf, renard et lapin : peau lisse à robe peinte (outils/petits-blender.py), squelette et allures en code.
// Un seul maillage animé par animal (un appel de dessin), deux niveaux de détail échangés sur le même squelette. Avant : +Z.
import * as THREE from 'three';
import { skinWeights } from './animals-skin.js';

// Squelettes : [nom, parent, position au repos dans le repère de l'animal]
function skeleton(neck, head, tail, front, back) {
  const bones = [['root', null, [0, 0, 0]], ['body', 'root', [0, neck[1], 0]], ['neck', 'body', neck], ['head', 'neck', head], ['tail', 'body', tail]];
  for (const [side, sx] of [['L', 1], ['R', -1]]) {
    bones.push([`f${side}`, 'body', [front[0] * sx, front[1], front[2]]], [`f${side}2`, `f${side}`, [front[0] * sx, front[3], front[4]]]);
    bones.push([`b${side}`, 'body', [back[0] * sx, back[1], back[2]]], [`b${side}2`, `b${side}`, [back[0] * sx, back[3], back[4]]]);
  }
  return bones;
}

// Allures : amplitude (rad) des pattes, longueur de foulée (m), rebond (m), angles de broutage (cou, tête).
// far : distance (m) au-delà de laquelle le maillage allégé suffit. skin : volumes qui attirent la peau (animals-skin.js),
// pieds donnés en [x, z].
export const SMALL_SPECIES = {
  deer: {
    file: 'cerf', far: 28, scale: 1, stride: [0.95, 3.2], bob: [0.015, 0.13], graze: [2.05, -0.65],
    bones: skeleton([0, 0.97, 0.42], [0, 1.45, 0.65], [0, 1.0, -0.58], [0.11, 0.84, 0.38, 0.47, 0.405], [0.11, 0.86, -0.41, 0.51, -0.565]),
    skin: { spine: [[0, 0.91, -0.38], [0, 0.91, 0.36]], nose: [0, 1.405, 0.97], crown: [0, 2.0, 0.66], tailEnd: [0, 0.87, -0.72], frontFoot: [0.115, 0.44], backFoot: [0.115, -0.47], radius: { body: 0.2, neck: 0.095, head: 0.085, crown: 0.13, tail: 0.045, leg: 0.06, shin: 0.032 } },
  },
  fox: {
    file: 'renard', far: 20, scale: 1.12, stride: [0.5, 1.6], bob: [0.008, 0.07], graze: [1.15, -0.2],
    bones: skeleton([0, 0.36, 0.22], [0, 0.46, 0.35], [0, 0.345, -0.27], [0.064, 0.29, 0.17, 0.17, 0.172], [0.068, 0.31, -0.2, 0.125, -0.24]),
    skin: { spine: [[0, 0.32, -0.19], [0, 0.325, 0.18]], nose: [0, 0.44, 0.58], crown: [0, 0.63, 0.37], tailEnd: [0, 0.268, -0.75], frontFoot: [0.068, 0.2], backFoot: [0.07, -0.195], radius: { body: 0.11, neck: 0.065, head: 0.06, crown: 0.06, tail: 0.08, leg: 0.032, shin: 0.022 } },
  },
  rabbit: {
    file: 'lapin', far: 13, scale: 1.15, stride: [0.35, 0.9], bob: [0.05, 0.16], hop: true, graze: [0.7, 0.1],
    bones: skeleton([0, 0.16, 0.07], [0, 0.222, 0.125], [0, 0.155, -0.165], [0.043, 0.11, 0.064, 0.06, 0.088], [0.062, 0.115, -0.085, 0.035, -0.08]),
    skin: { spine: [[0, 0.125, -0.12], [0, 0.13, 0.04]], nose: [0, 0.21, 0.245], crown: [0, 0.4, 0.08], tailEnd: [0, 0.16, -0.21], frontFoot: [0.044, 0.12], backFoot: [0.072, 0.045], radius: { body: 0.095, neck: 0.048, head: 0.05, crown: 0.04, tail: 0.035, leg: 0.026, shin: 0.018 } },
  },
};

// Géométries (près et loin) et matière d'une espèce, à partir du GLB chargé : les poids de peau sont calculés ici.
export function prepareSmall(name, gltf) {
  const def = SMALL_SPECIES[name], out = { material: null };
  gltf.scene.updateMatrixWorld(true);
  for (const [key, node] of [['near', 'robe'], ['far', 'robe_loin']]) {
    const mesh = gltf.scene.getObjectByName(node);
    if (!mesh?.isMesh) throw new Error(`${name} : maillage ${node} absent`);
    const geo = mesh.geometry.applyMatrix4(mesh.matrixWorld);
    const { indices, weights } = skinWeights(geo.attributes.position.array, geo.index.array, def.bones, def.skin);
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(indices, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
    geo.computeBoundingSphere();
    out[key] = geo;
    out.material ??= mesh.material;
  }
  out.material.shadowSide = THREE.BackSide; // oreilles double face : seules les faces arrière portent l'ombre, sans moirage
  return out;
}

export function disposeSmall(prepared) {
  prepared.near.dispose(); prepared.far.dispose();
  prepared.material.map?.dispose(); prepared.material.dispose();
}

// Un exemplaire : { root (à placer), pose(dt, vitesse, vitesse de course, broutage 0..1, temps), detail(allégé ?) }
export function makeSmallAnimal(name, prepared, seed) {
  const def = SMALL_SPECIES[name], byName = {}, bones = [], at = {};
  for (const [n, parent, pos] of def.bones) {
    const bone = new THREE.Bone(); bone.name = n; at[n] = pos;
    if (parent) { bone.position.set(pos[0] - at[parent][0], pos[1] - at[parent][1], pos[2] - at[parent][2]); byName[parent].add(bone); }
    else bone.position.set(pos[0], pos[1], pos[2]);
    byName[n] = bone; bones.push(bone);
  }
  const mesh = new THREE.SkinnedMesh(prepared.near, prepared.material);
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
  const detail = (far) => { mesh.geometry = far ? prepared.far : prepared.near; };
  return { root: mesh, pose, detail };
}
