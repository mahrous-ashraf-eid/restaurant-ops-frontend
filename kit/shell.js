/* الثيم واللغة والقائمة والنوافذ. بدون مكتبات. */
(function(){
  var d=document.documentElement,ls=window.localStorage;
  function setTheme(t){d.setAttribute('data-theme',t);ls.setItem('fh-theme',t);
    document.querySelectorAll('[data-theme-btn]').forEach(function(b){b.setAttribute('aria-pressed',b.dataset.themeBtn===t||(t==='gold'&&b.dataset.themeBtn==='dark'))});
    var l=document.querySelector('.side .logo');if(l)l.src=(t==='dark'||t==='gold')?'/kit/logo-gold.png':'/kit/logo.png';}
  function setLang(l){d.lang=l;d.dir=l==='ar'?'rtl':'ltr';ls.setItem('fh-lang',l);
    document.querySelectorAll('[data-lang-btn]').forEach(function(b){b.setAttribute('aria-pressed',b.dataset.langBtn===l)});
    document.dispatchEvent(new CustomEvent('fh-lang',{detail:l}));}
  setTheme(ls.getItem('fh-theme')||'light');setLang(ls.getItem('fh-lang')||'ar');
  document.addEventListener('click',function(e){
    var t=e.target.closest('[data-theme-btn]');if(t)setTheme(t.dataset.themeBtn);
    var g=e.target.closest('[data-lang-btn]');if(g)setLang(g.dataset.langBtn);
    var k=e.target.closest('.kebab>button');
    document.querySelectorAll('.kebab.open').forEach(function(x){if(!k||x!==k.parentNode)x.classList.remove('open')});
    if(k)k.parentNode.classList.toggle('open');
    var o=e.target.closest('[data-open]');if(o)document.getElementById(o.dataset.open).classList.add('open');
    var c=e.target.closest('[data-close]');if(c)c.closest('.modal-bg').classList.remove('open');
    if(e.target.classList.contains('modal-bg'))e.target.classList.remove('open');
  });
  document.addEventListener('keydown',function(e){if(e.key==='Escape')document.querySelectorAll('.open').forEach(function(x){x.classList.remove('open')})});
  /* تحديد صفوف الجدول وإظهار شريط الإجراءات الجماعية */
  document.addEventListener('change',function(e){
    if(!e.target.matches('table input[type=checkbox]'))return;
    var tb=e.target.closest('.table-wrap');
    if(e.target.dataset.all!==undefined)tb.querySelectorAll('tbody input[type=checkbox]').forEach(function(c){c.checked=e.target.checked});
    var n=tb.querySelectorAll('tbody input:checked').length;
    tb.querySelectorAll('tbody tr').forEach(function(r){var c=r.querySelector('input');r.setAttribute('aria-selected',c&&c.checked)});
    var b=tb.querySelector('.bulk');if(b){b.classList.toggle('show',n>0);b.querySelector('[data-count]').textContent=n;}
  });
})();
