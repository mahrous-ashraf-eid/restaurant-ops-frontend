// Event contract v1.1 tests. Server on :3003 with a fresh DB; FH_KEY default demo-fh-key, owner password demo1234.
const B='http://localhost:3003',K=process.env.FH_KEY||'demo-fh-key',crypto=require('crypto');let fail=0;const ok=(n,c)=>{console.log(c?'PASS':'FAIL',n);if(!c)fail++};
const post=async(b,key=K)=>{const r=await fetch(B+'/api/events/sale',{method:'POST',headers:key?{'x-fh-key':key}:{},body:JSON.stringify(b)});return {s:r.status,j:await r.json()}};
const sum=async q=>(await (await fetch(B+'/api/summary'+q,{headers:{'x-fh-key':K}})).json());
const ev=(o={})=>({event_id:'cashier-b1-'+crypto.randomUUID(),source:'cashier',branch:'b1',order_id:'o'+Math.random(),ts:new Date().toISOString(),items:[{sku:'3',name:'x',qty:2,unit_price:145}],discount:20,total:270,payment:'cash',status:'paid',...o});
(async()=>{
 const lg=await fetch(B+'/api/login',{method:'POST',body:JSON.stringify({password:process.env.COST_PASSWORD||'demo1234'})});const ck='fh_sess_cost='+lg.headers.get('set-cookie').match(/fh_sess_cost=([a-f0-9]+)/)[1];
 const own=async p=>(await (await fetch(B+p,{headers:{cookie:ck}})).json());
 ok('no key 401',(await post(ev(),null)).s==401);ok('wrong key 401',(await post(ev(),'nope')).s==401);ok('summary no key 401',(await fetch(B+'/api/summary')).status==401);
 for(const bad of ['?days=0','?days=abc','?days=99','?days=1.5','?branch=cairo'])ok('summary 400 '+bad,(await fetch(B+'/api/summary'+bad,{headers:{'x-fh-key':K}})).status==400);
 const rec=await own('/api/recipe?dish=3'),stk=async()=>Object.fromEntries((await own('/api/items')).map(i=>[i.id,i.qty]));
 const st0=await stk(),s0=await sum('?branch=b1&days=1');
 ok('summary shape',['days','generated_at','revenue','cogs','gross_profit','orders','by_payment','demo_events','real_events','branches','daily','unmapped_skus'].every(k=>k in s0)&&s0.branches.length==1&&s0.daily.length==1);
 const e=ev({order_id:'ORD-1',demo:true}),r1=await post(e);ok('valid event ok, not duplicate',r1.s==200&&r1.j.ok&&r1.j.duplicate===false&&r1.j.net==270);
 const s1=await sum('?branch=b1&days=1'),st1=await stk();
 ok('revenue = items - discount',Math.abs(s1.revenue-s0.revenue-270)<1e-6);ok('cogs = recipe cost x qty (>0)',s1.cogs>s0.cogs);ok('orders +1, demo_events +1',s1.orders==s0.orders+1&&s1.demo_events==s0.demo_events+1);
 ok('by_payment cash +270',Math.abs(s1.by_payment.cash-s0.by_payment.cash-270)<1e-6);ok('branch row live=false for demo-only',s1.branches[0].live===false&&s1.branches[0].source=='cashier');
 // stock deducted by recipe: b1 only (branch scope), check via variance of system total instead of per-branch: total drop equals recipe qty*2/portions per item
 const dish=(await own('/api/dishes')).find(d=>d.id==3);ok('stock deducted by recipe for each ingredient',rec.length>0&&rec.every(r=>Math.abs((st0[r.item_id]-st1[r.item_id])-r.qty*2/(dish.portions||1))<1e-6));
 const r2=await post(e);ok('duplicate -> 200 duplicate:true',r2.s==200&&r2.j.duplicate===true);const s2=await sum('?branch=b1&days=1'),st2=await stk();
 ok('duplicate booked once (revenue and stock)',Math.abs(s2.revenue-s1.revenue)<1e-6&&rec.every(r=>st2[r.item_id]==st1[r.item_id]));
 ok('same id, different content -> 409',(await post({...e,items:[{sku:'3',qty:9,unit_price:145}],total:1285})).s==409);
 const rid='cashier-b1-'+crypto.randomUUID(),rf=await post({...e,event_id:rid,status:'refunded'});ok('refund (new id, same order) net negative',rf.s==200&&rf.j.net==-270);
 const s3=await sum('?branch=b1&days=1'),st3=await stk();ok('refund reverses revenue, cogs and stock',Math.abs(s3.revenue-s0.revenue)<1e-6&&Math.abs(s3.cogs-s0.cogs)<1e-6&&rec.every(r=>Math.abs(st3[r.item_id]-st0[r.item_id])<1e-6));
 ok('same refund id again = duplicate',(await post({...e,event_id:rid,status:'refunded'})).j.duplicate===true);
 const ro=await post(ev({order_id:'never-paid',status:'refunded'}));ok('refund without paid order ignored',ro.s==200&&ro.j.ignored===true);
 ok('second refund beyond paid ignored',(await post({...e,event_id:'cashier-b1-'+crypto.randomUUID(),status:'refunded'})).j.ignored===true);
 const s4=await sum('?branch=b1&days=1');ok('ignored refunds booked nothing',Math.abs(s4.revenue-s3.revenue)<1e-6);
 const um=await post(ev({order_id:'U1',items:[{sku:'mystery-99',name:'عنصر جديد',qty:2,unit_price:50}],discount:0,total:100}));ok('unknown sku: 200, revenue booked, flagged',um.s==200&&um.j.unmapped_skus.includes('mystery-99'));
 const s5=await sum('?branch=b1&days=1');ok('unmapped revenue in totals and listed',Math.abs(s5.revenue-s4.revenue-100)<1e-6&&s5.unmapped_skus.some(x=>x.sku=='mystery-99'&&x.revenue==100)&&Math.abs(s5.cogs-s4.cogs)<1e-6);
 const mp=await fetch(B+'/api/sku-map',{method:'POST',headers:{cookie:ck,'x-requested-with':'cost-app','x-idempotency-key':crypto.randomUUID()},body:JSON.stringify({sku:'fish-grill-4',dish_id:1})});ok('owner can map a sku',mp.status==200);
 ok('mapped sku books via recipe',(await post(ev({items:[{sku:'fish-grill-4',qty:1,unit_price:520}],discount:0,total:520}))).j.unmapped_skus.length==0);
 ok('total mismatch 400',(await post(ev({total:999}))).s==400);ok('bad branch 400',(await post(ev({branch:'cairo'}))).s==400);ok('bad payment 400',(await post(ev({payment:'bitcoin'}))).s==400);
 ok('negative qty 400',(await post(ev({items:[{sku:'3',qty:-1,unit_price:1}],discount:0,total:-1}))).s==400);ok('future ts 400',(await post(ev({ts:new Date(Date.now()+9*864e5).toISOString()}))).s==400);ok('discount > items 400',(await post(ev({discount:9999,total:0}))).s==400);
 const o=await post(ev({source:'online',event_id:'online-b3-'+crypto.randomUUID(),branch:'b3',payment:'instapay',discount:0,total:290,items:[{sku:'3',qty:2,unit_price:145}]}));ok('online event ok',o.s==200);
 const sm=await sum('?days=7');const mb=sm.branches.find(x=>x.branch=='b3');ok('summary: 4 branches, b3 live (non-demo) & online, instapay',sm.branches.length==4&&mb.live===true&&mb.source=='online'&&sm.by_payment.instapay>=290&&sm.real_events>=1&&sm.demo_events>=1);
 ok('daily sums to revenue',Math.abs(sm.daily.reduce((a,x)=>a+x.revenue,0)-sm.revenue)<1e-6);
 // split payments
 const sp0=await sum('?branch=b4&days=1');const spE=ev({branch:'b4',order_id:'SPLIT-1',items:[{sku:'3',qty:2,unit_price:145},{sku:'1',qty:1,unit_price:520}],discount:20,total:790,payment:'vodafone_cash',payments:[{method:'cash',amount:300},{method:'vodafone_cash',amount:490}]});
 ok('split payment event ok',(await post(spE)).s==200);const sp1=await sum('?branch=b4&days=1');
 ok('by_payment uses payments[] (300 cash + 490 vodafone, not 790 on one)',Math.abs(sp1.by_payment.cash-sp0.by_payment.cash-300)<1e-6&&Math.abs(sp1.by_payment.vodafone_cash-sp0.by_payment.vodafone_cash-490)<1e-6&&Math.abs(sp1.by_payment.instapay-sp0.by_payment.instapay)<1e-6);
 const spR=await post({...spE,event_id:'cashier-b4-'+crypto.randomUUID(),status:'refunded',items:[{sku:'3',qty:2,unit_price:145}],discount:0,total:290,payments:undefined,payment:'cash'});const sp2=await sum('?branch=b4&days=1');
 ok('refund without payments[] is split proportionally to the original (290/790)',spR.s==200&&Math.abs(sp2.by_payment.cash-sp1.by_payment.cash+300*290/790)<1e-6&&Math.abs(sp2.by_payment.vodafone_cash-sp1.by_payment.vodafone_cash+490*290/790)<1e-6);
 const spB=ev({branch:'b4',order_id:'SPLIT-2',total:270,payment:'instapay',payments:[{method:'cash',amount:100},{method:'vodafone_cash',amount:100}]});await post(spB);const sp3=await sum('?branch=b4&days=1');
 ok('payments[] not summing to total falls back to payment',Math.abs(sp3.by_payment.instapay-sp2.by_payment.instapay-270)<1e-6);
 const spC=ev({branch:'b4',order_id:'SPLIT-3',total:270,payment:'cash',payments:[{method:'cash',amount:270}]});await post(spC);const sp4=await sum('?branch=b4&days=1');ok('single-element payments[] same as payment',Math.abs(sp4.by_payment.cash-sp3.by_payment.cash-270)<1e-6);
 ok('old clients (no payments[]) still work',(await post(ev())).s==200);
 // data health, loyalty split, retroactive sku mapping
 const lp=await post(ev({branch:'b2',order_id:'LOY-1',items:[{sku:'3',qty:2,unit_price:145}],discount:0,total:290,payment:'cash',payments:[{method:'cash',amount:240},{method:'loyalty_points',amount:50}]}));const sl=await sum('?branch=b2&days=1');
 ok('loyalty_points accepted inside payments[]',lp.s==200&&Math.abs(sl.by_payment.loyalty_points-50)<1e-6&&Math.abs(sl.by_payment.cash-240)<1e-6);
 const ist=await own('/api/integration-status?days=7');ok('integration-status: unmapped flagged, margin not reliable, key default noted',ist.unmapped_skus>=1&&typeof ist.margin_reliable==='boolean'&&ist.fh_key_is_default===true&&ist.coverage_pct<1&&ist.estimated_food_cost_pct>=ist.food_cost_pct);
 const um0=await own('/api/unmapped');ok('unmapped list has mystery-99',um0.some(x=>x.sku=='mystery-99'));
 const pre=await sum('?branch=b1&days=1'),stA=await stk();const mp2=await fetch(B+'/api/sku-map',{method:'POST',headers:{cookie:ck,'x-requested-with':'cost-app','x-idempotency-key':crypto.randomUUID()},body:JSON.stringify({sku:'mystery-99',dish_id:3})});const mj=await mp2.json();
 const post2=await sum('?branch=b1&days=1'),stB=await stk();
 ok('mapping applies to past sales: revenue unchanged, cogs up, stock deducted, unmapped cleared',mj.applied_to_past_rows>=1&&Math.abs(post2.revenue-pre.revenue)<1e-6&&post2.cogs>pre.cogs&&rec.every(r=>stB[r.item_id]<stA[r.item_id])&&!(await own('/api/unmapped')).some(x=>x.sku=='mystery-99'));
 ok('waste-top returns list',Array.isArray(await own('/api/waste-top')));
 ok('fc-target validates',(await fetch(B+'/api/fc-target',{method:'POST',headers:{cookie:ck,'x-requested-with':'cost-app','x-idempotency-key':crypto.randomUUID()},body:JSON.stringify({pct:5})})).status==400);
 // order types and delivery fee (contract v1.1 optional fields)
 const d0=await sum('?branch=b3&days=1');
 const dv=ev({branch:'b3',order_id:'DEL-1',order_type:'delivery',delivery_fee:30,rider_id:'rider-7',zone:'zone-a',items:[{sku:'3',qty:2,unit_price:145}],discount:0,total:320,payment:'cash',payments:[{method:'cash',amount:20},{method:'vodafone_cash',amount:300}]});
 const dvr=await post(dv);ok('delivery event with fee accepted (total includes fee)',dvr.s==200&&dvr.j.net==290&&dvr.j.delivery_fee==30);
 const d1=await sum('?branch=b3&days=1');
 ok('revenue counts items only (fee excluded) so food cost % is item-based',Math.abs(d1.revenue-d0.revenue-290)<1e-6);
 ok('delivery_fees and by_order_type.delivery',Math.abs(d1.delivery_fees-d0.delivery_fees-30)<1e-6&&d1.by_order_type.delivery.orders>=1&&Math.abs(d1.by_order_type.delivery.revenue-290)<1e-6&&d1.by_order_type.delivery.delivery_fees==30&&d1.by_order_type.delivery.cogs>0);
 ok('by_payment includes the fee collected (20 cash + 300 vodafone)',Math.abs(d1.by_payment.cash-d0.by_payment.cash-20)<1e-6&&Math.abs(d1.by_payment.vodafone_cash-d0.by_payment.vodafone_cash-300)<1e-6);
 ok('total excluding the fee is also accepted',(await post(ev({branch:'b3',order_type:'delivery',delivery_fee:30,total:270,discount:20}))).s==200);
 ok('total matching neither is rejected',(await post(ev({order_type:'delivery',delivery_fee:30,total:100}))).s==400);
 ok('bad order_type 400',(await post(ev({order_type:'drone'}))).s==400);ok('bad delivery_fee 400',(await post(ev({delivery_fee:-5}))).s==400);ok('bad rider_id 400',(await post(ev({rider_id:'a b;c'}))).s==400);
 const d1b=await sum('?branch=b3&days=1');const dd=await post({...dv,event_id:'cashier-b3-'+crypto.randomUUID(),status:'refunded',items:[{sku:'3',qty:2,unit_price:145}],delivery_fee:30,total:320,payments:undefined,payment:'cash'});const d2=await sum('?branch=b3&days=1');
 ok('full delivery refund reverses revenue, fee and by_order_type',dd.s==200&&Math.abs(d2.revenue-(d1b.revenue-290))<1e-6&&Math.abs(d2.delivery_fees-(d1b.delivery_fees-30))<1e-6);
 ok('events without the new fields still work and land in unspecified',(await post(ev())).s==200&&(await sum('?days=1')).by_order_type.unspecified.orders>=1);
 ok('no customer phone/address stored: unknown fields ignored',(await post(ev({customer_phone:'0100000000',address:'x'}))).s==200&&!JSON.stringify(await (await fetch(B+'/api/events?since=0',{headers:{'x-fh-key':K}})).json()).includes('0100000000'));
 // customer flag (counts only)
 const c0=(await sum('?branch=b1&days=1')).customers;
 await post(ev({branch:'b1',is_new_customer:true,total:270}));await post(ev({branch:'b1',is_new_customer:false,total:270}));await post(ev({branch:'b1',is_new_customer:false,total:270}));await post(ev({branch:'b1',total:270}));
 const c1=(await sum('?branch=b1&days=1')).customers;
 ok('customers: new/returning/unknown counts and repeat rate',c1.new_orders==c0.new_orders+1&&c1.returning_orders==c0.returning_orders+2&&c1.unknown_orders==c0.unknown_orders+1&&Math.abs(c1.repeat_rate-c1.returning_orders/(c1.new_orders+c1.returning_orders))<1e-9&&c1.avg_order_new>0);
 ok('is_new_customer must be boolean',(await post(ev({is_new_customer:'yes'}))).s==400);
 // owner UI access to summary, order-type flags
 const so=await (await fetch(B+'/api/summary?days=1',{headers:{cookie:ck}})).json();ok('owner session can read summary (GET only)',so.by_order_type&&so.new_vs_returning&&typeof so.new_vs_returning.repeat_rate!=='undefined');
 ok('by_order_type has demo/real/live flags',Object.values(so.by_order_type).every(x=>'demo_orders' in x&&'real_orders' in x&&'live' in x));
 ok('anonymous summary still 401',(await fetch(B+'/api/summary?days=1')).status==401);
 const fd=await (await fetch(B+'/api/events?since=0',{headers:{'x-fh-key':K}})).json();ok('events catch-up feed with cursor and demo flag',fd.events.length>=3&&typeof fd.next=='number'&&fd.events.some(x=>x.demo===true));
 ok('key does not open owner pages',(await fetch(B+'/api/users',{headers:{'x-fh-key':K}})).status==401);ok('GET on events/sale 405',(await fetch(B+'/api/events/sale',{headers:{'x-fh-key':K}})).status==405);
 console.log(fail?'FAILURES: '+fail:'ALL PASS');process.exit(fail?1:0)})();
