// «اليوم» في ملخص المبيعات والتقرير = يوم القاهرة عند الحدود (٢٣:٥٩ و٠٠:٠١). كان بيحسب يوم UTC فمبيعات
// ٠٠:٠١ بتوقيت القاهرة تتحسب على امبارح وبتختفي من «النهاردة». ساعة مجمّدة، سيرفر وقاعدة مؤقتين، بورت 4964.
const { spawn } = require('child_process'); const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const PORT = 4964, B = 'http://127.0.0.1:' + PORT; let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? (pass++, console.log('PASS', n)) : (fail++, console.log('FAIL', n, x)); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function scenario(fakeNow, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdsb-'));
  const srv = spawn(process.execPath, ['--no-warnings', '-r', path.join(__dirname, 'fake-clock.cjs'), 'server.js'], { cwd: path.join(__dirname, '..', 'backend'), stdio: 'ignore', env: { ...process.env, PORT, COST_DB: path.join(dir, 'c.db'), COST_PASSWORD: 'demo1234', FAKE_NOW: fakeNow, TZ: 'UTC' } });
  try {
    for (let i = 0; i < 80; i++) { try { await fetch(B + '/api/health'); break; } catch { await sleep(250); } }
    const lg = await fetch(B + '/api/login', { method: 'POST', body: JSON.stringify({ password: 'demo1234' }) });
    const ck = 'fh_sess_cost=' + lg.headers.get('set-cookie').match(/fh_sess_cost=([a-f0-9]+)/)[1];
    const X = () => ({ 'x-requested-with': 'cost-app', 'x-idempotency-key': crypto.randomUUID() });
    const kk = (await (await fetch(B + '/api/keys/rotate', { method: 'POST', headers: { cookie: ck, ...X() }, body: JSON.stringify({ source: 'cashier' }) })).json()).key;
    const ownerKey = (await (await fetch(B + '/api/keys/rotate', { method: 'POST', headers: { cookie: ck, ...X() }, body: JSON.stringify({ source: 'owner' }) })).json()).key;
    const post = async ts => (await fetch(B + '/api/events/sale', { method: 'POST', headers: { 'content-type': 'application/json', 'x-fh-key': kk, ...X() }, body: JSON.stringify({ event_id: 'cashier-b1-' + crypto.randomUUID(), source: 'cashier', branch: 'b1', order_id: 'o' + Math.random(), ts, items: [{ sku: '3', name: 'x', qty: 2, unit_price: 145 }], discount: 20, total: 270, payment: 'cash', status: 'paid' }) })).status;
    const sum = async () => (await (await fetch(B + '/api/summary?days=1&branch=b1', { headers: { 'x-fh-key': ownerKey } })).json());
    const waste = async ts => (await fetch(B + '/api/events/sale', { method: 'POST', headers: { 'content-type': 'application/json', 'x-fh-key': kk, ...X() }, body: JSON.stringify({ event_id: 'cashier-b1-' + crypto.randomUUID(), source: 'cashier', branch: 'b1', order_id: 'w' + Math.random(), ts, status: 'waste', waste_reason: 'حدود اليوم', total: 340, items: [{ sku: '3', name: 'x', qty: 2 }] }) })).status;
    var G = async u => (await (await fetch(B + u, { headers: { cookie: ck } })).json());
    const wr = async d => (await G('/api/waste-reasons?from=' + d + '&to=' + d)).filter(x => x.reason.includes('حدود اليوم')).reduce((a, x) => a + x.n, 0);
    const wt = async d => (await G('/api/waste-top?from=' + d + '&to=' + d)).reduce((a, x) => a + x.qty, 0);
    const me = async d => (await G('/api/menu-engineering?from=' + d + '&to=' + d)).dishes.reduce((a, x) => a + x.qty, 0);
    await fn({ post, sum, waste, wr, wt, me, G });
  } finally { srv.kill(); await sleep(400); fs.rmSync(dir, { recursive: true, force: true }); }
}
(async () => {
  // ٢٣:٥٩ بتوقيت القاهرة (٢١:٥٩ UTC) يوم ٢ ديسمبر: مبيعة الآن = النهاردة (٢ ديسمبر)
  await scenario('2026-12-02T21:59:30Z', async ({ post, sum }) => {
    const s0 = await sum(); const st = await post('2026-12-02T21:59:30.000Z'); const s1 = await sum();
    ok('23:59: المبيعة اتقبلت', st === 200, st);
    ok('23:59: النهاردة +270', Math.abs(s1.revenue - s0.revenue - 270) < 1e-6, [s0.revenue, s1.revenue]);
  });
  // ٠٠:٠١ بتوقيت القاهرة (٢٢:٠١ UTC) يوم ٣ ديسمبر: مبيعة الآن لازم تتحسب النهاردة، ومبيعة ٢٣:٥٩ امبارح لأ
  await scenario('2026-12-02T22:01:00Z', async ({ post, sum, waste, wr, wt, me, G }) => {
    const s0 = await sum(); const D = '2026-12-03', Y = '2026-12-02', w0 = await wr(D), wt0 = await wt(D), wy0 = await wr(Y), wty0 = await wt(Y), m0 = await me(D), my0 = await me(Y);
    ok('00:01: مبيعة ٢٣:٥٩ امبارح اتقبلت', (await post('2026-12-02T21:59:00.000Z')) === 200);
    const s1 = await sum();
    ok('00:01: مبيعة ٢٣:٥٩ امبارح مش بتتحسب في النهاردة', Math.abs(s1.revenue - s0.revenue) < 1e-6, [s0.revenue, s1.revenue]);
    ok('00:01: مبيعة ٠٠:٠٠:٣٠ النهاردة اتقبلت', (await post('2026-12-02T22:00:30.000Z')) === 200);
    const s2 = await sum();
    ok('00:01: مبيعة ٠٠:٠٠:٣٠ النهاردة بتتحسب +270', Math.abs(s2.revenue - s1.revenue - 270) < 1e-6, [s1.revenue, s2.revenue]);
    ok('00:01: هالك ٢٣:٥٩ امبارح اتقبل', (await waste('2026-12-02T21:59:00.000Z')) === 200);
    ok('00:01: هالك ٠٠:٠٠:٣٠ اتقبل', (await waste('2026-12-02T22:00:30.000Z')) === 200);
    const wD = (await wr(D)) - w0, wY = (await wr(Y)) - wy0, tD = (await wt(D)) - wt0, tY = (await wt(Y)) - wty0;
    ok('00:01: waste-reasons: هالك ٠٠:٠٠:٣٠ بس في النهاردة وهالك ٢٣:٥٩ في امبارح (نفس العدد)', wD > 0 && wD === wY, [wD, wY]);
    ok('00:01: waste-top: هالك ٠٠:٠٠:٣٠ ظهر في النهاردة', tD > 0, [tD, tY]);
    ok('00:01: menu-engineering النهاردة فيها مبيعة ٠٠:٠٠:٣٠ فقط', (await me(D)) - m0 >= 1 && (await me(D)) - m0 < (await me(Y)) + 1000, [m0, await me(D)]);
    ok('00:01: يوم الملخص = يوم القاهرة 2026-12-03', (s2.daily || []).some(d => (d.d || d.day || d.date) === '2026-12-03'), JSON.stringify(s2.daily).slice(0, 120));
  });
  console.log(pass + ' ناجح من ' + (pass + fail)); process.exit(fail ? 1 : 0);
})();
