const B=process.env.B||('http://127.0.0.1:'+(process.env.PORT||4694)); // v2.16: نفس بورت الـrunner
let _up=false;try{await fetch(B+'/api/version',{signal:AbortSignal.timeout(1500)});_up=true}catch{}
if(!_up){console.log('SKIP item-edit — السيرفر مش شغال على '+B);process.exit(3)}let fail=0;const ok=(n,c)=>{console.log(c?'PASS':'FAIL',n);if(!c)fail++};
const H={'content-type':'application/json','x-requested-with':'warehouse-app'};
const l=await fetch(B+'/api/login',{method:'POST',headers:H,body:JSON.stringify({username:'owner',password:'Owner-pass-12345'})});
const ck=(l.headers.getSetCookie?.()||[]).map(x=>x.split(';')[0]).join('; ');const h={...H,cookie:ck};
const P=(p,b)=>fetch(B+p,{method:'POST',headers:h,body:JSON.stringify(b)});
const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
let r=await P('/api/items',{name:'صنف صور',unit:'كجم',min_qty:1,category:'تصنيف جديد',note:'وصف تجريبي',image_b64:png});const j=await r.json();ok('create with image+note+new category',r.status==200&&j.id);
let items=await (await fetch(B+'/api/items',{headers:h})).json();const it=items.find(x=>x.id==j.id);ok('list has note, has_img, new category, no blob',it&&it.note=='وصف تجريبي'&&it.has_img==1&&it.category=='تصنيف جديد'&&!('img' in it));
r=await fetch(B+'/api/item-img?id='+j.id,{headers:h});ok('image served as png',r.status==200&&r.headers.get('content-type')=='image/png');
r=await fetch(B+'/api/item-img?id='+j.id);ok('image needs login',r.status==401);
r=await P('/api/items',{id:j.id,name:'صنف صور 2',unit:'كجم',min_qty:2,category:'جاف',note:'جديد'});ok('edit name/category/note',r.status==200);
items=await (await fetch(B+'/api/items',{headers:h})).json();const it2=items.find(x=>x.id==j.id);ok('edit kept image',it2.name=='صنف صور 2'&&it2.has_img==1&&it2.note=='جديد');
r=await P('/api/items',{id:j.id,name:'صنف صور 2',unit:'كجم',min_qty:2,category:'جاف',remove_image:true});items=await (await fetch(B+'/api/items',{headers:h})).json();ok('remove image',!items.find(x=>x.id==j.id).has_img);
r=await P('/api/items',{name:'bad',unit:'كجم',min_qty:1,image_b64:'data:image/png;base64,'+Buffer.from('<script>alert(1)</script>').toString('base64')});ok('fake image refused',r.status==400);
r=await P('/api/items',{name:'bad2',unit:'كجم',min_qty:1,image_b64:'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='});ok('svg refused',r.status==400);
r=await P('/api/items',{id:j.id,name:items[0].name==('صنف صور 2')?items[1].name:items[0].name,unit:'كجم',min_qty:1});ok('rename onto existing name 409',r.status==409);
console.log(fail?'FAILED '+fail:'ALL PASS');process.exit(fail?1:0)
