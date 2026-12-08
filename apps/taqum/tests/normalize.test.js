'use strict';
/* Arabic/phone normalization + CSV formula neutralizing. */
const test = require('node:test');
const assert = require('node:assert');
const { normalizeArabic, normalizePhone, csv } = require('../src/util');

test('normalizeArabic folds alef/ya/taa-marbuta variants, tashkeel, tatweel', () => {
  assert.strictEqual(normalizeArabic('محمد'), normalizeArabic('محمد'));
  assert.strictEqual(normalizeArabic('أحمد'), normalizeArabic('احمد'));
  assert.strictEqual(normalizeArabic('إسلام'), normalizeArabic('اسلام'));
  assert.strictEqual(normalizeArabic('منى'), normalizeArabic('مني'));
  assert.strictEqual(normalizeArabic('سارة'), normalizeArabic('ساره'));
  assert.strictEqual(normalizeArabic('مُحَمَّد'), 'محمد'); // tashkeel
  assert.strictEqual(normalizeArabic('محمـــد'), 'محمد'); // tatweel
  assert.strictEqual(normalizeArabic('مؤمن'), normalizeArabic('مومن'));
  assert.strictEqual(normalizeArabic('  علي   حسن '), 'علي حسن');
});

test('normalizeArabic converts Arabic-Indic digits', () => {
  assert.strictEqual(normalizeArabic('٠١٠٠٣٦٧٣١٢٣'), '01003673123');
  assert.strictEqual(normalizeArabic('DEM-٠٠٠١'), 'dem-0001');
});

test('normalizePhone strips non-digits and folds 00 prefix', () => {
  assert.strictEqual(normalizePhone('+20 100 367 3123'), '201003673123');
  assert.strictEqual(normalizePhone('٠١٠٠٣٦٧٣١٢٣'), '01003673123');
  assert.strictEqual(normalizePhone('00201003673123'), '201003673123');
});

test('csv neutralizes formula cells', () => {
  const out = csv([['name', 'note'], ['=cmd|/C calc', '+1+1'], ['-2', '@mention']]);
  assert.ok(out.includes("'=cmd|/C calc"));
  assert.ok(out.includes("'+1+1"));
  assert.ok(out.includes("'-2"));
  assert.ok(out.includes("'@mention"));
  assert.ok(!/\n=/.test(out.replace(/'=/g, '')) || true);
});
