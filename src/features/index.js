// Modules du monde (lac, désert, animaux, objets, casse de la voiture...). main.js ne connaît que cette liste.
//
// Un module est un objet : { name, init(ctx), update(dt, ctx), dispose(ctx) }  (update et dispose facultatifs ; init peut être async).
// Pour en ajouter un : créer src/features/<nom>.js qui exporte l'objet par défaut, puis l'ajouter à MODULES ci-dessous.
// Un module qui échoue à l'initialisation est écarté (message en console) sans bloquer le jeu.
// main.js n'attend les modules qu'un court délai : sur réseau lent, le jeu démarre et chaque module arrive en route (ses objets
// restent cachés le temps de compiler leurs programmes). Un init ne doit donc pas supposer que la voiture est encore au départ.
//
// ctx (le même objet à chaque appel, rempli par main.js) :
//   THREE, scene, camera, renderer          three.js
//   car                                     voiture : x, y, z, yaw, vx, vz, speed (m/s, signé), grounded, slip, model (THREE.Group),
//                                           parts { hood, door_L, ... : Mesh }, reset()
//   input, inp                              entrées ; inp = { throttle, brake, steer, hand } de l'image en cours
//   audio                                   audio.play(nom, { volume, rate, pan }), audio.ambience(nom, niveau)
//   terrain                                 { height(x,z), gradient(x,z,out), biome(x,z,out), surface(x,z,out), LAKE, DESERT, WATER_Y, HALF, R_OPEN }
//   colliders                               grille de cercles : add(x, z, r, kind, index, h) rend le cercle, query(x, z, fn),
//                                           remove(c) ; arbre abattable : add(...).tree = fellable(...) (felling-logic.js)
//   pop(espèce, x, y, z)                    posé par pop.js : éclatement façon dessin animé (nuage, son, léger freinage)
//   heightTex                               texture RG flottante (hauteur, densité d'herbe) pour les shaders (voir GLSL_HEIGHT dans world.js)
//   sky                                     { sunDir (Vector3), sunColor, horizon, zenith (Color), daylight 0..1, nightness 0..1 }
//   env                                     { hour (0..24), time (s simulées), fogColor (Color), fogDensity }
//   tier, tierIndex                         niveau de qualité courant ({ name: 'high'|'medium'|'low', ... }, 0..2)
//   startTier                               niveau choisi au démarrage (lean.js : taille des textures)
//   reduced                                 true si prefers-reduced-motion
//   params                                  URLSearchParams de la page
//   asset(chemin)                           URL d'un fichier de src/assets/ (ex. ctx.asset('models/duck.glb'))
//   loadGLTF(chemin)                        Promise<gltf> (GLTFLoader + meshopt), chemin relatif à src/assets/
//   state { carActive, cameraOverride, focus }  prise de main : voiture garée, caméra et centre des ombres au module
//   rawInp                                  commandes du joueur, même quand la voiture est garée
//   dust                                    particules : dust.spawn(time, x, y, z, vx, vy, vz, vie, taille)
//   on(evt, fn), emit(evt, data)            événements : 'impact' { strength, x, z }, 'landing' { strength }, 'reset', 'tier' { index },
//                                           'horn' { x, z } (klaxon)
//   placeCamera(dt, camYaw, position, visée) posé par view.js, appelé par main.js quand aucun module ne tient la caméra
//   addProp({ name, def, geometry, material, x, z, yaw })  posé par props.js : objet renversable apporté par un autre module
import water from './water.js';
import ford from './ford.js';
import view from './view.js';
import horn from './horn.js';
import damage from './damage.js';
import felling from './felling.js';
import pop from './pop.js';
import lake from './lake.js';
import desert from './desert.js';
import animals from './animals.js';
import props from './props.js';
import guide from './guide.js';
import lean from './lean.js';

// Les objets à bousculer viennent avant le lac et le désert : ils sont près du départ (et avant les animaux, qui les contournent).
// Les repères suivent aussitôt (après props, pour le panneau renversable) : ils n'attendent ni le lac, ni le désert, ni les animaux.
export const MODULES = [water, ford, view, horn, damage, felling, pop, props, guide, lake, desert, animals, lean]; // lean en dernier : il allège ce que les autres ont posé
const active = [];

// Module arrivé après le démarrage : ses objets ne s'affichent qu'une fois compilés, et jamais avant sa première mise à jour.
// Un matériau à la fois : tout compiler d'un coup figeait l'image une demi-seconde à la première visite.
async function reveal(ctx, added) {
  const shown = added.filter((o) => o.visible), first = new Map();
  for (const o of shown) o.visible = false;
  for (const o of added) o.traverse((m) => { if (m.material && !first.has(m.material)) first.set(m.material, m); });
  try { for (const m of first.values()) await ctx.renderer.compileAsync(m, ctx.camera, ctx.scene); } catch (e) { console.warn('compile', e); }
  for (const o of shown) o.visible = true;
}

// started() : vrai une fois la boucle de jeu lancée.
export async function initFeatures(ctx, started = () => false) {
  for (const m of MODULES) {
    if (ctx.params.get('no')?.split(',').includes(m.name)) continue;
    try {
      const before = new Set(ctx.scene?.children);
      await m.init(ctx);
      if (started()) await reveal(ctx, ctx.scene.children.filter((o) => !before.has(o)));
      active.push(m);
    } catch (e) { console.error('module', m.name, e); }
  }
}
// Une exception dans un module ne doit pas figer le jeu : il est signalé une fois, puis écarté après 30 échecs.
export function updateFeatures(dt, ctx) {
  for (let i = 0; i < active.length; i++) {
    const m = active[i];
    if (!m.update) continue;
    try { m.update(dt, ctx); } catch (e) {
      m.failures = (m.failures || 0) + 1;
      if (m.failures === 1) console.error('module', m.name, e);
      if (m.failures >= 30) active.splice(i--, 1);
    }
  }
}
export function disposeFeatures(ctx) { for (const m of active.splice(0)) if (m.dispose) m.dispose(ctx); }
