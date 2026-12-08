const B='http://localhost:3003';let fail=0;const ok=(n,c,x)=>{console.log(c?'PASS':'FAIL',n,c?'':(x||''));if(!c)fail++};
const X=()=>({'x-requested-with':'cost-app','x-idempotency-key':require('crypto').randomUUID()});
(async()=>{
const lr=await fetch(B+'/api/login',{method:'POST',body:JSON.stringify({password:'demo1234'})});const o={cookie:'fh_sess_cost='+lr.headers.get('set-cookie').match(/fh_sess_cost=([^;]+)/)[1]};
const call=(c,m,p,b)=>fetch(B+p,{method:m,headers:{...c,...X()},body:b?JSON.stringify(b):undefined});
const kr=await (await call(o,'POST','/api/keys/rotate',{source:'warehouse'})).json();ok('owner can create warehouse key',!!kr.key);
const W={'x-fh-key':kr.key,'content-type':'application/json'};
const items=await (await call(o,'GET','/api/items')).json();const it=items[0];
const sbb=async k=>(await fetch(B+'/api/stock-by-branch',{headers:k})).json();
const qtyOf=(l,name,br)=>{const r=l.find(x=>x.item==name);const b=r&&r.branches.find(x=>x.branch==br);return b?b.qty:null};
let l=await sbb(W);ok('warehouse key reads stock-by-branch',Array.isArray(l)&&l.length>0);
const brs=await (await call(o,'GET','/api/branches')).json();const bn=brs.find(b=>b.name.includes('فرع ١'))||brs[0];
const slug='b1';const before=qtyOf(l,it.name,bn.name);
const ev=(id,over={})=>({event_id:id,type:'issue',branch:slug,item:it.name,qty:10,unit_cost:5,...over});
const post=(b,k)=>fetch(B+'/api/events/warehouse-move',{method:'POST',headers:k||W,body:JSON.stringify(b)});
let r=await post(ev('wh-test-00000001'));ok('issue accepted',r.status==200,r.status);
l=await sbb(W);ok('branch stock rose by exactly qty',Math.abs(qtyOf(l,it.name,bn.name)-before-10)<1e-6,qtyOf(l,it.name,bn.name)+' vs '+before);
r=await post(ev('wh-test-00000001'));let j=await r.json();ok('replay is duplicate',r.status==200&&j.duplicate===true);
l=await sbb(W);ok('replay adds nothing',Math.abs(qtyOf(l,it.name,bn.name)-before-10)<1e-6);
r=await post(ev('wh-test-00000001',{qty:99}));ok('same id different content 409',r.status==409,r.status);
for(const [n,b] of [['qty 0',{qty:0}],['qty negative',{qty:-5}],['qty text',{qty:'abc'}],['qty huge',{qty:1e12}],['unit_cost negative',{unit_cost:-1}],['unknown item',{item:'nope-zz'}],['unknown branch',{branch:'kuwait'}],['bad type',{type:'return'}],['short id',{event_id:'x'}],['sql in item',{item:"x'; drop table items;--"}]]){r=await post(ev('wh-bad-'+n.replace(/\W/g,'')+'-00',b));ok('rejects '+n,r.status==400,r.status)}
r=await fetch(B+'/api/events/warehouse-move',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(ev('wh-test-00000002'))});ok('no key 401',r.status==401,r.status);
r=await post(ev('wh-test-00000003'),{'x-fh-key':'fhk_'+'1'.repeat(48)});ok('wrong key 401',r.status==401,r.status);
r=await fetch(B+'/api/events/warehouse-move',{method:'POST',headers:{'x-fh-key':kr.key},body:'{bad'});ok('bad json 4xx not 5xx',r.status>=400&&r.status<500,r.status);
r=await fetch(B+'/api/events/warehouse-move',{headers:W});ok('GET not allowed',r.status==405||r.status==403,r.status);
for(const p of ['/api/events/sale','/api/events/day-close','/api/summary','/api/events','/api/shifts/ingest','/api/events/attendance','/api/events/labor-cost','/api/owner-feed','/api/items','/api/users','/api/keys']){const rr=await fetch(B+p,{method:p.startsWith('/api/events/')&&p!='/api/events'||p=='/api/shifts/ingest'?'POST':'GET',headers:W,body:p.startsWith('/api/events/')&&p!='/api/events'||p=='/api/shifts/ingest'?'{}':undefined});ok('warehouse key blocked on '+p,rr.status==401||rr.status==403,rr.status)}
const ck=await (await call(o,'POST','/api/keys/rotate',{source:'cashier'})).json();
r=await post(ev('wh-test-00000004'),{'x-fh-key':ck.key,'content-type':'application/json'});ok('cashier key cannot post warehouse moves',r.status==401||r.status==403,r.status);
r=await fetch(B+'/api/stock-by-branch',{headers:{'x-fh-key':ck.key}});ok('cashier key cannot use key-only stock-by-branch',r.status==401||r.status==403,r.status);
// staff session
r=await call(o,'POST','/api/users',{username:'whst',name:'s',password:'Pass-12345',must_change:false,role:'staff',branch_id:brs[0].id});
const sl=await fetch(B+'/api/login',{method:'POST',body:JSON.stringify({user:'whst',password:'Pass-12345'})});const st={cookie:'fh_sess_cost='+sl.headers.get('set-cookie').match(/fh_sess_cost=([^;]+)/)[1]};
r=await fetch(B+'/api/events/warehouse-move',{method:'POST',headers:{...st,...X()},body:JSON.stringify(ev('wh-test-00000005'))});ok('staff session cannot post warehouse moves',r.status==401||r.status==403,r.status);
const au=await (await call(o,'GET','/api/audit')).json();ok('audit has warehouse-move with source',au.some(a=>a.action=='warehouse-move'&&/warehouse/.test(a.detail)),JSON.stringify(au.find(a=>a.action=='warehouse-move')));
// rush: 200 concurrent, 100 unique
const b0=qtyOf(await sbb(W),it.name,bn.name);const rs=await Promise.all(Array.from({length:200},(_,i)=>post(ev('wh-rush-'+String(i%100).padStart(5,'0'),{qty:1})).then(x=>x.status)));
ok('rush no 5xx',!rs.some(s=>s>=500));const b1=qtyOf(await sbb(W),it.name,bn.name);ok('rush: exactly 100 applied, no loss/dup',Math.abs(b1-b0-100)<1e-6,b1-b0);
const rk=await (await call(o,'GET','/api/keys')).json();ok('keys screen lists warehouse',rk.sources.some(s=>s.source=='warehouse'&&s.has_key));
console.log('RESULT fails='+fail);process.exit(fail?1:0)})().catch(e=>{console.log('FAIL ERR',e);process.exit(1)});
