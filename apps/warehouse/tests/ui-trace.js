// Real Chrome: tap-to-trace on a movement (storekeeper sees cost, worker does not) on mobile, ask in Arabic and English, screenshot.
const { spawn } = require('child_process'), fs = require('fs'), path = require('path'), os = require('os');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wha-')), PORT = 3950 + Math.floor(Math.random() * 40), B = 'http://127.0.0.1:' + PORT, OUT = process.argv[2] || '/downloads/shots-asst'; fs.mkdirSync(OUT, { recursive: true });
const srv = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT, HOST: '127.0.0.1', WH_DB: dir + '/w.db', WH_PW_WORKER1: 'Worker12345', WH_PW_AMIN: 'Amin1234567', WH_NO_AUTO_BACKUP: '1', WH_NO_CRED_FILE: '1' }, stdio: 'ignore' });
let ch; process.on('exit', () => { try { srv.kill('SIGKILL'); ch && ch.kill('SIGKILL'); } catch {} });
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  for (let i = 0; i < 50; i++) { try { await fetch(B + '/api/health'); break; } catch { await sleep(100); } }
  ch = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=9777', '--user-data-dir=' + dir + '/c', 'about:blank'], { stdio: 'ignore' }); await sleep(1500);
  const pg = (await (await fetch('http://localhost:9777/json')).json()).find(x => x.type == 'page'); const ws = new WebSocket(pg.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  let id = 0; const pend = {}, errs = []; ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pend[d.id]) pend[d.id](d.result); if (d.method == 'Runtime.exceptionThrown') errs.push('JS'); };
  const send = (method, params = {}) => new Promise(r => { pend[++id] = r; ws.send(JSON.stringify({ id, method, params })); }); const ev = async e => (await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true })).result?.value;
  await send('Runtime.enable'); await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send('Page.navigate', { url: B + '/' }); await sleep(1200);
  const login=async(u,p)=>{await ev(`(()=>{const i=document.querySelectorAll('input');i[0].value='${u}';i[1].value='${p}';document.querySelector('.btn').click()})()`);await sleep(1500)};
  const tab=async t=>{await ev(`[...document.querySelectorAll('nav *, .tabs *, button, a')].find(e=>e.textContent.trim()==='${t}')?.click()`);await sleep(900)};
  const shot=async n=>fs.writeFileSync(OUT+'/'+n+'.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));
  let fails=0;const ok=(n,c)=>{console.log(c?'PASS':'FAIL',n);if(!c)fails++};
  await send('Page.navigate',{url:B+'/'});await sleep(1200);
  await login('amin','Amin1234567');
  await ev(`(async()=>{const h={'content-type':'application/json','x-requested-with':'warehouse-app'};const it=(await (await fetch('/api/items')).json()).find(i=>!i.perishable).id;const br=(await (await fetch('/api/branches')).json())[0].id;await fetch('/api/receive',{method:'POST',headers:h,body:JSON.stringify({item_id:it,qty:10,unit_cost:20,idem:'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa'})});await fetch('/api/issue',{method:'POST',headers:h,body:JSON.stringify({item_id:it,qty:2,branch_id:br,idem:'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb'})})})()`);
  for(const th of ['light','dark']){
    await ev(`document.documentElement.dataset.theme='${th}'`);await tab('الحركات');
    ok('storekeeper: moves rows tappable ('+th+')',await ev(`document.querySelectorAll('tr.tap').length>=2`));
    await ev(`document.querySelector('tr.tap').click()`);await sleep(800);
    const t=await ev(`document.getElementById('trace')?.innerText||''`);
    ok('storekeeper: trace opens with lot + cost-app status ('+th+')',/الدفعة/.test(t)&&/التكاليف/.test(t)&&/التكلفة/.test(t));
    ok('no horizontal scroll ('+th+')',await ev(`document.documentElement.scrollWidth<=innerWidth`));
    console.log(JSON.stringify(t));await shot('trace-storekeeper-'+th);
    await ev(`document.querySelector('#trace button').click()`);await sleep(300);
    ok('closes ('+th+')',await ev(`!document.getElementById('trace')`));}
  await ev(`fetch('/api/logout',{method:'POST',headers:{'x-requested-with':'warehouse-app'}})`);await sleep(500);await send('Page.navigate',{url:B+'/'});await sleep(1200);
  await login('worker1','Worker12345');await tab('الحركات');
  await ev(`document.querySelector('tr.tap')?.click()`);await sleep(800);
  const wt=await ev(`document.getElementById('trace')?.innerText||''`);
  ok('worker: trace opens',wt.length>10);ok('worker: no cost shown',!/التكلفة|ج\b/.test(wt));
  await shot('trace-worker');
  ok('no JS errors',errs.length===0);
  console.log('trace UI: '+(fails?fails+' FAILED':'all passed'));process.exit(fails?1:0)})();
