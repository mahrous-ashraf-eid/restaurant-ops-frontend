/* دخول موحّد من صفحة الدخول: لو جاي من الهب بجلسة سليمة بنكمّل على طول، وإلا الصفحة زي ما هي */
(function(){try{
  if(sessionStorage.getItem('fh_sso_login_tried')==='1')return;
  sessionStorage.setItem('fh_sso_login_tried','1');
  fetch('/api/sso',{method:'POST',headers:{'content-type':'application/json'},body:'{}',credentials:'same-origin'})
    .then(function(r){if(r.ok)location.href='/'}).catch(function(){});
}catch(e){}})();
