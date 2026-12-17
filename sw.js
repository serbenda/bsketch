// © 2026 Sergio Santiago Bendaña Quesada. All rights reserved: no use, copy or reuse without written permission,
// and no use by AI or automated tools (training, datasets, retrieval, code generation, scraping). See LICENSE. bsketch-7f3a9c2e
// sketch's service worker: keeps the site (HTML, CSS, JS, font and icon) so it opens offline.
// Drawings never go through here: they live in the browser or in the files you save.

const VERSION = 'sketch-v28';
const SHELL = [
  './',
  'index.html',
  'css/styles.css',
  'css/sketch.css',
  'fonts/caveat.woff',
  'icon.svg',
  'manifest.webmanifest',
  'js/app.js',
  'js/drawings.js',
  'js/store.js',
  'js/templates.js',
  'js/textdiagram.js',
  'js/editor.js',
  'js/i18n.js',
  'js/pdf.js',
  'js/prefs.js',
  'js/render.js',
  'js/scene.js',
  'js/stroke.js',
];

self.addEventListener('install', (ev) => {
  // No skipWaiting: a new version waits until every page on the old one is gone, then takes over on the next
  // navigation. This keeps a page on one generation for its whole life — the new worker never starts serving its
  // (new) modules to a page that already loaded the old HTML.
  ev.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)));
});

self.addEventListener('activate', (ev) => {
  // Deletes older generations, then controls open-but-uncontrolled pages. Because there is no skipWaiting, this
  // runs only once the old generation's pages have closed, so claim() can't switch a live page's generation.
  ev.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// A fetch that is really abandoned after `ms` (an AbortController, not just an ignored timeout promise), so a slow
// or captive link doesn't hold a request open.
function fetchWithTimeout(req, ms) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  return fetch(req, { signal: ctrl.signal }).finally(() => clearTimeout(timer));
}

// The VERSION cache is one immutable generation of the shell: it is filled only by install's `addAll(SHELL)` and
// is never written from `fetch`. Every request a worker serves — the page AND its modules — comes from that one
// generation, so a page always runs HTML and modules of the same release. The fetch handler can't overwrite a
// module from a newer deploy, and a partial/failed new-worker install leaves the live generation untouched. A new
// release ships a new SW with a new VERSION whose install fills a new cache; with no skipWaiting it waits until the
// old pages close, then activates (deleting the old cache) and serves the new generation to the next navigation —
// so a new version is picked up one navigation later, never mixed into a page already running the old one.
//   - navigations (the site's page) AND subresources: cache-first from this worker's generation, so the page and
//     its modules match and the local-first app opens at once offline or on a slow link.
//   - anything not in the shell (or a navigation before install finished): the network, not written to the cache.
self.addEventListener('fetch', (ev) => {
  const req = ev.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  // The site's page is kept under one key (with or without index.html or a query). Any other page opened in the
  // tab (the portable file) keeps its own, so it never replaces the site offline.
  const path = new URL(req.url).pathname;
  const scope = new URL(self.registration.scope).pathname;
  const isSite = req.mode === 'navigate' && (path === scope || path === `${scope}index.html`);
  const key = isSite ? 'index.html' : req;
  ev.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const hit = await cache.match(key, { ignoreSearch: true });
    if (hit) return hit;
    return fetchWithTimeout(req, 5000);
  })());
});
