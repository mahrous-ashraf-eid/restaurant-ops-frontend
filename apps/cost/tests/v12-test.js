// Contract v1.2 tests: delivery-stats + menu-snapshot. Fresh DB, :3003.
const B='http://localhost:3003',K={'x-fh-key':'demo-fh-key'};let fail=0;const ok=(n,c)=>{console.log(c?'PASS':'FAIL',n);if(!c)fail++};
const post=async(p,b,h=K)=>{const r=await fetch(B+p,{method:'POST',headers:h,body:JSON.stringify(b)});return {s:r.status,j:await r.json().catch(()=>null)}};
(async()=>{
 const d=new Date().toLocaleDateString('en-CA',{timeZone:'Africa/Cairo'});
 const ds=(o={})=>({event_id:'ds-b1-'+d,branch:'b1',date:d,demo:true,zones:[{zone:'وسط البلد',orders:10,delivered:8,failed:2,on_time:6,avg_minutes:30,fees_total:200,extra:'x'},{zone:'الجامعة',orders:5,delivered:5,failed:0,on_time:5,avg_minutes:20,fees_total:75}],drivers:[{driver_ref:'R-03',orders:9,delivered:8,avg_minutes:28,order_value:2000,cod_collected:1800,cod_returned:1500},{driver_ref:'R-04',orders:6,delivered:5,avg_minutes:26,order_value:1200,cod_collected:1000,cod_returned:1000}],...o});
 ok('delivery-stats needs key',(await post('/api/events/delivery-stats',ds(),{})).s==401);
 const r1=await post('/api/events/delivery-stats',ds());ok('delivery-stats accepted',r1.s==200&&r1.j.zones==2&&r1.j.upserted===false);
 const r2=await post('/api/events/delivery-stats',ds({zones:[{zone:'وسط البلد',orders:12,delivered:10,failed:2,on_time:8,avg_minutes:30,fees_total:240},{zone:'الجامعة',orders:5,delivered:5,failed:0,on_time:5,avg_minutes:20,fees_total:75}]}));ok('upsert by event_id (replaces)',r2.j.upserted===true);
 ok('phone-like driver_ref rejected',(await post('/api/events/delivery-stats',ds({event_id:'ds-x',drivers:[{driver_ref:'01012345678',orders:1}]}))).s==400);
 ok('name-like driver_ref rejected',(await post('/api/events/delivery-stats',ds({event_id:'ds-y',drivers:[{driver_ref:'Ahmed Ali',orders:1}]}))).s==400);
 ok('bad branch rejected',(await post('/api/events/delivery-stats',ds({branch:'cairo'}))).s==400);
 const sm=await (await fetch(B+'/api/summary?days=7',{headers:K})).json();const dv=sm.delivery;
 const z=dv.by_zone.find(x=>x.zone=='وسط البلد');ok('summary by_zone uses latest snapshot only',z.orders==12&&z.failed==2&&Math.abs(z.on_time_pct-8/12)<1e-9&&z.avg_minutes==30);
 const dr=dv.by_driver.find(x=>x.driver_ref=='R-03');ok('summary by_driver + cod_outstanding',dr.orders==9&&dr.cod_outstanding==300);
 ok('delivery flagged demo (live=false)',dv.live===false&&dv.demo_snapshots==1);
 ok('no unknown fields stored',!JSON.stringify(dv).includes('extra'));
 const sb=await (await fetch(B+'/api/summary?days=7&branch=b2',{headers:K})).json();ok('branch filter excludes b1 delivery',sb.delivery.by_zone.length==0);
 const tom=new Date(Date.now()+864e5).toISOString().slice(0,10);await post('/api/events/delivery-stats',{event_id:'ds-b1-tom',branch:'b1',date:tom,demo:true,zones:[{zone:'غد',orders:3,delivered:3,failed:0,on_time:3,avg_minutes:10,fees_total:30}],drivers:[]});
 const sm3=await (await fetch(B+'/api/summary?days=7',{headers:K})).json();ok('local-date (UTC+1 day) snapshot included in window',sm3.delivery.by_zone.some(x=>x.zone=='غد'));
 // menu
 const m1=await post('/api/events/menu-snapshot',{menu_version:3,demo:true,items:[{id:'1',name:'x',category:'سمك',prices:{b1:150,b3:160,bogus:9},active:true},{id:'ZZ-99',name:'صنف جديد',category:'سلطات',price:40,active:true},{id:'7',name:'قديم',price:1,active:false}]});
 ok('menu snapshot accepted',m1.s==200&&m1.j.items==3&&m1.j.menu_version=='3');
 ok('menu snapshot needs key',(await post('/api/events/menu-snapshot',{menu_version:4,items:[{id:'1',name:'a'}]},{})).s==401);
 ok('stale version 409',(await post('/api/events/menu-snapshot',{menu_version:2,items:[{id:'1',name:'a'}]})).s==409);
 ok('bad item rejected',(await post('/api/events/menu-snapshot',{menu_version:5,items:[{id:'bad id!',name:'a'}]})).s==400&&(await post('/api/events/menu-snapshot',{menu_version:5,items:[]})).s==400);
 const mn=await (await fetch(B+'/api/menu',{headers:K})).json();
 ok('GET /api/menu with key: version, updated_at, read-only note',mn.menu_version=='3'&&mn.updated_at&&/Edit prices there/.test(mn.read_only_note));
 ok('unknown sku flagged unmapped, unknown price branch dropped',mn.items.find(x=>x.id=='ZZ-99').status=='unmapped'&&!('bogus' in mn.items[0].prices)&&mn.items[2].status=='inactive');
 const sm2=await (await fetch(B+'/api/summary?days=7',{headers:K})).json();ok('menu counts unmapped; summary carries menu block',mn.unmapped>=1&&sm2.menu.loaded&&sm2.menu.menu_version=='3');
 ok('GET /api/menu without key 401',(await fetch(B+'/api/menu')).status==401);
 const lg=await fetch(B+'/api/login',{method:'POST',body:JSON.stringify({password:'demo1234'})});const ck='fh_sess_cost='+lg.headers.get('set-cookie').match(/fh_sess_cost=([a-f0-9]+)/)[1];
 ok('owner session can GET /api/menu',(await fetch(B+'/api/menu',{headers:{cookie:ck}})).status==200);
 const is=await (await fetch(B+'/api/integration-status?days=7',{headers:{cookie:ck}})).json();ok('integration-status carries menu health',is.menu&&is.menu.unmapped>=1);
 console.log(fail?'FAILED '+fail:'ALL PASS');process.exit(fail?1:0)})().catch(e=>{console.error(e);process.exit(1)});
