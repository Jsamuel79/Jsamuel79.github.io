// Modules du monde (lac, désert, animaux, objets, casse de la voiture...). main.js ne connaît que cette liste.
//
// Un module est un objet : { name, init(ctx), update(dt, ctx), dispose(ctx) }  (update et dispose facultatifs ; init peut être async).
// Pour en ajouter un : créer src/features/<nom>.js qui exporte l'objet par défaut, puis l'ajouter à MODULES ci-dessous.
// Un module qui échoue à l'initialisation est écarté (message en console) sans bloquer le jeu.
//
// ctx (le même objet à chaque appel, rempli par main.js) :
//   THREE, scene, camera, renderer          three.js
//   car                                     voiture : x, y, z, yaw, vx, vz, speed (m/s, signé), grounded, slip, model (THREE.Group),
//                                           parts { hood, door_L, ... : Mesh }, reset()
//   input, inp                              entrées ; inp = { throttle, brake, steer, hand } de l'image en cours
//   audio                                   audio.play(nom, { volume, rate, pan }), audio.ambience(nom, niveau)
//   terrain                                 { height(x,z), gradient(x,z,out), biome(x,z,out), surface(x,z,out), LAKE, DESERT, WATER_Y, HALF, R_OPEN }
//   colliders                               grille de cercles : add(x, z, r, kind, index), query(x, z, fn)
//   heightTex                               texture RG flottante (hauteur, densité d'herbe) pour les shaders (voir GLSL_HEIGHT dans world.js)
//   sky                                     { sunDir (Vector3), sunColor, horizon, zenith (Color), daylight 0..1, nightness 0..1 }
//   env                                     { hour (0..24), time (s simulées), fogColor (Color), fogDensity }
//   tier, tierIndex                         niveau de qualité courant ({ name: 'high'|'medium'|'low', ... }, 0..2)
//   reduced                                 true si prefers-reduced-motion
//   params                                  URLSearchParams de la page
//   asset(chemin)                           URL d'un fichier de src/assets/ (ex. ctx.asset('models/duck.glb'))
//   loadGLTF(chemin)                        Promise<gltf> (GLTFLoader + meshopt), chemin relatif à src/assets/
//   state { carActive, cameraOverride, focus }  prise de main : voiture garée, caméra et centre des ombres au module
//   rawInp                                  commandes du joueur, même quand la voiture est garée
//   dust                                    particules : dust.spawn(time, x, y, z, vx, vy, vz, vie, taille)
//   on(evt, fn), emit(evt, data)            événements : 'impact' { strength, x, z }, 'landing' { strength }, 'reset', 'tier' { index }
import water from './water.js';
import damage from './damage.js';
import lake from './lake.js';
import desert from './desert.js';
import animals from './animals.js';
import props from './props.js';

const MODULES = [water, damage, lake, desert, animals, props];
const active = [];

export async function initFeatures(ctx) {
  for (const m of MODULES) {
    if (ctx.params.get('no')?.split(',').includes(m.name)) continue;
    try { await m.init(ctx); active.push(m); } catch (e) { console.error('module', m.name, e); }
  }
}
export function updateFeatures(dt, ctx) { for (const m of active) if (m.update) m.update(dt, ctx); }
export function disposeFeatures(ctx) { for (const m of active.splice(0)) if (m.dispose) m.dispose(ctx); }
