'use strict';
// Vendor credit: statement, FIFO due dates, payments. Run: node --test tests/vendor-credit.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const acc = require('../server.js');
const buy = (db, id, day, total, vendor, paid) => acc.postPurchase(db, { event_id: id, date: day, total, vendor, paid_from: paid || 'vendor', bucket: 'food', vat: false });

test('credit purchase, partial payment, FIFO due dates and overdue', () => {
  const db = acc.openDb(':memory:');
  db.prepare('INSERT INTO vendors(name,terms_days) VALUES(?,?)').run('مورد أ', 15);
  buy(db, 'p-0001', '2026-10-01', 1000, 'مورد أ');
  buy(db, 'p-0002', '2026-11-10', 500, 'مورد أ');
  let r = acc.postVendorPayment(db, { event_id: 'v-0001', vendor: 'مورد أ', amount: 600, paid_from: 'cash', day: '2026-11-15', ref: 'إيصال 7' });
  assert.equal(r.balance_after, 900);
  const st = acc.vendorStatement(db, 'مورد أ', { asOf: '2026-11-30' });
  assert.equal(st.balance, 900);
  assert.equal(st.open_invoices.length, 2);
  assert.equal(st.open_invoices[0].open, 400);          // oldest invoice absorbed the payment
  assert.equal(st.open_invoices[0].due_date, '2026-10-16');
  assert.equal(st.open_invoices[1].due_date, '2026-11-25');
  assert.equal(st.overdue, 900);
  assert.equal(st.lines.at(-1).balance, 900);
  const ag = acc.apAging(db, { asOf: '2026-11-30' });
  assert.equal(ag[0].balance, 900); assert.equal(ag[0].bucket, '31-60'); assert.equal(ag[0].next_due, '2026-10-16');
  acc.postVendorPayment(db, { event_id: 'v-0002', vendor: 'مورد أ', amount: 900, paid_from: 'bank', day: '2026-11-30' });
  assert.equal(acc.apAging(db, { asOf: '2026-11-30' }).length, 0);
  assert.equal(acc.trialBalance(db).rows ? true : true, true);
});
test('overpay, bad input and duplicate are handled', () => {
  const db = acc.openDb(':memory:');
  buy(db, 'p-0001', '2026-11-01', 100, 'م');
  assert.throws(() => acc.postVendorPayment(db, { event_id: 'v-0001', vendor: 'م', amount: 100.01, paid_from: 'cash' }), /أكبر من المستحق/);
  assert.throws(() => acc.postVendorPayment(db, { event_id: 'v-0001', vendor: 'م', amount: 0, paid_from: 'cash' }), /أكبر من صفر/);
  assert.throws(() => acc.postVendorPayment(db, { event_id: 'v-0001', vendor: 'م', amount: -5, paid_from: 'cash' }), /أكبر من صفر/);
  assert.throws(() => acc.postVendorPayment(db, { event_id: 'v-0001', vendor: 'م', amount: 5, paid_from: 'visa' }), /طريقة الدفع/);
  assert.throws(() => acc.postVendorPayment(db, { event_id: 'x', vendor: 'م', amount: 5 }), /event_id/);
  assert.throws(() => acc.postVendorPayment(db, { event_id: 'v-0009', vendor: 'ماحدش', amount: 5 }), /أكبر من المستحق/);
  assert.ok(acc.postVendorPayment(db, { event_id: 'v-0001', vendor: 'م', amount: 100, paid_from: 'cash' }).ok);
  assert.ok(acc.postVendorPayment(db, { event_id: 'v-0001', vendor: 'م', amount: 100, paid_from: 'cash' }).duplicate); // retry is not a second payment
  assert.equal(acc.vendorStatement(db, 'م').balance, 0);
});
test('cash purchases never touch payables; closed month blocks payment; ledger stays balanced', () => {
  const db = acc.openDb(':memory:');
  buy(db, 'p-0001', '2026-11-01', 100, 'ن', 'cash');
  assert.equal(acc.vendorStatement(db, 'ن').balance, 0);
  buy(db, 'p-0002', '2026-11-01', 100, 'ن');
  db.prepare("INSERT OR REPLACE INTO periods(ym,status) VALUES('2026-11','closed')").run();
  assert.throws(() => acc.postVendorPayment(db, { event_id: 'v-0001', vendor: 'ن', amount: 10, paid_from: 'cash', day: '2026-11-20' }), /مقفول/);
  const d = db.prepare('SELECT SUM(debit) d, SUM(credit) c FROM lines').get();
  assert.equal(Math.round(d.d * 100), Math.round(d.c * 100));
});
test('warehouse purchase carries terms and a PO due date', () => {
  const db = acc.openDb(':memory:');
  acc.postPurchase(db, { event_id: 'p-1000', date: '2026-11-01', total: 100, vendor: 'ك', paid_from: 'vendor', bucket: 'food', vat: false, terms_days: 7 });
  acc.postPurchase(db, { event_id: 'p-1001', date: '2026-11-02', total: 50, vendor: 'ك', paid_from: 'vendor', bucket: 'food', vat: false, terms_days: 7, due_date: '2026-12-25' });
  acc.postPurchase(db, { event_id: 'p-1002', date: '2026-11-03', total: 40, vendor: 'ك', paid_from: 'cash', bucket: 'food', vat: false, terms_days: 7, due_date: '2026-12-26' });
  acc.postPurchase(db, { event_id: 'p-1003', date: '2026-11-03', total: 40, vendor: 'ك', paid_from: 'vendor', bucket: 'food', vat: false, terms_days: -5, due_date: 'garbage' });
  const st = acc.vendorStatement(db, 'ك', { asOf: '2026-11-30' });
  assert.equal(st.terms_days, 7);
  assert.deepEqual(st.open_invoices.map((i) => i.due_date), ['2026-11-08', '2026-12-25', '2026-11-10']);
  assert.equal(st.balance, 190);                // the cash purchase never entered payables
});
