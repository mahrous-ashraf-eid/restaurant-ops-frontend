const C='fh-cost-v3.95-tokens-all',F=['/','/more-nav.js','/logo.png','/brand/logo-dark.png','/brand/logo-white.png','/icon-192.png','/favicon.ico'];
self.addEventListener('install',e=>e.waitUntil(caches.open(C).then(c=>c.addAll(F))));
self.addEventListener('fetch',e=>{if(e.request.url.includes('/api/'))return;e.respondWith(fetch(e.request).catch(()=>caches.match(e.request)))});
