const B='http://localhost:4600';
const j=async(r)=>{const t=await r.text();let d;try{d=JSON.parse(t)}catch{d=t}if(!r.ok)throw new Error(r.status+' '+JSON.stringify(d));return d;};
const login=await j(await fetch(B+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username: 'manager', pin:'2222',branch:'b1'})}));
const H={'Content-Type':'application/json',Authorization:'Bearer '+login.token};
const post=(p,b)=>fetch(B+p,{method:'POST',headers:H,body:JSON.stringify(b)}).then(j);
const get=p=>fetch(B+p,{headers:H}).then(j);

// 1) add tables (skip if name already exists)
const existing=(await get('/api/tables')).map(t=>String(t.name));
const toAdd=[['7',4,1],['8',6,1],['9',2,2],['10',4,2],['11',6,2],['12',2,3],['13',4,3]];
const ids={};
for(const [name,seats,floor] of toAdd){
  if(existing.includes(name)){console.log('table exists:',name);continue;}
  const t=await post('/api/tables',{name,seats,floor});
  console.log('added table',t.id,name,'floor',floor);
}
const tables=await get('/api/tables');
for(const t of tables) ids[t.name]=t.id;

// 2) dine-in orders (held => occupied), captains b1: 19 أحمد, 20 محمود, 21 كريم
const P={habayeb:1,sahhab:2,farsan:3,atawla:4,akaber:5,ameed:6};
const plans=[
  {table:'1',captain:19,items:[{product_id:P.habayeb,qty:1},{product_id:P.akaber,qty:1}]},
  {table:'7',captain:20,items:[{product_id:P.sahhab,qty:1}]},
  {table:'4',captain:21,items:[{product_id:P.atawla,qty:1}]},
  {table:'10',captain:19,items:[{product_id:P.ameed,qty:1},{product_id:P.farsan,qty:1}]},
  {table:'5',captain:20,items:[{product_id:P.habayeb,qty:1}]},
];
const orders={};
for(const p of plans){
  const o=await post('/api/orders',{order_type:'dine_in',table_id:ids[p.table],captain_id:p.captain,items:p.items});
  orders[p.table]=o.id;
  console.log('order',o.id,o.receipt_no,'table',p.table,'total',o.total);
}
// 3) bill (مطبوعة) on tables 7 and 4
for(const t of ['7','4']){ await post(`/api/orders/${orders[t]}/reprint`,{}); console.log('reprinted -> bill:',t); }
// 4) kitchen done (جاهزة للتقديم) on table 10
await post(`/api/orders/${orders['10']}/kitchen-done`,{});
console.log('kitchen done: 10');
// 5) verify
const fin=await get('/api/tables');
for(const t of fin) console.log(`t${t.name} f${t.floor} ${t.status} seats=${t.seats} cap=${t.captain_name||'-'} total=${t.open_total??'-'} kitchen=${t.kitchen_status||'-'}`);
