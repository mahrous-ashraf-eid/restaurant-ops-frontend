import crypto from 'crypto';
import { getSetting } from './db.js';
// Push paid / refunded / waste sale events to the accounting ledger (دفتر الحسابات).
// Same outbox the cost app uses (fh_events), tracked separately in acc_sent so a slow
// ledger never blocks the cost feed. Off unless ACC_URL is set. Key comes from env only.
export const ACC_URL = process.env.ACC_URL || '';
// المفتاح من البيئة أو من إعدادات الكاشير (بيتولّد مرة واحدة لكل تنصيب في launcher)، مش من الكود.
const accKey = () => process.env.ACC_FEED_KEY || getSetting('acc_feed_key') || '';

export function ensureAccTable(db) {
  db.prepare(`CREATE TABLE IF NOT EXISTS acc_sent (
    event_id TEXT PRIMARY KEY, sent_at TEXT, attempts INTEGER DEFAULT 0, last_error TEXT, next_attempt_at TEXT)`).run();
}

export async function pushToAccounting({ db, url = ACC_URL, key = null, fetchImpl = fetch, limit = 20 } = {}) {
  if (!key) key = accKey();
  if (!url) return { skipped: true, reason: 'no ACC_URL' };
  if (!key) return { skipped: true, reason: 'no ACC_FEED_KEY' };
  ensureAccTable(db);
  const rows = db.prepare(`SELECT e.event_id, e.payload, COALESCE(a.attempts,0) AS attempts
    FROM fh_events e LEFT JOIN acc_sent a ON a.event_id = e.event_id
    WHERE a.sent_at IS NULL AND (a.next_attempt_at IS NULL OR a.next_attempt_at <= datetime('now','localtime'))
    ORDER BY e.created_at LIMIT ?`).all(limit);
  const results = [];
  for (const ev of rows) {
    let err = null;
    try {
      const r = await fetchImpl(`${url.replace(/\/$/, '')}/api/events/sale`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-FH-Key': key },
        body: ev.payload,
        signal: AbortSignal.timeout(5000),
      });
      if (r.ok) {
        db.prepare(`INSERT INTO acc_sent (event_id, sent_at, attempts) VALUES (?, datetime('now','localtime'), ?)
          ON CONFLICT(event_id) DO UPDATE SET sent_at = datetime('now','localtime'), attempts = attempts + 1, last_error = NULL`).run(ev.event_id, ev.attempts + 1);
        results.push({ event_id: ev.event_id, ok: true });
        continue;
      }
      err = `HTTP ${r.status}`;
    } catch (e) { err = String(e.message || e).slice(0, 200); }
    const wait = Math.min(15 * 2 ** Math.min(ev.attempts, 8), 1800);
    db.prepare(`INSERT INTO acc_sent (event_id, attempts, last_error, next_attempt_at) VALUES (?, 1, ?, datetime('now','localtime', ?))
      ON CONFLICT(event_id) DO UPDATE SET attempts = attempts + 1, last_error = excluded.last_error, next_attempt_at = excluded.next_attempt_at`).run(ev.event_id, err, `+${wait} seconds`);
    results.push({ event_id: ev.event_id, ok: false, error: err });
  }
  return { results };
}

// ---- customer collections (تحصيل آجل) ----
// A settlement at the till is cash the customer hands over to clear credit. The ledger needs it as a
// customer receipt (debit cash/wallet, credit the customer's account 1305) or the debt never drops there.
// Its own outbox on purpose: the cost app must never see a collection counted as a sale.
export const COLLECT_PAY_TO = { cash: 'cash', vodafone_cash: 'wallet', instapay: 'wallet' };

export function ensureCollectionTable(db) {
  db.prepare(`CREATE TABLE IF NOT EXISTS acc_collections (
    event_id TEXT PRIMARY KEY, payload TEXT NOT NULL, sent INTEGER NOT NULL DEFAULT 0,
    attempts INTEGER NOT NULL DEFAULT 0, last_error TEXT, next_attempt_at TEXT,
    created_at TEXT DEFAULT (datetime('now','localtime')), sent_at TEXT)`).run();
}

export function enqueueCollection(db, { customer, amount, method, branch, ref } = {}) {
  ensureCollectionTable(db);
  const name = String(customer || '').trim().slice(0, 80);
  const amt = Number(amount);
  if (!name || !(amt > 0)) return null; // no customer name = nothing the ledger could post against
  const day = db.prepare("SELECT date('now','localtime') AS d").get().d;
  const eventId = `collect-${branch || 'fh'}-${crypto.randomUUID()}`;
  const payload = {
    event_id: eventId,
    source: 'cashier',
    branch,
    customer: name, // name only, never phone or address
    amount: Math.round(amt * 100) / 100,
    paid_to: COLLECT_PAY_TO[String(method || 'cash')] || 'cash',
    day,
    ref: String(ref || '').slice(0, 40),
  };
  db.prepare('INSERT INTO acc_collections (event_id, payload) VALUES (?,?)').run(eventId, JSON.stringify(payload));
  return eventId;
}

export async function pushCollectionsToAccounting({ db, url = ACC_URL, key = null, fetchImpl = fetch, limit = 20 } = {}) {
  if (!key) key = accKey();
  if (!url) return { skipped: true, reason: 'no ACC_URL' };
  if (!key) return { skipped: true, reason: 'no ACC_FEED_KEY' };
  ensureCollectionTable(db);
  const rows = db.prepare(`SELECT event_id, payload, attempts FROM acc_collections
    WHERE sent = 0 AND (next_attempt_at IS NULL OR next_attempt_at <= datetime('now','localtime'))
    ORDER BY created_at LIMIT ?`).all(limit);
  const results = [];
  for (const ev of rows) {
    try {
      const r = await fetchImpl(`${url.replace(/\/$/, '')}/api/events/customer-receipt`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-FH-Key': key, 'x-idempotency-key': ev.event_id },
        body: ev.payload,
        signal: AbortSignal.timeout(5000),
      });
      if (r.ok) {
        db.prepare("UPDATE acc_collections SET sent = 1, attempts = attempts + 1, last_error = NULL, sent_at = datetime('now','localtime') WHERE event_id = ?").run(ev.event_id);
        results.push({ event_id: ev.event_id, ok: true });
        continue;
      }
      const wait = Math.min(15 * 2 ** Math.min(ev.attempts, 8), 1800);
      db.prepare('UPDATE acc_collections SET attempts = attempts + 1, last_error = ?, next_attempt_at = datetime(\'now\',\'localtime\', ?) WHERE event_id = ?')
        .run(`HTTP ${r.status}`, `+${wait} seconds`, ev.event_id);
      results.push({ event_id: ev.event_id, ok: false, error: `HTTP ${r.status}` });
    } catch (e) {
      const wait = Math.min(15 * 2 ** Math.min(ev.attempts, 8), 1800);
      db.prepare('UPDATE acc_collections SET attempts = attempts + 1, last_error = ?, next_attempt_at = datetime(\'now\',\'localtime\', ?) WHERE event_id = ?')
        .run(String(e.message || e).slice(0, 200), `+${wait} seconds`, ev.event_id);
      results.push({ event_id: ev.event_id, ok: false, error: String(e.message || e).slice(0, 200) });
    }
  }
  return { results };
}
