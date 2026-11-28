// Lac : petit assembleur de géométries fusionnées (triangles non indexés, couleur par sommet), partagé par la flore, la cabane
// et la petite faune. Un seul maillage par ensemble : peu d'appels de dessin.
import * as THREE from 'three';

export function rng(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _n = new THREE.Vector3(), _u = new THREE.Vector3(), _col = new THREE.Color();

// uv : vrai pour garder des coordonnées de texture ; add() reçoit alors une fonction (point, normale) -> [u, v].
export function builder({ uv = false } = {}) {
  const pos = [], nor = [], col = [], tex = [];
  // a, b, c : [x, y, z] (sens direct vu de face) ; color : THREE.Color, chaîne, ou trois couleurs ; n : normale imposée
  function tri(a, b, c, color, n) {
    let normal = n;
    if (!normal) {
      _n.copy(_b.set(...b)).sub(_a.set(...a)).cross(_c.set(...c).sub(_a)).normalize();
      normal = [_n.x, _n.y, _n.z];
    }
    [a, b, c].forEach((p, i) => {
      _col.set(Array.isArray(color) ? color[i] : color);
      pos.push(p[0], p[1], p[2]); nor.push(...normal); col.push(_col.r, _col.g, _col.b); if (uv) tex.push(0, 0);
    });
  }
  // lame mince visible des deux côtés, éclairée comme le sol (normale vers le haut des deux côtés : pas de dos noir)
  function blade(a, b, c, color) {
    const up = [0, 1, 0], cs = Array.isArray(color) ? color : [color, color, color];
    tri(a, b, c, cs, up); tri(a, c, b, [cs[0], cs[2], cs[1]], up);
  }
  // géométrie three.js posée par une matrice ; color : couleur ou fonction (point, normale) -> couleur. La géométrie est libérée.
  function add(geometry, matrix, color, uvOf) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    if (matrix) g.applyMatrix4(matrix);
    const p = g.attributes.position, nm = g.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      _u.fromBufferAttribute(p, i); _n.fromBufferAttribute(nm, i);
      _col.set(typeof color === 'function' ? color(_u, _n) : color);
      pos.push(_u.x, _u.y, _u.z); nor.push(_n.x, _n.y, _n.z); col.push(_col.r, _col.g, _col.b);
      if (uv) tex.push(...(uvOf ? uvOf(_u, _n) : [0, 0]));
    }
    g.dispose(); if (g !== geometry) geometry.dispose();
  }
  return {
    tri, blade, add,
    get count() { return pos.length / 3; },
    build() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(tex, 2));
      g.computeBoundingSphere();
      return g;
    },
  };
}

// Matière mate (Lambert) aux mêmes couleur, texture et relief qu'une matière PBR : bien moins chère sur les surfaces mates.
// veil : ligne GLSL sur diffuseColor, pour rendre le léger voile de reflets que le PBR ajoutait. Les textures sont partagées.
export function matteMaterial(old, veil) {
  const m = new THREE.MeshLambertMaterial({ name: old.name, color: old.color.clone(), map: old.map, normalMap: old.normalMap, side: old.side, vertexColors: old.vertexColors });
  if (old.normalMap) m.normalScale.copy(old.normalScale);
  if (veil) {
    m.onBeforeCompile = (shader) => { shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>\n  ${veil}`); };
    m.customProgramCacheKey = () => veil;
  }
  return m;
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
// matrice position, rotation (x, y, z), échelle
export function place(x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  return _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));
}
