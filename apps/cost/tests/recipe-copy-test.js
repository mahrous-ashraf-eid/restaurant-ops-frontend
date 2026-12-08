const B='http://localhost:3003';let f=0;const ok=(n,c)=>{console.log(c?'PASS':'FAIL',n);if(!c)f++};
const H={'x-fh-key':'demo-fh-key'};const m={items:Array.from({length:170},(_,i)=>({id:i+1,name:'صنف اختبار '+(i+1),category:'عام',price:50}))}; // ملف منيو الكاشير مش موجود في المشروع، فالاختبار بيعمل 170 صنف رقمي بنفسه
(async()=>{await fetch(B+'/api/events/menu-snapshot',{method:'POST',headers:H,body:JSON.stringify({menu_version:'2',demo:false,items:m.items})});
const l=await fetch(B+'/api/login',{method:'POST',body:JSON.stringify({password:'demo1234'})});const o={cookie:'fh_sess_cost='+l.headers.get('set-cookie').match(/fh_sess_cost=([a-f0-9]+)/)[1]};const X=()=>({'x-requested-with':'cost-app','x-idempotency-key':require('crypto').randomUUID()});
const un=m.items.filter(x=>x.id>60).slice(0,3).map(x=>String(x.id));const items=await (await fetch(B+'/api/items',{headers:o})).json();const ing=items[0].name;
const post=(b)=>fetch(B+'/api/menu/import-recipes',{method:'POST',headers:{...o,...X()},body:JSON.stringify(b)}).then(async r=>({s:r.status,j:await r.json()}));
let st=await (await fetch(B+'/api/menu',{headers:H})).json();const d0=st.recipes_done;ok('progress fields present, numeric sku no longer matches dish ids by accident',st.recipes_total==170&&d0<=4&&Array.isArray(st.by_category));
let r=await post({rows:[{sku:un[0],ingredient:ing,qty:0.2},{sku:un[1],copy_from_sku:un[0],scale:1.5},{sku:un[2],copy_from_sku:un[0],scale:0.5}]});
ok('dry run previews copies with scale',r.s==200&&r.j.dry_run&&r.j.preview.length==3&&r.j.preview[1].copied.scale==1.5&&Math.abs(r.j.preview[1].cost_each-1.5*r.j.preview[0].cost_each)<1e-6);
r=await post({rows:[{sku:un[1],copy_from_sku:un[0]}]});ok('copy from sku without recipe -> error, nothing saved',r.s==422&&/no recipe/.test(r.j.errors[0].error));
r=await post({rows:[{sku:un[0],ingredient:ing,qty:0.2},{sku:un[1],copy_from_sku:un[0],scale:50}]});ok('bad scale rejected',r.s==422);
r=await post({dry_run:false,rows:[{sku:un[0],ingredient:ing,qty:0.2},{sku:un[1],copy_from_sku:un[0],scale:2}]});ok('apply saves both',r.s==200&&r.j.created==2);
st=await (await fetch(B+'/api/menu',{headers:H})).json();ok('progress counts exactly the 2 new recipes: '+st.recipes_done,st.recipes_done==d0+2);
r=await post({dry_run:false,rows:[{sku:un[2],copy_from_sku:un[1],scale:0.5}]});ok('copy from an already-saved dish works',r.s==200&&r.j.created==1);
process.exit(f?1:0)})();
