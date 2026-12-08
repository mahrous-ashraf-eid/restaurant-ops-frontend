const B='http://localhost:4600';
const j=async r=>{const t=await r.text();let d;try{d=JSON.parse(t)}catch{d=t}if(!r.ok)throw new Error(r.status+' '+JSON.stringify(d));return d;};
const mgr=await j(await fetch(B+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username: 'manager', pin:'2222',branch:'b1'})}));
const H={'Content-Type':'application/json',Authorization:'Bearer '+mgr.token};
const post=(p,b)=>fetch(B+p,{method:'POST',headers:H,body:JSON.stringify(b)}).then(j);
const put=(p,b)=>fetch(B+p,{method:'PUT',headers:H,body:JSON.stringify(b)}).then(j);
const get=p=>fetch(B+p,{headers:H}).then(j);

// 1) Arabic section names
await put('/api/floors/1',{name:'الدور الأرضي'});
await put('/api/floors/2',{name:'الدور الأول'});
await put('/api/floors/3',{name:'VIP / عائلات'});
console.log('floors renamed');

// 2) top up to 8 tables per floor
const existing=await get('/api/tables');
const byFloor=f=>existing.filter(t=>t.floor===f).length;
const names=new Set(existing.map(t=>String(t.name)));
let nextName=14;
const seatMix=[2,4,4,6];
for(const f of [1,2,3]){
  let need=8-byFloor(f);
  let i=0;
  while(need-->0){
    while(names.has(String(nextName))) nextName++;
    const t=await post('/api/tables',{name:String(nextName),seats:seatMix[i%4],floor:f});
    names.add(String(nextName));
    console.log('added',t.name,'floor',f,'seats',t.seats);
    nextName++; i++;
  }
}

// 3) extra orders for a fuller state mix (captains: 19 أحمد, 20 محمود, 21 كريم)
const tabs=await get('/api/tables');
const byName=Object.fromEntries(tabs.map(t=>[String(t.name),t]));
const mk=async(table,captain,items)=>{const o=await post('/api/orders',{order_type:'dine_in',table_id:byName[table].id,captain_id:captain,items});return o;};
// floor 1: occupied 15 (كريم)
await mk('15',21,[{product_id:3,qty:1}]);
// floor 2: occupied 19 (محمود)
await mk('19',20,[{product_id:5,qty:1},{product_id:6,qty:1}]);
// floor 3 VIP: bill 21 (أحمد) + occupied 22 (كريم) ready-to-serve
const vip1=await mk('21',19,[{product_id:4,qty:1}]);
await post(`/api/orders/${vip1.id}/reprint`,{});
const vip2=await mk('22',21,[{product_id:2,qty:1}]);
await post(`/api/orders/${vip2.id}/kitchen-done`,{});
console.log('orders staged');

// 4) verify
const fin=await get('/api/tables');
for(const f of [1,2,3]){
  const rows=fin.filter(t=>t.floor===f);
  console.log(`floor ${f}: ${rows.length} tables | free=${rows.filter(t=>t.status==='free').length} occupied=${rows.filter(t=>t.status==='occupied').length} bill=${rows.filter(t=>t.status==='bill').length} ready=${rows.filter(t=>t.kitchen_status==='done').length}`);
}
