'use strict';
// COGS reversal after a restocked refund + drawer expenses from the cashier day close. Run: node --test tests/cogs-reversal-expense.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const acc = require('../server.js');
const bal = (db, code) => { const m = acc.balances ? acc.balances(db) : null; return m; };
const net = (db, code) => { const r = db.prepare('SELECT COALESCE(SUM(l.debit),0) d, COALESCE(SUM(l.credit),0) c FROM lines l WHERE l.account=?').get(code); return Math.round((r.d - r.c) * 100) / 100; };

test('cogs then cogs_reversal leaves COGS and inventory at the net cost', () => {
  const db = acc.openDb(':memory:');
  acc.postStock(db, { event_id: 'cogs-s1', kind: 'cogs', branch: 'b2', date: '2026-12-02', amount: 848 });
  acc.postStock(db, { event_id: 'cogs-r1', kind: 'cogs_reversal', branch: 'b2', date: '2026-12-02', amount: 166.8 });
  assert.equal(net(db, '5101'), 681.2);
  assert.equal(net(db, '1201'), -681.2);
  assert.ok(acc.postStock(db, { event_id: 'cogs-r1', kind: 'cogs_reversal', branch: 'b2', date: '2026-12-02', amount: 166.8 }).duplicate);
  assert.equal(net(db, '5101'), 681.2);
  assert.throws(() => acc.postStock(db, { event_id: 'cogs-r2', kind: 'cogs_reversal', branch: 'b2', date: '2026-12-02', amount: -5 }), /amount/);
});
test('day close posts drawer expenses once, and only the extra after a reopen', () => {
  const db = acc.openDb(':memory:');
  const close = (id, seq, exp, variance) => acc.postDayClose(db, { event_id: id, branch: 'b2', date: '2026-12-02', seq, cash_variance: variance, z: { expenses: exp } });
  close('zc-b2-2026-12-02-1', 1, 50, 0);
  assert.equal(net(db, '5501'), 50);
  assert.equal(net(db, '1101'), -50);
  acc.postDayCloseReopen(db, { event_id: 'zr-b2-2026-12-02-1', branch: 'b2', date: '2026-12-02', seq: 1 });
  close('zc-b2-2026-12-02-2', 2, 80, -10);          // whole day again: 80 expenses, 10 short
  assert.equal(net(db, '5501'), 80);
  assert.equal(net(db, '1101'), -90);
  assert.equal(net(db, '5701'), 10);
  const t = acc.trialBalance(db); assert.ok(t.balanced);
  assert.ok(close('zc-b2-2026-12-02-2', 2, 80, -10).duplicate);
  assert.equal(net(db, '5501'), 80);
});
test('sale posts the tax and service the invoice carries (ledger does not recompute)', () => {
  const db = acc.openDb(':memory:');
  acc.postSale(db, { event_id: 'sale-svc-0001', branch: 'b2', ts: '2026-12-02T10:00:00Z', order_type: 'dine_in', total: 1140, vat: 100, service: 40, discount: 0, payment: 'cash' });
  assert.equal(net(db, '1101'), 1140);
  assert.equal(net(db, '2201'), -100);
  assert.equal(net(db, '4105'), -40);
  assert.equal(net(db, '4101'), -1000);
  acc.postSale(db, { event_id: 'sale-nov-0001', branch: 'b2', ts: '2026-12-02T10:00:00Z', order_type: 'takeaway', total: 310, vat: 0, payment: 'cash' }); // invoice with no tax: no VAT is invented
  assert.equal(net(db, '2201'), -100);
  assert.equal(net(db, '4103'), -310);
  assert.throws(() => acc.postSale(db, { event_id: 'sale-bad-0001', branch: 'b2', ts: '2026-12-02T10:00:00Z', order_type: 'dine_in', total: 100, vat: 90, service: 20, payment: 'cash' }), /الضريبة/);
  assert.ok(acc.trialBalance(db).balanced);
});
