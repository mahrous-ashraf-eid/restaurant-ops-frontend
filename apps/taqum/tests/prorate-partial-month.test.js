'use strict';
/* v0.82/v0.84: تناسب الأساس للشهر الجزئي — مفعّل افتراضيًا من v0.84 (قرار المالك) بأيام الشهر الفعلية */
process.env.TAQUUM_DB = ':memory:';
const test = require('node:test');
const assert = require('node:assert');
const { db } = require('../src/db');
const { seedPayrollSettings, buildRun, getSettings } = require('../src/payroll');

seedPayrollSettings();
db.prepare(`INSERT INTO branches (code, slug, name_ar) VALUES ('B1','b1','فرع ١')`).run();
const ins = db.prepare(`INSERT INTO employees (code, name_ar, branch_id, base_salary, status, hire_date, termination_date) VALUES (?,?,1,?,?,?,?)`);
ins.run('E-FULL', 'شهر كامل', 6000, 'active', '2026-01-01', '');
ins.run('E-NEW', 'اتعين 25', 6000, 'active', '2026-11-25', '');
ins.run('E-LEFT', 'انتهى 10', 6000, 'terminated', '2026-01-01', '2026-11-10');
const item = (code) => db.prepare(`SELECT i.* FROM payroll_items i JOIN payroll_runs r ON r.id=i.run_id WHERE r.month='2026-11' AND i.code=?`).get(code);

test('الافتراضي (v0.84): مفعّل، 6/30 للتعيين 25 نوفمبر', () => {
  assert.strictEqual(getSettings().prorate_partial_month, '1');
  assert.ok(buildRun('2026-11', null, 'test').run_id);
  assert.strictEqual(item('E-NEW').base, 1200);
  assert.strictEqual(item('E-LEFT').base, 2000);
  assert.strictEqual(item('E-FULL').base, 6000);
});

test('لو اتقفل بإيد المسؤول (0) بيرجع شهر كامل', () => {
  db.prepare("UPDATE payroll_settings SET value='0' WHERE key='prorate_partial_month'").run();
  buildRun('2026-11', null, 'test');
  assert.strictEqual(item('E-NEW').base, 6000);
  seedPayrollSettings(); // إعادة التشغيل ماترجّعش التفعيل لو اتقفل بعد الترحيل
  assert.strictEqual(getSettings().prorate_partial_month, '0');
});

test('لما يتفعّل تاني: التعيين 25 نوفمبر = 6 أيام من 30، والانتهاء 10 نوفمبر = 10 أيام من 30', () => {
  db.prepare("UPDATE payroll_settings SET value='1' WHERE key='prorate_partial_month'").run();
  buildRun('2026-11', null, 'test');
  assert.strictEqual(item('E-NEW').base, 1200, '6/30 × 6000');
  assert.strictEqual(item('E-LEFT').base, 2000, '10/30 × 6000');
  assert.strictEqual(item('E-FULL').base, 6000, 'الموظف الكامل مايتأثرش');
  const det = JSON.parse(item('E-NEW').details);
  assert.deepStrictEqual(det.prorated.on_roll_days, 6);
  assert.strictEqual(det.prorated.full_base, 6000);
});

test('التناسب بيوصل للصافي كمان، والخصومات بتفضل على اليوم الكامل', () => {
  const it = item('E-NEW');
  const det = JSON.parse(it.details);
  assert.ok(it.net < 5240, 'الصافي أقل من شهر كامل');
  assert.strictEqual(det.prorated.month_days, 30);
  db.prepare("UPDATE payroll_settings SET value='0' WHERE key='prorate_partial_month'").run();
});
