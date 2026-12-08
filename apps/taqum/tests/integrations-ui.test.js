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
/* v0.88: شاشة الربط مفيهاش عناوين تقنية: السيرفر مبيرجعش عنوان التكاليف ولا أول حروف المفتاح، ومفيش نص localhost في الواجهة */
const fs = require('node:fs');
test('الرد مفيهوش cost_url ولا key_hint ولا أي حرف من المفتاح', async () => {
  await fetch(base + '/api/integrations/keys', { method: 'POST', headers: H('o'), body: JSON.stringify({ app: 'cost', direction: 'out' }) });
  const key = db.prepare("SELECT api_key FROM integration_keys WHERE app='cost' ORDER BY id DESC").get().api_key;
  const raw = await (await fetch(base + '/api/integrations', { headers: H('o') })).text();
  const d = JSON.parse(raw);
  assert.ok(!('cost_url' in d)); assert.ok(d.keys.every(k => !('key_hint' in k)));
  assert.ok(!raw.includes(key.slice(0, 6)), 'أول حروف المفتاح ظاهرة');
  assert.ok(!raw.includes('localhost'));
  assert.strictEqual(d.cost_linked, true);
});
test('الواجهة مفيهاش localhost ولا مسارات API ظاهرة', () => {
  const ui = fs.readFileSync(require('node:path').join(__dirname, '../public/js/screens-money.js'), 'utf8');
  const i = ui.indexOf('screens.integrations'); const sec = ui.slice(i);
  assert.ok(!/localhost|cost_url|key_hint|<code[^>]*>[^<]*\/api\//.test(sec));
  assert.ok(!/POST \/api/.test(sec));
});
