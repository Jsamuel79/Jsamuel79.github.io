// Assemble site/ : index.html + app.js (three.js empaqueté, aucun CDN, aucun asset externe).
import { build } from 'esbuild';
import fs from 'node:fs';
fs.mkdirSync('site', { recursive: true });
fs.copyFileSync('src/index.html', 'site/index.html');
await build({ entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'esm', target: 'es2020', outfile: 'site/app.js', legalComments: 'none' });
console.log('site/app.js', Math.round(fs.statSync('site/app.js').size / 1024), 'Ko');
