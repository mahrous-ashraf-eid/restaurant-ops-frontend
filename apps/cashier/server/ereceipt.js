// ETA eReceipt "Coffee & Restaurant Receipt v1.2" (receiptType SC) builder. OFFLINE, SANDBOX PLACEHOLDERS ONLY.
// Spec: https://sdk.invoicing.eta.gov.eg/documents/coffee-restaurant-receipt-v1-2/
// What this does: turns a cashier order into the document structure the Tax Authority expects, with the
// totals the spec requires, and offers the spec's canonical serialization (what gets hashed / signed).
// What it deliberately does NOT do: generate the UUID (the ETA toolkit does that), sign (needs the owner's
// certificate and key), activate the POS, or call the ETA API. Those need the owner's registration and keys.
// Every code marked TODO(VERIFY) must be checked against the ETA code tables before any real submission.

const r5 = (x) => Math.round((x + Number.EPSILON) * 1e5) / 1e5;

export const ERECEIPT_PLACEHOLDERS = {
  rin: 'TODO-TAX-REGISTRATION-NUMBER',
  companyTradeName: 'نور البحر',
  activityCode: 'TODO-ACTIVITY-CODE',            // TODO(VERIFY) restaurant activity code from ETA code table
  deviceSerialNumber: 'TODO-POS-SERIAL',          // issued when the POS is registered with ETA
  vatRatePct: 14,                                 // v2.29: بس لو الطلب مفيهوش نسبة؛ نسبة الطلب الحقيقية جاية من إعداد الضريبة والخدمة
  vatTaxType: 'T1',
  vatSubType: 'TODO-VAT-SUBTYPE',                 // TODO(VERIFY) e.g. the general-item VAT subtype code
  itemType: 'EGS',
  unitType: 'EA',                                  // TODO(VERIFY) unit code table
  deliveryMode: 'TODO-DELIVERY-MODE',              // mandatory for SC; code table has dine-in / take-away / delivery values
  paymentCodes: { cash: 'C' },                     // 'C' is the spec example; TODO(VERIFY) wallet / card codes
};

// order: { receipt_no, created_at (ISO), items:[{product_id,name,qty,unit_price}] (VAT-inclusive prices), discount_amount, payments:[{method}] }
// cfg: seller data from the owner's ETA registration (merged over the placeholders)
export function buildSCReceipt(order, cfg = {}, previousUuid = '') {
  const c = { ...ERECEIPT_PLACEHOLDERS, ...cfg };
  // v2.29: النسبة من الطلب نفسه (إعداد الإدارة العليا لنوع الطلب)، مش 14 ثابتة. صفر معناها من غير ضريبة.
  const ratePct = order.vat_rate != null && Number.isFinite(Number(order.vat_rate)) ? Number(order.vat_rate) : c.vatRatePct;
  const rate = ratePct / 100;
  const lines = order.items.map((it) => {
    const gross = r5(it.qty * it.unit_price);                 // customer-facing price, VAT included
    const net = r5(gross / (1 + rate));
    const tax = r5(gross - net);
    return {
      internalCode: String(it.product_id ?? it.sku ?? ''),
      description: String(it.name).slice(0, 500),
      itemType: c.itemType, itemCode: String(it.eta_item_code || 'TODO-EGS-ITEM-CODE'),
      unitType: c.unitType, quantity: it.qty, unitPrice: r5(net / it.qty),
      netSale: net, totalSale: net, total: gross,
      taxableItems: [{ taxType: c.vatTaxType, amount: tax, subType: c.vatSubType, rate: ratePct }],
    };
  });
  // v2.29: بند الخدمة (لو الطلب عليه خدمة) بيتحط سطر لوحده من غير ضريبة، فمجموع السطور يطلع نفس إجمالي الأكل + الخدمة
  const svc = r5(Number(order.service) || 0);
  if (svc > 0) lines.push({ internalCode: 'SERVICE', description: 'خدمة', itemType: c.itemType, itemCode: 'TODO-EGS-ITEM-CODE', unitType: c.unitType, quantity: 1, unitPrice: svc, netSale: svc, totalSale: svc, total: svc, taxableItems: [{ taxType: c.vatTaxType, amount: 0, subType: c.vatSubType, rate: 0 }] });
  const totalSales = r5(lines.reduce((s, l) => s + l.totalSale, 0));
  const taxTotal = r5(lines.reduce((s, l) => s + l.taxableItems[0].amount, 0));
  const totalAmount = r5(lines.reduce((s, l) => s + l.total, 0));
  const pay = (order.payments || []).find((p) => !String(p.method).startsWith('refund_'));
  return {
    header: {
      dateTimeIssued: new Date(order.created_at).toISOString().replace(/\.\d+Z$/, 'Z'),
      receiptNumber: String(order.receipt_no).slice(0, 50),
      uuid: '', previousUUID: previousUuid, currency: 'EGP', orderdeliveryMode: c.deliveryMode,
    },
    documentType: { receiptType: 'SC', typeVersion: '1.2' },
    seller: {
      rin: c.rin, companyTradeName: c.companyTradeName, branchCode: c.branchCode || 'TODO-BRANCH-CODE',
      branchAddress: c.branchAddress || { country: 'EG', governate: 'TODO', regionCity: 'TODO', street: 'TODO', buildingNumber: 'TODO' },
      deviceSerialNumber: c.deviceSerialNumber, activityCode: c.activityCode,
    },
    buyer: { type: 'P' },                                     // walk-in customer: no id needed below the ETA threshold
    itemData: lines,
    totalSales, netAmount: totalSales, totalAmount,
    taxTotals: [{ taxType: c.vatTaxType, amount: taxTotal }],
    paymentMethod: (pay && c.paymentCodes[pay.method]) || 'TODO-PAYMENT-CODE',
  };
}

// ETA canonical serialization for hashing/signing: property names upper-cased and quoted, simple values quoted
// exactly as written, arrays prefixed by their name and each element preceded by the name again.
export function serializeForHash(node) {
  if (node === null || typeof node !== 'object') return `"${node}"`;
  let out = '';
  for (const [k, v] of Object.entries(node)) {
    if (v === undefined) continue;
    const name = `"${k.toUpperCase()}"`;
    if (Array.isArray(v)) { out += name; for (const el of v) out += name + serializeForHash(el); }
    else out += name + serializeForHash(v);
  }
  return out;
}

// readiness check: lists every placeholder still unfilled, so nothing real can be submitted by accident
export function missingForSubmission(doc) {
  const found = [];
  const walk = (n, p) => { if (n && typeof n === 'object') for (const [k, v] of Object.entries(n)) walk(v, p + '.' + k); else if (typeof n === 'string' && n.startsWith('TODO')) found.push(p); };
  walk(doc, 'receipt');
  return found;
}
