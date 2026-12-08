const B='http://localhost:3003';let f=0;const ok=(n,c)=>{console.log(c?'PASS':'FAIL',n);if(!c)f++};
const post=b=>fetch(B+'/api/events/attendance',{method:'POST',headers:{'x-fh-key':'demo-fh-key'},body:JSON.stringify(b)}).then(r=>r.json());
(async()=>{const ts='2026-11-24T06:00:00.000Z';
let j=await post({events:[{event_id:'ad-1',branch:'b1',employee_code:'DEM-0003',type:'in',ts}]});ok('first punch added',j.added==1);
j=await post({events:[{event_id:'ad-2',branch:'b1',employee_code:'DEM-0003',type:'in',ts}]});ok('same employee+kind+ts, new id -> duplicate',j.added==0&&j.duplicates==1);
j=await post({events:[{event_id:'ad-3',branch:'b1',employee_code:'DEM-0003',type:'out',ts}]});ok('different kind same ts is kept',j.added==1);
j=await post({events:[{event_id:'ad-4',branch:'b1',employee_code:'DEM-0004',type:'in',ts}]});ok('different employee kept',j.added==1);
process.exit(f?1:0)})();
