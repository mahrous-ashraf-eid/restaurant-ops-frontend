// client mirror of server/money.js (the tested reference) — integer piastres only.
export function LE(x) {
  if (x === null || x === undefined || x === '') return 0;
  const n = Number(String(x).replace(/[٠-٩]/g, ch => String('٠١٢٣٤٥٦٧٨٩'.indexOf(ch))));
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100 + (n >= 0 ? 1e-9 : -1e-9));
}
export function splitBill(totalP, n) {
  n = Math.max(1, Math.floor(Number(n) || 1));
  const base = Math.floor(totalP / n);
  const rem = totalP - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < rem ? 1 : 0));
}
