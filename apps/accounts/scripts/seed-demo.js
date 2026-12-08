'use strict';
// بيانات تجريبية للعرض. بترفض تشتغل في الإنتاج (NODE_ENV=production).
const path = require('path');
const acc = require('../server.js');

if (process.env.NODE_ENV === 'production' && process.env.ACC_ALLOW_DEMO !== '1') {
  console.error('[security] مفيش بيانات ديمو في قاعدة حقيقية. حط ACC_ALLOW_DEMO=1 لو ده عرض مؤقت.');
  process.exit(1);
}

const db = acc.openDb(process.env.ACC_DB || path.join(__dirname, '..', 'data', 'accounts.db'));
if (db.prepare("SELECT 1 FROM journals WHERE event_id='seed-marker'").get()) {
  console.log('demo data already in this database, skipped (running the seed twice used to double the cost entry).');
  process.exit(0);
}
const day = (n) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};
const BRANCHES = [['b1', 'فرع ١'], ['b2', 'فرع ٢'], ['b3', 'فرع ٤'], ['b4', 'فرع ٣']];

acc.postEntry(db, { day: day(40), eventId: 'seed-marker', memo: 'رأس المال الافتتاحي', source: 'system', lines: [
  { account: '1110', debit: 250000 }, { account: '3101', credit: 250000 },
] });
acc.postEntry(db, { day: day(38), memo: 'شراء معدات مطبخ', source: 'system', lines: [
  { account: '1401', debit: 85000 }, { account: '1110', credit: 85000 },
] });

let seq = 0;
for (const [slug] of BRANCHES) {
  for (let d = 9; d >= 0; d--) {
    const orders = 18 + ((d * 7 + slug.length * 3) % 22);
    const total = acc.r2(orders * (210 + (d % 5) * 18));
    acc.postSale(db, {
      event_id: 'seed-' + slug + '-' + day(d) + '-1', branch: slug,
      ts: day(d) + 'T18:30:00.000Z', total, discount: d === 3 ? 60 : 0,
      order_type: d % 3 === 0 ? 'delivery' : d % 3 === 1 ? 'dine_in' : 'takeaway',
      status: 'paid',
      payments: [
        { method: 'cash', amount: acc.r2(total * 0.55) },
        { method: 'card', amount: acc.r2(total * 0.35) },
        { method: 'wallet', amount: acc.r2(total * 0.10) },
      ],
    });
    seq++;
  }
  acc.postDayClose(db, { event_id: 'seed-dc-' + slug + '-' + day(2), branch: slug, date: day(2), cash_variance: slug === 'b2' ? -20 : 0 });
  acc.postPurchase(db, {
    event_id: 'seed-pu-' + slug + '-' + day(6), branch: slug, date: day(6),
    vendor: slug === 'b1' ? 'مزرعة الدلتا للأسماك' : 'سوق العبور للجمبري',
    doc_no: 'INV-' + (1000 + seq), total: 4200, paid_from: 'vendor', inventory_account: '1201',
  });
  acc.postPayroll(db, {
    event_id: 'seed-hr-' + slug + '-' + day(12).slice(0, 7), branch: slug, month: day(12).slice(0, 7),
    gross: 21000, employee_si: 2310, employer_si: 3937, payroll_tax: 700,
  });
}
acc.postSale(db, { event_id: 'seed-waste-1', branch: 'b1', ts: day(4) + 'T21:00:00.000Z', total: 320, status: 'waste' });
acc.postExpense(db, { date: day(5), amount: 18000, bucket: 'rent', paid_from: 'bank', beneficiary: 'إيجار الفرع', doc_no: 'RENT-11', vat: false });
acc.postExpense(db, { date: day(3), amount: 7400, bucket: 'utilities', paid_from: 'bank', beneficiary: 'كهرباء', doc_no: 'ELEC-77', vat: true });
acc.postExpense(db, { date: day(2), amount: 3100, bucket: 'commissions', paid_from: 'bank', beneficiary: 'منصة توصيل', doc_no: 'CM-9', vat: true });
acc.postExpense(db, { date: day(1), amount: 2200, bucket: 'repairs', paid_from: 'cash', beneficiary: 'صيانة طابعة', doc_no: 'RP-4', vat: false });

// تكلفة الأغذية المستهلكة: تحويل من المخزون لتكلفة المبيعات بنسبة 32% من الإيراد
const rev = acc.incomeStatement(db, { from: day(30), to: day(0) }).net_revenue;
acc.postEntry(db, { day: day(1), eventId: 'seed-cogs', memo: 'تكلفة أغذية مستهلكة (من المخزون)', source: 'system', lines: [
  { account: '5101', debit: acc.r2(rev * 0.32) }, { account: '1201', credit: acc.r2(rev * 0.32) },
] });

const tb = acc.trialBalance(db);
console.log('demo seeded. journals balanced:', tb.balanced, 'accounts with balance:', tb.rows.length);
console.log('income:', JSON.stringify(acc.incomeStatement(db, { from: day(30), to: day(0) })));
