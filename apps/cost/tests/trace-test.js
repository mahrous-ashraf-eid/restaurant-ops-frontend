// Provenance: every figure in the summary traces to source records carrying the producing app's own event id.
const B='http://localhost:3003';const crypto=require('crypto');let fail=0;const ok=(n,c,x)=>{console.log(c?'PASS':'FAIL',n,c?'':(x||''));if(!c)fail++};
const X=()=>({'x-requested-with':'cost-app','x-idempotency-key':crypto.randomUUID()});
async function login(user,password){const r=await fetch(B+'/api/login',{method:'POST',body:JSON.stringify(user?{user,password}:{password})});if(!r.ok)return null;return {cookie:'fh_sess_cost='+r.headers.get('set-cookie').match(/fh_sess_cost=([^;]+)/)[1]}}
const j=async(h,p)=>{const r=await fetch(B+p,{headers:h});return {s:r.status,j:await r.json().catch(()=>({}))}};
(async()=>{const o=await login(null,'demo1234');const P=(c,p,b)=>fetch(B+p,{method:'POST',headers:{...c,...X()},body:JSON.stringify(b)});
const key=async s=>(await (await P(o,'/api/keys/rotate',{source:s})).json()).key;
const K={cashier:{'x-fh-key':await key('cashier')},hr:{'x-fh-key':await key('hr')},wh:{'x-fh-key':await key('warehouse')},own:{'x-fh-key':await key('owner')}};
const post=(k,p,b)=>fetch(B+p,{method:'POST',headers:{...k,'content-type':'application/json'},body:JSON.stringify(b)});
const items=await (await fetch(B+'/api/items',{headers:o})).json();const it=items[0];
const now=new Date().toISOString(),day=new Date().toLocaleDateString('en-CA',{timeZone:'Africa/Cairo'});
const sale=(id,over={})=>({event_id:id,source:'cashier',status:'paid',payment:'cash',branch:'b1',ts:now,order_id:'o-'+id,items:[{sku:'999',name:'trace-dish',qty:2,unit_price:150}],total:300,demo:true,...over});
let r=await post(K.cashier,'/api/events/sale',sale('trace-sale-0001'));ok('sale 1 accepted',r.status==200);
r=await post(K.cashier,'/api/events/sale',sale('trace-sale-0002',{branch:'b2'}));ok('sale 2 accepted',r.status==200);
r=await post(K.cashier,'/api/events/sale',sale('trace-refund-0001',{status:'refunded',order_id:'o-trace-sale-0001',items:[{sku:'999',name:'trace-dish',qty:1,unit_price:150}],total:150}));ok('refund accepted',r.status==200);
await post(K.wh,'/api/events/warehouse-move',{event_id:'trace-wh-000001',type:'issue',branch:'b1',item:it.name,qty:7,unit_cost:3});
await post(K.hr,'/api/events/attendance',{events:[{event_id:'trace-att-0001',branch:'b1',employee_code:'E-77',type:'in',ts:now,demo:true}]});
await post(K.hr,'/api/events/labor-cost',{rows:[{event_id:'trace-lab-0001',branch:'b1',date:day,gross_cost:2500,demo:true}]});
const sm=(await j(o,'/api/summary?days=1')).j;
const T=async(m,extra='')=>(await j(o,'/api/trace?metric='+m+'&from='+day+'&to='+day+extra)).j;
let t=await T('revenue');const ref=t.records.map(x=>x.source_ref);ok('revenue: records carry the cashier event ids',['trace-sale-0001|paid','trace-sale-0002|paid','trace-refund-0001|refunded'].every(x=>ref.includes(x)),JSON.stringify(ref));
ok('revenue: source_app is الكاشير and order_id present',t.records.every(x=>x.source_app=='الكاشير'&&x.order_id));
ok('revenue trace total equals summary revenue (±0.01)',Math.abs(t.total-sm.revenue)<=0.01,t.total+' vs '+sm.revenue);
t=await T('revenue','&branch=b2');ok('branch filter: only b2 record',t.count==1&&t.records[0].source_ref=='trace-sale-0002|paid',JSON.stringify(t.records));
t=await T('cogs');ok('cogs trace total equals summary cogs',Math.abs(t.total-sm.cogs)<=0.01,t.total+' vs '+sm.cogs);
t=await T('waste');ok('waste trace total equals summary waste',Math.abs(t.total-sm.waste)<=0.01,t.total+' vs '+sm.waste);
t=await T('stock_in');ok('stock_in: warehouse move shows as المخزن with qty 7',t.records.some(x=>x.source_app=='المخزن'&&x.qty==7),JSON.stringify(t.records.slice(0,2)));
ok('stock_in: honest note on warehouse linking present',t.not_linked.some(x=>/wh_moves/.test(x)));
t=await T('attendance');ok('attendance: HR event id + employee code only',t.records.some(x=>x.source_ref=='trace-att-0001'&&x.employee_code=='E-77'&&x.source_app=='الموارد البشرية')&&!t.records.some(x=>x.name));
t=await T('labor');ok('labor: HR daily row traced to its event id',t.records.some(x=>x.source_ref=='trace-lab-0001'&&x.gross_cost==2500&&x.source_app=='الموارد البشرية'),JSON.stringify(t.records.slice(0,2)));
// labor estimate case: a day with no HR row
const old=(await j(o,'/api/trace?metric=labor&from=2020-01-01&to=2020-01-03')).j;ok('labor with no HR data is labelled as a local estimate',old.records.length>0&&old.records.every(x=>/تقدير/.test(x.source_app))&&old.not_linked.some(x=>/تقدير/.test(x)),JSON.stringify(old).slice(0,200));
// params
for(const [n,p,c] of [['bad metric','/api/trace?metric=zzz',400],['bad branch','/api/trace?metric=revenue&branch=paris',400],['bad range','/api/trace?metric=revenue&from=2026-12-31&to=2026-01-01',400],['no metric','/api/trace',400]]){const x=await j(o,p);ok(n+' -> '+c,x.s==c,x.s)}
t=(await j(o,'/api/trace?metric=revenue&limit=1&offset=1&from='+day+'&to='+day)).j;ok('paging: limit 1 offset 1 returns 1 of 3',t.returned==1&&t.count==3);
t=(await j(o,'/api/trace?metric=revenue&limit=99999&from='+day+'&to='+day)).j;ok('limit capped at 200',t.returned<=200);
// access
ok('owner key can read trace',(await j(K.own,'/api/trace?metric=revenue')).s==200);
ok('no auth 401',(await j({}, '/api/trace?metric=revenue')).s==401);
ok('cashier key blocked',[401,403].includes((await j(K.cashier,'/api/trace?metric=revenue')).s));
ok('hr key blocked',[401,403].includes((await j(K.hr,'/api/trace?metric=labor')).s));
ok('warehouse key blocked',[401,403].includes((await j(K.wh,'/api/trace?metric=stock_in')).s));
const br=await (await fetch(B+'/api/branches',{headers:o})).json();
for(const [u,ro] of [['tr_st','staff'],['tr_mg','manager'],['tr_ac','accountant']]){await P(o,'/api/users',{username:u,name:u,password:'Pass-12345',must_change:false,role:ro,branch_id:br[0].id});const c=await login(u,'Pass-12345');const x=await j(c,'/api/trace?metric=revenue');ok(ro+' denied trace',[401,403].includes(x.s)&&!x.j.records,x.s)}
r=await fetch(B+'/api/trace?metric=revenue',{method:'POST',headers:{...o,...X()},body:'{}'});ok('POST not allowed',r.status>=400&&r.status<500,r.status);
const before=(await j(o,'/api/summary?days=1')).j.revenue;await T('revenue');await T('cogs');ok('trace is read-only',(await j(o,'/api/summary?days=1')).j.revenue===before);
console.log('RESULT fails='+fail);process.exit(fail?1:0)})().catch(e=>{console.log('FAIL ERR',e);process.exit(1)});
