'use strict';
/* integration contract: pushes carry the cashier master slug; a receiver response
   with rejected>0 must mark the event failed (retried), never sent. */
process.env.TAQUUM_DB = ':memory:';
const test = require('node:test');
const assert = require('node:assert');
const { db } = require('../src/db');

db.prepare(`INSERT INTO branches (code, slug, name_ar) VALUES ('B1', 'b1', 'فرع ١')`).run();
db.prepare(`INSERT INTO employees (code, name_ar, branch_id, base_salary, status) VALUES ('DEM-0001', 'اختبار', 1, 6000, 'active')`).run();
db.prepare(`INSERT INTO shifts (name_ar, start_time, end_time, grace_min, ot_after_min) VALUES ('صباحية', '08:00', '16:00', 15, 30)`).run();
db.prepare(`INSERT INTO employee_shifts (employee_id, weekday, shift_id) VALUES (1, 3, 1)`).run();

const { recordPunch } = require('../src/punches');
const { dailyLaborRows, flushQueue } = require('../src/integration');

test('daily labor rows carry the cashier slug, not the display code', () => {
  recordPunch({ employeeCode: 'DEM-0001', ts: '2026-11-25 08:00', type: 'in', method: 'manual', source: 'test' });
  recordPunch({ employeeCode: 'DEM-0001', ts: '2026-11-25 16:00', type: 'out', method: 'manual', source: 'test' });
  const rows = dailyLaborRows('2026-11-25');
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].branch, 'b1');
  const punchEv = db.prepare(`SELECT payload FROM outbound_events WHERE path='/api/events/attendance'`).get();
  assert.strictEqual(JSON.parse(punchEv.payload).events[0].branch, 'b1');
});

test('flushQueue: 200 with rejected>0 dead-letters (content problem, no infinite retry)', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ ok: true, received: 0, rejected: 1 }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  try {
    await flushQueue(); // let any background round from earlier steps finish first (it still has the real fetch)
    db.prepare(`UPDATE outbound_events SET status='pending', attempts=0, next_try_at=NULL`).run();
    await flushQueue();
    const rows = db.prepare(`SELECT status, last_error FROM outbound_events`).all();
    assert.ok(rows.length > 0);
    assert.ok(rows.every(r => r.status === 'dead' && /rejected/.test(r.last_error || '')), JSON.stringify(rows));
  } finally { globalThis.fetch = realFetch; }
});

test('flushQueue: 422 partial reject dead-letters with per-item reasons', async () => {
  const realFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; return new Response(JSON.stringify({ ok: 0, rejected: 1, rejected_items: [{ id: 'lc-b1-2026-11-25-abcd1234', reason: 'unknown branch slug' }] }), { status: 422, headers: { 'Content-Type': 'application/json' } }); };
  try {
    db.prepare(`UPDATE outbound_events SET status='pending', attempts=0, next_try_at=NULL, last_error=NULL`).run();
    await flushQueue();
    const rows = db.prepare(`SELECT status, last_error FROM outbound_events`).all();
    assert.ok(rows.every(r => r.status === 'dead'), JSON.stringify(rows));
    assert.ok(rows.some(r => (r.last_error || '').includes('lc-b1') && (r.last_error || '').includes('unknown branch slug')));
    await flushQueue(); // dead rows are not retried
    assert.strictEqual(calls, rows.length);
  } finally { globalThis.fetch = realFetch; }
});

test('flushQueue: clean 200 marks sent', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ ok: true, received: 1, rejected: 0 }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  try {
    await flushQueue(); // let any background round from earlier steps finish first (it still has the real fetch)
    db.prepare(`UPDATE outbound_events SET status='pending', attempts=0, next_try_at=NULL`).run();
    await flushQueue();
    const rows = db.prepare(`SELECT status FROM outbound_events`).all();
    assert.ok(rows.every(r => r.status === 'sent'));
  } finally { globalThis.fetch = realFetch; }
});
