#!/usr/bin/env node
/**
 * تصحيح بيانات 2026-12-04 (مرة واحدة، آمن للتشغيل أكتر من مرة).
 *
 * الحكاية: تقفيلة `zc-b1-2026-12-04-1` جت من مرحلة البيانات التجريبية بورديات غلط
 * (وردية متوقعها 500 ومعدودها 44,220) فطلعت فرق خزنة +37,920، واتقيّدت في الدفتر
 * كزيادة في الدرج — والفرق ده كان بيرفع الربح فوق الإيراد.
 *
 * اللي بيعمله السكربت:
 *   1) قيد عكسي موسوم (correction) بيلغي أثر الـ37,920 على 5701 — الدفتر append-only، مفيش حذف.
 *   2) وسم القيد الأصلي والقيد العكسي في demo_marks، فالاتنين بيتشالوا في وضع «مخفي» وبيتقفلوا على بعض في الوضع الكامل.
 *   3) وسم تقفيلة 2026-12-04 نفسها demo=1.
 *
 *   node scripts/fix-2026-12-04-variance.cjs [--dry-run]
 */
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.resolve(__dirname, '..');
const DRY = process.argv.includes('--dry-run');
const ACC = process.env.ACC_DB || path.join(ROOT, 'data', 'accounts.db');
const CASH = process.env.DB_PATH || path.join(ROOT, 'data', 'cashier.db');
const EVENT = 'corr-b1-2026-12-06-variance-37920';
const AMOUNT = 37920;
const ORIGINAL_JOURNAL = 29; // JV-20261204-0001 — لازم يتأكد قبل الاستخدام

const acc = new DatabaseSync(ACC);
const cash = new DatabaseSync(CASH);
const out = { dry_run: DRY, steps: [] };

// 0) القيد الأصلي: لازم يكون هو هو، وإلا منعملش حاجة
const orig = acc.prepare("SELECT id, no, day, memo FROM journals WHERE no='JV-20261204-0001'").get();
if (!orig) { out.steps.push({ step: 'original', skipped: 'القيد الأصلي مش موجود' }); }
else {
  const lines = acc.prepare('SELECT account, debit, credit FROM lines WHERE journal_id=?').all(orig.id);
  const isVariance = lines.some((l) => l.account === '5701' && Number(l.credit) === AMOUNT) && lines.some((l) => l.account === '1101' && Number(l.debit) === AMOUNT);
  out.steps.push({ step: 'original', id: orig.id, no: orig.no, isVariance });
  if (isVariance) {
    // 1) القيد العكسي
    const dup = acc.prepare('SELECT id FROM journals WHERE event_id=?').get(EVENT);
    if (dup) out.steps.push({ step: 'reversal', skipped: 'موجود بالفعل', id: dup.id });
    else if (DRY) out.steps.push({ step: 'reversal', would_post: true });
    else {
      const n = acc.prepare("SELECT COUNT(*) n FROM journals WHERE no LIKE 'JV-20261206-%'").get().n;
      const no = 'JV-20261206-' + String(n + 1).padStart(4, '0');
      const j = acc.prepare('INSERT INTO journals(no,day,memo,source,event_id,created,who) VALUES(?,?,?,?,?,?,?)')
        .run(no, '2026-12-06', 'تصحيح — إلغاء فرق خزنة ناتج عن بيانات مرحلة', 'correction', EVENT, new Date().toISOString(), 'system');
      const id = Number(j.lastInsertRowid);
      const li = acc.prepare('INSERT INTO lines(journal_id,account,debit,credit,memo,branch) VALUES(?,?,?,?,?,?)');
      li.run(id, '5701', AMOUNT, 0, 'إلغاء فرق خزنة 2026-12-04', 'b1');
      li.run(id, '1101', 0, AMOUNT, 'إلغاء فرق خزنة 2026-12-04', 'b1');
      out.steps.push({ step: 'reversal', posted: id, no });
    }
    // 2) وسم الديمو للاتنين
    if (!DRY) {
      acc.exec("CREATE TABLE IF NOT EXISTS demo_marks(tbl TEXT NOT NULL,row_id INT NOT NULL,note TEXT,created TEXT DEFAULT (datetime('now','localtime')),PRIMARY KEY(tbl,row_id))");
      const ins = acc.prepare('INSERT OR IGNORE INTO demo_marks(tbl,row_id,note) VALUES(?,?,?)');
      ins.run('journals', orig.id, 'بيانات مرحلة 2026-12-04 — فرق خزنة ' + AMOUNT);
      const rev = acc.prepare('SELECT id FROM journals WHERE event_id=?').get(EVENT);
      if (rev) ins.run('journals', rev.id, 'قيد عكسي لنفس البيانات');
      out.steps.push({ step: 'demo_marks', marked: [orig.id, rev && rev.id].filter(Boolean) });
    }
  }
}

// 3) تقفيلة 2026-12-04 نفسها
try {
  const cols = cash.prepare("SELECT sql FROM sqlite_master WHERE name='day_closes'").get();
  if (cols && !/demo INTEGER/.test(cols.sql)) { if (!DRY) cash.exec('ALTER TABLE day_closes ADD COLUMN demo INTEGER NOT NULL DEFAULT 0'); }
  const row = cash.prepare("SELECT id FROM day_closes WHERE date='2026-12-04'").all();
  if (!DRY) cash.prepare("UPDATE day_closes SET demo=1 WHERE date='2026-12-04'").run();
  out.steps.push({ step: 'day_closes', marked: row.map((r) => r.id) });
} catch (e) { out.steps.push({ step: 'day_closes', error: String(e.message).slice(0, 120) }); }

out.variance_balance_5701 = acc.prepare("SELECT COALESCE(SUM(debit),0)-COALESCE(SUM(credit),0) b FROM lines WHERE account='5701'").get().b;
console.log(JSON.stringify(out, null, 1));
