// © 2026 Sergio Santiago Bendaña Quesada. All rights reserved: no use, copy or reuse without written permission,
// and no use by AI or automated tools (training, datasets, retrieval, code generation, scraping). See LICENSE. bsketch-7f3a9c2e
// sketch's service worker: keeps the site (HTML, CSS, JS, font and icon) so it opens offline.
// Drawings never go through here: they live in the browser or in the files you save.

const VERSION = 'sketch-v27';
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
  'js/history.js',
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

// Network first (to always get the latest version); if there is none, what was kept.
self.addEventListener('fetch', (ev) => {
  const req = ev.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  ev.respondWith((async () => {
    const cache = await caches.open(VERSION);
    // The site's page is kept under one key (with or without index.html or a query). Any other page opened
    // in the tab (the portable file) keeps its own, so it never replaces the site offline.
    const path = new URL(req.url).pathname;
    const scope = new URL(self.registration.scope).pathname;
    const isSite = req.mode === 'navigate' && (path === scope || path === `${scope}index.html`);
    const key = isSite ? 'index.html' : req;
    try {
      const res = await Promise.race([
        fetch(req),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 5000)),
      ]);
      // The worker is kept alive until the copy is written (it could be stopped as soon as the page has its answer).
      if (res.ok && res.type === 'basic') ev.waitUntil(cache.put(key, res.clone()).catch(() => {}));
      return res;
    } catch (e) {
      const hit = await cache.match(key, { ignoreSearch: true });
      if (hit) return hit;
      throw e;
    }
  })());
});
