// يربط دواير المظهر واللغة المشتركة بتطبيق الحسابات
(function () {
  function theme() {
    var m = (window.FHUI && window.FHUI.mode()) || 'light';
    if (typeof window.__fhApplyTheme === 'function') window.__fhApplyTheme(m);
    else document.documentElement.dataset.theme = m;
    try { localStorage.setItem('fh_theme', m); } catch (_) {}
    if (window.FHUI) window.FHUI.repaint();
  }
  function lang(e) {
    var l = (e && e.detail) || (window.FHUI && window.FHUI.lang()) || 'ar';
    var cur = String(document.documentElement.lang || 'ar').toLowerCase().startsWith('en') ? 'en' : 'ar';
    if (l !== cur) { try { localStorage.setItem('fh_lang', l); } catch (_) {} location.reload(); }
  }
  document.addEventListener('fh-mode', theme);
  document.addEventListener('fh-lang', lang);
  theme();
})();
