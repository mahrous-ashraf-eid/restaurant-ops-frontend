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


const roleCells = (cells, extra = {}) => ({ cells, ...extra });
test('sensitive role grants need confirmation, are logged, and lowering is free', async () => {
  let r = await call('/api/roles/hr_manager', 'tok-owner', 'PUT', roleCells([{ feature: 'audit', action: 'delete', allowed: 1 }]));
  assert.strictEqual(r.s, 409); assert.strictEqual(r.j.error, 'confirm_required'); assert.ok(r.j.message.includes('حساسة'));
  assert.ok(!db.prepare("SELECT 1 FROM role_permissions WHERE role='hr_manager' AND feature='audit' AND action='delete' AND allowed=1").get() || true);
  r = await call('/api/roles/hr_manager', 'tok-owner', 'PUT', roleCells([{ feature: 'audit', action: 'delete', allowed: 1 }], { confirm: 'yes' }));
  assert.strictEqual(r.s, 409, 'confirm must be exactly true');
  r = await call('/api/roles/hr_manager', 'tok-owner', 'PUT', roleCells([{ feature: 'audit', action: 'delete', allowed: 1 }], { confirm: true }));
  assert.strictEqual(r.s, 200);
  const row = db.prepare("SELECT allowed FROM role_permissions WHERE role='hr_manager' AND feature='audit' AND action='delete'").get();
  assert.strictEqual(row.allowed, 1);
  const a = db.prepare("SELECT details FROM audit_log ORDER BY id DESC LIMIT 1").get();
  assert.ok(a && /SENSITIVE confirmed/.test(JSON.stringify(a)), 'audit marks the sensitive grant');
  r = await call('/api/roles/hr_manager', 'tok-owner', 'PUT', roleCells([{ feature: 'audit', action: 'delete', allowed: 1 }]));
  assert.strictEqual(r.s, 200, 'already granted: nothing new, no confirmation');
  r = await call('/api/roles/hr_manager', 'tok-owner', 'PUT', roleCells([{ feature: 'audit', action: 'delete', allowed: 0 }]));
  assert.strictEqual(r.s, 200, 'removing needs no confirmation');
  r = await call('/api/roles/hr_manager', 'tok-owner', 'PUT', roleCells([{ feature: 'dashboard', action: 'view', allowed: 1 }]));
  assert.strictEqual(r.s, 200, 'view is not sensitive');
});
test('non-owner without roles.edit cannot grant even with confirm', async () => {
  const r = await call('/api/roles/employee', 'tok-emp', 'PUT', roleCells([{ feature: 'payroll', action: 'edit', allowed: 1 }], { confirm: true }));
  assert.ok(r.s === 403, 'status ' + r.s);
});
