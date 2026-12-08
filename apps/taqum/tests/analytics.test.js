'use strict';
/* Unit tests for analytics with known inputs/outputs. Run: node --test tests/ */
const test = require('node:test');
const assert = require('node:assert');
const A = require('../src/analytics');

const row = (date, status, late_min = 0, ot_min = 0) => ({ date, status, late_min, ot_min, worked_min: 0 });

test('latenessPattern: known counts, rate, worst weekday', () => {
  // 2026-11-23 is Monday, 2026-11-24 Tuesday, 2026-11-25 Wednesday
  const rows = [
    row('2026-11-23', 'late', 20), row('2026-11-24', 'present'),
    row('2026-11-25', 'late', 40), row('2026-11-26', 'absent'),
  ];
  const r = A.latenessPattern(rows);
  assert.equal(r.daysScheduled, 4);
  assert.equal(r.daysLate, 2);
  assert.equal(r.lateRate, 0.5);
  assert.equal(r.avgLateMin, 30);
  assert.equal(r.worstWeekday, 3); // Wednesday, 40 > 20
  assert.equal(r.worstWeekdayAr, 'الأربعاء');
});

test('latenessPattern: zero data edge', () => {
  const r = A.latenessPattern([]);
  assert.equal(r.lateRate, 0);
  assert.equal(r.worstWeekday, null);
});

test('absenteeism: known rate + edges', () => {
  const r = A.absenteeism([row('2026-11-23', 'present'), row('2026-11-24', 'absent'), row('2026-11-25', 'off')]);
  assert.equal(r.daysScheduled, 2); // off day not counted
  assert.equal(r.rate, 0.5);
  assert.equal(A.absenteeism([]).rate, 0);
});

test('turnover: known rate + annualization + zero headcount', () => {
  const r = A.turnover({ hiresInPeriod: 2, termsInPeriod: 1, avgHeadcount: 10, periodDays: 30 });
  assert.equal(r.rate, 0.1);
  assert.ok(Math.abs(r.annualized - 0.1 * 365 / 30) < 1e-9);
  assert.equal(A.turnover({ hiresInPeriod: 0, termsInPeriod: 0, avgHeadcount: 0, periodDays: 30 }).rate, null);
});

test('overtimeSummary: totals and peak day', () => {
  const rows = [row('2026-11-23', 'present', 0, 30), row('2026-11-23', 'present', 0, 30), row('2026-11-24', 'present', 0, 90)];
  const r = A.overtimeSummary(rows);
  assert.equal(r.totalOtMin, 150);
  assert.equal(r.peakDate, '2026-11-24');
  assert.equal(r.peakDateMin, 90);
});

test('laborCostByHour: overnight pairing spreads across hours', () => {
  const punches = [
    { employee_code: 'DEM-0001', type: 'in', ts: '2026-11-24 23:00' },
    { employee_code: 'DEM-0001', type: 'out', ts: '2026-11-25 01:00' },
  ];
  const hours = A.laborCostByHour(punches, 60); // 60/h => 1/min
  assert.equal(hours[23].worked_min, 60);
  assert.equal(hours[0].worked_min, 60);
  assert.equal(hours[1].worked_min, 0);
  assert.equal(hours[23].cost, 60);
});

test('staffingSuggestion: ceil required, gaps, no-forecast edge', () => {
  const forecast = Array(24).fill(0);
  forecast[13] = 25; // 25 orders at 13:00
  forecast[14] = 6;
  const scheduled = Array(24).fill(0);
  scheduled[13] = 4; // required ceil(25/6)=5 -> gap -1
  scheduled[14] = 2; // required 1 -> overstaff +1
  const r = A.staffingSuggestion(forecast, 6, scheduled);
  assert.equal(r.rows[13].required, 5);
  assert.equal(r.rows[13].gap, -1);
  assert.equal(r.rows[14].required, 1);
  assert.equal(r.understaffedHours, 1);
  assert.equal(r.overstaffedHours, 1);
  assert.equal(A.staffingSuggestion(Array(24).fill(0), 6, scheduled).hasForecast, false);
  assert.equal(A.staffingSuggestion(forecast, 0, scheduled).rows.length, 0);
});

test('scheduledByHour: overnight shift wraps', () => {
  const h = A.scheduledByHour([{ start_time: '18:00', end_time: '02:00', count: 3 }]);
  assert.equal(h[18], 3);
  assert.equal(h[23], 3);
  assert.equal(h[0], 3);
  assert.equal(h[1], 3);
  assert.equal(h[2], 0);
  assert.equal(h[17], 0);
});

test('countExits: dated terminations in period, legacy undated inactives flagged estimated', () => {
  const emps = [
    { status: 'active' },
    { status: 'inactive', termination_date: '2026-11-10' }, // in period
    { status: 'inactive', termination_date: '2025-01-01' }, // before period -> not counted
    { status: 'inactive', termination_date: null },          // legacy undated -> counted + estimated
  ];
  const r = A.countExits(emps, '2026-11-01');
  assert.equal(r.terms, 2);
  assert.equal(r.dated, 1);
  assert.equal(r.undated, 1);
  assert.equal(r.estimated, true);
  const all = A.countExits(emps.slice(0, 2), '2026-11-01');
  assert.equal(all.terms, 1);
  assert.equal(all.estimated, false);
});

test('turnover: explain says real-dates basis when not estimated, estimated basis when flagged', () => {
  const real = A.turnover({ hiresInPeriod: 1, termsInPeriod: 1, avgHeadcount: 10, periodDays: 30, estimated: false });
  assert.ok(real.explain.includes('تواريخ إنهاء الخدمة الفعلية'), real.explain);
  assert.equal(real.estimated, false);
  const est = A.turnover({ hiresInPeriod: 1, termsInPeriod: 2, avgHeadcount: 10, periodDays: 30, estimated: true });
  assert.ok(est.explain.includes('تقديري'), est.explain);
  assert.equal(est.rate, 0.2);
});
