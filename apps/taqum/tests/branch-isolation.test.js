'use strict';
/* Cross-branch isolation over real HTTP. A branch manager of Branch 1 (branch 1) must not read, change, delete,
   export or approve anything that belongs to Branch 4 (branch 2): ids, branch_id in query or body, payroll,
   attendance, leaves, advances, fix requests, exports. Branch 4 rows carry marker values we look for in responses. */
process.env.TAQUUM_DB = ':memory:';
const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { db } = require('../src/db');
const { seedRolePermissions } = require('../src/permissions');
const { seedPayrollSettings } = require('../src/payroll');
const { sessionMiddleware } = require('../src/auth');
seedRolePermissions(); seedPayrollSettings();
const MARK = 'سري-منصورة', NID = '29999999999999', SAL = 6543;
db.prepare(`INSERT INTO branches (id, code, name_ar) VALUES (1, 'B1', 'فرع ١'), (2, 'B3', 'فرع ٤')`).run();
db.prepare(`INSERT INTO employees (id, code, name_ar, branch_id, base_salary, national_id, status) VALUES
  (1, 'DEM-0001', 'موظف فرع ١', 1, 6000, '28888888888888', 'active'), (3, 'DEM-0003', ?, 2, ?, ?, 'active')`).run(MARK, SAL, NID);
const mkUser = (id, username, role, employee_id, branch_id) =>
  db.prepare(`INSERT INTO users (id, username, password_hash, display_name, role, employee_id, branch_id, must_change, active, demo) VALUES (?,?,?,?,?,?,?,0,1,1)`).run(id, username, 'x', username, role, employee_id, branch_id);
mkUser(1, 'owner', 'owner', null, null); mkUser(3, 'b1-mgr', 'branch_manager', null, 1); mkUser(5, 'b1-hr', 'hr_manager', null, 1);
const mkSess = (t, u) => db.prepare(`INSERT INTO sessions (token, user_id, expires_at) VALUES (?,?,?)`).run(t, u, new Date(Date.now() + 3600e3).toISOString());
mkSess('tok-owner', 1); mkSess('tok-mgr', 3); mkSess('tok-hr', 5);
db.prepare(`INSERT INTO attendance_daily (employee_id, date, status, branch_id) VALUES (3,'2026-11-25','present',2),(1,'2026-11-25','present',1)`).run();
db.prepare(`INSERT INTO leaves (employee_id, type, from_date, to_date, reason) VALUES (3,'annual','2026-12-01','2026-12-03','x')`).run();
db.prepare(`INSERT INTO advances (employee_id, amount, date, reason) VALUES (3, 777, '2026-11-20', 'x')`).run();
db.prepare(`INSERT INTO fix_requests (employee_id, date, punch_time, type, reason) VALUES (3,'2026-11-25','09:00','in','x')`).run();
db.prepare(`INSERT INTO payroll_runs (id, month, branch_id) VALUES (9,'2026-10',2)`).run();
db.prepare(`INSERT INTO payroll_items (run_id, employee_id, code, name, branch, base) VALUES (9,3,'DEM-0003',?, 'فرع ٤', ?)`).run(MARK, SAL);
db.prepare(`INSERT INTO shifts (id, branch_id, name_ar, start_time, end_time) VALUES (50, 2, 'وردية فرع ٤', '09:00', '17:00')`).run();
const app = express(); app.use(express.json()); app.use(sessionMiddleware);
app.use('/api/auth', require('../src/auth').router); app.use('/api', require('../src/routes').router);
app.use('/api', require('../src/import').router); app.use('/api', require('../src/system').router); app.use('/api', require('../src/problems').router);
let base, srv;
test.before(async () => { await new Promise(r => { srv = app.listen(0, () => { base = 'http://127.0.0.1:' + srv.address().port; r(); }); }); });
test.after(() => { srv.close(); });
const call = async (p, tok, method = 'GET', body) => { const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', Cookie: 'taqum_session=' + tok }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); return { s: r.status, t }; };
const leaks = t => t.includes(MARK) || t.includes(NID) || t.includes(String(SAL)) || t.includes('وردية فرع ٤');
const GETS = ['/api/employees', '/api/employees?branch_id=2', '/api/employees/3', '/api/attendance/daily?date=2026-11-25', '/api/attendance/daily?date=2026-11-25&branch_id=2',
  '/api/attendance/punches?date=2026-11-25&branch_id=2', '/api/attendance/summary?branch_id=2', '/api/attendance/export.csv?branch_id=2&from=2026-11-01&to=2026-11-30', '/api/attendance/exceptions?branch_id=2',
  '/api/payroll/runs', '/api/payroll/runs/9', '/api/payroll/runs/9/csv', '/api/payslip/1/print', '/api/leaves', '/api/leaves?branch_id=2', '/api/advances', '/api/advances?branch_id=2',
  '/api/fix-requests', '/api/shifts', '/api/shifts?branch_id=2', '/api/schedule?branch_id=2', '/api/reports/monthly?month=2026-11&branch_id=2', '/api/reports/monthly/csv?month=2026-11&branch_id=2',
  '/api/labor-cost?branch_id=2', '/api/labor/summary?branch_id=2', '/api/analytics/overview?branch_id=2', '/api/analytics/staffing?branch_id=2', '/api/dashboard?branch_id=2', '/api/trace/3', '/api/audit', '/api/branches'];
for (const tok of ['tok-mgr', 'tok-hr']) {
  test(`${tok} (Branch 1): no GET endpoint returns Branch 4 data`, async () => {
    const bad = [];
    for (const p of GETS) { const r = await call(p, tok); if (r.s < 400 && leaks(r.t)) bad.push(p + ' -> ' + r.s); }
    assert.deepStrictEqual(bad, [], 'Branch 4 data visible through: ' + bad.join(', '));
  });
}
for (const TOK of ['tok-mgr', 'tok-hr']) test(`${TOK} (Branch 1): cannot change or delete Branch 4 rows`, async () => {
  const before = JSON.stringify([db.prepare('SELECT * FROM employees WHERE id=3').get(), db.prepare('SELECT * FROM leaves').all(), db.prepare('SELECT * FROM advances').all(), db.prepare('SELECT * FROM fix_requests').all(), db.prepare('SELECT * FROM payroll_items').all(), db.prepare('SELECT * FROM shifts WHERE id=50').get(), db.prepare('SELECT * FROM attendance_daily WHERE employee_id=3').all()]);
  const tries = [['PATCH', '/api/employees/3', { base_salary: 1 }], ['PATCH', '/api/employees/1', { branch_id: 2 }], ['DELETE', '/api/employees/3'],
    ['POST', '/api/employees', { name_ar: 'دخيل', branch_id: 2, base_salary: 5 }], ['PUT', '/api/employees/3/schedule', { days: [] }],
    ['POST', '/api/leaves/1/decide', { decision: 'approved' }], ['POST', '/api/leaves', { employee_id: 3, type: 'annual', from_date: '2026-12-05', to_date: '2026-12-06' }],
    ['POST', '/api/advances', { employee_id: 3, amount: 5, date: '2026-11-21' }], ['POST', '/api/adjustments', { employee_id: 3, kind: 'bonus', amount: 9999, date: '2026-11-21' }],
    ['POST', '/api/fix-requests/1/decide', { decision: 'approved' }], ['POST', '/api/attendance/fix', { employee_code: 'DEM-0003', date: '2026-11-25', punch_time: '10:00', type: 'out', reason: 'x' }],
    ['POST', '/api/attendance/void', { employee_code: 'DEM-0003', date: '2026-11-25' }], ['POST', '/api/attendance/punch', { employee_code: 'DEM-0003', type: 'in' }],
    ['PATCH', '/api/shifts/50', { name_ar: 'هاك' }], ['DELETE', '/api/shifts/50'], ['POST', '/api/shifts', { branch_id: 2, name_ar: 'دخيل', start_time: '1:00', end_time: '2:00' }],
    ['POST', '/api/payroll/run', { month: '2026-11', branch_id: 2 }], ['POST', '/api/payroll/runs/9/finalize', {}], ['PATCH', '/api/branches/2', { name_ar: 'هاك' }],
    ['POST', '/api/integrations/push-labor-cost', { branch_id: 2 }], ['POST', '/api/integrations/push-daily-labor', { branch_id: 2 }]];
  const out = [];
  for (const [m, p, b] of tries) { const r = await call(p, TOK, m, b); out.push(m + ' ' + p + ' -> ' + r.s); }
  const after = JSON.stringify([db.prepare('SELECT * FROM employees WHERE id=3').get(), db.prepare('SELECT * FROM leaves').all(), db.prepare('SELECT * FROM advances').all(), db.prepare('SELECT * FROM fix_requests').all(), db.prepare('SELECT * FROM payroll_items').all(), db.prepare('SELECT * FROM shifts WHERE id=50').get(), db.prepare('SELECT * FROM attendance_daily WHERE employee_id=3').all()]);
  const extra = db.prepare("SELECT count(*) n FROM employees WHERE branch_id=2").get().n + db.prepare("SELECT count(*) n FROM shifts WHERE branch_id=2").get().n + db.prepare("SELECT count(*) n FROM payroll_runs WHERE branch_id=2").get().n;
  console.log(out.join('\n'));
  assert.strictEqual(after, before, 'Branch 4 data changed by a Branch 1 manager');
  assert.ok(extra <= 3, 'Branch 1 manager created Branch 4 rows');
  assert.strictEqual(db.prepare('SELECT branch_id FROM employees WHERE id=1').get().branch_id, 1, 'Branch 1 employee moved to Branch 4');
});
