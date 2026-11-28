// Vieux terminal à écran cathodique et son clavier, modelés en code pour cette page.
// De vraies commandes de shell s'y tapent (sorties vérifiées avec dash et bash) ; les touches s'enfoncent.
// Invite neutre « $ » : rien n'est attribué au shell du projet 42sh.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export const SESSION = [
  ["echo hello | tr a-z A-Z", ["HELLO"]],
  ["x=6; echo $((x * 7))", ["42"]],
  ["printf 'b\\na\\nb\\n' | sort -u", ["a", "b"]],
  ["echo ok > f; cat < f", ["ok"]],
  ["ls nope 2>/dev/null || echo no", ["no"]],
  ["seq 5 | paste -sd+ - | bc", ["15"]],
];
const COLS = 32, ROWS = 14, PROMPT = "$ ";

// ---------- texte de l'écran ----------
function makeScreenText() {
  const W = 704, H = 528, c = document.createElement("canvas"); c.width = W; c.height = H; const g = c.getContext("2d");
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.NoColorSpace; tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter;
  let family = "monospace";
  const face = new FontFace("Fragment Mono", "url(./v-07cf25752b68/assets/fonts/fragment-mono-400.woff2)");
  let onReady = null;
  face.load().then((f) => { document.fonts.add(f); family = '"Fragment Mono", monospace'; onReady && onReady(); }).catch(() => {});
  function draw(lines, cursorOn) {
    g.fillStyle = "#000"; g.fillRect(0, 0, W, H);
    g.font = `100px ${family}`; const adv = g.measureText("M").width / 100;
    const LH = 35, size = Math.min(LH * 0.86, (W - 76) / COLS / adv), cw = size * adv;
    g.font = `${size}px ${family}`; g.textBaseline = "alphabetic"; g.fillStyle = "#fff";
    const x0 = (W - cw * COLS) / 2, y0 = (H - LH * ROWS) / 2;
    lines.forEach((l, r) => { for (let i = 0; i < l.length; i++) g.fillText(l[i], x0 + i * cw, y0 + r * LH + LH * 0.74); });
    if (cursorOn) { const r = lines.length - 1, col = lines[r].length; g.fillRect(x0 + col * cw + 1, y0 + r * LH + LH * 0.12, cw - 2, LH * 0.76); }
    tex.needsUpdate = true;
  }
  return { tex, draw, ready: (fn) => (onReady = fn) };
}

function crtMaterial(map) {
  return new THREE.ShaderMaterial({
    uniforms: { map: { value: map }, glowK: { value: 1 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `uniform sampler2D map; uniform float glowK; varying vec2 vUv;
      void main(){
        vec2 c=vUv*2.-1.; vec2 b=c*(1.+0.045*dot(c,c)); vec2 t=b*0.5+0.5;
        float l=texture2D(map,t).r;
        float g=0.; vec2 px=vec2(1./704.,1./528.);
        for(int i=0;i<8;i++){ float a=float(i)*0.785398; vec2 o=vec2(cos(a),sin(a)); g+=texture2D(map,t+o*px*3.).r+texture2D(map,t+o*px*7.).r*0.6; }
        g/=12.8;
        float scan=0.78+0.22*cos(t.y*264.*6.28318);
        vec3 amber=vec3(1.,.62,.2);
        vec3 col=amber*(l*1.7*scan+g*0.75*glowK)+vec3(.010,.007,.004);
        float edge=smoothstep(1.,0.93,max(abs(b.x),abs(b.y))*0.5+length(b)*0.36);
        col*=edge*smoothstep(1.55,0.5,length(c));
        col+=vec3(.55,.62,.7)*0.04*smoothstep(0.9,0.,length(c-vec2(-0.55,0.62)));
        gl_FragColor=vec4(col,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

function roundRect(s, w, h, r, cx = 0, cy = 0) {
  const x = cx - w / 2, y = cy - h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h); s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y); return s;
}

function walnut() {
  const c = document.createElement("canvas"); c.width = 1024; c.height = 512; const g = c.getContext("2d");
  let s = 9; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  g.fillStyle = "#3a2417"; g.fillRect(0, 0, 1024, 512);
  for (let i = 0; i < 260; i++) {
    const y = r() * 512, a = 4 + r() * 10, f = 0.004 + r() * 0.01, ph = r() * 6, l = r();
    g.strokeStyle = l > 0.5 ? `rgba(110,72,44,${0.15 + r() * 0.25})` : `rgba(20,11,6,${0.2 + r() * 0.3})`; g.lineWidth = 0.6 + r() * 2.4;
    g.beginPath(); for (let x = 0; x <= 1024; x += 16) g.lineTo(x, y + Math.sin(x * f + ph) * a + Math.sin(x * f * 3.1 + ph) * a * 0.3); g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

// ---------- clavier ----------
const KU = 0.062, KG = 0.0035, KT = 0.007, KH = 0.03;
function keyRows() {
  const L = (s) => s.split("").map((ch) => [ch, 1]);
  return [
    { z: -2.75, keys: [...Array(12)].map((_, i) => ["F", 1, i === 4 || i === 8 ? 0.5 : 0]), fn: true },
    { z: -1.6, keys: [["`~", 1], ...["1!", "2@", "3#", "4$", "5%", "6^", "7&", "8*", "9(", "0)", "-_", "=+"].map((k) => [k, 1]), ["Bksp", 2]] },
    { z: -0.6, keys: [["Tab", 1.5], ...L("qwertyuiop"), ["[{", 1], ["]}", 1], ["\\|", 1.5]] },
    { z: 0.4, keys: [["Ctrl", 1.75], ...L("asdfghjkl"), [";:", 1], ["'\"", 1], ["Return", 2.25]] },
    { z: 1.4, keys: [["Shift", 2.25], ...L("zxcvbnm"), [",<", 1], [".>", 1], ["/?", 1], ["Shift", 2.75]] },
    { z: 2.4, keys: [["Space", 7]] },
  ];
}

function makeKeyboard(caseMat) {
  const g = new THREE.Group();
  const W = 15.8 * KU, D = 6.9 * KU, hF = 0.032, hB = 0.075;
  const cg = new THREE.BoxGeometry(W, 1, D); const p = cg.attributes.position;
  for (let i = 0; i < p.count; i++) { const y = p.getY(i), z = p.getZ(i); p.setY(i, y > 0 ? hF + (hB - hF) * (0.5 - z / D) : 0); }
  cg.computeVertexNormals();
  const kcase = new THREE.Mesh(cg, caseMat); kcase.castShadow = kcase.receiveShadow = true; g.add(kcase);
  const slope = Math.atan2(hB - hF, D);
  const plate = new THREE.Group(); plate.position.y = (hF + hB) / 2 - 0.004; plate.rotation.x = slope; g.add(plate);
  const well = new THREE.Mesh(new THREE.BoxGeometry(15.2 * KU, 0.006, 6.4 * KU), new THREE.MeshStandardMaterial({ color: 0x1d1b18, roughness: 0.8 }));
  well.position.y = -0.001; plate.add(well);

  // légendes : un atlas de 8 × 8 cases
  const A = document.createElement("canvas"); A.width = A.height = 1024; const ag = A.getContext("2d");
  ag.fillStyle = "#fff"; ag.textAlign = "center"; ag.textBaseline = "middle";
  const keys = []; let cell = 0; const cells = {};
  const legend = (label) => {
    if (cells[label] !== undefined) return cells[label];
    const cx = (cell % 8) * 128 + 64, cy = Math.floor(cell / 8) * 128 + 64;
    if (label === "F" || label === "Space") {}
    else if (label.length === 1) { ag.font = "600 50px system-ui, sans-serif"; ag.fillText(label.toUpperCase(), cx - 14, cy - 12); }
    else if (label.length === 2) { ag.font = "600 40px system-ui, sans-serif"; ag.fillText(label[1], cx - 16, cy - 22); ag.fillText(label[0], cx - 16, cy + 22); }
    else { ag.font = "600 27px system-ui, sans-serif"; ag.fillText(label, cx, cy + 16); }
    return (cells[label] = cell++);
  };
  const LIGHT = new THREE.Color(0xe2d9c6), DARK = new THREE.Color(0x857d70), FN = new THREE.Color(0x5f5a53);
  for (const row of keyRows()) {
    const total = row.keys.reduce((s, k) => s + k[1] + (row.fn ? k[2] : 0), 0);
    let x = -total / 2;
    for (const [label, w, gap] of row.keys) {
      const word = label.length > 2 || label === "F";
      keys.push({ label, w, x: (x + w / 2) * KU, z: row.z * KU, cell: legend(label), color: row.fn ? FN : word && label !== "Space" ? DARK : LIGHT });
      x += w + (row.fn ? gap : 0);
    }
  }
  const atlas = new THREE.CanvasTexture(A); atlas.anisotropy = 8;
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const aKey = new THREE.InstancedBufferAttribute(new Float32Array(keys.length * 2), 2);
  keys.forEach((k, i) => aKey.setXY(i, k.w, k.cell)); geo.setAttribute("aKey", aKey);
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.legendMap = { value: atlas };
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute vec2 aKey; varying vec2 vLeg; varying float vTop; varying float vW; varying float vCell;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        float top = step(0.0, position.y);
        float hw = 0.5*aKey.x*${KU} - ${KG} - top*${KT}; float hd = 0.5*${KU} - ${KG} - top*${KT};
        transformed.x = sign(position.x)*hw; transformed.z = sign(position.z)*hd; transformed.y = (position.y + 0.5)*${KH};
        vLeg = vec2(position.x + 0.5, 0.5 - position.z); vTop = step(0.5, normal.y); vW = aKey.x; vCell = aKey.y;`);
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nuniform sampler2D legendMap; varying vec2 vLeg; varying float vTop; varying float vW; varying float vCell;")
      .replace("#include <color_fragment>", `#include <color_fragment>
        if (vTop > 0.5) {
          float cu = (vLeg.x - 0.5) * vW + 0.5, cv = vLeg.y;
          if (cu > 0.0 && cu < 1.0) {
            vec2 cell = vec2(mod(vCell, 8.0), floor(vCell / 8.0));
            float a = texture2D(legendMap, vec2((cell.x + cu) / 8.0, 1.0 - (cell.y + 1.0 - cv) / 8.0)).a;
            float l = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
            diffuseColor.rgb = mix(diffuseColor.rgb, l > 0.3 ? vec3(0.06, 0.055, 0.05) : vec3(0.8, 0.78, 0.72), a * 0.92);
          }
        }`);
  };
  const im = new THREE.InstancedMesh(geo, mat, keys.length); im.receiveShadow = true;
  const m4 = new THREE.Matrix4();
  keys.forEach((k, i) => { im.setColorAt(i, k.color); m4.makeTranslation(k.x, 0, k.z); im.setMatrixAt(i, m4); k.depth = 0; k.until = -1; });
  plate.add(im);
  return { g, keys, im, m4, size: { W, D, hB } };
}

// caractère -> touches à enfoncer
function keyFor(keys, ch) {
  const find = (fn) => keys.findIndex(fn);
  const shift = find((k) => k.label === "Shift");
  if (ch === " ") return [find((k) => k.label === "Space")];
  if (ch === "\n") return [find((k) => k.label === "Return")];
  if (/[a-z]/.test(ch)) return [find((k) => k.label === ch)];
  if (/[A-Z]/.test(ch)) return [find((k) => k.label === ch.toLowerCase()), shift];
  const base = find((k) => k.label.length === 2 && k.label[0] === ch); if (base >= 0) return [base];
  const sh = find((k) => k.label.length === 2 && k.label[1] === ch); if (sh >= 0) return [sh, shift];
  return [];
}

export function createTerminal() {
  const root = new THREE.Group();
  const beige = new THREE.MeshStandardMaterial({ color: 0xcfc6b0, roughness: 0.58, metalness: 0 });
  const beigeDark = new THREE.MeshStandardMaterial({ color: 0xb9af98, roughness: 0.62 });
  const bezelDark = new THREE.MeshStandardMaterial({ color: 0x2a2724, roughness: 0.7 });
  const add = (m, parent = root) => { m.castShadow = m.receiveShadow = true; parent.add(m); return m; };

  // bureau
  const desk = add(new THREE.Mesh(new RoundedBoxGeometry(1.36, 0.05, 1.15, 3, 0.018), new THREE.MeshStandardMaterial({ map: walnut(), roughness: 0.55 })));
  desk.position.set(0, -0.025, -0.04);

  // moniteur
  const mon = new THREE.Group(); mon.position.set(0, 0, -0.05); root.add(mon);
  const BW = 1.0, BH = 0.8, BY = 0.56;
  const shape = roundRect(new THREE.Shape(), BW, BH, 0.07);
  shape.holes.push(roundRect(new THREE.Path(), 0.78, 0.585, 0.06, 0, 0.035));
  const bezelGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.14, bevelEnabled: true, bevelThickness: 0.018, bevelSize: 0.014, bevelSegments: 3, curveSegments: 14 });
  const bezel = add(new THREE.Mesh(bezelGeo, [beige, beigeDark]), mon); bezel.position.set(0, BY, -0.14);
  const ringShape = roundRect(new THREE.Shape(), 0.79, 0.595, 0.06, 0, 0.035); ringShape.holes.push(roundRect(new THREE.Path(), 0.725, 0.535, 0.05, 0, 0.035));
  const ring = add(new THREE.Mesh(new THREE.ExtrudeGeometry(ringShape, { depth: 0.02, bevelEnabled: false, curveSegments: 14 }), bezelDark), mon); ring.position.set(0, BY, -0.075);
  // écran bombé
  const sg = new THREE.PlaneGeometry(0.75, 0.56, 30, 22); const sp = sg.attributes.position;
  for (let i = 0; i < sp.count; i++) { const nx = sp.getX(i) / 0.375, ny = sp.getY(i) / 0.28; sp.setZ(i, 0.03 * (1 - 0.5 * (nx * nx + ny * ny))); }
  sg.computeVertexNormals();
  const text = makeScreenText();
  const crt = new THREE.Mesh(sg, crtMaterial(text.tex)); crt.position.set(0, BY + 0.035, -0.095); mon.add(crt);
  const glare = new THREE.Mesh(sg, new THREE.MeshPhysicalMaterial({ color: 0x000000, roughness: 0.12, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, clearcoat: 1, envMapIntensity: 2.2, depthWrite: false }));
  glare.position.copy(crt.position); glare.position.z += 0.002; glare.renderOrder = 2; mon.add(glare);
  // arrière en tronc de pyramide
  const back = new THREE.BoxGeometry(0.97, 0.77, 0.5); const bp = back.attributes.position;
  for (let i = 0; i < bp.count; i++) if (bp.getZ(i) < 0) { bp.setX(i, bp.getX(i) * 0.6); bp.setY(i, bp.getY(i) * 0.66 + 0.04); }
  back.computeVertexNormals();
  const backM = add(new THREE.Mesh(back, beige), mon); backM.position.set(0, BY, -0.39);
  // ouïes d'aération sur le dessus de l'arrière
  const slits = [], slope = Math.atan2(0.385 * 0.34 - 0.04, 0.5);
  for (let i = 0; i < 9; i++) { const z = -0.2 - i * 0.034; const s = new THREE.BoxGeometry(0.34, 0.006, 0.014); s.rotateX(-slope); s.translate(0, 0.385 - (-0.14 - z) / 0.5 * (0.385 * 0.34 - 0.04) - 0.001, z); slits.push(s); }
  const vent = new THREE.Mesh(mergeGeometries(slits), bezelDark); vent.position.set(0, BY, 0); mon.add(vent);
  // pied
  const neck = add(new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.15, 0.22, 32), beigeDark), mon); neck.position.set(0, 0.13, -0.32);
  const foot = add(new THREE.Mesh(new RoundedBoxGeometry(0.62, 0.04, 0.5, 3, 0.015), beige), mon); foot.position.set(0, 0.02, -0.32);
  // bouton de luminosité et voyant
  const knob = add(new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.02, 20), bezelDark), mon); knob.rotation.x = Math.PI / 2; knob.position.set(0.34, BY - 0.355, 0.012);
  const ledMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 1.6, 0.4) });
  const led = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.008, 0.006), ledMat); led.position.set(0.39, BY - 0.355, 0.006); mon.add(led);

  // clavier
  const kb = makeKeyboard(beige); kb.g.position.set(0, 0, 0.3); kb.g.rotation.y = 0.02; root.add(kb.g);
  // câble spiralé
  {
    const path = new THREE.CatmullRomCurve3([V3(-0.3, 0.04, 0.09), V3(-0.4, 0.016, 0.045), V3(-0.45, 0.016, -0.03), V3(-0.37, 0.028, -0.095), V3(-0.24, 0.045, -0.125)]);
    const pts = [], N = 520, turns = 26, rr = 0.011, up = V3(0, 1, 0);
    for (let i = 0; i <= N; i++) {
      const s = i / N, c = path.getPointAt(s), T = path.getTangentAt(s), n1 = V3().crossVectors(T, up).normalize(), b1 = V3().crossVectors(n1, T);
      const a = s * turns * Math.PI * 2, coil = s < 0.04 || s > 0.96 ? 0 : 1;
      pts.push(c.clone().addScaledVector(n1, Math.cos(a) * rr * coil).addScaledVector(b1, Math.sin(a) * rr * coil + rr * coil));
    }
    add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 900, 0.0035, 6), beigeDark));
  }

  // ---------- session : frappe, sorties, effacement ----------
  const shiftIdx = kb.keys.findIndex((k) => k.label === "Shift");
  const full = []; SESSION.forEach(([cmd, out]) => { full.push(PROMPT + cmd, ...out); }); full.push(PROMPT);
  const S = { lines: [PROMPT], input: "", ci: 0, cmd: 0, phase: "wait", tNext: 0.9, typing: "", blink: true, dirty: true, started: false, clock: 0 };
  function press(idx, now, hold = 0.075) { for (const i of idx) if (i >= 0) { kb.keys[i].until = now + hold; } }
  function setLine(s) { S.lines[S.lines.length - 1] = s; S.dirty = true; }
  function pushLines(arr) { S.lines.push(...arr); while (S.lines.length > ROWS) S.lines.shift(); S.dirty = true; }
  function step(now) {
    if (now < S.tNext) return;
    const r = Math.random;
    if (S.phase === "wait") {
      if (S.cmd >= SESSION.length) { S.typing = "clear"; } else S.typing = SESSION[S.cmd][0];
      S.ci = 0; S.phase = "type"; S.tNext = now;
    } else if (S.phase === "type") {
      const ch = S.typing[S.ci++]; S.input += ch; setLine(PROMPT + S.input); press(keyFor(kb.keys, ch), now);
      const next = S.typing[S.ci];
      S.tNext = now + (ch === " " ? 0.11 : 0.055) + r() * 0.1 + (next === "|" || next === ">" ? 0.18 : 0) + (S.ci === S.typing.length ? 0.35 : 0);
      if (S.ci >= S.typing.length) S.phase = "enter";
    } else if (S.phase === "enter") {
      press(keyFor(kb.keys, "\n"), now, 0.1);
      if (S.typing === "clear") { S.lines = [PROMPT]; S.input = ""; S.cmd = 0; S.dirty = true; S.phase = "wait"; S.tNext = now + 1.2; return; }
      S.phase = "out"; S.tNext = now + 0.14 + r() * 0.1;
    } else if (S.phase === "out") {
      const out = SESSION[S.cmd][1]; S.lines.pop(); pushLines([PROMPT + S.input, ...out, PROMPT]); S.input = ""; S.cmd++;
      S.phase = "wait"; S.tNext = now + (S.cmd >= SESSION.length ? 4.5 : 1.0 + r() * 0.6);
    }
  }
  text.ready(() => (S.dirty = true));

  return {
    root, session: full,
    update(t, dt, still, active) {
      if (still) {
        if (S.phase !== "still") { S.phase = "still"; S.lines = full.slice(-ROWS); S.dirty = true; }
        if (S.dirty) { text.draw(S.lines, true); S.dirty = false; }
        return;
      }
      if (active) { S.clock += dt; step(S.clock); }
      const typingNow = S.phase === "type" || S.phase === "enter";
      const blink = typingNow || (t % 1.06) < 0.6;
      if (blink !== S.blink) { S.blink = blink; S.dirty = true; }
      if (S.dirty) { text.draw(S.lines, S.blink); S.dirty = false; }
      // touches : enfoncées un instant, puis remontent
      let changed = false; const holdShift = typingNow && /[A-Z|$()*&<>"_+?:{}!@#%^~]/.test(S.typing[S.ci - 1] || "");
      kb.keys.forEach((k, i) => {
        const down = S.clock < k.until || (i === shiftIdx && holdShift) ? 1 : 0;
        const d = k.depth + (down - k.depth) * (1 - Math.exp(-dt * (down ? 60 : 28)));
        if (Math.abs(d - k.depth) > 1e-4) { k.depth = d; kb.m4.makeTranslation(k.x, -d * 0.011, k.z); kb.im.setMatrixAt(i, kb.m4); changed = true; }
      });
      if (changed) kb.im.instanceMatrix.needsUpdate = true;
    },
  };
}
function V3(x = 0, y = 0, z = 0) { return new THREE.Vector3(x, y, z); }
