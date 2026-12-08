// يربط دايرة المظهر المشتركة (فاتح/وسط/غامق) بثيم التطبيق، ويرسم الدايرة مرة واحدة بعد بناء الواجهة
(function () {
  function sync() {
    var m = (window.FHUI && window.FHUI.mode()) || 'light';
    var t = (m === 'medium' || m === 'dark') ? m : 'light';
    if (document.documentElement.dataset.theme !== t) {
      document.documentElement.dataset.theme = t;
      try { localStorage.setItem('theme', t); } catch (e) {}
    }
  }
  function ensure() {
    var b = document.querySelector('[data-fh-mode]');
    if (b && !b.firstChild && window.FHUI) window.FHUI.repaint();
  }
  document.addEventListener('fh-mode', function () { sync(); ensure(); });
  var mo = new MutationObserver(function () { ensure(); });
  var app = document.getElementById('app');
  if (app) mo.observe(app, { childList: true, subtree: true });
  sync(); ensure();
})();
