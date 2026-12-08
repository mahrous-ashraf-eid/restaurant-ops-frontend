// Run on a server started with LOCK_N=3 (see run-lock.sh). Account lockout is separate from the per-IP limiter.
const B='http://localhost:3003';let fail=0;const ok=(n,c)=>{console.log(c?'PASS':'FAIL',n);if(!c)fail++};
const X=()=>({'x-requested-with':'cost-app','x-idempotency-key':require('crypto').randomUUID()});
const L=async(u,p)=>{const r=await fetch(B+'/api/login',{method:'POST',body:JSON.stringify(u?{user:u,password:p}:{password:p})});return {r,j:await r.json().catch(()=>({})),c:r.ok?{cookie:'fh_sess_cost='+r.headers.get('set-cookie').match(/fh_sess_cost=([a-f0-9]+)/)[1]}:null}};
(async()=>{const o=(await L(null,'demo1234')).c;const P=(c,p,b)=>fetch(B+p,{method:'POST',headers:{...c,...X()},body:JSON.stringify(b)});
const br=await (await fetch(B+'/api/branches',{headers:{...o,...X()}})).json();
await P(o,'/api/users',{username:'lk1',name:'n',password:'Temp-pass-123',role:'staff',branch_id:br[0].id,must_change:false});
for(let i=0;i<3;i++)await L('lk1','bad'+i);
const r=await L('lk1','Temp-pass-123');ok('account locked after 3 failures (code locked)',r.r.status==429&&r.j.code=='locked'&&r.j.retry_after_s>0);
const us=await (await fetch(B+'/api/users',{headers:{...o,...X()}})).json();
ok('owner unlocks',(await P(o,'/api/users/unlock',{id:us.find(x=>x.username=='lk1').id})).status==200);
ok('login works after unlock',!!(await L('lk1','Temp-pass-123')).c);
process.exit(fail?1:0)})();
