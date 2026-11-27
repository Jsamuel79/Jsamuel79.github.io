# Modèles 3D (src/assets/models/)

29 fichiers (28 GLB et une texture), 4,3 Mo au total. Tous CC0 : voir `../PROVENANCE-3d.md`.

## Chargement

```js
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
```

- Extensions requises par les fichiers : EXT_meshopt_compression, EXT_texture_webp, KHR_mesh_quantization. Seul **MeshoptDecoder** est à fournir ; `KHR_mesh_quantization` et `EXT_texture_webp` sont gérées nativement. Ni Draco ni KTX2.
- Unités en mètres, Y vers le haut, avant vers **+Z**, origine au sol (y min = 0) et centrée en X et Z.
- Modèles statiques : un seul nœud et un seul maillage, positions en flottants, transformation identité : `geometry` et `material` utilisables tels quels dans un `InstancedMesh` (plusieurs primitives = plusieurs maillages sous un groupe).
- Modèles animés : l'échelle est portée par le nœud racine du modèle (ne pas l'écraser : placer `gltf.scene` dans un `Group`). Pour les cloner, `SkeletonUtils.clone`.
- Dimensions : largeur X × hauteur Y × longueur Z. Pour les modèles animés, mesurées sur une pose en cours d'animation (à quelques centimètres près).

## Lac

| Fichier | X × Y × Z (m) | Triangles | Ko | Animations | Extensions | Notes |
|---|---|---|---|---|---|---|
| `barque.glb` | 0,89 × 0,54 × 3,40 | 200 | 6 | - | meshopt_compression | Canoë en bois ouvert, symétrique avant/arrière. |
| `rame.glb` | 0,26 × 0,12 × 2,00 | 32 | 3 | - | meshopt_compression | Posée à plat le long de Z, pale côté +Z, manche côté -Z (en créer deux). |
| `ponton.glb` | 2,51 × 3,84 × 3,39 | 6998 | 367 | - | meshopt_compression, texture_webp | Un module répétable le long de Z (espacement conseillé : 2,9 m), largeur 2,5 m. Tablier à y ≈ 3,6 m au-dessus du pied des poteaux : placer à y = niveau_eau + marge - 3,6. Une seule paire de poteaux par module. |
| `nenuphar.glb` | 0,60 × 0,11 × 0,59 | 372 | 14 | - | meshopt_compression | Feuille avec fleur rose. |
| `nenuphar-feuille.glb` | 0,54 × 0,01 × 0,54 | 36 | 3 | - | meshopt_compression | Feuille seule (à poser au ras de l’eau, éviter le z-fighting). |
| `roseaux.glb` | 0,72 × 1,50 × 0,80 | 326 | 10 | - | meshopt_compression, texture_webp | Touffe de longues feuilles (herbe haute utilisée comme roseau). |
| `poisson-1.glb` | 0,08 × 0,17 × 0,49 | 544 | 31 | Swim (1,33 s) | meshopt_compression, mesh_quantization | Poisson allongé, nage. Origine sous le ventre. |
| `poisson-2.glb` | 0,08 × 0,22 × 0,35 | 502 | 31 | Swim (1,33 s) | meshopt_compression, mesh_quantization | Poisson haut bleu, nage. |

## Animaux

| Fichier | X × Y × Z (m) | Triangles | Ko | Animations | Extensions | Notes |
|---|---|---|---|---|---|---|
| `vache.glb` | 0,71 × 1,61 × 2,72 | 8040 (loin : 2112) | 410 | Idle (6,29 s), Jump (1,75 s), Run (1,46 s), Walk (3,38 s), WalkSlow (2,13 s) | meshopt_compression, texture_webp, mesh_quantization | Peau lisse à robe peinte (pie noire), cornes, pis, toupillon. Nœuds `robe` (près) et `robe_loin` sur le même squelette. |
| `vache-rousse.webp` | texture 1024 px | - | 88 | - | - | Seconde robe (pie rouge) à appliquer sur le matériau de `vache.glb` (`flipY = false`, sRGB). |
| `cheval.glb` | 0,62 × 2,17 × 2,74 | 8480 (loin : 2117) | 394 | Idle (6,29 s), Jump (1,54 s), Run (0,88 s), Walk (2,71 s), WalkSlow (2,04 s) | meshopt_compression, texture_webp, mesh_quantization | Peau lisse à robe baie, crinière, toupet et queue en mèches. Mêmes nœuds `robe` / `robe_loin`. |
| `cerf.glb` | 0,66 × 2,04 × 1,73 | 3828 (loin : 1240) | 100 | aucune (allures en code) | meshopt_compression, texture_webp, mesh_quantization | Création originale : peau lisse, robe peinte, bois. Nœuds `robe` et `robe_loin`, sans squelette. |
| `renard.glb` | 0,21 × 0,64 × 1,38 | 2804 (loin : 772) | 95 | aucune (allures en code) | idem | Même construction. Échelle 1,12 appliquée par le code. |
| `lapin.glb` | 0,19 × 0,42 × 0,47 | 2004 (loin : 592) | 91 | aucune (allures en code) | idem | Même construction. Échelle 1,15 appliquée par le code. |

## Désert

| Fichier | X × Y × Z (m) | Triangles | Ko | Animations | Extensions | Notes |
|---|---|---|---|---|---|---|
| `cactus-1.glb` | 1,19 × 3,04 × 0,66 | 1078 | 55 | - | meshopt_compression, texture_webp, mesh_quantization | Saguaro à côtes, aiguillons peints, petites fleurs blanches. |
| `cactus-2.glb` | 1,11 × 2,25 × 0,94 | 1230 | 58 | - | idem | Cierge à cinq tiges (« tuyaux d'orgue »). |
| `cactus-3.glb` | 0,73 × 1,18 × 0,35 | 1080 | 25 | - | idem | Figuier de Barbarie : raquettes et figues. |
| `cactus-boule.glb` | 0,43 × 0,61 × 0,43 | 590 | 42 | - | idem | Cactus tonneau à côtes, couronne d'aiguillons. |
| `rocher-desert-1.glb` | 2,52 × 0,88 × 1,23 | 3500 | 417 | - | meshopt_compression, texture_webp | Amas de blocs, photogrammétrie. |
| `rocher-desert-2.glb` | 1,36 × 0,53 × 0,75 | 2500 | 202 | - | meshopt_compression, texture_webp | Bloc bas, photogrammétrie. |
| `arbre-carquois.glb` | 1,90 × 3,20 × 1,92 | 18000 | 393 | - | meshopt_compression, texture_webp | Arbre carquois (le plus lourd en triangles : l’instancier avec parcimonie). |
| `tronc-sec.glb` | 0,73 × 2,10 × 1,18 | 2978 | 101 | - | meshopt_compression, texture_webp, mesh_quantization | Tronc mort debout à branches cassées. |
| `branches-seches.glb` | 0,32 × 0,34 × 1,30 | 2499 | 223 | - | meshopt_compression, texture_webp | Branche morte au sol. |
| `arbuste-sec.glb` | 0,78 × 0,80 × 0,70 | 6287 | 231 | - | meshopt_compression, texture_webp | Buisson sec, matériaux alphaMode MASK double face. |

## Objets

| Fichier | X × Y × Z (m) | Triangles | Ko | Animations | Extensions | Notes |
|---|---|---|---|---|---|---|
| `caisse-1.glb` | 0,53 × 0,46 × 1,17 | 2499 | 132 | - | meshopt_compression, texture_webp | Caisse en bois longue (selon Z). |
| `caisse-2.glb` | 0,82 × 0,35 × 0,41 | 2500 | 128 | - | meshopt_compression, texture_webp | Caisse en bois basse (large selon X). |
| `tonneau-bois.glb` | 0,74 × 0,87 × 0,76 | 10820 | 256 | - | meshopt_compression, texture_webp | Tonneau de vin (non simplifié : la simplification le trouait). |
| `tonneau-metal.glb` | 0,63 × 0,93 × 0,64 | 1473 | 103 | - | meshopt_compression, texture_webp | Fût métallique bleu. |
| `barriere-beton.glb` | 1,56 × 1,11 × 0,44 | 3000 | 161 | - | meshopt_compression, texture_webp | Séparateur en béton. |

Cônes de chantier et bottes de paille : faits en code (`features/props-shapes.js`, `features/props-looks.js`), sans fichier.

## Refaire les cactus, le tronc mort, le cerf, le renard et le lapin

Depuis la racine du projet :

```sh
node outils/cactus.mjs                       # les quatre cactus (tout en code)
node outils/arbre-mort.mjs                   # tronc-sec.glb, depuis models-source/ph-dead_quiver_trunk/
taskset -c 8-10 nice blender -b -t 2 --factory-startup --python outils/petits-blender.py -- --sortie <brut> [--espece cerf|renard|lapin] [--apercu]
node outils/petits.mjs <brut>
```

Les squelettes des petits animaux sont dans `features/animals-models.js` et les poids de peau sont calculés au chargement
(`features/animals-skin.js`) : si l'anatomie change dans `petits-blender.py`, ajuster les os en même temps.
Contrôle en jeu : `outils/capture-desert.mjs` (désert) et `outils/capture-faune.mjs` (animaux).

## Refaire la vache et le cheval

Dimensions des deux modèles : pose de repos. Les originaux (`models-source/q-farm/x/FBX/`) ne sont pas modifiés ; Blender 5.3, puis Node :

```sh
blender -b -t 2 --factory-startup --python outils/faune-blender.py -- --espece vache  --fbx models-source/q-farm/x/FBX/Cow.fbx   --sortie <brut> [--apercu]
blender -b -t 2 --factory-startup --python outils/faune-blender.py -- --espece cheval --fbx models-source/q-farm/x/FBX/Horse.fbx --sortie <brut>
node outils/faune.mjs <brut>
```

`outils/modeles-prep.mjs` contient encore les anciennes recettes `vache`, `cheval`, `cone`, `cerf`, `renard`, `lapin`, `cactus-1`, `cactus-2`, `cactus-3`, `cactus-boule` et `tronc-sec` : le lancer sans préciser de nom écraserait les nouveaux modèles.

## Pas disponible en CC0 chez les trois sources autorisées (à modéliser)

- **Canard** et **cygne** : rien chez Quaternius, Kenney ni Poly Haven parmi les packs consultés (Poly Haven n'a qu'un canard en plastique, Kenney Cube Pets n'a ni canard ni cygne).
- **Canne à pêche** : rien trouvé chez Kenney ni Poly Haven ; le « Survival Pack » de Quaternius n'a pas pu être consulté (voir ci-dessous).
- **Botte de paille** : rien trouvé dans les packs consultés (faite en code).
- **Roseaux** et **rames** : remplacés par une herbe haute et une pagaie.
- **Ossements** : non pris (facultatifs).

## Écarté

L'« Ultimate Animated Animal Pack » de Quaternius n'a pas été nécessaire : le cerf, le renard et le lapin sont des créations
originales, d'un style plus proche de la vache et du cheval.
