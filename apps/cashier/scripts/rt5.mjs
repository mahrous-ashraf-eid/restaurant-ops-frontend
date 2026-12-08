const B='http://localhost:4601';
const P=(p,b,t,h={})=>fetch(B+p,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+t,...h},body:JSON.stringify(b)}).then(async r=>({code:r.status,body:await r.json()}));
const c=(await P('/api/auth/login',{username: 'general-manager', pin:'1111',branch:'b1'})).body;
const prods=await fetch(B+'/api/products',{headers:{Authorization:'Bearer '+c.token}}).then(r=>r.json());
const pr=prods.find(p=>p.price>0&&!p.daily_price);
const tables=await fetch(B+'/api/tables',{headers:{Authorization:'Bearer '+c.token}}).then(r=>r.json());
const free=tables.find(t=>t.status==='free');
const o=(await P('/api/orders',{order_type:'dine_in',table_id:null,items:[{product_id:pr.id,qty:1}]},c.token)).body;
// approver WITHOUT tables_move (manager role via username/password)
const apMgr=(await P('/api/auth/verify-manager',{username:'manager',password:'demo-manager-123'},c.token)).body;
console.log('mgr approver role:',apMgr.role||'?');
const mv1=await P(`/api/orders/${o.id}/move-table`,{table_id:free.id},c.token,{'X-Manager-Approval':apMgr.approval_token});
console.log('move with manager(no perm) approval:',mv1.code,mv1.code===403?'BLOCKED ok':'FAIL');
// approver WITH tables_move (PIN 2222)
const apPin=(await P('/api/auth/verify-manager',{pin:'2222'},c.token)).body;
console.log('pin approver role:',apPin.role||'?',apPin.manager);
const mv2=await P(`/api/orders/${o.id}/move-table`,{table_id:free.id},c.token,{'X-Manager-Approval':apPin.approval_token});
console.log('move with permitted approval:',mv2.code,mv2.body.table_name||mv2.body.error);
