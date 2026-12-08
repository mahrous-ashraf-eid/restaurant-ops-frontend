// يربط دواير المظهر واللغة المشتركة بتطبيق المالك
(function () {
  function theme(e) {
    var m = (e && e.detail && e.detail.mode) || (window.FHUI && window.FHUI.mode()) || 'light';
    document.documentElement.dataset.theme = m;
    try { localStorage.setItem('fh_theme', m); } catch (_) {}
  }
  function lang(e) {
    var l = (e && e.detail) || (window.FHUI && window.FHUI.lang()) || 'ar';
    var cur = String(document.documentElement.lang || 'ar').toLowerCase().indexOf('en') === 0 ? 'en' : 'ar';
    if (l !== cur) { try { localStorage.setItem('fh_lang', l); } catch (_) {} location.reload(); }
  }
  document.addEventListener('fh-mode', theme);
  document.addEventListener('fh-lang', lang);
  window.__fhSetThemeBtn = function () { if (window.FHUI) window.FHUI.repaint(); };
  try { var l0 = (window.FHUI && window.FHUI.lang()) || 'ar'; localStorage.setItem('fh_lang', l0); } catch (_) {}
  theme();
})();
