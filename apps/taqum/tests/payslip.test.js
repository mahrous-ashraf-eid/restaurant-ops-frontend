'use strict';
/* Payslip print page: negative-net clamp warning shown, own-final access rule. */
process.env.TAQUUM_DB = ':memory:';
const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { db } = require('../src/db');
const { seedRolePermissions } = require('../src/permissions');
const { seedPayrollSettings } = require('../src/payroll');
const { sessionMiddleware } = require('../src/auth');

seedRolePermissions(); seedPayrollSettings();
db.prepare(`INSERT INTO branches (id, code, name_ar) VALUES (1, 'B1', 'فرع ١')`).run();
db.prepare(`INSERT INTO employees (id, code, name_ar, branch_id, base_salary, status, job_title, hire_date) VALUES
  (1, 'DEM-0001', 'موظف أول', 1, 6000, 'active', 'كاشير', '2024-01-15'), (2, 'DEM-0002', 'موظف تاني', 1, 7000, 'active', 'شيف', '2024-02-01')`).run();
db.prepare(`INSERT INTO users (id, username, password_hash, display_name, role, employee_id, must_change, active, demo)
  VALUES (1, 't-emp', 'x', 'موظف', 'employee', 1, 0, 1, 1), (2, 't-emp2', 'x', 'موظف٢', 'employee', 2, 0, 1, 1), (3, 't-owner', 'x', 'مالك', 'owner', NULL, 0, 1, 1)`).run();
const mkSess = (t, u) => db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?,?,?)').run(t, u, new Date(Date.now() + 3600e3).toISOString());
mkSess('tok-emp', 1); mkSess('tok-emp2', 2); mkSess('tok-owner', 3);
db.prepare(`INSERT INTO payroll_runs (id, month, status, created_by) VALUES (1, '2026-11', 'final', 'test')`).run();
db.prepare(`INSERT INTO payroll_items (id, run_id, employee_id, code, name, branch, base, net, details) VALUES
  (1, 1, 1, 'DEM-0001', 'موظف أول', 'فرع ١', 6000, 0, '{"negative_net_clamped":-5000}'),
  (2, 1, 2, 'DEM-0002', 'موظف تاني', 'فرع ١', 7000, 6500, '{}')`).run();

const app = express();
app.use(express.json());
app.use(sessionMiddleware);
app.use(require('../src/payslip-print').router);
let base, srv;
test.before(async () => { await new Promise(r => { srv = app.listen(0, () => { base = 'http://127.0.0.1:' + srv.address().port; r(); }); }); });
test.after(() => { srv.close(); });
const get = async (p, token) => {
  const res = await fetch(base + p, { headers: token ? { Cookie: 'taqum_session=' + token } : {} });
  return { s: res.status, body: await res.text() };
};

test('clamped net shows the red warning with the pre-clamp value', async () => {
  const r = await get('/payslip/1/print', 'tok-emp'); // own item, final run
  assert.strictEqual(r.s, 200);
  assert.ok(r.body.includes('قبل التصفير'), 'warning missing');
  assert.ok(r.body.includes('نسخة تجريبية'), 'demo banner missing');
  assert.ok(r.body.includes('كاشير'), 'job title missing');
});

test('normal item has no warning; other employee gets 403; owner allowed', async () => {
  const own = await get('/payslip/2/print', 'tok-emp2');
  assert.strictEqual(own.s, 200);
  assert.ok(!own.body.includes('قبل التصفير'));
  assert.strictEqual((await get('/payslip/1/print', 'tok-emp2')).s, 403);
  assert.strictEqual((await get('/payslip/1/print', 'tok-owner')).s, 200);
  assert.strictEqual((await get('/payslip/1/print')).s, 401);
});
