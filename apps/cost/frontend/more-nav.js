/* شريط سفلي: ٥ عناصر أساسية + «المزيد» (بدون سحب أفقي) */
(function(){
  function tabs(){ return Array.prototype.slice.call(document.querySelectorAll('#nav button.hx-item')).filter(function(b){ return !b.classList.contains('more-tab'); }); }
  function mark(){ tabs().forEach(function(b,i){ b.classList.toggle('inbar', i<5); }); }
  function build(){
    var nav=document.getElementById('nav'); if(!nav) return;
    if(!nav.querySelector('.more-tab')){
      var b=document.createElement('button');
      b.type='button'; b.className='hx-item more-tab';
      b.innerHTML='<svg class="ic" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/></svg><span>المزيد</span>';
      b.addEventListener('click', openSheet);
      nav.appendChild(b);
    }
    var mt=nav.querySelector('.more-tab');
    if(mt&&mt.getAttribute('data-ic')!=='grid'){ mt.setAttribute('data-ic','grid'); mt.innerHTML='<svg class="ic" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/></svg><span>المزيد</span>'; }
    mark();
  }
  function openSheet(){
    var old=document.getElementById('moreSheet'); if(old){ old.remove(); return; }
    var ov=document.createElement('div'); ov.id='moreSheet'; ov.className='more-sheet';
    var grid=document.createElement('div'); grid.className='more-grid';
    tabs().slice(5).forEach(function(b){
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
  setInterval(build, 1200);
})();
