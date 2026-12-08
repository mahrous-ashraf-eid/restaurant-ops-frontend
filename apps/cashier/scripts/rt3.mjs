const B='http://localhost:4601';
const P=(p,b,t,h={})=>fetch(B+p,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+t,...h},body:JSON.stringify(b)}).then(async r=>({code:r.status,body:await r.json()}));
const c=(await P('/api/auth/login',{username: 'general-manager', pin:'1111',branch:'b1'})).body;
const prods=await fetch(B+'/api/products',{headers:{Authorization:'Bearer '+c.token}}).then(r=>r.json());
const pr=prods.find(p=>p.price>0&&!p.daily_price);
const tables=await fetch(B+'/api/tables',{headers:{Authorization:'Bearer '+c.token}}).then(r=>r.json());
const free=tables.filter(t=>t.status==='free');
// A) cashier move-table WITHOUT approval -> must 403
const oA=(await P('/api/orders',{order_type:'dine_in',table_id:null,items:[{product_id:pr.id,qty:1}]},c.token)).body;
const mv1=await P(`/api/orders/${oA.id}/move-table`,{table_id:free[0].id},c.token);
console.log('A cashier move no approval:',mv1.code, mv1.code===403?'BLOCKED ok':'FAIL');
// B) with manager approval -> 200 + audit names approver
const ap=(await P('/api/auth/verify-manager',{pin:'2222'},c.token)).body;
const mv2=await P(`/api/orders/${oA.id}/move-table`,{table_id:free[0].id},c.token,{'X-Manager-Approval':ap.approval_token});
console.log('B cashier move with approval:',mv2.code, mv2.body.table_name||mv2.body.error);
// C) refund prepared + older than 2min -> refunded event must OMIT restock
const mk=async()=>{const o=(await P('/api/orders',{order_type:'takeaway',items:[{product_id:pr.id,qty:1}]},c.token)).body;await P(`/api/orders/${o.id}/pay`,{payments:[{method:'cash',amount:o.total}]},c.token);return o;};
const ret=async(o)=>{const ap2=(await P('/api/auth/verify-manager',{pin:'2222'},c.token)).body;const full=await fetch(B+'/api/orders/'+o.id,{headers:{Authorization:'Bearer '+c.token}}).then(r=>r.json());return P(`/api/orders/${o.id}/return`,{items:[{order_item_id:full.items[0].id,qty:1}],refund_method:'cash'},c.token,{'X-Manager-Approval':ap2.approval_token});};
const o1=await mk();await ret(o1); // pending -> restock:true
const o2=await mk();await P(`/api/orders/${o2.id}/kitchen-done`,{},c.token);
const Database=(await import('better-sqlite3')).default;
const db=new Database('/tmp/fh-eou/test.db');db.prepare("UPDATE orders SET created_at=datetime('now','localtime','-5 minutes') WHERE id=?").run(o2.id);db.close();
await ret(o2); // done,old -> no restock field
console.log('C cases done',o1.id,o2.id);
