// Allègement des qualités moyenne et basse (téléphones). En qualité haute, ce module ne touche à rien.
//   décor (désert, rochers, objets, roseaux) : un second index simplifié sur les mêmes sommets, échangé selon le niveau (réversible) ;
//   ombre de la voiture (moyenne) : une seule silhouette simplifiée à la place des ~50 pièces ;
//   textures des modèles (niveau de départ moyen ou bas seulement) : réduites avant d'occuper la mémoire du GPU.
import * as THREE from 'three';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';

// part des triangles gardée : [haute, moyenne, basse]
export const KEEP = { desert: [1, 0.45, 0.2], rocks: [1, 0.45, 0.2], props: [1, 0.45, 0.25], 'lake-reeds': [1, 0.6, 0.4] };
const ERROR = [0, 0.04, 0.12]; // écart toléré, rapporté à la taille de l'objet
const MIN_TRIS = 300; // en dessous, rien à gagner
const MAPS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap'];

// Plus grand côté d'une texture : [haute, moyenne, basse]. Les panneaux (texte) et les robes des animaux gardent plus.
export function textureCap(group, level, slot = 'map') {
  if (level === 0) return Infinity;
  const readable = group.startsWith('sign');
  if (level === 1) return readable ? 1024 : slot === 'map' ? 512 : 256; // relief et rugosité : moitié moins
  return readable || group === 'animals' ? 512 : 256;
}
// Taille réduite [l, h], ou null si l'image reste telle quelle (déjà petite, ou bande de palette qu'une réduction mélangerait).
export function shrunkSize(w, h, cap) {
  const long = Math.max(w, h);
  if (long <= cap || long >= 4 * Math.min(w, h)) return null;
  const k = cap / long;
  return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
}

// Index simplifié (mêmes sommets), ou null s'il n'y a rien à gagner. MeshoptSimplifier.ready doit être résolu.
export function simplifiedIndex(geometry, keep, error) {
  const pos = geometry.attributes.position, src = geometry.index, count = src ? src.count : pos.count;
  if (keep >= 1 || count / 3 <= MIN_TRIS || geometry.groups.length > 1) return null;
  const positions = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) { positions[i * 3] = pos.getX(i); positions[i * 3 + 1] = pos.getY(i); positions[i * 3 + 2] = pos.getZ(i); }
  const indices = new Uint32Array(count);
  for (let i = 0; i < count; i++) indices[i] = src ? src.getX(i) : i;
  const target = Math.max(MIN_TRIS, Math.floor((count / 3) * keep)) * 3;
  let [out] = MeshoptSimplifier.simplify(indices, positions, 3, target, error);
  // coutures (arêtes vives, dépliages) qui bloquent la réduction : on accepte de les franchir
  if (out.length > target * 1.5) [out] = MeshoptSimplifier.simplify(indices, positions, 3, target, error, ['Permissive']);
  if (!out.length || out.length > count * 0.9) return null;
  return new THREE.BufferAttribute(pos.count > 65535 ? out : new Uint16Array(out), 1);
}

export function setGeometryLevel(geometry, keeps, level) {
  const lean = (geometry.userData.lean ||= { full: geometry.index, at: [] });
  if (level && lean.at[level] === undefined) {
    geometry.setIndex(lean.full); // la simplification part toujours du maillage complet
    lean.at[level] = simplifiedIndex(geometry, keeps[level], ERROR[level]);
  }
  const want = (level && lean.at[level]) || lean.full;
  if (geometry.index !== want) geometry.setIndex(want);
}

// Silhouette de la voiture en un seul maillage, pour son ombre : pièces opaques fusionnées puis simplifiées.
export function carSilhouette(model, casters, triangles = 2500) {
  model.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(model.matrixWorld).invert(), m = new THREE.Matrix4(), v = new THREE.Vector3();
  const positions = [], indices = [];
  for (const mesh of casters) {
    const g = mesh.geometry, pos = g.attributes.position, base = positions.length / 3;
    m.multiplyMatrices(inv, mesh.matrixWorld);
    for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(m); positions.push(v.x, v.y, v.z); }
    for (let i = 0, n = g.index ? g.index.count : pos.count; i < n; i++) indices.push(base + (g.index ? g.index.getX(i) : i));
  }
  const p = new Float32Array(positions), all = new Uint32Array(indices);
  const [out] = MeshoptSimplifier.simplifySloppy(all, p, 3, null, Math.min(all.length, triangles * 3), 0.3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(p, 3)); geo.setIndex(new THREE.BufferAttribute(out, 1));
  geo.computeBoundingSphere();
  const proxy = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false }));
  proxy.material.shadowSide = THREE.DoubleSide;
  proxy.castShadow = true; proxy.renderOrder = -5; proxy.name = 'car-shadow';
  return proxy;
}

const inside = (o, root) => { for (let p = o; p; p = p.parent) if (p === root) return true; return false; };

let state = null;

function updateCarShadow(st, ctx) {
  const model = ctx.car?.model; if (!model) return;
  const on = ctx.tierIndex === 1;
  if (on && !st.proxy) {
    st.casters = [];
    model.traverse((o) => { if (o.isMesh && o.castShadow) st.casters.push(o); });
    if (!st.casters.length) return;
    st.proxy = carSilhouette(model, st.casters);
    ctx.scene.add(st.proxy);
  }
  if (!st.proxy) return;
  st.proxy.visible = on;
  // une pièce tombée (damage.js la détache de la voiture) reprend sa propre ombre
  for (const mesh of st.casters) mesh.castShadow = !on || !inside(mesh, model);
}

function scanGeometries(ctx) {
  for (const [name, keeps] of Object.entries(KEEP)) {
    const root = ctx.scene.getObjectByName(name);
    root?.traverse((o) => { if (o.isMesh && o.name !== 'desert-shadow') setGeometryLevel(o.geometry, keeps, ctx.tierIndex); });
  }
}

function shrinkTextures(st, ctx) {
  const level = ctx.startTier ?? 0; if (!level) return;
  const bySource = new Map();
  for (const top of ctx.scene.children) top.traverse((o) => {
    for (const mat of [].concat(o.material || [])) {
      if (mat.alphaTest > 0 || mat.transparent) continue; // le canvas abîmerait les bords découpés
      for (const slot of MAPS) {
        const t = mat[slot];
        if (!t?.isTexture || t.isDataTexture || t.isRenderTargetTexture || t.isCubeTexture || st.done.has(t.source)) continue;
        let e = bySource.get(t.source);
        if (!e) bySource.set(t.source, (e = { textures: new Set(), cap: 0 }));
        e.textures.add(t); e.cap = Math.max(e.cap, textureCap(top.name, level, slot));
      }
    }
  });
  for (const [source, { textures, cap }] of bySource) {
    const img = source.data;
    if (!img?.width || img.width <= 4) continue; // pas encore arrivée
    st.done.add(source);
    const size = shrunkSize(img.width, img.height, cap);
    if (!size) continue;
    const cv = document.createElement('canvas'); [cv.width, cv.height] = size;
    cv.getContext('2d').drawImage(img, 0, 0, size[0], size[1]);
    for (const t of textures) t.dispose(); // la taille change : la place sur le GPU est refaite
    source.data = cv;
    for (const t of textures) t.needsUpdate = true;
  }
}

export default {
  name: 'lean',
  async init(ctx) {
    await MeshoptSimplifier.ready;
    state = { done: new WeakSet(), timer: 0, tier: -1, proxy: null, casters: [] };
    if (ctx.tierIndex) { scanGeometries(ctx); shrinkTextures(state, ctx); }
  },
  update(dt, ctx) {
    const st = state; if (!st) return;
    const changed = st.tier !== ctx.tierIndex;
    // le décor arrive en route (rochers, modèles lents) : on repasse une fois par seconde
    if (changed || (st.timer += dt) > 1) {
      st.timer = 0; st.tier = ctx.tierIndex;
      // en qualité haute depuis le début, rien n'a été modifié : rien à parcourir
      if (ctx.tierIndex || st.touched) { st.touched = true; scanGeometries(ctx); updateCarShadow(st, ctx); shrinkTextures(st, ctx); }
    }
    const model = ctx.car?.model;
    if (st.proxy?.visible && model) { st.proxy.position.copy(model.position); st.proxy.quaternion.copy(model.quaternion); }
  },
  dispose(ctx) {
    const st = state; if (!st) return;
    state = null;
    if (st.proxy) { ctx.scene.remove(st.proxy); st.proxy.geometry.dispose(); st.proxy.material.dispose(); }
    for (const mesh of st.casters) mesh.castShadow = true;
  },
};
