// Renders every tab (owner and staff) in real Chrome; fails on JS exceptions, HTTP>=400 on GETs, or empty content.
const {spawn}=require('child_process');
(async()=>{const B='http://localhost:3003';let bad=0;
 const tabs={owner:['dash','dishes','stock','moves','sales','pl','var','prod','count','waste','sup','users','set','feed','map'],staff:['stock','moves','sales','prod','count']};
 for(const role of ['owner','staff']){
  const r=await fetch(B+'/api/login',{method:'POST',body:JSON.stringify(role=='staff'?{user:'staff1',password:'staff1234'}:{password:'demo1234'})});const sid=r.headers.get('set-cookie').match(/fh_sess_cost=([a-f0-9]+)/)[1];
  const port=9400+(role=='staff'?1:0);const ch=spawn('google-chrome',['--headless=new','--no-sandbox','--disable-gpu','--remote-debugging-port='+port,'about:blank'],{stdio:'ignore'});await new Promise(r=>setTimeout(r,2500));
  const pg=(await (await fetch('http://localhost:'+port+'/json')).json()).find(x=>x.type=='page');const ws=new WebSocket(pg.webSocketDebuggerUrl);await new Promise(r=>ws.onopen=r);
  let id=0;const pend={};let errs=[];ws.onmessage=m=>{const d=JSON.parse(m.data);if(d.id&&pend[d.id])pend[d.id](d.result);if(d.method=='Runtime.exceptionThrown')errs.push('JS exception');if(d.method=='Network.responseReceived'&&d.params.response.status>=400)errs.push('HTTP '+d.params.response.status+' '+d.params.response.url)};
  const send=(method,params={})=>new Promise(r=>{pend[++id]=r;ws.send(JSON.stringify({id,method,params}))});
  await send('Runtime.enable');await send('Network.enable');await send('Network.setCookie',{name:'sid',value:sid,url:B});await send('Page.navigate',{url:B+'/'});await new Promise(r=>setTimeout(r,1500));
  for(const t of tabs[role]){errs=[];await send('Runtime.evaluate',{expression:`go('${t}')`,awaitPromise:true});await new Promise(r=>setTimeout(r,700));
   const len=(await send('Runtime.evaluate',{expression:`document.querySelector('#m').innerText.length`,returnByValue:true})).result.value;
   const ok=!errs.length&&len>20;console.log(ok?'PASS':'FAIL',role,t,'chars='+len,errs.join(';'));if(!ok)bad++}
  ws.close();ch.kill()}
 process.exit(bad?1:0)})();
