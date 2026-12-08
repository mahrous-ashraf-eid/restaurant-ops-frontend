// Menu mapping helper tests. Fresh DB, :3003.
const B='http://localhost:3003',K={'x-fh-key':'demo-fh-key'};let fail=0;const ok=(n,c)=>{console.log(c?'PASS':'FAIL',n);if(!c)fail++};
(async()=>{
 const lg=await fetch(B+'/api/login',{method:'POST',body:JSON.stringify({password:'demo1234'})});const ck='fh_sess_cost='+lg.headers.get('set-cookie').match(/fh_sess_cost=([a-f0-9]+)/)[1];
 const H={cookie:ck,'x-requested-with':'cost-app','x-idempotency-key':require('crypto').randomUUID()};const hh=()=>({...H,'x-idempotency-key':require('crypto').randomUUID()});
 const G=async p=>(await fetch(B+p,{headers:hh()})).json();const P=async(p,b)=>{const r=await fetch(B+p,{method:'POST',headers:hh(),body:JSON.stringify(b)});return {s:r.status,j:await r.json()}};
 ok('suggestions before any menu: not loaded',(await G('/api/menu-map-suggestions')).loaded===false);
 const ds=await G('/api/dishes');const d0=ds.find(x=>x.cost>0);const nm=d0.name;
 const variant=nm.replace(/ا/g,'أ').replace(/ة/g,'ه');
 await fetch(B+'/api/events/menu-snapshot',{method:'POST',headers:K,body:JSON.stringify({menu_version:1,demo:true,items:[{id:'M-1',name:nm,category:'سمك',price:100,active:true},{id:'M-2',name:variant+' ',category:'سمك',price:100,active:true},{id:'M-3',name:'مشروب غريب جدا',category:'مشروبات',price:20,active:true},{id:'M-4',name:'سلطة طحينة مميزة',category:'سلطات',price:30,active:true}]})});
 // a sale of unmapped M-3 and M-4 for volume ordering
 const ev=(sku,name,qty,pr)=>({event_id:'e-'+sku+Math.random(),source:'cashier',branch:'b1',order_id:'o'+Math.random(),ts:new Date().toISOString(),payment:'cash',status:'paid',demo:true,items:[{sku,name,qty,unit_price:pr}]});
 for(const e of [ev('M-3','مشروب غريب جدا',2,20),ev('M-4','سلطة طحينة مميزة',10,30)])await fetch(B+'/api/events/sale',{method:'POST',headers:K,body:JSON.stringify(e)});
 const sg=await G('/api/menu-map-suggestions');
 ok('exact-name item is already mapped by name (not in suggestions)',!sg.suggestions.some(x=>x.sku=='M-1')&&(await G('/api/menu')).items.find(x=>x.id=='M-1').status=='ok');
 ok('arabic variant (hamza/taa marbuta/trailing space) matches same dish with high score',sg.suggestions.find(x=>x.sku=='M-2').suggestion.dish_id==d0.id&&sg.suggestions.find(x=>x.sku=='M-2').suggestion.score>=0.85);
 ok('unrelated items have no suggestion',sg.suggestions.find(x=>x.sku=='M-3').suggestion===null);
 ok('needs_recipe sorted by sales revenue desc',sg.needs_recipe.length>=2&&sg.needs_recipe[0].sku=='M-4'&&sg.needs_recipe[0].sales_revenue>=sg.needs_recipe[1].sales_revenue);
 ok('suggestions never auto-link (still unmapped)',(await G('/api/menu')).items.find(x=>x.id=='M-2').status=='unmapped'&&(await G('/api/sku-map')).length==0);
 ok('note says nothing is linked until confirmed, no invented costs',/Nothing is linked/.test(sg.note)&&/no costs are invented/.test(sg.note));
 const bk=await P('/api/sku-map/bulk',{pairs:[{sku:'M-2',dish_id:d0.id}]});ok('bulk confirm links',bk.s==200&&bk.j.linked==1);
 const mn=await G('/api/menu');ok('menu status ok after bulk',mn.items.find(x=>x.id=='M-1').status=='ok'&&mn.items.find(x=>x.id=='M-2').status=='ok');
 ok('bulk rejects bad dish/sku and size',(await P('/api/sku-map/bulk',{pairs:[{sku:'M-9',dish_id:99999}]})).s==400&&(await P('/api/sku-map/bulk',{pairs:[]})).s==400&&(await P('/api/sku-map/bulk',{pairs:[{sku:'bad sku!',dish_id:d0.id}]})).s==400);
 ok('bulk requires owner session (staff blocked)',await (async()=>{const l=await fetch(B+'/api/login',{method:'POST',body:JSON.stringify({user:'staff1',password:'staff1234'})});const c='fh_sess_cost='+l.headers.get('set-cookie').match(/fh_sess_cost=([a-f0-9]+)/)[1];const r=await fetch(B+'/api/sku-map/bulk',{method:'POST',headers:{cookie:c,'x-requested-with':'cost-app','x-idempotency-key':require('crypto').randomUUID()},body:JSON.stringify({pairs:[{sku:'M-1',dish_id:1}]})});return r.status==403})());
 // import dishes without recipe
 const nd0=(await G('/api/dishes')).length;const im=await P('/api/menu/import-dishes',{skus:['M-4']});ok('import creates dish with no recipe, no cost',im.j.created==1&&(await G('/api/dishes')).length==nd0+1&&/NO recipe/.test(im.j.note));
 const mn2=await G('/api/menu');ok('imported item flagged no_recipe (not ok)',mn2.items.find(x=>x.id=='M-4').status=='no_recipe');
 const sg2=await G('/api/menu-map-suggestions');ok('no_recipe item stays in needs-recipe list',sg2.needs_recipe.some(x=>x.sku=='M-4'&&x.reason.includes('no recipe')));
 const is=await G('/api/integration-status?days=7');ok('margin not reliable while items lack cost',is.margin_reliable===false);
 console.log(fail?'FAILED '+fail:'ALL PASS');process.exit(fail?1:0)})().catch(e=>{console.error(e);process.exit(1)});
