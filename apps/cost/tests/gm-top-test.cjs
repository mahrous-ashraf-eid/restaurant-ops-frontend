// cost: GM can read trace and set targets; branch manager cannot
const B='http://127.0.0.1:3004';let p=0,f=0;const ok=(n,c,d)=>{c?p++:(f++,console.log('FAIL',n,d||''))};
const call=async(m,u,b,c)=>{const r=await fetch(B+u,{method:m,headers:{'content-type':'application/json','x-requested-with':'cost-app',...(c?{cookie:c}:{})},body:b?JSON.stringify(b):undefined});return{s:r.status,c:r.headers.get('set-cookie'),j:await r.json().catch(()=>({}))}};
(async()=>{
 const o=await call('POST','/api/login',{username:'owner',password:process.env.COST_PASS});const oc=(o.c||'').split(';')[0];ok('owner login',o.s===200,o.s);
 const un='gm'+Date.now()%1e5;const mk=await call('POST','/api/users',{username:un,name:'GM',password:'Gm-pass-12345',role:'general_manager',must_change:false},oc);ok('create GM',mk.s===200||mk.s===201,JSON.stringify(mk.j).slice(0,100));
 const g=await call('POST','/api/login',{user:un,password:'Gm-pass-12345'});const gc=(g.c||'').split(';')[0];ok('GM login',g.s===200,g.s);
 const t=await call('GET','/api/trace?q=x',null,gc);ok('GM can use trace (not 403)',t.s!==403,t.s);
 const tg=await call('POST','/api/targets',{},gc);ok('GM can reach targets (not 403 owner only)',tg.s!==403,tg.s);
 console.log(p+' passed, '+f+' failed');process.exit(f?1:0)})();
