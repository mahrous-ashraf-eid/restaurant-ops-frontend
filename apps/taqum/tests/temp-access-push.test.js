'use strict';
/* v0.80 temp access push: a loan (create / renew / cancel) queues a signed event for the cashier app
   (POST /api/events/temp-access, X-FH-Key), one event per loan+action+end date, carrying the employee
   code, the host branch and the dates only - never pay, advances or any money field. */
process.env.TAQUUM_DB = ':memory:';
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const express = require('express');
const { db } = require('../src/db');
const { seedRolePermissions } = require('../src/permissions');
const { seedPayrollSettings } = require('../src/payroll');
const { sessionMiddleware } = require('../src/auth');
const { pushTempAccess, flushQueue } = require('../src/integration');
seedRolePermissions(); seedPayrollSettings();
db.prepare(`INSERT INTO branches (id, code, slug, name_ar) VALUES (1,'B1','b1','فرع ١'),(2,'B3','b3','فرع ٤'),(3,'B2','b2','فرع ٢')`).run();
db.prepare(`INSERT INTO employees (id, code, name_ar, branch_id, base_salary, status) VALUES (1,'DEM-0001','موظف فرع ١',1,6000,'active')`).run();
db.prepare(`INSERT INTO users (id, username, password_hash, display_name, role, employee_id, branch_id, must_change, active, demo) VALUES (1,'owner','x','owner','owner',NULL,NULL,0,1,1)`).run();
db.prepare(`INSERT INTO sessions (token, user_id, expires_at) VALUES ('o',1,?)`).run(new Date(Date.now() + 3600e3).toISOString());
db.prepare(`INSERT INTO integration_keys (app, api_key, direction, active) VALUES ('cashier','fh-cashier-out-key','out',1)`).run();
const app = express(); app.use(express.json()); app.use(sessionMiddleware);
app.use('/api/auth', require('../src/auth').router); app.use('/api', require('../src/routes').router);
let base, srv;
test.before(async () => { await new Promise(r => { srv = app.listen(0, () => { base = 'http://127.0.0.1:' + srv.address().port; r(); }); }); });
test.after(() => { srv.close(); });
const call = async (p, tok, method = 'GET', body) => { const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', Cookie: 'taqum_session=' + tok }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} return { s: r.status, t, j }; };
const cashierRows = () => db.prepare(`SELECT * FROM outbound_events WHERE target='cashier' ORDER BY id`).all();

test('loan create queues one grant event with code, host branch and dates only', async () => {
  const r = await call('/api/loans', 'o', 'POST', { employee_code: 'DEM-0001', to_branch_id: 2, start_date: '2027-01-01', end_date: '2027-03-01' });
  assert.strictEqual(r.s, 200, r.t);
  const rows = cashierRows();
  assert.strictEqual(rows.length, 1);
  const p = JSON.parse(rows[0].payload);
  assert.strictEqual(rows[0].path, '/api/events/temp-access');
  assert.strictEqual(p.action, 'grant');
  assert.strictEqual(p.employee_code, 'DEM-0001');
  assert.strictEqual(p.branch, 'b3');
  assert.strictEqual(p.starts_at, '2027-01-01');
  assert.strictEqual(p.ends_at, '2027-03-01');
  assert.strictEqual(p.loan_id, String(r.j.loan.id));
  assert.ok(p.event_id.startsWith('taqum-temp-grant-'));
  assert.strictEqual(p.demo, true);
  // no money, no names: only the agreed contract fields
  assert.deepStrictEqual(Object.keys(p).sort(), ['action', 'branch', 'demo', 'employee_code', 'ends_at', 'event_id', 'loan_id', 'starts_at']);
});

test('re-queueing the same loan does not duplicate the event', async () => {
  const loan = db.prepare(`SELECT * FROM branch_loans WHERE id=1`).get();
  assert.strictEqual(pushTempAccess(loan, 'grant'), 0);
  assert.strictEqual(cashierRows().length, 1);
});

test('renewal queues a fresh grant with the new end date', async () => {
  const r = await call('/api/loans/1/renew', 'o', 'POST', { new_end_date: '2027-04-15' });
  assert.strictEqual(r.s, 200, r.t);
  const rows = cashierRows();
  assert.strictEqual(rows.length, 2);
  const p = JSON.parse(rows[1].payload);
  assert.strictEqual(p.action, 'grant');
  assert.strictEqual(p.ends_at, '2027-04-15');
  assert.notStrictEqual(p.event_id, JSON.parse(rows[0].payload).event_id);
});

test('cancel queues a cancel event for the same loan', async () => {
  const r = await call('/api/loans/1/cancel', 'o', 'POST', {});
  assert.strictEqual(r.s, 200, r.t);
  const rows = cashierRows();
  assert.strictEqual(rows.length, 3);
  const p = JSON.parse(rows[2].payload);
  assert.strictEqual(p.action, 'cancel');
  assert.strictEqual(p.employee_code, 'DEM-0001');
  assert.strictEqual(p.branch, 'b3');
});

test('without CASHIER_URL the events wait in the queue', async () => {
  delete process.env.CASHIER_URL;
  await flushQueue();
  assert.ok(cashierRows().every(r => r.status === 'pending'), 'nothing sent while the target is unset');
});

test('the queue posts them to the cashier with the out key', async () => {
  const seen = [];
  const stub = http.createServer((req, res) => {
    let b = ''; req.on('data', c => b += c); req.on('end', () => { seen.push({ url: req.url, key: req.headers['x-fh-key'], body: JSON.parse(b || '{}') }); res.writeHead(201, { 'content-type': 'application/json' }); res.end('{"ok":true}'); });
  });
  await new Promise(r => stub.listen(0, r));
  process.env.CASHIER_URL = 'http://127.0.0.1:' + stub.address().port;
  await flushQueue();
  await new Promise(r => setTimeout(r, 300));
  stub.close();
  assert.strictEqual(seen.length, 3);
  assert.ok(seen.every(x => x.url === '/api/events/temp-access'));
  assert.ok(seen.every(x => x.key === 'fh-cashier-out-key'), 'signed with the cashier out key');
  assert.deepStrictEqual(seen.map(x => x.body.action), ['grant', 'grant', 'cancel']);
  assert.ok(cashierRows().every(r => r.status === 'sent'), 'queue marked sent');
  delete process.env.CASHIER_URL;
});
