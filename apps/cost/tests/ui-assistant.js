// Real Chrome: FAB hidden on login screen, visible after login, owner asks AR + EN, staff denied revenue. Saves a screenshot to /tmp/ai.png
const {spawn}=require('child_process');const fs=require('fs');
(async()=>{const B='http://localhost:3003';let bad=0;const ok=(n,c,x)=>{console.log(c?'PASS':'FAIL',n,c?'':x);if(!c)bad++};
 for(const role of ['anon','owner','staff']){
  let sid=null;if(role!='anon'){const r=await fetch(B+'/api/login',{method:'POST',body:JSON.stringify(role=='staff'?{user:'staff1',password:'staff1234'}:{password:'demo1234'})});sid=r.headers.get('set-cookie').match(/fh_sess_cost=([a-f0-9]+)/)[1]}
  const port=9420+['anon','owner','staff'].indexOf(role);const ch=spawn('google-chrome',['--headless=new','--no-sandbox','--disable-gpu','--window-size=420,800','--remote-debugging-port='+port,'about:blank'],{stdio:'ignore'});await new Promise(r=>setTimeout(r,2500));
  const pg=(await (await fetch('http://localhost:'+port+'/json')).json()).find(x=>x.type=='page');const ws=new WebSocket(pg.webSocketDebuggerUrl);await new Promise(r=>ws.onopen=r);
  let id=0;const pend={};let errs=[];ws.onmessage=m=>{const d=JSON.parse(m.data);if(d.id&&pend[d.id])pend[d.id](d.result);if(d.method=='Runtime.exceptionThrown')errs.push('JS exception '+JSON.stringify(d.params.exceptionDetails.exception&&d.params.exceptionDetails.exception.description||d.params.exceptionDetails.text).slice(0,200))};
  const send=(method,params={})=>new Promise(r=>{pend[++id]=r;ws.send(JSON.stringify({id,method,params}))});const ev=async e=>(await send('Runtime.evaluate',{expression:e,awaitPromise:true,returnByValue:true})).result.value;const sl=ms=>new Promise(r=>setTimeout(r,ms));
  await send('Runtime.enable');await send('Network.enable');await send('Page.enable');if(sid)await send('Network.setCookie',{name:'sid',value:sid,url:B});await send('Page.navigate',{url:B+'/'});await sl(2500);
  const vis=await ev(`getComputedStyle(document.getElementById('aiF')).display`);
  if(role=='anon'){ok('FAB hidden on login screen',vis=='none',vis);}
  else{ok(role+': FAB visible after login',vis!='none',vis);await ev(`document.getElementById('aiF').click()`);
   const ask=async q=>{await ev(`document.getElementById('aiI').value=${JSON.stringify(q)};document.getElementById('aiQ').requestSubmit()`);await sl(900);return ev(`[...document.querySelectorAll('#aiL div')].pop().textContent`)};
   if(role=='owner'){const a1=await ask('إيراد الأسبوع');ok('owner AR answer rendered',/ج\.م/.test(a1),a1);const a2=await ask('which items are low');ok('owner EN answer rendered',/below minimum|items/.test(a2),a2);const a3=await ask('<img src=x onerror=alert(1)>');ok('html shown as text, no img element',(await ev(`document.querySelectorAll('#aiL img').length`))==0);
    const s=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync('/tmp/ai.png',Buffer.from(s.data,'base64'))}
   else{const a=await ask('revenue this week');ok('staff denied revenue in UI',/not available|مش متاحة/.test(a),a);const b=await ask('low stock');ok('staff low stock answers',/below|تحت|مفيش|No items/.test(b),b)}}
  ok(role+': no JS exceptions',!errs.length,errs.join(';'));ws.close();ch.kill()}
 process.exit(bad?1:0)})();
