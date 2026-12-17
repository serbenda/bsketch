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

// A good response worth keeping in the versioned cache (basic = same-origin; opaque/cross-origin are not kept).
const keepable = (res) => !!res && res.ok && res.type === 'basic';

// For a local-first offline app the cached shell must open at once, not wait on the network. So:
//   - navigations (the site's page) are network-first, to pick up a new deploy, with the cached page as fallback;
//   - everything else (the versioned shell: modules, CSS, font, icon) is cache-first and revalidated in the
//     background (stale-while-revalidate), so a slow or captive link never delays the modules the page needs.
// Cache writes run under waitUntil so the worker is not stopped mid-write.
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
        const res = await fetchWithTimeout(req, 5000);
        if (keepable(res)) ev.waitUntil(cache.put(key, res.clone()).catch(() => {}));
        return res;
      } catch (e) {
        const hit = await cache.match(key, { ignoreSearch: true });
        if (hit) return hit;
        throw e;
      }
    }
    const hit = await cache.match(key, { ignoreSearch: true });
    if (hit) {
      // Revalidate for next time, but don't make this request wait on it.
      ev.waitUntil(fetchWithTimeout(req, 5000).then((res) => (keepable(res) ? cache.put(key, res.clone()) : null)).catch(() => {}));
      return hit;
    }
    const res = await fetchWithTimeout(req, 5000);
    if (keepable(res)) ev.waitUntil(cache.put(key, res.clone()).catch(() => {}));
    return res;
  })());
});
