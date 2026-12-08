'use strict';
/* deductions past the base: net clamps at 0 AND the clamp is persisted for HR review */
process.env.TAQUUM_DB = ':memory:';
const test = require('node:test');
const assert = require('node:assert');
const { db } = require('../src/db');
const { seedPayrollSettings, buildRun } = require('../src/payroll');

seedPayrollSettings();
db.prepare("INSERT INTO branches (code, slug, name_ar) VALUES ('B1', 'b1', 'فرع ١')").run();
const br = db.prepare('SELECT id FROM branches ORDER BY id LIMIT 1').get();
db.prepare("INSERT INTO employees (code, name_ar, base_salary, insurance_salary, branch_id, status, hire_date, weekly_day_off) VALUES ('QA-CLAMP', 'حالة حدية', 3000, 0, ?, 'active', '2025-01-01', 5)").run(br.id);
const eid = db.prepare("SELECT id FROM employees WHERE code='QA-CLAMP'").get().id;
const sid = Number(db.prepare("INSERT INTO shifts (name_ar, start_time, end_time, active) VALUES ('وردية اختبار', '09:00', '17:00', 1)").run().lastInsertRowid);
for (let wd = 0; wd <= 6; wd++) db.prepare('INSERT INTO employee_shifts (employee_id, shift_id, weekday) VALUES (?,?,?)').run(eid, sid, wd);
const month = '2026-10';
const day = n => `${month}-${String(n).padStart(2, '0')}`;
const insAtt = db.prepare('INSERT INTO attendance_daily (employee_id, date, status, late_min, ot_min, ot_night_min, branch_id) VALUES (?,?,?,0,0,0,?)');
for (let d = 1; d <= 28; d++) insAtt.run(eid, day(d), 'absent', br.id);
db.prepare("INSERT INTO advances (employee_id, amount, remaining, status, date, installment) VALUES (?, 5000, 5000, 'open', ?, 5000)").run(eid, day(1));
db.prepare("INSERT INTO adjustments (employee_id, kind, amount, month, reason) VALUES (?, 'penalty', 200, ?, 'qa')").run(eid, month);

const out = buildRun(month, null, 'qa');
const row = db.prepare('SELECT * FROM payroll_items WHERE employee_id=? ORDER BY id DESC LIMIT 1').get(eid);
const det = JSON.parse(row.details);

test('run built for the clamped employee', () => assert.strictEqual(out.employees >= 1, true));
test('net is clamped at 0 and never negative', () => assert.strictEqual(row.net, 0));
test('negative_net_clamped flag is persisted for HR review', () => {
  assert.ok(Number.isFinite(det.negative_net_clamped), 'flag must be in the stored details, not just computed in memory');
  assert.ok(det.negative_net_clamped < 0);
});
test('absence deduction never exceeds the month base', () => assert.ok(row.absence_deduct <= row.base + 0.011));
test('the advance is deferred to the available room, not deducted in full', () => {
  assert.ok(row.advances < 5000);
  assert.ok(det.advance_deferred > 0);
});
