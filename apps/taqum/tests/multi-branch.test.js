'use strict';
/* v0.76: the branch set (users.branches). Only the owner and admin see every branch; every other role - the general
   manager included - is bound to the branches assigned to the account, and a restricted account needs at least one.
   Real HTTP over an in-memory database. */
process.env.TAQUUM_DB = ':memory:';
const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { db } = require('../src/db');
const { seedRolePermissions, branchIds, branchesOf } = require('../src/permissions');
const { seedPayrollSettings } = require('../src/payroll');
const { sessionMiddleware } = require('../src/auth');
const { todayCairo } = require('../src/util');
seedRolePermissions(); seedPayrollSettings();
db.prepare(`INSERT INTO branches (id, code, name_ar) VALUES (1,'B1','فرع ١'),(2,'B3','فرع ٤'),(3,'B2','فرع ٢')`).run();
db.prepare(`INSERT INTO employees (id, code, name_ar, branch_id, base_salary, status) VALUES
  (1,'DEM-0001','أحمد فرع ١',1,6000,'active'),(2,'DEM-0002','سارة منصورة',2,7000,'active'),(3,'DEM-0003','محمود فرع ٢',3,8000,'active')`).run();
const mkUser = (id, username, role, branch_id, branches) => db.prepare(`INSERT INTO users (id, username, password_hash, display_name, role, employee_id, branch_id, branches, must_change, active, demo) VALUES (?,?,'x',?,?,NULL,?,?,0,1,1)`).run(id, username, username, role, branch_id, branches || '');
mkUser(1, 'owner', 'owner', null, null);
mkUser(2, 'gm-two', 'general_manager', 1, '[1,2]');
mkUser(3, 'gm-one', 'general_manager', 1, '');
mkUser(4, 'gm-none', 'general_manager', null, '');
mkUser(5, 'hr-two', 'hr_manager', 2, '[2,3]');
mkUser(6, 'bm-b1', 'branch_manager', null, '[1]');
const mkSess = (t, u) => db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?,?,?)').run(t, u, new Date(Date.now() + 3600e3).toISOString());
[['t-owner', 1], ['t-gm2', 2], ['t-gm1', 3], ['t-gmn', 4], ['t-hr', 5], ['t-bm', 6]].forEach(([t, u]) => mkSess(t, u));
const today = todayCairo();
db.prepare(`INSERT INTO attendance_daily (employee_id, date, status, branch_id) VALUES (1,?, 'present', 1), (2,?, 'present', 2), (3,?, 'absent', 3)`).run(today, today, today);
const app = express(); app.use(express.json()); app.use(sessionMiddleware);
app.use('/api/auth', require('../src/auth').router);
app.use('/api', require('../src/routes').router);
app.use('/api', require('../src/assistant').router);
let base, srv;
test.before(async () => { await new Promise(r => { srv = app.listen(0, () => { base = 'http://127.0.0.1:' + srv.address().port; r(); }); }); });
test.after(() => srv.close());
const call = async (p, tok, method = 'GET', body) => {
  const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', Cookie: 'taqum_session=' + tok }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* csv */ }
  return { s: r.status, t, j };
};

test('branchIds: owner and admin see every branch, everyone else the assigned set', () => {
  const u = (role, branch_id, branches) => ({ role, branch_id, branches });
  assert.equal(branchIds(u('owner', null, '')), null);
  assert.equal(branchIds(u('admin', null, '')), null);
  assert.deepEqual(branchIds(u('general_manager', null, '[2,3]')), [2, 3]);
  assert.deepEqual(branchIds(u('general_manager', 1, '')), [1], 'a single branch_id still works after the migration');
  assert.deepEqual(branchIds(u('hr_manager', null, '')), [], 'an account with no branch sees nothing');
  assert.deepEqual(branchesOf('[1,2]'), [1, 2]);
  assert.deepEqual(branchesOf('3'), [3]);
  assert.equal(branchesOf(''), null);
});

test('/me carries the branch set for the scope chip', async () => {
  const me = (await call('/api/auth/me', 't-gm2')).j;
  assert.equal(me.all_branches, false);
  assert.deepEqual(me.branches.map(b => b.id), [1, 2]);
  assert.equal(me.branch.id, 1, 'the primary branch is the first of the set');
  const own = (await call('/api/auth/me', 't-owner')).j;
  assert.equal(own.all_branches, true);
  assert.deepEqual(own.branches, []);
});

test('employees, attendance and payroll follow the assigned branches', async () => {
  const two = (await call('/api/employees', 't-gm2')).j.employees.map(e => e.code);
  assert.deepEqual(two, ['DEM-0001', 'DEM-0002']);
  const one = (await call('/api/employees', 't-gm1')).j.employees.map(e => e.code);
  assert.deepEqual(one, ['DEM-0001']);
  const none = (await call('/api/employees', 't-gmn')).j.employees;
  assert.deepEqual(none, [], 'no branch assigned -> no employees at all');
  const all = (await call('/api/employees', 't-owner')).j.employees.map(e => e.code);
  assert.deepEqual(all, ['DEM-0001', 'DEM-0002', 'DEM-0003']);
  const hr = (await call('/api/employees', 't-hr')).j.employees.map(e => e.code);
  assert.deepEqual(hr, ['DEM-0002', 'DEM-0003']);
  const bm = (await call('/api/employees', 't-bm')).j.employees.map(e => e.code);
  assert.deepEqual(bm, ['DEM-0001'], 'a branch manager bound through branches[] only');
});

test('a bound account cannot read or write another branch', async () => {
  assert.equal((await call('/api/employees/3', 't-gm2')).s, 403);
  assert.equal((await call('/api/employees/1', 't-hr')).s, 403);
  assert.equal((await call('/api/employees/1', 't-gm2')).s, 200);
  // advances: hr-two holds branches 2 and 3
  assert.equal((await call('/api/advances', 't-hr', 'POST', { employee_id: 1, amount: 100, reason: 'x' })).s, 403);
  assert.equal((await call('/api/advances', 't-hr', 'POST', { employee_id: 2, amount: 100, reason: 'x' })).s, 200);
  // QR kiosk: only a branch of your own (the HR account holds branches 2 and 3 and the kiosk permission)
  assert.equal((await call('/api/qr-punch/token?branch_id=2', 't-hr')).s, 200);
  assert.equal((await call('/api/qr-punch/token?branch_id=1', 't-hr')).s, 403);
});

test('exports and payroll runs never carry a branch outside the set', async () => {
  const csv = await call('/api/attendance/export.csv?from=' + today + '&to=' + today + '&type=daily', 't-gm2');
  assert.equal(csv.s, 200);
  assert.ok(csv.t.includes('DEM-0001') && csv.t.includes('DEM-0002'), 'own branches are in the export');
  assert.ok(!csv.t.includes('DEM-0003'), 'the third branch is not');
  const ok = await call('/api/payroll/run', 't-hr', 'POST', { month: '2026-10', branch_id: 3 });
  assert.equal(ok.s, 200, JSON.stringify(ok.j));
  assert.equal(db.prepare('SELECT branch_id FROM payroll_runs WHERE id=?').get(ok.j.run_id).branch_id, 3, 'the run belongs to the asked branch');
  const no = await call('/api/payroll/run', 't-hr', 'POST', { month: '2026-10', branch_id: 1 });
  assert.equal(no.s, 403);
});

test('creating a restricted account needs a branch; the owner and admin roles never carry one', async () => {
  const missing = await call('/api/users', 't-owner', 'POST', { username: 'hr-nobranch', password: 'Passw0rd-123', role: 'hr_manager' });
  assert.equal(missing.s, 400);
  assert.equal(missing.j.error, 'branch_required');
  const multi = await call('/api/users', 't-owner', 'POST', { username: 'hr-new', password: 'Passw0rd-123', role: 'hr_manager', branches: [2, 3] });
  assert.equal(multi.s, 200, JSON.stringify(multi.j));
  const row = db.prepare("SELECT branch_id, branches FROM users WHERE username='hr-new'").get();
  assert.deepEqual(JSON.parse(row.branches), [2, 3]);
  assert.equal(row.branch_id, 2, 'the primary branch is the first of the set');
  const single = await call('/api/users', 't-owner', 'POST', { username: 'bm-new', password: 'Passw0rd-123', role: 'branch_manager', branch_id: 1 });
  assert.equal(single.s, 200);
  assert.deepEqual(JSON.parse(db.prepare("SELECT branches FROM users WHERE username='bm-new'").get().branches), [1]);
  const own = await call('/api/users', 't-owner', 'POST', { username: 'admin-new', password: 'Passw0rd-123', role: 'admin', branches: [1, 2] });
  assert.equal(own.s, 200);
  assert.equal(db.prepare("SELECT branches FROM users WHERE username='admin-new'").get().branches, '', 'an admin role is never branch-bound');
});

test('the owner widens or narrows a general manager from the users screen', async () => {
  assert.equal((await call('/api/users/3', 't-owner', 'PATCH', { branches: [1, 2, 3] })).s, 200);
  const wide = (await call('/api/employees', 't-gm1')).j.employees.map(e => e.code);
  assert.deepEqual(wide, ['DEM-0001', 'DEM-0002', 'DEM-0003']);
  assert.equal((await call('/api/users/3', 't-owner', 'PATCH', { branches: [2] })).s, 200);
  const narrow = (await call('/api/employees', 't-gm1')).j.employees.map(e => e.code);
  assert.deepEqual(narrow, ['DEM-0002']);
  assert.equal((await call('/api/users/3', 't-owner', 'PATCH', { branches: [] })).s, 400, 'a restricted account cannot be left with no branch');
  assert.equal((await call('/api/users/4', 't-owner', 'PATCH', { role: 'employee' })).s, 400, 'changing to a restricted role with no branch is refused');
});

test('a branch-bound account lists only the users of its own branches', async () => {
  const owner = (await call('/api/users', 't-owner')).j.users;
  assert.equal(owner.length, 9);
  const hr = (await call('/api/users', 't-hr')).j.users;
  assert.ok(hr.every(u => u.branches.some(id => [2, 3].includes(id))), 'no user outside branches 2 and 3');
  assert.ok(hr.some(u => u.username === 'gm-two') && !hr.some(u => u.username === 'bm-b1'));
});

test('the assistant answers inside the branch set', async () => {
  const two = (await call('/api/assistant', 't-gm2', 'POST', { q: 'عدد الموظفين' })).j.answer;
  assert.ok(two.includes('2'), two);
  const all = (await call('/api/assistant', 't-owner', 'POST', { q: 'عدد الموظفين' })).j.answer;
  assert.ok(all.includes('3'), all);
  const denied = (await call('/api/assistant', 't-gmn', 'POST', { q: 'عدد الموظفين' })).j.answer;
  assert.ok(denied.includes('0'), denied);
  const other = (await call('/api/assistant', 't-gm2', 'POST', { q: 'مين حاضر في فرع ٢' })).j.answer;
  assert.ok(other.includes('نطاقك'), other);
});
