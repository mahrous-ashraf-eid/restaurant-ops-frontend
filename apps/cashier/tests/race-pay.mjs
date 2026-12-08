const B='http://localhost:4650/api';const H=t=>({'content-type':'application/json',authorization:'Bearer '+t});
const tok=(await (await fetch(B+'/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'owner',password:'demo-owner-123',branch:'b3'})})).json()).token;
await fetch(B+'/shifts/open',{method:'POST',headers:H(tok),body:JSON.stringify({cashier_name:'o',opening_cash:0})});
const pr=await (await fetch(B+'/products',{headers:H(tok)})).json();const p=(pr.products||pr).find(x=>!x.daily_price&&x.price>0);
const o=await (await fetch(B+'/orders',{method:'POST',headers:H(tok),body:JSON.stringify({order_type:'retail',items:[{product_id:p.id,qty:1}]})})).json();const id=o.id??o.order.id,t=o.total??o.order.total;
const rs=await Promise.all(Array.from({length:30},()=>fetch(B+`/orders/${id}/pay`,{method:'POST',headers:H(tok),body:JSON.stringify({payments:[{method:'cash',amount:t}]})}).then(r=>r.status)));
const c={};rs.forEach(s=>c[s]=(c[s]||0)+1);console.log('30 parallel pays on one order',JSON.stringify(c));
const f=await (await fetch(B+'/orders/'+id,{headers:H(tok)})).json();console.log('payments recorded:',f.payments.length);
