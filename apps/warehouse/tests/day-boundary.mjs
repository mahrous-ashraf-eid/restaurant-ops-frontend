// Warehouse "today" must be the Cairo calendar day, not the UTC day.
// Clock frozen at 2026-12-02T22:30:00Z = 00:30 on 3 Dec in Cairo (UTC+2). Own server on port 4701, throwaway DB.
// Expected: default day-close day = 2026-12-03; receiving a lot that expired on 2026-12-02 is refused (409);
// a lot expiring 2026-12-03 is accepted. Before the fix «اليوم» was 2026-12-02 for the first 2 hours of every Cairo day.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wh-day-'));
const PORT = 4701, B = 'http://127.0.0.1:' + PORT;
const srv = spawn(process.execPath, ['--no-warnings', '-r', './tests/fake-clock.cjs', 'server.js'], { cwd: ROOT, stdio: 'ignore',
  env: { ...process.env, PORT: String(PORT), WH_DB: path.join(dir, 'w.db'), WH_PW_OWNER: 'Owner-pass-12345', FAKE_NOW: '2026-12-02T22:30:00Z', TZ: 'Africa/Cairo' } });
let C = 0, bad = 0; const ck = (n, c, x) => { C++; if (!c) { bad++; console.log('FAIL', n, x === undefined ? '' : JSON.stringify(x)); } };
const call = async (m, p, b, ck2) => { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', 'x-requested-with': 'warehouse-app', ...(ck2 ? { cookie: ck2 } : {}) }, body: b && m !== 'GET' ? JSON.stringify(b) : undefined }); let j = {}; try { j = await r.json(); } catch {} return { s: r.status, j, ck: (r.headers.get('set-cookie') || '').split(';')[0] }; };
try {
  for (let i = 0; i < 60; i++) { try { await fetch(B + '/'); break; } catch { await new Promise(r => setTimeout(r, 300)); } }
  const lg = await call('POST', '/api/login', { username: 'owner', password: 'Owner-pass-12345' }); const O = lg.ck;
  ck('login', lg.s === 200, lg.s);
  const br = (await call('GET', '/api/branches', null, O)).j; const dc = await call('GET', '/api/day-close?wh=' + br[0].slug, null, O);
  ck('default day-close day is the Cairo day 2026-12-03', JSON.stringify(dc.j).includes('2026-12-03') && !JSON.stringify(dc.j).includes('2026-12-02'), dc.j.day || dc.j || dc.s);
  const items = (await call('GET', '/api/items', null, O)).j; const it = items.find(i => !i.perishable) || items[0];
  let r = await call('POST', '/api/receive', { item_id: it.id, qty: 1, unit_cost: 10, expires_at: '2026-12-02', idem: 'day-bnd-00001' }, O);
  ck('lot that expired yesterday (Cairo) is refused 409', r.s === 409, r.s);
  r = await call('POST', '/api/receive', { item_id: it.id, qty: 1, unit_cost: 10, expires_at: '2026-12-03', idem: 'day-bnd-00002' }, O);
  ck('lot expiring today (Cairo) is accepted', r.s === 200, [r.s, r.j]);
} finally { srv.kill(); await new Promise(r => setTimeout(r, 500)); fs.rmSync(dir, { recursive: true, force: true }); }
console.log((C - bad) + ' passed, ' + bad + ' failed'); process.exit(bad ? 1 : 0);
