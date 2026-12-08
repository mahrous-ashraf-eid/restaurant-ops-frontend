// v2.19: «دلوقتي» المحلي (nowLocal) والداتا التجريبية لازم يمشوا بتوقيت القاهرة الصيفي (UTC+3)، مش +2 ثابتة ولا UTC.
// الساعة متجمدة 2026-07-10T21:30Z = 00:30 يوم 11 يوليو بالقاهرة. سيرفر خاص على بورت 4702.
// المتوقع: بداية الإعارة الافتراضية 2026-07-11T00:30:00، وأقرب صلاحية في الداتا التجريبية = 2026-07-12 (النهارده+1).
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { fileURLToPath } from 'node:url'; import { DatabaseSync } from 'node:sqlite';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wh-loc-')); const DB = path.join(dir, 'w.db');
const PORT = 4702, B = 'http://127.0.0.1:' + PORT, KEY = 'Temp-key-0123456789';
const srv = spawn(process.execPath, ['--no-warnings', '-r', './tests/fake-clock.cjs', 'server.js'], { cwd: ROOT, stdio: 'ignore',
  env: { ...process.env, PORT: String(PORT), WH_DB: DB, WH_PW_OWNER: 'Owner-pass-12345', TEMP_ACCESS_KEY: KEY, FAKE_NOW: '2026-07-10T21:30:00Z', TZ: 'UTC' } });
let C = 0, bad = 0; const ck = (n, c, x) => { C++; if (!c) { bad++; console.log('FAIL', n, x === undefined ? '' : JSON.stringify(x)); } };
try {
  for (let i = 0; i < 60; i++) { try { await fetch(B + '/'); break; } catch { await new Promise(r => setTimeout(r, 300)); } }
  const lg = await fetch(B + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'warehouse-app' }, body: JSON.stringify({ username: 'owner', password: 'Owner-pass-12345' }) });
  const O = (lg.headers.get('set-cookie') || '').split(';')[0];
  const br = await (await fetch(B + '/api/branches', { headers: { cookie: O } })).json();
  const r = await fetch(B + '/api/events/temp-access', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'warehouse-app', 'x-fh-key': KEY },
    body: JSON.stringify({ event_id: 'loc-1', employee_code: 'EMP-900', wh: br[0].slug, ends_at: '2026-07-12T00:00:00' }) });
  const j = await r.json();
  ck('default grant start is Cairo summer local time', j.starts_at === '2026-07-11T00:30:00', j);
} finally { srv.kill(); await new Promise(r => setTimeout(r, 700)); }
try { const d = new DatabaseSync(DB, { readOnly: true }); const m = d.prepare("select min(expires_at) e from lots where expires_at is not null").get(); d.close();
  ck('demo seed «النهارده+1» is Cairo day + 1 = 2026-07-12', m.e === '2026-07-12', m); } catch (e) { ck('read seed db', false, String(e)); }
fs.rmSync(dir, { recursive: true, force: true });
console.log((C - bad) + ' passed, ' + bad + ' failed'); process.exit(bad ? 1 : 0);
