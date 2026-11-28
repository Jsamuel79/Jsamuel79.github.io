// Service worker, généré par faire-apercu.py à partir de sw-modele.js (ne pas modifier apercu/sw.js).
// La page vient d'abord du réseau (cache seulement hors ligne) ; les fichiers vivent dans un dossier par version.
const VERSION = "dc6f65e8422a";
const FILES = [
 "./v-dc6f65e8422a/assets/fonts/atkinson-400.woff2",
 "./v-dc6f65e8422a/assets/fonts/atkinson-700.woff2",
 "./v-dc6f65e8422a/assets/fonts/atkinson-hyperlegible-OFL.txt",
 "./v-dc6f65e8422a/assets/fonts/fragment-mono-400.woff2",
 "./v-dc6f65e8422a/assets/fonts/fragment-mono-OFL.txt",
 "./v-dc6f65e8422a/assets/models/rock.glb",
 "./v-dc6f65e8422a/assets/textures/earth-day.webp",
 "./v-dc6f65e8422a/assets/textures/earth-night.webp",
 "./v-dc6f65e8422a/assets/textures/earth-clouds.webp",
 "./v-dc6f65e8422a/assets/textures/moon-2k.webp",
 "./v-dc6f65e8422a/lib/LICENSE-three.txt",
 "./v-dc6f65e8422a/lib/three.module.js",
 "./v-dc6f65e8422a/lib/three.core.js",
 "./v-dc6f65e8422a/lib/addons/loaders/GLTFLoader.js",
 "./v-dc6f65e8422a/lib/addons/environments/RoomEnvironment.js",
 "./v-dc6f65e8422a/lib/addons/geometries/RoundedBoxGeometry.js",
 "./v-dc6f65e8422a/lib/addons/utils/SkeletonUtils.js",
 "./v-dc6f65e8422a/lib/addons/utils/BufferGeometryUtils.js",
 "./v-dc6f65e8422a/lib/addons/libs/meshopt_decoder.module.js",
 "./v-dc6f65e8422a/common.js",
 "./v-dc6f65e8422a/lander.js",
 "./v-dc6f65e8422a/oak.js",
 "./v-dc6f65e8422a/quality.js",
 "./v-dc6f65e8422a/rack.js",
 "./v-dc6f65e8422a/scene.js",
 "./v-dc6f65e8422a/terminal.js",
 "./v-dc6f65e8422a/tux.js"
];
// préfixe propre à ce sous-dossier : d'autres pages partagent la même origine, leurs caches restent intacts
const PREFIX = `portfolio ${new URL(self.registration.scope).pathname} `;
const CACHE = PREFIX + VERSION;
const url = (path) => new URL(path, self.registration.scope).href;

self.addEventListener("install", (event) => event.waitUntil((async () => {
  const page = await fetch(url("./index.html"), { cache: "reload" });
  if (!page.ok || !(await page.clone().text()).includes(`v-${VERSION}/`)) throw new Error("page d'une autre version");
  const cache = await caches.open(CACHE);
  await cache.put(url("./index.html"), page);
  await cache.addAll(FILES.map(url)); // noms propres à la version : le cache HTTP ne peut pas rendre un vieux fichier
  await self.skipWaiting();
})()));

self.addEventListener("activate", (event) => event.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith(PREFIX) && name !== CACHE) await caches.delete(name);
  await self.clients.claim();
})()));

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || !request.url.startsWith(self.registration.scope)) return;
  if (request.mode === "navigate") event.respondWith(page(request));
  else if (request.url.startsWith(url(`./v-${VERSION}/`))) event.respondWith(asset(request));
});

async function page(request) {
  try {
    return await fetch(request, { cache: "no-cache" }); // toujours revalidée auprès du serveur
  } catch (error) {
    const cache = await caches.open(CACHE);
    const hit = (await cache.match(request, { ignoreSearch: true, ignoreVary: true })) || (await cache.match(url("./index.html")));
    if (hit) return hit;
    throw error;
  }
}

async function asset(request) {
  const cache = await caches.open(CACHE);
  return (await cache.match(request, { ignoreVary: true })) || fetch(request);
}
