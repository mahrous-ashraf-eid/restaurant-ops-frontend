const B='http://localhost:4650/api';
const call=async(m,p,tok,body)=>{const r=await fetch(B+p,{method:m,headers:{'content-type':'application/json',...(tok?{authorization:'Bearer '+tok}:{})},body:body?JSON.stringify(body):undefined});let t=await r.text();return {s:r.status,t}};
const login=async(u,p,b)=>JSON.parse((await call('POST','/auth/login',null,{username:u,password:p,branch:b})).t).token;
const own=await login('owner','demo-owner-123','b3'), csh=await login('cashier','demo-cashier-123','b1'), mgr=await login('manager','demo-manager-123','b1');
// b3 order by owner
console.log('open shift', (await call('POST','/shifts/open',own,{opening_cash:0})).s);
const prods=JSON.parse((await call('GET','/products',own)).t); const p=(prods.products||prods)[0];
const o=await call('POST','/orders',own,{order_type:'retail',items:[{product_id:p.id,qty:1}]});
console.log('b3 order',o.s,o.t.slice(0,80)); const oid=JSON.parse(o.t).id||JSON.parse(o.t).order?.id;
const leak=(name,r,needle)=>console.log((r.s===200&&(!needle||r.t.includes(needle))?'LEAK? ':'ok    ')+name,r.s,r.t.slice(0,60).replace(/\n/g,' '));
leak('cashier GET /orders/:id b3',await call('GET','/orders/'+oid,csh));
leak('cashier GET /orders?branch=b3',await call('GET','/orders?branch=b3',csh),'"id":'+oid);
leak('cashier list contains b3 order',await call('GET','/orders',csh),'"id":'+oid);
for(const x of ['/reports/summary?branch=b3','/reports/daily?branch=b3','/reports/consistency?branch=b3','/shifts?branch=b3','/users','/products?branch=b3','/orders/shift-snapshot?branch=b3'])
  console.log('cashier',x,(await call('GET',x,csh)).s);
console.log('mgr users',(await call('GET','/users',mgr)).s);
// escalation
const mk=await call('POST','/users',csh,{name:'x',role:'owner',username:'esc1',password:'Passw0rd!!x'});console.log('cashier creates owner',mk.s);
const mk2=await call('POST','/users',mgr,{name:'x',role:'owner',username:'esc2',password:'Passw0rd!!x'});console.log('manager creates owner',mk2.s,mk2.t.slice(0,80));
const mk3=await call('POST','/users',mgr,{name:'x',role:'cashier',username:'esc3',password:'Passw0rd!!x'});console.log('manager creates unbound cashier',mk3.s,mk3.t.slice(0,100));
console.log('duplicate username',(await call('POST','/users',own,{name:'d',role:'cashier',username:'cashier',password:'Passw0rd!!x',allowed_branches:['b1']})).s);
console.log('cashier PATCH own role', (await call('PATCH','/users/2',csh,{role:'owner'})).s);
console.log('no token /orders',(await call('GET','/orders',null)).s);
