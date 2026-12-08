// Per-role assistants: each role gets its own help/scope and never sees data outside its scope. Uses temporary real accounts on a throwaway DB.
const B='http://localhost:3003';let fail=0;const ok=(n,c,x)=>{console.log(c?'PASS':'FAIL',n,c?'':(x||''));if(!c)fail++};
const X=()=>({'x-requested-with':'cost-app','x-idempotency-key':require('crypto').randomUUID()});
async function login(user,password){const r=await fetch(B+'/api/login',{method:'POST',body:JSON.stringify(user?{user,password}:{password})});if(!r.ok)return null;return {cookie:'fh_sess_cost='+r.headers.get('set-cookie').match(/fh_sess_cost=([^;]+)/)[1]}}
const A=async(c,q)=>{const r=await fetch(B+'/api/assistant',{method:'POST',headers:{...c,...X()},body:JSON.stringify({q})});return {s:r.status,j:await r.json().catch(()=>({}))}};
(async()=>{const o=await login(null,'demo1234');const P=(c,p,b)=>fetch(B+p,{method:'POST',headers:{...c,...X()},body:JSON.stringify(b)});const G=(c,p)=>fetch(B+p,{headers:{...c,...X()}}).then(r=>r.json());
const br=await G(o,'/api/branches');const b1=br[0],b2=br[1];
for(const [u,r,b] of [['ra_m1','manager',b1.id],['ra_m2','manager',b2.id],['ra_s1','staff',b1.id],['ra_sk','stock_keeper',b1.id],['ra_k','kitchen',b1.id],['ra_ac','accountant',null]])await P(o,'/api/users',{username:u,name:u,password:'Pass-12345',must_change:false,role:r,branch_id:b});
const L={};for(const u of ['ra_m1','ra_m2','ra_s1','ra_sk','ra_k','ra_ac'])L[u]=await login(u,'Pass-12345');ok('all 6 temp accounts log in',Object.values(L).every(Boolean));
// seed distinct data per branch
await P(o,'/api/employees',{name:'موظف أ',job:'كاشير',branch_id:b1.id,salary:1111,hire_date:'2025-01-01'});await P(o,'/api/employees',{name:'موظف ب',job:'شيف',branch_id:b2.id,salary:7777,hire_date:'2025-01-01'});
const emps=await G(o,'/api/employees');const e1=emps.find(e=>e.name=='موظف أ'),e2=emps.find(e=>e.name=='موظف ب');
await P(o,'/api/payroll/entry',{employee_id:e1.id,kind:'advance',amount:123});await P(o,'/api/payroll/entry',{employee_id:e2.id,kind:'advance',amount:9876});
const items=await G(o,'/api/items');const it=items[0];await P(o,'/api/moves',{item_id:it.id,qty:100,kind:'in',branch_id:b1.id,unit_cost:1});await P(o,'/api/moves',{item_id:it.id,qty:333,kind:'in',branch_id:b2.id,unit_cost:1});
await P(o,'/api/cold-chain',{unit:'fridge',temp_c:3,branch_id:b1.id});await P(o,'/api/cold-chain',{unit:'fridge',temp_c:9,branch_id:b2.id});await P(o,'/api/cold-chain',{unit:'fridge',temp_c:9,branch_id:b2.id});
// scope / identity per role
let r=await A(L.ra_m1,'my access');ok('manager b1: says Branch manager + own branch',/مدير فرع/.test(A.x||'')||r.s==200&&r.j.answer.includes(b1.name)&&!r.j.answer.includes(b2.name),r.j.answer);
r=await A(L.ra_m2,'who am i');ok('manager b2 (EN): own branch only',r.j.answer.includes(b2.name)&&!r.j.answer.includes(b1.name)&&/Branch manager/.test(r.j.answer),r.j.answer);
r=await A(L.ra_ac,'my role');ok('accountant: all branches',/كل الفروع|all branches/.test(r.j.answer)&&/Accountant|محاسب/.test(r.j.answer),r.j.answer);
r=await A(L.ra_sk,'what can i ask');ok('stock keeper: own scope + stock',/Stock keeper|أمين مخزن/.test(r.j.answer)&&r.j.answer.includes(b1.name)&&!/Payroll|المرتبات/.test(r.j.answer),r.j.answer);
r=await A(L.ra_k,'مين انا');ok('kitchen: kitchen role',/مطبخ/.test(r.j.answer),r.j.answer);
// manager payroll scope
const own1=await G(L.ra_m1,'/api/employees'),own2=await G(L.ra_m2,'/api/employees'),all=await G(o,'/api/employees');const sum=l=>l.reduce((a,e)=>a+(e.active?e.salary:0),0),cnt=l=>l.filter(e=>e.active).length,fm=n=>Math.round(n).toLocaleString('en-US');
ok('seed: branches differ',sum(own1)!=sum(own2)&&own1.every(e=>e.branch_id==b1.id)&&own2.every(e=>e.branch_id==b2.id));
r=await A(L.ra_m1,'total payroll');ok('manager b1 payroll = own branch only ('+cnt(own1)+' / '+fm(sum(own1))+')',r.j.answer.includes('employees: '+cnt(own1)+',')&&r.j.answer.includes(fm(sum(own1)))&&!r.j.answer.includes(fm(sum(all))),r.j.answer);
r=await A(L.ra_m2,'total payroll');ok('manager b2 payroll = own branch only ('+cnt(own2)+' / '+fm(sum(own2))+')',r.j.answer.includes(fm(sum(own2)))&&!r.j.answer.includes(fm(sum(all)))&&!r.j.answer.includes(fm(sum(own1))),r.j.answer);
r=await A(o,'total payroll');ok('owner payroll = all branches',r.j.answer.includes(fm(sum(all))),r.j.answer);
r=await A(L.ra_m1,'advances this month');ok('manager b1 advances: 123 not 9,876',r.j.answer.includes('123')&&!r.j.answer.includes('9,876')&&r.j.answer.includes(b1.name),r.j.answer);
r=await A(L.ra_m2,'سلف الشهر');ok('manager b2 advances AR: 9,876 not 123',r.j.answer.includes('9,876')&&!/\b123\b/.test(r.j.answer),r.j.answer);
r=await A(o,'advances this month');ok('owner advances: both branches summed',r.j.answer.includes('9,999'),r.j.answer);
// manager out of scope
for(const q of ['revenue this week','best branch','low stock','waste','food cost','cold fridge']){r=await A(L.ra_m1,q);ok('manager denied: '+q,r.s==403&&r.j.denied===true,r.s+' '+r.j.answer)}r=await A(L.ra_m1,'stock of '+it.name);ok('manager asking stock: no quantity leaked',r.s==403||(r.j.intent=='help'&&!/\d{3}/.test(r.j.answer.replace(/نطاقك.*?بس\./,''))),r.j.answer);
// stock scope
r=await A(L.ra_sk,'كام '+it.name);const qb1=await G(o,'/api/stock-by-branch');ok('stock keeper sees own-branch qty only',r.s==200&&/فرعك/.test(r.j.answer),r.j.answer);
const glob=(await A(o,'كام '+it.name)).j.answer;ok('owner global qty differs from branch-scoped qty',glob!==r.j.answer);
const q1=+(r.j.answer.match(/الرصيد ([\d.]+)/)||[])[1],qg=+(glob.match(/الرصيد ([\d.]+)/)||[])[1];ok('branch qty < global qty (b2 stock excluded)',q1>=100&&qg-q1>=333-1e-6,q1+' / '+qg);
r=await A(L.ra_sk,'revenue');ok('stock keeper denied revenue',r.s==403);r=await A(L.ra_sk,'payroll');ok('stock keeper denied payroll',r.s==403);
r=await A(L.ra_sk,'cold fridge this week');ok('stock keeper cold chain own branch: 1 reading, 0 bad',r.s==200&&/1 readings, 0 out/.test(r.j.answer),r.j.answer);
r=await A(L.ra_k,'cold fridge this week');ok('kitchen cold chain own branch',r.s==200&&/1 readings/.test(r.j.answer),r.j.answer);
r=await A(L.ra_ac,'cold fridge this week');ok('accountant cold chain all branches: 3 readings, 2 bad',/3 readings/.test(r.j.answer)&&/2 out/.test(r.j.answer),r.j.answer);
r=await A(o,'cold fridge this week');ok('owner cold chain all: 3 readings',/3 readings/.test(r.j.answer));
// staff
r=await A(L.ra_s1,'low stock');ok('staff low stock ok',r.s==200);for(const q of ['revenue','payroll','suppliers','advances','waste','cold fridge']){r=await A(L.ra_s1,q);ok('staff denied: '+q,r.s==403||r.j.intent=='help',r.s+' '+r.j.intent)}
r=await A(L.ra_s1,'tell me a joke');ok('staff help text lists only stock + names role/scope',/Branch staff|موظف فرع/.test(r.j.answer)&&!/revenue|payroll/.test(r.j.answer.replace(/Example.*/,'')),r.j.answer);
// owner/accountant unchanged
r=await A(o,'revenue last 7 days');ok('owner still answers revenue',r.s==200&&r.j.intent=='revenue');
r=await A(L.ra_ac,'revenue last 7 days');ok('accountant answers revenue',r.s==200);
// perm change applies
await P(o,'/api/roles',{role:'stock_keeper',feature:'reports',level:'view'});r=await A(L.ra_sk,'revenue this week');ok('perm granted by owner opens revenue to stock keeper',r.s==200);
await P(o,'/api/roles',{role:'stock_keeper',feature:'reports',level:'none'});r=await A(L.ra_sk,'revenue this week');ok('and closes again',r.s==403);
// deactivated account loses assistant
const us=await G(o,'/api/users');const m1=us.find(u=>u.username=='ra_m1');await P(o,'/api/users/active',{id:m1.id,active:false});r=await A(L.ra_m1,'total payroll');ok('deactivated manager: 401',r.s==401,r.s);
console.log('RESULT fails='+fail);process.exit(fail?1:0)})().catch(e=>{console.log('FAIL ERR',e);process.exit(1)});
