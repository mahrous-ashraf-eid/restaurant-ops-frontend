/* v2.51: دخول موحّد — لو جاي من الهب بندخل على طول */
(function(){try{
  if(document.cookie.indexOf('wh_s=')>=0)return;
  if(sessionStorage.getItem('fh_sso_tried')==='1')return;
  sessionStorage.setItem('fh_sso_tried','1');
  fetch('/api/sso',{method:'POST',headers:{'content-type':'application/json'},body:'{}',credentials:'same-origin'})
    .then(function(r){if(r.ok)location.reload()}).catch(function(){});
}catch(e){}})();
