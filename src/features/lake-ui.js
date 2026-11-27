// Lac : interface (boutons contextuels, messages, compteur de prises). Éléments créés ici, texte anglais.
const CSS = `
#lake-top { position: fixed; left: 50%; transform: translateX(-50%); top: calc(max(14px, env(safe-area-inset-top)) + 58px); display: flex; flex-direction: column; align-items: center; gap: 8px; width: max-content; max-width: calc(100vw - 32px); pointer-events: none; z-index: 2; text-align: center; text-shadow: 0 1px 3px rgba(0,0,0,.6); }
#lake-ui { position: fixed; left: 50%; transform: translateX(-50%); bottom: 132px; display: flex; flex-direction: column; align-items: center; gap: 8px; width: max-content; max-width: calc(100vw - 32px); pointer-events: none; z-index: 2; text-align: center; text-shadow: 0 1px 3px rgba(0,0,0,.6); }
#lake-top [hidden], #lake-ui [hidden] { display: none !important; }
body.lake-aboard #lake-ui { bottom: 20px; }
#lake-top p, #lake-ui p { margin: 0; padding: 6px 12px; border-radius: 10px; background: var(--glass, rgba(11,13,18,.5)); color: var(--text, #f4f4f2); font-size: 14px; }
#lake-top .lake-catch { font-size: 17px; padding: 10px 16px; background: rgba(11,13,18,.72); }
#lake-top .lake-catch small { display: block; font-size: 12.5px; color: var(--text-2, rgba(244,244,242,.75)); }
#lake-ui .lake-help { font-size: 12.5px; color: var(--text-2, rgba(244,244,242,.75)); }
#lake-ui .lake-row { display: flex; gap: 10px; align-items: center; justify-content: center; }
#lake-ui button { pointer-events: auto; touch-action: none; min-height: 48px; min-width: 96px; padding: 0 18px; border-radius: 24px; border: 1px solid var(--line, rgba(244,244,242,.35)); background: rgba(11,13,18,.62); color: var(--text, #f4f4f2); font: inherit; font-size: 15px; white-space: nowrap; }
#lake-ui button:active { background: rgba(244,244,242,.3); }
#lake-ui button.lake-bite { background: #f4f4f2; color: #0b0d12; text-shadow: none; animation: lake-pulse .45s ease-in-out infinite alternate; }
#lake-ui kbd { font: inherit; font-size: 11.5px; border: 1px solid currentColor; border-radius: 4px; padding: 0 5px; margin-left: 8px; opacity: .7; }
@keyframes lake-pulse { to { transform: scale(1.08); } }
@media (pointer: coarse), (max-width: 600px) { #lake-top { top: calc(max(14px, env(safe-area-inset-top)) + 96px); } }
@media (pointer: coarse) { #lake-ui, body.lake-aboard #lake-ui { bottom: calc(max(24px, env(safe-area-inset-bottom)) + 216px); } #lake-ui kbd { display: none; } }
@media (max-height: 520px) { #lake-top { top: 12px; } #lake-ui, body.lake-aboard #lake-ui { bottom: 12px; } #lake-ui .lake-help { display: none; } }
@media (prefers-reduced-motion: reduce) { #lake-ui button.lake-bite { animation: none; } }
body.lake-aboard #hint, body.lake-aboard #speedbox { visibility: hidden; }
`;

export function makeUI({ onBoard, onFish, coarse }) {
  const style = document.createElement('style'); style.textContent = CSS; document.head.append(style);
  const root = document.createElement('div'); root.id = 'lake-ui';
  const top = document.createElement('div'); top.id = 'lake-top';
  const el = (tag, cls, parent = root) => { const e = document.createElement(tag); if (cls) e.className = cls; e.hidden = true; parent.append(e); return e; };
  const card = el('p', 'lake-catch', top), msg = el('p', 'lake-msg', top), help = el('p', 'lake-help');
  msg.setAttribute('role', 'status'); card.setAttribute('role', 'status');
  const row = el('div', 'lake-row'); row.hidden = false;
  const button = (action, key) => {
    const b = el('button', '', row); b.type = 'button';
    const label = document.createElement('span'), kbd = document.createElement('kbd'); kbd.textContent = key; b.append(label, kbd);
    b.setAttribute('aria-keyshortcuts', key);
    b.addEventListener('mousedown', (e) => e.preventDefault()); // pas de focus à la souris : Espace reste au jeu
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); action(); }); // répond même un doigt sur le manche
    b.addEventListener('click', (e) => { if (e.detail === 0) action(); }); // activation au clavier
    return { b, label };
  };
  const board = button(onBoard, 'E'), fish = button(onFish, 'F');
  document.body.append(top, root);

  let msgT = 0, aboard = false;
  const show = (e, visible) => { if (e.hidden === visible) e.hidden = !visible; };
  const text = (e, t) => { if (e.textContent !== t) e.textContent = t; };
  return {
    root,
    board(label) { show(board.b, !!label); if (label) text(board.label, label); },
    fish(label, bite = false) { show(fish.b, !!label); if (label) text(fish.label, label); if (fish.b.classList.contains('lake-bite') !== bite) fish.b.classList.toggle('lake-bite', bite); },
    say(t, seconds = 2.4) { text(msg, t); show(msg, true); msgT = seconds; },
    catch(title, sub) {
      if (!title) { show(card, false); return; }
      card.textContent = title; const s = document.createElement('small'); s.textContent = sub; card.append(s); show(card, true); show(msg, false); msgT = 0;
    },
    aboard(on, count) {
      aboard = on;
      document.body.classList.toggle('lake-aboard', on);
      text(help, (coarse ? 'Stick to row' : 'W S to row, A D to turn') + (count ? ` · Fish caught: ${count}` : ''));
      show(help, on);
    },
    // l'aide s'efface pendant qu'on pêche
    help(visible) { show(help, aboard && visible); },
    update(dt) { if (msgT > 0 && (msgT -= dt) <= 0) show(msg, false); },
    dispose() { top.remove(); root.remove(); style.remove(); document.body.classList.remove('lake-aboard'); },
  };
}
