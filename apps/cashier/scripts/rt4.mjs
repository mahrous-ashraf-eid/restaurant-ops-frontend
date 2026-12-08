const B='http://localhost:4601';
const P=(p,b,t,h={})=>fetch(B+p,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+t,...h},body:JSON.stringify(b)}).then(async r=>({code:r.status,body:await r.json()}));
const c=(await P('/api/auth/login',{username: 'general-manager', pin:'1111',branch:'b1'})).body;
const ap=async()=>(await P('/api/auth/verify-manager',{pin:'2222'},c.token)).body.approval_token;
const prods=await fetch(B+'/api/products',{headers:{Authorization:'Bearer '+c.token}}).then(r=>r.json());
const pr=prods.find(p=>p.price>0&&!p.daily_price);
const mkHeld=async()=>{const o=(await P('/api/orders',{order_type:'dine_in',table_id:null,items:[{product_id:pr.id,qty:2}]},c.token)).body;await P(`/api/orders/${o.id}/kitchen-done`,{},c.token);return o;};
// perm check: cashier cannot read waste-table
const wt403=await fetch(B+'/api/waste-table',{headers:{Authorization:'Bearer '+c.token}});
console.log('cashier waste-table read:',wt403.status,wt403.status===403?'BLOCKED ok':'FAIL');
const H=async()=>({'X-Manager-Approval':await ap()});
// scenario 1: restock decision (no waste, no event, no stock change)
const o1=await mkHeld();
console.log('to waste 1:',(await P(`/api/orders/${o1.id}/waste-table`,{},c.token,await H())).code);
console.log('decide restock:',(await P(`/api/orders/${o1.id}/waste-decision`,{decision:'restock'},c.token,await H())).code);
// scenario 2: waste decision with reason -> waste event with value + reason
const o2=await mkHeld();
console.log('to waste 2:',(await P(`/api/orders/${o2.id}/waste-table`,{},c.token,await H())).code);
console.log('waste w/o reason:',(await P(`/api/orders/${o2.id}/waste-decision`,{decision:'waste'},c.token,await H())).code,'(expect 400)');
console.log('decide waste:',(await P(`/api/orders/${o2.id}/waste-decision`,{decision:'waste',reason:'اتطبخ غلط'},c.token,await H())).code);
// scenario 3: reactivate on a real table
const o3=await mkHeld();
await P(`/api/orders/${o3.id}/waste-table`,{},c.token,await H());
const tables=await fetch(B+'/api/tables',{headers:{Authorization:'Bearer '+c.token}}).then(r=>r.json());
const free=tables.find(t=>t.status==='free');
const mv=await P(`/api/orders/${o3.id}/move-table`,{table_id:free.id},c.token,await H());
console.log('reactivate:',mv.code,mv.body.table_name,'on_waste_table=',mv.body.on_waste_table);
console.log('ids',o1.id,o2.id,o3.id);
