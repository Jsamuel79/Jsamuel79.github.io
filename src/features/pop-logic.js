// Animaux qui éclatent sous la voiture, façon dessin animé : règles seules (ni three ni DOM), testées par node --test.
// Rien de réaliste : l'animal est remplacé par un nuage, il revient plus tard ailleurs. Rendu et son : pop.js.

export const BOOM_SPEED = 1.5; // m/s (environ 5 km/h) : en dessous, l'animal est seulement poussé de côté
export const DELAY = [20, 38]; // s avant le retour
export const FAR = 35;         // m : jamais de retour plus près de la voiture
export const SEEN_FAR = 55;    // m : à défaut d'un endroit hors de vue, assez loin
export const PATIENCE = 5;     // essais (un toutes les RETRY s) avant d'accepter un endroit visible
export const RETRY = 2;

// drag : part de vitesse perdue par la voiture ; puffs / bits : nuages et plumes (ou touffes) ; size : taille du nuage (m) ;
// spread : demi-largeur du départ (m) ; rate : hauteur du « pouf » ; feather : plumes plutôt que touffes ; colors : leurs couleurs
export const FEEL = {
  cow: { drag: 0.16, puffs: 20, bits: 28, size: 1.25, spread: 1.0, rate: 0.78, colors: ['#f4f0e8', '#8a766a'] },
  horse: { drag: 0.14, puffs: 20, bits: 26, size: 1.2, spread: 1.0, rate: 0.85, colors: ['#b07c4c', '#6f5038'] },
  deer: { drag: 0.07, puffs: 16, bits: 22, size: 1.0, spread: 0.7, rate: 1.0, colors: ['#b98a58', '#efe3cc'] },
  fox: { drag: 0.03, puffs: 13, bits: 18, size: 0.8, spread: 0.45, rate: 1.25, colors: ['#d9701f', '#f2ead9'] },
  rabbit: { drag: 0.02, puffs: 11, bits: 14, size: 0.65, spread: 0.25, rate: 1.45, colors: ['#e9e4da', '#a8937a'] },
  drake: { drag: 0.02, puffs: 11, bits: 18, size: 0.65, spread: 0.3, rate: 1.3, feather: true, colors: ['#b9b4aa', '#1d6b46', '#e8e6e0'] },
  hen: { drag: 0.02, puffs: 11, bits: 18, size: 0.65, spread: 0.3, rate: 1.35, feather: true, colors: ['#b08654', '#6e5032'] },
  swan: { drag: 0.05, puffs: 16, bits: 28, size: 0.95, spread: 0.55, rate: 1.0, feather: true, colors: ['#ffffff', '#e4e3de'] },
  duckling: { drag: 0.01, puffs: 8, bits: 10, size: 0.45, spread: 0.15, rate: 1.7, feather: true, colors: ['#f2cc45', '#ffe58a'] },
  cygnet: { drag: 0.01, puffs: 8, bits: 10, size: 0.45, spread: 0.15, rate: 1.6, feather: true, colors: ['#b9b2a6', '#8f887c'] },
};

// La voiture va-t-elle assez vite pour faire éclater ce qu'elle touche ?
export const fastEnough = (car) => car.vx * car.vx + car.vz * car.vz >= BOOM_SPEED * BOOM_SPEED;
// En plein saut au-dessus du sol (ou de l'eau) : elle passe par-dessus.
export const over = (car, ground) => !car.grounded && car.y - ground > 2.2;

// Léger freinage, sans choc compté (car.hit n'est pas touché : ni dégâts ni son de casse). Un petit coup de nez pour les gros.
export function slowCar(car, kind, reduced) {
  const f = FEEL[kind];
  if (!f) return;
  car.vx *= 1 - f.drag; car.vz *= 1 - f.drag;
  if (!reduced && f.drag > 0.1) car.pitchRate = (car.pitchRate || 0) - 0.15;
}

// Nombre de particules selon la qualité (0..2) et le mouvement réduit.
export function counts(kind, tierIndex, reduced, out) {
  const f = FEEL[kind], k = [1, 0.7, 0.45][tierIndex] ?? 0.45;
  out.puffs = Math.ceil(f.puffs * k * (reduced ? 0.4 : 1));
  out.bits = Math.ceil(f.bits * k * (reduced ? 0.2 : 1));
  out.stars = reduced ? 0 : tierIndex === 2 ? 3 : 5;
  return out;
}

export const respawnDelay = (rand) => DELAY[0] + rand() * (DELAY[1] - DELAY[0]);

// Endroit du retour, autour de (hx, hz) : loin de la voiture et de préférence hors de vue. ok(x, z) : praticable ;
// seen(x, z) : à l'écran ; patient : tant que vrai, seul un endroit hors de vue convient. Écrit out.x, out.z.
export function respawnSpot(hx, hz, car, ok, seen, rand, patient, out) {
  let found = false;
  for (let i = 0; i < 40; i++) {
    const a = rand() * Math.PI * 2, r = 3 + rand() * 35, x = hx + Math.sin(a) * r, z = hz + Math.cos(a) * r;
    const d = Math.hypot(x - car.x, z - car.z);
    if (d < FAR || !ok(x, z)) continue;
    if (!seen(x, z)) { out.x = x; out.z = z; return true; }
    if (!patient && !found && d >= SEEN_FAR) { out.x = x; out.z = z; found = true; }
  }
  return found;
}
