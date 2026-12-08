const B='http://localhost:4650/api';const call=async(m,p,t,b)=>{const r=await fetch(B+p,{method:m,headers:{'content-type':'application/json',...(t?{authorization:'Bearer '+t}:{})},body:b?JSON.stringify(b):undefined});return {s:r.status,t:(await r.text())}};
const lg=async(u,p,b)=>JSON.parse((await call('POST','/auth/login',null,{username:u,password:p,branch:b})).t).token;
const own=await lg('owner','demo-owner-123','b1'), mgr=await lg('manager','demo-manager-123','b3');
console.log('close w/o confirm',(await call('PUT','/branches/b3',own,{visible:false})).s);
console.log('close wrong confirm',(await call('PUT','/branches/b3',own,{visible:false,confirm:'x'})).s);
console.log('manager closes branch',(await call('PUT','/branches/b1',mgr,{visible:false,confirm:'b1'})).s);
console.log('close ok',(await call('PUT','/branches/b3',own,{visible:false,confirm:'b3'})).s);
console.log('b3 mgr old session after close',(await call('GET','/orders',mgr)).s);
try{console.log('b3 login after close',(await call('POST','/auth/login',null,{username:'manager',password:'demo-manager-123',branch:'b3'})).s)}catch(e){}
console.log('owner reopen',(await call('PUT','/branches/b3',own,{visible:true})).s);
console.log('b3 login after reopen',(await call('POST','/auth/login',null,{username:'manager',password:'demo-manager-123',branch:'b3'})).s);
