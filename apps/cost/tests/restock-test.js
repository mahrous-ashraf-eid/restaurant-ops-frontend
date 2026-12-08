const B='http://localhost:3003',K='demo-fh-key',crypto=require('crypto');let fail=0;const ok=(n,c)=>{console.log(c?'PASS':'FAIL',n);if(!c)fail++};
const post=async b=>{const r=await fetch(B+'/api/events/sale',{method:'POST',headers:{'x-fh-key':K},body:JSON.stringify(b)});return {s:r.status,j:await r.json()}};
const id=()=>'cashier-b1-'+crypto.randomUUID();
const ev=(o={})=>({event_id:id(),source:'cashier',branch:'b1',order_id:'r'+Math.random(),ts:new Date().toISOString(),items:[{sku:'3',name:'x',qty:2,unit_price:145}],discount:0,total:290,payment:'cash',status:'paid',...o});
(async()=>{const lg=await fetch(B+'/api/login',{method:'POST',body:JSON.stringify({password:'demo1234'})});const ck={cookie:'fh_sess_cost='+lg.headers.get('set-cookie').match(/fh_sess_cost=([a-f0-9]+)/)[1]};
const today=new Date().toLocaleDateString('en-CA',{timeZone:'Africa/Cairo'});
const stk=async()=>Object.fromEntries((await (await fetch(B+'/api/items',{headers:ck})).json()).map(i=>[i.id,i.qty]));
const rep=async()=>await (await fetch(B+'/api/report?from='+today+'&to='+today+'&branch=1',{headers:ck})).json();
const same=(a,b)=>Object.keys(a).every(k=>Math.abs(a[k]-b[k])<1e-6);
const br=(await (await fetch(B+'/api/branches',{headers:ck})).json());
const R0=await rep(),S0=await stk();const PU0=R0.purchases,US0=R0.usage;
const p=ev();ok('paid ok',(await post(p)).s==200);const S1=await stk(),R1=await rep();ok('paid deducts stock',!same(S0,S1));
// default refund = restock (unchanged)
const Sd0=await stk();const d=ev();await post(d);await post({...d,event_id:id(),status:'refunded'});ok('default refund restocks (unchanged)',same(Sd0,await stk()));
// restock:false
const RQ=await rep();const q=ev();await post(q);const T1=await stk(),RA=await rep();
const bad=await post({...q,event_id:id(),status:'refunded',restock:'no'});ok('restock must be boolean',bad.s>=400&&bad.s<500);
const rid=id();const r=await post({...q,event_id:rid,status:'refunded',restock:false});ok('refund restock:false accepted, revenue reversed',r.s==200&&r.j.net==-290&&!r.j.ignored);
const T2=await stk(),RB=await rep();
ok('stock unchanged by restock:false refund',same(T1,T2));
ok('revenue reversed (net 0 for that order)',Math.abs((RB.revenue-RA.revenue)+290)<0.01);
ok('COGS reversed on the sales side',RB.cogs<RA.cogs-0.01);
ok('waste increased by the same amount COGS fell',Math.abs((RB.waste-RA.waste)-(RA.cogs-RB.cogs))<0.01&&RB.waste>RA.waste);
ok('whole order (paid then refunded after prep) costs exactly the food cost: gross profit down by C',Math.abs((RQ.gross_profit-RB.gross_profit)-(RA.cogs-RQ.cogs))<0.01&&RA.cogs>RQ.cogs);
ok('same refund id again = duplicate, nothing changes',(await post({...q,event_id:rid,status:'refunded',restock:false})).j.duplicate===true&&same(T2,await stk())&&Math.abs((await rep()).waste-RB.waste)<1e-9);
ok('same id with different restock = 409',(await post({...q,event_id:rid,status:'refunded'})).s==409);
const r2=await post({...q,event_id:id(),status:'refunded',restock:false});ok('second refund over paid amount ignored, no waste added',r2.j.ignored===true&&Math.abs((await rep()).waste-RB.waste)<1e-9);
const mv=await (await fetch(B+'/api/moves',{headers:ck})).json();ok('waste moves have Arabic note',mv.some(m=>m.kind=='waste'&&/هالك بعد التحضير/.test(m.note||'')));
{const RZ=await rep();ok('purchases not inflated by refunds (default and restock:false)',Math.abs(RZ.purchases-PU0)<0.01);ok('usage = kitchen issues net of returns',RZ.usage>=US0-0.01);
const PM=await fetch(B+'/api/moves',{method:'POST',headers:{...ck,'x-requested-with':'cost-app','x-idempotency-key':crypto.randomUUID()},body:JSON.stringify({branch_id:1,item_id:1,kind:'in',qty:5,unit_cost:100})});const R5=await rep();ok('a real purchase still counts as purchase',PM.status==200&&R5.purchases>RZ.purchases+400);}
process.exit(fail?1:0)})();
