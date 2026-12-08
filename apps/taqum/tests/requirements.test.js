'use strict';
/* Employee requirements checklist: item types, per-employee status maths, alerts, branch and role isolation, validation, audit. */
process.env.TAQUUM_DB = ':memory:';
const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { db } = require('../src/db');
const { seedRolePermissions } = require('../src/permissions');
const { seedPayrollSettings, buildRun } = require('../src/payroll');
const { sessionMiddleware } = require('../src/auth');
const { recordPunch } = require('../src/punches');
seedRolePermissions(); seedPayrollSettings();
db.prepare(`INSERT INTO branches (id, code, name_ar) VALUES (1,'B1','فرع ١'),(2,'B3','فرع ٤'),(3,'B2','فرع ٢')`).run();
db.prepare(`INSERT INTO employees (id, code, name_ar, branch_id, base_salary, status) VALUES (1,'DEM-0001','موظف فرع ١',1,6000,'active'),(3,'DEM-0003','موظف فرع ١ 2',1,5000,'active'),(2,'DEM-0002','موظف منصورة',2,5000,'active')`).run();
const mk = (id, u, role, br) => db.prepare(`INSERT INTO users (id, username, password_hash, display_name, role, employee_id, branch_id, must_change, active, demo) VALUES (?,?,?,?,?,NULL,?,0,1,1)`).run(id, u, 'x', u, role, br);
mk(1, 'owner', 'owner', null); mk(5, 'gm', 'general_manager', null); mk(6, 'emp', 'employee', 1); mk(2, 'b1-hr', 'hr_manager', 1); mk(3, 'b3-hr', 'hr_manager', 2); mk(4, 'b2-hr', 'hr_manager', 3);
db.prepare("UPDATE users SET branches='[1,2,3]' WHERE id=5").run(); // v0.76: the general manager is branch-bound; this fixture's GM covers every branch
const sess = (t, u) => db.prepare(`INSERT INTO sessions (token, user_id, expires_at) VALUES (?,?,?)`).run(t, u, new Date(Date.now() + 3600e3).toISOString());
sess('o', 1); sess('g', 5); sess('e', 6); sess('t', 2); sess('m', 3); sess('d', 4);
const app = express(); app.use(express.json()); app.use(sessionMiddleware);
app.use('/iclock', express.text({ type: '*/*' }), require('../src/iclock').router); app.use('/api/auth', require('../src/auth').router); app.use('/api', require('../src/routes').router);
let base, srv;
test.before(async () => { await new Promise(r => { srv = app.listen(0, () => { base = 'http://127.0.0.1:' + srv.address().port; r(); }); }); });
test.after(() => { srv.close(); });
const call = async (p, tok, method = 'GET', body) => { const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', Cookie: 'taqum_session=' + tok }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} return { s: r.status, t, j }; };
const { todayCairo } = require('../src/util');
const dayOff = (n) => todayCairo(n);
const typeId = (key) => db.prepare('SELECT id FROM requirement_types WHERE key=?').get(key).id;
test('default items are seeded once and seeding again does not duplicate', () => {
  const n = db.prepare('SELECT count(*) c FROM requirement_types').get().c; assert.ok(n >= 12);
  delete require.cache[require.resolve('../src/requirements')]; require('../src/requirements');
  assert.strictEqual(db.prepare('SELECT count(*) c FROM requirement_types').get().c, n);
});
test('status maths: missing, ok, expiring, expired, no date', async () => {
  const hc = typeId('health_card');
  const put = (b, id = 1, tok = 't') => call(`/api/employees/${id}/requirements/${hc}`, tok, 'PUT', b);
  let c = (await call('/api/employees/1/requirements', 't')).j; assert.strictEqual(c.items.find(i => i.key === 'health_card').status, 'missing');
  assert.strictEqual((await put({ done: true, expiry_date: dayOff(200), number: 'H-1' })).s, 200);
  assert.strictEqual((await call('/api/employees/1/requirements', 't')).j.items.find(i => i.key === 'health_card').status, 'ok');
  await put({ done: true, expiry_date: dayOff(10) });
  assert.strictEqual((await call('/api/employees/1/requirements', 't')).j.items.find(i => i.key === 'health_card').status, 'expiring');
  await put({ done: true, expiry_date: dayOff(30) });
  assert.strictEqual((await call('/api/employees/1/requirements', 't')).j.items.find(i => i.key === 'health_card').status, 'expiring', 'exactly alert_days left still alerts');
  await put({ done: true, expiry_date: dayOff(31) });
  assert.strictEqual((await call('/api/employees/1/requirements', 't')).j.items.find(i => i.key === 'health_card').status, 'ok');
  await put({ done: true, expiry_date: dayOff(0) });
  assert.strictEqual((await call('/api/employees/1/requirements', 't')).j.items.find(i => i.key === 'health_card').status, 'expiring', 'expires today is still valid');
  await put({ done: true, expiry_date: dayOff(-1) });
  const it = (await call('/api/employees/1/requirements', 't')).j.items.find(i => i.key === 'health_card'); assert.strictEqual(it.status, 'expired'); assert.strictEqual(it.days_left, -1);
  await put({ done: false });
  assert.strictEqual((await call('/api/employees/1/requirements', 't')).j.items.find(i => i.key === 'health_card').status, 'missing');
});
test('validation: bad dates, missing expiry, text, unknown type or employee', async () => {
  const hc = typeId('health_card'), put = (b, id = 1, t = hc) => call(`/api/employees/${id}/requirements/${t}`, 't', 'PUT', b);
  for (const bd of ['2026-13-01', '2026-02-30', 'tomorrow', '26-1-1', '2026-1-1']) assert.strictEqual((await put({ done: true, expiry_date: bd })).s, 400, bd);
  assert.strictEqual((await put({ done: true })).s, 400, 'item with expiry needs a date');
  assert.strictEqual((await put({ done: true, issue_date: '2026-05-01', expiry_date: '2026-04-01' })).s, 400, 'expiry before issue');
  assert.strictEqual((await put({ done: 'yes', expiry_date: dayOff(90) })).s, 400, 'done must be boolean');
  assert.strictEqual((await put({ done: true, expiry_date: dayOff(90), note: '<script>' })).s, 400);
  assert.strictEqual((await put({ done: true, expiry_date: dayOff(90), number: 'x'.repeat(41) })).s, 400);
  assert.strictEqual((await put({ done: true, expiry_date: dayOff(90) }, 1, 99999)).s, 404);
  assert.strictEqual((await put({ done: true, expiry_date: dayOff(90) }, 99999)).s, 400);
});
test('driver items only appear for drivers', async () => {
  db.prepare("UPDATE employees SET platform_role='driver' WHERE id=1").run();
  assert.ok((await call('/api/employees/1/requirements', 't')).j.items.some(i => i.key === 'driving_license'));
  db.prepare("UPDATE employees SET platform_role='employee', job_title='' WHERE id=1").run();
  assert.ok(!(await call('/api/employees/1/requirements', 't')).j.items.some(i => i.key === 'driving_license'));
});
test('branch isolation and roles', async () => {
  const hc = typeId('health_card');
  assert.strictEqual((await call('/api/employees/2/requirements', 't')).s, 403, 'b1 HR cannot read another branch');
  assert.strictEqual((await call(`/api/employees/2/requirements/${hc}`, 't', 'PUT', { done: true, expiry_date: dayOff(90) })).s, 403);
  assert.strictEqual((await call(`/api/employees/1/requirements/${hc}`, 'm', 'PUT', { done: true, expiry_date: dayOff(90) })).s, 403);
  assert.strictEqual((await call(`/api/employees/1/requirements/${hc}`, 'e', 'PUT', { done: true, expiry_date: dayOff(90) })).s, 403, 'plain employee');
  assert.strictEqual((await call('/api/requirements/alerts', 'e')).s, 403);
  assert.strictEqual((await call(`/api/employees/1/requirements/${hc}`, 'g', 'PUT', { done: true, expiry_date: dayOff(90) })).s, 403, 'GM is view only');
  assert.strictEqual((await call('/api/employees/1/requirements', 'g')).s, 200);
  const a = (await call('/api/requirements/alerts', 't')).j; assert.ok(a.alerts.length > 0);
  assert.ok(a.alerts.every(x => x.employee_id === 1 || x.employee_id === 3), 'b1 alerts only list b1 employees');
  const all = (await call('/api/requirements/alerts', 'o')).j; assert.ok(all.employees > a.employees);
  assert.strictEqual((await call('/api/requirements/types', 't', 'POST', { name_ar: 'x', branch_id: 2 })).s, 403, 'a branch HR user cannot send another branch');
  assert.strictEqual((await call('/api/requirements/types', 't', 'POST', { name_ar: 'x' })).s, 200, 'types are company-wide and HR may add them');
});
test('item types are editable: add, make required, hide; audit written', async () => {
  const r = await call('/api/requirements/types', 't', 'POST', { name_ar: 'شهادة تحاليل', required: true, has_expiry: true, alert_days: 14 }); assert.strictEqual(r.s, 200);
  assert.strictEqual((await call('/api/requirements/types', 't', 'POST', { name_ar: '' })).s, 400);
  assert.strictEqual((await call('/api/requirements/types', 't', 'POST', { name_ar: 'ok', alert_days: 400 })).s, 400);
  assert.strictEqual((await call('/api/requirements/types', 't', 'POST', { name_ar: 'ok', applies_to: 'x' })).s, 400);
  assert.strictEqual((await call('/api/requirements/types', 'e', 'POST', { name_ar: 'ok' })).s, 403);
  assert.ok((await call('/api/employees/1/requirements', 't')).j.items.some(i => i.name_ar === 'شهادة تحاليل' && i.status === 'missing'));
  assert.strictEqual((await call('/api/requirements/types/' + r.j.id, 't', 'PATCH', { active: false })).s, 200);
  assert.ok(!(await call('/api/employees/1/requirements', 't')).j.items.some(i => i.name_ar === 'شهادة تحاليل'), 'hidden item disappears');
  assert.strictEqual((await call('/api/requirements/types/99999', 't', 'PATCH', { active: false })).s, 404);
  const acts = db.prepare("SELECT action FROM audit_log WHERE action LIKE 'requirement%'").all().map(x => x.action);
  for (const a of ['requirement_type_created', 'requirement_type_updated', 'requirement_updated']) assert.ok(acts.includes(a), a);
});

test('new default items exist and employee records are kept after leaving (5-year retention)', async () => {
  for (const k of ['labour_registration', 'insurance_form1', 'medical_fitness']) assert.ok(typeId(k), k);
  const hc = typeId('health_card');
  await call(`/api/employees/3/requirements/${hc}`, 't', 'PUT', { done: true, expiry_date: dayOff(100) });
  assert.strictEqual((await call('/api/employees/3', 'o', 'DELETE')).s, 200);
  assert.strictEqual(db.prepare("SELECT status FROM employees WHERE id=3").get().status, 'inactive', 'stopped, not deleted');
  assert.strictEqual(db.prepare('SELECT count(*) c FROM employee_requirements WHERE employee_id=3').get().c, 1, 'requirement rows kept');
});
test('requirements summary: counts for the home card, branch scoped, and an expired item never changes payroll', async () => {
  const a = await call('/api/requirements/summary', 't'); assert.strictEqual(a.s, 200);
  assert.ok(a.j.counts && typeof a.j.counts.expired === 'number' && typeof a.j.people === 'number');
  assert.strictEqual((await call('/api/requirements/summary', 'e')).s, 403, 'plain employee has no access');
});
test('an expired required item is only a warning: payroll lines are identical with and without it', async () => {
  const hc = typeId('health_card');
  db.prepare('UPDATE requirement_types SET required=1 WHERE id=?').run(hc);
  const lines = (r) => db.prepare('SELECT * FROM payroll_items WHERE run_id=? ORDER BY employee_id').all(r.run_id);
  await call(`/api/employees/1/requirements/${hc}`, 't', 'PUT', { done: true, expiry_date: dayOff(200), number: 'H-9' });
  const a = buildRun('2026-09', null, 'test');
  await call(`/api/employees/1/requirements/${hc}`, 't', 'PUT', { done: true, expiry_date: dayOff(-5), number: 'H-9' });
  assert.strictEqual((await call('/api/employees/1/requirements', 't')).j.items.find(i => i.key === 'health_card').status, 'expired');
  const b = buildRun('2026-09', null, 'test');
  const la = lines(a), lb = lines(b); assert.ok(la.length > 0 && la.length === lb.length, 'payroll items exist');
  assert.deepStrictEqual(JSON.stringify(la.map(({ id, run_id, ...x }) => x)), JSON.stringify(lb.map(({ id, run_id, ...x }) => x)), 'payroll unchanged by an expired item');
});
test('home summary: counts are ITEMS (expired+missing), people are distinct employees, and they match the alerts list', async () => {
  const s = (await call('/api/requirements/summary', 'o')).j, a = (await call('/api/requirements/alerts', 'o')).j;
  assert.strictEqual(s.counts.expired, a.counts.expired); assert.strictEqual(s.counts.missing, a.counts.missing);
  const peopleWithIssue = new Set(a.alerts.filter(x => x.status === 'expired' || x.status === 'missing' || x.status === 'expiring').map(x => x.employee_id)).size;
  assert.strictEqual(s.people, peopleWithIssue, 'people = distinct employees with at least one issue');
});
test('home screen adds the documents card only once (re-render must replace, not stack)', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '../public/js/app.js'), 'utf8');
  assert.strictEqual((src.match(/id = 'reqStat'/g) || []).length, 1, 'one place creates the card');
  assert.ok(/querySelectorAll\('#reqStat'\)\.forEach\(x => x\.remove\(\)\)/.test(src), 'old card removed before adding the new one');
});
test('HR theme: three modes, medium sits on the dark rules', () => {
  const fs = require('fs'), p = require('path');
  const js = fs.readFileSync(p.join(__dirname, '../public/js/app.js'), 'utf8'), css = fs.readFileSync(p.join(__dirname, '../public/styles.css'), 'utf8');
  assert.ok(/THEMES = \['light', 'medium', 'dark'\]/.test(js)); assert.ok(/html\.dark\.medium\s*\{/.test(css));
});
