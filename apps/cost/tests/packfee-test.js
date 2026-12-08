const B='http://localhost:3003';let f=0;const ok=(n,c)=>{console.log(c?'PASS':'FAIL',n);if(!c)f++};
const post=(b)=>fetch(B+'/api/events/sale',{method:'POST',headers:{'x-fh-key':'demo-fh-key'},body:JSON.stringify(b)}).then(async r=>({s:r.status,j:await r.json()}));
(async()=>{const base=()=>({event_id:'e-pf-'+Math.random().toString(36).slice(2),status:'paid',source:'online',branch:'b1',ts:new Date().toISOString(),order_id:'o1',payment:'cash',order_type:'delivery',demo:true,items:[{sku:'1',name:'x',qty:2,unit_price:100}]});
const sum0=(await (await fetch(B+'/api/summary?days=1',{headers:{'x-fh-key':'demo-fh-key'}})).json());
let e=base();e.delivery_fee=20;e.pack_fee=5;e.total=225;let r=await post(e);ok('total = items - disc + delivery + pack accepted',r.s==200&&r.j.ok&&r.j.pack_fee==5&&r.j.net==200);
e=base();e.pack_fee=5;e.total=210;r=await post(e);ok('wrong total with pack_fee rejected',r.s>=400);
e=base();e.pack_fee=-1;r=await post(e);ok('negative pack_fee rejected',r.s>=400);
const s=(await (await fetch(B+'/api/summary?days=1',{headers:{'x-fh-key':'demo-fh-key'}})).json());ok('pack fees reported separately, not in revenue',s.pack_fees-sum0.pack_fees==5&&Math.abs((s.revenue-sum0.revenue)-200)<0.01);
process.exit(f?1:0)})();
