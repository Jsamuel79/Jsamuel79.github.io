// Arbres abattables : règles pures (seuils, poussée prolongée, courbe de la chute). Ni three ni DOM : node --test.
// La décision est prise par la physique (car.js) ; l'animation est dans felling.js.

export const FALL_V = 6;       // m/s vers le tronc (environ 22 km/h) : l'arbre tombe sous le choc
export const PUSH_T = 2;       // s d'accélérateur ou de marche arrière tenus contre l'arbre : il cède
export const PUSH_V = 3;       // m/s : au-delà, la voiture n'est pas « en train de pousser »
export const PUSH_GAP = 0.12;  // m : jeu admis entre la voiture et le tronc pendant la poussée (petits rebonds)
const GRACE = 0.3;             // s sans contact comptées comme poussée ; au-delà, le compte redescend

// Ce qu'un collisionneur doit porter dans c.tree pour pouvoir tomber.
//   parts : [{ mesh: InstancedMesh, i }] : toutes les représentations à basculer (dont l'ombre)
//   y     : hauteur du pied (pivot)
//   owner : facultatif, { setFallState(mesh, i, état), sync(mesh, i) } (la forêt recopie vers ses niveaux de détail)
export const fellable = (parts, y, owner = null) => ({ parts, y, owner, push: 0, at: -Infinity });

// Ajoute un pas de poussée contre cet arbre et rend le temps cumulé. now : horloge de la voiture ; appelé plusieurs fois
// dans le même pas (trois cercles de collision), il ne compte qu'une fois.
export function pushTime(tree, now, dt) {
  if (tree.at === now) return tree.push;
  const idle = now - tree.at - dt; // temps écoulé sans pousser
  tree.push = (idle > GRACE ? Math.max(0, tree.push - (idle - GRACE)) : tree.push + Math.max(0, idle)) + dt;
  tree.at = now;
  return tree.push;
}

export const TIMES = {
  full: { hit: 1.1, push: 1.5, bounce: 0.35, rest: 5, sink: 2.5 },
  reduced: { hit: 0.45, push: 0.45, bounce: 0, rest: 4, sink: 0 }, // plus brève, sans rebond ni enfoncement
};

// Part de la chute accomplie à l'instant t d'une chute de durée T : départ lent, puis de plus en plus vite, petit rebond.
export function fallCurve(t, T, bounce) {
  if (t < T) { const k = Math.max(0, t) / T; return k * k; }
  return t < T + bounce ? 1 - 0.045 * Math.sin((Math.PI * (t - T)) / bounce) : 1;
}
