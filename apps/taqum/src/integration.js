'use strict';
// Integration layer: pushes to sibling Nour El Bahr apps (cost app is the hub)
// over HTTP with X-FH-Key, through a durable outbound queue with retries.
// Contract (v1.3 additive):
//   POST {COST_URL}/api/events/attendance  {events:[{event_id, employee_code, branch, type, ts}]}
//   POST {COST_URL}/api/events/labor-cost  {periods:[{branch, month, gross_cost, headcount}]}
const { db } = require('./db');
const M = require('../../../shared/migrate.cjs');

const COST_URL = () => process.env.COST_URL || 'http://localhost:3003';
// v0.80: الكاشير (وأي تطبيق تاني) بياخد أحداث الوصول المؤقت من هنا. من غير CASHIER_URL الأحداث بتفضل في الطابور.
const CASHIER_URL = () => (process.env.CASHIER_URL || '').replace(/\/$/, '');
const OUT_KEY = (app) => {
  const row = db.prepare(`SELECT api_key FROM integration_keys WHERE app=? AND direction='out' AND active=1`).get(app);
  return row ? row.api_key : (process.env.FH_KEY || '');
};

function enqueue(target, path, payload) {
  db.prepare('INSERT INTO outbound_events (target, path, payload) VALUES (?,?,?)')
    .run(target, path, JSON.stringify(payload));
}

// One accepted punch -> attendance event to cost app. employee_code only; no names.
function pushPunch(punch, branchCode) {
  enqueue('cost', '/api/events/attendance', {
    events: [{
      event_id: punch.event_id,
      employee_code: punch.employee_code,
      branch: branchCode,
      type: punch.type,
      ts: punch.ts,
      demo: !!punch.demo,
    }],
  });
}

// Monthly labor cost aggregate per branch (from a payroll run). Idempotent by event_id.
function pushLaborCost(month) {
  // branch key = cashier master slug (join through employees; payroll_items.branch holds the Arabic display name)
  const rows = db.prepare(`
    SELECT COALESCE(NULLIF(b.slug,''), b.code, pi.branch) AS branch, SUM(pi.base + pi.ot_pay + pi.bonuses) AS gross_cost, COUNT(*) AS headcount
    FROM payroll_items pi JOIN payroll_runs pr ON pr.id = pi.run_id
    LEFT JOIN employees e ON e.id = pi.employee_id
    LEFT JOIN branches b ON b.id = e.branch_id
    WHERE pr.month=? AND pr.status='final' AND pr.id=(SELECT MAX(id) FROM payroll_runs WHERE month=? AND status='final') GROUP BY branch`).all(month, month);
  if (rows.length) enqueue('cost', '/api/events/labor-cost', {
    periods: rows.map(r => ({ event_id: `lc-${r.branch}-${month}`, branch: r.branch, month, gross_cost: Math.round(r.gross_cost * 100) / 100, headcount: r.headcount })),
  });
}

// v0.80: وصول مؤقت بين الفروع — طاقم بيبعت منحة أو إلغاء لتطبيقات التشغيل (الكاشير الأول).
// العقد: POST {CASHIER}/api/events/temp-access {event_id, action:'grant'|'cancel', employee_code, branch, starts_at, ends_at, loan_id, demo}
// branch = كود/سلَغ الفرع المستضيف زي ما التطبيقات بتعرفه. مفيش أي بيانات مرتبات أو سلف في الحدث: كود الموظف والفرع والتواريخ بس.
// حدث واحد لكل (إعارة + فعل + نهاية) — التجديد بينتج حدث جديد بتاريخ نهاية جديد، والإلغاء حدث إلغاء.
function pushTempAccess(loan, action) {
  if (!loan || !loan.employee_id || !loan.to_branch_id) return 0;
  const emp = db.prepare('SELECT code FROM employees WHERE id=?').get(loan.employee_id);
  if (!emp || !emp.code) return 0;
  const b = db.prepare('SELECT slug, code FROM branches WHERE id=?').get(loan.to_branch_id);
  const branch = b ? (b.slug || b.code) : null;
  if (!branch) return 0;
  const act = action === 'cancel' ? 'cancel' : 'grant';
  const eventId = `taqum-temp-${act}-${loan.id}-${loan.end_date}`;
  if (db.prepare(`SELECT id FROM outbound_events WHERE target='cashier' AND payload LIKE ?`).get('%"event_id":"' + eventId + '"%')) return 0;
  enqueue('cashier', '/api/events/temp-access', {
    event_id: eventId,
    action: act,
    employee_code: emp.code,
    branch,
    starts_at: loan.start_date,
    ends_at: loan.end_date,
    loan_id: String(loan.id),
    demo: true,
  });
  return 1;
}

// Monthly payroll totals per branch for the accounting ledger (optional: only when ACC_URL is set).
// gross = earned pay after late/absence deductions and penalties; advances are recovered from net.
// employer_si is NOT sent: Taqum does not compute the employer share, the accountant sets it in the ledger.
function pushPayrollToLedger(month) {
  // v3.58: المسير كان بيتجمع من كل مسيرات الشهر (draft تجريبي + final) فموظف كان بيتحسب مرتين؛ القاعدة: آخر مسير نهائي بس.
  if (!process.env.ACC_URL || !process.env.ACC_FEED_KEY) return 0;
  const rows = db.prepare(`
    SELECT COALESCE(NULLIF(b.slug,''), b.code, pi.branch) AS branch,
      SUM(pi.base + pi.ot_pay + pi.bonuses - pi.late_deduct - pi.absence_deduct - pi.penalties) AS gross,
      SUM(pi.insurance_emp) AS employee_si, SUM(pi.tax) AS payroll_tax, SUM(pi.advances) AS advances
    FROM payroll_items pi JOIN payroll_runs pr ON pr.id = pi.run_id
    LEFT JOIN employees e ON e.id = pi.employee_id LEFT JOIN branches b ON b.id = e.branch_id
    WHERE pr.month=? AND pr.status='final' AND pr.id=(SELECT MAX(id) FROM payroll_runs WHERE month=? AND status='final') GROUP BY branch`).all(month, month);
  const r2 = (x) => Math.round((x || 0) * 100) / 100;
  let n = 0;
  for (const r of rows) {
    if (!r.branch || r2(r.gross) <= 0) continue;
    const eventId = `hr-${month}-${r.branch}`;
    const dup = db.prepare(`SELECT id FROM outbound_events WHERE target='acc' AND payload LIKE ?`).get('%"event_id":"' + eventId + '"%');
    if (dup) continue; // a re-run month is booked once; corrections are made as a manual journal entry
    // per-employee detail (code, name, net pay, advance recovered) feeds the staff section of the ledger
    const emps = db.prepare(`SELECT pi.code AS code, pi.name AS name, pi.net AS net, pi.advances AS advances
      FROM payroll_items pi JOIN payroll_runs pr ON pr.id = pi.run_id LEFT JOIN employees e ON e.id = pi.employee_id LEFT JOIN branches b ON b.id = e.branch_id
      WHERE pr.month=? AND pr.status='final' AND pr.id=(SELECT MAX(id) FROM payroll_runs WHERE month=? AND status='final') AND COALESCE(NULLIF(b.slug,''), b.code, pi.branch) = ?`).all(month, month, r.branch);
    enqueue('acc', '/api/events/payroll', { event_id: eventId, source: 'hr', branch: r.branch, month,
      gross: r2(r.gross), employee_si: r2(r.employee_si), payroll_tax: r2(r.payroll_tax), advances: r2(r.advances), employees: emps });
    n++;
  }
  n += pushLoanCharges(month);
  n += pushAdvanceEvents();
  n += pushStaffBackfill();
  return n;
}

// Advance given (issue) and cash paid back early (repay) -> ledger staff section. One event each, booked once (event_id = advance / payment id).
// Old months: the monthly payroll event of past runs had no per-employee detail. Send the advance deductions once so staff balances are right.
// Salary due is NOT sent for these months (it was paid long ago); new months carry both in the payroll event itself.
function pushStaffBackfill() {
  if (!process.env.ACC_URL || !process.env.ACC_FEED_KEY) return 0;
  let n = 0;
  const rows = db.prepare(`SELECT pr.month AS month, COALESCE(NULLIF(b.slug,''), b.code, pi.branch) AS branch FROM payroll_items pi JOIN payroll_runs pr ON pr.id=pi.run_id
    LEFT JOIN employees e ON e.id=pi.employee_id LEFT JOIN branches b ON b.id=e.branch_id WHERE pr.status='final' AND pi.advances>0 GROUP BY pr.month, branch`).all();
  for (const r of rows) {
    if (!r.branch) continue;
    const id = `hrstaff-${r.month}-${r.branch}`;
    if (db.prepare(`SELECT id FROM outbound_events WHERE target='acc' AND payload LIKE ?`).get('%"event_id":"' + id + '"%')) continue;
    // a month whose payroll event already carried the per-employee detail needs no backfill
    if (db.prepare(`SELECT id FROM outbound_events WHERE target='acc' AND payload LIKE ? AND payload LIKE '%"employees":%'`).get('%"event_id":"hr-' + r.month + '-' + r.branch + '"%')) continue;
    const emps = db.prepare(`SELECT pi.code AS code, pi.name AS name, pi.advances AS advances FROM payroll_items pi JOIN payroll_runs pr ON pr.id=pi.run_id
      LEFT JOIN employees e ON e.id=pi.employee_id LEFT JOIN branches b ON b.id=e.branch_id WHERE pr.month=? AND pi.advances>0 AND COALESCE(NULLIF(b.slug,''), b.code, pi.branch)=?`).all(r.month, r.branch);
    enqueue('acc', '/api/events/staff-detail', { event_id: id, source: 'hr', row_base: `hr-${r.month}-${r.branch}`, branch: r.branch, month: r.month, employees: emps }); n++;
  }
  return n;
}

function pushAdvanceEvents() {
  if (!process.env.ACC_URL || !process.env.ACC_FEED_KEY) return 0;
  const seen = (id) => !!db.prepare(`SELECT id FROM outbound_events WHERE target='acc' AND payload LIKE ?`).get('%"event_id":"' + id + '"%');
  const slugOf = `COALESCE(NULLIF(b.slug,''), b.code)`;
  let n = 0;
  for (const a of db.prepare(`SELECT a.id, a.amount, a.date, e.code, e.name_ar, ${slugOf} AS branch FROM advances a JOIN employees e ON e.id=a.employee_id LEFT JOIN branches b ON b.id=e.branch_id`).all()) {
    const id = 'hradv-issue-' + a.id; if (seen(id) || !a.branch) continue;
    enqueue('acc', '/api/events/staff-advance', { event_id: id, source: 'hr', kind: 'issue', branch: a.branch, employee_code: a.code, employee_name: a.name_ar, amount: a.amount, date: a.date }); n++;
  }
  for (const p of db.prepare(`SELECT p.id, p.amount, p.date, e.code, e.name_ar, ${slugOf} AS branch FROM advance_payments p JOIN advances a ON a.id=p.advance_id JOIN employees e ON e.id=a.employee_id LEFT JOIN branches b ON b.id=e.branch_id WHERE p.kind='cash'`).all()) {
    const id = 'hradv-repay-' + p.id; if (seen(id) || !p.branch) continue;
    enqueue('acc', '/api/events/staff-advance', { event_id: id, source: 'hr', kind: 'repay', branch: p.branch, employee_code: p.code, employee_name: p.name_ar, amount: p.amount, date: p.date }); n++;
  }
  return n;
}

// Visiting employees: the host branch pays for the loan days (daily rate + bonus), the home branch is credited.
// One ledger event per (home, host, month), booked once; a re-run month is not re-booked.
function pushLoanCharges(month) {
  const items = db.prepare(`SELECT pi.details FROM payroll_items pi JOIN payroll_runs pr ON pr.id = pi.run_id WHERE pr.month=?`).all(month);
  const slug = (id) => { const b = db.prepare('SELECT slug, code FROM branches WHERE id=?').get(id); return b ? (b.slug || b.code) : null; };
  const agg = new Map();
  for (const it of items) {
    let d; try { d = JSON.parse(it.details || '{}'); } catch { continue; }
    for (const c of d.loan_charges || []) { const k = c.from_branch_id + '>' + c.to_branch_id; const g = agg.get(k) || { from: c.from_branch_id, to: c.to_branch_id, amount: 0, days: 0 }; g.amount += c.charge; g.days += c.days; agg.set(k, g); }
  }
  let n = 0;
  for (const g of agg.values()) {
    const from = slug(g.from), to = slug(g.to), amount = Math.round(g.amount * 100) / 100;
    if (!from || !to || amount <= 0) continue;
    const eventId = `hrloan-${month}-${from}-${to}`;
    if (db.prepare(`SELECT id FROM outbound_events WHERE target='acc' AND payload LIKE ?`).get('%"event_id":"' + eventId + '"%')) continue;
    enqueue('acc', '/api/events/loan-charge', { event_id: eventId, source: 'hr', month, from_branch: from, to_branch: to, amount, ref: g.days + ' يوم' });
    n++;
  }
  return n;
}

// Daily labor cost rows per branch (estimated from attendance x pay settings; payroll stays the master).
// Per coordinator contract: cost app accepts daily rows; monthly rows get spread evenly.
function dailyLaborRows(date) {
  const S = require('./payroll').getSettings();
  const workDays = parseFloat(S.work_days_per_month) || 30;
  const hoursDay = parseFloat(S.hours_per_day) || 8;
  const otMult = parseFloat(S.ot_day_mult) || 1.35;
  const rows = db.prepare(`
    SELECT d.branch_id, COALESCE(NULLIF(b.slug,''), b.code) AS branch, d.employee_id, d.worked_min, d.ot_min, e.base_salary
    FROM attendance_daily d JOIN employees e ON e.id=d.employee_id LEFT JOIN branches b ON b.id=d.branch_id
    WHERE d.date=? AND d.status IN ('present','late','scheduled_present')`).all(date);
  const byBranch = {};
  for (const r of rows) {
    const daily = r.base_salary / workDays;
    const hourly = daily / hoursDay;
    const otPay = r.ot_min * (hourly / 60) * otMult;
    const key = r.branch || String(r.branch_id);
    byBranch[key] = byBranch[key] || { branch: key, gross_cost: 0, headcount: 0, hours: 0, overtime_hours: 0 };
    byBranch[key].gross_cost += daily + otPay;
    byBranch[key].headcount += 1;
    byBranch[key].hours += r.worked_min / 60;
    byBranch[key].overtime_hours += r.ot_min / 60;
  }
  const r2 = (x) => Math.round(x * 100) / 100;
  const crypto = require('crypto');
  return Object.values(byBranch).map(b => {
    const body = { branch: b.branch, date, gross_cost: r2(b.gross_cost), headcount: b.headcount, hours: r2(b.hours), overtime_hours: r2(b.overtime_hours) };
    // content-hashed id: identical re-sends dedupe at the receiver, corrections apply as new ids
    // مفتاح ثابت: نفس الفرع ونفس اليوم = نفس الحدث، مهما اتشغّل كام مرة (البصمة المتغيرة كانت بتكدّس أحداث)
    return { event_id: `lc-${b.branch}-${date}`, ...body };
  });
}
function pushDailyLaborCost(date) {
  const rows = dailyLaborRows(date);
  if (!rows.length) return 0;
  // daily rows go in rows[] (the cost app's daily contract: branch + date + gross_cost); periods[] is monthly only
  const payload = JSON.stringify({ rows });
  const dup = db.prepare(`SELECT id FROM outbound_events WHERE path='/api/events/labor-cost' AND payload=? AND status='pending'`).get(payload);
  if (!dup) db.prepare('INSERT INTO outbound_events (target, path, payload) VALUES (?,?,?)').run('cost', '/api/events/labor-cost', payload);
  return rows.length;
}

// Read the cost app's /api/summary (Taqum's key is read-only for this path).
async function readSummary(days = 7, branch = '') {
  const url = COST_URL() + `/api/summary?days=${days}` + (branch ? `&branch=${encodeURIComponent(branch)}` : '');
  const res = await fetch(url, { headers: { 'X-FH-Key': OUT_KEY('cost') }, signal: AbortSignal.timeout(4000) });
  if (!res.ok) throw new Error('summary HTTP ' + res.status);
  return res.json();
}

// Retry policy: a failed send is never abandoned. It is retried with a growing wait (15s, 30s, 1m ... up to 15 minutes) until the other app takes it,
// so a ledger or cost outage of hours loses nothing. Only a content rejection (422 / rejected items) is dead-lettered. Events carry an event_id, so a repeat send is harmless.
M.addColumn(db, "outbound_events", "next_try_at", "INTEGER");
const backoffMs = (attempts) => Math.min(15 * 60 * 1000, 15000 * Math.pow(2, Math.min(attempts, 10)));
let flushRun = null; // one flush at a time; a caller that arrives meanwhile waits for it and then does its own round
async function flushQueue() {
  while (flushRun) { try { await flushRun; } catch { /* the other round's problem */ } }
  flushRun = flushQueueOnce();
  try { await flushRun; } finally { flushRun = null; }
}
async function flushQueueOnce() {
  const pending = db.prepare(`SELECT * FROM outbound_events WHERE status IN ('pending','failed') AND (next_try_at IS NULL OR next_try_at <= ?) ORDER BY id LIMIT 60`).all(Date.now());
  const down = new Map(); // target → عدد الفشل في الدورة دي // a target that just failed to connect is skipped for the rest of this round
  for (const ev of pending) {
    if ((down.get(ev.target) || 0) >= 3) continue; // بعد 3 فشل لنفس الهدف في الدورة نسيبه للدورة اللي بعدها
    const url = (ev.target === 'cost' ? COST_URL() : ev.target === 'acc' ? (process.env.ACC_URL || '').replace(/\/$/, '') : ev.target === 'cashier' ? CASHIER_URL() : ev.target) + ev.path;
    if (ev.target === 'acc' && (!process.env.ACC_URL || !process.env.ACC_FEED_KEY)) continue;
    if (ev.target === 'cashier' && !CASHIER_URL()) continue;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-FH-Key': ev.target === 'acc' ? process.env.ACC_FEED_KEY : OUT_KEY(ev.target) },
        body: ev.payload,
        signal: AbortSignal.timeout(5000),
      });
      let body = null;
      try { body = await res.clone().json(); } catch { /* non-JSON */ }
      const rejected = body ? (Number(body.rejected) || 0) : 0;
      if (res.status === 422 || (res.ok && rejected > 0)) {
        // partial/content reject: valid items were processed; rejected items won't heal by retrying -> dead-letter with reasons
        const items = body && Array.isArray(body.rejected_items)
          ? body.rejected_items.map(i => `${i.id}: ${i.reason}`).join(' | ') : '';
        db.prepare(`UPDATE outbound_events SET status='dead', attempts=attempts+1, last_error=? WHERE id=?`)
          .run(`rejected ${rejected || (body && body.rejected_items || []).length}${items ? ' — ' + items : ''}`.slice(0, 400), ev.id);
      } else if (res.ok) {
        db.prepare(`UPDATE outbound_events SET status='sent', sent_at=datetime('now'), attempts=attempts+1 WHERE id=?`).run(ev.id);
      } else {
        db.prepare(`UPDATE outbound_events SET status='failed', attempts=attempts+1, last_error=?, next_try_at=? WHERE id=?`)
          .run(`HTTP ${res.status}`, Date.now() + backoffMs(ev.attempts), ev.id);
      }
    } catch (err) {
      down.set(ev.target, (down.get(ev.target) || 0) + 1);
      db.prepare(`UPDATE outbound_events SET status='failed', attempts=attempts+1, last_error=?, next_try_at=? WHERE id=?`)
        .run(String(err.message || err).slice(0, 200), Date.now() + backoffMs(ev.attempts), ev.id);
    }
  }
}

let timer = null;
function startFlusher() {
  if (timer) return;
  // أول دورة فورًا: من غيرها الأحداث بتستنى أول 15 ثانية وبتظهر متأخرة على الشاشات
  flushQueue().catch(() => {});
  timer = setInterval(() => { flushQueue().catch(() => {}); }, 15000);
  timer.unref();
}

function startDailyLaborPush() {
  const push = () => {
    const { todayCairo } = require('./util');
    // backfill آخر 30 يوم عند التشغيل: من غير كده التطبيقات التانية بتشوف عمالة يوم واحد بس،
    // والأيام اللي اتبعتت قبل ما الحضور يكتمل بتفضل بأرقام ناقصة
    try {
      const { recompute } = require('./rules');
      for (let k = 0; k <= 30; k++) {
        const d = todayCairo(-k);
        try { recompute(d); } catch { /* الشيفتات لسه مالهاش سجل */ }  // الحضور بيتحسب هنا: طاقم هو الكاتب
        pushDailyLaborCost(d);
      }
      flushQueue().catch(() => {});
    } catch { /* best effort */ }
  };
  push();
  const t = setInterval(push, 30 * 60000);
  t.unref();
}

module.exports = { pushTempAccess, CASHIER_URL, enqueue, pushPunch, pushPayrollToLedger, pushAdvanceEvents, pushStaffBackfill, pushLaborCost, pushDailyLaborCost, dailyLaborRows, readSummary, flushQueue, startFlusher, startDailyLaborPush, COST_URL };
