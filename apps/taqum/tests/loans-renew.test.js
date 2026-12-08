'use strict';
/* Loan renewal (v0.84: no built-in 90-day cap; optional loan_max_days setting, default 0 = none),
   audited, collision-checked, and refused on cancelled loans or closed branches. */
process.env.TAQUUM_DB = ':memory:';
const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { db } = require('../src/db');
const { seedRolePermissions } = require('../src/permissions');
const { seedPayrollSettings } = require('../src/payroll');
const { sessionMiddleware } = require('../src/auth');
seedRolePermissions(); seedPayrollSettings();
db.prepare(`INSERT INTO branches (id, code, name_ar) VALUES (1,'B1','فرع ١'),(2,'B3','فرع ٤'),(3,'B2','فرع ٢')`).run();
db.prepare(`INSERT INTO employees (id, code, name_ar, branch_id, base_salary, status) VALUES (1,'DEM-0001','موظف فرع ١',1,6000,'active'),(2,'DEM-0002','موظفة فرع ١ ٢',1,6000,'active')`).run();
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

test('بلا حد افتراضي: 90 يوم و91 يوم وسنة كلهم مقبولين (v0.84)', async () => {
  assert.strictEqual(db.prepare("SELECT value FROM payroll_settings WHERE key='loan_max_days'").get().value, '0');
  const ok = await call('/api/loans', 'o', 'POST', { employee_code: 'DEM-0001', to_branch_id: 2, start_date: '2027-01-01', end_date: '2027-04-01' });
  assert.strictEqual(ok.s, 200, ok.t);
  assert.strictEqual(ok.j.loan.end_date, '2027-04-01');
  const long = await call('/api/loans', 'o', 'POST', { employee_code: 'DEM-0002', to_branch_id: 2, start_date: '2028-01-01', end_date: '2028-12-31' }); // 365 يوم
  assert.strictEqual(long.s, 200, long.t);
  const ren = await call('/api/loans/' + long.j.loan.id + '/renew', 'o', 'POST', { new_end_date: '2029-06-30' }); // +546 يوم
  assert.strictEqual(ren.s, 200, ren.t);
});

test('الحد الاختياري: لو اتحط (90) بيرفض بـtemp_too_long، ولما يرجع 0 بيتفتح', async () => {
  db.prepare("UPDATE payroll_settings SET value='90' WHERE key='loan_max_days'").run();
  const no = await call('/api/loans', 'o', 'POST', { employee_code: 'DEM-0002', to_branch_id: 3, start_date: '2030-01-01', end_date: '2030-04-02' });
  assert.strictEqual(no.s, 400); assert.strictEqual(no.j.code, 'temp_too_long'); assert.match(no.j.message || '', /90/);
  const tooLong = await call('/api/loans/1/renew', 'o', 'POST', { new_end_date: '2027-07-02' }); // 91 يوم بعد 2027-04-01
  assert.strictEqual(tooLong.s, 400); assert.strictEqual(tooLong.j.code, 'temp_too_long');
  db.prepare("UPDATE payroll_settings SET value='0' WHERE key='loan_max_days'").run();
});

test('renew extends the end date, audited', async () => {
  const bad = await call('/api/loans/1/renew', 'o', 'POST', { new_end_date: '2027-03-15' });
  assert.strictEqual(bad.s, 400, 'new end must be after the current end');
  const badDate = await call('/api/loans/1/renew', 'o', 'POST', { new_end_date: '15/06/2027' });
  assert.strictEqual(badDate.s, 400);
  const ok = await call('/api/loans/1/renew', 'o', 'POST', { new_end_date: '2027-06-30' });
  assert.strictEqual(ok.s, 200, ok.t);
  assert.strictEqual(ok.j.loan.end_date, '2027-06-30');
  assert.strictEqual(db.prepare(`SELECT end_date FROM branch_loans WHERE id=1`).get().end_date, '2027-06-30');
  assert.ok(db.prepare(`SELECT 1 FROM audit_log WHERE action='loan_renewed' AND entity_id='1'`).get(), 'renewal audited');
});

test('renew refused for outsiders, collisions and cancelled loans', async () => {
  assert.strictEqual((await call('/api/loans/1/renew', 'd', 'POST', { new_end_date: '2027-07-05' })).s, 403, 'a third branch cannot renew');
  // collision: another active loan of the same employee inside the renewed stretch
  db.prepare(`INSERT INTO branch_loans (id, employee_id, from_branch_id, to_branch_id, start_date, end_date, status, created_by) VALUES (99, 1, 1, 3, '2027-05-01', '2027-05-10', 'active', 'test')`).run();
  const clash = await call('/api/loans/1/renew', 'o', 'POST', { new_end_date: '2027-05-05' });
  assert.strictEqual(clash.s, 400, 'new end before current end is refused even with a collision around'); // 2027-05-05 < 2027-06-30
  db.prepare(`UPDATE branch_loans SET start_date='2027-07-01', end_date='2027-07-10' WHERE id=99`).run();
  const clash2 = await call('/api/loans/1/renew', 'o', 'POST', { new_end_date: '2027-07-05' });
  assert.strictEqual(clash2.s, 409, 'renewal into another active loan refused');
  db.prepare(`DELETE FROM branch_loans WHERE id=99`).run();
  assert.strictEqual((await call('/api/loans/1/cancel', 't', 'POST')).s, 200);
  const cancelled = await call('/api/loans/1/renew', 'o', 'POST', { new_end_date: '2027-08-01' });
  assert.strictEqual(cancelled.s, 409, 'a cancelled loan cannot be renewed');
  assert.strictEqual((await call('/api/loans/404/renew', 'o', 'POST', { new_end_date: '2027-08-01' })).s, 404);
});

test('branch HR renews a loan touching his branch only', async () => {
  const mk2 = await call('/api/loans', 'o', 'POST', { employee_code: 'DEM-0002', to_branch_id: 2, start_date: '2027-02-01', end_date: '2027-02-10' });
  assert.strictEqual(mk2.s, 200, mk2.t);
  const id = mk2.j.loan.id;
  const host = await call(`/api/loans/${id}/renew`, 'm', 'POST', { new_end_date: '2027-03-01' });
  assert.strictEqual(host.s, 200, 'host branch HR can renew');
  const home = await call(`/api/loans/${id}/renew`, 't', 'POST', { new_end_date: '2027-03-10' });
  assert.strictEqual(home.s, 200, 'home branch HR can renew');
});
