// Collisions : une grille de cercles (troncs et rochers) ; la voiture est testée avec trois cercles le long de sa longueur.
export class Grid {
  constructor(cell = 12) { this.cell = cell; this.map = new Map(); this.treeLimit = 1e9; }
  key(ix, iz) { return ix * 4096 + iz; }
  // h : hauteur de l'obstacle au-dessus du sol (la voiture en vol passe au-dessus) ; sans h, il arrête toujours
  add(x, z, r, kind, index, h = Infinity) {
    const c = { x, z, r, kind, index, h }, ix = Math.floor(x / this.cell), iz = Math.floor(z / this.cell), k = this.key(ix, iz);
    const a = this.map.get(k); if (a) a.push(c); else this.map.set(k, [c]);
  }
  query(x, z, fn) {
    const ix = Math.floor(x / this.cell), iz = Math.floor(z / this.cell);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const a = this.map.get(this.key(ix + i, iz + j)); if (a) for (const c of a) if (c.kind !== 'tree' || c.index < this.treeLimit) fn(c); }
  }
}
export const colliders = new Grid(12);
