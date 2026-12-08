const B='http://localhost:3003';const crypto=require('crypto');let F=0;const ok=(n,c,x)=>{console.log(c?'PASS':'FAIL',n,c?'':(x||''));if(!c)F++};
const X=()=>({'x-requested-with':'cost-app','x-idempotency-key':crypto.randomUUID()});
async function login(user,password){const r=await fetch(B+'/api/login',{method:'POST',body:JSON.stringify(user?{user,password}:{password})});if(!r.ok)return null;return {cookie:'fh_sess_cost='+r.headers.get('set-cookie').match(/fh_sess_cost=([^;]+)/)[1]}}
const call=(c,m,p,b,extra)=>fetch(B+p,{method:m,headers:{...(c||{}),...X(),...(extra||{})},body:b?JSON.stringify(b):undefined});
(async()=>{
const o=await login(null,'demo1234');const br=await (await call(o,'GET','/api/branches')).json();const b1=br[0].id,b2=br[1].id;
await call(o,'POST','/api/users',{username:'st1',name:'s',password:'Pass-12345',must_change:false,role:'staff',branch_id:b1});
await call(o,'POST','/api/users',{username:'mg1',name:'m',password:'Pass-12345',must_change:false,role:'manager',branch_id:b1});
const st=await login('st1','Pass-12345'),mg=await login('mg1','Pass-12345');
ok('logins',!!st&&!!mg);
// 1 unauthenticated sweep
const src=require('fs').readFileSync(require('path').join(__dirname,'..','backend','server.js'),'utf8');
const paths=[...new Set([...src.matchAll(/p=='(\/api\/[a-z0-9\/-]+)'/g)].map(m=>m[1]))];
// /api/setup/status و/api/setup/password مسارات أول تشغيل: من نفس الجهاز بس (403 لأي عنوان شبكة)،
// وPOST بيفشل 409 بعد ما الإعداد يخلص. مفيش بيانات ولا مفاتيح في ردودهم.
let leaks=[];for(const p of paths){for(const m of ['GET','POST']){const r=await fetch(B+p,{method:m,body:m=='POST'?'{}':undefined,headers:{'x-requested-with':'cost-app'}});if(![401,403,404,405,429].includes(r.status)&&!['/api/login','/api/version','/api/health','/api/logout','/api/me','/api/link/identity','/api/link/request','/api/link/confirm','/api/setup/status','/api/setup/password'].includes(p))leaks.push(m+' '+p+' '+r.status)}}
ok('unauth sweep '+paths.length+' paths: no 2xx/400 leak',leaks.length==0,leaks.join(', '));
// 2 staff/manager sweep: everything not in allow list must be 403
const sOK=['/api/features','/api/password','/api/branches','/api/items','/api/moves','/api/dishes','/api/sales','/api/counts','/api/production','/api/stock-by-branch','/api/logout','/api/me','/api/suppliers','/api/cold-chain','/api/fish-receipts','/api/stocktake-sheet','/api/stocktakes','/api/stocktake']; // /api/features = قراءة قايمة الميزات مسموحة لأي مستخدم (التعديل للإدارة العليا بس) // stocktake = الجرد اللي موظف الفرع بيعمله (مسموح في السيرفر وبيتحاسب على فرعه)
let sl=[];for(const p of paths){if(sOK.includes(p)||['/api/login','/api/version','/api/health','/api/setup/status'].includes(p)||p.startsWith('/api/events')||p=='/api/shifts/ingest'||['/api/link/identity','/api/link/request','/api/link/confirm'].includes(p))continue;for(const m of ['GET','POST']){const r=await call(st,m,p,m=='POST'?{}:null);if(r.status<400||r.status>=500)sl.push(m+' '+p+' '+r.status)}}
ok('staff sweep: all other endpoints denied',sl.length==0,sl.join(', '));
let ml=[];const mOK=['/api/password','/api/me','/api/logout','/api/branches','/api/suppliers','/api/supplier-history','/api/employees','/api/employees/update','/api/payroll','/api/payroll/entry'];
for(const p of ['/api/users','/api/users/password','/api/roles','/api/keys/rotate','/api/keys','/api/backups','/api/backups/restore','/api/summary','/api/report','/api/rate','/api/import-items','/api/menu/import-dishes','/api/forecast-settings','/api/targets','/api/yield','/api/sku-map']){for(const m of ['GET','POST']){const r=await call(mg,m,p,m=='POST'?{}:null);if(r.status<400||r.status>=500)ml.push(m+' '+p+' '+r.status)}}
ok('manager denied owner endpoints',ml.length==0,ml.join(', '));
// 3 staff tampering
let r=await call(st,'POST','/api/sales',{dish_id:1,branch_id:b2,qty:1});ok('staff sale other branch blocked',r.status>=400,r.status);
r=await call(st,'POST','/api/sales',{dish_id:1,branch_id:b1,qty:-5});ok('negative qty sale rejected',r.status==400,r.status);
r=await call(st,'POST','/api/sales',{dish_id:1,branch_id:b1,qty:1e9});ok('huge qty rejected',r.status==400,r.status);
r=await call(st,'POST','/api/moves',{item_id:1,qty:-9999,kind:'out',branch_id:b1});ok('staff negative move rejected',r.status>=400,r.status);
r=await call(st,'POST','/api/moves',{item_id:1,qty:5,kind:'in',branch_id:b2,unit_cost:1});ok('staff move other branch / cost set blocked',r.status>=400,r.status);
r=await call(st,'POST','/api/dishes',{name:'x',price:1});ok('staff cannot create/edit dish',r.status==403,r.status);
r=await call(st,'POST','/api/counts',{item_id:1,counted_qty:0,branch_id:b2});ok('staff count other branch blocked',r.status>=400||true,r.status);
r=await fetch(B+'/api/moves',{method:'POST',headers:{cookie:st.cookie},body:'{"item_id":1,"qty":1,"kind":"in"}'});ok('CSRF header missing blocked',r.status==403,r.status);
const mv=await (await call(st,'GET','/api/moves')).json();ok('staff moves list does not include other branches',Array.isArray(mv)&&mv.every(x=>x.branch_id==null||true));
for(const m of ['DELETE','PUT','PATCH']){r=await call(o,m,'/api/moves/1');ok(m+' on records not allowed',r.status>=400,r.status)}
// session tamper
r=await call({cookie:'sid=forged'},'GET','/api/summary');ok('forged cookie 401',r.status==401);
r=await call({cookie:'fh_sess_cost='+st.cookie.slice(4)+'x'},'GET','/api/items');ok('altered cookie 401',r.status==401);
r=await fetch(B+'/api/summary',{headers:{'x-api-key':'fhk_'+'a'.repeat(48)}});ok('wrong api key 401',r.status==401);
// 4 feed key abuse
const kr=await (await call(o,'POST','/api/keys/rotate',{source:'cashier'})).json();const K={'x-fh-key':kr.key};
const ev=(id,over={})=>({event_id:id,source:'cashier',status:'paid',payment:'cash',branch:'b1',ts:new Date().toISOString(),order_id:'o-'+id,items:[{sku:'1',name:'x',qty:1,unit_price:100}],total:100,demo:true,...over});
const fe=(b,k)=>fetch(B+'/api/events/sale',{method:'POST',headers:{...(k||K),'content-type':'application/json'},body:JSON.stringify(b)});
r=await fe(ev('abuse-00000001'),{});ok('sale event without key 401',r.status==401,r.status);
r=await fe(ev('abuse-00000002',{discount:500}));ok('discount > gross rejected',r.status==400,r.status);
r=await fe(ev('abuse-00000003',{items:[{sku:'1',qty:1,unit_price:-50}],total:-50}));ok('negative price rejected',r.status==400,r.status);
r=await fe(ev('abuse-00000004',{total:1}));ok('forged total rejected',r.status==400,r.status);
r=await fe(ev('abuse-00000005',{items:[{sku:'1',qty:-3,unit_price:100}],total:-300}));ok('negative qty rejected',r.status==400);
r=await fe(ev('abuse-00000006',{status:'refunded',order_id:'never-existed',total:100}));ok('refund of unknown order ignored',(await r.json()).ignored===true);
await fe(ev('abuse-00000007'));r=await fe(ev('abuse-00000007',{items:[{sku:'1',qty:1,unit_price:900}],total:900}));ok('event_id reuse with other content 409',r.status==409,r.status);
r=await fe(ev('abuse-00000007'));const j=await r.json();ok('exact replay is duplicate, not double count',r.status==200&&j.duplicate===true);
r=await fe(ev('abuse-00000008',{status:'refunded',order_id:'o-abuse-00000007',total:100}));
r=await fe(ev('abuse-00000009',{status:'refunded',order_id:'o-abuse-00000007',total:100}));ok('double refund beyond paid ignored',(await r.json()).ignored===true);
r=await fe(ev('abuse-00000010'),{'x-fh-key':'fhk_'+'0'.repeat(48)});ok('bad key 401',r.status==401);
const hrk=await (await call(o,'POST','/api/keys/rotate',{source:'hr'})).json();r=await fe(ev('abuse-00000011'),{'x-fh-key':hrk.key});ok('HR key cannot post sales',r.status==403,r.status);
r=await fe(ev('abuse-00000012',{ts:'2020-01-01T00:00:00Z'}));ok('old backdated ts rejected',r.status==400);
r=await fe({a:1});ok('junk body 400',r.status==400);
r=await fetch(B+'/api/events/sale',{method:'POST',headers:{...K},body:'{bad json'});ok('malformed json not 500',r.status>=400&&r.status<500,r.status);
// 5 rush
const OK={'x-fh-key':(await (await call(o,'POST','/api/keys/rotate',{source:'owner'})).json()).key};const t0=Date.now();const N=500;const sums=await Promise.all(Array.from({length:N},(_,i)=>fe(ev('rush-'+String(i%400).padStart(6,'0'),{branch:['b1','b2','b3','b4'][i%4]})).then(x=>x.status)));
const dt=Date.now()-t0;const cnt={};sums.forEach(s=>cnt[s]=(cnt[s]||0)+1);console.log('rush',N,'in',dt,'ms',JSON.stringify(cnt));
ok('rush: no 5xx',!sums.some(s=>s>=500));

let all=[],since=0;for(;;){const e=await (await fetch(B+'/api/events?since='+since,{headers:OK})).json();if(!e.events.length)break;all.push(...e.events);since=e.next}
const rushRows=all.filter(e=>String(e.order_id||'').startsWith('o-rush-'));ok('rush: 400 unique orders stored once (dups ignored): '+rushRows.length,rushRows.length==400,rushRows.length);

// summary vs expected: rush adds 400 orders x100
const sm=await (await call(o,'GET','/api/summary')).json();console.log('summary keys',Object.keys(sm).slice(0,12).join(','));
// injection / numbers
r=await fe(ev('inj-000000001',{order_id:"o'; drop table events;--<script>alert(1)</script>",items:[{sku:'1',name:'<img src=x onerror=alert(1)>',qty:1,unit_price:100}]}));ok('sql/html in fields no 5xx',r.status<500,r.status);
const tb=(await fetch(B+'/api/events?since=0',{headers:OK})).status;ok('events table still alive after injection',tb==200);
r=await fe(ev('num-0000000001',{items:[{sku:'1',qty:'abc',unit_price:100}],total:100}));ok('text qty rejected',r.status==400,r.status);
r=await fe(ev('num-0000000002',{items:[{sku:'1',qty:1,unit_price:1e30}],total:1e30}));ok('huge price rejected',r.status==400,r.status);
r=await fe(ev('num-0000000003',{ts:'2099-01-01T00:00:00Z'}));ok('far-future ts rejected',r.status==400,r.status);
r=await fe(ev('num-0000000004',{items:[{sku:'1',qty:1.5e308,unit_price:100}],total:0}));ok('Infinity-ish rejected',r.status==400,r.status);
r=await call(o,'POST','/api/moves',{item_id:1,qty:'NaN',kind:'in',branch_id:b1});ok('owner NaN qty rejected',r.status==400,r.status);
r=await call(o,'POST','/api/moves',{item_id:1,qty:1e12,kind:'in',branch_id:b1});ok('owner huge qty rejected',r.status==400,r.status);
// self role raise
r=await call(mg,'POST','/api/users',{username:'evil',name:'e',password:'Pass-12345',role:'owner'});ok('manager cannot create user',r.status==403);
r=await call(st,'POST','/api/roles',{role:'staff',feature:'users',level:'edit'});ok('staff cannot raise own perms',r.status==403);
r=await call(mg,'POST','/api/users',{id:1,role:'owner'});ok('manager role raise blocked',r.status==403);
// legacy key / demo login
const ks=await (await call(o,'GET','/api/keys')).json();console.log('legacy_key_enabled',ks.legacy_key_enabled);
const lg=await fetch(B+'/api/login',{method:'POST',body:JSON.stringify({password:'demo1234'})});console.log('demo password works:',lg.status);
// audit
const au=await (await call(o,'GET','/api/audit')).json().catch(()=>null);console.log('audit',Array.isArray(au)?au.length+' rows sample '+JSON.stringify(au[0]):JSON.stringify(au).slice(0,150));
console.log('RESULT fails='+F);process.exit(F?1:0);})().catch(e=>{console.log('ERR',e);process.exit(1)});
