'use strict';
/* income tax: the official 91/2005 (amended by 7/2024) brackets, the 600k phase-out, and the zero-cap guard */
process.env.TAQUUM_DB = ':memory:';
const test = require('node:test');
const assert = require('node:assert');
const { db } = require('../src/db');
const { seedPayrollSettings, getSettings, taxFor, normalizeBrackets } = require('../src/payroll');

seedPayrollSettings();
const S = getSettings();
const brackets = JSON.parse(S.tax_brackets);
const phaseout = JSON.parse(S.tax_phaseout);
const exempt = parseFloat(S.tax_annual_exempt);
const r2 = (x) => Math.round(x * 100) / 100;

test('defaults are the official brackets and the 20,000 personal exemption', () => {
  assert.strictEqual(exempt, 20000);
  assert.deepStrictEqual(brackets, [[40000, 0], [55000, 0.10], [70000, 0.15], [200000, 0.20], [400000, 0.225], [1200000, 0.25], [0, 0.275]]);
});

test('hand-computed example: 240,000 annual gross -> 34,250 a year, 2,854.17 a month', () => {
  // 20,000 exempt -> 220,000 taxable: 15,000x10% + 15,000x15% + 130,000x20% + 20,000x22.5%
  const monthly = taxFor(240000, brackets, exempt, phaseout);
  assert.strictEqual(r2(monthly * 12), 34250);
  assert.strictEqual(r2(monthly), 2854.17);
});

test('taxable income is rounded down to the nearest 10 EGP', () => {
  assert.strictEqual(taxFor(240009, brackets, exempt, phaseout), taxFor(240000, brackets, exempt, phaseout));
  assert.ok(taxFor(240009, brackets, exempt, phaseout) < taxFor(240010, brackets, exempt, phaseout));
});

test('below the exemption the tax is zero', () => {
  assert.strictEqual(taxFor(20000, brackets, exempt, phaseout), 0);
  assert.strictEqual(taxFor(15000, brackets, exempt, phaseout), 0);
});

test('600k rule: 1,000,000 taxable -> 22.5% on the first 400k, then 25%', () => {
  // taxable 1,000,000 (>900k, <=1.2m): bands 0/10/15/20 dropped
  assert.strictEqual(r2(taxFor(1020000, brackets, exempt, phaseout) * 12), 240000);
});

test('600k rule: above 1.2m the first 1.2m is taxed at 25%, the rest at 27.5%', () => {
  assert.strictEqual(r2(taxFor(1320000, brackets, exempt, phaseout) * 12), 327500);
});

test('a zero-cap band can never swallow the bands after it (the old default bug)', () => {
  const oldDefault = [[0, 0], [30000, 0.15], [60000, 0.20], [200000, 0.25]];
  const bands = normalizeBrackets(oldDefault);
  assert.deepStrictEqual(bands, [[30000, 0.15], [60000, 0.20], [200000, 0.25]], 'the open band moves to the top');
  assert.ok(taxFor(72000, oldDefault, 30000, []) > 0, 'tax is no longer silently zero');
});

test('an existing database still on the old built-in defaults is migrated once', () => {
  db.prepare("UPDATE payroll_settings SET value=? WHERE key='tax_brackets'").run('[[0,0],[30000,0.15],[60000,0.20],[200000,0.25]]');
  db.prepare("UPDATE payroll_settings SET value=? WHERE key='tax_annual_exempt'").run('30000');
  seedPayrollSettings();
  const S2 = getSettings();
  assert.strictEqual(S2.tax_annual_exempt, '20000');
  assert.strictEqual(JSON.parse(S2.tax_brackets)[0][0], 40000);
});

test('a value the user changed is never overwritten by the migration', () => {
  db.prepare("UPDATE payroll_settings SET value=? WHERE key='tax_brackets'").run('[[50000,0],[0,0.10]]');
  seedPayrollSettings();
  assert.strictEqual(getSettings().tax_brackets, '[[50000,0],[0,0.10]]');
});

test('a 6,000 salary now carries 100 a month of income tax', () => {
  // annual 72,000 - 20,000 = 52,000 taxable: 40,000 at 0% + 12,000 at 10% = 1,200 a year
  assert.strictEqual(r2(taxFor(6000 * 12, brackets, exempt, phaseout)), 100);
});
