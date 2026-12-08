// Checks the live feed against the owner-app consumer contract. Run with server on :3003 (key via env OWNER_API_KEY, default demo).
const B='http://localhost:3003',K=process.env.OWNER_API_KEY||'demo-owner-key';let f=0;const ok=(n,c)=>{console.log(c?'PASS':'FAIL',n);if(!c)f++};
const num=v=>typeof v=='number'&&Number.isFinite(v);
 const FROM='2020-01-01',TO=new Date().toLocaleDateString('en-CA',{timeZone:'Africa/Cairo'}); // demo seed is dated near first boot, not a fixed past week
(async()=>{const g=(p,k=K)=>fetch(B+p,{headers:k?{'x-api-key':k}:{}});
 let r=await g('/api/owner-feed?from='+FROM+'&to='+TO);ok('owner-feed 200 with key',r.status==200);const d=await r.json();
 ok('source/period',d.source=='cost-control'&&d.period.from==FROM&&d.period.to==TO);
 for(const k of ['purchases','usage','waste','revenue','cogs','units','gross_profit','margin'])ok('totals.'+k+' number',num(d.totals[k]));
 ok('totals.margin is a fraction (or null when the window has no revenue)',d.totals.margin===null||(d.totals.margin>-1&&d.totals.margin<1));
 ok('byDish rows have name,type,qty,revenue,cost,profit',d.totals.byDish.length>0&&d.totals.byDish.every(x=>typeof x.name=='string'&&['tray','meal'].includes(x.type)&&[x.qty,x.revenue,x.cost,x.profit].every(num)));
 ok('branches: numeric branch id + branch_name + cur',d.branches.length==4&&d.branches.every(b=>Number.isInteger(b.branch)&&typeof b.branch_name=='string'&&b.cur=='EGP'));
 ok('branch money fields numbers',d.branches.every(b=>['purchases','usage','waste','revenue','cogs','gross_profit','margin'].every(k=>num(b[k]))));
 ok('feed does not expose the legacy KWD rate',d.rate===undefined);const RT=160;/* default seeded demo rate; /api/rate needs a session, not the feed key */
 const egp=d.branches.filter(b=>b.cur=='EGP').reduce((a,b)=>a+b.revenue,0),kwd=d.branches.filter(b=>b.cur=='KWD').reduce((a,b)=>a+b.revenue,0);
 ok('totals.revenue == sum of branch rows (4 Egypt branches, EGP)',Math.abs(d.totals.revenue-(egp+kwd*RT))<1);
 r=await g('/api/variance?from='+FROM+'&to='+TO);ok('variance 200 with key',r.status==200);const v=await r.json();
 ok('variance rows shape',Array.isArray(v)&&v.every(x=>typeof x.item=='string'&&typeof x.unit=='string'&&['theoretical','actual','waste','variance','variance_cost'].every(k=>num(x[k]))));
 r=await g('/api/price-alerts');ok('price-alerts 200 with key',r.status==200);
 ok('wrong key 401 on feed',(await g('/api/owner-feed','bad')).status==401);
 ok('no key 401 on variance',(await g('/api/variance',null)).status==401);
 ok('key does not open other endpoints',(await g('/api/report')).status==401&&(await g('/api/branch-report')).status==401&&(await g('/api/audit')).status==401);
 r=await fetch(B+'/api/variance',{method:'POST',headers:{'x-api-key':K}});ok('key is read-only (POST rejected)',r.status==401);
 process.exit(f?1:0)})();
