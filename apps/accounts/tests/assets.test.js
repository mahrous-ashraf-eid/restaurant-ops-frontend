'use strict';
// Fixed assets and monthly depreciation. Run: node --test tests/assets.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const acc = require('../server.js');
const bal = (db, code) => { const r = acc.trialBalance(db).rows.find((x) => x.code === code) || { debit: 0, credit: 0 }; return acc.r2(r.debit - r.credit); };

const mk = (db, extra = {}) => acc.postAsset(db, { code: 'EQ-1', name_ar: 'فرن بيتزا', account: '1401', branch: 'b1', cost: 12000, salvage: 0, life_months: 12, start_day: '2026-01-15', ...extra });

test('straight-line monthly depreciation, idempotent per month, book value follows', () => {
  const db = acc.openDb(':memory:');
  const a = mk(db);
  assert.equal(a.monthly, 1000);
  const jan = acc.runDepreciation(db, { ym: '2026-01', who: 'owner' });
  assert.equal(jan.assets, 1); assert.equal(jan.total, 1000);
  assert.equal(bal(db, '5601'), 1000, 'depreciation expense debited');
  assert.equal(bal(db, '1409'), -1000, 'accumulated depreciation credited (contra asset)');
  const again = acc.runDepreciation(db, { ym: '2026-01', who: 'owner' });
  assert.equal(again.total, 0);
  assert.equal(bal(db, '5601'), 1000);
  assert.equal(acc.runDepreciation(db, { ym: '2025-12' }).total, 0);
  const list = acc.assetsList(db);
  assert.equal(list[0].accum, 1000); assert.equal(list[0].book, 11000);
  for (const m of ['02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12']) acc.runDepreciation(db, { ym: '2026-' + m });
  const after = acc.assetsList(db)[0];
  assert.equal(after.accum, 12000); assert.equal(after.book, 0);
  assert.equal(acc.runDepreciation(db, { ym: '2027-01' }).total, 0, 'fully depreciated asset stops');
  assert.equal(acc.trialBalance(db).balanced, true);
});

test('salvage value stops depreciation early and the register keeps it', () => {
  const db = acc.openDb(':memory:');
  mk(db, { code: 'EQ-2', cost: 12000, salvage: 2400, life_months: 12 });
  const months = [];
  for (let i = 1; i <= 12; i++) months.push('2026-' + String(i).padStart(2, '0'));
  months.push('2027-01', '2027-02');
  for (const ym of months) acc.runDepreciation(db, { ym });
  assert.throws(() => acc.runDepreciation(db, { ym: '2026-13' }), /YYYY-MM/, 'a bad month is refused');
  const a = acc.assetsList(db)[0];
  assert.equal(a.accum, 9600, 'depreciates cost minus salvage only');
  assert.equal(a.book, 2400);
});

test('bad asset input is refused', () => {
  const db = acc.openDb(':memory:');
  assert.throws(() => mk(db, { code: '' }), /كود الأصل/);
  assert.throws(() => mk(db, { name_ar: ' ' }), /اسم الأصل/);
  assert.throws(() => mk(db, { account: '1201' }), /حساب الأصل/);
  assert.throws(() => mk(db, { cost: 0 }), /تكلفة/);
  assert.throws(() => mk(db, { salvage: 12000 }), /التخريدية/);
  assert.throws(() => mk(db, { life_months: 0 }), /العمر/);
  assert.throws(() => mk(db, { start_day: '15/01/2026' }), /تاريخ التشغيل/);
  mk(db);
  assert.throws(() => mk(db, {}), /متسجل قبل كده/, 'duplicate code refused');
});

test('disposal: gain, loss, and the asset leaves the register', () => {
  const db = acc.openDb(':memory:');
  const a = mk(db, { code: 'EQ-3', cost: 12000, life_months: 12, start_day: '2026-01-01' });
  acc.runDepreciation(db, { ym: '2026-01' });
  const sold = acc.disposeAsset(db, { id: a.id, day: '2026-02-01', proceeds: 12000, who: 'owner' });
  assert.equal(sold.book, 11000); assert.equal(sold.gain, 1000); assert.equal(sold.loss, 0);
  assert.equal(bal(db, '4601'), -1000, 'gain on disposal credited');
  assert.equal(bal(db, '1401'), 0, 'asset account cleared');
  assert.equal(bal(db, '1409'), 0, 'accumulated depreciation cleared');
  assert.equal(acc.assetsList(db)[0].active, 0);
  assert.throws(() => acc.disposeAsset(db, { id: a.id, day: '2026-03-01', proceeds: 10 }), /خرج من السجل/);
  const b = mk(db, { code: 'EQ-4', cost: 6000, life_months: 12, start_day: '2026-01-01' });
  acc.runDepreciation(db, { ym: '2026-01' });
  const lost = acc.disposeAsset(db, { id: b.id, day: '2026-02-01', proceeds: 4000 });
  assert.equal(lost.loss, 1500); assert.equal(lost.gain, 0);
  assert.equal(bal(db, '5702'), 1500, 'loss on disposal debited');
  assert.equal(acc.trialBalance(db).balanced, true);
});

test('a closed month refuses depreciation', () => {
  const db = acc.openDb(':memory:');
  mk(db, { code: 'EQ-5' });
  db.prepare("INSERT INTO periods(ym,status) VALUES('2026-01','closed')").run();
  assert.throws(() => acc.runDepreciation(db, { ym: '2026-01' }), /مقفول/);
});
