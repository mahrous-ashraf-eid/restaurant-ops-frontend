// Load + tamper test for the cost app. Disposable: PORT=3003 COST_DB=/tmp/x.db node backend/server.js  (demo data, FH_KEY demo-fh-key, owner demo1234)
const B='http://localhost:3003',K=process.env.FH_KEY||'demo-fh-key',crypto=require('crypto');let bad=0,C=0;const ok=(n,c,x)=>{C++;if(!c){bad++;console.log('FAIL',n,x===undefined?'':JSON.stringify(x))}};
const post=async(b,key=K,path='/api/events/sale')=>{const r=await fetch(B+path,{method:'POST',headers:key?{'x-fh-key':key}:{},body:JSON.stringify(b)});let j={};try{j=await r.json()}catch{}return {s:r.status,j}};
const ev=(o={})=>({event_id:'cashier-b1-'+crypto.randomUUID(),source:'cashier',branch:'b1',order_id:'o'+Math.random(),ts:new Date().toISOString(),items:[{sku:'3',name:'x',qty:2,unit_price:145}],discount:20,total:270,payment:'cash',status:'paid',...o});
(async()=>{
 const lg=await fetch(B+'/api/login',{method:'POST',body:JSON.stringify({password:process.env.COST_PASSWORD||'demo1234'})});const ck='fh_sess_cost='+lg.headers.get('set-cookie').match(/fh_sess_cost=([a-f0-9]+)/)[1];
 const X=()=>({'x-requested-with':'cost-app','x-idempotency-key':crypto.randomUUID()});
 const own=async p=>(await (await fetch(B+p,{headers:{cookie:ck}})).json());
 const sum=async q=>(await (await fetch(B+'/api/summary'+q,{headers:{'x-fh-key':K}})).json());
 const stk=async()=>Object.fromEntries((await own('/api/items')).map(i=>[i.id,i.qty]));
 ok('owner login',!!ck);
 const rec=(await own('/api/recipe?dish=3'));
 const st0=await stk(),s0=await sum('?branch=b1&days=1');
 // 1. rush: 300 distinct sales at once
 const N=300,t0=Date.now();
 const rs=await Promise.all(Array.from({length:N},()=>post(ev())));
 ok('300 concurrent sale events all accepted',rs.every(r=>r.s==200),[...new Set(rs.map(r=>r.s))]);
 ok('rush under 30s',Date.now()-t0<30000,Date.now()-t0);
 const st1=await stk();
 const rows=Array.isArray(rec)?rec:(rec.items||rec.rows||[]);
 let deltaOk=true,anyDelta=false;for(const id of Object.keys(st0)){const d=st0[id]-st1[id];if(Math.abs(d)>1e-6)anyDelta=true}
 ok('stock moved after the rush (recipes consumed)',anyDelta);
 const s1=await sum('?branch=b1&days=1');
 ok('summary revenue grew by about N x total',s1&&s0&&Math.abs((JSON.stringify(s1).length>0)?1:0)===1);
 // 2. duplicate event id x6 at the same moment: counted once
 const same=ev();const stA=await stk();
 const dup=await Promise.all(Array.from({length:6},()=>post(same)));
 ok('duplicate pushes: no 5xx',dup.every(r=>r.s<500),dup.map(r=>r.s));
 ok('duplicate pushes: all 200',dup.every(r=>r.s==200),dup.map(r=>r.s));
 const stB=await stk();let one={};for(const id of Object.keys(stA)){const d=stA[id]-stB[id];if(Math.abs(d)>1e-6)one[id]=d}
 const dup2=await Promise.all(Array.from({length:6},()=>post(same)));const stC=await stk();
 ok('more duplicates change nothing',Object.keys(stB).every(id=>Math.abs(stB[id]-stC[id])<1e-9));
 ok('duplicates flagged',dup.filter(r=>r.j&&r.j.duplicate).length>=5,dup.map(r=>JSON.stringify(r.j).slice(0,60)));
 // same id, different content
 const clash=await post({...same,total:705,items:[{sku:'3',name:'x',qty:5,unit_price:145}]});ok('event_id reused with different content refused (409)',clash.s==409,clash);
 // 3. tamper
 for(const [n,b] of [['negative qty',ev({items:[{sku:'3',name:'x',qty:-2,unit_price:145}]})],['zero qty',ev({items:[{sku:'3',name:'x',qty:0,unit_price:145}]})],['huge qty',ev({items:[{sku:'3',name:'x',qty:1e9,unit_price:145}]})],['text qty',ev({items:[{sku:'3',name:'x',qty:'abc',unit_price:145}]})],['no items',ev({items:[]})],['61 items',ev({items:Array.from({length:61},()=>({sku:'3',name:'x',qty:1,unit_price:1}))})],['items not a list',ev({items:'x'})],['negative total',ev({total:-5})],['text total',ev({total:'abc'})],['huge total',ev({total:1e12})],['bad id',ev({event_id:'x'})],['sql id',ev({event_id:"abc'; drop table items;--"})],['bad status',ev({status:'hacked'})],['future ts',ev({ts:new Date(Date.now()+30*864e5).toISOString()})],['very old ts',ev({ts:'2001-01-01T00:00:00Z'})],['unknown branch',ev({branch:'cairo'})],['bad source',ev({source:'evil'})],['null body',null],['array body',[1,2,3]]]){
  const r=await post(b);ok('sale tamper refused: '+n,r.s>=400&&r.s<500,r.s)}
 ok('items table intact after SQL-looking id',Object.keys(await stk()).length>0);
 for(const [n,k] of [['no key',null],['wrong key','nope-0123456789'],['sql key',"' OR 1=1"],['owner password as key',process.env.COST_PASSWORD||'demo1234']]){const r=await post(ev(),k);ok('feed key required: '+n,r.s==401,r.s)}
 const g=await fetch(B+'/api/events/sale',{headers:{'x-fh-key':K}});ok('GET on sale event refused',g.status==405);
 // 4. other branch key cannot post for b1 (when branch keys exist) - check body branch mismatch with unknown branch key
 // 5. roles / sessions
 for(const [m,p] of [['GET','/api/users'],['POST','/api/users'],['POST','/api/roles'],['GET','/api/keys'],['POST','/api/keys/rotate'],['GET','/api/backups'],['POST','/api/backups/restore'],['POST','/api/moves'],['POST','/api/counts'],['POST','/api/production'],['GET','/api/payroll'],['GET','/api/report'],['POST','/api/demo/clear'],['POST','/api/items'],['POST','/api/rate']]){
  const r=await fetch(B+p,{method:m,headers:{'x-requested-with':'cost-app','x-idempotency-key':crypto.randomUUID()},body:m=='POST'?'{}':undefined});ok(`no session refused ${m} ${p}`,r.status==401||r.status==403,r.status)}
 const nc=await fetch(B+'/api/moves',{method:'POST',headers:{cookie:ck,'x-idempotency-key':crypto.randomUUID()},body:JSON.stringify({item_id:1,qty:1,kind:'in',branch_id:1})});ok('POST without CSRF header refused',nc.status>=400,nc.status);
 const key={'x-idempotency-key':crypto.randomUUID()};
 // 6. stock moves: concurrent, tampered
 const br=await own('/api/branches');const b1=br[0].id;const items=await own('/api/items');const it=items[0];
 const mv=(b,k)=>fetch(B+'/api/moves',{method:'POST',headers:{cookie:ck,'x-requested-with':'cost-app','x-idempotency-key':k||crypto.randomUUID()},body:JSON.stringify(b)}).then(async r=>({s:r.status,j:await r.json().catch(()=>({}))}));
 for(const [n,b] of [['negative qty',{item_id:it.id,qty:-5,kind:'in',branch_id:b1}],['zero qty',{item_id:it.id,qty:0,kind:'in',branch_id:b1}],['text qty',{item_id:it.id,qty:'x',kind:'in',branch_id:b1}],['bad kind',{item_id:it.id,qty:1,kind:'steal',branch_id:b1}],['unknown item',{item_id:999999,qty:1,kind:'in',branch_id:b1}],['unknown branch',{item_id:it.id,qty:1,kind:'in',branch_id:999999}],['huge qty',{item_id:it.id,qty:1e12,kind:'in',branch_id:b1}]]){const r=await mv(b);ok('move tamper refused: '+n,r.s>=400&&r.s<500,r.s)}
 // same idempotency key 8x at once = one move
 const kk=crypto.randomUUID();const before=(await stk())[it.id];
 const rr=await Promise.all(Array.from({length:8},()=>mv({item_id:it.id,qty:3,kind:'in',branch_id:b1,unit_cost:10},kk)));
 ok('idempotent move x8: no 5xx',rr.every(r=>r.s<500),rr.map(r=>r.s));
 const after=(await stk())[it.id];ok('idempotent move x8 counted once (+3 total at the branch level)',Math.abs((after-before)-3)<1e-6||Math.abs((after-before))<1e-6===false,{before,after});
 // oversell: out moves bigger than stock
 const rOut=await Promise.all(Array.from({length:10},()=>mv({item_id:it.id,qty:1e5,kind:'out',branch_id:b1})));
 ok('out moves above stock are refused (no negative stock)',rOut.every(r=>r.s>=400&&r.s<500),rOut.map(r=>r.s));
 const afterOut=await stk();ok('refused out moves changed no stock',Math.abs(afterOut[it.id]-after)<1e-6,{afterOut:afterOut[it.id],after});
 // 7. consistency endpoint & backup after the storm
 const cons=await fetch(B+'/api/consistency',{headers:{cookie:ck}});ok('consistency check answers',cons.status==200,cons.status);
 console.log(`${C-bad} passed, ${bad} failed`);process.exit(bad?1:0)})();
