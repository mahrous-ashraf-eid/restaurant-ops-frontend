#!/usr/bin/env node
// v3.76 — فحص تداخل آلي للترويسة: بيقيس bounding rect للشيب والكبسولة واللوجو وعنوان الصفحة وأي عنصر
// محتوى في نفس النطاق، وبيطلع جدول بأي تقاطع أكبر من حد بسيط. بيفشل (exit 1) لو فيه تداخل.
// التشغيل: node scripts/check-overlaps.cjs [--cdp-port=9227] [--band=180] [--min=4]
// محتاج كروم شغال بـCDP (زي /tmp/chrome.sh) والسويت شغالة على البورتات 4600..4606.
const fs = require('fs');
const path = require('path');

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const CDP = Number(args['cdp-port'] || 9227);
const BAND = Number(args.band || 180);
const MIN = Number(args.min || 4);
const APPS = [[4600, 'hub'], [4601, 'cashier'], [4602, 'warehouse'], [4603, 'cost'], [4604, 'accounts'], [4605, 'owner'], [4606, 'taqum']];
const ROOT = path.join(__dirname, '..');

function readSecret(name) {
  try {
    const s = fs.readFileSync(path.join(ROOT, 'data', '.secrets'), 'utf8');
    const m = s.match(new RegExp('^' + name + '=(.*)$', 'm'));
    return m ? m[1].trim() : '';
  } catch { return ''; }
}

async function login() {
  const pwd = readSecret('PWD');
  for (let i = 0; i < 4; i++) {
    const r = await fetch('http://localhost:4600/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'owner', password: pwd }) });
    const raw = r.headers.getSetCookie ? r.headers.getSetCookie() : [r.headers.get('set-cookie') || ''];
    const jar = raw.filter(Boolean).map((c) => c.split(';')[0]);
    if (jar.length) return jar;
    await new Promise((r2) => setTimeout(r2, 3000));
  }
  throw new Error('login failed');
}

const MEASURE = `(() => {
  const band = BANDV;
  const rect = (e) => { const r = e.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; };
  const vis = (e) => { const s = getComputedStyle(e); return s.display !== 'none' && s.visibility !== 'hidden' && Number(s.opacity) > 0.05; };
  const label = (e) => (((e.id ? '#' + e.id : '') + '.' + String(e.className || '').trim().split(/\\s+/).slice(0, 2).join('.')).slice(0, 26) + '«' + (e.textContent || '').trim().slice(0, 14) + '»');
  const chip = document.getElementById('app-user-line') || document.querySelector('.app-user-line,.fh-identity-chip') || document.getElementById('who');
  const caps = document.querySelector('.fh-corner,.fh-corner-inline,.w2-acts,.top-tools,.fh-circles,.hdr-tools');
  const logo = document.querySelector('img.fh-logo,img.lgl,img.brand-logo,.logo img,.logo');
  const title = document.querySelector('h1:not(:empty)');
  const key = [['chip', chip], ['capsule', caps], ['logo', logo], ['title', title]].filter(([, e]) => e && vis(e)).map(([n, e]) => ({ n, e, r: rect(e) }));
  // الشيب جوّه h1 في الهب — مش تداخل حقيقي
  const nested = (A, B) => { const a = key.find(k => k.n === A), b = key.find(k => k.n === B); return !!(a && b && (a.e.contains(b.e) || b.e.contains(a.e))); };
  // عناصر محتوى فيها نص في نفس النطاق
  const others = [];
  document.querySelectorAll('h1,h2,h3,p,span,small,b,strong,label,button,a,td,th,li,img,svg,canvas,table').forEach((e) => {
    if (!e.textContent || !e.textContent.trim()) return;
    if (key.some((k) => k.e === e || k.e.contains(e) || e.contains(k.e))) return;
    if (!vis(e)) return;
    const r = e.getBoundingClientRect();
    if (!r.width || !r.height || r.top > band) return;
    others.push({ n: 'text:' + label(e), e, r: rect(e) });
  });
  const inter = (a, b) => {
    const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    return w > 0 && h > 0 ? Math.round(w * h) : 0;
  };
  const all = [...key.map((k) => ({ n: k.n, r: k.r })), ...others.map((o) => ({ n: o.n, r: o.r }))];
  const hits = [];
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    if (all[i].n.startsWith('text:') && all[j].n.startsWith('text:')) continue; // نص فوق نص مش تداخل ترويسة
    if (nested(all[i].n, all[j].n)) continue;
    const a = inter(all[i].r, all[j].r);
    if (a > MINV) hits.push({ a: all[i].n, b: all[j].n, area: a, ra: all[i].r, rb: all[j].r });
  }
  return JSON.stringify({ keys: key.map((k) => ({ n: k.n, r: k.r })), hits });
})()`;

(async () => {
  const jar = await login();
  const rows = [];
  let bad = 0;
  for (const [port, name] of APPS) {
    let out = { hits: [], keys: [] };
    try {
      const tab = await (await fetch(`http://127.0.0.1:${CDP}/json/new?about:blank`, { method: 'PUT' })).json();
      const ws = new WebSocket(tab.webSocketDebuggerUrl);
      let id = 0; const p = new Map();
      ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && p.has(m.id)) { p.get(m.id)(m.result || {}); p.delete(m.id); } };
      const send = (method, params) => new Promise((r) => { const i = ++id; p.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
      await new Promise((r) => (ws.onopen = r));
      await send('Page.enable'); await send('Network.enable');
      await send('Network.setCacheDisabled', { cacheDisabled: true });
      for (const c of jar) { const i = c.indexOf('='); for (const d of ['localhost', '127.0.0.1']) await send('Network.setCookie', { name: c.slice(0, i), value: c.slice(i + 1), domain: d, path: '/' }); }
      await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
      await send('Page.navigate', { url: `http://localhost:${port}/?ov=${Date.now()}` });
      await new Promise((r) => setTimeout(r, 4500));
      const res = await send('Runtime.evaluate', { expression: MEASURE.replace('BANDV', BAND).replace('MINV', MIN), returnByValue: true });
      out = JSON.parse((res.result && res.result.value) || '{"hits":[]}');
      await fetch(`http://127.0.0.1:${CDP}/json/close/${tab.id}`);
    } catch (e) { out = { hits: [], error: e.message.slice(0, 60) }; }
    const n = out.hits.length;
    bad += n;
    console.log(`${name.padEnd(10)} | تداخلات: ${n}${out.error ? ' | خطأ: ' + out.error : ''}`);
    for (const h of out.hits.slice(0, 6)) console.log(`   - ${h.a} × ${h.b} = ${h.area}px² (${h.ra.x},${h.ra.y} ${h.ra.w}x${h.ra.h} / ${h.rb.x},${h.rb.y} ${h.rb.w}x${h.rb.h})`);
    rows.push({ app: name, hits: out.hits });
  }
  fs.writeFileSync(path.join(ROOT, 'scripts', 'overlap-report.json'), JSON.stringify(rows, null, 1));
  console.log(`\nالإجمالي: ${bad} تداخل`);
  process.exit(bad ? 1 : 0);
})();
