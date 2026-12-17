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
  ev.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (ev) => {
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
// is never written from `fetch`. That keeps a release's page and its modules consistent — the fetch handler can't
// overwrite one module from a newer deploy while the rest stay old, and a partial/failed new-worker install leaves
// the live generation untouched. A new release ships a new SW with a new VERSION whose install fills a new cache,
// then activate switches over and deletes the old one.
//   - navigations (the site's page): network-first, so a live deploy is picked up; offline, the cached page of the
//     installed generation is served (matching that generation's cached modules). Not written here.
//   - everything else (modules, CSS, font, icon): cache-first from the generation, so the local-first app opens at
//     once without waiting on the network. A request that is not part of the shell goes to the network and is not
//     added to the versioned cache.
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
    if (isSite) {
      try {
        return await fetchWithTimeout(req, 5000);
      } catch (e) {
        const hit = await cache.match(key, { ignoreSearch: true });
        if (hit) return hit;
        throw e;
      }
    }
    const hit = await cache.match(key, { ignoreSearch: true });
    if (hit) return hit;
    return fetchWithTimeout(req, 5000);
  })());
});
