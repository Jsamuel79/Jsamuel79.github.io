# jsamuel79.github.io

A small open world in the browser, built for fun: a hill, a sun that rises and sets, stars at night,
fireflies, dust, and a car you can drive (keyboard or on-screen stick).

- **Stack:** [three.js](https://threejs.org) r187 (MIT), bundled with esbuild. No CDN, no external assets:
  the terrain, grass, trees, sky and car are all generated in code.
- **Controls:** `W A S D` / arrows to drive, `Space` drift, `R` reset, `T` time of day. On a phone: left stick, DRIFT button.
- **Performance:** one instanced draw per kind of object, GPU-animated grass and particles, adaptive resolution
  and quality, paused when the tab is hidden. `prefers-reduced-motion` freezes the sun and stills the grass and stars.
- **Source:** `src/`. Build: `npm install && npm run build` (writes `site/`). `site/` is committed and deployed as is
  by `.github/workflows/pages.yml`.

The previous Next.js site (March 2026) is kept on the local branch `backup/ancien-nextjs-mars-2026`.
The game at `/sanatorium/` is a separate repository and project page; it is not part of this repository.
