// Warehouse feed consumer (contract warehouse-0.1-demo, read-only).
// The central warehouse is a separate app; we poll GET /api/stock with a
// consumer key from env and cache it. When the warehouse is unreachable or
// not configured, the app shows a clear "not linked" state — never zeros.
// Key config: FH_WAREHOUSE_URL + FH_WAREHOUSE_KEY (never hard-coded).
// Poll cadence: contract allows at most once a minute (FH_WAREHOUSE_POLL_MS
// overrides for tests only).

const POLL_MS = Number(process.env.FH_WAREHOUSE_POLL_MS) || 60_000;

let cache = { linked: false, reason: 'not_configured', checked_at: null, data: null };
let timer = null;

export function warehouseState() { return cache; }

async function poll() {
  const url = process.env.FH_WAREHOUSE_URL;
  const key = process.env.FH_WAREHOUSE_KEY;
  if (!url || !key) { cache = { linked: false, reason: 'not_configured', checked_at: new Date().toISOString(), data: null }; return; }
  try {
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), 8000);
    const res = await fetch(url.replace(/\/$/, '') + '/api/feed', {
      headers: { 'x-fh-key': key },
      signal: ctl.signal,
    });
    clearTimeout(to);
    if (res.status === 401 || res.status === 403) {
      cache = { linked: false, reason: 'bad_key', checked_at: new Date().toISOString(), data: null };
      return;
    }
    if (!res.ok) throw new Error('warehouse ' + res.status);
    const raw = await res.json();
    // real warehouse feed shape: { source, demo, generated, central: { items, total_value } }
    // (the old local mock answered at /api/stock with { items } at top level)
    const items = raw?.central?.items || raw?.items || [];
    const total = raw?.central?.total_value ?? raw?.total_value ?? null;
    cache = { linked: true, reason: null, checked_at: new Date().toISOString(),
      data: { items, total_value: total, generated: raw?.generated || null, demo: raw?.demo !== false } };
  } catch (e) {
    cache = { linked: false, reason: 'unreachable', checked_at: new Date().toISOString(), data: null };
  }
}

export function startWarehousePolling() {
  poll().catch(() => {});
  if (timer) clearInterval(timer);
  timer = setInterval(() => poll().catch(() => {}), POLL_MS);
  timer.unref?.();
}
