// sensitive role grants need confirmation (cost app). Disposable: PORT=3003 COST_DB=/tmp/x.db node backend/server.js
const B='http://localhost:3003';let fail=0,n=0;const ok=(t,c)=>{n++;console.log(c?'PASS':'FAIL',t);if(!c)fail++};
const X=()=>({'x-requested-with':'cost-app','x-idempotency-key':require('crypto').randomUUID()});
(async()=>{const r0=await fetch(B+'/api/login',{method:'POST',body:JSON.stringify({password:'demo1234'})});const o={cookie:'fh_sess_cost='+r0.headers.get('set-cookie').match(/fh_sess_cost=([a-f0-9]+)/)[1]};
const P=(b)=>fetch(B+'/api/roles',{method:'POST',headers:{...o,...X()},body:JSON.stringify(b)});
let r=await P({role:'accountant',feature:'stock',level:'edit'});let j=await r.json();ok('edit grant without confirm -> 409 with warning',r.status==409&&j.code=='confirm_required'&&!!j.warning);
let m=await (await fetch(B+'/api/roles',{headers:{...o,...X()}})).json();const lv=(role,f)=>JSON.stringify(m).includes('"'+role+'"')?m:null;
r=await P({role:'accountant',feature:'stock',level:'edit',confirm:true});ok('confirmed grant saved',r.status==200);
r=await P({role:'accountant',feature:'stock',level:'view'});ok('lowering to view needs no confirm',r.status==200);
r=await P({role:'accountant',feature:'stock',level:'none'});ok('none needs no confirm',r.status==200);
r=await P({role:'accountant',feature:'payroll',level:'view'});ok('payroll view is sensitive (409)',r.status==409);
r=await P({role:'accountant',feature:'stock',level:'edit',confirm:'yes'});ok('confirm must be true',r.status==409);
r=await P({role:'accountant',feature:'stock',level:'view',confirm:true});ok('confirm:true on a safe change is fine',r.status==200);
const au=await (await fetch(B+'/api/audit',{headers:{...o,...X()}})).text();ok('audit marks the sensitive grant',/SENSITIVE confirmed/.test(au));
console.log(n-fail+' passed, '+fail+' failed');process.exit(fail?1:0)})();
