const {spawn}=require('child_process');const fs=require('fs'),os=require('os'),path=require('path');
const d=fs.mkdtempSync(path.join(os.tmpdir(),'w-'));
const K={OWNER:'k'.repeat(8)+'OwnerDemoKey0123456789abcd',CASHIER:'CashierDemoKey0123456789abcdefgh'};
const p=spawn('node',['server.js'],{cwd:require('path').join(__dirname,'..'),env:{...process.env,WH_DB:d+'/w.db',PORT:'3017',WH_PW_AMIN:'Test-Pass-1234x',WH_KEY_OWNER:K.OWNER,WH_KEY_CASHIER:K.CASHIER}});
const B='http://localhost:3017';
async function f(u,h){const r=await fetch(B+u,{headers:h||{}});return {s:r.status,t:await r.text()};}
(async()=>{await new Promise(r=>setTimeout(r,1500));
const lg=await fetch(B+'/api/login',{method:'POST',headers:{'content-type':'application/json','x-requested-with':'warehouse-app'},body:JSON.stringify({username:'amin',password:'Test-Pass-1234x'})});const c=lg.headers.get('set-cookie').split(';')[0];
const it=(await (await fetch(B+'/api/items',{headers:{cookie:c}})).json()).find(i=>!i.perishable).id;
const post=(u,b)=>fetch(B+u,{method:'POST',headers:{'content-type':'application/json','x-requested-with':'warehouse-app',cookie:c},body:JSON.stringify(b)}).then(r=>r.json());
console.log(await post('/api/receive',{item_id:it,qty:10,unit_cost:20,idem:'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa'}));
for(const [n,k] of [['owner',K.OWNER],['cashier',K.CASHIER],['badkey','x'.repeat(30)]]){
 for(const u of ['/api/feed','/api/stock','/api/feed/moves?kind=in','/api/feed/moves?kind=in%27--','/api/feed/moves?branch=zz','/api/feed/trace?move=1','/api/feed/trace?move=999']){const r=await f(u,{'x-fh-key':k});console.log(n,u,r.s,r.t.slice(0,170),/avg_cost|"value"|unit_cost/.test(r.t)?'[HAS COST]':'');}}
p.kill();fs.rmSync(d,{recursive:true});})();
