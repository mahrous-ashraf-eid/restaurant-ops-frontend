import { guard as csrfGuard } from '../../../shared/csrf-guard.cjs';
import BS from '../../../shared/build-stamp.cjs';
import schemaReady from '../../../shared/schema-ready.cjs';
import hr from '../../../shared/health-ready.cjs';
import M from '../../../shared/migrate.cjs';
import { guard } from '../security/prod-guard.mjs';
import { queueBranchEvent } from './branch-sync.js';
import express from 'express';
import ssoApp from '../../../shared/sso-app.cjs';
import linkGuard from '../../../shared/link-guard.cjs'; // v3.52: هوية الربط من الجلسة/الخدمة، مش من جسم الطلب
import appRole from '../../../shared/role-map.cjs'; // v3.52: خريطة الأدوار الموحّدة
import ssoCore from '../../../shared/sso.cjs';
import fhLogout from '../../../shared/logout.cjs'; // v3.91: خروج كامل — إلغاء الجلسة على السيرفر ومسح كل الكوكيز
import compression from 'compression';
import crypto from 'crypto';
import path from 'path';
import fb from '../../../shared/http-fallback.cjs';
import fs from 'fs';
import { fileURLToPath } from 'url';
import os from 'os';
import Database from './sqlite-compat.cjs';
import { db, allSettings, setSetting, getSetting, DB_FILE } from './db.js';
import { DISH_ICONS, cleanIcon } from './dish-icons.js';
import { enqueueCollection, pushCollectionsToAccounting } from './fh-acc.js';
import { seedIfEmpty, seedUsersIfEmpty, seedDemoOwnerIfMissing, migratePinHashes, seedDemoBranchBindings, seedCaptainsIfEmpty, seedCookMethodCatsIfMissing, seedCookMethodsIfEmpty, seedFloorsIfMissing } from './seed.js';
import { MODIFIER_CODES, activeMethodCodes, loadMethodLabels, METHOD_CODE_RE } from './modifiers.js';
import { enqueueSaleEvent, dispatchEvents, startDispatcher, pushShifts, FH_COST_URL, outboxHealth } from './fh-events.js';
import { costUrl, costKey, costConfigError } from './fh-target.js';
import { buildReconcile } from './reconcile.js';
import { pushDeliveryStats, pushDeliveryStatsTick, pushMenuSnapshot, menuChanged, startContract12, buildMenuSnapshot, buildDeliveryStats, pushDayClose, saveMenuPushState } from './fh-contract12.js';
import failures from '../../../shared/failures.cjs';
import { initPrintTables, startPrintDispatcher, dispatchPrint, printOrder, printReceipt, printStationTickets, printCaptainTicket, printCancel, enqueuePrint, printWarnings, requeueFailed, STATIONS, PRINTER_TYPES, testTicket, demoActiveNow } from './printer.js';
import { zTicket } from './escpos.js';
import { refundTicket } from './escpos.js';
import { seedDeliveryIfNeeded } from './seed-delivery.js';
import { seedEstimatedRecipes, ensureEstimatedColumn } from './est-recipes.js';
import { buildSCReceipt } from './ereceipt.js';
import { simulateSubmit } from './eta-sim.js';
import { FEATURE_BY_KEY, ensureFeatureTable, featureGuard, listFeatures, setFeature } from './features.js';
import { migrateDishes, dishIdFor } from './dishes.js';
import { UNRESTRICTED_ROLES, TOP_MANAGEMENT_ROLES, MANAGEMENT_ROLES, ROLES, FEATURES, ROLE_DEFAULTS, migrateAccess, makePermHelpers, ACL_MUTATIONS, ACL_GETS, newApiKey } from './access.js';
import { LE, fmtP } from './money.js';
import { initCharges, computeCharges, listRules, validateRule } from './charges.js';
import { mountDayClose, dayLockGuard, windowStart, buildZ, todayLocal, CHECKLIST_ITEMS } from './day-close.js';
import { initTableQr, mountTableQr, mountTableQrPublic } from './table-qr.js';
import { initPush, mountPush, notifyBranch } from './web-push.js';
import { warehouseState, startWarehousePolling } from './warehouse.js';
import { assistantAnswer, assistantTopics } from './assistant.js';
import { abcByRevenue, menuQuadrants, weekdayForecast, reorderCalc } from './analysis.js';
import { demoData, realRunRefusal } from './demo-data.js';

// production guard: refuses to start with demo or missing secrets (see security/prod-guard.mjs)
guard([{ name: 'FH_SHARED_KEY', why: 'shared key with cost, warehouse and HR' }, { name: 'FH_FEED_KEY', why: 'key the owner app uses' }]);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BUILD_ID_JSON = (() => { const r = BS.readStamp(path.join(__dirname, '..', 'dist')); return { build_id: r.stamp, build_reason: r.reason }; })();

seedIfEmpty();
migrateDishes(db);
migrateAccess(db, (secret) => { const salt = crypto.randomBytes(8).toString('hex'); return salt + ':' + crypto.scryptSync(String(secret), salt, 32).toString('hex'); });
seedUsersIfEmpty();
seedDemoOwnerIfMissing();
seedDemoBranchBindings();
seedCookMethodsIfEmpty();
seedFloorsIfMissing();
seedCaptainsIfEmpty();
seedCookMethodCatsIfMissing();
migratePinHashes();
seedDeliveryIfNeeded(db, getSetting, setSetting);
ensureEstimatedColumn(db);
try { seedEstimatedRecipes(db, getSetting, setSetting, DB_FILE); } catch (e) { console.error('est-recipes:', e.message); }
initCharges(); // tax/service rules per order type (after the seeds, so dine-in picks up the VAT already set)

// v2.37: التشغيل الحقيقي بيرفض يقوم على قاعدة فيها بيانات عرض (كلمات سر/أرقام سرية تجريبية أو مفاتيح ربط تجريبية).
// فشل التحقق نفسه = رفض (fail closed).
if (process.env.NODE_ENV === 'production' || process.env.FH_PROD === '1') {
  try {
    const refusal = realRunRefusal(db);
    if (refusal) { for (const line of refusal) console.error(line); process.exit(1); }
  } catch (e) {
    console.error('مرفوض التشغيل في الوضع الحقيقي: مش قادر أتأكد من بيانات العرض (' + e.message + ').');
    process.exit(1);
  }
}
const { hasPerm, hasAnyPerm } = makePermHelpers(db);

// v2.68: علامة جاهزية — بتتكتب بعد ما كل الترحيلات تخلص، والزرع بيستناها بدل ما يستنى عمود عمود.
schemaReady.mark(db, 'cashier', 1); // v2.69: علامة جاهزية بعد كل الترحيلات
const app = express();
// v2.51: بوابة الجلسة الموحّدة — كل المسارات إلا /api/login و/api/health والأصول الثابتة
// v3.90: مسارات مفاتيح الأجهزة (مفتاح x-fh-key) مش محتاجة جلسة، وكل واحد فيها بيتحقق من مفتاحه بنفسه
// ويرد 401 لو المفتاح غلط أو مش متظبط — فبتعدي بوابة الجلسة عشان ترد ردها الصح بدل 503.
app.use(ssoApp.middleware('cashier', { extraExempt: [/^\/api\/events$/, /^\/api\/events\/temp-access$/, /^\/api\/customers\/upsert$/, /^\/api\/fh-feed\//] }));
app.disable('x-powered-by');
app.use(compression()); // gzip/br for text assets + JSON (speed check 8 fix)
app.use('/api', (req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
// v2.72: CSRF — كل كتابة لازم تكون من نفس الأصل (قبل كده Origin غريب كان بيعدّي)
app.use('/api', csrfGuard); // takings, staff and customer data must not sit in a browser or proxy cache
app.use(express.json({ limit: '1mb' }));
// belt and braces: a client that posts a JSON string as text/plain still lands parsed
app.use('/api', express.text({ type: 'text/plain', limit: '1mb' }));
app.use('/api', (req, res, next) => {
  if (typeof req.body === 'string') {
    const t = req.body.trim();
    if (t.startsWith('{') || t.startsWith('[')) { try { req.body = JSON.parse(t); } catch { req.body = {}; } }
    else if (t === '') req.body = {};
  }
  next();
});

// security headers (demo hardening)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'");
  next();
});

// simple in-memory rate limiting (demo-grade; per-IP sliding window)
const rateBuckets = new Map();
// drop idle buckets so the table cannot grow without limit (it was never cleaned before)
setInterval(() => { const t = Date.now(); for (const [k, v] of rateBuckets) if (!v.length || t - v[v.length - 1] > 900_000) rateBuckets.delete(k); }, 60_000).unref();
function rateCheck(key, limit, windowMs) {
  const now = Date.now();
  let hits = rateBuckets.get(key) || [];
  hits = hits.filter(t => now - t < windowMs);
  if (hits.length >= limit) return false;
  hits.push(now);
  rateBuckets.set(key, hits);
  return true;
}
app.use('/api', (req, res, next) => {
  const ip = req.ip || 'local';
  if (req.path === '/auth/login') {
    // v2.42: حد المحاولات بقى لكل مستخدم على حدة (مش لكل IP) — فرع فيه ١٦ نقطة بيفتحوا الصبح على نفس شبكة الإنترنت
    // كانوا بيتقفلوا كلهم بعد ١٠ محاولات. كل حساب لسه محدود بـ١٠/دقيقة، والـIP كله بسقف أعلى بكتير ضد الرشق.
    const perIp = Number(process.env.LOGIN_IP_LIMIT) || 120;
    if (!rateCheck('loginip:' + ip, perIp, 60_000)) return res.status(429).json({ error: 'too many attempts, wait a minute' });
  } else {
    // load finding: one restaurant = one public IP, several POS terminals + kitchen screens poll behind it.
    // Limit per session (1500 / 5 min) and keep a much higher ceiling per IP (8000 / 5 min) against floods.
    const tok = String(req.headers.authorization || '').slice(-24);
    if (!rateCheck('api:' + ip, 8000, 300_000) || (tok && !rateCheck('apis:' + tok, 1500, 300_000))) return res.status(429).json({ error: 'too many requests' });
    if (!tok && !rateCheck('apianon:' + ip, 300, 300_000)) return res.status(429).json({ error: 'too many requests' });
  }
  next();
});

// granular permissions: feature x action matrix stored in role_permissions (data, owner-editable).
// owner has everything (not toggleable). Machine routes (X-FH-Key) are separate from user logins.
export const PERM_LIST = ['menu_edit', 'prices_edit', 'tables_manage', 'purchases_manage', 'settings_edit', 'reports_view', 'users_manage', 'discounts_apply', 'voids_refunds', 'delivery_manage']; // legacy, superseded by role_permissions
const PERM_KEY_MAP = {
  menu_edit: [['menu', 'edit']], prices_edit: [['dailyprices', 'edit'], ['menu', 'edit']],
  tables_manage: [['tables', 'edit']], purchases_manage: [['purchases', 'edit'], ['purchases', 'create']],
  settings_edit: [['settings', 'edit']], reports_view: [['reports', 'view']],
  users_manage: [['users', 'edit']], discounts_apply: [['discounts', 'approve']],
  voids_refunds: [['voids_refunds', 'approve']], delivery_manage: [['delivery', 'edit']],
  tables_move: [['tables_move', 'approve']],
  captains_manage: [['captains', 'edit']], modifiers_manage: [['modifiers', 'edit']],
  floors_manage: [['floors', 'edit']],
};
function canPerm(sess, keys) { // legacy shim used by a few in-endpoint checks; maps old keys onto the matrix
  const KEY_MAP = PERM_KEY_MAP;
  const pairs = keys.flatMap(k => KEY_MAP[k] || []);
  return hasAnyPerm(sess, pairs);
}
// v2.29: operating limits are settings for top management (permission-gated, audit-logged). Defaults = the old numbers; floors live in code.
const OPS_DEFAULTS = { line_cap: 100, login_max_fails: 5, login_lock_min: 10, session_hours: 12 };
const OPS_RULES = { line_cap: [20, 200], login_max_fails: [3, 50], login_lock_min: [5, 1440], session_hours: [1, 12] };
function opsNum(k) { const n = Number(getSetting('ops_' + k, '')); const [lo, hi] = OPS_RULES[k]; return getSetting('ops_' + k, '') !== '' && Number.isInteger(n) && n >= lo && n <= hi ? n : OPS_DEFAULTS[k]; }
const sessionTtlMs = () => opsNum('session_hours') * 60 * 60 * 1000; // sliding session expiry
function machineKeyOk(req) {
  const key = req.headers['x-fh-key'] || '';
  if (!key) return false;
  const envBoot = process.env.FH_SHARED_KEY || ''; if (envBoot && envBoot !== 'CHANGE_ME' && key === envBoot) return true; // مفتاح البيئة لو متحدد (مفيش قيمة افتراضية)
  const row = db.prepare('SELECT app FROM api_keys WHERE key = ? AND active = 1').get(key);
  if (row) { req.machineApp = row.app; return true; }
  return false;
}

// v2.20: مقارنة مفتاح الماكينة بزمن ثابت. المفتاح عمره ما بيتسجل في اللوج ولا في التدقيق —
// سجل التدقيق بيسجل اسم التطبيق (machineApp) بس، مش قيمة المفتاح.
function keyEquals(a, b) {
  const A = Buffer.from(String(a == null ? '' : a));
  const B = Buffer.from(String(b == null ? '' : b));
  if (!A.length || A.length !== B.length) { crypto.timingSafeEqual(B, B); return false; }
  return crypto.timingSafeEqual(A, B);
}
// صارم أكتر من machineKeyOk: مفتاح الديمو الافتراضي (CHANGE_ME) مش مقبول هنا،
// لازم FH_SHARED_KEY مضبوط على قيمة حقيقية أو مفتاح نشط في api_keys.
function machineKeyOkStrict(req) {
  const got = String(req.headers['x-fh-key'] || '');
  if (!got) return false;
  let ok = false;
  const envKey = process.env.FH_SHARED_KEY || '';
  if (envKey && envKey !== 'CHANGE_ME' && keyEquals(got, envKey)) { ok = true; req.machineApp = req.machineApp || 'shared-env'; }
  for (const row of db.prepare('SELECT app, key FROM api_keys WHERE active = 1').all()) {
    if (keyEquals(got, row.key)) { ok = true; req.machineApp = row.app; }
  }
  return ok;
}
// تواريخ الوصول المؤقت: YYYY-MM-DD أو YYYY-MM-DDTHH:MM[:SS]، وبتتخزن بالتوقيت المحلي زي باقي الجداول.
function normGrantTs(v, endOfDay) {
  const s0 = String(v == null ? '' : v).trim();
  if (!s0) return null;
  const m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2})(?::(\d{2}))?)?$/.exec(s0);
  if (!m) return null;
  const time = m[2] ? (m[2] + ':' + (m[3] || '00')) : (endOfDay ? '23:59:59' : '00:00:00');
  return m[1] + ' ' + time;
}
function activeTempBranches(employeeCode) {
  if (!employeeCode) return [];
  const now = db.prepare("SELECT datetime('now','localtime') AS n").get().n;
  return db.prepare("SELECT DISTINCT branch FROM temp_grants WHERE employee_code = ? AND status = 'active' AND starts_at <= ? AND ends_at >= ? ORDER BY branch")
    .all(String(employeeCode), now, now).map(r => r.branch);
}
// المسارات التشغيلية اللي ممكن يطلبها الموظف بفرع مؤقت في الرابط (?branch=).
// الفواتير والتقارير والخزنة والعملاء والموردين مش هنا: دي بتفضل على الفروع الرئيسية.
const TEMP_OPERATIONAL_RE = /^\/(orders|tables|kitchen|home|delivery|products|categories|modifiers|captains|floors|attendance|shifts|pos|menu)/;

app.get('/api/branches', (req, res) => {
  // v3.53: شاشة الدخول محتاجة أسامي الفروع بس. مواعيد العمل وقبول الطلبات لصاحب جلسة.
  const tok = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const authed = !!sessions.get(tok);
  const cols = authed ? 'code, name_ar, name_en, currency, hours_open, hours_close, accepting_orders' : 'code, name_ar, name_en';
  res.json(db.prepare('SELECT ' + cols + ' FROM branches WHERE visible = 1 ORDER BY code').all());
});

// ---- ordering app: branch load for delivery ETA (coordinator decision 3). Machine-only, per-source key, rate-limited.
const branchLoadHits = new Map(); // key -> { t: windowStartMs, n }
app.get('/api/public/branch-load', (req, res) => {
  const key = String(req.headers['x-fh-key'] || '');
  const row = key ? db.prepare('SELECT app FROM api_keys WHERE key = ? AND active = 1').get(key) : null;
  if (!row || row.app !== 'ordering-read') return res.status(401).json({ error: 'ordering-read key required' });
  const now = Date.now();
  const w = branchLoadHits.get(key) || { t: now, n: 0 };
  if (now - w.t > 60000) { w.t = now; w.n = 0; }
  w.n++; branchLoadHits.set(key, w);
  if (w.n > 60) return res.status(429).json({ error: 'rate limit: 60/min' });
  const branch = String(req.query.branch || '').trim();
  if (!branch) return res.status(400).json({ error: 'branch required' });
  const b = db.prepare('SELECT code, accepting_orders, visible FROM branches WHERE code = ?').get(branch);
  if (!b || !b.visible) return res.status(404).json({ error: 'branch not found' });
  const openOrders = db.prepare("SELECT COUNT(*) AS c FROM orders WHERE branch = ? AND status = 'held'").get(branch).c;
  const inProgress = db.prepare("SELECT COUNT(*) AS c FROM orders WHERE branch = ? AND delivery_status IN ('assigned','out')").get(branch).c;
  const avg = db.prepare(`SELECT AVG((julianday(delivered_at) - julianday(out_at)) * 1440) AS m FROM orders
    WHERE branch = ? AND delivery_status = 'delivered' AND out_at IS NOT NULL AND delivered_at IS NOT NULL ORDER BY id DESC LIMIT 20`).get(branch).m;
  // contract (reported to coordinator 2026-11-25): accepting_orders is a REAL boolean —
  // true only when the branch takes orders (status open or busy), false when closed.
  // status carries the tri-state string for display. (Was: the string leaked into
  // accepting_orders and the ordering app's `=== false` check never blocked checkout.)
  res.json({
    branch,
    open_orders: openOrders,
    delivery_in_progress: inProgress,
    avg_delivery_minutes: avg === null || avg === undefined ? null : Math.round(avg),
    accepting_orders: b.accepting_orders !== 'closed',
    status: b.accepting_orders,
    as_of: new Date().toISOString(),
  });
});

// contract v1.1 pull feed for the cost-control app (key-protected, machine-only)
// Egypt phone normalization: Arabic-Indic digits, +20 / 20 / trunk-0 prefixes.
// Mobiles normalize to 11 digits (010/011/012/015...); other patterns kept as landlines.
export function normalizePhone(raw) {
  if (!raw) return null;
  let d = String(raw).replace(/[٠-٩]/g, ch => String('٠١٢٣٤٥٦٧٨٩'.indexOf(ch))).replace(/\D/g, '');
  if (!d) return null;
  if (d.startsWith('0020')) d = d.slice(4);
  else if (d.startsWith('20') && d.length >= 12) d = d.slice(2);
  if (!d.startsWith('0') && d.length === 10) d = '0' + d;
  const type = /^01[0125]\d{8}$/.test(d) ? 'mobile' : 'landline';
  return { norm: d, type };
}

// import batches (CSV import undo)
db.prepare(`CREATE TABLE IF NOT EXISTS import_batches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT DEFAULT (datetime('now','localtime')),
  user_name TEXT, branch TEXT, row_count INTEGER, undone INTEGER DEFAULT 0
)`).run();
try { db.prepare('ALTER TABLE products ADD COLUMN import_batch_id INTEGER').run(); } catch (e) { /* column exists */ }
// المستلزمات والتغليف مش أطباق: عمود مستقل، افتراضي 0 (صنف عادي)
try { db.prepare('ALTER TABLE products ADD COLUMN is_supply INTEGER DEFAULT 0').run(); } catch (e) { /* column exists */ }
// v3.37: علامة «تكلفة ناقصة» على سطر البيع — تعريف واحد للتغطية في الكاشير والتكاليف والمالك والهب
try { db.prepare('ALTER TABLE order_items ADD COLUMN cost_missing INTEGER').run(); } catch (e) { /* column exists */ }
try { db.prepare(`UPDATE order_items SET cost_missing = CASE WHEN COALESCE(cogs_unit, (SELECT SUM(r.qty*ing.cost) FROM recipes r JOIN products ing ON ing.id=r.ingredient_id WHERE r.product_id=order_items.product_id AND r.estimated=0), (SELECT cost FROM products p WHERE p.id=order_items.product_id), 0) = 0 THEN 1 ELSE 0 END WHERE cost_missing IS NULL`).run(); } catch (e) { /* backfill once */ }

// one-time backfill of phone_norm
if (!getSetting('mig_phone_norm_v1')) {
  const rows = db.prepare('SELECT id, phone FROM customers WHERE phone IS NOT NULL').all();
  const up = db.prepare('UPDATE customers SET phone_norm = ?, phone_type = ? WHERE id = ?');
  for (const r of rows) { const n = normalizePhone(r.phone); if (n) { try { up.run(n.norm, n.type, r.id); } catch (e) { /* duplicate normalized number */ } } }
  setSetting('mig_phone_norm_v1', '1');
}

function customerCard(cust) {
  const addresses = db.prepare('SELECT * FROM customer_addresses WHERE customer_id = ? ORDER BY is_default DESC, last_used_at DESC LIMIT 6').all(cust.id);
  const lastOrders = db.prepare(`SELECT id, receipt_no, total, created_at, order_type FROM orders
    WHERE customer_id = ? AND status IN ('paid','partially_returned') ORDER BY id DESC LIMIT 3`).all(cust.id)
    .map(o => ({ ...o, items: db.prepare('SELECT product_id, name, qty, unit, unit_price, discount FROM order_items WHERE order_id = ? AND returned_qty < qty').all(o.id) }));
  const favs = db.prepare(`SELECT oi.name, SUM(oi.qty) AS q FROM order_items oi JOIN orders o ON o.id = oi.order_id
    WHERE o.customer_id = ? AND o.status IN ('paid','partially_returned') GROUP BY oi.name ORDER BY q DESC LIMIT 3`).all(cust.id)
    .map(f => ({ ...f, product: db.prepare('SELECT id, name_ar, unit, price, daily_price, track_stock, stock, sold_out_date FROM products WHERE name_ar = ? AND is_active = 1 LIMIT 1').get(f.name) || null }));
  const count = cust.order_count || 0;
  const tag = !cust.phone_norm ? null : cust.blocked ? 'blocked' : count >= 10 || (cust.total_spent || 0) >= 5000 ? 'vip' : count >= 2 ? 'repeat' : 'new';
  return { customer: { ...cust, tag }, addresses, last_orders: lastOrders, favorite_items: favs,
    orders_count: count, total_spent: Math.round((cust.total_spent || 0) * 100) / 100,
    avg_order: count ? Math.round((cust.total_spent / count) * 100) / 100 : 0 };
}

app.get('/api/events', (req, res) => {
  const key = process.env.FH_SHARED_KEY || '';
  if (!key || (req.headers['x-fh-key'] || '') !== key) return res.status(401).json({ error: 'bad key' });
  const since = Number(req.query.since || 0);
  const rows = db.prepare('SELECT payload FROM fh_events ORDER BY created_at LIMIT 1000').all();
  res.json(rows.map(r => JSON.parse(r.payload)).slice(since));
});

// read-only shift feed for the cost app (labor hours). Auth: X-FH-Key header (same shared key as /api/events).
// Registered before the JWT middleware: a valid key serves the feed, anything else falls through to session auth.
app.get('/api/shifts', (req, res, next) => {
  const key = process.env.FH_SHARED_KEY || '';
  if (!key || (req.headers['x-fh-key'] || '') !== key) return next();
  const since = Number(req.query.since || 0);
  const rows = db.prepare(`SELECT id, branch, cashier_name, opened_at, closed_at, status FROM shifts WHERE id > ? ORDER BY id LIMIT 500`).all(since);
  res.json({
    demo: true,
    since,
    count: rows.length,
    shifts: rows.map(r => ({
      shift_id: r.id,
      branch: r.branch,
      cashier: r.cashier_name,
      opened_at: r.opened_at,
      closed_at: r.closed_at,
      status: r.status,
      worked_minutes: r.closed_at ? Math.round((new Date(r.closed_at) - new Date(r.opened_at)) / 60000) : null
    }))
  });
});

// customer upsert for the online ordering store. Auth: X-FH-Key header (same shared key as /api/events).
// Body: { phone (required, any Egypt format), name?, address?: { label?, area?, street?, building?, floor?, flat?, landmark?, map_link?, is_default? } }
// Returns: { ok, customer_id, is_new, phone_norm }. Never emits sale events; personal data stays in this DB.
app.post('/api/customers/upsert', (req, res) => {
  const key = process.env.FH_SHARED_KEY || '';
  if (!key || req.headers['x-fh-key'] !== key) return res.status(401).json({ error: 'bad key' });
  const n = normalizePhone(req.body?.phone);
  if (!n) return res.status(400).json({ error: 'phone required' });
  const name = String(req.body?.name || '').trim();
  let cust = db.prepare('SELECT * FROM customers WHERE phone_norm = ?').get(n.norm);
  let isNew = false;
  if (!cust) {
    if (!name) return res.status(400).json({ error: 'name required for new customers' });
    const r = db.prepare('INSERT INTO customers (name, phone, phone_norm, phone_type) VALUES (?,?,?,?)').run(name, n.norm, n.norm, n.type);
    cust = db.prepare('SELECT * FROM customers WHERE id = ?').get(r.lastInsertRowid);
    // v2.12: عميل جديد من مفتاح التطبيقات بيتسجل مشترك مع كل الفروع لحد ما المالك يضيّقه
    const insCb = db.prepare('INSERT OR IGNORE INTO customer_branches (customer_id, branch_code) VALUES (?,?)');
    for (const b of db.prepare('SELECT code FROM branches').all()) insCb.run(Number(r.lastInsertRowid), b.code);
    isNew = true;
  } else if (name) {
    db.prepare('UPDATE customers SET name = ? WHERE id = ?').run(name, cust.id);
  }
  const a = req.body?.address;
  if (a && typeof a === 'object' && Object.values(a).some(v => v && String(v).trim())) {
    const vals = ['area', 'street', 'building', 'floor', 'flat', 'landmark', 'map_link'].map(k => a[k] && String(a[k]).trim() ? String(a[k]).trim() : null);
    const same = db.prepare(`SELECT id FROM customer_addresses WHERE customer_id = ?
      AND COALESCE(area,'') = COALESCE(?, '') AND COALESCE(street,'') = COALESCE(?, '') AND COALESCE(building,'') = COALESCE(?, '') AND COALESCE(flat,'') = COALESCE(?, '')`)
      .get(cust.id, vals[0], vals[1], vals[2], vals[4]);
    if (same) db.prepare("UPDATE customer_addresses SET last_used_at = datetime('now','localtime') WHERE id = ?").run(same.id);
    else db.prepare('INSERT INTO customer_addresses (customer_id, label, area, street, building, floor, flat, landmark, map_link, is_default) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(cust.id, a.label ? String(a.label).trim().slice(0, 40) : null, ...vals, a.is_default ? 1 : 0);
  }
  res.json({ ok: true, customer_id: cust.id, is_new: isNew, phone_norm: n.norm });
});

// ---- ربط التطبيقات (demo-link-v1): التطبيق بيولّد المفتاح ويرجّعه مرة واحدة؛ من نفس الجهاز مباشر، ومن غيره بكود 6 أرقام ----
db.exec('CREATE TABLE IF NOT EXISTS link_requests(id TEXT PRIMARY KEY, code TEXT NOT NULL, client TEXT, client_name TEXT, ip TEXT, created INTEGER, used INTEGER DEFAULT 0)');
const LINK_APP = 'demo-cashier', LINK_NAME = 'الكاشير';
const linkLocal = (ip) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(String(ip || ''));
const linkFails = new Map();
const linkBlocked = (ip) => { const f = linkFails.get(ip); return !!f && f.n >= 5 && Date.now() - f.t < 600000; };
const linkFail = (ip) => { const f = linkFails.get(ip); if (!f || Date.now() - f.t > 600000) linkFails.set(ip, { n: 1, t: Date.now() }); else f.n++; };
const linkClient = (v) => String(v || 'owner').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 20) || 'owner';
const linkIssue = (client) => {
  const k = crypto.randomBytes(32).toString('hex');
  db.prepare("INSERT INTO api_keys (app, key, active, rotated_at) VALUES (?,?,1,datetime('now','localtime')) ON CONFLICT(app) DO UPDATE SET key = excluded.key, active = 1, rotated_at = excluded.rotated_at").run(client, k);
  return k;
};
const linkAudit = (action, details) => { try { db.prepare('INSERT INTO audit_log (user_name, role, action, details, branch) VALUES (?,?,?,?,?)').run('ربط التطبيقات', 'system', action, String(details).slice(0, 400), ''); } catch {} };
// v3.52: الربط محتاج هوية عليا موثوقة (جلسة موحّدة أو مكالمة خدمة من تطبيق المالك) — مفيش client من جسم الطلب
const linkHasKey = () => !!db.prepare('SELECT 1 FROM api_keys WHERE active = 1').get();
app.get('/api/link/identity', (req, res) => res.json({ app: LINK_APP, name_ar: LINK_NAME, version: 'cashier', port: Number(process.env.PORT || 4600), contract: 'demo-link-v1' }));
app.post('/api/link/request', (req, res) => {
  const g = linkGuard.check(req, { hasActiveKey: linkHasKey() });
  if (!g.ok) return res.status(g.code).json({ error: g.why });
  const ip = req.socket.remoteAddress || '', b = req.body || {}, client = linkGuard.clean(g.consumer);
  if (linkBlocked(ip)) return res.status(429).json({ error: 'too many attempts' });
  if (linkLocal(ip)) { const key = linkIssue(client); linkAudit('link_pair', (b.client_name || client) + ' — ربط مباشر من نفس الجهاز'); return res.json({ ok: 1, key, app: LINK_APP, name_ar: LINK_NAME }); }
  const id = crypto.randomBytes(8).toString('hex'), code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  db.prepare('DELETE FROM link_requests WHERE used = 1 OR created < ?').run(Date.now() - 600000);
  db.prepare('DELETE FROM link_requests WHERE client = ? AND ip = ?').run(client, ip);
  db.prepare('INSERT INTO link_requests (id, code, client, client_name, ip, created, used) VALUES (?,?,?,?,?,?,0)').run(id, code, client, String(b.client_name || '').slice(0, 60), ip, Date.now());
  linkAudit('link_request', (b.client_name || client) + ' من ' + ip + ' — كود اتعرض في التطبيق');
  res.json({ ok: 1, pending: 1, request_id: id, app: LINK_APP, name_ar: LINK_NAME });
});
app.post('/api/link/confirm', (req, res) => {
  const g = linkGuard.check(req, { hasActiveKey: linkHasKey() });
  if (!g.ok) return res.status(g.code).json({ error: g.why });
  const ip = req.socket.remoteAddress || '', b = req.body || {};
  if (linkBlocked(ip)) return res.status(429).json({ error: 'too many attempts' });
  const id = String(b.request_id || ''), code = String(b.code || '').replace(/[^0-9]/g, '');
  const r = db.prepare('SELECT * FROM link_requests WHERE id = ?').get(id);
  if (!r) { linkFail(ip); return res.status(400).json({ error: 'not found', code: 'bad_code' }); }
  if (r.used) return res.status(410).json({ error: 'already used', code: 'used' });
  if (Date.now() - Number(r.created) > 600000) { db.prepare('DELETE FROM link_requests WHERE id = ?').run(id); return res.status(410).json({ error: 'expired', code: 'expired' }); }
  if (!code || !keyEquals(code, r.code)) { linkFail(ip); return res.status(400).json({ error: 'wrong code', code: 'bad_code' }); }
  db.prepare('UPDATE link_requests SET used = 1 WHERE id = ?').run(id);
  const key = linkIssue(r.client); linkAudit('link_pair', (r.client_name || r.client) + ' — ربط بكود');
  res.json({ ok: 1, key, app: LINK_APP, name_ar: LINK_NAME });
});
app.post('/api/link/revoke', (req, res) => {
  const got = String(req.headers['x-fh-key'] || '');
  const row = got ? db.prepare('SELECT app, key FROM api_keys WHERE active = 1').all().find((x) => keyEquals(got, x.key)) : null;
  if (!row) return res.status(401).json({ error: 'unauthorized' });
  db.prepare('UPDATE api_keys SET active = 0 WHERE app = ?').run(row.app); linkAudit('link_disconnect', row.app + ' — المفتاح اتلغى من التطبيق');
  res.json({ ok: 1, revoked: row.app });
});
app.use('/api', (req, res, next) => {
  if (req.path.startsWith('/auth/') || (req.path === '/branches' && req.method === 'GET') || req.path === '/health' || req.path === '/ready') return next(); // v3.81: /ready تشخيص، مش بيانات
  if (req.path === '/setup' || req.path === '/setup/status') return next(); // v2.41: أول تشغيل قبل أي حساب
  // v3.67: عقد خدمة (ENGINEERING-AR بند ٣) — الهب بيقرا عدّاد الفشل بمفتاح الخدمة x-fh-service، من غير جلسة مستخدم.
  // مسار واحد بس ومقروء بس: البوابة لسه قافلة أي حاجة تانية على جلسة مستخدم.
  if (req.path === '/failures' && req.method === 'GET' && ssoApp.serviceCall(req)) return next();
  // machine-to-machine attendance feed/intake: X-FH-Key, no user session
  if (req.path === '/events/attendance' && machineKeyOk(req)) return next();
  // v2.20: وصول مؤقت من طاقم (X-FH-Key صارم، بدون جلسة مستخدم)
  if (req.path === '/events/temp-access' && machineKeyOkStrict(req)) return next();
  // owner-app traceability feed: X-FH-Key checked in-endpoint (FH_FEED_KEY)
  if (req.path.startsWith('/fh-feed/')) return next();
  const mutating = req.method !== 'GET';
  // cashiers may read the X report of their own branch's OPEN shift (in-endpoint guard);
  // closed-shift Z reports and every other report stay manager-only
  const xReportPath = /^\/reports\/z\/\d+$/.test(req.path);
  // v3.57: كشف الخزنة (cash-recon) بيرجع وردية المستخدم نفسه المفتوحة بس، فالكاشير مسموح له يشوفه
  const reconPath = req.path === '/cash-recon' && !mutating;
  const acl = mutating ? ACL_MUTATIONS : ACL_GETS;
  const hit = acl.find(([re]) => re.test(req.path));
  const needed = !xReportPath && !reconPath && hit ? hit[1] : null;
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  let sess = sessions.get(token);
  // v3.77: مسار مصادقة واحد. التنقل العادي (تاب الطباعة، فتح أي صفحة) بيبعت كوكي الجلسة بس،
  // والـAPI بيبعت Bearer — فصفحة الورقة في تاب كانت بترجع 401 {"error":"login required"} وهي من نفس الجلسة.
  // القراءة بس هي اللي بتقبل الكوكي؛ أي كتابة لسه محتاجة توكن الجلسة.
  let why = token ? 'token-unknown' : 'no-token';
  // v3.81: الكوكي بقى مسار مصادقة كامل، مش قراءة بس. السبب: توكن الـBearer عايش في ذاكرة الصفحة،
  // فأي إعادة تحميل (أو الهب واقع وقت الدخول) بتسيب الجهاز بكوكي وبلا توكن، والبيع بيرجع 401.
  // الحماية من CSRF موجودة قبل الميدلوير ده (shared/csrf-guard.cjs: أي كتابة من أصل تاني 403).
  if (!sess) {
    try {
      const raw = ssoCore.readCookie(req, ssoCore.cookieName('cashier'));
      why = raw ? 'cookie-invalid' : 'no-cookie';
      const p = raw ? ssoCore.verify(raw, process.env.FH_SESSION_KEY || '') : null;
      if (p) why = ssoCore.canOpen(p, 'cashier') ? 'cookie-no-user' : 'cookie-app-denied';
      if (p && ssoCore.canOpen(p, 'cashier')) {
        const u = db.prepare('SELECT id, username, name, role, allowed_branches, allowed_floors, employee_code FROM users WHERE lower(username)=lower(?)').get(String(p.u || ''));
        if (u) {
          const brs = parseAllowedBranches(u);
          const want = (p.br && p.br[0]) || '';
          // v3.81: جلسة «كل الفروع» (الكوكي بلا فرع) كانت بترجع 401 على كل قراءة بالكوكي —
          // كان الشرط بيتطلب فرع في الكوكي. الحساب غير المقيّد بياخد أول فرع ظاهر،
          // والمقيّد بيفضل على قاعدته (فرعه الأول من قائمة فروعه).
          const b0 = (brs && brs.length) ? (brs.includes(want) ? want : brs[0])
            : (want || (db.prepare('SELECT code FROM branches WHERE visible=1 ORDER BY rowid LIMIT 1').get() || {}).code || '');
          if (b0) sess = { id: u.id, name: u.name, username: u.username, role: u.role, branch: b0, fromCookie: true };
          else why = 'cookie-no-branch';
        }
      }
    } catch (e) { why = 'cookie-error:' + String(e && e.message || e).slice(0, 90); }
  }
  // v3.81: سبب الرفض بيتكتب في هيدر — مش سر، وبيفرق بين «مفيش كوكي» و«كوكي غلط» و«مفيش فرع».
  // قبل كده كل الحالات كانت 401 واحدة، فمحدش يعرف ليه الشاشة مش بتدخل.
  if (!sess) { res.setHeader('x-fh-auth', why); return res.status(401).json({ error: 'login required', why }); }
  if (sess.expires && Date.now() > sess.expires) { sessions.delete(token); return res.status(401).json({ error: 'session expired' }); }
  // v3.53: سقف مطلق — الجلسة مايعيشش أكتر من session_hours من أول دخول حتى لو مستخدمة باستمرار
  if (sess.created && Date.now() - sess.created > sessionTtlMs()) { sessions.delete(token); return res.status(401).json({ error: 'session expired, login again' }); }
  sess.expires = Date.now() + sessionTtlMs(); // sliding expiry
  if (needed && !hasAnyPerm(sess, needed)) return res.status(403).json({ error: 'missing permission' });
  // closed (archived) branch: history stays readable, but nothing new can be written there (owner can still manage branches)
  if (mutating && sess.role !== 'owner' && !/^\/(auth|branches)/.test(req.path)) {
    const cb = db.prepare('SELECT visible FROM branches WHERE code = ?').get(sess.branch);
    if (cb && !cb.visible) return res.status(403).json({ error: 'الفرع ده مقفول، مفيش عمليات جديدة', code: 'branch_closed' });
  }
  // branch-binding enforcement (restricted users only; owner/admin/manager are
  // unrestricted). Re-read from the DB so binding changes apply mid-session.
  if (!UNRESTRICTED_ROLES.includes(sess.role)) {
    const uRow = db.prepare('SELECT role, allowed_branches, allowed_floors, employee_code FROM users WHERE id = ?').get(sess.id);
    const allowed = parseAllowedBranches(uRow || sess);
    req.allowedBranches = allowed; // الفروع الرئيسية: بيانات العملاء والموردين والتقارير بتفضل عليها
    const bRole = (uRow || sess).role;
    if (!allowed && (bRole === 'manager' || bRole === 'general_manager')) return res.status(403).json({ error: 'الحساب مش متعين على فرع، اطلب من المالك يعيّنه', code: 'noBranch' }); // a branch-bound role with no branch sees nothing
    // v2.20: وصول مؤقت من طاقم (إعارة/انتداب) — بيضيف فرع تشغيلي لفترة محددة بس.
    // الفروع الرئيسية ما بتتغيرش، وصلاحيات الدور ما بتتوسعش، وبيانات العملاء والموردين والتقارير بتفضل على الفروع الرئيسية.
    req.tempBranches = allowed ? activeTempBranches(uRow && uRow.employee_code) : [];
    if (allowed) {
      if (!allowed.includes(sess.branch) && !req.tempBranches.includes(sess.branch)) return res.status(403).json({ error: 'branch not allowed for this account' });
      const bq = (req.query && req.query.branch) || (req.body && req.body.branch) || (req.params && req.params.branch);
      if (bq && !allowed.includes(String(bq)) && !(req.tempBranches.includes(String(bq)) && TEMP_OPERATIONAL_RE.test(req.path))) return res.status(403).json({ error: 'branch not allowed for this account' });
    }
    // floor binding: re-read per request so a manager's change applies mid-session
    req.allowedFloors = parseAllowedFloors(uRow || sess);
  }
  req.user = sess;
  next();
});
app.use('/api', dayLockGuard(db));
ensureFeatureTable(db);
app.use('/api', featureGuard(db)); // v2.30: a path owned by a switched-off feature answers 403

const PORT = process.env.PORT || 4600;

const round2 = (n) => Math.round(n * 100) / 100;

// ---------- helpers ----------
function computeTotals(items, discountPercent = 0, discountAmount = 0, orderType = 'dine_in') {
  const subtotal = round2(items.reduce((s, it) => s + it.unit_price * it.qty - (it.discount || 0), 0));
  let total = subtotal;
  const dp = Math.min(Math.max(0, Number(discountPercent) || 0), 100); // backstop: 0-100
  const da = Math.max(0, Number(discountAmount) || 0);
  if (dp > 0) total = round2(total * (1 - dp / 100));
  if (da > 0) total = round2(Math.max(0, total - da));
  total = Math.max(0, total);
  const ch = computeCharges(orderType, total); // tax and service come from the rules the top management set
  return { subtotal, total, vat: ch.vat, service: ch.service, vatRate: ch.vatRate };
}

function loadOrder(id) {
  const order = db.prepare(`
    SELECT o.*, t.name AS table_name, t.floor AS table_floor, c.name AS customer_name, c.phone AS customer_phone, s.cashier_name, br.name_ar AS branch_name
    FROM orders o
    LEFT JOIN tables_map t ON t.id = o.table_id
    LEFT JOIN customers c ON c.id = o.customer_id
    LEFT JOIN shifts s ON s.id = o.shift_id
    LEFT JOIN branches br ON br.code = o.branch
    WHERE o.id = ?`).get(id);
  if (!order) return null;
  if (order.table_floor != null) order.floor_name = db.prepare('SELECT name FROM floors WHERE id = ?').get(order.table_floor)?.name || null;
  order.items = attachMethodLabels(db.prepare(`SELECT oi.*, p.sku, COALESCE(c.station, 'kitchen') AS cat_station, c.printer_id AS cat_printer_id FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id LEFT JOIN categories c ON c.id = p.category_id WHERE oi.order_id = ?`).all(id));
  order.payments = db.prepare('SELECT * FROM payments WHERE order_id = ?').all(id);
  return order;
}

// ---------- meta ----------
// v3.81: حياة (مفيش قاعدة بيانات ولا اعتماديات جواها) + جاهزية (تفصيل كل جزء)
app.get('/api/health', (req, res) => { res.setHeader('cache-control', 'no-store'); res.json(hr.health('cashier', Object.assign({ service: 'demo-cashier' }, BUILD_ID_JSON))); });
app.get('/api/ready', async (req, res) => {
  const checks = [];
  try { const row = db.prepare('SELECT 1 AS x').get(); checks.push({ name: 'db_read', ok: !!row && row.x === 1, detail: 'select 1' }); }
  catch (e) { checks.push({ name: 'db_read', ok: false, detail: 'read failed: ' + String((e && e.message) || e).slice(0, 90) }); }
  try { const v = M.currentVersion(db, 'cashier'); checks.push({ name: 'migrations', ok: v >= 1, detail: 'schema_migrations v' + v }); }
  catch (e) { checks.push({ name: 'migrations', ok: false, detail: 'schema_migrations unreadable: ' + String((e && e.message) || e).slice(0, 90) }); }
  try { const c = db.prepare("SELECT COUNT(*) c FROM sqlite_master WHERE type='table' AND name='outbox'").get(); checks.push({ name: 'outbox', ok: true, critical: false, detail: c && c.c === 0 ? 'no outbox table' : 'outbox present' }); }
  catch (e) { checks.push({ name: 'outbox', ok: null, critical: false, detail: 'outbox check failed' }); }
  let hubOk = null, hubDetail = 'hub unreachable';
  try { const r = await fetch('http://127.0.0.1:4600/api/health', { signal: AbortSignal.timeout(700) }); hubOk = r.ok; hubDetail = 'hub ' + r.status; }
  catch (e) { hubOk = false; hubDetail = 'hub unreachable: ' + String((e && e.message) || e).slice(0, 60); }
  checks.push({ name: 'hub', ok: hubOk, critical: false, detail: hubDetail });
  hr.sendReady(res, 'cashier', checks);
});

// v2.41: لافتات «نسخة تجريبية» (اسم المحل الإنجليزي والفوتر) بتتشال مع أول اسم محل حقيقي أو أول مسح لبيانات العرض
function clearDemoLabels(storeAr, storeEn) {
  const stripAr = (v) => String(v || '').replace(/\s*-\s*نسخة تجريبية\s*$/, '').trim();
  const ar = stripAr(storeAr || getSetting('store_name_ar', ''));
  const curAr = String(getSetting('store_name_ar', '') || '');
  if (ar && stripAr(curAr) !== curAr) setSetting('store_name_ar', ar);
  const curEn = String(getSetting('store_name_en', '') || '');
  const en = String(storeEn || curEn).replace(/\s*\(demo\)\s*$/i, '').replace(/\s*-\s*demo\s*$/i, '').trim();
  if (en !== curEn) setSetting('store_name_en', en || 'Nour El Bahr');
  const fa = String(getSetting('receipt_footer_ar', '') || '');
  if (/نسخة تجريبية|وهمي/.test(fa)) setSetting('receipt_footer_ar', ar ? `شكراً لزيارتكم ${ar}` : 'شكراً لزيارتكم');
  const fe = String(getSetting('receipt_footer_en', '') || '');
  if (/demo|fictional/i.test(fe)) setSetting('receipt_footer_en', 'Thank you for visiting');
}

// ---------- first run (v2.41): the owner sets the store name and their own login; nothing is printed on the login screen ----------
const isLoopback = (req) => { const a = String((req.socket && req.socket.remoteAddress) || ''); return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1'; }; // v3.53
// v3.87b (أمان): /api/setup/status بيتخطى الميدلوير (أول تشغيل قبل أي حساب) فـ req.user عمره ما بيتحدد هنا —
// لازم نتحقق من كوكي SSO بتاع الكاشير بنفسه، وإلا الإصلاح هيحجب التفاصيل عن المالك الشرعي كمان.
const setupStatusAuthed = (req) => {
  try {
    const raw = ssoCore.readCookie(req, ssoCore.cookieName('cashier'));
    const p = raw ? ssoCore.verify(raw, process.env.FH_SESSION_KEY || '') : null;
    return !!(p && ssoCore.canOpen(p, 'cashier'));
  } catch (e) { return false; }
};
app.get('/api/setup/status', (req, res) => {
  // v3.81: المالك لازم يشوف الحسابات الموقوفة قبل ما موظف يقف على الشباك ويلاقي 403
  let suspended = [], mustChange = 0;
  try {
    suspended = db.prepare('SELECT username, name, role FROM users WHERE is_active = 0 ORDER BY id').all();
    mustChange = db.prepare('SELECT COUNT(*) c FROM users WHERE must_change_password = 1 AND is_active = 1').get().c || 0;
  } catch (e) {
    if (!setupStatusAuthed(req)) return res.json({ needs_setup: !getSetting('setup_done', '') });
    return res.json({ needs_setup: !getSetting('setup_done', ''), suspended_users: null, suspended_error: String(e && e.message || e).slice(0, 120) });
  }
  // v3.82: حالة دفع المنيو للتكاليف — «مش متاحة» بدل ما تختفي بالسكوت
  let menuPush = null;
  try { const raw = getSetting('menu_push_state', ''); menuPush = raw ? JSON.parse(raw) : null; } catch (e) { menuPush = { ok: false, detail: 'state unreadable' }; }
  // v3.87 (أمان): قائمة الحسابات الموقوفة وحالة الربط للتكاليف مش للجمهور — كانت بتتقرا من غير جلسة
  if (!setupStatusAuthed(req)) return res.json({ needs_setup: !getSetting('setup_done', '') });
  res.json({ needs_setup: !getSetting('setup_done', ''), suspended_users: suspended, suspended_count: suspended.length, must_change_count: mustChange, menu_push: menuPush });
});
app.post('/api/setup', (req, res) => {
  // v3.53: أول تشغيل من نفس الجهاز بس — زي الحسابات وتطبيق المالك
  if (!isLoopback(req)) return res.status(403).json({ error: 'setup_local_only' });
  if (getSetting('setup_done', '')) return res.status(409).json({ error: 'already_done', message: 'الإعداد الأول تم قبل كده — سجّل دخول عادي' });
  const b = req.body && typeof req.body === 'object' ? req.body : {};
  const store = String(b.store_name || '').replace(/\s*-\s*نسخة تجريبية\s*$/, '').trim();
  const uname = String(b.username || '').trim().toLowerCase();
  const pass = String(b.password || '');
  const pin = String(b.pin || '');
  if (store.length < 2) return res.status(400).json({ error: 'bad_store', message: 'اكتب اسم المطعم (حرفين على الأقل)' });
  if (!/^[a-z0-9._-]{3,30}$/.test(uname)) return res.status(400).json({ error: 'bad_user', message: 'اسم المستخدم 3 حروف على الأقل، حروف إنجليزي وأرقام ونقطة أو شرطة بس' });
  if (pass.length < 8) return res.status(400).json({ error: 'bad_pass', message: 'كلمة السر 8 حروف على الأقل' });
  if (!/^\d{4}$/.test(pin)) return res.status(400).json({ error: 'bad_pin', message: 'الرقم السري للكاشير 4 أرقام' });
  // من هنا دي نسخة حقيقية: حسابات العرض بتتقفل، واللافتات التجريبية بتتشال
  // v3.71: حسابات الموظفين الافتراضية (cashier/manager) مابقتش تتقفل عند الإعداد — كانت بتقفل
  // حساب الكاشير فيمنع الدخول على تثبيت جديد. اللي بيتقفل: حسابات العرض بس.
  // v3.81: التنظيف بالعلامة مش بالاسم. أي صف مش معلّم demo=1 ما يتلمسش أبدًا،
  // حتى لو اسمه فيه «تجريبي» — الحساب الحقيقي اسمه ممكن يكون كده، والحساب الديمو اسمه ممكن يكون غير كده.
  const demoOff = db.prepare('UPDATE users SET is_active = 0 WHERE demo = 1').run();
  if (demoOff.changes) audit({ user: null }, 'setup.demo_users_suspended', String(demoOff.changes) + ' صف');
  const exists = db.prepare('SELECT id FROM users WHERE username = ?').get(uname);
  if (exists) {
    db.prepare("UPDATE users SET role = 'owner', name = ?, password_hash = ?, pin_hash = ?, pin = 'hashed', is_active = 1, must_change_password = 0 WHERE id = ?")
      .run(store + ' — المالك', hashPin(pass), hashPin(pin), exists.id);
  } else {
    db.prepare("INSERT INTO users (name, role, pin, pin_hash, is_active, username, password_hash, must_change_password) VALUES (?, 'owner', 'hashed', ?, 1, ?, ?, 0)")
      .run(store + ' — المالك', hashPin(pin), uname, hashPin(pass));
  }
  setSetting('store_name_ar', store);
  clearDemoLabels(store, '');
  // v2.41: المالك بيختار — «ابدأ بقاعدة فاضية» (الافتراضي) أو «سيب بيانات العرض». مفيش مسح تلقائي.
  if (!b.keep_demo) {
    try { db.exec('BEGIN'); for (const t of DEMO_TABLES) { try { db.exec(`DELETE FROM ${t}`); } catch (_) {} } try { db.exec("DELETE FROM sqlite_sequence WHERE name IN ('orders','order_items','payments','returns','customers','shifts')"); } catch (_) {} db.exec('COMMIT'); } catch (e) { try { db.exec('ROLLBACK'); } catch (_) {} }
  }
  setSetting('demo_mode', b.keep_demo ? '1' : '0');
  setSetting('setup_done', '1');
  try { db.prepare("INSERT INTO audit_log (action, entity, details, created_at) VALUES ('setup_first_run','settings',?,datetime('now'))").run(store); } catch {}
  res.json({ ok: true, username: uname });
});

// settings read: holders of settings.view get everything; other roles get only
// the public subset the POS/receipt needs (no ops config like fraud params or backup state).
const PUBLIC_SETTING_KEYS = ['demo_mode', 'store_name_ar', 'store_name_en', 'currency_ar', 'currency_en', 'vat_enabled', 'vat_rate', 'business_type', 'default_payment_method', 'deferred_limit', 'deferred_enabled', 'receipt_footer_ar', 'receipt_footer_en', 'tax_reg_no', 'low_stock_alerts', 'cook_method_cats', 'hotline'];
app.get('/api/settings', (req, res) => {
  const s = allSettings();
  if (hasPerm(req.user, 'settings', 'view')) {
    const last = db.prepare("SELECT created_at FROM audit_log WHERE action = 'backup.download' ORDER BY id DESC LIMIT 1").get();
    return res.json({ ...s, demo_data: demoLeft(), last_backup: last?.created_at || null });
  }
  res.json({ ...Object.fromEntries(PUBLIC_SETTING_KEYS.filter((k) => k in s).map((k) => [k, s[k]])), demo_data: demoLeft() });
});

// ---------- demo users (real auth/permissions not built yet) ----------
const validRange = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}([ ]\d{2}:\d{2}(:\d{2})?)?$/.test(v);
app.get('/api/audit', (req, res) => {
  const { from, to } = req.query;
  // v3.90 (أمان): قراءة سجل التدقيق نفسها بتتسجّل في سجل التدقيق — مين شاف إيه وامتى.
  audit(req, 'audit.read', (validRange(from) && validRange(to)) ? (from + ' → ' + to) : 'latest');
  const valid = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}([ ]\d{2}:\d{2}(:\d{2})?)?$/.test(v);
  // branch-bound users only see their own branch's audit rows
  const aBr = reportBranch(req);
  if (valid(from) && valid(to)) {
    res.json(db.prepare(`SELECT * FROM audit_log WHERE created_at BETWEEN ? AND ?${bw(aBr, 'branch')} ORDER BY id DESC LIMIT 500`).all(from, to, ...ba(aBr)));
  } else {
    res.json(db.prepare(`SELECT * FROM audit_log WHERE 1=1${bw(aBr, 'branch')} ORDER BY id DESC LIMIT 200`).all(...ba(aBr)));
  }
});

// v2.63: صلاحية نوع الطلب لكل مستخدم — العمود فاضي = كل الأنواع (نفس السلوك القديم بالظبط).
// الافتراضي المقترح (كاشير = تيك أواي/دليفري، كابتن = صالة، مدير = الكل) بيتطبق بس لما المالك يوافق،
// وبعدها بيتظبط من شاشة المستخدمين لكل واحد لوحده.
const ORDER_TYPES = ['dine_in', 'takeaway', 'delivery'];
// v2.63b: الافتراضي المقترح لكل دور لما المالك يوافق. متوقف دلوقتي (فاضي = كل مستخدم جديد بياخد كل الأنواع).
// لتشغيله: غيّر السطر اللي تحت بس لـ
//   const ORDER_TYPE_DEFAULTS = { cashier: ['takeaway', 'delivery'], manager: ORDER_TYPES };
// وده بيأثر على المستخدمين الجدد بس — مفيش أي مستخدم موجود بيتغير.
let ORDER_TYPE_DEFAULTS = {};
// v2.67: سياسة نوع الطلب بتتقرأ من ملف واحد (server/order-types-policy.json).
// enforce=false → مفيش تقييد خالص. التفعيل بأمر واحد: node tools/enable-order-types.cjs --apply
try {
  const pol = JSON.parse(fs.readFileSync(new URL('./order-types-policy.json', import.meta.url), 'utf8'));
  if (pol && pol.enforce === true && pol.roles) ORDER_TYPE_DEFAULTS = pol.roles;
} catch (e) { ORDER_TYPE_DEFAULTS = {}; }
function defaultOrderTypesFor(role) {
  const v = ORDER_TYPE_DEFAULTS[role];
  if (!v) return null;
  return normOrderTypes(v) || null;
}
const ORDER_TYPE_AR = { dine_in: 'الصالة', takeaway: 'التيك أواي', delivery: 'الدليفري' };
function orderTypesOf(userId) {
  try {
    const row = db.prepare('SELECT order_types FROM users WHERE id = ?').get(Number(userId));
    if (!row || !row.order_types) return null;
    const list = String(row.order_types).split(',').map((s) => s.trim()).filter((s) => ORDER_TYPES.includes(s));
    return list.length ? list : null;
  } catch (e) { return null; }
}
function normOrderTypes(v) {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (!Array.isArray(v)) return false;
  const list = v.map((x) => String(x).trim()).filter((x) => ORDER_TYPES.includes(x));
  if (list.length !== v.length) return false;
  return list.length && list.length < ORDER_TYPES.length ? list.join(',') : null;
}

app.get('/api/users', (req, res) => {
  res.json(db.prepare('SELECT id, name, role, is_active, username, must_change_password, allowed_branches, allowed_floors, receipt_printer_id, employee_code, order_types FROM users ORDER BY id').all());
});

// v2.20: كود الموظف — نص قصير آمن (حروف/أرقام/شرطة)، فاضي = مسح الربط، false = قيمة غلط.
function normEmployeeCode(v) {
  if (v === undefined) return undefined;
  if (v === null) return null;
  const s0 = String(v).trim();
  if (!s0) return null;
  if (!/^[A-Za-z0-9._-]{2,40}$/.test(s0)) return false;
  return s0;
}

// floor bindings are validated against the floors catalog and set by owner/admin/manager only
function validateFloorsInput(res, allowed_floors) {
  if (allowed_floors !== null && !Array.isArray(allowed_floors)) { res.status(400).json({ error: 'allowed_floors must be an array' }); return false; }
  const ids = db.prepare('SELECT id FROM floors').all().map(f => f.id);
  for (const f of (allowed_floors || [])) if (!ids.includes(Number(f))) { res.status(400).json({ error: `unknown floor ${f}` }); return false; }
  return true;
}
const FLOOR_SETTER_ROLES = MANAGEMENT_ROLES;

// v3.85: الهوية المركزية — الحساب بيتعمل في الهب كمان، لأن الدخول من الهب بس (SSO).
// قبل كده الصف كان بيتعمل في الكاشير لوحده، فمحدش يقدر يدخل بالحساب ده من أي مكان.
const HUB_IDENTITY_MSG = {
  'username already exists': 'اسم المستخدم ده موجود في هوية المنظومة — استخدم اسم تاني، أو غيّر كلمة السر من شاشة المستخدمين في الهب',
  'username too similar to an existing one': 'الاسم قريب أوي من اسم مستخدم موجود — اختار اسم مختلف (مثال: ahmed)',
  'username must be 4-32 chars, latin letters/digits/._-': 'اسم المستخدم 4 حروف على الأقل، يبدأ بحرف إنجليزي، وحروف إنجليزي وأرقام ونقطة أو شرطة بس',
  'password must be at least 8 chars': 'كلمة السر 8 حروف على الأقل',
  'role not allowed from app': 'الدور ده بيتعمل من شاشة المستخدمين في الهب',
};
async function createIdentity(p) {
  const key = String(process.env.FH_SESSION_KEY || '');
  if (!key) return { ok: false, status: 503, error: 'identity_key_missing', message: 'مفتاح الهوية مش متولّد على الجهاز ده — شغّل المنظومة من ملف التشغيل' };
  try {
    const r = await fetch('http://127.0.0.1:' + (process.env.FH_HUB_PORT || '4600') + '/api/identity/user', { method: 'POST', headers: { 'content-type': 'application/json', 'x-fh-service': key }, body: JSON.stringify(p), signal: AbortSignal.timeout(5000) });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j && j.ok) return { ok: true, id: j.id };
    const err = String((j && j.error) || 'identity_failed');
    return { ok: false, status: r.status === 503 ? 503 : 409, error: err, message: HUB_IDENTITY_MSG[err] || ('الهوية ما اتعملتش: ' + err) };
  } catch (e) { return { ok: false, status: 503, error: 'hub_unreachable', message: 'مش قادر أوصل لهب الحسابات — الحساب ما اتعملش. اتأكد إن المنظومة شغالة وجرّب تاني.' }; }
}

app.post('/api/users', async (req, res) => {
  const { name, role, pin, username, password, allowed_branches, allowed_floors, employee_code, order_types } = req.body || {};
  // v2.20: كود الموظف في طاقم — بيتظبط من المالك أو الأدمن، وبيتربط بيه الوصول المؤقت
  const empCode = normEmployeeCode(employee_code);
  if (empCode === false) return res.status(400).json({ error: 'bad employee_code', code: 'bad_employee_code' });
  if (allowed_branches !== undefined) {
    if (req.user.role !== 'owner') return res.status(403).json({ error: 'only an owner can set branch bindings' });
    if (allowed_branches !== null && !Array.isArray(allowed_branches)) return res.status(400).json({ error: 'allowed_branches must be an array' });
    const codes = db.prepare('SELECT code FROM branches').all().map(b => b.code);
    for (const c of (allowed_branches || [])) if (!codes.includes(c)) return res.status(400).json({ error: `unknown branch ${c}` });
  }
  if (allowed_floors !== undefined) {
    if (!FLOOR_SETTER_ROLES.includes(req.user.role)) return res.status(403).json({ error: 'only a manager or owner can set floor bindings' });
    if (!validateFloorsInput(res, allowed_floors)) return;
  }
  if (!name || !String(name).trim()) return res.status(400).json({ error: 'name required' });
  if (!ROLES.includes(role)) return res.status(400).json({ error: 'bad role' });
  // branch-bound roles must be tied to at least one branch (an unbound account would see every branch)
  if (!UNRESTRICTED_ROLES.includes(role) && (!Array.isArray(allowed_branches) || allowed_branches.length === 0)) return res.status(400).json({ error: 'اختار الفرع للمستخدم ده', code: 'branch_required' });
  if (role === 'owner' && req.user.role !== 'owner') return res.status(403).json({ error: 'only an owner can create an owner' });
  if ((role === 'general_manager' || role === 'admin') && req.user.role !== 'owner') return res.status(403).json({ error: 'only top management can create a general manager or admin' });
  if (!pin && !password) return res.status(400).json({ error: 'PIN or password required' });
  if (pin && !/^\d{4,8}$/.test(String(pin))) return res.status(400).json({ error: 'PIN must be 4-8 digits' });
  if (password !== undefined && password !== null && String(password).length < 6) return res.status(400).json({ error: 'password too short' });
  let uname = null;
  if (username !== undefined && String(username).trim()) {
    uname = String(username).trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,30}$/.test(uname)) return res.status(400).json({ error: 'bad username' });
    if (db.prepare('SELECT id FROM users WHERE username = ?').get(uname)) return res.status(409).json({ error: 'username exists' });
  } else if (password) return res.status(400).json({ error: 'username required' });
  // v3.85: الحساب بيتعمل في الهوية المركزية الأول — لو الهب رفض، مفيش صف محلي ميت
  if (uname && password) {
    const idr = await createIdentity({ username: uname, name: String(name).trim(), password: String(password), role, branches: Array.isArray(allowed_branches) ? allowed_branches : [] });
    if (!idr.ok) return res.status(idr.status || 409).json({ error: idr.error, message: idr.message, code: 'identity_failed' });
  }
  const r = db.prepare("INSERT INTO users (name, role, pin, pin_hash, is_active, username, password_hash, must_change_password, allowed_branches, allowed_floors) VALUES (?,?,'hashed',?,1,?,?,?,?,?)")
    .run(String(name).trim(), role, pin ? hashPin(pin) : hashPin(String(Math.floor(1000 + Math.random() * 9000))), uname,
      password ? hashSecret(password) : null, password ? 1 : 0,
      Array.isArray(allowed_branches) && allowed_branches.length ? JSON.stringify(allowed_branches) : null,
      Array.isArray(allowed_floors) && allowed_floors.length ? JSON.stringify(allowed_floors.map(Number)) : null);
  if (order_types === undefined) {
    const dv = defaultOrderTypesFor(role);
    if (dv) db.prepare('UPDATE users SET order_types = ? WHERE id = ?').run(dv, r.lastInsertRowid);
  }
  if (order_types !== undefined) {
    if (!MANAGEMENT_ROLES.includes(req.user.role)) return res.status(403).json({ error: 'نوع الطلب بيتظبط من المدير أو المالك بس' });
    const val = normOrderTypes(order_types);
    if (val === false) return res.status(400).json({ error: 'نوع طلب غير معروف', code: 'bad_order_types' });
    db.prepare('UPDATE users SET order_types = ? WHERE id = ?').run(val, r.lastInsertRowid);
    audit(req, 'user.order_types', `${name}: ${val || 'كل الأنواع'}`);
  }
  if (empCode) {
    const clash = db.prepare('SELECT id FROM users WHERE employee_code = ?').get(empCode);
    if (clash) { db.prepare('DELETE FROM users WHERE id = ?').run(r.lastInsertRowid); return res.status(409).json({ error: 'كود الموظف ده مربوط بحساب تاني', code: 'employee_code_taken' }); }
    db.prepare('UPDATE users SET employee_code = ? WHERE id = ?').run(empCode, r.lastInsertRowid);
    audit(req, 'user.employee_code', `${name}: ${empCode}`);
  }
  audit(req, 'user.create', `${name} (${role}${uname ? ' · @' + uname : ''}${password ? ' · must-change' : ''})`);
  if (Array.isArray(allowed_branches)) audit(req, 'user.branches', `${name}: ${allowed_branches.length ? allowed_branches.join(',') : 'كل الفروع'}`);
  if (Array.isArray(allowed_floors)) audit(req, 'user.floors', `${name}: ${allowed_floors.length ? allowed_floors.join(',') : 'كل الأدوار'}`);
  res.json(db.prepare('SELECT id, name, role, is_active, username, must_change_password, allowed_branches, allowed_floors, employee_code, order_types FROM users WHERE id = ?').get(r.lastInsertRowid));
});

app.put('/api/users/:id', (req, res) => {
  const id = Number(req.params.id);
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!u) return res.status(404).json({ error: 'not found' });
  const { name, role, pin, is_active, username, password, allowed_branches, allowed_floors, employee_code, order_types } = req.body || {};
  if (employee_code !== undefined) {
    if (!UNRESTRICTED_ROLES.includes(req.user.role)) return res.status(403).json({ error: 'كود الموظف بيتظبط من المالك أو الأدمن بس' });
    const empCode = normEmployeeCode(employee_code);
    if (empCode === false) return res.status(400).json({ error: 'bad employee_code', code: 'bad_employee_code' });
    if (empCode) {
      const clash = db.prepare('SELECT id FROM users WHERE employee_code = ? AND id != ?').get(empCode, id);
      if (clash) return res.status(409).json({ error: 'كود الموظف ده مربوط بحساب تاني', code: 'employee_code_taken' });
    }
    db.prepare('UPDATE users SET employee_code = ? WHERE id = ?').run(empCode || null, id);
    audit(req, 'user.employee_code', `${u.name} (#${id}): ${empCode || '—'}`);
  }
  if (allowed_branches !== undefined) {
    if (req.user.role !== 'owner') return res.status(403).json({ error: 'only an owner can set branch bindings' });
    if (allowed_branches !== null && !Array.isArray(allowed_branches)) return res.status(400).json({ error: 'allowed_branches must be an array' });
    const codes = db.prepare('SELECT code FROM branches').all().map(b => b.code);
    for (const c of (allowed_branches || [])) if (!codes.includes(c)) return res.status(400).json({ error: `unknown branch ${c}` });
    const val = Array.isArray(allowed_branches) && allowed_branches.length ? JSON.stringify(allowed_branches) : null;
    db.prepare('UPDATE users SET allowed_branches = ? WHERE id = ?').run(val, id);
    audit(req, 'user.branches', `${u.name} (#${id}): ${val ? allowed_branches.join(',') : 'كل الفروع'}`);
  }
  if (allowed_floors !== undefined) {
    if (!FLOOR_SETTER_ROLES.includes(req.user.role)) return res.status(403).json({ error: 'only a manager or owner can set floor bindings' });
    if (!validateFloorsInput(res, allowed_floors)) return;
    const val = Array.isArray(allowed_floors) && allowed_floors.length ? JSON.stringify(allowed_floors.map(Number)) : null;
    db.prepare('UPDATE users SET allowed_floors = ? WHERE id = ?').run(val, id);
    audit(req, 'user.floors', `${u.name} (#${id}): ${val ? allowed_floors.join(',') : 'كل الأدوار'}`);
  }
  if (order_types !== undefined) {
    if (!MANAGEMENT_ROLES.includes(req.user.role)) return res.status(403).json({ error: 'نوع الطلب بيتظبط من المدير أو المالك بس' });
    const val = normOrderTypes(order_types);
    if (val === false) return res.status(400).json({ error: 'نوع طلب غير معروف', code: 'bad_order_types' });
    db.prepare('UPDATE users SET order_types = ? WHERE id = ?').run(val, id);
    audit(req, 'user.order_types', `${u.name} (#${id}): ${val || 'كل الأنواع'}`);
  }
  if (role && !ROLES.includes(role)) return res.status(400).json({ error: 'bad role' });
  if ((u.role === 'owner' || role === 'owner') && req.user.role !== 'owner') return res.status(403).json({ error: 'only an owner can edit an owner' });
  if (['general_manager', 'admin'].some(r => u.role === r || role === r) && req.user.role !== 'owner') return res.status(403).json({ error: 'only top management can change a general manager or admin' });
  if (pin !== undefined && !/^\d{4,8}$/.test(String(pin))) return res.status(400).json({ error: 'PIN must be 4-8 digits' });
  if (password !== undefined && password !== null && String(password).length < 6) return res.status(400).json({ error: 'password too short' });
  if (username !== undefined && String(username).trim()) {
    const uname = String(username).trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,30}$/.test(uname)) return res.status(400).json({ error: 'bad username' });
    const clash = db.prepare('SELECT id FROM users WHERE username = ? AND id != ?').get(uname, id);
    if (clash) return res.status(409).json({ error: 'username exists' });
    db.prepare('UPDATE users SET username = ? WHERE id = ?').run(uname, id);
  }
  if (is_active === 0 && u.role === 'owner') {
    const others = db.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'owner' AND is_active = 1 AND id != ?").get(id).c;
    if (others === 0) return res.status(409).json({ error: 'cannot deactivate the last owner' });
  }
  db.prepare('UPDATE users SET name = COALESCE(?, name), role = COALESCE(?, role), is_active = COALESCE(?, is_active) WHERE id = ?')
    .run(name ? String(name).trim() : null, role || null, is_active === undefined ? null : (is_active ? 1 : 0), id);
  if (pin !== undefined) {
    db.prepare("UPDATE users SET pin_hash = ?, pin = 'hashed' WHERE id = ?").run(hashPin(pin), id);
    audit(req, 'user.resetPin', `${u.name} (#${id})`);
  }
  if (password !== undefined && password !== null && String(password) !== '') {
    // admin reset: user must change it at next login
    db.prepare('UPDATE users SET password_hash = ?, must_change_password = 1, failed_attempts = 0, locked_until = NULL WHERE id = ?').run(hashSecret(password), id);
    audit(req, 'user.resetPassword', `${u.name} (#${id})`);
  }
  const otherKeys = Object.keys(req.body || {}).filter(k => !['pin', 'password'].includes(k));
  if (otherKeys.length) audit(req, 'user.update', `${u.name} (#${id}): ${otherKeys.join(',')}`);
  res.json(db.prepare('SELECT id, name, role, is_active, username, must_change_password, allowed_branches, allowed_floors, employee_code FROM users WHERE id = ?').get(id));
});

const sessions = new Map(); // token -> { id, name, role } (in-memory; demo-grade, resets on restart)

function audit(req, action, details) {
  try {
    db.prepare('INSERT INTO audit_log (user_name, role, action, details, branch) VALUES (?,?,?,?,?)')
      .run(req.user?.name || null, req.user?.role || null, action, details ? String(details).slice(0, 400) : null, req.user?.branch || '');
  } catch (e) { /* audit never blocks the operation */ }
}

// دفتر تغيير السعر: بيسجل مين غيّر السعر وإمتى ومن كام لكام وليه.
function logPriceChange(req, product, field, oldV, newV, source, reason) {
  try {
    db.prepare(`INSERT INTO price_changes (product_id, product_name, branch, field, old_value, new_value, user_name, user_role, source, reason)
      VALUES (?,?,?,?,?,?,?,?,?,?)`).run(
      product.id, product.name_ar || product.name_en || '', req.user?.branch || '', field,
      oldV == null ? null : Number(oldV), newV == null ? null : Number(newV),
      req.user?.name || null, req.user?.role || null, source || '', reason ? String(reason).slice(0, 200) : null);
  } catch (e) { /* never blocks the sale */ }
}

function hashPin(pin, salt) {
  salt = salt || crypto.randomBytes(8).toString('hex');
  return salt + ':' + crypto.scryptSync(String(pin), salt, 32).toString('hex');
}
function verifyPin(pin, stored) {
  if (!stored) return false;
  const [salt, hex] = stored.split(':');
  if (!salt || !hex) return false;
  const calc = crypto.scryptSync(String(pin), salt, 32).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(calc, 'hex'), Buffer.from(hex, 'hex'));
}

// No public staff list: sign-in is username + PIN (or username + password).

// Per-user floor bindings: a cashier restricted to specific floors cannot
// touch tables on other floors (open/edit/print/void/move/settle). NULL =
// unrestricted; owner/admin/manager are always unrestricted by role.
// Stored as a JSON array of floor ids on users.allowed_floors.
function parseAllowedFloors(row) {
  if (!row) return null;
  if (row.role === 'owner' || row.role === 'admin' || row.role === 'manager' || row.role === 'general_manager') return null;
  try {
    const v = typeof row.allowed_floors === 'string' ? JSON.parse(row.allowed_floors || 'null') : row.allowed_floors;
    return Array.isArray(v) && v.length ? v.map(Number).filter(n => Number.isInteger(n) && n > 0) : null;
  } catch { return null; }
}
const FLOOR_ERR = 'الطاولة دي في دور مش مسموح ليك بيه، راجع المدير';
function floorBlocked(req, tableId) {
  if (!tableId) return false;
  const allowed = req.allowedFloors;
  if (!allowed) return false;
  const tb = db.prepare('SELECT floor FROM tables_map WHERE id = ?').get(Number(tableId));
  return !!tb && !allowed.includes(tb.floor);
}

// Branch scoping on single-order operations (OWASP A01: broken object-level
// authorization). Manager-and-above are unrestricted by role; every other role
// may only touch its own branch's orders. Order ids are sequential, so without
// this any signed-in user could read or act on another branch's order by id.
const UNRESTRICTED_ORDER_ROLES = UNRESTRICTED_ROLES;
function orderBranchBlocked(req, order) {
  if (!order || UNRESTRICTED_ORDER_ROLES.includes(req.user.role)) return false;
  return order.branch !== req.user.branch;
}
const ORDER_BRANCH_ERR = 'الطلب ده مش بتاع فرعك';

// Branch scoping for reports & aggregates: a branch-bound user sees only his own
// branch in everything; top management sees all branches.
// Unrestricted roles keep the all-branch view and may narrow it with ?branch=.
const reportBranch = (req) => (UNRESTRICTED_ROLES.includes(req.user.role) ? (req.query && req.query.branch ? String(req.query.branch).slice(0, 40) : null) : req.user.branch);
const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const bw = (br, col) => (br ? ` AND ${col} = ?` : '');
const ba = (br) => (br ? [br] : []);

function verifySecret(secret, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, hash] = stored.split(':');
  const calc = crypto.scryptSync(String(secret || ''), salt, 32).toString('hex');
  try { return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(calc, 'hex')); } catch (e) { return false; }
}
function hashSecret(secret) {
  const salt = crypto.randomBytes(8).toString('hex');
  return salt + ':' + crypto.scryptSync(String(secret), salt, 32).toString('hex');
}
// Per-user branch bindings (coordinator spec 2026-11-25): a user may be bound
// to one or more branches; owner/admin/manager are always unrestricted.
// Returns null for unrestricted, else an array of allowed branch codes.
// v2.12: الفروع اللي المستخدم بيشوف دليل الموردين والعملاء بتاعها. null = كل الفروع (مالك/أدمن).
function visibleBranches(req) {
  const u = (req && req.user) || {};
  if (UNRESTRICTED_ROLES.includes(u.role)) return null;
  const a = (req && req.allowedBranches) || parseAllowedBranches(u);
  if (Array.isArray(a) && a.length) return a;
  return u.branch ? [u.branch] : [];
}
// v2.19: المالك لما ينشئ عميل أو مورد جديد بيحدد فروعه صريح (شرائح). بترجع null لو الاختيار غلط.
function pickBranchCodes(list) {
  const codes = db.prepare('SELECT code FROM branches').all().map(r => r.code);
  let l = list;
  if (l === '*') l = codes;
  if (!Array.isArray(l) || !l.length) return null;
  l = [...new Set(l.map(String))];
  for (const c of l) if (!codes.includes(c)) return null;
  return l;
}
function supplierVisibleIds(req) {
  const brs = visibleBranches(req);
  if (!brs) return null;
  if (!brs.length) return [];
  const bound = db.prepare('SELECT DISTINCT supplier_id FROM supplier_branches WHERE branch_code IN (' + brs.map(() => '?').join(',') + ')').all(...brs).map(r => r.supplier_id);
  // a supplier with no branch rows at all is legacy/unmapped and stays shared with everyone
  const anyRows = new Set(db.prepare('SELECT DISTINCT supplier_id FROM supplier_branches').all().map(r => r.supplier_id));
  const unbound = db.prepare('SELECT id FROM suppliers').all().map(r => r.id).filter(id => !anyRows.has(id));
  return [...new Set([...bound, ...unbound])];
}
// v2.12: العملاء اللي المستخدم بيشوفهم في الدليل. العميل اللي مالوش أي ربط فروع = قديم/مشترك، فبيظهر للكل.
// عميل مالوش ربط بس ليه طلب في فرع المستخدم يفضل متاح (الشاشات والطلبات القديمة ما تتكسرش).
function customerVisibleIds(req) {
  const brs = visibleBranches(req);
  if (!brs) return null;
  if (!brs.length) return [];
  const bound = db.prepare('SELECT DISTINCT customer_id FROM customer_branches WHERE branch_code IN (' + brs.map(() => '?').join(',') + ')').all(...brs).map(r => r.customer_id);
  const anyRows = new Set(db.prepare('SELECT DISTINCT customer_id FROM customer_branches').all().map(r => r.customer_id));
  const unbound = db.prepare('SELECT id FROM customers').all().map(r => r.id).filter(id => !anyRows.has(id));
  return [...new Set([...bound, ...unbound])];
}
function customerVisible(req, id) {
  const ids = customerVisibleIds(req);
  if (!ids) return true;
  if (ids.includes(Number(id))) return true;
  const brs = visibleBranches(req) || [];
  if (!brs.length) return false;
  return !!db.prepare('SELECT 1 FROM orders WHERE customer_id = ? AND branch IN (' + brs.map(() => '?').join(',') + ') LIMIT 1').get(Number(id), ...brs);
}
function parseAllowedBranches(row) {
  if (!row) return null;
  if (UNRESTRICTED_ROLES.includes(row.role)) return null;
  try {
    const v = typeof row.allowed_branches === 'string' ? JSON.parse(row.allowed_branches || 'null') : row.allowed_branches;
    return Array.isArray(v) && v.length ? v.filter(x => typeof x === 'string') : null;
  } catch { return null; }
}

function issueSession(res, row, branch, mustChange) {
  const allowed = parseAllowedBranches(row);
  // v2.20: الدخول ممكن يكون على فرع رئيسي أو على فرع وصول مؤقت ساري من طاقم
  const temp = allowed ? activeTempBranches(row.employee_code) : [];
  const effective = allowed ? [...new Set([...allowed, ...temp])] : null;
  let branchCode = String(branch || '');
  if (effective) {
    if (!branchCode && effective.length === 1) branchCode = effective[0]; // single-branch user: auto-selected
    if (branchCode && !effective.includes(branchCode)) {
      audit({ user: null }, 'auth.login_branch_denied', `${row.name} · ${branchCode}`);
      return res.status(403).json({ error: 'الحساب ده مش متربط بالفرع ده', allowed_branches: allowed });
    }
  }
  const br = db.prepare('SELECT code, name_ar FROM branches WHERE code = ? AND visible = 1').get(branchCode);
  if (!br) return res.status(400).json({ error: 'branch required' });
  const onTemp = !!(allowed && temp.includes(br.code) && !allowed.includes(br.code));
// v3.44: الاسم الحقيقي من مصدر واحد (مخزن مستخدمي الهب) — مفيش نسخة محلية في الكاشير
function hubUserName(username) {
  try {
    const f = path.resolve(__dirname, '..', '..', '..', 'data', 'auth.db');
    if (!username || !fs.existsSync(f)) return '';
    const h = new Database(f, { readonly: true });
    const r = h.prepare('SELECT name FROM users WHERE username=? AND is_active=1').get(String(username));
    h.close();
    return r && r.name ? String(r.name) : '';
  } catch (e) { return ''; }
}
  const user = { id: row.id, name: (hubUserName(row.username) || row.name), role: row.role, branch: br.code, branch_name: br.name_ar };
  const token = crypto.randomBytes(24).toString('hex');
  sessions.set(token, { ...user, created: Date.now(), expires: Date.now() + sessionTtlMs() }); // v3.53: created للسقف المطلق
  audit({ user }, 'auth.login', `${row.name} · ${br.code}${onTemp ? ' · temp access' : ''}`);
  res.json({ ...user, username: row.username || null, token, must_change_password: !!mustChange, allowed_branches: allowed, temp_branches: temp, on_temp_branch: onTemp, allowed_floors: parseAllowedFloors(row) });
}

// v2.51: دخول موحّد — الجلسة جاية من الهب (كوكي fh_sso) فمفيش تسجيل دخول تاني جوه الكاشير
app.post('/api/auth/sso', (req, res) => {
  const s = req.sso;
  if (!s) return res.status(401).json({ error: 'login required' });
  const cols = 'id, name, role, username, password_hash, pin_hash, must_change_password, allowed_branches, allowed_floors, employee_code';
  const uname = String(s.u || '').toLowerCase();
  let row = db.prepare(`SELECT ${cols} FROM users WHERE lower(username) = ?`).get(uname);
  if (row) {
    // v3.52: حساب موقوف في الكاشير مبقاش بيتشغّل من الهوية المركزية — الإيقاف المحلي بيسري
    const act = db.prepare('SELECT is_active FROM users WHERE id = ?').get(row.id);
    if (act && !act.is_active) {
      audit({ user: null }, 'auth.sso_suspended', uname);
      // v3.81: الرسالة بتقول مين يفعّله وإزاي — مفيش 403 صامت في وش الموظف
      return res.status(403).json({
        error: 'الحساب موقوف في الكاشير',
        code: 'suspended',
        username: uname,
        who: 'المالك',
        how: 'شاشة المستخدمين في الهب → فعّل الحساب (أو من إعدادات الكاشير)',
        detail: 'الحساب موجود في الهوية المركزية بس موقوف محليًا في الكاشير، فمش بيقدر يبيع.',
      });
    }
    // v3.52: دور الحساب اللي جاي من الهوية بيتزامن مع الخريطة الموحّدة (لو الحساب متولّد من الهوية، مفيش كلمة سر محلية)
    if (row.password_hash === null && row.role !== appRole('cashier', s.r)) {
      const wr = appRole('cashier', s.r);
      db.prepare('UPDATE users SET role = ? WHERE id = ?').run(wr, row.id);
      row.role = wr;
      audit({ user: null }, 'auth.sso_sync_role', uname + ' · ' + wr);
    }
    // v2.56: الفروع بقت من الهوية المركزية — النقل بين الفروع بيسري من غير ما نعمل حساب جديد
    const wantBr = JSON.stringify(Array.isArray(s.br) && s.br.length ? s.br : ['b1']);
    if (String(row.allowed_branches || '') !== wantBr) {
      db.prepare('UPDATE users SET allowed_branches = ? WHERE id = ?').run(wantBr, row.id);
      row.allowed_branches = wantBr;
      audit({ user: null }, 'auth.sso_sync_branches', uname + ' · ' + wantBr);
    }
  }
  if (!row) {
    // مفيش حساب مطابق في الكاشير → بنعمله من بيانات الهوية (إضافة بس، مفيش تعديل على موجود)
    const wantRole = appRole('cashier', s.r); // v3.52: خريطة واحدة — admin مبقاش owner
    const ins = db.prepare("INSERT INTO users (name, pin, pin_hash, role, is_active, allowed_branches, username, password_hash, must_change_password) VALUES (?,?,?,?,1,?,?,NULL,0)")
      .run(String(s.n || s.u || 'موظف'), '', null, wantRole, JSON.stringify(Array.isArray(s.br) && s.br.length ? s.br : ['b1']), uname);
    row = db.prepare(`SELECT ${cols} FROM users WHERE id = ?`).get(Number(ins.lastInsertRowid));
    audit({ user: null }, 'auth.sso_provision', uname + ' · ' + wantRole);
  }
  // v3.56: الهب ممكن يطلب فرع معيّن (لوحة المالك لكل فرع)؛ issueSession بيرفض أي فرع مش مسموح للحساب
  const askBr = String((req.body && req.body.branch) || '').trim();
  const branch = askBr || (Array.isArray(s.br) && s.br[0]) || 'b1';
  return issueSession(res, row, branch, false);
});

app.post('/api/auth/login', (req, res) => {
  const { pin, username, password, branch } = req.body || {};
  if (typeof username !== 'string' || (pin === undefined && typeof password !== 'string')) return res.status(400).json({ error: 'username and PIN required' });
  // v2.42: حد المحاولات لكل حساب على حدة — كل نقطة كاشير ليها حسابها، فالفتح الصبح من نفس شبكة الفرع مايتقفلش
  if (!rateCheck('login:' + (req.ip || 'local') + ':' + username.trim().toLowerCase(), Number(process.env.LOGIN_USER_LIMIT) || 10, 60_000)) return res.status(429).json({ error: 'too many attempts, wait a minute' });
  if (pin !== undefined && (typeof pin !== 'string' && typeof pin !== 'number')) return res.status(400).json({ error: 'bad PIN' });
  const row = db.prepare('SELECT id, name, role, username, password_hash, pin_hash, failed_attempts, locked_until, must_change_password, allowed_branches, allowed_floors, employee_code FROM users WHERE username = ? AND is_active = 1')
    .get(username.trim().toLowerCase());
  const usePin = pin !== undefined;
  const bad = usePin ? 'wrong username or PIN' : 'wrong username or password';
  if (!row) { audit({ user: null }, 'auth.login_fail', `username:${username.slice(0, 40)}`); return res.status(401).json({ error: bad }); }
  if (row.locked_until && new Date(row.locked_until.replace(' ', 'T')) > new Date()) {
    return res.status(423).json({ error: 'account locked, try later', locked_until: row.locked_until });
  }
  const good = usePin ? verifyPin(String(pin), row.pin_hash) : verifySecret(password, row.password_hash);
  if (!good) {
    // per-account lockout after repeated failures (same for PIN and password)
    const fails = (row.failed_attempts || 0) + 1;
    const lock = fails >= opsNum('login_max_fails');
    db.prepare("UPDATE users SET failed_attempts = ?, locked_until = CASE WHEN ? THEN datetime('now','localtime','+" + opsNum('login_lock_min') + " minutes') ELSE locked_until END WHERE id = ?")
      .run(lock ? 0 : fails, lock ? 1 : 0, row.id);
    audit({ user: null }, 'auth.login_fail', `${row.username} · ${fails}${lock ? ' · locked' : ''}`);
    return res.status(lock ? 423 : 401).json({ error: lock ? 'account locked, try later' : bad });
  }
  db.prepare('UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = ?').run(row.id);
  return issueSession(res, row, branch, usePin ? false : row.must_change_password);
});

// change own password (required after admin-created accounts: must_change_password)
app.post('/api/auth/change-password', (req, res) => {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const sess = sessions.get(token);
  if (!sess) return res.status(401).json({ error: 'login required' });
  const { current, next } = req.body || {};
  if (!next || String(next).length < 6) return res.status(400).json({ error: 'password too short' });
  const row = db.prepare('SELECT id, password_hash FROM users WHERE id = ?').get(sess.id);
  if (!row || !verifySecret(current, row.password_hash)) return res.status(401).json({ error: 'wrong current password' });
  db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0, failed_attempts = 0, locked_until = NULL WHERE id = ?').run(hashSecret(next), row.id);
  // v3.53: تغيير كلمة السر بيقتل كل جلسات الحساب (ومنها الجلسة الحالية)
  for (const [k, v] of sessions) if (v.id === row.id) sessions.delete(k);
  audit({ user: sess }, 'auth.password_change', sess.name);
  res.json({ ok: true });
});

// Manager approval gate for discounts, voids and refunds: the cashier stays
// logged in, a manager approves with their own PIN (or username+password) and
// the single sensitive action then runs under the manager's identity.
// Approval tokens are single-use and expire after 90 seconds.
const managerApprovals = new Map(); // token -> { name, role, expires, used }
const managerGateFails = new Map(); // ip -> { fails, lockedUntil }

function roleLabelAr(role) {
  return ({ owner: 'أدمن (مالك)', admin: 'مدير حسابات', manager: 'مدير صالة', cashier: 'كاشير', kitchen: 'مطبخ', driver: 'طيار', stock_keeper: 'أمين مخزن', hr_manager: 'موارد بشرية', employee: 'موظف' })[role] || role || '';
}

const GATE_LOCK_MS = 5 * 60 * 1000; // v3.53: مهلة قصيرة (٥ دقايق) بدل مهلة دخول الحساب
app.post('/api/auth/verify-manager', (req, res) => {
  const ip = req.ip || 'unknown';
  const { pin, username, password } = req.body || {};
  // v3.53: القفل على الحساب نفسه، والـIP كمان — قبل كده كان على الـIP بس، فمحاولات كتير من نفس الجهاز كانت بتقفل الكاشير كله أو تعدّي بلا قفل
  const gateKeys = [];
  // بالحساب لما اليوزر معروف؛ مسار الـPIN لوحده مالوش حساب يتقفل عليه، فبيقفل على الجهاز
  if (username != null) gateKeys.push('u:' + String(username).trim().toLowerCase());
  else gateKeys.push('ip:' + ip);
  if (gateKeys.some((k) => { const r = managerGateFails.get(k); return r && r.lockedUntil > Date.now(); })) {
    return res.status(429).json({ error: 'محاولات كتير غلط — استنى 5 دقايق وجرب تاني' });
  }
  let hit = null;
  if (username != null || password != null) {
    const u = db.prepare("SELECT id, name, role, password_hash FROM users WHERE username = ? AND role IN ('owner','manager','admin','general_manager') AND is_active = 1").get(String(username || ''));
    if (u && u.password_hash && verifySecret(String(password || ''), u.password_hash)) hit = u;
  } else {
    const managers = db.prepare("SELECT id, name, role, pin_hash FROM users WHERE role IN ('owner','manager','admin','general_manager') AND is_active = 1").all();
    hit = managers.find(m => verifyPin(String(pin || ''), m.pin_hash));
  }
  if (!hit) {
    for (const k of gateKeys) {
      const rec = managerGateFails.get(k) || { fails: 0, lockedUntil: 0 };
      rec.fails += 1;
      if (rec.fails >= opsNum('login_max_fails')) { rec.lockedUntil = Date.now() + GATE_LOCK_MS; rec.fails = 0; }
      managerGateFails.set(k, rec);
    }
    return res.status(401).json({ error: 'not a manager PIN' });
  }
  for (const k of gateKeys) managerGateFails.delete(k);
  const token = crypto.randomBytes(24).toString('hex');
  // 10-minute TTL: a discount approved at the cart must survive until the order is fired; still single-use
  managerApprovals.set(token, { name: hit.name, role: hit.role, expires: Date.now() + 10 * 60 * 1000, used: false });
  // sweep expired tokens occasionally
  if (managerApprovals.size > 200) for (const [k, v] of managerApprovals) if (v.expires < Date.now()) managerApprovals.delete(k);
  audit(req, 'auth.manager_approval', `${hit.name} (${roleLabelAr(hit.role)})`);
  res.json({ ok: true, manager: hit.name, role: hit.role, role_label: roleLabelAr(hit.role), approval_token: token });
});

// Gate for edits after an order is fired: the action passes when the session user
// already holds the permission (a manager doing it themselves), or carries a valid
// single-use manager approval token. Returns the audit identities, or sends 403.
const EDIT_AFTER_FIRE_MSG = 'التعديل بعد الإرسال محتاج مدير صالة أو مدير حسابات';
function managerGate(req, res, permKeys, strictApprover = false) {
  if (canPerm(req.user, permKeys)) {
    return { requestedBy: req.user.name, approvedBy: req.user.name, approvedRole: req.user.role, self: true };
  }
  const tok = String(req.headers['x-manager-approval'] || '');
  const ap = tok && managerApprovals.get(tok);
  if (ap && !ap.used && ap.expires > Date.now()) {
    // strict gates (table moves, waste decisions): the approver themselves must hold the permission
    if (strictApprover) {
      const pairs = permKeys.flatMap(k => PERM_KEY_MAP[k] || []);
      if (!hasAnyPerm({ role: ap.role }, pairs)) {
        res.status(403).json({ error: 'المدير ده مالوش الصلاحية دي' });
        return null;
      }
    }
    ap.used = true;
    return { requestedBy: req.user.name, approvedBy: ap.name, approvedRole: ap.role };
  }
  res.status(403).json({ error: EDIT_AFTER_FIRE_MSG });
  return null;
}
function approvalSuffix(g) {
  return g.self ? `بواسطة: ${g.approvedBy} (${roleLabelAr(g.approvedRole)})` : `طلب من: ${g.requestedBy} · وافق: ${g.approvedBy} (${roleLabelAr(g.approvedRole)})`;
}

app.post('/api/auth/logout', async (req, res) => {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const sess = sessions.get(token);
  if (sess) audit({ user: sess }, 'auth.logout', sess.name);
  sessions.delete(token);
  // v3.42: الخروج بيمسح جلسة الكاشير بس (fh_sess_cashier). قبل كده كوكي الهب كانت بتفضل،
  // فالواجهة كانت بتسجّله تاني لوحده و«خروج» يبان كأنه مش شغال. باقي التطبيقات ما بتتأثرش.
  // v3.91: خروج كامل — إلغاء الجلسة على السيرفر (الهب) + مسح كل كوكيز المنظومة.
  // قبل كده كان بيمسح كوكي الكاشير بس، والرجوع بالزرار كان بيرجّع لبقية التطبيقات مسجّلة.
  let cookies = [ssoCore.clearCookieHeader('cashier')];
  try { cookies = (await fhLogout.revoke(req)).cookies; } catch (e) { console.error('logout-revoke-failed', e && e.message); }
  try { res.setHeader('set-cookie', cookies); } catch (e) {}
  res.json({ ok: true });
});

// ---- permissions (matrix is data; owner views/edits; everyone can read their own resolved set) ----
app.get('/api/permissions/me', (req, res) => {
  const rows = db.prepare('SELECT feature, action, allowed FROM role_permissions WHERE role = ?').all(req.user.role);
  const perms = {};
  for (const r of rows) { if (!r.allowed) continue; (perms[r.feature] = perms[r.feature] || {})[r.action] = 1; }
  res.json({ role: req.user.role, perms, order_types: orderTypesOf(req.user.id) });
});

// top management (owner, general_manager) edits the matrix. A general manager cannot edit owner/admin/general_manager rows.
const SENSITIVE_PERMS = {
  'dayclose.reopen': 'إعادة فتح يوم مقفول وتعديل أرقامه',
  'dayclose.close': 'قفل اليوم (بيمنع أي بيع بعده)',
  'settings.edit': 'تغيير إعدادات النظام',
  'users.create': 'إنشاء مستخدمين جدد', 'users.edit': 'تعديل المستخدمين وكلمات السر والأدوار',
  'menu.delete': 'حذف أصناف المنيو', 'menu.edit': 'تعديل الأسعار والمنيو',
  'dailyprices.edit': 'تعديل أسعار اليوم', 'vault.edit': 'تعديل الخزنة', 'inventory.edit': 'تعديل المخزون',
  'discounts.approve': 'اعتماد الخصومات', 'voids_refunds.approve': 'اعتماد الإلغاء والمرتجعات',
  'bills.export': 'تصدير الفواتير', 'audit.export': 'تصدير سجل المراجعة', 'reports.export': 'تصدير التقارير',
  'customers.export': 'تصدير بيانات العملاء', 'purchases.edit': 'تعديل المشتريات',
};
const isTop = (u) => u.role === 'owner' || u.role === 'general_manager';
app.get('/api/permissions', (req, res) => {
  if (!isTop(req.user)) return res.status(403).json({ error: 'owner or general manager only' });
  const rows = db.prepare('SELECT role, feature, action, allowed FROM role_permissions').all();
  res.json({ roles: ROLES, features: FEATURES, rows, sensitive: SENSITIVE_PERMS });
});

app.put('/api/permissions', (req, res) => {
  if (!isTop(req.user)) return res.status(403).json({ error: 'owner or general manager only' });
  const { role, feature, action, allowed, confirm } = req.body || {};
  if (role === 'owner') return res.status(400).json({ error: 'owner permissions are not editable' });
  if (req.user.role !== 'owner' && ['admin', 'general_manager'].includes(role)) return res.status(403).json({ error: 'only the owner edits this role' });
  if (!ROLES.includes(role) || !FEATURES[feature] || !FEATURES[feature].includes(action)) {
    return res.status(400).json({ error: 'unknown role/feature/action' });
  }
  const key = feature + '.' + action;
  // sensitive grant: the first call answers 409 with the warning; the grant is saved only when sent again with confirm:true
  if (allowed && SENSITIVE_PERMS[key] && confirm !== true) {
    return res.status(409).json({ error: 'confirmation required', code: 'confirm_required', permission: key, warning: SENSITIVE_PERMS[key] });
  }
  db.prepare('INSERT INTO role_permissions (role, feature, action, allowed) VALUES (?,?,?,?) ON CONFLICT(role, feature, action) DO UPDATE SET allowed = excluded.allowed')
    .run(role, feature, action, allowed ? 1 : 0);
  audit(req, 'perms.change', `${role} · ${key} → ${allowed ? 1 : 0}${allowed && SENSITIVE_PERMS[key] ? ' · SENSITIVE confirmed' : ''}`);
  res.json({ ok: true });
});

// ---- machine API keys: one rotatable key per source app, separate from user logins ----
app.get('/api/integrations/keys', (req, res) => {
  if (req.user.role !== 'owner') return res.status(403).json({ error: 'owner only' });
  res.json(db.prepare('SELECT app, active, created_at, rotated_at FROM api_keys ORDER BY app').all());
});
app.get('/api/link/pending', (req, res) => {
  if (!isTop(req.user)) return res.status(403).json({ error: 'owner only' });
  db.prepare('DELETE FROM link_requests WHERE used = 1 OR created < ?').run(Date.now() - 600000);
  const rows = db.prepare('SELECT id AS request_id, code, client, client_name, ip, created FROM link_requests WHERE used = 0 AND created > ? ORDER BY created DESC').all(Date.now() - 600000);
  res.json({ ok: 1, pending: rows, app: LINK_APP, name_ar: LINK_NAME });
});
app.post('/api/link/cancel', (req, res) => {
  if (!isTop(req.user)) return res.status(403).json({ error: 'owner only' });
  const id = String((req.body || {}).request_id || ''), r = db.prepare('SELECT client_name, ip FROM link_requests WHERE id = ?').get(id);
  if (!r) return res.status(404).json({ error: 'not found' });
  db.prepare('DELETE FROM link_requests WHERE id = ?').run(id); audit(req, 'link_cancel', (r.client_name || 'طلب') + ' من ' + r.ip + ' — اتلغى');
  res.json({ ok: 1 });
});
app.post('/api/integrations/keys/rotate', (req, res) => {
  if (req.user.role !== 'owner') return res.status(403).json({ error: 'owner only' });
  const app = String((req.body || {}).app || '').trim().toLowerCase();
  if (!/^[a-z0-9-]{2,30}$/.test(app)) return res.status(400).json({ error: 'bad app name' });
  const key = newApiKey();
  db.prepare("UPDATE api_keys SET active = 0 WHERE app = ?").run(app);
  db.prepare("INSERT INTO api_keys (app, key, active, rotated_at) VALUES (?,?,1,datetime('now','localtime'))").run(app, key);
  audit(req, 'integrations.key_rotate', app);
  res.json({ app, key }); // shown once, to the owner only
});

// ---- attendance punch intake from the HR/fingerprint system (machine, X-FH-Key) ----
// employee_code only, never biometric data. Coordinator rule: HR sends punches directly to cost;
// the cashier keeps ONLY a local copy for its own shift check and never forwards. Dedupe by event_id.
app.post('/api/events/attendance', async (req, res) => {
  if (!machineKeyOk(req)) return res.status(401).json({ error: 'bad key' });
  const { event_id, employee_code, branch, ts, type, method, device_id, source, demo } = req.body || {};
  if (!event_id || !employee_code || !ts || !['in', 'out', 'break_start', 'break_end'].includes(type)) {
    return res.status(400).json({ error: 'event_id, employee_code, ts and type (in/out/break_start/break_end) required' });
  }
  try {
    db.prepare('INSERT INTO attendance_punches (event_id, employee_code, branch, ts, type, method, device_id, source, demo) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(String(event_id), String(employee_code), String(branch || ''), String(ts), type, method || null, device_id || null, source || req.machineApp || 'unknown', demo === false ? 0 : 1);
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) return res.json({ ok: true, dedup: true });
    throw e;
  }
  audit({ user: null }, 'attendance.receive', `${employee_code} · ${type} · ${source || req.machineApp || ''}`);
  res.status(201).json({ ok: true, forwarded: false, note: 'local copy only - HR sends to cost directly' });
});

app.get('/api/events/attendance', (req, res) => {
  // reached either via machine key (middleware skip) or via session gated by attendance.view
  const since = Number(req.query.since || 0);
  res.json(db.prepare('SELECT event_id, employee_code, branch, ts, type, method, device_id, source, demo FROM attendance_punches WHERE id > ? ORDER BY id LIMIT 500').all(since));
});

// ---- v2.20: وصول مؤقت بين الفروع من طاقم (إعارة/انتداب) — ماكينة، X-FH-Key، بدون جلسة ----
// العقد: { event_id, action: 'grant'|'cancel', employee_code, branch, starts_at, ends_at, loan_id, demo }
// الحدث بيترفض لو المفتاح غلط (401) أو الفرع مش موجود (400) أو الفرع مقفول (409) أو المدة أطول من 90 يوم (422).
// التكرار بنفس event_id بيرجع dedup من غير ما يضيف صف. المفتاح مش بيتسجل في أي لوج.
app.post('/api/events/temp-access', (req, res) => {
  if (!machineKeyOkStrict(req)) return res.status(401).json({ error: 'bad key' });
  const b = req.body || {};
  const eventId = String(b.event_id || '').trim().slice(0, 80);
  const action = String(b.action || '').trim();
  const code = String(b.employee_code || '').trim().slice(0, 40);
  const branch = String(b.branch || '').trim();
  const loanId = b.loan_id ? String(b.loan_id).trim().slice(0, 60) : null;
  if (!eventId || !code) return res.status(400).json({ error: 'event_id and employee_code required', code: 'bad_event' });
  if (!['grant', 'cancel'].includes(action)) return res.status(400).json({ error: 'action must be grant or cancel', code: 'bad_action' });
  const br = db.prepare('SELECT code, visible FROM branches WHERE code = ?').get(branch);
  if (!br) return res.status(400).json({ error: 'unknown branch', code: 'bad_branch' });
  if (!br.visible) return res.status(409).json({ error: 'الفرع ده مقفول', code: 'branch_closed' });
  const seen = db.prepare('SELECT event_id FROM temp_grants WHERE event_id = ? OR cancel_event_id = ?').get(eventId, eventId);
  if (seen) return res.json({ ok: true, dedup: true, cancelled: 0 });
  if (action === 'grant') {
    const st = normGrantTs(b.starts_at, false);
    const en = normGrantTs(b.ends_at, true);
    if (!st || !en) return res.status(400).json({ error: 'starts_at and ends_at required (YYYY-MM-DD or ISO)', code: 'bad_dates' });
    if (en <= st) return res.status(400).json({ error: 'ends_at must be after starts_at', code: 'bad_dates' });
    const days = Math.round((Date.parse(en.replace(' ', 'T')) - Date.parse(st.replace(' ', 'T'))) / 86400000);
    // v2.27: قرار المالك — مفيش حد أقصى لمدة الوصول المؤقت. حد اختياري مقفول بمتغير بيئة السيرفر (TEMP_ACCESS_MAX_DAYS)، الافتراضي 0 = بلا حد، ومالوش واجهة.
    const maxDays = Math.max(0, parseInt(process.env.TEMP_ACCESS_MAX_DAYS || '0', 10) || 0);
    if (!(days >= 0)) return res.status(400).json({ error: 'ends_at must be after starts_at', code: 'bad_dates' });
    if (maxDays && days > maxDays) return res.status(422).json({ error: `مدة الوصول المؤقت أقصاها ${maxDays} يوم`, code: 'temp_too_long', max_days: maxDays });
    try {
      db.prepare("INSERT INTO temp_grants (event_id, employee_code, branch, starts_at, ends_at, status, loan_id, source, demo) VALUES (?,?,?,?,?,'active',?,?,?)")
        .run(eventId, code, branch, st, en, loanId, req.machineApp || 'unknown', b.demo === false ? 0 : 1);
    } catch (err) {
      if (String(err.message).includes('UNIQUE')) return res.json({ ok: true, dedup: true });
      throw err;
    }
    audit({ user: null }, 'temp_access.grant', `${code} · ${branch} · ${st} → ${en}${loanId ? ' · loan ' + loanId : ''} · ${req.machineApp || ''}`);
    const matched = db.prepare('SELECT id, name FROM users WHERE employee_code = ?').all(code);
    return res.status(201).json({ ok: true, grant: { employee_code: code, branch, starts_at: st, ends_at: en }, users_matched: matched.length });
  }
  const sql = "UPDATE temp_grants SET status = 'cancelled', cancelled_at = datetime('now','localtime'), cancel_event_id = ? WHERE employee_code = ? AND branch = ? AND status = 'active'" + (loanId ? ' AND loan_id = ?' : '');
  const args = loanId ? [eventId, code, branch, loanId] : [eventId, code, branch];
  const r = db.prepare(sql).run(...args);
  audit({ user: null }, 'temp_access.cancel', `${code} · ${branch} · ${r.changes} grant(s)${loanId ? ' · loan ' + loanId : ''}`);
  res.json({ ok: true, cancelled: r.changes });
});

// المالك والإدارة العليا بس: قائمة الوصول المؤقت (ساري ومنتهي وملغي) مع اسم الحساب المربوط بالكود.
app.get('/api/temp-access', (req, res) => {
  if (!TOP_MANAGEMENT_ROLES.includes(req.user.role)) return res.status(403).json({ error: 'الإدارة العليا بس' });
  const now = db.prepare("SELECT datetime('now','localtime') AS n").get().n;
  const grants = db.prepare(`SELECT t.event_id, t.employee_code, t.branch, t.starts_at, t.ends_at, t.status, t.loan_id, t.source, t.demo, t.created_at,
      (SELECT u.name FROM users u WHERE u.employee_code = t.employee_code LIMIT 1) AS user_name,
      (SELECT u.id FROM users u WHERE u.employee_code = t.employee_code LIMIT 1) AS user_id
    FROM temp_grants t ORDER BY CASE t.status WHEN 'active' THEN 0 ELSE 1 END, t.ends_at DESC LIMIT 200`).all();
  res.json({ grants, now });
});

app.put('/api/settings', (req, res) => {
  // selling on account (آجل) is off unless top management turns it on; only owner/admin may change the switch
  if (req.body && typeof req.body === 'object' && 'deferred_enabled' in req.body) {
    if (!UNRESTRICTED_ROLES.includes(req.user.role)) return res.status(403).json({ error: 'تفعيل البيع بالآجل من الإدارة العليا فقط' });
    req.body.deferred_enabled = (String(req.body.deferred_enabled) === '1' || req.body.deferred_enabled === true) ? '1' : '0';
  }
  // the old VAT keys only count when they CHANGE the stored value (a screen that resends the whole form is not an edit)
  if (req.body && typeof req.body === 'object') {
    const cur = allSettings();
    for (const k of ['vat_rate', 'vat_enabled']) if (k in req.body && String(req.body[k]) === String(cur[k] ?? '')) delete req.body[k];
    if (('vat_rate' in req.body || 'vat_enabled' in req.body) && !CHARGE_EDITORS.includes(req.user.role)) return res.status(403).json({ error: 'الضريبة والخدمة من الإدارة العليا فقط' });
  }
  const allowed = ['store_name_ar', 'store_name_en', 'business_type', 'vat_rate', 'vat_enabled', 'tax_reg_no', 'receipt_footer_ar', 'receipt_footer_en', 'hotline', 'low_stock_alerts', 'default_delivery_fee', 'daily_sales_target', 'default_payment_method', 'deferred_limit', 'deferred_enabled', 'printer_receipt_host', 'printer_captain_host', 'captain_printer', 'printer_kitchen_host', 'printer_bar_host', 'low_stock_default', 'fraud_voids_min', 'fraud_discount_min', 'fraud_window_days', 'fraud_after_close_hours', 'fraud_cancel_min', 'fraud_cancel_days', 'dayclose_print_mode'];
  // numbers must be sane: a typo like VAT -100 or "abc" would put Infinity/NaN into every receipt
  const RANGE = { vat_rate: [0, 30], default_delivery_fee: [0, 10000], daily_sales_target: [0, 1e9], deferred_limit: [0, 1e7], low_stock_default: [0, 100000], fraud_voids_min: [0, 10000], fraud_discount_min: [0, 10000],
    fraud_window_days: [1, 365], fraud_after_close_hours: [0, 72], fraud_cancel_min: [0, 10000], fraud_cancel_days: [1, 365] };
  const bodyIn = req.body && typeof req.body === 'object' ? req.body : {};
  const badKeys = allowed.filter((k) => {
    if (!(k in bodyIn)) return false;
    const v = bodyIn[k];
    if (v !== null && typeof v === 'object') return true;
    if (!RANGE[k]) return false;
    if (v === '' || v === null) return false;
    const n = typeof v === 'number' ? v : (typeof v === 'string' ? Number(v) : NaN);
    return !Number.isFinite(n) || n < RANGE[k][0] || n > RANGE[k][1];
  });
  if (badKeys.length) return res.status(400).json({ error: 'bad_setting', keys: badKeys });
  for (const k of allowed) if (k in req.body) setSetting(k, req.body[k]);
  // v2.41: أول ما المالك يحفظ اسم محل حقيقي، لافتات «نسخة تجريبية» بتتشال تلقائيًا
  if (typeof req.body.store_name_ar === 'string' && req.body.store_name_ar.replace(/\s*-\s*نسخة تجريبية\s*$/, '').trim().length >= 2) clearDemoLabels(req.body.store_name_ar, req.body.store_name_en);
  // the old single VAT switch and rate now steer the dine-in tax rule (older screens keep working)
  if ('vat_rate' in req.body || 'vat_enabled' in req.body) {
    const dt = db.prepare("SELECT id FROM charge_rules WHERE order_type='dine_in' AND kind='tax' ORDER BY sort, id LIMIT 1").get();
    if (dt) { if ('vat_rate' in req.body && Number.isFinite(Number(req.body.vat_rate))) db.prepare('UPDATE charge_rules SET value = ? WHERE id = ?').run(round2(Number(req.body.vat_rate)), dt.id); if ('vat_enabled' in req.body) db.prepare('UPDATE charge_rules SET enabled = ? WHERE id = ?').run(String(req.body.vat_enabled) === '1' ? 1 : 0, dt.id); }
  }
  audit(req, 'settings.update', Object.keys(req.body || {}).filter(k => allowed.includes(k)).join(','));
  res.json(allSettings());
});

// ---------- feature registry for top management (v2.30) ----------
app.get('/api/features', (req, res) => res.json({ features: listFeatures(db, CHARGE_EDITORS.includes(req.user.role)), can_edit: CHARGE_EDITORS.includes(req.user.role) }));
app.put('/api/features/:key', (req, res) => {
  if (!CHARGE_EDITORS.includes(req.user.role)) return res.status(403).json({ error: 'تشغيل وإيقاف الميزات من الإدارة العليا فقط' });
  const f = FEATURE_BY_KEY[req.params.key];
  if (!f) return res.status(404).json({ error: 'unknown_feature' });
  if (f.locked) return res.status(400).json({ error: 'locked_feature', message: 'ميزة أساسية ما تتقفلش' });
  const on = req.body && (req.body.enabled === true || req.body.enabled === 1 || req.body.enabled === '1');
  if (!req.body || ![true, false, 1, 0, '1', '0'].includes(req.body.enabled)) return res.status(400).json({ error: 'bad_value' });
  const old = setFeature(db, f.key, on, req.user.username || req.user.name);
  audit(req, 'feature.toggle', `${f.key} ${old ? 1 : 0} -> ${on ? 1 : 0}`);
  res.json({ ok: true, key: f.key, enabled: on, before: old });
});

// ---------- operating limits for top management (v2.29) ----------
app.get('/api/ops-settings', (req, res) => res.json({ ...Object.fromEntries(Object.keys(OPS_DEFAULTS).map((k) => [k, opsNum(k)])), defaults: OPS_DEFAULTS, ranges: OPS_RULES, can_edit: CHARGE_EDITORS.includes(req.user.role) }));
app.put('/api/ops-settings', (req, res) => {
  if (!CHARGE_EDITORS.includes(req.user.role)) return res.status(403).json({ error: 'حدود التشغيل والدخول من الإدارة العليا فقط' });
  const b = req.body && typeof req.body === 'object' ? req.body : {};
  const keys = Object.keys(b).filter((k) => OPS_RULES[k]);
  const bad = keys.filter((k) => { const n = Number(b[k]); return !Number.isInteger(n) || n < OPS_RULES[k][0] || n > OPS_RULES[k][1]; });
  if (bad.length) return res.status(400).json({ error: 'bad_setting', keys: bad });
  for (const k of keys) { const old = opsNum(k); setSetting('ops_' + k, String(Number(b[k]))); audit(req, 'setting.change', `ops_${k} ${old} -> ${Number(b[k])}`); }
  res.json({ ok: true, ...Object.fromEntries(Object.keys(OPS_DEFAULTS).map((k) => [k, opsNum(k)])) });
});

// ---------- tax and service rules per order type ----------
// Everyone who sells reads them (the POS shows the same numbers the server will charge). Only top management changes them.
const CHARGE_EDITORS = TOP_MANAGEMENT_ROLES;
// old consumers read vat_rate / vat_enabled: keep them equal to the first dine-in tax rule
function syncLegacyVat() { const d = db.prepare("SELECT value, enabled FROM charge_rules WHERE order_type='dine_in' AND kind='tax' ORDER BY sort, id LIMIT 1").get(); setSetting('vat_rate', d ? d.value : 0); setSetting('vat_enabled', d && d.enabled ? '1' : '0'); }
const chargeEditorOnly = (req, res) => { if (!CHARGE_EDITORS.includes(req.user.role)) { res.status(403).json({ error: 'الضريبة والخدمة من الإدارة العليا فقط' }); return false; } return true; };
app.get('/api/charge-rules', (req, res) => res.json({ rules: listRules(), can_edit: CHARGE_EDITORS.includes(req.user.role) }));
app.post('/api/charge-rules', (req, res) => {
  if (!chargeEditorOnly(req, res)) return;
  const { out, bad } = validateRule(req.body || {});
  if (bad.length) return res.status(400).json({ error: 'bad_rule', keys: bad });
  if (db.prepare('SELECT COUNT(*) n FROM charge_rules WHERE order_type = ?').get(out.order_type).n >= 10) return res.status(400).json({ error: 'too_many_rules' });
  const r = db.prepare('INSERT INTO charge_rules (order_type, kind, name_ar, mode, value, enabled, sort, updated_by) VALUES (?,?,?,?,?,?,?,?)').run(out.order_type, out.kind, out.name_ar, out.mode, out.value, out.enabled ?? 1, out.sort ?? 0, req.user.username || req.user.name || '');
  syncLegacyVat();
  audit(req, 'charge.add', `${out.order_type} ${out.kind} ${out.name_ar} ${out.mode} ${out.value}`);
  res.status(201).json(db.prepare('SELECT * FROM charge_rules WHERE id = ?').get(r.lastInsertRowid));
});
app.put('/api/charge-rules/:id', (req, res) => {
  if (!chargeEditorOnly(req, res)) return;
  const cur = db.prepare('SELECT * FROM charge_rules WHERE id = ?').get(Number(req.params.id));
  if (!cur) return res.status(404).json({ error: 'not found' });
  const body = req.body || {};
  const { out, bad } = validateRule({ ...cur, ...body }, false);
  if (bad.length) return res.status(400).json({ error: 'bad_rule', keys: bad });
  const merged = { ...out, enabled: 'enabled' in body ? ((body.enabled === true || body.enabled === 1 || body.enabled === '1') ? 1 : 0) : cur.enabled, sort: 'sort' in body ? Math.floor(Number(body.sort)) : cur.sort };
  db.prepare("UPDATE charge_rules SET order_type=?, kind=?, name_ar=?, mode=?, value=?, enabled=?, sort=?, updated_by=?, updated_at=datetime('now','localtime') WHERE id=?").run(merged.order_type, merged.kind, merged.name_ar, merged.mode, merged.value, merged.enabled, merged.sort, req.user.username || req.user.name || '', cur.id);
  syncLegacyVat();
  audit(req, 'charge.edit', `#${cur.id} ${cur.order_type}→${merged.order_type} ${merged.kind} ${merged.mode} ${cur.value}→${merged.value} on:${cur.enabled}→${merged.enabled}`);
  res.json(db.prepare('SELECT * FROM charge_rules WHERE id = ?').get(cur.id));
});
app.delete('/api/charge-rules/:id', (req, res) => {
  if (!chargeEditorOnly(req, res)) return;
  const cur = db.prepare('SELECT * FROM charge_rules WHERE id = ?').get(Number(req.params.id));
  if (!cur) return res.status(404).json({ error: 'not found' });
  db.prepare('DELETE FROM charge_rules WHERE id = ?').run(cur.id);
  syncLegacyVat();
  audit(req, 'charge.delete', `#${cur.id} ${cur.order_type} ${cur.kind} ${cur.name_ar} ${cur.value}`);
  res.json({ ok: true });
});

app.get('/api/categories', (req, res) => {
  res.json(db.prepare(`SELECT c.*, substr(c.name_ar, 1, instr(c.name_ar || ' -', ' -') - 1) AS label
    FROM categories c WHERE c.id IN (SELECT DISTINCT category_id FROM products WHERE branch = ? AND is_active = 1)
    ORDER BY c.sort, c.id`).all(req.user.branch));
});

// ---------- products & inventory ----------
// best sellers of the last 30 days for this branch (the POS shows them as a quick strip on the default screen)
app.get('/api/products/icon-set', (req, res) => {
  res.json({ icons: DISH_ICONS });
});
app.get('/api/products/best-sellers', (req, res) => {
  const rows = db.prepare(`SELECT p.id, p.name_ar, p.name_en, p.unit, p.price, p.daily_price, p.sold_out_date, SUM(oi.qty) AS sold
    FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN products p ON p.id = oi.product_id
    WHERE o.branch = ? AND p.branch = ? AND p.is_active = 1 AND o.status IN ('paid','partially_returned') AND o.created_at >= datetime('now','localtime','-30 days')
    GROUP BY p.id ORDER BY sold DESC, p.name_ar LIMIT 8`).all(req.user.branch, req.user.branch);
  const today = db.prepare("SELECT date('now','localtime') AS d").get().d;
  res.json(rows.filter(r => r.sold_out_date !== today));
});
app.get('/api/products', (req, res) => {
  const { search, barcode, category_id, archived } = req.query;
  const br = req.user.branch;
  if (archived === '1') {
    return res.json(db.prepare('SELECT * FROM products WHERE is_active = 0 AND branch = ? ORDER BY name_ar').all(br));
  }
  let rows;
  if (barcode) {
    rows = db.prepare('SELECT * FROM products WHERE barcode = ? AND is_active = 1 AND branch = ?').all(String(barcode).trim(), br);
  } else if (search) {
    const q = `%${String(search).trim()}%`;
    rows = db.prepare(`SELECT * FROM products WHERE is_active = 1 AND branch = ? AND (name_ar LIKE ? OR name_en LIKE ? OR sku LIKE ? OR barcode LIKE ?) ORDER BY favorite DESC, favorite_at DESC, name_ar LIMIT 50`).all(br, q, q, q, q);
  } else if (category_id) {
    rows = db.prepare('SELECT * FROM products WHERE category_id = ? AND is_active = 1 AND branch = ? ORDER BY favorite DESC, favorite_at DESC, name_ar').all(Number(category_id), br);
  } else {
    // default screen: favorites, then trays (صينية), then best sellers of the last 30 days, then the usual order
    rows = db.prepare(`SELECT p.*, COALESCE((SELECT SUM(oi.qty) FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.product_id = p.id AND o.branch = p.branch AND o.status IN ('paid','partially_returned') AND o.created_at >= datetime('now','localtime','-30 days')), 0) AS sold_30d
      FROM products p WHERE p.is_active = 1 AND p.branch = ? ORDER BY p.favorite DESC, p.favorite_at DESC, (p.name_ar LIKE '%صينية%' OR p.name_ar LIKE '%صواني%') DESC, sold_30d DESC, p.category_id, p.name_ar`).all(br);
  }
  const today = db.prepare("SELECT date('now','localtime') AS d").get().d;
  res.json(rows.map(r => ({ ...r, sold_out: r.sold_out_date === today ? 1 : 0 })));
});

// sanity cap per line when management set no per-item limit: setting ops_line_cap (20..200, default 100)
const parseMaxQty = (v) => { if (v === undefined) return undefined; if (v === null || v === '' || Number(v) === 0) return null; const n = Number(v); if (!Number.isFinite(n) || n < 0.1 || n > 999) throw new Error('أقصى كمية في الطلب: رقم من 0.1 لـ 999 (أو سيبه فاضي)'); return n; };
app.post('/api/products', (req, res) => {
  let mxq; try { mxq = parseMaxQty((req.body || {}).max_qty); } catch (e) { return res.status(400).json({ error: e.message }); }
  const defLow = Math.max(parseInt(getSetting('low_stock_default', '5'), 10) || 5, 0);
  const { sku, barcode, name_ar, name_en, category_id, unit = 'قطعة', cost = 0, price, stock = 0, low_stock_at = defLow, supplier_id = null } = req.body || {};
  const iconIn = cleanIcon((req.body || {}).icon);
  if (iconIn === null) return res.status(400).json({ error: 'icon not allowed' });
  if (!name_ar || price == null || isNaN(Number(price))) return res.status(400).json({ error: 'name_ar and numeric price are required' });
  try {
    const r = db.prepare(`INSERT INTO products (sku, barcode, name_ar, name_en, category_id, unit, cost, price, stock, low_stock_at, supplier_id, branch, icon)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(sku || null, barcode || null, name_ar, name_en || name_ar, category_id || null, unit, Number(cost), Number(price), Number(stock), Number(low_stock_at), supplier_id || null, req.user.branch, iconIn || null);
    const newDish = dishIdFor(db, name_ar, unit);
    if (newDish) db.prepare('UPDATE products SET dish_id = ? WHERE id = ?').run(newDish, r.lastInsertRowid);
    if (Number(stock) !== 0) {
      db.prepare('INSERT INTO stock_movements (product_id, change, reason) VALUES (?,?,?)').run(r.lastInsertRowid, Number(stock), 'opening_stock');
    }
    if (mxq) db.prepare('UPDATE products SET max_qty = ? WHERE id = ?').run(mxq, r.lastInsertRowid);
    audit(req, 'product.create', `${req.body?.name_ar || ''} (${r.lastInsertRowid})`);
  menuChanged();
  res.status(201).json(db.prepare('SELECT * FROM products WHERE id = ?').get(r.lastInsertRowid));
  } catch (e) {
    res.status(409).json({ error: 'duplicate sku or barcode', detail: String(e.message) });
  }
});

// CSV import with preview + undo (coordinator ops-checklist). One shared planner validates
// rows for both the dry run and the commit so preview results match what will actually happen.
// Each commit is recorded as a batch; undo deletes the batch's products (refused if any of
// them is already referenced by an order — archive those manually instead).
function planImport(rows) {
  const cats = db.prepare('SELECT id, name_ar, name_en FROM categories').all();
  const catId = (name) => {
    if (!name) return null;
    const n = String(name).trim().toLowerCase();
    const c = cats.find(c => c.name_ar.toLowerCase() === n || c.name_en.toLowerCase() === n);
    return c ? c.id : null;
  };
  const skuExists = db.prepare('SELECT 1 FROM products WHERE sku = ? LIMIT 1');
  const bcExists = db.prepare('SELECT 1 FROM products WHERE barcode = ? LIMIT 1');
  const seenSku = new Set(), seenBc = new Set();
  return rows.map((row, i) => {
    const r = row || {};
    const name = String(r.name_ar || r.name || '').trim();
    const price = Number(r.price);
    if (!name || !isFinite(price) || price < 0) return { row: i + 1, ok: false, reason: 'missing_name_price' };
    const sku = r.sku ? String(r.sku).trim() : null;
    const barcode = r.barcode ? String(r.barcode).trim() : null;
    if (sku) { if (seenSku.has(sku) || skuExists.get(sku)) return { row: i + 1, ok: false, reason: 'duplicate_sku_barcode' }; }
    if (barcode) { if (seenBc.has(barcode) || bcExists.get(barcode)) return { row: i + 1, ok: false, reason: 'duplicate_sku_barcode' }; }
    const stock = Number(r.stock) || 0;
    if (!isFinite(stock) || stock < 0) return { row: i + 1, ok: false, reason: 'bad_stock' };
    const cost = Number(r.cost) || 0;
    if (!isFinite(cost) || cost < 0) return { row: i + 1, ok: false, reason: 'bad_cost' };
    if (sku) seenSku.add(sku);
    if (barcode) seenBc.add(barcode);
    return {
      row: i + 1, ok: true, name, price, sku, barcode,
      name_en: String(r.name_en || '').trim() || name,
      category_id: catId(r.category),
      unit: String(r.unit || 'قطعة').trim() || 'قطعة',
      cost, stock, low_stock_at: Number(r.low_stock_at ?? 5) || 0,
    };
  });
}

app.post('/api/products/import', (req, res) => {
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
  if (!rows.length) return res.status(400).json({ error: 'no rows' });
  if (rows.length > 1000) return res.status(400).json({ error: 'max 1000 rows' });
  const plan = planImport(rows);
  const ok = plan.filter(p => p.ok);
  const bad = plan.filter(p => !p.ok);
  if (req.body?.dry) {
    return res.json({
      dry: true, ok_count: ok.length, err_count: bad.length,
      preview: plan.slice(0, 100).map(p => p.ok ? { row: p.row, ok: true, name: p.name, price: p.price } : { row: p.row, ok: false, reason: p.reason }),
      preview_truncated: plan.length > 100,
    });
  }
  if (!ok.length) return res.status(400).json({ error: 'no valid rows', skipped: bad.slice(0, 50), skipped_total: bad.length });
  const ins = db.prepare(`INSERT INTO products (sku, barcode, name_ar, name_en, category_id, unit, cost, price, stock, low_stock_at, import_batch_id)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
  const mv = db.prepare('INSERT INTO stock_movements (product_id, change, reason) VALUES (?,?,?)');
  const bIns = db.prepare('INSERT INTO import_batches (user_name, branch, row_count) VALUES (?,?,?)');
  let batchId = null;
  db.transaction(() => {
    batchId = bIns.run(req.user.name, req.user.branch, ok.length).lastInsertRowid;
    for (const p of ok) {
      const x = ins.run(p.sku, p.barcode, p.name, p.name_en, p.category_id, p.unit, p.cost, p.price, p.stock, p.low_stock_at, batchId);
      if (p.stock !== 0) mv.run(x.lastInsertRowid, p.stock, 'import');
    }
  })();
  audit(req, 'products.import', `batch #${batchId}: ${ok.length} imported, ${bad.length} skipped`);
  menuChanged();
  res.json({ batch_id: batchId, imported: ok.length, skipped: bad.slice(0, 50).map(b => ({ row: b.row, reason: b.reason })), skipped_total: bad.length });
});

app.post('/api/products/import/:batchId/undo', (req, res) => {
  const batch = db.prepare('SELECT * FROM import_batches WHERE id = ?').get(Number(req.params.batchId));
  if (!batch || batch.branch !== req.user.branch) return res.status(404).json({ error: 'batch not found' });
  if (batch.undone) return res.status(409).json({ error: 'already undone' });
  const prods = db.prepare('SELECT id, name_ar FROM products WHERE import_batch_id = ?').all(batch.id);
  if (!prods.length) return res.status(409).json({ error: 'nothing to undo' });
  const ids = prods.map(p => p.id);
  const ph = ids.map(() => '?').join(',');
  const used = db.prepare(`SELECT COUNT(*) AS n FROM order_items WHERE product_id IN (${ph})`).get(...ids).n;
  if (used > 0) return res.status(409).json({ error: 'referenced_by_orders', referenced: used });
  db.transaction(() => {
    db.prepare(`DELETE FROM stock_movements WHERE product_id IN (${ph}) AND reason = 'import'`).run(...ids);
    db.prepare(`DELETE FROM products WHERE import_batch_id = ?`).run(batch.id);
    db.prepare('UPDATE import_batches SET undone = 1 WHERE id = ?').run(batch.id);
  })();
  audit(req, 'products.import_undo', `batch #${batch.id}: ${prods.length} deleted`);
  menuChanged();
  res.json({ ok: true, deleted: prods.length });
});

// sold-out-today toggle (fresh catch runs out): sets/clears today's date; auto-clears tomorrow
app.post('/api/products/:id/sold-out', (req, res) => {
  const p = db.prepare('SELECT * FROM products WHERE id = ? AND branch = ?').get(Number(req.params.id), req.user.branch);
  if (!p) return res.status(404).json({ error: 'product not found' });
  const on = !!(req.body || {}).sold_out;
  if (on) db.prepare("UPDATE products SET sold_out_date = date('now','localtime') WHERE id = ?").run(p.id);
  else db.prepare('UPDATE products SET sold_out_date = NULL WHERE id = ?').run(p.id);
  audit(req, 'product.soldout', `${p.name_ar} (#${p.id}): ${on ? 'sold out today' : 'back on sale'}`);
  res.json({ ok: true, sold_out: on ? 1 : 0 });
});

// bulk save of today's fish prices: one request, one audit entry, one menu-version bump.
// Each row is validated; a bad row fails the whole batch so the morning list stays consistent.
app.put('/api/products/daily-prices', (req, res) => {
  // تعديل أسعار اليوم صلاحية مستقلة (dailyprices.edit)
  if (!hasAnyPerm(req.user, [['dailyprices', 'edit'], ['menu', 'edit']])) return res.status(403).json({ error: 'missing permission: dailyprices.edit' });
  const items = Array.isArray(req.body?.prices) ? req.body.prices : [];
  if (!items.length) return res.status(400).json({ error: 'prices required' });
  if (items.length > 200) return res.status(400).json({ error: 'too many rows' });
  const find = db.prepare('SELECT id, name_ar, price FROM products WHERE id = ?');
  const upd = db.prepare('UPDATE products SET price = ? WHERE id = ?');
  const changes = [];
  const tx = db.transaction(() => {
    const names = [];
    for (const it of items) {
      const id = Number(it.id), price = Number(it.price);
      const before = find.get(id);
      if (!before) throw Object.assign(new Error('product not found'), { status: 404 });
      if (!(price > 0)) throw Object.assign(new Error('price must be positive'), { status: 400 });
      upd.run(Math.round(price * 100) / 100, id);
      if (Number(before.price) !== Math.round(price * 100) / 100) changes.push({ p: before, oldV: before.price, newV: Math.round(price * 100) / 100 });
      names.push('#' + id);
    }
    return names;
  });
  const names = tx();
  for (const ch of changes) logPriceChange(req, ch.p, 'price', ch.oldV, ch.newV, 'daily_prices', req.body?.reason || null);
  audit(req, 'product.daily_prices', `${names.length} items: ${names.slice(0, 30).join(',')}${names.length > 30 ? '…' : ''}`);
  menuChanged();
  res.json({ ok: true, updated: names.length });
});

app.put('/api/products/:id', (req, res) => {
  const id = Number(req.params.id);
  const p = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
  if (!p) return res.status(404).json({ error: 'not found' });
  // تغيير السعر محتاج صلاحية تعديل المنيو — الكاشير بيتوقف هنا لو مش عنده الصلاحية
  let priceChange = null;
  if ('price' in req.body && Number(req.body.price) !== Number(p.price)) {
    if (!hasPerm(req.user, 'menu', 'edit')) return res.status(403).json({ error: 'missing permission: menu.edit' });
    priceChange = { oldV: p.price, newV: Number(req.body.price), reason: req.body.price_reason, source: req.body.price_source || 'product_update' };
  }
  const fields = ['sku', 'barcode', 'name_ar', 'name_en', 'category_id', 'unit', 'cost', 'price', 'low_stock_at', 'is_active', 'supplier_id', 'favorite'];
  const sets = [];
  const vals = [];
  for (const f of fields) {
    if (f in req.body) { sets.push(`${f} = ?`); vals.push(req.body[f]); }
  }
  // التثبيت في المفضلة: بنسجل وقت التثبيت عشان الأحدث يطلع أول الشبكة زي ما الزرار بيقول
  if ('favorite' in req.body && !('favorite_at' in req.body)) {
    const fav = Number(req.body.favorite) ? 1 : 0;
    sets.push("favorite_at = CASE WHEN ? THEN datetime('now','localtime') ELSE NULL END"); vals.push(fav);
  }
  // أيقونة الصنف: لازم تكون من القايمة المسموح بيها، و'' يعني ارجع للافتراضي حسب القسم
  if ('icon' in req.body) {
    const ic = cleanIcon(req.body.icon);
    if (ic === null) return res.status(400).json({ error: 'icon not allowed' });
    sets.push('icon = ?'); vals.push(ic || null);
  }
  let mxq; try { mxq = parseMaxQty(req.body.max_qty); } catch (e) { return res.status(400).json({ error: e.message }); }
  if (mxq !== undefined) { sets.push('max_qty = ?'); vals.push(mxq); }
  if (sets.length) db.prepare(`UPDATE products SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id);
  if ('name_ar' in req.body || 'unit' in req.body) {
    const cur = db.prepare('SELECT name_ar, unit FROM products WHERE id = ?').get(id) || {};
    const nd = dishIdFor(db, ('name_ar' in req.body ? req.body.name_ar : cur.name_ar), ('unit' in req.body ? req.body.unit : cur.unit));
    if (nd) db.prepare('UPDATE products SET dish_id = ? WHERE id = ?').run(nd, id);
  }
  if (priceChange) logPriceChange(req, p, 'price', priceChange.oldV, priceChange.newV, priceChange.source, priceChange.reason);
  audit(req, 'product.update', `#${id}: ${sets.map(x => x.split(' ')[0]).join(',')}`);
  // menu-affecting fields bump menu_version (contract v1.2); stock-only tweaks don't reach this endpoint
  if (sets.length) menuChanged();
  res.json(db.prepare('SELECT * FROM products WHERE id = ?').get(id));
});

app.post('/api/products/:id/adjust', (req, res) => {
  const id = Number(req.params.id);
  const delta = Number(req.body?.delta);
  if (isNaN(delta) || delta === 0) return res.status(400).json({ error: 'numeric non-zero delta required' });
  const p = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
  if (!p) return res.status(404).json({ error: 'not found' });
  const newStock = round2(p.stock + delta);
  if (newStock < 0) return res.status(409).json({ error: 'stock cannot go negative', stock: p.stock });
  const ALLOWED_REASONS = ['manual_adjustment', 'waste', 'expired', 'lost', 'stocktake'];
  const reason = ALLOWED_REASONS.includes(req.body?.reason) ? req.body.reason : 'manual_adjustment';
  const ref = req.body?.note ? String(req.body.note).trim().slice(0, 120) : null;
  db.prepare('UPDATE products SET stock = ? WHERE id = ?').run(newStock, id);
  db.prepare('INSERT INTO stock_movements (product_id, change, reason, ref) VALUES (?,?,?,?)').run(id, delta, reason, ref);
  audit(req, 'stock.adjust', `#${id} ${delta > 0 ? '+' : ''}${delta} (${reason})`);
  res.json(db.prepare('SELECT * FROM products WHERE id = ?').get(id));
});

// v3.96 (R2/قرار س١): التكاليف هي المصدر الوحيد لتكلفة الصنف — الوصفة بتتبعت لها عند كل حفظ.
// قبل كده الكاشير كان بيحتفظ بنسخة تانية، فالكاشير يقول هامش 90% والتكاليف تقول null.
async function pushRecipeToCost(productId) {
  try {
    if (costConfigError()) return { skipped: costConfigError() };
    const p = db.prepare('SELECT id, name_ar, price, unit FROM products WHERE id=?').get(Number(productId));
    if (!p) return { skipped: 'no product' };
    const lines = db.prepare(`SELECT r.qty, ing.name_ar AS ingredient, ing.unit, ing.cost
      FROM recipes r JOIN products ing ON ing.id = r.ingredient_id WHERE r.product_id = ?`).all(Number(productId));
    const r = await fetch(`${costUrl().replace(/\/$/, '')}/api/events/recipe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-fh-key': costKey() },
      body: JSON.stringify({
        sku: String(p.id), name: p.name_ar, price: Number(p.price) || 0, category: p.unit || '',
        lines: lines.map(l => ({ ingredient: l.ingredient, qty: Number(l.qty), unit: l.unit, unit_cost: Number(l.cost) || 0 }))
      }),
      signal: AbortSignal.timeout(4000)
    });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) console.log('[recipe-push]', r.status, JSON.stringify(body).slice(0, 200));
    return { ok: r.ok, status: r.status, body };
  } catch (e) { console.log('[recipe-push] failed:', e.message); return { ok: false, error: e.message }; }
}

app.get('/api/products/:id/recipe', (req, res) => {
  if (!hasAnyPerm(req.user, [['menu', 'view'], ['inventory', 'view']])) return res.status(403).json({ error: 'missing permission' });
  const id = Number(req.params.id);
  const rows = db.prepare(`
    SELECT r.id, r.ingredient_id, r.qty, p.name_ar, p.name_en, p.unit, p.cost, p.stock
    FROM recipes r JOIN products p ON p.id = r.ingredient_id WHERE r.product_id = ? ORDER BY r.id`).all(id);
  res.json(rows);
});

app.put('/api/products/:id/recipe', (req, res) => {
  const id = Number(req.params.id);
  const prod = db.prepare('SELECT id FROM products WHERE id = ?').get(id);
  if (!prod) return res.status(404).json({ error: 'product not found' });
  const lines = Array.isArray(req.body?.lines) ? req.body.lines : [];
  const seen = new Set();
  for (const l of lines) {
    const ingId = Number(l.ingredient_id);
    const qty = Number(l.qty);
    if (!(qty > 0)) return res.status(400).json({ error: 'ingredient qty must be positive' });
    if (ingId === id) return res.status(400).json({ error: 'product cannot be its own ingredient' });
    if (!db.prepare('SELECT id FROM products WHERE id = ?').get(ingId)) return res.status(400).json({ error: `ingredient ${ingId} not found` });
    if (seen.has(ingId)) return res.status(400).json({ error: `duplicate ingredient ${ingId}` });
    seen.add(ingId);
    // recipe depth is 1: an ingredient cannot itself have a recipe (no nested/recursive recipes)
    if (db.prepare('SELECT COUNT(*) AS c FROM recipes WHERE product_id = ?').get(ingId).c > 0) {
      return res.status(400).json({ error: 'ingredient has its own recipe; nested recipes are not supported (depth 1)' });
    }
  }
  if (lines.length > 0 && db.prepare('SELECT COUNT(*) AS c FROM recipes WHERE ingredient_id = ?').get(id).c > 0) {
    return res.status(400).json({ error: 'product is used as an ingredient in another recipe; it cannot have its own recipe (depth 1)' });
  }
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM recipes WHERE product_id = ?').run(id);
    const ins = db.prepare('INSERT INTO recipes (product_id, ingredient_id, qty) VALUES (?,?,?)');
    for (const l of lines) ins.run(id, Number(l.ingredient_id), Number(l.qty));
  });
  tx();
  audit(req, 'recipe.update', `#${id} · ${lines.length} ingredients`);
  pushRecipeToCost(id).catch(() => {});
  res.json(db.prepare('SELECT r.id, r.ingredient_id, r.qty, p.name_ar, p.name_en, p.unit, p.cost, p.stock FROM recipes r JOIN products p ON p.id = r.ingredient_id WHERE r.product_id = ?').all(id));
});

app.get('/api/inventory/movements', (req, res) => {
  // same branch scope as the products screen (session branch)
  res.json(db.prepare(`SELECT m.*, p.name_ar, p.name_en, p.unit FROM stock_movements m
    JOIN products p ON p.id = m.product_id WHERE p.branch = ? ORDER BY m.id DESC LIMIT 100`).all(req.user.branch));
});

app.get('/api/inventory/low-stock', (req, res) => {
  // effective threshold per product: its own low_stock_at when set, else the global default
  // from settings (low_stock_default) — both owner/manager editable.
  const def = Math.max(parseInt(getSetting('low_stock_default', '5'), 10) || 5, 0);
  const rows = db.prepare(`SELECT p.*, s.name AS supplier_name FROM products p LEFT JOIN suppliers s ON s.id = p.supplier_id
    WHERE p.is_active = 1 AND p.track_stock = 1 AND p.branch = ? ORDER BY p.stock ASC`).all(req.user.branch);
  const low = rows.filter(r => { const th = r.low_stock_at > 0 ? r.low_stock_at : def; return th > 0 && r.stock <= th; });
  res.json(low.map(r => { const th = r.low_stock_at > 0 ? r.low_stock_at : def; return { ...r, threshold_used: th, suggested_qty: Math.max(Math.ceil(th * 2 - r.stock), 1) }; }));
});

// ---------- suppliers & purchases ----------
app.get('/api/suppliers', (req, res) => {
  const ids = supplierVisibleIds(req);
  const rows = db.prepare(`SELECT s.*, COUNT(p.id) AS purchase_count, COALESCE(SUM(p.total),0) AS purchase_total
    FROM suppliers s LEFT JOIN purchases p ON p.supplier_id = s.id
    GROUP BY s.id ORDER BY s.id`).all().filter(r => !ids || ids.includes(r.id));
  const owner = UNRESTRICTED_ROLES.includes((req.user || {}).role);
  const brs = db.prepare('SELECT supplier_id, branch_code FROM supplier_branches');
  const by = new Map();
  for (const r of brs.all()) { if (!by.has(r.supplier_id)) by.set(r.supplier_id, []); by.get(r.supplier_id).push(r.branch_code); }
  res.json(rows.map(r => (owner ? { ...r, branches: by.get(r.id) || [] } : r)));
});

// owner only: share a supplier with branches ('*' = every branch)
app.post('/api/suppliers/share', (req, res) => {
  if (!UNRESTRICTED_ROLES.includes((req.user || {}).role) || (req.user || {}).role !== 'owner') return res.status(403).json({ error: 'مشاركة المورد للمالك فقط' });
  const id = Number((req.body || {}).id);
  const sp = db.prepare('SELECT id, name FROM suppliers WHERE id = ?').get(id);
  if (!sp) return res.status(404).json({ error: 'not found' });
  const codes = db.prepare('SELECT code FROM branches').all().map(r => r.code);
  let list = (req.body || {}).branches;
  if (list === '*') list = codes;
  if (!Array.isArray(list) || !list.length) return res.status(400).json({ error: 'اختار فرع واحد على الأقل أو * لكل الفروع' });
  list = [...new Set(list.map(String))];
  for (const c of list) if (!codes.includes(c)) return res.status(400).json({ error: 'unknown branch ' + c });
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM supplier_branches WHERE supplier_id = ?').run(id);
    const ins = db.prepare('INSERT OR IGNORE INTO supplier_branches (supplier_id, branch_code) VALUES (?,?)');
    for (const c of list) ins.run(id, c);
  });
  tx();
  audit(req, 'supplier.share', sp.name + ' -> ' + ((req.body || {}).branches === '*' ? 'كل الفروع' : list.join(',')));
  res.json({ ok: 1, supplier: sp.name, branches: list });
});

app.put('/api/suppliers/:id', (req, res) => {
  const id = Number(req.params.id);
  const sp = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id);
  if (!sp) return res.status(404).json({ error: 'not found' });
  const visIds = supplierVisibleIds(req);
  if (visIds && !visIds.includes(id)) return res.status(403).json({ error: 'المورد ده مش متاح في فروعك', code: 'foreign_supplier' });
  const { name, phone, notes } = req.body || {};
  if (name !== undefined && !String(name).trim()) return res.status(400).json({ error: 'name required' });
  db.prepare('UPDATE suppliers SET name = COALESCE(?, name), phone = COALESCE(?, phone), notes = COALESCE(?, notes) WHERE id = ?')
    .run(name ? String(name).trim() : null, phone !== undefined ? String(phone || '').trim() : null, notes !== undefined ? String(notes || '').trim() : null, id);
  audit(req, 'supplier.update', String(name || sp.name));
  res.json(db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id));
});

app.post('/api/suppliers', (req, res) => {
  const { name, phone, notes } = req.body || {};
  if (!name || !String(name).trim()) return res.status(400).json({ error: 'name required' });
  const isOwner = (req.user || {}).role === 'owner';
  let picked = null;
  if (isOwner && req.body.branches !== undefined) {
    picked = pickBranchCodes(req.body.branches);
    if (!picked) return res.status(400).json({ error: 'اختار فرع واحد على الأقل من فروع موجودة', code: 'bad_branches' });
  }
  const r = db.prepare('INSERT INTO suppliers (name, phone, notes) VALUES (?,?,?)').run(String(name).trim(), phone || null, notes || null);
  const brs = picked || visibleBranches(req) || db.prepare('SELECT code FROM branches').all().map(x => x.code);
  const ins = db.prepare('INSERT OR IGNORE INTO supplier_branches (supplier_id, branch_code) VALUES (?,?)');
  for (const c of brs) ins.run(Number(r.lastInsertRowid), c);
  res.status(201).json(db.prepare('SELECT * FROM suppliers WHERE id = ?').get(r.lastInsertRowid));
});

app.get('/api/purchases', (req, res) => {
  // branch-bound users only see their own branch's purchases; top management sees all
  const pBr = reportBranch(req);
  const rows = db.prepare(`
    SELECT p.*, s.name AS supplier_name FROM purchases p LEFT JOIN suppliers s ON s.id = p.supplier_id
    ${pBr ? 'WHERE p.branch = ?' : ''} ORDER BY p.id DESC LIMIT 50`).all(...ba(pBr));
  for (const r of rows) r.items = db.prepare('SELECT * FROM purchase_items WHERE purchase_id = ?').all(r.id);
  res.json(rows);
});

app.post('/api/purchases', (req, res) => {
  const { supplier_id, items = [], notes } = req.body || {};
  if (!Array.isArray(items) || items.length === 0) return res.status(400).json({ error: 'items required' });

  const lines = [];
  let total = 0;
  const pBr = reportBranch(req);
  for (const it of items) {
    // a branch-bound user can only stock his own branch's products (cross-branch write by id is refused)
    const p = db.prepare(`SELECT * FROM products WHERE id = ?${bw(pBr, 'branch')}`).get(Number(it.product_id), ...ba(pBr));
    if (!p) return res.status(400).json({ error: `product ${it.product_id} not found` });
    const qty = Number(it.qty);
    const cost = Number(it.cost);
    if (!(qty > 0) || !(cost >= 0)) return res.status(400).json({ error: 'qty and cost must be positive' });
    total = round2(total + qty * cost);
    lines.push({ product: p, qty, cost, lineTotal: round2(qty * cost) });
  }

  const tx = db.transaction(() => {
    const r = db.prepare('INSERT INTO purchases (supplier_id, total, notes, branch) VALUES (?,?,?,?)').run(supplier_id || null, total, notes || null, req.user.branch || '');
    const pid = r.lastInsertRowid;
    const insItem = db.prepare('INSERT INTO purchase_items (purchase_id, product_id, name, qty, cost, total) VALUES (?,?,?,?,?,?)');
    for (const l of lines) {
      insItem.run(pid, l.product.id, l.product.name_ar, l.qty, l.cost, l.lineTotal);
      db.prepare('UPDATE products SET stock = ROUND(stock + ?, 2), cost = ? WHERE id = ?').run(l.qty, l.cost, l.product.id);
      db.prepare('INSERT INTO stock_movements (product_id, change, reason, ref) VALUES (?,?,?,?)')
        .run(l.product.id, l.qty, 'purchase', 'P-' + String(pid).padStart(6, '0'));
    }
    return pid;
  });
  const pid = tx();
  audit(req, 'purchase.receive', `P-${String(pid).padStart(6,'0')} · ${lines.length} items`);
  res.status(201).json(db.prepare('SELECT * FROM purchases WHERE id = ?').get(pid));
});

// ---------- customers ----------
app.get('/api/customers', (req, res) => {
  const { search } = req.query;
  const visIds = customerVisibleIds(req);
  const vis = (r) => !visIds || visIds.includes(r.id);
  if (search) {
    const q = `%${String(search).trim()}%`;
    const rows = db.prepare('SELECT * FROM customers WHERE name LIKE ? OR phone LIKE ? ORDER BY id').all(q, q).filter(vis);
    for (const r of rows) r.deferred = deferredBalance(r.id);
    return res.json(withCustomerBranches(req, rows));
  }
  const rows = db.prepare('SELECT * FROM customers ORDER BY total_spent DESC, id').all().filter(vis).map(c => ({
    ...c,
    tag: !c.phone_norm ? null : c.blocked ? 'blocked' : (c.order_count || 0) >= 10 || (c.total_spent || 0) >= 5000 ? 'vip' : (c.order_count || 0) >= 2 ? 'repeat' : 'new'
  }));
  for (const r of rows) r.deferred = deferredBalance(r.id);
  res.json(withCustomerBranches(req, rows));
});

// v2.19: المالك بس بيشوف فروع كل عميل في القايمة (عشان يشارك/يضيّق من نفس الشاشة).
function withCustomerBranches(req, rows) {
  if ((req.user || {}).role !== 'owner') return rows;
  const by = new Map();
  for (const r of db.prepare('SELECT customer_id, branch_code FROM customer_branches').all()) {
    if (!by.has(r.customer_id)) by.set(r.customer_id, []);
    by.get(r.customer_id).push(r.branch_code);
  }
  for (const r of rows) r.branches = by.get(r.id) || [];
  return rows;
}

const deferredBalance = (customerId) => {
  const deferred = db.prepare(`
    SELECT COALESCE(SUM(p.amount), 0) AS amount
    FROM payments p JOIN orders o ON o.id = p.order_id
    WHERE o.customer_id = ? AND p.method = 'deferred' AND o.status IN ('paid','partially_returned')`).get(customerId).amount;
  const settled = db.prepare('SELECT COALESCE(SUM(amount), 0) AS amount FROM deferred_settlements WHERE customer_id = ?').get(customerId).amount;
  return round2(deferred - settled);
};

app.post('/api/customers/:id/settle', (req, res) => {
  const id = Number(req.params.id);
  const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
  if (!customer) return res.status(404).json({ error: 'not found' });
  const amount = Number(req.body?.amount);
  const method = String(req.body?.method || 'cash');
  if (isNaN(amount) || amount <= 0) return res.status(400).json({ error: 'positive amount required' });
  if (!['cash', 'vodafone_cash', 'instapay'].includes(method)) return res.status(400).json({ error: 'invalid method' });
  const balance = deferredBalance(id);
  if (amount > balance) return res.status(409).json({ error: 'amount exceeds deferred balance', balance });
  const shift = db.prepare("SELECT id FROM shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1").get();
  if (!shift) return res.status(409).json({ error: 'no open shift' });
  const r = db.prepare('INSERT INTO deferred_settlements (customer_id, shift_id, amount, method) VALUES (?,?,?,?)').run(id, shift.id, round2(amount), method);
  audit(req, 'settlement.add', `${customer.name} · ${method} · ${amount}`);
  // the ledger has to see the debt go down: queue the collection as a customer receipt and push it.
  // Never blocks the till: a failed push stays queued and retries with backoff.
  try {
    const col = enqueueCollection(db, { customer: customer.name, amount: round2(amount), method, branch: req.user.branch, ref: 'settle-' + r.lastInsertRowid });
    if (col) pushCollectionsToAccounting({ db }).catch(() => {});
  } catch (e) { console.error('collection enqueue failed:', e.message); }
  res.status(201).json({ settlement: db.prepare('SELECT * FROM deferred_settlements WHERE id = ?').get(r.lastInsertRowid), balance: round2(balance - amount) });
});

app.get('/api/customers/:id/statement', (req, res) => {
  const id = Number(req.params.id);
  const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
  if (!customer) return res.status(404).json({ error: 'not found' });
  const orders = db.prepare(`
    SELECT id, receipt_no, order_type, status, total, paid_at, created_at
    FROM orders WHERE customer_id = ? AND status IN ('paid','partially_returned','returned')
    ORDER BY paid_at DESC LIMIT 30`).all(id);
  const totals = db.prepare(`
    SELECT COUNT(*) AS orders_count, COALESCE(SUM(total), 0) AS spent
    FROM orders WHERE customer_id = ? AND status IN ('paid','partially_returned','returned')`).get(id);
  const settlements = db.prepare('SELECT * FROM deferred_settlements WHERE customer_id = ? ORDER BY id DESC').all(id);
  res.json({ customer, orders, orders_count: totals.orders_count, spent: round2(totals.spent), deferred: deferredBalance(id), settlements });
});

// merge a duplicate customer into the keeper: orders, addresses, points and stats move over
app.post('/api/customers/merge', (req, res) => {
  if (!canPerm(req.user, ['delivery_manage'])) return res.status(403).json({ error: 'missing permission: delivery_manage' });
  const fromId = Number(req.body?.from_id), toId = Number(req.body?.to_id);
  if (!fromId || !toId || fromId === toId) return res.status(400).json({ error: 'from_id and to_id required' });
  const from = db.prepare('SELECT * FROM customers WHERE id = ?').get(fromId);
  const to = db.prepare('SELECT * FROM customers WHERE id = ?').get(toId);
  if (!from || !to) return res.status(404).json({ error: 'not found' });
  const tx = db.transaction(() => {
    db.prepare('UPDATE orders SET customer_id = ? WHERE customer_id = ?').run(toId, fromId);
    db.prepare('UPDATE customer_addresses SET customer_id = ? WHERE customer_id = ?').run(toId, fromId);
    db.prepare('UPDATE deferred_settlements SET customer_id = ? WHERE customer_id = ?').run(toId, fromId);
    db.prepare(`UPDATE customers SET loyalty_points = loyalty_points + ?, order_count = order_count + ?, total_spent = total_spent + ?,
      first_order_at = MIN(COALESCE(first_order_at, ?), ?), last_order_at = MAX(COALESCE(last_order_at, ''), COALESCE(?, '')) WHERE id = ?`)
      .run(from.loyalty_points || 0, from.order_count || 0, from.total_spent || 0, from.first_order_at || '9999', from.first_order_at || '9999', from.last_order_at || '', toId);
    db.prepare('DELETE FROM customers WHERE id = ?').run(fromId);
  });
  tx();
  audit(req, 'customer.merge', `#${fromId} ${from.name} → #${toId} ${to.name}`);
  res.json(customerCard(db.prepare('SELECT * FROM customers WHERE id = ?').get(toId)));
});

app.post('/api/customers/:id/addresses', (req, res) => {
  const c = db.prepare('SELECT * FROM customers WHERE id = ?').get(Number(req.params.id));
  if (!c) return res.status(404).json({ error: 'not found' });
  const { label, area, street, building, floor, flat, landmark, map_link, is_default } = req.body || {};
  const tx = db.transaction(() => {
    if (is_default) db.prepare('UPDATE customer_addresses SET is_default = 0 WHERE customer_id = ?').run(c.id);
    const r = db.prepare('INSERT INTO customer_addresses (customer_id, label, area, street, building, floor, flat, landmark, map_link, is_default) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(c.id, label ? String(label).slice(0, 40) : null, ...[area, street, building, floor, flat, landmark, map_link].map(v => v && String(v).trim() ? String(v).trim() : null), is_default ? 1 : 0);
    return r.lastInsertRowid;
  });
  const id = tx();
  res.status(201).json(db.prepare('SELECT * FROM customer_addresses WHERE id = ?').get(id));
});

app.put('/api/customers/addresses/:addrId', (req, res) => {
  const a = db.prepare('SELECT * FROM customer_addresses WHERE id = ?').get(Number(req.params.addrId));
  if (!a) return res.status(404).json({ error: 'not found' });
  const { label, area, street, building, floor, flat, landmark, map_link, is_default } = req.body || {};
  const tx = db.transaction(() => {
    if (is_default) db.prepare('UPDATE customer_addresses SET is_default = 0 WHERE customer_id = ?').run(a.customer_id);
    db.prepare(`UPDATE customer_addresses SET label = COALESCE(?, label), area = COALESCE(?, area), street = COALESCE(?, street),
      building = COALESCE(?, building), floor = COALESCE(?, floor), flat = COALESCE(?, flat), landmark = COALESCE(?, landmark),
      map_link = COALESCE(?, map_link), is_default = COALESCE(?, is_default) WHERE id = ?`)
      .run(...[label, area, street, building, floor, flat, landmark, map_link].map(v => v === undefined ? null : String(v).trim() || null),
           is_default === undefined ? null : (is_default ? 1 : 0), a.id);
  });
  tx();
  audit(req, 'customer.address_update', `#${a.customer_id}`);
  res.json(db.prepare('SELECT * FROM customer_addresses WHERE id = ?').get(a.id));
});

// winback list: repeat customers silent for 30+ days, CSV export (manager only, audited)
app.get('/api/customers/winback.csv', (req, res) => {
  if (!canPerm(req.user, ['delivery_manage'])) return res.status(403).json({ error: 'missing permission: delivery_manage' });
  // branch-bound users: aggregates come from their own branch's orders only
  const wBr = reportBranch(req);
  const rows = wBr
    ? db.prepare(`SELECT c.name, c.phone, COUNT(o.id) AS order_count, ROUND(SUM(o.total), 2) AS total_spent, MAX(o.created_at) AS last_order_at FROM customers c JOIN orders o ON o.customer_id = c.id
      WHERE o.branch = ? GROUP BY c.id HAVING order_count > 0 AND last_order_at < datetime('now','localtime','-30 days') ORDER BY total_spent DESC LIMIT 500`).all(wBr)
    : db.prepare(`SELECT name, phone, order_count, total_spent, last_order_at FROM customers
      WHERE order_count > 0 AND last_order_at < datetime('now','localtime','-30 days') ORDER BY total_spent DESC LIMIT 500`).all();
  audit(req, 'customer.winback_export', `${rows.length} rows`);
  const csv = ['name,phone,orders,total_spent,last_order']
    .concat(rows.map(r => [r.name, r.phone, r.order_count, r.total_spent, r.last_order_at].map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')))
    .join('\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="winback.csv"');
  res.send('﻿' + csv);
});

app.put('/api/customers/:id', (req, res) => {
  const id = Number(req.params.id);
  const c = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
  if (!c) return res.status(404).json({ error: 'not found' });
  if (!customerVisible(req, id)) return res.status(403).json({ error: 'العميل ده مش متاح في فروعك', code: 'foreign_customer' });
  const { name, phone, notes } = req.body || {};
  if (name !== undefined && !String(name).trim()) return res.status(400).json({ error: 'name required' });
  const nrm = phone !== undefined ? normalizePhone(phone) : null;
  db.prepare(`UPDATE customers SET name = COALESCE(?, name), phone = COALESCE(?, phone), phone_norm = COALESCE(?, phone_norm),
    phone_type = COALESCE(?, phone_type), notes = COALESCE(?, notes), blocked = COALESCE(?, blocked),
    blocked_reason = COALESCE(?, blocked_reason), marketing_opt_in = COALESCE(?, marketing_opt_in) WHERE id = ?`)
    .run(name ? String(name).trim() : null, phone !== undefined ? String(phone || '').trim() : null, nrm ? nrm.norm : null, nrm ? nrm.type : null,
         notes !== undefined ? String(notes || '').trim() : null, req.body.blocked === undefined ? null : (req.body.blocked ? 1 : 0),
         req.body.blocked_reason !== undefined ? String(req.body.blocked_reason || '').trim() : null,
         req.body.marketing_opt_in === undefined ? null : (req.body.marketing_opt_in ? 1 : 0), id);
  audit(req, 'customer.update', String(name || c.name));
  res.json(db.prepare('SELECT * FROM customers WHERE id = ?').get(id));
});

app.post('/api/customers', (req, res) => {
  const { name, phone, notes } = req.body || {};
  if (!name || !String(name).trim()) return res.status(400).json({ error: 'name required' });
  const isOwner = (req.user || {}).role === 'owner';
  let picked = null;
  if (isOwner && req.body.branches !== undefined) {
    picked = pickBranchCodes(req.body.branches);
    if (!picked) return res.status(400).json({ error: 'اختار فرع واحد على الأقل من فروع موجودة', code: 'bad_branches' });
  }
  const r = db.prepare('INSERT INTO customers (name, phone, notes) VALUES (?,?,?)').run(String(name).trim(), phone || null, notes || null);
  const brs = picked || visibleBranches(req) || db.prepare('SELECT code FROM branches').all().map(x => x.code);
  const ins = db.prepare('INSERT OR IGNORE INTO customer_branches (customer_id, branch_code) VALUES (?,?)');
  for (const c of brs) ins.run(Number(r.lastInsertRowid), c);
  res.status(201).json(db.prepare('SELECT * FROM customers WHERE id = ?').get(r.lastInsertRowid));
});

// owner only: share a customer with branches ('*' = every branch)
app.post('/api/customers/share', (req, res) => {
  if ((req.user || {}).role !== 'owner') return res.status(403).json({ error: 'مشاركة العميل للمالك فقط' });
  const id = Number((req.body || {}).id);
  const cu = db.prepare('SELECT id, name FROM customers WHERE id = ?').get(id);
  if (!cu) return res.status(404).json({ error: 'not found' });
  const codes = db.prepare('SELECT code FROM branches').all().map(r => r.code);
  let list = (req.body || {}).branches;
  if (list === '*') list = codes;
  if (!Array.isArray(list) || !list.length) return res.status(400).json({ error: 'اختار فرع واحد على الأقل أو * لكل الفروع' });
  list = [...new Set(list.map(String))];
  for (const c of list) if (!codes.includes(c)) return res.status(400).json({ error: 'unknown branch ' + c });
  db.transaction(() => {
    db.prepare('DELETE FROM customer_branches WHERE customer_id = ?').run(id);
    const ins = db.prepare('INSERT OR IGNORE INTO customer_branches (customer_id, branch_code) VALUES (?,?)');
    for (const c of list) ins.run(id, c);
  })();
  audit(req, 'customer.share', cu.name + ' -> ' + ((req.body || {}).branches === '*' ? 'كل الفروع' : list.join(',')));
  res.json({ ok: 1, customer: cu.name, branches: list });
});

// ---------- tables (restaurant mode) ----------
app.get('/api/tables', (req, res) => {
  let rows = db.prepare(`
    SELECT t.*, o.receipt_no, o.total AS open_total, o.created_at AS open_since, o.captain_name, o.kitchen_status
    FROM tables_map t LEFT JOIN orders o ON o.id = t.current_order_id
    ORDER BY t.id`).all();
  if (req.allowedFloors) rows = rows.filter(r => req.allowedFloors.includes(r.floor || 1));
  res.json(rows);
});

app.put('/api/tables/:id', (req, res) => {
  if (!canPerm(req.user, ['tables_manage'])) return res.status(403).json({ error: 'missing permission: tables_manage' });
  const id = Number(req.params.id);
  const tb = db.prepare('SELECT * FROM tables_map WHERE id = ?').get(id);
  if (!tb) return res.status(404).json({ error: 'not found' });
  const { name, seats, floor } = req.body || {};
  if (name !== undefined && !String(name).trim()) return res.status(400).json({ error: 'name required' });
  const st = seats !== undefined ? Number(seats) : null;
  if (st !== null && (isNaN(st) || st < 1 || st > 100)) return res.status(400).json({ error: 'seats 1-100' });
  let flId = null;
  if (floor !== undefined) {
    flId = Math.max(1, Number(floor) || 1);
    if (!db.prepare('SELECT id FROM floors WHERE id = ? AND active = 1').get(flId)) return res.status(400).json({ error: 'unknown or inactive floor' });
  }
  db.prepare('UPDATE tables_map SET name = COALESCE(?, name), seats = COALESCE(?, seats), floor = COALESCE(?, floor) WHERE id = ?')
    .run(name ? String(name).trim() : null, st, flId, id);
  audit(req, 'table.update', String(name || tb.name));
  res.json(db.prepare('SELECT * FROM tables_map WHERE id = ?').get(id));
});

app.delete('/api/tables/:id', (req, res) => {
  if (!canPerm(req.user, ['tables_manage'])) return res.status(403).json({ error: 'missing permission: tables_manage' });
  const id = Number(req.params.id);
  const tb = db.prepare('SELECT * FROM tables_map WHERE id = ?').get(id);
  if (!tb) return res.status(404).json({ error: 'not found' });
  if (tb.status !== 'free') return res.status(409).json({ error: 'table not free' });
  db.prepare('DELETE FROM tables_map WHERE id = ?').run(id);
  audit(req, 'table.delete', tb.name);
  res.json({ ok: true });
});

// creating a table is a cashier action (working assumption - not confirmed with the user); edit/delete stay manager-only above
app.post('/api/tables', (req, res) => {
  if (!canPerm(req.user, ['tables_manage'])) return res.status(403).json({ error: 'missing permission: tables_manage' });
  const { name, seats = 4, floor = 1 } = req.body || {};
  if (!name) return res.status(400).json({ error: 'name required' });
  const flId = Math.max(1, Number(floor) || 1);
  if (!db.prepare('SELECT id FROM floors WHERE id = ? AND active = 1').get(flId)) return res.status(400).json({ error: 'unknown or inactive floor' });
  const r = db.prepare('INSERT INTO tables_map (name, seats, floor) VALUES (?,?,?)').run(name, Number(seats), flId);
  audit(req, 'table.create', String(name).slice(0, 60));
  res.status(201).json(db.prepare('SELECT * FROM tables_map WHERE id = ?').get(r.lastInsertRowid));
});

// ---------- floors (الأدوار): named + activatable, permission-managed ----------
app.get('/api/floors', (req, res) => {
  const all = req.query.all === '1';
  res.json(db.prepare(`SELECT * FROM floors ${all ? '' : 'WHERE active = 1'} ORDER BY id`).all());
});

app.post('/api/floors', (req, res) => {
  if (!canPerm(req.user, ['floors_manage'])) return res.status(403).json({ error: 'missing permission: floors_manage' });
  const { name } = req.body || {};
  if (!name || !String(name).trim()) return res.status(400).json({ error: 'name required' });
  const r = db.prepare('INSERT INTO floors (name, active) VALUES (?,1)').run(String(name).trim().slice(0, 60));
  audit(req, 'floor.create', String(name).slice(0, 60));
  res.status(201).json(db.prepare('SELECT * FROM floors WHERE id = ?').get(r.lastInsertRowid));
});

app.put('/api/floors/:id', (req, res) => {
  if (!canPerm(req.user, ['floors_manage'])) return res.status(403).json({ error: 'missing permission: floors_manage' });
  const id = Number(req.params.id);
  const fl = db.prepare('SELECT * FROM floors WHERE id = ?').get(id);
  if (!fl) return res.status(404).json({ error: 'not found' });
  const { name, active } = req.body || {};
  if (name !== undefined && !String(name).trim()) return res.status(400).json({ error: 'name required' });
  if (active !== undefined && !active) {
    const others = db.prepare('SELECT COUNT(*) AS n FROM floors WHERE active = 1 AND id != ?').get(id).n;
    if (others === 0) return res.status(400).json({ error: 'cannot disable the last active floor' });
  }
  db.prepare('UPDATE floors SET name = COALESCE(?, name), active = COALESCE(?, active) WHERE id = ?')
    .run(name ? String(name).trim().slice(0, 60) : null, active === undefined ? null : (active ? 1 : 0), id);
  audit(req, 'floor.update', `${fl.name}${active !== undefined ? (active ? ' · active' : ' · inactive') : ''}`);
  res.json(db.prepare('SELECT * FROM floors WHERE id = ?').get(id));
});

// ---------- cooking methods (تسويات): DB catalog, codes fixed (cost contract) ----------
app.get('/api/cook-methods', (req, res) => {
  const all = req.query.all === '1';
  res.json(db.prepare(`SELECT * FROM cook_methods ${all ? '' : 'WHERE active = 1'} ORDER BY rowid`).all());
});

app.post('/api/cook-methods', (req, res) => {
  if (!canPerm(req.user, ['modifiers_manage'])) return res.status(403).json({ error: 'missing permission: modifiers_manage' });
  const { code, name_ar, name_en = '' } = req.body || {};
  const c = String(code || '').trim().toLowerCase();
  if (!METHOD_CODE_RE.test(c)) return res.status(400).json({ error: 'code: 1-30 lowercase letters/digits/_/-' });
  if (!name_ar || !String(name_ar).trim()) return res.status(400).json({ error: 'name required' });
  if (db.prepare('SELECT code FROM cook_methods WHERE code = ?').get(c)) return res.status(409).json({ error: 'code exists' });
  db.prepare('INSERT INTO cook_methods (code, name_ar, name_en, active) VALUES (?,?,?,1)').run(c, String(name_ar).trim().slice(0, 60), String(name_en || '').trim().slice(0, 60));
  audit(req, 'cook_methods.create', c);
  res.status(201).json(db.prepare('SELECT * FROM cook_methods WHERE code = ?').get(c));
});

app.put('/api/cook-methods/:code', (req, res) => {
  if (!canPerm(req.user, ['modifiers_manage'])) return res.status(403).json({ error: 'missing permission: modifiers_manage' });
  const row = db.prepare('SELECT * FROM cook_methods WHERE code = ?').get(req.params.code);
  if (!row) return res.status(404).json({ error: 'not found' });
  const { name_ar, name_en, active } = req.body || {};
  if (name_ar !== undefined && !String(name_ar).trim()) return res.status(400).json({ error: 'name required' });
  db.prepare('UPDATE cook_methods SET name_ar = COALESCE(?, name_ar), name_en = COALESCE(?, name_en), active = COALESCE(?, active) WHERE code = ?')
    .run(name_ar ? String(name_ar).trim().slice(0, 60) : null, name_en !== undefined ? String(name_en).trim().slice(0, 60) : null, active === undefined ? null : (active ? 1 : 0), row.code);
  audit(req, 'cook_methods.update', row.code);
  res.json(db.prepare('SELECT * FROM cook_methods WHERE code = ?').get(row.code));
});

// attach the Arabic method label onto order item rows (screens use it directly)
function attachMethodLabels(items) {
  if (!items || !items.length) return items;
  const labels = loadMethodLabels(db);
  for (const it of items) if (it.cook_method) it.cook_method_label = labels[it.cook_method] || null;
  return items;
}

// ---------- captains (كباتن الصالة) + cooking-method enablement ----------
app.get('/api/captains', (req, res) => {
  const all = req.query.all === '1';
  res.json(db.prepare(`SELECT * FROM captains WHERE branch = ? ${all ? '' : 'AND active = 1'} ORDER BY id`).all(req.user.branch));
});

app.post('/api/captains', (req, res) => {
  if (!canPerm(req.user, ['captains_manage'])) return res.status(403).json({ error: 'missing permission: captains_manage' });
  const { name } = req.body || {};
  if (!name || !String(name).trim()) return res.status(400).json({ error: 'name required' });
  const r = db.prepare('INSERT INTO captains (name, branch, active) VALUES (?,?,1)').run(String(name).trim().slice(0, 60), req.user.branch);
  audit(req, 'captain.create', String(name).slice(0, 60));
  res.status(201).json(db.prepare('SELECT * FROM captains WHERE id = ?').get(r.lastInsertRowid));
});

app.put('/api/captains/:id', (req, res) => {
  if (!canPerm(req.user, ['captains_manage'])) return res.status(403).json({ error: 'missing permission: captains_manage' });
  const id = Number(req.params.id);
  const cap = db.prepare('SELECT * FROM captains WHERE id = ? AND branch = ?').get(id, req.user.branch);
  if (!cap) return res.status(404).json({ error: 'not found' });
  const { name, active } = req.body || {};
  if (name !== undefined && !String(name).trim()) return res.status(400).json({ error: 'name required' });
  db.prepare('UPDATE captains SET name = COALESCE(?, name), active = COALESCE(?, active) WHERE id = ?')
    .run(name ? String(name).trim().slice(0, 60) : null, active === undefined ? null : (active ? 1 : 0), id);
  audit(req, 'captain.update', `${cap.name}${active !== undefined ? (active ? ' · active' : ' · inactive') : ''}`);
  res.json(db.prepare('SELECT * FROM captains WHERE id = ?').get(id));
});

// cooking-method (تسويات) enablement: which categories show the modifier picker
app.get('/api/cook-method-cats', (req, res) => {
  let ids = [];
  try { ids = JSON.parse(getSetting('cook_method_cats') || '[]'); } catch (e) { ids = []; }
  res.json({ category_ids: ids });
});

app.put('/api/cook-method-cats', (req, res) => {
  if (!canPerm(req.user, ['settings_edit'])) return res.status(403).json({ error: 'missing permission: settings_edit' });
  const ids = Array.isArray(req.body?.category_ids) ? req.body.category_ids.map(Number).filter((n) => Number.isInteger(n) && n > 0) : null;
  if (!ids) return res.status(400).json({ error: 'category_ids array required' });
  setSetting('cook_method_cats', JSON.stringify(ids));
  audit(req, 'cook_methods.update', `${ids.length} categories`);
  res.json({ category_ids: ids });
});

// ---------- shifts ----------
// v2.42: كل نقطة كاشير ليها ورديتها ودرجها — الوردية بتتفتح لكل مستخدم، والتقفيل بيقفل وردية صاحبها.
// أي حساب قديم فتح وردية قبل التحديث (opened_by فاضي) لسه شغال: بنرجعله وردية الفرع.
function openShiftFor(user) {
  if (!user) return null;
  return db.prepare("SELECT * FROM shifts WHERE status = 'open' AND branch = ? AND opened_by = ? ORDER BY id DESC LIMIT 1").get(user.branch, user.id)
    || db.prepare("SELECT * FROM shifts WHERE status = 'open' AND branch = ? AND opened_by IS NULL ORDER BY id DESC LIMIT 1").get(user.branch)
    || null;
}

app.get('/api/shifts/current', (req, res) => {
  res.json(openShiftFor(req.user) || null);
});

// carry-over suggestion: today's opening = last close's counted closing (expected as fallback)
app.get('/api/shifts/suggested-opening', (req, res) => {
  if (!hasAnyPerm(req.user, [['shifts', 'view']])) return res.status(403).json({ error: 'missing permission' });
  const last = db.prepare("SELECT id, closing_cash, expected_cash, closed_at FROM shifts WHERE status = 'closed' AND branch = ? ORDER BY closed_at DESC LIMIT 1").get(req.user.branch);
  const suggested = last ? (last.closing_cash != null ? last.closing_cash : last.expected_cash) : null;
  res.json({ suggested_opening: suggested, from_shift: last ? last.id : null, closed_at: last ? last.closed_at : null });
});

app.get('/api/shifts', (req, res) => {
  res.json(db.prepare(`
    SELECT s.*, COALESCE(o.sales, 0) AS sales, COALESCE(o.orders_count, 0) AS orders_count
    FROM shifts s
    LEFT JOIN (
      SELECT shift_id, SUM(total) AS sales, COUNT(*) AS orders_count
      FROM orders WHERE status IN ('paid','partially_returned','returned')
      GROUP BY shift_id
    ) o ON o.shift_id = s.id
    WHERE s.branch = ?
    ORDER BY s.id DESC LIMIT 30`).all(req.user.branch));
});

app.get('/api/expenses', (req, res) => {
  const shiftId = Number(req.query.shift_id);
  if (!shiftId) return res.json([]);
  res.json(db.prepare('SELECT * FROM expenses WHERE shift_id = ? ORDER BY id DESC').all(shiftId));
});

app.delete('/api/expenses/:id', (req, res) => {
  if (req.user.role !== 'manager' && req.user.role !== 'general_manager') return res.status(403).json({ error: 'manager only' });
  const id = Number(req.params.id);
  const e = db.prepare('SELECT * FROM expenses WHERE id = ?').get(id);
  if (!e) return res.status(404).json({ error: 'not found' });
  db.prepare('DELETE FROM expenses WHERE id = ?').run(id);
  audit(req, 'expense.delete', `${e.amount} · ${e.reason}`);
  res.json({ ok: true });
});

app.post('/api/expenses', (req, res) => {
  const { amount, reason, category } = req.body || {};
  const amt = Number(amount);
  if (isNaN(amt) || amt <= 0) return res.status(400).json({ error: 'positive amount required' });
  if (!reason || !String(reason).trim()) return res.status(400).json({ error: 'reason required' });
  const shift = db.prepare("SELECT id FROM shifts WHERE status = 'open' AND branch = ? ORDER BY id DESC LIMIT 1").get(req.user.branch);
  if (!shift) return res.status(409).json({ error: 'no open shift' });
  const cat = category ? String(category).trim().slice(0, 40) : null;
  const r = db.prepare('INSERT INTO expenses (shift_id, amount, reason, category) VALUES (?,?,?,?)').run(shift.id, round2(amt), String(reason).trim(), cat || null);
  audit(req, 'expense.add', `${amt} · ${reason}`);
  res.status(201).json(db.prepare('SELECT * FROM expenses WHERE id = ?').get(r.lastInsertRowid));
});

app.post('/api/shifts/open', (req, res) => {
  const { cashier_name, opening_cash = 0 } = req.body || {};
  if (!cashier_name || !String(cashier_name).trim()) return res.status(400).json({ error: 'cashier_name required' });
  // v2.24: نفس تحقق الإقفال بالظبط. قبل كده "abc" كانت بتتحفظ NULL والوردية تتفتح من غير عهدة،
  // والمبلغ السالب كان بيتحفظ ويتحول لفرق خزنة وهمي في تقفيلة اليوم.
  const openingCash = opening_cash === null || opening_cash === '' ? 0 : Number(opening_cash);
  if (!Number.isFinite(openingCash) || openingCash < 0 || openingCash > 100000000) {
    return res.status(400).json({ error: 'opening_cash غير صالح — لازم رقم من 0 لـ100,000,000', code: 'bad_opening_cash' });
  }
  // v3.58: وردية واحدة مفتوحة لكل دور على الفرع (مالك + كاشير مسموح، كاشيرين لأ)
  const open = db.prepare("SELECT s.id FROM shifts s JOIN users u ON u.id = s.opened_by WHERE s.status = 'open' AND s.branch = ? AND u.role = ? LIMIT 1").get(req.user.branch, req.user.role);
  if (open) return res.status(409).json({ error: 'فيه وردية مفتوحة بنفس الدور على الفرع ده — اقفلها الأول', shift_id: open.id, same_role: true });
  const r = db.prepare('INSERT INTO shifts (cashier_name, opening_cash, branch, opened_by) VALUES (?,?,?,?)').run(String(cashier_name).trim(), round2(openingCash), req.user.branch, req.user.id);
  audit(req, 'shift.open', `${cashier_name} · ${round2(openingCash)}`);
  pushShifts().catch(() => {});
  res.status(201).json(db.prepare('SELECT * FROM shifts WHERE id = ?').get(r.lastInsertRowid));
});

// manual replay of contract v1.2 pushes (owner only): menu-snapshot and/or today's delivery-stats for this branch.
// Pushes are idempotent (menu: latest version wins; delivery-stats: upsert by event_id ds-<branch>-<date>).
app.post('/api/integrations/push-now', async (req, res) => {
  if (!isTop(req.user)) return res.status(403).json({ error: 'owner or general manager only' });
  const kind = (req.body || {}).kind || 'all';
  const out = {};
  if (kind === 'menu-snapshot' || kind === 'all') { out.menu_snapshot = await pushMenuSnapshot(); saveMenuPushState(out.menu_snapshot, 1); } // v3.84: الدوسة اليدوية بتحدّث نفس الحالة اللي الشاشة بتقراها
  if (kind === 'delivery-stats' || kind === 'all') out.delivery_stats = await pushDeliveryStats(req.user.branch);
  audit(req, 'integrations.push-now', `${kind} (${req.user.branch})`);
  res.json({ ok: true, kind, branch: req.user.branch, results: out });
});

app.post('/api/shifts/close', (req, res) => {
  const { closing_cash, notes, shift_id } = req.body || {};
  // v3.58: مدير يقدر يقفل وردية حد تاني على نفس الفرع (وردية ناسية مفتوحة كانت بتقفل اليوم كله)
  let shift = openShiftFor(req.user);
  if (shift_id) {
    const other = db.prepare("SELECT * FROM shifts WHERE id=? AND branch=? AND status='open'").get(Number(shift_id), req.user.branch);
    if (!other) return res.status(404).json({ error: 'مفيش وردية مفتوحة بالرقم ده على الفرع' });
    if (!shift || other.id !== shift.id) {
      // v3.58: قفل وردية حد تاني للمدير/المالك بس
      if (!(isTop(req.user) || hasPerm(req.user, 'dayclose', 'reopen'))) return res.status(403).json({ error: 'قفل وردية حد تاني محتاج صلاحية مدير', code: 'need_manager' });
      shift = other;
    }
  }
  if (!shift) return res.status(404).json({ error: 'no open shift' });
  // v3.82: قفل الوردية ما بيسيبش فاتورة مفتوحة وراه. القياس: وردية فيها 5 فواتير مفتوحة
  // اتقفلت 200 والدفعة بعدها اتحسبت في تقرير اليوم بس → «فرق 0» والدرج فيه فلوس.
  const openInv = db.prepare("SELECT COUNT(*) n FROM orders WHERE shift_id=? AND status IN ('held','open','pending')").get(shift.id).n;
  if (openInv > 0) {
    const why = String((req.body || {}).override_reason || '').trim();
    if (!why) return res.status(409).json({ error: 'فيه ' + openInv + ' فاتورة مفتوحة/معلّقة في الوردية. ادفعهم أو الغيهم الأول، أو اكتب سبب التجاوز.', code: 'open_invoices', open_invoices: openInv });
    audit(req, 'shift.close_override', 'وردية ' + shift.id + ' · ' + openInv + ' فاتورة مفتوحة · ' + why.slice(0, 120));
  }
  const cash = db.prepare(`
    SELECT COALESCE(SUM(CASE WHEN method = 'cash' THEN amount
                             WHEN method = 'refund_cash' THEN -amount ELSE 0 END), 0) AS net
    FROM payments p JOIN orders o ON o.id = p.order_id
    WHERE o.shift_id = ?`).get(shift.id).net;
  const expTotal = db.prepare('SELECT COALESCE(SUM(amount), 0) AS t FROM expenses WHERE shift_id = ?').get(shift.id).t;
  const settledCash = db.prepare("SELECT COALESCE(SUM(amount), 0) AS t FROM deferred_settlements WHERE shift_id = ? AND method = 'cash'").get(shift.id).t;
  const vaultCash = db.prepare(`SELECT COALESCE(SUM(CASE WHEN kind = 'collect' THEN amount ELSE -amount END), 0) AS t
    FROM vault_entries WHERE shift_id = ? AND method = 'cash'`).get(shift.id).t;
  // v2.24: كاش الطيارين. الكاش اللي مع طيار لسه ما سلّمش مش في الخزنة، فمايتحسبش متوقع؛
  // واللي اتسلّم خلال الوردية بيتحسب. نفس القاعدة المكتوبة في شاشة استواء الخزنة.
  // v3.39 (باج الـZ): كاش الطيار المحتجز بيتحسب على أوردرات الوردية دي بس. قبل كده كان بياخد
  // كل أوردرات الفرع غير المسلَّمة من غير ربط بالوردية، فالوردية كانت بتطلع بعجز وهمي.
  const riderHeld = db.prepare(`SELECT COALESCE(SUM(
      (SELECT SUM(p.amount) FROM payments p WHERE p.order_id = o.id AND p.method = 'cash')), 0) AS t
    FROM orders o WHERE o.shift_id = ? AND o.order_type = 'delivery'
      AND o.delivery_status = 'delivered' AND o.settled_at IS NULL`).get(shift.id).t;
  const riderSettled = db.prepare(`SELECT COALESCE(SUM(counted), 0) AS t FROM driver_settlements
    WHERE branch = ? AND created_at >= ?`).get(shift.branch, shift.opened_at).t;
  const expected = round2(shift.opening_cash + cash + settledCash + vaultCash - expTotal - riderHeld + riderSettled);
  // v2.43 (scenario 24): the drawer cannot be closed over orders whose payments do not add up to the order total
  { const mm = db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(ABS(o.total - COALESCE(pp.paid,0))),0) amt
      FROM orders o LEFT JOIN (SELECT order_id, SUM(CASE WHEN substr(method,1,7)='refund_' THEN 0 ELSE amount END) paid FROM payments GROUP BY order_id) pp ON pp.order_id=o.id
      WHERE o.shift_id=? AND o.paid_at IS NOT NULL AND ABS(o.total - COALESCE(pp.paid,0)) > 0.01`).get(shift.id); // v3.55: صفوف المرتجع مش جزء من إجمالي الطلب
    if (mm.n && !(req.body || {}).force) return res.status(409).json({ code: 'payment_mismatch', error: `فيه ${mm.n} طلب مجموع دفعاته مش مطابق لإجماليه (فرق ${round2(mm.amt)} جنيه). راجع تقرير الفروق قبل ما تقفل الدرج` }); }
  const closing = closing_cash != null ? Number(closing_cash) : null;
  if (closing != null && (!Number.isFinite(closing) || closing < 0 || closing > 100000000)) return res.status(400).json({ error: 'closing_cash غير صالح' });
  // v3.71: ممنوع القفل من غير مبلغ معدود معتمد. الاستثناء الوحيد تأكيد صريح «مفيش عدّ» (no_count)،
  // وساعتها الفرق يفضل NULL والورقة بتقول «لم يُعدّ» — مش عجز وهمي.
  const noCount = !!(req.body || {}).no_count;
  if (closing == null && !noCount) return res.status(409).json({ code: 'cash_not_counted', error: 'عدّ الخزنة واعتمد المبلغ الأول — مينفعش تقفل الوردية من غير مبلغ معدود' });
  const diff = closing != null ? round2(closing - expected) : null;
  db.prepare("UPDATE shifts SET status = 'closed', closed_at = datetime('now','localtime'), closing_cash = ?, expected_cash = ?, difference = ?, notes = ? WHERE id = ?")
    .run(closing, expected, diff, (noCount && closing == null ? 'لم يُعدّ — ' : '') + (notes || ''), shift.id);
  audit(req, 'shift.close', `shift #${shift.id} · expected ${expected} · diff ${diff}`);
  pushShifts().catch(() => {});
  // contract v1.2: final delivery-stats push on shift close
  pushDeliveryStats(req.user.branch).catch(() => {});
  // coordinator decision (d): day-close event to cost (dedupe by event_id on the consumer side)
  pushDayClose(req.user.branch, { cashVariance: diff }).catch(() => {});
  res.json(db.prepare('SELECT * FROM shifts WHERE id = ?').get(shift.id));
});

mountDayClose(app, { db, audit, hasAnyPerm, printZ: (z, seq, branch, mode) => {
  if (mode !== 'thermal' && mode !== 'both') return null; // 'a4' prints from the browser page, 'none' prints nothing
  const bn = (db.prepare('SELECT name_ar FROM branches WHERE code=?').get(branch) || {}).name_ar || branch;
  return enqueuePrint('receipt', 'z_report', null, zTicket(z, seq, bn, getSetting('store_name_ar', '')), branch);
} });

// ---------- daily checklist (coordinator decision d: cashier owns cash float, Z report, rider settlement) ----------
// v3.77: البنود بقت مصدر واحد في day-close.js (الشاشة + الورق + عقد التكاليف).
app.get('/api/checklist', (req, res) => {
  const date = String(req.query.date || new Date().toLocaleDateString('sv'));
  const rows = db.prepare('SELECT item, done, done_by, done_at FROM daily_checklist WHERE branch = ? AND date = ?').all(req.user.branch, date);
  const map = Object.fromEntries(rows.map(r => [r.item, r]));
  res.json({
    date,
    items: CHECKLIST_ITEMS.map(item => ({ item, done: !!(map[item] && map[item].done), done_by: map[item]?.done_by || null, done_at: map[item]?.done_at || null })),
  });
});

app.post('/api/checklist', (req, res) => {
  if (!hasAnyPerm(req.user, [['pos', 'view'], ['kitchen', 'edit']])) return res.status(403).json({ error: 'missing permission' });
  const { item, done, date } = req.body || {};
  const d = String(date || new Date().toLocaleDateString('sv'));
  if (!CHECKLIST_ITEMS.includes(item)) return res.status(400).json({ error: 'unknown checklist item' });
  db.prepare(`INSERT INTO daily_checklist (branch, date, item, done, done_by, done_at) VALUES (?,?,?,?,?,datetime('now','localtime'))
    ON CONFLICT (branch, date, item) DO UPDATE SET done = excluded.done, done_by = excluded.done_by, done_at = excluded.done_at`)
    .run(req.user.branch, d, item, done ? 1 : 0, done ? (req.user.name || req.user.username || '') : null);
  audit(req, 'checklist.toggle', `${item} · ${done ? 1 : 0} · ${d}`);
  res.json({ ok: true });
});

try { db.prepare('ALTER TABLE orders ADD COLUMN on_waste_table INTEGER NOT NULL DEFAULT 0').run(); } catch {}
// v3.82: مفتاح منع التكرار — نفس المفتاح على نفس الفرع = نفس الفاتورة.
try { db.prepare('ALTER TABLE orders ADD COLUMN idem_key TEXT').run(); } catch {}
try { db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS orders_idem ON orders(branch, idem_key) WHERE idem_key IS NOT NULL').run(); } catch {}
try { db.prepare('ALTER TABLE orders ADD COLUMN voided_at TEXT').run(); } catch {}
try { db.exec('ALTER TABLE shifts ADD COLUMN opened_by INTEGER'); } catch {}

// ---------- orders ----------
// v2.56: فلتر «مخفية» — أي endpoint بيستقبل ?real=1 بيستبعد صفوف الديمو
const demoRO = (req, alias = '') => (req.query.real === '1' ? ` AND coalesce(${alias}demo,0)=0` + dmOrders((alias || '').replace(/\.$/, '') || 'orders') : '');

app.get('/api/orders', (req, res) => {
  if (!hasAnyPerm(req.user, [['pos', 'view'], ['bills', 'view'], ['delivery', 'view']])) return res.status(403).json({ error: 'missing permission' });
  // orders are scoped to the logged-in branch
  const { status } = req.query;
  const limit = Math.min(Math.max(1, Number(req.query.limit) || 50), 200); // server-enforced max page size (C10/check 22 fix)
  let sql = `SELECT o.*, t.name AS table_name, t.floor AS table_floor, c.name AS customer_name,
             (SELECT GROUP_CONCAT(DISTINCT REPLACE(p.method, 'refund_', '')) FROM payments p WHERE p.order_id = o.id) AS methods
             FROM orders o LEFT JOIN tables_map t ON t.id = o.table_id LEFT JOIN customers c ON c.id = o.customer_id
             WHERE o.branch = ? AND o.on_waste_table = 0${demoRO(req, 'o.')}`;
  const vals = [req.user.branch];
  if (status) { sql += ' AND o.status = ?'; vals.push(status); }
  sql += ' ORDER BY o.id DESC LIMIT ?';
  vals.push(Number(limit));
  res.json(db.prepare(sql).all(...vals));
});

// cashier home dashboard: today's sales, open orders, deliveries in progress, my shift cash (branch-scoped)
let _dmOrders = null;
const hasDemoMarks = () => { if (_dmOrders === null) { try { _dmOrders = !!db.prepare("SELECT 1 x FROM sqlite_master WHERE type='table' AND name='demo_marks'").get(); } catch (e) { _dmOrders = false; } } return _dmOrders; };
// v3.91: أوردر معلَّم في demo_marks بيتشال في الوضع المخفي زي المزروع بالظبط
const dmOrders = (alias) => { const a = alias || 'orders'; return hasDemoMarks() ? ` AND NOT EXISTS (SELECT 1 FROM demo_marks dm WHERE dm.tbl='orders' AND dm.row_id=${a}.id)` : ''; };

app.get('/api/home/summary', (req, res) => {
  const ro = req.query.real === '1' ? ' AND coalesce(demo,0)=0' + dmOrders() : '';
  // v3.44: «مبيعات النهاردة» كانت بتتحسب «من آخر تقفيلة» — ولو مفيش تقفيلة الشرط paid_at > '' بيجيب كل الطلبات
  // (19 فاتورة / 42,835 بدل 5 / 5,800). بقت من بداية اليوم زي «إيراد اليوم» في المالك بالظبط.
  // v3.77: «مبيعات التقويم النهاردة» = من 00:00 لحد دلوقتي، مستقلة تمامًا عن أي قفل يوم.
  // قبل كده كانت بتتحسب من max(آخر قفل, بداية اليوم)، فبعد قفل اليوم الساعة 20:38 الشرط بقى
  // paid_at > '20:38' وكل فواتير النهاردة خرجت — الكارت مكتوب عليه «التقويم النهاردة» وبيحسب حاجة تانية.
  const dayStart = db.prepare("SELECT date('now','localtime') || ' 00:00:00' AS d").get().d;
  const since = dayStart;
  const closeBase = windowStart(db, req.user.branch) || '';
  const sinceClose = (closeBase && closeBase > dayStart) ? closeBase : dayStart;
  const t = db.prepare(`SELECT COUNT(*) AS orders, COALESCE(SUM(total), 0) AS sales
    FROM orders WHERE branch = ? AND status IN ('paid','partially_returned','returned') AND paid_at > ?${ro}`).get(req.user.branch, since);
  const tClose = db.prepare(`SELECT COUNT(*) AS orders, COALESCE(SUM(total), 0) AS sales
    FROM orders WHERE branch = ? AND status IN ('paid','partially_returned','returned') AND paid_at > ?${ro}`).get(req.user.branch, sinceClose);
  const openOrders = db.prepare(`SELECT COUNT(*) AS c FROM orders WHERE branch = ? AND status = 'held'${ro}`).get(req.user.branch).c;
  const deliv = db.prepare(`SELECT COUNT(*) AS c FROM orders WHERE branch = ? AND order_type = 'delivery' AND delivery_status IN ('assigned','out')${ro}`).get(req.user.branch).c;
  const shift = db.prepare("SELECT * FROM shifts WHERE status = 'open' AND branch = ? ORDER BY id DESC LIMIT 1").get(req.user.branch);
  let cash = 0;
  if (shift) {
    cash = db.prepare(`SELECT COALESCE(SUM(CASE WHEN p.method LIKE 'refund_%' THEN -p.amount ELSE p.amount END), 0) AS c
      FROM payments p JOIN orders o ON o.id = p.order_id
      WHERE o.shift_id = ? AND REPLACE(p.method, 'refund_', '') = 'cash'`).get(shift.id).c;
  }
  const byHour = db.prepare(`SELECT CAST(strftime('%H', paid_at) AS INTEGER) AS h, ROUND(SUM(total), 0) AS s
    FROM orders WHERE branch = ? AND status IN ('paid','partially_returned','returned') AND paid_at > ?${ro}
    GROUP BY h ORDER BY h`).all(req.user.branch, since);
  // v3.77: الكارت واللستة من نفس الفلتر بالحرف. قبل كده الكارت كان بيستثني المزروع
  // واللستة تحته كانت بتعرضه، فالشاشة الواحدة كان فيها رقمين متضادين.
  const recent = db.prepare(`SELECT o.id, o.receipt_no, o.order_type, o.total, o.paid_at, coalesce(o.demo,0) demo, c.name AS customer_name
    FROM orders o LEFT JOIN customers c ON c.id = o.customer_id
    WHERE o.branch = ? AND o.status IN ('paid','partially_returned','returned') AND paid_at > ?${ro ? ' AND coalesce(o.demo,0)=0' + dmOrders('o') : ''}
    ORDER BY o.paid_at DESC LIMIT 5`).all(req.user.branch, since);
  res.json({ today_sales: t.sales, today_orders: t.orders, today_from: since,
    since_last_close: { from: sinceClose, sales: tClose.sales, orders: tClose.orders },
    open_orders: openOrders, deliveries_in_progress: deliv, shift_open: !!shift, shift_cash: cash, by_hour: byHour, recent });
});

app.get('/api/cards', (req, res) => { // v2.55: كروت الشاشة الرئيسية — نفس عقد /api/cards في المخزن والتكاليف والحسابات وطاقم
  const demo = req.query.demo === '1';
  const dayStart = db.prepare("SELECT date('now','localtime') || ' 00:00:00' AS d").get().d;
  // v3.77: نفس قاعدة /api/home/summary بالحرف — الكارت مكتوب عليه «النهاردة» فبيحسب اليوم التقويمي، مش «من آخر قفل».
  const since = dayStart;
  const build = (realOnly) => {
    const f = realOnly ? ' AND coalesce(o.demo,0)=0' + dmOrders('o') : '';
    const t = db.prepare(`SELECT COUNT(*) AS orders, COALESCE(SUM(o.total), 0) AS sales FROM orders o
      WHERE o.branch = ? AND o.status IN ('paid','partially_returned','returned') AND o.paid_at > ?${f}`).get(req.user.branch, since);
    const open = db.prepare(`SELECT COUNT(*) c FROM orders o WHERE o.branch = ? AND o.status = 'held'${f}`).get(req.user.branch).c;
    const deliv = db.prepare(`SELECT COUNT(*) c FROM orders o WHERE o.branch = ? AND o.order_type = 'delivery' AND o.delivery_status IN ('assigned','out')${f}`).get(req.user.branch).c;
    const shift = db.prepare("SELECT * FROM shifts WHERE status = 'open' AND branch = ? ORDER BY id DESC LIMIT 1").get(req.user.branch);
    let cash = null;
    if (shift) cash = db.prepare(`SELECT COALESCE(SUM(CASE WHEN p.method LIKE 'refund_%' THEN -p.amount ELSE p.amount END), 0) AS c
      FROM payments p JOIN orders o ON o.id = p.order_id WHERE o.shift_id = ? AND REPLACE(p.method, 'refund_', '') = 'cash'${f}`).get(shift.id).c;
    return { todaySales: t.sales, todayOrders: t.orders, avgTicket: t.orders ? Math.round((t.sales / t.orders) * 100) / 100 : null, openOrders: open, deliveries: deliv, shiftCash: cash };
  };
  const F = build(false), R = build(true);
  const seeded = db.prepare('SELECT COUNT(*) c FROM orders o WHERE coalesce(o.demo,0) = 1').get().c || 0;
  const mk = (key, label, source) => {
    const full = F[key], real = R[key];
    const differs = full != null && real != null && Math.abs(Number(full) - Number(real)) > 0.005;
    const has = demo && differs;
    return { key, label, value: demo ? full : real, full, real, source, seeded_rows: has ? seeded : 0, has_seeded: has };
  };
  res.json({
    branch: req.user.branch, since, demo,
    cards: [
      mk('todaySales', 'مبيعات النهاردة', 'orders'),
      mk('todayOrders', 'فواتير النهاردة', 'orders'),
      mk('avgTicket', 'متوسط الفاتورة', 'orders'),
      mk('openOrders', 'طلبات مفتوحة', 'orders'),
      mk('deliveries', 'توصيلات في الطريق', 'orders'),
      mk('shiftCash', 'نقدية الوردية', 'payments+orders'),
    ],
    rule: 'الصف المزروع = orders.demo = 1. الافتراضي 0 يعني صف حقيقي. الوضع «ظاهرة» بيشمله، و«مخفية» بيستبعده.',
  });
});

app.get('/api/orders/shift-snapshot', (req, res) => {
  if (!hasAnyPerm(req.user, [['pos', 'view']])) return res.status(403).json({ error: 'missing permission' });
  const shift = db.prepare("SELECT * FROM shifts WHERE status = 'open' AND branch = ? ORDER BY id DESC LIMIT 1").get(req.user.branch);
  if (!shift) return res.json({ open: false, sales: 0, orders: 0, avg_basket: 0 });
  const t = db.prepare(`SELECT COUNT(*) AS orders, COALESCE(SUM(total), 0) AS sales, COALESCE(AVG(total), 0) AS avg_basket
    FROM orders WHERE shift_id = ? AND status IN ('paid','partially_returned','returned')`).get(shift.id);
  res.json({ open: true, shift_id: shift.id, opened_at: shift.opened_at, sales: t.sales, orders: t.orders, avg_basket: t.avg_basket });
});

app.get('/api/orders/:id', (req, res) => {
  if (!hasAnyPerm(req.user, [['pos', 'view'], ['bills', 'view'], ['delivery', 'view']])) return res.status(403).json({ error: 'missing permission' });
  const peek = db.prepare('SELECT table_id, branch FROM orders WHERE id = ?').get(Number(req.params.id));
  if (peek && orderBranchBlocked(req, peek)) return res.status(403).json({ error: ORDER_BRANCH_ERR });
  if (peek && floorBlocked(req, peek.table_id)) return res.status(403).json({ error: FLOOR_ERR });
  const order = loadOrder(Number(req.params.id));
  if (!order) return res.status(404).json({ error: 'not found' });
  res.json(order);
});

// ETA e-receipt SIMULATION (local only): builds the document for an existing order, validates it and returns
// the simulated acceptance shape. No network, no keys, no certificate — test values only, and a document that
// still carries TODO registration placeholders is refused here exactly as it would be upstream.
app.post('/api/eta/simulate', (req, res) => {
  if (!hasAnyPerm(req.user, [['bills', 'view'], ['pos', 'view']])) return res.status(403).json({ error: 'missing permission' });
  const id = Number((req.body || {}).order_id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'order_id مطلوب' });
  const peek = db.prepare('SELECT branch FROM orders WHERE id = ?').get(id);
  if (!peek) return res.status(404).json({ error: 'not found' });
  if (orderBranchBlocked(req, peek)) return res.status(403).json({ error: ORDER_BRANCH_ERR });
  const o = loadOrder(id);
  const cfg = (() => { try { return JSON.parse(process.env.ETA_SIM_CFG || '{}') || {}; } catch { return {}; } })();
  const doc = buildSCReceipt({
    receipt_no: o.id, created_at: o.created_at || new Date().toISOString(),
    items: (o.items || []).map((i) => ({ product_id: i.product_id, name: i.name, qty: i.qty, unit_price: i.unit_price })),
    payments: o.payments || [], discount_amount: o.discount_amount || 0, vat_rate: o.vat_rate, service: o.service_amount || 0,
  }, cfg, '');
  // v2.25: أكواد الأصناف (EGS/GS1) بيانات المالك. المحاكاة بتقراها من ETA_SIM_CFG.itemCodes
  // (خريطة product_id → كود) بدل ما تفضل TODO وتخلي كل إيصال not_ready.
  const codeFromDb = (pid) => {
    try { return db.prepare('SELECT eta_item_code FROM products WHERE id = ?').get(pid)?.eta_item_code || null; } catch { return null; }
  };
  (doc.itemData || []).forEach((line, idx) => {
    const pid = (o.items || [])[idx]?.product_id;
    const code = pid == null ? null : ((cfg.itemCodes && cfg.itemCodes[String(pid)]) || codeFromDb(pid));
    if (code) line.itemCode = String(code);
  });
  // v2.25: المحاكاة بتتتبّع إيصالاتها هي بس (مفيش إرسال حقيقي). أول إيصال = previousUUID فاضي مسموح،
  // وأي واحد بعده لازم يشاور على اللي قبله. والحد بتاع الرقم القومي بيتقرا من ETA_SIM_CFG.
  const simCount = Number(getSetting('eta_sim_issued', '0')) || 0;
  const lastUuid = getSetting('eta_sim_last_uuid', '');
  const firstReceipt = simCount === 0;
  if (!firstReceipt && lastUuid) doc.header.previousUUID = lastUuid;
  const sim = simulateSubmit(doc, { individualIdThreshold: cfg.individualIdThreshold, firstReceipt });
  if (sim.status === 'accepted') {
    setSetting('eta_sim_issued', String(simCount + 1));
    setSetting('eta_sim_last_uuid', sim.submissionUUID);
  }
  res.json({ order_id: id, simulated: true, individualIdThresholdApplied: Number(cfg.individualIdThreshold ?? 150000), firstReceipt, ...sim, ...(sim.status === 'accepted' ? {} : { document: doc }) });
});

app.post('/api/orders', (req, res) => {
  if (!hasAnyPerm(req.user, [['pos', 'view'], ['delivery', 'create']])) return res.status(403).json({ error: 'missing permission' });
  // v3.82: نفس الطلب اتبعت مرتين = فاتورة واحدة. المفتاح من العميل (Idempotency-Key)،
  // ونفس المفتاح بيرجّع نفس الفاتورة بـ200 بدل ما يعمل واحدة جديدة. الاختبار بيّن إن
  // أي عميل تاني (موبايل/سكريبت/إعادة إرسال) كان بيعمل فاتورتين بنفس الطلب.
  const idemKey = String(req.headers['idempotency-key'] || req.headers['x-idempotency-key'] || (req.body && req.body.idempotency_key) || '').trim().slice(0, 80);
  if (idemKey) {
    const prev = db.prepare('SELECT id FROM orders WHERE idem_key=? AND branch=?').get(idemKey, req.user.branch);
    if (prev) return res.status(200).json({ ...loadOrder(prev.id), idempotent_replay: true });
  }
  const { order_type: order_type_in, table_id, customer_id, items = [], discount_percent = 0, discount_amount = 0, notes,
          delivery_fee = 0, delivery_address, delivery_phone, urgent = 0,
          delivery_name, zone, cod = 0, eta_minutes, source = 'pos', order_label,
          addr_area, addr_street, addr_building, addr_floor, addr_flat, addr_landmark, manager_pin, captain_id } = req.body || {};
  // v2.36: طلب على ترابيزة من غير نوع صريح = صالة. قبل كده كان بيتحسب «تيك أواي» فقاعدة ضريبة الصالة
  // مكانتشتغلش والفاتورة تطلع من غير ضريبة لو العميل نادى الـAPI من غير order_type.
  const typeIn = order_type_in === undefined || order_type_in === null || order_type_in === ''
    ? (table_id ? 'dine_in' : 'takeaway') : order_type_in;
  const order_type = typeIn === 'retail' ? 'takeaway' : typeIn; // legacy clients: retail = takeaway
  if (!['dine_in', 'takeaway', 'delivery'].includes(order_type)) return res.status(400).json({ error: 'نوع الطلب غير صحيح' });
  // v2.63: لو المستخدم متحدد له أنواع معينة، مينفعش يبيع نوع تاني — المنع على السيرفر مش على الشاشة بس
  {
    const allowedTypes = orderTypesOf(req.user.id);
    if (allowedTypes && !allowedTypes.includes(order_type)) {
      return res.status(403).json({ error: 'حسابك مش مسموح له يبيع ' + (ORDER_TYPE_AR[order_type] || order_type) + '. كلّم المدير لو محتاج الصلاحية دي.', code: 'order_type_forbidden' });
    }
  }
  if (floorBlocked(req, table_id)) return res.status(403).json({ error: FLOOR_ERR });
  // captain (كابتن الصالة) for dine-in: resolved server-side from the captains list
  let captainRow = null;
  if (captain_id) {
    captainRow = db.prepare('SELECT * FROM captains WHERE id = ? AND branch = ? AND active = 1').get(Number(captain_id), req.user.branch);
    if (!captainRow) return res.status(400).json({ error: 'captain not found' });
  }
  let fee = order_type === 'delivery' ? Math.max(0, Number(delivery_fee) || 0) : 0;
  let zoneRow = null;
  if (order_type === 'delivery' && zone) {
    zoneRow = db.prepare('SELECT * FROM zones WHERE branch = ? AND name = ?').get(req.user.branch, String(zone));
  }
  if (!Array.isArray(items) || items.length === 0) return res.status(400).json({ error: 'items required' });
  // abuse guards: discounts must be sane percentages/amounts before any gate or math
  const dpIn = Number(discount_percent);
  if (!Number.isFinite(dpIn) || dpIn < 0 || dpIn > 100) return res.status(400).json({ error: 'نسبة الخصم لازم تكون بين 0 و 100' });
  const daIn = Number(discount_amount);
  if (!Number.isFinite(daIn) || daIn < 0) return res.status(400).json({ error: 'قيمة الخصم مش ممكن تكون بالسالب' });

  const lines = [];
  let lowPriceGate = null;
  for (const it of items) {
    const p = db.prepare('SELECT * FROM products WHERE id = ? AND is_active = 1 AND branch = ?').get(Number(it.product_id), req.user.branch);
    if (!p) return res.status(400).json({ error: `product ${it.product_id} not found in this branch` });
    if (p.sold_out_date && p.sold_out_date === db.prepare("SELECT date('now','localtime') AS d").get().d) {
      return res.status(400).json({ error: `sold out today: ${p.name_ar}` });
    }
    const qty = Number(it.qty);
    if (!(qty > 0)) return res.status(400).json({ error: 'qty must be positive' });
    if (qty > 999) return res.status(400).json({ error: 'الكمية كبيرة جدًا — أقصى حد 999 للبند الواحد' });
    // order limit: per-item max set by management (products.max_qty); otherwise a sanity cap so nobody types 999 kg by mistake
    const lineCap = p.max_qty > 0 ? p.max_qty : opsNum('line_cap');
    if (qty > lineCap) return res.status(400).json({ error: p.max_qty > 0 ? `أقصى كمية من ${p.name_ar} في الطلب الواحد هي ${lineCap}. قلّل الكمية أو اطلب موافقة الإدارة` : `الكمية ${qty} كبيرة على ${p.name_ar} (الحد العادي ${lineCap}). راجع الكمية، أو المدير يحدد حد الصنف من قلم التعديل على الصنف` });
    // daily-price fish (سعر اليوم): the cashier enters today's price per kg with the sale
    const unitPrice = p.daily_price ? Math.max(0, Number(it.unit_price) || 0) : p.price;
    if (p.daily_price && !(unitPrice > 0)) return res.status(400).json({ error: `daily price required for ${p.name_ar}` });
    // red-team fix: a daily-price item entered far below/above the morning price needs a manager (stops 0.01 EGP fish sales)
    if (p.daily_price) {
      let ref = p.price > 0 ? p.price : 0;
      if (!ref) ref = db.prepare('SELECT AVG(unit_price) AS a FROM (SELECT unit_price FROM order_items WHERE product_id = ? AND unit_price > 0 ORDER BY id DESC LIMIT 20)').get(p.id)?.a || 0;
      const outOfBand = ref > 0 ? (unitPrice < ref * 0.85) : (unitPrice < 10);
      if (ref > 0 ? unitPrice > ref * 3 : unitPrice > 2000) return res.status(400).json({ error: `سعر ${p.name_ar} غير منطقي — راجع السعر` });
      if (outOfBand) {
        if (!lowPriceGate) { lowPriceGate = managerGate(req, res, ['discounts_apply'], true); if (!lowPriceGate) return; }
        audit(req, 'order.daily_price_override', `${p.name_ar} · المرجع ${round2(ref)} · اتباع بـ ${unitPrice} · ${approvalSuffix(lowPriceGate)}`);
      }
    }
    const lineGross = round2(unitPrice * qty);
    const lineDiscount = Math.min(Math.max(0, Number(it.discount) || 0), lineGross);
    const note = it.note ? String(it.note).trim().slice(0, 100) : null;
    // cooking method (تسوية): fixed-code modifier, price never changes
    let cookMethod = it.cook_method ? String(it.cook_method).trim() : null;
    if (cookMethod && !activeMethodCodes(db).includes(cookMethod)) cookMethod = null;
    lines.push({ product_id: p.id, name: p.name_ar, qty, unit: p.unit, unit_price: unitPrice, discount: lineDiscount, total: round2(lineGross - lineDiscount), note, cook_method: cookMethod });
  }
  const { subtotal, total: netTotal, vat, service, vatRate } = computeTotals(lines, Number(discount_percent), Number(discount_amount), order_type);
  // zone fee rules apply to item+discount net (delivery fee itself never counts toward the threshold)
  if (zoneRow) {
    if (zoneRow.free_over > 0 && netTotal >= zoneRow.free_over) fee = 0;
    else fee = zoneRow.fee;
    if (zoneRow.min_order > 0 && netTotal < zoneRow.min_order) {
      return res.status(400).json({ error: `minimum order for ${zoneRow.name} is ${zoneRow.min_order}` });
    }
  }
  const total = round2(netTotal + service + fee);
  // persist the effective bill discount (percent and/or fixed) so the Z report
  // and the cost-app sale event carry the real number, not only the fixed field
  const billDiscount = round2(subtotal - netTotal);

  // discounts are a manager-approved action (server-side gate; approval runs under the manager's identity)
  const hasDiscount = Number(discount_percent) > 0 || Number(discount_amount) > 0 || lines.some(l => l.discount > 0);
  let discGate = null;
  if (hasDiscount) {
    discGate = managerGate(req, res, ['discounts_apply'], true);
    if (!discGate) return;
  }

  // phone-first customer record: normalized match, create if new, multi-address book
  let custId = customer_id || null;
  let addrSnapshot = delivery_address || null;
  const n = delivery_phone ? normalizePhone(delivery_phone) : null;
  if (order_type === 'delivery' && n) {
    let cust = db.prepare('SELECT * FROM customers WHERE phone_norm = ?').get(n.norm);
    let isNew = false;
    if (!cust) {
      const r = db.prepare('INSERT INTO customers (name, phone, phone_norm, phone_type) VALUES (?,?,?,?)')
        .run(String(delivery_name || n.norm).trim(), n.norm, n.norm, n.type);
      cust = db.prepare('SELECT * FROM customers WHERE id = ?').get(r.lastInsertRowid);
      isNew = true;
    }
    // blocked customers need a manager PIN to keep ordering
    if (cust.blocked && !isNew) {
      const managers = db.prepare("SELECT pin_hash FROM users WHERE role IN ('owner','manager','general_manager') AND is_active = 1").all();
      if (!managers.some(m => verifyPin(String(manager_pin || ''), m.pin_hash))) {
        return res.status(423).json({ error: 'customer_blocked', blocked_reason: cust.blocked_reason, customer: { id: cust.id, name: cust.name } });
      }
      audit(req, 'customer.blocked_override', `${cust.name} · ${cust.blocked_reason || ''}`);
    }
    custId = cust.id;
    const addr = { area: addr_area, street: addr_street, building: addr_building, floor: addr_floor, flat: addr_flat, landmark: addr_landmark };
    // the address is always copied onto the order; saving it to the customer's book is opt-out
    if (req.body.save_address !== false && Object.values(addr).some(v => v && String(v).trim())) {
      const vals = Object.values(addr).map(v => v && String(v).trim() ? String(v).trim() : null);
      const same = db.prepare(`SELECT id FROM customer_addresses WHERE customer_id = ?
        AND COALESCE(area,'') = COALESCE(?, '') AND COALESCE(street,'') = COALESCE(?, '') AND COALESCE(building,'') = COALESCE(?, '')
        AND COALESCE(flat,'') = COALESCE(?, '')`).get(cust.id, vals[0], vals[1], vals[2], vals[4]);
      if (same) db.prepare("UPDATE customer_addresses SET last_used_at = datetime('now','localtime') WHERE id = ?").run(same.id);
      else db.prepare('INSERT INTO customer_addresses (customer_id, label, area, street, building, floor, flat, landmark) VALUES (?,?,?,?,?,?,?,?)')
        .run(cust.id, addr.area ? String(addr.area).trim() : null, ...vals);
    }
    if (!addrSnapshot && Object.values(addr).some(v => v && String(v).trim())) {
      addrSnapshot = [addr.area, addr.street && ('ش ' + addr.street), addr.building && ('عمارة ' + addr.building),
        addr.floor && ('دور ' + addr.floor), addr.flat && ('شقة ' + addr.flat), addr.landmark].filter(Boolean).join(' · ');
    }
  }
  if (table_id) {
    const tRow = db.prepare('SELECT id FROM tables_map WHERE id = ?').get(Number(table_id));
    if (!tRow) return res.status(400).json({ error: 'الترابيزة دي مش موجودة على الخريطة', code: 'bad_table' });
  }
  const shift = openShiftFor(req.user);
  // v2.42: مفيش بيع على الكاشير من غير وردية مفتوحة — فاتورة من غير وردية بتخرج بره الدرج والتقفيلة والـZ (كانت بتتسجل shift_id = NULL وتتقبض)
  if ((!source || source === 'pos') && !shift) {
    return res.status(409).json({ error: 'مفيش وردية مفتوحة على الفرع. افتح وردية الأول وبعدين ابيع', code: 'no_open_shift' });
  }

  const tx = db.transaction(() => {
    const r = db.prepare(`INSERT INTO orders (order_type, table_id, customer_id, shift_id, status, subtotal, discount_amount, discount_percent, vat_amount, total, notes, delivery_fee, delivery_address, delivery_phone, urgent, branch,
        delivery_name, zone, cod, eta_minutes, source, order_label, captain_id, captain_name)
      VALUES (?,?,?,?, 'held', ?,?,?,?,?,?,?,?,?,?,?, ?,?,?,?,?,?,?,?)`)
      .run(order_type, table_id || null, custId, shift?.id || null, subtotal, billDiscount, Number(discount_percent), vat, total, notes || null,
           fee, order_type === 'delivery' ? addrSnapshot : null, order_type === 'delivery' ? (n ? n.norm : null) : null, urgent ? 1 : 0, req.user.branch,
           order_type === 'delivery' ? (delivery_name || null) : null,
           order_type === 'delivery' ? (zone || null) : null,
           order_type === 'delivery' ? (cod ? 1 : 0) : 0,
           order_type === 'delivery' ? (Number(eta_minutes) || zoneRow?.eta_minutes || 45) : null,
           String(source || 'pos'), order_label || null,
           order_type === 'dine_in' ? (captainRow?.id || null) : null,
           order_type === 'dine_in' ? (captainRow?.name || null) : null);
    const orderId = r.lastInsertRowid;
    const insItem = db.prepare('INSERT INTO order_items (order_id, product_id, name, qty, unit, unit_price, discount, total, note, cook_method) VALUES (?,?,?,?,?,?,?,?,?,?)');
    for (const l of lines) insItem.run(orderId, l.product_id, l.name, l.qty, l.unit, l.unit_price, l.discount, l.total, l.note, l.cook_method);
    const prefix = { b1: 'TN', b2: 'DM', b3: 'MA', 'b4': 'NC' }[req.user.branch] || 'FH';
    db.prepare("UPDATE orders SET receipt_no = ? || '-' || printf('%06d', ?) WHERE id = ?").run(prefix, orderId, orderId);
    const day = db.prepare("SELECT date('now','localtime') AS d").get().d;
    const seq = db.prepare(`INSERT INTO daily_counters (day, order_type, n) VALUES (?,?,1)
      ON CONFLICT(day, order_type) DO UPDATE SET n = n + 1 RETURNING n`).get(day, order_type).n;
    db.prepare('UPDATE orders SET daily_seq = ?, seq_day = ? WHERE id = ?').run(seq, day, orderId);
    db.prepare('UPDATE orders SET service_amount = ?, vat_rate = ? WHERE id = ?').run(service, vatRate, orderId);
    if (table_id) db.prepare("UPDATE tables_map SET status = 'occupied', current_order_id = ? WHERE id = ?").run(orderId, table_id);
    return orderId;
  });
  const orderId = tx();
  if (idemKey) { try { db.prepare('UPDATE orders SET idem_key=? WHERE id=?').run(idemKey, orderId); } catch (e) { console.error('idempotency key save failed:', e.message); } }
  if (Number(discount_percent) > 0 || Number(discount_amount) > 0 || lines.some(l => l.discount > 0)) {
    const od = loadOrder(orderId);
    audit(req, 'order.discount', `${od.receipt_no} · ${discount_percent || 0}% + ${discount_amount || 0} EGP · lines ${lines.filter(l => l.discount > 0).length}${discGate ? ' · ' + approvalSuffix(discGate) : ''}`);
  }
  const firedOrder = loadOrder(orderId);
  try { printStationTickets(firedOrder); } catch (e) { console.error('kitchen ticket enqueue failed:', e.message); }
  // v3.57: تيكيت الكابتن لحظة الطلب (ورق عادي / طابعة الكابتن من الإعدادات)
  try { printCaptainTicket(firedOrder, req.user.branch_name || req.user.branch); } catch (e) { console.error('captain ticket enqueue failed:', e.message); }
  res.status(201).json({ ...loadOrder(orderId), print_warnings: printWarnings(60) });
});

app.post('/api/orders/:id/pay', (req, res) => {
  if (!hasAnyPerm(req.user, [['pos', 'view']])) return res.status(403).json({ error: 'missing permission' });
  const id = Number(req.params.id);
  const order = loadOrder(id);
  if (!order) return res.status(404).json({ error: 'not found' });
  if (floorBlocked(req, order.table_id)) return res.status(403).json({ error: FLOOR_ERR });
  if (orderBranchBlocked(req, order)) return res.status(403).json({ error: ORDER_BRANCH_ERR });
  if (order.status !== 'held') return res.status(409).json({ error: `order is ${order.status}` });

  // v2.42: التحصيل لازم يكون جوه وردية مفتوحة — أوردر جاي من تطبيق أو QR اتفتح من غير وردية بيتعلّق بالوردية المفتوحة وقت الدفع
  if (!order.shift_id) {
    const openShift = openShiftFor(req.user) || db.prepare("SELECT id FROM shifts WHERE status = 'open' AND branch = ? ORDER BY id DESC LIMIT 1").get(order.branch);
    if (!openShift) return res.status(409).json({ error: 'مفيش وردية مفتوحة على الفرع. افتح وردية الأول وبعدين حصّل', code: 'no_open_shift' });
    db.prepare('UPDATE orders SET shift_id = ? WHERE id = ?').run(openShift.id, order.id);
    order.shift_id = openShift.id;
  }
  // v3.86 (المرحلة ٢ · الفحص ٧): الوردية اللي الفاتورة مسجلة عليها اتقفلت → مفيش تحصيل عليها.
  // القياس قبل الإصلاح: وردية #2 اتقفلت بـexpected 0 وclosing 0، ودفعة ٩٠٠ دخلت بعدها فبقى تقرير اليوم
  // ١٨٠٠ ومتوقع ١٨٠٠ وسطور الورديات المقفولة ٠ و«فرق خزنة ٠» وهو مش صفر. قرار المالك: أي دفعة بعد
  // قفل ورديتها = يوم فاشل، مش فرق مقبول. الباب الوحيد اللي كان فاضل هو التجاوز المكتوب عند القفل.
  { const sh = db.prepare('SELECT status FROM shifts WHERE id = ?').get(order.shift_id);
    if (sh && sh.status !== 'open') {
      return res.status(409).json({ error: 'الوردية اللي الفاتورة دي عليها اتقفلت — مينفعش تحصّل عليها. كلّم المدير قبل أي تحصيل', code: 'shift_closed', shift_id: order.shift_id });
    } }
  const { payments = [], redeem_points = 0 } = req.body || {};
  // loyalty redemption: 1 point = 1 EGP, capped at the customer's balance and the bill total
  let redeem = 0;
  if (order.customer_id) {
    const custPts = db.prepare('SELECT loyalty_points FROM customers WHERE id = ?').get(order.customer_id)?.loyalty_points || 0;
    redeem = Math.min(Math.max(0, Math.floor(Number(redeem_points) || 0)), custPts, Math.ceil(order.total));
  }
  const effectiveTotal = round2(order.total - redeem);
  let isNewCustomer = false;
  if (effectiveTotal > 0 && (!Array.isArray(payments) || payments.length === 0)) return res.status(400).json({ error: 'payments required' });
  // v3.57: card = فيزا/ماستر (قرار المالك: الكاشير يسجّل دفع فيزا ويطلع إيصال بيها)
  const validMethods = ['cash', 'card', 'vodafone_cash', 'instapay', 'deferred'];
  const sum = round2((payments || []).reduce((s, p) => s + Number(p.amount || 0), 0));
  for (const p of payments || []) {
    if (!validMethods.includes(p.method)) return res.status(400).json({ error: 'invalid payment method' });
    if (!(Number(p.amount) > 0)) return res.status(400).json({ error: 'payment amount must be positive' });
  }
  const hasDeferred = (payments || []).some(p => p.method === 'deferred');
  // آجل is a feature top management can switch off (default off). Settling an old debt still works; only new credit sales stop.
  if (hasDeferred) {
    const dOn = String(db.prepare("SELECT value FROM settings WHERE key = 'deferred_enabled'").get()?.value ?? '0') === '1';
    if (!dOn) return res.status(403).json({ error: 'البيع بالآجل مقفول. الإدارة العليا بس تقدر تفعّله من الإعدادات', code: 'deferred_disabled' });
  }
  const deferredAmount = round2((payments || []).filter(p => p.method === 'deferred').reduce((s, p) => s + Number(p.amount || 0), 0));
  // the bill must always be covered by its payments: credit (آجل) is a payment method, not a discount.
  // this is the same rule cash/wallet/instapay already had, now applied to every mix.
  if (sum < effectiveTotal) return res.status(400).json({ error: 'insufficient payment', total: effectiveTotal, received: sum });
  if (hasDeferred && !order.customer_id) return res.status(400).json({ error: 'deferred payment requires a customer' });
  // selling on account needs deferred.sell (manager/owner by default) or a single-use manager approval on the spot
  let deferredGate = null;
  if (hasDeferred && !hasPerm(req.user, 'deferred', 'sell')) {
    const dTok = String(req.headers['x-manager-approval'] || '');
    const dAp = dTok && managerApprovals.get(dTok);
    if (!dAp || dAp.used || dAp.expires <= Date.now()) return res.status(403).json({ error: 'البيع بالآجل محتاج موافقة مدير', code: 'deferred_needs_approval' });
    dAp.used = true;
    deferredGate = { requestedBy: req.user.name, approvedBy: dAp.name, approvedRole: dAp.role };
  }
  // per-customer credit ceiling (settings.deferred_limit; empty or 0 = no ceiling)
  if (hasDeferred) {
    const dLimit = Number(db.prepare("SELECT value FROM settings WHERE key = 'deferred_limit'").get()?.value || 0);
    if (dLimit > 0) {
      const dBalance = deferredBalance(order.customer_id);
      const dAdded = round2(Math.min(deferredAmount, effectiveTotal));
      if (round2(dBalance + dAdded) > dLimit) return res.status(409).json({ error: 'العميل وصل حد الآجل', code: 'deferred_limit', limit: dLimit, balance: dBalance });
    }
  }

  const tx = db.transaction(() => {
    for (const it of order.items) {
      if (it.product_id) {
        const p = db.prepare('SELECT * FROM products WHERE id = ?').get(it.product_id);
        const recipeLines = db.prepare('SELECT r.qty, ing.id AS ing_id, ing.name_ar, ing.stock, ing.cost FROM recipes r JOIN products ing ON ing.id = r.ingredient_id WHERE r.product_id = ? AND r.estimated = 0').all(it.product_id);
        if (recipeLines.length > 0) {
          let unitCogs = 0;
          for (const rl of recipeLines) {
            const need = round2(rl.qty * it.qty);
            if (rl.stock < need) throw Object.assign(new Error(`المخزون مش كافي: ${rl.name_ar} — المتاح ${rl.stock} والمطلوب ${need}`), { code: 'STOCK', available: rl.stock, needed: need });
            db.prepare('UPDATE products SET stock = ROUND(stock - ?, 2) WHERE id = ?').run(need, rl.ing_id);
            db.prepare('INSERT INTO stock_movements (product_id, change, reason, ref) VALUES (?,?,?,?)')
              .run(rl.ing_id, -need, 'recipe_consumption', order.receipt_no);
            // snapshot the consumed qty and ingredient cost at sale time
            db.prepare('INSERT INTO order_item_consumptions (order_item_id, ingredient_id, qty_per_unit, unit_cost, qty_total) VALUES (?,?,?,?,?)')
              .run(it.id, rl.ing_id, rl.qty, rl.cost || 0, need);
            unitCogs += rl.qty * (rl.cost || 0);
          }
          db.prepare('UPDATE order_items SET cogs_unit = ? WHERE id = ?').run(round2(unitCogs), it.id);
        } else if (p && p.track_stock) {
          if (p.stock < it.qty) throw Object.assign(new Error(`المخزون مش كافي: ${p.name_ar} — المتاح ${p.stock} والمطلوب ${it.qty}`), { code: 'STOCK', available: p.stock, needed: it.qty });
          db.prepare('UPDATE products SET stock = ROUND(stock - ?, 2) WHERE id = ?').run(it.qty, p.id);
          db.prepare('INSERT INTO stock_movements (product_id, change, reason, ref) VALUES (?,?,?,?)')
            .run(p.id, -it.qty, 'sale', order.receipt_no);
        }
        if (p && recipeLines.length === 0) {
          db.prepare('UPDATE order_items SET cogs_unit = ? WHERE id = ?').run(p.cost || 0, it.id);
        }
      }
    }
    // نفس تشييك noCostRows بالظبط، مكتوب على السطر وقت الحفظ
    try { db.prepare('UPDATE order_items SET cost_missing = CASE WHEN COALESCE(cogs_unit,0) = 0 THEN 1 ELSE 0 END WHERE order_id = ?').run(order.id); } catch (e) { /* pre-migration */ }
    const insPay = db.prepare('INSERT INTO payments (order_id, method, amount) VALUES (?,?,?)');
    let recorded = 0;
    for (const p of payments) {
      // cap every payment at the remaining balance: cash overpay is change, non-cash is exact by nature
      const remaining = round2(effectiveTotal - recorded);
      const amt = Math.min(round2(Number(p.amount)), remaining);
      if (amt > 0) { insPay.run(id, p.method, amt); recorded = round2(recorded + amt); }
    }
    if (redeem > 0) {
      db.prepare('UPDATE customers SET loyalty_points = MAX(0, loyalty_points - ?) WHERE id = ?').run(redeem, order.customer_id);
      db.prepare('UPDATE orders SET points_redeemed = ? WHERE id = ?').run(redeem, id);
    }
    db.prepare("UPDATE orders SET status = 'paid', paid_at = datetime('now','localtime') WHERE id = ?").run(id);
    if (order.table_id) {
      // a split check can still be open on the same table: only the last one frees it
      const left = db.prepare("SELECT COUNT(*) AS n FROM orders WHERE table_id = ? AND status = 'held' AND id <> ?").get(order.table_id, id).n;
      if (left === 0) db.prepare("UPDATE tables_map SET status = 'free', current_order_id = NULL WHERE id = ?").run(order.table_id);
      else db.prepare("UPDATE tables_map SET current_order_id = (SELECT id FROM orders WHERE table_id = ? AND status = 'held' ORDER BY id LIMIT 1) WHERE id = ?").run(order.table_id, order.table_id);
    }
    if (order.customer_id) {
      // points are earned on what was actually paid after redemption, never on the redeemed part
      const points = Math.floor(effectiveTotal / 10);
      if (points > 0) db.prepare('UPDATE customers SET loyalty_points = loyalty_points + ? WHERE id = ?').run(points, order.customer_id);
      const cust = db.prepare('SELECT order_count FROM customers WHERE id = ?').get(order.customer_id);
      isNewCustomer = (cust?.order_count || 0) === 0;
      db.prepare(`UPDATE customers SET order_count = order_count + 1, total_spent = total_spent + ?,
        first_order_at = COALESCE(first_order_at, datetime('now','localtime')), last_order_at = datetime('now','localtime') WHERE id = ?`)
        .run(effectiveTotal, order.customer_id);
    }
  });

  try {
    tx();
  } catch (e) {
    if (e.code === 'STOCK') return res.status(409).json({ error: e.message });
    throw e;
  }
  if (redeem > 0) audit(req, 'loyalty.redeem', `${order.receipt_no} · ${redeem} pts · -${redeem} EGP`);
  if (hasDeferred) {
    const dCust = db.prepare('SELECT name FROM customers WHERE id = ?').get(order.customer_id);
    audit(req, 'order.deferred', `${order.receipt_no} · ${round2(Math.min(deferredAmount, effectiveTotal))} EGP · ${dCust?.name || ''}${deferredGate ? ' · ' + approvalSuffix(deferredGate) : ''}`);
  }
  const finalOrder = loadOrder(id);
  try {
    enqueueSaleEvent(finalOrder, 'paid', null, null, null, { is_new_customer: isNewCustomer });
    dispatchEvents().catch(() => {});
  } catch (e) { console.error('fh event enqueue failed:', e.message); }
  try {
    printReceipt(finalOrder, allSettings(), req.user.branch_name || req.user.branch, req.user.id);
  } catch (e) { console.error('print enqueue failed:', e.message); }
  res.json({ ...finalOrder, print_warnings: printWarnings(60) });
});

// split a check by item (تقسيم الفاتورة بالأصناف): chosen quantities move into a second held check
// on the same table, customer and branch. No money math changes: a discounted check must be
// cleared first, because a discount belongs to the whole check.
app.post('/api/orders/:id/split', (req, res) => {
  if (!hasAnyPerm(req.user, [['pos', 'view']])) return res.status(403).json({ error: 'missing permission' });
  const id = Number(req.params.id);
  const order = loadOrder(id);
  if (!order) return res.status(404).json({ error: 'not found' });
  if (floorBlocked(req, order.table_id)) return res.status(403).json({ error: FLOOR_ERR });
  if (orderBranchBlocked(req, order)) return res.status(403).json({ error: ORDER_BRANCH_ERR });
  if (order.status !== 'held') return res.status(409).json({ error: 'only held orders can be split' });
  const want = Array.isArray(req.body?.items) ? req.body.items : [];
  if (!want.length) return res.status(400).json({ error: 'items required' });
  if (Number(order.discount_percent) > 0 || Number(order.discount_amount) > 0 || order.items.some((it) => Number(it.discount) > 0)) {
    return res.status(409).json({ error: 'امسح الخصم الأول قبل التقسيم — الخصم على الفاتورة كلها' });
  }
  const moves = [];
  for (const m of want) {
    const line = order.items.find((it) => it.id === Number(m.order_item_id));
    if (!line) return res.status(400).json({ error: 'البند مش في الفاتورة دي' });
    const qty = Number(m.qty);
    if (!(qty > 0)) return res.status(400).json({ error: 'الكمية لازم تكون أكبر من صفر' });
    const left = round2(line.qty - qty);
    if (left < 0) return res.status(400).json({ error: `الكمية أكبر من المتاح في ${line.name}` });
    moves.push({ line, qty, left });
  }
  if (new Set(moves.map((m) => m.line.id)).size !== moves.length) return res.status(400).json({ error: 'البند متكرر في الطلب' });
  if (moves.length === order.items.length && moves.every((m) => m.left === 0)) return res.status(400).json({ error: 'التقسيم هيسيب فاتورة فاضية' });

  const day = db.prepare("SELECT date('now','localtime') AS d").get().d;
  const tx = db.transaction(() => {
    const r = db.prepare(`INSERT INTO orders (order_type, table_id, customer_id, shift_id, status, subtotal, discount_amount, discount_percent, vat_amount, total, notes, branch,
        captain_id, captain_name, source, order_label)
      VALUES (?,?,?,?, 'held', 0,0,0,0,0, ?, ?, ?, ?, 'pos', ?)`)
      .run(order.order_type, order.table_id || null, order.customer_id || null, order.shift_id || null,
        order.notes || null, req.user.branch, order.captain_id || null, order.captain_name || null, order.order_label || null);
    const newId = r.lastInsertRowid;
    const prefix = { b1: 'TN', b2: 'DM', b3: 'MA', 'b4': 'NC' }[req.user.branch] || 'FH';
    db.prepare("UPDATE orders SET receipt_no = ? || '-' || printf('%06d', ?) WHERE id = ?").run(prefix, newId, newId);
    const seq = db.prepare(`INSERT INTO daily_counters (day, order_type, n) VALUES (?,?,1)
      ON CONFLICT(day, order_type) DO UPDATE SET n = n + 1 RETURNING n`).get(day, order.order_type).n;
    db.prepare('UPDATE orders SET daily_seq = ?, seq_day = ? WHERE id = ?').run(seq, day, newId);
    const insItem = db.prepare('INSERT INTO order_items (order_id, product_id, name, qty, unit, unit_price, discount, total, note, cook_method) VALUES (?,?,?,?,?,?,0,?,?,?)');
    const setQty = db.prepare('UPDATE order_items SET qty = ?, total = ? WHERE id = ?');
    const delItem = db.prepare('DELETE FROM order_items WHERE id = ?');
    for (const m of moves) {
      insItem.run(newId, m.line.product_id, m.line.name, m.qty, m.line.unit, m.line.unit_price, round2(m.line.unit_price * m.qty), m.line.note, m.line.cook_method);
      if (m.left === 0) delItem.run(m.line.id);
      else setQty.run(m.left, round2(m.line.unit_price * m.left - (Number(m.line.discount) || 0)), m.line.id);
    }
    for (const oid of [id, newId]) {
      const lines = db.prepare('SELECT unit_price, qty, discount FROM order_items WHERE order_id = ?').all(oid);
      const t = computeTotals(lines, 0, 0, order.order_type);
      db.prepare('UPDATE orders SET subtotal = ?, total = ?, vat_amount = ?, service_amount = ?, vat_rate = ? WHERE id = ?').run(t.subtotal, round2(t.total + t.service), t.vat, t.service, t.vatRate, oid);
    }
    return newId;
  });
  let newId;
  try { newId = tx(); } catch (e) { return res.status(400).json({ error: 'التقسيم فشل: ' + e.message }); }
  audit(req, 'order.split', `${order.receipt_no} → ${db.prepare('SELECT receipt_no FROM orders WHERE id = ?').get(newId).receipt_no} · ${moves.length} بند`);
  for (const oid of [id, newId]) { try { printStationTickets(loadOrder(oid)); } catch (e) { console.error('split ticket enqueue failed:', e.message); } }
  res.status(201).json({ from: loadOrder(id), to: loadOrder(newId) });
});

app.post('/api/orders/:id/void', (req, res) => {
  const id = Number(req.params.id);
  const order = loadOrder(id);
  if (!order) return res.status(404).json({ error: 'not found' });
  if (floorBlocked(req, order.table_id)) return res.status(403).json({ error: FLOOR_ERR });
  if (orderBranchBlocked(req, order)) return res.status(403).json({ error: ORDER_BRANCH_ERR });
  if (order.status !== 'held') return res.status(409).json({ error: 'only held orders can be voided' });
  const gate = managerGate(req, res, ['voids_refunds'], true);
  if (!gate) return;
  const voidReason = req.body?.reason ? String(req.body.reason).trim().slice(0, 120) : null;
  const tx = db.transaction(() => {
    db.prepare("UPDATE orders SET status = 'void', voided_at = datetime('now','localtime') WHERE id = ?").run(id);
    if (order.table_id) {
      // a split check can still be open on the same table: only the last one frees it
      const left = db.prepare("SELECT COUNT(*) AS n FROM orders WHERE table_id = ? AND status = 'held' AND id <> ?").get(order.table_id, id).n;
      if (left === 0) db.prepare("UPDATE tables_map SET status = 'free', current_order_id = NULL WHERE id = ?").run(order.table_id);
      else db.prepare("UPDATE tables_map SET current_order_id = (SELECT id FROM orders WHERE table_id = ? AND status = 'held' ORDER BY id LIMIT 1) WHERE id = ?").run(order.table_id, order.table_id);
    }
  });
  tx();
  audit(req, 'order.void', `${order.receipt_no} · ${approvalSuffix(gate)} · قبل: ${order.status} / إجمالي ${order.total} · بعد: void${voidReason ? ` · السبب: ${voidReason}` : ''}`);
  try { printCancel(loadOrder(id), voidReason); } catch (e) { console.error('cancel print failed:', e.message); }
  res.json(loadOrder(id));
});

app.post('/api/orders/:id/kitchen-done', (req, res) => {
  if (!hasAnyPerm(req.user, [['kitchen', 'edit'], ['pos', 'view']])) return res.status(403).json({ error: 'missing permission' });
  const id = Number(req.params.id);
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  if (!order) return res.status(404).json({ error: 'not found' });
  if (orderBranchBlocked(req, order)) return res.status(403).json({ error: ORDER_BRANCH_ERR });
  db.prepare("UPDATE orders SET kitchen_status = 'done', kitchen_done_at = datetime('now','localtime') WHERE id = ?").run(id);
  db.prepare("UPDATE order_items SET kitchen_done = 1, kitchen_done_at = COALESCE(kitchen_done_at, datetime('now','localtime')) WHERE order_id = ?").run(id);
  res.json(loadOrder(id));
});

app.post('/api/orders/:id/delivery-status', (req, res) => {
  const id = Number(req.params.id);
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  if (!order) return res.status(404).json({ error: 'not found' });
  if (!hasAnyPerm(req.user, [['delivery', 'view']])) return res.status(403).json({ error: 'missing permission' });
  if (orderBranchBlocked(req, order)) return res.status(403).json({ error: ORDER_BRANCH_ERR });
  if (order.order_type !== 'delivery') return res.status(409).json({ error: 'not a delivery order' });
  if (order.status !== 'paid' && order.status !== 'partially_returned') return res.status(409).json({ error: 'only paid orders' });
  const st = String(req.body?.status || '');
  if (!['preparing', 'ready', 'out', 'delivered', 'failed', 'returned', 'cancelled'].includes(st)) return res.status(400).json({ error: 'bad delivery status' });
  if (['failed', 'returned'].includes(st) && !String(req.body?.reason || '').trim()) return res.status(400).json({ error: 'reason required' });
  const stamps = { out: 'out_at', delivered: 'delivered_at' };
  db.prepare(`UPDATE orders SET delivery_status = ?, ${stamps[st] ? stamps[st] + " = datetime('now','localtime')," : ''} failed_reason = ? WHERE id = ?`)
    .run(st, ['failed', 'returned', 'cancelled'].includes(st) ? String(req.body.reason).trim() : null, id);
  audit(req, 'order.delivery', `${order.receipt_no} → ${st}${req.body?.reason ? ' · ' + String(req.body.reason).slice(0, 120) : ''}`);
  res.json(loadOrder(id));
});

app.post('/api/orders/:id/items/:itemId/kitchen-toggle', (req, res) => {
  if (!hasAnyPerm(req.user, [['kitchen', 'edit'], ['pos', 'view']])) return res.status(403).json({ error: 'missing permission' });
  const id = Number(req.params.id);
  const order = db.prepare('SELECT branch FROM orders WHERE id = ?').get(id);
  if (order && orderBranchBlocked(req, order)) return res.status(403).json({ error: ORDER_BRANCH_ERR });
  const item = db.prepare('SELECT * FROM order_items WHERE id = ? AND order_id = ?').get(Number(req.params.itemId), id);
  if (!item) return res.status(404).json({ error: 'not found' });
  db.prepare("UPDATE order_items SET kitchen_done = ?, kitchen_done_at = CASE WHEN ? = 1 THEN datetime('now','localtime') ELSE NULL END WHERE id = ?").run(item.kitchen_done ? 0 : 1, item.kitchen_done ? 0 : 1, item.id);
  res.json(db.prepare('SELECT * FROM order_items WHERE id = ?').get(item.id));
});

app.post('/api/orders/:id/move-table', (req, res) => {
  const id = Number(req.params.id);
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  if (!order) return res.status(404).json({ error: 'not found' });
  if (floorBlocked(req, order.table_id) || floorBlocked(req, req.body?.table_id)) return res.status(403).json({ error: FLOOR_ERR });
  if (orderBranchBlocked(req, order)) return res.status(403).json({ error: ORDER_BRANCH_ERR });
  if (order.status !== 'held') return res.status(409).json({ error: 'only open (held) orders can move tables' });
  const gate = managerGate(req, res, ['tables_move'], true);
  if (!gate) return;
  const target = db.prepare('SELECT * FROM tables_map WHERE id = ?').get(Number(req.body?.table_id));
  if (!target) return res.status(404).json({ error: 'table not found' });
  if (target.status !== 'free') return res.status(409).json({ error: 'table is not free' });
  const tx = db.transaction(() => {
    if (order.table_id) db.prepare("UPDATE tables_map SET status = 'free', current_order_id = NULL WHERE id = ?").run(order.table_id);
    db.prepare("UPDATE tables_map SET status = 'occupied', current_order_id = ? WHERE id = ?").run(id, target.id);
    db.prepare('UPDATE orders SET table_id = ?, on_waste_table = 0 WHERE id = ?').run(target.id, id);
  });
  tx();
  audit(req, 'order.moveTable', `${order.receipt_no} → ${target.name} · ${approvalSuffix(gate)}`);
  res.json(loadOrder(id));
});

// ---- waste & returns table: a holding area for orders cancelled after prep ----
// Nothing was deducted (stock moves at payment) and no event goes to the cost
// app when an order lands here. The admin decides per order: restock (quiet
// void, no waste), waste (void + waste event to the cost app with the real
// value and a reason), or reactivate on a real table (ordinary move-table).
app.get('/api/waste-table', (req, res) => {
  if (!hasPerm(req.user, 'tables_move', 'approve')) return res.status(403).json({ error: 'missing permission' });
  const rows = db.prepare(`SELECT o.*, t.name AS table_name FROM orders o LEFT JOIN tables_map t ON o.table_id = t.id
    WHERE o.branch = ? AND o.status = 'held' AND o.on_waste_table = 1 ORDER BY o.id DESC`).all(req.user.branch);
  for (const o of rows) o.items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(o.id);
  res.json(rows);
});

app.post('/api/orders/:id/waste-table', (req, res) => {
  const id = Number(req.params.id);
  const order = loadOrder(id);
  if (!order) return res.status(404).json({ error: 'not found' });
  if (floorBlocked(req, order.table_id)) return res.status(403).json({ error: FLOOR_ERR });
  if (orderBranchBlocked(req, order)) return res.status(403).json({ error: ORDER_BRANCH_ERR });
  if (order.status !== 'held') return res.status(409).json({ error: 'only open (held) orders can move to the waste table' });
  const gate = managerGate(req, res, ['tables_move'], true);
  if (!gate) return;
  const tx = db.transaction(() => {
    if (order.table_id) db.prepare("UPDATE tables_map SET status = 'free', current_order_id = NULL WHERE id = ?").run(order.table_id);
    db.prepare('UPDATE orders SET table_id = NULL, on_waste_table = 1 WHERE id = ?').run(id);
  });
  tx();
  audit(req, 'order.toWasteTable', `${order.receipt_no} · ${approvalSuffix(gate)}`);
  res.json(loadOrder(id));
});

app.post('/api/orders/:id/waste-decision', (req, res) => {
  const id = Number(req.params.id);
  const order = loadOrder(id);
  if (!order) return res.status(404).json({ error: 'not found' });
  if (orderBranchBlocked(req, order)) return res.status(403).json({ error: ORDER_BRANCH_ERR });
  if (order.status !== 'held' || !order.on_waste_table) return res.status(409).json({ error: 'order is not on the waste table' });
  const gate = managerGate(req, res, ['tables_move'], true);
  if (!gate) return;
  const { decision, reason } = req.body || {};
  const cleanReason = reason ? String(reason).trim().slice(0, 120) : null;
  if (decision === 'restock') {
    db.prepare("UPDATE orders SET status = 'void', on_waste_table = 0, voided_at = datetime('now','localtime') WHERE id = ?").run(id);
    audit(req, 'order.wasteDecision', `${order.receipt_no} · رجع للمخزن بدون هالك · ${approvalSuffix(gate)}`);
    try { printCancel(loadOrder(id), null); } catch (e) { console.error('cancel print failed:', e.message); }
    return res.json(loadOrder(id));
  }
  if (decision === 'waste') {
    if (!cleanReason) return res.status(400).json({ error: 'waste needs a reason' });
    db.prepare("UPDATE orders SET status = 'void', on_waste_table = 0, voided_at = datetime('now','localtime') WHERE id = ?").run(id);
    const wasteItems = order.items.map(it => ({ product_id: it.product_id, sku: it.sku, name: it.name, qty: it.qty, unit_price: it.unit_price })); // v2.28: product_id زي البيع
    enqueueSaleEvent(order, 'waste', wasteItems, order.total, null, { waste_reason: cleanReason });
    dispatchEvents().catch(() => {});
    audit(req, 'order.wasteDecision', `${order.receipt_no} · هالك بقيمة ${order.total} · السبب: ${cleanReason} · ${approvalSuffix(gate)}`);
    try { printCancel(loadOrder(id), `هالك: ${cleanReason}`); } catch (e) { console.error('cancel print failed:', e.message); }
    return res.json(loadOrder(id));
  }
  res.status(400).json({ error: 'unknown decision' });
});

// v2.49 — شاشة وصفات المطبخ: قايمة الأصناف + كارت الوصفة (محطة، وقت، خطوات، مكونات)
const KITCHEN_STATIONS = ['grill', 'fry', 'tagine', 'rice', 'soup', 'salad', 'drinks', 'dessert'];

app.get('/api/kitchen/recipes', (req, res) => {
  const q = String(req.query.q || '').trim();
  const station = String(req.query.station || '').trim();
  // كل أصناف المنيو الفعّالة، اسم واحد لكل طبق (الأصناف مكررة على الفروع)، والمحطة المقترحة من الاسم
  const rows = db.prepare(`
    SELECT MIN(p.id) AS id, p.name_ar, MAX(p.name_en) AS name_en, MAX(p.unit) AS unit,
           MAX(c.station) AS station, MAX(c.prep_minutes) AS prep_minutes,
           MAX(CASE WHEN cat.name_ar LIKE '%شورب%' THEN 'soup'
                    WHEN cat.name_ar LIKE '%أرز%' OR cat.name_ar LIKE '%مكرون%' THEN 'rice'
                    WHEN cat.name_ar LIKE '%سلط%' THEN 'salad'
                    WHEN cat.name_ar LIKE '%طاجن%' THEN 'tagine'
                    WHEN cat.name_ar LIKE '%جمبري%' OR cat.name_ar LIKE '%قشري%' OR cat.name_ar LIKE '%فيليه%' THEN 'fry'
                    WHEN cat.name_ar LIKE '%جانبي%' OR p.name_ar LIKE '%مقل%' OR p.name_ar LIKE '%بطاطس%' THEN 'fry'
                    WHEN p.name_ar LIKE '%عصير%' OR p.name_ar LIKE '%مشروب%' OR p.name_ar LIKE '%شاي%' OR p.name_ar LIKE '%مياه%' THEN 'drinks'
                    WHEN p.name_ar LIKE '%حلو%' OR p.name_ar LIKE '%أم علي%' THEN 'dessert'
                    WHEN cat.name_ar LIKE '%أسماك%' OR cat.name_ar LIKE '%صواني%' OR cat.name_ar LIKE '%وجبات%' THEN 'grill'
                    ELSE 'grill' END) AS suggested,
           (SELECT COUNT(*) FROM recipes r WHERE r.product_id = p.id) AS ingredients,
           (SELECT COUNT(*) FROM recipes r WHERE r.product_id = p.id AND r.estimated = 1) AS est_lines,
           (SELECT COUNT(*) FROM recipe_steps s WHERE s.product_id = p.id) AS steps_count
    FROM products p
    LEFT JOIN recipe_cards c ON c.product_id = p.id
    LEFT JOIN categories cat ON cat.id = p.category_id
    WHERE p.is_active = 1 AND p.price > 0
    GROUP BY p.name_ar
    ORDER BY p.name_ar`).all();
  const withStation = rows.map(r => ({ ...r, station: r.station || r.suggested, station_saved: !!r.station, missing: r.ingredients === 0, estimated: r.est_lines > 0 && r.est_lines === r.ingredients }));
  const filtered = withStation.filter(r =>
    (!q || (r.name_ar || '').includes(q) || (r.name_en || '').toLowerCase().includes(q.toLowerCase())) &&
    (!station || r.station === station));
  res.json({ stations: KITCHEN_STATIONS, items: filtered, total: withStation.length, missing: withStation.filter(r => r.missing).length });
});

app.get('/api/kitchen/recipes/:id', (req, res) => {
  const id = Number(req.params.id);
  const prod = db.prepare('SELECT id, name_ar, name_en, unit, price FROM products WHERE id = ?').get(id);
  if (!prod) return res.status(404).json({ error: 'product not found' });
  const card = db.prepare('SELECT station, prep_minutes, steps FROM recipe_cards WHERE product_id = ?').get(id) || {};
  const ingredients = db.prepare(`
    SELECT r.ingredient_id, r.qty, r.estimated, p.name_ar, p.name_en, p.unit
    FROM recipes r JOIN products p ON p.id = r.ingredient_id WHERE r.product_id = ? ORDER BY p.name_ar`).all(id);
  res.json({
    product: prod,
    station: card.station || null,
    prep_minutes: card.prep_minutes || null,
    steps: card.steps ? String(card.steps).split('\n').filter(Boolean) : [],
    ingredients: ingredients.map(i => ({ ...i, missing: !(Number(i.qty) > 0) })),
  });
});

app.put('/api/kitchen/recipes/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!db.prepare('SELECT id FROM products WHERE id = ?').get(id)) return res.status(404).json({ error: 'product not found' });
  const station = req.body?.station || null;
  if (station && !KITCHEN_STATIONS.includes(station)) return res.status(400).json({ error: 'unknown station' });
  const prep = req.body?.prep_minutes === '' || req.body?.prep_minutes == null ? null : Number(req.body.prep_minutes);
  if (prep != null && !(prep >= 0)) return res.status(400).json({ error: 'prep_minutes must be >= 0' });
  const steps = Array.isArray(req.body?.steps) ? req.body.steps.map(s => String(s).trim()).filter(Boolean) : [];
  const lines = Array.isArray(req.body?.ingredients) ? req.body.ingredients : [];
  const clean = [];
  for (const l of lines) {
    const name = String(l.name || '').trim();
    if (!name) continue;
    const qty = l.qty === '' || l.qty == null ? null : Number(l.qty);
    if (qty != null && !(qty > 0)) return res.status(400).json({ error: 'ingredient qty must be positive or empty' });
    let ing = l.ingredient_id ? db.prepare('SELECT id FROM products WHERE id = ?').get(Number(l.ingredient_id)) : null;
    if (!ing) ing = db.prepare('SELECT id FROM products WHERE name_ar = ?').get(name);
    if (!ing) {
      const r = db.prepare('INSERT INTO products (name_ar, name_en, unit, price, cost, is_active, stock) VALUES (?,?,?,0,0,0,0)').run(name, name, String(l.unit || 'كجم'));
      ing = { id: r.lastInsertRowid };
    }
    clean.push({ ingredient_id: ing.id, qty });
  }
  const tx = db.transaction(() => {
    db.prepare('INSERT INTO recipe_cards (product_id, station, prep_minutes, steps, updated_at) VALUES (?,?,?,?,datetime(\'now\',\'localtime\')) ON CONFLICT(product_id) DO UPDATE SET station=excluded.station, prep_minutes=excluded.prep_minutes, steps=excluded.steps, updated_at=excluded.updated_at')
      .run(id, station, prep, steps.join('\n'));
    const oldEst = new Map(db.prepare('SELECT ingredient_id, qty FROM recipes WHERE product_id = ? AND estimated = 1').all(id).map(x => [x.ingredient_id, x.qty]));
    db.prepare('DELETE FROM recipes WHERE product_id = ?').run(id);
    const ins = db.prepare('INSERT OR REPLACE INTO recipes (product_id, ingredient_id, qty, estimated) VALUES (?,?,?,?)');
    // السطر التقديري اللي الكمية بتاعته ما اتغيّرتش يفضل تقديري؛ أي كمية بيكتبها المالك بتبقى حقيقية
    for (const c of clean) if (c.qty != null) ins.run(id, c.ingredient_id, c.qty, oldEst.has(c.ingredient_id) && Number(oldEst.get(c.ingredient_id)) === Number(c.qty) ? 1 : 0);
  });
  tx();
  audit(req, 'recipe.save', `#${id} ${clean.length} مكوّن`);
  res.json({ ok: true, saved: clean.filter(c => c.qty != null).length, missing: clean.filter(c => c.qty == null).length });
});

app.get('/api/kitchen', (req, res) => {
  const rows = db.prepare(`
    SELECT o.*, t.name AS table_name, t.floor AS table_floor, s.cashier_name FROM orders o
    LEFT JOIN tables_map t ON t.id = o.table_id LEFT JOIN shifts s ON s.id = o.shift_id
    WHERE o.status IN ('held','paid') AND o.kitchen_status = 'pending' AND o.order_type IN ('dine_in','takeaway','delivery','retail') AND o.branch = ? AND o.on_waste_table = 0
    ORDER BY o.urgent DESC, o.created_at ASC`).all(req.user.branch);
  for (const o of rows) {
    if (o.table_floor != null) o.floor_name = db.prepare('SELECT name FROM floors WHERE id = ?').get(o.table_floor)?.name || null;
    o.items = attachMethodLabels(db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(o.id));
  }
  res.json(rows);
});

// recently voided kitchen-relevant orders: the board shows them as red cancelled
// cards (with a beep) until the kitchen acknowledges, so a cancelled order never
// just vanishes. Window is 30 minutes; dismissal is client-side.
app.get('/api/kitchen/voided', (req, res) => {
  const rows = db.prepare(`
    SELECT o.*, t.name AS table_name, t.floor AS table_floor, s.cashier_name FROM orders o
    LEFT JOIN tables_map t ON t.id = o.table_id LEFT JOIN shifts s ON s.id = o.shift_id
    WHERE o.status = 'void' AND o.voided_at >= datetime('now','localtime','-30 minutes')
      AND o.order_type IN ('dine_in','takeaway','delivery','retail') AND o.branch = ?
    ORDER BY o.voided_at DESC`).all(req.user.branch);
  for (const o of rows) {
    if (o.table_floor != null) o.floor_name = db.prepare('SELECT name FROM floors WHERE id = ?').get(o.table_floor)?.name || null;
    o.items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(o.id);
  }
  res.json(rows);
});

app.get('/api/kitchen/stats', (req, res) => {
  const done = db.prepare(`
    SELECT created_at, kitchen_done_at FROM orders
    WHERE kitchen_done_at IS NOT NULL AND date(kitchen_done_at) = date('now','localtime')`).all();
  const mins = done
    .map(o => (new Date(o.kitchen_done_at.replace(' ', 'T')) - new Date(o.created_at.replace(' ', 'T'))) / 60000)
    .filter(m => isFinite(m) && m >= 0 && m < 24 * 60);
  const avg = mins.length ? Math.round(mins.reduce((a, b) => a + b, 0) / mins.length) : null;
  const perItem = db.prepare(`
    SELECT oi.name, COUNT(*) AS n,
           ROUND(AVG((julianday(oi.kitchen_done_at) - julianday(o.created_at)) * 1440), 1) AS avg_min,
           ROUND(MAX((julianday(oi.kitchen_done_at) - julianday(o.created_at)) * 1440), 1) AS max_min
    FROM order_items oi JOIN orders o ON o.id = oi.order_id
    WHERE oi.kitchen_done_at IS NOT NULL AND date(oi.kitchen_done_at) = date('now','localtime')
    GROUP BY oi.name ORDER BY avg_min DESC LIMIT 10`).all()
    .filter(r => r.avg_min != null && r.avg_min >= 0 && r.avg_min < 1440);
  res.json({ done_today: done.length, avg_prep_mins: avg, per_item: perItem });
});

app.post('/api/orders/:id/urgent', (req, res) => {
  if (!hasAnyPerm(req.user, [['kitchen', 'edit'], ['pos', 'view']])) return res.status(403).json({ error: 'missing permission' });
  const id = Number(req.params.id);
  const o = db.prepare('SELECT id, receipt_no, urgent, kitchen_status, branch FROM orders WHERE id = ?').get(id);
  if (!o) return res.status(404).json({ error: 'not found' });
  if (orderBranchBlocked(req, o)) return res.status(403).json({ error: ORDER_BRANCH_ERR });
  db.prepare('UPDATE orders SET urgent = ? WHERE id = ?').run(o.urgent ? 0 : 1, id);
  audit(req, 'kitchen.urgent', `${o.receipt_no} · ${o.urgent ? 'off' : 'on'}`);
  res.json({ ok: true, urgent: o.urgent ? 0 : 1 });
});

app.get('/api/kitchen/done-today', (req, res) => {
  const rows = db.prepare(`
    SELECT o.id, o.receipt_no, o.daily_seq, o.order_type, o.created_at, o.kitchen_done_at,
           (SELECT name FROM tables_map t WHERE t.id = o.table_id) AS table_name,
           (SELECT COUNT(*) FROM order_items oi WHERE oi.order_id = o.id) AS item_count
    FROM orders o
    WHERE o.kitchen_done_at IS NOT NULL AND date(o.kitchen_done_at) = date('now','localtime')
    ORDER BY o.kitchen_done_at DESC`).all();
  res.json(rows.map(o => ({
    ...o,
    prep_mins: Math.max(0, Math.round((new Date(o.kitchen_done_at.replace(' ', 'T')) - new Date(o.created_at.replace(' ', 'T'))) / 60000)),
  })));
});

app.post('/api/orders/:id/kitchen-undo', (req, res) => {
  if (!hasAnyPerm(req.user, [['kitchen', 'edit'], ['pos', 'view']])) return res.status(403).json({ error: 'missing permission' });
  const id = Number(req.params.id);
  const o = db.prepare('SELECT id, receipt_no, kitchen_done_at, branch FROM orders WHERE id = ?').get(id);
  if (!o) return res.status(404).json({ error: 'not found' });
  if (orderBranchBlocked(req, o)) return res.status(403).json({ error: ORDER_BRANCH_ERR });
  if (!o.kitchen_done_at) return res.status(400).json({ error: 'not done' });
  db.prepare("UPDATE orders SET kitchen_status = 'pending', kitchen_done_at = NULL WHERE id = ?").run(id);
  db.prepare('UPDATE order_items SET kitchen_done = 0, kitchen_done_at = NULL WHERE order_id = ?').run(id);
  audit(req, 'kitchen.undo', o.receipt_no);
  res.json({ ok: true });
});

// ---------- returns ----------
app.post('/api/orders/:id/return', (req, res) => {
  const id = Number(req.params.id);
  const order = loadOrder(id);
  if (!order) return res.status(404).json({ error: 'not found' });
  if (floorBlocked(req, order.table_id)) return res.status(403).json({ error: FLOOR_ERR });
  if (orderBranchBlocked(req, order)) return res.status(403).json({ error: ORDER_BRANCH_ERR });
  if (order.status !== 'paid' && order.status !== 'partially_returned') {
    return res.status(409).json({ error: `cannot return an order with status ${order.status}` });
  }
  const gate = managerGate(req, res, ['voids_refunds'], true);
  if (!gate) return;
  // quick-cancel rule: stock comes back (no waste) when the kitchen never started
  // OR the order is younger than 2 minutes (cashier-side timer). Otherwise waste.
  const ageMin = (Date.now() - new Date(String(order.created_at).replace(' ', 'T'))) / 60000;
  const restock = order.kitchen_status == null ? ageMin < 2 : order.kitchen_status === 'pending';
  const { items = [], refund_method = 'cash', reason } = req.body || {};
  if (!Array.isArray(items) || items.length === 0) return res.status(400).json({ error: 'items required' });

  let refundTotal = 0;
  const retLines = [];
  for (const ri of items) {
    const line = order.items.find(l => l.id === Number(ri.order_item_id));
    if (!line) return res.status(400).json({ error: `order item ${ri.order_item_id} not found` });
    const qty = Number(ri.qty);
    const maxRet = line.qty - line.returned_qty;
    if (!(qty > 0) || qty > maxRet) return res.status(400).json({ error: `invalid return qty for ${line.name}, max ${maxRet}` });
    const lineRefund = round2((line.total / line.qty) * qty);
    refundTotal = round2(refundTotal + lineRefund);
    retLines.push({ line, qty, lineRefund });
  }

  // v2.47 (fraud scenario 2): a cash refund can't exceed the cash actually collected on that order (a card/InstaPay sale can't be refunded as cash)
  if (String(refund_method) === 'cash') {
    const cashIn = db.prepare("SELECT COALESCE(SUM(CASE WHEN method = 'cash' THEN amount WHEN method = 'refund_cash' THEN -amount ELSE 0 END), 0) AS t FROM payments WHERE order_id = ?").get(id).t;
    if (refundTotal > cashIn + 0.01) return res.status(409).json({ code: 'refund_exceeds_cash', error: 'المرتجع النقدي أكبر من الكاش اللي اتدفع على الفاتورة دي. المرتجع بيرجع بنفس طريقة الدفع الأصلية' });
  }
  const cleanReason = reason ? String(reason).trim().slice(0, 120) : null;
  const tx = db.transaction(() => {
    for (const { line, qty } of retLines) {
      db.prepare('UPDATE order_items SET returned_qty = returned_qty + ? WHERE id = ?').run(qty, line.id);
      if (line.product_id) {
        const p = db.prepare('SELECT track_stock FROM products WHERE id = ?').get(line.product_id);
        // restore the exact quantities consumed at sale time (snapshot), not the current recipe
        const consumed = db.prepare('SELECT id, ingredient_id, qty_per_unit, qty_total, qty_returned FROM order_item_consumptions WHERE order_item_id = ?').all(line.id);
        const recipeLines = consumed.length > 0 ? null : db.prepare('SELECT r.qty, r.ingredient_id FROM recipes r WHERE r.product_id = ? AND r.estimated = 0').all(line.product_id);
        if (consumed.length > 0) {
          for (const cr of consumed) {
            // never restore more than was actually deducted at sale time (rounding-safe)
            const back = Math.min(round2(cr.qty_per_unit * qty), round2(cr.qty_total - cr.qty_returned));
            if (back <= 0) continue;
            if (restock) {
              db.prepare('UPDATE products SET stock = ROUND(stock + ?, 2) WHERE id = ?').run(back, cr.ingredient_id);
              db.prepare('INSERT INTO stock_movements (product_id, change, reason, ref) VALUES (?,?,?,?)')
                .run(cr.ingredient_id, back, 'return', order.receipt_no);
            } else {
              db.prepare('INSERT INTO stock_movements (product_id, change, reason, ref) VALUES (?,?,?,?)')
                .run(cr.ingredient_id, -back, 'waste', order.receipt_no);
            }
            db.prepare('UPDATE order_item_consumptions SET qty_returned = ROUND(qty_returned + ?, 2) WHERE id = ?').run(back, cr.id);
          }
        } else if (recipeLines && recipeLines.length > 0) {
          for (const rl of recipeLines) {
            const back = round2(rl.qty * qty);
            if (restock) {
              db.prepare('UPDATE products SET stock = ROUND(stock + ?, 2) WHERE id = ?').run(back, rl.ingredient_id);
              db.prepare('INSERT INTO stock_movements (product_id, change, reason, ref) VALUES (?,?,?,?)')
                .run(rl.ingredient_id, back, 'return', order.receipt_no);
            } else {
              db.prepare('INSERT INTO stock_movements (product_id, change, reason, ref) VALUES (?,?,?,?)')
                .run(rl.ingredient_id, -back, 'waste', order.receipt_no);
            }
          }
        } else if (p && p.track_stock) {
          if (restock) {
            db.prepare('UPDATE products SET stock = ROUND(stock + ?, 2) WHERE id = ?').run(qty, line.product_id);
            db.prepare('INSERT INTO stock_movements (product_id, change, reason, ref) VALUES (?,?,?,?)')
              .run(line.product_id, qty, 'return', order.receipt_no);
          } else {
            db.prepare('INSERT INTO stock_movements (product_id, change, reason, ref) VALUES (?,?,?,?)')
              .run(line.product_id, -qty, 'waste', order.receipt_no);
          }
        }
      }
    }
    const methodMap = { cash: 'refund_cash', card: 'refund_card', vodafone_cash: 'refund_vodafone_cash', instapay: 'refund_instapay' };
    const pm = methodMap[refund_method] || 'refund_cash';
    db.prepare('INSERT INTO payments (order_id, method, amount) VALUES (?,?,?)').run(id, pm, refundTotal);
    db.prepare('INSERT INTO returns (order_id, refund_method, amount, reason) VALUES (?,?,?,?)').run(id, refund_method, refundTotal, cleanReason || null);
    const allReturned = order.items.every(l => l.returned_qty + (retLines.find(r => r.line.id === l.id)?.qty || 0) >= l.qty);
    db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(allReturned ? 'returned' : 'partially_returned', id);
    if (order.customer_id) {
      const points = Math.floor(refundTotal / 10);
      if (points > 0) db.prepare('UPDATE customers SET loyalty_points = MAX(0, loyalty_points - ?) WHERE id = ?').run(points, order.customer_id);
    }
  });
  tx();
  audit(req, 'order.return', `${order.receipt_no} · ${refund_method} · ${refundTotal} · ${approvalSuffix(gate)}${reason ? ' · السبب: ' + String(reason).slice(0, 80) : ''} · ${restock ? 'رجع المخزون' : 'اتسجل هالك'} · بنود: ${retLines.map(r => `${r.line.name}×${r.qty}`).join(', ').slice(0, 120)}`);
  try {
    const refundItems = retLines.map(({ line, qty, lineRefund }) => ({ sku: line.sku, name: line.name, qty, refund: lineRefund }));
    enqueuePrint('receipt', 'refund', order.receipt_no,
      refundTicket(loadOrder(id), { items: refundItems, total: refundTotal, method: refund_method, reason: cleanReason }, allSettings(), req.user.branch_name || req.user.branch, demoActiveNow()),
      order.branch);
  } catch (e) { console.error('refund print failed:', e.message); }
  try {
    // v2.28: لازم product_id يمشي مع المرتجع، لأن البيع بيتبعت بـproduct_id وكل ربط الأصناف في التكاليف عليه (من غيره المرتجع كان بيروح «غير مربوط» والمخزون والتكلفة ما بيتعدلوش)
    const returnedItems = retLines.map(({ line, qty }) => ({ product_id: line.product_id, sku: line.sku, name: line.name, qty, unit_price: line.unit_price }));
    enqueueSaleEvent(loadOrder(id), 'refunded', returnedItems, refundTotal, refund_method, restock ? { restock: true } : null);
    dispatchEvents().catch(() => {});
  } catch (e) { console.error('fh refund event enqueue failed:', e.message); }
  res.json({ order: loadOrder(id), refund: refundTotal });
});

// ---------- nightly backup (coordinator ops-checklist: each app backs itself up nightly) ----------
// Keeps the last 7 nightly copies under data/backups/; runs at boot and every 30 minutes.
function nightlyBackup() {
  try {
    const day = new Date().toLocaleDateString('sv-SE'); // YYYY-MM-DD local
    if (getSetting('nightly_backup_last') === day) return;
    const dir = path.join(path.dirname(DB_FILE), 'backups');
    fs.mkdirSync(dir, { recursive: true });
    db.pragma('wal_checkpoint(TRUNCATE)');
    snapshotDb(path.join(dir, `nightly-${day}.db`));
    setSetting('nightly_backup_last', day);
    const old = fs.readdirSync(dir).filter(f => f.startsWith('nightly-')).sort().reverse().slice(7);
    for (const f of old) { try { fs.unlinkSync(path.join(dir, f)); } catch (_) {} }
  } catch (e) { console.error('nightly backup failed:', e.message); }
}
nightlyBackup();
setInterval(nightlyBackup, 30 * 60 * 1000);

// ---------- go-live checklist (coordinator: disable demo key + demo logins, force password
// changes before any hosted or real use). Read-only status; the owner acts on each item.
function hashMatches(stored, candidate) {
  if (!stored) return false;
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  return crypto.scryptSync(String(candidate), salt, 32).toString('hex') === hash;
}
app.get('/api/go-live', (req, res) => {
  if (!isTop(req.user)) return res.status(403).json({ error: 'owner or general manager only' });
  const envKey = process.env.FH_SHARED_KEY || '';
  const orderingKey = db.prepare("SELECT key FROM api_keys WHERE app = 'ordering-read' AND active = 1").get();
  const users = db.prepare('SELECT name, username, pin_hash, password_hash, must_change_password, is_active FROM users WHERE is_active = 1').all();
  const demoUsers = demoData(db).accounts;
  const mustChange = users.filter(u => u.must_change_password).map(u => u.name);
  const lastNightly = getSetting('nightly_backup_last', null);
  const restoreTested = !!db.prepare("SELECT 1 FROM audit_log WHERE action = 'backup.restore' LIMIT 1").get();
  res.json({
    items: [
      { id: 'legacy_key', ok: envKey !== 'CHANGE_ME', detail: envKey ? (envKey === 'CHANGE_ME' ? 'لسه بالقيمة التجريبية' : 'مفتاح خاص بيك') : 'مفيش مفتاح مشترك (كل تطبيق بمفتاحه)' },
      { id: 'ordering_key', ok: !!orderingKey && orderingKey.key !== 'demo-ordering-read-key', detail: !orderingKey ? 'لسه مفيش مفتاح لقراءة الطلبات' : orderingKey.key === 'demo-ordering-read-key' ? 'مفتاح قراءة الطلبات لسه بالقيمة التجريبية (قاعدة قديمة)' : 'مفتاح عشوائي' },
      { id: 'demo_logins', ok: demoUsers.length === 0, detail: demoUsers.length ? demoUsers.join('، ') : 'مفيش أي حساب بكلمة سر أو رقم سري تجريبي' },
      { id: 'must_change', ok: mustChange.length === 0, detail: mustChange.length ? mustChange.join('، ') : 'مفيش حد مطلوب منه يغيّر كلمة السر' },
      { id: 'nightly_backup', ok: !!lastNightly, detail: lastNightly || 'لسه مفيش نسخة ليلية' },
      { id: 'restore_tested', ok: restoreTested, detail: restoreTested ? 'فيه استرجاع اتجرب' : 'لسه ما اتجربش' },
      { id: 'demo_labels', ok: true, detail: 'الفواتير والشريط عليهم علامة تجريبي' },
    ],
  });
});

// ---------- report-a-problem (coordinator ops-checklist). Local only: stored in the DB for
// the owner/manager to review — nothing is sent anywhere.
db.prepare(`CREATE TABLE IF NOT EXISTS feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT DEFAULT (datetime('now','localtime')),
  user_name TEXT, branch TEXT, screen TEXT, message TEXT, app_version TEXT,
  status TEXT DEFAULT 'new'
)`).run();
app.post('/api/feedback', (req, res) => {
  const msg = String(req.body?.message || '').trim();
  if (!msg) return res.status(400).json({ error: 'message required' });
  if (msg.length > 2000) return res.status(400).json({ error: 'too long' });
  const r = db.prepare('INSERT INTO feedback (user_name, branch, screen, message, app_version) VALUES (?,?,?,?,?)')
    .run(req.user.name, req.user.branch, String(req.body?.screen || '').slice(0, 60), msg, String(req.body?.app_version || '').slice(0, 20));
  audit(req, 'feedback.new', `#${r.lastInsertRowid} · ${String(req.body?.screen || '')}`);
  res.status(201).json({ ok: true, id: r.lastInsertRowid });
});
app.get('/api/feedback', (req, res) => {
  res.json(db.prepare('SELECT * FROM feedback ORDER BY id DESC LIMIT 100').all());
});
app.post('/api/feedback/:id/resolve', (req, res) => {
  const f = db.prepare('SELECT * FROM feedback WHERE id = ?').get(Number(req.params.id));
  if (!f) return res.status(404).json({ error: 'not found' });
  db.prepare("UPDATE feedback SET status = 'resolved' WHERE id = ?").run(f.id);
  audit(req, 'feedback.resolve', `#${f.id}`);
  res.json({ ok: true });
});

// ---------- clear demo data (owner only, typed phrase, backup first) ----------
// Clears orders, payments, shifts, customers, expenses, purchases, stock moves, outbox and checklists.
// Keeps products, categories, tables, floors, branches, zones, drivers, captains, users, permissions, keys, settings, offers, audit.
// Locked when FH_EVENTS_DEMO=false (the install is marked as real).
const DEMO_PHRASE = 'امسح البيانات التجريبية';
// consistent copy of the live database (WAL-safe, works the same on Windows). VACUUM INTO needs a file that does not exist yet.
function snapshotDb(dest) { try { fs.unlinkSync(dest); } catch (_) {} try { db.pragma('wal_checkpoint(TRUNCATE)'); } catch (_) {} db.exec("VACUUM INTO '" + String(dest).replace(/'/g, "''") + "'"); }
const DEMO_TABLES = ['order_item_consumptions', 'print_jobs', 'feedback', 'returns', 'payments', 'order_items', 'orders', 'driver_settlements', 'deferred_settlements', 'shift_push_rejects', 'branch_sync_outbox', 'fh_events', 'acc_sent', 'daily_counters', 'daily_checklist', 'attendance_punches', 'import_batches', 'purchase_items', 'purchases', 'stock_movements', 'expenses', 'customer_addresses', 'customers', 'shifts'];
const demoCount = (t) => { try { return db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n; } catch (_) { return null; } };
// v2.41: عدد صفوف بيانات العرض اللي لسه في القاعدة (اللافتة بتفضل طول ما فيه بيانات فعلية)
const demoLeft = () => DEMO_TABLES.reduce((sum, t) => sum + (demoCount(t) || 0), 0);
// v3.81: كروت بمصدرها وعلامة «مزروع» من صف الطلب نفسه (orders.seeded)
app.get('/api/cards', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'login required' });
  const since = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 19).replace('T', ' ');
  let rows = [];
  try { rows = db.prepare("select branch, count(*) n, coalesce(sum(seeded),0) s from orders where created_at >= ? group by branch").all(since); } catch (e) { rows = []; }
  const cards = rows.map((r) => ({ label: 'طلبات جديدة — ' + r.branch, value: r.n, source: 'orders', branch: r.branch, has_seeded: (r.s || 0) > 0, seeded_rows: r.s || 0 }));
  const tot = rows.reduce((a, r) => ({ n: a.n + r.n, s: a.s + (r.s || 0) }), { n: 0, s: 0 });
  cards.unshift({ label: 'طلبات جديدة (كل الفروع)', value: tot.n, source: 'orders', has_seeded: tot.s > 0, seeded_rows: tot.s });
  return res.json({ days: 30, cards, rule: 'seeded=1 على صف الطلب وقت الزرع؛ أي صف مش عليه علامة = حقيقي' });
});
// v3.81: /api/me و/whoami — شريط المستخدم في الواجهة المشتركة بيسأل عليهم في كل تطبيق،
// والكاشير مكانش فيهم فكان بيرجع 401 (الميدلوير بيقفل أي مسار API قبل ما يوصل للـ404).
app.get('/api/me', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'login required' });
  res.json({ id: req.user.id, username: req.user.username, name: req.user.name, role: req.user.role, branch: req.user.branch });
});
app.get('/api/whoami', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'login required' });
  res.json({ user: { username: req.user.username, name: req.user.name, role: req.user.role }, branch: req.user.branch });
});
app.get('/api/system/demo-status', (req, res) => {
  let demo = false;
  try { demo = !!db.prepare("SELECT 1 x FROM orders WHERE coalesce(demo,0)=1 LIMIT 1").get(); } catch (e) { demo = false; }
  res.json({ demo, has_demo: demo, source: 'cashier', at: new Date().toISOString() });
});
app.get('/api/demo', (req, res) => {
  let demo = false;
  try { demo = !!db.prepare("SELECT 1 x FROM orders WHERE coalesce(demo,0)=1 LIMIT 1").get(); } catch (e) { demo = false; }
  res.json({ demo, has_demo: demo, source: 'cashier' });
});
app.get('/api/demo/status', (req, res) => {
  /* v3.79: حالة البيانات التجريبية مش بيانات حساسة — أي مستخدم داخل يقراها، المجهول لأ */
  if (!req.user) return res.status(401).json({ error: 'login required' });
  // v3.61: القفل يتبع demo_mode مش متغير بيئة ثابت — اللانشر بيحط FH_EVENTS_DEMO=false على كل نسخة،
  // فكان الزرار مقفول للأبد وفيه 15 فاتورة عرض في القاعدة. لو القاعدة لسه عليها demo_mode=1 يبقى فيه عرض يتشال.
  const locked = process.env.FH_EVENTS_DEMO === 'false' && String(getSetting('demo_mode') || '') !== '1';
  const counts = {}; for (const t of DEMO_TABLES) { const n = demoCount(t); if (n !== null) counts[t] = n; }
  res.json({ phrase: DEMO_PHRASE, blocked: locked, blocked_reason: locked ? 'النسخة دي متعلّم عليها إنها حقيقية، فالمسح مقفول.' : null, counts, keeps: 'المنتجات، الأقسام، الطاولات، الفروع، المناطق، السائقين، المستخدمين، الصلاحيات، الإعدادات، العروض، سجل التدقيق' });
});
app.post('/api/demo/clear', (req, res) => {
  if (!req.user || req.user.role !== 'owner') return res.status(403).json({ error: 'owner only' });
  if (String((req.body || {}).confirm || '').trim() !== DEMO_PHRASE) return res.status(400).json({ error: 'confirm_required', confirm_with: DEMO_PHRASE });
  if (process.env.FH_EVENTS_DEMO === 'false' && String(getSetting('demo_mode') || '') !== '1') return res.status(409).json({ error: 'real_install', message: 'النسخة دي متعلّم عليها إنها حقيقية. مش هنمسح.' });
  try {
    db.pragma('wal_checkpoint(TRUNCATE)');
    const dir = path.join(path.dirname(DB_FILE), 'backups'); fs.mkdirSync(dir, { recursive: true });
    const bk = `predemo-${new Date().toISOString().replace(/[:.]/g, '-')}.db`;
    snapshotDb(path.join(dir, bk));
    const removed = {};
    // v3.61: لو فيه شغل حقيقي في القاعدة، ممنوع نمسح الجداول كلها (ده كان بيمسح مبيعات حقيقية مع العرض).
    // بنشيل صفوف العرض المرتبطة بالطلبات التجريبية بس، وباقي الجداول بنسيبها زي ما هي.
    const realOrders = db.prepare('SELECT COUNT(*) c FROM orders WHERE coalesce(demo,0)=0').get().c;
    const demoIds = db.prepare('SELECT id FROM orders WHERE coalesce(demo,0)=1').all().map(r => r.id);
    if (realOrders > 0) {
      db.exec('BEGIN');
      try {
        const idList = demoIds.length ? demoIds.join(',') : 'NULL';
        const del = (t, sql) => { try { const n = db.prepare(sql).run().changes; if (n) removed[t] = n; } catch (_) {} };
        del('order_item_consumptions', `DELETE FROM order_item_consumptions WHERE order_item_id IN (SELECT id FROM order_items WHERE order_id IN (${idList}))`);
        del('print_jobs', `DELETE FROM print_jobs WHERE receipt_no IN (SELECT receipt_no FROM orders WHERE id IN (${idList}))`);
        for (const t of ['feedback', 'returns', 'payments', 'order_items']) del(t, `DELETE FROM ${t} WHERE order_id IN (${idList})`);
        del('orders', `DELETE FROM orders WHERE coalesce(demo,0)=1`);
        del('attendance_punches', `DELETE FROM attendance_punches WHERE coalesce(demo,0)=1`);
        db.exec('COMMIT');
      } catch (e) { try { db.exec('ROLLBACK'); } catch (_) {} throw e; }
      clearDemoLabels();
      // مفيش طلبات عرض باقية؟ يبقى النظام مش عرض خلاص — اللافتة تختفي
      try { if (!db.prepare('SELECT 1 x FROM orders WHERE coalesce(demo,0)=1 LIMIT 1').get()) setSetting('demo_mode', '0'); } catch (_) {}
      audit(req, 'demo.clear.partial', JSON.stringify(removed).slice(0, 300));
      return res.json({ ok: true, partial: true, backup: bk, removed,
        kept_real_orders: realOrders,
        note: 'فيه طلبات حقيقية في القاعدة، فالمسح شال صفوف العرض بس. الجداول المشتركة (عملاء/ورديات/مصروفات) اتسابت زي ما هي.' });
    }
    db.exec('BEGIN');
    try {
      for (const t of DEMO_TABLES) { const n = demoCount(t); if (n) { db.exec(`DELETE FROM ${t}`); removed[t] = n; } }
      try { db.exec("DELETE FROM sqlite_sequence WHERE name IN ('orders','order_items','payments','returns','customers','shifts')"); } catch (_) {}
      db.exec('COMMIT');
    } catch (e) { try { db.exec('ROLLBACK'); } catch (_) {} throw e; }
    setSetting('demo_mode', '0');
    clearDemoLabels();
    audit(req, 'demo.clear', JSON.stringify(removed).slice(0, 300));
    res.json({ ok: true, backup: bk, removed });
  } catch (e) { res.status(500).json({ error: 'clear_failed' }); }
});

// ---------- reports ----------
app.get('/api/backup', (req, res) => {
  audit(req, 'backup.download', null);
  try {
    db.pragma('wal_checkpoint(TRUNCATE)');
    const day = db.prepare("SELECT date('now','localtime') AS d").get().d;
    res.setHeader('Content-Disposition', `attachment; filename="demo-backup-${day}.db"`);
    res.setHeader('Content-Type', 'application/octet-stream');
    res.sendFile(DB_FILE);
  } catch (e) {
    res.status(500).json({ error: String(e.message) });
  }
});

// restore, owner-only (coordinator ops-checklist). Validates the uploaded file, takes a
// safety copy of the current DB first, then replaces every shared table inside ONE
// transaction — a schema mismatch or a corrupt file rolls back and nothing changes.
// v2.59 (طلب المستخدم 2026-12-04): قبل أي استرجاع لازم نعرف الحقيقة بالأرقام —
// النسخة اللي بترجعها فيها كام طلب وآخر تاريخ، والقاعدة الحالية فيها كام وآخر تاريخ.
// نسخة أقدم من الحالية = مرفوضة افتراضيًا (409) إلا بموافقة صريحة allow_older=yes.
function dbFacts(file) {
  try {
    const s = new Database(file, { readonly: true });
    let orders = null, latest = null;
    try { orders = (s.prepare('SELECT count(*) c FROM orders').get() || {}).c; } catch (_) {}
    try { latest = (s.prepare('SELECT max(paid_at) m FROM orders').get() || {}).m; } catch (_) {}
    s.close();
    return { orders, latest };
  } catch (e) { return { orders: null, latest: null, unreadable: String(e.message) }; }
}
function restoreCompare(tmp) {
  const cur = dbFacts(DB_FILE), bak = dbFacts(tmp);
  const older = !!((bak.latest && cur.latest && String(bak.latest) < String(cur.latest)) || (bak.orders != null && cur.orders != null && bak.orders < cur.orders));
  return { current: cur, backup: bak, older };
}
app.post('/api/backup/restore', express.raw({ type: () => true, limit: '200mb' }), (req, res) => {
  if (req.user.role !== 'owner') return res.status(403).json({ error: 'owner only' });
  const buf = req.body;
  if (!Buffer.isBuffer(buf) || buf.length < 100) return res.status(400).json({ error: 'empty file' });
  if (buf.subarray(0, 16).toString('utf8') !== 'SQLite format 3\0') return res.status(400).json({ error: 'not a SQLite backup' });
  const tmp = path.join(os.tmpdir(), `fh-restore-${Date.now()}.db`);
  fs.writeFileSync(tmp, buf);
  let srcTables;
  try {
    const src = new Database(tmp, { readonly: true });
    const ic = src.pragma('integrity_check', { simple: true });
    if (ic !== 'ok') { src.close(); return res.status(400).json({ error: 'backup file corrupt: ' + ic }); }
    srcTables = src.prepare("SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all().filter(t => /^[A-Za-z0-9_]{1,64}$/.test(t.name) && /^CREATE TABLE\s/i.test(String(t.sql || '')));
    src.close();
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch (_) {}
    return res.status(400).json({ error: 'unreadable backup: ' + e.message });
  }
  // مقارنة النسخة بالقاعدة الحالية: أقدم = 409 إلا بموافقة صريحة، وdry_run بيرجّع الأرقام بس
  const cmp = restoreCompare(tmp);
  if (String(req.query.dry_run || '') === '1') {
    try { fs.unlinkSync(tmp); } catch (_) {}
    return res.json({ ok: true, dry_run: true, ...cmp, message: cmp.older
      ? `النسخة أقدم من القاعدة الحالية: النسخة فيها ${cmp.backup.orders} طلب لآخر تاريخ ${cmp.backup.latest}، والحالية فيها ${cmp.current.orders} طلب لآخر تاريخ ${cmp.current.latest}. الاسترجاع هيمسح اللي بعد تاريخ النسخة.`
      : `هيتم استبدال القاعدة الحالية (${cmp.current.orders} طلب) بالنسخة (${cmp.backup.orders} طلب).` });
  }
  if (cmp.older && String(req.query.allow_older || req.headers['x-allow-older'] || '') !== 'yes') {
    try { fs.unlinkSync(tmp); } catch (_) {}
    return res.status(409).json({ error: 'backup_older_than_current', ...cmp,
      message: `النسخة أقدم من القاعدة الحالية: النسخة فيها ${cmp.backup.orders} طلب لآخر تاريخ ${cmp.backup.latest}، والحالية فيها ${cmp.current.orders} طلب لآخر تاريخ ${cmp.current.latest}. لو مصرّ على الاسترجاع أعد الطلب بـ allow_older=yes.` });
  }
  // safety copy of the current state before anything changes
  const backupsDir = path.join(path.dirname(DB_FILE), 'backups');
  try { fs.mkdirSync(backupsDir, { recursive: true }); } catch (_) {}
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const safety = path.join(backupsDir, `pre-restore-${stamp}.db`);
  try {
    db.pragma('wal_checkpoint(TRUNCATE)');
    snapshotDb(safety);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch (_) {}
    return res.status(500).json({ error: 'could not take safety copy: ' + e.message });
  }
  try {
    db.pragma('foreign_keys = OFF');
    db.prepare('ATTACH DATABASE ? AS src').run(tmp);
    const mainTables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(t => t.name));
    let restored = 0;
    db.transaction(() => {
      for (const t of srcTables) {
        if (!mainTables.has(t.name)) db.prepare(t.sql.replace(/CREATE TABLE /i, 'CREATE TABLE main.')).run();
        db.prepare(`DELETE FROM main."${t.name}"`).run();
        db.prepare(`INSERT INTO main."${t.name}" SELECT * FROM src."${t.name}"`).run();
        restored++;
      }
    })();
    db.prepare('DETACH DATABASE src').run();
    db.pragma('foreign_keys = ON');
    db.pragma('wal_checkpoint(TRUNCATE)');
    const after = dbFacts(DB_FILE);
    audit(req, 'backup.restore', `${restored} tables from upload; orders ${cmp.current.orders}->${after.orders} (latest ${cmp.current.latest}->${after.latest}); older_approved=${cmp.older}; safety copy ${path.basename(safety)}`);
    try { fs.unlinkSync(tmp); } catch (_) {}
    res.json({ ok: true, restored_tables: restored, safety_backup: path.basename(safety),
      before: cmp.current, after, older_approved: cmp.older });
  } catch (e) {
    try { db.prepare('DETACH DATABASE src').run(); } catch (_) {}
    db.pragma('foreign_keys = ON');
    try { fs.unlinkSync(tmp); } catch (_) {}
    res.status(400).json({ error: 'restore failed, nothing changed: ' + e.message, safety_backup: path.basename(safety) });
  }
});

// v2.43: تقرير فروق الدفعات — أي دفعة متعدلة أو ناقصة أو زيادة، وأي دفعة من غير طلب
app.get('/api/reports/reconciliation', (req, res) => {
  if (!['owner', 'manager', 'general_manager'].includes(req.user.role)) return res.status(403).json({ error: 'مش من صلاحيتك' });
  const from = String(req.query.from || '').slice(0, 10), to = String(req.query.to || '').slice(0, 10);
  const fromTs = from ? from + ' 00:00:00' : '0000-01-01 00:00:00';
  const toTs = to ? to + ' 23:59:59' : '9999-12-31 23:59:59';
  const branch = req.user.role === 'owner' || req.user.role === 'general_manager' ? (req.query.branch || null) : req.user.branch;
  const bw = branch ? ' AND o.branch = ?' : '';
  const args = branch ? [fromTs, toTs, branch] : [fromTs, toTs];
  const rows = db.prepare(`SELECT o.id, o.receipt_no, o.branch, substr(o.paid_at,1,10) day, o.total,
      COALESCE(pp.paid,0) paid, ROUND(o.total - COALESCE(pp.paid,0),2) diff, COALESCE(pp.n,0) payments_n
    FROM orders o LEFT JOIN (SELECT order_id, SUM(CASE WHEN substr(method,1,7)='refund_' THEN 0 ELSE amount END) paid, COUNT(*) n FROM payments GROUP BY order_id) pp ON pp.order_id=o.id
    WHERE o.paid_at BETWEEN ? AND ?${bw} AND o.status IN ('paid','partially_returned','returned')
      AND ABS(o.total - COALESCE(pp.paid,0)) > 0.01
    ORDER BY ABS(o.total - COALESCE(pp.paid,0)) DESC LIMIT 500`).all(...args);
  const orphan = db.prepare(`SELECT p.id, p.order_id, p.method, p.amount, p.created_at FROM payments p
    LEFT JOIN orders o ON o.id=p.order_id WHERE o.id IS NULL AND p.created_at BETWEEN ? AND ? LIMIT 500`).all(fromTs, toTs);
  const byDay = {};
  for (const r of rows) { const k = r.day + '|' + r.branch; byDay[k] = byDay[k] || { day: r.day, branch: r.branch, orders: 0, amount: 0 }; byDay[k].orders++; byDay[k].amount = round2(byDay[k].amount + Math.abs(r.diff)); }
  const total = round2(rows.reduce((s, r) => s + Math.abs(r.diff), 0) + orphan.reduce((s, p) => s + p.amount, 0));
  audit(req, 'reconciliation.view', `${from || 'all'}..${to || 'all'} rows ${rows.length} orphan ${orphan.length} total ${total}`);
  res.json({ from: from || null, to: to || null, branch: branch || 'all', ok: rows.length === 0 && orphan.length === 0,
    orders_checked: db.prepare(`SELECT COUNT(*) c FROM orders o WHERE o.paid_at BETWEEN ? AND ?${bw}`).get(...args).c,
    mismatches: rows.length, mismatch_amount: round2(rows.reduce((s, r) => s + Math.abs(r.diff), 0)),
    orphan_payments: orphan.length, orphan_amount: round2(orphan.reduce((s, p) => s + p.amount, 0)),
    total_variance: total, by_day: Object.values(byDay).sort((a, b) => (a.day < b.day ? 1 : -1)), rows: rows.slice(0, 100), orphans: orphan.slice(0, 100) });
});

app.get('/api/reports/summary', (req, res) => {
  const rBr = reportBranch(req);
  // default period = the OPEN business day (last close -> now), not the calendar date. All-branches default uses the oldest open-day start across branches (pick a branch for the exact figure).
  const openFrom = rBr ? windowStart(db, rBr) : db.prepare('SELECT code FROM branches').all().map((x) => windowStart(db, x.code)).sort()[0] || '';
  // v2.60: ممنوع «كل الزمن» كافتراضي — لو مفيش تقفيل، الفترة بتبدأ من أول النهاردة (توقيت الفرع)
  const todayStart = db.prepare("SELECT date('now','localtime') || ' 00:00:00' AS d").get().d;
  const from = req.query.from || openFrom || todayStart;
  const to = req.query.to || '9999-12-31 23:59:59';
  const period_basis = req.query.from ? 'requested' : (openFrom ? 'open_business_day' : 'today_no_close');
  const roA = demoRO(req, 'o.'), roN = demoRO(req), roRo = demoRO(req, 'ro.');

  const totals = db.prepare(`
    SELECT COUNT(*) AS orders, COALESCE(SUM(total), 0) AS sales, COALESCE(SUM(subtotal), 0) AS items_sales, COALESCE(SUM(delivery_fee), 0) AS delivery_fees, COALESCE(AVG(total), 0) AS avg_basket,
           COALESCE(SUM(discount_amount), 0) AS discounts, COALESCE(SUM(vat_amount), 0) AS vat, COALESCE(SUM(service_amount), 0) AS service
    FROM orders WHERE status IN ('paid','partially_returned','returned') AND paid_at BETWEEN ? AND ?${bw(rBr, 'branch')}${roN}`).get(from, to, ...ba(rBr));

  const byMethod = db.prepare(`
    SELECT REPLACE(p.method, 'refund_', '') AS method,
           ROUND(SUM(CASE WHEN p.method LIKE 'refund_%' THEN -p.amount ELSE p.amount END), 2) AS amount,
           SUM(CASE WHEN p.method LIKE 'refund_%' THEN 0 ELSE 1 END) AS count
    FROM payments p JOIN orders o ON o.id = p.order_id
    WHERE o.status IN ('paid','partially_returned','returned') AND o.paid_at BETWEEN ? AND ?${bw(rBr, 'o.branch')}${roA}
    GROUP BY REPLACE(p.method, 'refund_', '') ORDER BY amount DESC`).all(from, to, ...ba(rBr));

  const returnsByReason = db.prepare(`
    SELECT COALESCE(NULLIF(TRIM(r.reason), ''), '—') AS reason, COUNT(*) AS count, ROUND(SUM(r.amount), 2) AS amount
    FROM returns r JOIN orders ro ON ro.id = r.order_id WHERE r.created_at BETWEEN ? AND ?${bw(rBr, 'ro.branch')}${roRo}
    GROUP BY COALESCE(NULLIF(TRIM(r.reason), ''), '—') ORDER BY amount DESC`).all(from, to, ...ba(rBr));

  const refunds = db.prepare(`
    SELECT COALESCE(SUM(amount), 0) AS refunds, COUNT(*) AS count
    FROM returns r JOIN orders ro ON ro.id = r.order_id WHERE r.created_at BETWEEN ? AND ?${bw(rBr, 'ro.branch')}${roRo}`).get(from, to, ...ba(rBr));

  // عدد سطور «الأكثر مبيعًا» اللي بيرجعها التقرير — افتراضي 8 زي الأول، والهب بيطلب أكتر عشان يجمع بالاسم
  const topLimit = Math.min(Math.max(Number(req.query.top_limit) || 8, 1), 200);
  const topProducts = db.prepare(`
    SELECT COALESCE(d.name_ar, oi.name) AS name, SUM(oi.qty - oi.returned_qty) AS qty, SUM(oi.total) AS revenue,
           SUM((oi.qty - oi.returned_qty) * COALESCE(oi.cogs_unit,
             (SELECT SUM(r.qty * ing.cost) FROM recipes r JOIN products ing ON ing.id = r.ingredient_id WHERE r.product_id = p.id AND r.estimated = 0),
             p.cost, 0)) AS cogs
    FROM order_items oi JOIN orders o ON o.id = oi.order_id
    LEFT JOIN products p ON p.id = oi.product_id
    LEFT JOIN dishes d ON d.id = p.dish_id
    WHERE o.status IN ('paid','partially_returned','returned') AND o.paid_at BETWEEN ? AND ? AND COALESCE(p.is_supply,0)=0${bw(rBr, 'o.branch')}${roA}
    GROUP BY COALESCE(d.id, -oi.product_id) ORDER BY revenue DESC LIMIT ${topLimit}`).all(from, to, ...ba(rBr));
  // إيراد المستلزمات والتغليف منفصل — بيتشال من أساس «الأكثر مبيعًا» وبيتقال في سطره
  const suppliesRow = db.prepare(`
    SELECT COALESCE(SUM(oi.total), 0) AS revenue
    FROM order_items oi JOIN orders o ON o.id = oi.order_id
    LEFT JOIN products p ON p.id = oi.product_id
    WHERE o.status IN ('paid','partially_returned','returned') AND o.paid_at BETWEEN ? AND ? AND COALESCE(p.is_supply,0)=1${bw(rBr, 'o.branch')}${roA}`).get(from, to, ...ba(rBr));

  // عدد الأصناف اللي اتباعت فعلًا — عشان الشاشة تقول «أعلى 6 من 105 صنف» بدل ما توري طول القائمة المقصوصة
  const topProductsCount = db.prepare(`
    SELECT COUNT(DISTINCT COALESCE(d.id, -oi.product_id)) AS n, COUNT(DISTINCT COALESCE(d.id, -oi.product_id)) AS names
    FROM order_items oi JOIN orders o ON o.id = oi.order_id
    LEFT JOIN products p ON p.id = oi.product_id
    LEFT JOIN dishes d ON d.id = p.dish_id
    WHERE o.status IN ('paid','partially_returned','returned') AND o.paid_at BETWEEN ? AND ? AND COALESCE(p.is_supply,0)=0${bw(rBr, 'o.branch')}${roA}`).get(from, to, ...ba(rBr));

  const profitRow = db.prepare(`
    SELECT COALESCE(SUM(oi.total), 0) AS revenue, COALESCE(SUM((oi.qty - oi.returned_qty) * COALESCE(oi.cogs_unit,
      (SELECT SUM(r.qty * ing.cost) FROM recipes r JOIN products ing ON ing.id = r.ingredient_id WHERE r.product_id = p.id AND r.estimated = 0),
      p.cost, 0)), 0) AS cogs
    FROM order_items oi JOIN orders o ON o.id = oi.order_id
    LEFT JOIN products p ON p.id = oi.product_id
    WHERE o.status IN ('paid','partially_returned','returned') AND o.paid_at BETWEEN ? AND ?${bw(rBr, 'o.branch')}${roA}`).get(from, to, ...ba(rBr));
  const grossProfit = round2(profitRow.revenue - profitRow.cogs);

  const byCategory = db.prepare(`
    SELECT c.name_ar, c.name_en, SUM(oi.qty - oi.returned_qty) AS qty, SUM(oi.total) AS revenue
    FROM order_items oi
    JOIN orders o ON o.id = oi.order_id
    LEFT JOIN products p ON p.id = oi.product_id
    LEFT JOIN categories c ON c.id = p.category_id
    WHERE o.status IN ('paid','partially_returned','returned') AND o.paid_at BETWEEN ? AND ?${bw(rBr, 'o.branch')}${roA}
    GROUP BY p.category_id ORDER BY revenue DESC`).all(from, to, ...ba(rBr));

  const byType = db.prepare(`
    SELECT order_type, COUNT(*) AS count, COALESCE(SUM(total),0) AS total
    FROM orders WHERE status IN ('paid','partially_returned','returned') AND paid_at BETWEEN ? AND ?${bw(rBr, 'branch')}${roN}
    GROUP BY order_type`).all(from, to, ...ba(rBr));

  const byHour = db.prepare(`
    SELECT CAST(strftime('%H', paid_at) AS INTEGER) AS hour, ROUND(SUM(total), 2) AS sales, ROUND(SUM(total - COALESCE(vat_amount,0)), 2) AS net, COUNT(*) AS orders
    FROM orders WHERE status IN ('paid','partially_returned','returned') AND paid_at BETWEEN ? AND ?${bw(rBr, 'branch')}${roN}
    GROUP BY hour ORDER BY hour`).all(from, to, ...ba(rBr));

  const byCashier = db.prepare(`
    SELECT s.cashier_name, COUNT(*) AS orders, ROUND(SUM(o.total), 2) AS sales,
           ROUND(SUM(o.subtotal - (o.total - o.delivery_fee)), 2) AS discounts
    FROM orders o JOIN shifts s ON s.id = o.shift_id
    WHERE o.status IN ('paid','partially_returned','returned') AND o.paid_at BETWEEN ? AND ?${bw(rBr, 'o.branch')}${roA}
    GROUP BY s.cashier_name ORDER BY sales DESC`).all(from, to, ...ba(rBr));

  const topCustomers = db.prepare(`
    SELECT c.name, COUNT(*) AS orders, COALESCE(SUM(o.total), 0) AS revenue
    FROM orders o JOIN customers c ON c.id = o.customer_id
    WHERE o.status IN ('paid','partially_returned','returned') AND o.paid_at BETWEEN ? AND ? AND o.customer_id != 1${bw(rBr, 'o.branch')}${roA}
    GROUP BY o.customer_id ORDER BY revenue DESC LIMIT 5`).all(from, to, ...ba(rBr));

  const exp = db.prepare(`SELECT COALESCE(SUM(e.amount), 0) AS total, COUNT(*) AS count FROM expenses e JOIN shifts es ON es.id = e.shift_id WHERE e.created_at BETWEEN ? AND ?${bw(rBr, 'es.branch')}`).get(from, to, ...ba(rBr));
  const expByCat = db.prepare(`SELECT COALESCE(NULLIF(TRIM(e.category), ''), '—') AS category, ROUND(SUM(e.amount), 2) AS total, COUNT(*) AS count
    FROM expenses e JOIN shifts es ON es.id = e.shift_id WHERE e.created_at BETWEEN ? AND ?${bw(rBr, 'es.branch')} GROUP BY e.category ORDER BY total DESC`).all(from, to, ...ba(rBr));

  const legacyRows = db.prepare(`SELECT COUNT(*) AS c FROM order_items oi JOIN orders o ON o.id = oi.order_id
    WHERE o.status IN ('paid','partially_returned','returned') AND o.paid_at BETWEEN ? AND ? AND oi.cogs_unit IS NULL${bw(rBr, 'o.branch')}${roA}`).get(from, to, ...ba(rBr)).c;
  // تعريف واحد للتغطية: العلامة اللي بتتكتب على السطر وقت الحفظ
  const noCostRows = db.prepare(`SELECT COUNT(*) AS c FROM order_items oi JOIN orders o ON o.id = oi.order_id
    WHERE o.status IN ('paid','partially_returned','returned') AND o.paid_at BETWEEN ? AND ?${bw(rBr, 'o.branch')}${roA}
      AND COALESCE(oi.cost_missing, CASE WHEN COALESCE(oi.cogs_unit,
        (SELECT SUM(r.qty * ing.cost) FROM recipes r JOIN products ing ON ing.id = r.ingredient_id WHERE r.product_id = oi.product_id AND r.estimated = 0),
        (SELECT cost FROM products p WHERE p.id = oi.product_id), 0) = 0 THEN 1 ELSE 0 END) = 1`).get(from, to, ...ba(rBr)).c;
  let prev = null;
  const fromMs = new Date(String(from).replace(' ', 'T')).getTime();
  const toMs = new Date(String(to).replace(' ', 'T')).getTime();
  if (isFinite(fromMs) && isFinite(toMs) && toMs > fromMs) {
    const fmtD = (ms) => { const d = new Date(ms); const p2 = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`; };
    // v3.57: الفترة السابقة بتتحسب بالطول نفسه؛ لو الناتج تاريخ مستحيل (زي -5947) بنرجّع null
    const spanMs = toMs - fromMs;
    const pFromMs = fromMs - spanMs;
    const pFrom = fmtD(pFromMs);
    const pTo = fmtD(fromMs - 1000);
    const pt = db.prepare(`
      SELECT COUNT(*) AS orders, COALESCE(SUM(total), 0) AS sales, COALESCE(AVG(total), 0) AS avg_basket
      FROM orders WHERE status IN ('paid','partially_returned','returned') AND paid_at BETWEEN ? AND ?${bw(rBr, 'branch')}${roN}`).get(pFrom, pTo, ...ba(rBr));
    const pp = db.prepare(`
      SELECT COALESCE(SUM(oi.total), 0) AS revenue, COALESCE(SUM((oi.qty - oi.returned_qty) * COALESCE(oi.cogs_unit,
        (SELECT SUM(r.qty * ing.cost) FROM recipes r JOIN products ing ON ing.id = r.ingredient_id WHERE r.product_id = p.id AND r.estimated = 0),
        p.cost, 0)), 0) AS cogs
      FROM order_items oi JOIN orders o ON o.id = oi.order_id
      LEFT JOIN products p ON p.id = oi.product_id
      WHERE o.status IN ('paid','partially_returned','returned') AND o.paid_at BETWEEN ? AND ?${bw(rBr, 'o.branch')}${roA}`).get(pFrom, pTo, ...ba(rBr));
    const sane = spanMs > 0 && spanMs <= 400 * 86400000 && pFromMs > Date.UTC(2000, 0, 1);
    if (sane) prev = { from: pFrom, to: pTo, sales: round2(pt.sales), orders: pt.orders, avg_basket: round2(pt.avg_basket), gross_profit: round2(pp.revenue - pp.cogs) };
  }

  const waste = db.prepare(`
    SELECT m.reason, COUNT(*) AS moves, ROUND(SUM(ABS(m.change)), 2) AS qty, ROUND(SUM(ABS(m.change) * COALESCE(p.cost, 0)), 2) AS cost_value
    FROM stock_movements m JOIN products p ON p.id = m.product_id
    WHERE m.reason IN ('waste','expired','lost') AND m.created_at BETWEEN ? AND ?${bw(rBr, 'p.branch')}
    GROUP BY m.reason`).all(from, to, ...ba(rBr));

  res.json({ from, to, period_basis, ...totals, top_products_count: topProductsCount ? topProductsCount.n : null, top_products_names: topProductsCount ? topProductsCount.names : null, supplies_sales: round2(suppliesRow ? suppliesRow.revenue : 0), prev, gross_profit: grossProfit, waste, refunds: refunds.refunds, refund_count: refunds.count, by_method: byMethod, returns_by_reason: returnsByReason, top_products: topProducts, by_type: byType, by_hour: byHour, by_category: byCategory, top_customers: topCustomers, by_cashier: byCashier, expenses: exp.total, expense_count: exp.count, expenses_by_category: expByCat, legacy_cost_rows: legacyRows, no_cost_rows: noCostRows,
    // v3.96 (بند ١٠): علامة ثقة — الهامش فوق ده مش رقم كاذب لو التكلفة ناقصة، والتصدير بيستخدمها.
    cogs_known: Number(noCostRows) === 0 && Number(legacyRows) === 0 });
});

app.get('/api/reports/daily', (req, res) => {
  const days = Math.min(Math.max(Number(req.query.days) || 7, 1), 31);
  const rBr = reportBranch(req);
  const roN = demoRO(req);
  const rows = db.prepare(`
    SELECT substr(paid_at, 1, 10) AS day, COUNT(*) AS orders, COALESCE(SUM(total), 0) AS sales
    FROM orders WHERE status IN ('paid','partially_returned','returned')
      AND paid_at >= date('now', 'localtime', ?)${bw(rBr, 'branch')}${roN}
    GROUP BY day ORDER BY day`).all(`-${days - 1} days`, ...ba(rBr));
  const byDay = Object.fromEntries(rows.map(r => [r.day, r]));
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = db.prepare("SELECT date('now', 'localtime', ?) AS d").get(`-${i} days`).d;
    out.push({ day: d, orders: byDay[d]?.orders || 0, sales: round2(byDay[d]?.sales || 0) });
  }
  res.json(out);
});

// Weekday x 4-hour block grid of paid orders (aggregates only), for the heatmap and weekday columns.
app.get('/api/reports/heatmap', (req, res) => {
  const days = Math.min(Math.max(Number(req.query.days) || 30, 7), 90);
  const rBr = reportBranch(req);
  const roN = demoRO(req);
  const grid = Array.from({ length: 7 }, () => Array(6).fill(0)), sales = Array(7).fill(0);
  for (const r of db.prepare(`SELECT CAST(strftime('%w', paid_at) AS INTEGER) w, CAST(strftime('%H', paid_at) AS INTEGER) h, COUNT(*) n, COALESCE(SUM(total),0) s
    FROM orders WHERE status IN ('paid','partially_returned','returned') AND paid_at >= date('now','localtime',?)${bw(rBr, 'branch')}${roN} GROUP BY w, h`).all(`-${days - 1} days`, ...ba(rBr))) {
    grid[r.w][Math.min(5, Math.floor(r.h / 4))] += r.n; sales[r.w] += r.s;
  }
  res.json({ days, grid, sales: sales.map(round2) });
});

app.get('/api/reports/z/:shiftId', (req, res) => {
  const shift = db.prepare('SELECT * FROM shifts WHERE id = ?').get(Number(req.params.shiftId));
  if (!shift) return res.status(404).json({ error: 'shift not found' });
  // a branch-bound user never reads another branch's shift report, even by direct id
  if (!UNRESTRICTED_ROLES.includes(req.user.role) && shift.branch !== req.user.branch) return res.status(404).json({ error: 'shift not found' });
  // X (open shift) is allowed for the branch's own cashier; Z (closed) is manager-only
  if (!canPerm(req.user, ['reports_view']) && !(shift.status === 'open' && shift.branch === req.user.branch)) {
    return res.status(403).json({ error: 'manager only' });
  }
  const byMethod = db.prepare(`
    SELECT p.method, COALESCE(SUM(p.amount),0) AS amount, COUNT(*) AS count
    FROM payments p JOIN orders o ON o.id = p.order_id WHERE o.shift_id = ? GROUP BY p.method`).all(shift.id);
  const totals = db.prepare(`
    SELECT COUNT(*) AS orders, COALESCE(SUM(total),0) AS sales, COALESCE(SUM(discount_amount),0) AS discounts, COALESCE(SUM(vat_amount),0) AS vat
    FROM orders WHERE shift_id = ? AND status IN ('paid','partially_returned','returned')`).get(shift.id);
  // per-captain dine-in sales (مبيعات كل كابتن) for the shift report
  const captainSales = db.prepare(`
    SELECT COALESCE(captain_name, '-') AS captain, COUNT(*) AS orders, COALESCE(SUM(total),0) AS sales
    FROM orders WHERE shift_id = ? AND status IN ('paid','partially_returned','returned') AND captain_name IS NOT NULL
    GROUP BY captain_name ORDER BY sales DESC`).all(shift.id);
  const expenses = db.prepare('SELECT * FROM expenses WHERE shift_id = ? ORDER BY id').all(shift.id);
  const expensesTotal = round2(expenses.reduce((sum, e) => sum + e.amount, 0));
  const settlements = db.prepare(`
    SELECT s.*, c.name AS customer_name FROM deferred_settlements s
    JOIN customers c ON c.id = s.customer_id WHERE s.shift_id = ? ORDER BY s.id`).all(shift.id);
  const settlementsTotal = round2(settlements.reduce((sum, x) => sum + x.amount, 0));
  const netCash = db.prepare(`
    SELECT COALESCE(SUM(CASE WHEN method = 'cash' THEN amount
                             WHEN method = 'refund_cash' THEN -amount ELSE 0 END), 0) AS net
    FROM payments p JOIN orders o ON o.id = p.order_id WHERE o.shift_id = ?`).get(shift.id).net;
  const settledCashNow = db.prepare("SELECT COALESCE(SUM(amount), 0) AS t FROM deferred_settlements WHERE shift_id = ? AND method = 'cash'").get(shift.id).t;
  const expectedSoFar = round2(shift.opening_cash + netCash + settledCashNow - expensesTotal);
  // blind count: the cashier never sees the expected figure — not before close (X) and not
  // on closed Z reports (those are manager-only above). null = hidden on purpose, the UI says so.
  const seesExpected = canPerm(req.user, ['reports_view']);
  res.json({ shift, ...totals, by_method: byMethod, expenses, expenses_total: expensesTotal, settlements, settlements_total: settlementsTotal, captain_sales: captainSales, expected_so_far: seesExpected ? expectedSoFar : null });
});

// ---------- consistency checks (read-only; coordinator spec 9:45: mismatches show as alerts, nothing mutates) ----------
// دفتر تغيير السعر — تقرير: مين غيّر إيه وإمتى ومن كام لكام
app.get('/api/reports/price-changes', (req, res) => {
  if (!hasAnyPerm(req.user, [['reports', 'view'], ['menu', 'view']])) return res.status(403).json({ error: 'missing permission' });
  const days = Math.min(Math.max(Number(req.query.days) || 30, 1), 365);
  const branch = (req.user.role === 'owner' || req.user.role === 'general_manager') ? (req.query.branch || null) : req.user.branch;
  const params = ['-' + days + ' days'];
  let where = "created_at >= datetime('now','localtime',?)";
  if (branch) { where += ' AND branch = ?'; params.push(branch); }
  const rows = db.prepare(`SELECT * FROM price_changes WHERE ${where} ORDER BY id DESC LIMIT 500`).all(...params);
  res.json({ days, count: rows.length, rows });
});

// v3.81: شاشة المطابقة — يوم/فرع: مرسل · مستلم · فرق، بالمبلغ مش بالعدد.
app.get('/api/reconcile', async (req, res) => {
  if (!canPerm(req.user, ['reports_view'])) return res.status(403).json({ error: 'manager only' });
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.day || '')) ? String(req.query.day) : db.prepare("SELECT date('now','localtime') AS d").get().d;
  const from = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.from || '')) ? String(req.query.from) : day;
  const branch = (req.user.role === 'owner' || req.user.role === 'general_manager') ? (req.query.branch || req.user.branch) : req.user.branch;
  try { res.json(await buildReconcile({ branch, from, to: day, fresh: req.query.fresh === '1' })); }
  catch (e) { res.status(500).json({ error: 'المطابقة نفسها فشلت: ' + e.message }); }
});

app.get('/api/reports/consistency', async (req, res) => {
  if (!canPerm(req.user, ['reports_view'])) return res.status(403).json({ error: 'manager only' });
  const TOL = 0.011;
  // 1) closed-shift expected cash: recompute the documented formula and compare to what was stored at close
  const shifts = db.prepare("SELECT * FROM shifts WHERE status = 'closed' AND branch = ? ORDER BY id DESC LIMIT 30").all(req.user.branch);
  const shiftMismatches = [];
  for (const s of shifts) {
    const cash = db.prepare(`SELECT COALESCE(SUM(CASE WHEN method = 'cash' THEN amount WHEN method = 'refund_cash' THEN -amount ELSE 0 END), 0) AS net
      FROM payments p JOIN orders o ON o.id = p.order_id WHERE o.shift_id = ?`).get(s.id).net;
    const exp = db.prepare('SELECT COALESCE(SUM(amount), 0) AS t FROM expenses WHERE shift_id = ?').get(s.id).t;
    const setl = db.prepare("SELECT COALESCE(SUM(amount), 0) AS t FROM deferred_settlements WHERE shift_id = ? AND method = 'cash'").get(s.id).t;
    const vault = db.prepare("SELECT COALESCE(SUM(CASE WHEN kind = 'collect' THEN amount ELSE -amount END), 0) AS t FROM vault_entries WHERE shift_id = ? AND method = 'cash'").get(s.id).t;
    const rHeld = db.prepare(`SELECT COALESCE(SUM(
        (SELECT SUM(p.amount) FROM payments p WHERE p.order_id = o.id AND p.method = 'cash')), 0) AS t
      FROM orders o WHERE o.shift_id = ? AND o.order_type = 'delivery'
        AND o.delivery_status = 'delivered' AND o.settled_at IS NULL`).get(s.id).t;
    const rSettled = db.prepare('SELECT COALESCE(SUM(counted), 0) AS t FROM driver_settlements WHERE branch = ? AND created_at >= ?').get(s.branch, s.opened_at).t;
    const recomputed = round2(s.opening_cash + cash + setl + vault - exp - rHeld + rSettled);
    if (s.expected_cash != null && Math.abs(recomputed - s.expected_cash) > TOL) {
      shiftMismatches.push({ shift_id: s.id, stored: s.expected_cash, recomputed });
    }
  }
  // 2) no paid order may carry payments above its total (partial returns legitimately sit below it, so only overpayment flags)
  const overpaid = db.prepare(`
    SELECT o.id, o.receipt_no, o.total, COALESCE(SUM(CASE WHEN p.method LIKE 'refund_%' THEN -p.amount ELSE p.amount END), 0) AS paid
    FROM orders o JOIN payments p ON p.order_id = o.id
    WHERE o.branch = ? AND o.status = 'paid'
    GROUP BY o.id HAVING paid - o.total > ? LIMIT 50`).all(req.user.branch, TOL);
  // 3) stock ledger: on-hand equals the sum of movements per tracked product
  const stockMismatches = db.prepare(`
    SELECT p.id, p.name_ar, p.stock AS on_hand, COALESCE(SUM(m.change), 0) AS ledger
    FROM products p LEFT JOIN stock_movements m ON m.product_id = p.id
    WHERE p.track_stock = 1
    GROUP BY p.id HAVING ABS(p.stock - ledger) > ? LIMIT 50`).all(TOL);
  // v3.44: اتساق عبر التطبيقات — «مبيعات النهاردة» هنا لازم تساوي «إيراد اليوم» في المالك لنفس الفرع ونفس اليوم
  let cross = { key: 'today_sales_vs_owner', ok: false, checked: req.user.branch, detail: 'مش متاح' };
  try {
    const dayStart2 = db.prepare("SELECT date('now','localtime') || ' 00:00:00' AS d").get().d;
    const mine = db.prepare(`SELECT COALESCE(SUM(total),0) s, COUNT(*) n FROM orders WHERE branch=? AND status IN ('paid','partially_returned','returned') AND paid_at > ?`).get(req.user.branch, dayStart2);
    const r = await fetch((process.env.OWNER_URL || 'http://127.0.0.1:4605') + '/api/internal/sales-today?branch=' + encodeURIComponent(req.user.branch), { headers: { 'x-fh-key': process.env.FH_KEY || '' }, signal: AbortSignal.timeout(3000) });
    const o = await r.json();
    if (!o || !o.live) cross = { key: 'today_sales_vs_owner', ok: false, checked: req.user.branch, detail: 'المالك مش راجع بيانات مباشرة للنهاردة', cashier: mine.s, owner: null };
    else {
      const diff = Math.round((mine.s - Number(o.revenue || 0)) * 100) / 100;
      cross = { key: 'today_sales_vs_owner', ok: Math.abs(diff) <= 0.011, checked: req.user.branch, cashier: mine.s, cashier_orders: mine.n, owner: o.revenue, owner_orders: o.orders, diff };
    }
  } catch (e) { cross = { key: 'today_sales_vs_owner', ok: false, checked: req.user.branch, detail: 'تعذر الاتصال بالمالك: ' + e.message }; }
  // v3.44: أي كارت مكتوب عليه «اليوم» لازم فترته تبدأ من 00:00 النهاردة — غير كده التسمية غلط.
  let labels = { key: 'labels_match_windows', ok: false, checked: req.user.branch, detail: 'مش متاح' };
  try {
    const today00 = db.prepare("SELECT date('now','localtime') || ' 00:00:00' AS d").get().d;
    const lastClose = db.prepare("SELECT COALESCE(MAX(closed_at),'') AS d FROM day_closes WHERE branch=?").get(req.user.branch).d;
    const homeWin = lastClose && lastClose > today00 ? lastClose : today00;
    // v3.47: بنحسب نفس كارت التقفيلة من الدالة نفسها بدل نداء HTTP داخلي (كان بيرجع 401)
    const z = buildZ(db, req.user.branch, todayLocal()) || {};
    const homeOk = String(homeWin).slice(0, 10) === String(today00).slice(0, 10);
    const dcOk = !!z.window_from && (String(z.window_from).slice(0, 10) === String(today00).slice(0, 10)
      ? z.label_title === 'تقفيلة اليوم'
      : z.label_title === 'تقفيلة يوم العمل الحالي');
    labels = { key: 'labels_match_windows', ok: homeOk && dcOk, checked: req.user.branch, mismatches: [],
      today_card: { label: 'مبيعات النهاردة', window_from: homeWin, ok: homeOk },
      day_close_card: { label: z.label_title || null, window_from: z.window_from || null, ok: dcOk } };
  } catch (e) { labels = { key: 'labels_match_windows', ok: false, checked: req.user.branch, detail: 'تعذر الفحص: ' + e.message }; }
  res.json({
    checked_at: new Date().toISOString(),
    checks: [
      labels,
      cross,
      { key: 'shifts_expected', ok: shiftMismatches.length === 0, checked: shifts.length, mismatches: shiftMismatches },
      { key: 'orders_overpaid', ok: overpaid.length === 0, checked: 'paid', mismatches: overpaid },
      { key: 'stock_ledger', ok: stockMismatches.length === 0, checked: 'tracked products', mismatches: stockMismatches },
    ],
  });
});

// ---------- fraud signals (coordinator item #12) ----------
// Manager flags only — nothing blocks and nothing changes by itself. Each flag carries
// its numbers so a manager can judge. Thresholds are conservative and stated per flag.
// thresholds are owner-editable settings (coordinator ops-checklist: configurable thresholds),
// read fresh per request with sane clamps so a bad value can never widen silently.
function fraudCfg() {
  const num = (k, def, min, max) => Math.min(Math.max(parseInt(getSetting(k, String(def)), 10) || def, min), max);
  return {
    voids_min: num('fraud_voids_min', 3, 1, 100),
    discount_min: num('fraud_discount_min', 10, 1, 500),
    window_days: num('fraud_window_days', 7, 1, 90),
    after_close_hours: num('fraud_after_close_hours', 2, 1, 24),
    cancel_min: num('fraud_cancel_min', 3, 1, 100),
    cancel_days: num('fraud_cancel_days', 30, 1, 365),
  };
}
app.get('/api/fraud-signals', (req, res) => {
  const cfg = fraudCfg();
  const signals = [];
  // 1. many voids or discounts by one user in the window
  const heavy = db.prepare(`SELECT user_name, action, COUNT(*) AS n FROM audit_log
    WHERE action IN ('order.void', 'order.discount') AND created_at >= datetime('now','localtime', ?)
    GROUP BY user_name, action HAVING n >= ?`).all(`-${cfg.window_days} days`, cfg.voids_min);
  for (const h of heavy) {
    if (h.action === 'order.void' && h.n < cfg.voids_min) continue;
    if (h.action === 'order.discount' && h.n < cfg.discount_min) continue;
    signals.push({ kind: 'heavy_user_actions', user: h.user_name, action: h.action, count: h.n, window: cfg.window_days + 'd' });
  }
  // 2. refunds recorded shortly after a shift close
  const afterClose = db.prepare(`SELECT r.id, r.amount, r.created_at, o.receipt_no, s.cashier_name, s.closed_at
    FROM returns r JOIN orders o ON o.id = r.order_id JOIN shifts s ON s.id = o.shift_id
    WHERE o.branch = ? AND s.closed_at IS NOT NULL
      AND r.created_at > s.closed_at AND r.created_at <= datetime(s.closed_at, ?)
    ORDER BY r.id DESC LIMIT 20`).all(req.user.branch, `+${cfg.after_close_hours} hours`);
  for (const r of afterClose) signals.push({ kind: 'refund_after_close', ...r });
  // 3. repeated cancellations for the same customer in the window
  const repeatCancel = db.prepare(`SELECT o.customer_id, c.name AS customer_name, COUNT(*) AS n FROM orders o
    JOIN customers c ON c.id = o.customer_id
    WHERE o.branch = ? AND o.customer_id IS NOT NULL
      AND (o.status = 'void' OR o.delivery_status = 'cancelled')
      AND o.created_at >= datetime('now','localtime', ?)
    GROUP BY o.customer_id HAVING n >= ? ORDER BY n DESC LIMIT 20`).all(req.user.branch, `-${cfg.cancel_days} days`, cfg.cancel_min);
  for (const r of repeatCancel) signals.push({ kind: 'repeat_customer_cancel', ...r });
  res.json({ window: { voids_days: cfg.window_days, voids_min: cfg.voids_min, after_close_hours: cfg.after_close_hours, cancel_days: cfg.cancel_days, cancel_min: cfg.cancel_min, discount_min: cfg.discount_min }, signals });
});

// ---------- cash reconciliation (coordinator item #10) ----------
// expected cash = float + cash sales - cash refunds + pay-ins - pay-outs - rider-held cash,
// in integer piastres; advisory only — the close flow stays as-is unless a manager acts.
app.get('/api/cash-recon', (req, res) => {
  const shift = openShiftFor(req.user);
  const roO = demoRO(req, 'o.');
  let breakdown = null;
  if (shift) {
    const cashSales = db.prepare("SELECT COALESCE(SUM(amount),0) AS t FROM payments p JOIN orders o ON o.id = p.order_id WHERE o.shift_id = ? AND p.method = 'cash'" + roO).get(shift.id).t;
    const cashRefunds = db.prepare("SELECT COALESCE(SUM(amount),0) AS t FROM payments p JOIN orders o ON o.id = p.order_id WHERE o.shift_id = ? AND p.method = 'refund_cash'" + roO).get(shift.id).t;
    const payIns = db.prepare("SELECT COALESCE(SUM(amount),0) AS t FROM vault_entries WHERE shift_id = ? AND method = 'cash' AND kind = 'collect'").get(shift.id).t;
    const settledCash = db.prepare("SELECT COALESCE(SUM(amount),0) AS t FROM deferred_settlements WHERE shift_id = ? AND method = 'cash'").get(shift.id).t;
    const payOuts = db.prepare("SELECT COALESCE(SUM(amount),0) AS t FROM vault_entries WHERE shift_id = ? AND method = 'cash' AND kind = 'payout'").get(shift.id).t;
    const expenses = db.prepare('SELECT COALESCE(SUM(amount),0) AS t FROM expenses WHERE shift_id = ?').get(shift.id).t;
    const opening = LE(shift.opening_cash), cs = LE(cashSales), cr = LE(cashRefunds);
    const pi = LE(payIns) + LE(settledCash), po = LE(payOuts) + LE(expenses);
    // v3.39 (باج الـZ): كاش الطيار المحتجز محسوب على أوردرات الوردية دي بس، زي التقفيلة بالظبط،
    // عشان شاشة استواء الخزنة والتقفيلة ما يطلعوش رقمين مختلفين لنفس الوردية.
    const riderHeld = LE(db.prepare(`SELECT COALESCE(SUM(
        (SELECT SUM(p.amount) FROM payments p WHERE p.order_id = o.id AND p.method = 'cash')), 0) AS t
      FROM orders o WHERE o.shift_id = ? AND o.order_type = 'delivery'${roO}
        AND o.delivery_status = 'delivered' AND o.settled_at IS NULL`).get(shift.id).t);
    const riderSettled = LE(db.prepare("SELECT COALESCE(SUM(counted),0) AS t FROM driver_settlements WHERE branch = ? AND created_at >= ?").get(req.user.branch, shift.opened_at).t);
    const expected = opening + cs - cr + pi - po - riderHeld + riderSettled;
    breakdown = {
      shift_id: shift.id, cashier: shift.cashier_name,
      opening_cash: opening / 100, cash_sales: cs / 100, cash_refunds: cr / 100,
      pay_ins: pi / 100, pay_outs: po / 100, rider_held: riderHeld / 100, rider_settled: riderSettled / 100, expected: expected / 100,
    };
  }
  const trend = db.prepare("SELECT id, cashier_name, opening_cash, expected_cash, closing_cash, difference, closed_at FROM shifts WHERE branch = ? AND status = 'closed' ORDER BY id DESC LIMIT 10").all(req.user.branch);
  const riders = db.prepare(`SELECT s.id, s.expected, s.counted, s.variance, s.orders_count, s.created_at, d.name AS driver_name
    FROM driver_settlements s JOIN drivers d ON d.id = s.driver_id WHERE s.branch = ? ORDER BY s.id DESC LIMIT 10`).all(req.user.branch);
  res.json({ shift_open: !!shift, breakdown, trend, riders });
});

// ---- branch registry: master is the cashier (coordinator decision b). Owner role manages; archive = visible 0, never delete.
app.get('/api/branches/all', (req, res) => {
  if (!isTop(req.user)) return res.status(403).json({ error: 'owner or general manager only' });
  res.json(db.prepare('SELECT * FROM branches ORDER BY code').all());
});

app.post('/api/branches', (req, res) => {
  if (req.user.role !== 'owner') return res.status(403).json({ error: 'owner only' });
  const { code, name_ar, name_en, currency } = req.body || {};
  const slug = String(code || '').trim().toLowerCase();
  if (!/^[a-z][a-z0-9-]{1,29}$/.test(slug)) return res.status(400).json({ error: 'slug: 2-30 حروف إنجليزية صغيرة أو أرقام أو شرطة، يبدأ بحرف' });
  if (!name_ar || !String(name_ar).trim()) return res.status(400).json({ error: 'name_ar required' });
  if (db.prepare('SELECT code FROM branches WHERE code = ?').get(slug)) return res.status(409).json({ error: 'branch exists' });
  db.prepare('INSERT INTO branches (code, name_ar, name_en, currency, visible) VALUES (?,?,?,?,1)')
    .run(slug, String(name_ar).trim(), String(name_en || name_ar).trim(), String(currency || 'EGP').trim().toUpperCase());
  audit(req, 'branch.create', `${slug} · ${name_ar}`);
  queueBranchEvent('create', { code: slug, name_ar: String(name_ar).trim(), name_en: String(name_en || name_ar).trim(), currency: String(currency || 'EGP').trim().toUpperCase() });
  res.status(201).json({ ok: true, code: slug });
});

app.put('/api/branches/:code', (req, res) => {
  if (req.user.role !== 'owner') return res.status(403).json({ error: 'owner only' });
  const b = db.prepare('SELECT * FROM branches WHERE code = ?').get(req.params.code);
  if (!b) return res.status(404).json({ error: 'branch not found' });
  const { name_ar, name_en, currency, hours_open, hours_close, accepting_orders, visible } = req.body || {};
  const timeOk = (v) => /^([01]?\d|2[0-3]):[0-5]\d$/.test(String(v || ''));
  if (hours_open !== undefined && !timeOk(hours_open)) return res.status(400).json({ error: 'hours_open صيغة HH:MM' });
  if (hours_close !== undefined && !timeOk(hours_close)) return res.status(400).json({ error: 'hours_close صيغة HH:MM' });
  if (accepting_orders !== undefined && !['open', 'busy', 'closed'].includes(accepting_orders)) return res.status(400).json({ error: 'accepting_orders: open|busy|closed' });
  if (visible !== undefined && !visible && b.visible && String((req.body || {}).confirm || '') !== b.code)
    return res.status(400).json({ error: 'لقفل الفرع اكتب كود الفرع للتأكيد', code: 'confirm_required', confirm_with: b.code });
  db.prepare(`UPDATE branches SET name_ar = ?, name_en = ?, currency = ?, hours_open = ?, hours_close = ?, accepting_orders = ?, visible = ? WHERE code = ?`)
    .run(
      name_ar !== undefined ? String(name_ar).trim() : b.name_ar,
      name_en !== undefined ? String(name_en).trim() : b.name_en,
      currency !== undefined ? String(currency).trim().toUpperCase() : b.currency,
      hours_open !== undefined ? String(hours_open) : b.hours_open,
      hours_close !== undefined ? String(hours_close) : b.hours_close,
      accepting_orders !== undefined ? accepting_orders : b.accepting_orders,
      visible !== undefined ? (visible ? 1 : 0) : b.visible,
      b.code
    );
  if (visible !== undefined && !visible && b.visible) for (const [t, x] of sessions) if (x.branch === b.code && x.role !== 'owner') sessions.delete(t);
  if (visible !== undefined && !!visible !== !!b.visible) queueBranchEvent(visible ? 'reopen' : 'close', { code: b.code, name_ar: b.name_ar, name_en: b.name_en, currency: b.currency });
  audit(req, visible !== undefined && !visible && b.visible ? 'branch.close' : 'branch.update', `${b.code} · accepting=${accepting_orders ?? b.accepting_orders} · visible=${visible ?? b.visible}`);
  res.json({ ok: true });
});

// ---------- analysis: menu engineering + ABC + fish forecast (advisory only) ----------
// Research slice. All outputs are labeled تقديري in the UI and mutate nothing.
app.get('/api/analysis/menu-engineering', (req, res) => {
  if (!hasAnyPerm(req.user, [['reports', 'view']])) return res.status(403).json({ error: 'missing permission' });
  const days = Math.min(Math.max(parseInt(req.query.days) || 30, 1), 90);
  const since = db.prepare("SELECT datetime('now','localtime',?) AS d").get('-' + days + ' days').d; // الوقت المحلي زي created_at
  const rows = db.prepare(`SELECT p.id, p.name_ar AS name, p.unit, p.cost,
      SUM(i.qty - COALESCE(i.returned_qty, 0)) AS qty,
      SUM((i.qty - COALESCE(i.returned_qty, 0)) * i.unit_price - COALESCE(i.discount, 0)) AS revenue
    FROM order_items i
    JOIN orders o ON o.id = i.order_id
    JOIN products p ON p.id = i.product_id
    WHERE o.branch = ? AND o.status = 'paid' AND o.created_at >= ?${demoRO(req,'o.')}
    GROUP BY p.id HAVING qty > 0 ORDER BY revenue DESC`).all(req.user.branch, since);
  const items = rows.map(r => {
    const revenueP = LE(r.revenue);
    const hasCost = Number(r.cost) > 0;
    return {
      id: r.id, name: r.name, unit: r.unit, qty: Math.round(r.qty * 1000) / 1000,
      revenue: revenueP / 100, has_cost: hasCost,
      marginP: hasCost ? revenueP - Math.round(LE(r.cost) * r.qty) : null,
    };
  });
  const abc = abcByRevenue(items.map(it => ({ revenueP: LE(it.revenue) })));
  const { quadrants, inputs } = menuQuadrants(items);
  items.forEach((it, i) => {
    it.abc = abc[i];
    it.quadrant = quadrants[i];
    it.margin = it.marginP === null ? null : it.marginP / 100;
    delete it.marginP;
  });
  res.json({
    days, items,
    inputs: {
      ...inputs,
      avgMarginPerUnit: Math.round(inputs.avgMarginPerUnitP) / 100,
      popThresholdShare: Math.round(inputs.popThresholdShare * 10000) / 10000,
    },
    estimated: true,
  });
});

app.get('/api/analysis/fish-forecast', (req, res) => {
  if (!hasAnyPerm(req.user, [['reports', 'view']])) return res.status(403).json({ error: 'missing permission' });
  const days = 56; // 8 weeks of history for the same-weekday average
  const since = db.prepare("SELECT date('now','localtime',?) AS d").get('-' + days + ' days').d;
  const rows = db.prepare(`SELECT p.id, p.name_ar AS name, date(o.created_at) AS day,
      SUM(i.qty - COALESCE(i.returned_qty, 0)) AS qty
    FROM order_items i
    JOIN orders o ON o.id = i.order_id
    JOIN products p ON p.id = i.product_id
    WHERE o.branch = ? AND o.status = 'paid' AND o.created_at >= ?${demoRO(req,'o.')} AND p.unit = 'كجم'
    GROUP BY p.id, day HAVING qty > 0`).all(req.user.branch, since);
  const tomorrow = new Date(Date.now() + 86400000);
  const dow = tomorrow.getDay();
  const byProduct = {};
  for (const r of rows) {
    (byProduct[r.id] = byProduct[r.id] || { id: r.id, name: r.name, series: [] }).series.push({ date: r.day, qty: r.qty });
  }
  const items = Object.values(byProduct).map(p => {
    const f = weekdayForecast(p.series, dow);
    return {
      id: p.id, name: p.name,
      forecast_kg: f.forecast === null ? null : Math.round(f.forecast * 100) / 100,
      points: f.points, low_confidence: f.lowConfidence, used_dates: f.usedDates,
    };
  }).sort((a, b) => (b.forecast_kg || 0) - (a.forecast_kg || 0));
  res.json({
    items, estimated: true,
    inputs: { weekday: dow, history_days: days, method: 'avg_last_4_same_weekday' },
  });
});

app.get('/api/analysis/reorder', (req, res) => {
  if (!hasAnyPerm(req.user, [['reports', 'view']])) return res.status(403).json({ error: 'missing permission' });
  const days = 28;
  const since = db.prepare("SELECT datetime('now','localtime',?) AS d").get('-' + days + ' days').d; // الوقت المحلي زي created_at
  const sold = db.prepare(`SELECT i.product_id AS pid, SUM(i.qty - COALESCE(i.returned_qty, 0)) AS qty
    FROM order_items i JOIN orders o ON o.id = i.order_id
    WHERE o.branch = ? AND o.status = 'paid' AND o.created_at >= ? GROUP BY i.product_id`).all(req.user.branch, since);
  const soldMap = Object.fromEntries(sold.map(s => [s.pid, s.qty]));
  const products = db.prepare("SELECT id, name_ar AS name, unit, stock, track_stock, low_stock_at FROM products WHERE branch = ? AND is_active = 1 AND (track_stock = 1 OR unit = 'كجم')").all(req.user.branch);
  const items = products.map(p => {
    const r = reorderCalc({ totalQtySold: soldMap[p.id] || 0, periodDays: days, leadDays: 1, cycleDays: 2, safetyStock: 0, onHand: Number(p.stock) });
    return { id: p.id, name: p.name, unit: p.unit, stock: p.stock, low_stock_at: p.low_stock_at, ...r };
  }).filter(it => it.suggestOrder !== null)
    .sort((a, b) => b.suggestOrder - a.suggestOrder);
  res.json({ items, estimated: true, inputs: { days, leadDays: 1, cycleDays: 2, safetyStock: 0 } });
});

// ---------- vault (تحصيلات / مدفوعات) ----------
// v3.47: رصيد الدرج المتوقع لأي وردية — نفس معادلة إقفال الوردية بالحرف
function drawerFor(shift) {
  if (!shift) return null;
  try {
    const cash = db.prepare(`SELECT COALESCE(SUM(CASE WHEN method='cash' THEN amount WHEN method='refund_cash' THEN -amount ELSE 0 END),0) AS net
      FROM payments p JOIN orders o ON o.id=p.order_id WHERE o.shift_id=?`).get(shift.id).net;
    const expTotal = db.prepare('SELECT COALESCE(SUM(amount),0) AS t FROM expenses WHERE shift_id=?').get(shift.id).t;
    const settledCash = db.prepare("SELECT COALESCE(SUM(amount),0) AS t FROM deferred_settlements WHERE shift_id=? AND method='cash'").get(shift.id).t;
    const vaultCash = db.prepare("SELECT COALESCE(SUM(CASE WHEN kind='collect' THEN amount ELSE -amount END),0) AS t FROM vault_entries WHERE shift_id=? AND method='cash'").get(shift.id).t;
    const riderHeld = db.prepare(`SELECT COALESCE(SUM((SELECT SUM(p.amount) FROM payments p WHERE p.order_id=o.id AND p.method='cash')),0) AS t
      FROM orders o WHERE o.shift_id=? AND o.order_type='delivery' AND o.delivery_status='delivered' AND o.settled_at IS NULL`).get(shift.id).t;
    const riderSettled = db.prepare('SELECT COALESCE(SUM(counted),0) AS t FROM driver_settlements WHERE branch=? AND created_at>=?').get(shift.branch, shift.opened_at).t;
    return {
      shift_id: shift.id, opening: round2(shift.opening_cash), cash_sales: round2(cash), vault_cash: round2(vaultCash),
      expenses: round2(expTotal), rider_held: round2(riderHeld), rider_settled: round2(riderSettled), settled_cash: round2(settledCash),
      expected: round2(shift.opening_cash + cash + settledCash + vaultCash - expTotal - riderHeld + riderSettled)
    };
  } catch (e) { return null; }
}
app.get('/api/vault', (req, res) => {
  const { date } = req.query;
  // v3.47: الكاشير (collections:view من غير vault:view) بيشوف تحصيلات ورديته هو بس
  if (!hasAnyPerm(req.user, [['vault', 'view']])) {
    const own = openShiftFor(req.user);
    const sales = own ? db.prepare(`SELECT p.id, p.order_id, p.method, p.amount, p.created_at,
        o.receipt_no, o.order_type, o.status, o.shift_id, o.paid_at, o.total, COALESCE(s2.cashier_name,'') AS user_name
      FROM payments p JOIN orders o ON o.id = p.order_id LEFT JOIN shifts s2 ON s2.id = o.shift_id
      WHERE o.shift_id = ? ORDER BY p.id DESC LIMIT 300`).all(own.id) : [];
    const agg = {};
    for (const r of sales) {
      const m = String(r.method).startsWith('refund_') ? String(r.method).replace('refund_', '') : r.method;
      const net = String(r.method).startsWith('refund_') ? -Number(r.amount) : Number(r.amount);
      if (!agg[m]) agg[m] = { method: m, net: 0, n: 0 };
      agg[m].net = round2(agg[m].net + net); agg[m].n++;
    }
    return res.json({ scoped: true, entries: [], totals: [], sales, salesTotals: Object.values(agg), drawer: drawerFor(own) });
  }
  let sql = 'SELECT * FROM vault_entries WHERE branch = ?';
  const vals = [req.user.branch];
  if (date) { sql += " AND date(created_at) = date(?)"; vals.push(String(date)); }
  sql += ' ORDER BY id DESC LIMIT 200';
  const rows = db.prepare(sql).all(...vals);
  const totals = db.prepare(`SELECT method,
    COALESCE(SUM(CASE WHEN kind = 'collect' THEN amount ELSE -amount END), 0) AS net
    FROM vault_entries WHERE branch = ? GROUP BY method`).all(req.user.branch);
  // v3.45: تحصيلات المبيعات — كل دفعة في جدول payments بمرجع الأوردر والوردية والكاشير
  let ssql = `SELECT p.id, p.order_id, p.method, p.amount, p.created_at,
      o.receipt_no, o.order_type, o.status, o.shift_id, o.paid_at, o.total,
      COALESCE(s.cashier_name, '') AS user_name
    FROM payments p JOIN orders o ON o.id = p.order_id
    LEFT JOIN shifts s ON s.id = o.shift_id
    WHERE o.branch = ?`;
  const svals = [req.user.branch];
  if (date) { ssql += ' AND date(p.created_at) = date(?)'; svals.push(String(date)); }
  ssql += ' ORDER BY p.id DESC LIMIT 300';
  let sales = [];
  try { sales = db.prepare(ssql).all(...svals); } catch (e) { sales = []; }
  const salesTotals = db.prepare(`SELECT CASE WHEN p.method LIKE 'refund_%' THEN REPLACE(p.method,'refund_','') ELSE p.method END AS method,
      COALESCE(SUM(CASE WHEN p.method LIKE 'refund_%' THEN -p.amount ELSE p.amount END), 0) AS net,
      COUNT(*) AS n
    FROM payments p JOIN orders o ON o.id = p.order_id WHERE o.branch = ? GROUP BY 1`).all(req.user.branch);
  const drawer = drawerFor(openShiftFor(req.user));
  res.json({ entries: rows, totals, sales, salesTotals, drawer });
});

app.post('/api/vault', (req, res) => {
  const { kind, method, amount, note } = req.body || {};
  if (!['collect', 'payout'].includes(kind)) return res.status(400).json({ error: 'kind must be collect or payout' });
  if (!['cash', 'vodafone_cash', 'instapay'].includes(method)) return res.status(400).json({ error: 'invalid method' });
  const amt = Number(amount);
  if (!(amt > 0)) return res.status(400).json({ error: 'positive amount required' });
  const shift = openShiftFor(req.user);
  const r = db.prepare('INSERT INTO vault_entries (kind, method, amount, note, branch, user_name, shift_id) VALUES (?,?,?,?,?,?,?)')
    .run(kind, method, round2(amt), note ? String(note).trim().slice(0, 120) : null, req.user.branch, req.user.name, shift?.id || null);
  audit(req, `vault.${kind}`, `${method} · ${amt} · ${note || ''}`);
  res.status(201).json(db.prepare('SELECT * FROM vault_entries WHERE id = ?').get(r.lastInsertRowid));
});

// ---------- FH contract events (outbox admin) ----------
app.get('/api/fh-events', (req, res) => {
  const pending = db.prepare('SELECT COUNT(*) AS c FROM fh_events WHERE sent = 0').get().c;
  const sent = db.prepare('SELECT COUNT(*) AS c FROM fh_events WHERE sent = 1').get().c;
  // v3.57: عدّاد الأحداث اللي فشلت ولسه متبعتتش + ميعاد أول إعادة محاولة (كان ناقص في الشاشة)
  const failed = db.prepare('SELECT COUNT(*) AS c FROM fh_events WHERE sent = 0 AND attempts > 0').get().c;
  const nextRetry = db.prepare("SELECT MIN(next_attempt_at) AS t FROM fh_events WHERE sent = 0 AND attempts > 0 AND next_attempt_at IS NOT NULL").get().t;
  const recent = db.prepare('SELECT event_id, ts, branch, order_id, status, sent, attempts, last_error, created_at, sent_at FROM fh_events ORDER BY created_at DESC LIMIT 50').all();
  res.json({ pending, sent, failed, next_retry_at: nextRetry || null, recent, target: FH_COST_URL || null, demo_target: !FH_COST_URL || FH_COST_URL.includes('localhost') });
});

// contract v1.2 link status: menu version/count + today's delivery-stats preview
// for the caller's branch (codes and counts only, no personal data).
// v3.74: «أعد المحاولة» اليدوي — بيفكّ الفشل الدائم ويعيد الإرسال فورًا.
app.post('/api/integrations/retry', (req, res) => {
  const r = db.prepare("UPDATE fh_events SET perm_failed=0, next_attempt_at=NULL, attempts=0 WHERE sent=0").run();
  dispatchEvents().catch(() => {});
  res.json({ ok: true, retried: r.changes || 0 });
});
app.get('/api/integrations/status', (req, res) => {
  const menu = buildMenuSnapshot(req.user.branch);
  const date = new Date().toLocaleDateString('sv');
  const ds = buildDeliveryStats(req.user.branch, date);
  res.json({
    contract: '1.2', demo: true,
    target: FH_COST_URL || null,
    menu: { version: menu.menu_version, items: menu.items.length },
    // v3.84: آخر نتيجة دفعة منيو — «مش متاحة» بتظهر بسببها بدل ما تختفي
    menu_push: (() => { try { const r = getSetting('menu_push_state', ''); return r ? JSON.parse(r) : null; } catch (e) { return { ok: false, detail: 'state unreadable' }; } })(),
    delivery_today: { branch: req.user.branch, date, orders: ds.orders, zones: ds.zones.length, drivers: ds.drivers.length },
    shift_rejects: db.prepare('SELECT shift_id, reason, rejected_at FROM shift_push_rejects ORDER BY rejected_at DESC LIMIT 20').all(),
    events_outbox: outboxHealth(),
  });
});

// owner-only: clear recorded shift rejects so the next push tries them again (after the
// underlying data problem is fixed). Dedupe-by-id on the cost side keeps re-push safe.
app.post('/api/integrations/shift-rejects/clear', (req, res) => {
  if (!isTop(req.user)) return res.status(403).json({ error: 'owner or general manager only' });
  const n = db.prepare('DELETE FROM shift_push_rejects').run().changes;
  audit(req, 'integrations.shift-rejects-clear', `${n} cleared`);
  res.json({ ok: true, cleared: n });
});

app.post('/api/fh-events/dispatch', async (req, res) => {
  if (!['manager', 'general_manager', 'owner'].includes(req.user.role)) return res.status(403).json({ error: 'manager only' });
  const r = await dispatchEvents();
  res.json(r);
});

// ---------- static ----------
const distDir = path.join(__dirname, '..', 'dist');
if (fs.existsSync(distDir)) {
  // ---------- delivery: riders, zones, board, settlement ----------
// live phone lookup: 6+ digits → candidates; exact normalized match → full customer card.
// Personal data never leaves this endpoint except to the authenticated cashier UI.
app.get('/api/customers/lookup', (req, res) => {
  const raw = String(req.query.phone || '');
  const digits = raw.replace(/[٠-٩]/g, ch => String('٠١٢٣٤٥٦٧٨٩'.indexOf(ch))).replace(/\D/g, '');
  if (digits.length < 6) return res.json({ candidates: [] });
  const n = normalizePhone(raw);
  if (n) {
    const cust = db.prepare('SELECT * FROM customers WHERE phone_norm = ?').get(n.norm);
    if (cust && customerVisible(req, cust.id)) return res.json(customerCard(cust));
  }
  const visIds = customerVisibleIds(req);
  const candidates = db.prepare(`SELECT id, name, phone, order_count, total_spent, blocked FROM customers
    WHERE phone_norm LIKE ? ORDER BY order_count DESC LIMIT 6`).all('%' + digits.slice(-9)).filter(c => !visIds || visIds.includes(c.id));
  res.json({ candidates });
});


app.get('/api/drivers', (req, res) => {
  res.json(db.prepare(`SELECT d.*,
      (SELECT COUNT(*) FROM orders o WHERE o.driver_id = d.id AND o.delivery_status IN ('assigned','ready','out')) AS active_runs
    FROM drivers d WHERE d.branch = ? ORDER BY d.is_active DESC, d.name`).all(req.user.branch));
});

app.post('/api/drivers', (req, res) => {
  if (!canPerm(req.user, ['delivery_manage'])) return res.status(403).json({ error: 'missing permission: delivery_manage' });
  const { name, phone } = req.body || {};
  if (!name || !String(name).trim()) return res.status(400).json({ error: 'name required' });
  const r = db.prepare('INSERT INTO drivers (branch, name, phone) VALUES (?,?,?)').run(req.user.branch, String(name).trim(), phone ? String(phone).trim() : null);
  audit(req, 'driver.create', String(name).trim());
  res.status(201).json(db.prepare('SELECT * FROM drivers WHERE id = ?').get(r.lastInsertRowid));
});

app.put('/api/drivers/:id', (req, res) => {
  if (!canPerm(req.user, ['delivery_manage'])) return res.status(403).json({ error: 'missing permission: delivery_manage' });
  const d = db.prepare('SELECT * FROM drivers WHERE id = ? AND branch = ?').get(Number(req.params.id), req.user.branch);
  if (!d) return res.status(404).json({ error: 'not found' });
  const { name, phone, is_active } = req.body || {};
  db.prepare('UPDATE drivers SET name = COALESCE(?, name), phone = COALESCE(?, phone), is_active = COALESCE(?, is_active) WHERE id = ?')
    .run(name ? String(name).trim() : null, phone !== undefined ? String(phone || '').trim() : null, is_active === undefined ? null : (is_active ? 1 : 0), d.id);
  audit(req, 'driver.update', `${d.name} (#${d.id})`);
  res.json(db.prepare('SELECT * FROM drivers WHERE id = ?').get(d.id));
});

app.get('/api/zones', (req, res) => {
  res.json(db.prepare('SELECT * FROM zones WHERE branch = ? ORDER BY fee, name').all(req.user.branch));
});

app.post('/api/zones', (req, res) => {
  if (!canPerm(req.user, ['delivery_manage'])) return res.status(403).json({ error: 'missing permission: delivery_manage' });
  const { name, fee = 0, min_order = 0, free_over = 0, eta_minutes = 45 } = req.body || {};
  if (!name || !String(name).trim()) return res.status(400).json({ error: 'name required' });
  const r = db.prepare('INSERT INTO zones (branch, name, fee, min_order, free_over, eta_minutes) VALUES (?,?,?,?,?,?)')
    .run(req.user.branch, String(name).trim(), Number(fee) || 0, Number(min_order) || 0, Number(free_over) || 0, Number(eta_minutes) || 45);
  audit(req, 'zone.create', String(name).trim());
  res.status(201).json(db.prepare('SELECT * FROM zones WHERE id = ?').get(r.lastInsertRowid));
});

app.put('/api/zones/:id', (req, res) => {
  if (!canPerm(req.user, ['delivery_manage'])) return res.status(403).json({ error: 'missing permission: delivery_manage' });
  const z = db.prepare('SELECT * FROM zones WHERE id = ? AND branch = ?').get(Number(req.params.id), req.user.branch);
  if (!z) return res.status(404).json({ error: 'not found' });
  const { name, fee, min_order, free_over, eta_minutes } = req.body || {};
  db.prepare('UPDATE zones SET name = COALESCE(?, name), fee = COALESCE(?, fee), min_order = COALESCE(?, min_order), free_over = COALESCE(?, free_over), eta_minutes = COALESCE(?, eta_minutes) WHERE id = ?')
    .run(name ? String(name).trim() : null, fee === undefined ? null : Number(fee), min_order === undefined ? null : Number(min_order),
         free_over === undefined ? null : Number(free_over), eta_minutes === undefined ? null : Number(eta_minutes), z.id);
  res.json(db.prepare('SELECT * FROM zones WHERE id = ?').get(z.id));
});

// assign (or reassign) a rider; several orders per run are fine
// auto-assign: least-busy active rider (fewest orders currently assigned/out) takes the oldest ready order(s).
// With {order_id} assigns that one order; without, assigns every ready order on the board.
function pickLeastBusyDriver(branch) {
  return db.prepare(`SELECT d.id, d.name,
      (SELECT COUNT(*) FROM orders o WHERE o.driver_id = d.id AND o.delivery_status IN ('assigned','out')) AS load
    FROM drivers d WHERE d.branch = ? AND d.is_active = 1 ORDER BY load ASC, d.id ASC LIMIT 1`).get(branch);
}
// rider assignment helper (coordinator item #11): ranks active riders by fewest open
// orders then best on-time rate in that zone, and estimates delivery time as the zone
// average of the last 20 deliveries. Suggestion only — the cashier always confirms.
app.get('/api/delivery/suggest-rider', (req, res) => {
  const zone = String(req.query.zone || '').trim();
  const drivers = db.prepare('SELECT id, name FROM drivers WHERE branch = ? AND is_active = 1').all(req.user.branch);
  const stats = drivers.map(d => {
    const openOrders = db.prepare("SELECT COUNT(*) AS c FROM orders WHERE driver_id = ? AND delivery_status IN ('assigned','out')").get(d.id).c;
    const perf = db.prepare(`SELECT COUNT(*) AS n,
        COALESCE(SUM(CASE WHEN mins <= COALESCE(eta_minutes, 45) THEN 1 ELSE 0 END), 0) AS ontime
      FROM (SELECT (julianday(delivered_at) - julianday(out_at)) * 1440 AS mins, eta_minutes
            FROM orders WHERE driver_id = ? AND delivery_status = 'delivered'
              AND out_at IS NOT NULL AND delivered_at IS NOT NULL ${zone ? 'AND zone = ?' : ''}
            ORDER BY id DESC LIMIT 50)`).get(...(zone ? [d.id, zone] : [d.id]));
    const ontimeRate = perf.n > 0 ? Math.round((perf.ontime / perf.n) * 100) : null; // null = no data yet
    return { driver_id: d.id, name: d.name, open_orders: openOrders, deliveries_sample: perf.n, ontime_rate: ontimeRate };
  });
  stats.sort((a, b) => (a.open_orders - b.open_orders) || ((b.ontime_rate ?? -1) - (a.ontime_rate ?? -1)));
  // zone ETA: average of the last 20 deliveries in the zone (all riders)
  let zoneEta = null;
  if (zone) {
    const z = db.prepare(`SELECT AVG(mins) AS avg_mins, COUNT(*) AS n FROM (
        SELECT (julianday(delivered_at) - julianday(out_at)) * 1440 AS mins
        FROM orders WHERE branch = ? AND delivery_status = 'delivered' AND zone = ?
          AND out_at IS NOT NULL AND delivered_at IS NOT NULL
        ORDER BY id DESC LIMIT 20)`).get(req.user.branch, zone);
    if (z.n > 0) zoneEta = { minutes: Math.round(z.avg_mins), sample: z.n, low_confidence: z.n < 5 };
  }
  res.json({ zone: zone || null, suggested: stats[0] || null, riders: stats, zone_eta: zoneEta });
});

app.post('/api/delivery/auto-assign', (req, res) => {
  const one = req.body?.order_id ? Number(req.body.order_id) : null;
  const ready = one
    ? db.prepare("SELECT * FROM orders WHERE id = ? AND branch = ? AND order_type = 'delivery' AND delivery_status = 'ready'").all(one, req.user.branch)
    : db.prepare("SELECT * FROM orders WHERE branch = ? AND order_type = 'delivery' AND delivery_status = 'ready' ORDER BY id").all(req.user.branch);
  if (one && ready.length === 0) return res.status(409).json({ error: 'order is not ready for assignment' });
  const assigned = [];
  for (const o of ready) {
    const d = pickLeastBusyDriver(req.user.branch);
    if (!d) break;
    db.prepare("UPDATE orders SET driver_id = ?, assigned_at = datetime('now','localtime'), delivery_status = 'assigned' WHERE id = ?").run(d.id, o.id);
    audit(req, 'order.assign_driver', `${o.receipt_no} → #${d.id} ${d.name} (auto)`);
    assigned.push({ order_id: o.id, receipt_no: o.receipt_no, driver_id: d.id, driver_name: d.name });
  }
  if (assigned.length === 0) return res.status(409).json({ error: 'no ready orders or no active drivers' });
  res.json({ ok: true, assigned });
});

app.post('/api/orders/:id/assign-driver', (req, res) => {
  if (!hasAnyPerm(req.user, [['delivery', 'create'], ['delivery', 'edit']])) return res.status(403).json({ error: 'missing permission' });
  const order = db.prepare('SELECT * FROM orders WHERE id = ? AND branch = ?').get(Number(req.params.id), req.user.branch);
  if (!order) return res.status(404).json({ error: 'not found' });
  if (order.order_type !== 'delivery') return res.status(409).json({ error: 'not a delivery order' });
  const driverId = req.body?.driver_id ? Number(req.body.driver_id) : null;
  if (driverId) {
    const d = db.prepare('SELECT * FROM drivers WHERE id = ? AND branch = ? AND is_active = 1').get(driverId, req.user.branch);
    if (!d) return res.status(404).json({ error: 'driver not found' });
  }
  db.prepare("UPDATE orders SET driver_id = ?, assigned_at = CASE WHEN ? IS NULL THEN NULL ELSE datetime('now','localtime') END, delivery_status = CASE WHEN ? IS NULL THEN NULL ELSE 'assigned' END WHERE id = ?")
    .run(driverId, driverId, driverId, order.id);
  audit(req, 'order.assign_driver', `${order.receipt_no} → #${driverId || '-'}`);
  res.json(loadOrder(order.id));
});

// dispatch board: every delivery order of the branch, newest first, with elapsed minutes
app.get('/api/delivery/board', (req, res) => {
  const rows = db.prepare(`
    SELECT o.id, o.receipt_no, o.total, o.delivery_fee, o.status, o.delivery_status, o.failed_reason,
           o.delivery_name, o.delivery_phone, o.delivery_address, o.zone, o.cod, o.eta_minutes, o.source,
           o.created_at, o.assigned_at, o.out_at, o.delivered_at, o.settled_at, o.kitchen_status,
           o.driver_id, d.name AS driver_name,
           CAST((julianday('now','localtime') - julianday(o.created_at)) * 1440 AS INTEGER) AS elapsed_min
    FROM orders o LEFT JOIN drivers d ON d.id = o.driver_id
    WHERE o.order_type = 'delivery' AND o.branch = ? AND o.status IN ('held','paid','partially_returned')
      AND (o.delivery_status IS NULL OR o.delivery_status NOT IN ('delivered','cancelled')
           OR date(o.delivered_at) = date('now','localtime'))
    ORDER BY o.id DESC LIMIT 100`).all(req.user.branch);
  res.json(rows);
});

// rider performance: day / week / month
app.get('/api/delivery/zone-stats', (req, res) => {
  const period = { day: 0, week: 6, month: 29 }[String(req.query.period)] ?? 0;
  const since = `date('now','localtime','-${period} days')`;
  res.json(db.prepare(`SELECT o.zone,
      COUNT(*) AS orders,
      SUM(CASE WHEN o.delivery_status = 'delivered' THEN 1 ELSE 0 END) AS delivered,
      SUM(CASE WHEN o.delivery_status IN ('failed','returned') THEN 1 ELSE 0 END) AS failed,
      COALESCE(SUM(o.delivery_fee), 0) AS fees,
      AVG(CASE WHEN o.delivery_status = 'delivered' THEN (julianday(o.delivered_at) - julianday(o.created_at)) * 1440 END) AS avg_min,
      SUM(CASE WHEN o.delivery_status = 'delivered' AND o.eta_minutes IS NOT NULL
               AND (julianday(o.delivered_at) - julianday(o.created_at)) * 1440 <= o.eta_minutes THEN 1 ELSE 0 END) AS on_time
    FROM orders o WHERE o.order_type = 'delivery' AND o.branch = ? AND date(o.created_at) >= ${since}
    GROUP BY o.zone ORDER BY orders DESC`).all(req.user.branch));
});

app.get('/api/drivers/stats', (req, res) => {
  const period = { day: 0, week: 6, month: 29 }[String(req.query.period)] ?? 0;
  const since = `date('now','localtime','-${period} days')`;
  const drivers = db.prepare('SELECT * FROM drivers WHERE branch = ? ORDER BY name').all(req.user.branch);
  const out = drivers.map(d => {
    const done = db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(o.total),0) AS value, COALESCE(SUM(o.delivery_fee),0) AS fees,
        AVG((julianday(o.delivered_at) - julianday(o.assigned_at)) * 1440) AS avg_min,
        SUM(CASE WHEN o.eta_minutes IS NOT NULL AND (julianday(o.delivered_at) - julianday(o.assigned_at)) * 1440 <= o.eta_minutes THEN 1 ELSE 0 END) AS on_time
      FROM orders o WHERE o.driver_id = ? AND o.delivery_status = 'delivered' AND date(o.delivered_at) >= ${since}`).get(d.id);
    const failed = db.prepare(`SELECT COUNT(*) AS n FROM orders o WHERE o.driver_id = ? AND o.delivery_status IN ('failed','returned') AND date(o.created_at) >= ${since}`).get(d.id);
    const cod = db.prepare(`SELECT COALESCE(SUM(p.amount),0) AS c FROM payments p JOIN orders o ON o.id = p.order_id
      WHERE o.driver_id = ? AND o.delivery_status = 'delivered' AND p.method = 'cash' AND date(o.delivered_at) >= ${since}`).get(d.id);
    const handed = db.prepare(`SELECT COALESCE(SUM(s.counted),0) AS c FROM driver_settlements s WHERE s.driver_id = ? AND date(s.created_at) >= ${since}`).get(d.id);
    const unsettled = db.prepare(`SELECT COALESCE(SUM(p.amount),0) AS c FROM payments p JOIN orders o ON o.id = p.order_id
      WHERE o.driver_id = ? AND o.delivery_status = 'delivered' AND p.method = 'cash' AND o.settled_at IS NULL`).get(d.id);
    return { driver: d, delivered: done.n, failed: failed.n, total_value: Math.round(done.value * 100) / 100, fees: Math.round(done.fees * 100) / 100,
      avg_delivery_min: done.avg_min != null ? Math.round(done.avg_min) : null, on_time_pct: done.n ? Math.round((done.on_time / done.n) * 100) : null,
      cod_collected: Math.round(cod.c * 100) / 100, handed_in: Math.round(handed.c * 100) / 100, balance_with_rider: Math.round(unsettled.c * 100) / 100 };
  });
  res.json(out);
});

// end-of-shift rider settlement: expected COD (unsettled delivered cash) vs counted.
// Recorded as its own ledger row; the sale itself is never re-posted, so no double counting.
app.post('/api/drivers/:id/settle', (req, res) => {
  if (!canPerm(req.user, ['delivery_manage'])) return res.status(403).json({ error: 'missing permission: delivery_manage' });
  const d = db.prepare('SELECT * FROM drivers WHERE id = ? AND branch = ?').get(Number(req.params.id), req.user.branch);
  if (!d) return res.status(404).json({ error: 'not found' });
  const counted = Number(req.body?.counted);
  if (!(counted >= 0)) return res.status(400).json({ error: 'counted required' });
  const due = db.prepare(`SELECT o.id, COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.order_id = o.id AND p.method = 'cash'),0) AS c
    FROM orders o WHERE o.driver_id = ? AND o.delivery_status = 'delivered' AND o.settled_at IS NULL`).all(d.id);
  if (!due.length) return res.status(409).json({ error: 'no delivered orders waiting for settlement' });
  const expected = Math.round(due.reduce((a, r) => a + r.c, 0) * 100) / 100;
  const variance = Math.round((counted - expected) * 100) / 100;
  const tx = db.transaction(() => {
    const r = db.prepare('INSERT INTO driver_settlements (driver_id, expected, counted, variance, orders_count, note, settled_by, branch) VALUES (?,?,?,?,?,?,?,?)')
      .run(d.id, expected, counted, variance, due.length, req.body?.note ? String(req.body.note).slice(0, 200) : null, req.user.name, req.user.branch);
    db.prepare("UPDATE orders SET settled_at = datetime('now','localtime') WHERE driver_id = ? AND delivery_status = 'delivered' AND settled_at IS NULL").run(d.id);
    return r.lastInsertRowid;
  });
  tx();
  audit(req, 'driver.settle', `${d.name} · expected ${expected} · counted ${counted} · ${variance >= 0 ? '+' : ''}${variance}`);
  res.json({ ok: true, expected, counted, variance, orders: due.length });
});

// ---------- printing (ESC/POS stations) ----------
app.get('/api/print/jobs', (req, res) => {
  if (!canPerm(req.user, ['settings_edit'])) return res.status(403).json({ error: 'missing permission: settings_edit' });
  res.json(db.prepare('SELECT id, station, kind, receipt_no, status, attempts, last_error, branch, created_at, sent_at FROM print_jobs ORDER BY id DESC LIMIT 50').all());
});

// v3.63: عدّاد الفشل الموحّد — كل تطبيق بيعرض آخر ساعة وأول 5 أخطاء بكودها
app.get('/api/failures', (req, res) => {
  // v3.66: الهب بيقرا العدّاد كمكالمة خدمة (مفتاح الجلسة في x-fh-service) — غير كده جلسة مستخدم
  const svc = String(req.headers['x-fh-service'] || '');
  const k = String(process.env.FH_SESSION_KEY || '');
  const keyOk = !!svc && k.length > 0 && svc.length === k.length && crypto.timingSafeEqual(Buffer.from(svc), Buffer.from(k));
  if (!req.user && !keyOk) return res.status(401).json({ error: 'login required' });
  res.json(failures.health(Number(req.query.minutes) || 60));
});

// v3.61: مشاكل الطباعة للكاشير (متخطاة/فاشلة) — التنبيه على الشاشة والعدّاد بيقروا من هنا
app.get('/api/print/warnings', (req, res) => {
  if (!hasAnyPerm(req.user, [['pos', 'view'], ['settings', 'view'], ['settings_edit']])) return res.status(403).json({ error: 'missing permission' });
  res.json(printWarnings(Number(req.query.minutes) || 60));
});

// v3.85: إعادة إرسال جماعية — كل التيكيتات اللي ما اطبعتش في آخر ساعة (نفس اللي العدّاد بيعدّها)
app.post('/api/print/retry', (req, res) => {
  if (!hasAnyPerm(req.user, [['pos', 'view'], ['settings', 'view'], ['settings_edit']])) return res.status(403).json({ error: 'missing permission' });
  const minutes = Math.min(1440, Math.max(1, Number((req.body || {}).minutes) || 60));
  const n = requeueFailed(minutes);
  audit(req, 'print.retry', String(n) + ' jobs');
  res.json({ ok: true, requeued: n, warnings: printWarnings(60) });
});

app.post('/api/print/jobs/:id/retry', (req, res) => {
  if (!canPerm(req.user, ['settings_edit'])) return res.status(403).json({ error: 'missing permission: settings_edit' });
  db.prepare("UPDATE print_jobs SET status='pending', attempts=0, last_error=NULL WHERE id=?").run(Number(req.params.id));
  dispatchPrint().catch(() => {});
  res.json({ ok: true });
});

app.post('/api/print/test/:station', (req, res) => {
  if (!canPerm(req.user, ['settings_edit'])) return res.status(403).json({ error: 'missing permission: settings_edit' });
  const st = String(req.params.station);
  if (!STATIONS.includes(st)) return res.status(400).json({ error: 'unknown station' });
  const id = enqueuePrint(st, 'test', null, testTicket(st), req.user.branch);
  if (!id) return res.status(400).json({ error: `no host configured for ${st}` });
  audit(req, 'print.test', st);
  res.status(201).json({ id });
});

// mark a bill as printed (browser print from the bills screen): bumps the
// per-order print counter; the cashier print button locks after the first one
app.post('/api/orders/:id/printed', (req, res) => {
  if (!hasAnyPerm(req.user, [['pos', 'view']])) return res.status(403).json({ error: 'missing permission' });
  const order = db.prepare('SELECT id, receipt_no, status, COALESCE(print_count,0) AS print_count FROM orders WHERE id = ?').get(Number(req.params.id));
  if (!order) return res.status(404).json({ error: 'not found' });
  if (!['paid', 'partially_returned', 'returned'].includes(order.status)) return res.json({ ok: true, print_count: order.print_count });
  const n = order.print_count + 1;
  db.prepare('UPDATE orders SET print_count = ? WHERE id = ?').run(n, order.id);
  audit(req, 'print.printed', `${order.receipt_no} · #${n}`);
  res.json({ ok: true, print_count: n });
});

// reprint a bill: byte-identical rebuild to the receipt station (+ stations).
// Paid bills are locked after the first print: reprinting them is admin-only
// (owner/admin/manager), needs a reason, and is audit-logged with a counter.
app.post('/api/orders/:id/reprint', (req, res) => {
  const order = loadOrder(Number(req.params.id));
  if (!order) return res.status(404).json({ error: 'not found' });
  if (floorBlocked(req, order.table_id)) return res.status(403).json({ error: FLOOR_ERR });
  const isPaidBill = ['paid', 'partially_returned', 'returned'].includes(order.status);
  let reason = '';
  if (isPaidBill) {
    if (!MANAGEMENT_ROLES.includes(req.user.role)) return res.status(403).json({ error: 'reprint is admin only' });
    reason = String((req.body || {}).reason || '').trim();
    if (!reason) return res.status(400).json({ error: 'reason required' });
    if (reason.length > 200) reason = reason.slice(0, 200);
  }
  const jobs = printOrder(order, allSettings(), req.user.branch_name || req.user.branch, req.user.id);
  // printing the check on an open table order marks the table مطبوعة (bill printed,
  // waiting to close); settle/void/move bring it back to free
  if (order.status === 'held' && order.table_id) {
    db.prepare("UPDATE tables_map SET status = 'bill' WHERE id = ? AND current_order_id = ?").run(order.table_id, order.id);
  }
  if (isPaidBill) {
    const n = (order.print_count || 0) + 1;
    db.prepare('UPDATE orders SET print_count = ? WHERE id = ?').run(n, order.id);
    audit(req, 'print.reprint', `${order.receipt_no} · ${reason} · #${n}`);
  } else {
    audit(req, 'print.reprint', `${order.receipt_no} · ${jobs.length} jobs`);
  }
  res.json({ ok: true, jobs, print_count: isPaidBill ? (order.print_count || 0) + 1 : (order.print_count || 0) });
});

// category -> print station (kitchen/bar) or a named kitchen printer, manager only
app.put('/api/categories/:id', (req, res) => {
  if (!canPerm(req.user, ['menu_edit'])) return res.status(403).json({ error: 'missing permission: menu_edit' });
  const { station, printer_id } = req.body || {};
  const cid = Number(req.params.id);
  if (station !== undefined) {
    if (!['kitchen', 'bar'].includes(station)) return res.status(400).json({ error: 'station must be kitchen or bar' });
    db.prepare('UPDATE categories SET station = ? WHERE id = ?').run(station, cid);
    audit(req, 'category.station', `${req.params.id} -> ${station}`);
  }
  if (printer_id !== undefined) {
    if (printer_id !== null) {
      const pr = db.prepare("SELECT id FROM printers WHERE id=? AND type='kitchen'").get(Number(printer_id));
      if (!pr) return res.status(400).json({ error: 'printer_id must be a kitchen printer' });
    }
    db.prepare('UPDATE categories SET printer_id = ? WHERE id = ?').run(printer_id === null ? null : Number(printer_id), cid);
    audit(req, 'category.printer', `${req.params.id} -> ${printer_id}`);
  }
  if (station === undefined && printer_id === undefined) return res.status(400).json({ error: 'station or printer_id required' });
  res.json(db.prepare('SELECT * FROM categories WHERE id = ?').get(cid));
});

// ---------- named printers (Settings > Printers) ----------
const HOST_RE = /^[A-Za-z0-9._-]{1,100}$/;
function cleanPrinter(b, partial) {
  const o = {};
  if (!partial || b.name !== undefined) { const n = String(b.name || '').trim(); if (!n || n.length > 60) return { error: 'name required (max 60)' }; o.name = n; }
  if (!partial || b.type !== undefined) { if (!PRINTER_TYPES.includes(b.type)) return { error: 'type must be receipt, kitchen or office' }; o.type = b.type; }
  if (!partial || b.host !== undefined) { const h = String(b.host || '').trim(); if (h && !HOST_RE.test(h)) return { error: 'bad IP or host name' }; o.host = h; }
  if (b.port !== undefined) { const pt = Number(b.port); if (!Number.isInteger(pt) || pt < 1 || pt > 65535) return { error: 'bad port' }; o.port = pt; }
  if (b.active !== undefined) o.active = b.active ? 1 : 0;
  if (b.branch !== undefined) o.branch = b.branch ? String(b.branch).slice(0, 60) : null;
  return { o };
}
app.get('/api/printers', (req, res) => {
  if (!hasAnyPerm(req.user, [['pos', 'view']]) && !canPerm(req.user, ['settings_edit'])) return res.status(403).json({ error: 'missing permission' });
  res.json(db.prepare('SELECT id, name, host, port, type, active, branch FROM printers ORDER BY type, name').all());
});
app.post('/api/printers', (req, res) => {
  if (!canPerm(req.user, ['settings_edit'])) return res.status(403).json({ error: 'missing permission: settings_edit' });
  const { o, error } = cleanPrinter(req.body || {}, false);
  if (error) return res.status(400).json({ error });
  if (o.type !== 'office' && !o.host) return res.status(400).json({ error: 'IP required for receipt and kitchen printers' });
  const r = db.prepare('INSERT INTO printers (name, host, port, type, active, branch) VALUES (?,?,?,?,?,?)').run(o.name, o.host || '', o.port || 9100, o.type, o.active === 0 ? 0 : 1, o.branch || null);
  audit(req, 'printer.add', `${o.name} (${o.type})`);
  res.status(201).json(db.prepare('SELECT id, name, host, port, type, active, branch FROM printers WHERE id=?').get(r.lastInsertRowid));
});
app.put('/api/printers/:id', (req, res) => {
  if (!canPerm(req.user, ['settings_edit'])) return res.status(403).json({ error: 'missing permission: settings_edit' });
  const id = Number(req.params.id);
  const cur = db.prepare('SELECT * FROM printers WHERE id=?').get(id);
  if (!cur) return res.status(404).json({ error: 'not found' });
  const { o, error } = cleanPrinter(req.body || {}, true);
  if (error) return res.status(400).json({ error });
  const m = { ...cur, ...o };
  if (m.type !== 'office' && !m.host) return res.status(400).json({ error: 'IP required for receipt and kitchen printers' });
  db.prepare('UPDATE printers SET name=?, host=?, port=?, type=?, active=?, branch=? WHERE id=?').run(m.name, m.host, m.port, m.type, m.active, m.branch, id);
  audit(req, 'printer.edit', `${id} ${m.name}`);
  res.json(db.prepare('SELECT id, name, host, port, type, active, branch FROM printers WHERE id=?').get(id));
});
app.delete('/api/printers/:id', (req, res) => {
  if (!canPerm(req.user, ['settings_edit'])) return res.status(403).json({ error: 'missing permission: settings_edit' });
  const id = Number(req.params.id);
  db.prepare('UPDATE categories SET printer_id = NULL WHERE printer_id = ?').run(id);
  db.prepare('UPDATE users SET receipt_printer_id = NULL WHERE receipt_printer_id = ?').run(id);
  db.prepare('DELETE FROM printers WHERE id=?').run(id);
  audit(req, 'printer.delete', String(id));
  res.json({ ok: true });
});
app.post('/api/printers/:id/test', (req, res) => {
  if (!canPerm(req.user, ['settings_edit'])) return res.status(403).json({ error: 'missing permission: settings_edit' });
  const pr = db.prepare('SELECT * FROM printers WHERE id=?').get(Number(req.params.id));
  if (!pr) return res.status(404).json({ error: 'not found' });
  if (pr.type === 'office') return res.status(400).json({ error: 'office printers print from the browser (reports and invoices), no test ticket' });
  const id = enqueuePrint('p:' + pr.id, 'test', null, testTicket(pr.name), req.user.branch);
  if (!id) return res.status(400).json({ error: 'printer is off or has no IP' });
  audit(req, 'print.test', pr.name);
  res.status(201).json({ id });
});
// which receipt printer a cashier uses (manager/owner)
app.put('/api/users/:id/receipt-printer', (req, res) => {
  if (!canPerm(req.user, ['settings_edit'])) return res.status(403).json({ error: 'missing permission: settings_edit' });
  const pid = req.body?.printer_id;
  if (pid !== null && pid !== undefined) { const pr = db.prepare("SELECT id FROM printers WHERE id=? AND type='receipt'").get(Number(pid)); if (!pr) return res.status(400).json({ error: 'printer_id must be a receipt printer' }); }
  const r = db.prepare('UPDATE users SET receipt_printer_id=? WHERE id=?').run(pid == null ? null : Number(pid), Number(req.params.id));
  if (!r.changes) return res.status(404).json({ error: 'not found' });
  audit(req, 'user.receipt_printer', `${req.params.id} -> ${pid}`);
  res.json({ ok: true });
});

// API 404: unknown /api routes get JSON, not the SPA (C11/C17 fix)
// warehouse feed (read-only, env-keyed): cashier-facing central availability
// Smart assistant: free keyword matching over live branch data (no external
// calls). Any signed-in user may ask; each topic enforces its own permission
// inside assistantAnswer and returns a polite refusal instead of data.
// Role-tailored topic chips: each role only ever receives the sample
// questions inside its own permission scope.
app.get('/api/assistant/topics', (req, res) => {
  res.json({ topics: assistantTopics(req.user, req.query.lang) });
});

app.post('/api/assistant/ask', (req, res) => {
  const { q } = req.body || {};
  if (typeof q !== 'string' || !q.trim()) return res.status(400).json({ error: 'empty question' });
  try {
    res.json(assistantAnswer(req.user, q.trim().slice(0, 300)));
  } catch (e) {
    res.status(500).json({ error: 'assistant failed' });
  }
});

app.get('/api/warehouse/stock', (req, res) => {
  if (!hasAnyPerm(req.user, [['pos', 'view'], ['inventory', 'view'], ['menu', 'view']])) return res.status(403).json({ error: 'missing permission' });
  const s = warehouseState();
  res.json({ linked: s.linked, reason: s.reason, checked_at: s.checked_at, demo: !!(s.data && s.data.demo), items: s.data?.items || [], total_value: s.data?.total_value ?? null }); // v3.58: demo كانت ثابتة true فالشاشة كانت بتكتب «بيانات تجريبية» دايمًا
});

// Owner-app traceability feed (read-only, machine-keyed). The user rule:
// every figure the owner app shows must open the REAL cashier record behind
// it, not just a look. The owner app holds the same key in its env
// (FH_FEED_KEY here); it picks the value. No session. Customer phone and
// address NEVER leave this DB, same rule as the FH events contract.
// Unset env → 503 (honest not-configured), bad key → 401, unknown record →
// 404. Read-only by construction: two GETs, no writes.
const FEED_KEY = process.env.FH_FEED_KEY || '';
const feedKeyOk = (req) => !!FEED_KEY && String(req.headers['x-fh-key'] || '') === FEED_KEY;
const stripPii = (o) => { if (o) { delete o.customer_phone; delete o.delivery_phone; delete o.delivery_address; } return o; };

app.get('/api/fh-feed/order/:receipt', (req, res) => {
  if (!FEED_KEY) return res.status(503).json({ error: 'feed not configured' });
  if (!feedKeyOk(req)) return res.status(401).json({ error: 'bad key' });
  const row = db.prepare('SELECT id FROM orders WHERE receipt_no = ?').get(String(req.params.receipt || ''));
  if (!row) return res.status(404).json({ error: 'not found' });
  const o = loadOrder(row.id);
  res.json({ found: true, source: 'cashier', order: stripPii(o) });
});

// the dispatched FH event behind an owner-app figure: payload + outbox state
app.get('/api/fh-feed/event/:eventId', (req, res) => {
  if (!FEED_KEY) return res.status(503).json({ error: 'feed not configured' });
  if (!feedKeyOk(req)) return res.status(401).json({ error: 'bad key' });
  const ev = db.prepare('SELECT event_id, ts, branch, order_id, status, payload, sent, attempts, last_error, sent_at FROM fh_events WHERE event_id = ?').get(String(req.params.eventId || ''));
  if (!ev) return res.status(404).json({ error: 'not found' });
  let payload = null; try { payload = JSON.parse(ev.payload); } catch { payload = null; }
  delete ev.payload;
  res.json({ found: true, source: 'cashier', event: { ...ev, payload } });
});

initTableQr(db);
const vapid = initPush(db);
const qrDeps = { audit, canPerm, rateCheck, orderingUrl: process.env.ORDERING_PUBLIC_URL || '', fhKey: process.env.FH_SHARED_KEY, notify: (branch, payload) => notifyBranch(db, vapid, branch, payload) };
mountTableQrPublic(app, db, qrDeps);
mountTableQr(app, db, qrDeps);
mountPush(app, db, vapid);
// Optional public-only port: point the tunnel / port-forward at THIS port so customers reach the table pages
// and nothing else (no login screen, no staff API, no app files).
if (process.env.TABLE_PUBLIC_PORT) {
  const pub = express();
  pub.disable('x-powered-by');
  if (process.env.TRUST_PROXY) pub.set('trust proxy', Number(process.env.TRUST_PROXY) || 1);
  pub.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('X-Frame-Options', 'DENY'); res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; form-action 'self'");
    next();
  });
  pub.use(express.json({ limit: '2kb' }));
  mountTableQrPublic(pub, db, qrDeps);
  pub.use((req, res) => res.status(404).type('text').send('not found'));
  pub.listen(Number(process.env.TABLE_PUBLIC_PORT), () => console.log(`Table QR public gateway on port ${process.env.TABLE_PUBLIC_PORT} (only /t/* is served)`));
}
app.use('/api', (req, res) => res.status(404).json({ error: 'not found' }));
// v2.57: مسارات كود السيرفر مايترجعش ليها صفحة التطبيق — 404 صريحة
app.use(['/shared', '/kit'], (req, res) => res.status(404).type('text/plain; charset=utf-8').send('not found'));
app.use(express.static(distDir, { setHeaders: (res, filePath) => {
  // hashed build assets + versioned font files: long immutable cache (speed check 18 fix)
  if (/[\\/]assets[\\/]|[\\/]fonts[\\/].*\.woff2$/.test(filePath)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  else res.setHeader('Cache-Control', 'no-cache'); // HTML, sw.js, manifest: always revalidate
} }));
  // v3.81: المسار اللي فيه امتداد ملف ومش موجود = 404 حقيقي، مش index.html.
  // قبل كده أي ملف شِل قديم بيتطلبه service worker كان بيرجع HTML بـ200،
  // والمتصفح يفشل في قراءته كـJS ويفضل على الشاشة البيضا من غير سبب ظاهر.
  app.get('*', (req, res) => {
    // القاعدة المشتركة (shared/http-fallback.cjs): ملف ناقص = 404 JSON، غير كده صفحة التطبيق
    if (!fb.allowPage(req.path, res, 'cashier')) return;
    return res.sendFile(path.join(distDir, 'index.html'));
  });
}



// floors for the dine-in layout (طاولات): default floor 1
try { db.exec('ALTER TABLE tables_map ADD COLUMN floor INTEGER NOT NULL DEFAULT 1'); } catch (e) { /* exists */ }
// one-time demo layout: spread the seeded tables over floors 1-3
if (!allSettings().mig_floors_v1) {
  db.exec('UPDATE tables_map SET floor = (id + 1) / 2');
  setSetting('mig_floors_v1', '1');
}
// error handler: never leak stack traces or file paths (C11/C17 fix)
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  try { failures.record('cashier', (err && err.code) || 'unhandled', (err && err.message) || err, (req && req.method) + ' ' + (req && req.url)); } catch (_) {}
  const status = err.status || (err.type === 'entity.parse.failed' ? 400 : err.type === 'entity.too.large' ? 413 : 500);
  if (status >= 500) console.error('server error:', err.message);
  res.status(status).json({ error: status === 400 ? 'bad request body' : status === 413 ? 'request too large' : 'server error' });
});
initPrintTables();
startDispatcher();
startContract12();
startPrintDispatcher();
if (FH_COST_URL) console.log(`FH events target: ${FH_COST_URL}`);
startWarehousePolling();
const mainServer = app.listen(PORT, () => console.log(`Nour El Bahr cashier (demo) running on http://localhost:${PORT}`));
mainServer.headersTimeout = 15000; mainServer.requestTimeout = 60000; mainServer.keepAliveTimeout = 5000; mainServer.maxHeadersCount = 60; // slow-client (slowloris) limits

