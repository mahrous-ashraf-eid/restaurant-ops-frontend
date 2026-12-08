// Integer-piastres money core (coordinator item #9).
// Every bill calculation happens in integer piastres; conversion from decimal
// pounds happens exactly once at the boundary, and rounding is half-up there only.
// Nothing here mutates orders, prices or stock — pure calculation.

export function LE(x) { // decimal pounds (number/string) -> integer piastres, half-up
  if (x === null || x === undefined || x === '') return 0;
  const n = Number(String(x).replace(/[٠-٩]/g, ch => String('٠١٢٣٤٥٦٧٨٩'.indexOf(ch))));
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100 + (n >= 0 ? 1e-9 : -1e-9));
}
export const add = (...xs) => xs.reduce((a, b) => a + b, 0);
export const mul = (piastres, qty) => Math.round(piastres * (Number(qty) || 0)); // qty may be fractional (kg of fish)
export const pct = (piastres, percent) => Math.round(piastres * (Number(percent) || 0) / 100);

// VAT-inclusive extraction, computed once on the final total (prices are VAT-inclusive):
// vat = total * rate / (100 + rate)
export const vatExtractP = (totalP, rate) => (rate > 0 ? Math.round(totalP * rate / (100 + rate)) : 0);

// One authoritative bill total. Tax and service are computed here, once, never per-screen.
export function billTotals(lines, { discountPercent = 0, discountAmountP = 0, vatRate = 0, feeP = 0 } = {}) {
  const subtotalP = (lines || []).reduce((s, l) => s + mul(LE(l.unit_price), l.qty) - LE(l.discount || 0), 0);
  let totalP = subtotalP;
  if (discountPercent > 0) totalP -= pct(totalP, discountPercent);
  if (discountAmountP > 0) totalP = Math.max(0, totalP - discountAmountP);
  totalP = Math.max(0, totalP + (feeP || 0));
  return { subtotalP, totalP, vatP: vatExtractP(totalP, vatRate) };
}

// Split a bill across n people in integer piastres. The +1 piastre remainder
// goes to the first shares, so the parts always sum back to the exact total.
export function splitBill(totalP, n) {
  n = Math.max(1, Math.floor(Number(n) || 1));
  const base = Math.floor(totalP / n);
  const rem = totalP - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < rem ? 1 : 0));
}

export const fmtP = (p) => (p / 100).toFixed(2); // display only
