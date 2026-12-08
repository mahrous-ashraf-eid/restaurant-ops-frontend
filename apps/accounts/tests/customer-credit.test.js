'use strict';
// Customer credit and cheques. Run: node --test tests/customer-credit.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const acc = require('../server.js');
const sale = (db, id, day, total, cust, branch) => acc.postSale(db, { event_id: id, ts: day + 'T12:00:00Z', branch: branch || 'b1', order_type: 'dine_in', total, payments: [{ method: 'on_account', amount: total, customer: cust }] });
const inv = (a, b) => (a.trialBalance(b).rows.find((r) => r.code === '1305') || { debit: 0, credit: 0 });

test('sale on account, partial receipt, FIFO due dates, overdue, aging', () => {
  const db = acc.openDb(':memory:');
  db.prepare('INSERT INTO customers(name,terms_days,credit_limit) VALUES(?,?,?)').run('شركة النور', 15, 5000);
  const r1 = sale(db, 'c-sale-0001', '2026-10-01', 1000, 'شركة النور'); assert.ok(r1.ok !== false);
  sale(db, 'c-sale-0002', '2026-11-10', 500, 'شركة النور');
  acc.postCustomerReceipt(db, { event_id: 'c-rec-0001', customer: 'شركة النور', amount: 600, paid_to: 'cash', day: '2026-11-15', branch: 'b1', ref: 'إيصال 1' });
  const st = acc.customerStatement(db, 'شركة النور', { asOf: '2026-11-30' });
  assert.equal(st.balance, 900); assert.equal(st.open_invoices.length, 2);
  assert.equal(st.open_invoices[0].open, 400); assert.equal(st.open_invoices[0].due_date, '2026-10-16'); assert.equal(st.open_invoices[1].due_date, '2026-11-25');
  assert.equal(st.overdue, 900); assert.equal(st.available, 4100);
  const ag = acc.arAging(db, { asOf: '2026-11-30' }); assert.equal(ag[0].balance, 900); assert.equal(ag[0].bucket, '31-60');
  assert.equal(acc.trialBalance(db).balanced, true);
  // sale net of VAT is revenue, the receivable carries the gross
  assert.equal(inv(acc, db).debit, 900);
  acc.postCustomerReceipt(db, { event_id: 'c-rec-0002', customer: 'شركة النور', amount: 900, paid_to: 'bank', day: '2026-11-30', branch: 'b1' });
  assert.equal(acc.arAging(db, { asOf: '2026-11-30' }).length, 0);
});
test('over-payment, bad input, duplicate, missing customer', () => {
  const db = acc.openDb(':memory:');
  sale(db, 'c-sale-0001', '2026-11-01', 100, 'ع');
  const rc = (o) => acc.postCustomerReceipt(db, { event_id: 'c-rec-0001', customer: 'ع', amount: 10, paid_to: 'cash', branch: 'b1', ...o });
  assert.throws(() => rc({ amount: 100.01 }), /أكبر من المستحق/);
  assert.throws(() => rc({ amount: 0 }), /أكبر من صفر/);
  assert.throws(() => rc({ amount: -3 }), /أكبر من صفر/);
  assert.throws(() => rc({ paid_to: 'visa' }), /طريقة التحصيل/);
  assert.throws(() => rc({ event_id: 'x' }), /event_id/);
  assert.throws(() => rc({ branch: '' }), /الفرع/);
  assert.ok(rc({ amount: 100 }).ok); assert.ok(rc({ amount: 100 }).duplicate);
  assert.throws(() => acc.postSale(db, { event_id: 'c-sale-0009', ts: '2026-11-01T10:00:00Z', branch: 'b1', total: 50, payments: [{ method: 'on_account', amount: 50 }] }), /اسم العميل/);
});
test('credit limit: manual invoice refused, cashier sale accepted but flagged', () => {
  const db = acc.openDb(':memory:');
  db.prepare('INSERT INTO customers(name,terms_days,credit_limit) VALUES(?,?,?)').run('ش', 30, 1000);
  acc.postCustomerInvoice(db, { event_id: 'c-inv-0001', customer: 'ش', amount: 800, day: '2026-11-01', branch: 'b1' });
  assert.throws(() => acc.postCustomerInvoice(db, { event_id: 'c-inv-0002', customer: 'ش', amount: 300, day: '2026-11-02', branch: 'b1' }), /حد الائتمان/);
  assert.ok(acc.postCustomerInvoice(db, { event_id: 'c-inv-0002', customer: 'ش', amount: 300, day: '2026-11-02', branch: 'b1' }, { enforceLimit: false }).ok);
  const r = sale(db, 'c-sale-0003', '2026-11-03', 10, 'ش'); assert.equal(r.over_limit.limit, 1000);
  db.prepare('UPDATE customers SET active=0 WHERE name=?').run('ش');
  assert.throws(() => sale(db, 'c-sale-0004', '2026-11-03', 10, 'ش'), /موقوف/);
});
test('refund of an on-account sale reduces the receivable', () => {
  const db = acc.openDb(':memory:');
  sale(db, 'c-sale-0001', '2026-11-01', 200, 'ر');
  acc.postSale(db, { event_id: 'c-ref-0001', ts: '2026-11-02T10:00:00Z', branch: 'b1', status: 'refunded', order_type: 'dine_in', total: 200, payments: [{ method: 'on_account', amount: 200, customer: 'ر' }] });
  assert.equal(acc.customerStatement(db, 'ر').balance, 0);
});
test('received cheque: pending, post-dated, clear, bounce', () => {
  const db = acc.openDb(':memory:');
  sale(db, 'c-sale-0001', '2026-11-01', 1000, 'ش');
  const c = acc.registerCheque(db, { kind: 'received', event_id: 'q-0000001', customer: 'ش', no: '555', bank: 'CIB', amount: 400, day: '2026-11-05', due_day: '2026-12-05', branch: 'b1' });
  assert.equal(c.status, 'pending'); assert.equal(acc.customerStatement(db, 'ش').balance, 600);
  assert.ok(acc.registerCheque(db, { kind: 'received', event_id: 'q-0000001', customer: 'ش', no: '555', bank: 'CIB', amount: 400, day: '2026-11-05', due_day: '2026-12-05', branch: 'b1' }).duplicate);
  assert.throws(() => acc.registerCheque(db, { kind: 'received', event_id: 'q-0000002', customer: 'ش', no: '555', bank: 'CIB', amount: 100, day: '2026-11-05', due_day: '2026-12-05', branch: 'b1' }), /متسجل/);
  assert.throws(() => acc.registerCheque(db, { kind: 'received', event_id: 'q-0000003', customer: 'ش', no: '9', amount: 9999, day: '2026-11-05', due_day: '2026-12-05', branch: 'b1' }), /أكبر من المستحق/);
  assert.throws(() => acc.registerCheque(db, { kind: 'received', event_id: 'q-0000004', customer: 'ش', no: '8', amount: 5, day: '2026-11-05', due_day: '2026-11-01', branch: 'b1' }), /قبل/);
  assert.throws(() => acc.settleCheque(db, c.id, { action: 'clear', day: '2026-11-20' }), /لسه ما جاش/);
  acc.settleCheque(db, c.id, { action: 'clear', day: '2026-12-05' });
  assert.throws(() => acc.settleCheque(db, c.id, { action: 'bounce', day: '2026-12-06' }), /اتقفل/);
  assert.equal(acc.trialBalance(db).balanced, true);
  const tb = acc.trialBalance(db).rows; assert.ok(!tb.find((r) => r.code === '1306'));
  const c2 = acc.registerCheque(db, { kind: 'received', event_id: 'q-0000005', customer: 'ش', no: '556', bank: 'CIB', amount: 300, day: '2026-11-06', due_day: '2026-11-06', branch: 'b1' });
  acc.settleCheque(db, c2.id, { action: 'bounce', day: '2026-11-08' });
  assert.equal(acc.customerStatement(db, 'ش').balance, 600); // 1000 - 400 cleared; the bounced 300 is owed again
  assert.equal(acc.listCheques(db, { status: 'bounced' }).length, 1);
});
test('issued cheque to a vendor: clear and cancel', () => {
  const db = acc.openDb(':memory:');
  acc.postPurchase(db, { event_id: 'p-0001', date: '2026-11-01', total: 1000, vendor: 'م', paid_from: 'vendor', bucket: 'food', vat: false });
  const c = acc.registerCheque(db, { kind: 'issued', event_id: 'q-0000010', vendor: 'م', no: '11', bank: 'NBE', amount: 600, day: '2026-11-02', due_day: '2026-11-20', branch: 'b1' });
  assert.equal(acc.vendorStatement(db, 'م').balance, 400);
  acc.settleCheque(db, c.id, { action: 'clear', day: '2026-11-21' });
  const c2 = acc.registerCheque(db, { kind: 'issued', event_id: 'q-0000011', vendor: 'م', no: '12', bank: 'NBE', amount: 400, day: '2026-11-22', due_day: '2026-12-22', branch: 'b1' });
  acc.settleCheque(db, c2.id, { action: 'cancel', day: '2026-11-23' });
  assert.equal(acc.vendorStatement(db, 'م').balance, 400); assert.equal(acc.trialBalance(db).balanced, true);
});
test('cashier deferred payment: with a customer name it is a customer account, without one it stays on 1301', () => {
  const db = acc.openDb(':memory:');
  acc.postSale(db, { event_id: 'c-def-0001', ts: '2026-11-01T10:00:00Z', branch: 'b1', order_type: 'dine_in', total: 100, payments: [{ method: 'deferred', amount: 100, customer: 'أحمد' }] });
  acc.postSale(db, { event_id: 'c-def-0002', ts: '2026-11-01T10:00:00Z', branch: 'b1', order_type: 'dine_in', total: 50, payments: [{ method: 'deferred', amount: 50 }] });
  assert.equal(acc.customerStatement(db, 'أحمد').balance, 100);
  assert.equal(acc.trialBalance(db).rows.find((r) => r.code === '1301').debit, 50);
  assert.equal(acc.trialBalance(db).balanced, true);
});
