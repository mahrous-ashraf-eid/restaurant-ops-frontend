// «اليوم» لازم يكون يوم القاهرة (بالتوقيت الصيفي) مش UTC ولا +2 ثابتة. ساعة مجمّدة داخل الاختبار.
// TAQ_ROOT=مسار نسخة تانية للمقارنة (بيقارن src/ و public/ بتاعها).
const test = require('node:test'); const assert = require('node:assert/strict'); const fs = require('fs'), path = require('path');
const ROOT = process.env.TAQ_ROOT || path.join(__dirname, '..');
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
function freeze(iso) { const R = Date, T = R.parse(iso); global.Date = class extends R { constructor(...a) { if (a.length === 0) super(T); else super(...a); } static now() { return T; } }; return () => { global.Date = R; }; }
test('permissions.cairoToday في الصيفي (UTC+3): 00:30 يوم 11 يوليو = 2026-07-11', () => {
  const un = freeze('2026-07-10T21:30:00Z');
  try { delete require.cache[require.resolve(path.join(ROOT, 'src/permissions.js'))]; const P = require(path.join(ROOT, 'src/permissions.js')); assert.equal(P.cairoToday(), '2026-07-11'); } finally { un(); }
});
test('permissions.cairoToday في الشتا (UTC+2): 00:30 يوم 3 ديسمبر = 2026-12-03', () => {
  const un = freeze('2026-12-02T22:30:00Z');
  try { const P = require(path.join(ROOT, 'src/permissions.js')); assert.equal(P.cairoToday(), '2026-12-03'); } finally { un(); }
});
test('مفيش new Date().toISOString().slice(0,10) أو (0,7) لـ«النهارده» في src/public/electron', () => {
  const files = [...walk(path.join(ROOT, 'src')), ...walk(path.join(ROOT, 'public', 'js')), ...walk(path.join(ROOT, 'electron'))].filter(f => /\.js$/.test(f));
  const bad = files.filter(f => /new Date\(\)\.toISOString\(\)\.slice\(0, ?(10|7)\)/.test(fs.readFileSync(f, 'utf8'))).map(f => path.relative(ROOT, f));
  assert.deepEqual(bad, []);
});
