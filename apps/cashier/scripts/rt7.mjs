// v0.9.19 paper rig: dine_in with table + captain + cooking methods, manager-governed
// discount, takeaway void, plus a cashier-discount gate probe (must be rejected).
const B='http://localhost:4601';
const P=(p,b,t,h={})=>fetch(B+p,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+t,...h},body:JSON.stringify(b)}).then(async r=>({code:r.status,body:await r.json()}));
const c=(await P('/api/auth/login',{username: 'general-manager', pin:'1111',branch:'b1'})).body;
const H={Authorization:'Bearer '+c.token};
const G=(p)=>fetch(B+p,{headers:H}).then(r=>r.json());
const prods=await G('/api/products');
const captains=await G('/api/captains');
const tables=await G('/api/tables');
const cap=captains[0];
const freeTable=tables.find(t=>t.status==='free');
const fish=prods.find(p=>p.daily_price&&p.category_id===9);
const fish2=prods.find(p=>p.daily_price&&p.category_id===9&&p.id!==fish.id);
const tray=prods.find(p=>p.price>0&&!p.daily_price);
console.log('captain:',cap.id,cap.name,'· table:',freeTable.id,freeTable.name,'floor',freeTable.floor);
// gate probe: cashier discount without manager approval must be rejected
const probe=await P('/api/orders',{order_type:'takeaway',items:[{product_id:tray.id,qty:1}],discount_percent:10},c.token);
console.log('cashier discount without approval ->',probe.code,probe.code===401||probe.code===403?'BLOCKED OK':'PROBLEM');
// dine_in: table + captain, grilled fish + special fish + tray
const o=(await P('/api/orders',{order_type:'dine_in',table_id:freeTable.id,captain_id:cap.id,items:[
  {product_id:fish.id,qty:0.94,unit_price:360,cook_method:'grill',note:'من غير بصل'},
  {product_id:fish2.id,qty:1.08,unit_price:340,cook_method:'special',note:'تسوية بالزبدة والثوم'},
  {product_id:tray.id,qty:2}
]},c.token)).body;
console.log('fired:',o.receipt_no,'captain:',o.captain_name,'total:',o.total);
await new Promise(r=>setTimeout(r,2500));
const pay=await P(`/api/orders/${o.id}/pay`,{payments:[{method:'cash',amount:o.total}]},c.token);
console.log('paid:',pay.code);
// discount with a fresh manager approval (governed path)
const ap1=(await P('/api/auth/verify-manager',{pin:'2222'},c.token)).body;
const od=(await P('/api/orders',{order_type:'takeaway',items:[{product_id:tray.id,qty:2}],discount_percent:10},c.token,{'X-Manager-Approval':ap1.approval_token})).body;
console.log('discount order:',od.receipt_no||JSON.stringify(od),'total:',od.total);
await new Promise(r=>setTimeout(r,1200));
const payd=await P(`/api/orders/${od.id}/pay`,{payments:[{method:'cash',amount:od.total}]},c.token);
console.log('discount paid:',payd.code);
// separate order for the cancel ticket, fresh approval
const ap2=(await P('/api/auth/verify-manager',{pin:'2222'},c.token)).body;
const o2=(await P('/api/orders',{order_type:'takeaway',items:[{product_id:tray.id,qty:1,note:'بدل بوري بلطي'}]},c.token)).body;
const v=await P(`/api/orders/${o2.id}/void`,{reason:'العميل غيّر رأيه'},c.token,{'X-Manager-Approval':ap2.approval_token});
console.log('voided:',v.code,o2.receipt_no);
