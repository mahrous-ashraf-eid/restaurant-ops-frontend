'use strict';
/* v0.86: حد 48 ساعة/أسبوع و11 ساعة راحة، ومحاولات الدخول والقفل ومدة الجلسة بقت إعدادات (بصلاحية الإعدادات).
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
const put = async (tok, body) => { const r = await fetch(base + '/api/payroll/settings', { method: 'PUT', headers: H(tok), body: JSON.stringify(body) }); return r.status; };
const roster = async () => (await (await fetch(base + '/api/roster?week_start=2026-12-06', { headers: H('o') })).json());
const sig = (d) => JSON.stringify(d.employees.map(e => ({ id: e.id, w: e.weekly_hours, wr: e.warnings.map(x => x.type).sort() })));

test('الافتراضي: 48 و11 و5 و15 و12', () => {
  assert.deepStrictEqual(['roster_week_limit_h', 'roster_rest_h', 'login_max_fails', 'login_lock_min', 'session_hours'].map(val), ['48', '11', '5', '15', '12']);
});
test('مدير الفرع والموظف 403 والقيم ماتتغيّرتش', async () => {
  assert.strictEqual(await put('b', { roster_week_limit_h: '60' }), 403);
  assert.strictEqual(await put('e', { session_hours: '1' }), 403);
  assert.strictEqual(val('roster_week_limit_h'), '48'); assert.strictEqual(val('session_hours'), '12');
});
test('الحدود الدنيا في الكود: أقل من 48 أو 11 أو 3 أو 5 وأكتر من 12 ساعة جلسة مرفوض ومفيش حاجة بتتغير', async () => {
  for (const b of [{ roster_week_limit_h: '40' }, { roster_rest_h: '8' }, { login_max_fails: '2' }, { login_lock_min: '4' }, { session_hours: '13' }, { session_hours: '0' }, { roster_rest_h: 'x' }, { roster_week_limit_h: '60', login_max_fails: '1' }])
    assert.strictEqual(await put('o', b), 400, JSON.stringify(b));
  assert.deepStrictEqual(['roster_week_limit_h', 'roster_rest_h', 'login_max_fails', 'login_lock_min', 'session_hours'].map(val), ['48', '11', '5', '15', '12']);
});
test('عزل: رفع حد الأسبوع بيشيل تنبيه الأسبوع بس وتنبيه الراحة وباقي أرقام الجدول زي ما هي، والتغيير في السجل', async () => {
  const before = await roster();
  const e1 = before.employees.find(e => e.id === 1), e2 = before.employees.find(e => e.id === 2);
  assert.ok(e1.warnings.some(w => w.type === 'weekly_hours'), '54 ساعة بتنبّه على 48'); assert.ok(e2.warnings.some(w => w.type === 'rest'));
  assert.strictEqual(await put('o', { roster_week_limit_h: '60' }), 200);
  const after = await roster();
  const a1 = after.employees.find(e => e.id === 1), a2 = after.employees.find(e => e.id === 2);
  assert.ok(!a1.warnings.some(w => w.type === 'weekly_hours'), 'حد 60: 54 ساعة مش بتنبّه');
  assert.strictEqual(a1.weekly_hours, e1.weekly_hours, 'عدد الساعات نفسه');
  assert.deepStrictEqual(a2.warnings, e2.warnings, 'تنبيه الراحة نفسه');
  assert.strictEqual(await put('o', { roster_week_limit_h: '48' }), 200);
  assert.strictEqual(sig(await roster()), sig(before), 'الرجوع لـ48 يرجّع نفس الجدول');
  const au = JSON.stringify(db.prepare("SELECT * FROM audit_log WHERE action='payroll_settings_updated'").all());
  assert.match(au, /roster_week_limit_h: 48 -> 60/);
});
test('عزل: حد الراحة 12 ساعة بينبّه على 12 ساعة راحة ومش بيمس تنبيه الأسبوع', async () => {
  const b = await roster();
  assert.strictEqual(await put('o', { roster_rest_h: '12' }), 200);
  const a = await roster();
  assert.deepStrictEqual(a.employees.find(e => e.id === 1).warnings, b.employees.find(e => e.id === 1).warnings);
  assert.strictEqual(await put('o', { roster_rest_h: '11' }), 200);
});
test('الجلسة والقفل: الكوكي بعد التغيير، والحساب بيتقفل بعد 3', async () => {
  assert.strictEqual(await put('o', { session_hours: '2', login_max_fails: '3' }), 200);
  const argon2 = require('argon2'); const h = await argon2.hash('Good-pass-12345');
  db.prepare(`INSERT INTO users (id, username, password_hash, display_name, role, employee_id, branch_id, must_change, active, demo) VALUES (9,'lk',?,?,?,NULL,1,0,1,0)`).run(h, 'lk', 'employee');
  const login = (pw) => fetch(base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'lk', password: pw }) });
  const ok1 = await login('Good-pass-12345'); assert.strictEqual(ok1.status, 200);
  assert.match(ok1.headers.get('set-cookie') || '', /Max-Age=7200/);
  const st = []; for (let i = 0; i < 3; i++) st.push((await login('bad-' + i)).status);
  assert.deepStrictEqual(st, [401, 401, 401]);
  assert.strictEqual((await login('Good-pass-12345')).status, 401, 'مقفول بعد 3 غلط');
});
