// ETA submission SIMULATOR — local only. No network, no keys, no certificates, test values only.
// What it does: takes a built eReceipt document (see ereceipt.js), checks the structural rules the spec
// requires, and returns the shape of an ETA acceptance response — so the app can be wired end-to-end and
// tested before the owner registers the POS. It never claims the document was actually submitted.
// What it deliberately does NOT do: sign, call the ETA API, or invent real registration data. A document
// that still carries TODO placeholders is refused here, exactly as it would be refused upstream.

import crypto from 'node:crypto';
import { missingForSubmission, serializeForHash } from './ereceipt.js';

const ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/;
// القيمة الافتراضية للتجربة المحلية بس — التطبيق الحقيقي بيقراها من ETA_SIM_CFG.individualIdThreshold
export const DEFAULT_INDIVIDUAL_THRESHOLD = 150000;
const near = (a, b, eps = 1e-5) => Math.abs(Number(a) - Number(b)) <= eps;

// Structural validation against the documented rules. Returns every problem, not just the first.
export function validateDocument(doc, opts = {}) {
  const errors = [];
  const bad = (code, field, message_ar) => errors.push({ code, field, message_ar });
  if (!doc || typeof doc !== 'object') { bad('not_an_object', 'document', 'المستند مش موجود'); return { ok: false, errors }; }
  const h = doc.header || {}, s = doc.seller || {}, items = Array.isArray(doc.itemData) ? doc.itemData : [];
  if (!doc.documentType || doc.documentType.receiptType !== 'SC') bad('receipt_type', 'documentType.receiptType', 'نوع الإيصال لازم يكون SC');
  if (!h.receiptNumber) bad('receipt_number', 'header.receiptNumber', 'رقم الإيصال مطلوب');
  if (!ISO.test(String(h.dateTimeIssued || ''))) bad('issued_at', 'header.dateTimeIssued', 'تاريخ الإصدار لازم يكون بصيغة ISO بالثواني');
  else if (Date.parse(h.dateTimeIssued) > (opts.now ? Date.parse(opts.now) : Date.now()) + 60e3) bad('issued_future', 'header.dateTimeIssued', 'تاريخ الإصدار مايصحش يكون في المستقبل');
  if (!h.uuid) bad('uuid_missing', 'header.uuid', 'معرّف الإيصال (UUID) مطلوب — بيتولد من محتوى الإيصال');
  // previousUUID: القيمة الفاضية مسموحة لأول إيصال من نفس الـPOS بس. أي إيصال بعده لازم يشاور على اللي قبله.
  if (!String(h.previousUUID || '').trim() && opts.firstReceipt === false) {
    bad('previous_uuid_required', 'header.previousUUID', 'ده مش أول إيصال من الـPOS — لازم previousUUID يشاور على الإيصال اللي قبله');
  }
  if (h.currency !== 'EGP') bad('currency', 'header.currency', 'العملة لازم تكون EGP');
  if (!s.rin) bad('seller_rin', 'seller.rin', 'رقم التسجيل الضريبي للبائع مطلوب');
  else if (!/^\d{9}$/.test(String(s.rin))) bad('seller_rin_format', 'seller.rin', 'رقم التسجيل الضريبي لازم يكون 9 أرقام');
  const buyer = doc.buyer || {};
  if (buyer.type && !['B', 'P', 'F'].includes(buyer.type)) bad('buyer_type', 'buyer.type', 'نوع المشتري لازم يكون B أو P أو F');
  // حد الرقم القومي للمشتري الفرد قيمة قابلة للتهيئة في الـSDK، مش رقم في القانون:
  // بيتقرا من ETA_SIM_CFG (individualIdThreshold) والقيمة الافتراضية للتجربة بس.
  const idThreshold = Number(opts.individualIdThreshold ?? DEFAULT_INDIVIDUAL_THRESHOLD);
  if (buyer.type === 'P' && Number(doc.totalAmount) >= idThreshold && (!/^\d{14}$/.test(String(buyer.id || '')) || !buyer.name)) {
    bad('buyer_required', 'buyer.id', `إيصال بقيمة ${idThreshold} جنيه أو أكتر لمشتري فرد لازم رقم قومي (14 رقم) واسم — الحد ده القيمة المضبوطة للتجربة`);
  }
  // مشتري شركة (B) لازم رقم تسجيل واسم مهما كان المبلغ — مش مربوط بأي حد
  if (buyer.type === 'B' && (!String(buyer.id || '').trim() || !String(buyer.name || '').trim())) {
    bad('buyer_company_required', 'buyer.id', 'مشتري شركة (B) لازم رقم تسجيل واسم مهما كان المبلغ');
  }
  if (!items.length) bad('no_items', 'itemData', 'الإيصال لازم يكون فيه بند واحد على الأقل');
  items.forEach((it, i) => {
    const p = 'itemData[' + i + ']';
    if (!(Number(it.quantity) > 0)) bad('qty', p + '.quantity', 'الكمية لازم تكون أكبر من صفر');
    if (!(Number(it.unitPrice) >= 0)) bad('unit_price', p + '.unitPrice', 'سعر الوحدة مش صالح');
    const tax = Number((it.taxableItems && it.taxableItems[0] && it.taxableItems[0].amount) || 0);
    if (!near(Number(it.netSale) + tax, Number(it.total))) bad('line_totals', p, 'مجموع البند مش مطابق: الصافي + الضريبة لازم يساوي الإجمالي');
    if (it.totalSale !== undefined && !near(Number(it.quantity) * Number(it.unitPrice), Number(it.totalSale), 0.5)) bad('line_total_sale', p + '.totalSale', 'إجمالي البند لازم يساوي الكمية × سعر الوحدة (±0.5)');
    if (!it.internalCode && !it.itemCode) bad('item_code', p, 'كود الصنف مطلوب');
  });
  const sumLines = items.reduce((a, x) => a + Number(x.total || 0), 0);
  const sumTax = items.reduce((a, x) => a + Number((x.taxableItems && x.taxableItems[0] && x.taxableItems[0].amount) || 0), 0);
  if (!near(sumLines, doc.totalAmount)) bad('total_amount', 'totalAmount', 'إجمالي الإيصال مش مطابق لمجموع البنود');
  if (!near(sumTax, (doc.taxTotals && doc.taxTotals[0] && doc.taxTotals[0].amount) || 0)) bad('tax_total', 'taxTotals', 'إجمالي الضريبة مش مطابق لمجموع ضرايب البنود');
  if (!near(Number(doc.totalSales) + Number((doc.taxTotals && doc.taxTotals[0] && doc.taxTotals[0].amount) || 0), Number(doc.totalAmount))) bad('sales_plus_tax', 'totalSales', 'الصافي + الضريبة لازم يساوي الإجمالي');
  if (!doc.paymentMethod || String(doc.paymentMethod).startsWith('TODO')) bad('payment_code', 'paymentMethod', 'كود طريقة الدفع مطلوب');
  return { ok: errors.length === 0, errors };
}

// Simulated submission: refuses what would be refused upstream, otherwise returns the acceptance shape.
export function simulateSubmit(doc, opts = {}) {
  const blockers = missingForSubmission(doc);
  if (blockers.length) return { status: 'rejected_local', simulated: true, code: 'not_ready', blockers, message_ar: 'المستند لسه فيه بيانات تسجيل ناقصة (TODO) — مش هيتقبل قبل استكمالها' };
  // the spec requires header.uuid (a content-derived UUID the taxpayer issues). The simulator derives one from the
  // canonical serialization so the accepted path is reachable, and says so in the response.
  const issued = !doc.header.uuid;
  if (issued) doc = { ...doc, header: { ...doc.header, uuid: crypto.createHash('sha256').update(serializeForHash(doc)).digest('hex') } };
  const v = validateDocument(doc, { ...opts });
  if (!v.ok) return { status: 'rejected_local', simulated: true, code: 'invalid', errors: v.errors, message_ar: 'المستند فيه أخطاء بنيوية — مش هيتقبل' };
  const now = opts.now ? new Date(opts.now) : new Date();
  const uuid = crypto.randomUUID();
  const serialized = serializeForHash(doc);
  return {
    status: 'accepted', simulated: true,
    submissionUUID: uuid,
    longId: 'SIM-' + uuid.split('-')[0].toUpperCase(),
    dateTimeReceived: now.toISOString().replace(/\.\d+Z$/, 'Z'),
    receiptNumber: doc.header.receiptNumber,
    totalAmount: doc.totalAmount,
    documentHash: crypto.createHash('sha256').update(serialized).digest('hex'),
    validationSteps: ['structure', 'totals', 'tax', 'payment', 'uuid', 'buyer', 'previous_uuid'],
    rules: {
      individualIdThreshold: Number(opts.individualIdThreshold ?? DEFAULT_INDIVIDUAL_THRESHOLD),
      firstReceipt: opts.firstReceipt !== false,
    },
    uuidIssuedBySimulator: issued,
    message_ar: 'قبول محاكاة محلي (مش إرسال حقيقي لمصلحة الضرائب)',
  };
}
