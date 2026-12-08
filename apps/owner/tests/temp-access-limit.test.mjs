// v2.19: الحد الاختياري لمدة الإعارة المؤقتة (TEMP_ACCESS_MAX_DAYS على السيرفر، الافتراضي 0 = بلا حد). سيرفر خاص بحد 30 يوم على بورت 4938.
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'own-lim-')); const PORT = 4938, B = 'http://127.0.0.1:' + PORT, KEY = 'k-limit-test-0123456789';
const srv = spawn(process.execPath, ['--no-warnings', 'server.js'], { cwd: ROOT, stdio: 'ignore', env: { ...process.env, PORT: String(PORT), OWNER_DB: path.join(dir, 'o.db'), OWNER_PASSWORD: 'Owner-pass-12345', TEMP_ACCESS_KEY: KEY, TEMP_ACCESS_MAX_DAYS: '30' } });
let C = 0, bad = 0; const ck = (n, c, x) => { C++; if (!c) { bad++; console.log('FAIL', n, JSON.stringify(x)); } };
const day = n => new Date(Date.now() + n * 864e5 + 2 * 3600e3).toISOString().slice(0, 10);
try {
  for (let i = 0; i < 120; i++) { try { const r = await fetch(B + '/login.html'); if (r.ok) break; } catch { } await new Promise(r => setTimeout(r, 500)); }
  const lg = await fetch(B + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'owner', password: 'Owner-pass-12345' }) });
  const cookie = (lg.headers.get('set-cookie') || '').split(';')[0];
  const br = (await (await fetch(B + '/api/users', { headers: { cookie } })).json()).branches;
  const ev = async o => { const r = await fetch(B + '/api/events/temp-access', { method: 'POST', headers: { 'content-type': 'application/json', 'x-fh-key': KEY }, body: JSON.stringify(o) }); let j = {}; try { j = await r.json(); } catch { } return { s: r.status, j }; };
  let r = await ev({ event_id: 'lim-1', action: 'grant', employee_code: 'E-910', branch: br[1], starts_at: day(0), ends_at: day(40) });
  ck('40 days refused 422 temp_too_long, max_days 30', r.s === 422 && r.j.code === 'temp_too_long' && r.j.max_days === 30, r);
  r = await ev({ event_id: 'lim-2', action: 'grant', employee_code: 'E-910', branch: br[1], starts_at: day(0), ends_at: day(20) });
  ck('20 days accepted', r.s === 201, r);
} finally { srv.kill(); await new Promise(r => setTimeout(r, 500)); fs.rmSync(dir, { recursive: true, force: true }); }
console.log((C - bad) + ' passed, ' + bad + ' failed'); process.exit(bad ? 1 : 0);
