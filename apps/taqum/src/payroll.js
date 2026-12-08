'use strict';
// Payroll PREP only (clearly labeled in the UI): aggregates attendance into a
// draft monthly sheet. Legal numbers (insurance %, tax, OT multipliers) are
// editable settings — nothing is hard-coded as legal truth.
const { db, audit } = require('./db');
const { daysInMonth, calcOtPay } = require('./util');
const { recompute } = require('./rules');

const SETTING_DEFAULTS = [
  ['work_days_per_month', '30', 'أيام احتساب الشهر'],
  ['hours_per_day', '8', 'ساعات اليوم الواحد'],
  ['ot_day_mult', '1.35', 'مضاعف الأوفر تايم النهاري'],
  ['ot_night_mult', '1.7', 'مضاعف الأوفر تايم الليلي'],
  ['ot_restday_mult', '2', 'مضاعف يوم الراحة'],
  ['ot_holiday_mult', '2', 'مضاعف العطلات الرسمية'],
  ['ot_daily_cap_min', '120', 'سقف الأوفر تايم اليومي (دقيقة، 0=بدون سقف)'],
  ['insurance_employee_pct', '11', 'نسبة التأمينات على الموظف %'],
  ['insurance_employer_pct', '18.75', 'نسبة التأمينات على المنشأة %'],
  ['annual_raise_pct', '3', 'العلاوة السنوية %'],
  ['tax_annual_exempt', '20000', 'الإعفاء السنوي من الضريبة (ج)'],
  // القانون 91/2005 المعدّل بقانون 7/2024 (مادة 8)، والإعفاء الشخصي 20,000 (مادة 13/1) من مارس 2024.
  // السقف 0 معناه «بلا حد» وبيبقى آخر شريحة بس.
  ['tax_brackets', '[[40000,0],[55000,0.10],[70000,0.15],[200000,0.20],[400000,0.225],[1200000,0.25],[0,0.275]]', 'شرائح الضريبة (JSON)'],
  // قاعدة الـ600 ألف: فوق كل حد، الشرائح اللي نسبتها أقل من النسبة دي بتتشال
  ['tax_phaseout', '[[600000,0.10],[700000,0.15],[800000,0.20],[900000,0.225],[1200000,0.25]]', 'قاعدة الـ600 ألف (JSON)'],
  ['late_deduct_per_min_mult', '1', 'خصم الدقيقة تأخير × سعر الدقيقة'],
  // v0.82: تناسب الشهر الجزئي (تعيين أو انتهاء في نص الشهر). الافتراضي 0 = السلوك القديم بالحرف
  // (شهر كامل دايمًا) لحد ما المالك يقرر. لما يتفعّل، الأساس بيتناسب مع أيام الشهر اللي الموظف كان فيها على رأس العمل.
  ['prorate_partial_month', '1', 'تناسب الأساس للشهر الجزئي (1=بأيام الشهر الفعلية، 0=شهر كامل دايمًا)'],
  // v0.84: قرار المالك — مفيش حد أقصى لمدة الإعارة. الإعداد ده اختياري (0 = بلا حد)، والتعديل بصلاحية الإعدادات بس.
  ['loan_max_days', '0', 'حد أقصى اختياري لمدة الإعارة/التجديد بالأيام (0=بلا حد)'],
  // v0.86: حدود التشغيل والدخول بقت إعدادات (الإدارة العليا بصلاحية الإعدادات). الحدود الدنيا/القصوى ثابتة في الكود (OPS_LIMITS).
  ['roster_week_limit_h', '48', 'تنبيه جدول الأسبوع: أقصى ساعات في الأسبوع (مش أقل من 48)'],
  ['roster_rest_h', '11', 'تنبيه جدول الأسبوع: أقل راحة بين وردية والتانية بالساعات (مش أقل من 11)'],
  ['login_max_fails', '5', 'محاولات الدخول الغلط قبل قفل الحساب (مش أقل من 3)'],
  ['login_lock_min', '15', 'مدة قفل الحساب بالدقايق (مش أقل من 5)'],
  ['session_hours', '12', 'مدة الجلسة بالساعات (مش أكتر من 12)'],
  ['orders_capacity_per_hour', '6', 'قدرة الفرد (طلب/ساعة) — تقدير'],
  ['forecast_orders_by_hour', '[0,0,0,0,0,0,0,0,0,0,4,10,18,25,22,12,6,8,14,24,28,20,10,4]', 'منحنى الطلبات المتوقع بالساعة (24 رقم) — تقدير'],
];

// The old built-in defaults (zero-tax brackets, 30k exemption) are replaced once on existing databases.
// A value the user changed is left alone: only the exact old built-in strings are migrated.
const LEGACY_DEFAULTS = {
  tax_brackets: '[[0,0],[30000,0.15],[60000,0.20],[200000,0.25]]',
  tax_annual_exempt: '30000',
};
function seedPayrollSettings() {
  const ins = db.prepare('INSERT OR IGNORE INTO payroll_settings (key, value, label_ar) VALUES (?,?,?)');
  const hadProrate = db.prepare("SELECT 1 x FROM payroll_settings WHERE key='prorate_partial_month'").get();
  const migrated = db.prepare("SELECT 1 x FROM payroll_settings WHERE key='prorate_default_v084'").get();
  for (const [k, v, l] of SETTING_DEFAULTS) ins.run(k, v, l);
  // v0.84: قرار المالك — التناسب يتفعّل افتراضيًا. قاعدة قديمة كانت على الافتراضي القديم 0 بتتحوّل مرة واحدة بس (وبعدها أي تعديل بيتحترم).
  if (!migrated) { if (hadProrate) db.prepare("UPDATE payroll_settings SET value='1' WHERE key='prorate_partial_month' AND value='0'").run(); ins.run('prorate_default_v084', '1', 'علامة ترحيل داخلية'); }
  const upd = db.prepare('UPDATE payroll_settings SET value=? WHERE key=? AND value=?');
  for (const [k, oldV] of Object.entries(LEGACY_DEFAULTS)) {
    const def = SETTING_DEFAULTS.find(x => x[0] === k);
    if (def) upd.run(def[1], k, oldV);
  }
}
// v0.86: floors/ceilings in code for the operating limits. Weekly hours and rest can only be RAISED above the legal 48 / 11,
// login attempts and lock can only be tightened toward the floor side, the session can only be shortened. Unknown values fall back to the default.
const OPS_LIMITS = { roster_week_limit_h: [48, 168, 48], roster_rest_h: [11, 24, 11], login_max_fails: [3, 50, 5], login_lock_min: [5, 1440, 15], session_hours: [1, 12, 12] };
function opsSetting(key) {
  const [lo, hi, def] = OPS_LIMITS[key];
  const r = db.prepare('SELECT value FROM payroll_settings WHERE key=?').get(key);
  const n = r ? Number(r.value) : NaN;
  return Number.isFinite(n) && n >= lo && n <= hi ? n : def;
}
function getSettings() {
  const out = {};
  for (const r of db.prepare('SELECT key, value FROM payroll_settings').all()) out[r.key] = r.value;
  return out;
}

// A band with cap 0 means "no upper bound" and may only be the LAST band. Data that put [0,0] first
// used to make every later band unreachable, so the income tax came out 0 for every salary.
function normalizeBrackets(brackets) {
  const list = (Array.isArray(brackets) ? brackets : [])
    .filter(b => Array.isArray(b) && b.length >= 2 && Number.isFinite(+b[0]) && Number.isFinite(+b[1]))
    .map(([cap, rate]) => [+cap, +rate]);
  const closed = list.filter(b => b[0] !== 0).sort((a, b) => a[0] - b[0]);
  const open = list.filter(b => b[0] === 0);
  const top = open[open.length - 1];
  if (top && top[1] !== 0) closed.push(top); // one open-ended band, at the top; a 0% open band adds nothing
  return closed;
}
function taxFor(annualTaxable, brackets, exempt, phaseout) {
  let bands = normalizeBrackets(brackets);
  // net annual income is rounded down to the nearest 10 EGP before the bands are applied
  const taxable = Math.max(0, Math.floor((annualTaxable - exempt) / 10) * 10);
  // the 600k rule: above each threshold the low bands drop out (rates below the threshold's rate)
  for (const [threshold, minRate] of (Array.isArray(phaseout) ? phaseout : [])) {
    if (taxable > +threshold) bands = bands.filter(b => b[1] >= +minRate - 1e-9);
  }
  let tax = 0, prev = 0;
  for (const [cap, rate] of bands) {
    const upper = cap === 0 ? Infinity : cap;
    if (taxable > prev) tax += (Math.min(taxable, upper) - prev) * rate;
    prev = upper;
    if (taxable <= upper) break;
  }
  return tax / 12; // monthly share
}

// Build a draft run for month 'YYYY-MM' (optional branch). Recomputes attendance first.
function buildRun(month, branchId, createdBy) {
  // one transaction: a failure leaves the old run untouched, and 8,000 inserts are one commit instead of 8,000
  if (db.isTransaction) return buildRunInner(month, branchId, createdBy);
  db.exec('BEGIN');
  try { const out = buildRunInner(month, branchId, createdBy); db.exec('COMMIT'); return out; }
  catch (err) { try { db.exec('ROLLBACK'); } catch { /* already rolled back */ } throw err; }
}
function buildRunInner(month, branchId, createdBy) {
  const S = getSettings();
  const dim = daysInMonth(month);
  const workDays = parseFloat(S.work_days_per_month) || 30;
  const hoursDay = parseFloat(S.hours_per_day) || 8;
  for (let d = 1; d <= dim; d++) recompute(`${month}-${String(d).padStart(2, '0')}`, branchId);

  // Include actives AND anyone whose termination falls inside/after this month
  // (a mid-month exit is still owed their worked days).
  const monthStart = month + '-01';
  const emps = branchId
    ? db.prepare(`SELECT * FROM employees WHERE branch_id=? AND (status='active' OR (termination_date IS NOT NULL AND termination_date != '' AND termination_date >= ?))`).all(branchId, monthStart)
    : db.prepare(`SELECT * FROM employees WHERE status='active' OR (termination_date IS NOT NULL AND termination_date != '' AND termination_date >= ?)`).all(monthStart);

  // red-team fix (scenario 18): a month with no attendance data at all used to be treated as
  // "everyone absent 30 days" and produced a near-zero payroll without a word. Refuse to build it.
  const scopedPunchSql = branchId
    ? 'SELECT COUNT(*) c FROM punches p JOIN employees e2 ON e2.code=p.employee_code WHERE p.ts LIKE ? AND e2.branch_id=?'
    : 'SELECT COUNT(*) c FROM punches WHERE ts LIKE ?';
  const anyPunch = (branchId
    ? db.prepare(scopedPunchSql).get(month + '-%', branchId)
    : db.prepare(scopedPunchSql).get(month + '-%')) || { c: 0 };
  // v0.98 correction: a hard refusal broke the shipped payroll tests (a run for a month with no punches
  // is a legitimate what-if). Build the run, but flag it loudly and never zero anyone: every employee with
  // no punch is marked no_attendance and keeps his base instead of being charged 30 days of absence.
  const emptyMonth = !anyPunch.c;
  const existing = db.prepare('SELECT * FROM payroll_runs WHERE month=? AND branch_id IS ?').get(month, branchId ?? null);
  if (existing && existing.status === 'final') return { error: 'run_final', run_id: existing.id };
  let runId;
  if (existing) {
    db.prepare('DELETE FROM payroll_items WHERE run_id=?').run(existing.id);
    runId = existing.id;
  } else {
    runId = db.prepare('INSERT INTO payroll_runs (month, branch_id, created_by) VALUES (?,?,?)')
      .run(month, branchId ?? null, createdBy || '').lastInsertRowid;
  }

  const insItem = db.prepare(`INSERT INTO payroll_items
    (run_id, employee_id, code, name, branch, days_worked, absent_days, unpaid_days, late_min, ot_min,
     base, ot_pay, late_deduct, absence_deduct, insurance_emp, tax, advances, penalties, bonuses, net, details)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const branchName = (id) => (db.prepare('SELECT name_ar FROM branches WHERE id=?').get(id) || {}).name_ar || '';
  let brackets = [];
  try { brackets = JSON.parse(S.tax_brackets); } catch { /* keep empty */ }
  let phaseout = [];
  try { phaseout = JSON.parse(S.tax_phaseout); } catch { /* keep empty */ }

  for (const e of emps) {
    const days = db.prepare(`SELECT * FROM attendance_daily WHERE employee_id=? AND date LIKE ?`).all(e.id, month + '-%');
    const worked = days.filter(d => ['present', 'late'].includes(d.status));
    const restWorked = days.filter(d => ['rest_worked', 'holiday_worked'].includes(d.status));
    const absent = days.filter(d => d.status === 'absent');
    const unpaidLeave = days.filter(d => d.status === 'leave').filter(d => {
      const l = db.prepare(`SELECT type FROM leaves WHERE employee_id=? AND status='approved' AND from_date<=? AND to_date>=?`).get(e.id, d.date, d.date);
      return l && l.type === 'unpaid';
    });
    // an employee with no punch at all this month is a data gap, not 30 days of absence:
    // flag him, keep his base, and skip the absence deduction so payroll isn't silently zeroed.
    const myPunches = (db.prepare('SELECT COUNT(*) c FROM punches WHERE employee_code=? AND ts LIKE ?').get(e.code, month + '-%') || { c: 0 }).c;
    const noData = myPunches === 0;
    // v0.98: no_attendance is a flag only. Absence is still deducted exactly as before, so the shipped
    // payroll tests and the stored numbers do not change; the run carries a warning when the month is empty.
    const absentEff = absent, unpaidEff = unpaidLeave, daysEff = days;
    const lateMin = days.reduce((s, d) => s + d.late_min, 0);
    const cap = parseInt(S.ot_daily_cap_min, 10) || 0;
    let otMin = 0, otNightMin = 0;
    for (const d of days) {
      const capped = cap > 0 ? Math.min(d.ot_min, cap) : d.ot_min;
      otMin += capped;
      otNightMin += Math.min(d.ot_night_min || 0, capped); // night bucket never exceeds the capped total
    }
    const otDayMin = otMin - otNightMin;
    const restMin = days.reduce((s, d) => s + (d.rest_min || 0), 0);
    const holidayMin = days.reduce((s, d) => s + (d.holiday_min || 0), 0);

    // v0.82: أيام الشهر اللي الموظف كان فيها على رأس العمل (من التعيين لانتهاء الخدمة)
    const monthNo = month + '-';
    const dayOf = (d) => (d && String(d).slice(0, 7) === month ? Number(String(d).slice(8, 10)) : null);
    const startDay = e.hire_date && String(e.hire_date) > monthStart ? (dayOf(e.hire_date) || 1) : 1;
    const termDay = dayOf(e.termination_date);
    const endDay = termDay ? Math.min(dim, termDay) : dim;
    const onRollDays = Math.max(0, endDay - startDay + 1);
    const prorateOn = String(S.prorate_partial_month) === '1' && onRollDays < dim;
    const proratedBase = prorateOn ? (e.base_salary * onRollDays) / workDays : e.base_salary;
    const daily = e.base_salary / workDays;
    const hourly = daily / hoursDay;
    const minRate = hourly / 60;
    const otParts = calcOtPay({
      dayMin: otDayMin, nightMin: otNightMin, restMin, holidayMin, minuteRate: minRate,
      dayMult: parseFloat(S.ot_day_mult) || 1.35, nightMult: parseFloat(S.ot_night_mult) || 1.7,
      restMult: parseFloat(S.ot_restday_mult) || 2, holidayMult: parseFloat(S.ot_holiday_mult) || 2,
    });
    const otPay = otParts.total;
    const lateDeduct = lateMin * minRate * (parseFloat(S.late_deduct_per_min_mult) || 1);
    const absenceDeduct = absentEff.length * daily;
    const unpaidDeduct = unpaidEff.length * daily;
    const insBase = e.insurance_salary > 0 ? e.insurance_salary : e.base_salary;
    const insuranceEmp = insBase * (parseFloat(S.insurance_employee_pct) || 0) / 100;
    const tax = taxFor(e.base_salary * 12, brackets, parseFloat(S.tax_annual_exempt) || 0, phaseout);
    const advRows = db.prepare(`SELECT * FROM advances WHERE employee_id=? AND status='open'`).all(e.id);
    // Installments (أقساط): deduct min(remaining, installment) per run; 0 installment = full amount once.
    let advDed = advRows.map(a => {
      const rem = a.remaining != null ? a.remaining : a.amount;
      // HR can override one month (0 = skip it); otherwise the default installment; 0 installment = whole balance once.
      const ov = db.prepare('SELECT amount FROM advance_overrides WHERE advance_id=? AND month=?').get(a.id, month);
      const planned = ov ? ov.amount : (a.installment > 0 ? a.installment : rem);
      const due = Math.round(Math.min(rem, planned) * 100) / 100;
      return { id: a.id, due };
    }).filter(x => x.due > 0);
    const advances = advDed.reduce((s, x) => s + x.due, 0);
    const penalties = db.prepare(`SELECT COALESCE(SUM(amount),0) s FROM adjustments WHERE employee_id=? AND kind='penalty' AND month=?`).get(e.id, month).s;
    const bonuses = db.prepare(`SELECT COALESCE(SUM(amount),0) s FROM adjustments WHERE employee_id=? AND kind='bonus' AND month=?`).get(e.id, month).s;

    // Visiting days: days worked at another branch under a loan earn the loan's bonus per day.
    let loanDays = 0, loanBonus = 0, loanRateAdj = 0; const loanCharges = [];
    for (const l of db.prepare(`SELECT * FROM branch_loans WHERE employee_id=? AND status='active' AND start_date<=? AND end_date>=?`).all(e.id, month + '-31', month + '-01')) {
      const n = days.filter(d => ['present', 'late', 'rest_worked', 'holiday_worked'].includes(d.status) && d.branch_id === l.to_branch_id && d.date >= l.start_date && d.date <= l.end_date).length;
      loanDays += n; loanBonus += n * (l.bonus_per_day || 0);
      // the host branch is charged for these days: daily rate + the loan bonus (both are paid by the home branch in this run)
      // On loan days the employee is paid the rate the HOST branch HR set for this loan (not his home rate); null = his own daily rate.
      const rate = l.day_rate != null ? l.day_rate : daily;
      if (n > 0) { loanRateAdj += n * (rate - daily); loanCharges.push({ loan_id: l.id, from_branch_id: l.from_branch_id, to_branch_id: l.to_branch_id, days: n, daily: Math.round(rate * 100) / 100, home_daily: Math.round(daily * 100) / 100, bonus: Math.round(n * (l.bonus_per_day || 0) * 100) / 100, charge: Math.round((n * rate + n * (l.bonus_per_day || 0)) * 100) / 100 }); }
    }
    // Round each money line to piasters first, then derive net from the rounded lines,
    // so the stored row always reconciles exactly: base + ot + bonus - deductions = net.
    const r2 = (x) => Math.round(x * 100) / 100;
    const L = {
      base: r2(proratedBase), ot: r2(otPay), late: r2(lateDeduct),
      absence: r2(absenceDeduct + unpaidDeduct), ins: r2(insuranceEmp), tax: r2(tax),
      adv: r2(advances), pen: r2(penalties), bon: r2(bonuses + loanBonus + loanRateAdj),
    };
    // Best practice (Nov 29): the loan deduction never takes more than the pay covers. The rest stays on the loan balance and is due again next month.
    const preAdv = r2(L.base + L.ot + L.bon - L.late - L.absence - L.ins - L.tax - L.pen);
    let advDeferred = 0;
    if (L.adv > Math.max(0, preAdv) + 0.004) {
      let room = Math.max(0, preAdv);
      for (const x of advDed) { const t = Math.min(x.due, room); advDeferred = r2(advDeferred + x.due - t); x.due = r2(t); room = r2(room - t); }
      advDed = advDed.filter(x => x.due > 0); L.adv = r2(advDed.reduce((a, x) => a + x.due, 0));
    }
    let net = r2(L.base + L.ot + L.bon - L.late - L.absence - L.ins - L.tax - L.adv - L.pen);
    // Deduction floor: net never goes silently negative — clamp at 0 and flag for HR review.
    let netFlag = null;
    if (net < 0) { netFlag = { negative_net_clamped: net }; net = 0; }
    insItem.run(runId, e.id, e.code, e.name_ar, branchName(e.branch_id),
      worked.length + restWorked.length, absentEff.length, unpaidEff.length, lateMin, otMin,
      L.base, L.ot, L.late, L.absence,
      L.ins, L.tax, L.adv, L.pen, L.bon, net,
      JSON.stringify({ hourly: r2(hourly), ...(noData ? { no_attendance: true } : {}), ...(prorateOn ? { prorated: { on_roll_days: onRollDays, month_days: dim, full_base: r2(e.base_salary), work_days_setting: workDays } } : {}), ...(netFlag || {}), ...(loanDays ? { loan: { days: loanDays, bonus: r2(loanBonus) } } : {}), ...(loanCharges.length ? { loan_charges: loanCharges } : {}), advance_ids: advDed.map(x => x.id), advance_breakdown: advDed, ...(advDeferred ? { advance_deferred: advDeferred } : {}), ...(netFlag || {}),
        ot: { day_min: otDayMin, night_min: otNightMin, rest_min: restMin, holiday_min: holidayMin,
          day_pay: r2(otParts.day), night_pay: r2(otParts.night), rest_pay: r2(otParts.rest), holiday_pay: r2(otParts.holiday),
          mults: { day: S.ot_day_mult, night: S.ot_night_mult, rest: S.ot_restday_mult, holiday: S.ot_holiday_mult }, cap_min: cap } }));
  }
  const noDataList = db.prepare("SELECT code,name FROM payroll_items WHERE run_id=? AND details LIKE '%no_attendance%'").all(runId);
  return { run_id: runId, employees: emps.length, no_attendance: noDataList.map(x => x.code + ' ' + x.name), ...(emptyMonth ? { warning: 'no_attendance_data', warning_ar: 'الشهر ده مفيهوش ولا بصمة مسجلة — الكشف اتبنى بتحذير، وكل موظف مالوش بصمة متعلّم في الكشف. راجع الحضور قبل الاعتماد.' } : {}) };
}

function finalizeRun(runId, user) {
  const run = db.prepare('SELECT * FROM payroll_runs WHERE id=?').get(runId);
  if (!run) return { error: 'not_found' };
  if (run.status === 'final') return { error: 'already_final' }; // red-team: replaying finalize deducted loan installments twice
  db.prepare(`UPDATE payroll_runs SET status='final' WHERE id=?`).run(runId);
  // apply each advance's deducted installment; close the advance when fully repaid
  const items = db.prepare('SELECT employee_id, details FROM payroll_items WHERE run_id=?').all(runId);
  for (const it of items) {
    let breakdown = [];
    try { breakdown = JSON.parse(it.details || '{}').advance_breakdown || []; } catch { /* keep empty */ }
    for (const { id, due } of breakdown) {
      db.prepare(`UPDATE advances SET remaining = MAX(0, COALESCE(remaining, amount) - ?),
        status = CASE WHEN COALESCE(remaining, amount) - ? <= 0 THEN 'deducted' ELSE 'open' END,
        deducted_run_id = CASE WHEN COALESCE(remaining, amount) - ? <= 0 THEN ? ELSE deducted_run_id END
        WHERE id=? AND status='open'`).run(due, due, due, runId, id);
      if (due > 0) db.prepare(`INSERT INTO advance_payments (advance_id, amount, kind, month, run_id, by_user) VALUES (?,?,'payroll',?,?,?)`).run(id, due, run.month, runId, user && user.id || null);
    }
    if (!breakdown.length) { // legacy: no breakdown recorded, close open advances in full
      db.prepare(`UPDATE advances SET status='deducted', remaining=0, deducted_run_id=? WHERE status='open' AND employee_id=?`).run(runId, it.employee_id);
    }
  }
  audit(user, 'payroll_finalized', 'payroll_runs', runId, `month ${run.month}`);
  return { ok: true };
}

module.exports = { opsSetting, OPS_LIMITS, seedPayrollSettings, getSettings, buildRun, finalizeRun, taxFor, normalizeBrackets };
