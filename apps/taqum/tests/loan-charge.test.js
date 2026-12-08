'use strict';
/* Visiting employees: the host branch is charged for loan days (daily rate + bonus); one ledger event per home/host/month, booked once. */
process.env.TAQUUM_DB = ':memory:'; process.env.ACC_URL = 'http://127.0.0.1:1'; process.env.ACC_FEED_KEY = 'acc-test-key';
const test = require('node:test'); const assert = require('node:assert');
const { db } = require('../src/db');
const { seedRolePermissions } = require('../src/permissions'); const { seedPayrollSettings, buildRun, getSettings } = require('../src/payroll');
const { recordPunch } = require('../src/punches'); const { pushPayrollToLedger } = require('../src/integration');
seedRolePermissions(); seedPayrollSettings();
db.prepare(`INSERT INTO branches (id, code, slug, name_ar) VALUES (1,'B1','b1','فرع ١'),(2,'B3','b3','فرع ٤'),(3,'B2','b2','فرع ٢')`).run();
db.prepare(`INSERT INTO employees (id, code, name_ar, branch_id, base_salary, status) VALUES (1,'DEM-0001','موظف فرع ١',1,6000,'active'),(2,'DEM-0002','موظف تاني فرع ١',1,3000,'active'),(3,'DEM-0003','موظف منصورة',2,5000,'active')`).run();
const loan = (e, f, t, a, b, bonus, st = 'active') => db.prepare(`INSERT INTO branch_loans (employee_id, from_branch_id, to_branch_id, start_date, end_date, bonus_per_day, status) VALUES (?,?,?,?,?,?,?)`).run(e, f, t, a, b, bonus, st);
const work = (code, d) => { recordPunch({ employeeCode: code, ts: d + 'T09:00:00', type: 'in', method: 'kiosk', source: 'kiosk' }); recordPunch({ employeeCode: code, ts: d + 'T17:00:00', type: 'out', method: 'kiosk', source: 'kiosk' }); };
loan(1, 1, 2, '2026-11-10', '2026-11-12', 100); loan(2, 1, 3, '2026-11-17', '2026-11-18', 0); loan(3, 2, 1, '2026-11-24', '2026-11-25', 50, 'cancelled');
for (const d of ['2026-11-10', '2026-11-11']) work('DEM-0001', d);
for (const d of ['2026-11-17']) work('DEM-0002', d);
for (const d of ['2026-11-24']) work('DEM-0003', d);
const run = buildRun('2026-11', 1, 'test');
const det = (id) => JSON.parse(db.prepare(`SELECT details FROM payroll_items WHERE run_id=? AND employee_id=?`).get(run.run_id, id).details);
const wd = parseFloat(getSettings().work_days_per_month || getSettings().work_days) || 26;

test('charge per loan = worked days x daily rate + days x bonus, only for worked days', () => {
  const c = det(1).loan_charges; assert.strictEqual(c.length, 1); assert.strictEqual(c[0].days, 2); assert.strictEqual(c[0].to_branch_id, 2);
  const daily = Math.round(6000 / (c[0].daily ? 6000 / c[0].daily : wd) * 100) / 100;
  assert.strictEqual(c[0].bonus, 200); assert.ok(Math.abs(c[0].charge - (2 * c[0].daily + 200)) < 0.011, JSON.stringify(c[0]));
  assert.ok(c[0].daily > 0 && c[0].daily < 6000);
  assert.strictEqual(det(2).loan_charges[0].bonus, 0); assert.strictEqual(det(2).loan_charges[0].days, 1);
});
test('cancelled loan and employees without loans carry no charge', () => { const r = db.prepare(`SELECT details FROM payroll_items WHERE run_id=? AND employee_id=3`).get(run.run_id); assert.ok(!r || !JSON.parse(r.details).loan_charges); });
test('one event per home/host/month with the summed amount; booked once; branch slugs not ids', () => {
  pushPayrollToLedger('2026-11'); const evs = db.prepare(`SELECT path, payload FROM outbound_events WHERE target='acc' AND path='/api/events/loan-charge'`).all().map(r => JSON.parse(r.payload));
  assert.strictEqual(evs.length, 2);
  const a = evs.find(e => e.to_branch === 'b3'), b = evs.find(e => e.to_branch === 'b2');
  assert.strictEqual(a.from_branch, 'b1'); assert.strictEqual(a.event_id, 'hrloan-2026-11-b1-b3'); assert.ok(Math.abs(a.amount - det(1).loan_charges[0].charge) < 0.011);
  assert.ok(Math.abs(b.amount - det(2).loan_charges[0].charge) < 0.011);
  const n = db.prepare(`SELECT COUNT(*) n FROM outbound_events WHERE path='/api/events/loan-charge'`).get().n;
  pushPayrollToLedger('2026-11'); assert.strictEqual(db.prepare(`SELECT COUNT(*) n FROM outbound_events WHERE path='/api/events/loan-charge'`).get().n, n, 'second finalize does not double-book');
});
test('month with no loan days posts no loan event', () => { buildRun('2026-10', 1, 'test'); const n = db.prepare(`SELECT COUNT(*) n FROM outbound_events WHERE path='/api/events/loan-charge'`).get().n; pushPayrollToLedger('2026-10'); assert.strictEqual(db.prepare(`SELECT COUNT(*) n FROM outbound_events WHERE path='/api/events/loan-charge'`).get().n, n); });

// ---- host HR sets the loan day rate ----
test('loan day rate: employee gets the host rate instead of the home rate; host is charged days x rate + bonus; home credit is the rest', () => {
  db.prepare(`INSERT INTO employees (id, code, name_ar, branch_id, base_salary, status) VALUES (4,'DEM-0004','موظف أجر',1,7800,'active')`).run();
  db.prepare(`INSERT INTO branch_loans (employee_id, from_branch_id, to_branch_id, start_date, end_date, bonus_per_day, day_rate) VALUES (4,1,2,'2026-09-01','2026-09-02',0,500)`).run();
  for (const d of ['2026-09-01', '2026-09-02']) work('DEM-0004', d);
  const r9 = buildRun('2026-09', 1, 'test'); const it = db.prepare(`SELECT bonuses, details FROM payroll_items WHERE run_id=? AND employee_id=4`).get(r9.run_id); const c = JSON.parse(it.details).loan_charges[0];
  assert.strictEqual(c.daily, 500); assert.ok(c.home_daily > 0 && c.home_daily < 500); assert.ok(Math.abs(c.charge - 1000) < 0.011);
  assert.ok(Math.abs(it.bonuses - 2 * (500 - c.home_daily)) < 0.02, 'pay rises by (host rate - home rate) x days: ' + it.bonuses);
});

// ---- who may set the rate (HTTP) ----
const express = require('express'); const { sessionMiddleware } = require('../src/auth');
const mk = (id, u, role, br) => db.prepare(`INSERT INTO users (id, username, password_hash, display_name, role, employee_id, branch_id, must_change, active, demo) VALUES (?,?,?,?,?,NULL,?,0,1,1)`).run(id, u, 'x', u, role, br);
mk(1, 'owner', 'owner', null); mk(2, 'b1-hr', 'hr_manager', 1); mk(3, 'b3-hr', 'hr_manager', 2); mk(4, 'b2-hr', 'hr_manager', 3);
const sess = (t, u) => db.prepare(`INSERT INTO sessions (token, user_id, expires_at) VALUES (?,?,?)`).run(t, u, new Date(Date.now() + 3600e3).toISOString());
sess('o', 1); sess('t', 2); sess('m', 3); sess('d', 4);
const app = express(); app.use(express.json()); app.use(sessionMiddleware); app.use('/api/auth', require('../src/auth').router); app.use('/api', require('../src/routes').router);
let base, srv; test.before(async () => { await new Promise(r => { srv = app.listen(0, () => { base = 'http://127.0.0.1:' + srv.address().port; r(); }); }); }); test.after(() => srv.close());
const call = async (p, tok, body) => { const r = await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: 'taqum_session=' + tok }, body: JSON.stringify(body || {}) }); return { s: r.status, j: await r.json().catch(() => ({})) }; };
test('only the host branch HR (or owner) sets the day rate; validated; audited; refused after the month is final', async () => {
  const id = db.prepare(`INSERT INTO branch_loans (employee_id, from_branch_id, to_branch_id, start_date, end_date, bonus_per_day) VALUES (3,2,1,'2026-12-01','2026-12-03',0)`).run().lastInsertRowid;
  assert.strictEqual((await call(`/api/loans/${id}/rate`, 'm', { day_rate: 400 })).s, 403, 'home branch cannot');
  assert.strictEqual((await call(`/api/loans/${id}/rate`, 'd', { day_rate: 400 })).s, 403, 'other branch cannot');
  for (const bad of [0, -5, 'abc', null]) assert.strictEqual((await call(`/api/loans/${id}/rate`, 't', { day_rate: bad })).s, 400);
  assert.strictEqual((await call(`/api/loans/${id}/rate`, 't', { day_rate: 5000 })).s, 400, 'above 3x his day needs the owner');
  assert.strictEqual((await call(`/api/loans/${id}/rate`, 't', { day_rate: 220 })).s, 200); assert.strictEqual(db.prepare('SELECT day_rate FROM branch_loans WHERE id=?').get(id).day_rate, 220);
  assert.strictEqual((await call(`/api/loans/${id}/rate`, 't', { day_rate: 250 })).s, 200, 'editable');
  assert.strictEqual((await call(`/api/loans/${id}/rate`, 'o', { day_rate: 5000 })).s, 200, 'owner may go above');
  assert.ok(db.prepare(`SELECT COUNT(*) n FROM audit_log WHERE action='loan_rate_set'`).get().n >= 3);
  db.prepare(`INSERT INTO payroll_runs (month, status) VALUES ('2026-12','final')`).run();
  assert.strictEqual((await call(`/api/loans/${id}/rate`, 't', { day_rate: 260 })).s, 409, 'final month locked');
  const c = await call('/api/loans', 't', { employee_code: 'DEM-0001', to_branch_id: 3, start_date: '2027-01-05', end_date: '2027-01-06', day_rate: 300 });
  assert.strictEqual(c.s, 200); assert.strictEqual(c.j.loan.day_rate, null, 'home branch cannot set the host rate at creation');
});
