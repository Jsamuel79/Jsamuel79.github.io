// Repères : règles sans rendu (emplacement des panneaux, destinations, direction et distance). Testable sous node.
import { makeGeography, parkingSpot } from './lake-logic.js';

// Point à `along` mètres du début d'un chemin, avec le sens de marche (yaw : même convention que la voiture).
export function pathPoint(path, along) {
  let left = along;
  for (let i = 1; i < path.length; i++) {
    const [ax, az] = path[i - 1], [bx, bz] = path[i], len = Math.hypot(bx - ax, bz - az);
    if (left <= len || i === path.length - 1) {
      const t = len ? Math.min(1, left / len) : 0;
      return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, yaw: Math.atan2(bx - ax, bz - az) };
    }
    left -= len;
  }
  return null;
}
// Décalage vers la droite d'un marcheur qui avance selon yaw.
const aside = (p, side) => ({ x: p.x - Math.cos(p.yaw) * side, z: p.z + Math.sin(p.yaw) * side, yaw: p.yaw });

export const START_YAW = 2.2; // cap de la voiture au départ (car.reset)

// Panneaux : près du départ puis le long des deux chemins. yaw = sens de lecture (la face avant regarde le conducteur qui
// avance ainsi). boards : de haut en bas, texte de la face avant et de la face arrière ; la flèche est peinte avec le mot.
export function signLayout(paths) {
  const start = aside({ x: Math.sin(START_YAW) * 11, z: Math.cos(START_YAW) * 11, yaw: START_YAW }, 5.6);
  return [
    { ...start, boards: [{ front: 'desert-up', back: 'lake-up' }, { front: 'lake-left', back: null }] },
    { ...aside(pathPoint(paths.lake, 34), 4.8), boards: [{ front: 'lake-up', back: 'desert-up' }] },
    { ...aside(pathPoint(paths.lake, 78), -4.8), boards: [{ front: 'pier-up', back: 'desert-up' }] },
    { ...aside(pathPoint(paths.desert, 60), 4.8), boards: [{ front: 'desert-up', back: 'lake-up' }] },
  ];
}

// Destinations du repère à l'écran. near : sous cette distance on est arrivé.
export function destinations(terrain) {
  const pier = parkingSpot(makeGeography(terrain));
  return [
    { id: 'lake', x: pier.x, z: pier.z, near: 14 },
    { id: 'desert', x: terrain.DESERT.x, z: terrain.DESERT.z, near: terrain.DESERT.r * 0.6 },
    { id: 'start', x: 0, z: 0, near: 25 }, // masqué près du départ
  ];
}
export function label(id, distance) { return id === 'lake' ? (distance < 60 ? 'Pier' : 'Lake') : id === 'desert' ? 'Desert' : 'Start'; }
export function distanceText(distance, near) { return distance < near ? 'here' : `${Math.max(5, Math.round(distance / 5) * 5)} m`; }

// Angle à l'écran de la cible (dx, dz) pour un regard (fx, fz) : 0 = droit devant, positif = vers la droite (sens horaire).
export function screenAngle(fx, fz, dx, dz) { return Math.atan2(dz * fx - dx * fz, dx * fx + dz * fz); }
// Angle équivalent à `next` le plus proche de `previous` : la flèche prend toujours le chemin court.
export function unwrap(previous, next) { return previous + Math.atan2(Math.sin(next - previous), Math.cos(next - previous)); }
