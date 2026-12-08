#!/usr/bin/env node
// v3.81: خطوة ١٠ في البوابة — route sweep حقيقي بالمتصفح.
// بيفتح كل تطبيق من السبعة، بيدوس كل زر تنقّل، ويسجّل: طول نص الشاشة (#root)، أي pageerror،
// أي نافذة أصلية (confirm/alert) بتوقف الصفحة، وأي 401/403/5xx في الشبكة.
// الشاشة اللي نصّها قصير أو فيها خطأ = مشكلة، والبوابة تفشل.
// لو مفيش Chrome: بيطلع كود 2 (متحقّقش) — والبوابة بتعتبره فشل، مش نجاح.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.FH_SWEEP_CDP || 9333);
const APPS = [[4600, 'hub'], [4601, 'cashier'], [4602, 'warehouse'], [4603, 'cost'], [4604, 'accounts'], [4605, 'owner'], [4606, 'taqum']];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function cdpUp() {
  try { const r = await fetch(`http://127.0.0.1:${PORT}/json/version`, { signal: AbortSignal.timeout(800) }); return r.ok; } catch (e) { return false; }
}
async function startChrome() {
  const bin = ['google-chrome', 'chromium', 'chromium-browser'].find((b) => {
    try { require('child_process').execFileSync('which', [b], { stdio: 'ignore' }); return true; } catch (e) { return false; }
  });
  if (!bin) return false;
  const prof = path.join(require('os').tmpdir(), 'fh-sweep-profile');
  try { fs.rmSync(prof, { recursive: true, force: true }); } catch (e) {}
  const p = spawn(bin, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${prof}`, '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', 'about:blank'], { detached: true, stdio: 'ignore' });
  p.unref();
  for (let i = 0; i < 30; i++) { if (await cdpUp()) return true; await sleep(500); }
  return false;
}

function mintToken() {
  const sso = require(path.join(ROOT, 'shared', 'sso.cjs'));
  const secrets = {};
  for (const line of fs.readFileSync(path.join(ROOT, 'data', '.secrets'), 'utf8').split('\n')) {
    const i = line.indexOf('='); if (i > 0) secrets[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  const st = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'auth-state.json'), 'utf8'));
  const u = st.users.owner;
  return sso.sign({ sub: u.id, u: 'owner', r: u.role, n: u.name, apps: u.apps, tv: u.tv || 0, exp: Date.now() + 3600e3, iat: Date.now() }, secrets.FH_SESSION_KEY);
}

(async () => {
  if (!(await cdpUp()) && !(await startChrome())) {
    console.log(JSON.stringify({ ok: false, reason: 'no-chrome', note: 'مفيش متصفح — الشاشات ما اتفحصتش. ده مش نجاح.' }));
    process.exit(2);
  }
  const tok = mintToken();
  const r0 = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' });
  const t0 = await r0.json();
  const ws = new WebSocket(t0.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pending = new Map();
  let errors = [], bad = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { const p = pending.get(d.id); pending.delete(d.id); d.error ? p.rej(new Error(JSON.stringify(d.error))) : p.res(d.result); return; }
    if (d.method === 'Page.javascriptDialogOpening') { errors.push('DIALOG:' + String(d.params.message || '').slice(0, 100)); send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {}); }
    if (d.method === 'Runtime.exceptionThrown') { const e = d.params.exceptionDetails || {}; errors.push(String((e.exception && (e.exception.description || e.exception.value)) || e.text || '').slice(0, 160)); }
    if (d.method === 'Network.responseReceived') { const r = d.params.response; if ([401, 403, 404, 500, 502, 503].includes(r.status)) bad.push(r.status + ' ' + r.url.replace(/^http:\/\/127\.0\.0\.1:\d+/, '')); }
  };
  const send = (m, p = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
  const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) return null; return r.result.value; };
  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1100, deviceScaleFactor: 1, mobile: false });
  for (const [port, k] of APPS) await send('Network.setCookie', { name: 'fh_sess_' + k, value: tok, url: `http://127.0.0.1:${port}/`, path: '/' });

  const NAV = 'nav button, #nav button, .nav button, .nav-btn, aside button, .sidebar button, .tabs button, [role=tab]';
  const out = [];
  for (const [port, app] of APPS) {
    errors = []; bad = [];
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/?sweep=${Date.now()}` });
    await sleep(4500);
    const base = await ev(`(()=>{const r=document.querySelector('#root')||document.querySelector('#app')||document.body; return {len:(r.innerText||'').length, head:(r.innerText||'').slice(0,70).replace(/\\s+/g,' ')};})()`);
    out.push({ app, screen: '(home)', len: base && base.len, head: base && base.head, errors: errors.slice(0, 2), bad: [...new Set(bad)].slice(0, 4) });
    const labels = await ev(`(()=>{const els=[...document.querySelectorAll(${JSON.stringify(NAV)})]; const seen=new Set(); const r=[]; els.forEach(e=>{const t=(e.textContent||'').trim().replace(/\\s+/g,' ').slice(0,28); if(!t||seen.has(t)) return; seen.add(t); r.push(t);}); return r.slice(0,16);})()`);
    const n = Array.isArray(labels) ? labels.length : 0;
    for (let i = 0; i < n; i++) {
      errors = []; bad = [];
      await ev(`(()=>{const els=[...document.querySelectorAll(${JSON.stringify(NAV)})]; const e=els[${i}]; if(e) e.click();})()`);
      await sleep(900);
      const s = await ev(`(()=>{const r=document.querySelector('#root')||document.querySelector('#app')||document.body; const t=(r.innerText||''); return {len:t.length, head:t.slice(0,70).replace(/\\s+/g,' ')};})()`);
      out.push({ app, screen: labels[i], len: s && s.len, head: s && s.head, errors: errors.slice(0, 2), bad: [...new Set(bad)].slice(0, 4) });
    }
  }
  ws.close();
  const problems = out.filter((o) => (o.errors && o.errors.length) || (o.bad && o.bad.length) || (typeof o.len === 'number' && o.len < 40));
  console.log(JSON.stringify({ ok: problems.length === 0, screens: out.length, problems: problems.slice(0, 25) }, null, 1));
  process.exit(problems.length ? 1 : 0);
})().catch((e) => { console.log(JSON.stringify({ ok: false, reason: 'crash', error: String(e && e.message).slice(0, 200) })); process.exit(2); });
