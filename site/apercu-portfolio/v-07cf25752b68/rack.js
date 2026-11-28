// Baie de serveurs modelée en code pour cette page : unités au format 19 pouces, voyants, câbles de brassage,
// sur un morceau de faux plancher. Vivante sans clignoter partout : quelques voyants d'activité, au rythme de requêtes.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { mergeStatic } from "./common.js";

const U = 0.0445, W = 0.6, D = 0.72, PLINTH = 0.07, NU = 15, PW = 0.4826, ZF = D / 2 - 0.055;
const yU = (u) => PLINTH + (u - 1) * U; // bas de l'unité u (1 = en bas)
const PX = 768; // pixels pour la largeur d'une façade

const LAYOUT = [ // [unité du bas, hauteur en U, type]
  [1, 1, "vent"], [3, 2, "ups"], [5, 1, "blank"], [6, 2, "storage"], [8, 2, "server2"],
  [10, 1, "server1"], [11, 1, "server1"], [12, 1, "blank"], [13, 1, "switch"], [14, 1, "manager"], [15, 1, "patch"],
];

function canvas(n) { const c = document.createElement("canvas"); c.width = PX; c.height = Math.round(n * U / PW * PX); return [c, c.getContext("2d")]; }
const fx = (m) => (m / PW) * PX; // mètres -> pixels de façade

// Façades dessinées ; renvoie la texture et les voyants [x, y en mètres depuis le coin haut gauche, sorte]
function face(type, n) {
  const [c, g] = canvas(n), w = c.width, h = c.height, leds = [], ports = [];
  let s = n * 31 + type.length; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const plate = type === "patch" ? "#151618" : "#25282c";
  g.fillStyle = plate; g.fillRect(0, 0, w, h);
  // oreilles et vis
  const ear = fx(0.017);
  g.fillStyle = "#2e3237"; g.fillRect(0, 0, ear, h); g.fillRect(w - ear, 0, ear, h);
  for (let k = 0; k < n; k++) for (const x of [ear / 2, w - ear / 2]) {
    const y = (k + 0.5) * h / n; g.fillStyle = "#4a4f56"; g.beginPath(); g.arc(x, y, 5.5, 0, 7); g.fill();
    g.strokeStyle = "#1c1e21"; g.lineWidth = 1.6; g.beginPath(); g.moveTo(x - 3.5, y); g.lineTo(x + 3.5, y); g.moveTo(x, y - 3.5); g.lineTo(x, y + 3.5); g.stroke();
  }
  g.strokeStyle = "rgba(255,255,255,0.06)"; g.lineWidth = 2; g.strokeRect(1, 1, w - 2, h - 2);
  const holes = (x0, x1, y0, y1, step = 9, rad = 2.6) => { g.fillStyle = "#0b0c0d"; for (let y = y0; y < y1; y += step) for (let x = x0 + ((y / step) % 2) * step / 2; x < x1; x += step) { g.beginPath(); g.arc(x, y, rad, 0, 7); g.fill(); } };
  const toM = (px, py) => [px / PX * PW, py / PX * PW];
  if (type === "blank") { g.fillStyle = "rgba(0,0,0,0.25)"; g.fillRect(ear + 6, h * 0.35, w - 2 * ear - 12, 2); g.fillRect(ear + 6, h * 0.65, w - 2 * ear - 12, 2); }
  if (type === "vent") holes(ear + 14, w - ear - 10, 12, h - 6);
  if (type === "server1" || type === "server2") {
    const two = type === "server2";
    holes(ear + 14, fx(two ? 0.13 : 0.09), 12, h - 6);
    const bays = 8, bw = fx(two ? 0.0185 : 0.017), x0 = fx(two ? 0.15 : 0.11), bh = h - 14;
    for (let i = 0; i < bays; i++) {
      const x = x0 + i * (bw + 4);
      g.fillStyle = "#0e0f11"; g.fillRect(x - 2, 5, bw + 4, bh + 4);
      g.fillStyle = "#1d2023"; g.fillRect(x, 7, bw, bh);
      g.fillStyle = "#3b4047"; g.fillRect(x + 3, 7 + bh * 0.55, bw - 6, bh * 0.38);
      g.fillStyle = "#121315"; for (let y = 12; y < 7 + bh * 0.5; y += 5) g.fillRect(x + 4, y, bw - 8, 2);
      leds.push([...toM(x + bw / 2, 7 + bh * 0.08 + 3), "disk"]);
    }
    const px = x0 + bays * (bw + 4) + fx(0.02);
    holes(px, w - ear - fx(0.075), 12, h - 6);
    // panneau de commande : bouton, étiquette vierge, port USB
    const cx = w - ear - fx(0.05), cy = h / 2;
    g.fillStyle = "#3a3f46"; g.beginPath(); g.arc(cx, cy, 11, 0, 7); g.fill(); g.fillStyle = "#1a1c1f"; g.beginPath(); g.arc(cx, cy, 7.5, 0, 7); g.fill();
    leds.push([...toM(cx, cy), "power"]);
    g.fillStyle = "#cfd2cc"; g.fillRect(cx + 18, cy - 7, 26, 14);
    g.fillStyle = "#0a0a0b"; g.fillRect(cx - 44, cy - 5, 18, 10);
  }
  if (type === "storage") {
    const cols = 4, rows = 3, x0 = ear + 10, gw = (w - 2 * ear - 20) / cols, gh = (h - 10) / rows;
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const x = x0 + i * gw, y = 5 + j * gh;
      g.fillStyle = "#0d0e10"; g.fillRect(x + 1, y + 1, gw - 2, gh - 2);
      g.fillStyle = "#202327"; g.fillRect(x + 3, y + 3, gw - 6, gh - 6);
      holes(x + 10, x + gw * 0.58, y + 9, y + gh - 6, 7, 2);
      g.fillStyle = "#454a52"; g.fillRect(x + gw * 0.62, y + 6, gw * 0.3, gh - 12);
      leds.push([...toM(x + gw * 0.95, y + gh * 0.3), "disk"]);
    }
  }
  if (type === "switch") {
    const pw = 21, ph = 16, x0 = ear + fx(0.06), gap = 26;
    for (let i = 0; i < 24; i++) {
      const col = i >> 1, row = i & 1, x = x0 + col * (pw + 6) + Math.floor(col / 6) * gap, y = row ? h - 12 - ph : 12;
      g.fillStyle = "#5b6067"; g.fillRect(x - 2, y - 2, pw + 4, ph + 4); g.fillStyle = "#050506"; g.fillRect(x, y, pw, ph);
      g.fillStyle = "#1a1b1d"; g.fillRect(x + 6, row ? y + ph - 4 : y, pw - 12, 4);
      ports.push(toM(x + pw / 2, y + ph / 2));
      leds.push([...toM(x + pw + 2.5, row ? y + ph - 3 : y + 3), "port"]);
    }
    const sx = x0 + 12 * (pw + 6) + 2 * gap + 18;
    for (let i = 0; i < 4; i++) { const x = sx + (i >> 1) * 40, y = i & 1 ? h - 30 : 12; g.fillStyle = "#9aa0a8"; g.fillRect(x, y, 34, 18); g.fillStyle = "#08090a"; g.fillRect(x + 3, y + 4, 28, 10); if (i === 0) ports.push(toM(x + 17, y + 9)); }
    leds.push([...toM(ear + 22, h * 0.35), "power"], [...toM(ear + 22, h * 0.65), "sys"]);
  }
  if (type === "patch") {
    const jw = 17, jh = 15, x0 = ear + fx(0.05);
    for (let i = 0; i < 24; i++) {
      const x = x0 + i * (jw + 5) + Math.floor(i / 6) * 22, y = h * 0.52;
      if (i % 6 === 0) { g.fillStyle = "#c9ccc6"; g.fillRect(x - 3, 8, 6 * (jw + 5) - 2, 10); }
      g.fillStyle = "#2a2c2f"; g.fillRect(x - 2, y - 2, jw + 4, jh + 4); g.fillStyle = "#020203"; g.fillRect(x, y, jw, jh);
      ports.push(toM(x + jw / 2, y + jh / 2));
    }
  }
  if (type === "manager") { g.fillStyle = "#1b1d20"; g.fillRect(ear + 10, h * 0.3, w - 2 * ear - 20, h * 0.4); }
  if (type === "ups") {
    for (let y = 14; y < h - 10; y += 9) { g.fillStyle = "#101113"; g.fillRect(ear + 16, y, fx(0.24), 4); }
    const lx = w - ear - fx(0.16);
    g.fillStyle = "#16181b"; g.fillRect(lx - 6, h * 0.22 - 6, fx(0.075) + 12, h * 0.32 + 12);
    for (let i = 0; i < 3; i++) { g.fillStyle = "#3d4249"; g.beginPath(); g.arc(lx + fx(0.1) + i * 22, h * 0.72, 7, 0, 7); g.fill(); }
    for (let i = 0; i < 3; i++) leds.push([...toM(lx + fx(0.1) + i * 22, h * 0.4), "ups"]);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return { tex: t, leds, ports, lcd: type === "ups" ? toM(w - ear - fx(0.16), h * 0.22) : null };
}

function floorTex() {
  const c = document.createElement("canvas"); c.width = c.height = 1024; const g = c.getContext("2d");
  g.fillStyle = "#5f646b"; g.fillRect(0, 0, 1024, 1024);
  let s = 3; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 4000; i++) { g.fillStyle = `rgba(${r() > 0.5 ? "255,255,255" : "0,0,0"},0.035)`; g.fillRect(r() * 1024, r() * 1024, 2 + r() * 6, 2 + r() * 6); }
  g.fillStyle = "#1b1d20";
  for (let y = 600; y < 1000; y += 22) for (let x = 40; x < 490; x += 22) { g.beginPath(); g.arc(x, y, 6, 0, 7); g.fill(); } // dalle perforée, devant
  g.strokeStyle = "#3a3d42"; g.lineWidth = 6; g.strokeRect(3, 3, 1018, 1018); g.beginPath(); g.moveTo(512, 0); g.lineTo(512, 1024); g.moveTo(0, 512); g.lineTo(1024, 512); g.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

function railTex() {
  const c = document.createElement("canvas"); c.width = 32; c.height = NU * 3 * 16; const g = c.getContext("2d");
  g.fillStyle = "#3a3e44"; g.fillRect(0, 0, 32, c.height);
  for (let i = 0; i < NU * 3; i++) { g.fillStyle = "#050506"; g.fillRect(9, i * 16 + 4, 12, 8); if (i % 3 === 0) { g.fillStyle = "#6a7078"; g.fillRect(24, i * 16, 6, 1); } }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

const COL = { green: new THREE.Color(0.18, 1.0, 0.32), amber: new THREE.Color(1.0, 0.5, 0.06), blue: new THREE.Color(0.45, 0.7, 1.0) };

export function createRack() {
  const root = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: 0x2b2f35, metalness: 0.5, roughness: 0.42 });
  const steelDark = new THREE.MeshStandardMaterial({ color: 0x111215, metalness: 0.4, roughness: 0.65 });
  const add = (m, p = root) => { m.castShadow = m.receiveShadow = true; p.add(m); return m; };

  // faux plancher : quatre dalles et leurs vérins
  const slab = add(new THREE.Mesh(new RoundedBoxGeometry(0.96, 0.04, 0.96, 2, 0.006), [0, 0, 0, 0, 0, 0].map((_, i) => i === 2 ? new THREE.MeshStandardMaterial({ map: floorTex(), roughness: 0.72 }) : steelDark)));
  slab.position.set(0, -0.02, 0.07);
  for (const x of [-0.4, 0.4]) for (const z of [-0.33, 0.47]) {
    const post = add(new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.2, 10), steel)); post.position.set(x, -0.14, z);
    const base = add(new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.008, 16), steel)); base.position.set(x, -0.24, z);
  }

  // armoire
  const H = PLINTH + NU * U + 0.035;
  const box = (w, h, d, x, y, z, m = steel) => { const o = add(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m)); o.position.set(x, y, z); return o; };
  box(W - 0.03, PLINTH, D - 0.04, 0, PLINTH / 2, 0, steelDark);
  for (const sx of [-1, 1]) {
    box(0.012, H - PLINTH + 0.01, D, sx * (W / 2 - 0.006), PLINTH + (H - PLINTH) / 2 - 0.005, 0);
    const handle = add(new THREE.Mesh(new RoundedBoxGeometry(0.004, 0.09, 0.03, 2, 0.0015), steelDark)); handle.position.set(sx * (W / 2 + 0.002), PLINTH + 0.42, D / 2 - 0.09);
    box(0.05, H - PLINTH, 0.02, sx * (W / 2 - 0.037), PLINTH + (H - PLINTH) / 2, D / 2 - 0.01);
    box(0.05, H - PLINTH, 0.02, sx * (W / 2 - 0.037), PLINTH + (H - PLINTH) / 2, -D / 2 + 0.01);
  }
  box(W, 0.014, D, 0, H + 0.007, 0);
  box(W - 0.024, 0.035, 0.02, 0, H - 0.0175, D / 2 - 0.01);
  box(W - 0.024, H - PLINTH, 0.01, 0, PLINTH + (H - PLINTH) / 2, -D / 2 + 0.005, steelDark);
  // montants percés
  const rm = new THREE.MeshStandardMaterial({ map: railTex(), metalness: 0.6, roughness: 0.45 });
  for (const sx of [-1, 1]) { const rail = add(new THREE.Mesh(new THREE.BoxGeometry(0.018, NU * U, 0.03), [steel, steel, steel, steel, rm, steel])); rail.position.set(sx * (PW / 2 - 0.009), PLINTH + NU * U / 2, ZF - 0.016); }

  const handleMat = new THREE.MeshStandardMaterial({ color: 0x7c828a, metalness: 0.9, roughness: 0.3 });
  const strapMat = new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.9 });
  // unités
  const leds = [], plugs = [];
  let switchPorts = null, patchPorts = null, lcd = null;
  for (const [u, n, type] of LAYOUT) {
    const f = face(type, n), y0 = yU(u), hgt = n * U - 0.0012;
    const mats = [steelDark, steelDark, steelDark, steelDark, new THREE.MeshStandardMaterial({ map: f.tex, metalness: 0.35, roughness: 0.55 }), steelDark];
    const plate = add(new THREE.Mesh(new THREE.BoxGeometry(PW, hgt, 0.004), mats)); plate.position.set(0, y0 + n * U / 2, ZF + 0.002);
    if (type !== "blank" && type !== "vent" && type !== "manager" && type !== "patch") { const b = box(0.44, hgt - 0.002, 0.56, 0, y0 + n * U / 2, ZF - 0.28, steelDark); b.castShadow = false; }
    const toW = ([mx, my]) => new THREE.Vector3(-PW / 2 + mx, y0 + n * U - my, ZF + 0.0045);
    f.leds.forEach(([mx, my, kind]) => leds.push({ p: toW([mx, my]), kind, unit: type + u }));
    if (type === "switch") switchPorts = f.ports.map(toW);
    if (type === "patch") patchPorts = f.ports.map(toW);
    if (f.lcd) lcd = toW(f.lcd);
    // poignées des serveurs
    if (type.startsWith("server") || type === "storage" || type === "ups") for (const sx of [-1, 1]) {
      const hp = new THREE.CatmullRomCurve3([V(0, -n * U * 0.3, 0), V(0, -n * U * 0.3, 0.016), V(0, n * U * 0.3, 0.016), V(0, n * U * 0.3, 0)], false, "catmullrom", 0.1);
      const hm = add(new THREE.Mesh(new THREE.TubeGeometry(hp, 16, 0.0028, 6), handleMat));
      hm.position.set(sx * (PW / 2 - 0.01), y0 + n * U / 2, ZF + 0.004);
    }
    if (type === "manager") for (let i = 0; i < 5; i++) {
      const ring = add(new THREE.Mesh(new THREE.TorusGeometry(0.011, 0.0022, 6, 16, Math.PI), steel));
      ring.rotation.set(Math.PI / 2, 0, Math.PI / 2); ring.position.set(-0.17 + i * 0.085, y0 + U / 2, ZF + 0.004);
    }
  }
  // écran du régulateur (onduleur) : lueur fixe, sans chiffres
  {
    const c = document.createElement("canvas"); c.width = 128; c.height = 48; const g = c.getContext("2d");
    g.fillStyle = "#0c2a2a"; g.fillRect(0, 0, 128, 48); g.fillStyle = "#5fe0d0"; for (let i = 0; i < 7; i++) g.fillRect(10 + i * 15, 30, 11, 8); g.fillRect(10, 12, 70, 6);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.075, 0.026), new THREE.MeshBasicMaterial({ map: t, color: new THREE.Color(0.75, 0.75, 0.75) }));
    m.position.copy(lcd).add(V(0.0375, -0.013, 0.0005)); root.add(m);
  }

  // câbles de brassage : panneau -> anneaux -> commutateur
  const cableCol = { blue: 0x2c5fb4, grey: 0x8a9097, yellow: 0xd6ae38 };
  const geos = { blue: [], grey: [], yellow: [] };
  const boot = new THREE.BoxGeometry(0.0115, 0.0085, 0.02);
  const links = [[0, 0, "blue"], [1, 2, "blue"], [2, 4, "blue"], [3, 6, "grey"], [4, 8, "blue"], [6, 12, "blue"], [7, 14, "blue"], [8, 16, "grey"], [9, 18, "blue"], [12, 1, "blue"], [13, 3, "blue"], [15, 7, "grey"], [18, 10, "blue"], [19, 20, "blue"]];
  const ringX = (x) => Math.max(-0.17, Math.min(0.17, Math.round((x + 0.17) / 0.085) * 0.085 - 0.17));
  const connected = [];
  for (const [pi, si, colr] of links) {
    const a = patchPorts[pi], b = switchPorts[si]; connected.push(si);
    const top = (si & 1) === 0, yMid = yU(14) + U / 2;
    const pts = [a.clone().add(V(0, 0, 0.02)), a.clone().add(V(0, -0.006, 0.04)), V(ringX(a.x) * 0.7 + a.x * 0.3, yMid, ZF + 0.03), V(b.x, b.y + (top ? 0.016 : 0.03), ZF + 0.045), b.clone().add(V(0, 0, 0.02))];
    geos[colr].push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, "catmullrom", 0.4), 28, 0.0027, 6));
    for (const p of [a, b]) { const bg = boot.clone(); bg.translate(p.x, p.y, p.z + 0.01); geos[colr].push(bg); }
  }
  // liaison montante (port optique) et faisceau qui descend sur le côté droit, vers l'arrière
  {
    const s = switchPorts[24];
    const up = [s.clone().add(V(0, 0, 0.02)), s.clone().add(V(0.01, -0.01, 0.045)), V(0.215, yU(12), ZF + 0.03), V(0.228, yU(6), ZF + 0.01), V(0.228, yU(4), ZF - 0.12)];
    geos.yellow.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(up, false, "catmullrom", 0.4), 40, 0.003, 6));
    connected.push(24);
    for (let k = 0; k < 4; k++) {
      const p = switchPorts[21 + (k % 2) * 2 - (k > 1 ? 4 : 0)]; connected.push(21 + (k % 2) * 2 - (k > 1 ? 4 : 0));
      const ox = 0.006 * (k - 1.5);
      const pts = [p.clone().add(V(0, 0, 0.02)), p.clone().add(V(0, -0.008, 0.04)), V(0.205 + ox, yU(12.6), ZF + 0.035), V(0.222 + ox * 0.5, yU(9), ZF + 0.02), V(0.224 + ox * 0.5, yU(6.5), ZF + 0.015), V(0.224, yU(5), ZF - 0.1)];
      geos[k % 2 ? "grey" : "blue"].push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, "catmullrom", 0.4), 40, 0.0027, 6));
      const bg = boot.clone(); bg.translate(p.x, p.y, p.z + 0.01); geos[k % 2 ? "grey" : "blue"].push(bg);
    }
    for (const y of [yU(10), yU(8)]) { const strap = add(new THREE.Mesh(new THREE.TorusGeometry(0.011, 0.0025, 6, 18), strapMat)); strap.rotation.x = Math.PI / 2; strap.position.set(0.223, y, ZF + 0.017); }
  }
  for (const k in geos) if (geos[k].length) {
    const all = geos[k].map((g) => (g.index ? g.toNonIndexed() : g)); all.forEach((g) => { g.deleteAttribute("uv"); });
    add(new THREE.Mesh(mergeGeometries(all), new THREE.MeshStandardMaterial({ color: cableCol[k], roughness: 0.45 })));
  }

  mergeStatic(root); // armoire, façades et câbles ne bougent pas

  // voyants : petits rectangles émissifs et un halo additif
  const live = leds.filter((l) => l.kind !== "port" || connected.includes(leds.filter((x) => x.kind === "port").indexOf(l)));
  const N = live.length;
  const lm = new THREE.InstancedMesh(new THREE.BoxGeometry(0.0042, 0.0028, 0.0015), new THREE.MeshBasicMaterial({ color: 0xffffff }), N);
  const m4 = new THREE.Matrix4(), cTmp = new THREE.Color();
  live.forEach((l, i) => { m4.makeTranslation(l.p.x, l.p.y, l.p.z); lm.setMatrixAt(i, m4); lm.setColorAt(i, cTmp.setRGB(0, 0, 0)); });
  root.add(lm);
  const hPos = new Float32Array(N * 3), hCol = new Float32Array(N * 3);
  live.forEach((l, i) => hPos.set([l.p.x, l.p.y, l.p.z + 0.002], i * 3));
  const hg = new THREE.BufferGeometry(); hg.setAttribute("position", new THREE.BufferAttribute(hPos, 3)); hg.setAttribute("color", new THREE.BufferAttribute(hCol, 3));
  const halo = new THREE.Points(hg, new THREE.ShaderMaterial({
    uniforms: { size: { value: 9 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute vec3 color; uniform float size; varying vec3 vC; void main(){ vC=color; gl_PointSize=size; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `varying vec3 vC; void main(){ float d=length(gl_PointCoord-0.5)*2.; float a=exp(-d*d*5.)*(1.-d); gl_FragColor=vec4(vC*max(a,0.),1.); }`,
  }));
  halo.frustumCulled = false; root.add(halo);

  // états : les ports et les disques ne s'agitent qu'au passage d'une requête
  const ymax = Math.max(...live.map((l) => l.p.y)), ymin = Math.min(...live.map((l) => l.p.y));
  const st = live.map((l) => ({ ...l, act: -10, boot: (ymax - l.p.y) / (ymax - ymin) }));
  const portIdx = st.map((l, i) => (l.kind === "port" ? i : -1)).filter((i) => i >= 0);
  const disksBy = {}; st.forEach((l, i) => { if (l.kind === "disk") (disksBy[l.unit] = disksBy[l.unit] || []).push(i); });
  const units = Object.keys(disksBy);
  let nextReq = 0, bootT = -10, wasActive = false;

  function color(l, t, still) {
    const base = l.kind === "port" ? COL.green : l.kind === "power" ? COL.blue : l.kind === "ups" || l.kind === "sys" ? COL.green : COL.green;
    let k = l.kind === "disk" ? 0.75 : 1.3;
    if (!still) {
      const w = t - l.act;
      if (w >= 0 && w < 0.16) { const on = Math.floor(w * 34) % 2 === 0; if (l.kind === "port") return cTmp.copy(COL.amber).multiplyScalar(on ? 2.2 : 0.2); k = on ? 2.4 : 0.05; }
      const b = t - bootT - l.boot * 1.1; if (b < 0) k = 0; else if (b < 0.12) k *= 2;
    }
    return cTmp.copy(base).multiplyScalar(k);
  }

  return {
    root,
    update(t, dt, still, active, pixelRatio) {
      halo.material.uniforms.size.value = 9 * pixelRatio;
      if (!still) {
        if (active && !wasActive) bootT = t; wasActive = active;
        if (active && t > nextReq) {
          nextReq = t + 0.25 - Math.log(1 - Math.random()) * 0.6;
          const p = portIdx[(Math.random() * portIdx.length) | 0]; st[p].act = t;
          const u = disksBy[units[(Math.random() * units.length) | 0]];
          for (let k = 0, m = 1 + ((Math.random() * 3) | 0); k < m; k++) st[u[(Math.random() * u.length) | 0]].act = t + 0.07 + Math.random() * 0.12;
        }
      }
      for (let i = 0; i < N; i++) { const c = color(st[i], t, still); lm.setColorAt(i, c); hCol[i * 3] = c.r * 0.35; hCol[i * 3 + 1] = c.g * 0.35; hCol[i * 3 + 2] = c.b * 0.35; }
      lm.instanceColor.needsUpdate = true; hg.attributes.color.needsUpdate = true;
    },
  };
}
function V(x = 0, y = 0, z = 0) { return new THREE.Vector3(x, y, z); }
