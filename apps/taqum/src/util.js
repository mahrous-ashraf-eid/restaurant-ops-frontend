'use strict';
const crypto = require('crypto');

const uuid = () => crypto.randomUUID();
const token = (n = 32) => crypto.randomBytes(n).toString('hex');

function nowIso() { return new Date().toISOString(); }

// Local date/time helpers — the restaurants run on Africa/Cairo.
const TZ = process.env.TAQUUM_TZ || 'Africa/Cairo';
function todayCairo(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return cairoDate(d);
}
function cairoDate(d) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
  const p = Object.fromEntries(parts.map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
function cairoTime(d) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(d);
}
// minutes since midnight for "HH:MM"
function hmToMin(hm) { const [h, m] = hm.split(':').map(Number); return h * 60 + m; }
function minToHm(min) { min = ((min % 1440) + 1440) % 1440; return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`; }
function weekdayOf(dateStr) { // 0=Sunday..6=Saturday, computed in UTC to avoid TZ drift
  return new Date(dateStr + 'T12:00:00Z').getUTCDay();
}
function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function daysInMonth(month) { // 'YYYY-MM'
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}
function csvCell(v) {
  if (v === null || v === undefined) return '';
  let s = String(v);
  // Neutralize spreadsheet formula execution on open (Excel/LibreOffice)
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function csv(rows) { return '﻿' + rows.map(r => r.map(csvCell).join(',')).join('\n'); }

/* Arabic normalization for search: folds alef/ya/taa-marbuta variants, strips
   tashkeel and tatweel, converts Arabic-Indic digits, so users find names
   however they type them (محمد = محمد = محمد). */
function normalizeArabic(s) {
  return String(s == null ? '' : s)
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '') // tashkeel + dagger alef + tatweel
    .replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627') // أ إ آ ٱ -> ا
    .replace(/\u0649/g, '\u064A')                     // ى -> ي
    .replace(/\u0629/g, '\u0647')                     // ة -> ه
    .replace(/\u0624/g, '\u0648')                     // ؤ -> و
    .replace(/\u0626/g, '\u064A')                     // ئ -> ي
    .replace(/[\u0660-\u0669]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (ch) => String(ch.charCodeAt(0) - 0x06F0))
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}
// Phone normalization: digits only, Arabic-Indic converted, leading 00/+ folded
function normalizePhone(s) {
  let d = normalizeArabic(s).replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  return d;
}

// Minutes of [fromAbs, toAbs) that fall in night hours 22:00-07:00 (OT multipliers).
function splitNightMinutes(fromAbs, toAbs) {
  if (toAbs <= fromAbs) return 0;
  let night = 0;
  // iterate whole days + remainder; ranges are at most ~2 days here
  const startDay = Math.floor(fromAbs / 1440);
  const endDay = Math.floor((toAbs - 1) / 1440);
  for (let d = startDay; d <= endDay; d++) {
    // night windows of absolute day d: [d*1440, d*1440+420) and [d*1440+1320, d*1440+1440)
    for (const [ws, we] of [[d * 1440, d * 1440 + 420], [d * 1440 + 1320, d * 1440 + 1440]]) {
      const s = Math.max(fromAbs, ws), e = Math.min(toAbs, we);
      if (e > s) night += e - s;
    }
  }
  return night;
}

// OT pay with period multipliers (Egyptian-style day/night/rest/holiday) - pure, display rounding left to callers.
function calcOtPay({ dayMin = 0, nightMin = 0, restMin = 0, holidayMin = 0, minuteRate = 0, dayMult = 1.35, nightMult = 1.7, restMult = 2, holidayMult = 2 }) {
  const r = (m, x) => Math.max(0, m) * minuteRate * x;
  return {
    day: r(dayMin, dayMult), night: r(nightMin, nightMult),
    rest: r(restMin, restMult), holiday: r(holidayMin, holidayMult),
    total: r(dayMin, dayMult) + r(nightMin, nightMult) + r(restMin, restMult) + r(holidayMin, holidayMult),
  };
}

/* Wrap an async Express handler so rejections reach the error middleware (Express 4 does not). */
const aw = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

module.exports = { uuid, token, nowIso, todayCairo, cairoDate, cairoTime, hmToMin, minToHm, weekdayOf, addDays, daysInMonth, csv, TZ, splitNightMinutes, calcOtPay, normalizeArabic, normalizePhone, aw };