// Real Chrome: open the assistant as worker on mobile, ask in Arabic and English, screenshot.
const { spawn } = require('child_process'), fs = require('fs'), path = require('path'), os = require('os');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wha-')), PORT = 3950 + Math.floor(Math.random() * 40), B = 'http://127.0.0.1:' + PORT, OUT = process.argv[2] || '/downloads/shots-asst'; fs.mkdirSync(OUT, { recursive: true });
const srv = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT, HOST: '127.0.0.1', WH_DB: dir + '/w.db', WH_PW_WORKER1: 'Worker12345', WH_NO_AUTO_BACKUP: '1', WH_NO_CRED_FILE: '1' }, stdio: 'ignore' });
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
  console.log('button before login:', await ev(`!!document.getElementById('asb')`));
  await ev(`(()=>{const i=document.querySelectorAll('input');i[0].value='worker1';i[1].value='Worker12345';document.querySelector('.btn').click()})()`); await sleep(1500);
  console.log('button after login:', await ev(`!!document.getElementById('asb')`));
  await ev(`document.getElementById('asb').click()`);
  for (const qn of ['إيه النواقص؟', 'what expires soon', 'رصيد سمك بوري', 'مين عمل اخر عملية']) { await ev(`(()=>{const i=document.querySelector('#asbox .af input');i.value=${JSON.stringify(qn)};i.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}))})()`); await sleep(700); }
  console.log(await ev(`[...document.querySelectorAll('#asbox .am')].map(d=>d.textContent).join('\\n')`));
  // contrast check in both themes: bubble text color must differ from bubble background
  const checker = `(()=>{const rgb=s=>(s.match(/rgba?\\([^)]*\\)/g)||[]).map(x=>x.match(/[\\d.]+/g).map(Number));const lum=c=>{const f=v=>{v/=255;return v<=.03928?v/12.92:Math.pow((v+.055)/1.055,2.4)};return .2126*f(c[0])+.7152*f(c[1])+.0722*f(c[2])};
    const bg=el=>{for(let e=el;e;e=e.parentElement){const st=getComputedStyle(e);const cols=[...rgb(st.backgroundImage),...rgb(st.backgroundColor)].filter(c=>c.length<4||c[3]>0.5);if(cols.length)return cols}return[[255,255,255]]};
    const worst=(el)=>{const fg=rgb(getComputedStyle(el).color)[0];let w=99;for(const b of bg(el)){const l1=lum(fg),l2=lum(b),r=(Math.max(l1,l2)+.05)/(Math.min(l1,l2)+.05);w=Math.min(w,r)}return +w.toFixed(2)};
    const sel={'bubble-bot':'#asbox .am.bot','bubble-me':'#asbox .am.me','header-title':'#asbox .ah b','header-sub':'#asbox .ah small','input':'#asbox .af input','send':'#asbox .af button','chip':'#asbox .ac button','fab':'#asb'};const out={};for(const k in sel){const e=document.querySelector(sel[k]);out[k]=e?worst(e):null}return JSON.stringify(out)})()`;
  for (const th of ['dark', 'light']) { await ev(`document.documentElement.dataset.theme='${th}'`); await sleep(300);
    const c = JSON.parse(await ev(checker)); const low = Object.entries(c).filter(([k, v]) => v === null || v < 4.5); if (low.length) process.exitCode = 1;
    console.log(th, 'contrast ratios:', JSON.stringify(c), low.length ? 'LOW: ' + JSON.stringify(low) : 'ALL >= 4.5');
    fs.writeFileSync(OUT + '/assistant-' + th + '.png', Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64')); }
  fs.writeFileSync(OUT + '/assistant-worker-mobile.png', Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  await ev(`document.querySelectorAll('header button')[1].click()`); await sleep(800); console.log('button after logout:', await ev(`!!document.getElementById('asb')`), 'js errors:', errs.length);
  process.exit(0);
})();
