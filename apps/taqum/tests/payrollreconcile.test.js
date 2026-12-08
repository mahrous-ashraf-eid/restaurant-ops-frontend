'use strict';
/* Money correctness: every stored payroll row reconciles exactly.
   base + ot + bonuses - late - absence - insurance - tax - advances - penalties = net (pre-clamp). */
process.env.TAQUUM_DB = ':memory:';
const test = require('node:test');
const assert = require('node:assert');
const { db } = require('../src/db');
const { seedRolePermissions } = require('../src/permissions');
const { seedPayrollSettings, buildRun } = require('../src/payroll');

seedRolePermissions(); seedPayrollSettings();
db.prepare(`INSERT INTO branches (id, code, name_ar) VALUES (1, 'B1', 'فرع ١')`).run();
// Awkward salaries chosen to force piaster-level rounding (6000/30/8 = 25/hr exactly, others not).
db.prepare(`INSERT INTO employees (id, code, name_ar, branch_id, base_salary, insurance_salary, status, job_title, hire_date) VALUES
  (1, 'DEM-0001', 'موظف أول', 1, 7777.77, 0, 'active', 'كاشير', '2024-01-15'),
  (2, 'DEM-0002', 'موظف تاني', 1, 4321.10, 3000, 'active', 'شيف', '2024-02-01')`).run();
db.prepare(`INSERT INTO advances (employee_id, amount, remaining, installment, status, date) VALUES (1, 1000, 733.33, 100, 'open', '2026-11-05')`).run();
db.prepare(`INSERT INTO adjustments (employee_id, kind, month, amount, reason) VALUES (1, 'penalty', '2026-11', 137.55, 'جزاء'), (2, 'bonus', '2026-11', 250.20, 'حافز')`).run();

test('every payroll row reconciles exactly to the piaster', () => {
  const r = buildRun('2026-11', null, 'test');
  assert.ok(r.run_id, 'run built');
  const items = db.prepare('SELECT * FROM payroll_items WHERE run_id=?').all(r.run_id);
  assert.strictEqual(items.length, 2);
  for (const it of items) {
    const det = JSON.parse(it.details || '{}');
    const sum = Math.round((it.base + it.ot_pay + it.bonuses - it.late_deduct - it.absence_deduct - it.insurance_emp - it.tax - it.advances - it.penalties) * 100) / 100;
    if (det.negative_net_clamped !== undefined) {
      assert.strictEqual(it.net, 0);
      assert.strictEqual(det.negative_net_clamped, sum); // pre-clamp value equals the reconciled sum
    } else {
      assert.strictEqual(it.net, sum, `row ${it.code}: net ${it.net} != parts ${sum}`);
    }
    // two decimals max on every money column
    for (const col of ['base', 'ot_pay', 'late_deduct', 'absence_deduct', 'insurance_emp', 'tax', 'advances', 'penalties', 'bonuses', 'net'])
      assert.ok(Math.abs(it[col] * 100 - Math.round(it[col] * 100)) < 1e-9, `${col} has sub-piaster precision`);
  }
});
