// يربط دايرة المظهر المشتركة (فاتح/وسط/غامق) بثيم التطبيق
(function () {
  function sync() {
    var m = (window.FHUI && window.FHUI.mode()) || 'light';
    if (typeof window.applyTheme === 'function') window.applyTheme(m);
    if (window.FHUI) window.FHUI.repaint();
  }
  document.addEventListener('fh-mode', sync);
  sync();
})();
