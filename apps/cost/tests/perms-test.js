const B='http://localhost:3003';let fail=0;const ok=(n,c)=>{console.log(c?'PASS':'FAIL',n);if(!c)fail++};
const X=()=>({'x-requested-with':'cost-app','x-idempotency-key':require('crypto').randomUUID()});
async function login(user,password){const r=await fetch(B+'/api/login',{method:'POST',body:JSON.stringify(user?{user,password}:{password})});if(!r.ok)return null;return {cookie:'fh_sess_cost='+r.headers.get('set-cookie').match(/fh_sess_cost=([a-f0-9]+)/)[1]}}
(async()=>{const o=await login(null,'demo1234');const H=(c)=>({...c,...X()});
const G=(c,p)=>fetch(B+p,{headers:H(c)});const P=(c,p,b)=>fetch(B+p,{method:'POST',headers:H(c),body:JSON.stringify(b)});
const br=await (await G(o,'/api/branches')).json();const b1=br[0].id,b2=br[1].id;
for(const [u,r,b] of [['acc1','accountant',b1],['stk1','stock_keeper',b1],['kit1','kitchen',b1]]){const x=await P(o,'/api/users',{username:u,name:u,password:'Pass-12345',must_change:false,role:r,branch_id:b});ok('create '+r,x.status==200)}
const acc=await login('acc1','Pass-12345'),stk=await login('stk1','Pass-12345'),kit=await login('kit1','Pass-12345');
let me=await (await G(acc,'/api/me')).json();ok('accountant /me has role+tabs',me.role=='accountant'&&Array.isArray(me.tabs)&&me.tabs.includes('pl')&&!me.tabs.includes('users'));
ok('accountant can read report',(await G(acc,'/api/report')).status==200);
ok('accountant can read payroll',(await G(acc,'/api/payroll')).status==200);
ok('accountant cannot create stock move',(await P(acc,'/api/moves',{item_id:1,qty:1,kind:'in',branch_id:b1})).status==403);
ok('accountant cannot read users',(await G(acc,'/api/users')).status==403);
ok('accountant cannot read roles',(await G(acc,'/api/roles')).status==403);
ok('accountant cannot import dishes',(await P(acc,'/api/menu/import-dishes',{})).status==403);
ok('stock_keeper can read items',(await G(stk,'/api/items')).status==200);
ok('stock_keeper cannot read report',(await G(stk,'/api/report')).status==403);
ok('stock_keeper cannot read payroll',(await G(stk,'/api/payroll')).status==403);
ok('kitchen cannot read suppliers',(await G(kit,'/api/suppliers')).status==403);
ok('kitchen cannot post stock move (stock=view)',(await P(kit,'/api/moves',{item_id:1,qty:1,kind:'in'})).status==403);
ok('kitchen can read production',(await G(kit,'/api/production')).status==200);
// owner edits perms
let r=await P(o,'/api/roles',{role:'kitchen',feature:'suppliers',level:'view'});ok('owner sets permission',r.status==200);
ok('change takes effect immediately',(await G(kit,'/api/suppliers')).status==200);
r=await P(o,'/api/roles',{role:'kitchen',feature:'nope',level:'view'});ok('bad feature rejected',r.status==400);
const rl=await (await G(o,'/api/roles')).json();ok('owner reads roles matrix',rl.roles.length==4&&rl.features.payroll);

// per-branch scoping for the profile roles (stock_keeper / kitchen are bound to branch b1)
const items=await (await G(stk,'/api/items')).json();const it=items[0].id;
ok('stock_keeper: count for ANOTHER branch is 403',(await P(stk,'/api/counts',{branch_id:b2,item_id:it,counted_qty:3})).status==403);
ok('stock_keeper: count for own branch is 200',(await P(stk,'/api/counts',{item_id:it,counted_qty:3})).status==200);
ok('stock_keeper: cannot set a purchase price',(await P(stk,'/api/moves',{item_id:it,qty:1,kind:'in',unit_cost:5})).status==403);
ok('kitchen: cold log for ANOTHER branch is 403',(await P(kit,'/api/cold-chain',{branch_id:b2,unit:'fridge',temp_c:3,demo:true})).status==403);await P(kit,'/api/cold-chain',{unit:'fridge',temp_c:3,demo:true});
const cl=await (await G(kit,'/api/cold-chain')).json();ok('kitchen: cold log shows own branch only',Array.isArray(cl)&&cl.length>0&&cl.every(x=>x.branch_id==b1));
const cl2=await (await G(stk,'/api/cold-chain')).json();ok('stock_keeper: cold log shows own branch only',cl2.every(x=>x.branch_id==b1));
ok('anon blocked',(await fetch(B+'/api/roles')).status==401);
process.exit(fail?1:0)})();
