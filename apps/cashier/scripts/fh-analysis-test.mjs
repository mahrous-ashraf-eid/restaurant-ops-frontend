// Unit tests for server/analysis.js — known inputs, expected outputs.
// Run: node scripts/fh-analysis-test.mjs
import { abcByRevenue, menuQuadrants, weekdayForecast, reorderCalc } from '../server/analysis.js';

let pass = 0, fail = 0;
const ok = (name, cond) => { if (cond) { pass++; } else { fail++; console.error('FAIL:', name); } };
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

// ---- ABC ----
// revenues: 800, 150, 50 (total 1000) → A, B, C
{
  const cls = abcByRevenue([{ revenueP: 800 }, { revenueP: 150 }, { revenueP: 50 }]);
  ok('abc 80/15/5', cls.join(',') === 'A,B,C');
}
// cumulative 90% after two items → the last item is in the 80-95% band = B
{
  const cls = abcByRevenue([{ revenueP: 500 }, { revenueP: 400 }, { revenueP: 100 }]);
  ok('abc 80-95 band is B', cls.join(',') === 'A,A,B');
}
// 5 equal items: the fifth starts at exactly 80% → B (band edge goes to B)
{
  const cls = abcByRevenue([{ revenueP: 100 }, { revenueP: 100 }, { revenueP: 100 }, { revenueP: 100 }, { revenueP: 100 }]);
  ok('abc equal split A,A,A,A,B', cls.join(',') === 'A,A,A,A,B');
}
// zero total → null classes
{
  const cls = abcByRevenue([{ revenueP: 0 }, { revenueP: 0 }]);
  ok('abc zero total → null', cls.every(c => c === null));
}
// single item → A
{
  const cls = abcByRevenue([{ revenueP: 42 }]);
  ok('abc single item A', cls[0] === 'A');
}

// ---- Menu quadrants ----
// 4 items, each fair share = 25%, threshold = 17.5%.
// qty total 100. item1 qty 40 (popular), margin/unit 20; item2 qty 40, margin/unit 5;
// item3 qty 10, margin/unit 30; item4 qty 10, margin/unit 2.
// pricedQty = 100, marginSum = 40*20+40*5+10*30+10*2 = 800+200+300+20 = 1320 → avg = 13.2/unit
// item1: popular, 20>=13.2 → star. item2: popular, 5<13.2 → plowhorse.
// item3: not popular, 30>=13.2 → puzzle. item4: not popular, 2<13.2 → dog.
{
  const items = [
    { qty: 40, marginP: 800 }, { qty: 40, marginP: 200 },
    { qty: 10, marginP: 300 }, { qty: 10, marginP: 20 },
  ];
  const { quadrants, inputs } = menuQuadrants(items);
  ok('quadrant star/plowhorse/puzzle/dog', quadrants.join(',') === 'star,plowhorse,puzzle,dog');
  ok('quadrant threshold = 0.7/4', near(inputs.popThresholdShare, 0.175));
  ok('quadrant avg margin 13.2', near(inputs.avgMarginPerUnitP, 13.2));
}
// no cost data → all unknown, no crash
{
  const { quadrants } = menuQuadrants([{ qty: 5, marginP: null }, { qty: 3, marginP: null }]);
  ok('quadrant no cost → unknown', quadrants.every(q => q === 'unknown'));
}
// empty list → nothing, no crash
{
  const { quadrants, inputs } = menuQuadrants([]);
  ok('quadrant empty', quadrants.length === 0 && inputs.totalQty === 0);
}
// zero qty item is unknown even with margin
{
  const { quadrants } = menuQuadrants([{ qty: 0, marginP: 100 }, { qty: 10, marginP: 100 }]);
  ok('quadrant zero qty unknown', quadrants[0] === 'unknown');
}
// mixed: some priced, some not
{
  const { quadrants } = menuQuadrants([{ qty: 10, marginP: 500 }, { qty: 10, marginP: null }]);
  ok('quadrant mixed', quadrants[1] === 'unknown' && quadrants[0] !== 'unknown');
}

// ---- Weekday forecast ----
// 2026-11-02, 09, 16, 23 are Mondays (getDay()===1). qty 10, 20, 30, 40 → avg 25.
{
  const series = [
    { date: '2026-11-02', qty: 10 }, { date: '2026-11-09', qty: 20 },
    { date: '2026-11-16', qty: 30 }, { date: '2026-11-23', qty: 40 },
    { date: '2026-11-24', qty: 999 }, // Tuesday — must be ignored
  ];
  const f = weekdayForecast(series, 1);
  ok('forecast avg of 4 mondays = 25', near(f.forecast, 25));
  ok('forecast not low confidence', f.lowConfidence === false && f.points === 4);
}
// only 2 points → low confidence but still returns the mean
{
  const f = weekdayForecast([{ date: '2026-11-09', qty: 10 }, { date: '2026-11-16', qty: 30 }], 1);
  ok('forecast 2 points low confidence', f.lowConfidence === true && near(f.forecast, 20));
}
// no matching weekday → null forecast
{
  const f = weekdayForecast([{ date: '2026-11-24', qty: 10 }], 1);
  ok('forecast no match → null', f.forecast === null && f.points === 0);
}
// window keeps only the last 4 occurrences
{
  const series = [
    { date: '2026-10-05', qty: 100 }, { date: '2026-10-12', qty: 100 },
    { date: '2026-10-19', qty: 10 }, { date: '2026-10-26', qty: 10 },
    { date: '2026-11-02', qty: 10 }, { date: '2026-11-09', qty: 10 },
  ];
  const f = weekdayForecast(series, 1);
  ok('forecast window=4 keeps recent', near(f.forecast, 10) && f.points === 4);
}
// fractional kg quantities average correctly
{
  const f = weekdayForecast([{ date: '2026-11-16', qty: 2.5 }, { date: '2026-11-09', qty: 3.5 }, { date: '2026-11-23', qty: 3 }], 1);
  ok('forecast fractional kg', near(f.forecast, 3) && f.lowConfidence === false);
}


// ---- Reorder point ----
// 28 kg over 28 days = 1 kg/day; lead 1, safety 0.5 → reorder 1.5; cycle 2 → par 2.5.
// onHand 1.0 <= 1.5 → suggest 1.5 kg.
{
  const r = reorderCalc({ totalQtySold: 28, periodDays: 28, leadDays: 1, cycleDays: 2, safetyStock: 0.5, onHand: 1.0 });
  ok('reorder avg 1/day', near(r.avgDailyUsage, 1));
  ok('reorder point 1.5', near(r.reorderPoint, 1.5));
  ok('reorder par 2.5', near(r.par, 2.5));
  ok('reorder suggests 1.5', near(r.suggestOrder, 1.5));
}
// above the point → no suggestion
{
  const r = reorderCalc({ totalQtySold: 28, periodDays: 28, leadDays: 1, cycleDays: 2, safetyStock: 0.5, onHand: 3 });
  ok('reorder above point → null', r.suggestOrder === null);
}
// no sales → all null, no crash
{
  const r = reorderCalc({ totalQtySold: 0, periodDays: 28, onHand: 5 });
  ok('reorder no sales → null', r.reorderPoint === null && r.suggestOrder === null);
}
// fractional kg suggestion rounds to 2dp
{
  const r = reorderCalc({ totalQtySold: 10.5, periodDays: 7, leadDays: 1, cycleDays: 1, safetyStock: 0, onHand: 0.4 });
  ok('reorder fractional', near(r.avgDailyUsage, 1.5) && near(r.suggestOrder, 1.1));
}
// onHand unknown → no suggestion but point computed
{
  const r = reorderCalc({ totalQtySold: 14, periodDays: 7, leadDays: 2, safetyStock: 1, onHand: undefined });
  ok('reorder unknown stock', near(r.reorderPoint, 5) && r.suggestOrder === null);
}

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
