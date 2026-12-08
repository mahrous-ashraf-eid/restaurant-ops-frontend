const B='http://localhost:3003';let fail=0;const ok=(n,c,x)=>{console.log(c?'PASS':'FAIL',n,c?'':(x||''));if(!c)fail++};
const X=()=>({'x-requested-with':'cost-app','x-idempotency-key':require('crypto').randomUUID()});
async function login(user,password){const r=await fetch(B+'/api/login',{method:'POST',body:JSON.stringify(user?{user,password}:{password})});if(!r.ok)return null;return {cookie:'fh_sess_cost='+r.headers.get('set-cookie').match(/fh_sess_cost=([^;]+)/)[1]}}
const A=async(c,q,extra)=>{const r=await fetch(B+'/api/assistant',{method:'POST',headers:{...(c||{}),...X(),...(extra||{})},body:JSON.stringify({q})});return {s:r.status,j:await r.json().catch(()=>({}))}};
(async()=>{const o=await login(null,'demo1234');const P=(c,p,b)=>fetch(B+p,{method:'POST',headers:{...c,...X()},body:JSON.stringify(b)});
const br=await (await fetch(B+'/api/branches',{headers:o})).json();
for(const [u,r,b] of [['as_acc','accountant',br[0].id],['as_kit','kitchen',br[0].id],['as_st','staff',br[0].id],['as_mg','manager',br[0].id]])await P(o,'/api/users',{username:u,name:u,password:'Pass-12345',must_change:false,role:r,branch_id:b});
const acc=await login('as_acc','Pass-12345'),kit=await login('as_kit','Pass-12345'),st=await login('as_st','Pass-12345'),mg=await login('as_mg','Pass-12345');
let r=await A(null,'revenue today');ok('no login 401',r.s==401);
r=await A({cookie:'sid=forged'},'revenue today');ok('forged session 401',r.s==401);
r=await fetch(B+'/api/assistant',{method:'POST',headers:{...o},body:JSON.stringify({q:'x'})});ok('missing CSRF header 403',r.status==403,r.status);
r=await A(o,'إيراد الأسبوع');ok('owner AR revenue',r.s==200&&r.j.intent=='revenue'&&/ج\.م/.test(r.j.answer)&&/تجريبية/.test(r.j.answer),JSON.stringify(r.j));
r=await A(o,'revenue this month');ok('owner EN revenue',r.s==200&&r.j.intent=='revenue'&&/EGP/.test(r.j.answer)&&/demo/.test(r.j.answer),JSON.stringify(r.j));
const sm=await (await fetch(B+'/api/summary?days=7',{headers:o})).json();const rv=r0=>+String(r0).replace(/,/g,'');
r=await A(o,'revenue last week');const num=rv((r.j.answer.match(/: ([\d,]+) EGP/)||[])[1]);ok('assistant revenue matches /api/summary 7d (±1%)',Math.abs(num-sm.revenue)<=Math.max(1,sm.revenue*0.01),num+' vs '+sm.revenue);
r=await A(o,'أحسن فرع');ok('best branch',r.j.intent=='best_branch'&&r.s==200,JSON.stringify(r.j));
r=await A(o,'ايه نسبة الفود كوست');ok('food cost AR (percent, or غير متاح when no revenue)',r.j.intent=='cogs'&&/%|غير متاح/.test(r.j.answer),JSON.stringify(r.j));
r=await A(o,'which items are low');ok('low stock EN',r.j.intent=='low_stock'&&r.s==200,JSON.stringify(r.j));
const items=await (await fetch(B+'/api/items',{headers:o})).json();
r=await A(o,'كام '+items[0].name+' في المخزن');ok('item stock by name',r.j.intent=='item_stock'&&r.j.answer.includes(items[0].name),JSON.stringify(r.j));
r=await A(o,'الموردين');ok('suppliers',r.j.intent=='suppliers');
r=await A(o,'total payroll');ok('payroll EN names HR as source',r.j.intent=='payroll'&&/HR/.test(r.j.answer),JSON.stringify(r.j));
r=await A(o,'tell me a joke');ok('unknown question: help, no invention',r.j.intent=='help'&&r.s==200);
r=await A(o,'');ok('empty q 400',r.s==400);
r=await A(o,'x'.repeat(5000)+' revenue');ok('very long q capped, no 5xx',r.s<500);
r=await A(o,"<script>alert(1)</script>'; drop table sales;--");ok('html/sql text: no 5xx, sales intact',r.s<500&&(await fetch(B+'/api/summary?days=7',{headers:o})).status==200);
ok('answer is plain JSON text (no html tags added)',!/<script/.test(r.j.answer||''));
// roles
r=await A(acc,'revenue today');ok('accountant sees revenue',r.s==200&&r.j.intent=='revenue');
r=await A(acc,'payroll');ok('accountant payroll (default view)',r.s==200);
r=await A(kit,'revenue today');ok('kitchen denied revenue 403',r.s==403&&r.j.denied===true&&!/\d{3}/.test(r.j.answer),JSON.stringify(r.j));
r=await A(kit,'payroll');ok('kitchen denied payroll',r.s==403);
r=await A(kit,'low stock');ok('kitchen may see stock (view)',r.s==200);
r=await A(st,'revenue this week');ok('staff denied revenue',r.s==403);
r=await A(st,'payroll');ok('staff denied payroll',r.s==403);
r=await A(st,'suppliers');ok('staff denied suppliers',r.s==403);
r=await A(st,'low stock');ok('staff low stock own branch',r.s==200&&/فرعك|your branch|below|تحت|مفيش/.test(r.j.answer),JSON.stringify(r.j));
r=await A(mg,'revenue today');ok('manager denied revenue',r.s==403);
r=await A(mg,'suppliers');ok('manager suppliers ok',r.s==200);
r=await A(mg,'payroll');ok('manager payroll own branch ok',r.s==200);
r=await A(mg,'best branch');ok('manager denied best branch',r.s==403);
// owner changes a perm: kitchen -> reports none stays none; give view then take back
await P(o,'/api/roles',{role:'kitchen',feature:'reports',level:'view'});r=await A(kit,'revenue today');ok('perm change applies immediately',r.s==200);
await P(o,'/api/roles',{role:'kitchen',feature:'reports',level:'none'});r=await A(kit,'revenue today');ok('revoked again',r.s==403);
const au=await (await fetch(B+'/api/audit',{headers:o})).json();ok('denials audited',au.some(a=>a.action=='denied'&&/assistant/.test(a.detail)));
// feed key cannot use it
const kr=await (await P(o,'/api/keys/rotate',{source:'cashier'})).json();r=await A(null,'revenue today',{'x-fh-key':kr.key});ok('source key cannot use assistant',r.s==401||r.s==403,r.s);
// read-only: no data change
const b4=await (await fetch(B+'/api/summary?days=7',{headers:o})).json();await A(o,'revenue');await A(o,'waste');const af=await (await fetch(B+'/api/summary?days=7',{headers:o})).json();ok('assistant is read-only (summary unchanged)',b4.revenue===af.revenue&&b4.cogs===af.cogs);
// rush
const rs=await Promise.all(Array.from({length:100},()=>A(o,'revenue today')));ok('100 parallel questions no 5xx',rs.every(x=>x.s==200));
console.log('RESULT fails='+fail);process.exit(fail?1:0)})().catch(e=>{console.log('FAIL ERR',e);process.exit(1)});
