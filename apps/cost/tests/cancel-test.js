const B='http://localhost:3003',K='demo-fh-key',crypto=require('crypto');let fail=0;const ok=(n,c)=>{console.log(c?'PASS':'FAIL',n);if(!c)fail++};
const post=async b=>{const r=await fetch(B+'/api/events/sale',{method:'POST',headers:{'x-fh-key':K},body:JSON.stringify(b)});return {s:r.status,j:await r.json()}};
const id=()=>'cashier-b1-'+crypto.randomUUID();
const ev=(o={})=>({event_id:id(),source:'cashier',branch:'b1',order_id:'c'+Math.random(),ts:new Date().toISOString(),items:[{sku:'3',name:'x',qty:2,unit_price:145},{sku:'4',name:'y',qty:1,unit_price:200}],discount:10,total:480,payment:'cash',status:'paid',...o});
(async()=>{const lg=await fetch(B+'/api/login',{method:'POST',body:JSON.stringify({password:'demo1234'})});const ck={cookie:'fh_sess_cost='+lg.headers.get('set-cookie').match(/fh_sess_cost=([a-f0-9]+)/)[1]};
const today=new Date().toLocaleDateString('en-CA',{timeZone:'Africa/Cairo'});
const J=async u=>await (await fetch(B+u,{headers:ck})).json();
const stk=async()=>Object.fromEntries((await J('/api/items')).map(i=>[i.id,i.qty]));
const rep=()=>J('/api/report?from='+today+'&to='+today+'&branch=1');
const wm=async()=>(await J('/api/waste-reasons?from=2020-01-01&to=2099-01-01')).reduce((a,x)=>a+(x.n||0),0);
const same=(a,b)=>Object.keys(a).every(k=>Math.abs(a[k]-b[k])<1e-6);
const S0=await stk(),R0=await rep(),W0=await wm();
const p=ev();ok('paid accepted',(await post(p)).s==200);
const S1=await stk();ok('paid took stock',!same(S0,S1));
for(const variant of [{restock:true},{}]){
 const SB=await stk(),RB=await rep(),WB=await wm();const q=ev();await post(q);
 const r=await post({...q,event_id:id(),status:'refunded',...variant});ok('refund '+JSON.stringify(variant)+' accepted, net negative',r.s==200&&r.j.net<0&&!r.j.ignored);
 ok('stock fully back '+JSON.stringify(variant),same(SB,await stk()));
 const RA=await rep();
 ok('revenue back to before the order '+JSON.stringify(variant),Math.abs(RA.revenue-RB.revenue)<0.01);
 ok('COGS back to before the order '+JSON.stringify(variant),Math.abs(RA.cogs-RB.cogs)<0.01);
 ok('no waste cost '+JSON.stringify(variant),Math.abs(RA.waste-RB.waste)<1e-9&&await wm()==WB);
 ok('gross profit unchanged '+JSON.stringify(variant),Math.abs(RA.gross_profit-RB.gross_profit)<0.01);
}
const q2=ev();await post(q2);const rid=id();await post({...q2,event_id:rid,status:'refunded',restock:true});const SD=await stk(),RD=await rep();
ok('repeat of the same cancel = duplicate, nothing changes',(await post({...q2,event_id:rid,status:'refunded',restock:true})).j.duplicate===true&&same(SD,await stk())&&Math.abs((await rep()).revenue-RD.revenue)<1e-9);
// table transfer: the cashier sends nothing to cost; confirm there is no such endpoint and nothing moves if one is tried
const SE=await stk(),RE=await rep(),WE=await wm();
const t=await fetch(B+'/api/events/table-move',{method:'POST',headers:{'x-fh-key':K},body:JSON.stringify({order_id:'x',from:'1',to:'2'})});
ok('table-move is not an accepted event (rejected, so nothing to send)',[401,403,404,405].includes(t.status));
ok('stock, revenue, waste untouched',same(SE,await stk())&&Math.abs((await rep()).revenue-RE.revenue)<1e-9&&await wm()==WE);
process.exit(fail?1:0)})();
