// Assemble le site : index.html + app.js (three.js empaqueté, aucun CDN) + assets/ (voiture GLB, textures éventuelles).
// Usage : node build.mjs            -> site/      (version montrée au propriétaire : ne reconstruire qu'une fois vérifié)
//         node build.mjs site-dev   -> site-dev/  (développement, servi sur le port 8793)
import { build } from 'esbuild';
import fs from 'node:fs';
const out = process.argv[2] || 'site';
fs.mkdirSync(out, { recursive: true });
fs.copyFileSync('src/index.html', `${out}/index.html`);
// src/assets/ (voiture, textures, modèles, sons) est copié tel quel ; les notes .md restent dans les sources.
if (fs.existsSync('src/assets')) fs.cpSync('src/assets', `${out}/assets`, { recursive: true, filter: (f) => !f.endsWith('.md') });
// src/audio.js est écrit par ailleurs ; s'il manque, un module muet le remplace pour que le reste se construise.
const stubAudio = {
  name: 'audio-muet',
  setup(b) {
    if (fs.existsSync('src/audio.js')) return;
    b.onResolve({ filter: /\/audio\.js$/ }, () => ({ path: 'audio-muet', namespace: 'muet' }));
    b.onLoad({ filter: /.*/, namespace: 'muet' }, () => ({ contents: 'export function setupAudio(){return{update(){},suspend(){},resume(){}};}' }));
  },
};
await build({ entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'esm', target: 'es2020', outfile: `${out}/app.js`, legalComments: 'none', plugins: [stubAudio] });
const size = (d) => fs.readdirSync(d, { withFileTypes: true }).reduce((s, e) => s + (e.isDirectory() ? size(`${d}/${e.name}`) : fs.statSync(`${d}/${e.name}`).size), 0);
console.log(`${out}/app.js`, Math.round(fs.statSync(`${out}/app.js`).size / 1024), 'Ko ; total', Math.round(size(out) / 1024), 'Ko');
