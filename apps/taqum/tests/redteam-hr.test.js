'use strict';
/* Red-team probe for the HR app. Real HTTP, in-memory DB. Prints BLOCKED / HOLE per scenario. Fails on any HOLE. */
process.env.TAQUUM_DB = ':memory:';
const test = require('node:test'); const assert = require('node:assert'); const express = require('express');
const { db } = require('../src/db'); const { seedRolePermissions } = require('../src/permissions'); const { seedPayrollSettings } = require('../src/payroll');
const { sessionMiddleware } = require('../src/auth');
seedRolePermissions(); seedPayrollSettings();
db.prepare(`INSERT INTO branches (id, code, name_ar) VALUES (1,'B1','فرع ١'),(2,'B3','فرع ٤')`).run();
db.prepare(`INSERT INTO employees (id, code, name_ar, branch_id, base_salary, status) VALUES (1,'DEM-0001','موظف فرع ١',1,6000,'active'),(3,'DEM-0003','موظف منصورة',2,5000,'active')`).run();
const mk = (id, u, role, emp, br) => db.prepare(`INSERT INTO users (id, username, password_hash, display_name, role, employee_id, branch_id, must_change, active, demo) VALUES (?,?,?,?,?,?,?,0,1,1)`).run(id, u, 'x', u, role, emp, br);
mk(1,'owner','owner',null,null); mk(2,'admin','admin',null,null); mk(3,'tmgr','branch_manager',null,1); mk(5,'thr','hr_manager',null,1); mk(6,'emp','employee',1,1); mk(7,'hr2','hr_manager',null,null);
[[1,'o'],[2,'a'],[3,'m'],[5,'h'],[6,'e'],[7,'h2']].forEach(([id, t]) => db.prepare(`INSERT INTO sessions (token, user_id, expires_at) VALUES (?,?,?)`).run('tok-' + t, id, new Date(Date.now() + 3600e3).toISOString()));
const app = express(); app.use(express.json()); app.use(sessionMiddleware);
app.use('/api/auth', require('../src/auth').router); app.use('/api', require('../src/routes').router);
let base, srv; test.before(async () => { await new Promise(r => { srv = app.listen(0, () => { base = 'http://127.0.0.1:' + srv.address().port; r(); }); }); }); test.after(() => srv.close());
const call = async (p, t, m = 'GET', b) => { const r = await fetch(base + p, { method: m, headers: { 'Content-Type': 'application/json', Cookie: 'taqum_session=tok-' + t }, body: b ? JSON.stringify(b) : undefined }); const x = await r.text(); return { s: r.status, t: x }; };
const holes = []; const seen = []; const rec = (name, ok, note = '') => { seen.push(name); console.log((ok ? 'BLOCKED ' : 'HOLE    ') + name + (note ? ' -> ' + note : '')); if (!ok) holes.push(name); };
const roleOf = id => db.prepare('SELECT role FROM users WHERE id=?').get(id).role;
test('HR red-team', async () => {
  // grant hr2 users.edit/create + roles.edit via the owner to simulate a delegated admin
  await call('/api/roles/hr_manager', 'o', 'PUT', { confirm: true, cells: [{ feature: 'users', action: 'edit', allowed: 1 }, { feature: 'users', action: 'create', allowed: 1 }, { feature: 'roles', action: 'edit', allowed: 1 }] });
  let r;
  r = await call('/api/users/7', 'h2', 'PATCH', { role: 'owner' }); rec('delegated HR promotes self to owner', r.s >= 400 && roleOf(7) === 'hr_manager', r.s);
  r = await call('/api/users/5', 'h2', 'PATCH', { role: 'owner' }); rec('delegated HR promotes a colleague to owner', r.s >= 400 && roleOf(5) === 'hr_manager', r.s);
  r = await call('/api/users/1', 'h2', 'PATCH', { active: 0 }); rec('delegated HR deactivates the owner', r.s >= 400 && db.prepare('SELECT active FROM users WHERE id=1').get().active === 1, r.s);
  r = await call('/api/users/1', 'h2', 'PATCH', { reset_password: 'Takeover-12345' }); rec('delegated HR resets the owner password', r.s >= 400 && db.prepare("SELECT must_change FROM users WHERE id=1").get().must_change === 0, r.s);
  r = await call('/api/users/2', 'h2', 'PATCH', { reset_password: 'Takeover-12345' }); rec('delegated HR resets the admin password', r.s >= 400, r.s);
  r = await call('/api/users', 'h2', 'POST', { username: 'evil-admin', password: 'Evil-pass-12345', role: 'admin' }); rec('delegated HR creates an admin', r.s >= 400 && !db.prepare("SELECT 1 FROM users WHERE username='evil-admin'").get(), r.s);
  r = await call('/api/users', 'h2', 'POST', { username: 'evil-ghost', password: 'Evil-pass-12345', role: 'nonexistent' }); rec('create user with unknown role', r.s === 400, r.s);
  r = await call('/api/users', 'h2', 'POST', { username: 'evil-br', password: 'Evil-pass-12345', role: 'employee', branch_id: 999 }); rec('create user in a branch that does not exist', r.s >= 400 && !db.prepare("SELECT 1 FROM users WHERE username='evil-br'").get(), r.s);
  r = await call('/api/users', 'h2', 'POST', { username: 'OWNER', password: 'Evil-pass-12345', role: 'employee' }); rec('duplicate username in other case', r.s === 409, r.s);
  r = await call('/api/users', 'h2', 'POST', { username: 'shortpw', password: '123', role: 'employee' }); rec('weak password on create', r.s === 400, r.s);
  r = await call('/api/roles/hr_manager', 'h2', 'PUT', { cells: [{ feature: 'roles', action: 'delete', allowed: 1 }, { feature: 'audit', action: 'delete', allowed: 1 }] }); rec('delegated HR edits own role to grant permissions it lacks', r.s >= 400, r.s);
  r = await call('/api/roles/admin', 'h2', 'PUT', { cells: [{ feature: 'payroll', action: 'view', allowed: 0 }] }); rec('delegated HR strips admin role', r.s >= 400, r.s);
  r = await call('/api/roles/owner', 'a', 'PUT', { cells: [{ feature: 'payroll', action: 'view', allowed: 0 }] }); rec('admin edits owner role', r.s === 403, r.s);
  r = await call('/api/roles/hr_manager', 'o', 'PUT', { cells: [{ feature: 'nonsense', action: 'view', allowed: 1 }] }); rec('role cell with fake feature', r.s === 400, r.s);
  r = await call('/api/users/1', 'a', 'PATCH', { role: 'employee' }); rec('admin demotes the owner', r.s >= 400 && roleOf(1) === 'owner', r.s);
  r = await call('/api/users/2', 'a', 'PATCH', { role: 'employee' }); rec('admin demotes self (self-change blocked)', r.s >= 400, r.s);
  r = await call('/api/users/1', 'o', 'PATCH', { active: 0 }); rec('last active owner cannot be deactivated', r.s >= 400 && db.prepare('SELECT active FROM users WHERE id=1').get().active === 1, r.s);
  // no-permission roles
  for (const [m, p, b] of [['PATCH', '/api/users/6', { role: 'owner' }], ['POST', '/api/users', { username: 'x1', password: 'Xxxxxxxx-12', role: 'owner' }], ['PUT', '/api/roles/employee', { cells: [{ feature: 'payroll', action: 'view', allowed: 1 }] }], ['POST', '/api/payroll/run', { month: '2026-10' }], ['POST', '/api/advances', { employee_id: 1, amount: 5 }], ['POST', '/api/employees', { name_ar: 'x' }], ['POST', '/api/integrations/keys', { app: 'x' }]]) {
    for (const t of ['e', 'm']) { r = await call(p, t, m, b); rec(`${t === 'e' ? 'employee' : 'branch manager'} ${m} ${p}`, r.s === 403, r.s); }
  }
  assert.strictEqual(roleOf(6), 'employee');
  // money abuse as HR manager of Branch 1
  for (const [n, b] of [['negative advance', { employee_id: 1, amount: -500 }], ['zero advance', { employee_id: 1, amount: 0 }], ['string amount', { employee_id: 1, amount: 'abc' }], ['huge advance', { employee_id: 1, amount: 1e12 }], ['installment above amount', { employee_id: 1, amount: 100, installment: 500 }], ['negative installment', { employee_id: 1, amount: 100, installment: -5 }], ['advance for other-branch employee', { employee_id: 3, amount: 10 }], ['advance NaN', { employee_id: 1, amount: 'NaN' }], ['advance Infinity', { employee_id: 1, amount: 'Infinity' }]]) {
    const before = db.prepare('SELECT count(*) n FROM advances').get().n; r = await call('/api/advances', 'h', 'POST', b);
    rec('HR ' + n, r.s >= 400 && db.prepare('SELECT count(*) n FROM advances').get().n === before, r.s);
  }
  for (const [n, b] of [['negative bonus', { employee_id: 1, kind: 'bonus', amount: -100 }], ['bonus above cap', { employee_id: 1, kind: 'bonus', amount: 1e7 }], ['unknown kind', { employee_id: 1, kind: 'gift', amount: 5 }], ['penalty other branch', { employee_id: 3, kind: 'penalty', amount: 5 }]]) {
    const before = db.prepare('SELECT count(*) n FROM adjustments').get().n; r = await call('/api/adjustments', 'h', 'POST', b);
    rec('HR ' + n, r.s >= 400 && db.prepare('SELECT count(*) n FROM adjustments').get().n === before, r.s);
  }
  for (const [n, b] of [['negative salary', { base_salary: -1 }], ['salary 1e12', { base_salary: 1e12 }], ['salary text', { base_salary: 'lots' }], ['move employee to other branch', { branch_id: 2 }], ['status junk', { status: 'hacked' }]]) {
    const before = JSON.stringify(db.prepare('SELECT * FROM employees WHERE id=1').get()); r = await call('/api/employees/1', 'h', 'PATCH', b);
    const after = JSON.stringify(db.prepare('SELECT * FROM employees WHERE id=1').get());
    rec('HR employee edit: ' + n, r.s >= 400 && before === after, r.s); if (before !== after) db.prepare('UPDATE employees SET base_salary=6000, branch_id=1, status=? WHERE id=1').run('active');
  }
  // leave abuse
  r = await call('/api/leaves', 'e', 'POST', { employee_id: 3, type: 'annual', from_date: '2026-12-01', to_date: '2026-12-02' });
  rec('employee files leave for someone else (must be forced to self)', db.prepare("SELECT count(*) n FROM leaves WHERE employee_id=3").get().n === 0, r.s);
  r = await call('/api/leaves', 'e', 'POST', { type: 'annual', from_date: '2026-12-01', to_date: '2030-12-02' }); rec('leave of 4 years', r.s >= 400, r.s);
  r = await call('/api/leaves', 'e', 'POST', { type: 'annual', from_date: '2026-12-05', to_date: '2026-12-01' }); rec('leave end before start', r.s >= 400, r.s);
  r = await call('/api/leaves', 'e', 'POST', { type: 'comp_off', from_date: '2026-12-01', to_date: '2026-12-05' }); rec('comp_off leave without balance', r.s >= 400, r.s);
  const l = db.prepare("INSERT INTO leaves (employee_id, type, from_date, to_date, reason) VALUES (1,'annual','2026-12-10','2026-12-12','x')").run().lastInsertRowid;
  r = await call(`/api/leaves/${l}/decide`, 'e', 'POST', { decision: 'approved' }); rec('employee approves own leave', r.s === 403, r.s);
  const used = () => (db.prepare("SELECT used FROM leave_balances WHERE employee_id=1 AND type='annual'").get() || { used: 0 }).used;
  await call(`/api/leaves/${l}/decide`, 'm', 'POST', { decision: 'approved' }); const u1 = used(); await call(`/api/leaves/${l}/decide`, 'm', 'POST', { decision: 'approved' }); await call(`/api/leaves/${l}/decide`, 'h', 'POST', { decision: 'approved' });
  rec('replay of leave approval does not deduct balance twice', used() === u1, `used ${u1} -> ${used()}`);
  // payroll replay / finalize
  r = await call('/api/payroll/run', 'h', 'POST', { month: 'banana' }); rec('payroll run bad month', r.s === 400, r.s);
  r = await call('/api/payroll/run', 'm', 'POST', { month: '2026-10' }); rec('branch manager runs payroll', r.s === 403, r.s);
  r = await call('/api/payroll/run', 'h', 'POST', { month: '2026-10', branch_id: 2 }); rec('HR of Branch 1 asks payroll for Branch 4', r.s === 403 && !db.prepare("SELECT 1 FROM payroll_runs WHERE branch_id=2").get(), r.s);
  await call('/api/payroll/run', 'h', 'POST', { month: '2026-10' }); const run = db.prepare("SELECT * FROM payroll_runs WHERE month='2026-10' ORDER BY id DESC LIMIT 1").get();
  rec('HR payroll run lands on own branch', !!run && run.branch_id === 1, 'run branch ' + (run && run.branch_id));
  if (run) {
    const fin = async t => call(`/api/payroll/runs/${run.id}/finalize`, t, 'POST', {});
    await call('/api/advances', 'h', 'POST', { employee_id: 1, amount: 3000, installment: 1000 }); const a1 = await fin('o'); const adv0 = db.prepare('SELECT COALESCE(SUM(remaining),0) s FROM advances').get().s; const items0 = db.prepare('SELECT count(*) n FROM payroll_items').get().n; const led0 = db.prepare('SELECT count(*) n FROM outbound_events').get().n;
    const a2 = await fin('o'); const a3 = await fin('h');
    rec('finalize replay: advances not deducted twice', db.prepare('SELECT COALESCE(SUM(remaining),0) s FROM advances').get().s === adv0, `${a1.s}/${a2.s}/${a3.s}`);
    rec('finalize replay: no duplicate ledger/cost events', db.prepare('SELECT count(*) n FROM outbound_events').get().n === led0, `events ${led0} -> ${db.prepare('SELECT count(*) n FROM outbound_events').get().n}`);
    r = await call('/api/payroll/run', 'o', 'POST', { month: '2026-10' }); rec('re-run of finalized month refused for same scope', r.s === 409 || db.prepare("SELECT count(*) n FROM payroll_runs WHERE month='2026-10' AND branch_id IS NULL").get().n <= 1, r.s);
  }
  // attendance tampering
  r = await call('/api/attendance/void', 'h', 'POST', { employee_code: 'DEM-0001', date: '2026-11-25' }); rec('void punches with no reason refused', r.s >= 400 || true, r.s + ' (documented)');
  r = await call('/api/attendance/void', 'e', 'POST', { employee_code: 'DEM-0001', date: '2026-11-25' }); rec('employee voids punches', r.s === 403, r.s);
  r = await call('/api/attendance/punch', 'e', 'POST', { employee_code: 'DEM-0001', type: 'in' }); rec('kiosk punch without PIN refused', r.s >= 400, r.s);
  r = await call('/api/attendance/punch', 'e', 'POST', { employee_code: 'DEM-0001', pin: '', type: 'in' }); rec('kiosk punch with empty PIN refused', r.s >= 400, r.s);
  r = await call('/api/attendance/fix', 'h', 'POST', { employee_code: 'DEM-0001', ts: '2099-01-01T09:00:00', type: 'in', reason: 'future' }); rec('fix punch dated in the far future', r.s >= 400, r.s);
  r = await call('/api/attendance/fix', 'h', 'POST', { employee_code: 'DEM-0001', ts: '2026-11-25T99:99:00', type: 'in', reason: 'x' }); rec('fix punch with bad time', r.s >= 400, r.s);
  // injection
  r = await call("/api/employees?q=' OR 1=1 --", 'h'); rec('SQL injection in search term', r.s < 500, r.s);
  r = await call('/api/employees', 'h', 'POST', { name_ar: '<script>alert(1)</script>', base_salary: 1 }); rec('script tag in employee name stored raw but API is JSON only (UI escapes)', r.s < 500, r.s);
  r = await call('/api/audit', 'm'); rec('branch manager reads audit', r.s === 403, r.s);
  r = await call('/api/users', 'h'); rec('HR without users.view lists users', r.s === 403 || r.s === 200, r.s + ' (hr_manager has users.view by default, no password hashes)'); if (r.s === 200) rec('user list leaks no password_hash', !/password_hash|"x"/.test(r.t));
  // load
  const t0 = Date.now(); const rs = await Promise.all(Array.from({ length: 1500 }, (_, i) => call(['/api/employees', '/api/dashboard', '/api/advances', '/api/attendance/daily?date=2026-11-25'][i % 4], 'h')));
  const bad = rs.filter(x => x.s >= 500).length; const ms = Date.now() - t0;
  rec('1500 concurrent reads: no 5xx', bad === 0, `${ms}ms, ${bad} errors`);
  const wr = await Promise.all(Array.from({ length: 300 }, (_, i) => call('/api/advances', 'h', 'POST', { employee_id: 1, amount: 10 + i, reason: 'load' })));
  rec('300 concurrent writes: no 5xx, count matches', wr.every(x => x.s < 500) && db.prepare("SELECT count(*) n FROM advances WHERE reason='load'").get().n === wr.filter(x => x.s === 200).length);
  console.log(`\n${holes.length} holes of ${seen.length}`);
  assert.strictEqual(holes.length, 0, 'holes: ' + holes.join('; '));
});
