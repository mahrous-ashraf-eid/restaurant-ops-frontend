'use strict';
// Single entry point for recording punches from any source (terminal, kiosk,
// passkey, manual fix). Dedupes on event_id, pushes to the cost app, and
// recomputes the employee's day.
const { db } = require('./db');
const { uuid } = require('./util');
const { computeDay, tsDate, grantCompOff, loanHost } = require('./rules');
const { addDays } = require('./util');
const { pushPunch, pushDailyLaborCost, flushQueue } = require('./integration');

function findEmployeeByEnroll(enroll) {
  const digits = String(enroll).replace(/\D/g, '');
  if (!digits) return null;
  const n = parseInt(digits, 10);
  return db.prepare('SELECT * FROM employees WHERE id=?').get(n)
      || db.prepare(`SELECT * FROM employees WHERE code=?`).get('DEM-' + String(n).padStart(4, '0'))
      || null;
}

function upsertDay(emp, date) {
  const row = computeDay(emp, date);
  if (row.status === 'rest_worked') grantCompOff(emp.id, date);
  db.prepare(`INSERT INTO attendance_daily
    (employee_id, date, branch_id, shift_id, first_in, last_out, worked_min, break_min, late_min, ot_min, ot_night_min, rest_min, holiday_min, status, flags, computed_at)
    VALUES (@employee_id,@date,@branch_id,@shift_id,@first_in,@last_out,@worked_min,@break_min,@late_min,@ot_min,@ot_night_min,@rest_min,@holiday_min,@status,@flags, datetime('now'))
    ON CONFLICT(employee_id, date) DO UPDATE SET
      branch_id=excluded.branch_id, shift_id=excluded.shift_id, first_in=excluded.first_in, last_out=excluded.last_out,
      worked_min=excluded.worked_min, break_min=excluded.break_min, late_min=excluded.late_min, ot_min=excluded.ot_min,
      ot_night_min=excluded.ot_night_min, rest_min=excluded.rest_min, holiday_min=excluded.holiday_min,
      status=excluded.status, flags=excluded.flags, computed_at=excluded.computed_at`).run(row);
}

// Returns {ok, punch, duplicate, error}
// Dedupes two ways: (1) a caller-supplied eventId is used as the idempotency key;
// (2) a natural key (employee_code + ts + type) collapses retries and replays that
// regenerated their event id (offline outbox resend, device ATTLOG replay, seed rerun).
function recordPunch({ employeeCode, ts, type, method, deviceId, source, verifyMode, demo = 1, raw = '', eventId: clientEventId, allowClosed = false }) {
  const emp = db.prepare('SELECT * FROM employees WHERE code=?').get(employeeCode);
  if (!emp) return { ok: false, error: 'unknown_employee' };
  if (emp.status !== 'active') return { ok: false, error: 'inactive_employee' };
  demo = emp.demo ? 1 : 0; // a punch is demo only if its employee is demo
  const branch = emp.branch_id ? db.prepare('SELECT * FROM branches WHERE id=?').get(emp.branch_id) : null;
  // time tampering guards (every source): a punch must be a real timestamp, not in the future, and not inside a payroll month that is already final
  if (!/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/.test(String(ts))) return { ok: false, error: 'bad_ts' };
  { // v3.55: نفس اليوم مسموح مهما كان الوقت (وردية ٩ص→٥م)، أي يوم جاي مرفوض
    const todayC = new Date().toLocaleDateString('sv-SE', { timeZone: 'Africa/Cairo' });
    const dayC = String(ts).replace('T', ' ').slice(0, 10);
    if (dayC > todayC) return { ok: false, error: 'future_ts' };
    // v3.58: كمان وقت جاي في نفس اليوم مرفوض للبصمة العادية (كان 23:30 بيتقبل الساعة 15:25).
    // التعديل اليدوي بمدير (source=manual) ليه حارس اليوم بس، عشان يقدر يسجّل وردية كاملة.
    if (source !== 'manual') {
      const nowC = new Date().toLocaleString('sv-SE', { timeZone: 'Africa/Cairo' }).replace('T', ' ').slice(0, 16);
      const tsC = String(ts).replace('T', ' ').slice(0, 16);
      const nowPlus = new Date(Date.now() + 5 * 60000).toLocaleString('sv-SE', { timeZone: 'Africa/Cairo' }).replace('T', ' ').slice(0, 16);
      if (tsC > nowPlus) return { ok: false, error: 'future_ts', message: 'الوقت ده لسه مجاش (' + tsC + ' مقابل ' + nowC + ')' };
    }
    // v0.96: an approved payroll run locks only the days it actually covered (up to the day it was approved),
    // not the whole month - otherwise approving mid-month kills the kiosk for the rest of the month.
    const closed = db.prepare(`SELECT date(created_at) AS d FROM payroll_runs WHERE status='final' AND month=? AND (branch_id IS NULL OR branch_id IS ?) AND date(created_at) >= ?`).get(String(ts).slice(0, 7), emp.branch_id || null, String(ts).slice(0, 10));
    if (closed && !allowClosed) return { ok: false, error: 'period_closed', closed_until: closed.d }; }
  const natural = db.prepare('SELECT * FROM punches WHERE employee_code=? AND ts=? AND type=?').get(emp.code, ts, type);
  if (natural) return { ok: true, duplicate: true, punch: { event_id: natural.event_id, employee_code: emp.code, ts, type, demo: natural.demo }, employee: { code: emp.code, name: emp.name_ar, branch: branch ? branch.name_ar : '' } };
  // replay guard: the same person and the same press type within 60 seconds is one press, even if the replay changed the seconds
  { const near = db.prepare(`SELECT event_id, ts FROM punches WHERE employee_code=? AND type=? AND ABS(strftime('%s', replace(ts,'T',' ')) - strftime('%s', replace(?,'T',' '))) <= 60 LIMIT 1`).get(emp.code, type, String(ts));
    if (near) return { ok: true, duplicate: true, punch: { event_id: near.event_id, employee_code: emp.code, ts: near.ts, type, demo }, employee: { code: emp.code, name: emp.name_ar, branch: branch ? branch.name_ar : '' } }; }
  const eventId = clientEventId || uuid();
  try {
    db.prepare(`INSERT INTO punches (event_id, employee_code, branch_id, ts, type, method, device_id, source, verify_mode, demo, raw)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
      .run(eventId, emp.code, loanHost(emp.id, tsDate(ts)) || emp.branch_id, ts, type, method, deviceId || '', source, verifyMode || '', demo ? 1 : 0, raw);
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) return { ok: true, duplicate: true };
    throw e;
  }
  upsertDay(emp, tsDate(ts));
  // Overnight shifts: an early-morning punch may belong to the previous worked
  // day, so recompute both (computeDay is cheap and idempotent).
  upsertDay(emp, addDays(tsDate(ts), -1));
  try { pushDailyLaborCost(tsDate(ts)); } catch { /* best effort */ }
  const punch = { event_id: eventId, employee_code: emp.code, ts, type, demo };
  pushPunch(punch, branch ? (branch.slug || branch.code) : '');
  flushQueue().catch(() => {}); // fire-and-forget: deliver promptly, interval stays as backstop
  return { ok: true, punch, employee: { code: emp.code, name: emp.name_ar, branch: branch ? branch.name_ar : '' } };
}

module.exports = { recordPunch, findEmployeeByEnroll, upsertDay };
