// Every /api path must refuse GET and POST without a session (generated matrix).
const fs=require('fs');const port=process.env.PORT||3003;
const paths=fs.readFileSync(process.env.PATHS||__dirname+'/api-paths.txt','utf8').split('\n').filter(Boolean).filter(p=>!/login|health|version|events|public|csrf|me$/.test(p));
let pass=0,fail=0;
(async()=>{for(const p of paths)for(const m of['GET','POST']){
 const r=await fetch(`http://127.0.0.1:${port}${p}`,{method:m,headers:{'content-type':'application/json','x-requested-with':'cost-app'},body:m=='POST'?'{}':undefined});
 if([401,403,404,405].includes(r.status)&&r.status!==200)pass++;else{fail++;console.log('FAIL',m,p,r.status)}}
 console.log(pass+' passed, '+fail+' failed');process.exit(fail?1:0)})();
