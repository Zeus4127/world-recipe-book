/* World Recipe Book service worker.
   Only ever touches caches whose name starts with PREFIX, so other apps on the same site are safe.
   VERSION and FILES are filled in by tools/build.py. */
'use strict';
const PREFIX = 'world-recipe-book::';
const VERSION = '303eebfac227';
const FILES = [
  "./",
  "styles.css",
  "recipes-data.js",
  "recipe-core.js",
  "app.js",
  "manifest.webmanifest",
  "icons/apple-touch-icon.png",
  "icons/icon-192.png",
  "icons/icon-32.png",
  "icons/icon-512.png",
  "icons/icon-maskable-512.png",
  "icons/icon-maskable.svg",
  "icons/icon.svg",
  "art/au-classic-pavlova-passionfruit-curd.svg",
  "art/au-crispy-skin-barramundi.svg",
  "art/au-slow-braised-lamb-shanks.svg",
  "art/fr-beef-bourguignon.svg",
  "art/fr-creme-brulee.svg",
  "art/fr-pan-seared-chicken-duck-au-poivre.svg",
  "art/gr-authentic-moussaka.svg",
  "art/gr-crispy-spanakopita.svg",
  "art/gr-slow-roasted-lemon-oregano-lamb-shoulder.svg",
  "art/in-garlic-butter-naan.svg",
  "art/in-silky-butter-chicken.svg",
  "art/in-tadka-red-lentil-dal.svg",
  "art/it-authentic-tiramisu.svg",
  "art/it-four-hour-bolognese-ragu.svg",
  "art/it-true-cacio-e-pepe.svg",
  "art/jp-fluffy-souffle-pancakes.svg",
  "art/jp-golden-chicken-katsu-curry.svg",
  "art/jp-tonkotsu-style-homemade-ramen.svg",
  "art/kr-beef-bulgogi-bowl.svg",
  "art/kr-double-fried-soy-garlic-chicken.svg",
  "art/kr-kimchi-jjigae-comfort-stew.svg",
  "art/lb-charred-chicken-shawarma-toum.svg",
  "art/lb-creamy-restaurant-hummus.svg",
  "art/lb-spiced-lamb-kofta.svg",
  "art/mx-crispy-carnitas-tacos.svg",
  "art/mx-smoky-chicken-tinga.svg",
  "art/mx-warm-churros-dark-chocolate.svg",
  "art/th-charred-wok-pad-see-ew.svg",
  "art/th-fragrant-green-chicken-curry.svg",
  "art/th-mango-sticky-rice.svg"
];
const CACHE = PREFIX + VERSION;

self.addEventListener('install', (event) => {
  // cache: 'reload' skips the browser's own cache, so an update is never half old, half new.
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((n) => n.startsWith(PREFIX) && n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'use-new-version') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || !req.url.startsWith(self.registration.scope)) return;
  event.respondWith(
    caches.open(CACHE).then((c) => {
      const path = req.url.slice(self.registration.scope.length).split(/[?#]/)[0];
      const isShell = req.mode === 'navigate' && (path === '' || path === 'index.html');
      return c.match(isShell ? './' : req, { ignoreSearch: true }).then((hit) => hit || fetch(req));
    })
  );
});
