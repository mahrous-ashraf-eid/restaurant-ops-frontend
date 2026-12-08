'use strict';
/* Visiting employees (loans between branches): server-side branch scoping, attendance at the host branch, bonus in payroll. */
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
mk(1, 'owner', 'owner', null); mk(2, 'b1-hr', 'hr_manager', 1); mk(3, 'b3-hr', 'hr_manager', 2); mk(4, 'b2-hr', 'hr_manager', 3);
const sess = (t, u) => db.prepare(`INSERT INTO sessions (token, user_id, expires_at) VALUES (?,?,?)`).run(t, u, new Date(Date.now() + 3600e3).toISOString());
sess('o', 1); sess('t', 2); sess('m', 3); sess('d', 4);
const app = express(); app.use(express.json()); app.use(sessionMiddleware);
app.use('/api/auth', require('../src/auth').router); app.use('/api', require('../src/routes').router);
let base, srv;
test.before(async () => { await new Promise(r => { srv = app.listen(0, () => { base = 'http://127.0.0.1:' + srv.address().port; r(); }); }); });
test.after(() => { srv.close(); });
const call = async (p, tok, method = 'GET', body) => { const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', Cookie: 'taqum_session=' + tok }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} return { s: r.status, t, j }; };

test('host branch picks up a visitor; dates, bonus and branch come from the server', async () => {
  const lk = await call('/api/loans/lookup?code=DEM-0001', 'm'); assert.strictEqual(lk.s, 200); assert.strictEqual(lk.j.employee.branch_name, 'فرع ١');
  assert.ok(!/base_salary|national_id|phone/.test(lk.t), 'lookup exposes only code, name, branch');
  const bad = await call('/api/loans', 'm', 'POST', { employee_code: 'DEM-0001', to_branch_id: 3, start_date: '2026-11-10', end_date: '2026-11-12', bonus_per_day: 100 });
  assert.strictEqual(bad.s, 200); assert.strictEqual(bad.j.loan.to_branch_id, 2, 'host forced to the logged-in branch even if the client says 3');
  assert.strictEqual((await call('/api/loans', 'm', 'POST', { employee_code: 'DEM-0001', start_date: '2026-11-11', end_date: '2026-11-13' })).s, 409, 'overlap refused');
  assert.strictEqual((await call('/api/loans', 'm', 'POST', { employee_code: 'DEM-0002', to_branch_id: 2, start_date: '2026-11-11', end_date: '2026-11-13' })).s, 400, 'own employee to own branch refused');
  assert.strictEqual((await call('/api/loans', 'm', 'POST', { employee_code: 'DEM-0001', start_date: '2026-12-20', end_date: '2026-12-21', bonus_per_day: 5000 })).s, 400, 'branch user cannot set a bonus above one day of pay');
  assert.strictEqual((await call('/api/loans', 'm', 'POST', { employee_code: 'DEM-0001', start_date: '2026-11-20', end_date: '2026-11-10' })).s, 400);
});
test('only the two branches involved (and owner) see the loan; others cannot cancel it', async () => {
  for (const [tok, n] of [['t', 1], ['m', 1], ['o', 1], ['d', 0]]) assert.strictEqual((await call('/api/loans', tok)).j.loans.length, n, tok);
  assert.strictEqual((await call('/api/loans/1/cancel', 'd', 'POST')).s, 403);
  assert.ok(db.prepare(`SELECT status FROM branch_loans WHERE id=1`).get().status === 'active');
});
test('punch during the loan lands in the host branch and payroll adds the bonus', () => {
  for (const d of ['2026-11-10', '2026-11-11']) {
    assert.ok(recordPunch({ employeeCode: 'DEM-0001', ts: d + 'T09:00:00', type: 'in', method: 'kiosk', source: 'kiosk' }).ok);
    assert.ok(recordPunch({ employeeCode: 'DEM-0001', ts: d + 'T17:00:00', type: 'out', method: 'kiosk', source: 'kiosk' }).ok);
  }
  const rows = db.prepare(`SELECT date, branch_id FROM attendance_daily WHERE employee_id=1 AND date IN ('2026-11-10','2026-11-11')`).all();
  assert.ok(rows.length >= 2 && rows.every(r => r.branch_id === 2), JSON.stringify(rows));
  assert.strictEqual(db.prepare(`SELECT COUNT(*) n FROM punches WHERE employee_code='DEM-0001' AND branch_id=2`).get().n, 4);
  const mnsView = db.prepare(`SELECT COUNT(*) n FROM attendance_daily WHERE branch_id=2 AND employee_id=1`).get().n; assert.ok(mnsView >= 2);
  const run = buildRun('2026-11', 1, 'test');
  const it = db.prepare(`SELECT bonuses, details FROM payroll_items WHERE run_id=? AND employee_id=1`).get(run.run_id);
  const loan = JSON.parse(it.details).loan;
  assert.ok(loan && loan.days === 2 && loan.bonus === 200, JSON.stringify(loan)); assert.strictEqual(it.bonuses, 200);
});
test('closed branch refused; cancel by home branch works and is audited', async () => {
  db.prepare(`UPDATE branches SET active=0 WHERE id=3`).run();
  assert.strictEqual((await call('/api/loans', 'o', 'POST', { employee_code: 'DEM-0002', to_branch_id: 3, start_date: '2026-12-01', end_date: '2026-12-02' })).s, 409);
  assert.strictEqual((await call('/api/loans/1/cancel', 't', 'POST')).s, 200);
  assert.ok(db.prepare(`SELECT 1 FROM audit_log WHERE action='loan_cancelled'`).get() && db.prepare(`SELECT 1 FROM audit_log WHERE action='loan_created'`).get());
});
