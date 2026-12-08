'use strict';
/* finalized payroll -> one payroll event per branch for the accounting ledger, booked once */
process.env.TAQUUM_DB = ':memory:';
process.env.ACC_URL = 'http://127.0.0.1:1';
process.env.ACC_FEED_KEY = 'acc-test-key';
const test = require('node:test');
const assert = require('node:assert');
const { db } = require('../src/db');

db.prepare(`INSERT INTO branches (code, slug, name_ar) VALUES ('B1', 'b1', 'فرع ١')`).run();
db.prepare(`INSERT INTO employees (code, name_ar, branch_id, base_salary, status) VALUES ('DEM-0001', 'اختبار', 1, 6000, 'active')`).run();
db.prepare(`INSERT INTO payroll_runs (month, status) VALUES ('2026-11', 'final')`).run();
db.prepare(`INSERT INTO payroll_items (run_id, employee_id, code, name, branch, base, ot_pay, late_deduct, absence_deduct, insurance_emp, tax, advances, penalties, bonuses, net)
  VALUES (1, 1, 'DEM-0001', 'اختبار', 'فرع ١', 6000, 300, 50, 100, 660, 120, 500, 50, 200, 4820)`).run();
const { pushPayrollToLedger, flushQueue } = require('../src/integration');

test('payroll event: gross is earned pay after deductions, branch is the slug, booked once', () => {
  assert.strictEqual(pushPayrollToLedger('2026-11'), 1);
  assert.strictEqual(pushPayrollToLedger('2026-11'), 0, 'second finalize does not double-book');
  const ev = db.prepare(`SELECT path, payload FROM outbound_events WHERE target='acc'`).get();
  assert.strictEqual(ev.path, '/api/events/payroll');
  const p = JSON.parse(ev.payload);
  assert.strictEqual(p.event_id, 'hr-2026-11-b1');
  assert.strictEqual(p.branch, 'b1');
  assert.strictEqual(p.gross, 6300); // 6000 + 300 + 200 - 50 - 100 - 50
  assert.strictEqual(p.employee_si, 660);
  assert.strictEqual(p.advances, 500);
  assert.strictEqual('employer_si' in p, false);
});

test('flush sends the ledger key, not the cost key, to ACC_URL', async () => {
  const real = globalThis.fetch; let seen;
  globalThis.fetch = async (url, o) => { seen = { url, key: o.headers['X-FH-Key'] }; return new Response('{"ok":true}', { status: 200, headers: { 'Content-Type': 'application/json' } }); };
  try { await flushQueue(); } finally { globalThis.fetch = real; }
  assert.strictEqual(seen.url, 'http://127.0.0.1:1/api/events/payroll');
  assert.strictEqual(seen.key, 'acc-test-key');
});
