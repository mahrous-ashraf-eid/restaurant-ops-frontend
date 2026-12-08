'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { splitNightMinutes, calcOtPay } = require('../src/util');

// Night window: 22:00-07:00. Absolute minutes; 1440 per day.
test('splitNightMinutes known windows', () => {
  const at = (d, hm) => d * 1440 + (parseInt(hm.slice(0, 2), 10) * 60 + parseInt(hm.slice(3), 10));
  assert.equal(splitNightMinutes(at(0, '21:00'), at(0, '23:00')), 60);   // only 22:00-23:00 is night
  assert.equal(splitNightMinutes(at(0, '18:00'), at(0, '18:30')), 0);    // plain evening OT
  assert.equal(splitNightMinutes(at(0, '06:30'), at(0, '07:30')), 30);   // 06:30-07:00 is night
  assert.equal(splitNightMinutes(at(0, '23:00'), at(1, '01:00')), 120);  // all night
  assert.equal(splitNightMinutes(at(0, '02:00'), at(0, '04:00')), 120);  // after-midnight shift end
  assert.equal(splitNightMinutes(at(0, '10:00'), at(0, '22:00')), 0);    // boundary: 22:00 excluded start
  assert.equal(splitNightMinutes(at(0, '20:00'), at(1, '08:00')), 540);  // 22:00-24:00 (120) + 00:00-07:00 (420)
});

test('splitNightMinutes never negative / empty', () => {
  assert.equal(splitNightMinutes(100, 100), 0);
  assert.equal(splitNightMinutes(200, 100), 0);
});

test('calcOtPay applies each period multiplier', () => {
  const p = calcOtPay({ dayMin: 60, nightMin: 30, restMin: 120, holidayMin: 60, minuteRate: 1, dayMult: 1.35, nightMult: 1.7, restMult: 2, holidayMult: 2 });
  assert.equal(p.day, 81);       // 60 * 1.35
  assert.equal(p.night, 51);     // 30 * 1.7
  assert.equal(p.rest, 240);     // 120 * 2
  assert.equal(p.holiday, 120);  // 60 * 2
  assert.equal(p.total, 492);
});

test('calcOtPay zero minutes zero pay', () => {
  assert.equal(calcOtPay({ minuteRate: 2 }).total, 0);
});
