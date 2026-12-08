/* المساعد: أيقونة في شريط الأدوات بدل الزرار العائم (CSP بيمنع onclick داخل HTML) */
(function(){
  function wire(){
    var c=document.getElementById('aiCorner'); if(!c) return;
    var f=document.getElementById('fha-b');
    if(!f){ c.style.display='none'; return; }
    c.addEventListener('click', function(){ f.click(); });
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded', function(){ setTimeout(wire,1500); });
  else setTimeout(wire,1500);
})();
