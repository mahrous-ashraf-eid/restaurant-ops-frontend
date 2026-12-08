// Analysis core (research slice: menu engineering + ABC + weekday forecast).
// Pure functions, no DB, no mutation — suggestions only, never changes prices/orders/stock.
// Money values are integer piastres; quantities are floats (kg of fish allowed).
// Methods: Kasavana-Smith menu engineering (popularity threshold = 0.7/N of sales mix,
// weighted average margin per portion) and ABC 80/15/5 by revenue; weekday forecast =
// average of the last `window` occurrences of the same weekday.

// ---------- ABC classification by revenue ----------
// items: [{ qty, revenueP }]. Returns array parallel to input with cls 'A'|'B'|'C'|null.
// null when total revenue is 0 (nothing to classify — UI shows "لا توجد بيانات").
export function abcByRevenue(items) {
  const total = items.reduce((s, it) => s + (it.revenueP || 0), 0);
  if (total <= 0) return items.map(() => null);
  // rank by revenue desc, then walk cumulative shares on ranked order
  const order = items.map((it, i) => i).sort((a, b) => (items[b].revenueP || 0) - (items[a].revenueP || 0));
  const out = new Array(items.length).fill('C');
  let cum = 0;
  for (const idx of order) {
    const shareBefore = cum / total;
    cum += items[idx].revenueP || 0;
    // A = first 80% of revenue, B = next 15%, C = last 5%
    out[idx] = shareBefore < 0.8 ? 'A' : shareBefore < 0.95 ? 'B' : 'C';
  }
  return out;
}

// ---------- Menu engineering quadrant (Kasavana & Smith) ----------
// items: [{ qty, revenueP, marginP|null }] — marginP null means cost unknown.
// Popularity: item share of total qty >= 70% of the fair share (1/N).
// Profitability: item margin per unit >= weighted average margin per unit
//   (total margin / total qty over items with known cost).
// Returns { quadrants: parallel array of 'star'|'plowhorse'|'puzzle'|'dog'|'unknown',
//           inputs: { nPriced, totalQty, popThresholdShare, avgMarginPerUnitP } }
export function menuQuadrants(items) {
  const totalQty = items.reduce((s, it) => s + (it.qty || 0), 0);
  const priced = items.filter(it => it.marginP !== null && it.marginP !== undefined && it.qty > 0);
  const nPriced = priced.length;
  const marginSum = priced.reduce((s, it) => s + it.marginP, 0);
  const pricedQty = priced.reduce((s, it) => s + it.qty, 0);
  const avgMarginPerUnitP = pricedQty > 0 ? marginSum / pricedQty : 0;
  const popThresholdShare = totalQty > 0 && items.length > 0 ? 0.7 / items.length : 0;
  const quadrants = items.map(it => {
    if (it.marginP === null || it.marginP === undefined || it.qty <= 0 || totalQty <= 0) return 'unknown';
    const popular = it.qty / totalQty >= popThresholdShare;
    const profitable = it.marginP / it.qty >= avgMarginPerUnitP;
    if (popular && profitable) return 'star';
    if (popular && !profitable) return 'plowhorse';
    if (!popular && profitable) return 'puzzle';
    return 'dog';
  });
  return {
    quadrants,
    inputs: {
      nItems: items.length, nPriced, totalQty,
      popThresholdShare, avgMarginPerUnitP,
    },
  };
}

// ---------- Same-weekday forecast ----------
// series: [{ date: 'YYYY-MM-DD', qty }] (local dates, any order).
// targetDow: 0..6 (JS getDay, 0 = Sunday).
// Returns { forecast, points, lowConfidence, usedDates } — forecast is the mean
// of the last `window` (default 4) occurrences of that weekday; null if none.
// lowConfidence when points < minPoints (default 3) — UI must label it ضعيف.
export function weekdayForecast(series, targetDow, { window = 4, minPoints = 3 } = {}) {
  const matches = series
    .filter(r => Number.isFinite(r.qty) && new Date(r.date + 'T12:00:00').getDay() === targetDow)
    .sort((a, b) => a.date < b.date ? -1 : 1)
    .slice(-window);
  if (matches.length === 0) return { forecast: null, points: 0, lowConfidence: true, usedDates: [] };
  const forecast = matches.reduce((s, r) => s + r.qty, 0) / matches.length;
  return {
    forecast,
    points: matches.length,
    lowConfidence: matches.length < minPoints,
    usedDates: matches.map(m => m.date),
  };
}

// ---------- Par level / reorder point (advisory) ----------
// avgDailyUsage = totalQtySold / periodDays (plain average — same basis as the sources).
// reorderPoint = avgDailyUsage × leadDays + safetyStock (safety in the item's unit).
// par = avgDailyUsage × cycleDays + safetyStock. Suggestion: order up to par when
// onHand <= reorderPoint. Returns null suggestion when there is no usage data.
export function reorderCalc({ totalQtySold, periodDays, leadDays = 1, cycleDays = 2, safetyStock = 0, onHand }) {
  if (!Number.isFinite(totalQtySold) || totalQtySold <= 0 || periodDays <= 0) {
    return { avgDailyUsage: 0, reorderPoint: null, par: null, suggestOrder: null };
  }
  const avgDailyUsage = totalQtySold / periodDays;
  const reorderPoint = avgDailyUsage * leadDays + safetyStock;
  const par = avgDailyUsage * cycleDays + safetyStock;
  const suggestOrder = Number.isFinite(onHand) && onHand <= reorderPoint
    ? Math.max(0, Math.round((par - onHand) * 100) / 100)
    : null;
  return {
    avgDailyUsage: Math.round(avgDailyUsage * 1000) / 1000,
    reorderPoint: Math.round(reorderPoint * 1000) / 1000,
    par: Math.round(par * 1000) / 1000,
    suggestOrder,
  };
}
