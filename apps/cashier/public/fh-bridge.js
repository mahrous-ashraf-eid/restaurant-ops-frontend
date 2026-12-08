/* جسر المودات: دواير المظهر المشتركة ← data-theme بتاع الكاشير */
(function () {
  var d = document.documentElement, ls = window.localStorage;
  var ORDER = ['light', 'medium', 'dark'];
  function apply(m) {
    if (ORDER.indexOf(m) < 0) m = 'dark';
    d.setAttribute('data-theme', m);
    try { ls.setItem('fh-theme', m); } catch (e) {}
  }
  function mount() {
    if (document.getElementById('fh-switch')) return;
    var w = document.createElement('div');
    w.id = 'fh-switch';
    w.className = 'fh-circles fh-switch';
    w.innerHTML = '<button type="button" class="fh-circle mode" data-fh-mode aria-label="المظهر"></button>';
    var sb=document.querySelector('.sidebar')||document.querySelector('aside');
    if(sb){ sb.appendChild(w); } else { document.body.appendChild(w); try { placeWhenReady(w); } catch (e) {} }
    if (window.FHUI) FHUI.repaint();
  }
  function placeWhenReady(w) {
    var n = 0;
    var t = setInterval(function () {
      var sb = document.querySelector('.sidebar') || document.querySelector('aside');
      if (sb) { sb.appendChild(w); clearInterval(t); }
      else if (++n > 40) clearInterval(t);
    }, 250);
  }
  document.addEventListener('fh-mode', function (e) { apply(e.detail.mode); });
  function boot() {
    mount();
    var saved = ls.getItem('fh-mode') || ls.getItem('fh-theme') || 'dark';
    apply(saved);
    if (window.FHUI) FHUI.setMode(saved);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
