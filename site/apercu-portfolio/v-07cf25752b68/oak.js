// Caméra de profondeur du type OAK-D Lite, modelée en code pour cette page : boîtier en aluminium sombre,
// trois objectifs (deux en stéréo aux extrémités, la couleur au centre), mini trépied. Aucun logo ni marque.
// Vivante : voyant qui respire, mise au point, léger suivi du pointeur, cône de vision discret.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeStatic } from "./common.js";

// Aluminium brossé : rugosité striée dans le sens de la longueur.
function brushed() {
  const c = document.createElement("canvas"); c.width = 512; c.height = 64; const g = c.getContext("2d");
  let s = 5; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  g.fillStyle = "rgb(110,110,110)"; g.fillRect(0, 0, 512, 64);
  for (let i = 0; i < 900; i++) { const v = 80 + r() * 80 | 0; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(r() * 512, r() * 64, 40 + r() * 220, 1); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}

function lens(r, mats) {
  const g = new THREE.Group();
  const bezel = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.34, r * 1.4, 0.01, 48), mats.ring); bezel.rotation.x = Math.PI / 2; g.add(bezel);
  const lip = new THREE.Mesh(new THREE.TorusGeometry(r * 1.12, r * 0.07, 8, 48), mats.chrome); lip.position.z = 0.005; g.add(lip);
  const well = new THREE.Mesh(new THREE.CircleGeometry(r * 1.1, 40), mats.black); well.position.z = 0.0052; g.add(well);
  const pupil = new THREE.Mesh(new THREE.CircleGeometry(r * 0.62, 40), mats.coat); pupil.position.z = 0.0058; g.add(pupil);
  const iris = new THREE.Mesh(new THREE.RingGeometry(r * 0.66, r * 0.86, 40), mats.ring); iris.position.z = 0.0056; g.add(iris);
  const glass = new THREE.Mesh(new THREE.SphereGeometry(r * 1.12, 40, 10, 0, Math.PI * 2, 0, Math.PI * 0.3), mats.glass);
  glass.rotation.x = Math.PI / 2; glass.scale.set(1, 0.32, 1); glass.position.z = 0.0045; glass.renderOrder = 3; g.add(glass);
  return { g, pupil, iris };
}

// Cône de vision : pyramide ouverte, additive, qui s'efface avec la distance.
function makeCone(L) {
  const hx = Math.tan(THREE.MathUtils.degToRad(69 / 2)) * L, hy = Math.tan(THREE.MathUtils.degToRad(54 / 2)) * L;
  const c = [[-hx, -hy], [hx, -hy], [hx, hy], [-hx, hy]];
  const pos = [], along = [], lpos = [], lalong = [];
  for (let i = 0; i < 4; i++) {
    const a = c[i], b = c[(i + 1) % 4];
    pos.push(0, 0, 0, a[0], a[1], L, b[0], b[1], L); along.push(0, 1, 1);
    lpos.push(0, 0, 0, a[0], a[1], L); lalong.push(0, 1);
  }
  const mat = (k) => new THREE.ShaderMaterial({
    uniforms: { op: { value: 0 }, color: { value: new THREE.Color(0xbfe4ff) } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: `attribute float along; varying float vA; void main(){ vA=along; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `uniform float op; uniform vec3 color; varying float vA;
      void main(){ float a=op*${k.toFixed(3)}*smoothstep(0.,0.12,vA)*pow(1.-vA,1.7); gl_FragColor=vec4(color*a,1.); }`,
  });
  const gf = new THREE.BufferGeometry(); gf.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); gf.setAttribute("along", new THREE.Float32BufferAttribute(along, 1));
  const gl = new THREE.BufferGeometry(); gl.setAttribute("position", new THREE.Float32BufferAttribute(lpos, 3)); gl.setAttribute("along", new THREE.Float32BufferAttribute(lalong, 1));
  const fill = new THREE.Mesh(gf, mat(0.045)), edges = new THREE.LineSegments(gl, mat(0.3));
  fill.renderOrder = edges.renderOrder = 4;
  // repères de mise au point : quatre coins, dans le plan de netteté
  const bp = [], s = 0.32;
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) bp.push(sx, sy, 0, sx * (1 - s), sy, 0, sx, sy, 0, sx, sy * (1 - s), 0);
  const gb = new THREE.BufferGeometry(); gb.setAttribute("position", new THREE.Float32BufferAttribute(bp, 3));
  const bm = new THREE.LineBasicMaterial({ color: 0xd8efff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  const brackets = new THREE.LineSegments(gb, bm); brackets.renderOrder = 4;
  const g = new THREE.Group(); g.add(fill, edges, brackets);
  return { g, fill, edges, brackets, hx: hx / L, hy: hy / L };
}

export function createOak() {
  const root = new THREE.Group(), inner = new THREE.Group(); root.add(inner);
  const rough = brushed();
  const alu = new THREE.MeshPhysicalMaterial({ color: 0x4a5058, metalness: 0.55, roughness: 0.46, roughnessMap: rough, anisotropy: 0.6, clearcoat: 0.2, clearcoatRoughness: 0.55 });
  const mats = {
    ring: new THREE.MeshStandardMaterial({ color: 0x15161a, metalness: 0.9, roughness: 0.32 }),
    chrome: new THREE.MeshStandardMaterial({ color: 0x9aa0a8, metalness: 1, roughness: 0.18 }),
    black: new THREE.MeshBasicMaterial({ color: 0x010102 }),
    coat: new THREE.MeshPhysicalMaterial({ color: 0x0c0e18, metalness: 0.3, roughness: 0.12, iridescence: 1, iridescenceIOR: 1.7, iridescenceThicknessRange: [260, 620], envMapIntensity: 2.5 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x1a2030, metalness: 0, roughness: 0.03, transparent: true, opacity: 0.28, clearcoat: 1, clearcoatRoughness: 0.02, iridescence: 0.5, iridescenceIOR: 1.5, envMapIntensity: 3.5, depthWrite: false }),
  };
  const plastic = new THREE.MeshStandardMaterial({ color: 0x141518, roughness: 0.62, metalness: 0.1 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.9 });
  const faceMat = new THREE.MeshPhysicalMaterial({ color: 0x050607, roughness: 0.14, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.06 });

  // ---------- trépied ----------
  const tri = new THREE.Group(); inner.add(tri);
  const HUB = 0.52;
  for (let k = 0; k < 3; k++) {
    const a = k * Math.PI * 2 / 3 + Math.PI / 6, spread = 0.42, len = 0.6;
    const dir = new THREE.Vector3(Math.sin(a) * Math.sin(spread), -Math.cos(spread), Math.cos(a) * Math.sin(spread));
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.013, len, 14), plastic);
    leg.position.set(0, HUB, 0).addScaledVector(dir, len / 2 + 0.02); leg.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir); tri.add(leg);
    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.022, 14, 10), rubber); foot.position.set(0, HUB, 0).addScaledVector(dir, len + 0.03); tri.add(foot);
    const joint = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.045, 0.03), plastic); joint.position.set(0, HUB, 0).addScaledVector(dir, 0.035); joint.quaternion.copy(leg.quaternion); tri.add(joint);
  }
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.07, 24), plastic); hub.position.y = HUB + 0.01; tri.add(hub);
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.13, 20), mats.ring); col.position.y = HUB + 0.1; tri.add(col);
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.045, 0.06, 28), plastic); cup.position.y = HUB + 0.19; tri.add(cup);
  const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.05, 16), rubber); knob.rotation.z = Math.PI / 2; knob.position.set(0.075, HUB + 0.19, 0); tri.add(knob);
  const BALL = HUB + 0.245;
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.05, 28, 20), mats.chrome); ball.position.y = BALL; tri.add(ball);

  // ---------- tête : tourne sur la rotule ----------
  const head = new THREE.Group(); head.position.y = BALL; inner.add(head);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.026, 0.06, 16), mats.chrome); stem.position.y = 0.05; head.add(stem);
  const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.03, 32), plastic); plate.position.y = 0.09; head.add(plate);
  const BODY_Y = 0.105 + 0.14;
  const body = new THREE.Mesh(new RoundedBoxGeometry(0.91, 0.28, 0.175, 4, 0.045), alu); body.position.y = BODY_Y; head.add(body);
  // face avant en verre noir, légèrement en retrait des arêtes
  const face = new THREE.Mesh(new RoundedBoxGeometry(0.84, 0.215, 0.01, 3, 0.004), faceMat); face.position.set(0, BODY_Y, 0.0868); head.add(face);
  const Z = 0.0875 + 0.004;
  const L1 = lens(0.034, mats), L2 = lens(0.034, mats), RGB = lens(0.05, mats);
  L1.g.position.set(-0.375, BODY_Y, Z); L2.g.position.set(0.375, BODY_Y, Z); RGB.g.position.set(0, BODY_Y, Z);
  head.add(L1.g, L2.g, RGB.g);
  // voyant d'état
  const ledMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
  const led = new THREE.Mesh(new THREE.CircleGeometry(0.0075, 20), ledMat); led.position.set(0.19, BODY_Y + 0.072, Z - 0.002); head.add(led);
  // dos : prise USB-C et vis du support
  const usb = new THREE.Mesh(new RoundedBoxGeometry(0.09, 0.032, 0.012, 2, 0.012), mats.black); usb.position.set(0.18, BODY_Y, -0.088); head.add(usb);
  const groove = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.004, 0.004), mats.ring); groove.position.set(0, BODY_Y + 0.141, 0); head.add(groove);
  head.traverse((o) => { if (o.isMesh && o !== led) o.castShadow = o.receiveShadow = true; });
  tri.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
  mergeStatic(tri);

  // ---------- cône de vision ----------
  const CL = 0.8, cone = makeCone(CL); cone.g.position.set(0, BODY_Y, Z + 0.01); head.add(cone.g);

  const st = { yaw: 0.5, pitch: 0.06, vy: 0, vp: 0, power: 0, afT: -10, focus: 0.55, focusTo: 0.55, moving: false, lastAf: 0 };
  const ledCol = new THREE.Color(0.55, 0.82, 1.0);

  function focusEvent(t) { st.afT = t; st.lastAf = t; st.focusTo = 0.42 + Math.random() * 0.3; }

  return {
    root, state: st,
    // aim : {x, y} du pointeur par rapport à l'objet à l'écran (-1..1), ou null (écran tactile, rien à suivre)
    update(t, dt, still, active, aim) {
      if (still) {
        st.yaw = 0.5; st.pitch = 0.06; st.power = 1; st.focus = 0.55;
        head.rotation.set(st.pitch, st.yaw, 0, "YXZ");
        ledMat.color.copy(ledCol).multiplyScalar(2.2);
        cone.fill.material.uniforms.op.value = cone.edges.material.uniforms.op.value = 1;
        const f = st.focus * CL; cone.brackets.position.z = f; cone.brackets.scale.set(cone.hx * f * 0.34, cone.hy * f * 0.34, 1); cone.brackets.material.opacity = 0.45;
        RGB.pupil.scale.setScalar(1); return;
      }
      // réveil à l'arrivée de la caméra, sommeil quand elle s'en va
      const was = st.power; st.power += ((active ? 1 : 0) - st.power) * (1 - Math.exp(-dt * 2.5));
      if (was < 0.5 && st.power >= 0.5) focusEvent(t);
      let ty, tp;
      if (aim) { ty = 0.5 + 0.38 * THREE.MathUtils.clamp(aim.x, -1, 1); tp = 0.05 - 0.22 * THREE.MathUtils.clamp(aim.y, -1, 1); }
      else { ty = 0.56 + 0.2 * Math.sin(t * 0.32) * Math.min(1, 0.5 + 0.5 * Math.sin(t * 0.11 + 1)); tp = 0.07 + 0.04 * Math.sin(t * 0.23); } // balayage lent, cône toujours vers la droite
      const k = 1 - Math.exp(-dt * 3.2), py = st.yaw, pp = st.pitch;
      st.yaw += (ty - st.yaw) * k; st.pitch += (tp - st.pitch) * k;
      const speed = Math.hypot(st.yaw - py, st.pitch - pp) / Math.max(dt, 1e-3);
      // mise au point quand la tête s'arrête de tourner, et de temps en temps à l'arrêt
      if (speed > 0.25) st.moving = true;
      else if (st.moving && speed < 0.06) { st.moving = false; focusEvent(t); }
      if (active && t - st.lastAf > 6.5) focusEvent(t);
      head.rotation.set(st.pitch, st.yaw, 0, "YXZ");
      inner.position.y = 0.012 * Math.sin(t * 0.8);
      // mise au point : le plan de netteté glisse, les repères se resserrent
      const w = t - st.afT, settle = Math.exp(-Math.max(w, 0) * 7);
      st.focus += (st.focusTo - st.focus) * (1 - Math.exp(-dt * 6));
      const f = st.focus * CL, sc = 0.34 * (1 + 0.45 * settle);
      cone.brackets.position.z = f; cone.brackets.scale.set(cone.hx * f * sc, cone.hy * f * sc, 1);
      const blinkA = w < 0.35 ? (Math.floor(w * 22) % 2 ? 0.25 : 0.9) : 0.5;
      cone.brackets.material.opacity = blinkA * st.power;
      cone.fill.material.uniforms.op.value = cone.edges.material.uniforms.op.value = st.power;
      RGB.pupil.scale.setScalar(1 - 0.1 * settle + 0.03 * Math.sin(st.focus * 20));
      RGB.iris.scale.setScalar(1 + 0.05 * settle);
      // voyant : respire doucement, s'avive à chaque mise au point
      const breath = 0.55 + 0.45 * Math.sin(t * 1.6);
      ledMat.color.copy(ledCol).multiplyScalar(st.power * (1.2 + 1.4 * breath + 2.5 * settle));
    },
  };
}
