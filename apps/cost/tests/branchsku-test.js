// Per-branch SKU mapping: same raw cashier menu id in two branches must never share a dish.
const B='http://localhost:3003';const crypto=require('crypto');let fail=0;const ok=(n,c,x)=>{console.log(c?'PASS':'FAIL',n,c?'':(x||''));if(!c)fail++};
(async()=>{const lg=await fetch(B+'/api/login',{method:'POST',body:JSON.stringify({password:'demo1234'})});const o={cookie:'fh_sess_cost='+lg.headers.get('set-cookie').match(/fh_sess_cost=([^;]+)/)[1]};
const X=()=>({'x-requested-with':'cost-app','x-idempotency-key':crypto.randomUUID(),'content-type':'application/json'});
const OP=(p,b)=>fetch(B+p,{method:'POST',headers:{...o,...X()},body:JSON.stringify(b)});
const rot=async s=>(await (await OP('/api/keys/rotate',{source:s})).json()).key;const ck={'x-fh-key':await rot('cashier'),'content-type':'application/json'};
const post=(p,b)=>fetch(B+p,{method:'POST',headers:ck,body:JSON.stringify(b)});
const GJ=async p=>(await fetch(B+p,{headers:o})).json();
const now=new Date().toISOString();
const sale=(id,br,sku,name,pr)=>({event_id:id,source:'cashier',status:'paid',payment:'cash',branch:br,ts:now,order_id:'o-'+id,items:[{sku,name,qty:1,unit_price:pr}],total:pr});
// 1 sale arrives before any branch snapshot: unmapped under raw sku
let r=await post('/api/events/sale',sale('bsku-pre-0001','b1','M1','طبق تانتا',100));ok('pre-snapshot sale accepted',r.status==200);
const um0=await (async()=>{const x=await GJ('/api/unmapped');return JSON.stringify(x)})();
// 2 snapshots per branch with the same raw id and different names
r=await post('/api/events/menu-snapshot',{menu_version:'5',branch:'b1',items:[{id:'M1',name:'طبق تانتا',category:'ط',price:100}]});let j=await r.json();ok('b1 snapshot ok',r.status==200&&j.items==1,JSON.stringify(j).slice(0,200));ok('old unmapped row requalified to b1:M1',j.unmapped_rows_requalified==1,j.unmapped_rows_requalified);
r=await post('/api/events/menu-snapshot',{menu_version:'2',branch:'b3',items:[{id:'M1',name:'طبق فرع ٤',category:'م',price:200}]});j=await r.json();ok('b3 snapshot ok (own version counter)',r.status==200,JSON.stringify(j).slice(0,200));
r=await post('/api/events/menu-snapshot',{menu_version:'4',branch:'b1',items:[{id:'M1',name:'x',price:1}]});ok('stale version per branch -> 409',r.status==409);
r=await post('/api/events/menu-snapshot',{menu_version:'6',branch:'paris',items:[{id:'M1',name:'x',price:1}]});ok('unknown branch -> 400',r.status==400);
const m=await GJ('/api/menu');const ids=(m.items||[]).map(x=>x.id);
ok('menu holds both branch items and no demo leftovers',ids.includes('b1:M1')&&ids.includes('b3:M1')&&!ids.includes('1'),JSON.stringify(ids));
// 3 create dishes (no recipe) for both and check separate dishes
r=await OP('/api/menu/import-dishes',{});j=await r.json();ok('import-dishes created 2 branch dishes',j.created==2,JSON.stringify(j));
const mp=await (await fetch(B+'/api/sku-map',{headers:o})).json().catch(()=>null);
// 4 sales in each branch map to different dishes
await post('/api/events/sale',sale('bsku-t-0002','b1','M1','طبق تانتا',100));await post('/api/events/sale',sale('bsku-m-0003','b3','M1','طبق فرع ٤',200));
const d1=(await GJ('/api/dishes')).filter(d=>/طبق/.test(d.name));ok('two distinct dishes exist',d1.length==2,JSON.stringify(d1.map(d=>d.name)));
const nm=Object.fromEntries(d1.map(d=>[d.name,d.id]));
// check via trace cogs sources
const tr=await GJ('/api/trace?metric=cogs&limit=50&from='+new Date().toLocaleDateString('en-CA',{timeZone:'Africa/Cairo'})+'&to='+new Date().toLocaleDateString('en-CA',{timeZone:'Africa/Cairo'}));
ok('b1 + b3 sales both traced as mapped sales',tr.records.some(x=>x.source_ref=='bsku-t-0002|paid')&&tr.records.some(x=>x.source_ref=='bsku-m-0003|paid'),JSON.stringify(tr.records.map(x=>x.source_ref)));
const un=await GJ('/api/unmapped');ok('no unmapped left for these skus',!JSON.stringify(un).includes('bsku-'),JSON.stringify(un).slice(0,200));
// 5 numeric raw id must not fall back to the dish with the same numeric id inside a branch that has a snapshot
r=await post('/api/events/sale',sale('bsku-n-0004','b1','1','صنف رقم واحد',50));ok('numeric sku sale accepted',r.status==200);
const un2=JSON.stringify(await GJ('/api/unmapped'));ok('numeric sku 1 stays unmapped (not dish id 1)',un2.includes('bsku-n-0004')||un2.includes('صنف رقم واحد'),un2.slice(0,300));
// 6 explicit per-branch mapping via {branch,sku}
const dm=await GJ('/api/dishes');const dishA=dm.find(d=>d.id==1);
r=await OP('/api/sku-map',{branch:'b1',sku:'1',dish_id:1});ok('POST sku-map with branch accepted',r.status==200);
r=await OP('/api/sku-map',{branch:'nope',sku:'1',dish_id:1});ok('sku-map unknown branch 400',r.status==400);
r=await OP('/api/sku-map/bulk',{pairs:[{branch:'b3',sku:'1',dish_id:2}]});ok('bulk with branch accepted',r.status==200);
console.log('RESULT fails='+fail);process.exit(fail?1:0)})().catch(e=>{console.log('FAIL ERR',e);process.exit(1)});
