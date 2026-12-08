// Nour El Bahr cashier service worker: caches the app shell so the register opens with no network.
// API data is handled by the app's own cache/outbox (src/api.js), not here.
// v3.80: اسم الكاش بيتغيّر مع كل بناء — scripts/package.cjs بيحط البصمة هنا.
// قبل كده كان رقم مكتوب بالإيد ('fh-shell-60' من v3.66)، فالكاش عمره ما اتغيّر
// وأي جهاز فتح الكاشير من ساعتها فضل شغال على نفس ملفات JS القديمة — كل إصلاح واجهة
// كان بيوصل للنسخ النضيفة بس. (عيلة: كاتب بيقرا من نسخة قديمة)
const CACHE = 'fh-cashier-v3.95-tokens-all'; // __BUILD_STAMP__

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(['/', '/index.html'])).then(() => self.skipWaiting())
  );
});

// v3.80: الصفحة بتطلب من الـworker المستني إنه يبقى نشط بعد ما المستخدم يدوس «أعد التحميل»
self.addEventListener('message', (e) => { if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting(); });

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/t/') || e.request.method !== 'GET') return; // app handles API; customer table pages are never cached
  // v3.43: فتح صفحة (navigate) بيجيب من الشبكة الأول — الكاش-أول كان بيفتح نسخة قديمة، وكان بيمنع
  // شاشة دخول التطبيق إنها تظهر. الكاش بقى احتياطي وقت انقطاع الشبكة بس.
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).catch(() => caches.match(e.request).then((h) => h || caches.match('/'))));
    return;
  }
  // v3.80: الأصول (JS/CSS) شبكة أولاً — الكاش-أول الأعمى كان بيثبّت النسخة القديمة على الجهاز.
  // الباقي stale-while-revalidate: بيترجّع المخزّن فورًا وبيحدّثه في الخلفية.
  const isAsset = /\.(js|css|woff2?|json)$/.test(url.pathname);
  if (isAsset) {
    e.respondWith(fetch(e.request).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return res;
    }).catch(() => caches.match(e.request)));
    return;
  }
  e.respondWith(
    caches.match(e.request).then((hit) => {
      const fetched = fetch(e.request).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(e.request, copy));
        }
        return res;
      }).catch(() => hit);
      return hit || fetched;
    })
  );
});

// Web Push: a table call reaches the device even when the screen is locked or the app is in the background.
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: 'Nour El Bahr', body: e.data ? e.data.text() : '' }; }
  const title = String(d.title || 'Nour El Bahr').slice(0, 80);
  e.waitUntil(self.registration.showNotification(title, {
    body: String(d.body || '').slice(0, 160),
    tag: String(d.tag || 'table-call'),
    renotify: true,
    requireInteraction: true,
    vibrate: [300, 150, 300, 150, 300],
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    dir: 'auto',
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) { if ('focus' in c) return c.focus(); }
    return self.clients.openWindow('/');
  }));
});
