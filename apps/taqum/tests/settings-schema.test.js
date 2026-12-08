'use strict';
/* v0.87: شاشة الإعدادات الجديدة. الافتراضيات في الشاشة = الافتراضيات في السيرفر (مصدر واحد للأرقام)، وكل مفتاح له مكان، وقواعد التحقق شغالة. قيم اختبار بس. */
process.env.TAQUUM_DB = ':memory:';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { db } = require('../src/db');
const { seedPayrollSettings } = require('../src/payroll');
seedPayrollSettings();
const schema = require('../public/js/settings-schema.js');
global.window = { SETTINGS_SCHEMA: schema }; global.App = { esc: (s) => String(s) };
require('../public/js/settings-ui.js');
const U = global.window.SettingsUI;
const rows = db.prepare("SELECT key, value FROM payroll_settings WHERE key != 'prorate_default_v084'").all();

test('كل مفتاح في السيرفر له حقل في الشاشة وافتراضيه نفس رقم السيرفر', () => {
  for (const r of rows) { const f = schema.FIELD[r.key]; assert.ok(f, 'مفتاح بدون مكان في الشاشة: ' + r.key); assert.strictEqual(f.def, r.value, r.key); }
  for (const k of Object.keys(schema.FIELD)) assert.ok(rows.find(r => r.key === k), 'حقل بدون مفتاح: ' + k);
});
test('الأرقام الافتراضية داخل المدى المسموح في الشاشة', () => {
  for (const f of Object.values(schema.FIELD)) if (!f.type) assert.strictEqual(U.numCheck(f, f.def), '', f.key);
});
test('شرائح الضريبة الافتراضية تعدّي التحقق وتتحول لنفس النص بالظبط', () => {
  const def = JSON.parse(schema.FIELD.tax_brackets.def);
  const r = def.map(x => [x[0], U.fracToPct(x[1])]);
  assert.strictEqual(U.bracketsCheck(r), '');
  assert.deepStrictEqual(r.map((x, i) => [i === r.length - 1 ? 0 : x[0], U.pctToFrac(x[1])]), def);
  const p = JSON.parse(schema.FIELD.tax_phaseout.def).map(x => [x[0], U.fracToPct(x[1])]);
  assert.strictEqual(U.phaseCheck(p), '');
  assert.deepStrictEqual(p.map(x => [x[0], U.pctToFrac(x[1])]), JSON.parse(schema.FIELD.tax_phaseout.def));
});
test('التحقق الفوري: ترتيب تصاعدي ونسب برا المدى وأرقام ناقصة', () => {
  assert.ok(U.bracketsCheck([[50000, 10], [40000, 15], [0, 20]]));
  assert.ok(U.bracketsCheck([[40000, 120], [0, 20]]));
  assert.ok(U.bracketsCheck([]));
  assert.ok(U.phaseCheck([[600000, 10], [600000, 15]]));
  assert.ok(U.curveCheck(new Array(24).fill(0).map((x, i) => (i === 3 ? -1 : 0))));
  assert.ok(U.numCheck(schema.FIELD.login_max_fails, '2'), 'محاولات الدخول أقل من 3 ترفض');
  assert.ok(U.numCheck(schema.FIELD.login_lock_min, '4'));
  assert.ok(U.numCheck(schema.FIELD.session_hours, '13'));
  assert.ok(U.numCheck(schema.FIELD.roster_week_limit_h, '47'));
  assert.ok(U.numCheck(schema.FIELD.hours_per_day, 'abc'));
  assert.strictEqual(U.curveCheck(JSON.parse(schema.FIELD.forecast_orders_by_hour.def)), '');
});
test('حدود الدخول في الشاشة نفس حدود السيرفر', () => {
  const { OPS_LIMITS } = require('../src/payroll');
  for (const [k, [lo, hi]] of Object.entries(OPS_LIMITS)) { assert.strictEqual(schema.FIELD[k].min, lo, k); assert.strictEqual(schema.FIELD[k].max, hi, k); }
});
