// La chaussée est peinte dans le sol lui-même (matériau de world.js) : aucun ruban posé dessus, donc rien qui flotte ni qui
// clignote, et le même relief pour l'image et la physique. La distance à l'axe (road.js) est cuite une fois dans une petite
// texture : le shader n'a aucun segment à parcourir, une seule lecture par pixel de sol.
// Vieil asphalte, traces de roues, ligne médiane et bords passés, accotement de gravier clair, sable poussé dans le désert.
import * as THREE from 'three';
import { ROUTE, LENGTH, FAR, roadNearest, roadDistance } from '../road.js';

export const CELL = 0.4;      // m par texel
export const RANGE = 8;       // m : distances écrêtées (R) ; distance signée sur -RANGE/2..RANGE/2 (G)
export const DASH = 6;        // m : période de la ligne médiane
const MARGIN = 7.5;           // m autour de l'axe : le bord de la texture est déjà loin de la route (le sol au-delà la répète)
const ENDS = 9;               // m : pas de marquage sur les aires des deux bouts

// Texels RGBA : R distance à l'axe, G distance signée, B phase des tirets (cosinus : aucune coupure à interpoler), A marquage.
export function bakeRoad() {
  const x0 = Math.min(...ROUTE.map((p) => p.x)) - MARGIN, z0 = Math.min(...ROUTE.map((p) => p.z)) - MARGIN;
  const w = Math.ceil((Math.max(...ROUTE.map((p) => p.x)) + MARGIN - x0) / CELL), h = Math.ceil((Math.max(...ROUTE.map((p) => p.z)) + MARGIN - z0) / CELL);
  const data = new Uint8Array(w * h * 4), q = {};
  const byte = (v) => Math.round(255 * Math.min(1, Math.max(0, v)));
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = x0 + (i + 0.5) * CELL, z = z0 + (j + 0.5) * CELL, k = (j * w + i) * 4;
    const d = roadDistance(x, z), near = d < FAR && roadNearest(x, z, q);
    data[k] = byte(d / RANGE);
    data[k + 1] = near ? byte(0.5 + q.side / RANGE) : 128;
    data[k + 2] = near ? byte(0.5 + 0.5 * Math.cos((q.s / DASH) * Math.PI * 2)) : 0;
    data[k + 3] = near ? byte(Math.min(q.s - ENDS, LENGTH - ENDS - q.s) / 3) : 0;
  }
  return { data, w, h, x0, z0 };
}

export function makeRoadTexture() {
  const { data, w, h, x0, z0 } = bakeRoad();
  const texture = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  texture.minFilter = texture.magFilter = THREE.LinearFilter; texture.generateMipmaps = false; texture.needsUpdate = true;
  return { texture, box: new THREE.Vector4(x0, z0, 1 / (w * CELL), 1 / (h * CELL)) };
}

export const ROAD_UNIFORMS_GLSL = 'uniform sampler2D tRoad; uniform vec4 uRoadBox;';
// Deux morceaux du shader du sol (vWp, vMix, tRock, tDirt et les dérivées dWx, dWy déjà prises) :
//   ROAD_GLSL, avant les textures du sol : couleur roadCol et couverture roadA de la route (là où elle couvre tout, le sol
//   dessous n'est pas lu : un pixel de chaussée coûte moins qu'un pixel de prairie) ;
//   ROAD_APPLY_GLSL, après <color_fragment> : pose la route par-dessus (elle ne prend pas la teinte par sommet).
export const ROAD_GLSL = /* glsl */ `
vec3 roadCol = vec3(0.0); float roadA = 0.0;
{
  vec4 rd = texture2D(tRoad, (vWp.xz - uRoadBox.xy) * uRoadBox.zw);
  float ru = rd.r * ${RANGE.toFixed(1)}, rs = (rd.g - 0.5) * ${RANGE.toFixed(1)};
  // largeur d'un pixel mesurée en travers de la route (dérivées prises hors de toute branche)
  float aw = clamp(fwidth(ru), 0.015, 0.8), awS = clamp(fwidth(rs), 0.012, 0.8);
  if (ru < 4.4) {
    // deux lectures en tout : un grain (granulats fins sur la chaussée, cailloux sur l'accotement) et de grandes plaques
    float k = ru < 2.65 ? 1.15 : 0.43;
    float grain = dot(textureGrad(tDirt, vWp.xz * k, dWx.xz * k, dWy.xz * k).rgb, vec3(0.333));
    vec3 wide = textureGrad(tRock, vWp.xz * 0.083 + 0.37, dWx.xz * 0.083, dWy.xz * 0.083).rgb;
    float patchy = dot(wide, vec3(0.333));
    float ragged = (patchy - 0.2) * 1.1 + (grain - 0.17) * 0.5; // bords effrités
    // accotement : gravier clair, qui détache la route de l'herbe comme du sable
    roadCol = vec3(0.29, 0.235, 0.165) * clamp(0.12 + 4.6 * grain, 0.5, 1.6) * (0.85 + 0.75 * patchy);
    roadA = 1.0 - smoothstep(3.0 - aw, 3.35 + aw, ru + ragged * 0.9);
    float onTar = 1.0 - smoothstep(2.3 - aw, 2.3 + aw, ru + ragged * 0.28);
    if (onTar > 0.0) {
      // asphalte vieilli : granulats, plaques délavées et reprises sombres, fissures, traces de roues, milieu poussiéreux
      vec3 tar = vec3(0.093, 0.087, 0.08) * clamp(0.25 + 4.3 * grain, 0.55, 1.75) * clamp(0.35 + 3.1 * patchy, 0.7, 1.4);
      tar *= 1.0 - 0.34 * (1.0 - smoothstep(0.025, 0.075, abs(wide.g - 0.14))) * min(1.0, 0.1 / aw); // fissures : une courbe de niveau des plaques
      float wheel = (abs(rs) - 0.95) / 0.34;
      tar *= 1.0 - 0.2 * exp(-wheel * wheel);
      tar = mix(tar, vec3(0.14, 0.125, 0.105), 0.22 * (1.0 - smoothstep(0.0, 0.5, abs(rs))));
      // peinture passée : tirets au milieu, filet le long des bords
      float worn = smoothstep(0.08, 0.26, grain + (patchy - 0.2) * 0.6) * rd.a;
      float dash = clamp((0.1 - abs(rs)) / awS + 0.5, 0.0, 1.0) * min(1.0, 0.22 / awS) * smoothstep(-0.12, 0.2, rd.b * 2.0 - 1.0);
      float edge = clamp((0.07 - abs(ru - 1.98)) / aw + 0.5, 0.0, 1.0) * min(1.0, 0.16 / aw);
      tar = mix(tar, vec3(0.5, 0.44, 0.3), dash * (0.3 + 0.6 * worn) * rd.a);
      tar = mix(tar, vec3(0.34, 0.33, 0.29), edge * 0.55 * worn);
      roadCol = mix(roadCol, tar, onTar);
      roadA = max(roadA, onTar);
    }
    // désert : langues de sable poussées par le vent sur les bords
    float drift = vMix.y * smoothstep(0.17, 0.29, patchy + (ru - 2.0) * 0.08 + (grain - 0.17) * 0.3) * smoothstep(1.1, 2.4, ru) * (1.0 - smoothstep(3.0, 3.6, ru));
    roadCol = mix(roadCol, vec3(0.5, 0.29, 0.125), drift * 0.8);
  }
}`;
export const ROAD_APPLY_GLSL = 'diffuseColor.rgb = mix(diffuseColor.rgb, roadCol, roadA);';
