// Staff section: advance issue / cash repay / payroll per employee / salary payment. Own throw-away DB and port.
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'staff-')), DB = path.join(dir, 'a.db'), PORT = 4931, KEY = 'demo-staff-key-0123456789abcdef';
const srv = spawn('node', ['--no-warnings', 'server.js'], { cwd: process.env.LEDGER_DIR || '/tmp/demo-accounts', env: { ...process.env, PORT, ACC_DB: DB, ACC_FEED_KEY: KEY, ACC_OWNER_PASSWORD: process.env.ACC_OWNER_PASSWORD || 'acc-test-pass-1' }, stdio: ['ignore', fs.openSync('/tmp/staff-srv.log', 'w'), fs.openSync('/tmp/staff-srv.log', 'a')] });
const sleep = ms => new Promise(r => setTimeout(r, ms)); let pass = 0, fail = 0; const ok = (n, c, x = '') => { c ? pass++ : (fail++, console.log('FAIL', n, x)); };
const B = `http://127.0.0.1:${PORT}`;
const ev = (p, body, key = KEY) => fetch(B + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-fh-key': key }, body: JSON.stringify(body) }).then(async r => ({ s: r.status, j: await r.json().catch(() => ({})) }));
for (let i = 0; i < 40; i++) { try { await fetch(B + '/api/health'); break; } catch { await sleep(250); } }
const lr = await fetch(B + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: process.env.ACC_OWNER_PASSWORD || 'acc-test-pass-1' }) });
const cookie = (lr.headers.getSetCookie?.() || []).map(c => c.split(';')[0]).join('; ');
const ses = (p, body) => fetch(B + p, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', cookie, 'x-requested-with': 'ledger' }, body: body ? JSON.stringify(body) : undefined }).then(async r => ({ s: r.status, j: await r.json().catch(() => ({})) }));
const bal = (a) => { const d = new DatabaseSync(DB, { readOnly: true }); const r = d.prepare('select coalesce(sum(debit),0) d, coalesce(sum(credit),0) c from lines where account=?').get(a); d.close(); return Math.round((r.d - r.c) * 100) / 100; };
try {
  ok('owner logged in', lr.status === 200, lr.status);
  let r = await ev('/api/events/staff-advance', { event_id: 'hradv-issue-1', branch: 'b1', employee_code: 'DEM-0001', employee_name: 'محمد أمين', kind: 'issue', amount: 20000, date: '2026-11-10' });
  ok('advance issue booked', r.s === 200 && r.j.ok, JSON.stringify(r)); ok('1302 advances +20000', bal('1302') === 20000, bal('1302')); ok('cash -20000', bal('1101') === -20000, bal('1101'));
  r = await ev('/api/events/staff-advance', { event_id: 'hradv-issue-1', branch: 'b1', employee_code: 'DEM-0001', kind: 'issue', amount: 20000, date: '2026-11-10' }); ok('retry is a duplicate, not booked twice', r.j.duplicate === true && bal('1302') === 20000);
  for (const bad of [{ amount: 0 }, { amount: -5 }, { amount: 'abc' }, { kind: 'gift' }, { employee_code: '' }, { employee_code: "x'; drop" }, { date: 'nope' }, { event_id: 'x' }])
    { r = await ev('/api/events/staff-advance', { event_id: 'hradv-bad-' + Math.random().toString(36).slice(2), branch: 'b1', employee_code: 'DEM-0001', kind: 'issue', amount: 5, date: '2026-11-10', ...bad }); ok('bad input refused ' + JSON.stringify(bad), r.s === 400, r.s); }
  r = await ev('/api/events/staff-advance', { event_id: 'hradv-issue-1', kind: 'issue', amount: 1 }, 'wrong-key-wrong-key'); ok('wrong key refused', r.s === 401);
  // payroll for the month with per-employee detail (5000 deducted)
  r = await ev('/api/events/payroll', { event_id: 'hr-2026-11-b1', source: 'hr', branch: 'b1', month: '2026-11', gross: 8000, employee_si: 0, payroll_tax: 0, advances: 5000,
    employees: [{ code: 'DEM-0001', name: 'محمد أمين', net: 3000, advances: 5000 }, { code: 'DEM-0002', name: 'عمر فاروق', net: 0, advances: 0 }, { code: 'bad code!', net: 9 }] });
  ok('payroll booked', r.s === 200 && r.j.ok, JSON.stringify(r)); ok('1302 reduced by deduction -> 15000', bal('1302') === 15000, bal('1302'));
  let st = await ses('/api/staff?month=2026-11'); const e1 = st.j.employees?.find(x => x.code === 'DEM-0001');
  ok('staff list', st.s === 200 && e1, JSON.stringify(st.j).slice(0, 200)); ok('advance balance 15000', e1 && e1.advance_balance === 15000, JSON.stringify(e1)); ok('salary due 3000, unpaid 3000', e1 && e1.due === 3000 && e1.unpaid === 3000);
  ok('bad code skipped', !st.j.employees.some(x => /bad/.test(x.code)));
  r = await ev('/api/events/payroll', { event_id: 'hr-2026-11-b1', branch: 'b1', month: '2026-11', gross: 8000, advances: 5000, employees: [{ code: 'DEM-0001', net: 3000, advances: 5000 }] });
  st = await ses('/api/staff?month=2026-11'); ok('payroll replay does not double the staff rows', st.j.employees.find(x => x.code === 'DEM-0001').deducted === 5000);
  // early cash repayment of 1000
  r = await ev('/api/events/staff-advance', { event_id: 'hradv-repay-1-1', branch: 'b1', employee_code: 'DEM-0001', employee_name: 'محمد أمين', kind: 'repay', amount: 1000, date: '2026-11-12' });
  st = await ses('/api/staff?month=2026-11'); ok('after cash repay: balance 14000', st.j.employees.find(x => x.code === 'DEM-0001').advance_balance === 14000); ok('1302 = 14000', bal('1302') === 14000);
  // salary payment from the accounts screen
  r = await ses('/api/salary-payment', { employee_code: 'DEM-0001', employee_name: 'محمد أمين', month: '2026-11', amount: 3500, branch: 'b1' }); ok('cannot pay more than the salary due', r.s === 409, r.s);
  r = await ses('/api/salary-payment', { employee_code: 'DEM-0001', employee_name: 'محمد أمين', month: '2026-11', amount: 2000, branch: 'b1', paid_from: 'bank' }); ok('part payment ok', r.s === 200 && r.j.ok, JSON.stringify(r));
  r = await ses('/api/salary-payment', { employee_code: 'DEM-0001', month: '2026-11', amount: 1000.01, branch: 'b1' }); ok('rest + 1 piaster refused', r.s === 409, r.s);
  r = await ses('/api/salary-payment', { employee_code: 'DEM-0001', month: '2026-11', amount: 1000, branch: 'b1' }); ok('rest paid', r.s === 200, JSON.stringify(r));
  st = await ses('/api/staff?month=2026-11'); ok('unpaid is 0 now', st.j.employees.find(x => x.code === 'DEM-0001').unpaid === 0); ok('salary payable 2501 cleared to 0 after the 3000 is paid', bal('2501') === 0, bal('2501'));
  ok('bank paid 2000', bal('1110') === -2000, bal('1110'));
  r = await ses('/api/salary-payment', { employee_code: 'DEM-0001', month: '2026-11', amount: -5, branch: 'b1' }); ok('negative refused', r.s === 400 || r.s === 409, r.s);
  r = await ses('/api/salary-payment', { employee_code: 'DEM-0001', month: 'x', amount: 5 }); ok('bad month refused', r.s === 400, r.s);
  r = await fetch(B + '/api/staff'); ok('staff list needs sign-in', r.status === 401, r.status);
  r = await fetch(B + '/api/salary-payment', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }); ok('salary payment needs sign-in', r.status === 401, r.status);
  r = await ses('/api/staff/movements?code=DEM-0001'); ok('movements history', r.s === 200 && r.j.movements.length >= 5, r.j.movements?.length);
  st = await ses('/api/staff?month=2026-11&branch=b3'); ok('branch filter isolates', st.s === 200 && st.j.employees.length === 0);
  // past months: deductions only, no journal, no double count with the payroll event
  const j0 = bal('1302');
  r = await ev('/api/events/staff-detail', { event_id: 'hrstaff-2026-09-b1', row_base: 'hr-2026-09-b1', branch: 'b1', month: '2026-09', employees: [{ code: 'DEM-0001', name: 'محمد أمين', advances: 1500 }, { code: 'bad code', advances: 5 }] });
  ok('staff-detail accepted', r.s === 200 && r.j.rows === 1, JSON.stringify(r)); ok('staff-detail books nothing in the journal', bal('1302') === j0);
  await ev('/api/events/staff-detail', { event_id: 'hrstaff-2026-09-b1', row_base: 'hr-2026-09-b1', branch: 'b1', month: '2026-09', employees: [{ code: 'DEM-0001', advances: 1500 }] });
  st = await ses('/api/staff?month=2026-11'); ok('old deduction lowers the balance once (14000 - 1500)', st.j.employees.find(x => x.code === 'DEM-0001').advance_balance === 12500, JSON.stringify(st.j.employees.find(x => x.code === 'DEM-0001')));
  r = await ev('/api/events/staff-detail', { event_id: 'x', row_base: 'hr-2026-09-b1', month: '2026-09', employees: [] }); ok('bad detail event refused', r.s === 400);
  const tb = await ses('/api/reports/trial-balance'); ok('trial balance still balances', tb.s === 200 && Math.abs((tb.j.total_debit ?? tb.j.totals?.debit ?? 0) - (tb.j.total_credit ?? tb.j.totals?.credit ?? 0)) < 0.01, JSON.stringify(tb.j).slice(0, 120));
  // search and paging (thousands of employees): no limit = old answer; limit pages; q filters; totals stay for the whole branch
  for (const [i, n] of [[2, 'عمر فاروق'], [3, 'سارة علي']]) await ev('/api/events/staff-advance', { event_id: 'hradv-page-' + i, branch: 'b1', employee_code: 'DEM-000' + i, employee_name: n, kind: 'issue', amount: 100, date: '2026-11-11' });
  { const brn = (await ses('/api/branches')).j; ok('branch created by an event gets its Arabic name, not its code', brn.find(b => b.slug === 'b1') && brn.find(b => b.slug === 'b1').name_ar === 'فرع ١', JSON.stringify(brn.filter(b => b.slug === 'b1'))); }
  { const all = (await ses('/api/staff?month=2026-11')).j; ok('no limit: same shape as before', Array.isArray(all.employees) && all.total === undefined && all.all_count === undefined);
    const p1 = (await ses('/api/staff?month=2026-11&limit=1&offset=0')).j, p2 = (await ses('/api/staff?month=2026-11&limit=1&offset=1')).j;
    ok('limit pages one row at a time', p1.employees.length === 1 && p2.employees.length === 1 && p1.employees[0].code !== p2.employees[0].code, JSON.stringify([p1.employees, p2.employees]));
    ok('page reports total and all_count', p1.total === all.employees.length && p1.all_count === all.employees.length && p1.limit === 1 && p1.offset === 0);
    ok('totals cover everyone, not just the page', JSON.stringify(p1.totals) === JSON.stringify(all.totals));
    const byCode = (await ses('/api/staff?month=2026-11&limit=50&q=' + encodeURIComponent('dem-0001'))).j; ok('search by code (any case)', byCode.total === 1 && byCode.employees[0].code === 'DEM-0001', JSON.stringify(byCode.employees));
    const byName = (await ses('/api/staff?month=2026-11&limit=50&q=' + encodeURIComponent('محمد'))).j; ok('search by name', byName.total >= 1 && byName.employees.every(x => x.name.includes('محمد')));
    const none = (await ses('/api/staff?month=2026-11&limit=50&q=zzzz-nothing')).j; ok('no match gives empty page, totals kept', none.total === 0 && none.employees.length === 0 && JSON.stringify(none.totals) === JSON.stringify(all.totals));
    const big = (await ses('/api/staff?month=2026-11&limit=999999')).j; ok('page size capped at 500', big.limit === 500);
    const neg = (await ses('/api/staff?month=2026-11&limit=5&offset=-9')).j; ok('negative offset treated as 0', neg.offset === 0);
    const inj = await ses("/api/staff?month=2026-11&limit=5&q=" + encodeURIComponent("%' OR 1=1 --")); ok('search text is data, not SQL', inj.s === 200 && inj.j.total === 0); }
} finally { srv.kill(); }
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
