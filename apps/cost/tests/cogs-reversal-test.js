// A refund that goes back to stock queues a COGS reversal for the ledger; a refund after preparation (restock:false) does not.
const {DatabaseSync}=require('node:sqlite'),crypto=require('crypto');
const B='http://localhost:3003',K='demo-fh-key';let fail=0;const ok=(n,c)=>{console.log(c?'PASS':'FAIL',n);if(!c)fail++};
const post=async b=>{const r=await fetch(B+'/api/events/sale',{method:'POST',headers:{'x-fh-key':K},body:JSON.stringify(b)});return {s:r.status,j:await r.json()}};
const id=()=>'cashier-b1-'+crypto.randomUUID();
const ev=(o={})=>({event_id:id(),source:'cashier',branch:'b1',order_id:'c'+Math.random(),ts:new Date().toISOString(),items:[{sku:'3',name:'x',qty:2,unit_price:145}],discount:0,total:290,payment:'cash',status:'paid',...o});
const rows=()=>{const d=new DatabaseSync(process.env.COST_DB,{readOnly:true});try{return d.prepare('select event_id,payload from acc_outbox').all().map(r=>({id:r.event_id,p:JSON.parse(r.payload)}))}finally{d.close()}};
(async()=>{
const a=ev();ok('paid ok',(await post(a)).s==200);
const paid=rows().filter(r=>r.p.kind=='cogs');ok('sale queued a cogs event',paid.length==1&&paid[0].p.amount>0);
const rf=id();ok('refund (restock) ok',(await post({...a,event_id:rf,status:'refunded'})).s==200);
const rev=rows().filter(r=>r.p.kind=='cogs_reversal');
ok('restock refund queued one cogs_reversal with a positive amount',rev.length==1&&rev[0].p.amount>0);
ok('reversal equals the sale cost',rev.length==1&&Math.abs(rev[0].p.amount-paid[0].p.amount)<0.011);
await post({...a,event_id:rf,status:'refunded'});ok('same refund again queues nothing more',rows().filter(r=>r.p.kind=='cogs_reversal').length==1);
const b2=ev();await post(b2);await post({...b2,event_id:id(),status:'refunded',restock:false});
ok('refund after preparation (restock:false) queues no reversal',rows().filter(r=>r.p.kind=='cogs_reversal').length==1);
process.exit(fail?1:0)})();
