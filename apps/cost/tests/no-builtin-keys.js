// مفيش مفتاح ثابت في الكود: من غير OWNER_API_KEY/FH_KEY في البيئة، المفاتيح التجريبية القديمة بترجع 401،
// والتطبيق بيولّد مفتاح مالك عشوائي أول تشغيل ويخزنه في قاعدته (وبيثبت بعد إعادة التشغيل). بيفشل على 0.1.19.
const { spawn } = require('child_process'); const fs = require('fs'), os = require('os'), path = require('path');
const PORT = 4965, B = 'http://127.0.0.1:' + PORT; let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? (pass++, console.log('PASS', n)) : (fail++, console.log('FAIL', n, x)); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nbk-')), DB = path.join(dir, 'c.db');
const env = { ...process.env }; delete env.OWNER_API_KEY; delete env.FH_KEY;
const start = async () => { const p = spawn(process.execPath, ['--no-warnings', 'backend/server.js'], { cwd: path.join(__dirname, '..'), stdio: 'ignore', env: { ...env, PORT, COST_DB: DB, COST_PASSWORD: 'demo1234' } }); for (let i = 0; i < 80; i++) { try { await fetch(B + '/api/health'); break; } catch { await sleep(250); } } return p; };
const stored = async () => { const { DatabaseSync } = require('node:sqlite'); const d = new DatabaseSync(DB, { readOnly: true }); const r = d.prepare("select v from kv where k='owner_api_key'").get(); d.close(); return r && r.v; };
(async () => {
  let srv = await start();
  try {
    const feed = (h) => fetch(B + '/api/owner-feed?from=2026-01-01&to=2026-12-31', { headers: h }).then(r => r.status);
    ok('المفتاح التجريبي القديم للمالك (x-api-key) بيرجع 401', (await feed({ 'x-api-key': 'demo-owner-key' })) === 401);
    ok('المفتاح التجريبي القديم (x-fh-key) بيرجع 401', (await feed({ 'x-fh-key': 'demo-fh-key' })) === 401);
    const ev = await fetch(B + '/api/events/sale', { method: 'POST', headers: { 'content-type': 'application/json', 'x-fh-key': 'demo-fh-key' }, body: '{}' });
    ok('الكاشير بالمفتاح التجريبي القديم 401', ev.status === 401, ev.status);
    const K1 = await stored();
    ok('اتولّد مفتاح عشوائي ٦٤ حرف في القاعدة', /^[0-9a-f]{64}$/.test(K1 || ''));
    ok('المفتاح المتولد شغّال على x-api-key (للمالك)', (await feed({ 'x-api-key': K1 })) === 200);
    srv.kill(); await sleep(500); srv = await start();
    ok('المفتاح ثابت بعد إعادة التشغيل', (await stored()) === K1 && (await feed({ 'x-api-key': K1 })) === 200);
    const lg = await fetch(B + '/api/login', { method: 'POST', body: JSON.stringify({ password: 'demo1234' }) });
    const ck = 'fh_sess_cost=' + lg.headers.get('set-cookie').match(/fh_sess_cost=([a-f0-9]+)/)[1];
    let leak = false; for (const p of ['/api/keys', '/api/integration-status?days=7', '/api/me', '/api/features']) { const t = await (await fetch(B + p, { headers: { cookie: ck } })).text(); if (t.includes(K1)) leak = true; }
    ok('المفتاح ما بيظهرش في أي رد', !leak);
  } finally { srv.kill(); await sleep(300); fs.rmSync(dir, { recursive: true, force: true }); }
  console.log(pass + ' ناجح من ' + (pass + fail)); process.exit(fail ? 1 : 0);
})();
