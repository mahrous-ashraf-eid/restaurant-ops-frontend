// Mirror of server/charges.js computeCharges: the POS shows the same numbers the server will charge.
const r2 = (n) => Math.round(n * 100) / 100;
export const chargeTypeOf = (t) => (t === 'retail' ? 'takeaway' : t);
export function computeCharges(rules, orderType, food) {
  const type = chargeTypeOf(orderType);
  let vat = 0, service = 0, vatRate = 0; const lines = [];
  for (const r of (rules || []).filter(x => x.order_type === type && x.enabled).sort((a, b) => a.sort - b.sort || a.id - b.id)) {
    if (r.kind === 'tax' && r.mode === 'percent' && r.value > 0) { const v = r2((food * r.value) / (100 + r.value)); vat = r2(vat + v); vatRate = r2(vatRate + r.value); lines.push({ kind: 'tax', name: r.name_ar, rate: r.value, amount: v }); }
    else if (r.kind === 'service' && food > 0) { const v = r2(r.mode === 'percent' ? (food * r.value) / 100 : r.value); service = r2(service + v); lines.push({ kind: 'service', name: r.name_ar, mode: r.mode, rate: r.value, amount: v }); }
  }
  return { vat, service, vatRate, lines };
}
