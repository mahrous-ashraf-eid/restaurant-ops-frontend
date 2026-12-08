'use strict';
/* old: حد 48 ساعة/أسبوع و11 ساعة راحة، ومحاولات الدخول والقفل ومدة الجلسة بقت إعدادات (بصلاحية الإعدادات).
   الحدود الدنيا في الكود: 48 و11 بترفع بس، المحاولات >=3 والقفل >=5 والجلسة <=12. اختبار عزل: التغيير بيأثر على اللي اتغيّر بس. */
process.env.TAQUUM_DB = ':memory:';
const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { db } = require('../src/db');
const { seedRolePermissions } = require('../src/permissions');
const { seedPayrollSettings } = require('../src/payroll');
const { sessionMiddleware } = require('../src/auth');
seedRolePermissions(); seedPayrollSettings();
const val = (k) => db.prepare('SELECT value FROM payroll_settings WHERE key=?').get(k).value;
db.prepare(`INSERT INTO branches (id, code, name_ar) VALUES (1,'B1','فرع ١')`).run();
db.prepare(`INSERT INTO employees (id, code, name_ar, branch_id, base_salary, status) VALUES (1,'DEM-0001','تسع ساعات',1,6000,'active'),(2,'DEM-0002','راحة قصيرة',1,6000,'active')`).run();
db.prepare(`INSERT INTO shifts (id, branch_id, name_ar, start_time, end_time) VALUES (1,1,'تسع','09:00','18:00'),(2,1,'متأخرة','14:00','22:00'),(3,1,'مبكرة','06:00','14:00')`).run();
db.prepare(`INSERT INTO employee_shifts (employee_id, weekday, shift_id) VALUES (1,0,1),(1,1,1),(1,2,1),(1,3,1),(1,4,1),(1,5,1),(2,1,2),(2,2,3)`).run();
const mk = (id, u, role, br) => db.prepare(`INSERT INTO users (id, username, password_hash, display_name, role, employee_id, branch_id, must_change, active, demo) VALUES (?,?,?,?,?,NULL,?,0,1,1)`).run(id, u, 'x', u, role, br);
mk(1, 'owner', 'owner', null); mk(2, 'bm', 'branch_manager', 1); mk(3, 'emp', 'employee', 1);
const sess = (t, u) => db.prepare(`INSERT INTO sessions (token, user_id, expires_at) VALUES (?,?,?)`).run(t, u, new Date(Date.now() + 3600e3).toISOString());
sess('o', 1); sess('b', 2); sess('e', 3);
const app = express(); app.use(express.json()); app.use(sessionMiddleware);
app.use('/api/auth', require('../src/auth').router); app.use('/api', require('../src/routes').router);
let base, srv;
test.before(async () => { await new Promise(r => { srv = app.listen(0, () => { base = 'http://127.0.0.1:' + srv.address().port; r(); }); }); });
test.after(() => { srv.close(); });
const H = (t) => ({ 'Content-Type': 'application/json', Cookie: 'taqum_session=' + t });
/* v0.89: إضافة ربط بتشتغل فعلاً: صف جديد في integration_keys ومفتاح حقيقي، والتحقق من التطبيق والاتجاه، والصلاحية */
const fs = require('node:fs');
const post = (tok, body) => fetch(base + '/api/integrations/keys', { method: 'POST', headers: H(tok), body: JSON.stringify(body) });
const count = () => db.prepare('SELECT COUNT(*) n FROM integration_keys').get().n;
test('المالك يضيف ربط لكل تطبيق من الستة ويطلع مفتاح حقيقي وصف جديد', async () => {
  for (const app of ['cost', 'owner', 'cashier', 'warehouse', 'accounting', 'ordering']) {
    const n = count(); const r = await post('o', { app, direction: 'out' }); const d = await r.json();
    assert.strictEqual(r.status, 200); assert.match(d.api_key, /^fhk_[0-9a-f]{32}$/);
    assert.strictEqual(count(), n + 1);
    const row = db.prepare('SELECT app, direction, active FROM integration_keys WHERE api_key=?').get(d.api_key);
    assert.deepStrictEqual({ ...row }, { app, direction: 'out', active: 1 });
  }
  assert.ok(db.prepare("SELECT 1 FROM audit_log WHERE action='integration_key_created'").get());
});
test('تطبيق أو اتجاه غلط بيرجع 400 ومفيش صف', async () => {
  const n = count();
  assert.strictEqual((await post('o', { app: 'hack', direction: 'in' })).status, 400);
  assert.strictEqual((await post('o', { app: 'cost', direction: 'both' })).status, 400);
  assert.strictEqual((await post('o', {})).status, 400);
  assert.strictEqual(count(), n);
});
test('غير المالك (مدير فرع، موظف) 403 ومفيش صف', async () => {
  const n = count();
  assert.strictEqual((await post('b', { app: 'cost', direction: 'in' })).status, 403);
  assert.strictEqual((await post('e', { app: 'cost', direction: 'in' })).status, 403);
  assert.strictEqual(count(), n);
});
test('المفتاح مبيرجعش تاني في قايمة الربط', async () => {
  const d = await (await post('o', { app: 'warehouse', direction: 'in' })).json();
  assert.ok(!(await (await fetch(base + '/api/integrations', { headers: H('o') })).text()).includes(d.api_key));
});
test('الواجهة فيها زر «إضافة ربط» وزر النسخ ومفيش localhost ولا مسارات API', () => {
  const ui = fs.readFileSync(require('node:path').join(__dirname, '../public/js/screens-money.js'), 'utf8');
  const sec = ui.slice(ui.indexOf('screens.integrations'));
  assert.ok(sec.includes('id="addLink"') && sec.includes('إضافة ربط') && sec.includes('id="copyKey"'));
  assert.ok(!/localhost|cost_url|key_hint|POST \/api/.test(sec));
});
