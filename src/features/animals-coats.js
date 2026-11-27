// Variété des vaches et des chevaux (modèles partagés) et choix du niveau de détail. Sans three : testé par node --test.

// Robes : « map » = fichier de texture qui remplace celle du GLB, « tint » = couleur (linéaire) qui la multiplie.
export const COATS = {
  cow: [{ name: 'pie-noire' }, { name: 'pie-rouge', map: 'models/vache-rousse.webp' }],
  horse: [{ name: 'bai' }, { name: 'bai-brun', tint: [0.5, 0.48, 0.5] }, { name: 'alezan', tint: [1.55, 1.2, 0.85] }],
};
const ORDER = { cow: [0, 0, 1, 0, 1], horse: [0, 1, 2, 0, 2] };

// n : rang de l'animal parmi ceux de son espèce
export const coatIndex = (kind, n) => ORDER[kind][n % ORDER[kind].length];
// taille propre à chaque animal, entre 0,94 et 1,06
export const sizeFor = (n) => 0.94 + ((n * 0.618034 + 0.5) % 1) * 0.12;

export const LOD_FAR = 34; // m : au-delà, maillage allégé (environ 2 100 triangles au lieu de 8 000)
export const LOD_MARGIN = 3; // marge qui évite le clignotement autour du seuil
export const useFar = (distance, wasFar, limit = LOD_FAR) => distance > limit + (wasFar ? -LOD_MARGIN : LOD_MARGIN);
