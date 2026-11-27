// Matières des objets faits en code : textures peintes une fois au chargement (canvas), découpées comme les UV de
// props-shapes.js (v = 0 en bas de l'image).
import * as THREE from 'three';
import { CONE, RUBBER_V, coneV, TWINE_V, coneGeometry, baleGeometry } from './props-shapes.js';

const random = (seed) => () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };

function canvas(w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}
function texture(c, color = true) {
  const t = new THREE.CanvasTexture(c);
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
function scratches(g, r, n, x0, y0, w, h, style) {
  for (let i = 0; i < n; i++) {
    const x = x0 + r() * w, y = y0 + r() * h, a = (r() - 0.5) * 0.9 + (r() < 0.5 ? 0 : 1.4), l = 3 + r() * r() * 34;
    g.strokeStyle = style(r); g.lineWidth = 0.5 + r() * 1.2;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l * 0.5); g.stroke();
  }
}
function specks(g, r, n, x0, y0, w, h, style, max) {
  for (let i = 0; i < n; i++) { g.fillStyle = style(r); const s = 0.6 + r() * r() * max; g.fillRect(x0 + r() * w, y0 + r() * h, s, s); }
}

function coneMaps() {
  const W = 512, H = 512, [c, g] = canvas(W, H), [rc, rg] = canvas(W / 2, H / 2), r = random(17);
  const y = (v) => H * (1 - v); // v (UV) -> ligne du canvas
  const bodyTop = 0, bodyBottom = y(0.15);
  g.fillStyle = '#f2560a'; g.fillRect(0, 0, W, H);
  // plastique : nuances verticales, décoloration en tête
  for (let i = 0; i < 160; i++) { g.fillStyle = r() < 0.5 ? 'rgba(255,150,70,0.05)' : 'rgba(110,25,0,0.05)'; g.fillRect(r() * W, bodyTop, 2 + r() * 14, bodyBottom); }
  const fade = g.createLinearGradient(0, 0, 0, y(0.6)); fade.addColorStop(0, 'rgba(255,190,140,0.22)'); fade.addColorStop(1, 'rgba(255,190,140,0)');
  g.fillStyle = fade; g.fillRect(0, 0, W, y(0.6));
  rg.fillStyle = 'rgb(0,128,0)'; rg.fillRect(0, 0, W / 2, H / 2); // vert = rugosité
  for (const [a, b] of CONE.bands) {
    const top = y(coneV(b)), bottom = y(coneV(a));
    g.fillStyle = '#d6d9d5'; g.fillRect(0, top, W, bottom - top);
    // microprismes en nid d'abeille
    for (let row = 0, py = top + 2; py < bottom - 1; row++, py += 5) for (let px = (row % 2) * 3; px < W; px += 6) { g.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.55)' : 'rgba(120,128,130,0.28)'; g.fillRect(px, py, 3, 3); }
    g.fillStyle = 'rgba(60,40,30,0.35)'; g.fillRect(0, top - 1, W, 2); g.fillRect(0, bottom - 1, W, 2);
    rg.fillStyle = 'rgb(0,66,0)'; rg.fillRect(0, top / 2, W / 2, (bottom - top) / 2);
  }
  // usure : rayures claires et sombres, traces de pneu, poussière en pied
  scratches(g, r, 150, 0, bodyTop, W, bodyBottom, (q) => (q() < 0.55 ? `rgba(255,214,184,${0.15 + q() * 0.35})` : `rgba(40,22,14,${0.15 + q() * 0.4})`));
  for (let i = 0; i < 9; i++) { g.fillStyle = `rgba(30,24,20,${0.1 + r() * 0.2})`; g.beginPath(); g.ellipse(r() * W, y(0.2 + r() * 0.55), 3 + r() * 22, 1 + r() * 5, r() - 0.5, 0, 7); g.fill(); }
  const dust = g.createLinearGradient(0, y(0.38), 0, bodyBottom); dust.addColorStop(0, 'rgba(105,82,52,0)'); dust.addColorStop(1, 'rgba(105,82,52,0.7)');
  g.fillStyle = dust; g.fillRect(0, y(0.38), W, bodyBottom - y(0.38));
  specks(g, r, 1500, 0, y(0.5), W, bodyBottom - y(0.5), (q) => `rgba(70,52,34,${0.2 + q() * 0.5})`, 3);
  // caoutchouc recyclé de la base
  const rubberTop = y(RUBBER_V + 0.015);
  g.fillStyle = '#1d1c1b'; g.fillRect(0, rubberTop, W, H - rubberTop);
  specks(g, r, 2600, 0, rubberTop, W, H - rubberTop, (q) => (q() < 0.5 ? 'rgba(95,90,82,0.55)' : 'rgba(0,0,0,0.6)'), 2.5);
  specks(g, r, 500, 0, rubberTop, W, H - rubberTop, () => 'rgba(125,100,66,0.45)', 3);
  rg.fillStyle = 'rgb(0,232,0)'; rg.fillRect(0, rubberTop / 2, W / 2, (H - rubberTop) / 2);
  return { map: texture(c), roughnessMap: texture(rc, false) };
}

function strawMap() {
  const W = 1024, H = 512, [c, g] = canvas(W, H), r = random(3);
  const split = Math.round(W * 0.7), twineTop = Math.round(H * (1 - TWINE_V - 0.005));
  const straw = (q, lo, span) => `hsl(${36 + q() * 13} ${38 + q() * 34}% ${lo + q() * span}%)`;
  const stroke = (x, y, a, l, style, w) => { g.strokeStyle = style; g.lineWidth = w; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + (r() - 0.5) * 5, y + Math.sin(a) * l * 0.5 + (r() - 0.5) * 5, x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); };
  // grands côtés : brins couchés en travers, creux sombres entre eux
  g.save(); g.beginPath(); g.rect(0, 0, split, twineTop); g.clip();
  g.fillStyle = '#6d5325'; g.fillRect(0, 0, split, H);
  for (let i = 0; i < 5200; i++) {
    const x = r() * split, y = r() * H, a = Math.PI / 2 + (r() - 0.5) * 0.9 + (r() < 0.12 ? r() * 3 : 0);
    stroke(x, y, a, 14 + r() * 46, straw(r, i < 2200 ? 28 : 44, i < 2200 ? 20 : 32), 1 + r() * 2.2);
  }
  for (let i = 0; i < 90; i++) { g.fillStyle = r() < 0.7 ? 'rgba(60,42,16,0.2)' : 'rgba(110,120,50,0.18)'; g.beginPath(); g.ellipse(r() * split, r() * H, 8 + r() * 40, 5 + r() * 22, r() * 3, 0, 7); g.fill(); }
  g.restore();
  // bouts coupés : tiges vues en section
  g.save(); g.beginPath(); g.rect(split, 0, W - split, twineTop); g.clip();
  g.fillStyle = '#5a421c'; g.fillRect(split, 0, W - split, H);
  for (let i = 0; i < 2600; i++) {
    const x = split + r() * (W - split), y = r() * H;
    if (r() < 0.45) { stroke(x, y, r() * 6.3, 6 + r() * 16, straw(r, 36, 30), 1.5 + r() * 2); continue; }
    const s = 2 + r() * 4.5;
    g.fillStyle = straw(r, 50, 30); g.beginPath(); g.ellipse(x, y, s, s * (0.5 + r() * 0.5), r() * 3, 0, 7); g.fill();
    g.fillStyle = 'rgba(52,34,10,0.8)'; g.beginPath(); g.ellipse(x, y, s * 0.4, s * 0.3, 0, 0, 7); g.fill();
  }
  g.restore();
  // ficelle bleu-gris
  g.fillStyle = '#44525c'; g.fillRect(0, twineTop, W, H - twineTop);
  for (let x = 0; x < W; x += 5) { g.strokeStyle = 'rgba(190,205,215,0.35)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x, twineTop); g.lineTo(x + 8, H); g.stroke(); }
  return texture(c);
}

// { geometry, material } d'un objet fait en code
export function makeCodeProp(type) {
  if (type === 'cone') return { geometry: coneGeometry(), material: new THREE.MeshStandardMaterial({ ...coneMaps(), roughness: 1, metalness: 0 }) };
  if (type === 'bale') return { geometry: baleGeometry(), material: new THREE.MeshStandardMaterial({ map: strawMap(), roughness: 0.96, metalness: 0, side: THREE.DoubleSide }) };
  throw new Error(`objet inconnu : ${type}`);
}
