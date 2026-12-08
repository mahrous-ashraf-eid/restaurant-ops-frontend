// Clicks every visible button/link in every tab (owner + staff) in real Chrome. Skips logout/restore/key-rotate. Fails on JS exceptions, HTTP 5xx, or links leaving the app.
const {spawn}=require('child_process');
(async()=>{const B='http://localhost:3003';let bad=0,total=0;
 const tabs={owner:(process.env.ONLY_STAFF?[]:['dash','dishes','stock','moves','sales','pl','var','prod','count','waste','sup','users','set','feed','map']),staff:['stock','moves','sales','prod','count']};
 for(const role of ['owner','staff']){
  const r=await fetch(B+'/api/login',{method:'POST',body:JSON.stringify(role=='staff'?{user:'staff1',password:'staff1234'}:{password:'demo1234'})});const sid=r.headers.get('set-cookie').match(/fh_sess_cost=([a-f0-9]+)/)[1];
  const port=9410+(role=='staff'?1:0);const ch=spawn('google-chrome',['--headless=new','--no-sandbox','--disable-gpu','--remote-debugging-port='+port,'about:blank'],{stdio:'ignore'});await new Promise(r=>setTimeout(r,2500));
  const pg=(await (await fetch('http://localhost:'+port+'/json')).json()).find(x=>x.type=='page');const ws=new WebSocket(pg.webSocketDebuggerUrl);await new Promise(r=>ws.onopen=r);
  let id=0;const pend={};let errs=[];ws.onmessage=m=>{const d=JSON.parse(m.data);if(d.id&&pend[d.id])pend[d.id](d.result);if(d.method=='Runtime.exceptionThrown')errs.push('JS exception '+JSON.stringify(d.params.exceptionDetails.exception&&d.params.exceptionDetails.exception.description||'').slice(0,120));if(d.method=='Network.responseReceived'&&d.params.response.status>=500)errs.push('HTTP '+d.params.response.status+' '+d.params.response.url);if(d.method=='Page.javascriptDialogOpening')send('Page.handleJavaScriptDialog',{accept:false})};
  const send=(method,params={})=>new Promise(r=>{pend[++id]=r;ws.send(JSON.stringify({id,method,params}))});
  const ev=async e=>(await send('Runtime.evaluate',{expression:e,awaitPromise:true,returnByValue:true})).result.value;
  await send('Runtime.enable');await send('Network.enable');await send('Page.enable');await send('Network.setCookie',{name:'sid',value:sid,url:B});await send('Page.navigate',{url:B+'/'});await new Promise(r=>setTimeout(r,1500));
  for(const t of tabs[role]){await ev(`go('${t}')`);await new Promise(r=>setTimeout(r,600));
   const n=await ev(`document.querySelectorAll('#m button, #m a').length`);
   for(let i=0;i<n;i++){errs=[];
    const info=await ev(`(()=>{const e=document.querySelectorAll('#m button, #m a')[${i}];if(!e)return null;const tx=(e.innerText||e.title||'').trim().slice(0,30);const href=e.getAttribute&&e.getAttribute('href')||'';if(/خروج|logout|استرجاع|restore|rotate|تدوير|حذف مفتاح|revoke|إلغاء المفتاح/i.test(tx))return {skip:1,tx};if(href&&!href.startsWith('#')&&!href.startsWith('javascript')&&!href.startsWith('https://wa.me')&&!href.startsWith('/api/export'))return {ext:href,tx};e.click();return {tx}})()`);
    total++;await new Promise(r=>setTimeout(r,250));
    if(info&&info.ext){errs.push('link leaves app '+info.ext)}
    const stillOnApp=await ev(`location.origin`);if(stillOnApp!==B){errs.push('navigated away');await send('Page.navigate',{url:B+'/'});await new Promise(r=>setTimeout(r,1200))}
    if(errs.length){bad++;console.log('FAIL',role,t,'#'+i,info&&info.tx,errs.join(';'))}
    await ev(`go('${t}')`);await new Promise(r=>setTimeout(r,200))}
   console.log('PASS',role,t,'clicked',n)}
  ws.close();ch.kill()}
 console.log('TOTAL clicks',total,'bad',bad);process.exit(bad?1:0)})();
