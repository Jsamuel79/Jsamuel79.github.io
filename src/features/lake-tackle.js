// Lac : canne à pêche modelée en code (liège, moulinet, anneaux, scion qui plie), fil et bouchon.
import * as THREE from 'three';

export function makeTackle() {
  const disposables = [], keep = (x) => { disposables.push(x); return x; };
  const std = (color, roughness, metalness = 0) => keep(new THREE.MeshStandardMaterial({ color, roughness, metalness }));
  const cork = std('#b98a55', 0.9), blank = std('#1d2a33', 0.35, 0.4), metal = std('#c9ccd2', 0.25, 0.9), dark = std('#17181a', 0.5, 0.5);
  const add = (parent, geometry, material, y = 0, x = 0, z = 0) => { const m = new THREE.Mesh(keep(geometry), material); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m; };

  // La canne s'étend selon +Y depuis le talon ; quatre brins articulés pour la courbure.
  const rod = new THREE.Group(); rod.name = 'lake-rod';
  add(rod, new THREE.CylinderGeometry(0.02, 0.022, 0.34, 12), cork, 0.17);
  add(rod, new THREE.SphereGeometry(0.024, 10, 8), dark, 0);
  add(rod, new THREE.CylinderGeometry(0.016, 0.016, 0.09, 10), metal, 0.385);
  add(rod, new THREE.BoxGeometry(0.012, 0.018, 0.07), metal, 0.385, 0, 0.04);
  const reel = new THREE.Group(); reel.position.set(0, 0.385, 0.082); rod.add(reel);
  const spool = add(reel, new THREE.CylinderGeometry(0.045, 0.045, 0.04, 18), dark); spool.rotation.z = Math.PI / 2;
  for (const x of [-0.022, 0.022]) { const rim = add(reel, new THREE.TorusGeometry(0.045, 0.006, 8, 24), metal, 0, x); rim.rotation.y = Math.PI / 2; }
  add(reel, new THREE.BoxGeometry(0.008, 0.06, 0.01), metal, 0.018, 0.036);
  const joints = [];
  let parent = rod, base = 0.43;
  const LEN = 0.44, radii = [0.012, 0.0095, 0.007, 0.0048, 0.0025];
  for (let i = 0; i < 4; i++) {
    const j = new THREE.Group(); j.position.y = base; parent.add(j); joints.push(j);
    add(j, new THREE.CylinderGeometry(radii[i + 1], radii[i], LEN, 8), blank, LEN / 2);
    const ring = add(j, new THREE.TorusGeometry(0.016 - i * 0.0025, 0.0022, 6, 14), metal, LEN * 0.9, 0, radii[i] + 0.012 - i * 0.002); ring.rotation.x = Math.PI / 2;
    parent = j; base = LEN;
  }
  const tip = new THREE.Object3D(); tip.position.set(0, LEN, 0.006); parent.add(tip);

  // Bouchon : flotteur rouge et blanc à antenne ; origine à la ligne de flottaison.
  const bobber = new THREE.Group(); bobber.name = 'lake-bobber';
  const profile = (from, to) => { const pts = []; for (let i = 0; i <= 8; i++) { const a = from + ((to - from) * i) / 8; pts.push(new THREE.Vector2(Math.max(0.001, Math.sin(a) * 0.055), -Math.cos(a) * 0.062)); } return pts; };
  add(bobber, new THREE.LatheGeometry(profile(0, Math.PI / 2), 20), std('#f2efe6', 0.4), 0.012);
  add(bobber, new THREE.LatheGeometry(profile(Math.PI / 2, Math.PI), 20), std('#e0261c', 0.35), 0.012);
  add(bobber, new THREE.CylinderGeometry(0.005, 0.005, 0.11, 6), std('#e0261c', 0.4), 0.12);
  add(bobber, new THREE.SphereGeometry(0.012, 8, 6), std('#ffd21e', 0.4), 0.178);
  bobber.visible = false;

  const N = 24, pos = new Float32Array(N * 3);
  const lineGeo = keep(new THREE.BufferGeometry()); lineGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  const lineMat = keep(new THREE.LineBasicMaterial({ color: '#e8eef2', transparent: true, opacity: 0.75 }));
  const line = new THREE.Line(lineGeo, lineMat); line.frustumCulled = false; line.visible = false; line.renderOrder = 3;

  const a = new THREE.Vector3(), b = new THREE.Vector3();
  function drawLine(end, sag, floorY) {
    rod.updateWorldMatrix(true, true); tip.getWorldPosition(a);
    for (let i = 0; i < N; i++) {
      const t = i / (N - 1); b.lerpVectors(a, end, t); b.y -= sag * 4 * t * (1 - t);
      if (i < N - 1) b.y = Math.max(b.y, floorY);
      pos[i * 3] = b.x; pos[i * 3 + 1] = b.y; pos[i * 3 + 2] = b.z;
    }
    lineGeo.attributes.position.needsUpdate = true; line.visible = true;
  }
  // flex > 0 : le scion plie vers l'avant (vers le poisson)
  const bend = (flex) => joints.forEach((j, i) => (j.rotation.x = flex * (0.04 + i * 0.07)));
  const turnReel = (d) => { reel.rotation.x += d; };
  return { rod, tip, bobber, line, drawLine, bend, turnReel, dispose() { for (const d of disposables) d.dispose(); } };
}
