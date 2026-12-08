// v2.20: الحد الاختياري لمدة الإعارة المؤقتة (TEMP_ACCESS_MAX_DAYS، متغير بيئة السيرفر، الافتراضي 0 = بلا حد).
// بيشغّل سيرفر خاص بالحد 30 يوم على بورت 4704 وداتا مؤقتة.
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wh-lim-')); const PORT = 4704, B = 'http://127.0.0.1:' + PORT, KEY = 'Temp-key-0123456789';
const srv = spawn(process.execPath, ['--no-warnings', 'server.js'], { cwd: ROOT, stdio: 'ignore', env: { ...process.env, PORT: String(PORT), WH_DB: path.join(dir, 'w.db'), WH_PW_OWNER: 'Owner-pass-12345', TEMP_ACCESS_KEY: KEY, TEMP_ACCESS_MAX_DAYS: '30' } });
let C = 0, bad = 0; const ck = (n, c, x) => { C++; if (!c) { bad++; console.log('FAIL', n, JSON.stringify(x)); } };
const local = off => new Date(Date.now() + 2 * 3600e3 + off).toISOString().slice(0, 19);
const grant = async b => { const r = await fetch(B + '/api/events/temp-access', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'warehouse-app', 'x-fh-key': KEY }, body: JSON.stringify(b) }); let j = {}; try { j = await r.json(); } catch {} return { s: r.status, j }; };
try {
  for (let i = 0; i < 60; i++) { try { await fetch(B + '/'); break; } catch { await new Promise(r => setTimeout(r, 300)); } }
  const lg = await fetch(B + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'warehouse-app' }, body: JSON.stringify({ username: 'owner', password: 'Owner-pass-12345' }) });
  const O = (lg.headers.get('set-cookie') || '').split(';')[0];
  const br = await (await fetch(B + '/api/branches', { headers: { cookie: O } })).json();
  let r = await grant({ event_id: 'lim-1', employee_code: 'EMP-1', wh: br[0].slug, ends_at: local(31 * 86400e3) });
  ck('31 days refused 422 temp_too_long with max_days 30', r.s === 422 && r.j.code === 'temp_too_long' && r.j.max_days === 30, r);
  r = await grant({ event_id: 'lim-2', employee_code: 'EMP-1', wh: br[0].slug, ends_at: local(29 * 86400e3) });
  ck('29 days accepted', r.s === 200, r);
} finally { srv.kill(); await new Promise(r => setTimeout(r, 500)); fs.rmSync(dir, { recursive: true, force: true }); }
console.log((C - bad) + ' passed, ' + bad + ' failed'); process.exit(bad ? 1 : 0);
