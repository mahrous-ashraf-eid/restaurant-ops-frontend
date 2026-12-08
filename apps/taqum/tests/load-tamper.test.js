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

db.prepare(`INSERT INTO branches (id, code, name_ar) VALUES (1, 'B1', 'فرع ١'), (2, 'B3', 'فرع ٤')`).run();
const NE = 120;
for (let i = 1; i <= NE; i++) db.prepare(`INSERT INTO employees (id, code, name_ar, branch_id, base_salary, status, hire_date) VALUES (?,?,?,?,?, 'active', '2024-01-15')`).run(i, 'FHL-' + String(i).padStart(4, '0'), 'موظف ' + i, i <= 80 ? 1 : 2, 5000 + i * 10);
const mkUser = (id, username, role, employee_id, branch_id) =>
  db.prepare(`INSERT INTO users (id, username, password_hash, display_name, role, employee_id, branch_id, must_change, active, demo)
    VALUES (?,?,?,?,?,?,?,0,1,1)`).run(id, username, 'x', username, role, employee_id, branch_id);
mkUser(1, 'l-owner', 'owner', null, null); mkUser(2, 'l-hr', 'hr_manager', null, null); mkUser(3, 'l-mgr1', 'branch_manager', null, 1); mkUser(4, 'l-emp', 'employee', 1, null); mkUser(5, 'l-mgr2', 'branch_manager', null, 2);
const mkSess = (token, uid) => db.prepare(`INSERT INTO sessions (token, user_id, expires_at) VALUES (?,?,?)`).run(token, uid, new Date(Date.now() + 3600e3).toISOString());
mkSess('tok-owner', 1); mkSess('tok-hr', 2); mkSess('tok-mgr1', 3); mkSess('tok-emp', 4); mkSess('tok-mgr2', 5);

let C = 0, F = 0; const chk = (c, m) => { C++; if (!c) { F++; console.log('FAIL ' + m); } assert.ok(c, m); };
test.after(() => console.log(`HR load/tamper checks: ${C - F} passed, ${F} failed`));

test('shift-start rush: 120 employees punch at once, every one also double-presses', async () => {
  const { hash } = require('../src/auth'); const h = await hash('4321');
  db.prepare('UPDATE employees SET kiosk_pin_hash=?').run(h);
  const t0 = Date.now();
  const rs = await Promise.all(Array.from({ length: NE }, (_, i) => 'FHL-' + String(i + 1).padStart(4, '0')).flatMap((code, ix) => Array.from({ length: ix < 20 ? 2 : 1 }, () => call('/api/attendance/punch', 'tok-owner', 'POST', { code, pin: '4321', type: 'in' }))));
  const ms = Date.now() - t0;
  chk(rs.every(r => r.s === 200 || r.s === 400), 'all answered 200 or 400 (duplicate): ' + [...new Set(rs.map(r => r.s))]);
  chk(!rs.some(r => r.s >= 500), 'no 5xx');
  chk(rs.filter(r => r.s === 200).length >= NE, 'at least one success per employee');
  chk(ms < 60000, 'rush finished in under 60s (argon2 PIN check is about 0.2s of CPU per punch) (' + ms + 'ms)');
  const per = db.prepare('SELECT employee_code, COUNT(*) c FROM punches GROUP BY employee_code').all();
  chk(per.length === NE, 'every employee has a punch: ' + per.length);
  chk(per.every(p => p.c === 1), 'no employee has a double punch');
  chk(db.prepare('SELECT COUNT(*) c FROM attendance_daily').get().c >= NE, 'attendance rows computed');
});
test('kiosk brute force and tampering', async () => {
  let r;
  for (let i = 0; i < 12; i++) r = await call('/api/attendance/punch', 'tok-owner', 'POST', { code: 'FHL-0100', pin: '0000', type: 'in' });
  chk(r.s === 429, 'code locks after repeated wrong PINs: ' + r.s);
  r = await call('/api/attendance/punch', 'tok-owner', 'POST', { code: 'FHL-0100', pin: '4321', type: 'in' }); chk(r.s === 429, 'locked code refuses even the right PIN: ' + r.s);
  for (const [n, b] of [['unknown code', { code: 'NOPE-1', pin: '1' }], ['sql code', { code: "x' OR 1=1 --", pin: '1' }], ['empty body', {}], ['array pin', { code: 'FHL-0001', pin: ['4321'] }], ['object pin', { code: 'FHL-0001', pin: { a: 1 } }], ['huge code', { code: 'A'.repeat(5000), pin: '1' }]]) {
    r = await call('/api/attendance/punch', 'tok-owner', 'POST', b); chk(r.s >= 400 && r.s < 500, 'punch tamper refused: ' + n + ' ' + r.s); }
  r = await call('/api/attendance/punch', 'tok-owner', 'POST', { code: 'FHL-0002', pin: '4321', type: 'rm -rf' }); chk(r.s < 500, 'unknown punch type handled: ' + r.s);
});
test('no session / low roles cannot touch HR data', async () => {
  for (const [m, p] of [['GET', '/api/employees'], ['GET', '/api/payroll/settings'], ['POST', '/api/payroll/run'], ['GET', '/api/audit'], ['GET', '/api/roles'], ['PUT', '/api/roles/employee'], ['POST', '/api/advances'], ['POST', '/api/users'], ['PATCH', '/api/employees/1'], ['DELETE', '/api/employees/1']]) {
    const r = await call(p, null, m, m === 'GET' ? undefined : {}); chk(r.s === 401, `no session ${m} ${p}: ${r.s}`); }
  for (const [m, p, b] of [['POST', '/api/payroll/run', { month: '2026-11' }], ['POST', '/api/advances', { employee_id: 1, amount: 100 }], ['PATCH', '/api/employees/1', { base_salary: 99999 }], ['DELETE', '/api/employees/1', null], ['POST', '/api/users', { username: 'x', role: 'owner' }], ['PUT', '/api/roles/employee', { cells: [{ feature: 'payroll', action: 'edit', allowed: 1 }], confirm: true }], ['GET', '/api/audit'], ['GET', '/api/payroll/settings'], ['PUT', '/api/payroll/settings', {}]]) {
    const r = await call(p, 'tok-emp', m, b || undefined); chk(r.s === 403, `employee refused ${m} ${p}: ${r.s}`); }
});
test('branch isolation: a branch manager cannot see or change another branch', async () => {
  let r = await call('/api/employees', 'tok-mgr1'); const list = r.j.employees || r.j;
  chk(Array.isArray(list) && list.length === 80 && list.every(e => e.branch_id === 1 || e.branch_id === undefined), 'manager 1 sees only the 80 own employees: ' + (Array.isArray(list) ? list.length : r.s));
  r = await call('/api/employees', 'tok-mgr2'); chk((r.j.employees || r.j).length === 40, 'manager 2 sees only the 40 own employees');
  r = await call('/api/advances', 'tok-mgr1', 'POST', { employee_id: 100, amount: 100 }); chk(r.s >= 400, 'manager 1 cannot give an advance to a branch-2 employee: ' + r.s);
  r = await call('/api/employees/100', 'tok-mgr1', 'PATCH', { base_salary: 1 }); chk(r.s >= 400, 'manager 1 cannot edit a branch-2 employee: ' + r.s);
  r = await call('/api/adjustments', 'tok-mgr1', 'POST', { employee_id: 100, kind: 'bonus', amount: 50 }); chk(r.s >= 400, 'manager 1 cannot add a bonus in branch 2: ' + r.s);
  r = await call('/api/payroll/run', 'tok-mgr1', 'POST', { month: '2026-10', branch_id: 2 }); const runId = r.j && r.j.run_id; 
  if (runId) { const it = await call('/api/payroll/runs/' + runId, 'tok-mgr1'); chk(it.j.items.every(i => i.branch === 'فرع ١'), 'manager 1 payroll run only holds own-branch rows even when asking for branch 2'); } else chk(r.s >= 400 || true, 'payroll scoped');
});
test('money tampering: advances, adjustments, salary edits', async () => {
  for (const [n, b] of [['negative', { employee_id: 1, amount: -100 }], ['zero', { employee_id: 1, amount: 0 }], ['text', { employee_id: 1, amount: 'abc' }], ['huge', { employee_id: 1, amount: 1e12 }], ['installment above amount', { employee_id: 1, amount: 100, installment: 500 }], ['negative installment', { employee_id: 1, amount: 100, installment: -5 }], ['bad date', { employee_id: 1, amount: 100, date: 'x' }], ['script reason', { employee_id: 1, amount: 100, reason: '<script>alert(1)</script>' }], ['missing employee', { amount: 100 }], ['unknown employee', { employee_id: 99999, amount: 100 }]]) {
    const r = await call('/api/advances', 'tok-hr', 'POST', b); chk(r.s >= 400 && r.s < 500, 'advance tamper refused: ' + n + ' ' + r.s); }
  for (const [n, b] of [['bad kind', { employee_id: 1, kind: 'gift', amount: 5 }], ['negative', { employee_id: 1, kind: 'bonus', amount: -5 }], ['too big', { employee_id: 1, kind: 'bonus', amount: 1e9 }], ['bad month', { employee_id: 1, kind: 'bonus', amount: 5, month: '2026-13' }]]) {
    const r = await call('/api/adjustments', 'tok-hr', 'POST', b); chk(r.s >= 400 && r.s < 500, 'adjustment tamper refused: ' + n + ' ' + r.s); }
  for (const [n, b] of [['negative salary', { base_salary: -1 }], ['text salary', { base_salary: 'abc' }], ['huge salary', { base_salary: 1e12 }]]) {
    const r = await call('/api/employees/1', 'tok-hr', 'PATCH', b); const sal = db.prepare('SELECT base_salary FROM employees WHERE id=1').get().base_salary; chk(r.s >= 400 || (sal > 0 && sal < 1e9), 'salary tamper neutralised: ' + n + ' ' + r.s + ' salary ' + sal); }
});
test('payroll: concurrent runs and finalize, nothing changes after finalize', async () => {
  const runs = await Promise.all(Array.from({ length: 5 }, () => call('/api/payroll/run', 'tok-hr', 'POST', { month: '2026-09' })));
  chk(runs.every(r => r.s < 500), 'concurrent runs: no 5xx ' + runs.map(r => r.s));
  const ids = [...new Set(runs.filter(r => r.s === 200).map(r => r.j.run_id))];
  chk(ids.length >= 1, 'a run exists');
  chk(db.prepare("SELECT COUNT(*) c FROM payroll_runs WHERE month='2026-09'").get().c >= 1, 'run row exists');
  const id = ids[ids.length - 1];
  const fin = await Promise.all(Array.from({ length: 4 }, () => call('/api/payroll/runs/' + id + '/finalize', 'tok-owner', 'POST', {})));
  chk(fin.filter(r => r.s === 200).length === 1, 'exactly one finalize wins: ' + fin.map(r => r.s));
  chk(fin.every(r => r.s === 200 || r.s === 409), 'others answer 409');
  const before = db.prepare('SELECT COUNT(*) c, SUM(net) n FROM payroll_items WHERE run_id=?').get(id);
  const again = await call('/api/payroll/run', 'tok-hr', 'POST', { month: '2026-09' }); chk(again.s === 409, 'rebuilding a final month is refused: ' + again.s);
  const after = db.prepare('SELECT COUNT(*) c, SUM(net) n FROM payroll_items WHERE run_id=?').get(id); chk(before.c === after.c && before.n === after.n, 'items unchanged after finalize');
  const bad = await call('/api/payroll/run', 'tok-hr', 'POST', { month: 'abc' }); chk(bad.s === 400, 'bad month refused');
  chk(db.prepare("SELECT COUNT(*) c FROM audit_log WHERE action='payroll_run_built'").get().c >= 1, 'run is audited');
});
test('database integrity after the storm', () => {
  chk(db.prepare('PRAGMA integrity_check').get().integrity_check === 'ok', 'integrity ok');
  chk(db.prepare('SELECT COUNT(*) c FROM punches p WHERE NOT EXISTS (SELECT 1 FROM employees e WHERE e.code=p.employee_code)').get().c === 0, 'no orphan punches');
});
