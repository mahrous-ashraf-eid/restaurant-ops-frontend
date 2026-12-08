#!/usr/bin/env node
/* فحص آلي لترتيب مجموعة الترويسة في السبع تطبيقات مقابل shared/header-spec.json.
   يفشل (exit 1) لو أي تطبيق رتّب الأيقونات غير الترتيب المكتوب في المواصفة.
   الاستخدام: node scripts/check-header-order.cjs [--cdp http://127.0.0.1:9227] [--json] */
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..');
const spec = JSON.parse(fs.readFileSync(path.join(ROOT, 'shared/header-spec.json'), 'utf8'));
/* قدرات التطبيقات: مصدر واحد بيحدد هل التطبيق عنده مساعد ولا لأ (shared/app-capabilities.json) */
const caps = JSON.parse(fs.readFileSync(path.join(ROOT, 'shared/app-capabilities.json'), 'utf8'));
const APPS = [
  ['hub', 4600], ['cashier', 4601], ['warehouse', 4602], ['cost', 4603],
  ['accounts', 4604], ['owner', 4605], ['taqum', 4606],
];
const CDP = (process.argv.includes('--cdp') ? process.argv[process.argv.indexOf('--cdp') + 1] : 'http://127.0.0.1:9227').replace(/\/$/, '');
const secrets = fs.readFileSync(path.join(ROOT, 'data/.secrets'), 'utf8');
const PWD = (secrets.match(/^PWD=(.*)$/m) || [])[1].trim();

async function login() {
  for (let i = 0; i < 3; i++) {
    const r = await fetch('http://127.0.0.1:4600/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'owner', password: PWD }) });
    // الجلسات بقت منفصلة لكل تطبيق: الهب بيرجّع كوكي لكل تطبيق (fh_sess_<app>)،
    // فبناخد كل الكوكيز زي ما هي بدل ما ندور على fh_sso الواحد القديم.
    const all = (r.headers.getSetCookie ? r.headers.getSetCookie() : [r.headers.get('set-cookie') || '']).filter(Boolean).map((c) => c.split(';')[0]);
    if (all.length) return all;
    await new Promise((x) => setTimeout(x, 3000));
  }
  throw new Error('hub login failed');
}

const PROBE = `(() => {
  const spec = ${JSON.stringify({ order: spec.order, selectors: spec.selectors, containers: spec.containers })};
  const keyOf = (el) => { for (const k of spec.order) for (const sel of spec.selectors[k]) if (el.matches && el.matches(sel)) return k; return null; };
  const box = spec.containers.map((c) => document.querySelector(c)).find((b) => b && [...b.children].some(keyOf));
  if (!box) return JSON.stringify({ ok: false, reason: 'no corner container found' });
  const items = [...box.children].filter(keyOf).map((el) => ({ k: keyOf(el), x: el.getBoundingClientRect().left, w: el.getBoundingClientRect().width })).filter((i) => i.w > 2);
  const seen = items.sort((a, b) => b.x - a.x).map((i) => i.k); // من اليمين للشمال
  const sc = document.querySelector('script[data-fh-app]');
  const decl = sc ? { app: sc.dataset.fhApp, assist: sc.dataset.fhAssistant === '0' ? false : true } : null;
  return JSON.stringify({ ok: true, container: box.className, order: seen, decl });
})()`;

async function measure(port, sso, name) {
  const t = await (await fetch(CDP + '/json/new?about:blank', { method: 'PUT' })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  let id = 0; const pend = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result || {}); pend.delete(m.id); } };
  const send = (method, params) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  await new Promise((r) => (ws.onopen = r));
  await send('Page.enable'); await send('Runtime.enable');
  await send('Network.enable');
  await send('Network.clearBrowserCookies');
  for (const c of (Array.isArray(sso) ? sso : ['fh_sso=' + sso])) { const i = c.indexOf('='); await send('Network.setCookie', { name: c.slice(0, i), value: c.slice(i + 1), domain: 'localhost', path: '/' }); }
  for (const [n, v] of [['fh_lang', 'ar'], ['fh_mode', 'light']]) await send('Network.setCookie', { name: n, value: v, domain: 'localhost', path: '/' });
  await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'http://localhost:' + port + '/?chk=' + Date.now() });
  await new Promise((r) => setTimeout(r, 9000));
  const res = await send('Runtime.evaluate', { expression: PROBE, returnByValue: true });
  let out = JSON.parse((res.result && res.result.value) || '{"ok":false,"reason":"no result"}');
  // الكاشير ليه جلسته الخاصة (الكوكي بتعدّي البوابة، والتطبيق محتاج توكن في sessionStorage) — بندخل من جوه الصفحة ونعيد القياس
  if (!out.ok && name === 'cashier') {
    const login = await send('Runtime.evaluate', {
      expression: "(async () => { try { const r = await fetch('/api/auth/sso', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }); if (!r.ok) return 'sso ' + r.status; const u = await r.json(); if (!u || !u.token) return 'no token'; sessionStorage.setItem('fh-user', JSON.stringify(u)); return 'ok'; } catch (e) { return 'err ' + e.message; } })()",
      awaitPromise: true, returnByValue: true,
    });
    const why = (login.result && login.result.value) || 'no result';
    if (why === 'ok') {
      await send('Page.navigate', { url: 'http://localhost:' + port + '/?chk=' + Date.now() });
      await new Promise((r) => setTimeout(r, 9000));
      const res2 = await send('Runtime.evaluate', { expression: PROBE, returnByValue: true });
      out = JSON.parse((res2.result && res2.result.value) || '{"ok":false,"reason":"no result after sso"}');
    } else out.reason = (out.reason || '') + ' / sso: ' + why;
  }
  await fetch(CDP + '/json/close/' + t.id).catch(() => {});
  return out;
}

(async () => {
  const sso = await login();
  const rows = []; let fail = 0;
  for (const [name, port] of APPS) {
    let r;
    try { r = await measure(port, sso, name); } catch (e) { r = { ok: false, reason: String(e.message || e) }; }
    // مفيش استثناءات مكتوبة في الفحص: المتوقع بيتحسب من القدرة المعلنة لكل تطبيق.
    // capability=false معناها العنصر مش بيترسم، فلازم يبقى غايب فعلًا؛ ولو التطبيق معلن إنه بيدعم العنصر فلازم يظهر.
    const cap = caps.apps && caps.apps[name];
    const noAssist = !!(cap && cap.assistant === false);
    const expect = noAssist ? spec.order.filter((k) => k !== 'assistant') : spec.order;
    const missing = r.ok ? expect.filter((k) => !r.order.includes(k)) : [];
    const capWrong = r.ok && (
      !cap ? 'مفيش قدرة معلنة للتطبيق في shared/app-capabilities.json'
      : (noAssist && r.order.includes('assistant') ? 'التطبيق معلن إن مفيش مساعد والزرار ظاهر'
      : (!noAssist && !r.order.includes('assistant') ? 'التطبيق معلن إن عنده مساعد والزرار مش ظاهر'
      : (!r.decl ? 'التطبيق مش معرّف نفسه على وسم السكربت (data-fh-app)'
      : (r.decl.app !== name ? 'التطبيق معرّف نفسه باسم ' + r.decl.app + ' وهو متقاس على ' + name
      : (r.decl.assist !== !noAssist ? 'إعلان الوسم (data-fh-assistant) مخالف لملف القدرات' : null))))));
    const good = r.ok && missing.length === 0 && !capWrong && r.order.join('>') === expect.join('>');
    if (!good) fail++;
    rows.push({ app: name, port, ok: good, rendered: r.order || null, expected: expect, missing, reason: missing.length ? 'ناقص: ' + missing.join(', ') : (capWrong || r.reason || null), container: r.container || null });
  }
  const out = { spec_order_right_to_left: spec.order, checked: rows.length, failed: fail, rows };
  if (process.argv.includes('--json')) console.log(JSON.stringify(out, null, 2));
  else {
    console.log('ترتيب المواصفة (من اليمين): ' + spec.order.join(' ← '));
    for (const r of rows) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.app.padEnd(10)} ${r.rendered ? r.rendered.join(' ← ') : '— '}${r.ok ? '' : '   (' + (r.reason || '') + ' — المتوقع: ' + (r.expected || []).join(' ← ') + ')'}`);
    console.log(fail ? `\n${fail} تطبيق مخالف للمواصفة` : '\nكل التطبيقات مطابقة للمواصفة');
  }
  process.exit(fail ? 1 : 0);
})();
