'use strict';
// Attendance rules engine: turn raw punches into daily attendance rows.
// Handles overnight shifts (end <= start means the shift crosses midnight),
// grace periods, overtime after shift end, break pairs, double-punch dedupe
// and missing-punch flags. All timestamps are local "YYYY-MM-DD HH:MM:SS".
const { db } = require('./db');
const { hmToMin, weekdayOf, splitNightMinutes, todayCairo, cairoTime } = require('./util');

const stmts = new Map();
function tsAbsMin(ts) { // absolute minutes, timezone-free (arithmetic only)
  const m = ts.match(/(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return null;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)) / 60000;
}
const tsDate = (ts) => ts.slice(0, 10);

function dedupe(punches) {
  const out = [];
  for (const p of punches) {
    const last = out[out.length - 1];
    if (last && last.type === p.type && tsAbsMin(p.ts) - tsAbsMin(last.ts) < 2) continue; // double-punch window
    out.push(p);
  }
  return out;
}

// Compute one employee's attendance for one date. Returns the row shape.
// Supports split shifts: several shifts on the same weekday each get their own
// punch window; worked/late/OT are computed per shift and summed.
// Visiting employee: if an active loan covers this date, the day belongs to the host branch.
function loanHost(empId, date, ctx) {
  if (ctx) { const l = ctx.loans.get(empId); return l ? l.to_branch_id : null; }
  const l = stmt(`SELECT to_branch_id FROM branch_loans WHERE employee_id=? AND status='active' AND start_date<=? AND end_date>=? ORDER BY id DESC LIMIT 1`).get(empId, date, date);
  return l ? l.to_branch_id : null;
}


function stmt(sql) { let st = stmts.get(sql); if (!st) { st = db.prepare(sql); stmts.set(sql, st); } return st; } // prepare once, not per employee per day
function shiftDate(date, n) { const d = new Date(date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }

// Everything computeDay needs for one date, loaded in 6 queries for ALL employees instead of 5+ queries per employee.
function loadDayContext(date) {
  const wd = weekdayOf(date), by = (rows, key) => { const m = new Map(); for (const r of rows) m.set(r[key], r); return m; };
  const shiftsBy = new Map();
  for (const r of stmt(`SELECT es.employee_id AS eid, s.* FROM employee_shifts es JOIN shifts s ON s.id=es.shift_id WHERE es.weekday=? AND s.active=1 ORDER BY s.start_time`).all(wd)) { if (!shiftsBy.has(r.eid)) shiftsBy.set(r.eid, []); shiftsBy.get(r.eid).push(r); }
  const punchBy = new Map();
  for (const p of stmt(`SELECT * FROM punches WHERE ts>=? AND ts<? ORDER BY ts`).all(shiftDate(date, -1), shiftDate(date, 3))) { if (!punchBy.has(p.employee_code)) punchBy.set(p.employee_code, []); punchBy.get(p.employee_code).push(p); }
  const leaves = new Map();
  for (const l of stmt(`SELECT id, type, employee_id FROM leaves WHERE status='approved' AND from_date<=? AND to_date>=? ORDER BY id DESC`).all(date, date)) leaves.set(l.employee_id, l); // lowest id wins, as the single-row query did
  return {
    holiday: !!stmt('SELECT id FROM holidays WHERE date=?').get(date),
    leaves, shiftsBy, punchBy,
    overrides: by(stmt(`SELECT o.employee_id AS eid, s.* FROM schedule_overrides o JOIN shifts s ON s.id=o.shift_id WHERE o.date=? AND s.active=1 ORDER BY o.rowid DESC`).all(date), 'eid'),
    loans: by(stmt(`SELECT employee_id, to_branch_id FROM branch_loans WHERE status='active' AND start_date<=? AND end_date>=? ORDER BY id ASC`).all(date, date), 'employee_id'),
  };
}

function computeDay(emp, date, ctx) {
  const wd = weekdayOf(date);
  const holiday = ctx ? ctx.holiday : stmt('SELECT id FROM holidays WHERE date=?').get(date);
  const leave = ctx ? ctx.leaves.get(emp.id) : stmt(`SELECT id, type FROM leaves WHERE employee_id=? AND status='approved' AND from_date<=? AND to_date>=?`).get(emp.id, date, date);
  const ov = ctx ? ctx.overrides.get(emp.id) : stmt(`SELECT s.* FROM schedule_overrides o JOIN shifts s ON s.id=o.shift_id WHERE o.employee_id=? AND o.date=? AND s.active=1`).get(emp.id, date);
  const shifts = ov ? [ov] : ctx ? (ctx.shiftsBy.get(emp.id) || []) : stmt(`SELECT s.* FROM employee_shifts es JOIN shifts s ON s.id=es.shift_id WHERE es.employee_id=? AND es.weekday=? AND s.active=1 ORDER BY s.start_time`).all(emp.id, wd);
  const flags = [];
  const base = {
    employee_id: emp.id, date, branch_id: loanHost(emp.id, date, ctx) || emp.branch_id, shift_id: shifts.length ? shifts[0].id : null,
    first_in: null, last_out: null, worked_min: 0, break_min: 0, late_min: 0, ot_min: 0,
    ot_night_min: 0, rest_min: 0, holiday_min: 0,
    status: 'absent', flags: '[]',
  };
  // Days before the hire date are not absences (mid-month hires).
  if (emp.hire_date && date < emp.hire_date) { base.status = 'pre_hire'; base.flags = '[]'; return base; }
  // Days after the termination date are not absences either (mid-month exits).
  if (emp.termination_date && date > emp.termination_date) { base.status = 'post_term'; base.flags = '[]'; return base; }
  if (leave) { base.status = 'leave'; return base; }
  const isHoliday = !!holiday;
  const isRest = wd === emp.weekly_day_off;

  // Punch windows: one per scheduled shift, [start-2h, end(+24h if overnight)+4h].
  // Without a shift, the whole date plus early next morning.
  const dayAbs = tsAbsMin(date + ' 00:00');
  const windows = shifts.map(s => {
    const schedStart = dayAbs + hmToMin(s.start_time);
    const overnight = hmToMin(s.end_time) <= hmToMin(s.start_time);
    const schedEnd = dayAbs + hmToMin(s.end_time) + (overnight ? 1440 : 0);
    return { shift: s, schedStart, schedEnd, winStart: schedStart - 120, winEnd: schedEnd + 240 };
  });
  if (!windows.length) {
    flags.push('no_shift');
    windows.push({ shift: null, schedStart: null, schedEnd: null, winStart: dayAbs, winEnd: dayAbs + 1440 + 240 });
  }

  let firstIn = null, lastOut = null, worked = 0, brk = 0;
  for (const w of windows) {
    // only the employee's punches around this date (previous day to two days after covers every window);
    // before, this loaded the employee's whole history for every day computed
    const punches = dedupe((ctx ? (ctx.punchBy.get(emp.code) || []) : stmt(`SELECT * FROM punches WHERE employee_code=? AND ts>=? AND ts<? ORDER BY ts`).all(emp.code, shiftDate(date, -1), shiftDate(date, 3)))
      .filter(p => { const a = tsAbsMin(p.ts); return a >= w.winStart && a < w.winEnd; }));
    let wFirst = null, wLast = null, openIn = null, openBreak = null, wWorked = 0, wBrk = 0;
    for (const p of punches) {
      const a = tsAbsMin(p.ts);
      if (p.type === 'in') {
        if (!wFirst) wFirst = p.ts;
        if (openIn !== null) flags.push('in_without_out'); // mis-tap: earliest in keeps running
        else openIn = a;
      } else if (p.type === 'out') {
        wLast = p.ts;
        if (openIn !== null) { wWorked += a - openIn; openIn = null; }
      } else if (p.type === 'break_start') {
        if (openBreak === null) openBreak = a;
      } else if (p.type === 'break_end') {
        if (openBreak !== null) { wBrk += a - openBreak; openBreak = null; }
      }
    }
    if (openIn !== null) flags.push('missing_out');
    if (openBreak !== null) flags.push('missing_break_end');
    if (wFirst && !firstIn) firstIn = wFirst;
    if (wFirst && wFirst < firstIn) firstIn = wFirst;
    if (wLast && (!lastOut || wLast > lastOut)) lastOut = wLast;
    worked += wWorked; brk += wBrk;
    // Late and OT per shift window (not on rest days / holidays: flat multiplier there)
    if (w.shift && wFirst && !isHoliday && !isRest) {
      const fi = tsAbsMin(wFirst);
      const late = fi - (w.schedStart + w.shift.grace_min);
      if (late > 0) base.late_min += Math.round(late);
      if (wLast) {
        const lo = tsAbsMin(wLast);
        const otFrom = w.schedEnd + w.shift.ot_after_min;
        const ot = lo - otFrom;
        if (ot > 0) {
          base.ot_min += Math.round(ot);
          base.ot_night_min += Math.round(splitNightMinutes(otFrom, lo)); // 22:00-07:00 bucket
        }
      }
    }
  }

  if (worked === 0 && !firstIn) {
    // A scheduled day that has not happened yet, or today while its last shift
    // window is still ahead, is upcoming — not an absence.
    let future = false;
    if (shifts.length && !isHoliday && !isRest) {
      const today = todayCairo();
      if (date > today) future = true;
      else if (date === today) {
        const nowAbs = tsAbsMin(today + ' ' + cairoTime().slice(0, 5));
        const lastEnd = Math.max(...windows.map(w => w.schedEnd == null ? -Infinity : w.schedEnd));
        if (nowAbs < lastEnd) future = true;
      }
    }
    // يوم عدّى وعليه شيفت ومفيش بصمة: «حاضر (بدون بصمة)» — مش غايب، ومش حاضر بالبصمة كمان.
    // الحالة منفصلة عشان المالك يفرّق بين مين بصم ومين محسوب على الجدول.
    base.status = future ? 'upcoming' : (isHoliday ? 'holiday' : (isRest ? 'off' : (shifts.length ? 'scheduled_present' : 'off')));
    base.flags = JSON.stringify([...new Set(flags)]); return base;
  }

  base.first_in = firstIn;
  base.last_out = lastOut;
  base.worked_min = Math.max(0, Math.round(worked - brk));
  base.break_min = Math.round(brk);

  // Worked rest day / official holiday: every worked minute counts at the higher
  // multiplier; no late/OT calc. (داوملى: مضاعفات الراحة والعطلات)
  if (isHoliday || isRest) {
    base.late_min = 0; base.ot_min = 0; base.ot_night_min = 0;
    base.status = isHoliday ? 'holiday_worked' : 'rest_worked';
    if (isHoliday) base.holiday_min = base.worked_min; else base.rest_min = base.worked_min;
    base.flags = JSON.stringify([...new Set(flags)]);
    return base;
  }

  base.status = base.late_min > 0 ? 'late' : 'present';
  base.flags = JSON.stringify([...new Set(flags)]);
  return base;
}

// Recompute a whole branch (or all branches) for a date.
// Rest-day worked earns one comp day (بدل راحة), once per employee per date.
function grantCompOff(employeeId, date) {
  const r = db.prepare('INSERT OR IGNORE INTO comp_grants (employee_id, date) VALUES (?,?)').run(employeeId, date);
  if (r.changes > 0) {
    const year = parseInt(date.slice(0, 4), 10);
    db.prepare(`INSERT INTO leave_balances (employee_id, year, type, total, used) VALUES (?,?,'comp_off',1,0)
      ON CONFLICT(employee_id, year, type) DO UPDATE SET total=total+1`).run(employeeId, year);
  }
}

function recompute(date, branchId = null) {
  // branchId is one branch, an array of branches (a multi-branch account), or null for the whole company
  let emps;
  if (Array.isArray(branchId)) {
    const ids = branchId.length ? branchId.map(Number) : [-1];
    const ph = ids.map(() => '?').join(',');
    emps = db.prepare(`SELECT * FROM employees WHERE status='active' AND (branch_id IN (${ph}) OR id IN (SELECT employee_id FROM branch_loans WHERE status='active' AND to_branch_id IN (${ph}) AND start_date<=? AND end_date>=?))`).all(...ids, ...ids, date, date);
  } else if (branchId) {
    emps = db.prepare(`SELECT * FROM employees WHERE status='active' AND (branch_id=? OR id IN (SELECT employee_id FROM branch_loans WHERE status='active' AND to_branch_id=? AND start_date<=? AND end_date>=?))`).all(branchId, branchId, date, date);
  } else {
    emps = db.prepare(`SELECT * FROM employees WHERE status='active'`).all();
  }
  const up = db.prepare(`INSERT INTO attendance_daily
    (employee_id, date, branch_id, shift_id, first_in, last_out, worked_min, break_min, late_min, ot_min, ot_night_min, rest_min, holiday_min, status, flags, computed_at)
    VALUES (@employee_id,@date,@branch_id,@shift_id,@first_in,@last_out,@worked_min,@break_min,@late_min,@ot_min,@ot_night_min,@rest_min,@holiday_min,@status,@flags, datetime('now'))
    ON CONFLICT(employee_id, date) DO UPDATE SET
      branch_id=excluded.branch_id, shift_id=excluded.shift_id, first_in=excluded.first_in, last_out=excluded.last_out,
      worked_min=excluded.worked_min, break_min=excluded.break_min, late_min=excluded.late_min, ot_min=excluded.ot_min,
      ot_night_min=excluded.ot_night_min, rest_min=excluded.rest_min, holiday_min=excluded.holiday_min,
      status=excluded.status, flags=excluded.flags, computed_at=excluded.computed_at`);
  let n = 0;
  const ctx = loadDayContext(date);
  // one transaction per recompute: without it every employee row was its own disk commit (8,000 employees = 8,000 commits)
  const inTx = db.isTransaction;
  if (!inTx) db.exec('BEGIN');
  try {
    for (const e of emps) {
      const row = computeDay(e, date, ctx);
      up.run(row);
      if (row.status === 'rest_worked') grantCompOff(e.id, date);
      n++;
    }
    if (!inTx) db.exec('COMMIT');
  } catch (err) { if (!inTx) { try { db.exec('ROLLBACK'); } catch { /* already rolled back */ } } throw err; }
  return n;
}

module.exports = { loanHost, grantCompOff,  computeDay, recompute, tsAbsMin, tsDate };
