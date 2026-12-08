import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSCReceipt, serializeForHash, missingForSubmission } from '../server/ereceipt.js';

const order = { receipt_no: 'R-1001', created_at: '2026-11-28T17:40:12.345Z', items: [{ product_id: 5, name: 'سمك مشوي', qty: 2, unit_price: 114 }, { product_id: 9, name: 'أرز', qty: 1, unit_price: 57 }], payments: [{ method: 'cash', amount: 285 }] };

test('SC receipt totals: VAT 14% backed out of VAT-inclusive prices, lines sum to the receipt', () => {
  const d = buildSCReceipt(order);
  assert.equal(d.documentType.receiptType, 'SC'); assert.equal(d.documentType.typeVersion, '1.2');
  assert.equal(d.totalAmount, 285);
  assert.equal(d.totalSales + d.taxTotals[0].amount, d.totalAmount);
  assert.equal(d.taxTotals[0].amount, 35);
  assert.equal(d.itemData[0].total, 228);
  assert.equal(d.paymentMethod, 'C');
  assert.equal(d.header.dateTimeIssued, '2026-11-28T17:40:12Z');
  assert.equal(d.header.uuid, '', 'UUID is produced by the ETA toolkit, never invented here');
});

test('serialization follows the ETA rule: upper-case names, quoted values, array name repeated per element', () => {
  assert.equal(serializeForHash({ a: 'x', list: [{ b: 1 }, { b: 2 }] }), '"A""x""LIST""LIST""B""1""LIST""B""2"');
  assert.equal(serializeForHash({ amount: 0.0, n: undefined }), '"AMOUNT""0"');
});

test('a receipt built without owner registration data is flagged as not submittable', () => {
  const missing = missingForSubmission(buildSCReceipt(order));
  assert.ok(missing.some((p) => p.endsWith('seller.rin')));
  assert.ok(missing.some((p) => p.endsWith('seller.activityCode')));
  const ok = missingForSubmission(buildSCReceipt(order, { rin: '1', activityCode: '5610', deviceSerialNumber: 's', branchCode: 'b', vatSubType: 'V', deliveryMode: 'FC', branchAddress: { country: 'EG', governate: 'g', regionCity: 'r', street: 's', buildingNumber: '1' } }));
  assert.ok(ok.every((p) => p.includes('itemCode')), 'only per-item ETA codes remain: ' + ok.join(','));
});

test('v2.29: the receipt uses the order own VAT rate and a service line, not a fixed 14', () => {
  const o = { ...order, items: [{ product_id: 5, name: 'سمك', qty: 1, unit_price: 100 }], vat_rate: 0, service: 10 };
  const d = buildSCReceipt(o);
  assert.equal(d.taxTotals[0].amount, 0, 'no VAT when the order rate is 0');
  assert.equal(d.totalAmount, 110, 'food 100 + service 10');
  assert.equal(d.totalSales + d.taxTotals[0].amount, d.totalAmount);
  const d5 = buildSCReceipt({ ...o, vat_rate: 5, service: 0 });
  assert.equal(d5.itemData[0].taxableItems[0].rate, 5);
  assert.equal(d5.taxTotals[0].amount, 4.7619);
});
