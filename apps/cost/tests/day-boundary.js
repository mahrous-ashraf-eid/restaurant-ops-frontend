// «اليوم» لازم يكون يوم القاهرة (مش UTC ولا +2 ثابتة). ساعة مجمّدة، سيرفر وقاعدة مؤقتين، بورت 4963.
// 2026-06-30T21:30Z = 00:30 يوم 1 يوليو بتوقيت القاهرة (صيفي UTC+3): شهر 2026-06 خلص ولازم يتقفل (القديم كان بيرفض 409).
const { spawn } = require('child_process'); const fs = require('fs'), os = require('os'), path = require('path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdb-')), PORT = 4963, B = 'http://127.0.0.1:' + PORT;
const srv = spawn(process.execPath, ['--no-warnings', '-r', path.join(__dirname, 'fake-clock.cjs'), 'server.js'], { cwd: path.join(__dirname, '..', 'backend'), stdio: 'ignore',
  env: { ...process.env, PORT, COST_DB: path.join(dir, 'c.db'), COST_PASSWORD: 'demo1234', FAKE_NOW: '2026-06-30T21:30:00Z', TZ: 'UTC' } });
const sleep = ms => new Promise(r => setTimeout(r, ms)); let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? (pass++, console.log('PASS', n)) : (fail++, console.log('FAIL', n, x)); };
(async () => {
  try {
    for (let i = 0; i < 60; i++) { try { await fetch(B + '/api/health'); break; } catch { await sleep(250); } }
    const r = await fetch(B + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'cost-app' }, body: JSON.stringify({ user: '', username: '', password: 'demo1234' }) });
    const ck = (r.headers.getSetCookie ? r.headers.getSetCookie() : [r.headers.get('set-cookie')]).map(c => c.split(';')[0]).join('; ');
    const call = async (m, p, b) => { const x = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', 'x-requested-with': 'cost-app', 'x-idempotency-key': 'k' + Math.random().toString(36).slice(2) + Date.now(), cookie: ck }, body: b ? JSON.stringify(b) : undefined }); let j = {}; try { j = await x.json(); } catch {} return { s: x.status, j }; };
    ok('owner login', r.status === 200, r.status);
    const t = (await call('GET', '/api/branches')).j[0];
    let x = await call('POST', '/api/month-close', { ym: '2026-06', branch_id: t.id });
    ok('الشهر اللي خلص بتوقيت القاهرة (2026-06) بيتقفل', x.s === 200, [x.s, x.j]);
    x = await call('POST', '/api/month-close', { ym: '2026-07', branch_id: t.id });
    ok('الشهر الجاري بتوقيت القاهرة (2026-07) لسه مينفعش يتقفل', x.s === 409, x.s);
    // الوقت المحلي في الصيفي = UTC+3 مش +2
    process.env.FAKE_NOW = '2026-07-10T12:00:00Z'; require('./fake-clock.cjs');
    const CD = require('../backend/cairo.js');
    ok('nowLocal في الصيفي = 15:00 (UTC+3)', CD.nowLocal() === '2026-07-10 15:00:00', CD.nowLocal());
    ok('today بتقويم القاهرة', CD.today() === '2026-07-10');
  } finally { srv.kill(); await sleep(400); fs.rmSync(dir, { recursive: true, force: true }); }
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})();
