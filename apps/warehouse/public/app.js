'use strict';
const TI={light:'☀️',medium:'🌗',dark:'🌙'},TN={light:'الوضع الفاتح',medium:'الوضع المتوسط',dark:'الوضع الداكن'};
const $app=document.getElementById('app');let ME=null,TAB='home',CACHE={},SETUP=null;
const th=localStorage.getItem('theme');document.documentElement.dataset.theme=(th==='dark'||th==='medium')?th:'light';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const H=(t,a,...k)=>{const e=document.createElement(t);if(a)for(const x in a){if(x==='class')e.className=a[x];else if(x.startsWith('on'))e.addEventListener(x.slice(2),a[x]);else e.setAttribute(x,a[x])}k.flat().forEach(c=>e.append(c instanceof Node?c:document.createTextNode(c??'')));return e};
// v3.90: كروت /api/cards — سطر «المصدر» وعلامة «مزروع» بالرقم (نفس عقد تطبيق المالك)
let FCARDS={};
const fhDemoOn=()=>localStorage.getItem('fh_showdemo')==='1';
const srcLine=key=>{const c=FCARDS[key];return c&&c.source?H('div',{class:'w2-src'},'المصدر: '+c.source):null};
const seedBadge=key=>{const c=FCARDS[key];return c&&c.has_seeded===true?H('span',{class:'fh-seed-badge',title:(c.seeded_rows||0)+' صف مزروع من '+(c.source||'')},'مزروع '+(c.seeded_rows||0)):null};
const whBar=(label,pct,txt,bad)=>H('div',{class:'whb'},H('span',{class:'whn'},label),H('span',{class:'wht'},H('span',{class:'whf'+(bad?' bad':''),style:'width:'+Math.max(2,Math.min(100,pct))+'%'})),H('b',null,txt));
function whCharts(st){const it=st.items.filter(i=>i.min_qty>0).map(i=>({n:i.name,r:i.qty/i.min_qty,t:n3(i.qty)+' من '+n3(i.min_qty)+' '+i.unit})).sort((a,b)=>a.r-b.r).slice(0,6);
 const c1=H('div',{class:'card'},H('h2',null,'أقرب أصناف للنفاد (الرصيد ÷ الحد الأدنى)'),it.length?it.map(x=>whBar(x.n,Math.min(100,x.r*50),x.t,x.r<1)):H('p',{class:'pos'},'مفيش أصناف عليها حد أدنى'));
 const out=[c1];
 if(st.total_value!=null){const cat={};st.items.forEach(i=>{cat[i.category||'—']=(cat[i.category||'—']||0)+(i.value||0)});const rows=Object.entries(cat).sort((a,b)=>b[1]-a[1]).slice(0,6);const mx=Math.max(1,...rows.map(r=>r[1]));
  out.push(H('div',{class:'card'},H('h2',null,'قيمة المخزون حسب القسم'),rows.map(r=>whBar(r[0],r[1]/mx*100,money(r[1])))));}
 return H('div',{class:'whg'},out)}
let WH=localStorage.getItem('wh')||'';
async function api(m,p,b){if(m==='GET'&&WH&&typeof ME!=='undefined'&&ME&&ME.all_branches&&p.indexOf('/api/branches')!==0&&p.indexOf('wh=')<0)p+=(p.includes('?')?'&':'?')+'wh='+encodeURIComponent(WH);const r=await fetch(p,{method:m,headers:{'content-type':'application/json','x-requested-with':'warehouse-app'},body:b===undefined?undefined:JSON.stringify(b),credentials:'same-origin'});let j={};try{j=await r.json()}catch{}if(r.status===401&&ME){ME=null;render()}if(!r.ok){const e=new Error(j.error||'خطأ');e.status=r.status;e.j=j;throw e}return j}
// v3.70: المخزن بيخزّن UTC (toISOString) — العرض بالوقت المحلي عشان ما يبانش فرق ساعتين مع الكاشير
const fmtTs=(t)=>{try{const v=String(t||'');const d=new Date(/Z$|[+-]\d\d:?\d\d$/.test(v)?v:v+'Z');if(isNaN(d))return v.slice(5,16).replace('T',' ');return d.toLocaleString('en-GB',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).replace(',','')}catch(e){return String(t||'').slice(5,16).replace('T',' ')}};
const n3=x=>Number(x).toLocaleString('en',{maximumFractionDigits:3}),money=x=>Number(x||0).toLocaleString('en',{maximumFractionDigits:2})+' ج';
const uid=()=>'w'+crypto.randomUUID().replace(/-/g,'').slice(0,24);
// Icons: Lucide (ISC/MIT), inline, no CDN
const ICONS={"plus": "<path d=\"M12 5v14M5 12h14\"/>", "cart": "<circle cx=\"8\" cy=\"21\" r=\"1\"/><circle cx=\"19\" cy=\"21\" r=\"1\"/><path d=\"M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12\"/>", "cost": "<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 7v10M9.5 9.5h3.2a1.8 1.8 0 010 3.6H9.5\"/>", "logout": "<path d=\"M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4\"/><polyline points=\"16 17 21 12 16 7\"/><line x1=\"21\" x2=\"9\" y1=\"12\" y2=\"12\"/>", "more": "<circle cx=\"12\" cy=\"5\" r=\"1.6\"/><circle cx=\"12\" cy=\"12\" r=\"1.6\"/><circle cx=\"12\" cy=\"19\" r=\"1.6\"/>", "back": "<path d=\"M15 6l-6 6 6 6\"/>", "bell": "<path d=\"M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9\"/><path d=\"M10.3 21a1.94 1.94 0 0 0 3.4 0\"/>", "backup": "<ellipse cx=\"12\" cy=\"5\" rx=\"9\" ry=\"3\"/><path d=\"M3 5V19A9 3 0 0 0 21 19V5\"/><path d=\"M3 12A9 3 0 0 0 21 12\"/>", "settings": "<path d=\"M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z\" /> <circle cx=\"12\" cy=\"12\" r=\"3\" />", "roles": "<circle cx=\"7.5\" cy=\"15.5\" r=\"5.5\"/><path d=\"m21 2-9.3 9.3\"/><path d=\"m15.5 7.5 3 3L22 7l-3-3\"/>", "dayclose": "<rect width=\"18\" height=\"11\" x=\"3\" y=\"11\" rx=\"2\" ry=\"2\"/><path d=\"M7 11V7a5 5 0 0 1 10 0v4\"/>", "transfer": "<path d=\"M8 3 4 7l4 4\"/><path d=\"M4 7h16\"/><path d=\"m16 21 4-4-4-4\"/><path d=\"M20 17H4\"/>", "printer": "<polyline points=\"6 9 6 2 18 2 18 9\"/><path d=\"M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2\"/><rect width=\"12\" height=\"8\" x=\"6\" y=\"14\"/>", "home": "<path d=\"m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z\"/><polyline points=\"9 22 9 12 15 12 15 22\"/>", "stock": "<path d=\"m7.5 4.27 9 5.15\"/><path d=\"M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z\"/><path d=\"m3.3 7 8.7 5 8.7-5\"/><path d=\"M12 22V12\"/>", "receive": "<path d=\"M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4\"/><polyline points=\"7 10 12 15 17 10\"/><line x1=\"12\" x2=\"12\" y1=\"15\" y2=\"3\"/>", "issue": "<path d=\"M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2\"/><path d=\"M15 18H9\"/><path d=\"M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14\"/><circle cx=\"17\" cy=\"18\" r=\"2\"/><circle cx=\"7\" cy=\"18\" r=\"2\"/>", "waste": "<path d=\"M3 6h18\"/><path d=\"M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6\"/><path d=\"M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2\"/><line x1=\"10\" x2=\"10\" y1=\"11\" y2=\"17\"/><line x1=\"14\" x2=\"14\" y1=\"11\" y2=\"17\"/>", "count": "<rect width=\"8\" height=\"4\" x=\"8\" y=\"2\" rx=\"1\"/><path d=\"M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2\"/><path d=\"m9 14 2 2 4-4\"/>", "po": "<path d=\"M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z\"/><path d=\"M14 2v4a2 2 0 0 0 2 2h4\"/><path d=\"M16 13H8\"/><path d=\"M16 17H8\"/><path d=\"M10 9H8\"/>", "moves": "<path d=\"M8 3 4 7l4 4\"/><path d=\"M4 7h16\"/><path d=\"m16 21 4-4-4-4\"/><path d=\"M20 17H4\"/>", "alerts": "<path d=\"M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9\"/><path d=\"M10.3 21a1.94 1.94 0 0 0 3.4 0\"/>", "link": "<path d=\"M9 17H7A5 5 0 0 1 7 7h2\"/><path d=\"M15 7h2a5 5 0 1 1 0 10h-2\"/><line x1=\"8\" x2=\"16\" y1=\"12\" y2=\"12\"/>", "users": "<path d=\"M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2\"/><circle cx=\"9\" cy=\"7\" r=\"4\"/><path d=\"M22 21v-2a4 4 0 0 0-3-3.87\"/><path d=\"M16 3.13a4 4 0 0 1 0 7.75\"/>", "reorder": "<circle cx=\"8\" cy=\"21\" r=\"1\"/><circle cx=\"19\" cy=\"21\" r=\"1\"/><path d=\"M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12\"/>", "audit": "<path d=\"M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z\"/><path d=\"m9 12 2 2 4-4\"/>"};
const icon=k=>{const s=document.createElementNS('http://www.w3.org/2000/svg','svg');s.setAttribute('viewBox','0 0 24 24');s.setAttribute('class','ic');s.setAttribute('aria-hidden','true');s.innerHTML=ICONS[k]||'';return s};
const TABS=[['home','الرئيسية','view'],['stock','المخزون','view'],['receive','استلام','receive'],['issue','صرف لفرع','issue'],['transfer','تحويل بين الفروع','transfer'],['waste','هالك','waste'],['count','جرد','count'],['po','موردين وأوامر شراء','view'],['reorder','إعادة الطلب','view'],['moves','الحركات','view'],['alerts','تنبيهات','view'],['link','الربط','outbox'],['users','المستخدمين','users'],['backup','نسخة احتياطية','users'],['roles','الصلاحيات','roles'],['settings','إعدادات التشغيل','roles'],['dayclose','إقفال اليوم','view'],['audit','السجل','audit']];
const can=p=>ME&&ME.perms.includes(p);const $c=()=>can('cost');
const featOff=k=>!!(ME&&ME.features&&ME.features[k]===false);
function msg(box,t,ok){box.replaceChildren(H('div',{class:'msg '+(ok?'ok':'err')},t))}
const NAV2=[
 {g:'',items:[['home','الرئيسية','home','view']]},
 {g:'العمليات',items:[['stock','المخزون','stock','view'],['receive','استلام','receive','receive'],['issue','صرف لفرع','issue','issue'],['transfer','تحويل بين الفروع','transfer','transfer']]},
 {g:'المشتريات',items:[['waste','هالك','waste','waste'],['count','جرد','count','count'],['po','موردين وأوامر شراء','po','view'],['reorder','إعادة الطلب','reorder','view']]},
 {g:'المتابعة',items:[['moves','الحركات','moves','view'],['alerts','تنبيهات','alerts','view'],['dayclose','إقفال اليوم','dayclose','view'],['audit','السجل','audit','audit']]}
];
const ADMIN=[['link','الربط','link','outbox'],['users','المستخدمين','users','users'],['backup','نسخة احتياطية','backup','users'],['roles','الصلاحيات','roles','roles'],['settings','إعدادات التشغيل','settings','roles']];
const SUBS={home:'المخزن المركزي · الأصناف وأرصدتها',stock:'الأصناف وأرصدتها',receive:'سجّل الوارد على مخزن واحد',issue:'صرف الأصناف للفروع',transfer:'الطلبات بين الفروع',waste:'الهالك والتالف',count:'الجرد الفعلي',po:'الأوامر المفتوحة وما استلم منها',reorder:'الكمية المقترحة للطلب',moves:'كل حركة ومصدرها',alerts:'تنبيهات المخزون',dayclose:'إقفال اليوم',audit:'السجل',link:'الربط',users:'المستخدمين',backup:'نسخة احتياطية',roles:'الصلاحيات',settings:'إعدادات التشغيل'};
function setBadge(code,n){if(code==='alerts'){/* v3.34: عدّاد التنبيهات في ركن الترويسة بس */}else{const b=document.querySelector('[data-badge="'+code+'"]');if(!b)return;if(n>0){b.hidden=false;b.textContent=n>99?'99+':String(n)}else{b.hidden=true}}}
function loadBadges(){if(!ME)return;Promise.all([
  api('GET','/api/alerts').then(r=>setBadge('alerts',r.count||0)).catch(()=>{}),
  api('GET','/api/transfers').then(r=>setBadge('transfer',(r||[]).filter(t=>t.status==='requested'||t.status==='sent').length)).catch(()=>{}),
  api('GET','/api/po').then(r=>setBadge('po',(r||[]).filter(p=>p.status==='open'||p.status==='partial').length)).catch(()=>{})
])}
function render(){$app.replaceChildren();
  if(SETUP){document.getElementById('asb')?.remove();document.getElementById('asbox')?.remove();return setupView()}
  if(!ME){document.getElementById('asb')?.remove();document.getElementById('asbox')?.remove();return loginView()}
  if(!ME.must_change&&!featOff('assistant'))assistantUI();
  if(ME.must_change)return changePw();
  if(TAB!=='home'&&featOff(TAB))TAB='home';
  const side=H('aside',{class:'w2-side'});
  side.append(H('div',{class:'w2-brand'},H('img',{src:'logo.png',alt:'نور البحر'})));
  NAV2.forEach(g=>{const items=g.items.filter(t=>can(t[3])&&!featOff(t[0]));if(!items.length)return;const box=H('div',{class:'w2-grp'});if(g.g)box.append(H('div',{class:'w2-glbl'},g.g));
    items.forEach(t=>box.append(H('button',{class:'w2-item'+(TAB===t[0]?' on':''),type:'button',title:t[1],onclick:()=>{TAB=t[0];render()}},icon(t[2]),H('span',null,t[1]),H('b',{class:'w2-badge','data-badge':t[0],hidden:'hidden'},'0'))));
    side.append(box)});
  const adm=ADMIN.filter(t=>can(t[3])&&!featOff(t[0]));
  if(adm.length){const box=H('div',{class:'w2-grp'});const menu=H('div',{class:'w2-sub',hidden:'hidden'});
    adm.forEach(t=>menu.append(H('button',{class:'w2-item'+(TAB===t[0]?' on':''),type:'button',title:t[1],onclick:()=>{TAB=t[0];render()}},icon(t[2]),H('span',null,t[1]))));
    const head=H('button',{class:'w2-item'+(adm.some(t=>t[0]===TAB)?' on':''),type:'button',title:'الإدارة',onclick:()=>{menu.hidden=!menu.hidden}},icon('settings'),H('span',null,'الإدارة'),H('b',{class:'w2-badge','data-badge':'admin',hidden:'hidden'},''));
    box.append(head,menu);side.append(box);if(adm.some(t=>t[0]===TAB))menu.hidden=false}
  side.append(H('button',{class:'w2-rail',type:'button',title:'طيّ القائمة',onclick:()=>side.classList.toggle('rail')},H('span',null,'طيّ القائمة'),icon('back')));
  const top=H('header',{class:'w2-top'});
  const cur=NAV2.flatMap(g=>g.items).concat(ADMIN).find(x=>x[0]===TAB)||['home','الرئيسية','home','view'];
  top.append(H('h1',null,cur[1],H('small',null,SUBS[TAB]||'')));
  const acts=H('div',{class:'w2-acts fh-corner'}); /* fh-corner = نفس مكوّن الكورنر المشترك (حدود/حلقة ذهبية/ترتيب) */
  acts.append(H('button',{class:'w2-btn',type:'button',id:'fh-demo-toggle',title:'الأرقام الافتراضية حقيقية بس — دوس تشوف المزروع',onclick:()=>{const on=fhDemoOn();localStorage.setItem('fh_showdemo',on?'0':'1');try{document.cookie='fh_showdemo='+(on?'0':'1')+';path=/;max-age=31536000;SameSite=Lax'}catch(e){}render()}},'البيانات التجريبية: '+(fhDemoOn()?'ظاهرة':'مخفية')));
  acts.append(H('button',{class:'fh-circle mode',type:'button','data-fh-mode':'','aria-label':'المظهر','title':'المظهر'}));
  acts.append(H('button',{class:'fh-circle lang',type:'button','data-fh-lang':'','aria-label':'اللغة','title':'اللغة'}));
  acts.append(H('button',{class:'fh-circle w2-bell',type:'button','aria-label':'الإشعارات',title:'الإشعارات',onclick:()=>{TAB='alerts';render()}},icon('bell'),H('b',{class:'w2-bellN','data-bellbadge':'',hidden:'hidden'},'0')));
  // شريحة الفرع: نفس مكوّن الشريحة المشترك (.fh-brchip) وبفوقه الـselect نفسه شفاف عشان تبديل الفرع يفضل شغال
  const BR_ICON='<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 9h16l-1-4.5H5L4 9z"/><path d="M5.5 9v10h13V9"/><path d="M9.5 19v-5h5v5"/></svg>';
  const brChip=H('span',{class:'fh-brchip fh-brchip-live',title:'الفرع الحالي'});
  brChip.innerHTML=BR_ICON+'<b></b>';
  const brLabel=()=>{const b=brChip.querySelector('b');if(b)b.textContent=(s.selectedIndex>=0&&s.options[s.selectedIndex])?s.options[s.selectedIndex].text:'كل الفروع'};
  const s=H('select',{'aria-label':'الفرع',class:'w2-sel-branch'}),lab=H('small',null);
  const brWrap=H('span',{class:'fh-brwrap fh-brchip'},brChip,s);
  api('GET','/api/branches').then(bs=>{if(ME.all_branches){s.append(H('option',{value:''},'كل الفروع'));bs.forEach(b=>s.append(H('option',{value:b.slug},b.name)));if(window.FHBranch)WH=FHBranch.get();s.value=WH;if(s.selectedIndex<0)s.selectedIndex=0;WH=s.value;brLabel()}else{const b=bs.find(x=>x.slug===ME.branch),tw=(ME.temp_whs||[]);if(tw.length){s.append(H('option',{value:(b&&b.slug)||''},b?'فرع '+b.name:'فرعك'));tw.forEach(t=>s.append(H('option',{value:t.slug},'مؤقت: '+t.name)));s.value=WH&&(WH===(b&&b.slug)||tw.some(t=>t.slug===WH))?WH:((b&&b.slug)||tw[0].slug);if(s.selectedIndex<0)s.selectedIndex=0;brLabel()}else{lab.textContent=b?'فرع '+b.name:''}}}).catch(()=>{});
  s.onchange=()=>{WH=s.value;localStorage.setItem('wh',WH);if(window.FHBranch&&ME.all_branches)FHBranch.set(WH);brLabel();render()};
  if(window.FHBranch&&!window.__whBrHook){window.__whBrHook=1;FHBranch.onChange(b=>{if(typeof ME!=='undefined'&&ME&&ME.all_branches&&b!==WH){WH=b;localStorage.setItem('wh',WH);render()}})}
  acts.append(ME.all_branches||(ME.temp_whs||[]).length?brWrap:lab);
  const foot=H('div',{class:'w2-foot',style:'position:sticky;bottom:0;display:flex;gap:6px;justify-content:center;background:var(--card);padding:8px 0;z-index:2'});foot.append(H('button',{class:'w2-icbtn',type:'button',title:'خروج',onclick:async()=>{await api('POST','/api/logout',{});ME=null;render()}},icon('logout')));
  const kb=H('div',{class:'w2-kebab'},H('button',{class:'w2-icbtn',type:'button',title:'المزيد',onclick:()=>kb.classList.toggle('open')},icon('more')));
  kb.append(H('div',{class:'w2-pop'},H('button',{class:'w2-item',type:'button',onclick:()=>{kb.classList.remove('open');render()}},'تحديث الصفحة'),H('button',{class:'w2-item',type:'button',onclick:()=>{kb.classList.remove('open');window.print()}},'طباعة الصفحة')));
foot.append(kb);side.append(foot);
  top.append(acts);
  setTimeout(()=>{try{window.FHUI&&window.FHUI.assistBtn&&window.FHUI.assistBtn()}catch(e){}const w=document.querySelector('.fh-brwrap');if(w){const sl=w.querySelector('select'),bl=w.querySelector('.fh-brchip b');if(sl&&bl&&sl.selectedIndex>=0)bl.textContent=sl.options[sl.selectedIndex].text}},0); /* بعد كل إعادة رسم: زرار المساعد المشترك بيرجع، وشريحة الفرع تطابق الاختيار */
  const page=H('main',{class:'w2-page'});
  {const parts=String(SUBS[TAB]||'').split(' · ');const ttl=TAB==='home'?(parts[0]||cur[1]):cur[1];const sub=TAB==='home'?parts.slice(1).join(' · '):(SUBS[TAB]||'');
   page.append(H('h1',{class:'w2-ptitle'},ttl,sub?H('small',null,sub):''))}
  const main=H('div',{class:'w2-main'},top,page);
  $app.append(H('div',{class:'w2-shell'},side,main));
  loadBadges();
  views[TAB]?.(page).catch(e=>page.append(H('div',{class:'w2-msg err'},e.message)))}
function loginView(){const o=H('div',{class:'msg'});const u=H('input',{autocomplete:'username'}),p=H('input',{type:'password',autocomplete:'current-password'});
  const go=async()=>{try{const r=await api('POST','/api/login',{username:u.value,password:p.value});ME=await api('GET','/api/me');TAB='home';render()}catch(e){msg(o,e.message)}};p.addEventListener('keydown',e=>e.key==='Enter'&&go());
  $app.append(H('div',{class:'login card'},H('img',{src:'logo.png',alt:''}),H('h2',{style:'text-align:center'},'المخزن · تسجيل الدخول'),H('label',null,'اسم المستخدم',u),H('label',null,'كلمة السر',p),H('button',{class:'btn',style:'width:100%',onclick:go},'دخول'),o))}
function setupView(){const o=H('div',{class:'msg'});
  const st=H('input',{value:SETUP.store_name||'',placeholder:'اسم المحل'}),u=H('input',{autocomplete:'username',placeholder:'مثال: owner',dir:'ltr'}),p=H('input',{type:'password',autocomplete:'new-password'}),c=H('input',{type:'password',autocomplete:'new-password'});
  const go=async()=>{o.replaceChildren();if(p.value!==c.value){msg(o,'كلمتا السر مش متطابقتين');return}
    try{await api('POST','/api/setup',{store_name:st.value,username:u.value,password:p.value});SETUP=null;ME=null;render()}catch(e){msg(o,e.message)}};
  $app.append(H('div',{class:'login card'},H('img',{src:'logo.png',alt:''}),H('h2',{style:'text-align:center'},'أول تشغيل — إعداد المخزن'),
    H('p',{class:'mut',style:'text-align:center'},'اكتب اسم المحل وحساب المالك. البيانات دي هي اللي هتظهر على الشاشات والأذون، ومن بعدها مفيش أي حسابات تجريبية.'),
    H('label',null,'اسم المحل',st),H('label',null,'اسم المستخدم للمالك',u),H('label',null,'كلمة السر (8 حروف وأرقام على الأقل)',p),H('label',null,'تأكيد كلمة السر',c),
    H('button',{class:'btn',style:'width:100%',onclick:go},'ابدأ التشغيل'),o))}
function changePw(){const o=H('div'),a=H('input',{type:'password'}),b=H('input',{type:'password'});$app.append(H('div',{class:'login card'},H('h2',null,'غيّر كلمة السر'),H('p',{class:'mut'},'لازم تغيّرها قبل ما تكمل (8 حروف على الأقل، حروف وأرقام).'),H('label',null,'الحالية',a),H('label',null,'الجديدة',b),H('button',{class:'btn',onclick:async()=>{try{await api('POST','/api/password',{old:a.value,new:b.value});ME=await api('GET','/api/me');render()}catch(e){msg(o,e.message)}}},'حفظ'),o))}
const tbl=(heads,rows,on)=>H('div',{class:'sc'},H('table',null,H('tr',null,heads.map(h=>H('th',null,h))),rows.map((r,i)=>H('tr',on?{class:'tap',tabindex:'0',role:'button',onclick:()=>on(i),onkeydown:e=>{if(e.key==='Enter')on(i)}}:null,r.map(c=>H('td',null,c))))));
(()=>{const st=document.createElement('style');st.textContent='tr.tap{cursor:pointer}tr.tap:hover td,tr.tap:focus td{background:rgba(232,180,41,.18)}#trace{position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:60;display:flex;align-items:flex-end;justify-content:center}#trace .tb{background:var(--card,#fff);color:var(--tx,#1b2b24);width:min(560px,100%);max-height:85vh;overflow:auto;border-radius:var(--fh-r-field);padding:16px;border-top:4px solid #e8b429}#trace dl{display:grid;grid-template-columns:auto 1fr;gap:6px 12px;margin:8px 0}#trace dt{opacity:.75}#trace button{min-height:44px;padding:0 18px}';document.head.append(st)})();
const TRK={ok:'اتبعت للتكاليف',pending:'معلّق (لسه ما وصلش)',sent:'اتبعت للتكاليف',rejected:'رفضه تطبيق التكاليف'};
async function openTrace(id){const t=await api('GET','/api/trace?move='+id);if(!t||!t.move)return;const m=t.move,L=t.lot,P=t.po,rows=[['الحركة','#'+m.id+' - '+(KIND[m.kind]||m.kind)+' - '+m.ts.slice(0,16).replace('T',' ')],['الصنف',m.item+' - '+n3(m.qty)+' '+m.unit]];
if(m.unit_cost!==undefined)rows.push(['التكلفة',money(m.qty*m.unit_cost)]);if(m.branch)rows.push(['الفرع',m.branch]);if(m.supplier)rows.push(['المورد',m.supplier]);if(m.reason)rows.push(['السبب',m.reason]);rows.push(['بواسطة',m.user]);
if(L)rows.push(['الدفعة','#'+L.id+' استلام '+L.received_at.slice(0,10)+(L.expires_at?' - صلاحية '+L.expires_at.slice(0,10):'')+(L.temp_c!=null?' - حرارة '+L.temp_c+'°':'')+(L.flag?' - '+L.flag:'')]);
if(P)rows.push(['أمر الشراء','#'+P.id+' - '+P.status+(P.supplier?' - '+P.supplier:'')]);
if(t.cost_app_push)rows.push(['وصوله لتطبيق التكاليف',(TRK[t.cost_app_push.status]||t.cost_app_push.status)+(t.cost_app_push.error?' ('+t.cost_app_push.error+')':'')]);
if(t.audit&&t.audit[0])rows.push(['سجل التدقيق',t.audit[0].ts.slice(0,19).replace('T',' ')+' - '+t.audit[0].user+' ('+t.audit[0].role+')']);
const close=()=>{const o=document.getElementById('trace');if(o)o.remove()};close();
const dl=H('dl',null,rows.flatMap(r=>[H('dt',null,r[0]),H('dd',null,r[1])]));
const o=H('div',{id:'trace',onclick:e=>{if(e.target===o)close()}},H('div',{class:'tb',role:'dialog','aria-label':'مصدر الحركة'},H('h2',null,'مصدر الحركة'),dl,H('button',{class:'btn',onclick:close},'إغلاق')));document.body.append(o)}

const sel=(opts,id)=>{const s=H('select',null,opts.map(o=>H('option',{value:o[0]},o[1])));if(id!==undefined)s.value=id;return s};
async function lists(){const [items,br,sup]=await Promise.all([api('GET','/api/items'),api('GET','/api/branches'),api('GET','/api/suppliers'+(fhDemoOn()?'':'?real=1'))]);CACHE={items,br,sup};return CACHE}
const itemSel=()=>sel([['','اختر الصنف']].concat(CACHE.items.map(i=>[i.id,i.name+' ('+i.unit+')'])));
// Printing: slips and any page. printSlip builds a clean paper in #printarea; the print stylesheet hides the app around it.
function printSlip(t,side){const TS={requested:'طلب معلّق',sent:'في الطريق',received:'اتسلّم',rejected:'مرفوض',cancelled:'ملغي'},mine=side==='from';document.getElementById('printarea')?.remove();
  const rows=t.lines.map((l,i)=>H('tr',null,H('td',null,i+1),H('td',null,l.name),H('td',null,n3(l.qty)+' '+l.unit),$c()&&l.unit_cost!==undefined?H('td',null,l.price?money(l.price):money(l.unit_cost)):null,$c()&&l.unit_cost!==undefined?H('td',null,money(l.price_value!==undefined?l.price_value:l.value)):null));
  const sig=(a)=>H('div',{class:'sig'},H('div',null,a),H('div',{class:'ln'}));
  const pa=H('div',{id:'printarea',dir:'rtl'},H('h1',null,(ME&&ME.store_name)||'نور البحر'),H('h2',null,'إذن تحويل مخزني · '+(mine?'ورقة المُرسِل':'ورقة المستلِم')),
    H('dl',null,[['رقم الإذن',t.code],['التاريخ',String(t.ts).slice(0,16).replace('T',' ')],['من فرع',t.from_name],['إلى فرع',t.to_name],['الحالة',TS[t.status]||t.status],['سجّله',t.created_by],t.sent_by?['أرسله',t.sent_by+' · '+String(t.sent_ts).slice(0,16).replace('T',' ')]:null,t.recv_by?['استلمه',t.recv_by+' · '+String(t.recv_ts).slice(0,16).replace('T',' ')]:null,t.end_by?['أُنهي بواسطة',t.end_by+(t.end_reason?' · '+t.end_reason:'')]:null,t.note?['ملاحظة',t.note]:null].filter(Boolean).flatMap(r=>[H('dt',null,r[0]),H('dd',null,r[1])])),
    H('table',null,H('tr',null,['#','الصنف','الكمية',$c()&&t.lines[0]&&t.lines[0].unit_cost!==undefined?'سعر الوحدة':null,$c()&&t.lines[0]&&t.lines[0].unit_cost!==undefined?'القيمة':null].filter(Boolean).map(h=>H('th',null,h))),rows),
    $c()&&t.total!==undefined?H('p',null,(t.price_total!==undefined?'إجمالي سعر التحويل: '+money(t.price_total):'إجمالي القيمة: '+money(t.total))):'',
    H('div',{class:'sigs'},sig('المُرسِل'),sig('السائق / الناقل'),sig('المستلِم')),H('p',{class:'mut'},'طُبعت ' +new Date().toLocaleString('ar-EG')));
  document.body.append(pa);document.body.classList.add('slip');const done=()=>{document.body.classList.remove('slip');pa.remove();window.removeEventListener('afterprint',done)};window.addEventListener('afterprint',done);window.print()}

async function featuresCard(){
  const d=await api('GET','/api/features'), list=d.features.filter(f=>!f.locked), n=list.length;
  const cnt=n===1?'ميزة اختيارية واحدة':n===2?'ميزتان اختياريتان':n+' ميزات اختيارية';
  const box=H('div');
  const rows=list.map(f=>{const sw=f.can_edit?H('button',{class:'sw'+(f.enabled?' on':''),role:'switch','aria-checked':String(f.enabled),'aria-label':(f.enabled?'إيقاف':'تشغيل')+' '+f.name_ar,onclick:async()=>{try{await api('POST','/api/features',{key:f.key,enabled:!f.enabled});ME=await api('GET','/api/me');render()}catch(e){msg(box,e.message||'مش اتغير',0)}}},H('span',{class:'knob'})):null;
    return H('div',{class:'frow'},H('div',{class:'fhead'},H('b',null,f.name_ar),H('small',{class:'fdesc'},f.desc_ar)),H('span',{class:'fst'},H('span',{class:'tag'+(f.enabled?' ok':''),style:f.enabled?'':'background:var(--l);color:var(--t);opacity:.7'},f.enabled?'شغالة':'مقفولة'),sw||''))});
  return H('div',{class:'card'},H('h2',null,'الميزات ',H('span',{class:'tag'},cnt)),H('p',{class:'muted'},'الإدارة العليا بس تقدر تقفل أو تفتح أي ميزة، وكل تغيير بيتسجل في السجل. لما ميزة تتقفل بيختفي تبويبها ومساراتها بترفض، والبيانات القديمة بتفضل في التقارير.'),H('div',{class:'flist'},rows),box);
}
const views={
async transfer(m){await lists();const mine=(CACHE.br.find(b=>b.slug===ME.branch)||{}).id,all=ME.all_branches;let key=uid();const o=H('div'),box=H('div');
  const TS={requested:'طلب معلّق',sent:'في الطريق',received:'اتسلّم',rejected:'مرفوض',cancelled:'ملغي'};
  const brs=CACHE.br.filter(b=>b.active!==0);const fromS=sel(brs.map(b=>[b.id,b.name]),mine),toS=sel(brs.map(b=>[b.id,b.name]),(brs.filter(b=>b.id!==(mine||brs[0].id))[0]||{}).id);
  const dir=sel([['ask','أطلب أصناف من فرع آخر (أنا المستلِم)'],['send','أبعت أصناف لفرع آخر (أنا المُرسِل)']]);const other=sel(brs.filter(b=>b.id!==mine).map(b=>[b.id,b.name]));
  const rows=H('div'),addRow=()=>{const it=itemSel(),q=H('input',{type:'number',step:'any',min:0,placeholder:'الكمية','aria-label':'الكمية'});it.setAttribute('aria-label','الصنف');const r=H('div',{class:'row'},H('label',null,'الصنف',it),H('label',null,'الكمية',q),H('button',{class:'btn ghost sm',type:'button','aria-label':'شيل الصنف',onclick:()=>r.remove()},'×'));r._g=()=>({item_id:+it.value,qty:q.value});rows.append(r)};addRow();
  const nt=H('input',{placeholder:'ملاحظة (اختياري)','aria-label':'ملاحظة'});
  const pair=all?H('div',{class:'row'},H('label',null,'من فرع (المُرسِل)',fromS),H('label',null,'إلى فرع (المستلِم)',toS)):H('div',{class:'row'},H('label',null,'نوع الطلب',dir),H('label',null,'الفرع الآخر',other));
  const nmT=id=>(brs.find(x=>String(x.id)===String(id))||{}).name||'—';
  const sum=H('p',{class:'mut'});
  const updSum=()=>{sum.textContent=all?('التحويل من: '+nmT(fromS.value)+' → إلى: '+nmT(toS.value)):('الطلب من: '+nmT(other.value)+' → إلى: '+nmT(mine))};
  [fromS,toS,other].forEach(x=>x&&x.addEventListener('change',updSum));updSum();
  const form=H('div',{class:'card'},H('h2',null,'تحويل بين الفروع'),H('p',{class:'mut'},'الفرع المُرسِل يبعت، والفرع المستلِم يأكّد الاستلام. بيتطبع إذن لكل طرف.'),pair,sum,rows,H('button',{class:'btn ghost',type:'button',onclick:addRow},'+ صنف'),H('div',{class:'row'},H('label',null,'ملاحظة',nt)),H('button',{class:'btn',onclick:async e=>{e.target.disabled=true;try{let from,to;if(all){from=+fromS.value;to=+toS.value}else if(dir.value==='ask'){from=+other.value;to=mine}else{from=mine;to=+other.value}const lines=[...rows.children].map(r=>r._g());const r=await api('POST','/api/transfers',{idem:key,from,to,lines,note:nt.value});key=uid();msg(o,'تم تسجيل '+r.code,1);load()}catch(er){msg(o,er.message)}e.target.disabled=false}},'سجّل التحويل'),o);
  m.append(form,box);
  if(can('users')){const c=(await api('GET','/api/central')).enabled,cb=H('input',{type:'checkbox','aria-label':'تفعيل المخزن المركزي'});cb.checked=c;cb.addEventListener('change',async()=>{try{await api('POST','/api/central',{enabled:cb.checked});await lists();render()}catch(er){alert(er.message);cb.checked=!cb.checked}});m.append(H('div',{class:'card'},H('label',{class:'chk'},cb,' تفعيل المخزن المركزي (مقفول افتراضيًا. لما تفعّله يظهر كفرع في التحويلات)')))}
  async function load(){const L=await api('GET','/api/transfers');const priceCard=(t,Q)=>new Promise(res=>{const inputs=Q.lines.map(l=>H('input',{type:'number',step:'0.01',min:String(l.min_price),value:String(l.default_price),dir:'ltr',style:'width:110px',disabled:Q.can_set_price?null:'disabled','aria-label':'سعر التحويل '+l.name}));const tot=H('b',null,'');const calc=()=>{tot.textContent=money(Q.lines.reduce((s,l,i)=>s+l.qty*(+inputs[i].value||0),0))};inputs.forEach(i=>i.oninput=calc);calc();const err=H('p',{style:'color:#b00020',role:'alert'},'');const close=v=>{ov.remove();res(v)};
  const ok=H('button',{class:'btn'},'تأكيد وإرسال');ok.onclick=()=>{const prices=Q.lines.map((l,i)=>({item_id:l.item_id,price:+inputs[i].value}));const bad=Q.lines.findIndex((l,i)=>!(prices[i].price>0)||prices[i].price+1e-9<l.min_price);if(bad>=0){err.textContent='سعر '+Q.lines[bad].name+' لازم يكون '+Q.lines[bad].min_price+' أو أكتر (نص متوسط التكلفة). مينفعش أقل.';return}close(prices)};const no=H('button',{class:'btn ghost'},'رجوع');no.onclick=()=>close(null);
  const ov=H('div',{style:'position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:50;display:flex;align-items:center;justify-content:center;padding:12px',role:'dialog','aria-modal':'true'},H('div',{class:'card',style:'max-width:560px;width:100%;max-height:90vh;overflow:auto;background:#fff'},H('h2',null,'سعر التحويل · '+t.code),H('p',{class:'mut'},'السعر الافتراضي هو تكلفة الأصناف اللي هتتبعت فعلًا. صاحب الصلاحية يقدر يرفعه أو يخفضه، بس مش أقل من نص متوسط تكلفة الفرع. الفرع المستلم بيستلم الأصناف بالسعر ده، والتسجيل في الحسابات بيتم لما يأكد الاستلام.'+(Q.can_set_price?'':' صلاحيتك بالسعر الافتراضي بس.')),
    H('table',{style:'width:100%'},H('tr',null,['الصنف','الكمية','تكلفة الوحدة','أقل سعر','سعر الوحدة'].map(h=>H('th',null,h))),Q.lines.map((l,i)=>H('tr',null,H('td',null,l.name),H('td',null,n3(l.qty)+' '+l.unit),H('td',null,money(l.default_price)),H('td',null,money(l.min_price)),H('td',null,inputs[i])))),H('p',null,'إجمالي سعر التحويل: ',tot),err,H('div',{class:'row'},ok,no)));document.body.append(ov);inputs[0]&&inputs[0].focus()});
  const act=async(t,a)=>{let reason,prices,received;if(a==='receive'&&t.lines&&t.lines.length){const R=await new Promise(res=>{const ins=t.lines.map(l=>H('input',{type:'number',step:'any',min:'0',max:String(l.qty),value:String(l.qty),dir:'ltr',style:'width:110px','aria-label':'الكمية المستلمة '+l.name}));const why=H('input',{type:'text',maxlength:'150',placeholder:'سبب النقص',style:'width:100%;display:none'});const err=H('p',{style:'color:#b00020',role:'alert'},'');const sh=H('p',{class:'mut'},'');const upd=()=>{const s=t.lines.reduce((x,l,i)=>x+Math.max(0,l.qty-(+ins[i].value||0)),0);why.style.display=s>1e-9?'block':'none';sh.textContent=s>1e-9?'النقص ('+n3(s)+') هيرجع لمخزن المرسل بنفس تكلفته.':''};ins.forEach(x=>x.oninput=upd);const close=v=>{ov.remove();res(v)};
const ok=H('button',{class:'btn'},'تأكيد الاستلام');ok.onclick=()=>{const rec=t.lines.map((l,i)=>({item_id:l.item_id,qty:+ins[i].value,raw:ins[i].value}));const bad=rec.findIndex((x,i)=>x.raw===''||!(x.qty>=0)||x.qty>t.lines[i].qty);if(bad>=0){err.textContent='كمية '+t.lines[bad].name+' لازم تكون من صفر لحد '+t.lines[bad].qty;return}const short=rec.some((x,i)=>x.qty<t.lines[i].qty-1e-9);if(short&&why.value.trim().length<3){err.textContent='اكتب سبب النقص';return}if(rec.every(x=>x.qty===0)){err.textContent='لو مستلمتش حاجة استخدم رفض الاستلام';return}close({received:short?rec.map(x=>({item_id:x.item_id,qty:x.qty})):undefined,reason:short?why.value.trim():undefined})};const no=H('button',{class:'btn ghost'},'رجوع');no.onclick=()=>close(null);
const ov=H('div',{style:'position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:50;display:flex;align-items:center;justify-content:center;padding:12px',role:'dialog','aria-modal':'true'},H('div',{class:'card',style:'max-width:520px;width:100%;max-height:90vh;overflow:auto;background:#fff'},H('h2',null,'استلام التحويل · '+t.code),H('p',{class:'mut'},'اكتب الكمية اللي وصلت فعلًا. سيبها زي ما هي لو وصل كله.'),H('table',{style:'width:100%'},H('tr',null,['الصنف','المرسل','المستلم'].map(h=>H('th',null,h))),t.lines.map((l,i)=>H('tr',null,H('td',null,l.name),H('td',null,n3(l.qty)+' '+l.unit),H('td',null,ins[i])))),sh,why,err,H('div',{class:'row'},ok,no)));document.body.append(ov);ins[0]&&ins[0].focus()});if(!R)return;received=R.received;reason=R.reason}if(a==='send'&&$c()){try{const Q=await api('GET','/api/transfers/quote?id='+t.id);prices=await priceCard(t,Q);if(!prices)return}catch(er){alert(er.message);return}}if(a==='reject'||a==='cancel'){reason=prompt('اكتب السبب');if(!reason)return}try{await api('POST','/api/transfers/act',{id:t.id,action:a,reason,prices,received});load()}catch(er){alert(er.message)}};

    box.replaceChildren(H('div',{class:'card'},H('h2',null,'التحويلات'),L.length?H('div',{class:'sc'},H('table',null,H('tr',null,['الرقم','من','إلى','الأصناف','الحالة','إجراء'].map(h=>H('th',null,h))),L.map(t=>H('tr',null,H('td',null,t.code),H('td',null,t.from_name),H('td',null,t.to_name),H('td',null,t.lines.map(l=>l.name+' '+n3(l.qty)+' '+l.unit).join('، ')),H('td',null,TS[t.status]||t.status),H('td',{class:'tact'},
      t.can_send?H('button',{class:'btn',onclick:()=>act(t,'send')},'ابعت'):'',t.can_receive?H('button',{class:'btn',onclick:()=>act(t,'receive')},'استلمت'):'',t.can_reject?H('button',{class:'btn ghost',onclick:()=>act(t,'reject')},'ارفض'):'',t.can_cancel?H('button',{class:'btn ghost',onclick:()=>act(t,'cancel')},'إلغاء'):'',
      H('details',{class:'pmenu'},H('summary',{'aria-label':'طباعة '+t.code},icon('printer'),' طباعة'),H('button',{class:'btn ghost',onclick:()=>printSlip(t,'from')},'ورقة المُرسِل'),H('button',{class:'btn ghost',onclick:()=>printSlip(t,'to')},'ورقة المستلِم'))))))):H('p',{class:'mut'},'مفيش تحويلات لسه.')))}
  await load()},

async home(m){
  FCARDS={};
  try{const cd=await api('GET','/api/cards?days=30'+(fhDemoOn()?'&demo=1':''));(cd&&cd.cards||[]).forEach(c=>FCARDS[c.key]=c)}catch(e){}
  const [st,al,fd,tr,po]=await Promise.all([
    api('GET','/api/stock'+(fhDemoOn()?'':'?real=1')),api('GET','/api/alerts'+(fhDemoOn()?'':'?real=1')),api('GET','/api/moves?limit=300'),
    api('GET','/api/transfers').catch(()=>null),api('GET','/api/po').catch(()=>null)
  ]);
  const low=st.items.filter(i=>i.low&&!i.opening), opening=st.items.filter(i=>i.opening).length;
  const cats=[...new Set(st.items.map(i=>i.category).filter(Boolean))];
  const expired=st.items.filter(i=>i.expired_qty>0);
  const todayStr=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo'}).format(new Date());
  const tm=(fd||[]).filter(x=>String(x.ts).slice(0,10)===todayStr);
  const byKind={in:0,out:0,waste:0,count_adj:0};tm.forEach(x=>{if(byKind[x.kind]!==undefined)byKind[x.kind]++});
  const pendTr=(tr||[]).filter(t=>t.status==='requested'||t.status==='sent');
  const openPo=(po||[]).filter(p=>p.status==='open'||p.status==='partial');
  if((ME.temp_whs||[]).length)m.append(H('div',{class:'w2-card'},H('div',{class:'w2-ch'},H('span',{class:'w2-ic'},icon('users')),H('b',null,'وصول مؤقت (إعارة)')),H('p',{class:'w2-note'},'عندك وصول مؤقت لمخزن مستضيف لحد التاريخ المكتوب. اختار المخزن من فوق.'),...(ME.temp_whs||[]).map(t=>H('div',{class:'w2-lrow'},H('span',{class:'nm'},t.name),H('span',{class:'mt'},'لحد '+String(t.ends_at||'').slice(0,10))))));
  const hero=H('section',{class:'w2-card w2-hero'});
  hero.append(H('div',{class:'w2-ch'},H('span',{class:'w2-ic'},icon('stock')),H('b',null,'قيمة المخزون')));
  if($c()){const sv=(FCARDS.stockValue&&FCARDS.stockValue.value!=null)?FCARDS.stockValue.value:st.total_value;hero.append(H('div',{class:'big'},money(sv).replace(/\s*ج$/,''),H('span',{class:'u'},'ج.م')))}
  else{hero.append(H('div',{class:'big'},'غير متاح'),H('div',{class:'cap'},'صلاحيتك مش بتشمل التكاليف'))}
  {const s=srcLine('stockValue'),b=seedBadge('stockValue');if(s)hero.append(s);if(b)hero.append(b)}
  hero.append(H('div',{class:'cap'},'حركات اليوم حسب النوع'));
  const maxK=Math.max(1,byKind.in,byKind.out,byKind.waste,byKind.count_adj);
  const bars=H('div',{class:'w2-hbars'});
  [['in','استلام'],['out','صرف لفرع'],['waste','هالك'],['count_adj','تسوية جرد']].forEach(([k,lbl])=>{const v=byKind[k];bars.append(H('div',{class:'col'+(v===maxK&&v>0?' peak':'')},H('span',{class:'vv'},String(v)),H('div',{class:'b',style:'height:'+(14+Math.round((v/maxK)*64))+'px'}),H('span',{class:'lb'},lbl)))});
  hero.append(bars);
  const kpi=(label,val,ico,cls,key)=>{
    const cv=(FCARDS[key]&&FCARDS[key].value!=null)?String(FCARDS[key].value):val;
    const el=H('div',{class:'w2-kpi'+(cls?' '+cls:'')},H('div',{class:'k'},H('small',null,label),H('b',null,cv)),H('span',{class:'ki'},icon(ico)));
    const s=srcLine(key),b=seedBadge(key);if(s)el.append(s);if(b)el.append(b);return el};
  const grid=H('div',{class:'w2-home'});
  grid.append(hero,
    kpi('أصناف تحت الحد',String(low.length),'alerts',low.length?'warn':'','lowCount'),
    kpi('تنبيهات',String(al.count||0),'bell','','alertsCount'),
    kpi('عدد الأصناف',String(st.items.length),'stock','','itemsCount'),
    kpi('تحتاج رصيد افتتاحي',String(opening),'count','','openingCount'));
  grid.lastChild; // keep order
  m.append(grid);
  // ---- يحتاج قرارك ----
  const groups=[];
  groups.push({key:'stock',name:'المخزون',ico:'stock',status:(low.length?low.length+' صنف تحت الحد':'مفيش نواقص'),
    rows:low.slice(0,4).map(i=>({t:i.name+': الرصيد '+n3(i.qty)+' '+i.unit+' أقل من الحد '+n3(i.min_qty),sev:i.qty<=0?'u':'f',a:'اطلب',tab:'reorder'}))});
  groups.push({key:'transfer',name:'التحويلات',ico:'transfer',status:(tr===null?'غير متاح':(pendTr.length?pendTr.length+' طلب معلّق':'مفيش طلبات')),
    rows:tr===null?[{t:'غير متاح: مفيش بيانات تحويلات',sev:'f',a:'افتح',tab:'transfer'}]:pendTr.slice(0,3).map(t=>({t:(t.code||('#'+t.id))+' · '+t.from_name+' → '+t.to_name,sev:'f',a:'افتح',tab:'transfer'}))});
  groups.push({key:'po',name:'أوامر الشراء',ico:'po',status:(po===null?'غير متاح':(openPo.length?openPo.length+' أمر مفتوح':'مفيش أوامر مفتوحة')),
    rows:po===null?[{t:'غير متاح: مفيش بيانات أوامر شراء',sev:'f',a:'افتح',tab:'po'}]:openPo.slice(0,3).map(p=>{const lines=p.lines||[];const need=lines.reduce((a,l)=>a+(+l.qty||0),0),got=lines.reduce((a,l)=>a+(+l.received||0),0);return {t:'أمر #'+p.id+' · '+(p.supplier||'من غير مورد')+' · مستلم '+n3(got)+' من '+n3(need),sev:p.status==='partial'?'u':'f',a:'افتح',tab:'po'}})});
  groups.push({key:'expiry',name:'الصلاحية',ico:'waste',status:(expired.length?expired.length+' صنف منتهي':'مفيش منتهي'),
    rows:expired.slice(0,3).map(i=>({t:i.name+': '+n3(i.expired_qty)+' '+i.unit+' منتهي — سجّله هالك',sev:'u',a:'سجّل هالك',tab:'waste'}))});
  const syncAl=((al&&al.alerts)||[]).filter(a=>a.type==='sync');
  if(syncAl.length)groups.push({key:'sync',name:'الربط مع التكاليف',ico:'link',status:syncAl.length+' حركة محتاجة مراجعة',rows:syncAl.slice(0,3).map(a=>({t:a.text,sev:a.severity==='high'?'u':'f',a:'افتح',tab:'link'}))});
  const total=groups.reduce((a,g)=>a+g.rows.length,0),urg=groups.reduce((a,g)=>a+g.rows.filter(r=>r.sev==='u').length,0);
  const dec=H('section',{class:'w2-card'});
  const head=H('div',{class:'w2-dec-head'},H('span',{class:'cnt'},String(total)),H('b',null,'يحتاج قرارك'));
  const tabs=H('div',{class:'w2-tabs',style:'margin-inline-start:auto'});
  [['all','الكل '+total],['u','عاجل '+urg],['f','متابعة '+(total-urg)]].forEach(([k,l],i)=>tabs.append(H('button',{class:('on'),type:'button','data-f':k},l)));
  head.append(tabs);dec.append(head);
  const body=H('div');
  const paint=f=>{body.replaceChildren();let any=false;
    groups.forEach(g=>{const rows=g.rows.filter(r=>f==='all'||r.sev===f);if(!rows.length)return;any=true;
      const gh=H('div',{class:'w2-grp-h'},H('span',{class:'w2-ic'},icon(g.ico)),H('span',{class:'nm'},g.name),H('span',null,g.status),H('button',{class:'open',type:'button',onclick:()=>{TAB=g.key==='stock'?'stock':g.key==='transfer'?'transfer':g.key==='po'?'po':g.key==='sync'?'link':'waste';render()}},'افتح'));
      body.append(H('div',{class:'w2-grp'},gh,...rows.map(r=>H('div',{class:'w2-drow'},icon(g.ico),H('span',{class:'tx'},r.t),H('span',{class:'w2-tag '+(r.sev==='u'?'bad':'warn')},r.sev==='u'?'عاجل':'متابعة'),H('button',{class:'w2-btn',type:'button',onclick:()=>{TAB=r.tab;render()}},r.a))))) });
    if(!any)body.append(H('div',{class:'w2-empty'},icon('bell'),'مفيش بنود في التصنيف ده'));};
  tabs.querySelectorAll('button').forEach(b=>b.onclick=()=>{tabs.querySelectorAll('button').forEach(x=>x.classList.remove('on'));b.classList.add('on');paint(b.dataset.f)});
  paint('all');dec.append(body);
  // ---- آخر الحركات ----
  const mv=H('section',{class:'w2-card'},H('div',{class:'w2-ch'},H('span',{class:'w2-ic'},icon('moves')),H('b',null,'آخر الحركات')));
  const list=H('div',{class:'w2-list'});
  const K2={in:'استلام',out:'صرف لفرع',waste:'هالك',count_adj:'تسوية جرد'};
  (fd||[]).slice(0,6).forEach(x=>list.append(H('div',{class:'w2-lrow'},H('span',{class:'w2-tag '+(x.kind==='waste'?'bad':x.kind==='out'?'warn':'ok')},K2[x.kind]||x.kind),H('span',{class:'nm'},x.item),H('span',{class:'mt'},n3(x.qty)+' '+x.unit),H('span',{class:'mt'},x.branch||x.supplier||''),H('span',{class:'mt'},String(x.ts).slice(5,16).replace('T',' ')))));
  if(!(fd||[]).length)list.append(H('div',{class:'w2-empty'},icon('moves'),'مفيش حركات'));
  mv.append(list);
  m.append(H('div',{class:'w2-bottom'},dec,mv));
},
async stock(m){
  FCARDS={};
  try{const cd=await api('GET','/api/cards?days=30'+(fhDemoOn()?'&demo=1':''));(cd&&cd.cards||[]).forEach(c=>FCARDS[c.key]=c)}catch(e){}
  const st=await api('GET','/api/stock'+(fhDemoOn()?'':'?real=1'));const items=st.items||[];
  const cats=[...new Set(items.map(i=>i.category).filter(Boolean))];
  const low=items.filter(i=>i.low&&!i.opening), exp=items.filter(i=>i.expired_qty>0);
  let cat='',q='',page=0;const sel=new Set();const PER=12;
  const kpi=(label,val,ico,cls,key)=>{
    const cv=(FCARDS[key]&&FCARDS[key].value!=null)?String(FCARDS[key].value):val;
    const el=H('div',{class:'w2-kpi'+(cls?' '+cls:'')},H('div',{class:'k'},H('small',null,label),H('b',null,cv)),H('span',{class:'ki'},icon(ico)));
    const s=srcLine(key),b=seedBadge(key);if(s)el.append(s);if(b)el.append(b);return el};
  m.append(H('div',{class:'w2-kpis'},
    kpi('عدد الأصناف',String(items.length),'stock','','itemsCount'),
    kpi((FCARDS.lowCount&&FCARDS.lowCount.label)||'أصناف تحت الحد',String(low.length),'alerts',low.length?'warn':'','lowCount'),
    kpi('منتهي الصلاحية',String(exp.length),'waste',exp.length?'warn':'','expiredCount'),
    $c()?kpi('قيمة المخزون (ج.م)',money(st.total_value),'cost','','stockValue'):kpi('قيمة المخزون','غير متاح','cost','','stockValue')));
  const bar=H('div',{class:'w2-card',style:'display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:12px 14px'});
  const chips=H('div',{class:'w2-chips'});
  const drawChips=()=>{chips.replaceChildren();
    const all=H('button',{class:'w2-chip'+(cat===''?' on':''),type:'button'},'الكل ',H('b',null,String(items.length)));
    all.onclick=()=>{cat='';page=0;drawChips();draw()};chips.append(all);
    cats.forEach(c=>{const n=items.filter(i=>i.category===c).length;const b=H('button',{class:'w2-chip'+(cat===c?' on':''),type:'button'},c+' ',H('b',null,String(n)));b.onclick=()=>{cat=c;page=0;drawChips();draw()};chips.append(b)});};
  const search=H('input',{class:'w2-search',placeholder:'بحث بالاسم',type:'search','aria-label':'بحث بالاسم'});
  search.oninput=()=>{q=search.value.trim();page=0;draw()};
  bar.append(chips);
  if(can('item')){const nb=H('button',{class:'w2-btn gold',type:'button',onclick:()=>addItem()},icon('plus'),'صنف جديد');bar.append(H('div',{style:'margin-inline-start:auto;display:flex;gap:8px;align-items:center'},search,nb))}
  else bar.append(H('div',{style:'margin-inline-start:auto'},search));
  m.append(bar);
  const card=H('section',{class:'w2-card'});
  const selbar=H('div',{class:'w2-sel',hidden:'hidden'});
  const pager=H('div',{class:'w2-pager'});
  card.append(selbar);m.append(card);
  const draw=()=>{
    const rows=items.filter(i=>(!cat||i.category===cat)&&(!q||i.name.includes(q)));
    const pages=Math.max(1,Math.ceil(rows.length/PER));if(page>=pages)page=pages-1;
    const slice=rows.slice(page*PER,page*PER+PER);
    const heads=['','الصنف','الرصيد','الحد الأدنى',...($c()?['متوسط التكلفة','القيمة']:[]),'أقرب صلاحية','الحالة',''];
    const head=H('tr',null,...heads.map(h=>H('th',null,h)));
    const body=slice.map(i=>{
      const ck=H('input',{type:'checkbox','aria-label':'تحديد '+i.name});
      ck.checked=sel.has(i.id);ck.onchange=()=>{if(ck.checked)sel.add(i.id);else sel.delete(i.id);paintSel();tr.classList.toggle('sel',ck.checked)};
      const pct=i.min_qty>0?Math.min(100,Math.round((i.qty/(i.min_qty*1.5))*100)):0;
      const minCell=i.min_qty>0?H('div',{class:'w2-min'},H('div',{class:'bar'+(i.low?' low':'')},H('i',{style:'width:'+Math.max(4,pct)+'%'})),H('span',null,n3(i.min_qty))):H('span',{class:'w2-na',style:'font-size:var(--fh-fs-13)'},'الحد غير محدد');
      const state=H('span',null,i.low?H('span',{class:'w2-tag bad'},'ناقص'):H('span',{class:'w2-tag ok'},'متاح'),i.expired_qty?H('span',{class:'w2-tag bad',style:'margin-inline-start:4px'},'منتهي '+n3(i.expired_qty)):'');
      const edit=can('item')?H('button',{class:'w2-btn',type:'button',title:'تعديل',onclick:()=>editItem(i)},'تعديل'):H('span',null,'');
      const tr=H('tr',{class:sel.has(i.id)?'sel':''},
        H('td',{class:'c'},ck),
        H('td',null,H('b',null,i.name),H('span',{class:'sub'},i.category||'')),
        H('td',null,n3(i.qty)+' '+i.unit),
        H('td',null,minCell),
        ...($c()?[H('td',null,money(i.avg_cost)),H('td',null,money(i.value))]:[]),
        H('td',null,i.nearest_expiry||'—'),
        H('td',null,state),
        H('td',{class:'c'},edit));
      return tr});
    const tbl=H('div',{class:'w2-scroll'},H('table',{class:'w2-tbl'},H('thead',null,head),H('tbody',null,...body)));
    card.replaceChildren(selbar);
    if(!rows.length){card.append(H('div',{class:'w2-empty'},icon('stock'),'مفيش صنف بالاسم ده',H('button',{class:'w2-btn',type:'button',onclick:()=>{search.value='';q='';draw()}},'مسح البحث')))}
    else card.append(tbl,pager);
    pager.replaceChildren(
      H('span',null,'عرض '+rows.length+' من '+items.length),
      (()=>{const b=H('button',{type:'button','aria-label':'السابق',onclick:()=>{if(page>0){page--;draw()}}},'‹');b.disabled=page<=0;return b})(),
      H('span',null,(page+1)+' / '+pages),
      (()=>{const b=H('button',{type:'button','aria-label':'التالي',onclick:()=>{if(page<pages-1){page++;draw()}}},'›');b.disabled=page>=pages-1;return b})());
    paintSel();
  };
  const paintSel=()=>{const n=sel.size;selbar.hidden=n===0;
    if(n){selbar.replaceChildren(H('b',null,'محدد '+n),
      H('button',{class:'w2-btn',type:'button',onclick:()=>window.print()},icon('printer'),'اطبع'),
      H('button',{class:'w2-btn gold',type:'button',onclick:()=>{TAB='reorder';render()}},icon('cart'),'اطلب شراء'),
      H('button',{class:'w2-btn',type:'button','aria-label':'إلغاء التحديد',onclick:()=>{sel.clear();draw()}},'×'))}};
  const formBox=H('div');m.append(formBox);
  function closeForm(){formBox.replaceChildren()}
  function editItem(i){
    const nm=H('input',{value:i.name}),un=H('input',{value:i.unit}),mq=H('input',{type:'number',min:0,value:i.min_qty}),ct=H('input',{value:i.category,list:'catlist'}),dl=H('datalist',{id:'catlist'},cats.map(x=>H('option',{value:x}))),pe=H('input',{type:'checkbox',style:'width:auto'}),sd=H('input',{type:'number',min:1,value:i.shelf_days||''}),nt=H('input',{value:i.note||'',maxlength:200,placeholder:'وصف أو ملاحظة (اختياري)'}),im=H('input',{type:'file',accept:'image/png,image/jpeg,image/webp'}),rm=H('input',{type:'checkbox',style:'width:auto'}),o=H('div',{class:'w2-msg'});
    pe.checked=!!i.perishable;
    const shrink=f=>new Promise((ok,no)=>{const r=new FileReader();r.onerror=()=>no(new Error('مقدرتش أقرا الصورة'));r.onload=()=>{const g=new Image();g.onerror=()=>no(new Error('الملف مش صورة'));g.onload=()=>{const k=Math.min(1,480/Math.max(g.width,g.height)),c=document.createElement('canvas');c.width=Math.round(g.width*k);c.height=Math.round(g.height*k);c.getContext('2d').drawImage(g,0,0,c.width,c.height);ok(c.toDataURL('image/jpeg',0.8))};g.src=r.result};r.readAsDataURL(f)});
    formBox.replaceChildren(H('section',{class:'w2-card'},
      H('div',{class:'w2-ch'},H('span',{class:'w2-ic'},icon('stock')),H('b',null,'تعديل صنف: '+i.name)),
      H('div',{class:'w2-fields'},
        H('div',{class:'w2-field'},H('label',null,'الاسم'),nm),
        H('div',{class:'w2-field'},H('label',null,'الوحدة'),un),
        H('div',{class:'w2-field'},H('label',null,'حد أدنى'),mq),
        H('div',{class:'w2-field'},H('label',null,'التصنيف'),ct,dl),
        H('div',{class:'w2-field'},H('label',null,'سريع التلف'),pe),
        H('div',{class:'w2-field'},H('label',null,'مدة الصلاحية (أيام)'),sd),
        H('div',{class:'w2-field wide'},H('label',null,'وصف'),nt),
        H('div',{class:'w2-field'},H('label',null,'صورة'),im),
        i.has_img?H('div',{class:'w2-field'},H('label',null,'احذف الصورة الحالية'),rm):''),
      H('div',{style:'display:flex;gap:8px;margin-top:12px'},
        H('button',{class:'w2-btn go',type:'button',onclick:async()=>{try{const b={id:i.id,name:nm.value,unit:un.value,min_qty:mq.value,category:ct.value,perishable:pe.checked,shelf_days:sd.value,note:nt.value,remove_image:rm.checked};if(im.files[0])b.image_b64=await shrink(im.files[0]);await api('POST','/api/items',b);render()}catch(e){msg(o,e.message)}}},'حفظ'),
        H('button',{class:'w2-btn',type:'button',onclick:closeForm},'إلغاء')),
      o));
    formBox.scrollIntoView({behavior:'smooth',block:'center'});
  }
  function addItem(){
    const nm=H('input'),un=H('input',{placeholder:'كجم / لتر / قطعة'}),mq=H('input',{type:'number',min:0}),ct=H('input',{value:'جاف',list:'catlist0',placeholder:'اختار أو اكتب تصنيف'}),dl=H('datalist',{id:'catlist0'},['سمك','جاف','خضار','مخبوزات','تغليف',...cats].map(x=>H('option',{value:x}))),pe=H('input',{type:'checkbox',style:'width:auto'}),sd=H('input',{type:'number',min:1,placeholder:'أيام'}),o=H('div',{class:'w2-msg'});
    formBox.replaceChildren(H('section',{class:'w2-card'},
      H('div',{class:'w2-ch'},H('span',{class:'w2-ic'},icon('stock')),H('b',null,'صنف جديد')),
      H('div',{class:'w2-fields'},
        H('div',{class:'w2-field'},H('label',null,'الاسم'),nm),
        H('div',{class:'w2-field'},H('label',null,'الوحدة'),un),
        H('div',{class:'w2-field'},H('label',null,'حد أدنى'),mq),
        H('div',{class:'w2-field'},H('label',null,'التصنيف'),ct,dl),
        H('div',{class:'w2-field'},H('label',null,'سريع التلف'),pe),
        H('div',{class:'w2-field'},H('label',null,'مدة الصلاحية (أيام)'),sd)),
      H('div',{style:'display:flex;gap:8px;margin-top:12px'},
        H('button',{class:'w2-btn go',type:'button',onclick:async()=>{try{await api('POST','/api/items',{name:nm.value,unit:un.value,min_qty:mq.value,category:ct.value,perishable:pe.checked,shelf_days:sd.value});render()}catch(e){msg(o,e.message)}}},'إضافة'),
        H('button',{class:'w2-btn',type:'button',onclick:closeForm},'إلغاء')),
      o));
    formBox.scrollIntoView({behavior:'smooth',block:'center'});
  }
  drawChips();draw();
},
async receive(m){await lists();
  const it=itemSel(),qty=H('input',{type:'number',step:'any',min:0}),cost=H('input',{type:'number',step:'any',min:0}),su=sel([['','—']].concat(CACHE.sup.map(s=>[s.id,s.name]))),ex=H('input',{type:'text',dir:'ltr',inputmode:'numeric',maxlength:10,placeholder:'اختياري'}),tp=H('input',{type:'number',step:'0.1',placeholder:'°م'}),poN=H('input',{type:'text',value:'تلقائي',disabled:true,title:'بيتولّد برقم متسلسل لكل فرع'}),nt=H('input',{placeholder:'اختياري'}),o=H('div');
  let key=uid(),payV='credit';
  const PAYS2=[['credit','آجل'],['cash','نقدي'],['bank','بنك'],['wallet','محفظة']];
  const payRow=H('div',{class:'w2-pay'});
  const brs=CACHE.br.filter(b=>b.active!==0),mine=(CACHE.br.find(b=>b.slug===ME.branch)||{}).id,nm=id=>(brs.find(b=>String(b.id)===String(id))||{}).name||'—';
  const whS=ME.all_branches?sel([['','اختر المخزن']].concat(brs.map(b=>[b.id,b.name]))):sel([[mine||'',nm(mine)]]);
  const sItem=H('b'),sQty=H('b'),sPrice=H('b'),sPay=H('b'),sTot=H('b'),lastBox=H('div',{class:'w2-list'});
  const srow=(l,v)=>H('div',{class:'r'},H('span',null,l),v);
  const findI=()=>(CACHE.items||[]).find(i=>String(i.id)===String(it.value));
  const sum=()=>{const x=findI();sItem.textContent=x?x.name:'—';sQty.textContent=n3(qty.value||0)+' '+(x?x.unit:'');sPrice.textContent=money(cost.value||0);sPay.textContent=(PAYS2.find(p=>p[0]===payV)||['','—'])[1];sTot.textContent=money((+qty.value||0)*(+cost.value||0))};
  PAYS2.forEach(([v,l])=>{const b=H('button',{type:'button',class:v===payV?'on':''},l);b.onclick=()=>{payV=v;[...payRow.children].forEach(c=>c.classList.remove('on'));b.classList.add('on');sum()};payRow.append(b)});
  [qty,cost].forEach(el=>el.addEventListener('input',sum));it.addEventListener('change',sum);sum();
  const f=(l,el,wide)=>H('div',{class:'w2-field'+(wide?' wide':'')},H('label',null,l),el);
  async function loadLast(){try{const mv=await api('GET','/api/moves?kind=in&limit=5');lastBox.replaceChildren(...(mv.length?mv.map(x=>H('div',{class:'w2-lrow'},H('span',{class:'w2-tag ok'},'استلام'),H('span',{class:'nm'},x.item),H('span',{class:'mt'},n3(x.qty)+' '+x.unit),H('span',{class:'mt'},String(x.ts).slice(5,16).replace('T',' ')))):[H('div',{class:'w2-empty'},icon('receive'),'مفيش استلامات لسه')]))}catch{}}
  const btn=H('button',{class:'w2-btn go',type:'button'},icon('receive'),'استلام');
  const clr=H('button',{class:'w2-btn',type:'button'},'مسح');
  btn.onclick=async()=>{btn.disabled=true;try{const r=await api('POST','/api/receive',{idem:key,wh:+whS.value,pay:payV,item_id:+it.value,qty:qty.value,unit_cost:cost.value,supplier_id:su.value||undefined,expires_at:(ex.value||'').replace(/\//g,'-')||undefined,temp_c:tp.value===''?undefined:tp.value,note:nt.value});key=uid();msg(o,'تم الاستلام في '+nm(whS.value)+(r.po_code?' · أمر شراء '+r.po_code:'')+(r.flag?' · '+r.flag:'')+(r.expires_at?' · صلاحية '+r.expires_at:''),1);qty.value='';cost.value='';sum();loadLast()}catch(er){msg(o,er.message)}btn.disabled=false};
  clr.onclick=()=>{qty.value='';cost.value='';tp.value='';nt.value='';ex.value='';sum()};
  m.append(H('div',{class:'w2-split'},
    H('section',{class:'w2-card'},H('div',{class:'w2-ch'},H('span',{class:'w2-ic'},icon('receive')),H('b',null,'استلام بضاعة')),
      H('div',{class:'w2-form'},
        H('div',{class:'w2-sect'},H('div',{class:'h'},icon('stock'),'الصنف والكمية'),H('div',{class:'w2-fields'},f('المخزن المستلم',whS),f('الصنف',it),f('الكمية',qty),f('سعر الوحدة',cost))),
        H('div',{class:'w2-sect'},H('div',{class:'h'},icon('cart'),'المورد والدفع'),H('div',{class:'w2-fields'},f('المورد',su),f('أمر شراء',poN),f('تاريخ الصلاحية',ex),f('طريقة الدفع',payRow,true))),
        H('div',{class:'w2-sect'},H('div',{class:'h'},icon('alerts'),'الجودة'),H('div',{class:'w2-fields'},f('حرارة الاستلام °م',tp),f('ملاحظة',nt))),
        H('div',{style:'display:flex;gap:8px;align-items:center;margin-top:14px'},btn,clr,o))),
    H('div',{class:'w2-side-col'},
      H('section',{class:'w2-card'},H('div',{class:'w2-ch'},H('span',{class:'w2-ic'},icon('cost')),H('b',null,'ملخص الاستلام')),H('div',{class:'w2-sum'},srow('الصنف',sItem),srow('الكمية',sQty),srow('سعر الوحدة',sPrice),srow('الدفع',sPay),H('div',{class:'r tot'},H('span',null,'الإجمالي'),sTot))),
      H('section',{class:'w2-card'},H('div',{class:'w2-ch'},H('span',{class:'w2-ic'},icon('moves')),H('b',null,'آخر الاستلامات')),lastBox))));
  loadLast();},
async issue(m){await lists();const it=itemSel(),qty=H('input',{type:'number',step:'any',min:0}),nt=H('input'),o=H('div');let key=uid();const av=H('p',{class:'mut'});
  const brs=CACHE.br.filter(b=>b.active!==0),mine=(CACHE.br.find(b=>b.slug===ME.branch)||{}).id,nm=id=>(brs.find(b=>String(b.id)===String(id))||{}).name||'—';
  // v3.70: اللي مش all_branches يصرف لفرعه بس — نقل الخامات لفرع تاني بيتم من «تحويل بين الفروع» (الفرع المستلِم يأكّد)
  const br=sel((ME.all_branches?brs:brs.filter(b=>String(b.id)===String(mine))).map(b=>[b.id,b.name]));
  const whS=ME.all_branches?sel([['','اختر المخزن']].concat(brs.map(b=>[b.id,b.name]))):sel([[mine||'',nm(mine)]]);
  const line=H('p',{class:'mut'}),btn=H('button',{class:'btn'},'صرف');
  let st=[];
  const upd=()=>{line.textContent=whS.value?('هتصرف من: '+nm(whS.value)+' → إلى فرع: '+nm(br.value)):'اختر المخزن اللي هتصرف منه الأول';const s=st.find(x=>x.id==it.value);av.textContent=s?'المتاح في '+nm(whS.value)+': '+n3(s.qty)+' '+s.unit:'';btn.disabled=!whS.value||!it.value};
  const loadStock=async()=>{try{st=(await api('GET','/api/stock'+(whS.value?'?wh='+whS.value:''))).items||[]}catch(e){st=[]}upd()};
  whS.addEventListener('change',()=>{loadStock()});it.addEventListener('change',upd);br.addEventListener('change',upd);
  await loadStock();
  btn.onclick=async e=>{btn.disabled=true;try{const r=await api('POST','/api/issue',{idem:key,wh:+whS.value,item_id:+it.value,branch_id:+br.value,qty:qty.value,note:nt.value});key=uid();msg(o,'تم الصرف من '+nm(whS.value)+' إلى '+nm(br.value)+($c()?' · القيمة '+money(r.value):''),1);qty.value='';await loadStock()}catch(er){msg(o,er.message)}btn.disabled=false};
  m.append(H('div',{class:'card'},H('h2',null,'صرف لفرع (الأقدم صلاحية أولاً)'),ME.worker_issue_limit?H('p',{class:'mut'},'حد الصرف للموظف: '+money(ME.worker_issue_limit)+' للعملية'):'',H('p',{class:'mut'},ME.all_branches?'':'الصرف بيتسجّل لفرعك بس. نقل خامات لفرع تاني بيتم من «تحويل بين الفروع» عشان الفرع المستلِم يأكّد الاستلام.'),H('div',{class:'row'},H('label',null,'من مخزن',whS),H('label',null,'الصنف',it),H('label',null,'الفرع',br),H('label',null,'الكمية',qty),H('label',null,'ملاحظة',nt)),line,av,btn,o))},
async dayclose(m){await lists();const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo'}).format(new Date());if(ME.all_branches&&!WH){m.append(H('div',{class:'card'},H('h2',null,'إقفال اليوم'),H('p',{class:'mut'},'اختار الفرع من فوق الأول — إقفال اليوم بيتعمل لفرع واحد.')));return}const dt=H('input',{type:'text',dir:'ltr',value:today,maxlength:10,placeholder:'2026-12-03'}),box=H('div'),o=H('div');
  const wq=()=>ME.all_branches?{wh:WH}:{};
  const row=(l,k,v)=>H('tr',null,H('td',null,l),H('td',null,String(k.n)),H('td',null,n3(k.qty)),$c()?H('td',null,money(k.value)):null);
  async function load(){box.innerHTML='';let S;try{S=await api('GET','/api/day-close?date='+dt.value)}catch(er){box.append(H('div',{class:'err'},er.message));return}
    const rec=S.record,closed=rec&&rec.status==='closed',T=closed?rec.totals:S.live;
    const pill=H('span',{class:'pill '+(closed?'ok':'warn')},closed?'مقفول':(rec&&rec.status==='reopened'?'اتفتح تاني':'مش مقفول'));
    box.append(H('div',{class:'card'},H('h2',null,'إقفال يوم '+S.day+' ',pill),
      closed?H('p',null,'اتقفل بواسطة '+rec.closed_by+' · '+new Date(rec.closed_at).toLocaleString('en-GB',{timeZone:'Africa/Cairo'})+(rec.close_count>1?' · مرة رقم '+rec.close_count:'')):H('p',{class:'muted'},rec&&rec.status==='reopened'?'اتفتح بواسطة '+rec.reopened_by+' · السبب: '+rec.reopen_reason:'الأرقام دي لحد دلوقتي. اقفل اليوم لما تخلص الحركة.'),
      S.moves_after_close>0?H('div',{class:'warnbox'},'فيه '+S.moves_after_close+' حركة اتعملت بعد الإقفال ومش داخلة في الأرقام المقفولة. اطلب من المالك أو المدير العام يفتح اليوم ويقفله تاني.'):null,
      S.live.open_transfers>0?H('div',{class:'warnbox'},'فيه '+S.live.open_transfers+' تحويل لسه معلّق (مرسل ولسه مستلمش).'):null,
      H('table',null,H('thead',null,H('tr',null,H('th',null,'النوع'),H('th',null,'عدد'),H('th',null,'كمية'),$c()?H('th',null,'القيمة'):null)),
        H('tbody',null,row('استلام',T.moves.in),row('صرف لفرع',T.moves.out),row('هالك',T.moves.waste),row('تسوية جرد',T.moves.count_adj))),
      $c()?H('p',null,'قيمة المخزون وقت الإقفال: '+money(T.stock_value)):null,H('p',{class:'muted'},'أصناف تحت الحد الأدنى: '+T.low_items)));
    if(!closed&&can('dayclose')){const nt=H('input',{placeholder:'ملاحظة (اختياري)'});box.append(H('div',{class:'card'},H('label',null,'ملاحظة',nt),H('button',{class:'btn',onclick:async e=>{e.target.disabled=true;try{await api('POST','/api/day-close',{date:dt.value,note:nt.value,...wq()});msg(o,'اتقفل اليوم',1);await load()}catch(er){msg(o,er.message)}e.target.disabled=false}},'إقفال اليوم'),o))}
    if(closed&&can('dayreopen')){const rs=H('input',{placeholder:'سبب إعادة الفتح'});box.append(H('div',{class:'card'},H('label',null,'سبب إعادة الفتح (مطلوب)',rs),H('button',{class:'btn ghost',onclick:async e=>{if(!confirm('تفتح اليوم ده تاني؟ هيتسجل في السجل باسمك والسبب.'))return;e.target.disabled=true;try{await api('POST','/api/day-close/reopen',{date:dt.value,reason:rs.value,...wq()});msg(o,'اتفتح اليوم',1);await load()}catch(er){msg(o,er.message)}e.target.disabled=false}},'إعادة فتح اليوم'),o))}
    try{const Hh=await api('GET','/api/day-close/history');if(Hh.length)box.append(H('div',{class:'card'},H('h2',null,'آخر الأيام'),H('div',{class:'row'},...Hh.slice(0,14).map(x=>H('button',{class:'btn ghost',onclick:()=>{dt.value=x.day;load()}},x.day+(x.status==='closed'?' ✓':' ↺'))))))}catch{}}
  dt.onchange=load;m.append(H('div',{class:'card'},H('h2',null,'إقفال اليوم'),H('label',null,'اليوم',dt)),box);await load()},
async waste(m){await lists();const it=itemSel(),qty=H('input',{type:'number',step:'any',min:0}),rs=sel(['منتهي الصلاحية','تالف','حرارة عالية','كسر / وقع','تحضير','أخرى'].map(x=>[x,x])),nt=H('input'),o=H('div');let key=uid();
  const lots=await api('GET','/api/lots'+(fhDemoOn()?'':'?real=1'));
  const brs=CACHE.br.filter(b=>b.active!==0),mine=(CACHE.br.find(b=>b.slug===ME.branch)||{}).id,nmw=id=>(brs.find(b=>String(b.id)===String(id))||{}).name||'—';
  const whS=ME.all_branches?sel([['','اختر المخزن']].concat(brs.map(b=>[b.id,b.name]))):sel([[mine||'',nmw(mine)]]);
  const wline=H('p',{class:'mut'}),wbtn=H('button',{class:'btn'},'تسجيل');
  const updw=()=>{wline.textContent=whS.value?('هيتسجل الهالك من: '+nmw(whS.value)):'اختر المخزن اللي الهالك طالع منه';wbtn.disabled=!whS.value||!it.value};
  whS.addEventListener('change',updw);it.addEventListener('change',updw);updw();
  wbtn.onclick=async e=>{wbtn.disabled=true;try{const r=await api('POST','/api/waste',{idem:key,wh:+whS.value,item_id:+it.value,qty:qty.value,reason:rs.value,note:nt.value});key=uid();msg(o,'اتسجل هالك من '+nmw(whS.value)+' · '+money(r.value),1);qty.value=''}catch(er){msg(o,er.message)}wbtn.disabled=false};
  m.append(H('div',{class:'card'},H('h2',null,'تسجيل هالك'),H('div',{class:'row'},H('label',null,'من مخزن',whS),H('label',null,'الصنف',it),H('label',null,'الكمية',qty),H('label',null,'السبب',rs),H('label',null,'تفاصيل',nt)),wline,wbtn,o),
   H('div',{class:'card'},H('h2',null,'الدفعات حسب الصلاحية'),tbl(['#','الصنف','الكمية','تنتهي','حرارة','المورد'],lots.map(l=>[l.id,l.item,n3(l.qty)+' '+l.unit,l.expires_at?H('span',{class:l.expired?'neg':''},l.expires_at+(l.expired?' (منتهية)':'')):'-',l.temp_c??'-',l.supplier||'-']))))},
async count(m){await lists();const inputs={};const o=H('div'),res=H('div');
  const brs=CACHE.br.filter(b=>b.active!==0),mine=(CACHE.br.find(b=>b.slug===ME.branch)||{}).id,nmc=id=>(brs.find(b=>String(b.id)===String(id))||{}).name||'—';
  const whS=ME.all_branches?sel([['','اختر المخزن']].concat(brs.map(b=>[b.id,b.name]))):sel([[mine||'',nmc(mine)]]);
  const body=H('div'),note=H('p',{class:'mut'});
  const draw=async()=>{body.innerHTML='';inputs&&Object.keys(inputs).forEach(k=>delete inputs[k]);
    if(!whS.value){note.textContent='اختر المخزن اللي هتعدّه الأول';return}
    note.textContent='الجرد في: '+nmc(whS.value);
    const st=(await api('GET','/api/stock?wh='+whS.value+(fhDemoOn()?'':'&real=1'))).items;
    if(!st.length){body.append(H('p',{class:'mut'},'مفيش مخزون مسجل في المخزن ده'+(fhDemoOn()?'':' (الوضع المخفي بيعرض المخزون الحقيقي بس، ومفيش منه حاليًا)')+' — سجّل استلام الأول.'));return}
    body.append(tbl(['الصنف','في السيستم','الفعلي'],st.map(i=>{const x=H('input',{type:'number',step:'any',min:0,style:'width:110px','aria-label':'الكمية الفعلية: '+i.name});inputs[i.id]=x;return[i.name,n3(i.qty)+' '+i.unit,x]})),
      H('button',{class:'btn',onclick:async()=>{const counts=Object.entries(inputs).filter(([k,v])=>v.value!=='').map(([k,v])=>({item_id:+k,counted:v.value}));if(!counts.length)return msg(o,'اكتب كمية واحدة على الأقل');try{const r=await api('POST','/api/count',{wh:+whS.value,counts});msg(o,'اتسجل الجرد في '+nmc(whS.value)+' · إجمالي الفرق '+money(r.total_diff_cost),1);reloadHist();res.replaceChildren(tbl(['الصنف','السيستم','الفعلي','الفرق','قيمة الفرق'],r.rows.map(x=>[x.item,n3(x.system),n3(x.counted),H('span',{class:x.diff<0?'neg':x.diff>0?'warn':'pos'},n3(x.diff)),money(x.diff_cost)])))}catch(e){msg(o,e.message)}}},'حفظ الجرد'),o,res)};
  whS.addEventListener('change',draw);
  m.append(H('div',{class:'card'},H('h2',null,'جرد المخزن'),H('p',{class:'mut'},'اكتب الكمية الفعلية للأصناف اللي عدّيتها بس. الفرق بيتسجل ويتعدل الرصيد.'),H('div',{class:'row'},H('label',null,'المخزن',whS)),note,body));
  await draw();
  const histCard=H('div',{class:'card'});
  // v3.70: القايمة بتتحدث بعد الحفظ — قبل كده كانت بتتبني مرة واحدة وقت فتح الشاشة
  const reloadHist=async()=>{const h=await api('GET','/api/counts'+(fhDemoOn()?'':'?real=1'));
    histCard.replaceChildren(H('h2',null,'آخر عمليات الجرد'),h.length?tbl(['الوقت','الصنف','السيستم','الفعلي','الفرق','القيمة','بواسطة'],h.slice(0,30).map(x=>[fmtTs(x.ts),x.item,n3(x.system_qty),n3(x.counted_qty),n3(x.diff),money(x.diff_cost),x.user])):H('p',{class:'mut'},'مفيش عمليات جرد مسجلة لسه — أول جرد من الشاشة اللي فوق هيظهر هنا.'));};
  await reloadHist();
  m.append(histCard);
},  
async po(m){await lists();const pos=await api('GET','/api/po'+(fhDemoOn()?'':'?real=1'));
  if(!pos.length){m.append(H('div',{class:'card'},H('h2',null,'الموردين وأوامر الشراء'),H('p',{class:'mut'},'مفيش أوامر شراء مسجلة'+(fhDemoOn()?'':' في الوضع المخفي (بيظهر الحقيقي بس)')+'. الموردين المسجلين: '+CACHE.sup.length+'.')));return}
  let filter='all';
  const tabsBox=H('div',{class:'w2-tabs'}),tblBox=H('div',{class:'w2-scroll'}),o=H('div');
  const TABS=[['all','الكل'],['open','مفتوح'],['partial','جزئي'],['received','اتستلم'],['canceled','ملغي']];
  const cnt=k=>k==='all'?pos.length:pos.filter(p=>p.status===k).length;
  TABS.forEach(([k,l])=>{const b=H('button',{type:'button','data-k':k},l+' ',H('b',null,String(cnt(k))));b.onclick=()=>{filter=k;drawTbl()};tabsBox.append(b)});
  const pc=(rec,q)=>q>0?Math.min(100,Math.round(rec/q*100)):0;
  function drawTbl(){
    const list=pos.filter(p=>filter==='all'||p.status===filter);
    [...tabsBox.children].forEach(b=>b.classList.toggle('on',b.dataset.k===filter));
    if(!list.length){tblBox.replaceChildren(H('div',{class:'w2-empty'},icon('po'),'مفيش أوامر شراء في الحالة دي'));return}
    tblBox.replaceChildren(H('table',{class:'w2-tbl compact'},
      H('thead',null,H('tr',null,['#','المورد','الحالة','البنود (المستلم من المطلوب)','استحقاق',''].map(h=>H('th',null,h)))),
      H('tbody',null,...list.map(p=>H('tr',null,
        H('td',null,'#'+p.id),
        H('td',null,H('b',{style:'display:block;max-width:130px;overflow:hidden;text-overflow:ellipsis'},p.supplier),H('span',{class:'sub'},String(p.ts).slice(0,10))),
        H('td',null,H('span',{class:'w2-tag '+(p.status==='open'?'warn':p.status==='partial'?'gold':p.status==='received'?'ok':'mut')},PO[p.status]||p.status)),
        H('td',null,...p.lines.map(l=>H('div',{style:'display:flex;align-items:center;gap:6px;padding:2px 0;font-size:var(--fh-fs-13)'},H('span',{style:'min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis'},l.item),H('span',{dir:'ltr'},n3(l.received)+'/'+n3(l.qty)),H('div',{class:'w2-prog',style:'width:52px;flex:none'},H('i',{style:'width:'+pc(l.received,l.qty)+'%'}))))),
        H('td',null,p.due_date||'-'),
        H('td',null,can('po')&&['open','partial'].includes(p.status)?H('button',{class:'w2-btn',type:'button',style:'height:30px;padding:0 10px',onclick:async()=>{try{await api('POST','/api/po/cancel',{id:p.id});render()}catch(e){msg(o,e.message)}}},'إلغاء'):''))))));
  }
  const f=(l,el,wide)=>H('div',{class:'w2-field'+(wide?' wide':'')},H('label',null,l),el);
  const side=H('div',{class:'w2-side-col'});
  if(can('po')){
    const su=sel(CACHE.sup.map(s=>[s.id,s.name])),it=itemSel(),qty=H('input',{type:'number',step:'any',min:0}),pr=H('input',{type:'number',step:'any',min:0}),dd=H('input',{type:'text',dir:'ltr',inputmode:'numeric',maxlength:10,placeholder:'اختياري'});
    const sn=H('input'),sp=H('input'),stm=H('input',{type:'number',min:0,max:365,value:30}),o2=H('div');
    const supBox=H('section',{class:'w2-card',hidden:'hidden'},H('div',{class:'w2-ch'},H('span',{class:'w2-ic'},icon('users')),H('b',null,'مورد جديد')),
      H('div',{class:'w2-form'},H('div',{class:'w2-fields'},f('الاسم',sn),f('التليفون',sp),f('مهلة السداد (يوم)',stm))),
      H('div',{style:'display:flex;gap:8px;margin-top:12px'},H('button',{class:'w2-btn go',type:'button',onclick:async()=>{try{await api('POST','/api/suppliers',{name:sn.value,phone:sp.value,terms_days:stm.value});TAB='po';render()}catch(e){msg(o2,e.message)}}},'إضافة مورد'),o2));
    side.append(H('section',{class:'w2-card'},H('div',{class:'w2-ch'},H('span',{class:'w2-ic'},icon('plus')),H('b',null,'أمر شراء جديد')),
      H('div',{class:'w2-form'},H('div',{class:'w2-fields'},f('المورد',su),f('الصنف',it),f('الكمية',qty),f('السعر',pr),f('تاريخ الاستحقاق',dd,true))),
      H('div',{style:'display:flex;gap:8px;margin-top:12px'},
        H('button',{class:'w2-btn go',type:'button',onclick:async()=>{try{await api('POST','/api/po',{supplier_id:+su.value,due_date:(dd.value||'').replace(/\//g,'-')||undefined,lines:[{item_id:+it.value,qty:qty.value,price:pr.value}]});TAB='po';render()}catch(e){msg(o,e.message)}}},icon('po'),'إنشاء'),
        H('button',{class:'w2-btn gold',type:'button',onclick:()=>{supBox.hidden=!supBox.hidden}},icon('plus'),'مورد جديد')),o),supBox);
  }
  side.append(H('section',{class:'w2-card'},H('div',{class:'w2-ch'},H('span',{class:'w2-ic'},icon('users')),H('b',null,'الموردين')),
    H('div',{class:'w2-list'},...(CACHE.sup.length?CACHE.sup.map(s=>H('div',{class:'w2-lrow'},H('span',{class:'nm'},s.name),H('span',{class:'mt'},s.phone||'—'),H('span',{class:'mt'},(s.terms_days??30)+' يوم'))):[H('div',{class:'w2-empty'},icon('users'),'مفيش موردين')]))));
  m.append(H('div',{class:'w2-split'},
    H('section',{class:'w2-card'},H('div',{class:'w2-ch'},H('span',{class:'w2-ic'},icon('po')),H('b',null,'أوامر الشراء')),H('div',{style:'margin-bottom:10px'},tabsBox),tblBox,o),
    side));
  drawTbl();},
async reorder(m){await lists();const brs=CACHE.br;const slug=WH||(brs[0]&&brs[0].slug)||'';
  if(!slug){m.append(H('div',{class:'card'},H('p',{class:'mut'},'اختار الفرع من فوق الأول.')));return}
  const d=await api('GET','/api/reorder?wh='+encodeURIComponent(slug)+(fhDemoOn()?'':'&real=1'));const o=H('div');
  m.append(H('div',{class:'card'},H('h2',null,'إعادة الطلب · '+(d.wh_name||slug)),H('p',{class:'mut'},'الحد المطلوب لكل صنف في الفرع ده. عدّل الحد وبيتحفظ على طول، والمطلوب شراؤه بيتحسب من الرصيد الحالي.'),
    ME.all_branches&&!WH?H('div',{class:'warnbox'},'بتحسب لفرع '+(d.wh_name||slug)+' — تقدر تغيّر الفرع من فوق.'):'',o));
  if(!d.count){o.append(H('p',{class:'pos'},'مفيش أصناف ناقصة عن الحد المطلوب.'));return}
  if(!fhDemoOn()&&(d.items||[]).every(r=>!(r.qty>0))){o.append(H('p',{class:'mut'},'مفيش مخزون حقيقي — إعادة الطلب هتتظبط بعد أول استلام.'));return}
  for(const g of d.groups){const box=H('div',{class:'card'});
    const rows=g.lines.map(r=>{const inp=H('input',{type:'number',min:0,step:'any',value:r.par,style:'max-width:110px'});
      inp.onchange=async()=>{try{await api('POST','/api/par',{item_id:r.item_id,par_qty:inp.value,wh:d.wh});TAB='reorder';render()}catch(e){msg(o,e.message)}};
      const ck=H('input',{type:'checkbox',checked:true,value:String(r.item_id)});
      return {r,ck,row:[H('span',null,r.name),n3(r.qty)+' '+r.unit,inp,n3(r.suggest)+' '+r.unit,$c()?money(r.last_price):'-',$c()?money(r.suggest*r.last_price):'-',ck]}});
    box.append(H('h2',null,'المورد: '+g.supplier),tbl(['الصنف','الرصيد','الحد المطلوب','المطلوب شراؤه','آخر سعر','القيمة',''],rows.map(x=>x.row)));
    if(can('po')&&g.supplier_id)box.append(H('button',{class:'btn',onclick:async()=>{const lines=rows.filter(x=>x.ck.checked).map(x=>({item_id:x.r.item_id,qty:x.r.suggest,price:x.r.last_price}));
      if(!lines.length)return msg(o,'اختار بند واحد على الأقل',0);
      try{await api('POST','/api/po',{supplier_id:g.supplier_id,lines,wh:d.wh,note:'إعادة طلب'});TAB='reorder';render()}catch(e){msg(o,e.message)}}},'أنشئ أمر شراء ('+g.lines.length+' بند)'));
    else box.append(H('p',{class:'mut'},'الصنف اتشرى قبل كده من غير مورد مسجل — اعمل أمر الشراء من صفحة الموردين.'));
    o.append(box)}
},
async moves(m){const mv=await api('GET','/api/moves?limit=200');m.append(H('div',{class:'card'},H('h2',null,'كل الحركات'),tbl(['الوقت','النوع','الصنف','الكمية',...($c()?['التكلفة']:[]),'فرع/مورد','السبب','بواسطة'],mv.map(x=>[x.ts.slice(5,16).replace('T',' '),KIND[x.kind]||x.kind,x.item,n3(x.qty)+' '+x.unit,...($c()?[money(x.qty*x.unit_cost)]:[]),x.branch||x.supplier||'-',x.reason||'',x.user]),i=>openTrace(mv[i].id))))},
async alerts(m){const a=await api('GET','/api/alerts');m.append(H('div',{class:'card'},H('h2',null,'التنبيهات ('+a.count+')'),a.alerts.length?a.alerts.map(x=>H('div',{class:'alert '+(x.severity==='high'?'high':'')},x.text)):H('p',{class:'pos'},'مفيش تنبيهات')))},
async link(m){
  const [o,lk]=await Promise.all([api('GET','/api/outbox'),api('GET','/api/link/pending').catch(()=>null)]);
  const bs=await api('GET','/api/branch-stock');
  const pend=(lk&&lk.pending)||[];
  const copy=async c=>{try{await navigator.clipboard.writeText(String(c))}catch{}};
  const codeRow=r=>H('tr',null,
    H('td',null,String(r.client_name||r.client||'تطبيق')),
    H('td',null,'جهاز على نفس الشبكة'),
    H('td',null,H('b',{dir:'ltr',style:'font-size:var(--fh-fs-20);letter-spacing:4px;display:block'},String(r.code||''))),
    H('td',null,H('button',{class:'btn sec',onclick:()=>copy(r.code)},'نسخ الكود'),H('button',{class:'btn sec',onclick:async()=>{await api('POST','/api/link/cancel',{request_id:r.request_id});render()}},'إلغاء')));
  const pendCard=H('div',{class:'card'},
    H('h2',null,'كود الربط'),
    H('p',null,'لو تطبيق تاني طلب يربط نفسه بالمخزن، كوده هيظهر هنا. اكتب الكود في شاشة «ربط التطبيقات» في التطبيق اللي طلبه. الكود صلاحيته 10 دقايق ولمرة واحدة.'),
    pend.length?H('table',null,H('tr',null,H('th',null,'التطبيق'),H('th',null,'من'),H('th',null,'الكود'),H('th',null,'')),pend.map(codeRow)):H('p',{class:'mut'},'مفيش طلبات ربط مستنية دلوقتي. لو تطبيق على جهاز تاني طلب ربط، كوده هيظهر هنا.'));
  const outCard=H('div',{class:'card'},
    H('h2',null,'الربط مع تطبيق التكاليف'),
    H('p',null,o.configured?'متوصل · صرف للفروع بيتبعت تلقائي':'مش متوصل — اربط التطبيق من شاشة «ربط التطبيقات» في تطبيق التكاليف'),
    H('p',null,'مستني: '+o.pending+' · اتبعت: '+o.sent),
    H('button',{class:'btn sec',onclick:async()=>{await api('POST','/api/outbox/retry',{});render()}},'إعادة المحاولة'),
    tbl(['الحدث','الحالة','محاولات','آخر خطأ'],o.last.map(x=>[x.event_id,x.status,x.tries,x.last_error||''])));
  const bsCard=H('div',{class:'card'},H('h2',null,'رصيد الفروع (من التكاليف، قراءة فقط)'),bs.live?tbl(['الصنف',...bs.items[0].branches.map(b=>b.branch)],bs.items.map(it=>[it.item,...it.branches.map(b=>n3(b.qty))])):H('p',{class:'mut'},bs.note));
  m.append(pendCard,outCard,bsCard);
},
async users(m){const us=await api('GET','/api/users');const un=H('input'),nm=H('input'),pw=H('input',{type:'password'}),rl=sel([['worker','موظف مخزن'],['storekeeper','أمين مخزن'],['viewer','مراجع'],['general_manager','مدير عام (كل الفروع)']]),bs=await api('GET','/api/branches'),brs=sel(bs.map(b=>[b.slug,b.name])),o=H('div');
  m.append(H('div',{class:'card'},H('h2',null,'مستخدم جديد'),H('div',{class:'row'},H('label',null,'اسم الدخول',un),H('label',null,'الاسم',nm),H('label',null,'كلمة سر مؤقتة',pw),H('label',null,'الدور',rl),H('label',null,'الفرع (للمدير العام لا ينطبق)',brs)),H('button',{class:'btn',onclick:async()=>{try{await api('POST','/api/users',{username:un.value,name:nm.value,password:pw.value,role:rl.value,branch:brs.value});TAB='users';render()}catch(e){msg(o,e.message)}}},'إنشاء'),o),
   H('div',{class:'card'},H('h2',null,'المستخدمين'),tbl(['الدخول','الاسم','الدور','الفرع','الحالة',''],us.map(u=>[u.username,u.name,{owner:'المالك',general_manager:'مدير عام',storekeeper:'أمين مخزن',worker:'موظف مخزن',viewer:'مراجع'}[u.role],(bs.find(b=>b.slug===u.branch)||{}).name||(u.role==='owner'||u.role==='general_manager'?'كل الفروع':'-'),u.active?'نشط':'موقوف',u.role!=='owner'?H('button',{class:'btn sm sec',onclick:async()=>{await api('POST','/api/users/update',{id:u.id,active:!u.active});render()}},u.active?'إيقاف':'تفعيل'):'']))))},
async roles(m){const d=await api('GET','/api/roles');m.append(H('div',{class:'card'},H('h2',null,'صلاحيات الأدوار'),H('p',null,'اختار لكل دور اللي يقدر يعمله. المالك ثابت وبيقدر على كل حاجة. أي صلاحية حساسة هتتسأل عليها قبل الحفظ وبتتسجل في السجل.')),...Object.keys(d.roles).filter(r=>r!==d.you).map(r=>{const boxes=Object.entries(d.perms).map(([k,v])=>{const c=H('input',{type:'checkbox'});c.value=k;c.checked=d.grants[r].includes(k);if(k==='view')c.disabled=true;return [c,H('label',{class:'chk'},c,' '+v)]});const o=H('div');return H('div',{class:'card'},H('h2',null,d.roles[r]),H('div',{class:'row'},...boxes.map(x=>x[1])),H('button',{class:'btn',onclick:async()=>{const perms=boxes.filter(x=>x[0].checked).map(x=>x[0].value);try{try{await api('POST','/api/roles',{role:r,perms})}catch(e){if(e.code==='confirm_required'||/تكمّل/.test(e.message)){if(!confirm(e.message))return;await api('POST','/api/roles',{role:r,perms,confirm:true})}else throw e}msg(o,'اتحفظ')}catch(e){msg(o,e.message)}}},'حفظ'),o)}))},
async backup(m){const f=H('input',{type:'file',accept:'.db'}),ok=H('input',{dir:'ltr',autocomplete:'off',placeholder:'RESTORE'}),box=H('div');
  const go=H('button',{class:'btn'},'استرجاع النسخة');go.onclick=async()=>{if(!f.files[0])return msg(box,'اختار ملف النسخة الأول',0);if(ok.value.trim()!=='RESTORE')return msg(box,'اكتب RESTORE للتأكيد',0);const HH={'x-requested-with':'warehouse-app','x-confirm-restore':'RESTORE'};const pr=await fetch('/api/backup/restore?dry_run=1',{method:'POST',credentials:'same-origin',headers:HH,body:f.files[0]});const pdj=await pr.json().catch(()=>({}));if(!pr.ok)return msg(box,pdj.error||'حصل خطأ',0);if(!confirm(pdj.message+'\n\nهيتاخد نسخة أمان قبل الاسترجاع. تكمّل؟'))return;if(pdj.older&&!confirm('تحذير: النسخة دي أقدم من القاعدة الحالية وهتمسح حركات أحدث منها. متأكد إنك عايز ترجّع نسخة أقدم؟'))return;const r=await fetch('/api/backup/restore'+(pdj.older?'?allow_older=yes':''),{method:'POST',credentials:'same-origin',headers:HH,body:f.files[0]});const d=await r.json().catch(()=>({}));msg(box,r.ok?(d.note||'النسخة جاهزة، أعد تشغيل البرنامج'):(d.error||'حصل خطأ'),r.ok)};
  m.append(H('div',{class:'card'},H('h2',null,'نسخة احتياطية'),H('p',{class:'muted'},'نزّل نسخة من كل بيانات المخزن، أو ارجع لنسخة قديمة. الاسترجاع بياخد نسخة أمان من الحالي الأول، وبيتطبق لما تقفل البرنامج وتفتحه تاني.'),H('div',{class:'row'},H('a',{class:'btn',href:'/api/backup',download:''},'تنزيل نسخة احتياطية')),H('div',{class:'row'},H('label',null,'ملف نسخة للاسترجاع',f),H('label',null,'اكتب RESTORE للتأكيد',ok)),H('div',{class:'row'},go),box))},
async settings(m){const d=await api('GET','/api/settings'),box=H('div'),inp={};
  const sel=H('select',{id:'valm'},H('option',{value:'average'},'متوسط التكلفة (الافتراضي)'),H('option',{value:'lot'},'تكلفة الدفعة اللي اتسحب منها'));sel.value=d.settings.valuation_method;
  const rows=[H('label',null,d.labels.valuation_method,sel)];
  for(const k of Object.keys(d.settings)){if(k==='valuation_method')continue;inp[k]=H('input',{type:'number',dir:'ltr',step:'any',value:d.settings[k]});rows.push(H('label',null,d.labels[k],inp[k]))}
  const save=H('button',{class:'btn'},'حفظ');save.onclick=async()=>{try{const b={valuation_method:sel.value};for(const k in inp)b[k]=String(inp[k].value);await api('POST','/api/settings',b);msg(box,'اتحفظ وبيتسجل في السجل بمين غيّر والقيمة قبل وبعد',1)}catch(e){msg(box,e.message||'مش اتحفظ',0)}};
  m.append(H('div',{class:'card'},H('h2',null,'إعدادات التشغيل'),H('p',{class:'muted'},'الإدارة العليا بس هي اللي بتغيّر. كل تغيير بيتسجل في السجل. إعدادات الدخول والجلسة تشدّد بس: في حدود دنيا في الكود مينفعش النزول تحتها.'),...rows,save,box));m.append(await featuresCard());
  try{const ds=await api('GET','/api/demo/status');
    if(ME&&ME.role==='owner'){const dbox=H('div'),ph=H('input',{placeholder:ds.phrase,dir:'rtl'});
      const go2=H('button',{class:'btn'},'امسح البيانات التجريبية');
      go2.onclick=async()=>{try{const r=await api('POST','/api/demo/clear',{confirm:ph.value});const n=Object.values(r.removed||{}).reduce((x,y)=>x+y,0);msg(dbox,'اتمسح '+n+' سجل، ونسخة أمان اتحفظت قبل المسح: '+r.backup,1);setTimeout(()=>location.reload(),1500)}catch(e){msg(dbox,e.message||'مش اتمسح',0)}};
      m.append(H('div',{class:'card'},H('h2',null,'بيانات العرض'),H('p',{class:'muted'},'لو الأرقام اللي في البرنامج أرقام عرض، امسحها قبل ما تشغّل المخزن بجد. المسح بيشيل دفعات المخزون والحركات وأوامر الشراء والموردين التجريبيين، وبيسيب الأصناف والفروع والمستخدمين، وبياخد نسخة احتياطية الأول.'),H('label',null,'اكتب للتأكيد: '+ds.phrase,ph),go2,dbox))}
  }catch(e){}
},
async audit(m){const a=await api('GET','/api/audit');m.append(H('div',{class:'card'},H('h2',null,'سجل العمليات'),tbl(['الوقت','المستخدم','الدور','العملية','تفاصيل'],a.map(x=>[x.ts.slice(5,16).replace('T',' '),auAr(x.user,AU_U),auAr(x.role,AU_R),auAr(x.action,AU_A),auDet(x.detail)]))))}
};

/* عرض سجل العمليات بالعربي: ترجمة عرض فقط، البيانات المخزّنة زي ما هي */
const AU_A={login:'تسجيل دخول',login_fail:'محاولة دخول فاشلة',sso_provision:'إنشاء حساب من الدخول الموحّد',receive:'استلام',issue:'صرف',rejected:'اتّرفض',po_create:'إنشاء أمر شراء',transfer_request:'طلب تحويل',setup_first_run:'إعداد أول تشغيل'};
const AU_R={owner:'المالك',worker:'موظف',admin:'مدير',manager:'مدير',cashier:'كاشير',engineer:'مهندس'};
const AU_U={owner:'المالك',engineer:'المهندس',cashier:'الكاشير'};
const AU_K={item:'الصنف',qty:'الكمية',po:'أمر الشراء',flag:'علامة',branch:'الفرع',id:'الرقم',lines:'الأسطر',code:'الرقم',from:'من',to:'إلى',store:'المخزن'};
function auAr(v,m){if(v==null||v==='')return v;if(m[v])return m[v];return /^[A-Za-z0-9_-]+$/.test(String(v))&&m===AU_U?'موظف':v}
function auDet(d){if(!d)return d;const t=String(d);if(t[0]==='{'){try{const o=JSON.parse(t);return Object.keys(o).map(k=>(AU_K[k]||'بيان')+': '+(o[k]==null?'—':o[k])).join(' · ')}catch(e){}}return t.replace('/api/issue','صرف').replace('/api/receive','استلام').replace('/api/transfer','تحويل')}
const KIND={in:'استلام',out:'صرف لفرع',waste:'هالك',count_adj:'تسوية جرد'},PO={open:'مفتوح',partial:'جزئي',received:'اتستلم',canceled:'ملغي'};
function assistantUI(){if(document.getElementById('asb'))return;const log=H('div',{class:'al'}),inp=H('input',{placeholder:'اسأل عن المخزون...'}),box=H('div',{id:'asbox'});
  const add=(t,me)=>{log.append(H('div',{class:'am '+(me?'me':'bot')},t));log.scrollTop=log.scrollHeight};
  const ask=async(q0)=>{const v=(q0||inp.value).trim();if(!v)return;inp.value='';add(v,1);try{const r=await api('POST','/api/assistant',{q:v});add(r.answer)}catch(e){add('⚠ '+e.message)}};inp.addEventListener('keydown',e=>e.key==='Enter'&&ask());
  const chips=can('cost')?['إيه النواقص؟','قيمة المخزن','هالك الشهر','أوامر الشراء المفتوحة']:['إيه النواقص؟','إيه اللي هيخلص صلاحيته؟','حركاتي النهارده'];
  box.append(H('div',{class:'ah'},H('img',{src:'logo.png',alt:''}),H('div',null,H('b',null,'✦ مساعد المخزن'),H('small',null,'بيرد من أرقام المخزن الحية · بيانات العرض تجريبية'))),log,H('div',{class:'ac'},chips.map(c=>H('button',{onclick:()=>ask(c)},c))),H('div',{class:'af'},inp,H('button',{onclick:()=>ask()},'إرسال')));add('أهلاً! اسألني: النواقص، رصيد صنف، الصلاحيات، الهالك، الصرف للفروع.');
  document.body.append(box,H('button',{id:'asb',title:'المساعد','data-ai-open':'1',style:'display:none',onclick:()=>{box.style.display=box.style.display==='flex'?'none':'flex'}},'✦'))}
(async()=>{try{const s0=await api('GET','/api/setup/status');if(s0&&s0.needs_setup){SETUP=s0;render();return}}catch{}try{ME=await api('GET','/api/me')}catch{ME=null}render()})();

/* dark theme uses the dark logo (same behaviour as the other Nour El Bahr apps) */
(function(){function f(){var t=document.documentElement.getAttribute('data-theme');var w=t==='dark'?'logo-dark.png':'logo.png';document.querySelectorAll('img[src="logo.png"],img[src="logo-dark.png"]').forEach(function(i){if(i.getAttribute('src')!==w)i.setAttribute('src',w)})}new MutationObserver(f).observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['data-theme']});f()})();
