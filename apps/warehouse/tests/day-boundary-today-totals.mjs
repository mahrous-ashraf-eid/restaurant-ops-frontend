// v2.27: أرقام «النهارده» في المساعد والتغذية كانت بتقارن نص منتصف ليل القاهرة (today()+'T00:00:00') بـts المخزّن UTC،
// فحركة 00:00–02:00 القاهرة كانت بتقع على اليوم اللي فات. الساعة متثبتة على 2026-12-02T22:30:00Z = 3 ديسمبر 00:30 القاهرة:
// استلام بـ250 لازم يظهر في «استلام النهارده». على v2.26 الاختبار بيفشل (بيرجّع 0).
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wh-today-'));
const PORT = 4707, B = 'http://127.0.0.1:' + PORT;
const srv = spawn(process.execPath, ['--no-warnings', '-r', './tests/fake-clock.cjs', 'server.js'], {
  cwd: ROOT, stdio: 'ignore',
  env: { ...process.env, PORT: String(PORT), WH_DB: path.join(dir, 'w.db'), WH_PW_OWNER: 'Owner-pass-12345', WH_NO_CRED_FILE: '1', FAKE_NOW: '2026-12-02T22:30:00Z', TZ: 'Africa/Cairo' },
});
let C = 0, bad = 0; const ck = (n, c, x) => { C++; if (!c) { bad++; console.log('FAIL', n, x === undefined ? '' : JSON.stringify(x).slice(0, 300)); } };
const call = async (m, p, b, ck2) => { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', 'x-requested-with': 'warehouse-app', ...(ck2 ? { cookie: ck2 } : {}) }, body: b && m !== 'GET' ? JSON.stringify(b) : undefined }); let j = {}; try { j = await r.json(); } catch {} return { s: r.status, j, ck: (r.headers.get('set-cookie') || '').split(';')[0] }; };
try {
  for (let i = 0; i < 60; i++) { try { await fetch(B + '/'); break; } catch { await new Promise(r => setTimeout(r, 300)); } }
  const lg = await call('POST', '/api/login', { username: 'owner', password: 'Owner-pass-12345' }); const O = lg.ck;
  ck('login', lg.s === 200, lg.s);
  const items = (await call('GET', '/api/items', null, O)).j; const it = items.find(i => !i.perishable) || items[0];
  const r = await call('POST', '/api/receive', { item_id: it.id, qty: 10, unit_cost: 25, idem: 'today-bnd-00001' }, O);
  ck('استلام 10 × 25 اتسجل', r.s === 200, [r.s, r.j]);
  const a = await call('POST', '/api/assistant', { q: 'استلام النهارده' }, O);
  const ans = JSON.stringify(a.j);
  ck('المساعد شاف استلام 250 في «النهارده» (القاهرة) مش صفر', a.s === 200 && /250/.test(ans), ans.slice(0, 240));
  ck('المساعد ما رجّعش صفر للاستلام', !/الاستلام\D{0,12}0(\.| |$)/.test(ans), ans.slice(0, 240));
} finally { srv.kill(); await new Promise(r => setTimeout(r, 500)); fs.rmSync(dir, { recursive: true, force: true }); }
console.log((C - bad) + ' passed, ' + bad + ' failed');
process.exit(bad ? 1 : 0);
