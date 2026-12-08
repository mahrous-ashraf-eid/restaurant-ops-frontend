// Floor-binding enforcement tests against the DISPOSABLE rig on 4601.
const B='http://localhost:4601';
const j=async r=>{const t=await r.text();let d;try{d=JSON.parse(t)}catch{d=t}return{status:r.status,body:d};};
const post=(p,b,H)=>fetch(B+p,{method:'POST',headers:H,body:JSON.stringify(b)}).then(j);
const put=(p,b,H)=>fetch(B+p,{method:'PUT',headers:H,body:JSON.stringify(b)}).then(j);
const get=(p,H)=>fetch(B+p,{headers:H}).then(j);
let pass=0,fail=0;
const ck=(name,cond,extra='')=>{ if(cond){pass++;console.log('PASS',name);} else {fail++;console.log('FAIL',name,extra);} };

const login=async(u,p)=>(await post('/api/auth/login',{user_id:u,pin:p,branch:'b1'},{'Content-Type':'application/json'})).body;
const mgr=await login(1,'2222');
const MH={'Content-Type':'application/json',Authorization:'Bearer '+mgr.token};

// 1) create a restricted cashier (floor 2 only) via manager
const cu=await post('/api/users',{name:'كاشير اختبار الدور',role:'cashier',pin:'9999'},MH);
ck('create cashier',cu.status===200||cu.status===201,JSON.stringify(cu.body));
const cid=cu.body.id;
const bf=await put(`/api/users/${cid}`,{allowed_floors:[2]},MH);
ck('bind floor 2',bf.status===200 && bf.body.allowed_floors==='[2]',JSON.stringify(bf.body));

// 2) restricted cashier login carries the binding
const cash=await login(cid,'9999');
ck('login payload has floors',Array.isArray(cash.allowed_floors)&&cash.allowed_floors[0]===2,JSON.stringify(cash));
const CH={'Content-Type':'application/json',Authorization:'Bearer '+cash.token};

// 3) tables list is filtered to floor 2
const tabs=(await get('/api/tables',CH)).body;
const floorsSeen=[...new Set(tabs.map(t=>t.floor))];
ck('tables only floor 2',floorsSeen.length===1&&floorsSeen[0]===2,JSON.stringify(floorsSeen));

const allTabs=(await get('/api/tables',MH)).body;
const f1=allTabs.find(t=>t.floor===1), f2=allTabs.find(t=>t.floor===2);
const item={product_id:1,qty:1};

// 4) open order on floor-1 table -> 403 Arabic
const r1=await post('/api/orders',{order_type:'dine_in',table_id:f1.id,captain_id:19,items:[item]},CH);
ck('create on floor 1 blocked',r1.status===403 && String(r1.body.error).includes('مش مسموح'),JSON.stringify(r1.body));

// 5) open order on floor-2 table -> OK, then settle it
const r2=await post('/api/orders',{order_type:'dine_in',table_id:f2.id,captain_id:19,items:[item]},CH);
ck('create on floor 2 allowed',r2.status===201,JSON.stringify(r2.body));
if(r2.status===201){
  const pay=await post(`/api/orders/${r2.body.id}/pay`,{payments:[{method:'cash',amount:r2.body.total}]},CH);
  ck('settle own floor allowed',pay.status===200,JSON.stringify(pay.body).slice(0,120));
}

// 6) manager opens an order on floor-1 table; restricted cashier cannot touch it
const m1=await post('/api/orders',{order_type:'dine_in',table_id:f1.id,captain_id:19,items:[item]},MH);
ck('manager create on floor 1',m1.status===201,JSON.stringify(m1.body).slice(0,100));
const oid=m1.body.id;
const g=await get(`/api/orders/${oid}`,CH);
ck('read order blocked',g.status===403,JSON.stringify(g.body));
const p=await post(`/api/orders/${oid}/pay`,{payments:[{method:'cash',amount:m1.body.total}]},CH);
ck('pay blocked',p.status===403,JSON.stringify(p.body));
const rp=await post(`/api/orders/${oid}/reprint`,{},CH);
ck('reprint blocked',rp.status===403,JSON.stringify(rp.body));
const v=await post(`/api/orders/${oid}/void`,{reason:'اختبار'},CH);
ck('void blocked',v.status===403,JSON.stringify(v.body));
const mv=await post(`/api/orders/${oid}/move-table`,{table_id:f2.id},CH);
ck('move blocked',mv.status===403,JSON.stringify(mv.body));

// 7) unrestricted cashier (user 2) can still open on floor 1
const open2=await login(2,'1111');
ck('cashier 2 unrestricted payload',open2.allowed_floors===null||open2.allowed_floors===undefined,JSON.stringify(open2.allowed_floors));
const CH2={'Content-Type':'application/json',Authorization:'Bearer '+open2.token};
const r3=await post('/api/orders',{order_type:'dine_in',table_id:f1.id,captain_id:19,items:[item]},CH2);
ck('unrestricted create on floor 1',r3.status===201,JSON.stringify(r3.body).slice(0,100));
if(r3.status===201) await post(`/api/orders/${r3.body.id}/pay`,{payments:[{method:'cash',amount:r3.body.total}]},CH2);

// 8) restricted cashier cannot edit floor bindings (manager-only)
const fz=await put(`/api/users/${cid}`,{allowed_floors:[1,2]},CH);
ck('cashier cannot set floors',fz.status===403,JSON.stringify(fz.body));

// 9) manager settles his floor-1 order (cleanup) and widens the cashier to all floors
await post(`/api/orders/${oid}/pay`,{payments:[{method:'cash',amount:m1.body.total}]},MH);
const clr=await put(`/api/users/${cid}`,{allowed_floors:[]},MH);
ck('clear binding -> all floors',clr.status===200 && (clr.body.allowed_floors===null),JSON.stringify(clr.body));
const cash2=await login(cid,'9999');
const tabs2=(await get('/api/tables',{'Content-Type':'application/json',Authorization:'Bearer '+cash2.token})).body;
ck('after clear sees all floors',new Set(tabs2.map(t=>t.floor)).size>=2);

console.log(`\nRESULT: ${pass} PASS ${fail} FAIL`);
process.exit(fail?1:0);
