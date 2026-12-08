const B='http://localhost:3003';
async function call(m,p,b,ck){const r=await fetch(B+p,{method:m,headers:{'content-type':'application/json','x-requested-with':'cost-app',...(ck?{cookie:ck}:{})},body:m==='GET'?undefined:JSON.stringify(b||{})});const sc=r.headers.get('set-cookie')||'';return{s:r.status,ck:sc.split(';')[0],j:await r.json().catch(()=>null)}}
const t=(n,ok,x)=>console.log(ok?'PASS':'FAIL',n,ok?'':JSON.stringify(x).slice(0,200));
(async()=>{
 const o=await call('POST','/api/login',{user:'owner',password:'demo1234'});t('owner login',o.s===200,o);const O=o.ck;
 let r=await call('POST','/api/users',{username:'gm1',name:'مدير عام',password:'Gm-pass-12345',role:'general_manager'},O);t('create GM (no branch needed)',r.s===200||r.s===201,r);
 r=await call('POST','/api/users',{username:'mgr-t',name:'مدير فرع ١',password:'Mgr-pass-12345',role:'manager',branch_id:1},O);t('create branch manager',r.s===200||r.s===201,r);
 r=await call('POST','/api/users',{username:'mgr-x',name:'x',password:'Mgr-pass-12345',role:'manager'},O);t('branch manager without branch refused',r.s===400,r);
 const lg=async(u,p)=>{let x=await call('POST','/api/login',{user:u,password:p});const c=await call('POST','/api/password',{old:p,new:p+'z9',current:p,password:p+'z9'},x.ck);x=await call('POST','/api/login',{user:u,password:p+'z9'});return x};
 let g=await lg('gm1','Gm-pass-12345');t('GM login',g.s===200,g);
 const me=await call('GET','/api/me',null,g.ck);t('GM me',me.s===200,me);
 const mgr=await lg('mgr-t','Mgr-pass-12345');
 const sg=await call('GET','/api/stock-by-branch',null,g.ck),sm=await call('GET','/api/stock-by-branch',null,mgr.ck);
 const nb=x=>Array.isArray(x.j)?new Set(x.j.map(r=>r.branch_id||r.branch)).size:(x.j&&x.j.branches?x.j.branches.length:-1);
 console.log('GM statuses',sg.s,'mgr',sm.s,'distinct branches GM',nb(sg),'mgr',nb(sm));
 for(const [n,m,p] of [['GM users list','GET','/api/users'],['GM create user','POST','/api/users'],['GM roles edit','POST','/api/roles'],['GM add branch','POST','/api/branches']]){const x=await call(m,p,{},g.ck);t(n+' denied',x.s===403,x)}
})();
