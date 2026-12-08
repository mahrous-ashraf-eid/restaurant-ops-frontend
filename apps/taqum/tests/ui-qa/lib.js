// Tiny CDP helper (no npm deps): launches headless Chrome, collects console errors + failed requests per step, screenshots.
const { spawn } = require('child_process'), fs = require('fs'), http = require('http');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const get = u => new Promise((res, rej) => http.get(u, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => res(d)); }).on('error', rej));
async function launch(port = 9333) {
  const ch = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=' + port, '--user-data-dir=/tmp/qa/prof' + port, 'about:blank'], { stdio: 'ignore' });
  let list; for (let i = 0; i < 40; i++) { try { list = JSON.parse(await get(`http://127.0.0.1:${port}/json/list`)); if (list.length) break; } catch {} await sleep(250); }
  const page = list.find(t => t.type === 'page'); const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0; const pend = new Map(), issues = [];
  ws.addEventListener('message', ev => { const m = JSON.parse(ev.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
    if (m.method === 'Runtime.exceptionThrown') issues.push('EXC ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).split('\n')[0].slice(0, 160));
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') issues.push('CONSOLE ' + m.params.args.map(a => a.value || a.description || '').join(' ').slice(0, 160));
    if (m.method === 'Network.responseReceived' && m.params.response.status >= 400) issues.push('HTTP ' + m.params.response.status + ' ' + m.params.response.url.replace(/^https?:\/\/[^/]+/, '').slice(0, 90));
    if (m.method === 'Network.loadingFailed' && !m.params.canceled) issues.push('NETFAIL ' + (m.params.errorText || '')); });
  await new Promise(r => ws.addEventListener('open', r));
  const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  await send('Page.enable'); if (process.env.DARK) await send('Page.addScriptToEvaluateOnNewDocument', { source: "try{['fh_theme','theme','taqum_theme','fh-theme'].forEach(function(k){localStorage.setItem(k,'dark')});localStorage.setItem('sw_dk','1')}catch(e){}" }); await send('Runtime.enable'); await send('Network.enable');
  const ev = async e => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); return r.result && r.result.result ? r.result.result.value : undefined; };
  const view = (w, h, mobile) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile: !!mobile });
  const go = async u => { await send('Page.navigate', { url: u }); await sleep(1500); };
  const shot = async f => { const s = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(f, Buffer.from(s.result.data, 'base64')); };
  const overflow = () => ev(`document.documentElement.scrollWidth > document.documentElement.clientWidth + 2`);
  const take = () => issues.splice(0);
  return { ev, view, go, shot, overflow, take, sleep, close() { try { ws.close(); } catch {} ch.kill(); } };
}
module.exports = { launch, sleep };
