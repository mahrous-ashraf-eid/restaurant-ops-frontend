// unit tests for server/money.js with known inputs/outputs
import { LE, add, mul, pct, vatExtractP, billTotals, splitBill, fmtP } from '../server/money.js';
let pass = 0, fail = 0;
const eq = (name, got, want) => { const okv = JSON.stringify(got) === JSON.stringify(want); if (okv) pass++; else { fail++; console.log('FAIL', name, 'got', got, 'want', want); } };

// boundary conversion
eq('LE 10.005 -> 1001 (half-up)', LE(10.005), 1001);
eq('LE 0.1+0.2 style float', LE(0.30000000000000004), 30);
eq('LE arabic digits ١٢.٥', LE('١٢.٥'), 1250);
eq('LE junk -> 0', LE('abc'), 0);
eq('LE empty -> 0', LE(null), 0);

// arithmetic
eq('add', add(100, 200, -50), 250);
eq('mul fractional qty (1.5kg x 80.00)', mul(8000, 1.5), 12000);
eq('pct 14% of 100.00', pct(10000, 14), 1400);
eq('vatExtract 114.00 @14% = 14.00', vatExtractP(11400, 14), 1400);
eq('vatExtract zero rate', vatExtractP(11400, 0), 0);

// billTotals: 2 x 25.50 + 1 x 10.00 = 61.00; 10% off -> 54.90; +5.00 fee -> 59.90; VAT incl 14% -> 7.36
const lines = [{ unit_price: 25.50, qty: 2 }, { unit_price: 10, qty: 1 }];
let t = billTotals(lines, { discountPercent: 10, feeP: 500, vatRate: 14 });
eq('bill subtotal', t.subtotalP, 6100);
eq('bill total', t.totalP, 5490 + 500);
eq('bill vat computed once', t.vatP, 736);
// discount amount bigger than the bill clamps to zero
t = billTotals(lines, { discountAmountP: 999999 });
eq('over-discount clamps to 0', t.totalP, 0);
// zero data
t = billTotals([], {});
eq('empty bill', t, { subtotalP: 0, totalP: 0, vatP: 0 });

// splitBill: parts always sum to the exact total
eq('split 100.00 / 3', splitBill(10000, 3), [3334, 3333, 3333]);
eq('split 99.99 / 4', splitBill(9999, 4), [2500, 2500, 2500, 2499]);
eq('split 0 / 3', splitBill(0, 3), [0, 0, 0]);
eq('split n=1', splitBill(1234, 1), [1234]);
eq('split bad n defaults 1', splitBill(500, 0), [500]);

eq('fmtP display only', fmtP(736), '7.36');
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
