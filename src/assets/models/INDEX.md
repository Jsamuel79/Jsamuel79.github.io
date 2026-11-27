# Modèles 3D (src/assets/models/)

28 fichiers (27 GLB et une texture), 3,9 Mo au total. Tous CC0 : voir `../PROVENANCE-3d.md`.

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
| `cerf.glb` | 1,00 × 1,35 × 1,05 | 760 | 43 | Idle (1,00 s), Walk (0,50 s), Run (0,25 s), Eat (0,50 s) | meshopt_compression, texture_webp, mesh_quantization | Style cubique « jouet » (provisoire). |
| `renard.glb` | 0,47 × 0,62 × 0,85 | 568 | 41 | Idle (1,00 s), Walk (0,50 s), Run (0,25 s), Eat (0,50 s) | meshopt_compression, texture_webp, mesh_quantization | Style cubique « jouet » (provisoire). |
| `lapin.glb` | 0,27 × 0,42 × 0,28 | 575 | 38 | Idle (1,00 s), Walk (0,50 s), Run (0,25 s), Eat (0,50 s) | meshopt_compression, texture_webp, mesh_quantization | Style cubique « jouet » (provisoire). |

## Désert

| Fichier | X × Y × Z (m) | Triangles | Ko | Animations | Extensions | Notes |
|---|---|---|---|---|---|---|
| `cactus-1.glb` | 1,24 × 3,00 × 1,86 | 720 | 20 | - | meshopt_compression | Grand cactus à bras (saguaro). |
| `cactus-2.glb` | 0,63 × 2,20 × 1,47 | 1184 | 33 | - | meshopt_compression | Cactus à bras fleuri. |
| `cactus-3.glb` | 0,10 × 1,20 × 0,80 | 1152 | 31 | - | meshopt_compression | Figuier de Barbarie (plat). |
| `cactus-boule.glb` | 0,38 × 0,70 × 0,39 | 434 | 16 | - | meshopt_compression | Cactus tonneau à épines. |
| `rocher-desert-1.glb` | 2,52 × 0,88 × 1,23 | 3500 | 417 | - | meshopt_compression, texture_webp | Amas de blocs, photogrammétrie. |
| `rocher-desert-2.glb` | 1,36 × 0,53 × 0,75 | 2500 | 202 | - | meshopt_compression, texture_webp | Bloc bas, photogrammétrie. |
| `arbre-carquois.glb` | 1,90 × 3,20 × 1,92 | 18000 | 393 | - | meshopt_compression, texture_webp | Arbre carquois (le plus lourd en triangles : l’instancier avec parcimonie). |
| `tronc-sec.glb` | 0,30 × 1,99 × 0,27 | 2992 | 131 | - | meshopt_compression, texture_webp | Tronc mort debout. |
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

## Refaire la vache et le cheval

Dimensions des deux modèles : pose de repos. Les originaux (`models-source/q-farm/x/FBX/`) ne sont pas modifiés ; Blender 5.3, puis Node :

```sh
blender -b -t 2 --factory-startup --python outils/faune-blender.py -- --espece vache  --fbx models-source/q-farm/x/FBX/Cow.fbx   --sortie <brut> [--apercu]
blender -b -t 2 --factory-startup --python outils/faune-blender.py -- --espece cheval --fbx models-source/q-farm/x/FBX/Horse.fbx --sortie <brut>
node outils/faune.mjs <brut>
```

`outils/modeles-prep.mjs` contient encore les anciennes recettes `vache`, `cheval` et `cone` : le lancer sans préciser de nom écraserait les nouveaux modèles.

## Pas disponible en CC0 chez les trois sources autorisées (à modéliser)

- **Canard** et **cygne** : rien chez Quaternius, Kenney ni Poly Haven parmi les packs consultés (Poly Haven n'a qu'un canard en plastique, Kenney Cube Pets n'a ni canard ni cygne).
- **Canne à pêche** : rien trouvé chez Kenney ni Poly Haven ; le « Survival Pack » de Quaternius n'a pas pu être consulté (voir ci-dessous).
- **Botte de paille** : rien trouvé dans les packs consultés (faite en code).
- **Roseaux** et **rames** : remplacés par une herbe haute et une pagaie.
- **Ossements** : non pris (facultatifs).

## À retenter

Le « Ultimate Animated Animal Pack » de Quaternius (cerf, daim, renard, loup animés, CC0 d'après sa page, plus réaliste que les Cube Pets) et son « Survival Pack » ne sont distribués que par Google Drive, qui répondait « Quota exceeded » le 27/11/2026. Pages : https://quaternius.com/packs/ultimateanimatedanimals.html et https://quaternius.com/packs/survival.html. Vérifier le `License.txt` joint avant usage (Quaternius publie aussi des kits sous sa licence QAL, qui interdit la redistribution).
