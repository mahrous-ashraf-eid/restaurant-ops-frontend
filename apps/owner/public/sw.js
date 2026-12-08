// نور البحر - service worker (PWA): cache-first للملفات الثابتة، network-first للـ API
const CACHE = 'fh-owner-v3.95-tokens-all';
const SHELL = ['/', '/index.html', '/login.html', '/styles.css', '/fonts/cairo-var.woff2', '/app.js', '/calc.js', '/icons.js', '/theme.js', '/login.js', '/lang.js', '/analytics-charts.js', '/records.js', '/logo.png', '/icon-192.png', '/icon-512.png', '/favicon.ico', '/manifest.json'];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/')) {
    // البيانات: الشبكة أولاً، ولو مفيش نت نرجع آخر نسخة محفوظة
    e.respondWith(fetch(e.request).then((r) => {
      if (r.ok) { const cl = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, cl)); }
      return r;
    }).catch(() => caches.match(e.request).then((r) => {
      // offline: hand back the last saved copy, marked so the page can show an "offline" label
      if (!r) return r; const h = new Headers(r.headers); h.set('x-fh-offline', '1'); return r.blob().then((b) => new Response(b, { status: r.status, headers: h }));
    })));
    return;
  }
  // الملفات الثابتة: الشبكة أولاً (عشان النسخة الجديدة تتحمل تلقائي)، والكاش لو مفيش نت
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then((r) => {
    if (r.ok) { const cl = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, cl)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
