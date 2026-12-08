const B='http://localhost:3003',K={'x-fh-key':'demo-fh-key','content-type':'application/json'};let fail=0;const ok=(n,c)=>{console.log(c?'PASS':'FAIL',n);if(!c)fail++};
(async()=>{const d=new Date().toLocaleDateString('en-CA',{timeZone:'Africa/Cairo'});const P=b=>fetch(B+'/api/events/attendance',{method:'POST',headers:K,body:JSON.stringify(b)});
let r=await fetch(B+'/api/events/attendance',{method:'POST'});ok('needs key',r.status==401||r.status==403);
const ev=[{event_id:'a1',employee_code:'E-001',branch:'b1',type:'in',ts:d+'T08:00:00Z'},{event_id:'a2',employee_code:'E-001',branch:'b1',type:'out',ts:d+'T16:00:00Z'},{event_id:'a3',employee_code:'E-002',branch:'b1',type:'in',ts:d+'T09:00:00Z'},{event_id:'a4',employee_code:'E-001',branch:'b1',type:'break_start',ts:d+'T12:00:00Z',method:'terminal',device_id:'D1'},{event_id:'a5',employee_code:'E-001',branch:'b1',type:'break_end',ts:d+'T12:30:00Z'},{event_id:'bad',employee_code:'سمير محمد',branch:'b1',type:'in',ts:d+'T09:00:00Z'},{event_id:'bad2',employee_code:'E-3',branch:'x',type:'in',ts:d+'T09:00:00Z'}];
let j=await (await P({demo:true,events:ev})).json();ok('5 added 2 rejected (names rejected)',j.added==5&&j.rejected==2);
j=await (await P({demo:true,events:ev})).json();ok('replay: duplicates, none added',j.added==0&&j.duplicates==5);
const s=await (await fetch(B+'/api/summary?days=2',{headers:K})).json();const t=(s.branches||[]).find(x=>x.branch=='b1');ok('labor_hours = 7.5 (break subtracted, open punch ignored)',t&&Math.abs(t.labor_hours-7.5)<0.01);
process.exit(fail?1:0)})();
