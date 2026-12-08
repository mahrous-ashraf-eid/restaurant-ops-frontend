const B='http://localhost:4600';
const j=async r=>{const t=await r.text();let d;try{d=JSON.parse(t)}catch{d=t}if(!r.ok)throw new Error(r.status+' '+JSON.stringify(d));return d;};
const rnd=a=>a[Math.floor(Math.random()*a.length)];
const shuf=a=>a.map(v=>[Math.random(),v]).sort((x,y)=>x[0]-y[0]).map(x=>x[1]);
const mgr=await j(await fetch(B+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username: 'manager', pin:'2222',branch:'b1'})}));
const H={'Content-Type':'application/json',Authorization:'Bearer '+mgr.token};
const post=(p,b)=>fetch(B+p,{method:'POST',headers:H,body:JSON.stringify(b)}).then(j);
const get=p=>fetch(B+p,{headers:H}).then(j);

// 1) 4th floor
let floors=await get('/api/floors');
let f4=floors.find(f=>f.name==='التراس');
if(!f4){f4=await post('/api/floors',{name:'التراس'});console.log('floor 4 created: التراس id',f4.id);}
const F4=f4.id;

// 2) top up every floor to 12 tables
const SEATS=[2,2,4,4,4,6,6,8];
let tabs=await get('/api/tables');
const names=new Set(tabs.map(t=>String(t.name)));
let next=1;
for(const f of [1,2,3,F4]){
  let need=12-tabs.filter(t=>t.floor===f).length;
  while(need-->0){
    while(names.has(String(next))) next++;
    const t=await post('/api/tables',{name:String(next),seats:rnd(SEATS),floor:f});
    names.add(String(next));
    console.log('added table',t.name,'floor',f,'seats',t.seats);
  }
}

// 3) random states per floor — every floor gets free+occupied+bill+ready
tabs=await get('/api/tables');
const CAPTAINS=[19,20,21];
const mkItems=()=>{const ids=shuf([1,2,3,4,5,6]).slice(0,1+Math.floor(Math.random()*3));return ids.map(product_id=>({product_id,qty:1+Math.floor(Math.random()*2)}));};
const mkOrder=async(t,capt)=>post('/api/orders',{order_type:'dine_in',table_id:t.id,captain_id:capt,items:mkItems()});
for(const f of [1,2,3,F4]){
  const rows=tabs.filter(t=>t.floor===f);
  const free=shuf(rows.filter(t=>t.status==='free'));
  const haveBill=rows.filter(t=>t.status==='bill').length;
  const haveReady=rows.filter(t=>t.kitchen_status==='done').length;
  const haveOcc=rows.filter(t=>t.status==='occupied'&&t.kitchen_status!=='done').length;
  const wantBill=Math.max(0,2-haveBill), wantReady=Math.max(0,(1+Math.floor(Math.random()*2))-haveReady), wantOcc=Math.max(0,(2+Math.floor(Math.random()*2))-haveOcc);
  let i=0;
  for(let k=0;k<wantReady&&i<free.length;k++,i++){const o=await mkOrder(free[i],rnd(CAPTAINS));await post(`/api/orders/${o.id}/kitchen-done`,{});}
  for(let k=0;k<wantBill&&i<free.length;k++,i++){const o=await mkOrder(free[i],rnd(CAPTAINS));await post(`/api/orders/${o.id}/reprint`,{});}
  for(let k=0;k<wantOcc&&i<free.length;k++,i++){await mkOrder(free[i],rnd(CAPTAINS));}
  console.log(`floor ${f}: added ready=${wantReady} bill=${wantBill} occ=${wantOcc}`);
}

// 4) verify
const fin=await get('/api/tables');
for(const f of [1,2,3,F4]){
  const rows=fin.filter(t=>t.floor===f);
  console.log(`floor ${f}: ${rows.length} tables | free=${rows.filter(t=>t.status==='free').length} occupied=${rows.filter(t=>t.status==='occupied'&&t.kitchen_status!=='done').length} bill=${rows.filter(t=>t.status==='bill').length} ready=${rows.filter(t=>t.kitchen_status==='done').length}`);
}
