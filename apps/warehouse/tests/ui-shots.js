// Real Chrome: logs in through the UI per role, opens every visible tab, checks no JS errors / empty screens, saves screenshots.
const { spawn } = require('child_process'), fs = require('fs'), path = require('path'), os = require('os');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whui-')), PORT = 3600 + Math.floor(Math.random() * 300), B = 'http://127.0.0.1:' + PORT, OUT = process.argv[2] || '/downloads/shots'; fs.mkdirSync(OUT, { recursive: true });
const PW = { owner: 'Owner12345', amin: 'Amin12345', worker1: 'Worker12345', auditor: 'Audit12345' };
const srv = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT, HOST: '127.0.0.1', WH_DB: path.join(dir, 'w.db'), WH_PW_OWNER: PW.owner, WH_PW_AMIN: PW.amin, WH_PW_WORKER1: PW.worker1, WH_PW_AUDITOR: PW.auditor, WH_NO_AUTO_BACKUP: '1' }, stdio: 'inherit' });
const chromes = []; process.on('exit', () => { try { srv.kill('SIGKILL'); } catch {} chromes.forEach(c => { try { c.kill('SIGKILL'); } catch {} }); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  for (let i = 0; i < 50; i++) { try { await fetch(B + '/api/health'); break; } catch { await sleep(100); } }
  { const L = await fetch(B + '/api/login', { method: 'POST', headers: { 'x-requested-with': 'warehouse-app', 'content-type': 'application/json' }, body: JSON.stringify({ username: 'amin', password: PW.amin }) }); const ck = L.headers.get('set-cookie').split(';')[0];
    const P = (p, b) => fetch(B + p, { method: 'POST', headers: { 'x-requested-with': 'warehouse-app', 'content-type': 'application/json', cookie: ck }, body: JSON.stringify(b) });
    await P('/api/receive', { item_id: 1, qty: 30, unit_cost: 142, temp_c: 9, note: 'تسليم الصبح' }); await P('/api/issue', { item_id: 1, qty: 12, branch_id: 1 }); await P('/api/issue', { item_id: 2, qty: 6, branch_id: 3 }); await P('/api/waste', { item_id: 1, qty: 3, reason: 'حرارة عالية' }); await P('/api/count', { counts: [{ item_id: 7, counted: 3 }] }); }
  let bad = 0; let n = 0;
  for (const [user, mobile] of [['owner', false], ['amin', true], ['worker1', true], ['auditor', false]]) {
    const port = 9500 + (n++); const ch = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=' + port, '--user-data-dir=' + path.join(dir, 'c' + n), 'about:blank'], { stdio: 'ignore' }); chromes.push(ch); await sleep(1500);
    const pg = (await (await fetch('http://localhost:' + port + '/json')).json()).find(x => x.type == 'page'); const ws = new WebSocket(pg.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
    let id = 0; const pend = {}; let errs = [];
    ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pend[d.id]) pend[d.id](d.result); if (d.method == 'Runtime.exceptionThrown') errs.push('JS:' + JSON.stringify(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text).slice(0, 150)); if (d.method == 'Network.responseReceived' && d.params.response.status >= 400 && d.params.type !== 'Document' && !/favicon|login/.test(d.params.response.url) && d.params.response.url.includes('/api/')) errs.push('HTTP ' + d.params.response.status + ' ' + d.params.response.url); };
    const send = (method, params = {}) => new Promise(r => { pend[++id] = r; ws.send(JSON.stringify({ id, method, params })); });
    const ev = async e => (await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true })).result?.value;
    await send('Runtime.enable'); await send('Network.enable'); await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', mobile ? { width: 390, height: 844, deviceScaleFactor: 2, mobile: true } : { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: B + '/' }); await sleep(1200);
    await ev(`(()=>{const i=document.querySelectorAll('input');i[0].value='${user}';i[1].value='${PW[user]}';document.querySelector('.btn').click()})()`); await sleep(1500);
    const tabs = JSON.parse(await ev(`JSON.stringify([...document.querySelectorAll('nav button')].map(b=>b.textContent))`) || '[]');
    console.log(user, 'tabs:', tabs.join(' | '));
    for (let i = 0; i < tabs.length; i++) {
      errs = []; await ev(`document.querySelectorAll('nav button')[${i}].click()`); await sleep(900);
      const len = await ev(`document.querySelector('main').innerText.length`); const e2 = await ev(`document.querySelectorAll('.msg.err').length`);
      const ok = !errs.length && len > 20 && !e2; if (!ok) bad++; console.log(ok ? 'PASS' : 'FAIL', user, tabs[i], 'chars=' + len, errs.join(';'));
      const shot = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, `${user}-${i}-${tabs[i].replace(/[^\u0600-\u06FFa-z0-9]+/gi, '_')}.png`), Buffer.from(shot.data, 'base64'));
    }
    ws.close(); ch.kill();
  }
  srv.kill(); console.log(bad ? 'FAILED ' + bad : 'ALL UI TABS OK'); process.exit(bad ? 1 : 0);
})();
