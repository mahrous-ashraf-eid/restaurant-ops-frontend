// /api/reports/daily-revenue: per-day net revenue matches the income statement, validates input, needs login. Throwaway DB, port 4813.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const acc = require('../server.js');
const db = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'acc-dr-')), 't.db');
let pass = 0, fail = 0; const ok = (n, c) => { c ? pass++ : (fail++, console.log('FAIL', n)); };
const d = acc.openDb(db);
const sale = (id, ts, total, discount) => acc.postSale(d, { event_id: id, branch: 'b1', ts, total, discount, order_type: 'dine_in', status: 'paid', payments: [{ method: 'cash', amount: total }] });
sale('cashier-t-0001', '2026-11-02T18:00:00.000Z', 1140, 0); sale('cashier-t-0002', '2026-11-02T19:00:00.000Z', 570, 0); sale('cashier-t-0003', '2026-11-04T18:00:00.000Z', 1140, 0);
const month = acc.incomeStatement(d, { from: '2026-11-01', to: '2026-11-30' });
try { d.close(); } catch (e) {}
const B = 'http://127.0.0.1:4813';
(async () => {
  const KEY = 'demo-dr-key-0123456789abcdef';
  const p = spawn('node', ['--no-warnings', 'server.js'], { cwd: path.resolve(__dirname, '..'), env: { ...process.env, PORT: '4813', ACC_DB: db, ACC_FEED_KEY: KEY, FH_SESSION_KEY: KEY, ACC_OWNER_PASSWORD: 'acc-test-pass-1' }, stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 2000));
  const q = '/api/reports/daily-revenue?from=2026-11-01&to=2026-11-05';
  ok('needs login', (await fetch(B + q)).status === 401);
  // v3.9: /api/login is behind the shared SSO gate (it answers 200 only during first-time setup), so the test
  // signs an SSO cookie with the same key and enters through /api/sso, exactly like the hub does in real use.
  const sso = require(path.join(__dirname, '..', '..', '..', 'shared', 'sso.cjs'));
  const c0 = 'fh_sso=' + sso.sign({ u: 'owner', r: 'owner', n: 'owner', apps: ['accounts'], br: [], tv: 0, exp: Date.now() + 3600e3, iat: Date.now() }, KEY);
  const lg = await fetch(B + '/api/sso', { method: 'POST', headers: { 'content-type': 'application/json', cookie: c0 }, body: '{}' });
  const ck = [c0, ...((lg.headers.getSetCookie && lg.headers.getSetCookie()) || []).map(x => x.split(';')[0])].join('; '), h = { cookie: ck, 'x-requested-with': 'ledger' };
  ok('sso login', lg.status === 200);
  const j = await (await fetch(B + q, { headers: h })).json();
  ok('5 days, empty days are 0', j.days && j.days.length === 5 && j.days[0].net === 0 && j.days[2].net === 0);
  const sum = (j.days || []).reduce((a, x) => a + x.net, 0);
  ok('sum equals income statement net revenue (' + sum + ' vs ' + month.net_revenue + ')', Math.abs(sum - month.net_revenue) < 0.01 && sum > 0);
  ok('day 2 holds two sales', j.days && j.days[1].net > j.days[3].net);
  for (const bad of ['', '?from=x&to=y', '?from=2026-11-05&to=2026-11-01', '?from=2020-01-01&to=2026-11-01', "?from=2026-11-01'--&to=2026-11-02"]) ok('rejects ' + bad, (await fetch(B + '/api/reports/daily-revenue' + bad, { headers: h })).status === 400);
  p.kill(); fs.rmSync(path.dirname(db), { recursive: true, force: true });
  console.log(pass + ' pass ' + fail + ' fail'); process.exit(fail ? 1 : 0);
})();
