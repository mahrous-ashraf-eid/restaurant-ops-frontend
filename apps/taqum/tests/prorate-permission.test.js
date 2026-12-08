'use strict';
/* v0.84: تناسب الشهر الجزئي (والحد الاختياري للإعارة) بيتغيّروا من الإدارة/HR/المالك بس، مش من موظفي الفروع. + ترحيل القاعدة القديمة مرة واحدة. */
process.env.TAQUUM_DB = ':memory:';
const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { db } = require('../src/db');
const { seedRolePermissions } = require('../src/permissions');
const { seedPayrollSettings } = require('../src/payroll');
const { sessionMiddleware } = require('../src/auth');
seedRolePermissions();
// قاعدة قديمة: التناسب مخزّن 0 (الافتراضي القديم) وماحصلش ترحيل
db.exec("CREATE TABLE IF NOT EXISTS payroll_settings (key TEXT PRIMARY KEY, value TEXT, label_ar TEXT)");
db.prepare("INSERT OR REPLACE INTO payroll_settings (key,value,label_ar) VALUES ('prorate_partial_month','0','x')").run();
db.prepare("DELETE FROM payroll_settings WHERE key='prorate_default_v084'").run();
seedPayrollSettings();
const val = (k) => db.prepare('SELECT value FROM payroll_settings WHERE key=?').get(k).value;
db.prepare(`INSERT INTO branches (id, code, name_ar) VALUES (1,'B1','فرع ١')`).run();
const mk = (id, u, role, br) => db.prepare(`INSERT INTO users (id, username, password_hash, display_name, role, employee_id, branch_id, must_change, active, demo) VALUES (?,?,?,?,?,NULL,?,0,1,1)`).run(id, u, 'x', u, role, br);
mk(1, 'owner', 'owner', null); mk(2, 'hr', 'hr_manager', 1); mk(3, 'bm', 'branch_manager', 1); mk(4, 'emp', 'employee', 1); mk(5, 'gm', 'general_manager', null);
const sess = (t, u) => db.prepare(`INSERT INTO sessions (token, user_id, expires_at) VALUES (?,?,?)`).run(t, u, new Date(Date.now() + 3600e3).toISOString());
sess('o', 1); sess('h', 2); sess('b', 3); sess('e', 4); sess('g', 5);
const app = express(); app.use(express.json()); app.use(sessionMiddleware);
app.use('/api/auth', require('../src/auth').router); app.use('/api', require('../src/routes').router);
let base, srv;
test.before(async () => { await new Promise(r => { srv = app.listen(0, () => { base = 'http://127.0.0.1:' + srv.address().port; r(); }); }); });
test.after(() => { srv.close(); });
const put = async (tok, body) => (await fetch(base + '/api/payroll/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json', Cookie: 'taqum_session=' + tok }, body: JSON.stringify(body) })).status;

test('الترحيل: قاعدة قديمة على 0 بتتحوّل لـ1 مرة واحدة', () => { assert.strictEqual(val('prorate_partial_month'), '1'); });
test('موظف الفرع ومدير الفرع مايقدروش يغيّروا التناسب (403) والقيمة ماتتغيّرش', async () => {
  assert.strictEqual(await put('b', { prorate_partial_month: '0' }), 403);
  assert.strictEqual(await put('e', { prorate_partial_month: '0' }), 403);
  assert.strictEqual(await put('b', { loan_max_days: '5' }), 403);
  assert.strictEqual(val('prorate_partial_month'), '1'); assert.strictEqual(val('loan_max_days'), '0');
});
test('HR والمالك يقدروا يغيّروه', async () => {
  assert.strictEqual(await put('h', { prorate_partial_month: '0' }), 200); assert.strictEqual(val('prorate_partial_month'), '0');
  assert.strictEqual(await put('o', { prorate_partial_month: '1' }), 200); assert.strictEqual(val('prorate_partial_month'), '1');
});
test('إعادة التشغيل بعد الترحيل ماتفرضش التفعيل لو الإدارة قفلته', async () => {
  await put('o', { prorate_partial_month: '0' }); seedPayrollSettings(); assert.strictEqual(val('prorate_partial_month'), '0');
});
test('الإعداد الداخلي للترحيل مش بيظهر في شاشة الإعدادات', async () => {
  const r = await (await fetch(base + '/api/payroll/settings', { headers: { Cookie: 'taqum_session=o' } })).json();
  assert.ok(!r.settings.some(s => s.key === 'prorate_default_v084'));
});

test('v0.85: الإدارة العليا تغيّر مفتاح التناسب بس (200) ومفيش غيره (403)، ومن غير صلاحية «الإعدادات» الكاملة', async () => {
  const { can } = require('../src/permissions');
  assert.strictEqual(can({ id: 5, role: 'general_manager' }, 'settings', 'edit'), false, 'ماخدش صلاحية الإعدادات');
  assert.strictEqual(await put('g', { prorate_partial_month: '1' }), 200); assert.strictEqual(val('prorate_partial_month'), '1');
  assert.strictEqual(await put('g', { prorate_partial_month: '0' }), 200); assert.strictEqual(val('prorate_partial_month'), '0');
  assert.strictEqual(await put('g', { prorate_partial_month: '5' }), 403, 'قيمة مش 0/1');
  assert.strictEqual(await put('g', { loan_max_days: '5' }), 403); assert.strictEqual(val('loan_max_days'), '0');
  assert.strictEqual(await put('g', { prorate_partial_month: '1', ot_holiday_mult: '9' }), 403, 'مفتاح تاني معاه');
  assert.strictEqual(await put('g', { tax_annual_exempt: '1' }), 403);
  assert.strictEqual(await put('b', { prorate_partial_month: '1' }), 403, 'مدير الفرع لسه ممنوع');
});
