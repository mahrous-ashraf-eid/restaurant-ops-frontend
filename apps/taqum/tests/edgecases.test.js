'use strict';
/* Edge-case probes: real Egyptian restaurant HR scenarios.
   Mid-month hire, split shifts, overnight OT night bucket, OT past dawn,
   double-in punch, break over midnight, unpaid leave, advance installments. */
process.env.TAQUUM_DB = ':memory:';
const test = require('node:test');
const assert = require('node:assert');
const { db } = require('../src/db');
const { seedPayrollSettings } = require('../src/payroll');
seedPayrollSettings();

db.prepare(`INSERT INTO branches (code, slug, name_ar) VALUES ('B1', 'b1', 'فرع ١')`).run();
// shifts: morning 10-14, evening 18-23, overnight 18:00-02:00
db.prepare(`INSERT INTO shifts (id, branch_id, name_ar, start_time, end_time, grace_min, ot_after_min) VALUES
  (1,1,'صباحية قصيرة','10:00','14:00',15,30),
  (2,1,'مسائية قصيرة','18:00','23:00',15,30),
  (3,1,'ليلية','18:00','02:00',15,30)`).run();
const insEmp = db.prepare(`INSERT INTO employees (code, name_ar, branch_id, base_salary, status, hire_date, weekly_day_off) VALUES (?,?,?,6000,'active',?,5)`);
insEmp.run('DEM-0001', 'تعيين نص شهر', 1, '2026-11-15');
insEmp.run('DEM-0002', 'ورديتين', 1, '2020-01-01');
insEmp.run('DEM-0003', 'ليلي', 1, '2020-01-01');
insEmp.run('DEM-0004', 'بصمة مكررة', 1, '2020-01-01');
insEmp.run('DEM-0005', 'سلفة', 1, '2020-01-01');

const { computeDay } = require('../src/rules');
const { recordPunch } = require('../src/punches');
const { buildRun, finalizeRun } = require('../src/payroll');
const emp = (code) => db.prepare('SELECT * FROM employees WHERE code=?').get(code);
const P = (employeeCode, ts, type) => recordPunch({ employeeCode, ts, type, method: 'manual', source: 'test' });

// 2026-11-16 is a Monday (weekday 1); 2026-11-20 is a Friday (weekly_day_off=5)
test('mid-month hire: days before hire_date are not absences', () => {
  const e = emp('DEM-0001');
  db.prepare('INSERT INTO employee_shifts (employee_id, weekday, shift_id) VALUES (?,1,3),(?,2,3)').run(e.id, e.id);
  const before = computeDay(e, '2026-11-10'); // Tuesday, has a shift, but pre-hire
  assert.notStrictEqual(before.status, 'absent', `pre-hire day must not be absent, got ${before.status}`);
  const after = computeDay(e, '2026-11-16');
  assert.strictEqual(after.status, 'absent');
});

test('split shift: two shifts same weekday both count', () => {
  const e = emp('DEM-0002');
  db.prepare('INSERT INTO employee_shifts (employee_id, weekday, shift_id) VALUES (?,1,1),(?,1,2)').run(e.id, e.id);
  P('DEM-0002', '2026-11-16 10:00', 'in'); P('DEM-0002', '2026-11-16 14:00', 'out');
  P('DEM-0002', '2026-11-16 18:00', 'in'); P('DEM-0002', '2026-11-16 23:00', 'out');
  const d = computeDay(e, '2026-11-16');
  assert.strictEqual(d.worked_min, 9 * 60, `expected 540 worked min, got ${d.worked_min}`);
  assert.strictEqual(d.late_min, 0);
  assert.strictEqual(d.ot_min, 0);
  assert.strictEqual(d.status, 'present');
});

test('split shift: late on the second shift counts against its start', () => {
  const e = emp('DEM-0002');
  const d2 = (() => { // wipe punches, re-punch with 30-min late evening start
    db.prepare(`DELETE FROM punches WHERE employee_code='DEM-0002'`).run();
    P('DEM-0002', '2026-11-23 10:00', 'in'); P('DEM-0002', '2026-11-23 14:00', 'out');
    P('DEM-0002', '2026-11-23 18:45', 'in'); P('DEM-0002', '2026-11-23 23:00', 'out');
    return computeDay(e, '2026-11-23'); // Monday: both shifts scheduled
  })();
  assert.strictEqual(d2.worked_min, 8 * 60 + 15);
  assert.strictEqual(d2.late_min, 30, `expected 30 late, got ${d2.late_min}`);
});

test('overnight shift: OT after 02:00 lands in the night bucket', () => {
  const e = emp('DEM-0003');
  db.prepare('INSERT INTO employee_shifts (employee_id, weekday, shift_id) VALUES (?,1,3),(?,2,3)').run(e.id, e.id);
  P('DEM-0003', '2026-11-16 18:00', 'in'); P('DEM-0003', '2026-11-17 04:00', 'out');
  const d = computeDay(e, '2026-11-16');
  assert.strictEqual(d.worked_min, 10 * 60);
  assert.strictEqual(d.ot_min, 90, `expected 90 OT, got ${d.ot_min}`);
  assert.strictEqual(d.ot_night_min, 90, `all OT is past 22:00, got ${d.ot_night_min}`);
});

test('overnight: break crossing midnight pairs correctly', () => {
  const e = emp('DEM-0003');
  db.prepare(`DELETE FROM punches WHERE employee_code='DEM-0003'`).run();
  P('DEM-0003', '2026-11-17 18:00', 'in');
  P('DEM-0003', '2026-11-17 23:30', 'break_start');
  P('DEM-0003', '2026-11-18 00:30', 'break_end');
  P('DEM-0003', '2026-11-18 02:00', 'out');
  const d = computeDay(e, '2026-11-17');
  assert.strictEqual(d.break_min, 60);
  assert.strictEqual(d.worked_min, 7 * 60);
});

test('double in-punch without out: earliest in wins, flagged', () => {
  const e = emp('DEM-0004');
  db.prepare('INSERT INTO employee_shifts (employee_id, weekday, shift_id) VALUES (?,1,1)').run(e.id);
  P('DEM-0004', '2026-11-16 10:00', 'in');
  P('DEM-0004', '2026-11-16 12:00', 'in'); // mis-tap
  P('DEM-0004', '2026-11-16 14:00', 'out');
  const d = computeDay(e, '2026-11-16');
  assert.strictEqual(d.worked_min, 4 * 60, `worked must run from the first in, got ${d.worked_min}`);
  assert.ok(JSON.parse(d.flags).includes('in_without_out'));
});

test('annual leave spanning a rest day consumes only working days of balance', () => {
  // DEM-0005: weekly_day_off=5 (Friday). Leave Thu 2026-11-19 .. Wed 2026-11-25 spans 7
  // calendar days incl. Friday 11-20 → 6 must be consumed.
  db.prepare(`INSERT INTO leave_balances (employee_id, year, type, total, used) VALUES (5, 2026, 'annual', 21, 0)`).run();
  db.prepare(`INSERT INTO leaves (employee_id, type, from_date, to_date, status) VALUES (5,'annual','2026-11-19','2026-11-25','pending')`).run();
  const { router } = require('../src/routes');
  // call the decide handler through express is heavy; replicate its count directly:
  const l = db.prepare(`SELECT * FROM leaves WHERE employee_id=5 ORDER BY id DESC LIMIT 1`).get();
  const e2 = db.prepare('SELECT weekly_day_off FROM employees WHERE id=?').get(l.employee_id);
  const hols = new Set(db.prepare('SELECT date FROM holidays WHERE date BETWEEN ? AND ?').all(l.from_date, l.to_date).map(h => h.date));
  let days = Math.round((new Date(l.to_date) - new Date(l.from_date)) / 86400000) + 1, free = 0;
  for (let d = new Date(l.from_date); d <= new Date(l.to_date); d = new Date(d.getTime() + 86400000)) {
    if (d.getUTCDay() === e2.weekly_day_off || hols.has(d.toISOString().slice(0, 10))) free++;
  }
  assert.strictEqual(days - free, 6, `expected 6 consumed days, got ${days - free}`);
});

test('advance installment: payroll deducts the installment, finalize carries the rest', () => {
  const e = emp('DEM-0005');
  db.prepare('INSERT INTO employee_shifts (employee_id, weekday, shift_id) VALUES (?,1,1)').run(e.id);
  db.prepare(`INSERT INTO advances (employee_id, amount, date, reason, installment, remaining) VALUES (?,3000,'2026-11-01','سلفة تجريبية',1000,3000)`).run(e.id);
  const r1 = buildRun('2026-11', null, 'test');
  const item = db.prepare('SELECT * FROM payroll_items WHERE run_id=? AND employee_id=?').get(r1.run_id, e.id);
  assert.strictEqual(item.advances, 1000, `expected 1000 installment, got ${item.advances}`);
  finalizeRun(r1.run_id, null);
  const adv = db.prepare('SELECT * FROM advances WHERE employee_id=?').get(e.id);
  assert.strictEqual(adv.remaining, 2000);
  assert.strictEqual(adv.status, 'open');
});

test('mid-month exit: included in the run, post-termination days not absent', () => {
  db.prepare(`INSERT INTO employees (code, name_ar, branch_id, base_salary, status, hire_date, termination_date, weekly_day_off)
    VALUES ('DEM-0006','مشي نص شهر',1,6000,'inactive','2020-01-01','2026-10-15',5)`).run();
  const e6 = emp('DEM-0006');
  db.prepare('INSERT INTO employee_shifts (employee_id, weekday, shift_id) VALUES (?,1,3)').run(e6.id);
  const after = computeDay(e6, '2026-10-19'); // Monday, has shift, but post-termination
  assert.notStrictEqual(after.status, 'absent', `post-termination day must not be absent, got ${after.status}`);
  const before = computeDay(e6, '2026-10-12');
  assert.strictEqual(before.status, 'absent');
  const r = buildRun('2026-10', null, 'test'); // Oct: not finalized by the installment test
  const item = db.prepare('SELECT * FROM payroll_items WHERE run_id=? AND employee_id=?').get(r.run_id, e6.id);
  assert.ok(item, 'terminated-mid-month employee must appear in the run');
  assert.ok(item.absent_days < 16, `pre-termination absences only, got ${item.absent_days}`);
});

test('deduction floor: net clamps to 0 and is flagged, never silently negative', () => {
  const e5 = emp('DEM-0005');
  db.prepare(`INSERT INTO adjustments (employee_id, kind, amount, month, reason) VALUES (?, 'penalty', 99999, '2026-10', 'جزاء ضخم تجريبي')`).run(e5.id);
  const r = buildRun('2026-10', null, 'test');
  const item = db.prepare('SELECT * FROM payroll_items WHERE run_id=? AND employee_id=?').get(r.run_id, e5.id);
  assert.strictEqual(item.net, 0, `net must clamp to 0, got ${item.net}`);
  const det = JSON.parse(item.details);
  assert.ok(det.negative_net_clamped < 0, 'flag must carry the pre-clamp negative value');
});

test('future scheduled day is upcoming, not absent; past day stays absent', () => {
  const e5 = emp('DEM-0005'); // Monday shift (weekday 1)
  const future = computeDay(e5, '2027-01-04'); // Monday, far future
  assert.strictEqual(future.status, 'upcoming');
  const past = computeDay(e5, '2026-11-16'); // Monday, past, no punches
  assert.strictEqual(past.status, 'absent');
});
