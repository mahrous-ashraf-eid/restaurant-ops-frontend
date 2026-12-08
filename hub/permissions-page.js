// v2.59 — شاشة «الصلاحيات» (المهندس بس: منشئ المنظومة، فوق المالك). السيرفر بيفرض: 401 بدون جلسة، 403 لأي دور غير المهندس.
const IC = {
  user: '<path d="M12 12a4 4 0 100-8 4 4 0 000 8z"/><path d="M4 21a8 8 0 0116 0"/>',
  job: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a2 2 0 012-2h2a2 2 0 012 2v2"/>',
  apps: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.3"/>',
  branch: '<path d="M12 21s7-6.2 7-11.5A7 7 0 005 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>',
  phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2z"/>',
  note: '<path d="M5 3h10l4 4v14H5z"/><path d="M9 12h6M9 16h6"/>',
  on: '<circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  back: '<path d="M9 6l6 6-6 6"/>',
  shield: '<path d="M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  save: '<path d="M5 3h12l2 2v16H5z"/><path d="M8 3v6h8V3M8 21v-7h8v7"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  pause: '<circle cx="12" cy="12" r="9"/><path d="M10 9v6M14 9v6"/>',
};
const page = () => `<!doctype html><html lang="ar" dir="rtl" data-mode="dark"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>نور البحر · الصلاحيات</title>
<link rel="stylesheet" href="/shared/fh-ui.css"><link rel="stylesheet" href="/kit/fh-tokens.css">
<style>
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font-family:'Cairo',-apple-system,"Segoe UI",Tahoma,Arial,sans-serif;font-size:var(--fh-fs-15);padding:22px}
svg.i{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;flex:none}
h1{font-size:var(--fh-fs-20);margin:0 0 4px;display:flex;align-items:center;gap:10px}
h1 svg.i{width:30px;height:30px;color:var(--g)}
.sub{color:var(--mu);font-size:var(--fh-fs-13);margin-bottom:18px}
.bar{display:flex;gap:10px;align-items:center;margin-bottom:14px;flex-wrap:wrap}
.btn{height:40px;padding:0 16px;border-radius:var(--fh-r-field);border:1px solid var(--ln);background:var(--card);color:var(--ink);font:700 14px 'Cairo',sans-serif;cursor:pointer;display:inline-flex;align-items:center;gap:8px;text-decoration:none}
.btn.p{background:var(--g);color:#fff;border-color:var(--g)}
.btn.g{color:var(--g);border-color:var(--g)}
.btn.d{color:var(--rd);border-color:var(--rd)}
.modes{margin-inline-start:auto;display:flex;gap:6px}
.modes .btn{height:36px;padding:0 12px}
table{width:100%;border-collapse:separate;border-spacing:0 6px}
th{text-align:right;font-size:var(--fh-fs-13);color:var(--mu);font-weight:700;padding:0 10px 6px}
td{background:var(--card);padding:12px 10px;vertical-align:middle}
tr td:first-child{border-start-start-radius:var(--fh-r-card);border-end-start-radius:var(--fh-r-card)}
tr td:last-child{border-start-end-radius:var(--fh-r-card);border-end-end-radius:var(--fh-r-card)}
.who{font-weight:800;display:flex;align-items:center;gap:8px}
.un{color:var(--mu);font-size:var(--fh-fs-13);direction:ltr;text-align:right}
.tag{display:inline-block;font-size:var(--fh-fs-13);padding:3px 9px;border-radius:var(--fh-r-card);background:var(--g2);color:var(--g);font-weight:700;margin:2px}
.tag.off{background:var(--rd2);color:var(--rd)}
.tag.mut{background:var(--ln);color:var(--mu)}
.mini{font-size:var(--fh-fs-13);color:var(--mu)}
.modal{position:fixed;inset:0;background:#0009;display:none;place-items:center;z-index:50;padding:16px}
.modal.on{display:grid}
.box{background:var(--card);border:1px solid var(--ln);border-radius:var(--fh-r-card);padding:20px;width:min(640px,100%);max-height:92vh;overflow:auto}
.box h3{margin:0 0 6px;font-size:var(--fh-fs-20);display:flex;align-items:center;gap:8px}
.g2{display:grid;grid-template-columns:1fr 1fr;gap:0 14px}
@media(max-width:560px){.g2{grid-template-columns:1fr}}
label.l{display:flex;align-items:center;gap:6px;font-size:var(--fh-fs-13);font-weight:700;color:var(--mu);margin:12px 0 5px}
input,select,textarea{width:100%;height:44px;border-radius:var(--fh-r-field);border:1.5px solid var(--ln);background:var(--bg);color:var(--ink);font:inherit;padding:0 12px}
textarea{height:64px;padding:8px 12px}
input:focus,select:focus,textarea:focus{outline:none;border-color:var(--g)}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:2px}
.chip{display:flex;align-items:center;gap:6px;border:1.5px solid var(--ln);border-radius:var(--fh-r-card);padding:7px 12px;font-size:var(--fh-fs-13);cursor:pointer;user-select:none}
.chip input{display:none}
.chip svg.i{width:16px;height:16px}
.chip.on{border-color:var(--g);background:var(--g2);color:var(--g);font-weight:700}
.err{color:var(--rd);font-size:var(--fh-fs-13);min-height:18px;margin-top:10px}
.row{display:flex;gap:10px;justify-content:flex-end;margin-top:14px}
.note{background:var(--g2);color:var(--g);border-radius:var(--fh-r-field);padding:10px 12px;font-size:var(--fh-fs-13);margin-top:10px;display:none}
.note.on{display:block}
.log{margin-top:22px;background:var(--card);border-radius:var(--fh-r-card);padding:14px}
.log h2{font-size:var(--fh-fs-15);margin:0 0 8px;display:flex;align-items:center;gap:8px}
.log div{font-size:var(--fh-fs-13);color:var(--mu);padding:3px 0}
</style><style>/* v3.93-tokens-all */body{font-size:var(--fh-fs-13)}h1,h2,h3,h4,h5,h6{font-size:var(--fh-fs-15)}small{font-size:var(--fh-fs-11)}button,input,select,textarea{font-family:inherit;font-size:var(--fh-fs-13)}:root{--fh-chip-fs:var(--fh-fs-13);--fh-id-app-fs:var(--fh-fs-13);--fh-id-user-fs:var(--fh-fs-13);--fh-chip-r:var(--fh-r-card);--fh-id-ic-r:var(--fh-r-btn)}button,a[href],select,textarea,[role="button"],[role="tab"],[role="switch"],[role="link"],[role="checkbox"],[tabindex]:not([tabindex="-1"]){min-height:var(--fh-tap)}input:not([type="hidden"]){min-height:var(--fh-tap)}</style></head><body>
<svg width="0" height="0" style="position:absolute"><defs>${Object.keys(IC).map((k) => `<symbol id="p-${k}" viewBox="0 0 24 24">${IC[k]}</symbol>`).join('')}</defs></svg>
<h1><svg class="i"><use href="#p-shield"/></svg>الصلاحيات</h1>
<div class="sub">مستوى المهندس (منشئ المنظومة): هنا بس بتتضاف وتتعدّل حسابات كل التطبيقات. السيرفر بيرفض أي حساب تاني.</div>
<div class="bar">
  <button class="btn p" id="addBtn"><svg class="i"><use href="#p-plus"/></svg>مستخدم جديد</button>
  <a class="btn" href="/"><svg class="i"><use href="#p-back"/></svg>رجوع للمركز</a>
  <span class="mini" id="count"></span>
  <span class="modes"><button class="btn" data-m="light">فاتح</button><button class="btn" data-m="medium">وسط</button><button class="btn" data-m="dark">غامق</button></span>
</div>
<table><thead><tr><th>الموظف</th><th>الوظيفة والمسمى</th><th>التطبيقات</th><th>الفروع</th><th>الحالة</th><th></th></tr></thead><tbody id="rows"></tbody></table>
<div class="log"><h2><svg class="i"><use href="#p-clock"/></svg>آخر العمليات</h2><div id="log"></div></div>

<div class="modal" id="m"><div class="box">
  <h3><svg class="i"><use href="#p-user"/></svg><span id="mTitle">مستخدم جديد</span></h3>
  <input type="hidden" id="fId">
  <div class="g2">
    <div><label class="l"><svg class="i"><use href="#p-user"/></svg>الاسم</label><input id="fName" placeholder="مثال: أحمد سامي"></div>
    <div><label class="l"><svg class="i"><use href="#p-job"/></svg>الوظيفة</label><select id="fRole"></select></div>
    <div><label class="l"><svg class="i"><use href="#p-tag"/></svg>اسم الوظيفة (المسمى)</label><input id="fTitle" placeholder="مثال: أمين صندوق الفترة الصباحية"></div>
    <div><label class="l"><svg class="i"><use href="#p-phone"/></svg>رقم الموبايل</label><input id="fPhone" inputmode="tel" style="direction:ltr;text-align:right"></div>
    <div><label class="l"><svg class="i"><use href="#p-user"/></svg>اسم الدخول</label><input id="fUser" autocapitalize="none" spellcheck="false" style="direction:ltr;text-align:right"></div>
    <div><label class="l"><svg class="i"><use href="#p-key"/></svg><span id="pwLbl">كلمة السر</span></label><input id="fPw" type="text" autocomplete="off" style="direction:ltr;text-align:right"></div>
  </div>
  <label class="l"><svg class="i"><use href="#p-apps"/></svg>التطبيق / البرنامج اللي يدخله</label><div class="chips" id="fApps"></div>
  <label class="l"><svg class="i"><use href="#p-branch"/></svg>الفرع (اختيار واحد أو أكتر، فاضي = كل الفروع)</label><div class="chips" id="fBranches"></div>
  <div class="g2">
    <div><label class="l"><svg class="i"><use href="#p-on"/></svg>حالة الحساب</label><select id="fActive"><option value="1">شغال</option><option value="0">موقوف</option></select></div>
    <div><label class="l"><svg class="i"><use href="#p-lock"/></svg>تغيير كلمة السر أول دخول</label><select id="fMust"><option value="0">لأ</option><option value="1">أيوه</option></select></div>
  </div>
  <label class="l"><svg class="i"><use href="#p-note"/></svg>ملاحظات</label><textarea id="fNotes"></textarea>
  <div class="err" id="err"></div><div class="note" id="note"></div>
  <div class="row"><button class="btn" id="cancel"><svg class="i"><use href="#p-x"/></svg>إلغاء</button><button class="btn p" id="save"><svg class="i"><use href="#p-save"/></svg>حفظ</button></div>
</div></div>
<script>
var USERS=[],ROLES=[],APPS=[],ME='';
var BR=[['b1','فرع ١'],['b2','فرع ٢'],['b4','فرع ٣'],['b3','فرع ٤']];
var ROLE_AR={engineer:'مهندس المنظومة',owner:'مالك',admin:'إدارة عليا',hall_manager:'مدير صالة',cashier:'كاشير',finance:'مدير مالي',cost_control:'كوست كنترول',hr:'موارد بشرية',chef:'شيف',backup:'باك أب'};
var APP_AR={cashier:'الكاشير',warehouse:'المخزن',cost:'التكاليف',accounts:'الحسابات',taqum:'طقم',owner:'المالك'};
var APP_IC={cashier:'user',warehouse:'apps',cost:'tag',accounts:'note',taqum:'job',owner:'shield'};
var BRA={b1:'فرع ١',b2:'فرع ٢','b4':'فرع ٣',b3:'فرع ٤'};
var EV_AR={perm_create:'إضافة حساب',perm_update:'تعديل حساب'};
var $=function(s){return document.querySelector(s)};
function ic(n){return '<svg class="i"><use href="#p-'+n+'"/></svg>'}
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function nU(n){return n===1?'مستخدم واحد':(n===2?'مستخدمان':(n<=10?n+' مستخدمين':n+' مستخدم'))}
function chips(el,list,sel,ar,icn){el.innerHTML=list.map(function(k){var on=sel.indexOf(k)>=0;return '<label class="chip'+(on?' on':'')+'"><input type="checkbox" value="'+k+'"'+(on?' checked':'')+'>'+ic(icn?(icn[k]||'apps'):'branch')+(ar[k]||k)+'</label>'}).join('');
  [].forEach.call(el.querySelectorAll('input'),function(i){i.onchange=function(){i.parentNode.classList.toggle('on',i.checked)}})}
function rd(el){return [].slice.call(el.querySelectorAll('input:checked')).map(function(i){return i.value})}
function render(){
  $('#count').textContent=nU(USERS.length);
  $('#rows').innerHTML=USERS.map(function(u){
    var eng=u.role==='engineer';
    return '<tr><td><div class="who">'+ic('user')+esc(u.name)+'</div><div class="un">'+esc(u.username)+'</div></td>'+
    '<td><div>'+esc(ROLE_AR[u.role]||u.role)+'</div><div class="mini">'+esc(u.job_title||'')+'</div></td>'+
    '<td>'+(u.apps.length?u.apps.map(function(a){return '<span class="tag">'+esc(APP_AR[a]||a)+'</span>'}).join(''):'<span class="tag mut">—</span>')+'</td>'+
    '<td>'+(u.branches.length?u.branches.map(function(b){return '<span class="tag">'+esc(BRA[b]||b)+'</span>'}).join(''):'<span class="tag mut">كل الفروع</span>')+'</td>'+
    '<td>'+(u.is_active?'<span class="tag">شغال</span>':'<span class="tag off">موقوف</span>')+'</td>'+
    '<td style="text-align:left;white-space:nowrap"><button class="btn" data-edit="'+u.id+'">'+ic('edit')+'تعديل</button> '+
    (eng?'':'<button class="btn '+(u.is_active?'d':'g')+'" data-toggle="'+u.id+'">'+ic(u.is_active?'pause':'on')+(u.is_active?'إيقاف':'تشغيل')+'</button>')+'</td></tr>'}).join('');
  $('#log').innerHTML=(window.LOG||[]).map(function(l){return '<div>'+esc(l.ts)+' · '+esc(EV_AR[l.event]||l.event)+' · '+esc(l.detail)+'</div>'}).join('')||'<div>لسه مفيش عمليات.</div>';
}
async function load(){
  var r=await fetch('/permissions/api',{headers:{accept:'application/json'}});
  if(r.status===401){location.href='/login';return}
  if(r.status===403){document.body.innerHTML='<h1>'+ic('lock')+'مش مسموح</h1><p class="sub">الشاشة دي للمهندس منشئ المنظومة بس.</p>';return}
  var j=await r.json();USERS=j.users;ROLES=j.roles;APPS=j.apps;ME=j.me;window.LOG=j.log;
  $('#fRole').innerHTML=ROLES.map(function(x){return '<option value="'+x+'">'+(ROLE_AR[x]||x)+'</option>'}).join('');
  render();
}
function openM(u){
  $('#fId').value=u?u.id:'';$('#mTitle').textContent=u?('تعديل: '+u.name):'مستخدم جديد';
  $('#fName').value=u?u.name:'';$('#fUser').value=u?u.username:'';$('#fUser').disabled=!!u;
  $('#fTitle').value=u?u.job_title||'':'';$('#fPhone').value=u?u.phone||'':'';$('#fNotes').value=u?u.notes||'':'';
  $('#fPw').value='';$('#pwLbl').textContent=u?'كلمة سر جديدة (فاضية = ما تتغيّرش)':'كلمة السر (8 حروف على الأقل)';
  var eng=u&&u.role==='engineer';
  if(eng&&!$('#fRole').querySelector('[value=engineer]'))$('#fRole').insertAdjacentHTML('beforeend','<option value="engineer">مهندس المنظومة</option>');
  $('#fRole').value=u?u.role:'cashier';$('#fRole').disabled=!!eng;$('#fActive').disabled=!!eng;
  $('#fActive').value=u&&!u.is_active?'0':'1';$('#fMust').value=u&&u.must_change_password?'1':'0';
  chips($('#fApps'),APPS,u?u.apps:['cashier'],APP_AR,APP_IC);chips($('#fBranches'),BR.map(function(b){return b[0]}),u?u.branches:[],BRA);
  $('#err').textContent='';$('#note').className='note';$('#m').classList.add('on');
}
$('#addBtn').onclick=function(){openM(null)};$('#cancel').onclick=function(){$('#m').classList.remove('on')};
document.addEventListener('click',function(e){
  var mb=e.target.closest('[data-m]');if(mb){setMode(mb.dataset.m);return}
  var t=e.target.closest('[data-edit],[data-toggle]');if(!t)return;
  if(t.dataset.edit){var u=USERS.filter(function(x){return String(x.id)===t.dataset.edit})[0];if(u)openM(u);return}
  var u2=USERS.filter(function(x){return String(x.id)===t.dataset.toggle})[0];if(!u2)return;
  fetch('/permissions/api',{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({id:u2.id,is_active:!u2.is_active})}).then(load);
});
$('#save').onclick=async function(){
  var id=$('#fId').value;
  var b={name:$('#fName').value.trim(),username:$('#fUser').value.trim().toLowerCase(),role:$('#fRole').value,job_title:$('#fTitle').value.trim(),phone:$('#fPhone').value.trim(),notes:$('#fNotes').value.trim(),
    apps:rd($('#fApps')),branches:rd($('#fBranches')),is_active:$('#fActive').value==='1',must_change:$('#fMust').value==='1'};
  if($('#fPw').value)b.password=$('#fPw').value;
  if(!b.name){$('#err').textContent='اكتب الاسم.';return}
  if(!id&&!b.username){$('#err').textContent='اكتب اسم الدخول.';return}
  if(!id&&(!b.password||b.password.length<8)){$('#err').textContent='كلمة السر 8 حروف على الأقل.';return}
  if(id)b.id=Number(id);
  var r=await fetch('/permissions/api',{method:id?'PUT':'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)});
  var j=await r.json().catch(function(){return {}});
  if(!r.ok||j.ok===false){$('#err').textContent='ما اتحفظش — راجع البيانات (اسم الدخول متكرر أو متشابه، أو كلمة السر ضعيفة).';return}
  $('#note').className='note on';$('#note').textContent='اتحفظ ✓';load();setTimeout(function(){$('#m').classList.remove('on')},700);
};
function setMode(m){document.documentElement.setAttribute('data-mode',m);try{localStorage.setItem('fh-theme',m)}catch(e){}}
var qm=new URLSearchParams(location.search).get('mode');var sm=qm||localStorage.getItem('fh-theme');if(sm==='light'||sm==='medium'||sm==='dark')setMode(sm);
load();
</script></body></html>`;
module.exports = page;
