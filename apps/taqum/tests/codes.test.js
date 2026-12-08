'use strict';
/* Employee codes: globally unique, per-branch prefix for new employees, legacy codes untouched, pickup lookup exact. */
process.env.TAQUUM_DB = ':memory:';
const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { db } = require('../src/db');
const { seedRolePermissions } = require('../src/permissions');
const { seedPayrollSettings } = require('../src/payroll');
const { sessionMiddleware } = require('../src/auth');
seedRolePermissions(); seedPayrollSettings();
db.prepare(`INSERT INTO branches (id, code, slug, name_ar) VALUES (1,'B1','b1','فرع ١'),(2,'b2','b2','فرع ٢'),(3,'B3','b3','فرع ٤')`).run();
db.prepare(`INSERT INTO employees (id, code, name_ar, branch_id, base_salary, status) VALUES (1,'DEM-0001','قديم فرع ١',1,6000,'active')`).run();
const mk = (id, u, role, br) => db.prepare(`INSERT INTO users (id, username, password_hash, display_name, role, employee_id, branch_id, must_change, active, demo) VALUES (?,?,?,?,?,NULL,?,0,1,1)`).run(id, u, 'x', u, role, br);
mk(1, 'owner', 'owner', null); mk(2, 'b1-hr', 'hr_manager', 1); mk(3, 'b2-hr', 'hr_manager', 2);
const sess = (t, u) => db.prepare(`INSERT INTO sessions (token, user_id, expires_at) VALUES (?,?,?)`).run(t, u, new Date(Date.now() + 3600e3).toISOString());
sess('o', 1); sess('t', 2); sess('d', 3);
const app = express(); app.use(express.json()); app.use(sessionMiddleware);
app.use('/api/auth', require('../src/auth').router); app.use('/api', require('../src/routes').router);
let base, srv;
test.before(async () => { await new Promise(r => { srv = app.listen(0, () => { base = 'http://127.0.0.1:' + srv.address().port; r(); }); }); });
test.after(() => { srv.close(); });
const call = async (p, tok, method = 'GET', body) => { const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', Cookie: 'taqum_session=' + tok }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} return { s: r.status, t, j }; };
const hire = async (tok, name, branch) => (await call('/api/employees', tok, 'POST', { name_ar: name, branch_id: branch, base_salary: 5000 }));
const codeOf = (name) => db.prepare('SELECT code FROM employees WHERE name_ar=?').get(name).code;

test('new employees get a per-branch prefix; old codes stay', async () => {
  assert.strictEqual((await hire('t', 'جديد فرع ١ 1', 1)).s, 200); assert.strictEqual(codeOf('جديد فرع ١ 1'), 'B1-001');
  assert.strictEqual((await hire('t', 'جديد فرع ١ 2', 1)).s, 200); assert.strictEqual(codeOf('جديد فرع ١ 2'), 'B1-002');
  assert.strictEqual((await hire('d', 'جديد فرع ٢', 2)).s, 200); assert.strictEqual(codeOf('جديد فرع ٢'), 'B2-001', 'slug-derived prefix');
  assert.strictEqual((await hire('o', 'جديد منصورة', 3)).s, 200); assert.strictEqual(codeOf('جديد منصورة'), 'B3-001');
  assert.strictEqual(codeOf('قديم فرع ١'), 'DEM-0001');
});
test('codes are unique in the database', () => {
  assert.throws(() => db.prepare(`INSERT INTO employees (code, name_ar, branch_id, status) VALUES ('B1-001','نسخة',2,'active')`).run(), /UNIQUE/);
  const all = db.prepare('SELECT code FROM employees').all().map(r => r.code); assert.strictEqual(new Set(all).size, all.length);
});
test('owner edits the prefix; branch users cannot; duplicates refused', async () => {
  assert.strictEqual((await call('/api/branches/2', 'o', 'PATCH', { code_prefix: 'dmh' })).s, 200);
  assert.strictEqual((await hire('d', 'بعد التغيير', 2)).s, 200); assert.strictEqual(codeOf('بعد التغيير'), 'DMH-001');
  assert.strictEqual((await call('/api/branches/2', 'd', 'PATCH', { code_prefix: 'XYZ' })).s, 403);
  assert.strictEqual((await call('/api/branches/2', 'o', 'PATCH', { code_prefix: 'B1' })).s, 409);
  assert.strictEqual((await call('/api/branches/2', 'o', 'PATCH', { code_prefix: 'a1' })).s, 400);
  assert.strictEqual(codeOf('جديد فرع ٢'), 'B2-001', 'existing code not rewritten');
});
test('pickup lookup returns exactly the matching person and nobody else', async () => {
  const a = await call('/api/loans/lookup?code=b1-001', 'd'); assert.strictEqual(a.j.employee.name_ar, 'جديد فرع ١ 1'); assert.strictEqual(a.j.employee.branch_name, 'فرع ١'); assert.ok('job_title' in a.j.employee && 'dept' in a.j.employee); assert.ok(!/base_salary|national_id|phone|salary/.test(a.t), 'no salary or ID in lookup');
  const b = await call('/api/loans/lookup?code=B2-001', 'o'); assert.strictEqual(b.j.employee.name_ar, 'جديد فرع ٢');
  assert.strictEqual((await call('/api/loans/lookup?code=B1-00', 'o')).s, 404, 'no partial match');
  assert.strictEqual((await call('/api/loans/lookup?code=DEM-0001', 'o')).j.employee.name_ar, 'قديم فرع ١');
});
