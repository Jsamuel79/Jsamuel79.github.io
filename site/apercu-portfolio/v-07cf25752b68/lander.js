// Atterrisseur modelé en code. Il se pose sur la Lune quand on arrive à sa section.
import * as THREE from "three";
import { foilNormal, mergeStatic } from "./common.js";

function strut(a, b, r, mat) {
  const d = b.clone().sub(a); const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length(), 12), mat);
  m.position.copy(a).add(b).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  m.castShadow = m.receiveShadow = true; return m;
}

function makeLander() {
  const g = new THREE.Group();
  const fn = foilNormal(512, 3, 1100); fn.repeat.set(2, 1);
  const gold = new THREE.MeshPhysicalMaterial({ color: 0xd8a13c, metalness: 1, roughness: 0.27, normalMap: fn, normalScale: new THREE.Vector2(0.8, 0.8) });
  const kapton = new THREE.MeshPhysicalMaterial({ color: 0x1a1612, metalness: 0.6, roughness: 0.35, normalMap: fn, normalScale: new THREE.Vector2(0.5, 0.5) });
  const alu = new THREE.MeshStandardMaterial({ color: 0xb9b7b0, metalness: 0.85, roughness: 0.42, flatShading: true });
  const steel = new THREE.MeshStandardMaterial({ color: 0x8d8b86, metalness: 1, roughness: 0.35 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2c2b29, metalness: 1, roughness: 0.38, side: THREE.DoubleSide });
  const white = new THREE.MeshStandardMaterial({ color: 0xe8e6e0, roughness: 0.55, side: THREE.DoubleSide });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x0b0d10, metalness: 0, roughness: 0.05, clearcoat: 1 });
  const add = (m) => { m.castShadow = m.receiveShadow = true; g.add(m); return m; };

  // étage de descente : octogone en feuille d'or, deux faces en kapton noir
  const desc = add(new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.32, 8, 1), [gold, alu, alu]));
  desc.position.y = 0.62; desc.rotation.y = Math.PI / 8;
  for (const k of [0, 4]) {
    const a = (k + 0.5) * Math.PI / 4 + Math.PI / 8; const p = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.3), kapton);
    p.position.set(Math.sin(a) * 0.428, 0.62, Math.cos(a) * 0.428); p.rotation.y = a; add(p);
  }
  // étage de remontée : facettes d'aluminium, hublots, trappe
  const asc = add(new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.34, 0.34, 6, 1), alu)); asc.position.y = 0.95;
  const top = add(new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.29, 0.08, 6, 1), alu)); top.position.y = 1.16;
  const hatch = add(new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.07, 24), steel)); hatch.position.y = 1.23;
  for (const s of [-1, 1]) {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(0.075, 0.06), glass); w.position.set(s * 0.075, 1.0, 0.312); w.rotation.set(-0.1, s * 0.22, 0); add(w);
  }
  // propulseurs d'attitude, quatre grappes
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + k * Math.PI / 2; const q = new THREE.Group(); q.position.set(Math.sin(a) * 0.36, 1.02, Math.cos(a) * 0.36); q.rotation.y = a;
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.07), alu); q.add(box);
    for (const [x, y, z, rx, rz] of [[0, 0.06, 0, 0, 0], [0, -0.06, 0, Math.PI, 0], [0.06, 0, 0, 0, -Math.PI / 2], [-0.06, 0, 0, 0, Math.PI / 2]]) {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.018, 0.04, 12, 1, true), dark); c.position.set(x, y, z); c.rotation.set(rx, 0, rz); q.add(c);
    }
    q.traverse((o) => { if (o.isMesh) o.castShadow = true; }); g.add(q);
  }
  // antenne sur bras
  const boom = strut(new THREE.Vector3(-0.22, 1.12, -0.1), new THREE.Vector3(-0.42, 1.36, -0.18), 0.01, steel); g.add(boom);
  const dp = []; for (let i = 0; i <= 12; i++) { const t = i / 12; dp.push(new THREE.Vector2(t * 0.11, t * t * 0.045)); }
  const dishPivot = new THREE.Group(); dishPivot.position.set(-0.43, 1.37, -0.18); g.add(dishPivot);
  const dish = new THREE.Mesh(new THREE.LatheGeometry(dp, 32), white); dish.rotation.set(-0.5, 0, 0.6); dish.castShadow = true; dishPivot.add(dish);
  // tuyère
  const bp = [[0.07, 0.46], [0.08, 0.42], [0.11, 0.36], [0.15, 0.3], [0.175, 0.26]].map(([r, y]) => new THREE.Vector2(r, y));
  add(new THREE.Mesh(new THREE.LatheGeometry(bp, 40), dark));
  // jambes : jambe principale, deux bras secondaires, semelle
  const legMat = new THREE.MeshPhysicalMaterial({ color: 0xb88a3a, metalness: 0.9, roughness: 0.38, normalMap: fn, normalScale: new THREE.Vector2(0.3, 0.3) });
  const pp = [[0, 0.0], [0.1, 0.0], [0.12, 0.025], [0.1, 0.045], [0.02, 0.05]].map(([r, y]) => new THREE.Vector2(r, y));
  for (let k = 0; k < 4; k++) {
    const a = k * Math.PI / 2; const dir = new THREE.Vector3(Math.sin(a), 0, Math.cos(a)); const side = new THREE.Vector3(dir.z, 0, -dir.x);
    const hip = dir.clone().multiplyScalar(0.44).setY(0.72), foot = dir.clone().multiplyScalar(0.98).setY(0.07);
    g.add(strut(hip, foot, 0.022, legMat));
    const knee = hip.clone().lerp(foot, 0.55);
    for (const s of [-1, 1]) g.add(strut(dir.clone().multiplyScalar(0.4).addScaledVector(side, s * 0.2).setY(0.5), knee, 0.011, steel));
    const pad = add(new THREE.Mesh(new THREE.LatheGeometry(pp, 32), steel)); pad.position.copy(foot).setY(0.0);
  }
  // balise clignotante
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.018, 12, 8), new THREE.MeshBasicMaterial({ color: 0xff3b2f }));
  beacon.position.set(0.1, 1.275, 0.0); g.add(beacon);
  mergeStatic(g, new Set([dishPivot, beacon]));
  return { g, dishPivot, beacon };
}


// Jet du moteur principal : cône additif qui scintille, et une lumière chaude.
function makePlume() {
  const geo = new THREE.ConeGeometry(0.16, 1, 32, 1, true); geo.translate(0, -0.5, 0);
  const mat = new THREE.ShaderMaterial({
    uniforms: { power: { value: 1 }, time: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `uniform float power, time; varying vec2 vUv;
      void main(){ float along=1.-vUv.y; float edge=sin(vUv.x*3.14159*2.)*0.5+0.5;
        float flick=0.8+0.2*sin(time*60.+vUv.x*40.);
        float a=pow(1.-along,1.6)*power*flick*(0.55+0.45*edge);
        vec3 c=mix(vec3(1.,.55,.2), vec3(1.,.95,.8), pow(1.-along,4.));
        gl_FragColor=vec4(c*a*1.6, a); }`,
  });
  const m = new THREE.Mesh(geo, mat); m.position.y = 0.27; m.renderOrder = 2;
  return m;
}

// Poussière soulevée près du sol.
function makeDust() {
  const N = 140, pos = new Float32Array(N * 3), seed = [];
  for (let i = 0; i < N; i++) seed.push({ a: Math.random() * Math.PI * 2, s: 0.5 + Math.random(), h: Math.random() });
  const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({ color: 0xb9b2a6, size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false });
  const pts = new THREE.Points(geo, mat); pts.frustumCulled = false;
  return { pts, update(amount, t) {
    for (let i = 0; i < N; i++) { const k = seed[i]; const r = (0.3 + ((t * 0.6 * k.s + k.h) % 1) * 1.4); pos[i * 3] = Math.cos(k.a) * r; pos[i * 3 + 1] = 0.02 + k.h * 0.12 * (1 - r / 1.7); pos[i * 3 + 2] = Math.sin(k.a) * r; }
    geo.attributes.position.needsUpdate = true; mat.opacity = 0.55 * amount;
  } };
}

export function createLander() {
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const { g, dishPivot, beacon } = makeLander(); body.add(g);
  const plume = makePlume(); body.add(plume);
  const glow = new THREE.PointLight(0xffa64a, 0, 0.35, 2); glow.position.y = 0.05; body.add(glow);
  const dust = makeDust(); root.add(dust.pts);
  return {
    root,
    // descent : 0 en haut, 1 posé
    update(t, descent, still) {
      const e = 1 - Math.pow(1 - descent, 2.2);
      const alt = still ? 0 : (1 - e) * 2.2 + (descent === 0 ? 0.08 * Math.sin(t * 1.7) : 0);
      body.position.y = alt;
      const thrust = still ? 0 : (descent < 0.995 ? 0.6 + 0.4 * (1 - e) : 0) * Math.min(1, (1 - descent) * 40);
      plume.material.uniforms.power.value = thrust; plume.material.uniforms.time.value = t;
      plume.scale.set(1, 0.45 + thrust * 0.45 + 0.05 * Math.sin(t * 37), 1); plume.visible = thrust > 0.01;
      glow.intensity = thrust * 0.06;
      dust.update(still ? 0 : thrust * Math.max(0, 1 - alt / 1.2), t);
      if (!still) { dishPivot.rotation.y = t * 0.6; beacon.visible = (t % 1.6) < 0.18; } else beacon.visible = true;
    },
  };
}
