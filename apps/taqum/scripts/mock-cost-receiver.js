'use strict';
// Mock of the cost app's receivers (contract v1.3): proves our outbound push works
// end-to-end in this sandbox until the real apps are hosted together.
const express = require('express');
const app = express();
app.use(express.json({ limit: '1mb' }));
const seen = new Set();
const KEY = process.env.FH_KEY || (console.error('FH_KEY مطلوب'), process.exit(2));

app.use((req, res, next) => {
  if ((req.headers['x-fh-key'] || '') !== KEY) return res.status(403).json({ error: 'bad_key' });
  next();
});
const SLUGS = new Set(['b1', 'b2', 'b3', 'b4', 'b5']); // cashier master slugs
app.post('/api/events/attendance', (req, res) => {
  const events = (req.body && req.body.events) || [];
  let dupes = 0, fresh = 0, rejected = 0;
  for (const e of events) {
    if (!SLUGS.has(e.branch)) { rejected++; continue; }
    if (seen.has(e.event_id)) { dupes++; continue; }
    seen.add(e.event_id); fresh++;
  }
  console.log(`[attendance] ${fresh} new, ${dupes} dupes, ${rejected} rejected`, events[0] || '');
  res.json({ ok: true, received: fresh, duplicates: dupes, rejected });
});
const laborPeriods = new Map(); // event_id -> row (dedupe); latest wins per branch|day
const laborByDay = new Map();
const SALES = { b1: 10000, 'b4': 8200, b2: 6100, b3: 5400, b5: 4900 }; // demo net revenue/day
app.post('/api/events/labor-cost', (req, res) => {
  let fresh = 0, dupes = 0, rejected = 0;
  for (const p of (req.body && req.body.periods) || []) {
    if (!SLUGS.has(p.branch)) { rejected++; continue; }
    const id = p.event_id || JSON.stringify(p);
    if (laborPeriods.has(id)) { dupes++; continue; }
    laborPeriods.set(id, p); fresh++;
    if (p.date) laborByDay.set(p.branch + '|' + p.date, p); // corrections replace
  }
  console.log(`[labor-cost] ${fresh} new, ${dupes} dupes, ${rejected} rejected`);
  res.json({ ok: true, received: fresh, duplicates: dupes, rejected });
});
app.get('/api/summary', (req, res) => {
  const byBranch = {};
  for (const p of laborByDay.values()) {
    const b = p.branch;
    byBranch[b] = byBranch[b] || { branch: b, cost: 0, hours: 0, overtime_hours: 0 };
    byBranch[b].cost += p.gross_cost || 0;
    byBranch[b].hours += p.hours || 0;
    byBranch[b].overtime_hours += p.overtime_hours || 0;
  }
  const rows = Object.values(byBranch).map(b => ({ ...b, revenue: SALES[b.branch] || 0, labor_pct: SALES[b.branch] ? Math.round(b.cost / SALES[b.branch] * 1000) / 10 : null }));
  const cost = rows.reduce((s, r) => s + r.cost, 0);
  const revenue = rows.reduce((s, r) => s + r.revenue, 0);
  res.json({
    labor: rows.length ? {
      cost: Math.round(cost * 100) / 100,
      hours: Math.round(rows.reduce((s, r) => s + r.hours, 0) * 10) / 10,
      overtime_hours: Math.round(rows.reduce((s, r) => s + r.overtime_hours, 0) * 10) / 10,
      labor_pct_of_sales: revenue ? Math.round(cost / revenue * 1000) / 10 : null,
      prime_cost: 4000 + cost, prime_cost_pct: revenue ? Math.round((4000 + cost) / revenue * 1000) / 10 : null,
      complete: false, // demo: COGS incomplete
      by_branch: rows,
    } : { complete: false, labor_pct_of_sales: null, by_branch: [] },
  });
});
app.listen(3999, () => console.log('mock cost receiver on :3999 (X-FH-Key:', KEY + ')'));
