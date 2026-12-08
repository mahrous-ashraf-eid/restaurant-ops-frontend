// DEMO stub receiver for the Nour El Bahr cost-control app (contract v1.1).
// Stands in for the real hosted cost-control app until hosting exists.
// Validates X-FH-Key, dedups by event_id, aggregates a per-branch summary.
// Usage: FH_SHARED_KEY=<مفتاح-تجريبي> node scripts/fh-stub-receiver.mjs [port]
import express from 'express';

const PORT = Number(process.argv[2] || process.env.FH_STUB_PORT || 4700);
const KEY = process.env.FH_SHARED_KEY || (console.error('FH_SHARED_KEY مطلوب'), process.exit(2));
const app = express();
app.use(express.json({ limit: '1mb' }));

const events = new Map(); // event_id -> event

app.post('/api/events/sale', (req, res) => {
  if ((req.headers['x-fh-key'] || '') !== KEY) return res.status(401).json({ error: 'bad key' });
  const e = req.body || {};
  if (!e.event_id || !e.branch || !e.order_id || !e.status) return res.status(400).json({ error: 'missing fields' });
  if (events.has(e.event_id)) return res.json({ ok: true, duplicate: true });
  if (e.status === 'refunded' && ![...events.values()].some(x => x.order_id === e.order_id && x.status === 'paid')) {
    return res.status(200).json({ ok: true, ignored: 'refund without matching paid order' });
  }
  events.set(e.event_id, e);
  console.log(`[stub] ${e.status} ${e.branch} ${e.order_id} total=${e.total} items=${(e.items || []).length} demo=${e.demo === true}`);
  res.json({ ok: true, duplicate: false });
});

// shift labor-hours ingest (same shared key; deduped by shift_id; no cashier names)
const shifts = new Map(); // shift_id -> shift
app.post('/api/shifts/ingest', (req, res) => {
  if ((req.headers['x-fh-key'] || '') !== KEY) return res.status(401).json({ error: 'bad key' });
  const list = Array.isArray(req.body?.shifts) ? req.body.shifts : [];
  if (list.length > 500) return res.status(400).json({ error: 'max 500 shifts' });
  let added = 0;
  for (const sh of list) {
    if (!sh.shift_id || !sh.branch || !sh.opened_at) return res.status(400).json({ error: 'shift missing fields' });
    if (!shifts.has(sh.shift_id)) added++;
    shifts.set(sh.shift_id, { shift_id: sh.shift_id, branch: sh.branch, opened_at: sh.opened_at, worked_minutes: sh.worked_minutes });
  }
  console.log(`[stub] shifts ingest: ${list.length} received, ${added} new`);
  res.json({ ok: true, received: list.length, added });
});
app.get('/api/shifts/ingest', (req, res) => res.json({ note: 'DEMO stub receiver', shifts: [...shifts.values()] }));

app.get('/api/summary', (req, res) => {
  const { branch, days = 7 } = req.query;
  const since = Date.now() - Number(days) * 86400_000;
  const out = {};
  for (const e of events.values()) {
    if (branch && e.branch !== branch) continue;
    if (new Date(e.ts).getTime() < since) continue;
    const b = (out[e.branch] ||= { paid_count: 0, refund_count: 0, revenue: 0, refunds: 0, demo_events: 0 });
    if (e.demo) b.demo_events++;
    if (e.status === 'paid') { b.paid_count++; b.revenue += Number(e.total) || 0; }
    else { b.refund_count++; b.refunds += Number(e.total) || 0; }
  }
  res.json({ window_days: Number(days), branches: out, note: 'DEMO stub receiver - not the real cost-control app' });
});

app.get('/api/events', (req, res) => {
  const since = Number(req.query.since || 0);
  res.json([...events.values()].slice(since));
});

app.listen(PORT, () => console.log(`[stub] Nour El Bahr DEMO cost-control stub on :${PORT} (key from FH_SHARED_KEY env)`));
