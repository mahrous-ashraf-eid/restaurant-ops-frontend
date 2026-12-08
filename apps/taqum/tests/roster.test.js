'use strict';
/* Weekly roster (v0.69): the dated week per branch, per-date cells, approved leave and
   availability conflicts, publishing, and the employee's own published week.
   Also checks that nothing old changed: the weekly pattern screen, the old /schedule
   payload and the old /employees/:id/schedule route keep working, and a roster cell
   never rewrites the weekly pattern. */
process.env.TAQUUM_DB = ':memory:';
const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { db } = require('../src/db');
const { seedRolePermissions } = require('../src/permissions');
const { seedPayrollSettings } = require('../src/payroll');
const { sessionMiddleware } = require('../src/auth');
seedRolePermissions(); seedPayrollSettings();

const WEEK = '2026-12-06';            // Sunday
const MON = '2026-12-07', TUE = '2026-12-08';

db.prepare(`INSERT INTO branches (id, code, name_ar) VALUES (1, 'B1', 'فرع ١'), (2, 'B3', 'فرع ٤')`).run();
db.prepare(`INSERT INTO employees (id, code, name_ar, branch_id, base_salary, status) VALUES
  (1, 'DEM-0001', 'سيد فرع ١', 1, 6000, 'active'),
  (2, 'DEM-0002', 'منى فرع ١', 1, 6000, 'active'),
  (3, 'DEM-0003', 'موظف منصورة', 2, 6000, 'active')`).run();
db.prepare(`INSERT INTO shifts (id, branch_id, name_ar, start_time, end_time) VALUES
  (10, 1, 'صباحية', '09:00', '17:00'), (50, 2, 'وردية فرع ٤', '09:00', '17:00')`).run();
// weekly pattern: employee 1 works Sunday+Monday, employee 2 works Tuesday
db.prepare(`INSERT INTO employee_shifts (employee_id, weekday, shift_id) VALUES (1,0,10),(1,1,10),(2,2,10)`).run();
// approved leave for employee 1 on Monday (a day he is scheduled), plus a pending one that must NOT count
db.prepare(`INSERT INTO leaves (employee_id, type, from_date, to_date, status) VALUES (1,'annual',?,?,'approved'), (2,'sick','2026-12-09','2026-12-09','pending')`).run(MON, MON);
// employee 2 says he cannot work Tuesday
db.prepare(`INSERT INTO employee_availability (employee_id, weekday, available, note) VALUES (2, 2, 0, 'جامعة')`).run();
db.prepare(`INSERT INTO holidays (date, name_ar) VALUES ('2026-12-10', 'عيد')`).run();

const mkUser = (id, username, role, employee_id, branch_id) =>
  db.prepare(`INSERT INTO users (id, username, password_hash, display_name, role, employee_id, branch_id, must_change, active, demo) VALUES (?,?,?,?,?,?,?,0,1,1)`)
    .run(id, username, 'x', username, role, employee_id, branch_id);
mkUser(1, 'owner', 'owner', null, null);
mkUser(5, 'b1-hr', 'hr_manager', null, 1);
mkUser(7, 'b1-mgr', 'branch_manager', null, 1);
mkUser(9, 'sayed', 'employee', 1, 1);
const mkSess = (t, u) => db.prepare(`INSERT INTO sessions (token, user_id, expires_at) VALUES (?,?,?)`).run(t, u, new Date(Date.now() + 3600e3).toISOString());
mkSess('tok-owner', 1); mkSess('tok-hr', 5); mkSess('tok-mgr', 7); mkSess('tok-emp', 9);

const app = express(); app.use(express.json()); app.use(sessionMiddleware);
app.use('/api/auth', require('../src/auth').router); app.use('/api', require('../src/routes').router);
app.use('/api', require('../src/import').router); app.use('/api', require('../src/system').router); app.use('/api', require('../src/problems').router);
let base, srv;
test.before(async () => { await new Promise(r => { srv = app.listen(0, () => { base = 'http://127.0.0.1:' + srv.address().port; r(); }); }); });
test.after(() => { srv.close(); });
const call = async (p, tok, method = 'GET', body) => {
  const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', Cookie: 'taqum_session=' + tok }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  let j = null; try { j = JSON.parse(t); } catch { /* not json */ }
  return { s: r.status, t, j };
};

test('the test week really starts on a Sunday', () => {
  assert.strictEqual(new Date(WEEK + 'T12:00:00Z').getUTCDay(), 0);
});

test('GET /roster: 7 dated days, branch employees only, draft by default', async () => {
  const r = await call('/api/roster?week_start=' + WEEK, 'tok-hr');
  assert.strictEqual(r.s, 200);
  assert.strictEqual(r.j.days.length, 7);
  assert.deepStrictEqual(r.j.days.map(d => d.date), ['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12']);
  assert.deepStrictEqual(r.j.employees.map(e => e.id).sort(), [1, 2], 'only branch 1 employees');
  assert.strictEqual(r.j.published.status, 'draft');
  const e1 = r.j.employees.find(e => e.id === 1);
  assert.strictEqual(e1.days[WEEK].shift.name_ar, 'صباحية');
  assert.strictEqual(e1.days[WEEK].source, 'pattern');
  assert.strictEqual(e1.days[TUE].shift, null, 'no pattern on Tuesday');
  assert.strictEqual(r.j.employees.find(e => e.id === 2).days[TUE].availability.available, false);
});

test('approved leave is shown and flagged; a pending leave is not', async () => {
  const r = await call('/api/roster?week_start=' + WEEK, 'tok-hr');
  const e1 = r.j.employees.find(e => e.id === 1);
  assert.strictEqual(e1.days[MON].leave.type, 'annual');
  assert.deepStrictEqual(e1.days[MON].conflicts, ['leave']);
  const e2 = r.j.employees.find(e => e.id === 2);
  assert.strictEqual(e2.days['2026-12-09'].leave, null, 'pending leave must not appear on the roster');
  assert.strictEqual(e1.days[WEEK].leave, null);
});

test('an unavailable weekday with a shift is flagged, without a shift it is not', async () => {
  const r = await call('/api/roster?week_start=' + WEEK, 'tok-hr');
  const e2 = r.j.employees.find(e => e.id === 2);
  assert.deepStrictEqual(e2.days[TUE].conflicts, ['unavailable']);
  assert.strictEqual(e2.days[WEEK].conflicts.length, 0);
});

test('holidays show on the day and never break the cell', async () => {
  const r = await call('/api/roster?week_start=' + WEEK, 'tok-hr');
  const e1 = r.j.employees.find(e => e.id === 1);
  assert.strictEqual(e1.days['2026-12-10'].holiday, 'عيد');
  assert.strictEqual(e1.days['2026-12-10'].shift, null);
});

test('a roster cell sets a per-date override and clearing it falls back to the weekly pattern', async () => {
  const set = await call('/api/roster/cell', 'tok-hr', 'PUT', { employee_id: 1, date: TUE, shift_id: 10 });
  assert.strictEqual(set.s, 200);
  let r = await call('/api/roster?week_start=' + WEEK, 'tok-hr');
  let e1 = r.j.employees.find(e => e.id === 1);
  assert.strictEqual(e1.days[TUE].shift.name_ar, 'صباحية');
  assert.strictEqual(e1.days[TUE].source, 'override');
  assert.strictEqual(db.prepare('SELECT COUNT(*) c FROM employee_shifts WHERE employee_id=1').get().c, 2, 'the weekly pattern is not rewritten');

  const clear = await call('/api/roster/cell', 'tok-hr', 'PUT', { employee_id: 1, date: TUE, shift_id: null });
  assert.strictEqual(clear.s, 200);
  r = await call('/api/roster?week_start=' + WEEK, 'tok-hr');
  e1 = r.j.employees.find(e => e.id === 1);
  assert.strictEqual(e1.days[TUE].shift, null, 'no pattern on Tuesday, so the cell is empty again');
  assert.strictEqual(e1.days[WEEK].shift.name_ar, 'صباحية', 'Sunday still comes from the pattern');
});

test('an override on a pattern day survives clearing back to the pattern', async () => {
  await call('/api/roster/cell', 'tok-hr', 'PUT', { employee_id: 1, date: WEEK, shift_id: 10 });
  let r = await call('/api/roster?week_start=' + WEEK, 'tok-hr');
  assert.strictEqual(r.j.employees.find(e => e.id === 1).days[WEEK].source, 'override');
  await call('/api/roster/cell', 'tok-hr', 'PUT', { employee_id: 1, date: WEEK, shift_id: null });
  r = await call('/api/roster?week_start=' + WEEK, 'tok-hr');
  const e1 = r.j.employees.find(e => e.id === 1);
  assert.strictEqual(e1.days[WEEK].source, 'pattern');
  assert.strictEqual(e1.days[WEEK].shift.name_ar, 'صباحية');
});

test('a shift from another branch is refused, a bad date is refused', async () => {
  const other = await call('/api/roster/cell', 'tok-hr', 'PUT', { employee_id: 1, date: TUE, shift_id: 50 });
  assert.strictEqual(other.s, 400);
  const bad = await call('/api/roster/cell', 'tok-hr', 'PUT', { employee_id: 1, date: 'x', shift_id: 10 });
  assert.strictEqual(bad.s, 400);
  const badWeek = await call('/api/roster?week_start=nope', 'tok-hr');
  assert.strictEqual(badWeek.s, 400);
});

test('publishing makes the week visible to the employee; a draft does not', async () => {
  let mine = await call('/api/me/roster?week_start=' + WEEK, 'tok-emp');
  assert.strictEqual(mine.s, 200);
  assert.strictEqual(mine.j.published.status, 'draft');
  assert.deepStrictEqual(mine.j.rows, {}, 'a draft week is not shown to the employee');

  const pub = await call('/api/roster/publish', 'tok-hr', 'POST', { week_start: WEEK, branch_id: 1 });
  assert.strictEqual(pub.s, 200);
  assert.strictEqual(pub.j.status, 'published');

  mine = await call('/api/me/roster?week_start=' + WEEK, 'tok-emp');
  assert.strictEqual(mine.j.published.status, 'published');
  assert.strictEqual(mine.j.rows[WEEK].shift.name_ar, 'صباحية');
  assert.strictEqual(mine.j.rows[MON].leave.type, 'annual');

  const roster = await call('/api/roster?week_start=' + WEEK, 'tok-hr');
  assert.strictEqual(roster.j.published.status, 'published');
  assert.ok(roster.j.published.published_at);
});

test('availability: saved, read back, and validated', async () => {
  const rows = [0, 1, 2, 3, 4, 5, 6].map(wd => ({ weekday: wd, available: wd !== 5, from_time: wd === 0 ? '09:00' : null, to_time: wd === 0 ? '17:00' : null, note: '' }));
  const put = await call('/api/employees/1/availability', 'tok-hr', 'PUT', { rows });
  assert.strictEqual(put.s, 200);
  const get = await call('/api/employees/1/availability', 'tok-hr');
  assert.strictEqual(get.j.rows.length, 7);
  assert.strictEqual(get.j.rows.find(r => r.weekday === 5).available, 0);
  assert.strictEqual(get.j.rows.find(r => r.weekday === 0).from_time, '09:00');

  const bad = await call('/api/employees/1/availability', 'tok-hr', 'PUT', { rows: [{ weekday: 0, available: true, from_time: '18:00', to_time: '09:00' }] });
  assert.strictEqual(bad.s, 400);
  const badDay = await call('/api/employees/1/availability', 'tok-hr', 'PUT', { rows: [{ weekday: 9, available: true }] });
  assert.strictEqual(badDay.s, 400);
});

test('an unavailable day that now has a shift becomes a conflict', async () => {
  // employee 2 is unavailable on Tuesday; give her a Tuesday shift through the roster
  await call('/api/roster/cell', 'tok-hr', 'PUT', { employee_id: 2, date: TUE, shift_id: 10 });
  const r = await call('/api/roster?week_start=' + WEEK, 'tok-hr');
  assert.ok(r.j.employees.find(e => e.id === 2).days[TUE].conflicts.includes('unavailable'));
  await call('/api/roster/cell', 'tok-hr', 'PUT', { employee_id: 2, date: TUE, shift_id: null });
});

test('branch isolation: Branch 1 HR cannot see, change or publish Branch 4', async () => {
  const list = await call('/api/roster?week_start=' + WEEK + '&branch_id=2', 'tok-hr');
  assert.strictEqual(list.s, 403);
  const cell = await call('/api/roster/cell', 'tok-hr', 'PUT', { employee_id: 3, date: WEEK, shift_id: 50 });
  assert.strictEqual(cell.s, 403);
  const pub = await call('/api/roster/publish', 'tok-hr', 'POST', { week_start: WEEK, branch_id: 2 });
  assert.strictEqual(pub.s, 403);
  const av = await call('/api/employees/3/availability', 'tok-hr', 'PUT', { rows: [{ weekday: 0, available: false }] });
  assert.strictEqual(av.s, 403);
  const avGet = await call('/api/employees/3/availability', 'tok-hr');
  assert.ok(!avGet.t.includes('جامعة'), 'no Branch 4 availability leaks');
});

test('permissions: view-only manager can read, employee cannot read the branch roster', async () => {
  const mgr = await call('/api/roster?week_start=' + WEEK, 'tok-mgr');
  assert.strictEqual(mgr.s, 200);
  const mgrCell = await call('/api/roster/cell', 'tok-mgr', 'PUT', { employee_id: 1, date: TUE, shift_id: 10 });
  assert.strictEqual(mgrCell.s, 403);
  const mgrPub = await call('/api/roster/publish', 'tok-mgr', 'POST', { week_start: WEEK, branch_id: 1 });
  assert.strictEqual(mgrPub.s, 403);
  const emp = await call('/api/roster?week_start=' + WEEK, 'tok-emp');
  assert.strictEqual(emp.s, 403);
});

test('an employee sees only his own row in /me/roster', async () => {
  const mine = await call('/api/me/roster?week_start=' + WEEK, 'tok-emp');
  assert.strictEqual(mine.s, 200);
  assert.strictEqual(mine.j.rows[WEEK].shift.name_ar, 'صباحية');
  assert.ok(!mine.t.includes('منى فرع ١'), 'a colleague is never in my week');
});

test('old behaviour unchanged: /schedule and the weekly pattern route still work as before', async () => {
  const sc = await call('/api/schedule', 'tok-hr');
  assert.strictEqual(sc.s, 200);
  assert.ok(Array.isArray(sc.j.employees) && Array.isArray(sc.j.cells));
  assert.strictEqual(sc.j.cells.filter(c => c.employee_id === 1).length, 2);

  const put = await call('/api/employees/2/schedule', 'tok-hr', 'PUT', { weekday: 3, shift_id: 10 });
  assert.strictEqual(put.s, 200);
  assert.strictEqual(db.prepare('SELECT shift_id FROM employee_shifts WHERE employee_id=2 AND weekday=3').get().shift_id, 10);
  await call('/api/employees/2/schedule', 'tok-hr', 'PUT', { weekday: 3, shift_id: null });
  assert.strictEqual(db.prepare('SELECT COUNT(*) c FROM employee_shifts WHERE employee_id=2 AND weekday=3').get().c, 0);
});

test('the new tables are in the backup payload', async () => {
  const b = await call('/api/backup', 'tok-owner');
  assert.strictEqual(b.s, 200);
  assert.ok(Array.isArray(b.j.tables.employee_availability), 'employee_availability in backup');
  assert.ok(Array.isArray(b.j.tables.roster_weeks), 'roster_weeks in backup');
  assert.ok(b.j.tables.roster_weeks.some(w => w.week_start === WEEK && w.status === 'published'));
});

test('restore round-trip keeps availability and published weeks', async () => {
  const b = await call('/api/backup', 'tok-owner');
  const rest = await call('/api/backup/restore', 'tok-owner', 'POST', { backup: b.j });
  assert.strictEqual(rest.s, 200);
  // a restore drops every session on purpose, so sign the users in again before reading
  mkSess('tok-owner', 1); mkSess('tok-hr', 5); mkSess('tok-mgr', 7); mkSess('tok-emp', 9);
  const r = await call('/api/roster?week_start=' + WEEK, 'tok-hr');
  assert.strictEqual(r.j.published.status, 'published');
  assert.strictEqual(r.j.employees.find(e => e.id === 2).days[TUE].availability.available, false);
});
