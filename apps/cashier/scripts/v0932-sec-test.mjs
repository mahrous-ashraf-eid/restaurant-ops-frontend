const B='http://localhost:4601';
const j=async r=>{const t=await r.text();let d;try{d=JSON.parse(t)}catch{d=t}return{status:r.status,body:d};};
const login=async(user_id,pin,branch)=>{const r=await j(await fetch(B+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({user_id,pin,branch})}));return r.body.token;};
let pass=0,fail=0;
const ck=(name,cond,extra='')=>{if(cond){pass++;console.log('PASS',name);}else{fail++;console.log('FAIL',name,extra);}};

// 0) unauthenticated
let r=await j(await fetch(B+'/api/orders'));
ck('no-token 401',r.status===401);

// tokens: owner(b1), cashier(b1, restricted), owner(b2)
const owner=await login(1,'2222','b1');
const cashier=await login(2,'1111','b1');
const ownerDM=await login(1,'2222','b2');
ck('logins ok',!!(owner&&cashier&&ownerDM));
const H=t=>({'Content-Type':'application/json',Authorization:'Bearer '+t});

// 1) seed a b2 product + order as owner (for cross-branch IDOR tests)
r=await j(await fetch(B+'/api/products',{method:'POST',headers:H(ownerDM),body:JSON.stringify({sku:'sec-test-'+Date.now(),name_ar:'صنف اختبار أمان',name_en:'sec test',category_id:1,unit:'piece',cost:10,price:100,stock:99})}));
const dmProduct=r.body.id;
r=await j(await fetch(B+'/api/orders',{method:'POST',headers:H(ownerDM),body:JSON.stringify({order_type:'retail',items:[{product_id:dmProduct,qty:1}]})}));
const dmOrder=r.body.id;
ck('b2 order created',r.status===201&&!!dmOrder,JSON.stringify(r.body).slice(0,120));

// 2) cross-branch IDOR: cashier(b1) hits the b2 order
for(const [name,method,url,body] of [
  ['GET order x-branch','GET',`/api/orders/${dmOrder}`],
  ['pay x-branch','POST',`/api/orders/${dmOrder}/pay`,{payments:[{method:'cash',amount:1}]}],
  ['void x-branch','POST',`/api/orders/${dmOrder}/void`,{reason:'t'}],
  ['kitchen-done x-branch','POST',`/api/orders/${dmOrder}/kitchen-done`,{}],
  ['urgent x-branch','POST',`/api/orders/${dmOrder}/urgent`,{}],
  ['return x-branch','POST',`/api/orders/${dmOrder}/return`,{items:[{order_item_id:1,qty:1}]}],
]){
  r=await j(await fetch(B+url,{method,headers:H(cashier),body:body?JSON.stringify(body):undefined}));
  ck(name+' -> 403',r.status===403,'got '+r.status);
}

// 3) zero-perm employee role: create one as owner, login, probe
r=await j(await fetch(B+'/api/users',{method:'POST',headers:H(owner),body:JSON.stringify({name:'موظف اختبار أمان',pin:'9999',role:'employee'})}));
const empId=r.body.id;
ck('employee user created',(r.status===200||r.status===201)&&!!r.body.id,JSON.stringify(r.body).slice(0,150));
const emp=await login(empId,'9999','b1');
ck('employee login',!!emp);
for(const [name,method,url,body] of [
  ['emp GET /orders','GET','/api/orders'],
  ['emp GET order','GET','/api/orders/1'],
  ['emp kitchen-done','POST','/api/orders/1/kitchen-done',{}],
  ['emp urgent','POST','/api/orders/1/urgent',{}],
  ['emp checklist','POST','/api/checklist',{item:'x',done:true}],
  ['emp delivery-status','POST','/api/orders/1/delivery-status',{status:'out'}],
]){
  r=await j(await fetch(B+url,{method,headers:H(emp),body:body?JSON.stringify(body):undefined}));
  ck(name+' -> 403',r.status===403,'got '+r.status);
}
// emp settings = public subset only
r=await j(await fetch(B+'/api/settings',{headers:H(emp)}));
const keys=Object.keys(r.body||{});
ck('emp settings subset',r.status===200&&!keys.includes('fraud_window_days')&&!keys.includes('last_backup')&&keys.includes('currency_ar'),keys.join(','));
// manager settings = full
r=await j(await fetch(B+'/api/settings',{headers:H(owner)}));
ck('owner settings full',r.status===200&&'fraud_window_days' in r.body && 'last_backup' in r.body);

// 4) cashier legit flows still work (own branch)
r=await j(await fetch(B+'/api/orders',{headers:H(cashier)}));
ck('cashier GET /orders 200',r.status===200);
const b1Order=r.body.find(o=>o.status==='held');
ck('found b1 held order',!!b1Order);
r=await j(await fetch(B+`/api/orders/${b1Order.id}`,{headers:H(cashier)}));
ck('cashier GET own order 200',r.status===200);
r=await j(await fetch(B+`/api/orders/${b1Order.id}/kitchen-done`,{method:'POST',headers:H(cashier),body:'{}'}));
ck('cashier kitchen-done own 200',r.status===200,'got '+r.status);

// 5) manager (unrestricted) cross-branch still works
r=await j(await fetch(B+`/api/orders/${dmOrder}`,{headers:H(owner)}));
ck('owner GET x-branch 200',r.status===200);
r=await j(await fetch(B+`/api/orders/${dmOrder}/void`,{method:'POST',headers:H(ownerDM),body:JSON.stringify({reason:'cleanup'})}));
ck('owner b2 void own 200',r.status===200,'got '+r.status);

// 6) injection probes
r=await j(await fetch(B+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({user_id:"1' OR '1'='1",pin:"' OR '1'='1",branch:'b1'})}));
ck('login SQLi rejected',r.status===400||r.status===401||r.status===429,'got '+r.status);
r=await j(await fetch(B+"/api/products?search="+encodeURIComponent("%'; DROP TABLE products;--"),{headers:H(cashier)}));
ck('search SQLi safe',r.status===200&&Array.isArray(r.body));
r=await j(await fetch(B+'/api/orders/1%20OR%201=1',{headers:H(cashier)}));
ck('order id non-numeric safe',r.status===404||r.status===400||r.status===403,'got '+r.status);

// 7) discount gate: cashier cannot self-approve
r=await j(await fetch(B+'/api/orders',{method:'POST',headers:H(cashier),body:JSON.stringify({order_type:'retail',items:[{product_id:1,qty:1}],discount_percent:50})}));
ck('cashier discount blocked',r.status===403,'got '+r.status);

console.log(`\n=== ${pass} PASS / ${fail} FAIL ===`);
process.exit(fail?1:0);
