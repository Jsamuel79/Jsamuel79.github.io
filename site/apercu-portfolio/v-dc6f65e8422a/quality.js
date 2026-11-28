// Résolution adaptative (téléphone et tablette) : un cran de moins quand les images traînent deux fois de suite.
// Si même le dernier cran ne change rien (écran limité à 30 images par seconde, économie d'énergie), on revient au départ.
export function createGovernor(maxRatio, { levels = [1.5, 1.25, 1, 0.85], size = 45, slow = 21 } = {}) {
  const list = [...new Set(levels.map((l) => Math.min(l, maxRatio)))];
  let i = 0, buf = [], bad = 0, skip = size, first = null, locked = false;
  return {
    get ratio() { return list[i]; },
    // ms : durée de la dernière image ; renvoie true quand le rapport de pixels vient de changer
    frame(ms) {
      if (locked || ms > 250) return false; // pause, onglet en arrière-plan
      if (skip > 0) { skip--; return false; }
      buf.push(ms); if (buf.length < size) return false;
      const mean = buf.reduce((a, b) => a + b, 0) / buf.length; buf = [];
      if (mean <= slow) { bad = 0; return false; }
      if (i === list.length - 1) {
        locked = true;
        if (mean > first * 0.9 && i > 0) { i = 0; return true; }
        return false;
      }
      if (++bad < 2) return false;
      if (first === null) first = mean;
      bad = 0; skip = 15; i++; return true;
    },
  };
}
