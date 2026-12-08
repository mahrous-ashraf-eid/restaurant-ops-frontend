/* v3.91 — حارس الجلسة في الواجهة.
   أي صفحة بترجع من الـbfcache (زرار رجوع بعد الخروج) أو تاب بيرجع للظهور بعد خفاء
   لازم تتأكد من الجلسة على السيرفر الأول. 401 = مفيش جلسة → الشاشة تتحول للدخول
   والمحتوى القديم ما يفضلش معروض على الشباك. */
(function () {
  var done = false;
  function hide() { try { document.documentElement.style.visibility = 'hidden'; } catch (e) {} }
  function show() { try { document.documentElement.style.visibility = ''; } catch (e) {} }
  function toLogin() {
    if (/[?&]fh=loggedout/.test(location.search)) return; // منع أي لفة
    location.replace('/?fh=loggedout');
  }
  function check() {
    if (!window.fetch) return toLogin();
    return fetch('/api/session', { cache: 'no-store', credentials: 'same-origin' })
      .then(function (r) { if (r && r.ok) { show(); return true; } toLogin(); return false; })
      .catch(function () { toLogin(); return false; });
  }
  addEventListener('pageshow', function (e) { if (!e.persisted) return; hide(); check(); });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && done) check();
  });
  done = true;
})();
