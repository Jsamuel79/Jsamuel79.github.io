// Lac, la nuit : deux lanternes (barque et bout du ponton) sans aucune lumière de plus. Verre émissif, halo en sprite, flaque
// de lumière additive, et un peu d'émissif sur la barque, le rameur, le ponton, le bouchon et le poisson pour qu'ils se lisent.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const WARM = new THREE.Color('#ffb55c');

function radial(inner) {
  const n = 64, data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const d = Math.min(1, Math.hypot(x - (n - 1) / 2, y - (n - 1) / 2) / ((n - 1) / 2)), a = (1 - d) ** inner;
    data.set([255, 255, 255, Math.round(a * 255)], (y * n + x) * 4);
  }
  const t = new THREE.DataTexture(data, n, n); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

export function makeNight() {
  const owned = [], keep = (x) => { owned.push(x); return x; };
  const haloMap = keep(radial(2.4)), poolMap = keep(radial(1.6));
  const additive = (extra) => ({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false, opacity: 0, ...extra });
  const iron = keep(new THREE.MeshStandardMaterial({ color: '#33302c', roughness: 0.5, metalness: 0.6 }));
  const glass = keep(new THREE.MeshBasicMaterial({ color: '#8a6a3c', toneMapped: false }));
  const halos = [], pools = [], glowing = [];
  const halo = (size, color, strength) => {
    const s = new THREE.Sprite(keep(new THREE.SpriteMaterial(additive({ map: haloMap, color })))); s.scale.setScalar(size); s.renderOrder = 4; s.visible = false;
    halos.push({ sprite: s, strength }); return s;
  };
  const pool = (radius, strength) => {
    const g = keep(new THREE.PlaneGeometry(radius * 2, radius * 2)); g.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, keep(new THREE.MeshBasicMaterial(additive({ map: poolMap, color: WARM })))); m.renderOrder = 3; m.visible = false;
    pools.push({ mesh: m, strength }); return m;
  };
  // lanterne : pied, cage et chapeau en fer (un seul maillage), verre au milieu ; origine au pied
  function lantern(post, thick = 0.014) {
    const g = new THREE.Group();
    const at = (geometry, y, x = 0, z = 0) => geometry.translate(x, y, z);
    const parts = [
      at(new THREE.CylinderGeometry(thick * 0.8, thick, post, 8), post / 2), at(new THREE.CylinderGeometry(0.062, 0.05, 0.025, 12), post + 0.012),
      at(new THREE.ConeGeometry(0.075, 0.055, 12), post + 0.163), at(new THREE.TorusGeometry(0.024, 0.004, 6, 14), post + 0.21),
      ...[0, 1, 2, 3].map((i) => at(new THREE.CylinderGeometry(0.004, 0.004, 0.12, 5), post + 0.08, Math.cos((i * Math.PI) / 2) * 0.05, Math.sin((i * Math.PI) / 2) * 0.05)),
    ];
    const frame = new THREE.Mesh(keep(mergeGeometries(parts)), iron); frame.castShadow = true;
    for (const p of parts) p.dispose();
    const bulb = new THREE.Mesh(keep(at(new THREE.CylinderGeometry(0.044, 0.044, 0.11, 12), post + 0.08)), glass);
    const h = halo(0.9, WARM, 0.85); h.position.y = post + 0.08;
    g.add(frame, bulb, h);
    return g;
  }
  // matière qui « reçoit » la lanterne : un peu de sa propre couleur en émissif, selon la nuit
  function lit(material, strength) {
    const base = material.color.clone();
    if (material.map) material.emissiveMap = material.map;
    // couleurs par sommet (rameur, ponton) : l'émissif doit les suivre, sinon tout vire à l'orange uni
    if (material.vertexColors) {
      const before = material.onBeforeCompile; // une retouche déjà posée (voile du ponton) reste appliquée
      material.onBeforeCompile = (shader, renderer) => { before.call(material, shader, renderer); shader.fragmentShader = shader.fragmentShader.replace('vec3 totalEmissiveRadiance = emissive;', 'vec3 totalEmissiveRadiance = emissive * vColor.rgb;'); };
    }
    material.needsUpdate = true;
    glowing.push({ material, base, strength });
  }
  let last = -1;
  function update(nightness) {
    const n = Math.max(0, Math.min(1, nightness));
    if (n === last || (n > 0 && Math.abs(n - last) < 0.004)) return;
    last = n;
    const on = n > 0.03;
    glass.color.set('#8a6a3c').lerp(_hot.set('#ffd9a0'), n);
    for (const h of halos) { h.sprite.visible = on; h.sprite.material.opacity = h.strength * n; }
    for (const p of pools) { p.mesh.visible = on; p.mesh.material.opacity = p.strength * n; }
    for (const g of glowing) g.material.emissive.copy(g.base).multiply(WARM).multiplyScalar(g.strength * n);
  }
  return { lantern, halo, pool, lit, update, dispose() { for (const o of owned) o.dispose(); } };
}
const _hot = new THREE.Color();
