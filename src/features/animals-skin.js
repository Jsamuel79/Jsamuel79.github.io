// Poids de peau des petits animaux, calculés au chargement : chaque sommet suit les os dont les segments sont les plus
// proches. Pur (ni three ni DOM), testé par node --test.

// volumes : [os, début, fin, rayon] ; un os peut en avoir plusieurs (bois, oreilles). Les os de patte (f* / b*) ne
// prennent que les sommets de leur côté, sous leur attache.
const SHARPNESS = 5;
const LEG = /^[fb][LR]2?$/;

function distance(px, py, pz, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy + (pz - a[2]) * dz) / (dx * dx + dy * dy + dz * dz || 1)));
  return Math.hypot(px - a[0] - dx * t, py - a[1] - dy * t, pz - a[2] - dz * t);
}

// Volumes d'un squelette : bones = [[nom, parent, [x, y, z]]] ; shape = rayons et extrémités (voir animals-models.js).
export function skinVolumes(bones, shape) {
  const at = Object.fromEntries(bones.map(([n, , p]) => [n, p]));
  const volumes = [
    ['body', shape.spine[0], shape.spine[1], shape.radius.body],
    ['neck', at.neck, at.head, shape.radius.neck],
    ['head', at.head, shape.nose, shape.radius.head],
    ['head', at.head, shape.crown, shape.radius.crown], // oreilles et bois
    ['tail', at.tail, shape.tailEnd, shape.radius.tail],
  ];
  for (const side of ['L', 'R']) {
    for (const [leg, foot] of [['f', shape.frontFoot], ['b', shape.backFoot]]) {
      const top = at[`${leg}${side}`], low = at[`${leg}${side}2`], sx = Math.sign(top[0]);
      volumes.push([`${leg}${side}`, top, low, shape.radius.leg]);
      volumes.push([`${leg}${side}2`, low, [foot[0] * sx, 0, foot[1]], shape.radius.shin]);
    }
  }
  return volumes;
}

// positions : tableau [x, y, z, ...] ; index : triangles ; renvoie { indices (Uint16, 4 par sommet), weights (Float32) }
export function skinWeights(positions, index, bones, shape, smoothing = 3) {
  const names = bones.map((b) => b[0]), volumes = skinVolumes(bones, shape), count = positions.length / 3;
  const topOf = Object.fromEntries(bones.map(([n, , p]) => [n, p]));
  // les sommets dédoublés par les coutures de texture partagent leurs poids : sinon la peau s'ouvrirait en bougeant
  const keys = new Map(), same = new Uint32Array(count), points = [];
  for (let i = 0; i < count; i++) {
    const key = `${positions[i * 3].toFixed(4)},${positions[i * 3 + 1].toFixed(4)},${positions[i * 3 + 2].toFixed(4)}`;
    if (!keys.has(key)) { keys.set(key, points.length); points.push(i); }
    same[i] = keys.get(key);
  }
  let W = points.map((i) => {
    const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2], w = new Float32Array(names.length);
    for (const [name, a, b, r] of volumes) {
      if (LEG.test(name)) {
        const root = topOf[name.slice(0, 2)];
        if (x * root[0] <= 0 || y > root[1] + shape.radius.leg) continue;
      }
      const k = names.indexOf(name), s = Math.max(0.5, distance(x, y, z, a, b) / r);
      w[k] = Math.max(w[k], s ** -SHARPNESS);
    }
    const sum = w.reduce((s, v) => s + v, 0);
    return w.map((v) => v / sum);
  });
  const near = points.map(() => new Set());
  for (let t = 0; t < index.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = same[index[t + e]], b = same[index[t + ((e + 1) % 3)]];
      if (a !== b) { near[a].add(b); near[b].add(a); }
    }
  }
  for (let pass = 0; pass < smoothing; pass++) {
    W = W.map((w, i) => {
      if (!near[i].size) return w;
      const out = w.map((v) => v * 0.5), k = 0.5 / near[i].size;
      for (const j of near[i]) for (let n = 0; n < names.length; n++) out[n] += W[j][n] * k;
      return out;
    });
  }
  const indices = new Uint16Array(count * 4), weights = new Float32Array(count * 4);
  const best = W.map((w) => {
    const top = Array.from(w, (v, k) => [v, k]).sort((a, b) => b[0] - a[0]).slice(0, 4);
    const sum = top.reduce((s, [v]) => s + v, 0);
    return top.map(([v, k]) => [v / sum, k]);
  });
  for (let i = 0; i < count; i++) best[same[i]].forEach(([v, k], j) => { indices[i * 4 + j] = k; weights[i * 4 + j] = v; });
  return { indices, weights };
}
