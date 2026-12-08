// «اليوم» وتاريخ حركة الخزينة بتوقيت القاهرة مش UTC. ساعة مجمّدة 2026-12-02T22:30Z = 00:30 يوم 3 ديسمبر بالقاهرة.
// حركة حسابات (من تطبيق حسابات وهمي) وقتها 22:15Z (= 00:15 يوم 3 بالقاهرة): لازم تظهر في دفتر اليومية بتاريخ 2026-12-03 (القديم: 2026-12-02).
// بورت 4938 للمالك و4939 لتطبيق الحسابات الوهمي. قاعدة مؤقتة.
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import http from 'node:http'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'own-day-'));
const OWNER_DB = path.join(dir, 'o.db'), PORT = 4938, B = 'http://127.0.0.1:' + PORT, KEY = 'k-' + Date.now();
const TS = Date.parse('2026-12-02T22:15:00Z');
const mock = http.createServer((q, r) => { r.setHeader('content-type', 'application/json'); r.end(JSON.stringify({ rows: [{ id: 1, ts: TS, kind: 'in', account: 'cash', to_account: null, amount: 100, category: 'sales', category_ar: 'مبيعات', branch: 'b1', note: 't' }] })); }).listen(4939);
let pass = 0, fail = 0; const ok = (n, c, x = '') => { c ? pass++ : (fail++, console.log('FAIL', n, x)); };
const env = { ...process.env, OWNER_DB, TZ: 'Africa/Cairo', OWNER_PASSWORD: 'Owner-pass-12345' };
await new Promise(r => spawn(process.execPath, ['seed.js'], { cwd: ROOT, env, stdio: 'ignore' }).on('exit', r));
{ const d = new DatabaseSync(OWNER_DB); d.prepare("INSERT INTO orders(branch_id,code,name,phone,total,status,created) VALUES(1,'DB-1','عميل حدود','01000000099',9999999,'delivered',?)").run(TS); d.close(); }
const srv = spawn(process.execPath, ['--no-warnings', '-r', './tests/fake-clock.cjs', 'server.js'], { cwd: ROOT, stdio: 'ignore',
  env: { ...env, PORT: String(PORT), FAKE_NOW: '2026-12-02T22:30:00Z', ACC_FEED_URL: 'http://127.0.0.1:4939', ACC_FEED_KEY: KEY } });
try {
  for (let i = 0; i < 90; i++) { try { if ((await fetch(B + '/login.html')).ok) break; } catch {} await new Promise(r => setTimeout(r, 400)); }
  const lg = await fetch(B + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'owner', password: 'Owner-pass-12345' }) });
  const ck = (lg.headers.get('set-cookie') || '').split(';')[0]; ok('login', lg.status === 200, lg.status);
  const r = await fetch(B + '/api/finance', { headers: { cookie: ck } }); const j = await r.json().catch(() => ({}));
  const jr = j.gl && j.gl.journal ? j.gl.journal : [];
  ok('finance answers with a live ledger', r.status === 200 && j.gl && j.gl.live === true, [r.status, j.gl && j.gl.live]);
  ok('journal date is the Cairo day 2026-12-03', jr.length === 1 && jr[0].date === '2026-12-03', jr.map(x => x.date));
  const an = await (await fetch(B + '/api/analytics', { headers: { cookie: ck } })).json().catch(() => ({}));
  ok('analytics returns today = Cairo day 2026-12-03 (the card «توقع آخر الشهر» uses it)', an.today === '2026-12-03', an.today);
  ok('default range ends on the Cairo day', an.range && an.range.to === '2026-12-03', an.range);
  const cu = await (await fetch(B + '/api/customers', { headers: { cookie: ck } })).json().catch(() => ({}));
  const hit = JSON.stringify(cu).includes('01000000099') ? (cu.top || []).find(x => x.phone === '01000000099') : null;
  ok('top customer last order date is the Cairo day 2026-12-03', !!hit && hit.last === '2026-12-03', hit || Object.keys(cu));
} finally { srv.kill(); mock.close(); await new Promise(r => setTimeout(r, 500)); fs.rmSync(dir, { recursive: true, force: true }); }
console.log(pass + ' ناجح من ' + (pass + fail)); process.exit(fail ? 1 : 0);
