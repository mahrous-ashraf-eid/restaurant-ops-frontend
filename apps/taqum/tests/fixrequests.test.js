'use strict';
/* fix_requests workflow: submit -> validate -> approve writes the punch + recomputes, reject does not. */
process.env.TAQUUM_DB = ':memory:';
const test = require('node:test');
const assert = require('node:assert');
const { db } = require('../src/db');
db.prepare(`INSERT INTO branches (code, name_ar) VALUES ('B1', 'فرع ١')`).run();
db.prepare(`INSERT INTO employees (code, name_ar, branch_id, base_salary, status) VALUES ('DEM-0001', 'اختبار', 1, 6000, 'active')`).run();
db.prepare(`INSERT INTO shifts (name_ar, start_time, end_time, grace_min, ot_after_min) VALUES ('صباحية', '08:00', '16:00', 15, 30)`).run();
db.prepare(`INSERT INTO employee_shifts (employee_id, weekday, shift_id) VALUES (1, 3, 1)`).run(); // Wednesday

const { recordPunch } = require('../src/punches');
const { recompute } = require('../src/rules');

function submit(empId, date, time, type, reason) {
  const dupe = db.prepare(`SELECT id FROM fix_requests WHERE employee_id=? AND date=? AND type=? AND status='pending'`).get(empId, date, type);
  if (dupe) return { error: 'duplicate_pending' };
  const info = db.prepare('INSERT INTO fix_requests (employee_id, date, punch_time, type, reason) VALUES (?,?,?,?,?)').run(empId, date, time, type, reason);
  return { id: info.lastInsertRowid };
}
function decide(id, decision) {
  const fr = db.prepare('SELECT * FROM fix_requests WHERE id=?').get(id);
  if (fr.status !== 'pending') return { error: 'bad_state' };
  if (decision === 'approved') {
    const e = db.prepare('SELECT * FROM employees WHERE id=?').get(fr.employee_id);
    const r = recordPunch({ employeeCode: e.code, ts: `${fr.date} ${fr.punch_time}`, type: fr.type, method: 'manual', source: 'fix-request', demo: 1, raw: 'test' });
    if (!r.ok) return { error: r.error };
  }
  db.prepare(`UPDATE fix_requests SET status=?, decided_by='test', decided_at=datetime('now') WHERE id=?`).run(decision, id);
  return { ok: true };
}

test('submit validates and dedupes pending', () => {
  const a = submit(1, '2026-11-25', '08:05', 'in', 'نسيت أبصم');
  assert.ok(a.id);
  assert.strictEqual(submit(1, '2026-11-25', '08:10', 'in', 'تاني').error, 'duplicate_pending');
  assert.ok(submit(1, '2026-11-25', '16:05', 'out', 'نسيت أبصم خروج').id); // different type ok
});

test('approve writes the punch and recomputes the day; reject does not', () => {
  const day = db.prepare('SELECT * FROM attendance_daily WHERE employee_id=1 AND date=?').get('2026-11-25');
  assert.ok(!day || !day.first_in); // nothing yet
  const frIn = db.prepare(`SELECT * FROM fix_requests WHERE employee_id=1 AND type='in'`).get();
  const frOut = db.prepare(`SELECT * FROM fix_requests WHERE employee_id=1 AND type='out'`).get();
  assert.ok(decide(frIn.id, 'approved').ok);
  assert.strictEqual(decide(frIn.id, 'approved').error, 'bad_state'); // no double decide
  assert.ok(decide(frOut.id, 'approved').ok);
  const d2 = db.prepare('SELECT * FROM attendance_daily WHERE employee_id=1 AND date=?').get('2026-11-25');
  assert.strictEqual(d2.status, 'present');
  assert.ok(d2.worked_min >= 470 && d2.worked_min <= 490, `worked_min=${d2.worked_min}`);
  const fr2 = submit(1, '2026-11-24', '08:05', 'in', 'تجربة رفض');
  assert.ok(decide(fr2.id, 'rejected').ok);
  assert.strictEqual(db.prepare(`SELECT COUNT(*) c FROM punches WHERE employee_code='DEM-0001' AND ts LIKE '2026-11-24%'`).get().c, 0);
});
