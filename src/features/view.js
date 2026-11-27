// Vues de caméra (touche C ou bouton) : poursuite (celle de main.js, intacte), proche et basse, capot, haute. La vue choisie
// est gardée en localStorage. main.js appelle ctx.placeCamera juste après avoir posé la caméra de poursuite, et seulement quand
// aucun module ne tient la caméra (barque, pêche : rien ne change). Passage d'une vue à l'autre en fondu de position.
import * as THREE from 'three';

export const VIEWS = ['chase', 'low', 'hood', 'high'];
export const LABELS = { chase: 'Chase view', low: 'Low view', hood: 'Hood view', high: 'High view' };
export const BLEND = 0.6; // durée du fondu (s)
const KEY = 'monde-vue';
// capot : au-dessus de la base du pare-brise, repère de la voiture (+z avant, y haut depuis le sol). lift : montée de la caméra
// et de la visée quand le capot soulevé boucherait la vue (car.hoodLift 0..1, réglé par damage.js).
const HOOD = { y: 1.55, z: 0.35, lookY: 0.15, lookZ: 12, lift: 0.35 };

export const nextView = (view) => VIEWS[(VIEWS.indexOf(view) + 1) % VIEWS.length];
// storage est un accesseur : lire localStorage peut lever (navigation privée, données bloquées)
export function loadView(storage = () => localStorage) {
  try { const v = storage().getItem(KEY); return VIEWS.includes(v) ? v : 'chase'; } catch { return 'chase'; }
}
export function saveView(view, storage = () => localStorage) {
  try { storage().setItem(KEY, view); } catch { /* la vue reste pour cette visite */ }
}

// pos et look arrivent avec la pose de poursuite (pos.y déjà lissée par main.js) et sont modifiés sur place.
// aspect < 1 (téléphone debout) : la vue basse recule, sinon la voiture bouche toute la largeur.
export function viewPose(view, car, camYaw, height, pos, look, aspect = 1.6) {
  const fx = Math.sin(camYaw), fz = Math.cos(camYaw), speed = Math.abs(car.speed);
  if (view === 'low') {
    const d = (aspect < 0.8 ? 7 : 5.1) + Math.min(speed, 40) * 0.025, x = car.x - fx * d, z = car.z - fz * d;
    pos.set(x, Math.max(pos.y - 1.3 - speed * 0.01, height(x, z) + 0.75), z);
    look.set(car.x + fx * 3, car.y + 1.0, car.z + fz * 3);
  } else if (view === 'high') {
    const d = 12.5 + Math.min(speed, 40) * 0.08, x = car.x - fx * d, z = car.z - fz * d;
    pos.set(x, Math.max(pos.y + 5.4, height(x, z) + 3), z);
    look.set(car.x + fx * 3, car.y + 0.3, car.z + fz * 3);
  } else if (view === 'hood') { // solidaire de la caisse : suit tangage et roulis
    const model = car.model, up = HOOD.lift * (car.hoodLift || 0);
    pos.set(0, HOOD.y + up, HOOD.z).applyEuler(model.rotation).add(model.position);
    look.set(0, HOOD.lookY + up, HOOD.lookZ).applyEuler(model.rotation).add(model.position);
  }
}

export function makeViews({ view = 'chase', reduced = false } = {}) {
  const base = new THREE.Vector3(), from = new THREE.Vector3(), fromLook = new THREE.Vector3(), last = new THREE.Vector3(), lastLook = new THREE.Vector3(), tmp = new THREE.Vector3();
  let t = BLEND, seen = false, over = false;
  const s = {
    get view() { return view; },
    next() {
      const was = view;
      view = nextView(view);
      if (seen && !reduced) { from.copy(last); fromLook.copy(lastLook); t = 0; over = was === 'hood' || view === 'hood'; }
      return view;
    },
    // la caméra a été prise par un autre module : au retour, pas de fondu depuis une position périmée
    drop() { seen = false; t = BLEND; },
    place(dt, car, camYaw, height, pos, look, aspect) {
      viewPose(view, car, camYaw, height, pos, look, aspect);
      base.set(car.x, car.y, car.z);
      if (t < BLEND) { // les positions sont gardées par rapport à la voiture : à pleine vitesse le fondu ne traîne pas
        t = Math.min(BLEND, t + dt);
        const u = t / BLEND, k = u * u * (3 - 2 * u);
        pos.sub(base).lerpVectors(from, tmp.copy(pos), k).add(base);
        look.sub(base).lerpVectors(fromLook, tmp.copy(look), k).add(base);
        if (over) pos.y += Math.sin(Math.PI * k) * 0.9; // vers ou depuis le capot : par-dessus le toit, pas au travers
      }
      last.copy(pos).sub(base); lastLook.copy(look).sub(base); seen = true;
    },
  };
  return s;
}

const CSS = `
#view-note { position: fixed; left: 50%; top: calc(var(--top, 14px) + 50px); transform: translateX(-50%); margin: 0; padding: 4px 12px; border-radius: 10px; background: var(--glass, rgba(11,13,18,.38)); color: var(--text, #f4f4f2); font-size: 12.5px; white-space: nowrap; pointer-events: none; text-shadow: 0 1px 3px rgba(0,0,0,.6); }
@media (pointer: coarse) { #view-note { top: calc(var(--top, 14px) + 86px); background: rgba(11,13,18,.46); } }
#view-note[hidden] { display: none; }
`;

let S = null;

export default {
  name: 'view',
  init(ctx) {
    const style = document.createElement('style'); style.textContent = CSS; document.head.append(style);
    const note = document.createElement('p'); note.id = 'view-note'; note.setAttribute('role', 'status'); note.hidden = true; document.body.append(note);
    const views = makeViews({ view: loadView(), reduced: ctx.reduced });
    S = { views, note, style, timer: 0 };
    const height = ctx.terrain.height;
    ctx.placeCamera = (dt, camYaw, pos, look) => views.place(dt, ctx.car, camYaw, height, pos, look, ctx.camera.aspect);
    ctx.input.onView = () => {
      if (!S || ctx.state.cameraOverride) return;
      const view = views.next();
      saveView(view);
      note.textContent = LABELS[view]; note.hidden = false; S.timer = 1.4;
    };
  },
  update(dt, ctx) {
    if (!S) return;
    if (ctx.state.cameraOverride) { S.views.drop(); S.timer = 0; }
    if (!S.note.hidden && (S.timer -= dt) <= 0) S.note.hidden = true;
  },
  dispose(ctx) {
    if (!S) return;
    delete ctx.placeCamera; ctx.input.onView = () => {};
    S.note.remove(); S.style.remove(); S = null;
  },
};
