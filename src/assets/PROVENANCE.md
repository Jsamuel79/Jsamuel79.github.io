
## Voiture, ciel (agent rendu 3D)

| Fichier | Source | Licence | Auteur |
|---|---|---|---|
| car/car.glb | modèle original, généré par `blender/voiture.py` puis `blender/compresser.mjs` (aucun modèle externe) | propre au projet | projet |
| sky/day_1k.hdr | Poly Haven, `kloofendal_43d_clear_puresky` 1k, copie non modifiée : https://polyhaven.com/a/kloofendal_43d_clear_puresky | CC0 1.0 | Greg Zaal (Poly Haven) |

## Sons (agent exécutant, 27/11/2026)

Tous en CC0 1.0, licence relevée sur la page source (et sur la page Freesound d'origine quand la page source en reprend un son).
Traitement commun (ffmpeg) : mp3 44,1 kHz, métadonnées retirées, crête ramenée entre -2 et -6 dBFS, mono sauf mention ;
fondus courts aux deux bouts des bruitages. Les ambiances n'ont pas de fondu : `audio.js` les raccorde en boucle à la lecture.

| Fichier (`sounds/`) | Source | Auteur | Licence | Modification |
|---|---|---|---|---|
| crash_light_1.mp3, crash_light_2.mp3 | https://opengameart.org/content/75-cc0-breaking-falling-hit-sfx et https://opengameart.org/content/100-cc0-metal-and-wood-sfx (n° 2) | rubberduck | CC0 1.0 | choc `hit_03` / `hit_07` mêlé à un coup de métal filtré |
| crash_heavy.mp3 | mêmes deux paquets | rubberduck | CC0 1.0 | mélange : claquement et choc ralentis, métal et verre qui tombent |
| glass_1.mp3, glass_2.mp3 | https://opengameart.org/content/75-cc0-breaking-falling-hit-sfx | rubberduck | CC0 1.0 | `glass_breaking_06` / `04`, mono |
| metal_fall_1.mp3 | https://opengameart.org/content/75-cc0-breaking-falling-hit-sfx | rubberduck | CC0 1.0 | `metal_falling_01`, mono |
| metal_fall_2.mp3 | https://opengameart.org/content/100-cc0-metal-and-wood-sfx | rubberduck | CC0 1.0 | `metal_falling_02`, mono |
| prop_hit_1.mp3, prop_hit_2.mp3 | https://opengameart.org/content/75-cc0-breaking-falling-hit-sfx | rubberduck | CC0 1.0 | `wood_hit_01` / `02`, mono |
| splash_1.mp3, splash_2.mp3 | https://opengameart.org/content/40-cc0-water-splash-slime-sfx | rubberduck | CC0 1.0 | `splash_04` / `08`, mono |
| paddle_1.mp3, paddle_2.mp3 | https://opengameart.org/content/40-cc0-water-splash-slime-sfx | rubberduck | CC0 1.0 | `splash_11` / `03` coupés, aigus adoucis, longs fondus |
| bite.mp3 | https://opengameart.org/content/40-cc0-water-splash-slime-sfx | rubberduck | CC0 1.0 | `bubble_02`, mono |
| catch.mp3 | https://opengameart.org/content/40-cc0-water-splash-slime-sfx | rubberduck | CC0 1.0 | `splash_07` puis `splash_10` |
| cast.mp3 | https://opengameart.org/content/swishes-sound-pack | artisticdude | CC0 1.0 | `swish-7` ralenti, graves coupés |
| duck_1.mp3, duck_2.mp3 | https://commons.wikimedia.org/wiki/File:Ducks_snatching.ogg | Bert76 | CC0 1.0 | extraits (cancanements), graves coupés |
| bird_1.mp3, bird_2.mp3 | https://opengameart.org/content/bird-chirping-sounds | syncopika | CC0 1.0 | deux extraits, graves coupés |
| bird_3.mp3 | https://opengameart.org/content/crow-caw | zeroisnotnull | CC0 1.0 | graves coupés, mono |
| animal_1.mp3 | https://opengameart.org/content/sheep-baa (d'après https://freesound.org/people/mikewest/sounds/414342/, CC0) | AntumDeluge, enregistrement de mikewest | CC0 1.0 | mono, volume |
| animal_2.mp3 | https://commons.wikimedia.org/wiki/File:Spring_Peeper_Frogs_(Pseudacris_crucifer)_singing_on_night_of_April_21_of_2019_in_North_Pittston_PA.ogg | JohnDziak | CC0 1.0 | extrait de 1,8 s, graves coupés, fondus |
| amb_lake.mp3 | https://commons.wikimedia.org/wiki/File:17650_thoschi_issyk-kul.ogg (d'après https://freesound.org/people/thoschi/sounds/17650/, CC0) | thoschi | CC0 1.0 | extrait 41–66 s, stéréo, graves coupés, limiteur |
| amb_forest.mp3 | https://opengameart.org/content/ambient-bird-sounds | isaiah658 | CC0 1.0 | extrait de 20,5 s, stéréo, graves coupés |
| amb_desert_wind.mp3 | https://opengameart.org/content/wind1 (`wind1.wav`, vent synthétisé par son auteur) | Luke.RUSTLTD | CC0 1.0 | extrait de 22 s |

Sans fichier, calculés par `audio.js` (propres au projet) : cygne (`swan`), moteur, roulement, vent de vitesse, glisse,
chocs sourds, grillons.
| textures/aerial_grass_rock.webp | Poly Haven, `aerial_grass_rock` 1k (couleur), converti en WebP par `outils/preparer-assets.mjs` : https://polyhaven.com/a/aerial_grass_rock | CC0 1.0 | Poly Haven |
| textures/rocky_trail.webp | Poly Haven, `rocky_trail` 1k (couleur), converti en WebP : https://polyhaven.com/a/rocky_trail | CC0 1.0 | Poly Haven |
| textures/rock_face.webp | Poly Haven, `rock_face` 1k (couleur), converti en WebP : https://polyhaven.com/a/rock_face | CC0 1.0 | Poly Haven |
| decor/rocks.glb | Poly Haven, `rock_moss_set_01` 1k, simplifié (4 600 triangles) et compressé (meshopt, WebP) par `outils/preparer-assets.mjs` : https://polyhaven.com/a/rock_moss_set_01 | CC0 1.0 | Poly Haven |
