import { db, getSetting, setSetting } from './db.js';
import { costUrl, costKey, costConfigError } from './fh-target.js';

// Nour El Bahr contract v1.2 client (cashier side), additive to v1.1.
// Two more pushes to the cost-control app, both behind X-FH-Key:
//   POST /api/events/delivery-stats  — per-branch daily zone/driver aggregates,
//     event_id ds-<branch>-<date> (server upserts by event_id), pushed every
//     15 min while a shift is open and once on shift close.
//     Privacy: driver_ref is a short code (R-01, R-02, ...) — names, phones
//     and addresses NEVER leave this database.
//   POST /api/events/menu-snapshot — versioned full menu; cashier is the menu
//     source of truth. menu_version bumps on every menu mutation and the push
//     is debounced so a burst of edits produces one snapshot.
// Consumers ignore unknown fields; demo flag always true.

const DEMO_FLAG = process.env.FH_EVENTS_DEMO !== 'false';
const EXTRA_PUSHES = process.env.FH_EXTRA_PUSHES !== '0';
// menu-snapshot held separately (coordinator decision): FH_PUSH_MENU=0 holds it
// even when the other extra pushes are on.
const PUSH_MENU = process.env.FH_PUSH_MENU !== '0';

const todayLocal = () => new Date().toLocaleDateString('sv');

// logOk: سطر النجاح بيتكتب برضه للدفعة اللي المالك بيسأل عنها (المنيو) — «مفيش
// سطر في اللوج» ما بقاش دليل إن الدفعة ما اتبعتتش. والدفعة اللي مش متظبطة بترجع
// ok:false بسبب مكتوب، مش {skipped} بتعدّي كنجاح.
async function postJson(path, body, tag, logOk = false, timeoutMs = 5000) {
  const cfg = costConfigError();
  if (cfg) { console.log(`[${tag}]`, cfg); return { ok: false, status: 0, error: cfg }; }
  try {
    const r = await fetch(`${costUrl()}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-FH-Key': costKey() },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs)
    });
    const resp = await r.json().catch(() => ({}));
    if (!r.ok || resp.rejected > 0 || resp.added > 0 || resp.updated > 0 || logOk) {
      console.log(`[${tag}]`, r.status, JSON.stringify(resp).slice(0, 300));
    }
    return { ok: r.ok, status: r.status, response: resp };
  } catch (e) {
    console.log(`[${tag}] error`, String(e.message || e).slice(0, 200));
    return { ok: false, error: String(e.message || e).slice(0, 200) };
  }
}

// ---- delivery stats ----

export function buildDeliveryStats(branch, date) {
  // paid-ish delivery orders created that local date in this branch (void/held
  // excluded; returned still counts as an order, per sales semantics). The cost
  // app's summary window is widened one day each side, so the local EET date is
  // what it expects on the `date` field and in event_id ds-<branch>-<date>.
  const rows = db.prepare(`
    SELECT o.id, o.zone, o.driver_id, o.total, o.delivery_fee, o.cod, o.eta_minutes,
           o.delivery_status, o.created_at, o.delivered_at,
           (julianday(o.delivered_at) - julianday(o.created_at)) * 1440.0 AS minutes
    FROM orders o
    WHERE o.branch = ? AND o.order_type = 'delivery' AND date(o.created_at) = date(?)
      AND o.status IN ('paid','partially_returned','returned')`).all(branch, date);
  const zoneEta = {};
  for (const z of db.prepare('SELECT name, eta_minutes FROM zones WHERE branch = ?').all(branch)) {
    zoneEta[z.name] = z.eta_minutes;
  }
  const zoneMap = {};
  const driverMap = {};
  for (const o of rows) {
    const zn = o.zone || 'غير محدد';
    const z = zoneMap[zn] || (zoneMap[zn] = { zone: zn, orders: 0, delivered: 0, failed: 0, on_time: 0, _mins: 0, fees_total: 0 });
    z.orders++;
    z.fees_total += Number(o.delivery_fee) || 0;
    const delivered = o.delivered_at != null || o.delivery_status === 'delivered';
    const failed = o.delivery_status === 'failed';
    if (delivered) {
      z.delivered++;
      z._mins += o.minutes != null ? Number(o.minutes) : 0;
      const eta = o.eta_minutes || zoneEta[zn] || 45;
      if (o.minutes != null && o.minutes <= eta) z.on_time++;
    }
    if (failed) z.failed++;

    if (o.driver_id != null) {
      const ref = `R-${String(o.driver_id).padStart(2, '0')}`;
      const d = driverMap[ref] || (driverMap[ref] = { driver_ref: ref, orders: 0, delivered: 0, _mins: 0, order_value: 0, cod_collected: 0, cod_returned: 0 });
      d.orders++;
      d.order_value += Number(o.total) || 0;
      if (delivered) {
        d.delivered++;
        d._mins += o.minutes != null ? Number(o.minutes) : 0;
        if (o.cod) d.cod_collected += Number(o.total) || 0;
      }
      if (failed && o.cod) d.cod_returned += Number(o.total) || 0;
    }
  }
  const zones = Object.values(zoneMap).map(z => ({
    zone: z.zone, orders: z.orders, delivered: z.delivered, failed: z.failed,
    on_time: z.on_time,
    avg_minutes: z.delivered ? Math.round((z._mins / z.delivered) * 10) / 10 : 0,
    fees_total: Math.round(z.fees_total * 100) / 100
  }));
  const drivers = Object.values(driverMap).map(d => ({
    driver_ref: d.driver_ref, orders: d.orders, delivered: d.delivered,
    avg_minutes: d.delivered ? Math.round((d._mins / d.delivered) * 10) / 10 : 0,
    order_value: Math.round(d.order_value * 100) / 100,
    cod_collected: Math.round(d.cod_collected * 100) / 100,
    cod_returned: Math.round(d.cod_returned * 100) / 100
  }));
  return { zones, drivers, orders: rows.length };
}

export async function pushDeliveryStats(branch, date = todayLocal()) {
  if (!EXTRA_PUSHES) return { skipped: 'extra pushes disabled' };
  const { zones, drivers } = buildDeliveryStats(branch, date);
  const body = {
    event_id: `ds-${branch}-${date}`,
    branch, date, zones, drivers, demo: DEMO_FLAG
  };
  return postJson('/api/events/delivery-stats', body, 'delivery-stats');
}

// every 15 min while any shift is open: push today's stats for its branches
let lastDsTick = 0;
export async function pushDeliveryStatsTick(force = false) {
  if (!EXTRA_PUSHES) return { skipped: 'extra pushes disabled' };
  if (!force && Date.now() - lastDsTick < 15 * 60 * 1000) return { skipped: true };
  lastDsTick = Date.now();
  const branches = db.prepare("SELECT DISTINCT branch FROM shifts WHERE status = 'open' AND branch != ''").all();
  const results = [];
  for (const b of branches) {
    results.push({ branch: b.branch, ...(await pushDeliveryStats(b.branch)) });
  }
  return { pushed: results.length, results };
}

// ---- menu snapshot ----

// ---- menu snapshot (per-branch contract) ----
// Each branch posts its OWN snapshot: { menu_version, branch, items: [{id,
// name, category, price}] } with id = that branch's product id. Each branch
// has its own version counter at cost; 409 means ours is not higher -> bump
// past theirs and retry.
export function getMenuVersion(branch) {
  if (branch) return Number(getSetting('menu_version_' + branch, '1')) || 1;
  return Number(getSetting('menu_version', '1')) || 1;
}

export const MENU_BRANCHES = ['b1', 'b2', 'b3', 'b4'];

export function buildMenuSnapshot(branch) {
  const BRANCH_AR = ['فرع ١', 'فرع ٢', 'فرع ٤', 'فرع ٣'];
  const cats = {};
  for (const c of db.prepare('SELECT id, name_ar FROM categories').all()) {
    let n = c.name_ar;
    const m = n.match(/^(.*) - ([^-]+)$/);
    if (m && BRANCH_AR.includes(m[2].trim())) n = m[1].trim();
    cats[c.id] = n;
  }
  const items = db.prepare('SELECT id, name_ar, category_id, price FROM products WHERE branch = ? ORDER BY id').all(branch)
    .map(p => ({ id: p.id, name: p.name_ar, category: cats[p.category_id] || null, price: p.price }));
  return { menu_version: getMenuVersion(branch), branch, generated_at: new Date().toISOString(), demo: DEMO_FLAG, items };
}

// نتيجة الدفعة بتتجمع لكل فرع، واللي مش عارف يتبعت بيقول ليه — مش {skipped} بيعدّي
// كنجاح. فرع من غير أصناف مايتحاولش أصلاً (التكاليف بترفض items[] فاضية بـ400).
export async function pushMenuSnapshot() {
  if (!EXTRA_PUSHES || !PUSH_MENU) return { ok: false, skipped: true, reason: 'menu push held (FH_EXTRA_PUSHES/FH_PUSH_MENU=0)', sent: 0, failed: 0, detail: 'menu push held by env', branches: {} };
  const branches = {}; const bad = []; let sent = 0;
  for (const b of MENU_BRANCHES) {
    if (!buildMenuSnapshot(b).items.length) { branches[b] = { ok: false, empty: true, error: 'empty_menu: no products in this branch' }; bad.push(b + ': empty_menu'); continue; }
    let res = null;
    for (let attempt = 0; attempt < 15; attempt++) {
      res = await postJson('/api/events/menu-snapshot', buildMenuSnapshot(b), 'menu-snapshot:' + b, true, 15000);
      if (res && res.status === 409) {
        const cur = Number(res.response?.current ?? res.response?.current_version ?? res.response?.menu_version ?? 0);
        setSetting('menu_version_' + b, String((Number.isFinite(cur) && cur > 0 ? cur : getMenuVersion(b)) + 1));
        continue;
      }
      break;
    }
    branches[b] = res || { ok: false, error: 'no result' };
    if (res && res.ok) sent++;
    else bad.push(b + ': ' + ((res && (res.error || (res.response && res.response.error))) || ('http ' + (res && res.status))));
  }
  const ok = sent > 0 && bad.length === 0;
  if (!ok) console.log('[menu-snapshot] failed:', bad.join(' | ').slice(0, 400));
  return { ok, sent, failed: bad.length, detail: ok ? `sent ${sent}/${MENU_BRANCHES.length}` : bad.join(' | ').slice(0, 300), branches };
}

export function saveMenuPushState(r, tries) {
  const st = { ok: !!(r && r.ok), at: new Date().toISOString(), tries: tries || 1,
    sent: (r && r.sent) || 0, failed: (r && r.failed) || 0,
    detail: String((r && (r.detail || r.error || r.reason)) || 'unknown').slice(0, 300), target: costUrl() };
  try { setSetting('menu_push_state', JSON.stringify(st)); } catch (e) { console.warn('menu push state save failed:', e && e.message); }
  return st;
}

// debounced: a burst of edits (import, price list update) pushes ONE snapshot
let menuTimer = null;
export function menuChanged() {
  for (const b of MENU_BRANCHES) setSetting('menu_version_' + b, String(getMenuVersion(b) + 1));
  const v = getMenuVersion() + 1;
  setSetting('menu_version', String(v));
  if (menuTimer) clearTimeout(menuTimer);
  menuTimer = setTimeout(() => {
    pushMenuSnapshot().then((r) => saveMenuPushState(r, 1))
      .catch((e) => saveMenuPushState({ ok: false, detail: String((e && e.message) || e) }, 1));
  }, 4000);
  menuTimer.unref?.();
  return v;
}

// v3.84: على تنصيب نضيف التكاليف بتفتح بعد الكاشير، وأول طلب بيرجع «مهلته خلصت»
// (القياس: 4 فروع × 5 ثواني مهلّة = الدفعة بتموت قبل ما التكاليف ترد). بنستنى
// /api/health (مفتوح بدون مفتاح) قبل أول محاولة، وبعدها بنبعت.
async function waitForCost(maxMs = 120000) {
  const t0 = Date.now();
  while (Date.now() - t0 < maxMs) {
    try {
      const r = await fetch(costUrl() + '/api/health', { signal: AbortSignal.timeout(3000) });
      if (r.ok) return true;
    } catch (e) { /* لسه قايمة */ }
    await new Promise((res) => { const t = setTimeout(res, 1500); t.unref?.(); });
  }
  return false;
}

export function startContract12() {
  // v3.82: كانت بتتبعت مرة واحدة بعد 8 ثواني والخطأ بيتاكل في .catch(()=>{}) —
  // أي إعادة تشغيل أو تعطّل لحظي = التكاليف بلا منيو وبلا رسالة. بقت إعادة محاولة
  // بتراجع (30s → 10min) وحالة محفوظة في settings.menu_push_state تظهر للمالك.
  // v3.84: أول دقيقة بإعادة محاولة سريعة (2s,4s,8s…) لأن التكاليف بتاخد وقت أطول
  // من الكاشير في الإقلاع على تنصيب نضيف؛ وبعد أول نجاح فحص كل 6 ساعات عشان
  // لو التكاليف مسحت المنيو أو رجعت لنسخة قديمة مايفضلش ناقص لآخر تعديل منيو.
  let tries = 0;
  const tick = async () => {
    tries++;
    if (tries === 1 && !(await waitForCost())) console.log('[menu-snapshot] cost app did not answer /api/health within 120s — pushing anyway');
    const r = await pushMenuSnapshot().catch((e) => ({ ok: false, detail: String((e && e.message) || e) }));
    saveMenuPushState(r, tries);
    if (r && r.ok) {
      const t3 = setTimeout(tick, 6 * 3600 * 1000); t3.unref?.();
      return;
    }
    const wait = Math.min(600000, 2000 * Math.pow(2, Math.min(tries - 1, 8)));
    const t2 = setTimeout(tick, wait); t2.unref?.();
  };
  const t = setTimeout(tick, 3000);
  t.unref?.();
}

// ---- day-close event (coordinator decision d): cashier → cost on every shift close ----
// POST /api/events/day-close { event_id "dc-<branch>-<date>", branch, date,
//   z_report_done, cash_variance, checklist_complete, stock_counted, waste_logged, open_orders }
export async function pushDayClose(branch, { cashVariance = null, date = todayLocal() } = {}) {
  if (!EXTRA_PUSHES) return { skipped: 'extra pushes disabled' };
  const openOrders = db.prepare("SELECT COUNT(*) AS c FROM orders WHERE branch = ? AND status = 'held'").get(branch).c;
  const items = db.prepare('SELECT item, done FROM daily_checklist WHERE branch = ? AND date = ?').all(branch, date);
  const checklistComplete = items.length >= 3 && items.every(i => i.done);
  const zDone = !!items.find(i => i.item === 'z_report' && i.done);
  const body = {
    event_id: `dc-${branch}-${date}`,
    branch, date,
    z_report_done: zDone, // the human marked the Z reviewed/printed in the checklist; the close itself is implied by sending
    cash_variance: cashVariance,
    checklist_complete: checklistComplete,
    stock_counted: false,        // stock checklist belongs to the cost app
    waste_logged: false,
    open_orders: openOrders,
    demo: DEMO_FLAG,
  };
  return postJson('/api/events/day-close', body, 'day-close');
}
