// دفتر نور البحر — service worker: keeps the app shell so it opens offline.
// API responses are never cached: accounting numbers must always be fresh.
const CACHE = 'fh-accounts-v3.95-tokens-all'; // v2.66: كاش جديد عشان خط Cairo المحلي
const SHELL = ['/', '/index.html', '/styles.css', '/fonts/cairo-var.woff2', '/lang.js', '/app.js', '/ai-corner.js', '/more-nav.js', '/books.js', '/assistant.js', '/assistant-init.js', '/manifest.webmanifest', '/logo.png', '/logo-dark.png', '/icon-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.pathname.startsWith('/api/')) return;
  e.respondWith(
    caches.match(e.request).then((hit) => {
      if (hit) return hit;
      return fetch(e.request).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
        return res;
      }).catch(() => caches.match('/index.html'));
    })
  );
});
