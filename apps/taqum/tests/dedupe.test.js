'use strict';
/* Punch idempotency: natural-key dedupe (employee_code + ts + type) collapses
   retries/replays even when the caller regenerates its event id (offline outbox
   resend, device ATTLOG replay, attendance seed rerun). Client-supplied event ids
   are honored as idempotency keys. */
process.env.TAQUUM_DB = ':memory:';
const test = require('node:test');
const assert = require('node:assert');
const { db } = require('../src/db');

db.prepare(`INSERT INTO branches (code, slug, name_ar) VALUES ('B1', 'b1', 'فرع ١')`).run();
db.prepare(`INSERT INTO employees (code, name_ar, branch_id, base_salary, status) VALUES ('DEM-0003', 'سارة', 1, 5500, 'active')`).run();

const { recordPunch } = require('../src/punches');

const P = { employeeCode: 'DEM-0003', ts: '2026-11-25 09:55', type: 'in', method: 'fingerprint', source: 'terminal' };

test('same employee + same ts + same type records once, flagged duplicate', () => {
  const r1 = recordPunch({ ...P });
  assert.strictEqual(r1.ok, true);
  assert.ok(!r1.duplicate);
  const r2 = recordPunch({ ...P }); // retry with a fresh generated event id
  assert.strictEqual(r2.ok, true);
  assert.strictEqual(r2.duplicate, true);
  assert.strictEqual(r2.punch.event_id, r1.punch.event_id, 'duplicate returns the original event id');
  const n = db.prepare(`SELECT COUNT(*) c FROM punches WHERE employee_code='DEM-0003'`).get().c;
  assert.strictEqual(n, 1);
});

test('same ts but different type is a new punch; same type different ts is new', () => {
  recordPunch({ ...P, type: 'out' });
  recordPunch({ ...P, ts: '2026-11-25 11:56' });
  const n = db.prepare(`SELECT COUNT(*) c FROM punches WHERE employee_code='DEM-0003'`).get().c;
  assert.strictEqual(n, 3);
});

test('client-supplied event id is honored and dedupes on replay', () => {
  const r1 = recordPunch({ ...P, ts: '2026-11-25 18:00', type: 'out', eventId: 'client-abc-1' });
  assert.strictEqual(r1.punch.event_id, 'client-abc-1');
  const r2 = recordPunch({ ...P, ts: '2026-11-25 18:00', type: 'out', eventId: 'client-abc-1' });
  assert.strictEqual(r2.duplicate, true);
  const n = db.prepare(`SELECT COUNT(*) c FROM punches WHERE ts='2026-11-25 18:00'`).get().c;
  assert.strictEqual(n, 1);
});
