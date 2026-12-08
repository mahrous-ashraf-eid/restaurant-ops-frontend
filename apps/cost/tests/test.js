// Security + behaviour tests. Run: node test.js (server must run on :3003 with default demo creds)
const crypto=require('crypto');const B='http://localhost:3003';let fail=0;const ok=(n,c)=>{console.log(c?'PASS':'FAIL',n);if(!c)fail++};
async function accounting(HH){
 const g=async p=>(await (await fetch(B+p,{headers:HH})).json());const P2=async(p,b)=>(await fetch(B+p,{method:'POST',headers:{...HH,'x-idempotency-key':crypto.randomUUID()},body:JSON.stringify(b)})).json();
 const day=new Date().toLocaleDateString('en-CA',{timeZone:'Africa/Cairo'}),Q='?from='+day+'&to='+day+'&branch=4';
 for(const bad of ['?from=2026-13-45','?from=abc','?to=2026-02-30','?from=2026-11-24&to=2026-11-01','?branch=x','?branch=1.5'])ok('invalid input rejected 400 '+bad,(await fetch(B+'/api/report'+bad,{headers:HH})).status==400);
 ok('absent dates keep default (200)',(await fetch(B+'/api/report',{headers:HH})).status==200);
 const r0=await g('/api/report'+Q);
 // known sale: dish 3 x4 at branch 4 -> revenue 145*4, cogs = recipe cost*4 at today's average
 const dish=(await g('/api/dishes')).find(d=>d.id==3);await P2('/api/sales',{branch_id:4,dish_id:3,qty:4});
 const r1=await g('/api/report'+Q);ok('sale adds exact revenue',Math.abs(r1.revenue-r0.revenue-4*dish.price)<1e-6);ok('sale adds exact recipe cogs',Math.abs(r1.cogs-r0.cogs-4*dish.cost)<1e-6);ok('sale adds no waste',Math.abs(r1.waste-r0.waste)<1e-9);
 // known waste: 3 kg item 1 at branch 4
 const it=(await g('/api/items')).find(i=>i.id==1);await P2('/api/moves',{kind:'waste',branch_id:4,item_id:1,qty:3,note:'تلف'});
 const r2=await g('/api/report'+Q);ok('waste adds exact booked waste',Math.abs(r2.waste-r1.waste-3*it.avg_cost)<1e-6);
 ok('waste does not change cogs (no double count)',Math.abs(r2.cogs-r1.cogs)<1e-9);
 ok('profit falls by waste once',Math.abs((r1.gross_profit-r2.gross_profit)-3*it.avg_cost)<1e-6);
 ok('margin formula = (rev-cogs-waste)/rev',Math.abs(r2.margin-(r2.revenue-r2.cogs-r2.waste)/r2.revenue)<1e-9);
 // historical vs revaluation: a later price change must NOT change already booked cost
 await P2('/api/moves',{kind:'in',branch_id:4,item_id:1,qty:500,unit_cost:900});
 const r3=await g('/api/report'+Q);ok('later price rise does not revalue booked cogs',Math.abs(r3.cogs-r2.cogs)<1e-9);ok('later price rise does not revalue booked waste',Math.abs(r3.waste-r2.waste)<1e-9);
 ok('report discloses valuation basis and revalued-row count',r3.valuation&&r3.valuation.basis.includes('booked')&&Number.isInteger(r3.valuation.revalued_rows));
 ok('all rows in fresh data are booked (0 revalued), booked rows counted',r3.valuation.revalued_rows==0&&r3.valuation.booked_rows>0);
 const v=await g('/api/variance');ok('variance labelled current average cost',v.every(x=>x.valuation=='current average cost'));
}
async function users(HH){
 const post=(p,b,h)=>fetch(B+p,{method:'POST',headers:h||HH,body:JSON.stringify(b)});
 let r=await post('/api/users',{username:'sara',name:'سارة',branch_id:2,password:'short',must_change:false});ok('weak password rejected',r.status==400);
 r=await post('/api/users',{username:'sara',name:'سارة',branch_id:2,password:'Sara-pass-2026',must_change:false});ok('owner creates staff user',r.status==200);
 r=await post('/api/users',{username:'sara',name:'x',branch_id:2,password:'Another-pass-1',must_change:false});ok('duplicate username rejected 409',r.status==409);
 r=await post('/api/users',{username:'owner',name:'x',branch_id:2,password:'Another-pass-1',must_change:false});ok('reserved username rejected',r.status==400);
 const list=await (await fetch(B+'/api/users',{headers:HH})).json();ok('user list has no password hashes',list.length>=4&&list.every(u=>!('pw' in u)&&!Object.values(u).some(v=>typeof v=='string'&&/[a-f0-9]{32,}/.test(v))));
 const sara=list.find(u=>u.username=='sara');
 let l=await fetch(B+'/api/login',{method:'POST',body:JSON.stringify({user:'sara',password:'Sara-pass-2026'})});ok('person login works',l.ok);
 const S={cookie:l.headers.get('set-cookie').split(';')[0],'x-requested-with':'cost-app'},K3=()=>({...S,'x-idempotency-key':crypto.randomUUID()});
 ok('sara bound to branch 2',(await (await fetch(B+'/api/branches',{headers:S})).json())[0].id==2);
 r=await post('/api/counts',{branch_id:1,item_id:1,counted_qty:3},K3());ok('sara foreign branch 403',r.status==403);
 r=await post('/api/counts',{item_id:1,counted_qty:3},K3());ok('sara own-branch count ok',r.status==200);
 const au=await (await fetch(B+'/api/audit',{headers:HH})).json();ok('audit attributes action to sara',au.some(a=>a.action=='count'&&a.detail.includes('[by sara, staff]')));
 r=await fetch(B+'/api/users',{headers:S});ok('staff cannot list users',r.status==403);
 r=await post('/api/users',{username:'evil',name:'x',branch_id:1,password:'Evil-pass-1234',must_change:false},S);ok('staff cannot create users',r.status==403);
 r=await post('/api/users/password',{id:1,password:'Evil-pass-1234',must_change:false},S);ok('staff cannot reset passwords',r.status==403);
 r=await post('/api/users/active',{id:sara.id,active:false});ok('owner disables sara',r.status==200);
 r=await fetch(B+'/api/items',{headers:S});ok('disabled user existing session rejected 401',r.status==401);
 l=await fetch(B+'/api/login',{method:'POST',body:JSON.stringify({user:'sara',password:'Sara-pass-2026'})});ok('disabled user cannot log in',l.status==401);
 await post('/api/users/active',{id:sara.id,active:true});await post('/api/users/password',{id:sara.id,password:'New-pass-2026-x',must_change:false});
 l=await fetch(B+'/api/login',{method:'POST',body:JSON.stringify({user:'sara',password:'Sara-pass-2026'})});ok('old password rejected after reset',l.status==401);
 l=await fetch(B+'/api/login',{method:'POST',body:JSON.stringify({user:'sara',password:'New-pass-2026-x'})});ok('new password works after re-enable',l.ok);
}
async function roles(HH){
 const lg=async(u,p)=>fetch(B+'/api/login',{method:'POST',body:JSON.stringify({user:u,password:p})});
 ok('staff login wrong password rejected',(await lg('staff1','demo1234')).status==401);
 ok('staff for unknown branch rejected',(await lg('staff99','staff1234')).status==401);
 const r=await lg('staff1','staff1234');ok('staff login',r.ok);const SH={cookie:r.headers.get('set-cookie').split(';')[0],'x-requested-with':'cost-app'};
 const g=async p=>fetch(B+p,{headers:SH});const K2=()=>({...SH,'x-idempotency-key':crypto.randomUUID()});
 for(const p of ['/api/report','/api/branch-report','/api/variance','/api/owner-feed','/api/supplier-prices','/api/audit','/api/price-alerts','/api/waste-reasons','/api/export.csv','/api/recipe?dish=1','/api/rate'])ok('staff forbidden '+p,(await g(p)).status==403);
 const ds=await (await g('/api/dishes')).json();ok('staff dishes hide cost/profit',ds.length&&ds.every(d=>!('cost' in d)&&!('profit' in d)));
 const its=await (await g('/api/items')).json();ok('staff items hide avg_cost',its.every(i=>!('avg_cost' in i)&&!('value' in i)));
 const br=await (await g('/api/branches')).json();ok('staff sees only own branch',br.length==1&&br[0].id==1);
 const sb=await (await g('/api/stock-by-branch')).json();ok('staff stock-by-branch only own branch',sb.every(i=>i.branches.length==1));
 // branch omitted by client: server binds the session branch
 let x=await fetch(B+'/api/counts',{method:'POST',headers:K2(),body:JSON.stringify({item_id:1,counted_qty:7})});const xo=await x.json();
 const cs=await (await fetch(B+'/api/counts',{headers:SH})).json();ok('staff count bound to session branch (branch omitted)',x.status==200&&cs[0]&&cs[0].branch=='فرع ١'&&cs[0].counted_qty==7);
 {const c0=(await (await fetch(B+'/api/counts',{headers:SH})).json()).length,m0=(await (await fetch(B+'/api/moves',{headers:SH})).json()).length;
  const adm=async()=>await (await fetch(B+'/api/audit',{headers:HH})).json();const a0=(await adm()).length;
  for(const [pth,body] of [['/api/counts',{branch_id:2,item_id:1,counted_qty:1}],['/api/moves',{kind:'in',branch_id:2,item_id:1,qty:5,unit_cost:1}],['/api/production',{branch_id:2,dish_id:3,qty:1}],['/api/sales',{branch_id:2,dish_id:3,qty:1}]]){const rr=await fetch(B+pth,{method:'POST',headers:K2(),body:JSON.stringify(body)});ok('foreign branch rejected 403 '+pth,rr.status==403)}
  ok('no counts/moves/audit changes on rejection',(await (await fetch(B+'/api/counts',{headers:SH})).json()).length==c0&&(await (await fetch(B+'/api/moves',{headers:SH})).json()).length==m0&&(await adm()).length==a0);
  const cc=await (await fetch(B+'/api/counts',{headers:SH})).json();ok('staff counts have no money fields',cc.every(z=>!('diff_cost' in z)));
  ok('staff count response hides money',!('diff_cost' in xo));}
 {const avg=async()=>(await (await fetch(B+'/api/items',{headers:HH})).json()).find(i=>i.id==1).avg_cost;const a0=await avg();
  let rr=await fetch(B+'/api/moves',{method:'POST',headers:K2(),body:JSON.stringify({kind:'in',item_id:1,qty:5,unit_cost:1})});ok('staff supplying a price rejected 403',rr.status==403);
  rr=await fetch(B+'/api/moves',{method:'POST',headers:K2(),body:JSON.stringify({kind:'in',item_id:1,qty:5})});ok('staff quantity-only receipt accepted',rr.status==200);
  ok('staff receipt leaves unit avg cost unchanged',(await avg())===a0);
  const val=async()=>(await (await fetch(B+'/api/items',{headers:HH})).json()).find(i=>i.id==1).value;const v1=await val();rr=await fetch(B+'/api/moves',{method:'POST',headers:K2(),body:JSON.stringify({kind:'in',item_id:1,qty:10})});const v2=await val();ok('total stock value DOES rise by qty x avg cost (expected, documented)',Math.abs((v2-v1)-10*a0)<1e-6);}
 x=await fetch(B+'/api/items',{method:'POST',headers:SH,body:'{"name":"a","unit":"b"}'});ok('staff cannot add items',x.status==403);
 x=await fetch(B+'/api/moves',{headers:SH});const ms=await x.json();ok('staff moves only own branch',ms.every(m=>m.branch=='فرع ١'));
}
(async()=>{
 let r=await fetch(B+'/api/report');ok('api needs auth',r.status==401);
 r=await fetch(B+'/api/owner-feed',{headers:{'x-api-key':'wrong'}});ok('bad api key rejected',r.status==401);
 r=await fetch(B+'/api/owner-feed',{headers:{'x-api-key':'demo-owner-key'}});ok('api key works for feed',r.status==200);
 r=await fetch(B+'/api/report',{headers:{'x-api-key':'demo-owner-key'}});ok('api key not valid elsewhere',r.status==401);
 r=await fetch(B+'/api/login',{method:'POST',body:JSON.stringify({password:'demo1234'})});ok('login',r.ok);const ck=r.headers.get('set-cookie');ok('cookie HttpOnly+SameSite',/HttpOnly/.test(ck)&&/SameSite=Strict/.test(ck));
 const H={cookie:ck.split(';')[0],'x-requested-with':'cost-app'};
 r=await fetch(B+'/api/items',{method:'POST',headers:{cookie:H.cookie},body:'{"name":"x","unit":"y"}'});ok('CSRF header required',r.status==403);
 r=await fetch(B+'/api/report?from=2026-01-01%27%20OR%201=1--',{headers:H});ok('sql-injection date rejected 400',r.status==400);
 r=await fetch(B+'/api/report?branch=1%20OR%201=1',{headers:H});ok('sql-injection branch rejected 400',r.status==400);
 r=await fetch(B+'/api/moves',{method:'POST',headers:H,body:JSON.stringify({kind:'in',branch_id:1,item_id:1,qty:-5})});ok('negative qty rejected',r.status==400);
 r=await fetch(B+'/api/moves',{method:'POST',headers:H,body:JSON.stringify({kind:'drop',branch_id:1,item_id:1,qty:5})});ok('bad kind rejected',r.status==400);
 r=await fetch(B+'/api/items',{method:'POST',headers:H,body:JSON.stringify({name:'<script>alert(1)</script>',unit:'kg'})});ok('xss name accepted but stripped',r.ok);
 const it=await (await fetch(B+'/api/items',{headers:H})).json();ok('no < in stored names',!it.some(x=>/[<>]/.test(x.name)));
 r=await fetch(B+'/..%2f..%2fserver.js');ok('path traversal blocked',!(await r.text()).includes('createServer'));
 r=await fetch(B+'/');ok('security headers',r.headers.get('x-frame-options')=='DENY'&&!!r.headers.get('content-security-policy'));
 const K=()=>({...H,'x-idempotency-key':crypto.randomUUID()});
 const J=async(p,h,b)=>{const r=await fetch(B+p,{method:'POST',headers:h,body:JSON.stringify(b)});return [r.status,await r.json()]};
 const sys=async(b,i)=>(await (await fetch(B+'/api/stock-by-branch',{headers:H})).json()).find(x=>x.item==i).branches.find(x=>x.branch==b).qty;
 // all new endpoints require auth
 for(const p of ['/api/counts','/api/waste-reasons','/api/stock-by-branch','/api/production','/api/suppliers','/api/supplier-prices','/api/audit','/api/price-alerts','/api/variance']){const r=await fetch(B+p);ok('auth required '+p,r.status==401)}
 let [c,o]=await J('/api/counts',H,{branch_id:1,item_id:1,counted_qty:10});ok('write without idempotency key rejected',c==400);
 const before=await sys('فرع ١','سمك بوري');
 const k=K();[c,o]=await J('/api/counts',k,{branch_id:1,item_id:1,counted_qty:5});ok('count ok',c==200&&Math.abs(o.system_qty-before)<1e-6);
 let [c2,o2]=await J('/api/counts',k,{branch_id:1,item_id:1,counted_qty:5});ok('duplicate key returns first result, flagged',c2==200&&o2.duplicate===true);
 ok('count applied exactly once (stock now 5)',Math.abs(await sys('فرع ١','سمك بوري')-5)<1e-6);
 for(const it of [7]){[c,o]=await J('/api/moves',K(),{kind:'in',branch_id:2,item_id:it,qty:50,unit_cost:90});ok('stock-in item '+it,c==200)}
 // lost response: request commits, client never reads the reply, then retries with same key
 { const lk=K();const ac=new AbortController();const p1=fetch(B+'/api/counts',{method:'POST',headers:lk,body:JSON.stringify({branch_id:3,item_id:4,counted_qty:11}),signal:ac.signal}).catch(()=>{});await new Promise(r=>setTimeout(r,300));ac.abort();await p1;
  const a=await J('/api/counts',lk,{branch_id:3,item_id:4,counted_qty:11});ok('retry after lost response returns first result (duplicate)',a[0]==200&&a[1].duplicate===true);
  const rows=(await (await fetch(B+'/api/counts',{headers:H})).json()).filter(c=>c.branch=='فرع ٣'&&c.item=='أرز'&&c.counted_qty==11);ok('lost-response retry booked exactly once',rows.length==1);
  const bad=await J('/api/counts',lk,{branch_id:3,item_id:4,counted_qty:12});ok('same key with changed payload rejected 422',bad[0]==422);
  ok('changed-payload attempt not booked',(await (await fetch(B+'/api/counts',{headers:H})).json()).filter(c=>c.counted_qty==12).length==0)}
 const kk=K();const rs=await Promise.all([1,2,3,4,5].map(()=>J('/api/production',kk,{branch_id:2,dish_id:3,qty:2})));
 ok('5 parallel same-key productions -> 1 applied',rs.filter(x=>!x[1].duplicate).length==1);
 const pr=await (await fetch(B+'/api/production',{headers:H})).json();ok('single production row',pr.filter(x=>x.branch=='فرع ٢'&&x.qty==2).length==1);
 // insufficient stock: atomic, nothing partially written
 const mv0=(await (await fetch(B+'/api/moves',{headers:H})).json()).length,st0=await sys('فرع ١','جمبري');
 [c,o]=await J('/api/production',K(),{branch_id:1,dish_id:2,qty:99999});ok('over-production rejected 409',c==409);
 ok('rejected production wrote nothing',(await sys('فرع ١','جمبري'))==st0&&(await (await fetch(B+'/api/moves',{headers:H})).json()).length==mv0);
 [c,o]=await J('/api/moves',K(),{kind:'out',branch_id:1,item_id:1,qty:99999});ok('issue beyond stock rejected 409',c==409);
 [c,o]=await J('/api/counts',K(),{branch_id:1,item_id:1,counted_qty:-3});ok('negative count rejected',c==400);
 [c,o]=await J('/api/counts',K(),{branch_id:99,item_id:1,counted_qty:3});ok('unknown branch rejected',c==400);
 [c,o]=await J('/api/suppliers',H,{name:'<b>x</b>',phone:'1'});ok('supplier name sanitised',c==200&&!(await (await fetch(B+'/api/suppliers',{headers:H})).json()).some(x=>/[<>]/.test(x.name)));
 [c,o]=await J('/api/supplier-prices',H,{item_id:1,supplier_id:99,price:3});ok('price for unknown supplier rejected',c==400);
 ok('waste-reasons ok',(await fetch(B+'/api/waste-reasons',{headers:H})).status==200);
 await roles(H);await users(H);await accounting(H);
 let n=0;for(let i=0;i<7;i++){const x=await fetch(B+'/api/login',{method:'POST',body:'{"password":"nope"}'});n=x.status}ok('login rate limit',n==429);
 process.exit(fail?1:0)})();
