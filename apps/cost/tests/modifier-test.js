const B='http://localhost:3003',K='demo-fh-key',crypto=require('crypto');let fail=0;const ok=(n,c)=>{console.log(c?'PASS':'FAIL',n);if(!c)fail++};
const post=async b=>{const r=await fetch(B+'/api/events/sale',{method:'POST',headers:{'x-fh-key':K},body:JSON.stringify(b)});return {s:r.status,j:await r.json()}};
const id=()=>'cashier-b1-'+crypto.randomUUID();
const ev=(mods,o={})=>({event_id:id(),source:'cashier',branch:'b1',order_id:'m'+Math.random(),ts:new Date().toISOString(),items:[{sku:'3',name:'x',qty:2,unit_price:145,modifiers:mods}],discount:0,total:290,payment:'cash',status:'paid',...o});
(async()=>{const lg=await fetch(B+'/api/login',{method:'POST',body:JSON.stringify({password:'demo1234'})});const ck={cookie:'fh_sess_cost='+lg.headers.get('set-cookie').match(/fh_sess_cost=([a-f0-9]+)/)[1]};
const H=()=>({...ck,'x-requested-with':'cost-app','x-idempotency-key':crypto.randomUUID()});
const today=new Date().toLocaleDateString('en-CA',{timeZone:'Africa/Cairo'});const J=async u=>await (await fetch(B+u,{headers:ck})).json();
const items=await J('/api/items');const oil=items.find(i=>/زيت/.test(i.name))||items[0],lem=items.find(i=>/ليمون/.test(i.name))||items[1];
const stk=async()=>Object.fromEntries((await J('/api/items')).map(i=>[i.id,i.qty]));
const rep=()=>J('/api/report?from='+today+'&to='+today+'&branch=1');
const same=(a,b)=>Object.keys(a).every(k=>Math.abs(a[k]-b[k])<1e-9);
const PM=(b)=>fetch(B+'/api/modifiers',{method:'POST',headers:H(),body:JSON.stringify(b)});
// definitions
ok('special exists with no ingredients',(await J('/api/modifiers')).some(m=>m.code=='special'&&m.ingredients.length==0));
let r=await PM({code:'fry',name:'مقلي',ingredients:[{item_id:oil.id,qty:0.05},{item_id:lem.id,qty:0.5}]});ok('define fry (oil 0.05, lemon 0.5 per unit)',r.status==200);
const fry=(await J('/api/modifiers')).find(m=>m.code=='fry');ok('definition saved with cost per unit',fry.ingredients.length==2&&fry.cost_per_unit>0);
ok('bad code / ingredient / special-with-ingredients rejected',(await PM({code:'Bad Code',name:'x',ingredients:[]})).status==400&&(await PM({code:'g2',name:'x',ingredients:[{item_id:99999,qty:1}]})).status==400&&(await PM({code:'special',name:'x',ingredients:[{item_id:oil.id,qty:1}]})).status==400);
await PM({code:'grill',name:'مشوي',ingredients:[]});
// baseline sale without modifiers for comparison
const SA=await stk(),RA=await rep();const p0=ev([]);await post(p0);const SB=await stk(),RB=await rep();
const baseDelta=Object.fromEntries(Object.keys(SA).map(k=>[k,SA[k]-SB[k]]));const baseCogs=RB.cogs-RA.cogs;
// sale with fry
const q=ev([{code:'fry'}]);const r1=await post(q);ok('sale with modifier accepted, no unmapped',r1.s==200&&r1.j.unmapped_skus.length==0);
const SC=await stk(),RC=await rep();
ok('extra oil deducted = 0.05 x 2 units',Math.abs((SB[oil.id]-SC[oil.id])-(baseDelta[oil.id]+0.1))<1e-6);
ok('extra lemon deducted = 0.5 x 2 units',Math.abs((SB[lem.id]-SC[lem.id])-(baseDelta[lem.id]+1))<1e-6);
const modCost=2*fry.cost_per_unit;ok('COGS includes modifier cost',Math.abs((RC.cogs-RB.cogs)-(baseCogs+modCost))<0.02);
ok('revenue unchanged by modifier',Math.abs((RC.revenue-RB.revenue)-(RB.revenue-RA.revenue))<1e-6);
// qty multiplier
const SD0=await stk();const q2=ev([{code:'fry',qty:3}]);await post(q2);const SD1=await stk();ok('modifier qty 3 triples the extra',Math.abs((SD0[oil.id]-SD1[oil.id])-(baseDelta[oil.id]+0.3))<1e-6);
// duplicate
const SE=await stk(),RE=await rep();ok('same event again = duplicate, no change',(await post(q)).j.duplicate===true&&same(SE,await stk())&&Math.abs((await rep()).cogs-RE.cogs)<1e-9);
ok('same id with different modifiers = 409',(await post({...q,items:[{sku:'3',name:'x',qty:2,unit_price:145,modifiers:[{code:'grill'}]}]})).s==409);
// refund restock true: everything back
const S1=await stk(),R1=await rep();const q3=ev([{code:'fry'}]);await post(q3);const rf=await post({...q3,event_id:id(),status:'refunded',restock:true});
ok('refund restock:true accepted',rf.s==200&&rf.j.net<0);ok('stock fully back incl. modifier ingredients',same(S1,await stk()));const R2=await rep();
ok('COGS and revenue back incl. modifier cost',Math.abs(R2.cogs-R1.cogs)<0.02&&Math.abs(R2.revenue-R1.revenue)<0.01);
// refund restock false: stock stays, cost goes to waste, COGS reversed
const q4=ev([{code:'fry'}]);await post(q4);const S3=await stk(),R3=await rep();await post({...q4,event_id:id(),status:'refunded',restock:false});const S4=await stk(),R4=await rep();
ok('restock:false keeps stock as after the sale',same(S3,S4));ok('restock:false books recipe+modifier cost as waste, COGS reversed',R4.waste>R3.waste&&Math.abs((R4.waste-R3.waste)-(R3.cogs-R4.cogs))<0.02);
// unknown code
const S5=await stk();const q5=ev([{code:'nosuch'}]);const u=await post(q5);ok('unknown code accepted and listed as unmapped',u.s==200&&u.j.unmapped_skus.includes('modifier:nosuch (no definition)'));
const S6=await stk();ok('unknown code costs nothing extra (only the dish recipe)',Math.abs((S5[oil.id]-S6[oil.id])-baseDelta[oil.id])<1e-6);
// special and grill: no ingredients, no effect
const S7=await stk();await post(ev([{code:'special'},{code:'grill'}]));const S8=await stk();ok('special/grill with no ingredients = dish recipe only',Math.abs((S7[oil.id]-S8[oil.id])-baseDelta[oil.id])<1e-6&&Math.abs((S7[lem.id]-S8[lem.id])-baseDelta[lem.id])<1e-6);
// validation
ok('bad modifiers shape rejected (400)',(await post(ev('fry'))).s==400&&(await post(ev([{code:'a b'}]))).s==400&&(await post(ev([{code:'fry',qty:0}]))).s==400&&(await post(ev(new Array(11).fill({code:'fry'})))).s==400);
// waste event with modifier
const SW=await stk(),RW=await rep();const w=await post({event_id:id(),source:'cashier',branch:'b1',order_id:'w1',ts:new Date().toISOString(),status:'waste',waste_reason:'اتحرق في المطبخ',total:300,items:[{sku:'3',name:'x',qty:1,modifiers:[{code:'fry'}]}]});
const SX=await stk(),RX=await rep();ok('waste event with modifier accepted',w.s==200&&w.j.waste_cost>0);ok('waste event takes modifier oil too',Math.abs((SW[oil.id]-SX[oil.id])-(baseDelta[oil.id]/2+0.05))<1e-6);
ok('waste event: no revenue/COGS, waste up by returned cost',Math.abs(RX.revenue-RW.revenue)<1e-9&&Math.abs(RX.cogs-RW.cogs)<1e-9&&Math.abs((RX.waste-RW.waste)-w.j.waste_cost)<0.05);
// variance: modifier use is expected consumption (not unexplained)
const v=await J('/api/variance?from='+today+'&to='+today+'&branch=1');const vo=v.find(x=>x.item==oil.name);ok('variance theoretical includes modifier oil (not all shown as unexplained)',vo.theoretical>0&&vo.theoretical>=0.1+0.3);
process.exit(fail?1:0)})();
