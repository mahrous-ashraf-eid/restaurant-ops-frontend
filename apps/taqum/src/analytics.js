'use strict';
/* Analytics engine (items 16+17). Pure functions, unit-tested with known
 * inputs/outputs. Rules: no rounding except at display edges, every result
 * carries its inputs so the UI can show "إزاي اتحسبت", and every metric has a
 * one-sentence Arabic explanation. */
const { weekdayOf } = require('./util');

const AR_DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

// --- lateness pattern ---
// inputs: rows of attendance_daily for one employee or one branch over a period
function latenessPattern(rows) {
  const scheduled = rows.filter(r => ['present', 'late', 'absent'].includes(r.status));
  const late = scheduled.filter(r => r.status === 'late');
  const byWeekday = {};
  for (const r of late) {
    const wd = weekdayOf(r.date);
    byWeekday[wd] = byWeekday[wd] || { count: 0, min: 0 };
    byWeekday[wd].count++; byWeekday[wd].min += r.late_min;
  }
  let worstWeekday = null;
  for (const [wd, v] of Object.entries(byWeekday))
    if (!worstWeekday || v.min > byWeekday[worstWeekday].min) worstWeekday = +wd;
  return {
    daysScheduled: scheduled.length,
    daysLate: late.length,
    lateRate: scheduled.length ? late.length / scheduled.length : 0,
    avgLateMin: late.length ? late.reduce((s, r) => s + r.late_min, 0) / late.length : 0,
    worstWeekday,
    worstWeekdayAr: worstWeekday === null ? null : AR_DAYS[worstWeekday],
    explain: `من ${scheduled.length} يوم عمل (مجموع أيام كل الموظفين)، اتأخر ${late.length} يوم${worstWeekday !== null ? ` وأكتر يوم تأخير ${AR_DAYS[worstWeekday]}` : ''}.`,
  };
}

// --- absenteeism rate ---
function absenteeism(rows) {
  const scheduled = rows.filter(r => ['present', 'late', 'absent'].includes(r.status));
  const absent = scheduled.filter(r => r.status === 'absent');
  return {
    daysScheduled: scheduled.length,
    daysAbsent: absent.length,
    rate: scheduled.length ? absent.length / scheduled.length : 0,
    explain: scheduled.length
      ? `غاب ${absent.length} يوم من ${scheduled.length} يوم مجدول (${Math.round(absent.length / scheduled.length * 1000) / 10}%).`
      : 'لا أيام مجدولة في الفترة.',
  };
}

// --- count exits in a period, preferring real termination dates (v0.26+) ---
// employees: rows with status + termination_date. Returns terms (dated + legacy undated
// inactives), and estimated=true when any counted exit has no recorded date.
function countExits(employees, sinceDate) {
  let dated = 0, undated = 0;
  for (const e of employees) {
    if (e.termination_date && e.termination_date >= sinceDate) dated++;
    else if (e.status !== 'active' && !e.termination_date) undated++;
  }
  return { terms: dated + undated, dated, undated, estimated: undated > 0 };
}

// --- turnover (uses real termination dates when recorded; estimated otherwise) ---
function turnover({ hiresInPeriod, termsInPeriod, avgHeadcount, periodDays, estimated }) {
  if (!avgHeadcount) return { rate: null, annualized: null, explain: 'لا يوجد عدد موظفين كافٍ للحساب.', hiresInPeriod, termsInPeriod, avgHeadcount, estimated: !!estimated };
  const rate = termsInPeriod / avgHeadcount;
  const annualized = periodDays > 0 ? rate * (365 / periodDays) : null;
  const basis = estimated
    ? ' (تقديري — بعض المغادرين بلا تاريخ إنهاء مسجل)'
    : ' — محسوب من تواريخ إنهاء الخدمة الفعلية';
  return {
    rate, annualized, hiresInPeriod, termsInPeriod, avgHeadcount, estimated: !!estimated,
    explain: `خلال ${periodDays} يوم: انضم ${hiresInPeriod} وخرج ${termsInPeriod} من متوسط ${avgHeadcount} موظف — معدل الدوران ${(rate * 100).toFixed(1)}% للفترة${basis}.`,
  };
}

// --- overtime summary ---
function overtimeSummary(rows) {
  const withOt = rows.filter(r => r.ot_min > 0);
  const total = rows.reduce((s, r) => s + r.ot_min, 0);
  const byDate = {};
  for (const r of rows) byDate[r.date] = (byDate[r.date] || 0) + r.ot_min;
  const peak = Object.entries(byDate).sort((a, b) => b[1] - a[1])[0] || null;
  return {
    totalOtMin: total,
    daysWithOt: withOt.length,
    avgOtPerDay: rows.length ? total / rows.length : 0,
    peakDate: peak ? peak[0] : null,
    peakDateMin: peak ? peak[1] : 0,
    explain: total ? `إجمالي الأوفر تايم ${Math.round(total / 60 * 10) / 10} ساعة على ${withOt.length} يوم، وأعلى يوم ${peak ? peak[0] : '—'}.` : 'لا يوجد أوفر تايم في الفترة.',
  };
}

// --- labor cost by hour of day (distribution; % vs sales stays in the cost app) ---
// inputs: punches [{ts,type}], avgHourlyCost
function laborCostByHour(punches, avgHourlyCost) {
  const minutes = Array(24).fill(0);
  // pair in->out per employee-ish stream; simple chronological pairing per employee code
  const byEmp = {};
  for (const p of punches) (byEmp[p.employee_code] = byEmp[p.employee_code] || []).push(p);
  for (const list of Object.values(byEmp)) {
    list.sort((a, b) => a.ts < b.ts ? -1 : 1);
    let open = null;
    for (const p of list) {
      const m = p.ts.match(/(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
      if (!m) continue;
      const abs = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) / 60000;
      const hour = +m[4];
      if (p.type === 'in') open = { abs, hour };
      else if (p.type === 'out' && open) {
        // spread minutes across hours
        let t = open.abs, h = open.hour;
        while (t < abs) {
          const endOfHour = t + (60 - (t % 60));
          const seg = Math.min(abs, endOfHour) - t;
          minutes[h % 24] += seg;
          t += seg; h = (h + 1) % 24;
        }
        open = null;
      }
    }
  }
  return minutes.map((min, hour) => ({
    hour, worked_min: min, cost: min / 60 * avgHourlyCost,
  }));
}

// --- staffing suggestion (16) ---
// forecastOrdersByHour: number[24]; capacity: orders one person handles per hour;
// scheduledByHour: number[24] people scheduled
function staffingSuggestion(forecastOrdersByHour, capacity, scheduledByHour) {
  if (!capacity || capacity <= 0) return { rows: [], explain: 'حدد قدرة الفرد (طلب/ساعة) أولًا.', hasForecast: false };
  const hasForecast = forecastOrdersByHour.some(x => x > 0);
  const rows = forecastOrdersByHour.map((orders, hour) => {
    const required = Math.ceil(orders / capacity);
    const scheduled = scheduledByHour[hour] || 0;
    return { hour, orders, required, scheduled, gap: scheduled - required }; // gap>0 overstaff, <0 understaff
  });
  const gaps = rows.filter(r => r.gap < 0), over = rows.filter(r => r.gap > 0 && r.required > 0);
  return {
    rows, hasForecast,
    understaffedHours: gaps.length, overstaffedHours: over.length,
    explain: !hasForecast
      ? 'لا توجد توقعات مبيعات — أدخل منحنى الطلبات المتوقع (سيأتي تلقائيًا من تطبيق التكاليف بعد الربط).'
      : gaps.length
        ? `في ${gaps.length} ساعة ناقصة عمالة (أشدها ${gaps.sort((a, b) => a.gap - b.gap)[0].hour}:00 ناقص ${-gaps[0].gap}) — راجع الورديات.`
        : 'الجدولة تغطي الطلبات المتوقعة.',
  };
}

// scheduled staff per hour for a branch on a weekday, from shifts + employee_shifts
function scheduledByHour(shiftRows) {
  // shiftRows: [{start_time, end_time, count}]
  const hours = Array(24).fill(0);
  const { hmToMin } = require('./util');
  for (const s of shiftRows) {
    const start = hmToMin(s.start_time);
    let end = hmToMin(s.end_time);
    if (end <= start) end += 1440;
    for (let m = start; m < end; m += 60) hours[Math.floor(m / 60) % 24] += s.count;
  }
  return hours;
}

module.exports = { latenessPattern, absenteeism, countExits, turnover, overtimeSummary, laborCostByHour, staffingSuggestion, scheduledByHour };
