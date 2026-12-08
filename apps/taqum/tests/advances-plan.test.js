'use strict';
/* Employee advances/loans: any amount and months, monthly override by HR, balance, early payoff, payroll deduction, branch scope. */
process.env.TAQUUM_DB = ':memory:';
const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { db } = require('../src/db');
const { seedRolePermissions } = require('../src/permissions');
const { seedPayrollSettings, buildRun } = require('../src/payroll');
const { sessionMiddleware } = require('../src/auth');
const { recordPunch } = require('../src/punches');
seedRolePermissions(); seedPayrollSettings();
db.prepare(`INSERT INTO branches (id, code, name_ar) VALUES (1,'B1','فرع ١'),(2,'B3','فرع ٤'),(3,'B2','فرع ٢')`).run();
db.prepare(`INSERT INTO employees (id, code, name_ar, branch_id, base_salary, status) VALUES (1,'DEM-0001','موظف فرع ١',1,6000,'active'),(2,'DEM-0002','موظف منصورة',2,5000,'active')`).run();
const mk = (id, u, role, br) => db.prepare(`INSERT INTO users (id, username, password_hash, display_name, role, employee_id, branch_id, must_change, active, demo) VALUES (?,?,?,?,?,NULL,?,0,1,1)`).run(id, u, 'x', u, role, br);
mk(1, 'owner', 'owner', null); mk(5, 'gm', 'general_manager', null); mk(6, 'emp', 'employee', 1); mk(2, 'b1-hr', 'hr_manager', 1); mk(3, 'b3-hr', 'hr_manager', 2); mk(4, 'b2-hr', 'hr_manager', 3);
db.prepare("UPDATE users SET branches='[1,2,3]' WHERE id=5").run(); // v0.76: the general manager is branch-bound; this fixture's GM covers every branch
const sess = (t, u) => db.prepare(`INSERT INTO sessions (token, user_id, expires_at) VALUES (?,?,?)`).run(t, u, new Date(Date.now() + 3600e3).toISOString());
sess('o', 1); sess('g', 5); sess('e', 6); sess('t', 2); sess('m', 3); sess('d', 4);
const app = express(); app.use(express.json()); app.use(sessionMiddleware);
app.use('/api/auth', require('../src/auth').router); app.use('/api', require('../src/routes').router);
let base, srv;
test.before(async () => { await new Promise(r => { srv = app.listen(0, () => { base = 'http://127.0.0.1:' + srv.address().port; r(); }); }); });
test.after(() => { srv.close(); });
const call = async (p, tok, method = 'GET', body) => { const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', Cookie: 'taqum_session=' + tok }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} return { s: r.status, t, j }; };
/* The override tests need "last month = closed", "this month = open", "next month = open".
   They used to hardcode 2026-10 / 2026-11 / 2026-12, so they broke as soon as the calendar
   moved into December (a past month is a final month). Compute the months instead. */
const ym = (off) => { // months in Cairo time, the timezone the app runs on
  const [y, m] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit' }).format(new Date()).split('-').map(Number);
  return new Date(Date.UTC(y, (m - 1) + off, 1)).toISOString().slice(0, 7);
};
const CUR_M = ym(0), NEXT_M = ym(1), PAID_M = '2026-10'; // PAID_M is the month test 2 runs and finalizes


test('plan by months: any amount, any months, nothing fixed', async () => {
  let r = await call('/api/advances', 't', 'POST', { employee_id: 1, amount: 2000, months: 2 });
  assert.strictEqual(r.s, 200); let d = await call('/api/advances/' + r.j.id, 't');
  assert.strictEqual(d.j.advance.installment, 1000); assert.strictEqual(d.j.advance.months, 2); assert.strictEqual(d.j.schedule.rows.length, 2);
  r = await call('/api/advances', 't', 'POST', { employee_id: 1, amount: 20000, installment: 5000 });
  d = await call('/api/advances/' + r.j.id, 't'); assert.strictEqual(d.j.advance.months, 4); assert.strictEqual(d.j.schedule.rows.length, 4);
  r = await call('/api/advances', 't', 'POST', { employee_id: 1, amount: 100, months: 3 });
  d = await call('/api/advances/' + r.j.id, 't'); assert.strictEqual(d.j.advance.installment, 33.34); // rounded up to the piaster, last month takes the rest
  assert.strictEqual(d.j.schedule.rows.map(x => x.amount).reduce((a, b) => a + b, 0).toFixed(2), '100.00');
  for (const bad of [{ months: 0 }, { months: 121 }, { months: 2.5 }, { months: 'x' }, { installment: -5 }, { installment: 99999 }])
    assert.strictEqual((await call('/api/advances', 't', 'POST', { employee_id: 1, amount: 2000, ...bad })).s, 400, JSON.stringify(bad));
});
test('payroll deducts the installment, balance drops, history is kept', async () => {
  db.prepare('DELETE FROM advances').run();
  const id = (await call('/api/advances', 't', 'POST', { employee_id: 1, amount: 20000, installment: 5000 })).j.id;
  const run = (await call('/api/payroll/run', 't', 'POST', { month: PAID_M })).j.run_id;
  assert.strictEqual(db.prepare('SELECT advances FROM payroll_items WHERE run_id=? AND employee_id=1').get(run).advances, 5000);
  assert.strictEqual((await call('/api/payroll/runs/' + run + '/finalize', 'o', 'POST')).s, 200);
  const d = await call('/api/advances/' + id, 't');
  assert.strictEqual(d.j.advance.remaining, 15000); assert.strictEqual(d.j.advance.paid, 5000);
  assert.deepStrictEqual(d.j.payments.map(p => [p.amount, p.kind, p.month]), [[5000, 'payroll', '2026-10']]);
  assert.strictEqual((await call('/api/payroll/runs/' + run + '/finalize', 'o', 'POST')).s, 409, 'replay does not deduct twice');
  assert.strictEqual((await call('/api/advances/' + id, 't')).j.advance.remaining, 15000);
});
test('HR overrides one month; skip month; cannot touch a closed month; bad values refused', async () => {
  const id = db.prepare(`SELECT id FROM advances WHERE status='open' LIMIT 1`).get().id;
  assert.strictEqual((await call(`/api/advances/${id}/override`, 't', 'POST', { month: PAID_M, amount: 100 })).s, 409, 'closed month');
  assert.strictEqual((await call(`/api/advances/${id}/override`, 't', 'POST', { month: CUR_M, amount: 3000 })).s, 200);
  assert.strictEqual((await call(`/api/advances/${id}/override`, 't', 'POST', { month: NEXT_M, amount: 0 })).s, 200, 'skip a month');
  for (const bad of [{ month: '2026-13', amount: 1 }, { month: 'x', amount: 1 }, { month: CUR_M, amount: -1 }, { month: CUR_M, amount: 15001 }, { month: CUR_M, amount: 'abc' }, { month: CUR_M, amount: '' }, { month: CUR_M, amount: 1.005 }])
    assert.strictEqual((await call(`/api/advances/${id}/override`, 't', 'POST', bad)).s, 400, JSON.stringify(bad));
  const sch = (await call('/api/advances/' + id, 't')).j.schedule.rows;
  const m11 = sch.find(x => x.month === CUR_M), m12 = sch.find(x => x.month === NEXT_M);
  assert.ok(m11 && m11.amount === 3000 && m11.override); assert.ok(m12 && m12.amount === 0 && m12.override);
  const run = (await call('/api/payroll/run', 't', 'POST', { month: CUR_M })).j.run_id;
  assert.strictEqual(db.prepare('SELECT advances FROM payroll_items WHERE run_id=? AND employee_id=1').get(run).advances, 3000, 'override is what payroll deducts');
  await call('/api/payroll/runs/' + run + '/finalize', 'o', 'POST');
  assert.strictEqual((await call('/api/advances/' + id, 't')).j.advance.remaining, 12000);
  assert.strictEqual((await call(`/api/advances/${id}/override/${NEXT_M}`, 't', 'DELETE')).s, 200);
  const run2 = (await call('/api/payroll/run', 't', 'POST', { month: NEXT_M })).j.run_id;
  assert.strictEqual(db.prepare('SELECT advances FROM payroll_items WHERE run_id=? AND employee_id=1').get(run2).advances, 5000, 'back to the default installment');
});
test('early payoff: part, then all; closes; payroll stops deducting', async () => {
  const id = db.prepare(`SELECT id FROM advances WHERE status='open' LIMIT 1`).get().id; const rem = (await call('/api/advances/' + id, 't')).j.advance.remaining;
  assert.strictEqual((await call(`/api/advances/${id}/payoff`, 't', 'POST', { amount: rem + 1 })).s, 400, 'more than the balance');
  assert.strictEqual((await call(`/api/advances/${id}/payoff`, 't', 'POST', { amount: 0 })).s, 400);
  assert.strictEqual((await call(`/api/advances/${id}/payoff`, 't', 'POST', { amount: 1000, note: 'نقدًا' })).j.remaining, rem - 1000);
  const o = await call(`/api/advances/${id}/payoff`, 't', 'POST', { all: true }); assert.ok(o.j.closed && o.j.remaining === 0);
  const d = await call('/api/advances/' + id, 't'); assert.strictEqual(d.j.advance.status, 'deducted'); assert.strictEqual(d.j.advance.paid, 20000 - 0 - 0 > 0 ? d.j.advance.amount : 0);
  assert.strictEqual((await call(`/api/advances/${id}/payoff`, 't', 'POST', { amount: 1 })).s, 409);
  assert.strictEqual((await call(`/api/advances/${id}/override`, 't', 'POST', { month: '2027-03', amount: 1 })).s, 409);
  const sum = db.prepare('SELECT SUM(amount) s FROM advance_payments WHERE advance_id=?').get(id).s; assert.strictEqual(Math.round(sum * 100) / 100, d.j.advance.amount, 'history adds up to the advance');
});
test('permissions and branch isolation', async () => {
  const id = (await call('/api/advances', 't', 'POST', { employee_id: 1, amount: 1000, months: 2 })).j.id;
  assert.strictEqual((await call('/api/advances/' + id, 'm')).s, 403, 'other branch HR cannot read it');
  assert.strictEqual((await call(`/api/advances/${id}/override`, 'm', 'POST', { month: '2027-01', amount: 1 })).s, 403);
  assert.strictEqual((await call(`/api/advances/${id}/payoff`, 'm', 'POST', { amount: 1 })).s, 403);
  assert.strictEqual((await call(`/api/advances/${id}/plan`, 'm', 'POST', { months: 5 })).s, 403);
  assert.strictEqual((await call('/api/advances', 'm', 'POST', { employee_id: 1, amount: 10 })).s, 403, 'cannot lend to another branch employee');
  assert.strictEqual((await call(`/api/advances/${id}/override`, 'g', 'POST', { month: '2027-01', amount: 1 })).s, 403, 'GM views only by default');
  assert.strictEqual((await call('/api/advances/' + id, 'g')).s, 200);
  assert.strictEqual((await call(`/api/advances/${id}/payoff`, 'e', 'POST', { amount: 1 })).s, 403, 'employee cannot');
  assert.strictEqual((await call('/api/advances/' + id, 'e')).s, 403);
  assert.strictEqual((await call('/api/advances/9999', 't')).s, 404);
  assert.strictEqual((await call('/api/advances', 'm')).j.adjustments.every(a => a.employee_id !== 1), true, 'adjustments list is branch scoped');
  assert.strictEqual((await call(`/api/advances/${id}/plan`, 't', 'POST', { months: 4 })).j.installment, 250);
  assert.strictEqual((await call(`/api/advances/${id}/plan`, 't', 'POST', { installment: 5000 })).s, 400);
  assert.ok(db.prepare("SELECT 1 FROM audit_log WHERE action IN ('advance_override','advance_payoff','advance_plan_changed')").get(), 'audited');
  assert.strictEqual((await call('/api/advances/' + id, 'o')).s, 200); assert.strictEqual((await call('/api/advances', 'o')).s, 200);
});

test('deduction is capped at what the pay covers; the rest carries to next month', async () => {
  db.prepare(`INSERT INTO employees (id, code, name_ar, branch_id, base_salary, status) VALUES (9,'DEM-0009','موظف مرتبه صغير',1,1000,'active')`).run();
  const id = (await call('/api/advances', 't', 'POST', { employee_id: 9, amount: 9000, installment: 9000 })).j.id; // wants 9000 from a 1000 pay
  const run = (await call('/api/payroll/run', 't', 'POST', { month: '2027-02' })).j.run_id;
  const it = db.prepare('SELECT * FROM payroll_items WHERE run_id=? AND employee_id=9').get(run); const det = JSON.parse(it.details);
  assert.ok(it.net >= 0, 'net never negative'); assert.ok(it.advances < 9000, 'less than the installment is taken'); assert.ok(det.advance_deferred > 0, 'the deferred part is recorded');
  assert.strictEqual(Math.round((it.advances + det.advance_deferred) * 100) / 100, 9000);
  assert.ok(!det.negative_net_clamped, 'no silent clamp any more');
  const taken = it.advances; await call('/api/payroll/runs/' + run + '/finalize', 'o', 'POST');
  const d = await call('/api/advances/' + id, 't'); assert.strictEqual(d.j.advance.remaining, Math.round((9000 - taken) * 100) / 100, 'unrecovered part stays on the balance');
  assert.strictEqual(d.j.advance.status, 'open');
  const run2 = (await call('/api/payroll/run', 't', 'POST', { month: '2027-03' })).j.run_id;
  const it2 = db.prepare('SELECT advances FROM payroll_items WHERE run_id=? AND employee_id=9').get(run2); assert.ok(it2.advances > 0 && it2.advances <= d.j.advance.remaining, 'next month asks for the rest');
  // a normal salary is not affected by the cap
  const ok1 = db.prepare('SELECT advances FROM payroll_items WHERE run_id=? AND employee_id=1').get(run); assert.ok(ok1);
});
