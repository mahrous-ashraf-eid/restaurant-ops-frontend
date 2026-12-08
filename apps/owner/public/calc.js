// Pure calculation helpers for owner-app analytics. No DOM access - unit-tested in node.
// Rule (coordinator contract): round only for display; return null on missing/zero inputs; every metric explainable in one Arabic sentence.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Calc = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const div = (n, d) => (typeof n === 'number' && isFinite(n) && typeof d === 'number' && d > 0 ? n / d : null);
  // normalized branch metrics from raw rows: {name, currency, rev, cogs, ord_day, waste_pct, staff, hours}
  // salesPerHour: rev / (staff * 8h * 30d) when hours unknown (estimated) or rev / hours when hours known
  function normMetrics(b) {
    const hours = typeof b.hours === 'number' && b.hours > 0 ? b.hours : (typeof b.staff === 'number' && b.staff > 0 ? b.staff * 8 * 30 : null);
    return {
      salesPerHour: div(b.rev, hours),           // EGP per labor hour
      salesPerHourEst: !(typeof b.hours === 'number' && b.hours > 0),
      foodCostPct: div(b.cogs, b.rev),           // fraction
      wastePct: typeof b.waste_pct === 'number' ? b.waste_pct : null, // already %
      aov: typeof b.aov === 'number' && b.aov > 0 ? b.aov : null,
    };
  }
  // rank vs best: returns index of best (higher=better unless lowerBetter) and pct-gap per row (fraction, null for best/missing)
  function rankVsBest(rows, get, lowerBetter = false) {
    let bi = -1;
    rows.forEach((r, i) => { const v = get(r); if (v == null) return; if (bi < 0 || (lowerBetter ? v < get(rows[bi]) : v > get(rows[bi]))) bi = i; });
    const bestV = bi >= 0 ? get(rows[bi]) : null;
    const gap = rows.map((r, i) => { const v = get(r); if (i === bi || v == null || bestV == null || bestV === 0) return null; return (v - bestV) / bestV; });
    return { best: bi, gap };
  }
  const AR_DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  const dow = (dateStr) => new Date(dateStr + 'T00:00:00').getDay();
  const fmtLocal = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const daysBack = (dateStr, n) => { const d = new Date(dateStr + 'T00:00:00'); d.setDate(d.getDate() - n); return fmtLocal(d); };
  // average revenue of the same weekday over the last n weeks (excludes the date itself); null when fewer than 2 data points
  function sameWeekdayAvg(daily, dateStr, n = 4) {
    const map = {}; daily.forEach(x => { map[x.d] = x.revenue; });
    const vals = [];
    for (let w = 1; w <= n; w++) { const v = map[daysBack(dateStr, 7 * w)]; if (typeof v === 'number' && v > 0) vals.push(v); }
    if (vals.length < 2) return null;
    return { avg: vals.reduce((s, v) => s + v, 0) / vals.length, n: vals.length, weekday: AR_DAYS[dow(dateStr)] };
  }
  // sum of last 7 days vs the 7 before; null when either side has no data
  function wowDelta(daily, dateStr) {
    const map = {}; daily.forEach(x => { map[x.d] = x.revenue; });
    let cur = 0, prev = 0, cn = 0, pn = 0;
    for (let i = 0; i < 7; i++) { const v = map[daysBack(dateStr, i)]; if (typeof v === 'number' && v > 0) { cur += v; cn++; } }
    for (let i = 7; i < 14; i++) { const v = map[daysBack(dateStr, i)]; if (typeof v === 'number' && v > 0) { prev += v; pn++; } }
    if (!cn || !pn) return null;
    return { delta: (cur - prev) / prev, cur, prev };
  }
  // cash-flow outlook: expected COD receivables vs open supplier payables, per currency
  function cashOutlook(codRows, poRows) {
    const agg = (rows, get) => { const m = {}; rows.forEach(r => { const c = r.currency || 'EGP'; m[c] = (m[c] || 0) + (get(r) || 0); }); return m; };
    const cod = agg(codRows, r => r.total), po = agg(poRows, r => r.total);
    const curs = [...new Set([...Object.keys(cod), ...Object.keys(po)])];
    return curs.map(c => ({ currency: c, receivable: cod[c] || 0, payable: po[c] || 0, net: (cod[c] || 0) - (po[c] || 0) }));
  }
  return { div, normMetrics, rankVsBest, sameWeekdayAvg, wowDelta, AR_DAYS, daysBack, cashOutlook };
});
