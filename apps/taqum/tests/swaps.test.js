'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { validateSwapRequest, swapOverrideRows, effectiveShiftId, explainSwap } = require('../src/swaps');

const base = {
  requesterId: 1, targetId: 2, date: '2026-12-01', today: '2026-11-25',
  requesterShiftId: 10, targetShiftId: 20, openSwaps: [],
};

test('valid swap passes', () => {
  assert.equal(validateSwapRequest(base).ok, true);
});

test('cannot swap with yourself', () => {
  const r = validateSwapRequest({ ...base, targetId: 1 });
  assert.equal(r.ok, false); assert.equal(r.error, 'same_employee');
});

test('past date rejected', () => {
  const r = validateSwapRequest({ ...base, date: '2026-11-24' });
  assert.equal(r.ok, false); assert.equal(r.error, 'past_date');
});

test('same shift is pointless', () => {
  const r = validateSwapRequest({ ...base, targetShiftId: 10 });
  assert.equal(r.ok, false); assert.equal(r.error, 'same_shift');
});

test('open swap for same date blocks requester and target', () => {
  const open = [{ requester_id: 1, target_id: 3, date: '2026-12-01' }];
  assert.equal(validateSwapRequest({ ...base, openSwaps: open }).error, 'requester_busy');
  const open2 = [{ requester_id: 4, target_id: 2, date: '2026-12-01' }];
  assert.equal(validateSwapRequest({ ...base, openSwaps: open2 }).error, 'target_busy');
  const other = [{ requester_id: 1, target_id: 3, date: '2026-12-02' }];
  assert.equal(validateSwapRequest({ ...base, openSwaps: other }).ok, true);
});

test('override wins over weekly pattern; weekly used when no override', () => {
  assert.equal(effectiveShiftId({ date: '2026-12-01', weeklyShiftId: 10, overrideShiftId: 20 }), 20);
  assert.equal(effectiveShiftId({ date: '2026-12-01', weeklyShiftId: 10, overrideShiftId: null }), 10);
  assert.equal(effectiveShiftId({ date: '2026-12-01', weeklyShiftId: null, overrideShiftId: null }), null);
});

test('approved swap writes two mirrored override rows', () => {
  const rows = swapOverrideRows({ requesterId: 1, targetId: 2, date: '2026-12-01', requesterShiftId: 10, targetShiftId: 20 });
  assert.deepEqual(rows, [
    { employee_id: 1, date: '2026-12-01', shift_id: 20, source: 'swap' },
    { employee_id: 2, date: '2026-12-01', shift_id: 10, source: 'swap' },
  ]);
});

test('explain sentence names people, shifts and weekday', () => {
  // 2026-12-01 is a Tuesday.
  const s = explainSwap({ requesterName: 'سارة', targetName: 'أحمد', date: '2026-12-01', requesterShiftName: 'صباحية', targetShiftName: 'مسائية' });
  assert.ok(s.includes('سارة') && s.includes('أحمد') && s.includes('الثلاثاء') && s.includes('مسائية') && s.includes('صباحية'));
});
