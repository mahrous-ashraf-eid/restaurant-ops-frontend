// v0.1.13: واجهة التكاليف بتحسب «النهارده» و«الشهر» بتوقيت القاهرة مش UTC.
// ساعة المتصفح مجمّدة على 2026-06-30T21:30Z = 00:30 يوم 1 يوليو بالقاهرة (صيفي). لازم الشاشات تطلب شهر 2026-07 وتاريخ 2026-07-01.
// بيشتغل على السيرفر اللي بيشغّله run-suite على بورت 3003 (أو سيرفر شغال على نفس البورت). محتاج google-chrome.
const { spawn } = require('child_process'); const http = require('http');
const B = 'http://127.0.0.1:3003', port = 9461; const sleep = ms => new Promise(r => setTimeout(r, ms));
const get = u => new Promise((res, rej) => http.get(u, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => res(d)); }).on('error', rej));
let bad = 0, n = 0; const ck = (nm, c, x) => { n++; if (!c) { bad++; console.log('FAIL', nm, x || ''); } };
(async () => {
  const lg = await fetch(B + '/api/login', { method: 'POST', body: JSON.stringify({ password: 'demo1234' }) });
  const sid = lg.headers.get('set-cookie').match(/fh_sess_cost=([a-f0-9]+)/)[1];
  const ch = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=' + port, '--user-data-dir=/tmp/cost-uicd-' + process.pid, 'about:blank'], { stdio: 'ignore' });
  try {
    let list; for (let i = 0; i < 40; i++) { try { list = JSON.parse(await get('http://127.0.0.1:' + port + '/json/list')); if (list.length) break; } catch { } await sleep(250); }
    const ws = new WebSocket(list.find(t => t.type === 'page').webSocketDebuggerUrl); await new Promise(r => ws.addEventListener('open', r));
    let id = 0; const pend = new Map(), urls = [];
    ws.addEventListener('message', ev => { const m = JSON.parse(ev.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; } if (m.method === 'Network.requestWillBeSent') urls.push(m.params.request.url); });
    const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
    await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
    await send('Network.setCookie', { name: 'sid', value: sid, url: B });
    await send('Page.addScriptToEvaluateOnNewDocument', { source: "(()=>{const R=Date,off=R.parse('2026-06-30T21:30:00Z')-R.now();class D extends R{constructor(...a){if(a.length===0)super(R.now()+off);else super(...a)}static now(){return R.now()+off}}window.Date=D})()" });
    await send('Page.navigate', { url: B + '/' }); await sleep(2000);
    const ev = e => send('Runtime.evaluate', { expression: e, awaitPromise: true });
    urls.length = 0; await ev("go('pay')"); await sleep(1500);
    ck('payroll screen asks for the Cairo month 2026-07', urls.some(u => /payroll\?month=2026-07\b/.test(u)), urls.filter(u => /payroll/.test(u)).join(' '));
    urls.length = 0; await ev("go('pl')"); await sleep(1500);
    ck("P&L screen's period ends on the Cairo day 2026-07-01", urls.some(u => /to=2026-07-01\b/.test(u)), urls.filter(u => /to=/.test(u)).join(' '));
    ws.close();
  } finally { ch.kill(); }
  console.log((n - bad) + ' ناجح من ' + n); process.exit(bad ? 1 : 0);
})();
