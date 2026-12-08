// v2.34: مفيش مفتاح ثابت في الكود. من غير FH_SHARED_KEY: «CHANGE_ME» والفاضي مرفوضين في كل المسارات اللي بتقبل مفتاح الجهاز،
// ومفتاح ordering-read عشوائي (مش demo-ordering-read-key). ومع مفتاح مخصوص في البيئة المسار الصح لسه شغال.
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0; const ok = (n, c, x = '') => { c ? pass++ : (fail++, console.log('FAIL', n, x)); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function withServer(port, extra, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nfk-')), dbp = path.join(dir, 'c.db');
  const env = { ...process.env, PORT: String(port), DB_PATH: dbp, ...extra }; if (!extra.FH_SHARED_KEY) delete env.FH_SHARED_KEY;
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: root, env, stdio: 'ignore' });
  try { for (let i = 0; i < 80; i++) { try { await fetch(`http://127.0.0.1:${port}/api/health`); break; } catch { await sleep(250); } } await fn(`http://127.0.0.1:${port}/api`, dbp); }
  finally { srv.kill(); await sleep(400); fs.rmSync(dir, { recursive: true, force: true }); }
}
const get = (u, k) => fetch(u, { headers: k === undefined ? {} : { 'x-fh-key': k } }).then(r => r.status);
const post = (u, k, b) => fetch(u, { method: 'POST', headers: { 'content-type': 'application/json', ...(k === undefined ? {} : { 'x-fh-key': k }) }, body: JSON.stringify(b || {}) }).then(r => r.status);
await withServer(4967, {}, async (B, dbp) => {
  for (const k of ['CHANGE_ME', '', 'demo-ordering-read-key']) {
    ok('events مرفوض بالمفتاح «' + k + '»', (await get(B + '/events?since=0', k)) === 401);
    ok('shifts مش مفتوح بالمفتاح «' + k + '»', (await get(B + '/shifts?since=0', k)) !== 200);
    ok('customers/upsert مرفوض «' + k + '»', (await post(B + '/customers/upsert', k, { phone: '01000000000' })) === 401);
    ok('temp-access مرفوض «' + k + '»', (await post(B + '/events/temp-access', k, { event_id: 'x', action: 'grant' })) === 401);
  }
  const db = new DatabaseSync(dbp, { readOnly: true });
  const row = db.prepare("SELECT key FROM api_keys WHERE app='ordering-read' AND active=1").get(); db.close();
  ok('مفتاح ordering-read اتولّد', !!row);
  ok('مفتاح ordering-read مش القيمة الثابتة', row && row.key !== 'demo-ordering-read-key' && /^[a-f0-9]{64}$/.test(row.key), row && row.key.length);
});
await withServer(4968, { FH_SHARED_KEY: 'nfk-custom-key-7731' }, async (B) => {
  ok('المفتاح المخصوص بيدخل events', (await get(B + '/events?since=0', 'nfk-custom-key-7731')) === 200);
  ok('CHANGE_ME لسه مرفوض مع مفتاح مخصوص', (await get(B + '/events?since=0', 'CHANGE_ME')) === 401);
});
console.log(pass + ' ناجح من ' + (pass + fail)); process.exit(fail ? 1 : 0);
