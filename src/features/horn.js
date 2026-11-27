// Klaxon (touche H ou bouton) : son synthétisé, et l'événement 'horn' { x, z } : les animaux et les oiseaux du lac proches
// s'écartent (animals.js, lake.js). Son coupé : le bouton du son clignote, pour qu'on sache pourquoi rien ne s'entend.
export const COOLDOWN = 0.6; // s entre deux coups

export function makeHorn(ctx, muted = () => {}) {
  let wait = 0;
  return {
    press() {
      if (wait > 0 || !ctx.state.carActive) return false; // voiture garée (barque) : personne au volant
      wait = COOLDOWN;
      ctx.audio.play?.('horn');
      ctx.emit('horn', { x: ctx.car.x, z: ctx.car.z });
      muted();
      return true;
    },
    update(dt) { if (wait > 0) wait -= dt; },
  };
}

const CSS = `
#sound.nudge { animation: horn-nudge .35s ease-in-out 3 alternate; }
@keyframes horn-nudge { to { box-shadow: 0 0 0 5px rgba(244,244,242,.75); } }
@media (prefers-reduced-motion: reduce) { #sound.nudge { animation: none; box-shadow: 0 0 0 5px rgba(244,244,242,.75); } }
`;

let S = null;

export default {
  name: 'horn',
  init(ctx) {
    const style = document.createElement('style'); style.textContent = CSS; document.head.append(style);
    const button = document.getElementById('sound');
    let timer = 0;
    const horn = makeHorn(ctx, () => {
      if (!button || button.getAttribute('aria-pressed') === 'true') return;
      clearTimeout(timer); button.classList.add('nudge'); timer = setTimeout(() => button.classList.remove('nudge'), 1100);
    });
    S = { horn, style };
    ctx.input.onHorn = () => horn.press();
  },
  update(dt) { S?.horn.update(dt); },
  dispose(ctx) {
    if (!S) return;
    ctx.input.onHorn = () => {}; S.style.remove(); S = null;
  },
};
