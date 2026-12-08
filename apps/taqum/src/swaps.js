'use strict';
/* Shift-swap logic - pure functions, unit-tested with known I/O.
   A swap exchanges two employees' shifts on ONE date, via schedule_overrides.
   Flow: requester creates -> target (peer) accepts -> manager approves -> two override rows.
   نسخة تجريبية — بيانات غير حقيقية */
const { weekdayOf } = require('./util');

// Validate a new swap request. All inputs plain data; returns {ok, error?, message?}.
function validateSwapRequest({ requesterId, targetId, date, today, requesterShiftId, targetShiftId, openSwaps }) {
  if (!requesterId || !targetId) return { ok: false, error: 'missing_employee', message: 'اختر الموظفين' };
  if (requesterId === targetId) return { ok: false, error: 'same_employee', message: 'لا يمكن التبديل مع نفسك' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return { ok: false, error: 'bad_date', message: 'صيغة التاريخ YYYY-MM-DD' };
  if (date < today) return { ok: false, error: 'past_date', message: 'لا يمكن التبديل في تاريخ سابق' };
  if (!requesterShiftId) return { ok: false, error: 'requester_off', message: 'ليس لديك وردية مجدولة في هذا اليوم' };
  if (!targetShiftId) return { ok: false, error: 'target_off', message: 'الزميل ليس لديه وردية مجدولة في هذا اليوم' };
  if (requesterShiftId === targetShiftId) return { ok: false, error: 'same_shift', message: 'كل منكما على نفس الوردية - لا فائدة من التبديل' };
  for (const s of openSwaps || []) {
    if ((s.requester_id === requesterId || s.target_id === requesterId) && s.date === date)
      return { ok: false, error: 'requester_busy', message: 'لديك طلب تبديل مفتوح لنفس التاريخ' };
    if ((s.requester_id === targetId || s.target_id === targetId) && s.date === date)
      return { ok: false, error: 'target_busy', message: 'الزميل لديه طلب تبديل مفتوح لنفس التاريخ' };
  }
  return { ok: true };
}

// The two schedule override rows an approved swap writes.
function swapOverrideRows({ requesterId, targetId, date, requesterShiftId, targetShiftId }) {
  return [
    { employee_id: requesterId, date, shift_id: targetShiftId, source: 'swap' },
    { employee_id: targetId, date, shift_id: requesterShiftId, source: 'swap' },
  ];
}

// Effective shift for an employee on a date: date override wins, else weekly pattern.
// weekly: shift_id from employee_shifts for weekdayOf(date) (null if none); override: shift_id or null.
function effectiveShiftId({ date, weeklyShiftId, overrideShiftId }) {
  return overrideShiftId || weeklyShiftId || null;
}

// One-sentence Arabic explain for the screen.
function explainSwap({ requesterName, targetName, date, requesterShiftName, targetShiftName }) {
  return `${requesterName} يعمل وردية «${targetShiftName}» و${targetName} يعمل وردية «${requesterShiftName}» يوم ${date} - تبديل ليوم واحد فقط (${weekdayName(date)}).`;
}

const AR_DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
function weekdayName(date) { return AR_DAYS[weekdayOf(date)]; }

module.exports = { validateSwapRequest, swapOverrideRows, effectiveShiftId, explainSwap, weekdayName };
