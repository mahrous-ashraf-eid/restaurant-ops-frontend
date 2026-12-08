'use strict';
/* General manager. Cross-branch isolation over real HTTP. A branch manager of Branch 1 (branch 1) must not read, change, delete,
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
mkUser(1, 'owner', 'owner', null, null); mkUser(3, 'b1-mgr', 'branch_manager', null, 1); mkUser(5, 'b1-hr', 'hr_manager', null, 1); mkUser(7, 'gm', 'general_manager', null, null); mkUser(8, 'gm-b', 'general_manager', null, 1);
mkUser(9, 'gm-both', 'general_manager', null, null);
db.prepare("UPDATE users SET branches='[1,2]' WHERE id=9").run(); // the general manager is branch-bound (v0.76); this one covers both branches
const mkSess = (t, u) => db.prepare(`INSERT INTO sessions (token, user_id, expires_at) VALUES (?,?,?)`).run(t, u, new Date(Date.now() + 3600e3).toISOString());
mkSess('tok-owner', 1); mkSess('tok-mgr', 3); mkSess('tok-hr', 5); mkSess('tok-gm', 7); mkSess('tok-gmb', 8); mkSess('tok-gmboth', 9);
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

const call2 = async (p, tok, method = 'GET', body) => { const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', Cookie: 'taqum_session=' + tok }, body: body ? JSON.stringify(body) : undefined }); return { s: r.status, t: await r.text() }; };
test('owner sees every branch (read)', async () => {
  const e = await call2('/api/employees', 'tok-owner'); assert.equal(e.s, 200); assert.ok(e.t.includes('موظف فرع ١') && e.t.includes(MARK), 'sees both branches');
  const m = await call2('/api/employees', 'tok-mgr'); assert.ok(!m.t.includes(MARK), 'branch manager still sees only Branch 1');
  const q2 = await call2('/api/attendance/daily?date=2026-11-25&branch_id=2', 'tok-owner'); assert.equal(q2.s, 200);
});
test('general manager sees exactly the branches assigned to the account (v0.76)', async () => {
  const both = await call2('/api/employees', 'tok-gmboth'); assert.equal(both.s, 200);
  assert.ok(both.t.includes('موظف فرع ١') && both.t.includes(MARK), 'assigned to both branches -> sees both');
  const one = await call2('/api/employees', 'tok-gmb'); assert.equal(one.s, 200);
  assert.ok(one.t.includes('موظف فرع ١') && !one.t.includes(MARK), 'assigned to Branch 1 only -> no Branch 4');
  const none = await call2('/api/employees', 'tok-gm'); assert.equal(none.s, 200);
  assert.ok(!none.t.includes(MARK) && !none.t.includes('موظف فرع ١'), 'assigned to no branch -> sees nothing');
  const q2 = await call2('/api/attendance/daily?date=2026-11-25&branch_id=2', 'tok-gmb'); assert.equal(q2.s, 200);
  assert.ok(!q2.t.includes(MARK) && !q2.t.includes('DEM-0003'), 'asking for another branch never returns its rows');
  const pay = await call2('/api/payroll/run', 'tok-gmb', 'POST', { month: '2026-10', branch_id: 2 }); assert.equal(pay.s, 403);
});
test('general manager is read-only by default', async () => {
  for (const [p, m, b] of [['/api/employees', 'POST', { name_ar: 'x', branch_id: 1 }], ['/api/employees/3', 'DELETE'], ['/api/advances', 'POST', { employee_id: 3, amount: 1, date: '2026-11-25', reason: 'x' }], ['/api/leaves/1/approve', 'POST', {}]]) {
    const r = await call2(p, 'tok-gm', m, b); assert.ok([403, 404, 405].includes(r.s), m + ' ' + p + ' -> ' + r.s);
  }
});
test('general manager cannot manage users or roles', async () => {
  for (const p of ['/api/users', '/api/roles']) { const r = await call2(p, 'tok-gm'); assert.ok([403, 404].includes(r.s), p + ' -> ' + r.s); }
});
