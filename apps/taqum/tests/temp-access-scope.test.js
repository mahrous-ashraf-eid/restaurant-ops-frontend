'use strict';
/* v0.81 loaned-employee scope: the employee's own account may work the host branch's operational
   screens (attendance, shifts, leaves, swaps) for the loan window - including a QR punch on the host
   branch - while payroll, advances and tips stay on the home branch, and everything reverts when the
   loan ends. */
process.env.TAQUUM_DB = ':memory:';
const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { db } = require('../src/db');
const { seedRolePermissions, branchIds, operationalBranchIds, loanBranchIds } = require('../src/permissions');
const { seedPayrollSettings } = require('../src/payroll');
const { sessionMiddleware } = require('../src/auth');
const QR = require('../src/qr');
seedRolePermissions(); seedPayrollSettings();
db.prepare(`INSERT INTO branches (id, code, slug, name_ar) VALUES (1,'B1','b1','فرع ١'),(2,'B3','b3','فرع ٤'),(3,'B2','b2','فرع ٢')`).run();
db.prepare(`INSERT INTO employees (id, code, name_ar, branch_id, base_salary, status) VALUES (1,'DEM-0001','موظف معار',1,6000,'active'),(2,'DEM-0002','موظف فرع ٤',2,6000,'active')`).run();
const mk = (id, u, role, emp, br) => db.prepare(`INSERT INTO users (id, username, password_hash, display_name, role, employee_id, branch_id, must_change, active, demo) VALUES (?,?,?,?,?,?,?,0,1,1)`).run(id, u, 'x', u, role, emp, br);
mk(1, 'owner', 'owner', null, null);
mk(2, 'host-mgr', 'hr_manager', null, 2);         // host branch HR: not the loaned employee's own branch
mk(3, 'loaned', 'employee', 1, 1);                // the loaned employee's own account
const sess = (t, u) => db.prepare(`INSERT INTO sessions (token, user_id, expires_at) VALUES (?,?,?)`).run(t, u, new Date(Date.now() + 3600e3).toISOString());
sess('o', 1); sess('h', 2); sess('l', 3);
const app = express(); app.use(express.json()); app.use(sessionMiddleware);
app.use('/api/auth', require('../src/auth').router); app.use('/api', require('../src/routes').router);
let base, srv;
test.before(async () => { await new Promise(r => { srv = app.listen(0, () => { base = 'http://127.0.0.1:' + srv.address().port; r(); }); }); });
test.after(() => { srv.close(); });
const call = async (p, tok, method = 'GET', body) => { const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', Cookie: 'taqum_session=' + tok }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} return { s: r.status, t, j }; };
const empUser = () => db.prepare('SELECT * FROM users WHERE id=3').get();
const today = () => new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10);
const day = (n) => new Date(Date.now() + 2 * 3600e3 + n * 864e5).toISOString().slice(0, 10);

test('before the loan: own branch only, host QR refused', async () => {
  assert.deepStrictEqual(branchIds(empUser()), [1]);
  assert.deepStrictEqual(operationalBranchIds(empUser()), [1]);
  const punch = await call('/api/me/qr-punch', 'l', 'POST', { token: QR.issueToken(2), type: 'in' });
  assert.strictEqual(punch.s, 400, punch.t);
  assert.strictEqual(punch.j.error, 'wrong_branch');
});

test('an active loan adds the host branch to the operational scope only', async () => {
  const r = await call('/api/loans', 'o', 'POST', { employee_code: 'DEM-0001', to_branch_id: 2, start_date: day(-1), end_date: day(10) });
  assert.strictEqual(r.s, 200, r.t);
  assert.deepStrictEqual(operationalBranchIds(empUser()), [1, 2], 'operational scope = home + host');
  assert.deepStrictEqual(branchIds(empUser()), [1], 'payroll/advances scope stays on the home branch');
  assert.deepStrictEqual(loanBranchIds(1), [2]);
});

test('the loaned employee can QR-punch on the host branch, and nowhere else', async () => {
  const host = await call('/api/me/qr-punch', 'l', 'POST', { token: QR.issueToken(2), type: 'in' });
  assert.strictEqual(host.s, 200, host.t);
  assert.strictEqual(host.j.ok, true);
  const other = await call('/api/me/qr-punch', 'l', 'POST', { token: QR.issueToken(3), type: 'in' });
  assert.strictEqual(other.s, 400);
  assert.strictEqual(other.j.error, 'wrong_branch');
  const home = await call('/api/me/qr-punch', 'l', 'POST', { token: QR.issueToken(1), type: 'out' });
  assert.strictEqual(home.s, 200, 'home branch keeps working');
});

test('the host branch sees the loaned employee operationally but not his money', async () => {
  // an advance belongs to the home branch: the host HR cannot see it, the owner can
  const adv = await call('/api/advances', 'o', 'POST', { employee_id: 1, amount: 500, date: today(), reason: 'سلفة' });
  assert.strictEqual(adv.s, 200, adv.t);
  const hostList = await call('/api/advances', 'h');
  assert.strictEqual(hostList.s, 200);
  assert.ok(!hostList.j.advances.some(a => a.employee_id === 1), 'host branch must not see the loaned employee advance');
  const ownList = await call('/api/advances', 'l');
  assert.ok(!ownList.j || !ownList.j.advances || ownList.j.advances.every(a => a.employee_id === 1), 'employee view never widens to other staff');
});

test('when the loan ends the host branch disappears again', async () => {
  db.prepare(`UPDATE branch_loans SET end_date=? WHERE employee_id=1`).run(day(-2));
  assert.deepStrictEqual(operationalBranchIds(empUser()), [1]);
  const punch = await call('/api/me/qr-punch', 'l', 'POST', { token: QR.issueToken(2), type: 'in' });
  assert.strictEqual(punch.s, 400);
  assert.strictEqual(punch.j.error, 'wrong_branch');
});

test('a cancelled loan revokes it immediately', async () => {
  const r = await call('/api/loans', 'o', 'POST', { employee_code: 'DEM-0001', to_branch_id: 2, start_date: day(-1), end_date: day(20) });
  assert.strictEqual(r.s, 200, r.t);
  assert.deepStrictEqual(operationalBranchIds(empUser()), [1, 2]);
  const c = await call('/api/loans/' + r.j.loan.id + '/cancel', 'o', 'POST', {});
  assert.strictEqual(c.s, 200, c.t);
  assert.deepStrictEqual(operationalBranchIds(empUser()), [1]);
});
