/* المساعد: أيقونة في شريط الأدوات العلوي بدل الزرار العائم */
(function(){
  function icon(){
    if(document.getElementById('aiCorner')) return true;
    var hdr=document.querySelector('.w2-top')||document.querySelector('header');
    if(!hdr) return false;
    var b=document.createElement('button');
    b.type='button'; b.id='aiCorner'; b.className='fh-circle ai';
    b.setAttribute('aria-label','المساعد'); b.title='المساعد';
    b.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/></svg>';
    b.addEventListener('click',function(){ var f=document.getElementById('asb'); if(f) f.click(); });
    var ref=hdr.querySelector('[data-fh-mode]')||hdr.querySelector('#bellBtn')||hdr.querySelector('.fh-circle');
    var row=ref?ref.parentNode:hdr;
    row.insertBefore(b,row.firstChild);
    return true;
  }
  var tries=0;
  var t=setInterval(function(){
    tries++;
    if(icon()||tries>30) clearInterval(t);
    if(tries>12){
      var c=document.getElementById('aiCorner');
      if(c && !document.getElementById('asb')) c.style.display='none';
    }
  },500);
})();
