/* شريط سفلي: 5 عناصر أساسية + «المزيد» يفتح شيت بباقي الأقسام (بدون سحب أفقي) */
(function(){
  function tabs(){ return Array.prototype.slice.call(document.querySelectorAll('.tabs.hx-nav .tab')).filter(function(b){ return !b.classList.contains('more-tab'); }); }
  function visible(){ return tabs().filter(function(b){ return !b.hasAttribute('hidden') && b.style.display!=='none'; }); }
  function mark(){
    var v=visible();
    tabs().forEach(function(b){ b.classList.remove('inbar'); });
    v.slice(0,5).forEach(function(b){ b.classList.add('inbar'); });
  }
  function build(){
    var nav=document.querySelector('.tabs.hx-nav'); if(!nav) return;
    if(!nav.querySelector('.more-tab')){
      var b=document.createElement('button');
      b.type='button'; b.className='tab hx-item more-tab';
      b.innerHTML='<svg class="ic" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/></svg><span>المزيد</span>';
      b.addEventListener('click', openSheet);
      nav.appendChild(b);
    }
    var mt=nav.querySelector('.more-tab');
    if(mt&&mt.getAttribute('data-ic')!=='grid'){ mt.setAttribute('data-ic','grid'); mt.innerHTML='<svg class="ic" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/></svg><span>المزيد</span>'; }
    mark();
  }
  function openSheet(){
    var old=document.getElementById('moreSheet');
    if(old){ old.remove(); return; }
    var ov=document.createElement('div'); ov.id='moreSheet'; ov.className='more-sheet';
    var grid=document.createElement('div'); grid.className='more-grid';
    visible().slice(5).forEach(function(b){
      var c=document.createElement('button'); c.type='button'; c.className='more-item';
      c.innerHTML=b.innerHTML;
      Array.prototype.forEach.call(c.querySelectorAll('.lbl-s,.lbl-f'),function(x){ if(x.classList.contains('lbl-s')) x.remove(); });
      c.addEventListener('click', function(){ b.click(); ov.remove(); });
      grid.appendChild(c);
    });
    ov.appendChild(grid);
    ov.addEventListener('click', function(e){ if(e.target===ov) ov.remove(); });
    document.body.appendChild(ov);
  }
  setInterval(function(){ build(); }, 1200);
})();
