/* v3.30: شريط سفلي 5 + «المزيد» — باقي الأقسام في شيت، بدون سحب أفقي */
(function(){
  var GRID='<svg class="ic" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/></svg>';
  var SHORT={'صرف لفرع':'صرف','تحويل بين الفروع':'تحويل','موردين وأوامر شراء':'موردين','إعادة الطلب':'طلب','إقفال اليوم':'إقفال','نسخة احتياطية':'نسخة','إعدادات التشغيل':'إعدادات','هندسة المنيو':'المنيو','أسباب الهالك':'الهالك','الموظفين والمرتبات':'موظفين','الموردين وأسعارهم':'موردين'};
  function short(){ Array.prototype.forEach.call(document.querySelectorAll('.w2-side .w2-grp .w2-item'),function(b){
      if(b.offsetParent===null) return; var sp=b.querySelector('span'); if(!sp) return;
      if(!b.getAttribute('data-full')) b.setAttribute('data-full',sp.textContent.trim());
      var f=b.getAttribute('data-full'), sh=SHORT[f]; if(sh&&sp.textContent.trim()!==sh) sp.textContent=sh;
    }); }
  function all(){
    try{
      var out=[];
      NAV2.forEach(function(g){g.items.forEach(function(t){if(can(t[3])&&!featOff(t[0]))out.push(t)})});
      ADMIN.forEach(function(t){if(can(t[3])&&!featOff(t[0]))out.push(t)});
      return out;
    }catch(e){return []}
  }
  function barLabels(){
    var seen=[];
    Array.prototype.forEach.call(document.querySelectorAll('.w2-side .w2-grp .w2-item'),function(b){
      if(b.offsetParent===null) return;
      seen.push((b.getAttribute('data-full')||((b.querySelector('span')||{}).textContent||'')).trim());
    });
    return seen;
  }
  function rest(){ var v=barLabels(); return all().filter(function(t){ return v.indexOf(t[1])<0; }); }
  function build(){
    var side=document.querySelector('.w2-side'); if(!side) return;
    if(!side.querySelector('.more-tab')){
      var b=document.createElement('button');
      b.type='button'; b.className='w2-item more-tab';
      b.innerHTML=GRID+'<span>المزيد</span>';
      b.addEventListener('click',openSheet);
      side.appendChild(b);
    }
    short();
  }
  function openSheet(){
    var old=document.getElementById('moreSheet'); if(old){old.remove();return}
    var ov=document.createElement('div'); ov.id='moreSheet'; ov.className='more-sheet';
    var g=document.createElement('div'); g.className='more-grid';
    rest().forEach(function(t){
      var c=document.createElement('button'); c.type='button'; c.className='more-item';
      try{ var el=icon(t[2]); if(el&&el.nodeType===1) c.appendChild(el); }catch(e){}
      var sp=document.createElement('span'); sp.textContent=t[1]; c.appendChild(sp);
      c.addEventListener('click',function(){ ov.remove(); try{ TAB=t[0]; render(); }catch(e){} });
      g.appendChild(c);
    });
    ov.appendChild(g);
    ov.addEventListener('click',function(e){ if(e.target===ov) ov.remove() });
    document.body.appendChild(ov);
  }
  setInterval(build,1200);
})();
