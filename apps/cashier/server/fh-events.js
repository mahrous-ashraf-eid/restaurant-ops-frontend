import crypto from 'crypto';
import { db, getSetting } from './db.js';
import { pushDeliveryStatsTick } from './fh-contract12.js';
import { pushToAccounting, pushCollectionsToAccounting } from './fh-acc.js';
import { costUrl, costKey } from './fh-target.js';

// Nour El Bahr contract v1.1 client (cashier side).
// Every paid sale and every refund enqueues a sale event here; a background
// dispatcher pushes pending events to the cost-control app with retry.
// Until real hosting exists, FH_COST_URL points at the local demo stub
// receiver (scripts/fh-stub-receiver.mjs) — clearly a demo stand-in.
// The shared key comes from the FH_SHARED_KEY env var, never from client code.

// v3.84: العنوان والمفتاح من المصدر المعلن (env → إعداد → افتراضي) مش من متغير
// بيئة اللانشر لوحده — وإلا كل حدث كان بيقف في الطابور بسكوت لما اللانشر ما يشغّلش.
export const FH_COST_URL = costUrl();
const FH_KEY = costKey();
// demo flag per event (cost app stores it): the public demo restaurant (4600)
// sends FH_EVENTS_DEMO=false -> demo:false (its sales are the demo restaurant's
// REAL business records); test rigs keep the default demo:true.
const DEMO_FLAG = process.env.FH_EVENTS_DEMO !== 'false';
// FH_EXTRA_PUSHES=0 disables non-sale pushes (shifts/delivery-stats/menu-snapshot)
// for targets that only accept /api/events/sale.
const EXTRA_PUSHES = process.env.FH_EXTRA_PUSHES !== '0';

export function enqueueSaleEvent(order, status, itemsOverride = null, totalOverride = null, paymentOverride = null, extras = null) {
  // order: loadOrder() shape (items have qty/unit_price; payments recorded).
  // refunds pass the returned lines + refund total, per contract v1.1
  // (second event, new event_id, same order_id, status refunded).
  const eventId = `cashier-${order.branch}-${crypto.randomUUID()}`;
  const srcItems = itemsOverride || order.items;
  const total = totalOverride != null ? totalOverride : order.total;
  let paysArr;
  if (status === 'waste') {
    // waste is not a sale: no payment lines, the value travels in total + reason
    paysArr = [];
  } else if (paymentOverride != null) {
    // refund event: the refund itself, with its refund method, sums to the refund total
    paysArr = [{ method: paymentOverride, amount: total }];
  } else {
    const pays = (order.payments || []).filter(p => !String(p.method).startsWith('refund_'));
    paysArr = pays.map(p => ({ method: p.method, amount: p.amount, ...(p.method === 'deferred' && order.customer_name ? { customer: String(order.customer_name).slice(0, 80) } : {}) })); // name only, never phone/address, so the ledger can keep the customer's account
    // loyalty points redeemed count toward the total so payments[] always sums to it
    const redeem = Number(order.points_redeemed || 0);
    if (redeem > 0) paysArr.push({ method: 'loyalty_points', amount: redeem });
  }
  const mainPay = status === 'waste' ? null : (paymentOverride || (paysArr.length ? paysArr.reduce((a, b) => (Number(b.amount) > Number(a.amount) ? b : a)).method : 'cash'));
  const payload = {
    event_id: eventId,
    source: 'cashier',
    branch: order.branch,
    order_id: order.receipt_no,
    ts: new Date().toISOString(),
    items: srcItems.map(it => ({
      // contract v1.1: sku = the ordering-store product ID as string — the
      // same id the per-branch menu snapshot carries. The legacy sku column
      // (imported menus) is only a fallback for items without a product.
      sku: String(it.product_id ?? it.sku ?? ''),
      // branch slug per item: cost maps sku -> recipe per branch (item ids
      // differ between branches); the event's top-level branch stays too
      branch: order.branch,
      name: it.name,
      qty: it.qty,
      unit_price: it.unit_price,
      // v3.37: السطر ده اتسجل من غير تكلفة → التغطية في التكاليف والمالك والهب تقول «غير متاحة»
      cost_missing: it.cost_missing ? 1 : 0,
      // cooking-method modifiers (contract addition): fixed codes, price never
      // changes. The free-text note of a 'special' stays in the cashier per the
      // contract — only the code is sent. Unknown codes are accepted.
      ...(it.cook_method ? { modifiers: [{ code: it.cook_method }] } : {}),
    })),
    captain_name: order.captain_name || null,
    // v3.95: خصم الفاتورة اللي بيتبعت للمستلم لازم يشمل خصم البنود كمان.
    // قبل كده كان بيبعت discount_amount (خصم الفاتورة بس)، فأي فاتورة فيها خصم صنف كانت بتوصل
    // ببنود بسعرها قبل الخصم و«total» بعد الخصم — التكاليف بترفضها 400 نهائي، والحدث يفضل
    // معلّق للأبد (perm_failed) وتقفيلة اليوم تقف. القياس: فاتورة ١٦٠ بخصم ٢٠ اتبعتت discount:0.
    // v3.95b: الفورمولا اللي المستلم بيتحقق بيها هي total = sum(items) - discount + delivery_fee (+ pack_fee + service).
    // أسعار البنود شاملة الضريبة أصلاً، فالضريبة مش بتتخصم هنا — الحسبة القديمة كانت بتخصمها فتبعت خصم وهمي
    // (فاتورة ٣٦٥ من غير أي خصم كانت بتتبعت discount:44.82) والمستلم يرفضها 400.
    discount: (() => {
      if (status === 'waste') return 0;
      const itemsSum = srcItems.reduce((a, it) => a + (Number(it.qty) || 0) * (Number(it.unit_price) || 0), 0);
      const orderTotal = Number(order.total) || 0;
      const k = orderTotal > 0 ? Math.min(1, (Number(total) || 0) / orderTotal) : 0;
      const nonItems = (Number(order.service_amount) || 0) * k + (Number(order.delivery_fee) || 0);
      const d = Math.round((itemsSum + nonItems - (Number(total) || 0)) * 100) / 100;
      return d > 0 ? d : 0;
    })(),
    // tax and service exactly as the bill charged them (the ledger posts these, it does not recompute). A refund carries its share of the order.
    ...(status === 'waste' ? {} : (() => { const ot = Number(order.total) || 0, k = ot > 0 ? Math.min(1, Number(total) / ot) : 0, r2 = (n) => Math.round(n * 100) / 100; return { vat: r2((Number(order.vat_amount) || 0) * k), service: r2((Number(order.service_amount) || 0) * k), vat_rate: Number(order.vat_rate) || 0 }; })()),
    total,
    payment: mainPay,
    payments: paysArr,
    status,
    // optional contract v1.1 fields (consumers ignore unknown fields);
    // customer phone/address NEVER leave this DB
    // contract v1.1 order_type allows dine_in|takeaway|delivery only; the
    // cashier also has 'retail' (walk-in counter sale), mapped to 'takeaway'
    // with the original kept in order_type_raw (consumers ignore unknown fields)
    order_type: order.order_type === 'retail' ? 'takeaway' : order.order_type,
    ...(order.order_type === 'retail' ? { order_type_raw: 'retail' } : {}),
    ...(order.order_type === 'delivery' ? {
      delivery_fee: Number(order.delivery_fee) || 0,
      rider_id: order.driver_id || null,
      zone: order.zone || null
    } : {}),
    ...(extras?.is_new_customer !== undefined ? { is_new_customer: !!extras.is_new_customer } : {}),
    // refund only: false = food was already prepared (cost app records waste, no stock back); true = not prepared
    ...(status === 'refunded' && extras?.restock !== undefined ? { restock: !!extras.restock } : {}),
    ...(status === 'waste' && extras?.waste_reason ? { waste_reason: String(extras.waste_reason).slice(0, 120) } : {}),
    demo: DEMO_FLAG
  };
  db.prepare('INSERT INTO fh_events (event_id, ts, branch, order_id, status, payload) VALUES (?,?,?,?,?,?)')
    .run(eventId, payload.ts, order.branch, order.receipt_no, status, JSON.stringify(payload));
  return eventId;
}

// offline-sync polish: per-event backoff. When the cost app is unreachable the
// outbox used to retry every 15s forever; now each failed event waits
// min(15 * 2^attempts, 30min) before its next try, so an offline branch drains
// smoothly on reconnect instead of hammering a dead endpoint.
try { db.prepare('ALTER TABLE fh_events ADD COLUMN next_attempt_at TEXT').run(); } catch {}
// v3.74: خطأ 4xx فشل دائم — بيتعلّم على الصف وبيتوقف عن الإعادة لحد ما حد يصلحه ويضغط «أعد المحاولة».
try { db.prepare('ALTER TABLE fh_events ADD COLUMN perm_failed INTEGER NOT NULL DEFAULT 0').run(); } catch {}

// widen the status CHECK for the waste decision event (rebuild; SQLite can't alter CHECK)
{
  const tblSql = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='fh_events'").get()?.sql || '';
  if (tblSql.includes("'refunded'") && !tblSql.includes("'waste'")) {
    const rebuild = db.transaction(() => {
      db.exec(`CREATE TABLE fh_events_mig (
        event_id TEXT PRIMARY KEY, ts TEXT NOT NULL, branch TEXT NOT NULL, order_id TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('paid','refunded','waste')), payload TEXT NOT NULL,
        sent INTEGER DEFAULT 0, attempts INTEGER DEFAULT 0, last_error TEXT,
        created_at TEXT DEFAULT (datetime('now','localtime')), sent_at TEXT, next_attempt_at TEXT)`);
      db.exec(`INSERT INTO fh_events_mig (event_id, ts, branch, order_id, status, payload, sent, attempts, last_error, created_at, sent_at, next_attempt_at)
        SELECT event_id, ts, branch, order_id, status, payload, sent, attempts, last_error, created_at, sent_at,
          ${tblSql.includes('next_attempt_at') ? 'next_attempt_at' : 'NULL'} FROM fh_events`);
      db.exec('DROP TABLE fh_events');
      db.exec('ALTER TABLE fh_events_mig RENAME TO fh_events');
    });
    rebuild();
  }
}

// last contact with the cost app, surfaced via /api/integrations/status
let lastContact = { ok_at: null, fail_at: null, error: null };
export function outboxHealth() {
  const row = db.prepare(`SELECT COUNT(*) AS pending,
    MIN(created_at) AS oldest_pending_at,
    MAX(last_error) AS last_error,
    SUM(CASE WHEN COALESCE(perm_failed,0)=1 THEN 1 ELSE 0 END) AS failed_permanent
    FROM fh_events WHERE sent = 0`).get();
  const perm = db.prepare("SELECT order_id, status, last_error FROM fh_events WHERE sent = 0 AND COALESCE(perm_failed,0)=1 ORDER BY created_at LIMIT 10").all();
  return { pending: row.pending, failed_permanent: row.failed_permanent || 0, failed_rows: perm, oldest_pending_at: row.oldest_pending_at,
    last_error: row.last_error, last_ok_at: lastContact.ok_at, last_fail_at: lastContact.fail_at };
}

let dispatching = false;
export async function dispatchEvents() {
  if (dispatching) return { skipped: true };
  if (!FH_COST_URL) return { skipped: true, reason: 'no FH_COST_URL' };
  dispatching = true;
  const results = [];
  try {
    const pending = db.prepare("SELECT * FROM fh_events WHERE sent = 0 AND COALESCE(perm_failed,0)=0 AND (next_attempt_at IS NULL OR next_attempt_at <= datetime('now','localtime')) ORDER BY created_at LIMIT 20").all();
    for (const ev of pending) {
      try {
        const r = await fetch(`${FH_COST_URL.replace(/\/$/, '')}/api/events/sale`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-FH-Key': FH_KEY, 'x-idempotency-key': ev.event_id },
          body: ev.payload,
          signal: AbortSignal.timeout(5000)
        });
        if (r.ok) {
          db.prepare("UPDATE fh_events SET sent = 1, attempts = attempts + 1, last_error = NULL, sent_at = datetime('now','localtime') WHERE event_id = ?").run(ev.event_id);
          lastContact.ok_at = new Date().toISOString();
          results.push({ event_id: ev.event_id, ok: true, duplicate: (await r.json().catch(() => ({})))?.duplicate === true });
        } else {
          const wait = Math.min(15 * 2 ** Math.min(ev.attempts, 8), 1800);
          const perm = r.status >= 400 && r.status < 500;
          db.prepare("UPDATE fh_events SET attempts = attempts + 1, last_error = ?, next_attempt_at = datetime('now','localtime', ?), perm_failed = ? WHERE event_id = ?").run(`HTTP ${r.status}`, `+${wait} seconds`, perm ? 1 : 0, ev.event_id);
          lastContact.fail_at = new Date().toISOString(); lastContact.error = `HTTP ${r.status}`;
          results.push({ event_id: ev.event_id, ok: false, error: `HTTP ${r.status}` });
        }
      } catch (e) {
        const wait = Math.min(15 * 2 ** Math.min(ev.attempts, 8), 1800);
        db.prepare("UPDATE fh_events SET attempts = attempts + 1, last_error = ?, next_attempt_at = datetime('now','localtime', ?) WHERE event_id = ?").run(String(e.message || e).slice(0, 200), `+${wait} seconds`, ev.event_id);
        lastContact.fail_at = new Date().toISOString(); lastContact.error = String(e.message || e).slice(0, 200);
        results.push({ event_id: ev.event_id, ok: false, error: String(e.message || e) });
      }
    }
  } finally {
    dispatching = false;
  }
  return { results };
}

// ---- shift labor-hours push to the cost app ----
// Contract: POST {FH_COST_URL}/api/shifts/ingest, X-FH-Key header, body
// { demo: true, shifts: [{ shift_id, branch, opened_at, worked_minutes }] } (max 500).
// The cost app dedupes by shift_id, so re-pushing recent shifts is harmless and
// self-healing; no cashier names leave the cashier. Open shifts report minutes so far,
// closed shifts their final minutes.
// cost returns 422 {ok:0, rejected:n, rejected_items:[{id,reason}]} on partial rejects:
// valid items were processed, so the rejected ids must NOT be re-sent forever. We persist
// them here and skip them on later pushes; /api/integrations/status surfaces them and the
// owner can clear the list (after fixing the data) to push again.
db.prepare(`CREATE TABLE IF NOT EXISTS shift_push_rejects (
  shift_id INTEGER PRIMARY KEY, reason TEXT,
  rejected_at TEXT DEFAULT (datetime('now','localtime'))
)`).run();

export async function pushShifts() {
  if (!EXTRA_PUSHES) return { skipped: 'extra pushes disabled' };
  if (!FH_COST_URL) return { skipped: true, reason: 'no FH_COST_URL' };
  const rows = db.prepare(`SELECT id, branch, opened_at, closed_at, status FROM shifts
    WHERE (opened_at >= datetime('now','localtime','-7 days') OR closed_at >= datetime('now','localtime','-7 days'))
      AND id NOT IN (SELECT shift_id FROM shift_push_rejects)
    ORDER BY id LIMIT 500`).all();
  if (rows.length === 0) return { ok: true, pushed: 0 };
  const shifts = rows.map(r => ({
    shift_id: r.id,
    branch: r.branch,
    opened_at: r.opened_at,
    // v3.96 (R4): وردية مقفولة بتتحسب دقيقة واحدة على الأقل — قبل كده وردية قصيرة كانت بتطلع 0
    // فتكلفة العمالة التقديرية تطلع صفر رغم إن في وردية فعلية.
    worked_minutes: r.closed_at
      ? Math.max(1, Math.round((new Date(String(r.closed_at).replace(' ', 'T')) - new Date(String(r.opened_at).replace(' ', 'T'))) / 60000))
      : Math.max(0, Math.round((Date.now() - new Date(String(r.opened_at).replace(' ', 'T'))) / 60000))
  }));
  try {
    const r = await fetch(`${FH_COST_URL.replace(/\/$/, '')}/api/shifts/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-FH-Key': FH_KEY, 'x-idempotency-key': 'shifts-' + (shifts[0]?.shift_id || 'batch') },
      body: JSON.stringify({ demo: DEMO_FLAG, shifts }),
      signal: AbortSignal.timeout(5000)
    });
    const body = await r.json().catch(() => ({}));
    if (!r.ok || body.rejected > 0 || body.added > 0 || body.updated > 0) {
      console.log('[shifts-push]', r.status, JSON.stringify(body));
    }
    if (r.status === 422) {
      const items = Array.isArray(body.rejected_items) ? body.rejected_items : [];
      const ins = db.prepare('INSERT OR REPLACE INTO shift_push_rejects (shift_id, reason) VALUES (?,?)');
      for (const it of items) {
        if (it && it.id != null) ins.run(Number(it.id), String(it.reason || 'rejected').slice(0, 200));
      }
      return { ok: false, partial: true, rejected: body.rejected ?? items.length, rejected_items: items };
    }
    if (!r.ok) return { ok: false, error: `HTTP ${r.status}`, shifts: shifts.length, response: body };
    return { ok: true, pushed: shifts.length, response: body };
  } catch (e) {
    console.log('[shifts-push] error', String(e.message || e).slice(0, 200));
    return { ok: false, error: String(e.message || e).slice(0, 200) };
  }
}

export function startDispatcher() {
  // v3.74: الإقلاع نقطة إعادة محاولة نظيفة — الـbackoff المتصاعد كان بيأجّل الأحداث
  // اللي فشلت بخطأ دائم (400) لنص ساعة بعد ما السبب يتصلح.
  try { db.prepare('UPDATE fh_events SET next_attempt_at = NULL WHERE sent = 0').run(); } catch {}

  // retry loop: every 15s push pending events (offline-safe outbox pattern);
  // contract v1.2 delivery-stats push is gated to every 15 min internally
  const t = setInterval(() => { dispatchEvents().catch(() => {}); pushShifts().catch(() => {}); pushDeliveryStatsTick().catch(() => {}); pushToAccounting({ db }).catch(() => {}); pushCollectionsToAccounting({ db }).catch(() => {}); }, 15_000);
  t.unref?.();
  return t;
}
