// v3.7: حدود اليوم بتوقيت القاهرة. الساعة متثبتة على 2026-12-02 22:01 UTC = 2026-12-03 00:01 القاهرة،
// فـ«النهارده» لازم تكون 2026-12-03. على v3.6 (UTC) الاختبار بيفشل لأن النتيجة كانت 2026-12-02.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { createRequire } from 'node:module';

const root = process.env.LEDGER_DIR || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0; const ok = (n, c, x = '') => { c ? pass++ : (fail++, console.log('FAIL', n, x)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adb-'));
const DB = path.join(dir, 'a.db'), PORT = 4941, KEY = 'demo-day-key-0123456789abcdef', PW = 'acc-test-pass-1';
const srv = spawn(process.execPath, ['--no-warnings', '--require', path.join(root, 'tests', 'fake-clock.cjs'), 'server.js'], {
  cwd: root, env: { ...process.env, PORT: String(PORT), ACC_DB: DB, ACC_FEED_KEY: KEY, FH_SESSION_KEY: KEY, ACC_OWNER_PASSWORD: PW, FAKE_NOW: '2026-12-02T22:01:00Z' }, stdio: 'ignore',
});
const B = `http://127.0.0.1:${PORT}`;
const J = async (u, o = {}) => { const r = await fetch(u, { ...o, headers: { 'content-type': 'application/json', ...(o.headers || {}) }, body: o.body ? JSON.stringify(o.body) : undefined }); let j = {}; try { j = await r.json(); } catch {} return { s: r.status, j, cookie: (r.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ') }; };
const dayOf = (eventId) => { const d = new DatabaseSync(DB, { readOnly: true }); try { const r = d.prepare('SELECT day FROM journals WHERE event_id=?').get(eventId); return r && r.day; } finally { d.close(); } };
try {
  for (let i = 0; i < 80; i++) { try { await fetch(B + '/api/health'); break; } catch { await sleep(250); } }
  // v3.9: /api/login is behind the shared SSO gate now (200 only during first-time setup), so this test enters
  // through /api/sso with a signed cookie, the same door the hub uses. The password login stays as a fallback.
  const lg0 = await J(B + '/api/login', { method: 'POST', headers: { 'x-requested-with': 'ledger' }, body: { password: PW } });
  const sso = createRequire(import.meta.url)(path.join(root, '..', '..', 'shared', 'sso.cjs'));
  const c0 = 'fh_sso=' + sso.sign({ u: 'owner', r: 'owner', n: 'owner', apps: ['accounts'], br: [], tv: 0, exp: Date.now() + 3600e3, iat: Date.now() }, KEY);
  const lg = await J(B + '/api/sso', { method: 'POST', headers: { 'x-requested-with': 'ledger', cookie: c0 }, body: {} });
  ok('دخول المالك', lg.s === 200 || lg0.s === 200, lg.s + '/' + lg0.s);
  const H = { cookie: [c0, lg.cookie, lg0.cookie].filter(Boolean).join('; '), 'x-requested-with': 'ledger' };
  // 1) «النهارده» في لوحة اليوم
  const dash = await J(B + '/api/dashboard', { headers: H });
  ok('لوحة اليوم: اليوم 2026-12-03 (القاهرة) مش 2026-12-02 (UTC)', dash.s === 200 && dash.j.day === '2026-12-03', dash.j.day);
  ok('لوحة اليوم: الشهر بيبدأ 2026-12-01', dash.s === 200 && dash.j.month && dash.j.month.from === '2026-12-01', dash.j.month && dash.j.month.from);
  // 2) فاتورة عميل من غير تاريخ: القيد بيتسجل على تاريخ القاهرة
  await J(B + '/api/customers', { method: 'POST', headers: H, body: { name: 'عميل حدود اليوم', phone: '01000000000' } });
  const inv = await J(B + '/api/customer-invoice', { method: 'POST', headers: H, body: { event_id: 'db-inv-1', customer: 'عميل حدود اليوم', amount: 500, branch: 'b1' } });
  ok('فاتورة العميل اتسجلت', inv.s === 200 && inv.j.ok, JSON.stringify(inv.j));
  ok('تاريخ الفاتورة 2026-12-03 (القاهرة) مش 2026-12-02 (UTC)', dayOf('db-inv-1') === '2026-12-03', dayOf('db-inv-1'));
  // 3) التغذية بين التطبيقات شغالة بالمفتاح على نفس القاعدة (مش حد اليوم، بس نتأكد إن اليوم مش اتأثر)
  const feed = await J(B + '/api/feed/summary', { headers: { 'x-fh-key': KEY } });
  ok('تغذية الملخص شغالة بالمفتاح', feed.s === 200 && !JSON.stringify(feed.j).includes('"2026-12-02"'), JSON.stringify(feed.j).slice(0, 160));
} finally { srv.kill(); await sleep(400); fs.rmSync(dir, { recursive: true, force: true }); }
console.log(pass + ' ناجح من ' + (pass + fail));
process.exit(fail ? 1 : 0);
