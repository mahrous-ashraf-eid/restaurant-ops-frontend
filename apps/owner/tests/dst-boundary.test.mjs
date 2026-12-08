// حدود اليوم في التقويم المصري: أيام تغيير التوقيت مش 24 ساعة.
// الاختبار بيشتغل في عملية فرعية بـTZ=Africa/Cairo عشان النتيجة متبقاش معتمدة على توقيت الجهاز.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import fs from 'node:fs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const run = (code) => execFileSync(process.execPath, ['-e', code], { cwd: root, env: { ...process.env, TZ: 'Africa/Cairo' }, encoding: 'utf8' }).trim();

test('نهاية اليوم = بداية اليوم التالي في كل أيام 2026 (مفيش +86400000)', () => {
  const out = run(`
    const { msStart, msEnd, nextDayMs } = require('./lib/dates');
    let bad = [];
    for (let m = 1; m <= 12; m++) for (let d = 1; d <= 31; d++) {
      const ds = '2026-' + String(m).padStart(2,'0') + '-' + String(d).padStart(2,'0');
      if (msEnd(ds) !== nextDayMs(ds)) bad.push(ds);
      if (!(msStart(ds) < msEnd(ds))) bad.push(ds + ':start>=end');
    }
    console.log(JSON.stringify(bad));
  `);
  assert.deepEqual(JSON.parse(out), []);
});

test('يوم 29 أكتوبر 2026 = 25 ساعة، ويوم 24 أبريل 2026 = 23 ساعة — والحدود بتغطيهم كاملين', () => {
  const out = run(`
    const { msStart, msEnd } = require('./lib/dates');
    const hours = (ds) => (msEnd(ds) - msStart(ds)) / 3600000;
    console.log(JSON.stringify({ oct29: hours('2026-10-29'), apr24: hours('2026-04-24'), normal: hours('2026-12-02') }));
  `);
  const h = JSON.parse(out);
  assert.equal(h.oct29, 25, 'يوم سقوط التوقيت الصيفي 25 ساعة');
  assert.equal(h.apr24, 23, 'يوم بدء التوقيت الصيفي 23 ساعة');
  assert.equal(h.normal, 24);
});

test('server.js مابيحسبش حدود يوم بـ86400000 بنفسه', () => {
  const src = fs.readFileSync(resolve(root, 'server.js'), 'utf8');
  assert.equal(/msStart\([^)]*\)\s*\+\s*86400000/.test(src), false, 'مفيش حساب يدوي لنهاية اليوم');
  assert.match(src, /require\('\.\/lib\/dates'\)/, 'الحدود بتيجي من lib/dates.js');
});
