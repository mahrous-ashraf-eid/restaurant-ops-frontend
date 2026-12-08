'use strict';
// ساعة ثابتة للاختبار بس: FAKE_NOW=2026-12-02T22:01:00Z. مفيش أي أثر ليها في كود التطبيق.
const NOW = process.env.FAKE_NOW ? Date.parse(process.env.FAKE_NOW) : Date.now();
const Real = Date;
class FakeDate extends Real {
  constructor(...a) { if (a.length === 0) super(NOW); else super(...a); }
  static now() { return NOW; }
}
FakeDate.parse = Real.parse;
FakeDate.UTC = Real.UTC;
global.Date = FakeDate;
