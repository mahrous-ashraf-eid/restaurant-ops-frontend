// theme before first paint: remembered choice, else system preference
try {
  var th = localStorage.getItem('fh-theme') || (window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
  document.documentElement.dataset.theme = th;
} catch (e) {}
