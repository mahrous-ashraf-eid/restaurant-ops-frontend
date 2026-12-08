const B='http://localhost:3003';let f=0,p=0;const ok=(c,m)=>{c?p++:f++;console.log((c?'PASS ':'FAIL ')+m)};
(async()=>{const l=await fetch(B+'/api/login',{method:'POST',headers:{'content-type':'application/json','x-requested-with':'cost-app'},body:JSON.stringify({password:'demo1234'})});
const c='fh_sess_cost='+l.headers.get('set-cookie').match(/fh_sess_cost=([a-f0-9]+)/)[1];const h={cookie:c,'x-requested-with':'cost-app'};
const r=await fetch(B+'/api/price-alerts?min=0.01',{headers:h});ok(r.status==200,'alerts 200');const a=await r.json();ok(Array.isArray(a),'array');
for(const x of a.slice(0,5)){ok(x.direction&&x.severity&&Array.isArray(x.dishes)&&x.suggestion_only===true,'shape '+x.item)}
const r2=await fetch(B+'/api/price-alerts?min=0.9',{headers:h});ok((await r2.json()).length<=a.length,'threshold filters');
console.log(a.length+' alerts');process.exit(f?1:0)})();
