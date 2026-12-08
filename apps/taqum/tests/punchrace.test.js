'use strict';
/* Punch dedupe hardening: same natural key (employee+ts+type) with fresh event ids
   collapses to one row, even in a replay storm. */
process.env.TAQUUM_DB = ':memory:';
const test = require('node:test');
const assert = require('node:assert');
const { db } = require('../src/db');
const { seedRolePermissions } = require('../src/permissions');

seedRolePermissions();
db.prepare(`INSERT INTO branches (id, code, name_ar) VALUES (1, 'B1', 'فرع ١')`).run();
db.prepare(`INSERT INTO employees (id, code, name_ar, branch_id, base_salary, status, hire_date) VALUES
  (1, 'DEM-0001', 'موظف أول', 1, 6000, 'active', '2024-01-15')`).run();

test('replay storm with fresh event ids -> exactly one punch row', () => {
  const { recordPunch } = require('../src/punches');
  const args = { employeeCode: 'DEM-0001', ts: '2026-11-20 10:00:00', type: 'in', method: 'kiosk', source: 'test' };
  const r1 = recordPunch(args);
  assert.ok(r1.ok && !r1.duplicate);
  for (let i = 0; i < 50; i++) {
    const r = recordPunch(args); // no client event id -> new uuid each time
    assert.ok(r.ok && r.duplicate, `replay ${i} not deduped`);
  }
  assert.strictEqual(db.prepare('SELECT COUNT(*) c FROM punches').get().c, 1);
  const day = db.prepare(`SELECT * FROM attendance_daily WHERE employee_id=1 AND date='2026-11-20'`).get();
  assert.ok(day, 'day still computed');
});
