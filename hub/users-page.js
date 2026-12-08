// v2.51 — شاشة المستخدمين والصلاحيات (الإدارة العليا بس): إضافة موظف، دور، تطبيقات، فروع، إيقاف، إعادة كلمة سر.
const page = () => `<!doctype html><html lang="ar" dir="rtl" data-mode="dark"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>نور البحر · المستخدمون</title>
<link rel="stylesheet" href="/shared/fh-ui.css"><link rel="stylesheet" href="/kit/fh-tokens.css">
<style>
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font-family:'Cairo',-apple-system,"Segoe UI",Tahoma,Arial,sans-serif;font-size:var(--fh-fs-15);padding:22px}
h1{font-size:var(--fh-fs-20);margin:0 0 4px}
.sub{color:var(--mu);font-size:var(--fh-fs-13);margin-bottom:18px}
.bar{display:flex;gap:10px;align-items:center;margin-bottom:14px;flex-wrap:wrap}
.btn{height:40px;padding:0 16px;border-radius:var(--fh-r-field);border:1px solid var(--ln);background:var(--card);color:var(--ink);font:700 14px 'Cairo',sans-serif;cursor:pointer}
.btn.p{background:var(--g);color:#fff;border-color:var(--g)}
.btn.d{color:var(--rd);border-color:var(--rd)}
.btn.g{color:var(--g);border-color:var(--g)}
table{width:100%;border-collapse:separate;border-spacing:0 6px}
th{text-align:right;font-size:var(--fh-fs-13);color:var(--mu);font-weight:700;padding:0 10px 6px}
td{background:var(--card);padding:12px 10px;vertical-align:middle}
tr td:first-child{border-start-start-radius:var(--fh-r-card);border-end-start-radius:var(--fh-r-card)}
tr td:last-child{border-start-end-radius:var(--fh-r-card);border-end-end-radius:var(--fh-r-card)}
.who{font-weight:800}
.un{color:var(--mu);font-size:var(--fh-fs-13);direction:ltr;text-align:right}
.tag{display:inline-block;font-size:var(--fh-fs-13);padding:3px 9px;border-radius:var(--fh-r-card);background:var(--g2);color:var(--g);font-weight:700;margin:2px 2px}
.tag.off{background:var(--rd2);color:var(--rd)}
.tag.mut{background:var(--ln);color:var(--mu)}
.mini{font-size:var(--fh-fs-13);color:var(--mu)}
.modal{position:fixed;inset:0;background:#0008;display:none;place-items:center;z-index:50;padding:16px}
.modal.on{display:grid}
.box{background:var(--card);border:1px solid var(--ln);border-radius:var(--fh-r-card);padding:20px;width:min(560px,100%);max-height:90vh;overflow:auto}
.box h3{margin:0 0 14px;font-size:var(--fh-fs-20)}
label{display:block;font-size:var(--fh-fs-13);font-weight:700;color:var(--mu);margin:10px 0 5px}
input,select{width:100%;height:44px;border-radius:var(--fh-r-field);border:1.5px solid var(--ln);background:var(--bg);color:var(--ink);font:inherit;padding:0 12px}
input:focus,select:focus{outline:none;border-color:var(--g)}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:6px}
.chip{display:flex;align-items:center;gap:6px;border:1.5px solid var(--ln);border-radius:var(--fh-r-card);padding:7px 12px;font-size:var(--fh-fs-13);cursor:pointer;user-select:none}
.chip input{width:auto;height:auto;margin:0}
.chip.on{border-color:var(--g);background:var(--g2);color:var(--g);font-weight:700}
.err{color:var(--rd);font-size:var(--fh-fs-13);min-height:18px;margin-top:10px}
.row{display:flex;gap:10px;justify-content:flex-end;margin-top:16px}
.note{background:var(--g2);color:var(--g);border-radius:var(--fh-r-field);padding:10px 12px;font-size:var(--fh-fs-13);margin-top:12px;line-height:1.6;display:none}
.note.on{display:block}
</style><style>/* v3.93-tokens-all */#addBtn,.bar .btn,.bar select,.bar input,.btn{font-size:var(--fh-fs-13)!important}/* v3.93-extra */body{font-size:var(--fh-fs-13)}h1,h2,h3,h4,h5,h6{font-size:var(--fh-fs-15)}small{font-size:var(--fh-fs-11)}button,input,select,textarea{font-family:inherit;font-size:var(--fh-fs-13)}:root{--fh-chip-fs:var(--fh-fs-13);--fh-id-app-fs:var(--fh-fs-13);--fh-id-user-fs:var(--fh-fs-13);--fh-chip-r:var(--fh-r-card);--fh-id-ic-r:var(--fh-r-btn)}button,a[href],select,textarea,[role="button"],[role="tab"],[role="switch"],[role="link"],[role="checkbox"],[tabindex]:not([tabindex="-1"]){min-height:var(--fh-tap)}input:not([type="hidden"]){min-height:var(--fh-tap)}</style></head><body>
<h1>المستخدمون والصلاحيات</h1>
<div class="sub">كل موظف له يوزر وباسورد ودور، والصلاحيات بتتفرض على السيرفر: التطبيق الغلط والفرع الغلط بيترفضوا.</div>
<div class="bar">
  <button class="btn p" id="addBtn">+ مستخدم جديد</button>
  <a class="btn" href="/">رجوع للمركز</a>
  <span class="mini" id="count"></span>
</div>
<table><thead><tr><th>الموظف</th><th>الدور</th><th>التطبيقات</th><th>الفروع</th><th>الحالة</th><th></th></tr></thead><tbody id="rows"></tbody></table>

<div class="modal" id="m">
  <div class="box">
    <h3 id="mTitle">مستخدم جديد</h3>
    <input type="hidden" id="fId">
    <label>اسم الموظف</label><input id="fName" placeholder="مثال: أحمد سامي">
    <label>اسم المستخدم (حروف إنجليزي وأرقام)</label><input id="fUser" placeholder="ahmed.samy" autocapitalize="none" spellcheck="false">
    <label id="pwLbl">كلمة السر (8 حروف على الأقل)</label><input id="fPw" type="text" placeholder="اتسيبها فاضية = ما تتغيّرش">
    <label>الدور</label><select id="fRole"></select>
    <label>التطبيقات المسموحة</label><div class="chips" id="fApps"></div>
    <label>الفروع المسموحة (فاضي = كل الفروع)</label><div class="chips" id="fBranches"></div>
    <div class="err" id="err"></div>
    <div class="note" id="note"></div>
    <div class="row"><button class="btn" id="cancel">إلغاء</button><button class="btn p" id="save">حفظ</button></div>
  </div>
</div>
<script>
var ROLES=[],APPS=[],USERS=[],BRANCHES=[['b1','فرع ١'],['b2','فرع ٢'],['b4','فرع ٣'],['b3','فرع ٤']];
var ROLE_AR={owner:'مالك',admin:'إدارة عليا',hall_manager:'مدير صالة',cashier:'كاشير',finance:'مدير مالي',cost_control:'كوست كنترول',hr:'موارد بشرية',chef:'شيف',backup:'باك أب'};
var APP_AR={cashier:'الكاشير',warehouse:'المخزن',cost:'التكاليف',accounts:'الحسابات',taqum:'طقم',owner:'المالك'};
var BR_AR={b1:'فرع ١',b2:'فرع ٢','b4':'فرع ٣',b3:'فرع ٤'};
var $=function(s){return document.querySelector(s)}
function nUsers(n){return n===1?'مستخدم واحد':(n===2?'مستخدمان':(n>=3&&n<=10?n+' مستخدمين':n+' مستخدم'))};
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function chips(el,list,sel,ar){el.innerHTML=list.map(function(k){return '<label class="chip'+(sel.indexOf(k)>=0?' on':'')+'"><input type="checkbox" value="'+k+'"'+(sel.indexOf(k)>=0?' checked':'')+'>'+(ar[k]||k)+'</label>'}).join('')}
function readChips(el){return [].slice.call(el.querySelectorAll('input:checked')).map(function(i){return i.value})}
function render(){
  $('#count').textContent=nUsers(USERS.length);
  $('#rows').innerHTML=USERS.map(function(u){
    return '<tr><td><div class="who">'+esc(u.name)+'</div><div class="un">اسم الدخول: '+esc(u.username)+'</div></td>'+
      '<td>'+esc(ROLE_AR[u.role]||u.role)+'</td>'+
      '<td>'+(u.apps.length?u.apps.map(function(a){return '<span class="tag">'+esc(APP_AR[a]||a)+'</span>'}).join(''):'<span class="tag mut">—</span>')+'</td>'+
      '<td>'+(u.branches.length?u.branches.map(function(b){return '<span class="tag">'+esc(BR_AR[b]||b)+'</span>'}).join(''):'<span class="tag mut">كل الفروع</span>')+'</td>'+
      '<td>'+(u.is_active?'<span class="tag">شغال</span>':'<span class="tag off">موقوف</span>')+'</td>'+
      '<td style="text-align:left;white-space:nowrap">'+
        '<button class="btn" data-edit="'+u.id+'">تعديل</button> '+
        '<button class="btn '+(u.is_active?'':'g')+'" data-toggle="'+u.id+'">'+(u.is_active?'إيقاف':'تشغيل')+'</button>'+
      '</td></tr>'}).join('');
}
async function load(){
  var r=await fetch('/users',{headers:{accept:'application/json'}});
  if(r.status===401){location.href='/login';return}
  if(r.status===403){document.body.innerHTML='<h1>مش مسموح</h1><p class="sub">الشاشة دي للإدارة العليا بس.</p>';return}
  var j=await r.json();USERS=j.users||[];ROLES=j.roles||[];APPS=j.apps||[];
  $('#fRole').innerHTML=ROLES.map(function(r2){return '<option value="'+r2+'">'+(ROLE_AR[r2]||r2)+'</option>'}).join('');
  render();
}
function open(u){
  $('#fId').value=u?u.id:'';$('#mTitle').textContent=u?('تعديل: '+u.name):'مستخدم جديد';
  $('#fName').value=u?u.name:'';$('#fUser').value=u?u.username:'';$('#fUser').disabled=!!u;
  $('#fPw').value='';$('#pwLbl').textContent=u?'كلمة سر جديدة (فاضية = ما تتغيّرش)':'كلمة السر (8 حروف على الأقل)';
  $('#fRole').value=u?u.role:'cashier';
  chips($('#fApps'),APPS,u?u.apps:['cashier'],APP_AR);
  chips($('#fBranches'),BRANCHES.map(function(b){return b[0]}),u?u.branches:[],{b1:'فرع ١',b2:'فرع ٢','b4':'فرع ٣',b3:'فرع ٤'});
  $('#err').textContent='';$('#note').className='note';$('#m').classList.add('on');
}
$('#addBtn').onclick=function(){open(null)};
$('#cancel').onclick=function(){$('#m').classList.remove('on')};
document.addEventListener('click',function(e){
  var t=e.target.closest('[data-edit],[data-toggle]');if(!t)return;
  if(t.dataset.edit){var u=USERS.filter(function(x){return String(x.id)===t.dataset.edit})[0];if(u)open(u);return}
  if(t.dataset.toggle){
    var u2=USERS.filter(function(x){return String(x.id)===t.dataset.toggle})[0];if(!u2)return;
    if(u2.username==='owner'){alert('ما ينفعش توقف حساب المالك.');return}
    fetch('/users',{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({id:u2.id,is_active:!u2.is_active})}).then(load);
  }
});
$('#save').onclick=async function(){
  var id=$('#fId').value;
  var body={name:$('#fName').value.trim(),username:$('#fUser').value.trim().toLowerCase(),role:$('#fRole').value,
    apps:readChips($('#fApps')),branches:readChips($('#fBranches'))};
  if($('#fPw').value)body.password=$('#fPw').value;
  if(!body.name){$('#err').textContent='اكتب اسم الموظف.';return}
  if(!id&&!body.username){$('#err').textContent='اكتب اسم المستخدم.';return}
  if(!id&&(!body.password||body.password.length<8)){$('#err').textContent='كلمة السر 8 حروف على الأقل.';return}
  if(id)body.id=Number(id);
  var r=await fetch('/users',{method:id?'PUT':'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  var j=await r.json().catch(function(){return {}});
  if(!r.ok||j.ok===false){$('#err').textContent=(j.error||'مش عارف أحفظ')+' — لو اسم المستخدم متشابه مع موجود، غيّره.';return}
  $('#note').className='note on';$('#note').textContent='اتحفظ ✓';
  load();setTimeout(function(){$('#m').classList.remove('on')},700);
};
var mode=localStorage.getItem('fh-theme');if(mode==='light'||mode==='medium')document.documentElement.setAttribute('data-mode',mode);
load();
</script></body></html>`;
module.exports = page;
