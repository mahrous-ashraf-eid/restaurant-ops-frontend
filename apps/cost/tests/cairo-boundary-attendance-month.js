// v0.1.24: اختبار حدود مخصوص للحضور وmonthFigures (مش «متغطي باختبارات قديمة»).
// الحضور: وردية 00:30–01:30 بتوقيت القاهرة يوم 3 ديسمبر = 22:30–23:30 UTC يوم 2 ديسمبر، لازم تتحسب على 3 ديسمبر.
// monthFigures: مبيعة 00:30 القاهرة يوم 1 ديسمبر (22:30Z يوم 30 نوفمبر) لازم تتحسب في ديسمبر،
// ومبيعة 00:30 القاهرة يوم 1 يناير (22:30Z يوم 31 ديسمبر) مش لازم تتحسب في ديسمبر.
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const PORT = 4967, B = 'http://127.0.0.1:' + PORT;
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? (pass++, console.log('PASS', n)) : (fail++, console.log('FAIL', n, x)); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const numSum = o => { let t = 0; const walk = v => { if (typeof v === 'number' && isFinite(v)) t += v; else if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') Object.values(v).forEach(walk); }; walk(o); return Math.round(t * 100) / 100; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cbam-'));
  const srv = spawn(process.execPath, ['--no-warnings', 'server.js'], { cwd: path.join(__dirname, '..', 'backend'), stdio: 'ignore', env: { ...process.env, PORT: String(PORT), COST_DB: path.join(dir, 'c.db'), COST_PASSWORD: 'demo1234', STAFF_PASSWORD: 'staff1234' } });
  try {
    for (let i = 0; i < 80; i++) { try { await fetch(B + '/api/health'); break; } catch { await sleep(250); } }
    const lg = await fetch(B + '/api/login', { method: 'POST', body: JSON.stringify({ password: 'demo1234' }) });
    const ck = 'fh_sess_cost=' + lg.headers.get('set-cookie').match(/fh_sess_cost=([a-f0-9]+)/)[1];
    const X = () => ({ 'x-requested-with': 'cost-app', 'x-idempotency-key': crypto.randomUUID() });
    const keyOf = async src => (await (await fetch(B + '/api/keys/rotate', { method: 'POST', headers: { cookie: ck, ...X() }, body: JSON.stringify({ source: src }) })).json()).key;
    const hrKey = await keyOf('hr'), cashKey = await keyOf('cashier');
    const postJ = async (p, key, body) => { const r = await fetch(B + '/api/events/' + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-fh-key': key, ...X() }, body: JSON.stringify(body) }); let j = {}; try { j = await r.json(); } catch {} return { s: r.status, j }; };
    const post = async (p, key, body) => (await postJ(p, key, body)).s;
    const G = async u => (await fetch(B + u, { headers: { cookie: ck } })).json();
    const brs = await G('/api/branches');
    const b1 = (Array.isArray(brs) ? brs : brs.branches || []).find(b => b.slug === 'b1' || b.name === 'فرع ١' || b.branch === 'b1');
    ok('فرع ١ موجود', !!b1, JSON.stringify(brs).slice(0, 400));
    const slug = (b1 && (b1.slug || b1.key || b1.code)) || 'b1';

    // A) الحضور على حدود اليوم
    const attR = await postJ('attendance', hrKey, { branch: String(b1.id), events: [
      { event_id: 'cbam-in-1', branch: String(b1.id), employee_code: 'DEM-0001', type: 'in', ts: '2026-12-02T22:30:00.000Z' },
      { event_id: 'cbam-out-1', branch: String(b1.id), employee_code: 'DEM-0001', type: 'out', ts: '2026-12-02T23:30:00.000Z' }] });
    ok('بصمات الحضور اتقبلت', attR.s === 200, JSON.stringify(attR.j).slice(0, 240));
    const m3 = await G('/api/trace?metric=attendance&from=2026-12-03&to=2026-12-03');
    const m2 = await G('/api/trace?metric=attendance&from=2026-12-02&to=2026-12-02');
    ok('بصمتين 00:30 القاهرة بيتحسبوا على 3 ديسمبر', (m3.total ?? m3.count) === 2, JSON.stringify(m3).slice(0, 220));
    ok('ومش بيتحسبوا على 2 ديسمبر', (m2.total ?? m2.count) === 0, JSON.stringify(m2).slice(0, 220));

    // B) monthFigures على حدود الشهر: 00:30 القاهرة يوم 1 نوفمبر (22:30Z 31 أكتوبر) لازم تتحسب في نوفمبر،
    // ومبيعة 00:30 القاهرة يوم 1 ديسمبر (22:30Z 30 نوفمبر) مش تتحسب في نوفمبر لكن تتحسب في ديسمبر.
    const mon = async ym => numSum(await G('/api/month-close?branch=' + b1.id + '&ym=' + ym));
    const sale = (id, ts, total) => post('sale', cashKey, { event_id: id, source: 'cashier', branch: slug, order_id: 'o' + Math.random(), ts, items: [{ sku: '3', name: 'x', qty: 2, unit_price: total / 2 }], discount: 0, total, payment: 'cash', status: 'paid', order_type: 'dine_in' });
    const n0 = await mon('2026-11');
    const s1 = await sale('cbam-sale-1', '2026-10-31T22:30:00.000Z', 500);
    ok('مبيعة 00:30 القاهرة 1 نوفمبر اتقبلت', s1 === 200, s1);
    const n1 = await mon('2026-11');
    ok('مبيعة 1 نوفمبر داخلة في شهر 11', n1 !== n0, [n0, n1]);
    const d0 = await mon('2026-12');
    const s2 = await sale('cbam-sale-2', '2026-11-30T22:30:00.000Z', 700);
    ok('مبيعة 00:30 القاهرة 1 ديسمبر اتقبلت', s2 === 200, s2);
    const n2 = await mon('2026-11');
    ok('مبيعة 1 ديسمبر مش داخلة في شهر 11', n2 === n1, [n1, n2]);
    const d1 = await mon('2026-12');
    ok('نفس المبيعة داخلة في شهر 12', d1 !== d0, [d0, d1]);
  } finally { srv.kill(); await sleep(400); fs.rmSync(dir, { recursive: true, force: true }); }
  console.log(pass + ' ناجح من ' + (pass + fail));
  process.exit(fail ? 1 : 0);
})();
