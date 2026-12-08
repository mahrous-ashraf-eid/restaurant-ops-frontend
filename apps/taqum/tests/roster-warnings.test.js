'use strict';
/* Roster warnings (v0.70): weekly hours over 48 and rest under 11 hours between two days.
   Advisory only — the test proves the roster read writes nothing and that the numbers used by
   attendance and payroll are untouched. */
process.env.TAQUUM_DB = ':memory:';
const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { db } = require('../src/db');
const { seedRolePermissions } = require('../src/permissions');
const { seedPayrollSettings } = require('../src/payroll');
const { sessionMiddleware } = require('../src/auth');
seedRolePermissions(); seedPayrollSettings();

const WEEK = '2026-12-06';           // Sunday
const MON = '2026-12-07', TUE = '2026-12-08';

db.prepare(`INSERT INTO branches (id, code, name_ar) VALUES (1, 'B1', 'فرع ١')`).run();
db.prepare(`INSERT INTO employees (id, code, name_ar, branch_id, base_salary, status) VALUES
  (1, 'DEM-0001', 'ستة أيام تسع ساعات', 1, 6000, 'active'),
  (2, 'DEM-0002', 'راحة قصيرة', 1, 6000, 'active'),
  (3, 'DEM-0003', 'جدول عادي', 1, 6000, 'active')`).run();
db.prepare(`INSERT INTO shifts (id, branch_id, name_ar, start_time, end_time) VALUES
  (1, 1, 'تسع ساعات', '09:00', '18:00'),
  (2, 1, 'متأخرة', '14:00', '22:00'),
  (3, 1, 'مبكرة', '06:00', '14:00')`).run();
// employee 1: 6 days x 9h = 54h in the week
db.prepare(`INSERT INTO employee_shifts (employee_id, weekday, shift_id) VALUES
  (1,0,1),(1,1,1),(1,2,1),(1,3,1),(1,4,1),(1,5,1)`).run();
// employee 2: Monday 14:00-22:00 then Tuesday 06:00-14:00 => only 8h rest
db.prepare(`INSERT INTO employee_shifts (employee_id, weekday, shift_id) VALUES (2,1,2),(2,2,3)`).run();
// employee 3: one 9h day, nothing to warn about
db.prepare(`INSERT INTO employee_shifts (employee_id, weekday, shift_id) VALUES (3,1,1)`).run();

const mkUser = (id, username, role, branch_id) =>
  db.prepare(`INSERT INTO users (id, username, password_hash, display_name, role, employee_id, branch_id, must_change, active, demo) VALUES (?,?,?,?,?,NULL,?,0,1,1)`)
    .run(id, username, 'x', username, role, branch_id);
mkUser(1, 'owner', 'owner', null); mkUser(5, 'b1-hr', 'hr_manager', 1);
db.prepare(`INSERT INTO sessions (token, user_id, expires_at) VALUES ('tok-owner',1,?),('tok-hr',5,?)`)
  .run(new Date(Date.now() + 3600e3).toISOString(), new Date(Date.now() + 3600e3).toISOString());

const app = express(); app.use(express.json()); app.use(sessionMiddleware);
app.use('/api/auth', require('../src/auth').router); app.use('/api', require('../src/routes').router);
let base, srv;
test.before(async () => { await new Promise(r => { srv = app.listen(0, () => { base = 'http://127.0.0.1:' + srv.address().port; r(); }); }); });
test.after(() => { srv.close(); });
const call = async (p, tok, method = 'GET', body) => {
  const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', Cookie: 'taqum_session=' + tok }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  let j = null; try { j = JSON.parse(t); } catch { /* not json */ }
  return { s: r.status, t, j };
};
const roster = async () => (await call('/api/roster?week_start=' + WEEK, 'tok-hr')).j;

test('a week over 48 hours is flagged, with the hours and the limit', async () => {
  const d = await roster();
  const e1 = d.employees.find(e => e.id === 1);
  assert.strictEqual(e1.weekly_hours, 54);
  const w = e1.warnings.find(x => x.type === 'weekly_hours');
  assert.ok(w, 'weekly hours warning missing');
  assert.strictEqual(w.hours, 54);
  assert.strictEqual(w.limit, 48);
});

test('less than 11 hours between two days is flagged with the real gap', async () => {
  const d = await roster();
  const e2 = d.employees.find(e => e.id === 2);
  assert.strictEqual(e2.weekly_hours, 16, '16 hours total, no weekly warning');
  assert.ok(!e2.warnings.some(x => x.type === 'weekly_hours'));
  const w = e2.warnings.find(x => x.type === 'rest');
  assert.ok(w, 'rest warning missing');
  assert.strictEqual(w.from, MON);
  assert.strictEqual(w.to, TUE);
  assert.strictEqual(w.gap_min, 480, '22:00 to 06:00 next day is 8 hours');
});

test('a normal week produces no warnings at all', async () => {
  const d = await roster();
  const e3 = d.employees.find(e => e.id === 3);
  assert.deepStrictEqual(e3.warnings, []);
  assert.strictEqual(e3.weekly_hours, 9);
});

test('an overnight shift is measured to its real end, not backwards', async () => {
  // 22:00 -> 06:00 is 8 hours; the next day starts 14:00, so the rest is 8 hours
  db.prepare(`INSERT INTO shifts (id, branch_id, name_ar, start_time, end_time) VALUES (4, 1, 'ليلية', '22:00', '06:00')`).run();
  db.prepare(`INSERT INTO employee_shifts (employee_id, weekday, shift_id) VALUES (3,3,4),(3,4,2)`).run();
  const d = await roster();
  const e3 = d.employees.find(e => e.id === 3);
  assert.strictEqual(e3.weekly_hours, 25, '9 + 8 + 8 hours');
  const w = e3.warnings.find(x => x.type === 'rest');
  assert.ok(w, 'overnight shift should create a short-rest warning');
  assert.strictEqual(w.gap_min, 480);
});

test('the warnings are advisory: reading the roster writes nothing and changes no numbers', async () => {
  const count = (t) => db.prepare(`SELECT COUNT(*) c FROM ${t}`).get().c;
  const before = ['schedule_overrides', 'attendance_daily', 'employee_shifts', 'punches', 'payroll_items'].map(count);
  const d1 = await roster();
  const d2 = await roster();
  const after = ['schedule_overrides', 'attendance_daily', 'employee_shifts', 'punches', 'payroll_items'].map(count);
  assert.deepStrictEqual(after, before, 'a roster read must not write');
  assert.deepStrictEqual(d1.employees.map(e => e.weekly_hours), d2.employees.map(e => e.weekly_hours), 'stable across reads');
});

test('payroll is untouched by the warnings: the run for the week still builds the same item', async () => {
  const r1 = await call('/api/payroll/run', 'tok-owner', 'POST', { month: '2026-12' });
  assert.strictEqual(r1.s, 200);
  const item = db.prepare('SELECT base, ot_min, late_min FROM payroll_items WHERE run_id=? AND employee_id=1').get(r1.j.run_id);
  assert.ok(item, 'payroll item exists');
  assert.strictEqual(item.ot_min, 0, 'a scheduled 54-hour week is a warning, not overtime pay');
  const d = await roster();
  assert.ok(d.employees.find(e => e.id === 1).warnings.some(x => x.type === 'weekly_hours'), 'the warning is still shown');
});
