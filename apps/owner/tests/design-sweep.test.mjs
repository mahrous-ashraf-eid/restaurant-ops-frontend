// v2.22: design sweep checks on the shipped sources (no raw technical text, no scrollbar strip on phones).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const r = p => fs.readFileSync(new URL('../public/' + p, import.meta.url), 'utf8');
test('أهداف الإدارة: خطأ 502 بيظهر جملة عربي مفهومة مش نص تقني', () => {
  const s = r('app.js');
  assert.ok(s.includes('r.status === 502'), '502 handled');
  assert.ok(s.includes('تطبيق التكاليف مش متاح دلوقتي'));
});
test('الموبايل: شريط التنقل العلوي من غير شريط تمرير ظاهر، وسطر الإيراد بيلف', () => {
  const c = r('styles.css');
  assert.ok(c.includes('scrollbar-width: none;') && c.includes('nav::-webkit-scrollbar { display: none;'));
  assert.ok(c.includes('.hero .h-sub { white-space: normal;'));
});
