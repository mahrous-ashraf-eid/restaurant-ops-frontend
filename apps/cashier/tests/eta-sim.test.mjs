// ETA submission simulator: local validation + simulated acceptance. Test values only, no network, no keys.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSCReceipt, missingForSubmission } from '../server/ereceipt.js';
import { validateDocument, simulateSubmit } from '../server/eta-sim.js';

const order = {
  receipt_no: 'R-2001', created_at: '2026-12-02T09:00:00.000Z',
  items: [{ product_id: 5, name: 'سمك مشوي', qty: 2, unit_price: 114 }, { product_id: 9, name: 'أرز', qty: 1, unit_price: 57 }],
  payments: [{ method: 'cash' }],
};
// test registration values — placeholders that look like real data but are not the owner's
const CFG = {
  rin: '100000000', activityCode: '5610', deviceSerialNumber: 'SIM-POS-1', branchCode: 'SIM-BR-1',
  vatSubType: 'V001', deliveryMode: 'FC', branchAddress: { country: 'EG', governate: 'GH', regionCity: 'Branch 1', street: 'Test', buildingNumber: '1' },
};
const ready = () => {
  const d = buildSCReceipt(order, CFG);
  d.itemData.forEach((l, i) => { l.itemCode = 'EGS-' + (i + 1); }); // per-item ETA codes, test values
  return d;
};

test('a document still carrying TODO placeholders is refused locally, with the exact fields', () => {
  const r = simulateSubmit(buildSCReceipt(order));
  assert.equal(r.status, 'rejected_local'); assert.equal(r.code, 'not_ready');
  assert.ok(r.blockers.some((p) => p.endsWith('seller.rin')));
  assert.equal(r.simulated, true);
});

test('a fully filled test document is accepted by the simulator and never claims a real submission', () => {
  const r = simulateSubmit(ready(), { now: '2026-12-02T09:00:05Z' });
  assert.equal(r.status, 'accepted');
  assert.equal(r.simulated, true);
  assert.match(r.message_ar, /محاكاة/);
  assert.match(r.submissionUUID, /^[0-9a-f-]{36}$/);
  assert.equal(r.dateTimeReceived, '2026-12-02T09:00:05Z');
  assert.match(r.documentHash, /^[0-9a-f]{64}$/);
  assert.equal(r.receiptNumber, 'R-2001');
});

test('each simulated submission gets its own UUID and longId', () => {
  const now = { now: '2026-12-02T09:00:30Z' };
  const a = simulateSubmit(ready(), now), b = simulateSubmit(ready(), now);
  assert.notEqual(a.submissionUUID, b.submissionUUID);
  assert.notEqual(a.longId, b.longId);
});

test('line totals that do not add up are rejected with the line path', () => {
  const d = ready(); d.itemData[0].total = d.itemData[0].total + 5;
  const v = validateDocument(d);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => e.field === 'itemData[0]' && e.code === 'line_totals'));
  assert.ok(v.errors.some((e) => e.code === 'total_amount'));
});

test('tax total that does not match the lines is rejected', () => {
  const d = ready(); d.taxTotals[0].amount = d.taxTotals[0].amount + 1;
  const v = validateDocument(d);
  assert.ok(v.errors.some((e) => e.code === 'tax_total'));
  assert.ok(v.errors.some((e) => e.code === 'sales_plus_tax'));
});

test('zero or negative quantity is rejected', () => {
  const d = ready(); d.itemData[0].quantity = 0;
  assert.ok(validateDocument(d).errors.some((e) => e.code === 'qty'));
});

test('missing receipt number, wrong currency, bad date and wrong receipt type are all reported', () => {
  const d = ready();
  d.header.receiptNumber = ''; d.header.currency = 'USD'; d.header.dateTimeIssued = '02/12/2026'; d.documentType.receiptType = 'I';
  const codes = validateDocument(d).errors.map((e) => e.code);
  for (const c of ['receipt_number', 'currency', 'issued_at', 'receipt_type']) assert.ok(codes.includes(c), c);
});

test('a document with no items is rejected', () => {
  const d = ready(); d.itemData = []; d.totalAmount = 0; d.totalSales = 0; d.taxTotals[0].amount = 0;
  assert.ok(validateDocument(d).errors.some((e) => e.code === 'no_items'));
});

test('an unpaid / placeholder payment code is rejected', () => {
  const d = ready(); d.paymentMethod = 'TODO-PAYMENT-CODE';
  assert.ok(validateDocument(d).errors.some((e) => e.code === 'payment_code'));
});

test('the simulator refuses an invalid document even when placeholders are gone', () => {
  const d = ready(); d.header.currency = 'USD';
  const r = simulateSubmit(d);
  assert.equal(r.status, 'rejected_local'); assert.equal(r.code, 'invalid');
  assert.ok(r.errors.length > 0);
});

test('the built receipt keeps the documented arithmetic (VAT backed out of inclusive prices)', () => {
  const d = ready();
  d.header.uuid = 'a'.repeat(64); // the spec requires a content-derived UUID; the toolkit issues it in real life
  assert.equal(d.totalAmount, 285);
  assert.equal(d.taxTotals[0].amount, 35);
  assert.equal(missingForSubmission(d).length, 0);
  assert.equal(validateDocument(d, { now: '2026-12-02T09:00:30Z' }).ok, true);
});

test('the simulator issues a content-derived UUID when the document has none, and says so', () => {
  const r = simulateSubmit(ready(), { now: '2026-12-02T09:00:05Z' });
  assert.equal(r.status, 'accepted');
  assert.equal(r.uuidIssuedBySimulator, true);
  const again = simulateSubmit(ready(), { now: '2026-12-02T09:00:05Z' });
  assert.equal(again.documentHash, r.documentHash, 'same content, same hash');
});

test('a registration number that is not 9 digits is rejected (spec rule 1)', () => {
  const d = ready(); d.seller.rin = '12345';
  assert.ok(validateDocument(d).errors.some((e) => e.code === 'seller_rin_format'));
});

test('a future issuance date is rejected (spec rule 4)', () => {
  const d = ready(); d.header.dateTimeIssued = '2027-01-01T00:00:00Z';
  assert.ok(validateDocument(d, { now: '2026-12-02T09:00:00Z' }).errors.some((e) => e.code === 'issued_future'));
});

test('totalSale must equal quantity x unitPrice within the 0.5 tolerance (spec rule 11)', () => {
  const d = ready(); d.itemData[0].totalSale = d.itemData[0].totalSale + 2;
  assert.ok(validateDocument(d).errors.some((e) => e.code === 'line_total_sale'));
});

test('a person buyer at 150,000 EGP or more needs a 14-digit id and a name (spec rule 3)', () => {
  const d = ready();
  d.itemData[0].total = 200000; d.itemData[0].netSale = 175438.6; d.itemData[0].taxableItems[0].amount = 24561.4;
  d.itemData[0].totalSale = 200000; d.itemData[0].quantity = 1; d.itemData[0].unitPrice = 175438.6;
  d.itemData = [d.itemData[0]]; d.totalSales = 175438.6; d.totalAmount = 200000; d.taxTotals[0].amount = 24561.4;
  d.buyer = { type: 'P' };
  assert.ok(validateDocument(d).errors.some((e) => e.code === 'buyer_required'));
});

test('a missing header UUID is reported by the validator', () => {
  const d = ready();
  assert.ok(validateDocument(d).errors.some((e) => e.code === 'uuid_missing'));
});

// v2.25: تصحيحات من مراجعة تانية لصفحات المصلحة — الحد قابل للتهيئة، شركة B دايماً محتاجة بيانات، previousUUID لأول إيصال بس
test('حد الرقم القومي للمشتري الفرد قابل للتهيئة مش رقم ثابت', () => {
  const d = ready();
  d.buyer = { type: 'P' };
  const high = validateDocument(d, { individualIdThreshold: 1000000 });
  assert.equal(high.errors.some((e) => e.code === 'buyer_required'), false, 'حد عالي = مفيش مطالبة برقم قومي');
  const low = validateDocument(d, { individualIdThreshold: 100 });
  assert.equal(low.errors.some((e) => e.code === 'buyer_required'), true, 'حد منخفض = مطالبة برقم قومي');
  const msg = low.errors.find((e) => e.code === 'buyer_required').message_ar;
  assert.match(msg, /المضبوطة للتجربة/, 'الرسالة بتقول إنها قيمة التجربة');
});

test('المشتري الشركة (B) محتاج رقم تسجيل واسم مهما كان المبلغ', () => {
  const d = ready();
  d.buyer = { type: 'B' };
  const v1 = validateDocument(d);
  assert.ok(v1.errors.some((e) => e.code === 'buyer_company_required'), 'شركة بدون بيانات = مرفوضة');
  d.buyer = { type: 'B', id: '100200300', name: 'شركة اختبار' };
  const v2 = validateDocument(d);
  assert.equal(v2.errors.some((e) => e.code === 'buyer_company_required'), false, 'شركة ببيانات = مقبولة');
});

test('previousUUID: فاضي مسموح لأول إيصال بس، وبعده مرفوض', () => {
  const d = ready();
  assert.equal(validateDocument(d, { firstReceipt: true }).errors.some((e) => e.code === 'previous_uuid_required'), false, 'أول إيصال: مسموح فاضي');
  assert.equal(validateDocument(d, { firstReceipt: false }).errors.some((e) => e.code === 'previous_uuid_required'), true, 'مش أول إيصال: مرفوض');
  d.header.previousUUID = '11111111-2222-3333-4444-555555555555';
  assert.equal(validateDocument(d, { firstReceipt: false }).errors.some((e) => e.code === 'previous_uuid_required'), false, 'بمعرّف الإيصال السابق: مقبول');
});
