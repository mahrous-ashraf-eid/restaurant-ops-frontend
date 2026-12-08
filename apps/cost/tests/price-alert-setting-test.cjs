// v0.1.15: حد تنبيه السعر إعداد محفوظ. اختبار عزل: التغيير بيغيّر عدد التنبيهات بس، وباقي الشاشات زي ما هي.
const B='http://localhost:3003';
async function call(m,p,b,ck){const r=await fetch(B+p,{method:m,headers:{'content-type':'application/json','x-requested-with':'cost-app',...(ck?{cookie:ck}:{})},body:m==='GET'?undefined:JSON.stringify(b||{})});const sc=r.headers.get('set-cookie')||'';return{s:r.status,ck:sc.split(';')[0],j:await r.json().catch(()=>null)}}
let p=0,f=0;const t=(n,ok,x)=>{ok?p++:f++;console.log(ok?'PASS':'FAIL',n,ok?'':JSON.stringify(x).slice(0,200))};
(async()=>{
 const o=await call('POST','/api/login',{user:'owner',password:'demo1234'});const O=o.ck;t('owner login',o.s===200,o);
 let r=await call('GET','/api/price-alert-setting',0,O);t('default 5%',r.j&&r.j.pct===0.05,r);
 const base=await call('GET','/api/price-alerts',0,O);const fc0=await call('GET','/api/summary',0,O);const aud0=(await call('GET','/api/audit',0,O)).j;
 r=await call('POST','/api/users',{username:'pa_staff',name:'موظف',password:'Staff-pass-12345',role:'staff',branch_id:1},O);
 const lg=async(u,pw)=>{let x=await call('POST','/api/login',{user:u,password:pw});await call('POST','/api/password',{old:pw,new:pw+'z9',current:pw,password:pw+'z9'},x.ck);return call('POST','/api/login',{user:u,password:pw+'z9'})};
 const S=await lg('pa_staff','Staff-pass-12345');
 r=await call('POST','/api/price-alert-setting',{pct:0.5},S.ck);t('موظف فرع ممنوع 403',r.s===403,r);
 r=await call('GET','/api/price-alert-setting',0,O);t('القيمة ما اتغيرتش بعد المنع',r.j.pct===0.05,r);
 r=await call('POST','/api/price-alert-setting',{pct:5},O);t('قيمة برا النطاق 400',r.s===400,r);
 r=await call('POST','/api/price-alert-setting',{pct:0.9},O);t('المالك يغيّر 200',r.s===200&&r.j.before===0.05,r);
 const hi=await call('GET','/api/price-alerts',0,O);t('الحد الأعلى بيقلل التنبيهات (≤)',hi.j.length<=base.j.length,[hi.j.length,base.j.length]);
 r=await call('POST','/api/price-alert-setting',{pct:0.01},O);const lo=await call('GET','/api/price-alerts',0,O);t('الحد الأدنى بيزوّد (≥)',lo.j.length>=base.j.length,[lo.j.length,base.j.length]);
 const q=await call('GET','/api/price-alerts?min=0.9',0,O);t('?min الصريح لسه شغال',q.j.length<=lo.j.length,q);
 const fc1=await call('GET','/api/summary',0,O);const st=x=>JSON.stringify(x,(k,v)=>/^(ts|now|generated|at|time)/i.test(k)?undefined:v);t('الملخص (تكلفة/مبيعات) ما اتأثرش',fc0.s===200&&st(fc0.j)===st(fc1.j),[fc0.s,st(fc0.j).slice(0,100),st(fc1.j).slice(0,100)]);
 const aud1=(await call('GET','/api/audit',0,O)).j;const txt=JSON.stringify(aud1);t('السجل فيه التغيير قبل وبعد',/price_alert_pct 0\.05 -> 0\.9/.test(txt)&&/by owner/.test(txt),txt.slice(0,200));
 await call('POST','/api/price-alert-setting',{pct:0.05},O);
 console.log(p+' ناجح من '+(p+f));process.exit(f?1:0)})();
