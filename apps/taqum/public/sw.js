'use strict';
/* Taqum service worker: offline app shell (static assets only — API calls always
   go to the network; offline punches queue in the existing localStorage outbox). */
const VERSION = 'fh-taqum-v3.95-tokens-all';
const SHELL = [
  '/', '/index.html', '/styles.css', '/fonts/cairo-var.woff2', '/manifest.webmanifest',
  '/js/icons.js', '/js/app.js', '/js/screens-people.js', '/js/screens-time.js', '/js/settings-schema.js', '/js/settings-ui.js', '/js/screens-money.js', '/js/screens-tips.js', '/js/screens-req.js',
  '/js/screens-analytics.js', '/js/screens-swaps.js', '/js/screens-roster.js', '/js/screens-my.js',
  '/vendor/simplewebauthn.js', '/vendor/qrcode.min.js',
  '/icons/icon-192.png', '/icons/logo-night.png', '/icons/icon-512.png', '/icons/favicon.ico', '/icons/icon-32.png',
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/iclock')) return; // always live
  // shell: cache-first, then network, update cache in background
  e.respondWith(
    caches.match(e.request).then((hit) => {
      const fetched = fetch(e.request).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); }
        return res;
      }).catch(() => hit);
      return hit || fetched;
    })
  );
});
