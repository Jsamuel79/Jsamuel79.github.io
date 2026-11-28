// Placement du décor du désert : fonction pure (ni three ni DOM), pour pouvoir la tester avec node --test.
// Chaque entrée de KINDS : modèle, nombre, rayon de collision à l'échelle 1 (0 = on roule à travers), hauteur à l'échelle 1
// (top, pour les obstacles : la voiture en vol passe au-dessus), espace libre autour,
// pente maximale, enfoncement, inclinaison sur la pente (0..1), « petit » (masqué de loin, réduit en qualité basse),
// ombre : true = le modèle lui-même ; 'rock' | 'tree' | 'post' = forme simple à la place (modèles lourds).
// fells : arbre que la voiture peut abattre (felling.js).
export const KINDS = [
  { name: 'quiver', fells: true, file: 'arbre-carquois', count: 6, hit: 0.3, top: 3.2, room: 5.5, slope: 0.45, sink: 0.06, tilt: 0, scale: [0.85, 1.25], shadow: 'tree' },
  { name: 'saguaro', file: 'cactus-1', count: 20, hit: 0.28, top: 3.05, room: 4.2, slope: 0.55, sink: 0.08, tilt: 0, scale: [0.75, 1.3], shadow: true },
  { name: 'flower', file: 'cactus-2', count: 15, hit: 0.26, top: 2.25, room: 3.4, slope: 0.55, sink: 0.07, tilt: 0, scale: [0.8, 1.25], shadow: true },
  // les rochers allongés ont une collision faite de deux cercles le long de leur axe X (« long »)
  { name: 'boulders', file: 'rocher-desert-1', count: 12, hit: 0.62, top: 0.9, long: 0.6, room: 4, slope: 0.75, sink: 0.16, tilt: 0.8, scale: [0.9, 1.9], shadow: 'rock' },
  { name: 'block', file: 'rocher-desert-2', count: 20, hit: 0.52, top: 0.55, room: 2.6, slope: 0.75, sink: 0.1, tilt: 0.8, scale: [0.7, 1.5], shadow: 'rock' },
  { name: 'snag', fells: true, file: 'tronc-sec', count: 7, hit: 0.17, top: 2.1, room: 2.6, slope: 0.55, sink: 0.1, tilt: 0.25, scale: [0.8, 1.35], shadow: 'post', tint: [0.8, 0.66, 0.52] },
  { name: 'pear', file: 'cactus-3', count: 18, hit: 0, room: 2, slope: 0.6, sink: 0.06, tilt: 0, scale: [0.7, 1.15], shadow: true, small: true },
  { name: 'barrel', file: 'cactus-boule', count: 34, hit: 0, room: 1.4, slope: 0.7, sink: 0.05, tilt: 0.4, scale: [0.6, 1.25], shadow: true, small: true },
  { name: 'bush', file: 'arbuste-sec', count: 20, hit: 0, room: 1.6, slope: 0.8, sink: 0.07, tilt: 0.6, scale: [0.6, 1.3], shadow: false, small: true },
  { name: 'branches', file: 'branches-seches', count: 12, hit: 0, room: 1.4, slope: 0.7, sink: 0.04, tilt: 1, scale: [0.8, 1.4], shadow: false, small: true, tint: [1.7, 1.45, 1.15] }, // bois blanchi
];

export function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

// terrain : { DESERT, height, gradient, biome }. blocked(x, z, r) : true si un obstacle déjà posé gêne (rochers du monde).
// Retour : { [name]: [{ x, y, z, yaw, scale, nx, nz, tilt, hits: [{ x, z, r }] }] }
export function layoutDesert(terrain, blocked = () => false, seed = 4711) {
  const { DESERT } = terrain, r = rng(seed), taken = [], out = {}, bio = {}, g = { x: 0, z: 0 };
  for (const k of KINDS) {
    const list = (out[k.name] = []);
    for (let tries = 0; list.length < k.count && tries < k.count * 60; tries++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * (DESERT.r - 6);
      const x = DESERT.x + Math.cos(a) * d, z = DESERT.z + Math.sin(a) * d;
      if (terrain.biome(x, z, bio).desert < 0.55 || bio.lake > 0.05) continue;
      (terrain.baseGradient ?? terrain.gradient)(x, z, g); // sans l'assise de la route : mêmes tirages qu'avant elle
      if (Math.hypot(g.x, g.z) > k.slope) continue;
      const scale = k.scale[0] + r() * (k.scale[1] - k.scale[0]), room = (k.room * (1 + scale)) / 4;
      if (taken.some((t) => (t.x - x) ** 2 + (t.z - z) ** 2 < (t.room + room) ** 2) || blocked(x, z, room)) continue;
      const yaw = r() * Math.PI * 2;
      const hits = [];
      if (k.hit) {
        if (k.long) {
          const ox = Math.cos(yaw) * k.long * scale, oz = -Math.sin(yaw) * k.long * scale;
          hits.push({ x: x + ox, z: z + oz, r: k.hit * scale, h: k.top * scale }, { x: x - ox, z: z - oz, r: k.hit * scale, h: k.top * scale });
        } else hits.push({ x, z, r: k.hit * scale, h: k.top * scale });
      }
      taken.push({ x, z, room });
      terrain.gradient(x, z, g); // l'inclinaison suit le sol réel
      list.push({ x, y: terrain.height(x, z) - k.sink * scale, z, yaw, scale, nx: -g.x, nz: -g.z, tilt: k.tilt, hits });
    }
  }
  return out;
}
