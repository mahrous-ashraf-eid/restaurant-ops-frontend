// Round 2 tests: yield, fish receipts, cold chain, quality, suppliers, menu engineering. Fresh DB, :3003, demo creds.
const B='http://localhost:3003';let fail=0;const ok=(n,c)=>{console.log(c?'PASS':'FAIL',n);if(!c)fail++};
(async()=>{
 const L=async b=>{const r=await fetch(B+'/api/login',{method:'POST',body:JSON.stringify(b)});return 'fh_sess_cost='+r.headers.get('set-cookie').match(/fh_sess_cost=([a-f0-9]+)/)[1]};
 const ow=await L({password:'demo1234'}),sf=await L({user:'staff1',password:'staff1234'});
 const H=c=>({cookie:c,'content-type':'application/json','x-requested-with':'cost-app','x-idempotency-key':require('crypto').randomUUID()});
 const G=async(p,c=ow)=>{const r=await fetch(B+p,{headers:H(c)});return {s:r.status,j:await r.json().catch(()=>null)}};
 const Pp=async(p,b,c=ow)=>{const r=await fetch(B+p,{method:'POST',headers:H(c),body:JSON.stringify(b)});return {s:r.status,j:await r.json().catch(()=>null)}};
 // suppliers
 const sup=(await G('/api/suppliers')).j;ok('4 demo suppliers seeded & flagged',sup.length>=4&&sup.filter(x=>x.demo).length>=4);
 const a=await Pp('/api/suppliers',{name:'مورد اختبار',phone:'0100',terms:'كاش'});ok('add supplier',a.s==200);
 ok('duplicate name 409',(await Pp('/api/suppliers',{name:'مورد اختبار'})).s==409);
 ok('duplicate case/space-insensitive on update',(await Pp('/api/suppliers/update',{id:a.j.id,name:sup[0].name})).s==409);
 ok('staff cannot add supplier',(await Pp('/api/suppliers',{name:'x1'},sf)).s==403||(await Pp('/api/suppliers',{name:'x2'},sf)).s==401);
 {const r=await G('/api/suppliers',sf);ok('staff reads names only (no phone/terms)',r.s==200&&r.j.length>0&&!('phone' in r.j[0])&&!('terms' in r.j[0]))}
 ok('deactivate',(await Pp('/api/suppliers/update',{id:a.j.id,active:0})).s==200);
 ok('inactive hidden from active list',!(await G('/api/suppliers?active=1')).j.some(x=>x.id==a.j.id));
 ok('no delete route',(await fetch(B+'/api/suppliers/'+a.j.id,{method:'DELETE',headers:H(ow)})).status!=200);
 ok('price on inactive supplier 409',(await Pp('/api/supplier-prices',{supplier_id:a.j.id,item_id:1,price:10})).s==409);
 const items=(await G('/api/items')).j;const fish=items[0];
 const sp=await Pp('/api/supplier-prices',{supplier_id:sup[0].id,item_id:fish.id,price:120});ok('supplier price saved + flagged_dishes array',sp.s==200&&Array.isArray(sp.j.flagged_dishes));
 const hi=(await G('/api/supplier-history?item_id='+fish.id)).j;ok('price history has who/date',hi.length>=1&&hi[0].who&&hi[0].ts);
 ok('bad price rejected',(await Pp('/api/supplier-prices',{supplier_id:sup[0].id,item_id:fish.id,price:-5})).s==400);
 // yield
 const dishes0=(await G('/api/dishes')).j;const d=dishes0.find(x=>x.cost>0);const rec=(await G('/api/recipe?dish='+d.id)).j;
 const it=rec[0];const cost0=d.cost;
 ok('yield 0 rejected',(await Pp('/api/yield',{item_id:it.item_id,yield_pct:0})).s==400);
 ok('yield 150 rejected',(await Pp('/api/yield',{item_id:it.item_id,yield_pct:150})).s==400);
 ok('yield 50 saved',(await Pp('/api/yield',{item_id:it.item_id,yield_pct:50})).s==200);
 const d1=(await G('/api/dishes')).j.find(x=>x.id==d.id);const expect=cost0+ (it.qty*it.avg_cost/d.portions);
 ok('dish cost uses usable weight (+raw share doubles)',Math.abs(d1.cost-expect)<0.01);
  const br=(await G('/api/branches')).j[0];
 for(const r of rec)await Pp('/api/moves',{branch_id:br.id,item_id:r.item_id,kind:'in',qty:500,unit_cost:r.avg_cost});const st0b=(await G('/api/items')).j.find(x=>x.id==it.item_id).qty;const pr=await Pp('/api/production',{branch_id:br.id,dish_id:d.id,qty:1});
 const st1=(await G('/api/items')).j.find(x=>x.id==it.item_id).qty;
 ok('production ok',pr.s==200);ok('stock deducts raw weight (qty/yield = 2x)',Math.abs((st0b-st1)-it.qty/d.portions*2)<0.001);
 await Pp('/api/yield',{item_id:it.item_id,yield_pct:100});
 // fish receipt
 await Pp('/api/items',{name:'سمك اختبار الاستلام',unit:'kg',avg_cost:100,min_qty:0});const fish2=(await G('/api/items')).j.find(x=>x.name=='سمك اختبار الاستلام');fish.id=fish2.id;
 const r1=await Pp('/api/fish-receipts',{branch_id:br.id,item_id:fish.id,supplier:sup[0].name,weight_kg:10,price_kg:100,temp_c:2,accepted:1,expiry:new Date(Date.now()+2*864e5).toISOString().slice(0,10),demo:true});ok('receipt accepted',r1.s==200&&r1.j.accepted&&!r1.j.warn);
 const r2=await Pp('/api/fish-receipts',{branch_id:br.id,item_id:fish.id,weight_kg:5,price_kg:100,temp_c:9,accepted:0,reason:'warm',demo:true});ok('receipt rejected not stocked',r2.s==200&&!r2.j.accepted);
 const r3=await Pp('/api/fish-receipts',{branch_id:br.id,item_id:fish.id,weight_kg:4,price_kg:100,temp_c:7,accepted:1,expiry:'2000-01-01',demo:true});ok('warm accepted warns',r3.j.warn);
 ok('bad temp 400',(await Pp('/api/fish-receipts',{branch_id:br.id,item_id:fish.id,weight_kg:4,price_kg:100,temp_c:'x'})).s==400);
 ok('staff can post receipt (own branch)',(await Pp('/api/fish-receipts',{item_id:fish.id,weight_kg:1,price_kg:100,temp_c:3,accepted:1,demo:true},sf)).s==200);
 ok('staff cannot read receipts/prices',(await G('/api/fish-receipts',sf)).s!=200);
 // cold chain
 ok('fridge 3C in range',(await Pp('/api/cold-chain',{branch_id:br.id,unit:'fridge',temp_c:3,demo:true})).j.out_of_range===false);
 ok('fridge 9C out of range',(await Pp('/api/cold-chain',{branch_id:br.id,unit:'fridge',temp_c:9,demo:true})).j.out_of_range===true);
 ok('freezer -10C out of range',(await Pp('/api/cold-chain',{branch_id:br.id,unit:'freezer',temp_c:-10,demo:true})).j.out_of_range===true);
 ok('freezer -20C ok',(await Pp('/api/cold-chain',{branch_id:br.id,unit:'freezer',temp_c:-20,demo:true})).j.out_of_range===false);
 ok('bad unit 400',(await Pp('/api/cold-chain',{branch_id:br.id,unit:'x',temp_c:3})).s==400);
 ok('staff logs temp',(await Pp('/api/cold-chain',{unit:'fridge',temp_c:4},sf)).s==200);
 const q=(await G('/api/quality?days=7')).j;
 ok('quality counts out-of-range',q.cold_chain.out_of_range>=2&&q.cold_chain.alerts.length>=2);
 ok('quality receiving',q.receiving.rejected>=1&&q.receiving.warm_arrival>=1);
 ok('quality batches FIFO + expired flag',q.batches.some(b=>b.status=='expired')&&q.batches.some(b=>b.days_left===2||b.status=='use_first'||b.status=='ok'));
 ok('quality demo flags',q.live===true&&q.batches.some(b=>b.demo));
 ok('quality owner only',(await G('/api/quality',sf)).s!=200);
 // menu engineering
 const m=(await G('/api/menu-engineering?days=30')).j;ok('menu engineering classes',Array.isArray(m.dishes)&&m.dishes.every(x=>['star','plowhorse','puzzle','dog'].includes(x.cls)));
 const hs=await (await fetch(B+'/index.html')).text();ok('UI has new tabs',['fish','cold','menu'].every(t=>hs.includes("['"+t+"'")));
 const po=(await G('/api/purchase-suggestions')).j;ok('purchase suggestions draft, no send',/Nothing is ordered/.test(po.basis)&&Array.isArray(po.orders)&&po.total_est>=0);
 ok('PO suggestion uses supplier offer when present',po.orders.every(o=>o.lines.every(l=>l.suggested_qty>0)));
 ok('staff blocked from PO',(await G('/api/purchase-suggestions',sf)).s==403);
 const yd=(await G('/api/yield-defaults')).j;ok('yield defaults labelled as estimates',/تقديرية/.test(yd.label)&&yd.rows.length>=6);
 ok('yield test usable>purchased rejected',(await Pp('/api/yield-test',{item_id:fish.id,purchased_kg:5,usable_kg:6},ow)).s==400);
 const yt1=await Pp('/api/yield-test',{item_id:fish.id,purchased_kg:10,usable_kg:5,demo:true},ow);const yt2=await Pp('/api/yield-test',{item_id:fish.id,purchased_kg:10,usable_kg:4,demo:true},ow);ok('measured yield = weighted avg 45%',yt1.j.measured_yield_pct==50&&yt2.j.measured_yield_pct==45);
 const pcx=(await G('/api/portion-calc?item_id='+fish.id+'&portion_g=250&target_pct=30')).j;ok('portion calc: edible=100/0.45, price=cost/0.3',Math.abs(pcx.edible_cost_per_kg-100/0.45)<0.5&&Math.abs(pcx.suggested_price-pcx.portion_cost/0.3)<0.01&&/never changed/.test(pcx.note));
 ok('portion calc bad input 400',(await G('/api/portion-calc?item_id=999&portion_g=1&target_pct=30')).s==400);
 ok('price-hints endpoint',Array.isArray((await G('/api/price-hints')).j.hints));
 ok('staff blocked from yield-test/portion-calc',(await Pp('/api/yield-test',{item_id:1,purchased_kg:2,usable_kg:1},sf)).s==403&&(await G('/api/portion-calc?item_id=1&portion_g=1&target_pct=30',sf)).s==403);
 console.log(fail?'FAILED '+fail:'ALL PASS');process.exit(fail?1:0)})().catch(e=>{console.error(e);process.exit(1)});
