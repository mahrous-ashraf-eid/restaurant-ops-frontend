/* المساعد: زرار عايم بس. الكورنر فيه أربعة عناصر: الفرع، الإشعارات، المظهر، اللغة. */
(function () {
  var t = setInterval(function () {
    var c = document.getElementById('aiCorner');
    if (c && c.parentNode) c.parentNode.removeChild(c);
    if (document.getElementById('asst-fab')) clearInterval(t);
  }, 500);
  setTimeout(function () { clearInterval(t); }, 20000);
})();
