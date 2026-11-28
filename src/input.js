// Entrées : clavier (flèches / WASD, Espace, R, T, C, H) et tactile (joystick à l'écran + boutons).
export class Input {
  constructor() {
    this.keys = new Set(); this.touch = { x: 0, y: 0, hand: false };
    this.onReset = () => {}; this.onTime = () => {}; this.onView = () => {}; this.onHorn = () => {};
    addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.code;
      // Le bouton du son, s'il a le focus clavier, garde son activation native (Espace, Entrée) : pas de dérapage.
      if ((k === 'Space' || k === 'Enter') && e.target.closest?.('button:not(.tb)')) return;
      if (['ArrowUp','ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(k)) e.preventDefault();
      if (!e.repeat) {
        if (k === 'KeyR') this.onReset(); if (k === 'KeyT') this.onTime();
        const letter = e.key?.toLowerCase(); // lettre écrite sur la touche, quelle que soit la disposition
        if (letter === 'c') this.onView(); else if (letter === 'h') this.onHorn();
      }
      this.keys.add(k);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => { this.keys.clear(); this.touch.x = this.touch.y = 0; this.touch.hand = false; });
    this.setupTouch();
  }
  setupTouch() {
    const pad = document.getElementById('pad'), knob = document.getElementById('knob');
    if (!pad) return;
    const R = 56; let id = null, cx = 0, cy = 0;
    const move = (e) => {
      let dx = e.clientX - cx, dy = e.clientY - cy; const d = Math.hypot(dx, dy);
      if (d > R) { dx = (dx / d) * R; dy = (dy / d) * R; }
      this.touch.x = dx / R; this.touch.y = dy / R; knob.style.transform = `translate(${dx}px, ${dy}px)`;
    };
    pad.addEventListener('pointerdown', (e) => { id = e.pointerId; pad.setPointerCapture(id); const b = pad.getBoundingClientRect(); cx = b.left + b.width / 2; cy = b.top + b.height / 2; move(e); e.preventDefault(); });
    pad.addEventListener('pointermove', (e) => { if (e.pointerId === id) move(e); });
    const end = (e) => { if (e.pointerId === id) { id = null; this.touch.x = this.touch.y = 0; knob.style.transform = 'translate(0,0)'; } };
    pad.addEventListener('pointerup', end); pad.addEventListener('pointercancel', end); pad.addEventListener('lostpointercapture', end);
    // rotation du téléphone pendant la conduite : le manche a changé de place, il est relâché
    matchMedia('(orientation: portrait)').addEventListener('change', () => end({ pointerId: id }));
    const bind = (el, down, up) => { if (!el) return; el.addEventListener('pointerdown', (e) => { el.setPointerCapture(e.pointerId); down(); e.preventDefault(); }); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); };
    bind(document.getElementById('btn-drift'), () => (this.touch.hand = true), () => (this.touch.hand = false));
    bind(document.getElementById('btn-reset'), () => this.onReset(), () => {});
    bind(document.getElementById('btn-time'), () => this.onTime(), () => {});
    bind(document.getElementById('btn-view'), () => this.onView(), () => {});
    bind(document.getElementById('btn-horn'), () => this.onHorn(), () => {});
  }
  read(out) {
    const k = this.keys, t = this.touch;
    const up = k.has('KeyW') || k.has('ArrowUp') || k.has('KeyZ'), down = k.has('KeyS') || k.has('ArrowDown');
    const left = k.has('KeyA') || k.has('ArrowLeft') || k.has('KeyQ'), right = k.has('KeyD') || k.has('ArrowRight');
    out.throttle = Math.max(up ? 1 : 0, Math.max(-t.y, 0) > 0.12 ? Math.min(1, (-t.y - 0.12) / 0.6) : 0);
    out.brake = Math.max(down ? 1 : 0, t.y > 0.12 ? Math.min(1, (t.y - 0.12) / 0.6) : 0);
    // + = vers la gauche de la voiture (axe x local), pour que « droite » tourne à droite
    const sx = (left ? 1 : 0) - (right ? 1 : 0) - (Math.abs(t.x) > 0.08 ? t.x : 0);
    out.steer = Math.max(-1, Math.min(1, sx));
    out.hand = k.has('Space') || t.hand;
    return out;
  }
}
