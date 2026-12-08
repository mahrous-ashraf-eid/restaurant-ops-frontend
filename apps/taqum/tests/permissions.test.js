'use strict';
/* Role-permission matrix over real HTTP: every role gets only its feature x action grants,
   employees are self-scoped on attendance lists, cost/sales summary is off the dashboard grant. */
process.env.TAQUUM_DB = ':memory:';
const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { db } = require('../src/db');
const { seedRolePermissions } = require('../src/permissions');
const { seedPayrollSettings } = require('../src/payroll');
const { sessionMiddleware } = require('../src/auth');

seedRolePermissions(); seedPayrollSettings();
db.prepare(`INSERT INTO branches (id, code, name_ar) VALUES (1, 'B1', 'فرع ١'), (2, 'B3', 'فرع ٤')`).run();
db.prepare(`INSERT INTO employees (id, code, name_ar, branch_id, base_salary, status) VALUES
  (1, 'DEM-0001', 'موظف أول', 1, 6000, 'active'), (2, 'DEM-0002', 'موظف تاني', 1, 7000, 'active'), (3, 'DEM-0003', 'منصورة', 2, 6500, 'active')`).run();
const mkUser = (id, username, role, employee_id, branch_id) =>
  db.prepare(`INSERT INTO users (id, username, password_hash, display_name, role, employee_id, branch_id, must_change, active, demo)
    VALUES (?,?,?,?,?,?,?,0,1,1)`).run(id, username, 'x', username, role, employee_id, branch_id);
mkUser(1, 't-owner', 'owner', null, null);
mkUser(2, 't-hr', 'hr_manager', null, null);
mkUser(3, 't-mgr', 'branch_manager', null, 1);
mkUser(4, 't-emp', 'employee', 1, null);
const mkSess = (token, uid) => db.prepare(`INSERT INTO sessions (token, user_id, expires_at) VALUES (?,?,?)`)
  .run(token, uid, new Date(Date.now() + 3600e3).toISOString());
mkSess('tok-owner', 1); mkSess('tok-hr', 2); mkSess('tok-mgr', 3); mkSess('tok-emp', 4);
db.prepare(`INSERT INTO attendance_daily (employee_id, date, status, branch_id) VALUES (1,'2026-11-25','present',1),(2,'2026-11-25','late',1),(3,'2026-11-25','absent',2)`).run();

const app = express();
app.use(express.json());
app.use(sessionMiddleware);
app.use('/api/auth', require('../src/auth').router);
app.use('/api', require('../src/routes').router);
app.use('/api', require('../src/import').router);
app.use('/api', require('../src/system').router);
app.use('/api', require('../src/problems').router);

let base, srv;
test.before(async () => {
  const { hash } = require('../src/auth');
  db.prepare('UPDATE employees SET kiosk_pin_hash=? WHERE id=1').run(await hash('1234'));
  await new Promise(r => { srv = app.listen(0, () => { base = 'http://127.0.0.1:' + srv.address().port; r(); }); });
});
test.after(() => { srv.close(); });
const call = async (path, token, method = 'GET', body) => {
  const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Cookie: 'taqum_session=' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { s: res.status, j: await res.json().catch(() => null) };
};

test('unauthenticated gets 401 on protected routes', async () => {
  for (const p of ['/api/employees', '/api/payroll/runs', '/api/attendance/daily', '/api/audit', '/api/labor/summary'])
    assert.strictEqual((await call(p)).s, 401, p);
});

test('employee: blocked from admin surfaces, self-service works', async () => {
  for (const p of ['/api/employees', '/api/payroll/runs', '/api/audit', '/api/integrations', '/api/users', '/api/roles', '/api/analytics/overview'])
    assert.strictEqual((await call(p, 'tok-emp')).s, 403, p);
  assert.strictEqual((await call('/api/me', 'tok-emp')).s, 200);
  assert.strictEqual((await call('/api/problems', 'tok-emp', 'POST', { severity: 'suggestion', message: 'تجربة بلاغ' })).s, 200);
});

test('employee: attendance lists are self-scoped', async () => {
  const daily = await call('/api/attendance/daily?date=2026-11-25', 'tok-emp');
  assert.strictEqual(daily.s, 200);
  assert.ok(daily.j.rows.length <= 1, `employee must see only own day, got ${daily.j.rows.length}`);
  if (daily.j.rows.length) assert.strictEqual(daily.j.rows[0].employee_id, 1);
});

test('employee: cost/sales summary is not behind the dashboard grant', async () => {
  assert.strictEqual((await call('/api/labor/summary', 'tok-emp')).s, 403);
});

test('branch_manager: own-branch employees only, no payroll/users/audit', async () => {
  const emps = await call('/api/employees', 'tok-mgr');
  assert.strictEqual(emps.s, 200);
  assert.ok(emps.j.employees.length > 0 && emps.j.employees.every(e => e.branch_id === 1), 'mgr sees only branch 1');
  assert.strictEqual((await call('/api/payroll/runs', 'tok-mgr')).s, 403);
  assert.strictEqual((await call('/api/users', 'tok-mgr')).s, 403);
  assert.strictEqual((await call('/api/audit', 'tok-mgr')).s, 403);
  assert.strictEqual((await call('/api/users', 'tok-mgr', 'POST', { username: 'x2', password: 'y12345678' })).s, 403);
});

test('hr_manager: payroll yes, roles/user-admin no', async () => {
  assert.strictEqual((await call('/api/payroll/runs', 'tok-hr')).s, 200);
  assert.strictEqual((await call('/api/roles', 'tok-hr')).s, 403);
  assert.strictEqual((await call('/api/users', 'tok-hr', 'POST', { username: 'x3', password: 'y12345678' })).s, 403);
});

test('kiosk PIN: wrong PIN 401 in Arabic, 5 fails lock the code (429), even the right PIN while locked', async () => {
  const punch = (pin) => call('/api/attendance/punch', 'tok-owner', 'POST', { code: 'DEM-0001', pin, type: 'in' });
  for (let i = 0; i < 5; i++) {
    const r = await punch('9999');
    assert.strictEqual(r.s, 401, `attempt ${i + 1}`);
    assert.ok(r.j.message.includes('الرقم السري'), 'Arabic message');
  }
  const locked = await punch('9999');
  assert.strictEqual(locked.s, 429);
  assert.ok(locked.j.message.includes('متقفل'), locked.j.message);
  assert.strictEqual((await punch('1234')).s, 429, 'right PIN still locked during lockout');
  const other = await call('/api/attendance/punch', 'tok-hr', 'POST', { code: 'DEM-0001', pin: '1234', type: 'in' });
  assert.notStrictEqual(other.s, 429, 'a different kiosk session is not locked out by the first one');
  const unknown = await call('/api/attendance/punch', 'tok-owner', 'POST', { code: 'NOPE-1', pin: '1234', type: 'in' });
  assert.strictEqual(unknown.s, 401, 'unknown code answers like a wrong PIN, so codes cannot be probed');
  assert.ok(unknown.j.message.includes('الرقم السري'), unknown.j.message);
  assert.strictEqual((await call('/api/attendance/punch', null, 'POST', { code: 'DEM-0001', pin: '1234', type: 'in' })).s, 401, 'no session, no kiosk');
});

test('owner: full reach', async () => {
  for (const p of ['/api/payroll/runs', '/api/audit', '/api/roles', '/api/integrations', '/api/analytics/overview'])
    assert.strictEqual((await call(p, 'tok-owner')).s, 200, p);
});
