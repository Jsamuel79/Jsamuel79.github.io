// Qualité adaptative : règles pures (ni DOM ni three), testées par adapt-logic.test.js. main.js applique le résultat.
// La qualité baisse quand les images traînent (> 22 ms en moyenne glissante pendant 1,5 s) et remonte quand elles tiennent la
// cadence de l'écran (< 17,6 ms, soit 60 Hz et plus) pendant upWait secondes. Une remontée qui ne tient pas (rechute dans les
// 12 s) double l'attente avant la suivante : pas de va-et-vient. Les premières secondes (chargement, compilation des shaders)
// et celles qui suivent un changement ne comptent pas. Le niveau ne dépasse jamais celui choisi au démarrage (best).
// skip (tactile) : en qualité moyenne et très lent (> 30 ms), passage direct en qualité basse, sans les paliers de résolution.
// Affichage plafonné à 30 i/s (iPhone en économie d'énergie), en tactile seulement : des images très régulières autour de
// 33,3 ms avec peu de travail JS le font soupçonner. Plutôt que de descendre palier par palier, un essai au plancher (environ
// 3 s) : si la durée d'image ne change pas, c'est un plafond et la qualité est rétablie puis gardée ; si elle s'améliore,
// l'appareil était bien limité par son GPU et la descente ordinaire reprend. Le retour à 60 i/s efface le verdict.
const CAP_LOW = 30, CAP_HIGH = 36.7, CAP_JS = 12, SAMPLES = 30, KEPT = 45;
export function makeAdapt({ best, skip = false }) {
  let ema = 16.7, slowT = 0, fastT = 0, warm = 0, upWait = 8, lastUp = -1e9;
  let recent = []; // dernières images : [durée, travail JS] en ms
  let check = null; // vérification en cours : essai au plancher (probe), ou qualité rétablie à confirmer
  let capped = false, noProbe = false, noCap = false;
  const looksCapped = () => skip && !noCap && recent.length >= SAMPLES
    && recent.filter(([ms]) => ms > CAP_LOW && ms < CAP_HIGH).length >= 0.9 * recent.length
    && recent.reduce((sum, [, js]) => sum + js, 0) < CAP_JS * recent.length;
  const atFloor = (tier, res) => tier === 2 && res <= 0.62;
  const apply = (next) => { if (next) { ema = 16.7; warm = 2.5; slowT = fastT = 0; recent = []; } return next; };
  const lower = (tier, res) => {
    if (skip && tier === 1 && ema > 30) return { tier: 2, res: 1 };
    if (res > 0.72) return { tier, res: Math.max(0.7, res - 0.1) };
    if (tier < 2) return { tier: tier + 1, res: 0.9 };
    return res > 0.62 ? { tier, res: 0.6 } : null;
  };
  // dtMs : durée de l'image ; dt : la même en secondes, bornée ; now : horloge du jeu (s) ; jsMs : travail JS de l'image
  // précédente. Rend { tier, res } s'il faut changer.
  return function adapt(tier, res, dtMs, dt, now, jsMs = 0) {
    if ((warm += dt) < 4) { ema = 16.7; return null; }
    ema += (dtMs - ema) * 0.08;
    recent.push([dtMs, jsMs]); if (recent.length > KEPT) recent.shift();
    if (check) {
      if (recent.length < SAMPLES) return null;
      const { probe } = check, same = looksCapped(); check = null;
      if (probe) {
        if (!same) { noProbe = true; return apply(probe.fallback); }
        capped = true; check = {}; return apply(probe.saved);
      }
      if (!same && ema > 22) { capped = false; noCap = true; } // la qualité rétablie change la durée : ce n'était pas un plafond
    }
    if (ema > 22) { slowT += dt; fastT = 0; } else if (ema < 17.6) { fastT += dt; slowT = 0; capped = false; } else { slowT = fastT = 0; }
    if (slowT > 1.5) {
      slowT = 0;
      const cap = looksCapped();
      if (cap && capped) return null; // plafond reconnu : la qualité est gardée
      if (now - lastUp < 12) upWait = Math.min(120, upWait * 2);
      if (cap && atFloor(tier, res)) { capped = true; check = {}; return apply({ tier: best, res: 1 }); } // descendu pour rien
      const next = lower(tier, res);
      if (cap && !noProbe && next) { check = { probe: { saved: { tier, res }, fallback: next } }; return apply({ tier: 2, res: 0.6 }); }
      return apply(next);
    }
    if (fastT > upWait && (res < 1 || tier > best)) {
      fastT = 0; lastUp = now;
      return apply(res < 1 ? { tier, res: Math.min(1, res + 0.1) } : { tier: tier - 1, res: 0.8 });
    }
    return null;
  };
}

// Échelle de pixels d'un niveau, bornée par un budget de pixels dessinés (grands écrans tactiles : tablettes).
export function pixelRatio(dpr, width, height, budget = Infinity) {
  return Math.min(dpr, Math.sqrt(budget / Math.max(1, width * height)));
}
