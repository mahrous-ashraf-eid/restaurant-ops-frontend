// v2.31: design sweep checks on the screen sources (no technical text for normal users).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const r = p => fs.readFileSync(new URL('../src/' + p, import.meta.url), 'utf8');
test('شاشة QR: العنوان التقني جوه «تفاصيل تقنية» بس', () => {
  const s = r('screens/TableQr.jsx');
  assert.ok(s.includes('qr-tech') && s.includes('تفاصيل تقنية'));
  assert.ok(/tech\s*&&[^\n]*qr-url|qr-url[^\n]*tech/.test(s) || s.includes('{tech'), 'url shows only when details open');
});
test('الإعدادات: مفيش علامة (EN) في أسماء الحقول', () => {
  assert.ok(!/<label>[^<]*\(EN\)/.test(r('screens/Settings.jsx').split('function ')[1] || ''), 'no (EN) in store labels');
  assert.ok(!r('screens/Settings.jsx').includes("{t('storeName')} (EN)"));
  assert.ok(!r('screens/Settings.jsx').includes("{t('receiptFooter')} (EN)"));
});
test('مزامنة الأحداث: الجدول الفاضي له حالة فاضية مش صف شرطة', () => {
  const s = r('screens/SyncEvents.jsx');
  assert.ok(s.includes('noSyncEvents') && s.includes('EmptyArt'));
});
test('الدليفري: اللوحة شبكة بعرض الشاشة والعمود الفاضي للمشاكل مخفي', () => {
  assert.ok(r('styles.css').includes('minmax(150px, 1fr)'));
  assert.ok(r('screens/Delivery.jsx').includes('groups.problems.length ?'));
});
test('الموبايل: زر ☰ في الهيدر بيفتح درج فيه كل الشاشات، من غير شريط سفلي ولا «المزيد»', () => {
  const a = r('App.jsx'), c = r('styles.css');
  assert.ok(a.includes('m-burger') && a.includes('drawer-open') && a.includes('drawer-backdrop') && a.includes('drawer-close'));
  assert.ok(!a.includes('nav-more-btn') && !a.includes('nav-extra'));
  assert.ok(c.includes('width: 44px; height: 44px; z-index: 40'), 'burger is 44px');
  assert.ok(c.includes('body:has(.drawer-open) .asst-fab { display: none; }'));
});
test('الموبايل: شرايط التمرير الجانبية مخفية، والدرج كله بيتمرر مع الأزرار السفلية', () => {
  const c = r('styles.css');
  assert.ok(c.includes('*:not(table)::-webkit-scrollbar { display: none;'));
  assert.ok(c.includes('flex: none !important; gap: 2px !important; padding: 0 !important; }'));
});
test('عيوب فعلية: placeholder الملاحظة قصير وأيقونة التحذير اسمها موجود', () => {
  const ic = JSON.parse(r('icons.json'));
  assert.ok(ic.warn, 'warn icon exists');
  assert.ok(r('screens/Home.jsx').includes('name="warn"') && !r('screens/Home.jsx').includes('name="alert"'));
  assert.ok(!r('i18n.jsx').includes("أستاذ محمد"));
});
