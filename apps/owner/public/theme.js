// pre-paint theme: the shared component's choice (cookie fh_mode, else localStorage), else light (CSP blocks inline scripts)
try {
  var __c = document.cookie.match(/(?:^|; )fh_mode=([^;]*)/);
  var __m = __c ? decodeURIComponent(__c[1]) : localStorage.getItem('fh-mode');
  document.documentElement.dataset.theme = (['light','medium','dark'].indexOf(__m) >= 0 ? __m : 'light');
} catch (e) { document.documentElement.dataset.theme = 'light'; }
try {
  const l = localStorage.getItem('fh_lang');
  if (l) { document.documentElement.lang = l; document.documentElement.dir = l === 'ar' ? 'rtl' : 'ltr'; }
} catch (e) {}
