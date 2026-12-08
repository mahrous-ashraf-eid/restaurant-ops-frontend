// Nour El Bahr owner app - Node HTTP server + JSON API over the shared SQLite DB
const http = require('http');
const BS = require('../../shared/build-stamp.cjs');
const hr = require('../../shared/health-ready.cjs');
const M = require('../../shared/migrate.cjs');
const secureCookieFor = require('../../shared/cookie-secure.cjs').secureFor; // v3.53: Secure لما HTTPS بس
// v3.80: حالة البيانات التجريبية — المصدر: صفوف الجداول المحلية + حالة الكاشير اللي البيانات جاية منه
function fhDemoStatus() {
  const out = { demo: false, sources: {}, upstream: { cashier_demo: null }, note: 'demo = الأرقام المعروضة جاية من بيانات مزروعة في الكاشير' };
  const tabs = ['orders','order_items','expenses','employees','products','complaints'];
  for (const t of tabs) { try { out.sources[t] = db.prepare('select count(*) n from ' + t).get().n; } catch (e) { out.sources[t] = null; } }
  try {
    const c = new DatabaseSync(path.join(__dirname, '..', '..', 'data', 'cashier.db'), { readOnly: true });
    const m = c.prepare("select value v from settings where key='demo_mode'").get();
    const sn = c.prepare("select value v from settings where key='store_name_ar'").get();
    c.close();
    out.upstream.cashier_demo = m && m.v === '0' ? false : (m && m.v === '1' ? true : /نسخة تجريبية/.test(String((sn && sn.v) || '')));
  } catch (e) { out.upstream.cashier_demo = null; out.upstream.error = String(e.message).slice(0, 60); }
  out.demo = out.upstream.cashier_demo === true;
  return out;
}

const fs = require('fs');
const os = require('os');
const path = require('path');
const BUILD_ID_JSON = (() => { const r = BS.readStamp(path.join(__dirname, 'public')); return { build_id: r.stamp, build_reason: r.reason }; })();

const crypto = require('crypto');
const zlib = require('zlib');
const { DatabaseSync } = require('node:sqlite');

const { inspect, acquireLock, releaseLock } = require('./db-health');
const DB = process.env.OWNER_DB || path.join(__dirname, 'data', 'owner.db');
const DATA_DIR = path.dirname(DB); // desktop app keeps data in the user folder; default stays ./data
try { fs.mkdirSync(path.dirname(DB), { recursive: true }); } catch (e) { /* clean unzip has no data folder */ }
const SEED = path.join(__dirname, 'seed.js');
function runSeed(why) {
  console.log('seeding (' + why + ') ...');
  try { require('child_process').execFileSync(process.execPath, [SEED], { stdio: 'inherit' }); }
  catch (e) { console.error('seed failed:', e.message); }
}
// أول تشغيل: مفيش ملف أو ملف فاضي -> نجهّز القاعدة من data/base.db (مفيش بيانات تتفقد)
let info = inspect(DB);
if (info.state === 'missing' || info.state === 'empty') {
  runSeed('first run: no database yet');
  info = inspect(DB);
}
// تجديد بيانات العرض: بس لو القاعدة معلّمة ديمو (app_meta.demo=1) — تواريخ الديمو نسبية ليوم التهيئة.
// قاعدة فيها بيانات حقيقية عمرها ما بتتجدّد تلقائياً. DEMO_REFRESH=0 بيقفل التجديد خالص.
if (info.state === 'ready' && info.demo && !info.userData && process.env.DEMO_REFRESH !== '0') {
  try {
    const chk = new DatabaseSync(DB);
    const ms = new Date().setHours(0, 0, 0, 0);
    const row = chk.prepare('SELECT COUNT(*) c FROM orders WHERE created >= ?').get(ms);
    chk.close();
    if (!row || row.c === 0) { runSeed('demo data stale'); info = inspect(DB); }
  } catch (e) { console.error('demo freshness check failed:', e.message); }
}
// v3.93: قواعد الديمو القديمة اتزرعت من غير seeded — نعلّم صفوفها مرة واحدة، وإلا الفلاتر الحقيقية معطّلة.
if (info.state === 'ready' && info.demo) {
  try {
    const chk = new DatabaseSync(DB);
    const n = chk.prepare('UPDATE orders SET seeded=1 WHERE coalesce(seeded,0)=0').run();
    chk.close();
    if (n && n.changes) console.log('seeded backfill: marked', n.changes, 'demo orders');
  } catch (e) { console.error('seeded backfill failed:', e.message); }
}
// قاعدة ناقصة أو مش مقروءة: مفيش استبدال ولا تهيئة فوقها — نوقف برسالة واضحة والملف زي ما هو
if (info.state !== 'ready') {
  console.error('❌ قاعدة البيانات مش جاهزة (' + info.detail + ') — مفيش أي تغيير في الملف.');
  console.error('   الملف: ' + DB);
  console.error('   راجع الملف الأول. لو عايز تعيد التهيئة: npm run seed -- --force (بياخد نسخة احتياطية الأول).');
  process.exit(1);
}
// v2.29: التشغيل الحقيقي بيرفض يقوم على قاعدة فيها بيانات عرض.
// قاعدة العرض أرقامها مش أرقام شغل حقيقي، والتطبيق في وضع الإنتاج بياخد قرارات مالك على الأرقام دي.
if (info.demo && require('./security/prod-guard.cjs').isProduction()) {
  console.error('❌ مرفوض التشغيل في الوضع الحقيقي: قاعدة البيانات دي فيها بيانات عرض (معلّمة كديمو).');
  console.error('   الملف: ' + DB);
  console.error('   اعمل قاعدة ببياناتك الحقيقية الأول، أو شغّل التطبيق من غير NODE_ENV=production للعرض بس.');
  process.exit(1);
}
// قفل القاعدة: سيرفر واحد بس + ممنوع seed متزامن
const lk = acquireLock(DB, 'server');
if (!lk.ok) {
  console.error('❌ ' + lk.reason + ' — مفيش أي تغيير في الملف.');
  process.exit(5);
}
const dropLock = () => releaseLock(DB);process.on('exit', dropLock);
// v2.59: نبض القفل كل 30 ثانية — لو السيرفر اتعلّق أو اتقفل غلط، القفل بيتشال بعد 3 دقايق لوحده
try { const beat = setInterval(() => { try { require('./db-health').beatLock(DB, lk.token); } catch (e) {} }, 30000); if (beat.unref) beat.unref(); } catch (e) {}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) { try { process.on(sig, () => { dropLock(); process.exit(0); }); } catch (e) {} }
// demo kiosk: never force a PIN change after (re)seeding
// بعد التهيئة الأولى جدول المستخدمين بيتعمل بعدين في الملف، فغيابه هنا طبيعي ومش خطأ
try { const d2 = new DatabaseSync(DB); d2.prepare('UPDATE users SET must_change=0').run(); d2.close(); }
catch (e2) { if (!/no such table/i.test(e2.message)) console.error('pin unlock failed:', e2.message); }
let db = new DatabaseSync(DB);
// schema_migrations-baseline: الترحيل الأساسي لصفحة المالك (الأعمدة اتظبطت فوق)
try { M.run(db, 'owner', [{ v: 1, name: 'baseline-columns', up: () => {} }]); } catch (e) { console.error('[migrations] owner baseline: ' + (e && e.message)); process.exit(78); }
db.exec('PRAGMA journal_mode=WAL');

// فهارس الأداء على القاعدة التحليلية: بتتعمل مرة واحدة عند الإقلاع (IF NOT EXISTS) — كل استعلامات الداشبورد
// كانت بتعمل SCAN كامل على orders (بيانات سنين × فروع). الفهارس بتخلي فلاتر المدى والربط SEARCH.
try {
  db.exec(`CREATE INDEX IF NOT EXISTS ix_orders_created ON orders(created);
CREATE INDEX IF NOT EXISTS ix_orders_branch_created ON orders(branch_id, created);
CREATE INDEX IF NOT EXISTS ix_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS ix_order_items_order ON order_items(order_id);
CREATE INDEX IF NOT EXISTS ix_order_items_product ON order_items(product_id);
CREATE INDEX IF NOT EXISTS ix_expenses_date ON expenses(date);
CREATE INDEX IF NOT EXISTS ix_expenses_branch_date ON expenses(branch_id, date);
CREATE INDEX IF NOT EXISTS ix_attendance_date ON attendance(date);
CREATE INDEX IF NOT EXISTS ix_production_date ON production(date);
CREATE INDEX IF NOT EXISTS ix_quality_date ON quality_inspections(date);
CREATE INDEX IF NOT EXISTS ix_complaints_date ON complaints(date);`);
} catch (e) { console.error('index migration warning (القاعدة مش بتتأثر):', e.message); }


// سعر تحويل الدينار الكويتي بقى إعداد في الداتابيز (كان رقم مكتوب في الكود) — الافتراضي 150 لحد ما المالك يغيّره من الإعدادات
function fxRate() { try { const n = Number((db.prepare("SELECT v FROM app_settings WHERE k='fx_egp_per_kwd'").get() || {}).v); return Number.isFinite(n) && n > 0 ? n : 150; } catch (e) { return 150; } }
const pad = (n) => String(n).padStart(2, '0');
const localDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayStr = () => cairoToday();
// v3.44: الاسم الحقيقي لليوزر من مصدر واحد (مخزن مستخدمي الهب) — مفيش نسخة محلية لكل تطبيق
let HUB_DB_PATH = process.env.HUB_DB || path.resolve(__dirname, '..', '..', 'data', 'auth.db');
function hubUserName(username) {
  try {
    if (!fs.existsSync(HUB_DB_PATH)) return '';
    const h = new DatabaseSync(HUB_DB_PATH, { readOnly: true });
    const r = h.prepare('SELECT name FROM users WHERE username=? AND is_active=1').get(String(username));
    h.close();
    return r && r.name ? String(r.name) : '';
  } catch (e) { return ''; }
}
// v3.43: عدد الأيام اللي نطلبها من تطبيق التكاليف للفترة المختارة (0 = فترة مش مدعومة → البيانات المزروعة بتتعلن صريح)
function liveDaysFor(range) {
  if (!range) return 30;
  if (range.to !== todayStr()) return 0;
  const a = Date.parse(range.from + 'T00:00:00Z'), b = Date.parse(range.to + 'T00:00:00Z');
  if (!isFinite(a) || !isFinite(b) || b < a) return 0;
  const n = Math.round((b - a) / 86400000) + 1;
  return n >= 1 && n <= 62 ? n : 0;
}
const daysAgo = (n) => { const p = cairoToday().split('-').map(Number); return localDate(new Date(p[0], p[1] - 1, p[2] - n)); };
// epoch-ms start of a local date — الحدود كلها من lib/dates.js عشان مفيش نسختين بيتخالفوا
const { msStart, nextDayMs, msEnd, cairoDay, cairoToday, cairoNowLocal } = require('./lib/dates');
const rangeParam = (url) => {
  const f = url.searchParams.get('from'), t = url.searchParams.get('to');
  if (!f || !t || !/^\d{4}-\d{2}-\d{2}$/.test(f) || !/^\d{4}-\d{2}-\d{2}$/.test(t) || f > t) return null;
  return { from: f, to: t };
};

// --- auth: owner-only gate (random first-run password unless OWNER_PASSWORD env is set) ---
const SECRET_FILE = path.join(DATA_DIR, '.secret');
const SECRET = (() => { try { return fs.readFileSync(SECRET_FILE, 'utf8'); } catch (e) { const s = crypto.randomBytes(24).toString('hex'); fs.writeFileSync(SECRET_FILE, s, { mode: 0o600 }); return s; } })();
const FIRST_RUN = [];
const OWNER_PW_GEN = !process.env.OWNER_PASSWORD;
const OWNER_PASSWORD = process.env.OWNER_PASSWORD || crypto.randomBytes(9).toString('base64url'); // مفيش كلمة سر ثابتة: عشوائي أول تشغيل ويتكتب في ملف محلي
// production guard: refuses to start with demo or missing secrets (see security/prod-guard.cjs)
require('./security/prod-guard.cjs').guard([{ name: 'OWNER_PASSWORD', why: 'owner login' }, { name: 'OWNER_PIN', minLength: 4, why: 'owner PIN' }, { name: 'OWNER_API_KEY', why: 'cost feed key' }]);
const TOKEN = crypto.createHmac('sha256', SECRET).update('demo-owner-session').digest('hex');
// --- user accounts: username+password (scrypt), role permissions stored as data, audit log ---
db.exec(`CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, username TEXT UNIQUE, name TEXT, role TEXT, branch TEXT DEFAULT '', pass_hash TEXT, salt TEXT, must_change INTEGER DEFAULT 0, active INTEGER DEFAULT 1, created TEXT);
CREATE TABLE IF NOT EXISTS app_settings(k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS sessions(sid TEXT PRIMARY KEY, user_id INT, created INT, expires INT);
CREATE TABLE IF NOT EXISTS role_perms(role TEXT, feature TEXT, actions TEXT, PRIMARY KEY(role, feature));
CREATE TABLE IF NOT EXISTS audit_log(id INTEGER PRIMARY KEY, ts TEXT, username TEXT, action TEXT, details TEXT)`);
// migrate a users table copied from the customer app (no `name` column): preserve it as legacy and create ours
try {
  const cols = db.prepare('PRAGMA table_info(users)').all().map(c => c.name);
  if (cols.length && !cols.includes('name')) {
    db.exec('ALTER TABLE users RENAME TO users_legacy_customer');
    db.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY, username TEXT UNIQUE, name TEXT, role TEXT, branch TEXT DEFAULT '', pass_hash TEXT, salt TEXT, must_change INTEGER DEFAULT 0, active INTEGER DEFAULT 1, created TEXT)`);
  }
} catch (e) { /* fresh DB */ }
const READ_CACHE = new Map(), READ_CACHE_MS = 8000; // short cache for overview/orders; cleared on any write
const ROLE_META = {
  owner: { label: 'مالك' },
  admin: { label: 'محاسب/إدارة' },
  general_manager: { label: 'مدير عام (كل الفروع)' },
  branch_manager: { label: 'مدير فرع' },
  hr_manager: { label: 'مسؤول موارد بشرية' },
  viewer: { label: 'مشاهدة فقط' },
};
const FEATURES = ['overview', 'finance', 'costs', 'compare', 'orders', 'customers', 'alerts', 'hr', 'quality', 'production', 'inventory', 'menu', 'assistant', 'users'];
const FEATURE_LABELS = { overview: 'نظرة عامة', finance: 'الحسابات والمالية', costs: 'مراقبة التكاليف', compare: 'مقارنة الفروع', orders: 'الطلبات والتوصيل', alerts: 'التنبيهات', hr: 'الموارد البشرية', quality: 'الجودة', production: 'الإنتاج', inventory: 'المخزون والموردين', menu: 'قائمة الطعام والأسعار', customers: 'العملاء والموردون', assistant: 'المساعد الذكي', users: 'إدارة المستخدمين' };

const canAccess = (role, feature, action = 'view') => {
  if (role === 'owner') return true;
  const r = q1('SELECT actions FROM role_perms WHERE role=? AND feature=?', role, feature);
  return !!r && r.actions.split(/\s+/).includes(action);
};

// ---------- v2.24: سجل الميزات ----------
const { FEATURES: FEATURE_REGISTRY, BY_KEY: FEATURE_BY_KEY, featureOfPath } = require('./features.js');
try { db.exec('CREATE TABLE IF NOT EXISTS feature_flags (key TEXT PRIMARY KEY, enabled INTEGER NOT NULL, updated_at TEXT, updated_by TEXT)'); } catch (e) { /* exists */ }
const flagRow = k => q1('SELECT enabled FROM feature_flags WHERE key=?', k);
const featureOn = k => { const r = flagRow(k); return r ? Number(r.enabled) === 1 : true; };
const featureMap = () => Object.fromEntries(FEATURE_REGISTRY.map(f => [f.key, featureOn(f.key)]));
const topOnly = s => !!s && s.role === 'owner';  // شاشة الإعدادات للمالك بس، زي باقي الإعدادات

// ---------- v2.25: ربط التطبيقات ----------
const LINK = require('./links.js');
try { db.exec('CREATE TABLE IF NOT EXISTS app_links (app TEXT PRIMARY KEY, base_url TEXT NOT NULL, key TEXT NOT NULL, name TEXT, linked_at TEXT, linked_by TEXT)'); } catch (e) { /* exists */ }
const linkOf = app => q1('SELECT * FROM app_links WHERE app=?', app);
const linkRows = () => db.prepare('SELECT * FROM app_links').all();
// .env الأول (fallback للإنتاج) وبعده الربط من الشاشة
function linkEnv(app) { const k = LINK.BY_APP[app]; if (!k) return { url: '', key: '' }; const url = k.envUrl ? String(process.env[k.envUrl] || '').trim() : ''; const key = (k.envKey || []).map(n => String(process.env[n] || '').trim()).find(Boolean) || ''; return { url: LINK.norm(url), key }; }
function feedUrl(app) { const e = linkEnv(app); if (e.url) return e.url; const r = linkOf(app); return r ? LINK.norm(r.base_url) : ''; }
function feedKey(app) { const e = linkEnv(app); if (e.key) return e.key; const r = linkOf(app); return r ? r.key : ''; }
function applyLinks() {
  if (!process.env.COST_FEED_URL) { const u = feedUrl('cost'); if (u) COST_FEED = u; }
  if (!process.env.ACC_FEED_URL) { const u = feedUrl('accounts'); if (u) ACC_FEED = u; }
  const wk = feedKey('warehouse'); if (!process.env.WH_FEED_URL && feedUrl('warehouse')) WH_FEED = feedUrl('warehouse');
  WH_FEED_KEY = process.env.WH_FEED_KEY || wk || '';
  const ck = feedKey('cost');
  COST_LINK_KEY = ck || '';
  // v3.96 (R1): مفتاح المالك المسجّل في التكاليف كمصدر owner. المفتاح المشترك (FH_SHARED_KEY)
  // مبقاش مسجّل عند التكاليف من v3.87، فكل قراءة كانت بترجع 401 واللوحة تعرض داتا تجريبية
  // كأنها حقيقية (إيراد 0 وprofit30 سلبي ضخم). الترتيب: مفتاح المالك المسجّل ثم المشترك.
  FH_KEY = process.env.FH_FEED_KEY || process.env.COST_OWNER_KEY || process.env.FH_KEY || ck || '';
  COST_OWNER_KEY = process.env.COST_OWNER_KEY || ((!process.env.FH_KEY && ck) ? ck : COST_OWNER_KEY_BASE);
  const ak = feedKey('accounts'); ACC_FEED_KEY = process.env.ACC_FEED_KEY || ak || '';
}
// applyLinks() بتتنادى بعد ما قاعدة البيانات والاستعلامات يجهزوا (قبل listen)
// بيبني الحالة لكل تطبيق: متربط / مش متربط / مش شغال
async function linkStates() {
  const rows = Object.fromEntries(linkRows().map(r => [r.app, r]));
  return Promise.all(LINK.KNOWN.map(async (k) => {
    const env = linkEnv(k.app);
    const row = rows[k.app];
    const url = env.url || (row ? LINK.norm(row.base_url) : ('http://127.0.0.1:' + k.port));
    const out = { app: k.app, name_ar: k.name_ar, desc_ar: k.desc_ar, port: k.port, url, from_env: !!env.url, default_url: !env.url && !row, linked_at: row ? row.linked_at : null, linked_by: row ? row.linked_by : null, key_present: !!(env.key || (row && row.key)), state: 'unlinked', version: '', remote_name: '' };
    const p = await LINK.probe(url);
    if (!p.ok) { out.state = 'down'; out.error = p.error; return out; }
    out.version = p.version; out.remote_name = p.name_ar;
    if (!LINK.matchApp(k.app, p.app)) { out.state = 'down'; out.error = 'app_mismatch'; out.remote_name = p.name_ar + ' (' + p.app + ')'; return out; }
    out.state = out.key_present ? 'linked' : 'unlinked';
    return out;
  }));
}

const audit = (username, action, details) => db.prepare('INSERT INTO audit_log(ts,username,action,details) VALUES(?,?,?,?)').run(new Date().toISOString(), username || '', action, String(details || '').slice(0, 200));
// v2.20: alert thresholds and login/session limits are settings for the owner (top management), not numbers in code.
// Defaults = the old numbers. Floors for login/session live here in code (attempts >= 3, lock >= 5 min).
const SETTING_DEFS = {
  alert_stock_min: [10, 0, 100000, 'تنبيه المخزون: أقل من'], alert_quality_min: [80, 1, 100, 'تنبيه الجودة: أقل من (٪)'],
  alert_margin_min: [25, 1, 100, 'تنبيه هامش الربح: أقل من (٪)'], alert_variance_max: [50000, 1, 1e9, 'تنبيه فرق الجرد: أكبر من (جنيه)'],
  alert_waste_pct: [18, 1, 100, 'تنبيه الهالك: من (٪ من الإنتاج)'], alert_waste_min_made: [50, 1, 1e6, 'الهالك: أقل كمية إنتاج للتنبيه'],
  alert_drop_pct: [60, 1, 100, 'تنبيه هبوط المبيعات: أقل من (٪ من الأسبوع اللي قبله)'], alert_drop_min_prev: [50, 1, 1e6, 'الهبوط: أقل كمية في الأسبوع السابق'],
  alert_cogs_cov_pct: [90, 1, 100, 'تنبيه تغطية التكلفة: أقل من (٪)'],
  login_max_fails: [5, 3, 50, 'محاولات الدخول الغلط قبل القفل (مش أقل من 3)'], login_lock_min: [5, 5, 1440, 'مدة القفل بالدقايق (مش أقل من 5)'],
  session_hours: [12, 1, 168, 'مدة الجلسة بالساعات (الافتراضي 12، أقصى حد 168 = 7 أيام)'],
  fx_egp_per_kwd: [150, 1, 100000, 'سعر تحويل الدينار الكويتي: 1 د.ك = كام جنيه'],
  target_warn_band_pct: [3, 0, 50, 'هامش التحذير حول هدف التكلفة (نقاط مئوية)'],
  chart_max_factor: [1.6, 1, 5, 'أقصى مدى لمقياس الرسم مقارنة بالهدف (×)'],
};
function setting(k) {
  const d = SETTING_DEFS[k]; const r = db.prepare('SELECT v FROM app_settings WHERE k=?').get(k);
  const n = r ? Number(r.v) : NaN;
  return Number.isFinite(n) && n >= d[1] && n <= d[2] ? n : d[0];
}
// أول تعديل حقيقي من المستخدم = مفيش تجديد ديمو تلقائي بعد كده (حتى لو علامة demo لسه موجودة)
let userDataMarked = false;
const markUserData = () => {
  if (userDataMarked) return;
  userDataMarked = true;
  try { db.prepare("INSERT INTO app_meta(key,value) VALUES('user_data','1') ON CONFLICT(key) DO UPDATE SET value='1'").run(); } catch (e) {}
};
const getSession = (req) => {
  // developer shortcut that skips the login: never honoured in production (it would hand out the owner role to everyone)
  if (process.env.DEV_NO_AUTH === '1' && process.env.NODE_ENV !== 'production') { const all = ALL_BR(); return { user_id: 0, username: 'dev', name: 'مطوّر', role: 'owner', branch: '', branches: all.map(b => b.name), scope: { all: true, names: all.map(b => b.name), ids: all.map(b => b.id) }, must_change: 0 }; }
  const c = (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith('fh_owner_sess='));
  if (!c) return null;
  const row = q1('SELECT u.id user_id, u.username, u.name, u.role, u.branch, u.branches, u.must_change, u.employee_code FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.sid=? AND s.expires>? AND u.active=1', c.slice('fh_owner_sess='.length), Date.now());
  if (!row) return null;
  row.scope = userScope(row);
  row.tempNames = tempGrantBranches(row.employee_code); // v2.13: فروع الإعارة السارية (تشغيلي بس)
  row.branches = row.scope.names;
  row.branch = (!row.scope.all && row.scope.names.length === 1) ? row.scope.names[0] : '';
  return row;
};
const bidOf = (name) => (name ? (q1('SELECT id FROM branches WHERE name=?', name) || {}).id : null);
// v2.9: كل مستخدم مربوط بمجموعة فروع. '*' = كل الفروع (تعيين صريح من المالك). المالك/المدير العام = كل الفروع دايماً.
const PRIV_ROLES = ['owner'];   // v2.10: الإدارة العليا بقت مقيّدة بفروع زي المحاسب — المالك بس على كل الفروع
const ALL_BR = () => q('SELECT id,name FROM branches ORDER BY id');
function parseBranches(u) {
  const raw = String((u && u.branches) || '').trim();
  if (raw === '*') return '*';
  const list = raw ? raw.split(',').map(x => x.trim()).filter(Boolean) : [];
  const legacy = String((u && u.branch) || '').trim();
  if (legacy && !list.includes(legacy)) list.push(legacy);
  return list;
}
// v2.13: الوصول المؤقت — فرع الإعارة الساري للموظف (اسم الفرع، زي باقي التطبيق)
const nowLocal = cairoNowLocal; // توقيت القاهرة بالصيفي
function normGrantTs(v, endOfDay) {
  const s0 = String(v == null ? '' : v).trim();
  if (!s0) return null;
  const m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2})(?::(\d{2}))?)?$/.exec(s0);
  if (!m) return null;
  return m[1] + ' ' + (m[2] ? (m[2] + ':' + (m[3] || '00')) : (endOfDay ? '23:59:59' : '00:00:00'));
}
function tempGrantBranches(employeeCode) {
  if (!employeeCode) return [];
  const n = nowLocal();
  return q('SELECT DISTINCT branch FROM temp_grants WHERE employee_code=? AND status=? AND starts_at<=? AND ends_at>=?', String(employeeCode), 'active', n, n).map(r => r.branch);
}
function branchNameFrom(v) {
  const s0 = String(v == null ? '' : v).trim();
  if (!s0) return null;
  const byName = q1('SELECT name FROM branches WHERE name=?', s0);
  if (byName) return byName.name;
  const mapped = SLUG_BRANCH[s0.toLowerCase()] || SLUG_BRANCH[s0];
  if (mapped) { const b2 = q1('SELECT name FROM branches WHERE name=?', mapped); if (b2) return b2.name; }
  const ci = q1('SELECT name FROM branches WHERE lower(name)=lower(?)', s0);
  return ci ? ci.name : null;
}
function userScope(u) {
  const all = ALL_BR(), byName = {}; all.forEach(b => byName[b.name] = b.id);
  const p = parseBranches(u);
  if (PRIV_ROLES.includes(u && u.role) || p === '*') return { all: true, names: all.map(b => b.name), ids: all.map(b => b.id) };
  const names = p.filter(n => byName[n]);
  return { all: false, names, ids: names.map(n => byName[n]) };
}
// sel = null (كل الفروع) أو مصفوفة أسماء فروع — تُستخدم في بناة الـapi
function branchConds(sel) {
  if (!sel) return { all: true, ids: null, bidIn: null, bq: '', bidq: '' };
  const all = ALL_BR(), byName = {}; all.forEach(b => byName[b.name] = b.id);
  const ids = sel.map(n => byName[n]).filter(x => x !== undefined);
  if (!ids.length) return { all: false, ids: [], bidIn: '-1', bq: ' AND 1=0', bidq: ' AND 1=0' };
  return { all: false, ids, bidIn: ids.join(','), bq: ' AND b.id IN (' + ids.join(',') + ')', bidq: ' AND branch_id IN (' + ids.join(',') + ')' };
}
const selOf = (session) => (session && session.scope ? (session.scope.all ? null : session.scope.names) : null);
// v2.13: نطاق الشغل التشغيلي = الفروع المتعينة + فروع الإعارة السارية. بيستخدم في الطلبات والجودة والمخزون بس —
// المالية والمرتبات والهدف والموردين والعملاء بيفضلوا على الفروع المتعينة (selOf).
const opsNamesOf = (session) => {
  if (!session || !session.scope) return null;
  if (session.scope.all) return null;
  const names = session.scope.names.slice();
  for (const n of (session.tempNames || [])) if (!names.includes(n)) names.push(n);
  return names;
};
const selOpsOf = (session) => opsNamesOf(session);
// شرط SQL لدليل الموردين: المورد بيظهر بس للفروع المتعين عليها
const supCond = (ids) => (ids && ids.length ? ' AND s.id IN (SELECT supplier_id FROM supplier_branches WHERE branch_id IN (' + ids.join(',') + '))' : (ids ? ' AND 1=0' : ''));
// عزل الفروع: sel = null يعني كل الفروع، أو مصفوفة أسماء فروع
function scopeData(data, sel) {
  if (!sel || !data || typeof data !== 'object') return data;
  const cond = branchConds(sel), names = sel, ids = cond.ids || [];
  const inNames = (v) => v === undefined || v === null || v === '' || v === 'الكل' || names.includes(v);
  const inIds = (v) => v === undefined || v === null || ids.includes(v);
  if (data.branches) data.branches = data.branches.filter(b => names.includes(b.name));
  if (data.byBranch) data.byBranch = data.byBranch.filter(b => names.includes(b.name));
  ['revByBranch', 'expByBranch'].forEach(k => { if (Array.isArray(data[k])) data[k] = data[k].filter(b => names.includes(b.name)); });
  ['items', 'prodStock', 'po', 'value', 'low', 'lowProd', 'alerts', 'recent', 'zones'].forEach(k => {
    if (Array.isArray(data[k])) data[k] = data[k].filter(x => inNames(x.branch));
  });
  if (Array.isArray(data.employees)) data.employees = data.employees.filter(x => inNames(x.branch_name));
  if (Array.isArray(data.transfers)) data.transfers = data.transfers.filter(t => names.includes(t.from_branch) || names.includes(t.to_branch));
  ['products', 'offers', 'categories', 'promos', 'coupons'].forEach(k => {
    if (Array.isArray(data[k])) data[k] = data[k].filter(x => inIds(x.branch_id));
  });
  if (Array.isArray(data.payroll)) data.payroll = data.payroll.filter(p => inIds(p.branch_id));
  if (Array.isArray(data.att7)) data.att7 = data.att7.filter(p => inIds(p.branch_id));
  if (data.attToday) Object.keys(data.attToday).forEach(k => { if (!inIds(data.attToday[k].branch_id)) delete data.attToday[k]; });
  if (data.laborBlock && Array.isArray(data.laborBlock.by_branch)) {
    const AR2SLUG = { 'فرع ١': 'b1', 'فرع ٢': 'b2', 'فرع ٤': 'b3', 'فرع ٣': 'b4', 'فرع ٥': 'b5', 'فرع ٦': 'b6' };
    const slugs = names.map(n => AR2SLUG[n]).filter(Boolean);
    data.laborBlock.by_branch = data.laborBlock.by_branch.filter(x => slugs.includes(x.branch) || names.includes(x.branch));
  }
  if (data.deliveryFeed) ['by_zone', 'by_driver'].forEach(k => { if (Array.isArray(data.deliveryFeed[k])) data.deliveryFeed[k] = data.deliveryFeed[k].filter(x => inNames(x.branch)); });
  if (Array.isArray(data.daily)) data.daily = data.daily.filter(x => inNames(x.branch));
  ['inspections', 'complaints', 'topSelling', 'codPending', 'poOpen', 'ratings', 'avgByBranch', 'moves', 'variance', 'dayClose', 'byItem'].forEach(k => {
    if (Array.isArray(data[k])) data[k] = data[k].filter(x => { const bn = x.branch_name !== undefined ? x.branch_name : x.branch; return bn === undefined || bn === null || bn === '' || bn === 'الكل' || names.includes(bn); });
  });
  if (data.feed && Array.isArray(data.feed.branches)) data.feed.branches = data.feed.branches.filter(b => names.includes(b.branch_name || b.branch));
  return data;
}
const q = (sql, ...args) => db.prepare(sql).all(...args);
const q1 = (sql, ...args) => db.prepare(sql).get(...args);
M.addColumn(db, "orders", "cancel_reason", "TEXT");
M.addColumn(db, "orders", "seeded", "INTEGER DEFAULT 0");
// v2.9: مجموعة فروع لكل مستخدم + ترحيل آمن (الفرع القديم يصبح مجموعة من فرع واحد)
M.addColumn(db, "users", "branches", "TEXT DEFAULT ''");
// v2.13: جسر كود الموظف مع طاقم + الوصول المؤقت بين الفروع (إعارة/انتداب).
// users.employee_code مش مفتاح دخول ولا سر — مجرد ربط بكود الموظف في طاقم.
M.addColumn(db, "users", "employee_code", "TEXT");
// v2.28: ملح خاص بالرقم السري السريع، عشان تغيير كلمة السر ما يبوّظش الرقم السري
M.addColumn(db, "users", "pin_salt", "TEXT");
db.exec("CREATE UNIQUE INDEX IF NOT EXISTS ix_users_employee_code ON users(employee_code) WHERE employee_code IS NOT NULL");
db.exec(`CREATE TABLE IF NOT EXISTS temp_grants (
  event_id TEXT PRIMARY KEY, employee_code TEXT NOT NULL, branch TEXT NOT NULL,
  starts_at TEXT NOT NULL, ends_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','cancelled')),
  loan_id TEXT, source TEXT, demo INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), cancelled_at TEXT, cancel_event_id TEXT)`);
db.exec('CREATE INDEX IF NOT EXISTS ix_temp_grants_emp ON temp_grants(employee_code, status)');
try { db.prepare("UPDATE users SET branches=branch WHERE (branches IS NULL OR branches='') AND branch IS NOT NULL AND branch<>''").run(); } catch (e) {}
// v2.11: دليل الموردين بفرع (تعيين لكل فرع). ترحيل آمن مرة واحدة: كل مورد قديم على كل الفروع الحالية لحد ما المالك يضيّقه.
try { db.exec('CREATE TABLE IF NOT EXISTS supplier_branches(supplier_id INTEGER, branch_id INTEGER, PRIMARY KEY(supplier_id, branch_id))'); } catch (e) {}
try { if (!q1('SELECT COUNT(*) c FROM supplier_branches').c) db.exec('INSERT OR IGNORE INTO supplier_branches(supplier_id, branch_id) SELECT s.id, b.id FROM suppliers s CROSS JOIN branches b'); } catch (e) {}

if (!q1('SELECT 1 x FROM role_perms LIMIT 1')) {
  const ins = db.prepare('INSERT OR IGNORE INTO role_perms(role,feature,actions) VALUES(?,?,?)');
  const grant = (role, feats, actions) => feats.forEach(f => ins.run(role, f, actions));
  grant('admin', ['overview', 'finance', 'costs', 'compare', 'orders', 'alerts', 'hr', 'quality', 'production', 'inventory', 'menu'], 'view export');
  grant('branch_manager', ['orders', 'hr', 'inventory', 'alerts', 'menu'], 'view');
  grant('hr_manager', ['hr', 'overview', 'alerts'], 'view');
  grant('viewer', ['overview', 'alerts'], 'view');
}
if (!q1("SELECT 1 x FROM role_perms WHERE role='general_manager'")) { // general manager: sees every branch; the owner edits these in the roles tab
  const ins = db.prepare('INSERT OR IGNORE INTO role_perms(role,feature,actions) VALUES(?,?,?)');
  ['overview', 'compare', 'orders', 'customers', 'alerts', 'hr', 'quality', 'production', 'inventory', 'menu', 'costs'].forEach(f => ins.run('general_manager', f, 'view'));
}
const hashPass = (pw, salt) => crypto.scryptSync(String(pw), salt, 32).toString('hex');
// v2.9: تعيين فروع المستخدم — مصفوفة أسماء أو '*' لكل الفروع. المالك/المدير العام دايماً كل الفروع.
function branchInput(u, role) {
  const r = role || u.role;
  const raw = u.branches;
  const wantAll = raw === '*' || (Array.isArray(raw) && raw.includes('*'));
  const asked = Array.isArray(raw) ? raw.filter(x => typeof x === 'string' && x !== '*') : (u.branch ? [String(u.branch)] : []);
  const list = asked.filter(n => q1('SELECT 1 x FROM branches WHERE name=?', n));
  if (list.length !== asked.length) throw new Error('فرع غير موجود في القائمة');
  if (PRIV_ROLES.includes(r)) return { list, stored: '*' };
  if (wantAll) return { list, stored: '*' };
  if (!list.length) throw new Error('لازم تحدد فرع واحد على الأقل — مفيش حساب مقيّد من غير فروع');
  if (r === 'branch_manager' && list.length !== 1) throw new Error('مدير الفرع لازم يتحدد له فرع واحد');
  return { list, stored: list.join(',') };
}
function createUser(username, name, role, branch, pw, branches) {
  const salt = crypto.randomBytes(16).toString('hex');
  const brSet = branches !== undefined ? String(branches || '') : String(branch || '');
  // v2.28: pw = null معناها حساب من غير كلمة سر (أول تشغيل — المالك بيكتبها من الشاشة)
  db.prepare('INSERT INTO users(username,name,role,branch,branches,pass_hash,salt,must_change,active,created) VALUES(?,?,?,?,?,?,?,0,1,?)').run(username, name, role, branch || '', brSet, pw == null ? null : hashPass(pw, salt), salt, new Date().toISOString());
}
// v2.28: أول تشغيل من غير OWNER_PASSWORD = حساب بلا كلمة سر، والمالك بيكتبها من شاشة الإعداد. مفيش كلمة مولّدة ولا طباعة.
if (!q1('SELECT 1 x FROM users LIMIT 1')) { createUser('owner', 'المالك', 'owner', '', OWNER_PW_GEN ? null : OWNER_PASSWORD); }
// quick PIN login (kiosk-style): PIN identifies the active user; random first-run PIN unless OWNER_PIN env is set
M.addColumn(db, "users", "pin_hash", "TEXT");
const OWNER_PIN_GEN = !process.env.OWNER_PIN;
const OWNER_PIN = process.env.OWNER_PIN || String(crypto.randomInt(100000, 1000000)); // مفيش PIN ثابت
(function () {
  const o = q1("SELECT * FROM users WHERE username='owner' AND active=1"); if (!o) return;
  // v3.57: الرقم السري المطبوع في credentials.txt لازم يشتغل دايمًا (مسار الطوارئ لو الهب وقع).
  // قبل كده الهاش كان بيتكتب مرة واحدة بس، فأي قاعدة جاية من نسخة قديمة كان PINها غير اللي مطبوع.
  const want = process.env.OWNER_PIN ? String(process.env.OWNER_PIN) : '';
  if (want && (!o.pin_hash || String(o.pin_hash) !== String(hashPass(want, o.salt)))) {
    db.prepare('UPDATE users SET pin_hash=? WHERE id=?').run(hashPass(want, o.salt), o.id);
    return;
  }
  if (!o.pin_hash) { db.prepare('UPDATE users SET pin_hash=? WHERE id=?').run(hashPass(OWNER_PIN, o.salt), o.id); if (OWNER_PIN_GEN) FIRST_RUN.push('رقم سري سريع للمالك: ' + OWNER_PIN); }
})();
// v2.28: مفيش طباعة على الكونسول ولا ملف — أول تشغيل بيفتح على شاشة «اختار كلمة السر»
// v2.28: بتتحسب مع كل طلب — بعد الحفظ الجلسة بتكمل على طول من غير إعادة تشغيل.
// التهيئة مطلوبة بس لو مفيش كلمة سر بيئة، ومفيش علامة إعداد، والمالك فعلاً من غير كلمة سر
// (تنصيبة قديمة عندها كلمة سر بتفضل زي ما هي — مفيش إعادة تهيئة).
const ownerHasPw = () => { const o = q1("SELECT pass_hash FROM users WHERE username='owner' AND active=1"); return !!(o && o.pass_hash && String(o.pass_hash).length >= 32); };
const setupDone = () => !!q1("SELECT 1 x FROM app_settings WHERE k='owner_pw_set'");
const needsSetup = () => !process.env.OWNER_PASSWORD && !setupDone() && !ownerHasPw();
// v2.28: شاشة أول تشغيل من نفس الجهاز بس. أي طلب من الشبكة وهو غير مهيأ بيترفض (fail closed).
const isLoopback = (req) => { const a = String((req.socket && req.socket.remoteAddress) || ''); return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1'; };
// تنصيبة قديمة (فيها كلمة سر) بنعلّم عليها إن الإعداد خلص، عشان ما تتحولش لشاشة إعداد بعد الترقية
try { if (!process.env.OWNER_PASSWORD && !setupDone() && ownerHasPw()) db.prepare("INSERT INTO app_settings(k,v) VALUES('owner_pw_set','1') ON CONFLICT(k) DO NOTHING").run(); } catch (e) {}
function readJsonBody(req, cb) { let b = ''; req.on('data', (c) => { b += c; if (b.length > 8192) req.destroy(); }); req.on('end', () => { try { cb(JSON.parse(b || '{}')); } catch { cb(null); } }); }
const egp = (cur) => cur === 'KWD' ? fxRate() : 1;
const revEgp = (t = 'total') => `CASE WHEN b.currency='KWD' THEN o.${t}*${fxRate()} ELSE o.${t} END`;

let SHOW_DEMO_REQ = false; // v3.88: الافتراضي بيانات حقيقية بس — الكوكي بيتحدد من الزرار في الشاشة
const api = {
  '/api/demo/status': () => fhDemoStatus(),
  // v3.81: كروت بمصدرها وعلامة «مزروع» من البيانات نفسها (orders.seeded) مش من فلاج
  '/api/cards': (days = 30) => {
    const sinceMs = Date.now() - Math.max(1, Math.min(365, Number(days) || 30)) * 86400000; // created مخزّن بالمللي ثانية
    const cards = [];
    let brs = [];
    try { brs = db.prepare('select id, name from branches order by id').all(); } catch (e) { brs = []; }
    for (const b of brs) {
      const r = SHOW_DEMO_REQ
        ? db.prepare("select count(*) n, coalesce(sum(seeded),0) s from orders where branch_id=? and created >= ?").get(b.id, sinceMs)
        : db.prepare("select count(*) n, 0 s from orders where branch_id=? and created >= ? and coalesce(seeded,0)=0").get(b.id, sinceMs);
      cards.push({ label: 'طلبات جديدة — ' + b.name, value: r.n, source: 'orders', branch: b.name, has_seeded: (r.s || 0) > 0, seeded_rows: r.s || 0 });
    }
    const all = SHOW_DEMO_REQ
      ? db.prepare("select count(*) n, coalesce(sum(seeded),0) s from orders where created >= ?").get(sinceMs)
      : db.prepare("select count(*) n, 0 s from orders where created >= ? and coalesce(seeded,0)=0").get(sinceMs);
    cards.unshift({ label: 'طلبات جديدة (كل الفروع)', value: all.n, source: 'orders', has_seeded: (all.s || 0) > 0, seeded_rows: all.s || 0 });
    cards.unshift({ label: 'طلبات جديدة', value: all.n, source: 'orders', has_seeded: (all.s || 0) > 0, seeded_rows: all.s || 0 });
    return { days: Number(days) || 30, cards, rule: 'seeded=1 على صف الطلب وقت الزرع؛ أي صف مش عليه علامة = حقيقي' };
  },
  '/api/overview': (days = 30, range = null, branchName = null) => {
    const since = range ? range.from : daysAgo(days - 1), sinceMs = msStart(since), todayMs = msStart(todayStr());
    const { ids, bidIn, bq, bidq } = branchConds(branchName);
    const msTo = range ? msEnd(range.to) : null;
    const msQ = range ? ` AND o.created < ${msTo}` : '';
    const msQp = range ? ` AND created < ${msTo}` : '';
    const dtQ = range ? ` AND date <= '${range.to}'` : '';
    const pf = range ? Math.max(1, Math.round((msTo - sinceMs) / 86400000)) / 30 : 1;
    const today = todayStr();
    const k = q1(`SELECT
        SUM(CASE WHEN o.status='delivered' AND coalesce(o.seeded,0)=0 THEN ${revEgp()} ELSE 0 END) rev30,
        SUM(CASE WHEN o.status='delivered' AND coalesce(o.seeded,0)=0 THEN ${revEgp('cost')} ELSE 0 END) cost30,
        SUM(CASE WHEN o.status='delivered' AND coalesce(o.seeded,0)=0 THEN 1 ELSE 0 END) ord30,
        SUM(CASE WHEN o.status='delivered' AND coalesce(o.seeded,0)=0 AND o.created >= ${todayMs} THEN ${revEgp()} ELSE 0 END) revToday,
        SUM(CASE WHEN o.status='delivered' AND coalesce(o.seeded,0)=0 AND o.created >= ${todayMs} THEN 1 ELSE 0 END) ordToday,
        SUM(CASE WHEN o.status='cancelled' AND coalesce(o.seeded,0)=0 THEN 1 ELSE 0 END) cancelled30,
        SUM(CASE WHEN o.status IN ('new','confirmed','preparing','ready','out') THEN 1 ELSE 0 END) inProgress,
        SUM(CASE WHEN o.status='delivered' THEN o.seeded ELSE 0 END) seed_del30,
        SUM(CASE WHEN o.status='delivered' AND o.created >= ${todayMs} THEN o.seeded ELSE 0 END) seed_today_del,
        SUM(CASE WHEN o.status='cancelled' THEN o.seeded ELSE 0 END) seed_cancel30,
        SUM(CASE WHEN o.status='delivered' THEN 1 ELSE 0 END) seed_den30
      FROM orders o JOIN branches b ON b.id=o.branch_id WHERE o.created >= ?${msQ}${bq}`, sinceMs);
    // v3.92: الرقم الأساسي حقيقي بس — الديمو في خانة منفصلة عشان لوحة أول يوم ماتبانش كأنها شغل الفرع
    const kd = q1(`SELECT
        SUM(CASE WHEN o.status='delivered' AND coalesce(o.seeded,0)=1 THEN ${revEgp()} ELSE 0 END) rev30,
        SUM(CASE WHEN o.status='delivered' AND coalesce(o.seeded,0)=1 THEN ${revEgp('cost')} ELSE 0 END) cost30,
        SUM(CASE WHEN o.status='delivered' AND coalesce(o.seeded,0)=1 THEN 1 ELSE 0 END) ord30,
        SUM(CASE WHEN o.status='delivered' AND coalesce(o.seeded,0)=1 AND o.created >= ${todayMs} THEN ${revEgp()} ELSE 0 END) revToday,
        SUM(CASE WHEN o.status='delivered' AND coalesce(o.seeded,0)=1 AND o.created >= ${todayMs} THEN 1 ELSE 0 END) ordToday
      FROM orders o JOIN branches b ON b.id=o.branch_id WHERE o.created >= ?${msQ}${bq}`, sinceMs);
    const exp30 = q1(`SELECT SUM(CASE WHEN currency='KWD' THEN amount*${fxRate()} ELSE amount END) v FROM expenses WHERE date >= ?${dtQ}${bidq}`, since);
    const payroll30 = q1(`SELECT SUM(CASE WHEN currency='KWD' THEN salary*${fxRate()} ELSE salary END) v FROM employees WHERE status='نشط'${bidq}`);
    const quality = q1(`SELECT AVG(score) v FROM quality_inspections WHERE date >= ?${dtQ}${bidq}`, since);
    const rating = q1(`SELECT AVG(o.rating) v FROM orders o JOIN branches b ON b.id=o.branch_id WHERE o.rating IS NOT NULL AND o.created >= ?${range ? ` AND o.created < ${msTo}` : ''}${bq}`, sinceMs);
    const lowStock = q1(`SELECT COUNT(*) c FROM inventory_items WHERE qty < min_qty${bidq}`);
    const lowProd = q1(`SELECT COUNT(*) c FROM products WHERE stock < 10${bidq}`);
    const openComplaints = q1(`SELECT COUNT(*) c FROM complaints WHERE status != 'تم الحل'${bidq}`);
    const staffToday = q1(`SELECT COUNT(*) c FROM attendance a JOIN employees e ON e.id=a.employee_id WHERE a.date = ? AND a.status IN ('حاضر','متأخر')${ids ? ' AND e.branch_id IN (' + bidIn + ')' : ''}`, today);
    const staffTotal = q1(`SELECT COUNT(*) c FROM employees WHERE status='نشط'${bidq}`);
    // v3.93: رسوم اللوحة (daily/byBranch) حقيقية بس — صفوف الديمو في خانة منفصلة زي kpis
    const byBranch = q(`
      SELECT b.id, b.name, b.country, b.currency,
        SUM(CASE WHEN o.status='delivered' THEN o.total ELSE 0 END) revenue,
        SUM(CASE WHEN o.status='delivered' THEN o.cost ELSE 0 END) cost,
        SUM(CASE WHEN o.status='delivered' AND o.created >= ${todayMs} THEN o.total ELSE 0 END) revenue_today,
        SUM(CASE WHEN o.status='delivered' AND o.created >= ${todayMs} THEN 1 ELSE 0 END) orders_today,
        SUM(CASE WHEN o.status='delivered' THEN 1 ELSE 0 END) orders,
        SUM(CASE WHEN o.status IN ('new','confirmed','preparing','ready','out') THEN 1 ELSE 0 END) in_progress,
        AVG(o.rating) rating
      FROM branches b LEFT JOIN orders o ON o.branch_id=b.id AND o.created >= ?${msQ} AND coalesce(o.seeded,0)=0
      WHERE 1=1${bq} GROUP BY b.id ORDER BY revenue_today DESC`, sinceMs);
    const byBranchDemo = q(`
      SELECT b.id,
        SUM(CASE WHEN o.status='delivered' THEN o.total ELSE 0 END) revenue,
        SUM(CASE WHEN o.status='delivered' THEN o.cost ELSE 0 END) cost,
        SUM(CASE WHEN o.status='delivered' AND o.created >= ${todayMs} THEN o.total ELSE 0 END) revenue_today,
        SUM(CASE WHEN o.status='delivered' AND o.created >= ${todayMs} THEN 1 ELSE 0 END) orders_today,
        SUM(CASE WHEN o.status='delivered' THEN 1 ELSE 0 END) orders
      FROM orders o JOIN branches b ON b.id=o.branch_id
      WHERE coalesce(o.seeded,0)=1 AND o.created >= ?${msQ}${bq} GROUP BY b.id`, sinceMs);
    const daily = q(`
      SELECT date(o.created/1000,'unixepoch','localtime') d,
        SUM(CASE WHEN b.currency='KWD' THEN o.total*${fxRate()} ELSE o.total END) revenue, COUNT(*) orders
      FROM orders o JOIN branches b ON b.id=o.branch_id
      WHERE o.status='delivered' AND coalesce(o.seeded,0)=0 AND o.created >= ?${msQ}${bq} GROUP BY d ORDER BY d`, sinceMs);
    const dailyDemo = q(`
      SELECT date(o.created/1000,'unixepoch','localtime') d,
        SUM(CASE WHEN b.currency='KWD' THEN o.total*${fxRate()} ELSE o.total END) revenue, COUNT(*) orders
      FROM orders o JOIN branches b ON b.id=o.branch_id
      WHERE o.status='delivered' AND coalesce(o.seeded,0)=1 AND o.created >= ?${msQ}${bq} GROUP BY d ORDER BY d`, sinceMs);
    const topItems = q(`
      SELECT oi.name, c.name category, SUM(oi.qty) qty
      FROM order_items oi JOIN orders o ON o.id=oi.order_id JOIN branches b ON b.id=o.branch_id
      LEFT JOIN products p ON p.id=oi.product_id LEFT JOIN categories c ON c.id=p.cat_id
      WHERE o.status='delivered' AND o.created >= ?${msQ}${bq}
      GROUP BY oi.product_id ORDER BY qty DESC LIMIT 8`, sinceMs);
    const extra = q(`
      SELECT b.id,
        (SELECT AVG(score) FROM quality_inspections qi WHERE qi.branch_id=b.id AND qi.date >= '${since}'${range ? ` AND qi.date <= '${range.to}'` : ''}) quality,
        (SELECT COUNT(*) FROM inventory_items ii WHERE ii.branch_id=b.id AND ii.qty < ii.min_qty) low_stock,
        (SELECT COUNT(*) FROM products s WHERE s.branch_id=b.id AND s.stock < 10) low_products,
        (SELECT COUNT(*) FROM attendance a JOIN employees e ON e.id=a.employee_id WHERE e.branch_id=b.id AND a.date='${today}' AND a.status IN ('حاضر','متأخر')) staff_today,
        (SELECT COUNT(*) FROM employees e WHERE e.branch_id=b.id AND e.status='نشط') staff_total,
        (SELECT COUNT(*) FROM complaints c WHERE c.branch_id=b.id AND c.status != 'تم الحل') open_complaints
      FROM branches b`);
    const ex = {}; extra.forEach(r => ex[r.id] = r);
    byBranch.forEach(b => Object.assign(b, ex[b.id] || {}));
    const bdMap = {}; byBranchDemo.forEach(r => bdMap[r.id] = r);
    byBranch.forEach(b => {
      const d = bdMap[b.id];
      b.demo = d ? { revenue: d.revenue || 0, cost: d.cost || 0, revenue_today: d.revenue_today || 0, orders_today: d.orders_today || 0, orders: d.orders || 0 } : null;
      b.has_demo = !!(d && ((d.revenue || 0) || (d.orders || 0)));
    });
    const peakHours = q(`SELECT CAST(strftime('%H', o.created/1000,'unixepoch','localtime') AS INTEGER) h, COUNT(*) c
      FROM orders o JOIN branches b ON b.id=o.branch_id WHERE o.status='delivered' AND o.created >= ?${msQ}${bq} GROUP BY h ORDER BY h`, sinceMs);
    const coupons = q(`SELECT o.coupon, COUNT(*) c, SUM(o.discount) disc,
        SUM(CASE WHEN b.currency='KWD' THEN o.total*${fxRate()} ELSE o.total END) rev
      FROM orders o JOIN branches b ON b.id=o.branch_id
      WHERE o.coupon IS NOT NULL AND o.status='delivered' AND o.created >= ?${msQ}${bq} GROUP BY o.coupon`, sinceMs);
    // v3.84: الحقيقة في البيانات مش في فلاج — كل كارت يعرف هل جواه صفوف مزروعة (orders.seeded)
    const seedWin = q1(`SELECT COUNT(*) n, COALESCE(SUM(o.seeded),0) s FROM orders o JOIN branches b ON b.id=o.branch_id WHERE o.created >= ?${msQ}${bq}`, sinceMs);
    const seedToday = q1(`SELECT COUNT(*) n, COALESCE(SUM(o.seeded),0) s FROM orders o JOIN branches b ON b.id=o.branch_id WHERE o.created >= ${todayMs}${msQ}${bq}`);
    const seedWinS = seedWin.s || 0, seedTodayS = seedToday.s || 0;
    const seededInfo = {
      orders_total: seedWin.n || 0, orders_seeded: seedWinS,
      today_total: seedToday.n || 0, today_seeded: seedTodayS,
      revenue: seedWinS > 0, revenueToday: seedTodayS > 0,
      foodCost: seedWinS > 0, primeCost: seedWinS > 0, laborPct: seedWinS > 0,
      avgTicket: seedWinS > 0, orders: seedWinS > 0, cancelled: seedWinS > 0,
      payroll: false, source: 'orders.seeded'
    };
    return {
      peakHours, coupons,
      kpis: {
        demo: { revenue30: kd.rev30 || 0, revenueToday: kd.revToday || 0, orders30: kd.ord30 || 0, ordersToday: kd.ordToday || 0, cost30: kd.cost30 || 0, note: 'داتا مزروعة (ديمو) — مش شغل الفرع' },
        demoData: !!((kd.rev30 || 0) || (kd.ord30 || 0)),
        revenue30: k.rev30 || 0, cost30: k.cost30 || 0, orders30: k.ord30 || 0, cancelled30: k.cancelled30 || 0,
        revenueToday: k.revToday || 0, ordersToday: k.ordToday || 0, inProgress: k.inProgress || 0,
        revenueTodayLw: (q1(`SELECT SUM(CASE WHEN b.currency='KWD' THEN o.total*${fxRate()} ELSE o.total END) v FROM orders o JOIN branches b ON b.id=o.branch_id WHERE o.status='delivered' AND o.created >= ${msStart(daysAgo(7))} AND o.created < ${msStart(daysAgo(6))}${bq} AND CAST(strftime('%H', o.created/1000,'unixepoch','localtime') AS INTEGER) <= CAST(strftime('%H','now','localtime') AS INTEGER)`).v || 0),
        expenses30: (exp30.v || 0) + (payroll30.v || 0) * pf, payroll30: (payroll30.v || 0) * pf,
        profit30: (k.rev30 || 0) - (k.cost30 || 0) - (exp30.v || 0) - (payroll30.v || 0) * pf,
        qualityScore: quality.v || 0, avgRating: rating.v || 0,
        lowStock: lowStock.c, lowProducts: lowProd.c, openComplaints: openComplaints.c,
        staffToday: staffToday.c, staffTotal: staffTotal.c, egpPerKwd: fxRate(),
        seedDelivered30: k.seed_del30 || 0, seedTodayDelivered: k.seed_today_del || 0, seedCancelled30: k.seed_cancel30 || 0,
      },
      byBranch, daily, dailyDemo,
      demoDaily: dailyDemo, has_demo_daily: dailyDemo.some(r => (r.orders || 0) > 0),
      topItems,
      seeded: seededInfo,
      readiness: { demo_data: !!info.demo, real_run_ready: !info.demo },
    };
  },
  '/api/menu': () => ({
    branches: q('SELECT id, name, currency FROM branches ORDER BY id'),
    products: q(`SELECT p.*, c.name category, b.name branch_name, b.currency FROM products p LEFT JOIN categories c ON c.id=p.cat_id JOIN branches b ON b.id=p.branch_id ORDER BY p.branch_id, p.cat_id, p.id`),
    offers: q(`SELECT o.*, p.name product_name, b.name branch_name, b.currency FROM offers o JOIN products p ON p.id=o.product_id JOIN branches b ON b.id=o.branch_id WHERE o.active=1 ORDER BY o.branch_id, o.id`),
  }),
  '/api/menu-engineering': (days = 30, branchName = null) => {
    const since = daysAgo(days - 1), sinceMs = msStart(since);
    const { ids, bidIn, bq } = branchConds(branchName);
    const dayExpr = "date(o.created/1000,'unixepoch','localtime')";
    const rows = q(`SELECT oi.name name, SUM(oi.qty) qty, SUM(oi.qty*oi.price) rev, SUM(oi.qty*oi.cost) cost
      FROM order_items oi JOIN orders o ON o.id=oi.order_id JOIN branches b ON b.id=o.branch_id
      WHERE o.status='delivered' AND o.created >= ? AND oi.cost > 0${bq}
      GROUP BY oi.name HAVING qty > 0`, sinceMs);
    if (!rows.length) return { items: [], quadrants: {}, days };
    const totalQty = rows.reduce((x, r) => x + r.qty, 0);
    const totalRev = rows.reduce((x, r) => x + r.rev, 0);
    const totalCost = rows.reduce((x, r) => x + r.cost, 0);
    const avgPop = 1 / rows.length;
    const avgMargin = totalQty ? (totalRev - totalCost) / totalQty : 0;
    const trend = {};
    q(`SELECT oi.name name,
      SUM(CASE WHEN o.created >= ? THEN oi.qty ELSE 0 END) q7,
      SUM(CASE WHEN o.created < ? THEN oi.qty ELSE 0 END) qPrev
      FROM order_items oi JOIN orders o ON o.id=oi.order_id JOIN branches b ON b.id=o.branch_id
      WHERE o.status='delivered' AND o.created >= ?${bq} GROUP BY oi.name`, msStart(daysAgo(6)), msStart(daysAgo(6)), msStart(daysAgo(13)))
      .forEach(t => { trend[t.name] = t.qPrev > 0 ? (t.q7 - t.qPrev) / t.qPrev : null; });
    const items = rows.map(r => {
      const pop = totalQty ? r.qty / totalQty : 0;
      const margin = r.qty ? (r.rev - r.cost) / r.qty : 0;
      const hiPop = pop >= 0.7 * avgPop, hiMar = margin >= avgMargin;
      return { name: r.name, qty: r.qty, rev: Math.round(r.rev), margin: Math.round(margin), pop: +pop.toFixed(4),
        quadrant: hiPop && hiMar ? 'نجمة' : hiPop ? 'حصان' : hiMar ? 'لغز' : 'كلب',
        trend: trend[r.name] == null ? null : +trend[r.name].toFixed(2) };
    });
    const quadrants = {};
    items.forEach(it => { (quadrants[it.quadrant] = quadrants[it.quadrant] || []).push(it); });
    return { items, quadrants, days };
  },
  '/api/compare': (days = 30, range = null, branchName = null) => {
    const since = range ? range.from : daysAgo(days - 1), sinceMs = msStart(since);
    const msTo = range ? msEnd(range.to) : null;
    const msQ = range ? ` AND o.created < ${msTo}` : '';
    const dtQ = range ? ` AND date <= '${range.to}'` : '';
    const nDays = range ? Math.max(1, Math.round((msTo - sinceMs) / 86400000)) : 30;
    const { ids, bidIn, bq, bidq } = branchConds(branchName);
    return {
      branches: q(`SELECT b.id, b.name, b.currency,
          SUM(CASE WHEN o.status='delivered' THEN o.total ELSE 0 END)/${nDays}.0 rev_day,
          SUM(CASE WHEN o.status='delivered' THEN 1 ELSE 0 END)/${nDays}.0 ord_day,
          AVG(CASE WHEN o.status='delivered' THEN o.total END) aov,
          AVG(o.rating) rating
        FROM branches b LEFT JOIN orders o ON o.branch_id=b.id AND o.created >= ?${msQ} WHERE 1=1${bq} GROUP BY b.id ORDER BY rev_day DESC`, sinceMs),
      waste: q(`SELECT branch_id, SUM(qty_wasted)*100.0/SUM(qty_produced) waste_pct FROM production WHERE date >= ?${dtQ}${bidq} GROUP BY branch_id`, since),
      quality: q(`SELECT branch_id, AVG(score) score FROM quality_inspections WHERE date >= ?${dtQ}${bidq} GROUP BY branch_id`, since),
      payroll: q(`SELECT branch_id, SUM(salary) total, currency FROM employees WHERE status='نشط'${bidq} GROUP BY branch_id`),
      staff: q(`SELECT branch_id, COUNT(*) c FROM employees WHERE status='نشط'${bidq} GROUP BY branch_id`),
      revenue: q(`SELECT branch_id, SUM(CASE WHEN o.status='delivered' THEN o.total ELSE 0 END) rev, SUM(CASE WHEN o.status='delivered' THEN o.cost ELSE 0 END) cogs FROM branches b LEFT JOIN orders o ON o.branch_id=b.id AND o.created >= ? WHERE 1=1${bq} GROUP BY b.id`, sinceMs),
      // إيراد آخر 30 يوم لكل فرع: أساس نسبة العمالة (الرواتب شهرية، فمينفعش تتقسم على إيراد يوم واحد)
      rev30: q(`SELECT b.id branch_id, SUM(CASE WHEN o.status='delivered' THEN o.total ELSE 0 END) rev FROM branches b LEFT JOIN orders o ON o.branch_id=b.id AND o.created >= ? WHERE 1=1${bq} GROUP BY b.id`, msStart(daysAgo(29))),
    };
  },
  '/api/orders': (days = 30, range = null, branchName = null) => {
    const since = range ? range.from : daysAgo(days - 1), sinceMs = msStart(since);
    const msQ = range ? ` AND o.created < ${msEnd(range.to)}` : '';
    // branch users: every query below is limited to their branch in SQL (not only filtered afterwards)
    const oc = branchConds(branchName);
    const bo = oc.ids ? ` AND o.branch_id IN (${oc.bidIn})` : '', bb = oc.ids ? ` AND b.id IN (${oc.bidIn})` : '';
    const byBranch = q(`SELECT b.id, b.name, b.currency, o.mode,
        SUM(CASE WHEN o.status='delivered' THEN 1 ELSE 0 END) orders,
        SUM(CASE WHEN o.status='delivered' THEN o.total ELSE 0 END) revenue,
        SUM(CASE WHEN o.status='cancelled' THEN 1 ELSE 0 END) cancelled,
        SUM(CASE WHEN o.status='delivered' AND o.mode='delivery' THEN CASE WHEN b.currency='KWD' THEN o.fee*${fxRate()} ELSE o.fee END ELSE 0 END) fees_egp,
        AVG(CASE WHEN o.status='delivered' AND o.updated > o.created THEN (o.updated-o.created)/60000.0 END) avg_min
      FROM branches b LEFT JOIN orders o ON o.branch_id=b.id AND o.created >= ?${msQ}
      WHERE 1=1${bb}
      GROUP BY b.id, o.mode`, sinceMs).filter(r => r.orders || r.cancelled);
    const zones = q(`SELECT o.zone, COUNT(*) c,
        SUM(CASE WHEN b.currency='KWD' THEN o.fee*${fxRate()} ELSE o.fee END) fees_egp,
        SUM(CASE WHEN b.currency='KWD' THEN o.total*${fxRate()} ELSE o.total END) rev_egp
      FROM orders o JOIN branches b ON b.id=o.branch_id
      WHERE o.status='delivered' AND o.mode='delivery' AND o.created >= ?${msQ}${bo}
      GROUP BY o.zone ORDER BY c DESC LIMIT 10`, sinceMs);
    const daily = q(`SELECT date(o.created/1000,'unixepoch','localtime') d, o.mode, COUNT(*) c
      FROM orders o WHERE o.status='delivered' AND o.created >= ?${msQ}${bo} GROUP BY d, o.mode ORDER BY d`, sinceMs);
    const recent = q(`SELECT o.code, o.mode, o.zone, o.status, o.total, o.rating, b.name branch, b.currency,
        date(o.created/1000,'unixepoch','localtime') d,
        strftime('%H:%M', o.created/1000,'unixepoch','localtime') t,
        CASE WHEN o.status='delivered' AND o.updated > o.created THEN ROUND((o.updated-o.created)/60000.0) END prep_min
      FROM orders o JOIN branches b ON b.id=o.branch_id WHERE 1=1${bo} ORDER BY o.created DESC LIMIT 15`);
    const k = q1(`SELECT
        SUM(CASE WHEN o.status='delivered' AND o.mode='delivery' THEN 1 ELSE 0 END) del,
        SUM(CASE WHEN o.status='delivered' AND o.mode='pickup' THEN 1 ELSE 0 END) pick,
        SUM(CASE WHEN o.status='cancelled' THEN 1 ELSE 0 END) cancelled,
        COUNT(*) total,
        SUM(CASE WHEN o.status='delivered' AND o.mode='delivery' THEN CASE WHEN b.currency='KWD' THEN o.fee*${fxRate()} ELSE o.fee END ELSE 0 END) fees_egp,
        AVG(CASE WHEN o.status='delivered' AND o.mode='delivery' AND o.updated > o.created THEN (o.updated-o.created)/60000.0 END) avg_del_min,
        AVG(CASE WHEN o.status='delivered' AND o.mode='pickup' AND o.updated > o.created THEN (o.updated-o.created)/60000.0 END) avg_pick_min
      FROM orders o JOIN branches b ON b.id=o.branch_id WHERE o.created >= ?${msQ}${bo}`, sinceMs);
    const heatmap = q(`SELECT b.name branch, CAST(strftime('%H', o.created/1000,'unixepoch','localtime') AS INTEGER) h, COUNT(*) c
      FROM orders o JOIN branches b ON b.id=o.branch_id
      WHERE o.status='delivered' AND o.created >= ?${msQ}${bo} GROUP BY b.name, h`, sinceMs);
    return { byBranch, zones, daily, recent, kpis: k, heatmap };
  },
  '/api/hr': (days = 30, range = null) => {
    const today = todayStr();
    const branches = q('SELECT * FROM branches ORDER BY id');
    const employees = q('SELECT e.*, b.name branch_name FROM employees e JOIN branches b ON b.id=e.branch_id ORDER BY e.branch_id, e.role_ar');
    const attToday = {};
    q(`SELECT a.*, e.name_ar, e.role_ar, e.branch_id FROM attendance a JOIN employees e ON e.id=a.employee_id WHERE a.date = ?`, today)
      .forEach(a => attToday[a.employee_id] = a);
    const att7 = q(`SELECT e.branch_id, a.status, COUNT(*) c FROM attendance a JOIN employees e ON e.id=a.employee_id WHERE a.date >= ?${range ? ` AND a.date <= '${range.to}'` : ''} GROUP BY e.branch_id, a.status`, range ? range.from : daysAgo(6));
    const payroll = q(`SELECT e.branch_id, e.currency, SUM(e.salary) total, COUNT(*) headcount FROM employees e WHERE e.status='نشط' GROUP BY e.branch_id`);
    return { branches, employees, attToday, att7, payroll, today };
  },
  '/api/finance': (days = 30, range = null, branchName = null) => {
    const since = range ? range.from : daysAgo(days - 1), sinceMs = msStart(since);
    const msTo = range ? msEnd(range.to) : null;
    const msQ = range ? ` AND o.created < ${msTo}` : '';
    const dtQ = range ? ` AND date <= '${range.to}'` : '';
    const pf = range ? Math.max(1, Math.round((msTo - sinceMs) / 86400000)) / 30 : 1;
    const { ids, bidIn, bq, bidq } = branchConds(branchName);
    const revByBranch = q(`SELECT b.id, b.name, b.currency,
        SUM(CASE WHEN o.status='delivered' THEN o.total ELSE 0 END) revenue,
        SUM(CASE WHEN o.status='delivered' THEN o.cost ELSE 0 END) cogs
      FROM branches b LEFT JOIN orders o ON o.branch_id=b.id AND o.created >= ?${msQ} WHERE 1=1${bq} GROUP BY b.id`, sinceMs);
    const expByBranch = q(`SELECT branch_id, category, SUM(amount) total, currency FROM expenses WHERE date >= ?${dtQ}${bidq} GROUP BY branch_id, category`, since);
    const payroll = q(`SELECT branch_id, SUM(salary) total, currency FROM employees WHERE status='نشط'${bidq} GROUP BY branch_id`);
    if (pf !== 1) payroll.forEach(p => { p.total *= pf; });
    const daily = q(`SELECT date(o.created/1000,'unixepoch','localtime') d,
        SUM(CASE WHEN b.currency='KWD' THEN o.total*${fxRate()} ELSE o.total END) revenue,
        SUM(CASE WHEN b.currency='KWD' THEN o.cost*${fxRate()} ELSE o.cost END) cogs
      FROM orders o JOIN branches b ON b.id=o.branch_id WHERE o.status='delivered' AND o.created >= ?${msQ}${bq} GROUP BY d ORDER BY d`, sinceMs);
    const dailyExp = q(`SELECT date d, SUM(CASE WHEN currency='KWD' THEN amount*${fxRate()} ELSE amount END) exp
        FROM expenses WHERE date >= ?${dtQ}${bidq} GROUP BY date ORDER BY date`, since);
    const po = q(`SELECT p.*, s.name_ar supplier, b.name branch FROM purchase_orders p JOIN suppliers s ON s.id=p.supplier_id JOIN branches b ON b.id=p.branch_id WHERE 1=1${bq} ORDER BY p.date DESC LIMIT 12`);
    const catTotals = q(`SELECT category, SUM(CASE WHEN currency='KWD' THEN amount*${fxRate()} ELSE amount END) total FROM expenses WHERE date >= ?${dtQ}${bidq} GROUP BY category ORDER BY total DESC`, since);
    const payMix = q(`SELECT o.pay, COUNT(*) c, SUM(CASE WHEN b.currency='KWD' THEN o.total*${fxRate()} ELSE o.total END) total
      FROM orders o JOIN branches b ON b.id=o.branch_id WHERE o.status='delivered' AND o.created >= ?${msQ}${bq} GROUP BY o.pay ORDER BY total DESC`, sinceMs);
    return { revByBranch, expByBranch, payroll, daily, dailyExp, po, catTotals, payMix };
  },
  '/api/quality': (days = 30, range = null, branchName = null) => {
    const since = range ? range.from : daysAgo(days - 1), sinceMs = msStart(since);
    const msTo = range ? msEnd(range.to) : null;
    const dtQi = range ? ` AND qi.date <= '${range.to}'` : '';
    const dtQ = range ? ` AND date <= '${range.to}'` : '';
    const msQo = range ? ` AND o.created < ${msTo}` : '';
    const msQp = range ? ` AND created < ${msTo}` : '';
    const { ids, bidIn, bq, bidq } = branchConds(branchName);
    return {
      inspections: q(`SELECT qi.*, b.name branch FROM quality_inspections qi JOIN branches b ON b.id=qi.branch_id WHERE qi.date >= '${since}'${dtQi}${bq} ORDER BY qi.date DESC`),
      avgByBranch: q(`SELECT b.id, b.name, AVG(qi.score) avg_score, MAX(qi.score) max_score, MIN(qi.score) min_score, COUNT(*) n
        FROM quality_inspections qi JOIN branches b ON b.id=qi.branch_id WHERE qi.date >= '${since}'${dtQi}${bq} GROUP BY b.id ORDER BY avg_score DESC`),
      complaints: q(`SELECT c.*, b.name branch FROM complaints c JOIN branches b ON b.id=c.branch_id WHERE 1=1${bq} ORDER BY c.date DESC, c.status LIMIT 40`),
      compByType: q(`SELECT type, COUNT(*) c FROM complaints WHERE date >= ?${dtQ}${bidq} GROUP BY type ORDER BY c DESC`, since),
      compByStatus: q(`SELECT status, COUNT(*) c FROM complaints WHERE date >= ?${dtQ}${bidq} GROUP BY status`, since),
      ratings: q(`SELECT b.id, b.name, AVG(o.rating) avg_rating, COUNT(*) n FROM orders o JOIN branches b ON b.id=o.branch_id WHERE o.rating IS NOT NULL AND o.created >= ?${msQo}${bq} GROUP BY b.id ORDER BY avg_rating DESC`, sinceMs),
      ratingDist: q(`SELECT o.rating, COUNT(*) c FROM orders o JOIN branches b ON b.id=o.branch_id WHERE o.rating IS NOT NULL AND o.created >= ?${msQp}${bq} GROUP BY o.rating ORDER BY o.rating DESC`, sinceMs),
    };
  },
  '/api/production': (days = 30, range = null, branchName = null) => {
    const since = range ? range.from : daysAgo(days - 1);
    const dtQp = range ? ` AND p.date <= '${range.to}'` : '';
    const { ids, bidIn, bq } = branchConds(branchName);
    return {
      byBranch: q(`SELECT b.id, b.name, SUM(p.qty_produced) produced, SUM(p.qty_sold) sold, SUM(p.qty_wasted) wasted
        FROM production p JOIN branches b ON b.id=p.branch_id WHERE p.date >= ?${dtQp}${bq} GROUP BY b.id ORDER BY produced DESC`, since),
      byItem: q(`SELECT pr.name, c.name category, SUM(p.qty_produced) produced, SUM(p.qty_sold) sold, SUM(p.qty_wasted) wasted
        FROM production p JOIN products pr ON pr.id=p.product_id JOIN branches b ON b.id=p.branch_id LEFT JOIN categories c ON c.id=pr.cat_id
        WHERE p.date >= ?${dtQp}${bq} GROUP BY p.product_id ORDER BY produced DESC LIMIT 12`, since),
      dailyWaste: q(`SELECT p.date d, SUM(p.qty_produced) produced, SUM(p.qty_wasted) wasted
        FROM production p JOIN branches b ON b.id=p.branch_id WHERE p.date >= ?${dtQp}${bq} GROUP BY p.date ORDER BY p.date`, since),
      topSelling: q(`SELECT pr.name, b.name branch, SUM(p.qty_sold) sold FROM production p
        JOIN products pr ON pr.id=p.product_id JOIN branches b ON b.id=p.branch_id
        WHERE p.date >= ?${dtQp}${bq} GROUP BY p.branch_id, p.product_id ORDER BY sold DESC LIMIT 10`, since),
    };
  },
  '/api/inventory': (days = 30, range = null, branchName = null) => {
    const since = range ? range.from : daysAgo(29);
    const dtQp = range ? ` AND p.date <= '${range.to}'` : '';
    const { ids, bidIn, bq, bidq } = branchConds(branchName);
    const items = q(`SELECT i.*, b.name branch FROM inventory_items i JOIN branches b ON b.id=i.branch_id WHERE 1=1${bq} ORDER BY (i.qty*1.0/i.min_qty) ASC`);
    const prodStock = q(`SELECT p.stock, p.name, c.name category, b.name branch FROM products p LEFT JOIN categories c ON c.id=p.cat_id JOIN branches b ON b.id=p.branch_id WHERE p.active=1${bq} ORDER BY p.stock ASC LIMIT 40`);
    return {
      items, low: items.filter(i => i.qty < i.min_qty),
      prodStock, lowProd: prodStock.filter(s => s.stock < 10),
      suppliers: q('SELECT * FROM suppliers s WHERE 1=1' + supCond(ids) + ' ORDER BY rating DESC'),
      po: q(`SELECT p.*, s.name_ar supplier, b.name branch FROM purchase_orders p JOIN suppliers s ON s.id=p.supplier_id JOIN branches b ON b.id=p.branch_id WHERE p.date >= '${since}'${dtQp}${bq} ORDER BY p.date DESC LIMIT 25`),
      transfers: q(`SELECT t.*, f.name from_branch, t2.name to_branch FROM stock_transfers t JOIN branches f ON f.id=t.from_branch_id JOIN branches t2 ON t2.id=t.to_branch_id WHERE 1=1${ids ? ' AND (t.from_branch_id IN (' + bidIn + ') OR t.to_branch_id IN (' + bidIn + '))' : ''} ORDER BY t.date DESC LIMIT 15`),
      value: q(`SELECT b.name branch, b.currency, SUM(i.qty*i.unit_cost) total FROM inventory_items i JOIN branches b ON b.id=i.branch_id WHERE 1=1${bq} GROUP BY b.id`),
      byCat: q(`SELECT category, COUNT(*) items, SUM(CASE WHEN qty<min_qty THEN 1 ELSE 0 END) low FROM inventory_items i JOIN branches b ON b.id=i.branch_id WHERE 1=1${bq} GROUP BY category ORDER BY items DESC`),
    };
  },
};

// cost-control app integration: live feed when reachable, bundled demo sample otherwise
let COST_FEED = (process.env.COST_FEED_URL || 'http://localhost:3003').replace(/\/$/, '');
let COST_LINK_KEY = '';  // مفتاح الربط المخزّن في قاعدة المالك (لو مفيش OWNER_API_KEY في البيئة)
let COST_FEED_KEY = process.env.OWNER_API_KEY || '';
const COST_PASSWORD = process.env.COST_PASSWORD || '';
const feedHeaders = () => (COST_FEED_KEY ? { 'x-api-key': COST_FEED_KEY } : COST_LINK_KEY ? { 'x-fh-key': COST_LINK_KEY } : {});
const FEED_OPTS = (signal) => ({ signal, headers: feedHeaders() });
// cost-app quality feed (/api/quality) is session-protected (owner role); the owner app logs in once
// with COST_PASSWORD from env and reuses the session cookie. Never exposed to the browser.
let costSid = null, costSidAt = 0;
async function costSession() {
  if (costSid && Date.now() - costSidAt < 10 * 60 * 1000) return costSid;
  if (!COST_PASSWORD) return null;
  const r = await fetch(COST_FEED + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: COST_PASSWORD }), signal: AbortSignal.timeout(2500) });
  if (!r.ok) return null;
  const ck = (r.headers.get('set-cookie') || '').split(';')[0];
  if (!/^fh_owner_sess=[a-f0-9]+$/.test(ck)) return null;
  costSid = ck; costSidAt = Date.now();
  return costSid;
}
async function getQualityFeed(days) {
  try {
    const sid = await costSession();
    if (!sid) return { live: false };
    const r = await fetch(COST_FEED + '/api/quality?days=' + days, { headers: { cookie: sid }, signal: AbortSignal.timeout(2500) });
    if (r.status === 401) { costSid = null; return { live: false }; }
    if (!r.ok) throw new Error('quality HTTP ' + r.status);
    const q0 = await r.json();
    if (!q0 || typeof q0 !== 'object' || !q0.cold_chain) return { live: false };
    return { live: true, quality: q0 };
  } catch (e) { return { live: false, error: e.message }; }
}
// cost-app payroll feed (/api/payroll) is session-protected (owner/manager role); reuses the same
// session as the quality feed. Read-only here: employees and salaries are entered in the cost app;
// payroll.live stays false while only demo employees exist, so the UI keeps the demo badge.
async function getPayrollFeed(month) {
  try {
    const sid = await costSession();
    if (!sid) return { live: false };
    const r = await fetch(COST_FEED + '/api/payroll?month=' + month, { headers: { cookie: sid }, signal: AbortSignal.timeout(2500) });
    if (r.status === 401) { costSid = null; return { live: false }; }
    if (!r.ok) throw new Error('payroll HTTP ' + r.status);
    const p0 = await r.json();
    if (!p0 || typeof p0 !== 'object' || !Array.isArray(p0.employees) || !p0.totals || !Array.isArray(p0.by_branch)) return { live: false };
    return { live: true, payroll: p0 };
  } catch (e) { return { live: false, error: e.message }; }
}
// cost-app menu snapshot (/api/menu): the cashier is the menu master (contract v1.2). Read-only here;
// while no snapshot has been pushed (loaded:false) the owner keeps its local editable demo copy.
async function getMenuFeed() {
  try {
    const r = await fetch(COST_FEED + '/api/menu', { headers: { 'x-fh-key': FH_KEY }, signal: AbortSignal.timeout(2500) });
    if (!r.ok) throw new Error('menu HTTP ' + r.status);
    const m0 = await r.json();
    if (!m0 || typeof m0 !== 'object' || !m0.loaded || !Array.isArray(m0.items)) return { live: false };
    return { live: true, menu: m0 };
  } catch (e) { return { live: false, error: e.message }; }
}
// cost-app price alerts (/api/price-alerts, x-api-key): ingredient price moves with affected-dish margins.
async function getPriceAlerts() {
  try {
    const r = await fetch(COST_FEED + '/api/price-alerts', FEED_OPTS(AbortSignal.timeout(2500)));
    if (!r.ok) throw new Error('price-alerts HTTP ' + r.status);
    const a0 = await r.json();
    if (!Array.isArray(a0)) return { live: false };
    return { live: true, alerts: a0 };
  } catch (e) { return { live: false, error: e.message }; }
}
async function getCosts() {
  const readDemo = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'demo-feed', f), 'utf8'));
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 2500);
    const getJson = async (r) => { if (!r.ok) throw new Error('feed HTTP ' + r.status); return r.json(); };
    const [feed, variance] = await Promise.all([
      fetch(COST_FEED + '/api/owner-feed?from=' + daysAgo(29) + '&to=' + todayStr(), FEED_OPTS(ctrl.signal)).then(getJson),
      fetch(COST_FEED + '/api/variance?from=' + daysAgo(29) + '&to=' + todayStr(), FEED_OPTS(ctrl.signal)).then(getJson),
    ]);
    clearTimeout(t);
    const num = (v) => typeof v === 'number' && isFinite(v);
    if (!feed || !feed.totals || !Array.isArray(feed.branches) || !Array.isArray(variance)) throw new Error('feed shape invalid');
    // the producer must echo the requested period exactly (UTC day boundaries);
    // a silently substituted period is rejected so 30-day labels never show wrong dates
    if (!feed.period || feed.period.from !== daysAgo(29) || feed.period.to !== todayStr()) throw new Error('feed period mismatch');
    const t0 = feed.totals;
    if (!num(t0.purchases) || !num(t0.revenue) || !num(t0.gross_profit) || !num(t0.margin)) throw new Error('feed totals invalid');
    feed.branches.forEach(b => { if (!['EGP', 'KWD'].includes(b.cur) || !num(b.purchases) || !num(b.revenue) || !num(b.margin)) throw new Error('feed branch invalid'); });
    // feed.rate.egp_per_kwd no longer read (owner app uses its own constant; feed may omit it)
    if (t0.valuation !== undefined) {
      const v = t0.valuation;
      if (!v || typeof v.basis !== 'string' || !num(v.booked_rows) || !num(v.revalued_rows)) throw new Error('feed valuation invalid');
    }
    variance.forEach(v => { if (!v || typeof v.item !== 'string' || !num(v.variance) || !num(v.variance_cost)) throw new Error('variance row invalid'); });
    if (!Array.isArray(feed.low_stock)) feed.low_stock = [];
    if (!Array.isArray(feed.dishes)) feed.dishes = [];
    variance.forEach(v => { if (v.valuation !== undefined && typeof v.valuation !== 'string') throw new Error('variance valuation invalid'); });
    let priceAlerts = null;
    try { priceAlerts = await fetch(COST_FEED + '/api/price-alerts', FEED_OPTS(AbortSignal.timeout(2000))).then(r => r.ok ? r.json() : null); } catch (e) {}
    return { live: true, feed, variance, priceAlerts };
  } catch (e) {
    // لو تطبيق التكاليف مش متاح وملفات العرض مش موجودة: نرجّع بيانات فاضية بدل خطأ 500 في كل الشاشات
    try { return { live: false, feed: readDemo('owner-feed.json'), variance: readDemo('variance.json'), priceAlerts: null }; }
    catch (e2) { return { live: false, feed: { period: { from: daysAgo(29), to: todayStr() }, totals: { purchases: 0, revenue: 0, gross_profit: 0, margin: 0 }, branches: [], low_stock: [], dishes: [] }, variance: [], priceAlerts: null }; }
  }
}

// event-contract v1: owner app reads sales summaries from the cost-control app (system of record).
// X-FH-Key comes from env only - never sent to the browser or written to files.
let FH_KEY = process.env.FH_KEY || '';
// per-source owner key for cost management endpoints (targets); falls back to legacy key for reads
const KEY_FILE = path.join(DATA_DIR, 'cost-owner.key');
let COST_OWNER_KEY = process.env.COST_OWNER_KEY || (fs.existsSync(KEY_FILE) ? fs.readFileSync(KEY_FILE, 'utf8').trim() : '') || FH_KEY;
const COST_OWNER_KEY_BASE = COST_OWNER_KEY;
// accounts app feed (/api/feed/summary) - treasury/bank/drawer balances. Read-only; key from env only.
let ACC_FEED = (process.env.ACC_FEED_URL || 'http://localhost:4800').replace(/\/$/, '');
let ACC_FEED_KEY = process.env.ACC_FEED_KEY || '';
// central warehouse app integration (warehouse-0.1-demo contract): read-only feed, key from env
let WH_FEED = (process.env.WH_FEED_URL || '').replace(/\/$/, '');
let WH_FEED_KEY = process.env.WH_FEED_KEY || '';
let whCache = { at: 0, data: { live: false } };
async function getWarehouseFeed() {
  if (!WH_FEED || !WH_FEED_KEY) return { live: false };
  if (Date.now() - whCache.at < 60000) return whCache.data; // contract: poll at most once a minute
  try {
    const r = await fetch(WH_FEED + '/api/feed', { headers: { 'x-fh-key': WH_FEED_KEY }, signal: AbortSignal.timeout(2500) });
    if (!r.ok) throw new Error('warehouse HTTP ' + r.status);
    const w = await r.json();
    const num = (v) => typeof v === 'number' && isFinite(v);
    if (!w || !w.central || !num(w.central.total_value) || !Array.isArray(w.central.items)) throw new Error('warehouse feed invalid');
    if (!Array.isArray(w.alerts)) w.alerts = [];
    if (!w.month || typeof w.month !== 'object') w.month = {};
    if (!Array.isArray(w.month.purchases_by_supplier)) w.month.purchases_by_supplier = [];
    if (!Array.isArray(w.open_po)) w.open_po = [];
    if (!w.today || typeof w.today !== 'object') w.today = {};
    whCache = { at: Date.now(), data: { live: true, demo: w.demo === true, generated: w.generated || '', central: w.central, alerts: w.alerts, today: w.today, month: w.month, open_po: w.open_po } };
  } catch (e) { whCache = { at: Date.now(), data: { live: false } }; }
  return whCache.data;
}
async function getAccountsFeed() {
  if (!ACC_FEED_KEY) return { live: false };
  try {
    const r = await fetch(ACC_FEED + '/api/feed/summary', { headers: { 'x-fh-key': ACC_FEED_KEY }, signal: AbortSignal.timeout(2500) });
    if (!r.ok) throw new Error('accounts HTTP ' + r.status);
    const a = await r.json();
    if (!a || typeof a !== 'object' || typeof a.treasury !== 'number') return { live: false };
    return { live: true, accounts: a };
  } catch (e) { return { live: false }; }
}

// accounts movements feed (read-only machine key): journal, vouchers, cash flow, trial balance
const ACC_CATS = { 'voucher-receipt': 'سند قبض', 'voucher-payment': 'سند صرف', settlement: 'توريد تقفيل كاشير', other_in: 'إيراد آخر', repay: 'سداد سلفة', exp_maintenance: 'إصلاحات وصيانة', exp_admin: 'مصروفات إدارية', purchase_direct: 'شراء مباشر (بدون مخزن)', advance: 'سلفة', reimburse: 'تسوية مستحقات موظف', bank_deposit: 'إيداع في البنك', other_out: 'مصروف آخر' };
const ACC_ACCOUNTS = { treasury: 'الخزنة الرئيسية', bank: 'البنك' };
const accAccName = (a) => !a ? '—' : a.startsWith('drawer:') ? 'درج ' + (SLUG_BRANCH[a.slice(7)] || a.slice(7)) : (ACC_ACCOUNTS[a] || a);
let accMovCache = { key: '', at: 0, data: { live: false, rows: [] } };
async function getAccMovements(from, to) {
  if (!ACC_FEED_KEY) return { live: false, rows: [] };
  const ck = from + '|' + to;
  if (accMovCache.key === ck && Date.now() - accMovCache.at < 60000) return accMovCache.data;
  try {
    const r = await fetch(ACC_FEED + '/api/feed/movements?from=' + from + '&to=' + to, { headers: { 'x-fh-key': ACC_FEED_KEY }, signal: AbortSignal.timeout(3000) });
    if (!r.ok) throw new Error('accounts movements HTTP ' + r.status);
    const m = await r.json();
    if (!m || !Array.isArray(m.rows)) throw new Error('movements feed invalid');
    const rows = m.rows.map(x => ({ id: x.id, ts: Math.round(parseFloat(x.ts) || 0), kind: x.kind, account: x.account, to_account: x.to_account, amount: +x.amount || 0, category: x.category, cat_ar: ACC_CATS[x.category] || x.category || 'أخرى', branch: SLUG_BRANCH[x.branch] || x.branch || '', employee: x.employee, note: String(x.note || '').slice(0, 200), ref: x.ref }));
    accMovCache = { key: ck, at: Date.now(), data: { live: true, rows } };
  } catch (e) { accMovCache = { key: ck, at: Date.now(), data: { live: false, rows: [] } }; }
  return accMovCache.data;
}
function buildGL(mov, from, to) {
  if (!mov.live) return { live: false };
  const rows = mov.rows;
  const trial = {};
  rows.forEach(m => {
    if (m.kind === 'transfer') { trial[m.account] = (trial[m.account] || 0) - m.amount; if (m.to_account) trial[m.to_account] = (trial[m.to_account] || 0) + m.amount; }
    else if (m.kind === 'in') trial[m.account] = (trial[m.account] || 0) + m.amount;
    else if (m.kind === 'out') trial[m.account] = (trial[m.account] || 0) - m.amount;
  });
  const trialRows = Object.entries(trial).map(([a, v]) => ({ account: accAccName(a), net: Math.round(v * 100) / 100 })).sort((x, y) => Math.abs(y.net) - Math.abs(x.net));
  const days = {};
  rows.forEach(m => { const d = cairoDay(m.ts); days[d] = days[d] || { d, tin: 0, tout: 0 }; if (m.kind === 'in') days[d].tin += m.amount; else if (m.kind === 'out') days[d].tout += m.amount; });
  const cashflow = Object.values(days).sort((a, b) => a.d < b.d ? -1 : 1).map(x => ({ d: x.d, tin: Math.round(x.tin), tout: Math.round(x.tout), net: Math.round(x.tin - x.tout) }));
  const catIn = {}, catOut = {};
  rows.forEach(m => { if (m.kind === 'in') catIn[m.cat_ar] = (catIn[m.cat_ar] || 0) + m.amount; else if (m.kind === 'out') catOut[m.cat_ar] = (catOut[m.cat_ar] || 0) + m.amount; });
  const jline = (m) => ({ id: m.id, date: cairoDay(m.ts), kind: m.kind, account: accAccName(m.account), to_account: accAccName(m.to_account), amount: m.amount, category: ({ 'voucher-receipt': 'سند قبض', 'voucher-payment': 'سند صرف' })[m.cat_ar] || m.cat_ar, branch: m.branch, note: m.note });
  return { live: true, from, to,
    trial: trialRows,
    cashflow,
    catIn: Object.entries(catIn).map(([k, v]) => ({ label: k, value: Math.round(v) })).sort((a, b) => b.value - a.value),
    catOut: Object.entries(catOut).map(([k, v]) => ({ label: k, value: Math.round(v) })).sort((a, b) => b.value - a.value),
    journal: rows.slice(0, 80).map(jline),
    vouchersIn: rows.filter(m => m.kind === 'in').slice(0, 25).map(jline),
    vouchersOut: rows.filter(m => m.kind === 'out').slice(0, 25).map(jline) };
}
function customersData(from, to, branchSel) {
  const t0 = msStart(from), t1 = msEnd(to);
  const cids = branchConds(branchSel).ids;
  const ob = cids ? ' AND o.branch_id IN (' + (cids.join(',') || '-1') + ')' : '';
  const pb = cids ? ' AND p.branch_id IN (' + (cids.join(',') || '-1') + ')' : '';
  const rows = q(`SELECT o.phone, MAX(o.name) name, COUNT(*) n, SUM(o.total) total, MIN(o.created) first, MAX(o.created) last, COUNT(DISTINCT o.branch_id) branches
    FROM orders o WHERE o.phone IS NOT NULL AND o.phone != '' AND o.status NOT IN ('cancelled') AND o.created >= ? AND o.created < ?${ob} GROUP BY o.phone`, t0, t1);
  const total = rows.length;
  const repeat = rows.filter(r => r.n > 1).length;
  const spend = rows.reduce((s, r) => s + r.total, 0);
  const prev = q1("SELECT COUNT(DISTINCT o.phone) c FROM orders o WHERE o.phone IS NOT NULL AND o.phone != '' AND o.status NOT IN ('cancelled') AND o.created < ?" + ob, t0);
  const newCust = rows.filter(r => r.first >= t0).length;
  const top = rows.slice().sort((a, b) => b.total - a.total).slice(0, 15).map(r => ({ name: r.name || 'عميل', phone: r.phone, orders: r.n, total: Math.round(r.total), avg: Math.round(r.total / r.n), last: cairoDay(r.last) }));
  const suppliers = q(`SELECT s.id, s.name_ar name, s.category, s.country, s.rating,
      COUNT(p.id) pos, COALESCE(SUM(CASE WHEN p.currency='EGP' THEN p.total ELSE p.total * ${fxRate()} END),0) total_egp,
      SUM(CASE WHEN p.status='قيد التوريد' THEN 1 ELSE 0 END) open_pos, MAX(p.date) last_po
    FROM suppliers s LEFT JOIN purchase_orders p ON p.supplier_id = s.id AND 1=1${pb} WHERE 1=1${supCond(cids)} GROUP BY s.id ORDER BY total_egp DESC`);
  return { from, to, kpis: { total, repeat, repeatRate: total ? repeat / total : 0, avgSpend: total ? Math.round(spend / total) : 0, newCust, before: prev.c },
    top, suppliers,
    buckets: [ { label: 'طلب واحد', n: rows.filter(r => r.n === 1).length }, { label: '2-3 طلبات', n: rows.filter(r => r.n >= 2 && r.n <= 3).length }, { label: '4+ طلبات', n: rows.filter(r => r.n >= 4).length } ] };
}
async function getSummary(days, brSlug) {
  if (!FH_KEY) return { live: false };
  try {
    const r = await fetch(COST_FEED + '/api/summary?days=' + days + (brSlug ? '&branch=' + encodeURIComponent(brSlug) : ''), { headers: { 'x-fh-key': FH_KEY }, signal: AbortSignal.timeout(2500) });
    if (!r.ok) throw new Error('summary HTTP ' + r.status);
    const s = await r.json();
    const num = (v) => typeof v === 'number' && isFinite(v);
    // contract v1.1 shape: top-level totals, per-branch live flag, demo/real event counts
    if (!s || !num(s.revenue) || !num(s.cogs)) throw new Error('summary totals invalid');
    if (!Array.isArray(s.branches)) s.branches = [];
    s.branches.forEach(b => { if (!b || typeof b.branch !== 'string' || !num(b.revenue)) throw new Error('summary branch invalid'); });
    if (s.gross_profit_status != null && !['complete', 'incomplete', 'no_data'].includes(s.gross_profit_status)) throw new Error('gross_profit_status invalid');
    if (!Array.isArray(s.daily)) s.daily = [];
    s.daily.forEach(x => { if (!x || typeof x.date !== 'string' || !num(x.revenue)) throw new Error('summary daily invalid'); });
    const realEvents = num(s.real_events) ? s.real_events : (s.branches.some(b => b.live === true) ? 1 : 0);
    // contract v1.1 optional blocks: by_order_type {type:{orders,revenue,cogs,delivery_fees,demo_orders,real_orders,live}} and
    // new_vs_returning {new,returning,repeat_rate,demo_events,real_events,live} - counts only, never personal data
    if (s.by_order_type != null) {
      if (typeof s.by_order_type !== 'object' || Array.isArray(s.by_order_type)) throw new Error('by_order_type invalid');
      for (const [k, v] of Object.entries(s.by_order_type)) {
        if (!v || !num(v.orders) || !num(v.revenue) || !num(v.cogs)) throw new Error('by_order_type row invalid');
        s.by_order_type[k] = { orders: v.orders, revenue: v.revenue, cogs: v.cogs, delivery_fees: num(v.delivery_fees) ? v.delivery_fees : 0, live: v.live === true };
      }
    }
    if (s.labor != null) {
      const L = s.labor;
      // v3.44: تطبيق التكاليف بيرجّع labor.cost = null لما مفيش أحداث رواتب في الفترة (فترة قصيرة زي «اليوم»)
      // ومعاها complete:false و source:'none'. قبل كده كان الشرط بيرمي استثناء فيفشل المسار الحقيقي كله
      // ويرجع المزروع. null هنا معناه «مفيش بيانات رواتب» مش «بلوك غلط» — بنحولها 0 مع complete:false.
      if (!L || typeof L !== 'object') throw new Error('labor block invalid');
      if (L.cost != null && !num(L.cost)) throw new Error('labor block invalid');
      const toFrac = (v) => num(v) ? (v > 1.5 ? v / 100 : v) : null;
      s.labor = {
        cost: num(L.cost) ? L.cost : 0, hours: num(L.hours) ? L.hours : null, overtime_hours: num(L.overtime_hours) ? L.overtime_hours : null,
        labor_pct: toFrac(L.labor_pct_of_sales), prime_cost: num(L.prime_cost) ? L.prime_cost : null,
        prime_cost_pct: toFrac(L.prime_cost_pct), complete: L.complete === true,
        by_branch: Array.isArray(L.by_branch) ? L.by_branch.filter(b => b && typeof b.branch === 'string').map(b => ({ branch: b.branch, cost: num(b.cost) ? b.cost : 0, labor_pct: toFrac(b.labor_pct), revenue: num(b.revenue) ? b.revenue : null })) : [],
        daily: Array.isArray(L.daily) ? L.daily.filter(x => x && typeof x.date === 'string').map(x => ({ date: x.date, labor: num(x.labor) ? x.labor : 0, revenue: num(x.revenue) ? x.revenue : null })) : [],
      };
    }
    if (s.new_vs_returning != null) {
      const n = s.new_vs_returning;
      if (!n || !num(n.new) || !num(n.returning)) throw new Error('new_vs_returning invalid');
      s.new_vs_returning = { new: n.new, returning: n.returning, repeat_rate: num(n.repeat_rate) ? n.repeat_rate : null, live: n.live === true };
    }
    return { live: realEvents > 0, summary: s };
  } catch (e) { return { live: false, error: e.message }; }
}
// honesty panel: what each section of the app is actually showing right now.
// live = real cashier events through the cost app; demo = seeded sample data. Never mix silently.
function buildDataSources(live, s0, menuLive) {
  const cashLive = !!(live && s0 && Array.isArray(s0.day_close) && s0.day_close.some(d => d && d.cash_variance !== null && d.cash_variance !== undefined));
  const cashZ = !!(s0 && Array.isArray(s0.day_close) && s0.day_close.some(d => d && d.z_report_done));
  const salesNote = live ? 'من أحداث الكاشير عبر تطبيق التكاليف' : 'بيانات تجريبية - الكاشير لم يرسل أحداثًا حقيقية بعد';
  const rows = [
    { section: 'الإيرادات والطلبات', status: live ? 'live' : 'demo', note: salesNote },
    { section: 'تكلفة الأكل والهامش', status: live ? 'live' : 'demo', note: live ? 'محسوبة من أصناف الفواتير الحقيقية' : 'تجريبية' },
    { section: 'فرق الكاش (الورديات)', status: cashLive ? 'live' : 'demo', note: cashLive ? (cashZ ? 'من إقفالات اليوم/الورديات الحقيقية (Z) عبر تطبيق التكاليف' : 'من إقفال اليوم الحقيقي عبر تطبيق التكاليف — تقرير Z لسه مش مقفول') : 'بانتظار ربط ورديات الكاشير (X/Z)' },
    { section: 'الرواتب والحضور (HR)', status: s0 && s0.labor_live ? 'live' : 'demo', note: s0 && s0.labor_live ? 'الرواتب من تطبيق التكاليف (قراءة فقط، موظفون حقيقيون)' : 'قراءة فقط من تطبيق التكاليف - موظفون تجريبيون حتى إدخال الرواتب الحقيقية' },
    { section: 'الجودة والتفتيش', status: 'demo', note: 'تقارير تفتيش مزروعة - سلسلة التبريد قادمة من تطبيق التكاليف' },
    { section: 'المخزون والموردين', status: 'demo', note: 'بيانات مزروعة في تطبيق المالك' },
    { section: 'الكوبونات والعروض', status: 'demo', note: 'عروض مزروعة - الإدارة من تطبيق العملاء' },
    { section: 'قائمة الطعام والأسعار', status: menuLive ? 'live' : 'demo', note: menuLive ? 'المنيو الرئيسي من الكاشير عبر التكاليف (قراءة فقط)' : 'نسخة محلية مؤقتة - تنتظر لقطة المنيو من الكاشير (المصدر الوحيد)' },
  ];
  if (live && s0 && s0.by_order_type && Object.keys(s0.by_order_type).length)
    rows.splice(2, 0, { section: 'المبيعات حسب نوع الطلب', status: Object.values(s0.by_order_type).some(o => o.live) ? 'live' : 'demo', note: 'أنواع الطلبات من أحداث الكاشير v1.1' });
  if (live && s0 && s0.new_vs_returning)
    rows.splice(3, 0, { section: 'عملاء جدد ومتكررون', status: s0.new_vs_returning.live ? 'live' : 'demo', note: 'أعداد فقط - بدون بيانات شخصية' });
  if (live && s0 && s0.delivery)
    rows.splice(4, 0, { section: 'أداء التوصيل (مناطق وطيارون)', status: s0.delivery.live === false ? 'demo' : 'live', note: 'من أحداث الكاشير عبر التكاليف - أكواد طيارين فقط بدون بيانات شخصية' });
  return rows;
}
// contract slugs -> owner DB branch names (cashier covers the 4 Egyptian branches; Kuwait stays seeded)
const SLUG_BRANCH = { b1: 'فرع ١', b2: 'فرع ٢', b3: 'فرع ٤', 'b4': 'فرع ٣' };

const SEC_HEADERS = { 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'" };
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8' };
// login rate limiting: 5 failed attempts locks the IP for 5 minutes (in-memory)
const loginAttempts = new Map();
// lock length and attempts: settings login_lock_min / login_max_fails
// client address: behind N trusted reverse proxies the client is the Nth entry from the right of X-Forwarded-For (OWNER_TRUST_PROXY=N); otherwise the socket address
const TRUST_HOPS = Math.max(0, Math.min(5, Number(process.env.OWNER_TRUST_PROXY) || 0));
const clientIp = (req) => { if (TRUST_HOPS) { const l = String(req.headers['x-forwarded-for'] || '').split(',').map(x => x.trim()).filter(Boolean); if (l.length) return l[Math.max(0, l.length - TRUST_HOPS)]; } return req.socket.remoteAddress || 'unknown'; };
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
// failed logins are counted from the audit table, so the limit survives a restart and counts every IP together (PIN guessing from many addresses)
const FAIL_WINDOW_MS = 15 * 60 * 1000, FAIL_MAX_PER_USER = 20, FAIL_MAX_GLOBAL = 60;
const recentFails = (uname) => {
  const since = new Date(Date.now() - FAIL_WINDOW_MS).toISOString();
  const g = db.prepare("SELECT COUNT(*) n FROM audit_log WHERE action='login_failed' AND ts>?").get(since).n;
  const u = uname ? db.prepare("SELECT COUNT(*) n FROM audit_log WHERE action='login_failed' AND username=? AND ts>?").get(uname, since).n : 0;
  return { g, u };
};
// v2.13: استقبال أحداث الوصول المؤقت من طاقم. العقد: { event_id, action:'grant'|'cancel', employee_code, branch, starts_at, ends_at, loan_id, demo }
// المفتاح من TEMP_ACCESS_KEY (إجباري، مفيش قيمة افتراضية) وبيتقارن بزمن ثابت. مفيش أي تسجيل لقيمة المفتاح.
// كود الموظف: مجرد ربط حساب اللوحة بسجل الموظف في طاقم. مش سر ومش بديل لكلمة المرور.
function normEmpCode(v) {
  const c = String(v || '').trim();
  if (!c) return null;
  if (!/^[A-Za-z0-9_.-]{2,40}$/.test(c)) throw new Error('كود الموظف: 2-40 حرف إنجليزي أو أرقام');
  return c;
}

function handleTempAccess(req, res) {
  const send = (code, obj) => { res.writeHead(code, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
  const key = process.env.TEMP_ACCESS_KEY || '';
  if (!key || key === 'CHANGE_ME' || !safeEq(String(req.headers['x-fh-key'] || ''), key)) return send(401, { error: 'bad key' });
  let body = '';
  req.on('data', c => { body += c; if (body.length > 20000) { req.destroy(); } });
  req.on('end', () => {
    let b = {}; try { b = JSON.parse(body || '{}'); } catch (e) { return send(400, { error: 'bad json' }); }
    const eventId = String(b.event_id || '').trim().slice(0, 80);
    const action = String(b.action || '').trim();
    const code = String(b.employee_code || '').trim().slice(0, 40);
    const loanId = b.loan_id ? String(b.loan_id).trim().slice(0, 60) : null;
    if (!eventId || !code) return send(400, { error: 'event_id and employee_code required' });
    if (!['grant', 'cancel'].includes(action)) return send(400, { error: 'action must be grant or cancel' });
    const branchName = branchNameFrom(b.branch);
    if (!branchName) return send(400, { error: 'unknown branch' });
    if (q1('SELECT event_id FROM temp_grants WHERE event_id=? OR cancel_event_id=?', eventId, eventId)) return send(200, { ok: true, dedup: true, cancelled: 0 });
    if (action === 'grant') {
      const st = normGrantTs(b.starts_at, false), en = normGrantTs(b.ends_at, true);
      if (!st || !en || en <= st) return send(400, { error: 'bad dates' });
      const days = Math.round((Date.parse(en.replace(' ', 'T')) - Date.parse(st.replace(' ', 'T'))) / 864e5);
      // v2.19: قرار المالك — مفيش حد أقصى لمدة الإعارة. حد اختياري مقفول بمتغير بيئة السيرفر TEMP_ACCESS_MAX_DAYS (الافتراضي 0 = بلا حد، مالوش واجهة).
      const maxDays = Math.max(0, parseInt(process.env.TEMP_ACCESS_MAX_DAYS || '0', 10) || 0);
      if (!(days >= 0)) return send(400, { error: 'bad dates' });
      if (maxDays && days > maxDays) return send(422, { error: 'span over ' + maxDays + ' days', code: 'temp_too_long', max_days: maxDays });
      try {
        db.prepare("INSERT INTO temp_grants (event_id, employee_code, branch, starts_at, ends_at, status, loan_id, source, demo) VALUES (?,?,?,?,?,'active',?,?,?)")
          .run(eventId, code, branchName, st, en, loanId, 'taqum', b.demo === false ? 0 : 1);
      } catch (err) {
        if (String(err.message).includes('UNIQUE')) return send(200, { ok: true, dedup: true });
        return send(500, { error: 'insert failed' });
      }
      audit('machine', 'temp_access_grant', code + ' · ' + branchName + ' · ' + st + ' → ' + en + (loanId ? ' · loan ' + loanId : ''));
      try { READ_CACHE.clear(); } catch (e) {}
      return send(201, { ok: true, users_matched: q1('SELECT COUNT(*) c FROM users WHERE employee_code=?', code).c });
    }
    const now = nowLocal();
    const r = db.prepare("UPDATE temp_grants SET status='cancelled', cancelled_at=?, cancel_event_id=? WHERE employee_code=? AND branch=? AND status='active'" + (loanId ? ' AND loan_id=?' : ''))
      .run(...(loanId ? [now, eventId, code, branchName, loanId] : [now, eventId, code, branchName]));
    audit('machine', 'temp_access_cancel', code + ' · ' + branchName + ' · ' + r.changes + ' grant(s)');
    try { READ_CACHE.clear(); } catch (e) {}
    send(200, { ok: true, cancelled: r.changes });
  });
}

const ownerHandler = (req, res) => {
  const url = new URL(req.url, 'http://x');
  // v3.11: فحص CSRF موحّد (shared/csrf-guard.cjs) — كان نسخة محلية هنا ونسخة في طقم ونسخة في الأربعة التانيين
  if (require('../../shared/csrf-guard.cjs').checkWrite(req, res)) return;
  // v2.51: دخول موحّد من الهب
  if (req.method === 'POST' && url.pathname === '/api/sso') {
    const ss = req.sso;
    if (!ss) { res.writeHead(401, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8' }); return res.end(JSON.stringify({ ok: false, error: 'login_required' })); }
    const uname = String(ss.u || '').toLowerCase();
    const wantRole = require('../../shared/role-map.cjs')('owner', ss.r); // v3.55: الموديول نفسه دالة // v3.52: خريطة الأدوار الموحّدة — admin مبقاش general_manager
    let row = q1('SELECT * FROM users WHERE username=?', uname);
    if (!row) {
      const role = wantRole;
      const salt = crypto.randomBytes(8).toString('hex');
      db.prepare('INSERT INTO users(username,name,role,branch,pass_hash,salt,must_change,active) VALUES(?,?,?,?,?,?,0,1)')
        .run(uname, String(ss.n || uname), role, (Array.isArray(ss.br) && ss.br[0]) || '', hashPass('sso$' + crypto.randomBytes(20).toString('hex'), salt), salt);
      row = q1('SELECT * FROM users WHERE username=?', uname);
      audit(uname, 'sso_provision', role);
    } else if (!row.active) { res.writeHead(403, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8' }); return res.end(JSON.stringify({ ok: false, error: 'الحساب موقوف في تطبيق المالك — الإدارة هي اللي ترجّعه' })); }
    const sid = crypto.randomBytes(24).toString('hex');
    db.prepare('INSERT INTO sessions(sid,user_id,created,expires) VALUES(?,?,?,?)').run(sid, row.id, Date.now(), Date.now() + setting('session_hours') * 3600e3);
    res.writeHead(200, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Set-Cookie': `fh_owner_sess=${sid}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${setting('session_hours') * 3600}${secureCookieFor(req) ? '; Secure' : ''}` });
    return res.end(JSON.stringify({ ok: true }));
  }
  if (req.method === 'POST' && url.pathname === '/api/login') {
    const ip = clientIp(req);
    const rec = loginAttempts.get(ip);
    if (rec && rec.until && rec.until > Date.now()) {
      res.writeHead(429, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, locked: true }));
      return;
    }
    let body = '';
    req.on('data', c => { body += c; if (body.length > 4096) req.destroy(); });
    req.on('end', () => {
      try {
        const u = JSON.parse(body);
        let uname = String(u.username || 'owner').trim().toLowerCase();
        const rf = recentFails(uname);
        if (rf.u >= FAIL_MAX_PER_USER || rf.g >= FAIL_MAX_GLOBAL) { res.writeHead(429, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ ok: false, locked: true })); return; }
        let row;
        if (u.pin !== undefined) {
          const pin = String(u.pin || '');
          if (!/^\d{4,8}$/.test(pin)) { res.writeHead(400, SEC_HEADERS); res.end('{}'); return; }
          const cands = db.prepare('SELECT * FROM users WHERE active=1 AND pin_hash IS NOT NULL').all();
          row = cands.find(x => safeEq(x.pin_hash, hashPass(pin, x.pin_salt || x.salt))) || null;
          if (row) uname = row.username;
        } else {
          row = q1('SELECT * FROM users WHERE username=? AND active=1', uname);
        }
        if (row && (u.pin !== undefined || safeEq(row.pass_hash, hashPass(String(u.password || ''), row.salt)))) {
          // v2.9: لا يوجد حساب مقيّد بدون فروع — المالك لازم يعيّن فرع/فروع الأول
          const usc = userScope(row);
          if (!usc.all && !usc.names.length) {
            audit(uname, 'login_no_branch', 'حساب بدون تعيين فرع');
            res.writeHead(403, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ ok: false, noBranch: true, error: 'حسابك مش متعين على فرع — كلّم المالك يحدد فروعك' }));
            return;
          }
          loginAttempts.delete(ip);
          audit(uname, 'login', 'تسجيل دخول ناجح');
          const sid = crypto.randomBytes(24).toString('hex');
          db.prepare('INSERT INTO sessions(sid,user_id,created,expires) VALUES(?,?,?,?)').run(sid, row.id, Date.now(), Date.now() + setting('session_hours') * 3600e3);
          res.writeHead(200, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Set-Cookie': `fh_owner_sess=${sid}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${setting('session_hours') * 3600}${secureCookieFor(req) ? '; Secure' : ''}` });
          res.end(JSON.stringify({ ok: true, mustChange: !!row.must_change }));
        } else {
          audit(uname, 'login_failed', 'محاولة دخول فاشلة');
          const r2 = loginAttempts.get(ip) || { fails: 0, until: 0 };
          r2.fails++;
          if (r2.fails >= setting('login_max_fails')) { r2.until = Date.now() + setting('login_lock_min') * 60 * 1000; r2.fails = 0; }
          loginAttempts.set(ip, r2);
          res.writeHead(401, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: false }));
        }
      } catch (e) { res.writeHead(400, SEC_HEADERS); res.end('{}'); }
    });
    return;
  }
  // ---- v2.28: شاشة أول تشغيل (اختيار كلمة السر) ومساراتها، قبل أي جلسة ----
  if (url.pathname === '/api/setup/status' && req.method === 'GET') {
    if (!isLoopback(req)) { res.writeHead(403, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify({ ok: false, error: 'setup_local_only' })); return; }
    res.writeHead(200, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ ok: true, needs_setup: needsSetup() }));
    return;
  }
  if (url.pathname === '/api/setup/password' && req.method === 'POST') {
    // v2.28: الإعداد من نفس الجهاز بس — أي حد على الواي فاي ما يقدرش يبقى مالك
    if (!isLoopback(req)) { res.writeHead(403, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ ok: false, error: 'setup_local_only' })); return; }
    if (!needsSetup()) { res.writeHead(409, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ ok: false, error: 'الإعداد خلص خلاص' })); return; }
    readJsonBody(req, (u) => {
      const J2 = (code, obj) => { res.writeHead(code, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
      if (!u) return J2(400, { ok: false, error: 'طلب غير صالح' });
      const pw = String(u.password || ''), cf = String(u.confirm === undefined ? u.password : u.confirm), pin = String(u.pin || '');
      if (pw.length < 8) return J2(400, { ok: false, field: 'password', error: 'كلمة السر لازم 8 حروف أو أرقام على الأقل' });
      if (pw !== cf) return J2(400, { ok: false, field: 'confirm', error: 'التأكيد مش مطابق لكلمة السر' });
      if (['owner123', '12345678', 'password', '123456789', 'admin123'].includes(pw.toLowerCase())) return J2(400, { ok: false, field: 'password', error: 'كلمة السر دي معروفة وسهلة — اختار غيرها' });
      if (pin && !/^\d{4,8}$/.test(pin)) return J2(400, { ok: false, field: 'pin', error: 'الرقم السري من 4 لـ8 أرقام' });
      const row = q1("SELECT * FROM users WHERE username='owner' AND active=1");
      if (!row) return J2(500, { ok: false, error: 'حساب المالك مش موجود' });
      const salt = crypto.randomBytes(16).toString('hex');
      // v2.28: التهيئة مرة واحدة وبشكل ذري — العلامة بتتحجز الأول في نفس المعاملة، فلو اتنين ضغطوا في نفس اللحظة واحد بس ينجح
      let claimed = false;
      try {
        db.exec('BEGIN IMMEDIATE');
        db.prepare("INSERT INTO app_settings(k,v) VALUES('owner_pw_set','1')").run();
        db.prepare('UPDATE users SET pass_hash=?, salt=?, must_change=0 WHERE id=?').run(hashPass(pw, salt), salt, row.id);
        if (pin) db.prepare('UPDATE users SET pin_hash=?, pin_salt=? WHERE id=?').run(hashPass(pin, salt), salt, row.id);
        db.exec('COMMIT');
        claimed = true;
      } catch (e) { try { db.exec('ROLLBACK'); } catch (e2) {} }
      if (!claimed) return J2(409, { ok: false, error: 'الإعداد خلص خلاص' });
      audit('owner', 'setup_password', 'كلمة السر اتظبطت من شاشة أول تشغيل' + (pin ? ' + رقم سري سريع' : ''));
      const sid = crypto.randomBytes(24).toString('hex');
      db.prepare('INSERT INTO sessions(sid,user_id,created,expires) VALUES(?,?,?,?)').run(sid, row.id, Date.now(), Date.now() + setting('session_hours') * 3600e3);
      res.writeHead(200, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Set-Cookie': `fh_owner_sess=${sid}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${setting('session_hours') * 3600}${secureCookieFor(req) ? '; Secure' : ''}` });
      res.end(JSON.stringify({ ok: true }));
    });
    return;
  }
  // صفحة الإعداد نفسها لازم تفتح من غير جلسة
  // v2.28: وهو غير مهيأ، أي طلب من الشبكة يترفض تماماً (fail closed) — مش يتفتح على شاشة الإعداد
  if (needsSetup() && !isLoopback(req)) {
    if (url.pathname.startsWith('/api/')) { res.writeHead(403, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ ok: false, error: 'setup_local_only' })); return; }
    res.writeHead(403, { ...SEC_HEADERS, 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><title>التطبيق لسه مش مهيأ</title><body style="font-family:sans-serif;padding:40px;text-align:center"><h2>التطبيق لسه مش مهيأ</h2><p>الإعداد الأولي بيتعمل من نفس الجهاز اللي عليه التطبيق.</p></body></html>');
    return;
  }
  if (url.pathname === '/setup.html' || url.pathname === '/setup.js') {
    // الشاشة نفسها من نفس الجهاز بس
    if (!isLoopback(req)) { res.writeHead(403, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ ok: false, error: 'setup_local_only' })); return; }
  }
  else if (needsSetup()) {
    if (url.pathname.startsWith('/api/')) { res.writeHead(409, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ error: 'setup_required' })); return; }
    if (url.pathname === '/' || url.pathname === '/index.html' || url.pathname === '/login.html') { res.writeHead(302, { ...SEC_HEADERS, Location: '/setup.html' }); res.end(); return; }
  }

  // v2.13: وصول مؤقت من طاقم — ماكينة، X-FH-Key صارم، بدون جلسة مستخدم. المفتاح مش بيتسجل في أي لوج.
  if (req.method === 'POST' && url.pathname === '/api/events/temp-access') { handleTempAccess(req, res); return; }
  // v3.44: نقطة داخلية للتطبيقات التانية (بمفتاح مشترك) — نفس رقم «إيراد اليوم» اللي المالك بيعرضه
  if (url.pathname === '/api/internal/sales-today') {
    const key = req.headers['x-fh-key'] || url.searchParams.get('key') || '';
    if (!FH_KEY || key !== FH_KEY) { res.writeHead(401, SEC_HEADERS); res.end(JSON.stringify({ error: 'unauthorized' })); return; }
    const slug = String(url.searchParams.get('branch') || '');
    const t = todayStr();
    getSummary(1, slug).then(s => {
      res.writeHead(200, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      if (!s.live) { res.end(JSON.stringify({ live: false, date: t, branch: slug || '*', revenue: null, orders: null })); return; }
      const row = (s.summary.daily || []).find(x => x.date === t) || null;
      res.end(JSON.stringify({ live: true, date: t, branch: slug || '*', revenue: row ? row.revenue : 0, orders: typeof s.summary.orders === 'number' ? s.summary.orders : null }));
    }).catch(e => { res.writeHead(500, SEC_HEADERS); res.end(JSON.stringify({ error: e.message })); });
    return;
  }
  // v3.91: الخروج بيتنفذ قبل فحص جلسة المالك الداخلية — الدخول ممكن يكون من الهب (مفيش جلسة PIN)
  if (req.method === 'POST' && url.pathname === '/api/logout') {
    const _done = (ck) => { res.writeHead(200, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Set-Cookie': ck }); res.end(JSON.stringify({ ok: true })); };
    require('../../shared/logout.cjs').revoke(req).then((o) => _done(o.cookies)).catch(() => _done(['fh_owner_sess=; HttpOnly; Path=/; Max-Age=0']));
    return;
  }
  const isApi = url.pathname.startsWith('/api/');
  const isProtectedPage = url.pathname === '/' || url.pathname === '/index.html';
  const session = getSession(req);
  if ((isApi || isProtectedPage) && !session) {
    if (isApi) { res.writeHead(401, SEC_HEADERS); res.end(JSON.stringify({ error: 'auth' })); }
    else { res.writeHead(302, { ...SEC_HEADERS, Location: '/login.html' }); res.end(); }
    return;
  }
  if (isApi) {
    const tab = url.pathname.split('/')[2];
    const J = (code, obj) => { res.writeHead(code, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
    if (tab === 'password' && req.method === 'POST') {
      readJsonBody(req, (u) => {
        const JJ = (code, obj) => { res.writeHead(code, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
        if (!u) return JJ(400, { ok: false, error: 'طلب غير صالح' });
        const row = q1('SELECT * FROM users WHERE id=?', session.user_id);
        if (!row) return JJ(401, { ok: false, error: 'auth' });
        if (!safeEq(row.pass_hash, hashPass(String(u.current || ''), row.salt))) return JJ(400, { ok: false, field: 'current', error: 'كلمة السر الحالية غلط' });
        const pw = String(u.password || '');
        if (pw.length < 8) return JJ(400, { ok: false, field: 'password', error: 'كلمة السر الجديدة لازم 8 حروف أو أرقام على الأقل' });
        if (pw !== String(u.confirm === undefined ? pw : u.confirm)) return JJ(400, { ok: false, field: 'confirm', error: 'التأكيد مش مطابق' });
        const salt = crypto.randomBytes(16).toString('hex');
        db.prepare('UPDATE users SET pass_hash=?, salt=? WHERE id=?').run(hashPass(pw, salt), salt, row.id);
        db.prepare("INSERT INTO app_settings(k,v) VALUES('owner_pw_set','1') ON CONFLICT(k) DO UPDATE SET v='1'").run();
        audit(row.username, 'password_change', 'كلمة السر اتغيرت من الإعدادات');
        JJ(200, { ok: true });
      });
      return;
    }
    if (tab === 'pin' && req.method === 'POST') {
      readJsonBody(req, (u) => {
        const JJ = (code, obj) => { res.writeHead(code, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)); };
        const row = q1('SELECT * FROM users WHERE id=?', session.user_id);
        if (!row) return JJ(401, { ok: false, error: 'auth' });
        const pin = String((u && u.pin) || '');
        if (!/^\d{4,8}$/.test(pin)) return JJ(400, { ok: false, error: 'الرقم السري من 4 لـ8 أرقام' });
        if (!safeEq(row.pass_hash, hashPass(String((u && u.current) || ''), row.salt))) return JJ(400, { ok: false, error: 'كلمة السر الحالية غلط' });
        db.prepare('UPDATE users SET pin_hash=?, pin_salt=? WHERE id=?').run(hashPass(pin, row.salt), row.salt, row.id);
        audit(row.username, 'pin_change', 'الرقم السري السريع اتغير');
        JJ(200, { ok: true });
      });
      return;
    }
    if (tab === 'logout') {
      const c = (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith('fh_owner_sess='));
      if (c) db.prepare('DELETE FROM sessions WHERE sid=?').run(c.slice('fh_owner_sess='.length));
      // v3.91: خروج كامل — إلغاء جلسة الدخول الموحّد على السيرفر + مسح كل كوكيز المنظومة
      const _done = (ck) => {
        res.writeHead(200, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Set-Cookie': ck });
        res.end(JSON.stringify({ ok: true }));
      };
      require('../../shared/logout.cjs').revoke(req).then((o) => _done(o.cookies)).catch(() => _done(['fh_owner_sess=; HttpOnly; Path=/; Max-Age=0']));
      return;
    }
    // v2.24: ميزة مقفولة = 403 على مساراتها (البيانات القديمة بتفضل في التقارير والتصدير)
    const gatedKey = featureOfPath(url.pathname);
    if (gatedKey && !featureOn(gatedKey)) { J(403, { ok: false, error: 'feature_disabled', feature: gatedKey }); return; }
    if (tab === 'features') {
      if (req.method === 'GET') {
        J(200, {
          ok: true,
          canManage: topOnly(session),
          features: FEATURE_REGISTRY.map(f => ({ key: f.key, name_ar: f.name_ar, desc_ar: f.desc_ar, tab: f.tab, locked: !!f.locked, enabled: f.locked ? true : featureOn(f.key) })),
        });
        return;
      }
      if (req.method === 'POST') {
        if (!topOnly(session)) { J(403, { ok: false, error: 'forbidden' }); return; }
        let body = '';
        req.on('data', c => { body += c; if (body.length > 4096) req.destroy(); });
        req.on('end', () => {
          try {
            const b = JSON.parse(body);
            const f = FEATURE_BY_KEY[b.key];
            if (!f) { J(400, { ok: false, error: 'unknown_feature' }); return; }
            if (f.locked) { J(400, { ok: false, error: 'locked_feature' }); return; }
            const enabled = b.enabled ? 1 : 0;
            db.prepare('INSERT INTO feature_flags(key,enabled,updated_at,updated_by) VALUES(?,?,?,?) ON CONFLICT(key) DO UPDATE SET enabled=excluded.enabled, updated_at=excluded.updated_at, updated_by=excluded.updated_by')
              .run(f.key, enabled, new Date().toISOString(), session.username);
            audit(session.username, 'feature_toggle', `${f.name_ar}: ${enabled ? 'شغالة' : 'مقفولة'}`);
            J(200, { ok: true, key: f.key, enabled: !!enabled });
          } catch (e) { J(400, { ok: false, error: 'bad_request' }); }
        });
        return;
      }
    }
    if (url.pathname === '/api/temp-access') {
      if (session.role !== 'owner') return J(403, { error: 'owner only' });
      const now = nowLocal();
      const grants = q(`SELECT t.event_id, t.employee_code, t.branch, t.starts_at, t.ends_at, t.status, t.loan_id, t.source, t.demo, t.created_at,
          (SELECT u.username FROM users u WHERE u.employee_code=t.employee_code LIMIT 1) AS username
        FROM temp_grants t ORDER BY CASE t.status WHEN 'active' THEN 0 ELSE 1 END, t.ends_at DESC LIMIT 200`);
      return J(200, { grants, now });
    }
    // v2.25: ربط التطبيقات — المالك بس، والمفتاح مش بيرجع في أي رد بعد التخزين
    if (tab === 'links') {
      if (!topOnly(session)) { J(403, { ok: false, error: 'forbidden' }); return; }
      if (req.method === 'GET') {
        linkStates().then(list => J(200, { ok: true, links: list, known: LINK.KNOWN.map(k => ({ app: k.app, port: k.port, name_ar: k.name_ar })) }))
          .catch(() => J(500, { ok: false, error: 'probe_failed' }));
        return;
      }
      if (req.method === 'POST') {
        let body = '';
        req.on('data', c => { body += c; if (body.length > 8192) req.destroy(); });
        req.on('end', async () => {
          let b = {}; try { b = JSON.parse(body); } catch (e) { J(400, { ok: false, error: 'bad_request' }); return; }
          const known = LINK.BY_APP[b.app];
          const action = String(b.action || 'pair');
          const save = (app, url, key, name) => {
            db.prepare('INSERT INTO app_links(app,base_url,key,name,linked_at,linked_by) VALUES(?,?,?,?,?,?) ON CONFLICT(app) DO UPDATE SET base_url=excluded.base_url, key=excluded.key, name=excluded.name, linked_at=excluded.linked_at, linked_by=excluded.linked_by')
              .run(app, LINK.norm(url), key, name || '', new Date().toISOString(), session.username);
            applyLinks();
          };
          // v3.52: التطبيق التاني بقى بيطلب هوية موثوقة على مسارات الربط — مفتاح الخدمة + المستخدم الحالي من جلسته
          const svcHeaders = () => ({ 'content-type': 'application/json', 'x-fh-service': String(process.env.FH_SESSION_KEY || ''), 'x-fh-actor': String(session.username || '').toLowerCase(), 'x-fh-actor-role': String(session.role || ''), 'x-fh-actor-app': 'owner' });
          if (action === 'disconnect') {
            const row = linkOf(String(b.app || ''));
            if (!row) { J(404, { ok: false, error: 'not_linked' }); return; }
            let revoked = false;
            try {
              const r = await fetch(LINK.norm(row.base_url) + '/api/link/revoke', { method: 'POST', headers: { 'content-type': 'application/json', 'x-fh-key': row.key }, body: '{}', signal: AbortSignal.timeout(2500) });
              revoked = r.ok;
            } catch (e) { revoked = false; }
            db.prepare('DELETE FROM app_links WHERE app=?').run(row.app);
            applyLinks();
            audit(session.username, 'link_disconnect', (known ? known.name_ar : row.app) + (revoked ? ' — المفتاح اتلغى عند الطرفين' : ' — التطبيق مش شغال، المفتاح اتشال من عندنا بس'));
            J(200, { ok: true, revoked });
            return;
          }
          if (!known) { J(400, { ok: false, error: 'unknown_app' }); return; }
          let url = LINK.norm(b.url || '') || ('http://127.0.0.1:' + known.port);
          const p = await LINK.probe(url);
          if (!p.ok) { J(502, { ok: false, error: p.error === 'not_an_app' ? 'not_an_app' : 'down', url }); return; }
          if (!LINK.matchApp(known.app, p.app)) { J(400, { ok: false, error: 'app_mismatch', remote: p.name_ar }); return; }
          if (action === 'confirm') {
            const code = String(b.code || '').replace(/[^0-9]/g, '');
            if (code.length !== 6) { J(400, { ok: false, error: 'bad_code' }); return; }
            try {
              const r = await fetch(url + '/api/link/confirm', { method: 'POST', headers: svcHeaders(), body: JSON.stringify({ request_id: String(b.request_id || ''), code }), signal: AbortSignal.timeout(4000) });
              const j = await r.json().catch(() => ({}));
              if (!r.ok || !j.key) { J(r.status === 410 ? 410 : 400, { ok: false, error: j.error || 'bad_code' }); return; }
              save(known.app, url, j.key, p.name_ar);
              audit(session.username, 'link_pair', known.name_ar + ' — ربط بكود');
              J(200, { ok: true, linked: true, app: known.app });
            } catch (e) { J(502, { ok: false, error: 'down' }); }
            return;
          }
          // pair: الطلب من نفس الجهاز بيتموافق عليه عند التطبيق التاني تلقائياً
          try {
            const r = await fetch(url + '/api/link/request', { method: 'POST', headers: svcHeaders(), body: JSON.stringify({ client: 'owner', client_name: 'لوحة المالك', client_host: os.hostname() }), signal: AbortSignal.timeout(4000) });
            const j = await r.json().catch(() => ({}));
            if (r.ok && j.key) { save(known.app, url, j.key, p.name_ar); audit(session.username, 'link_pair', known.name_ar + ' — ربط مباشر من نفس الجهاز'); J(200, { ok: true, linked: true, app: known.app }); return; }
            if (r.ok && j.pending) { J(200, { ok: true, pending: true, request_id: j.request_id, code_hint: 'الكود ظاهر في تطبيق ' + p.name_ar }); return; }
            J(r.status === 409 ? 409 : 502, { ok: false, error: j.error || ('http_' + r.status) });
          } catch (e) { J(502, { ok: false, error: 'down' }); }
        });
        return;
      }
    }
    if (tab === 'me') {
      const feats = FEATURES.filter(f => canAccess(session.role, f) && (f !== 'assistant' || ['owner', 'admin'].includes(session.role)));
      if (canAccess(session.role, 'compare')) feats.push('analytics');
      if (session.role === 'owner') ['roles', 'settings', 'auditlog', 'targets', 'links'].forEach(t => { if (!feats.includes(t)) feats.push(t); });
      const featsOn = feats.filter(f => featureOn(f));
      J(200, { username: session.username, name: (hubUserName(session.username) || session.name), hubName: hubUserName(session.username) || '', role: session.role, roleLabel: (ROLE_META[session.role] || {}).label || session.role, branch: session.branch || '', branches: session.scope.all ? '*' : session.scope.names, opsBranches: session.scope.all ? '*' : (opsNamesOf(session) || []), tempBranches: session.tempNames || [], allBranches: session.scope.all, mustChange: !!session.must_change, features: featsOn, flags: featureMap() });
      return;
    }
    if (tab === 'profile' && req.method === 'POST') {
      let body = '';
      req.on('data', c => { body += c; if (body.length > 4096) req.destroy(); });
      req.on('end', () => {
        try {
          const u = JSON.parse(body);
          const row = q1('SELECT * FROM users WHERE id=?', session.user_id);
          if (!row || row.pass_hash !== hashPass(String(u.current || ''), row.salt)) throw new Error('كلمة المرور الحالية غير صحيحة');
          if (String(u.next || '').length < 10) throw new Error('كلمة المرور الجديدة 10 أحرف على الأقل');
          const salt = crypto.randomBytes(16).toString('hex');
          db.prepare('UPDATE users SET pass_hash=?, salt=?, must_change=0 WHERE id=?').run(hashPass(String(u.next), salt), salt, row.id);
          db.prepare('DELETE FROM sessions WHERE user_id=?').run(row.id); // v3.53: تغيير كلمة السر بيقتل كل جلسات الحساب
          audit(session.username, 'password_change', 'غيّر كلمة المرور');
          J(200, { ok: true });
        } catch (e) { J(400, { ok: false, error: e.message }); }
      });
      return;
    }
    if (tab === 'feedback' && req.method === 'POST') {
      let body = '';
      req.on('data', c => { body += c; if (body.length > 8192) req.destroy(); });
      req.on('end', () => {
        try {
          const u = JSON.parse(body);
          const msg = String(u.message || '').trim().slice(0, 500);
          if (msg.length < 3) throw new Error('اكتب وصف المشكلة');
          audit(session.username, 'feedback', `[${String(u.screen || '').slice(0, 40)}] ${msg}`);
          J(200, { ok: true });
        } catch (e) { J(400, { ok: false, error: e.message }); }
      });
      return;
    }
    if (session.must_change && !['me', 'logout', 'profile'].includes(tab)) return J(403, { error: 'must_change' });
    if (tab === 'backup' && req.method === 'GET') {
      if (session.role !== 'owner') return J(403, { error: 'للمالك فقط' });
      // consistent snapshot via SQLite backup API into a temp file, then stream it
      const tmp = path.join(os.tmpdir(), 'fh-owner-backup-' + Date.now() + '.db');
      db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
      fs.copyFileSync(DB, tmp);
      const buf = fs.readFileSync(tmp);
      fs.unlinkSync(tmp);
      audit(session.username, 'backup_download', 'نزّل نسخة احتياطية');
      res.writeHead(200, { ...SEC_HEADERS, 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="demo-owner-backup.db"', 'Content-Length': buf.length });
      res.end(buf);
      return;
    }
    if (url.pathname === '/api/backup/restore' && req.method === 'POST') {
      if (session.role !== 'owner') return J(403, { error: 'للمالك فقط' });
      const chunks = [];
      let got = 0; req.on('data', c => { got += c.length; chunks.push(c); if (got > 50 * 1024 * 1024) req.destroy(); });
      req.on('end', () => {
        try {
          const buf = Buffer.concat(chunks);
          if (buf.length < 100 || buf.toString('utf8', 0, 15) !== 'SQLite format 3') throw new Error('الملف ليس قاعدة بيانات SQLite');
          const tmp = path.join(os.tmpdir(), 'fh-owner-restore-' + Date.now() + '.db');
          fs.writeFileSync(tmp, buf);
          const probe = new DatabaseSync(tmp, { readOnly: true });
          const hasUsers = probe.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='users'").get();
          probe.close();
          if (!hasUsers) { fs.unlinkSync(tmp); throw new Error('الملف لا يحتوي جداول التطبيق'); }
          const bak = DB + '.before-restore-' + Date.now();
          db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
          fs.copyFileSync(DB, bak);
          db.close();
          fs.copyFileSync(tmp, DB);
          fs.unlinkSync(tmp);
          db = new DatabaseSync(DB);
          audit(session.username, 'backup_restore', 'استعاد نسخة احتياطية');
          J(200, { ok: true, note: 'اتحفظت نسخة من القاعدة القديمة بجانب الأصلية واتطبقت الاستعادة. سجّل الدخول من جديد.' });
        } catch (e) { J(400, { ok: false, error: e.message }); }
      });
      return;
    }
    if (tab === 'settings') {
      if (session.role !== 'owner') return J(403, { error: 'للمالك فقط' });
      const all = () => Object.fromEntries(Object.keys(SETTING_DEFS).map((k) => [k, { value: setting(k), default: SETTING_DEFS[k][0], min: SETTING_DEFS[k][1], max: SETTING_DEFS[k][2], label: SETTING_DEFS[k][3] }]));
      if (req.method === 'GET') return J(200, { settings: all(), can_edit: true });
      if (req.method !== 'POST') return J(405, { error: 'method not allowed' });
      let body = '';
      req.on('data', c => { body += c; if (body.length > 4096) req.destroy(); });
      req.on('end', () => {
        let b; try { b = JSON.parse(body || '{}'); } catch (e) { return J(400, { error: 'bad json' }); }
        const keys = Object.keys(b).filter((k) => SETTING_DEFS[k]);
        const bad = keys.filter((k) => { const n = Number(b[k]); return !Number.isFinite(n) || n < SETTING_DEFS[k][1] || n > SETTING_DEFS[k][2]; });
        if (bad.length) return J(400, { error: 'قيمة غير مقبولة في: ' + bad.join(', ') + '، ما اتغيرش حاجة', keys: bad });
        for (const k of keys) { const old = setting(k); db.prepare('INSERT OR REPLACE INTO app_settings(k,v) VALUES(?,?)').run(k, String(Number(b[k]))); audit(session.username, 'setting_change', k + ' ' + old + ' -> ' + Number(b[k])); }
        J(200, { ok: true, settings: all() });
      });
      return;
    }
    if (tab === 'users') {
      if (session.role !== 'owner') return J(403, { error: 'للمالك فقط' });
      if (req.method === 'GET') {
        const nnow = nowLocal();
        const temps = q("SELECT employee_code, branch, starts_at, ends_at, loan_id FROM temp_grants WHERE status='active' AND starts_at<=? AND ends_at>=? ORDER BY ends_at", nnow, nnow);
        J(200, { users: q('SELECT id,username,name,role,branch,branches,active,must_change,created,employee_code FROM users ORDER BY id'), temp: temps, now: nnow, roles: Object.entries(ROLE_META).map(([id, v]) => ({ id, label: v.label })), branches: q('SELECT name FROM branches ORDER BY id').map(b => b.name) });
        return;
      }
      let body = '';
      req.on('data', c => { body += c; if (body.length > 4096) req.destroy(); });
      req.on('end', () => {
        try {
          const u = JSON.parse(body);
          if (u.action === 'create') {
            const uname = String(u.username || '').trim().toLowerCase();
            if (!/^[a-z0-9_.-]{3,30}$/.test(uname)) throw new Error('اسم المستخدم: 3-30 حرف إنجليزي أو أرقام');
            if (!ROLE_META[u.role] || u.role === 'owner') throw new Error('دور غير معروف');
            if (String(u.password || '').length < 10) throw new Error('كلمة المرور 10 أحرف على الأقل');
            if (q1('SELECT 1 x FROM users WHERE username=?', uname)) throw new Error('اسم المستخدم موجود');
            const br = branchInput(u);
            createUser(uname, String(u.name || uname), u.role, br.list[0] || '', String(u.password), br.stored);
            db.prepare('UPDATE users SET must_change=1 WHERE username=?').run(uname);
            const ncode = normEmpCode(u.employee_code);
            if (ncode) {
              if (q1('SELECT 1 x FROM users WHERE employee_code=?', ncode)) throw new Error('كود الموظف مستخدم بالفعل');
              db.prepare('UPDATE users SET employee_code=? WHERE username=?').run(ncode, uname);
            }
            audit(session.username, 'user_create', uname + ' (' + u.role + ')');
          } else if (u.action === 'empcode') {
            const t = q1('SELECT * FROM users WHERE id=?', +u.id);
            if (!t) throw new Error('مستخدم غير موجود');
            const ncode = normEmpCode(u.employee_code);
            if (ncode && q1('SELECT 1 x FROM users WHERE employee_code=? AND id<>?', ncode, t.id)) throw new Error('كود الموظف مستخدم بالفعل');
            db.prepare('UPDATE users SET employee_code=? WHERE id=?').run(ncode || null, t.id);
            audit(session.username, 'user_empcode', t.username + ' -> ' + (ncode || 'بدون'));
          } else if (u.action === 'branches') {
            const t = q1('SELECT * FROM users WHERE id=?', +u.id);
            if (!t) throw new Error('مستخدم غير موجود');
            if (t.role === 'owner') throw new Error('المالك على كل الفروع دايماً');
            const br = branchInput(u, t.role);
            db.prepare('UPDATE users SET branch=?, branches=? WHERE id=?').run(br.list[0] || '', br.stored, t.id);
            audit(session.username, 'user_branches', t.username + ' -> ' + (br.stored === '*' ? 'كل الفروع (تعيين صريح)' : br.list.join('، ')));
          } else if (u.action === 'toggle') {
            const t = q1('SELECT * FROM users WHERE id=?', +u.id);
            if (!t) throw new Error('مستخدم غير موجود');
            if (t.id === session.user_id) throw new Error('لا يمكن تعطيل حسابك الحالي');
            db.prepare('UPDATE users SET active=? WHERE id=?').run(t.active ? 0 : 1, t.id);
            audit(session.username, 'user_toggle', t.username + ' -> ' + (t.active ? 'معطّل' : 'نشط'));
          } else if (u.action === 'password') {
            const t = q1('SELECT * FROM users WHERE id=?', +u.id);
            if (!t) throw new Error('مستخدم غير موجود');
            if (String(u.password || '').length < 10) throw new Error('كلمة المرور 10 أحرف على الأقل');
            const salt = crypto.randomBytes(16).toString('hex');
            db.prepare('UPDATE users SET pass_hash=?, salt=?, must_change=1 WHERE id=?').run(hashPass(String(u.password), salt), salt, t.id);
            audit(session.username, 'user_password_reset', t.username);
          } else throw new Error('إجراء غير معروف');
          J(200, { ok: true });
        } catch (e) { J(400, { ok: false, error: e.message }); }
      });
      return;
    }
    if (tab === 'roles') {
      if (session.role !== 'owner') return J(403, { error: 'للمالك فقط' });
      if (req.method === 'GET') {
        J(200, { roles: Object.entries(ROLE_META).map(([id, v]) => ({ id, label: v.label })), features: FEATURES.map(f => ({ id: f, label: FEATURE_LABELS[f] })), perms: q('SELECT * FROM role_perms') });
        return;
      }
      let body = '';
      req.on('data', c => { body += c; if (body.length > 4096) req.destroy(); });
      req.on('end', () => {
        try {
          const u = JSON.parse(body);
          if (!ROLE_META[u.role] || u.role === 'owner') throw new Error('لا يمكن تعديل صلاحيات المالك');
          if (!FEATURES.includes(u.feature)) throw new Error('شاشة غير معروفة');
          const acts = String(u.actions || '').split(/\s+/).filter(a => ['view', 'edit', 'export'].includes(a)).join(' ');
          // sensitive grant (new edit/export): first call answers 409 with the warning, saved only when resent with confirm:true
          const prevActs = String((q1('SELECT actions FROM role_perms WHERE role=? AND feature=?', u.role, u.feature) || {}).actions || '').split(/\s+/);
          const addedSens = acts.split(/\s+/).filter(a => (a === 'edit' || a === 'export') && !prevActs.includes(a));
          if (addedSens.length && u.confirm !== true) return J(409, { ok: false, code: 'confirm_required', error: 'CONFIRM: انت بتدّي الدور «' + ROLE_META[u.role].label + '» صلاحية حساسة (' + addedSens.map(a => a === 'edit' ? 'تعديل' : 'تصدير').join('، ') + ') على «' + (FEATURE_LABELS[u.feature] || u.feature) + '». العملية بتتسجل في سجل الإجراءات باسمك. تكمّل؟' });
          db.prepare('INSERT OR REPLACE INTO role_perms(role,feature,actions) VALUES(?,?,?)').run(u.role, u.feature, acts);
          audit(session.username, 'role_perm', u.role + ' / ' + u.feature + ' = ' + (acts || '(بدون)') + (addedSens.length ? ' | SENSITIVE confirmed: ' + addedSens.join(',') : ''));
          J(200, { ok: true });
        } catch (e) { J(400, { ok: false, error: e.message }); }
      });
      return;
    }
    if (tab === 'auditlog') {
      if (session.role !== 'owner') return J(403, { error: 'للمالك فقط' });
      const rows = q('SELECT * FROM audit_log ORDER BY id DESC LIMIT 100');
      const ar = { b1: 'فرع ١', b2: 'فرع ٢', b3: 'فرع ٤', 'b4': 'فرع ٣', b5: 'فرع ٥', b6: 'فرع ٦' };
      rows.forEach(r => { if (r.details) r.details = String(r.details).replace(/b1|b2|b3|b4|b5|b6/g, m => ar[m] || m); });
      J(200, { rows });
      return;
    }
    if (!canAccess(session.role, tab === 'supplier-statement' ? 'customers' : tab === 'analytics' ? 'compare' : tab)) return J(403, { error: 'غير مصرح بهذه الشاشة' });
    // short read cache for the two heavy screens. The key includes path + query + role + branch, so a branch user never gets another branch's copy.
    if (req.method === 'GET' && (url.pathname === '/api/overview' || url.pathname === '/api/orders')) {
      const ck = url.pathname + '?' + url.search + '|' + session.role + '|' + (session.scope.all ? '*' : (opsNamesOf(session) || []).slice().sort().join(','));
      const hit = READ_CACHE.get(ck);
      if (hit && hit.exp > Date.now()) { res.writeHead(200, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Cache': 'hit' }); res.end(hit.body); return; }
      const origEnd = res.end.bind(res);
      res.end = (chunk, ...rest) => { if (res.statusCode === 200 && typeof chunk === 'string') { if (READ_CACHE.size > 200) READ_CACHE.clear(); READ_CACHE.set(ck, { exp: Date.now() + READ_CACHE_MS, body: chunk }); } return origEnd(chunk, ...rest); };
    } else if (req.method !== 'GET') { READ_CACHE.clear(); markUserData(); }
  }
  if (req.method === 'POST' && url.pathname === '/api/menu/update') {
    if (!canAccess(session.role, 'menu', 'edit')) { res.writeHead(403, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ ok: false, error: 'غير مصرح بالتعديل' })); return; }
    let body = '';
    req.on('data', c => { body += c; if (body.length > 4096) req.destroy(); });
    req.on('end', () => {
      getMenuFeed().then(mf => {
      if (mf.live) { res.writeHead(409, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ ok: false, error: 'المنيو يُدار من الكاشير (المصدر الوحيد) - عدّل الأسعار هناك' })); return; }
      try {
        const u = JSON.parse(body);
        const price = Number(u.price), cost = Number(u.cost), id = Number(u.id);
        if (!isFinite(price) || !isFinite(cost) || !isFinite(id) || price < 0 || cost < 0) throw new Error('invalid input');
        const pr = q1('SELECT branch_id FROM products WHERE id=?', id);
        if (pr && !session.scope.all && !session.scope.ids.includes(pr.branch_id)) throw new Error('الصنف ده مش في فروعك');
        const r = db.prepare('UPDATE products SET price=?, cost=?, active=? WHERE id=?').run(price, cost, u.active ? 1 : 0, id);
        if (!r.changes) throw new Error('product not found');
        audit(session.username, 'menu_price', 'product #' + id + ' price=' + price + ' cost=' + cost);
        res.writeHead(200, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true }));
      } catch (e) { res.writeHead(400, SEC_HEADERS); res.end(JSON.stringify({ ok: false, error: e.message })); }
      }).catch(e => { res.writeHead(500, SEC_HEADERS); res.end(JSON.stringify({ ok: false, error: e.message })); });
    });
    return;
  }
  if (url.pathname === '/api/analytics') {
    const rg = rangeParam(url) || { from: daysAgo(29), to: todayStr() };
    const D = (x) => new Date(x + 'T00:00:00Z');
    const ISO = (d) => d.toISOString().slice(0, 10);
    const nDays = Math.round((D(rg.to) - D(rg.from)) / 86400000) + 1;
    if (nDays > 400) { res.writeHead(400, SEC_HEADERS); res.end('range too long'); return; }
    const prevTo = ISO(new Date(D(rg.from).getTime() - 86400000)), prevFrom = ISO(new Date(D(rg.from).getTime() - nDays * 86400000));
    const allB = q('SELECT id, name FROM branches ORDER BY id');
    let bname = String(url.searchParams.get('branch') || '');
    if (!session.scope.all) bname = session.scope.names.join('، ');   // branch-scoped roles never see other branches
    const bqB = session.scope.all ? '' : ' AND b.id IN (' + session.scope.ids.join(',') + ')';
    const bsel = allB.find(b => b.name === bname);
    if (bname && !bsel) { res.writeHead(400, SEC_HEADERS); res.end('unknown branch'); return; }
    const fx = `CASE WHEN b.currency='KWD' THEN o.total*${fxRate()} ELSE o.total END`;
    const fxc = `CASE WHEN b.currency='KWD' THEN o.cost*${fxRate()} ELSE o.cost END`;
    const dayExpr = `date(o.created/1000,'unixepoch','localtime')`;
    const bw = bsel ? ' AND o.branch_id=' + bsel.id : '';
    const base = (from, to, st) => `FROM orders o JOIN branches b ON b.id=o.branch_id WHERE o.status${st} AND o.created >= ${msStart(from)} AND o.created < ${nextDayMs(to)}${bw}`;
    const kp = (from, to) => {
      const r = q(`SELECT COUNT(*) orders, COALESCE(SUM(${fx}),0) revenue, COALESCE(SUM(${fxc}),0) cost, COALESCE(SUM(CASE WHEN o.mode='delivery' THEN 1 ELSE 0 END),0) delivery ${base(from, to, "='delivered'")}`)[0];
      const c = q(`SELECT COUNT(*) n ${base(from, to, "='cancelled'")}`)[0].n;
      return { orders: r.orders, revenue: r.revenue, cost: r.cost, delivery: r.delivery, cancelled: c, avg: r.orders ? r.revenue / r.orders : 0, marginPct: r.revenue ? (r.revenue - r.cost) / r.revenue * 100 : null, cancelPct: (r.orders + c) ? c / (r.orders + c) * 100 : 0, deliveryPct: r.orders ? r.delivery / r.orders * 100 : 0 };
    };
    const dayDetail = url.searchParams.get('day');
    if (dayDetail && /^\d{4}-\d{2}-\d{2}$/.test(dayDetail)) {
      const one = q(`SELECT b.name branch, COUNT(*) orders, SUM(${fx}) revenue ${base(dayDetail, dayDetail, "='delivered'")} GROUP BY b.id ORDER BY revenue DESC`);
      const items = q(`SELECT oi.name, SUM(oi.qty) qty, SUM(oi.qty*oi.price) revenue FROM order_items oi JOIN orders o ON o.id=oi.order_id JOIN branches b ON b.id=o.branch_id WHERE o.status='delivered' AND ${dayExpr}='${dayDetail}'${bw} GROUP BY oi.name ORDER BY qty DESC LIMIT 5`);
      const hours = q(`SELECT CAST(strftime('%H', o.created/1000,'unixepoch','localtime') AS INT) h, COUNT(*) n ${base(dayDetail, dayDetail, "='delivered'")} GROUP BY h ORDER BY n DESC LIMIT 3`);
      res.writeHead(200, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ day: dayDetail, branches: one, items, peakHours: hours }));
      return;
    }
    const cur = kp(rg.from, rg.to), prev = kp(prevFrom, prevTo);
    const dayRows = (from, to) => { const m = {}; q(`SELECT ${dayExpr} d, COUNT(*) orders, SUM(${fx}) revenue ${base(from, to, "='delivered'")} GROUP BY d`).forEach(r => m[r.d] = r); return m; };
    const dc = dayRows(rg.from, rg.to), dp = dayRows(prevFrom, prevTo);
    const daily = [];
    for (let i = 0; i < nDays; i++) {
      const d = ISO(new Date(D(rg.from).getTime() + i * 86400000)), pd = ISO(new Date(D(prevFrom).getTime() + i * 86400000));
      daily.push({ d, revenue: (dc[d] || {}).revenue || 0, orders: (dc[d] || {}).orders || 0, prevD: pd, prevRevenue: (dp[pd] || {}).revenue || 0, prevOrders: (dp[pd] || {}).orders || 0 });
    }
    const bb = (from, to) => { const m = {}; q(`SELECT b.name, COUNT(*) orders, SUM(${fx}) revenue, SUM(${fxc}) cost FROM orders o JOIN branches b ON b.id=o.branch_id WHERE o.status='delivered' AND o.created >= ${msStart(from)} AND o.created < ${nextDayMs(to)}${bqB} GROUP BY b.id`).forEach(r => m[r.name] = r); return m; };
    const bc = bb(rg.from, rg.to), bp = bb(prevFrom, prevTo);
    const byBranch = Object.keys(bc).map(n => ({ name: n, orders: bc[n].orders, revenue: bc[n].revenue, avg: bc[n].orders ? bc[n].revenue / bc[n].orders : 0, marginPct: bc[n].revenue ? (bc[n].revenue - bc[n].cost) / bc[n].revenue * 100 : null, prevRevenue: (bp[n] || {}).revenue || 0 })).sort((a, b) => b.revenue - a.revenue);
    const tot = byBranch.reduce((t, b) => t + b.revenue, 0) || 1;
    byBranch.forEach(b => b.share = b.revenue / tot * 100);
    const byHour = q(`SELECT CAST(strftime('%H', o.created/1000,'unixepoch','localtime') AS INT) h, COUNT(*) orders, SUM(${fx}) revenue ${base(rg.from, rg.to, "='delivered'")} GROUP BY h ORDER BY h`);
    const byWeekday = q(`SELECT CAST(strftime('%w', o.created/1000,'unixepoch','localtime') AS INT) w, COUNT(*) orders, SUM(${fx}) revenue, COUNT(DISTINCT ${dayExpr}) days ${base(rg.from, rg.to, "='delivered'")} GROUP BY w ORDER BY w`);
    const pay = q(`SELECT o.pay p, COUNT(*) n ${base(rg.from, rg.to, "='delivered'")} GROUP BY o.pay ORDER BY n DESC`);
    const topItems = q(`SELECT oi.name, SUM(oi.qty) qty, SUM(CASE WHEN oi.price>0 THEN oi.qty*oi.price ELSE 0 END) revenue, SUM(CASE WHEN oi.price>0 THEN oi.qty*oi.cost ELSE 0 END) cost, SUM(CASE WHEN oi.price>0 THEN oi.qty ELSE 0 END) pricedQty FROM order_items oi JOIN orders o ON o.id=oi.order_id JOIN branches b ON b.id=o.branch_id WHERE o.status='delivered' AND o.created >= ${msStart(rg.from)} AND o.created < ${nextDayMs(rg.to)}${bw} GROUP BY oi.name ORDER BY qty DESC`);
    const heat = q(`SELECT CAST(strftime('%w', o.created/1000,'unixepoch','localtime') AS INT) w, CAST(strftime('%H', o.created/1000,'unixepoch','localtime') AS INT) h, COUNT(*) n, SUM(${fx}) r ${base(rg.from, rg.to, "='delivered'")} GROUP BY w, h`);
    const canc = {}; q(`SELECT b.name, COUNT(*) n FROM orders o JOIN branches b ON b.id=o.branch_id WHERE o.status='cancelled' AND o.created >= ${msStart(rg.from)} AND o.created < ${nextDayMs(rg.to)}${bqB} GROUP BY b.id`).forEach(r => canc[r.name] = r.n);
    byBranch.forEach(b => { b.cancelled = canc[b.name] || 0; b.cancelPct = (b.orders + b.cancelled) ? b.cancelled / (b.orders + b.cancelled) * 100 : 0; });
    const brd = q(`SELECT COALESCE(SUM(o.subtotal),0) gross, COALESCE(SUM(o.discount),0) discount, COALESCE(SUM(o.fee),0) fee, COALESCE(SUM(o.pack),0) pack, COALESCE(SUM(${fx}),0) total, COALESCE(SUM(${fxc}),0) cost ${base(rg.from, rg.to, "='delivered'")}`)[0];
    const bdm = {}; q(`SELECT b.name n, ${dayExpr} d, SUM(${fx}) r FROM orders o JOIN branches b ON b.id=o.branch_id WHERE o.status='delivered' AND o.created >= ${msStart(rg.from)} AND o.created < ${nextDayMs(rg.to)}${bqB} GROUP BY b.id, d`).forEach(r => { (bdm[r.n] = bdm[r.n] || {})[r.d] = r.r; });
    const branchDaily = {}; Object.keys(bdm).forEach(n => { branchDaily[n] = daily.map(x => bdm[n][x.d] || 0); });
    const cogsBy = {}; q(`SELECT b.name n, SUM(${fxc}) c FROM orders o JOIN branches b ON b.id=o.branch_id WHERE o.status='delivered' AND o.created >= ${msStart(rg.from)} AND o.created < ${nextDayMs(rg.to)}${bqB} GROUP BY b.id`).forEach(r => cogsBy[r.n] = r.c);
    byBranch.forEach(b => { b.cost = cogsBy[b.name] || 0; });
    res.writeHead(200, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ today: cairoToday(), range: rg, prevRange: { from: prevFrom, to: prevTo }, nDays, branch: bname, branches: session.scope.all ? allB.map(b => b.name) : session.scope.names, cur, prev, daily, byBranch, byHour, byWeekday, pay, topItems, heat, bridge: brd, branchDaily, source: 'orders', dataFrom: (q("SELECT MIN(date(created/1000,'unixepoch','localtime')) d FROM orders")[0] || {}).d }));
    return;
  }
  if (url.pathname === '/api/costs') {
    Promise.all([getCosts(), getPriceAlerts()]).then(([data, pa]) => {
      if (pa.live) data.priceAlerts = pa.alerts;
      res.writeHead(200, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(scopeData(data, selOf(session))));
    }).catch(e => { res.writeHead(500, SEC_HEADERS); res.end(JSON.stringify({ error: e.message })); });
    return;
  }
  if (url.pathname === '/api/alerts') {
    Promise.all([getCosts(), getSummary(30), getQualityFeed(7), getPriceAlerts()]).then(([costs, sum, qf, pa]) => {
      const today = todayStr(), since = daysAgo(29);
      const alerts = [];
      // v1.1 summary data-health: unmapped items and unreliable margins (from real cashier events)
      if (sum.live && sum.summary) {
        const s0 = sum.summary;
        (s0.unmapped_skus || []).forEach(u =>
          alerts.push({ severity: 'warn', branch: 'الكل', type: 'تكاليف', text: `صنف غير مربوط بوصفة: ${u.name || u.sku} (${u.reason || 'غير معروف'}) - الإيراد محسوب بدون تكلفة` }));
        // v3.74: pct كان null لما التغطية ناقصة، فالتنبيه مكانش بيظهر أبدًا. بنستخدم pct_known.
        const _cov = s0.cogs_coverage ? (s0.cogs_coverage.pct != null ? s0.cogs_coverage.pct : s0.cogs_coverage.pct_known) : null;
        if (s0.margin_reliable === false && _cov != null && _cov < setting('alert_cogs_cov_pct') / 100)
          alerts.push({ severity: 'bad', branch: 'الكل', type: 'تكاليف', text: `هامش الربح غير موثوق: ${(100 * (1 - s0.cogs_coverage.pct)).toFixed(0)}٪ من الإيراد بدون تكلفة موثقة - اربط الأصناف بالوصفات` });
      }
      q(`SELECT i.*, b.name branch FROM inventory_items i JOIN branches b ON b.id=i.branch_id WHERE i.qty < i.min_qty`)
        .forEach(i => alerts.push({ severity: 'warn', branch: i.branch, type: 'مخزون', text: `${i.name_ar}: متبقي ${i.qty} ${i.unit} (الحد الأدنى ${i.min_qty})` }));
      q(`SELECT p.name, p.stock, b.name branch FROM products p JOIN branches b ON b.id=p.branch_id WHERE p.stock < ? AND p.active=1`, setting('alert_stock_min'))
        .forEach(p => alerts.push({ severity: 'warn', branch: p.branch, type: 'مخزون', text: `منتج «${p.name}» أوشك على النفاد (${p.stock})` }));
      q(`SELECT c.*, b.name branch FROM complaints c JOIN branches b ON b.id=c.branch_id WHERE c.status != 'تم الحل'`)
        .forEach(c => alerts.push({ severity: c.status === 'مفتوحة' ? 'bad' : 'warn', branch: c.branch, type: 'شكوى', text: `${c.type} - ${c.status} (${c.date})` }));
      q(`SELECT qi.*, b.name branch FROM quality_inspections qi JOIN branches b ON b.id=qi.branch_id WHERE qi.score < ? AND qi.date >= ?`, setting('alert_quality_min'), since)
        .forEach(x => alerts.push({ severity: 'bad', branch: x.branch, type: 'جودة', text: `تفتيش ${x.date} - ${x.inspector}: ${x.score}٪ - ${x.notes}` }));
      q(`SELECT b.name branch, COUNT(*) c FROM attendance a JOIN employees e ON e.id=a.employee_id JOIN branches b ON b.id=e.branch_id WHERE a.date=? AND a.status='غائب' GROUP BY b.id HAVING c >= 3`, today)
        .forEach(x => alerts.push({ severity: 'warn', branch: x.branch, type: 'حضور', text: `${x.c} موظفين غائبين اليوم` }));
      q(`SELECT oi.name name, SUM(CASE WHEN o.created >= ? THEN oi.qty ELSE 0 END) q7, SUM(CASE WHEN o.created < ? THEN oi.qty ELSE 0 END) qPrev
        FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE o.status='delivered' AND o.created >= ? GROUP BY oi.name`, msStart(daysAgo(6)), msStart(daysAgo(6)), msStart(daysAgo(13)))
        .filter(x => x.qPrev >= setting('alert_drop_min_prev') && x.q7 < x.qPrev * setting('alert_drop_pct') / 100).sort((a, b) => (a.q7 / a.qPrev) - (b.q7 / b.qPrev)).slice(0, 5)
        .forEach(x => alerts.push({ severity: 'warn', branch: 'الكل', type: 'مبيعات', text: `صنف «${x.name}» بيتراجع: ${x.q7} طلب آخر أسبوع مقابل ${x.qPrev} قبله - راجع الجودة والسعر`, demo: true }));
      q(`SELECT p.name name, SUM(pr.qty_produced) made, SUM(pr.qty_wasted) wasted FROM production pr JOIN products p ON p.id=pr.product_id WHERE pr.date >= ? GROUP BY pr.product_id`, since)
        .filter(x => x.made >= setting('alert_waste_min_made') && x.wasted / x.made >= setting('alert_waste_pct') / 100).sort((a, b) => (b.wasted / b.made) - (a.wasted / a.made)).slice(0, 5)
        .forEach(x => alerts.push({ severity: 'warn', branch: 'الكل', type: 'هالك', text: `«${x.name}»: هالك ${Math.round(x.wasted / x.made * 100)}٪ من الإنتاج آخر 30 يوم - راجع كمية التجهيز`, demo: true }));
      if (costs.feed && costs.feed.branches) costs.feed.branches.forEach(br => {
        if (br.margin !== undefined && br.margin < setting('alert_margin_min') / 100) alerts.push({ severity: 'bad', branch: br.branch_name || String(br.branch), type: 'تكاليف', text: `هامش مجمل الربح بعد الهالك ${(br.margin * 100).toFixed(1)}٪ أقل من 25٪`, demo: !costs.live });
      });
      (costs.feed && costs.feed.low_stock ? costs.feed.low_stock : []).forEach(ls =>
        alerts.push({ severity: 'warn', branch: 'الكل', type: 'مخزون خامات', text: `${ls.item}: متبقي ${ls.qty} (الحد الأدنى ${ls.min})`, demo: !costs.live }));
      (costs.variance || []).filter(v => v.variance_cost > setting('alert_variance_max')).forEach(v =>
        alerts.push({ severity: 'warn', branch: 'الكل', type: 'جرد', text: `فرق جرد ${v.item}: ${Math.round(v.variance)} ${v.unit} بتكلفة ${Math.round(v.variance_cost).toLocaleString('en')} ج.م (متوسط التكلفة الحالي)`, demo: !costs.live }));
      if (qf.live && qf.quality) {
        const q0 = qf.quality, qdemo = !q0.live;
        (q0.cold_chain && q0.cold_chain.alerts || []).slice(0, 10).forEach(a =>
          alerts.push({ severity: 'bad', branch: a.branch || 'الكل', type: 'سلسلة التبريد', text: `${a.unit === 'freezer' ? 'فريزر' : 'ثلاجة'} خارج النطاق: ${a.temp_c}° (${String(a.ts).slice(0, 16).replace('T', ' ')})`, demo: qdemo }));
        const rc = q0.receiving || {};
        if (rc.rejected > 0) alerts.push({ severity: 'bad', branch: 'الكل', type: 'استلام سمك', text: `${rc.rejected} استلام مرفوض (${rc.rejected_kg} كجم) خلال الفترة`, demo: qdemo });
        else if (rc.warm_arrival > 0) alerts.push({ severity: 'warn', branch: 'الكل', type: 'استلام سمك', text: `${rc.warm_arrival} استلام وصل دافئًا (فوق ${rc.arrival_limit_c}°)`, demo: qdemo });
        if ((q0.expiring_or_expired || 0) > 0) alerts.push({ severity: 'warn', branch: 'الكل', type: 'صلاحية', text: `${q0.expiring_or_expired} تشغيلة منتهية أو تقترب من الانتهاء - تُصرف أولاً`, demo: qdemo });
      }
      if (pa.live) (pa.alerts || []).slice(0, 10).forEach(a =>
        alerts.push({ severity: a.severity === 'high' ? 'bad' : 'warn', branch: 'الكل', type: 'أسعار خامات', text: `${a.item}: ${a.direction === 'up' ? 'ارتفاع' : 'انخفاض'} ${Math.abs(a.change * 100).toFixed(0)}٪ عن متوسط الشراء - يؤثر على ${a.dishes_affected} صنف (اقتراح مراجعة فقط)`, demo: !costs.live }));
      const sev = { bad: 0, warn: 1 };
      alerts.sort((a, b2) => sev[a.severity] - sev[b2.severity]);
      res.writeHead(200, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      const scoped = session.scope.all ? alerts : alerts.filter(x => !x.branch || session.scope.names.includes(x.branch) || x.branch === 'الكل');
      res.end(JSON.stringify({ alerts: scoped, live: costs.live }));
    }).catch(e => { res.writeHead(500, SEC_HEADERS); res.end(JSON.stringify({ error: e.message })); });
    return;
  }
  if (url.pathname === '/api/compare' || url.pathname === '/api/overview') {
    const d0 = parseInt(url.searchParams.get('days') || '30', 10);
    const days0 = [7, 30, 90].includes(d0) ? d0 : 30;
    const range = rangeParam(url);
    // v3.43: المسار الحقيقي بقى لكل الفترات اللي بيدعمها تطبيق التكاليف (1..62 يوم تنتهي النهاردة)،
    // مش آخر 30 يوم بس. لو الفترة مخصصة وبتنتهي قبل النهاردة أو أطول من 62 يوم، بنرجع للمزروع وبنقولها صريح.
    const liveDays = liveDaysFor(range);
    const liveOk = liveDays > 0;
    if (url.searchParams.get('dbg') === '1') console.log('[DBG]', url.pathname, url.search, 'range=', JSON.stringify(range), 'liveDays=', liveDays, 'today=', todayStr());
    // branch picker from the hub (additive): only for roles that already see every branch; scoped roles keep their own scope
    const showDemo = /(?:^|;\s*)fh_showdemo=1(?:;|$)/.test(req.headers.cookie || '') || url.searchParams.get('demo') === '1';
    SHOW_DEMO_REQ = showDemo;
    const brQ = url.searchParams.get('branch') || '';
    const brName = (session.scope.all && BR_NAME[brQ]) ? BR_NAME[brQ] : '';
    Promise.all([liveOk ? getSummary(liveDays, brName ? brQ : '') : Promise.resolve({ live: false }), url.pathname === '/api/overview' ? getMenuFeed() : Promise.resolve({ live: false }), url.pathname === '/api/overview' ? getAccountsFeed() : Promise.resolve({ live: false })]).then(([sum, mf, acc]) => {
      if (url.searchParams.get('dbg') === '1') console.log('[DBG-SUM]', JSON.stringify(sum).slice(0, 300));
      const data = api[url.pathname](days0, range, brName ? [brName] : selOf(session));
      data.liveSales = sum.live;
      if (brName) data.branchFilter = brName;
      if (acc.live) data.accounts = acc.accounts;  // v1.1: demo events keep the demo badge until a real event arrives
      if (url.pathname === '/api/overview' && !sum.summary) data.dataSources = buildDataSources(false, null, !!(mf.live && mf.menu && mf.menu.live));
      if (url.pathname === '/api/overview' && sum.summary && Array.isArray(sum.summary.day_close)) data.dayClose = sum.summary.day_close.map(x => ({ branch: SLUG_BRANCH[x.branch] || x.branch, date: x.date, z: !!x.z_report_done, variance: x.cash_variance, open: x.open_orders, checklist: !!x.checklist_complete, stock: !!x.stock_counted, waste: !!x.waste_logged, live: sum.live }));
      if (sum.summary && sum.summary.waste_orders && typeof sum.summary.waste_orders.count === 'number') data.wasteOrders = sum.summary.waste_orders;
      // v3.44: أرقام المالك بقت من مصدر واحد (تطبيق التكاليف) طول ما ردّ على الفترة، حتى لو الفرع نفسه
      // لسه بياناته مزروعة في التكاليف — بنعرض رقم المصدر ونعلّمه «للعرض فقط»، بدل ما نخترع رقم تاني هنا.
      if (sum.summary) {
        const s0 = sum.summary;
        const bySlug = {}; s0.branches.forEach(b => bySlug[b.branch] = b);
        const slugOf = (name) => Object.keys(SLUG_BRANCH).find(k => SLUG_BRANCH[k] === name && bySlug[k]);
        // v3.94: عدد الأوردرات بيجي من التغذية (أحداث الكاشير) مش من owner.orders الفاضي
        const brOrders = {};
        s0.branches.forEach(b => { if (typeof b.orders === 'number') brOrders[SLUG_BRANCH[b.branch] || b.branch] = b; });
        (data.byBranch || []).forEach(b => {
          const f = brOrders[b.name];
          if (!f) return;
          b.orders = f.orders;
          b.demo_orders = typeof f.demo_orders === 'number' ? f.demo_orders : (b.demo && b.demo.orders) || 0;
          b.orders_from = 'cost.feed(events.order_id)';
          b.orders_today = s0.daily.length === 1 && s0.daily[0] && typeof s0.daily[0].orders === 'number' ? s0.daily[0].orders : null;
        });
        if (s0.daily.length) { data.daily = s0.daily.map(x => ({ d: x.date, revenue: x.revenue, orders: typeof x.orders === 'number' ? x.orders : null, demo_orders: typeof x.demo_orders === 'number' ? x.demo_orders : null })); data.dailyLive = true; }
        if (url.pathname === '/api/overview') {
          data.kpis.revenue30 = s0.revenue;
          data.kpis.cost30 = s0.cogs;
          if (typeof s0.orders === 'number') data.kpis.orders30 = s0.orders;
          // honesty: seeded payroll/expenses must not mix with live revenue - show live gross profit instead
          data.kpis.profit30 = s0.revenue - s0.cogs;
          data.kpis.profitLiveGross = true;
          if (s0.waste_orders && typeof s0.waste_orders.count === 'number') data.wasteOrders = s0.waste_orders;
          if (typeof s0.gross_profit_status === 'string') data.kpis.gpStatus = s0.gross_profit_status;
          if (typeof s0.labor_cost === 'number') { data.kpis.laborCost = s0.labor_cost; data.kpis.laborLive = !!s0.labor_live; if (typeof s0.prime_cost_pct === 'number') data.kpis.primePct = s0.prime_cost_pct; }
          if (s0.labor) { data.kpis.laborCost = s0.labor.cost; data.kpis.laborPct = s0.labor.labor_pct; data.kpis.laborLive = s0.labor.complete; data.kpis.laborComplete = s0.labor.complete; if (s0.labor.prime_cost_pct != null) data.kpis.primePct = s0.labor.prime_cost_pct; }
          if (s0.cogs_coverage && typeof s0.cogs_coverage.pct === 'number') { data.kpis.cogsCoverage = s0.cogs_coverage.pct; data.kpis.unmappedCount = s0.cogs_coverage.unmapped_item_count; }
          data.kpis.marginReliable = s0.margin_reliable !== false;
          const todayStr = cairoToday();
          const todayRow = s0.daily.find(x => x.date === todayStr);
          if (todayRow) { data.kpis.revenueToday = todayRow.revenue; data.kpis.ordersToday = typeof todayRow.orders === 'number' ? todayRow.orders : null; data.kpis.inProgress = null;
            // v3.92: الديمو مابيتعرضش كشغل الفرع — بيتحسب في خانته لوحده من نفس مصدر الرقم
            const __demoToday = Number(todayRow.demo_revenue) || 0, __demoWin = (s0.daily || []).reduce((t, x) => t + (Number(x.demo_revenue) || 0), 0);
            if (__demoToday > 0 || __demoWin > 0) { data.kpis.demo = Object.assign({}, data.kpis.demo || {}, { revenueToday: __demoToday, revenue30: __demoWin, source: 'cost.summary(daily.demo_revenue)', note: 'داتا مزروعة (ديمو) — مش شغل الفرع' }); data.kpis.demoData = true; }
          }
          // v3.85: علامة «مزروع» من نفس المصدر اللي جا منه الرقم — التكاليف هنا، مش owner.db
          // v3.88: الوضع الافتراضي = بيانات حقيقية بس (real_only: أحداث مش مزروعة، من نفس المصدر)
          if (!showDemo && s0.real_only) {
            data.kpis.revenue30 = s0.real_only.revenue;
            data.kpis.cost30 = s0.real_only.cogs;
            data.kpis.orders30 = s0.real_only.paid_orders;
            data.kpis.profit30 = s0.real_only.revenue - s0.real_only.cogs;
            data.demoHidden = true;
          }
          const __sr = s0.seeded_rows || null;
          const costSeeded = showDemo ? (__sr && typeof __sr.sales === 'number' ? __sr.sales : null) : 0;
          const costTodaySeeded = showDemo ? (__sr && typeof __sr.today_sales === 'number' ? __sr.today_sales : null) : 0;
          const cs = (v) => ({ source: 'cost.summary', seeded_rows: costSeeded, has_seeded: costSeeded === null ? null : costSeeded > 0, value: v });
          // v3.89: العلامة على الكارت بس لو الرقم المعروض بيتغيّر لما نشيل المزروع
          const ro = s0.real_only || null;
          const fullRev = s0.revenue, realRev = ro ? ro.revenue : null;
          const fullOrd = typeof s0.orders === 'number' ? s0.orders : null, realOrd = ro ? ro.paid_orders : null;
          const fullCost = s0.cogs, realCost = ro ? ro.cogs : null;
          const laborCost = (typeof s0.labor_cost === 'number' ? s0.labor_cost : (s0.labor && typeof s0.labor.cost === 'number' ? s0.labor.cost : 0));
          const laborLive = !!(s0.labor_live || (s0.labor && s0.labor.complete));
          const pct = (a, b) => (a != null && b) ? a / b * 100 : null;
          const differs = (a, b) => (a == null || b == null) ? false : Math.abs(Number(a) - Number(b)) > 0.005;
          const mk = (key, label, full, real, source, seededRows) => {
            const has = showDemo && differs(full, real);
            return { key, label, value: showDemo ? full : real, full, real, source, seeded_rows: has ? (seededRows == null ? null : seededRows) : 0, has_seeded: has };
          };
          data.cards = [
            mk('revenueToday', 'إيراد اليوم', data.kpis.revenueToday, data.kpis.revenueToday, 'cost.summary(today)', costTodaySeeded),
            mk('revenue', 'إيراد الفترة', fullRev, realRev, 'cost.summary', costSeeded),
            mk('orders', 'فواتير الفترة', fullOrd, realOrd, 'cost.summary', costSeeded),
            mk('avgTicket', 'متوسط الفاتورة', (fullOrd ? fullRev / fullOrd : null), (realOrd ? realRev / realOrd : null), 'cost.summary', costSeeded),
            mk('foodCost', 'تكلفة الأكل', pct(fullCost, fullRev), pct(realCost, realRev), 'cost.summary', costSeeded),
            mk('primeCost', 'التكلفة الأولية', (typeof s0.prime_cost_pct === 'number' ? s0.prime_cost_pct * 100 : null), (laborLive ? pct((realCost || 0) + laborCost, realRev) : null), 'cost.summary', costSeeded),
            mk('laborPct', 'نسبة العمالة', (typeof s0.labor_pct === 'number' ? s0.labor_pct * 100 : null), (laborLive ? pct(laborCost, realRev) : null), 'cost.summary', costSeeded),
            { key: 'dayClose', label: 'فروع لم تقفل اليوم', value: Array.isArray(data.dayClose) ? data.dayClose.filter(x => !x.z).length : null, source: 'cost.summary', seeded_rows: null, has_seeded: false },
            mk('cancelled', 'طلبات ملغية', data.kpis.cancelled30, (data.kpis.cancelled30 || 0) - (data.kpis.seedCancelled30 || 0), 'owner.orders', data.kpis.seedCancelled30)
          ];
          // v1.1 optional blocks (validated in getSummary); revenue is items-only, delivery fees shown separately
          if (s0.by_order_type) data.orderTypes = s0.by_order_type;
          if (s0.new_vs_returning) data.newVsReturning = s0.new_vs_returning;
          data.dataSources = buildDataSources(!!sum.live, s0, !!(mf.live && mf.menu && mf.menu.live));
          data.byBranch.forEach(b => {
            const s = slugOf(b.name);
            if (s) { b.live = bySlug[s].live === true; b.revenue = bySlug[s].revenue; if (typeof bySlug[s].cogs === 'number') b.cost = bySlug[s].cogs; if (typeof bySlug[s].labor_cost === 'number') { b.laborCost = bySlug[s].labor_cost; b.laborLive = !!bySlug[s].labor_live; b.laborHours = bySlug[s].labor_hours; } }
          if (s0.labor && s0.labor.by_branch.length) { const lslug = {}; s0.labor.by_branch.forEach(l => { lslug[l.branch] = l; }); data.byBranch.forEach(b => { const s = slugOf(b.name); const l = s && lslug[s]; if (l) { b.laborCost = l.cost; b.laborLive = s0.labor.complete; b.laborPct = l.labor_pct; } }); }
          });
        } else {
          if (typeof s0.gross_profit_status === 'string') data.gpStatus = s0.gross_profit_status;
          data.branches.forEach(b => {
            const s = slugOf(b.name);
            if (!s) return;
            const sb = bySlug[s];
            b.rev_day = sb.revenue / days0;
            b.live = sb.live === true;
            if (typeof sb.orders === 'number') { b.ord_day = sb.orders / days0; if (sb.orders > 0) b.aov = sb.revenue / sb.orders; }
            if (typeof sb.cogs === 'number') { const r = data.revenue.find(x => x.branch_id === b.id); if (r) { r.rev = sb.revenue; r.cogs = sb.cogs; } }
            if (typeof sb.waste_pct === 'number') { const w = data.waste.find(x => x.branch_id === b.id); if (w) w.waste_pct = sb.waste_pct; }
          });
        }
      }
      res.writeHead(200, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(data));
    }).catch(e => { res.writeHead(500, SEC_HEADERS); res.end(JSON.stringify({ error: e.message })); });
    return;
  }
  if (url.pathname === '/api/quality') {
    const d = parseInt(url.searchParams.get('days') || '30', 10);
    const days = [7, 30, 90].includes(d) ? d : 30;
    const range = rangeParam(url);
    Promise.all([getQualityFeed(days)]).then(([qf]) => {
      const data = api['/api/quality'](days, range, selOpsOf(session));
      data.foodSafety = qf.live ? qf.quality : null;
      res.writeHead(200, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(scopeData(data, selOpsOf(session))));
    }).catch(e => { res.writeHead(500, SEC_HEADERS); res.end(JSON.stringify({ error: e.message })); });
    return;
  }
  if (url.pathname === '/api/orders') {
    const d = parseInt(url.searchParams.get('days') || '30', 10);
    const days = [7, 30, 90].includes(d) ? d : 30;
    const range = rangeParam(url);
    getSummary(days).then(sum => {
      const data = api['/api/orders'](days, range, selOpsOf(session));
      let dv = sum.live && sum.summary && sum.summary.delivery;
      if (!dv && process.env.OWNER_STUB_DELIVERY) { try { dv = { ...JSON.parse(fs.readFileSync(process.env.OWNER_STUB_DELIVERY, 'utf8')), live: false }; } catch (e) { dv = null; } }
      if (dv && ((dv.by_zone || []).length || (dv.by_driver || []).length))
        data.deliveryFeed = { live: dv.live === undefined ? !!sum.live : !!dv.live, by_zone: dv.by_zone || [], by_driver: dv.by_driver || [] };
      res.writeHead(200, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(scopeData(data, selOpsOf(session))));
    }).catch(e => { res.writeHead(500, SEC_HEADERS); res.end(JSON.stringify({ error: e.message })); });
    return;
  }


  if (url.pathname === '/api/wh-moves' || url.pathname === '/api/wh-trace') {
    const jj = (code, obj) => { res.writeHead(code, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
    if (!canAccess(session.role, 'inventory')) return jj(403, { error: 'غير مصرح' });
    const isOA = ['owner', 'admin'].includes(session.role);
    if (!WH_FEED || !WH_FEED_KEY) return jj(502, { error: 'مصدر المستودع غير مضبوط', live: false });
    const strip = (m) => { if (!m || isOA) return m; const c = { ...m }; delete c.unit_cost; delete c.value; return c; };
    (async () => {
      try {
        let p;
        if (url.pathname === '/api/wh-moves') { const k = (url.searchParams.get('kind') || '').replace(/[^a-z_]/g, ''); p = '/api/feed/moves?limit=150' + (k ? '&kind=' + k : ''); }
        else p = '/api/feed/trace?move=' + (parseInt(url.searchParams.get('move'), 10) || 0);
        const r = await fetch(WH_FEED + p, { headers: { 'x-fh-key': WH_FEED_KEY }, signal: AbortSignal.timeout(4000) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) return jj(r.status === 404 ? 404 : 502, { error: j.error || ('HTTP ' + r.status) });
        const src = 'تطبيق المستودع (سجل الحركة الأصلي)';
        if (url.pathname === '/api/wh-moves') {
          let mv = (j.moves || []);
          if (!session.scope.all) mv = mv.filter(m => session.scope.names.includes(m.branch));
          return jj(200, { source: src, demo: !!j.demo, live: true, total: mv.length, moves: mv.map(strip) });
        }
        if (!session.scope.all && (!j.move || !session.scope.names.includes(j.move.branch))) return jj(404, { error: 'الحركة غير موجودة' });
        const o = { source: src, demo: j.demo !== false, source_ref: j.source_ref, move: strip(j.move), lot: isOA ? j.lot : (j.lot ? { ...j.lot, unit_cost: undefined } : null), po: j.po, cost_app_push: j.cost_app_push, audit: j.audit || [] };
        return jj(200, o);
      } catch (e) { return jj(502, { error: e.name === 'TimeoutError' ? 'المستودع لا يرد' : e.message, live: false }); }
    })();
    return;
  }

  if (url.pathname === '/api/hr-trace') {
    const jj = (code, obj) => { res.writeHead(code, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
    if (!['owner', 'admin'].includes(session.role) && !canAccess(session.role, 'hr')) return jj(403, { error: 'غير مصرح' });
    let base = (process.env.HR_FEED_URL || '').replace(/\/$/, ''); try { const u = fs.readFileSync(path.join(os.tmpdir(), 'hr-feed.url'), 'utf8').trim(); if (u) base = u.replace(/\/$/, ''); } catch (e) {}
    const key = process.env.HR_FEED_KEY || '';
    if (!base || !key) return jj(502, { error: 'مصدر الموارد البشرية غير مضبوط', live: false });
    const id = (url.searchParams.get('id') || '').replace(/[^A-Za-z0-9_.:-]/g, '');
    const slug = (id.match(/^lc-(b1|b2|b3|b4)-/) || [])[1];
    const mySlugsHr = session.scope.all ? null : session.scope.names.map(n => BR_SLUG[n]).filter(Boolean);
    if (mySlugsHr && (!slug || !mySlugsHr.includes(slug))) return jj(403, { error: 'غير مصرح بهذا الفرع' });
    (async () => {
      try {
        const r = await fetch(base + '/api/trace/' + encodeURIComponent(id), { headers: { 'x-fh-key': key }, signal: AbortSignal.timeout(5000) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) return jj(r.status === 404 ? 404 : 502, { error: j.error || ('HTTP ' + r.status) });
        return jj(200, { source: 'تطبيق الموارد البشرية (سجل الحضور الأصلي)', id, trace: j });
      } catch (e) { return jj(502, { error: e.name === 'TimeoutError' ? 'تطبيق الموارد البشرية لا يرد' : e.message, live: false }); }
    })();
    return;
  }

  if (url.pathname === '/api/cashier-events' || url.pathname === '/api/cashier-receipt') {
    const jj = (code, obj) => { res.writeHead(code, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
    if (!canAccess(session.role, 'orders')) return jj(403, { error: 'غير مصرح' });
    const mySlugs = session.scope.all ? null : session.scope.names.map(n => BR_SLUG[n]).filter(Boolean);
    if (!session.scope.all && !mySlugs.length) return jj(403, { error: 'فرع غير معروف' });
    let base = ''; try { base = fs.readFileSync(path.join(os.tmpdir(), 'cashier-feed.url'), 'utf8').trim().replace(/\/$/, ''); } catch (e) {}
    const ckey = process.env.CASHIER_FEED_KEY || '';
    (async () => {
      try {
        if (url.pathname === '/api/cashier-events') {
          const r = await fetch(COST_FEED + '/api/events?since=0', { headers: { 'x-fh-key': COST_OWNER_KEY }, signal: AbortSignal.timeout(4000) });
          const j = await r.json().catch(() => ({}));
          if (!r.ok) return jj(502, { error: j.error || ('HTTP ' + r.status) });
          const ev = (j.events || []).filter(e => e.source === 'cashier' && (!mySlugs || mySlugs.includes(e.branch))).sort((a, b) => String(b.ts).localeCompare(String(a.ts))).slice(0, 150).map(e => ({ event_key: e.event_key, ts: e.ts, order_id: e.order_id, payment: e.payment, status: e.status, net: e.net, branch: BR_NAME[e.branch] || e.branch, demo: !!e.demo }));
          return jj(200, { source: 'أحداث الكاشير كما وصلت لتطبيق التكاليف', total: ev.length, rows: ev });
        }
        if (!base || !ckey) return jj(502, { error: 'مصدر الكاشير غير مضبوط' });
        const no = (url.searchParams.get('no') || '').replace(/[^A-Za-z0-9_-]/g, '');
        const r = await fetch(base + '/api/fh-feed/order/' + encodeURIComponent(no), { headers: { 'x-fh-key': ckey }, signal: AbortSignal.timeout(5000) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.order) return jj(404, { error: j.error || 'الإيصال غير موجود في الكاشير' });
        const o = j.order;
        if (mySlugs && !mySlugs.includes(o.branch)) return jj(404, { error: 'الإيصال غير موجود' });
        return jj(200, { source: 'تطبيق الكاشير (الإيصال الأصلي)', order: { receipt_no: o.receipt_no, branch: o.branch_name, status: o.status, order_type: o.order_type, created_at: o.created_at, paid_at: o.paid_at, subtotal: o.subtotal, discount: o.discount_amount, vat: o.vat_amount, delivery_fee: o.delivery_fee, total: o.total, cashier: o.cashier_name, shift_id: o.shift_id, items: (o.items || []).map(i => ({ name: i.name, qty: i.qty, unit_price: i.unit_price, total: i.total, returned_qty: i.returned_qty })), payments: (o.payments || []).map(p => ({ method: p.method, amount: p.amount })) } });
      } catch (e) { return jj(502, { error: e.name === 'TimeoutError' ? 'الكاشير لا يرد' : e.message }); }
    })();
    return;
  }

  if (url.pathname === '/api/cost-trace') {
    const jj = (code, obj) => { res.writeHead(code, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
    if (!['owner', 'admin'].includes(session.role) && !canAccess(session.role, 'costs')) return jj(403, { error: 'غير مصرح' });
    let base = ''; try { base = fs.readFileSync(path.join(os.tmpdir(), 'cost-feed.url'), 'utf8').trim().replace(/\/$/, ''); } catch (e) {}
    const key = process.env.COST_TRACE_KEY || '';
    if (!base || !key) return jj(502, { error: 'مصدر التكاليف الحقيقي غير مضبوط' });
    const metric = url.searchParams.get('metric') || '';
    if (!['revenue', 'cogs', 'waste', 'stock_in', 'labor', 'attendance'].includes(metric)) return jj(400, { error: 'نوع غير معروف' });
    const mySlugsC = session.scope.all ? null : session.scope.names.map(n => BR_SLUG[n]).filter(Boolean);
    const qs = new URLSearchParams({ metric, limit: String(Math.min(+url.searchParams.get('limit') || 100, 200)), offset: String(Math.max(+url.searchParams.get('offset') || 0, 0)) });
    const br = (mySlugsC && mySlugsC.length === 1 ? mySlugsC[0] : (url.searchParams.get('branch') || '').replace(/[^a-z-]/g, '')); if (br && (!mySlugsC || mySlugsC.includes(br))) qs.set('branch', br);
    for (const k of ['from', 'to']) { const v = (url.searchParams.get(k) || '').replace(/[^0-9-]/g, ''); if (v) qs.set(k, v); }
    { const dm = url.searchParams.get('demo'); if (['all', '0', '1'].includes(dm)) qs.set('demo', dm); }
    (async () => {
      try {
        const r = await fetch(base + '/api/trace?' + qs, { headers: { 'x-fh-key': key }, signal: AbortSignal.timeout(8000) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) return jj(r.status === 404 ? 404 : 502, { error: j.error || ('HTTP ' + r.status) });
        return jj(200, { source: 'تطبيق التكاليف الحقيقي (سجلات المصدر)', metric, ...j });
      } catch (e) { return jj(502, { error: e.name === 'TimeoutError' ? 'تطبيق التكاليف لا يرد' : e.message }); }
    })();
    return;
  }
  if (url.pathname === '/api/live-orders' || url.pathname === '/api/live-order') {
    const jj = (code, obj) => { res.writeHead(code, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
    if (!canAccess(session.role, 'orders')) return jj(403, { error: 'غير مصرح' });
    const isOA = ['owner', 'admin'].includes(session.role);
    const mySlugs = session.scope.all ? null : session.scope.names.map(n => BR_SLUG[n]).filter(Boolean);
    if (!session.scope.all && !mySlugs.length) return jj(403, { error: 'فرع غير معروف' });
    const mask = (ph) => isOA || !ph ? (ph || '') : String(ph).replace(/\d(?=\d{3})/g, '•');
    const clean = (o) => ({ code: o.order_code, branch: BR_NAME[o.branch] || o.branch, status: o.status, cancel_reason: o.cancel_reason || null, cancelled_at: o.cancelled_at || null, mode: o.mode, pay: o.payment, created: o.created, updated: o.updated, total: o.total, subtotal: o.subtotal, discount: o.discount, fee: o.delivery_fee, pack: o.pack_fee, name: o.customer_name, phone: mask(o.customer_phone), address: isOA ? o.address : '', items: (o.items || []).map(i => ({ name: i.name, qty: i.qty, price: i.unit_price })), sale_events: o.sale_events || [], source_kind: o.source });
    const src = 'تطبيق الطلبات الحي (نفس سجل الطلب الأصلي)';
    (async () => {
      try {
        if (url.pathname === '/api/live-orders') {
          const st = (url.searchParams.get('status') || '').replace(/[^a-z_]/g, '');
          const j = await ordFetch('/api/records/orders?since_id=0' + (st ? '&status=' + st : ''));
          let rows = (j.orders || []).filter(o => !mySlugs || mySlugs.includes(o.branch)).map(clean);
          rows.sort((a, b) => String(b.created).localeCompare(String(a.created)));
          return jj(200, { source: src, demo: !!j.demo, live: true, total: rows.length, rows: rows.slice(0, 150) });
        }
        const code = (url.searchParams.get('code') || '').replace(/[^A-Za-z0-9_-]/g, '');
        const o = await ordFetch('/api/records/order/' + encodeURIComponent(code));
        const od = o.order || o;
        if (mySlugs && !mySlugs.includes(od.branch)) return jj(404, { error: 'الطلب غير موجود' });
        return jj(200, { source: src, demo: !!o.demo, order: clean(od) });
      } catch (e) { return jj(502, { error: e.message, live: false }); }
    })();
    return;
  }
  if (url.pathname === '/api/records' || url.pathname === '/api/receipt') {
    const isOA = ['owner', 'admin'].includes(session.role);
    const okFeat = ['orders', 'compare', 'overview', 'costs', 'finance', 'customers', 'quality', 'hr', 'inventory', 'production', 'alerts'];
    const can = (f) => canAccess(session.role, f);
    const mask = (ph) => isOA || !ph ? (ph || '') : String(ph).replace(/\d(?=\d{3})/g, '•');
    const jj = (code, obj) => { res.writeHead(code, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
    const P = (k) => (url.searchParams.get(k) || '').trim();
    const myIds = session.scope.all ? null : session.scope.ids;
    const idCond = myIds ? ' AND o.branch_id IN (' + (myIds.join(',') || '-1') + ')' : '';
    if (url.pathname === '/api/receipt') {
      if (!can('orders') && !can('compare') && !can('overview')) return jj(403, { error: 'غير مصرح' });
      const o = q1('SELECT o.*, b.name branch, b.currency FROM orders o JOIN branches b ON b.id=o.branch_id WHERE o.code=?' + idCond, P('code'));
      if (!o) return jj(404, { error: 'الطلب غير موجود' });
      const items = q('SELECT name, price, qty, cost FROM order_items WHERE order_id=?', o.id);
      const msgs = q('SELECT kind, body, status, created FROM messages WHERE order_id=? ORDER BY created', o.id);
      return jj(200, { order: { code: o.code, branch: o.branch, currency: o.currency, name: o.name, phone: mask(o.phone), mode: o.mode, zone: o.zone, address: isOA ? o.address : '', pay: o.pay, notes: o.notes, subtotal: o.subtotal, discount: o.discount, fee: o.fee, pack: o.pack, total: o.total, coupon: o.coupon, status: o.status, created: o.created, updated: o.updated, rating: o.rating, cancel_reason: o.cancel_reason || null, cost: isOA ? o.cost : null }, items, messages: msgs, canSeeCost: isOA, source: 'نسخة طلبات تجريبية داخل تطبيق المالك (مش مربوطة بتطبيق الطلبات الحي)' });
    }
    const kind = P('kind') || 'orders';
    const need = { orders: ['orders', 'compare', 'overview'], complaints: ['quality'], inspections: ['quality'], expenses: ['finance', 'costs'], po: ['inventory'], inventory: ['inventory'], employees: ['hr'], attendance: ['hr'], production: ['production'], transfers: ['inventory'] }[kind];
    if (!need || !need.some(can)) return jj(403, { error: 'غير مصرح' });
    const from = /^\d{4}-\d{2}-\d{2}$/.test(P('from')) ? P('from') : daysAgo(29), to = /^\d{4}-\d{2}-\d{2}$/.test(P('to')) ? P('to') : todayStr();
    const askBranch = P('branch');
    const bname = session.scope.all ? askBranch : (askBranch && session.scope.names.includes(askBranch) ? askBranch : '');
    const br = bname ? q1('SELECT id,name FROM branches WHERE name=?', bname) : null;
    if (bname && !br) return jj(200, { kind, rows: [], total: 0 });
    const scopeIds = session.scope.all ? null : (br ? [br.id] : session.scope.ids);
    const LIM = 150;
    if (kind === 'orders') {
      const w = ['o.created >= ?', 'o.created < ?'], a = [msStart(from), msEnd(to)];
      if (scopeIds) { w.push('o.branch_id IN (' + (scopeIds.join(',') || '-1') + ')'); }
      const st = P('status'); if (st === 'open') w.push("o.status IN ('new','confirmed','preparing','ready','out')"); else if (st && st !== 'all') { w.push('o.status=?'); a.push(st); }
      if (['delivery', 'pickup'].includes(P('mode'))) { w.push('o.mode=?'); a.push(P('mode')); }
      if (P('zone')) { w.push('o.zone=?'); a.push(P('zone')); }
      if (P('pay')) { w.push('o.pay=?'); a.push(P('pay')); }
      if (P('coupon') === '1') { w.push("o.coupon != ''"); } else if (P('coupon')) { w.push('o.coupon=?'); a.push(P('coupon')); }
      if (P('discounted')) { w.push('o.discount > 0'); }
      if (P('rating')) { w.push('o.rating IS NOT NULL AND o.rating <= ?'); a.push(+P('rating') || 3); }
      if (P('hour') !== '') { w.push("CAST(strftime('%H', o.created/1000,'unixepoch','localtime') AS INTEGER)=?"); a.push(+P('hour')); }
      if (P('dow') !== '') { w.push("CAST(strftime('%w', o.created/1000,'unixepoch','localtime') AS INTEGER)=?"); a.push(+P('dow')); }
      if (P('day')) { w.push('o.created >= ? AND o.created < ?'); a.push(msStart(P('day')), nextDayMs(P('day'))); }
      if (P('item')) { w.push('o.id IN (SELECT order_id FROM order_items WHERE name=?)'); a.push(P('item')); }
      if (P('q')) { w.push('(o.code LIKE ? OR o.name LIKE ? OR o.phone LIKE ?)'); const l = '%' + P('q') + '%'; a.push(l, l, l); }
      const where = w.join(' AND ');
      const tot = q1(`SELECT COUNT(*) n, COALESCE(SUM(CASE WHEN b.currency='KWD' THEN o.total*${fxRate()} ELSE o.total END),0) sum FROM orders o JOIN branches b ON b.id=o.branch_id WHERE ${where}`, ...a);
      const rows = q(`SELECT o.code, b.name branch, b.currency, o.name, o.phone, o.mode, o.zone, o.pay, o.status, o.total, o.discount, o.rating, o.created, o.updated, o.cancel_reason FROM orders o JOIN branches b ON b.id=o.branch_id WHERE ${where} ORDER BY o.created DESC LIMIT ${LIM}`, ...a).map(r => ({ ...r, phone: mask(r.phone) }));
      return jj(200, { kind, source: 'نسخة طلبات تجريبية داخل تطبيق المالك (مش مربوطة بتطبيق الطلبات الحي)', rows, total: tot.n, sum_egp: tot.sum, limit: LIM, reasons_recorded: rows.filter(r => r.cancel_reason).length });
    }
    const gen = {
      complaints: ['complaints c JOIN branches b ON b.id=c.branch_id', ['c.date >= ?', 'c.date <= ?'], 'c.date DESC, c.id DESC', 'c.date, b.name branch, c.type, c.status, c.rating', 'c.branch_id'],
      inspections: ['quality_inspections c JOIN branches b ON b.id=c.branch_id', ['c.date >= ?', 'c.date <= ?'], 'c.date DESC, c.id DESC', 'c.date, b.name branch, c.score, c.inspector, c.notes', 'c.branch_id'],
      expenses: ['expenses c JOIN branches b ON b.id=c.branch_id', ['c.date >= ?', 'c.date <= ?'], 'c.date DESC, c.id DESC', 'c.date, b.name branch, c.category, c.amount, c.currency, c.description', 'c.branch_id'],
      po: ['purchase_orders c JOIN branches b ON b.id=c.branch_id JOIN suppliers s ON s.id=c.supplier_id', ['c.date >= ?', 'c.date <= ?'], 'c.date DESC, c.id DESC', 'c.date, b.name branch, s.name_ar supplier, c.total, c.currency, c.status', 'c.branch_id'],
      inventory: ['inventory_items c JOIN branches b ON b.id=c.branch_id', ['1=1', '1=1'], 'c.name_ar', 'b.name branch, c.name_ar name, c.category, c.unit, c.qty, c.min_qty, c.unit_cost, c.currency', 'c.branch_id'],
      employees: ['employees c JOIN branches b ON b.id=c.branch_id', ['1=1', '1=1'], 'c.name_ar', 'b.name branch, c.name_ar name, c.role_ar role, c.status, c.hire_date', 'c.branch_id'],
      attendance: ['attendance c JOIN employees e ON e.id=c.employee_id JOIN branches b ON b.id=e.branch_id', ['c.date >= ?', 'c.date <= ?'], 'c.date DESC, c.id DESC', 'c.date, b.name branch, e.name_ar name, c.status, c.check_in, c.check_out', 'e.branch_id'],
      production: ['production c JOIN branches b ON b.id=c.branch_id LEFT JOIN products p ON p.id=c.product_id', ['c.date >= ?', 'c.date <= ?'], 'c.date DESC, c.id DESC', 'c.date, b.name branch, p.name product, c.qty_produced, c.qty_sold, c.qty_wasted', 'c.branch_id'],
      transfers: ['stock_transfers c JOIN branches b ON b.id=c.from_branch_id', ['c.date >= ?', 'c.date <= ?'], 'c.date DESC, c.id DESC', 'c.date, b.name branch, c.item_name, c.qty, c.unit, c.status', 'c.from_branch_id'],
    }[kind];
    const w = [gen[1][0], gen[1][1]], a = gen[1][0] === '1=1' ? [] : [from, to];
    if (scopeIds) { w.push(gen[4] + ' IN (' + (scopeIds.join(',') || '-1') + ')'); }
    if (P('status')) { w.push('c.status=?'); a.push(P('status')); }
    if (P('notstatus')) { w.push('c.status != ?'); a.push(P('notstatus')); }
    if (P('type')) { w.push('c.type=?'); a.push(P('type')); }
    if (P('category')) { w.push('c.category=?'); a.push(P('category')); }
    if (kind === 'inventory' && P('low')) w.push('c.qty <= c.min_qty');
    if (P('q')) { const col = { inventory: 'c.name_ar', employees: 'c.name_ar', attendance: 'e.name_ar', production: 'p.name', po: 's.name_ar', expenses: "(c.category || ' ' || COALESCE(c.description,''))", complaints: 'c.type', inspections: "(c.inspector || ' ' || COALESCE(c.notes,''))", transfers: 'c.item_name' }[kind]; if (col) { w.push(col + ' LIKE ?'); a.push('%' + P('q') + '%'); } }
    const where = w.join(' AND ');
    const total = q1(`SELECT COUNT(*) n FROM ${gen[0]} WHERE ${where}`, ...a).n;
    const rows = q(`SELECT ${gen[3]} FROM ${gen[0]} WHERE ${where} ORDER BY ${gen[2]} LIMIT ${LIM}`, ...a);
    return jj(200, { kind, source: 'بيانات تجريبية داخل تطبيق المالك', rows, total, limit: LIM });
  }
  if (url.pathname === '/api/customers') {
    const range = rangeParam(url) || { from: daysAgo(29), to: todayStr() };
    const data = customersData(range.from, range.to, selOf(session));
    res.writeHead(200, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(data));
    return;
  }
  if (url.pathname === '/api/suppliers/share' && req.method === 'POST') {
    const jj = (code, obj) => { res.writeHead(code, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
    if (session.role !== 'owner') return jj(403, { error: 'مشاركة الموردين للمالك فقط' });
    let body = '';
    req.on('data', c => { body += c; if (body.length > 4096) req.destroy(); });
    req.on('end', () => {
      try {
        const u = JSON.parse(body);
        const sid = Number(u.id);
        if (!q1('SELECT 1 x FROM suppliers WHERE id=?', sid)) throw new Error('مورد غير موجود');
        const all = u.branches === '*';
        const names = Array.isArray(u.branches) ? u.branches : [];
        const rows = all ? ALL_BR() : names.map(n => q1('SELECT id,name FROM branches WHERE name=?', n)).filter(Boolean);
        if (!all && rows.length !== names.length) throw new Error('فرع غير موجود');
        db.prepare('DELETE FROM supplier_branches WHERE supplier_id=?').run(sid);
        const ins = db.prepare('INSERT OR IGNORE INTO supplier_branches(supplier_id, branch_id) VALUES(?,?)');
        rows.forEach(b => ins.run(sid, b.id));
        audit(session.username, 'supplier_share', 'مورد #' + sid + ' -> ' + (all ? 'كل الفروع' : rows.map(b => b.name).join('، ')));
        jj(200, { ok: true, branches: rows.map(b => b.name) });
      } catch (e) { jj(400, { ok: false, error: e.message }); }
    });
    return;
  }
  if (url.pathname === '/api/supplier-statement') {
    const id = parseInt(url.searchParams.get('id') || '0', 10);
    const sids = session.scope.all ? null : session.scope.ids;
    const sup = q1('SELECT id, name_ar name, category, country, phone, rating FROM suppliers WHERE id=?' + (sids ? ' AND id IN (SELECT supplier_id FROM supplier_branches WHERE branch_id IN (' + (sids.join(',') || '-1') + '))' : ''), id);
    if (!sup) { res.writeHead(404, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ error: 'مورد غير موجود' })); return; }
    const pos = q('SELECT p.id, p.date, p.total, p.currency, p.status, b.name branch FROM purchase_orders p JOIN branches b ON b.id=p.branch_id WHERE p.supplier_id=?' + (sids ? ' AND p.branch_id IN (' + (sids.join(',') || '-1') + ')' : '') + ' ORDER BY p.date DESC LIMIT 60', id);
    const totEgp = pos.reduce((t, p) => t + p.total * (p.currency === 'KWD' ? fxRate() : 1), 0);
    res.writeHead(200, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ supplier: sup, pos, totals: { count: pos.length, egp: Math.round(totEgp), open: pos.filter(p => p.status === 'قيد التوريد').length } }));
    return;
  }
  if (url.pathname === '/api/assistant') {
    const AR = session.role;
    const FULL = ['owner', 'admin'].includes(AR);
    const SCOPED = ['branch_manager', 'hr_manager'].includes(AR);
    if (!FULL && !(SCOPED && canAccess(AR, 'assistant'))) { res.writeHead(403, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ error: 'المساعد غير متاح لدورك' })); return; }
    if (AR === 'branch_manager' && session.scope.names.length !== 1) { res.writeHead(403, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ error: 'حسابك غير مربوط بفرع' })); return; }
    const CHIPS = FULL ? ['إيراد اليوم', 'أحسن فرع', 'المصروفات', 'الخزنة والكاش', 'المخزون', 'الشكاوى والتقييمات', 'الحضور اليوم', 'الطلبات والتوصيل']
      : AR === 'branch_manager' ? ['طلبات فرعي اليوم', 'مخزون فرعي', 'شكاوى فرعي', 'حضور فرعي']
      : ['الحضور اليوم', 'عدد الموظفين', 'الرواتب الشهرية'];
    if (url.searchParams.get('meta') === '1') { res.writeHead(200, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify({ ok: 1, chips: CHIPS, scope: FULL ? 'all' : AR === 'branch_manager' ? 'branch:' + session.scope.names[0] : 'hr', title: FULL ? 'المساعد الذكي' : AR === 'branch_manager' ? 'مساعد مدير الفرع - ' + session.scope.names[0] : 'مساعد الموارد البشرية' })); return; }
    if (!FULL) {
      const qraw = String(url.searchParams.get('q') || '').slice(0, 200);
      const nm = (t) => String(t).replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه');
      const qn2 = nm(qraw); const hs = (...ws) => ws.some(w => qn2.includes(nm(w)));
      const m0 = (v) => (Math.round(v || 0)).toLocaleString('en-US') + ' ج.م';
      const today = todayStr(); const t0 = msStart(today), t1 = msEnd(today);
      let ans;
      if (AR === 'branch_manager') {
        const bid = session.scope.ids[0]; const bn = session.scope.names[0];
        if (hs('طلب', 'ايراد', 'مبيعات', 'توصيل')) {
          const o = q1("SELECT COUNT(*) n, COALESCE(SUM(total),0) t FROM orders WHERE branch_id=? AND created>=? AND created<? AND status='delivered'", bid, t0, t1);
          const ip = q1("SELECT COUNT(*) n FROM orders WHERE branch_id=? AND status IN ('new','confirmed','preparing','ready','out')", bid);
          ans = `فرع ${bn} اليوم: ${o.n} طلب مسلّم بإيراد ${m0(o.t)}. قيد التنفيذ الآن: ${ip.n}.`;
        } else if (hs('مخزون', 'نواقص', 'ناقص')) {
          const low = q('SELECT name_ar, qty, min_qty, unit FROM inventory_items WHERE branch_id=? AND qty<min_qty ORDER BY (qty/min_qty) LIMIT 5', bid);
          const c = q1('SELECT COUNT(*) c FROM inventory_items WHERE branch_id=? AND qty<min_qty', bid).c;
          ans = c ? `في فرع ${bn} ${c} صنف تحت حد الطلب. أقلهم: ${low.map(i => `${i.name_ar} (${i.qty} ${i.unit})`).join('، ')}.` : `لا توجد نواقص في فرع ${bn}.`;
        } else if (hs('شكاوى', 'شكوى', 'تقييم')) {
          const c = q1("SELECT COUNT(*) c FROM complaints WHERE branch_id=? AND status != 'تم الحل'", bid).c;
          const r = q1('SELECT AVG(rating) a FROM orders WHERE branch_id=? AND rating IS NOT NULL', bid).a;
          ans = `فرع ${bn}: شكاوى غير محلولة ${c}. متوسط تقييم العملاء ${r ? r.toFixed(1) + '★' : '—'}.`;
        } else if (hs('حضور', 'موظف', 'عمال', 'وردية')) {
          const p = q1("SELECT COUNT(*) c FROM attendance a JOIN employees e ON e.id=a.employee_id WHERE e.branch_id=? AND a.date=? AND a.status IN ('حاضر','متأخر')", bid, today).c;
          const tot = q1("SELECT COUNT(*) c FROM employees WHERE branch_id=? AND status='نشط'", bid).c;
          ans = `حضور فرع ${bn} اليوم: ${p} من ${tot} موظف.`;
        } else ans = 'أنا مساعد فرعك فقط. اسألني عن: طلبات وإيراد فرعك اليوم، مخزون الفرع، الشكاوى والتقييمات، أو الحضور. باقي البيانات خارج نطاق دورك.';
      } else {
        if (hs('حضور', 'غياب', 'غايب', 'تاخير', 'متاخر')) {
          const rows = q("SELECT b.name, SUM(CASE WHEN a.status IN ('حاضر','متأخر') THEN 1 ELSE 0 END) p, SUM(CASE WHEN a.status='غائب' THEN 1 ELSE 0 END) ab, SUM(CASE WHEN a.status='متأخر' THEN 1 ELSE 0 END) late, SUM(CASE WHEN a.status='إجازة' THEN 1 ELSE 0 END) lv FROM attendance a JOIN employees e ON e.id=a.employee_id JOIN branches b ON b.id=e.branch_id WHERE a.date=? GROUP BY b.id", today);
          ans = rows.length ? 'حضور اليوم - ' + rows.map(r => `${r.name}: حاضر ${r.p}، غائب ${r.ab}، متأخر ${r.late}، إجازة ${r.lv}`).join(' | ') : 'لا يوجد تسجيل حضور اليوم.';
        } else if (hs('عدد', 'موظف', 'عمال', 'قوه')) {
          const rows = q("SELECT b.name, COUNT(*) n FROM employees e JOIN branches b ON b.id=e.branch_id WHERE e.status='نشط' GROUP BY b.id");
          ans = `عدد الموظفين النشطين ${rows.reduce((t, r) => t + r.n, 0)} - ` + rows.map(r => `${r.name}: ${r.n}`).join('، ') + '.';
        } else if (hs('راتب', 'رواتب', 'مرتب', 'مرتبات')) {
          const rows = q("SELECT b.name, SUM(CASE WHEN e.currency='KWD' THEN e.salary*" + fxRate() + " ELSE e.salary END) t FROM employees e JOIN branches b ON b.id=e.branch_id WHERE e.status='نشط' GROUP BY b.id");
          ans = `الرواتب الشهرية ${m0(rows.reduce((t, r) => t + r.t, 0))} - ` + rows.map(r => `${r.name}: ${m0(r.t)}`).join('، ') + '.';
        } else ans = 'أنا مساعد الموارد البشرية فقط. اسألني عن: الحضور والغياب اليوم، عدد الموظفين، أو الرواتب الشهرية. باقي البيانات خارج نطاق دورك.';
      }
      res.writeHead(200, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify({ ok: 1, q: qraw, answer: ans, demo: false })); return;
    }
    const question = String(url.searchParams.get('q') || '').slice(0, 200);
    (async () => {
      const ov = api['/api/overview'](30, null, selOf(session));
      const k = ov.kpis || {};
      const money0 = (v) => (Math.round(v || 0)).toLocaleString('en-US') + ' ج.م';
      let ans = '';
      const norm = (t) => String(t).replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه');
      const qn = norm(question);
      const has = (...ws) => ws.some(w => qn.includes(norm(w)));
      if (has('إيراد', 'مبيعات', 'دخل')) {
        ans = `إيراد اليوم ${money0(k.revenueToday)} من ${k.ordersToday || 0} طلب. إيراد آخر 30 يوم ${money0(k.revenue30)} ومتوسط الفاتورة ${k.orders30 ? money0(k.revenue30 / k.orders30) : '—'}.`;
      } else if (has('أحسن', 'أفضل', 'أعلى فرع', 'اقوى فرع', 'أقوى فرع')) {
        const bs = (ov.byBranch || []).slice().sort((a, b) => (b.revenue_today || 0) - (a.revenue_today || 0));
        ans = bs.length ? `أعلى فرع اليوم: ${bs[0].name} بإيراد ${money0(bs[0].revenue_today * (bs[0].currency === 'KWD' ? fxRate() : 1))} (${bs[0].orders_today} طلب).` : 'لا توجد بيانات فروع اليوم.';
      } else if (has('مصروف', 'تكاليف', 'تكلفة')) {
        const fin = api['/api/finance'](30, null, selOf(session));
        const top = (fin.catTotals || []).slice(0, 3).map(c => `${c.category}: ${money0(c.total)}`).join('، ');
        ans = `مصروفات التشغيل آخر 30 يوم ${money0((fin.dailyExp || []).reduce((t, x) => t + x.exp, 0))}. أكبر البنود: ${top || 'لا يوجد'}. تكلفة الأكل ${k.revenue30 ? (k.cost30 / k.revenue30 * 100).toFixed(1) : '—'}٪ من الإيراد.`;
      } else if (has('خزنة', 'بنك', 'سيولة') || (has('كاش') && !has('كاشير'))) {
        const acc = await getAccountsFeed();
        ans = acc.live ? `الخزنة الرئيسية ${money0(acc.accounts.treasury)}، البنك ${money0(acc.accounts.bank)}، الأدراج ${money0(acc.accounts.drawers)}. داخل اليوم ${money0(acc.accounts.today_in)} وخارج ${money0(acc.accounts.today_out)}.` : 'نظام الحسابات غير متاح حالياً.';
      } else if (has('مخزون', 'نواقص', 'ناقص')) {
        const inv = api['/api/inventory'] ? api['/api/inventory'](30, null, selOf(session)) : null;
        const low = (ov.byBranch || []).reduce((t, b) => t + (b.low_stock || 0) + (b.low_products || 0), 0);
        ans = low ? `في ${low} صنف تحت حد الطلب عبر الفروع. راجع تبويب المخزون والموردين للتفاصيل وأوامر الشراء المفتوحة.` : 'لا توجد نواقص تحت حد الطلب حالياً.';
      } else if (has('شكاوى', 'شكوى', 'تقييم')) {
        const comp = q1("SELECT COUNT(*) c FROM complaints WHERE status != 'تم الحل'").c;
        const lowStock = (ov.byBranch || []).reduce((t, b) => t + (b.low_stock || 0) + (b.low_products || 0), 0);
        const rated = (ov.byBranch || []).filter(b => b.rating).map(b => `${b.name}: ${b.rating.toFixed(1)}★`);
        ans = `شكاوى غير محلولة: ${comp}. أصناف تحت حد الطلب: ${lowStock}. متوسط التقييمات حسب الفرع: ${rated.join('، ') || 'لا يوجد'}.`;
      } else if (has('حضور', 'موظف', 'عمال', 'وردية')) {
        const st = (ov.byBranch || []).map(b => `${b.name}: ${b.staff_today}/${b.staff_total}`);
        ans = `الحضور اليوم حسب الفرع - ${st.join('، ')}. الرواتب الشهرية ${money0(k.payroll30)}.`;
      } else if (has('طلب', 'توصيل', 'زمن')) {
        const ord = api['/api/orders'](30, null, selOf(session));
        const kk = ord.kpis || {};
        ans = `طلبات اليوم: ${k.ordersToday || 0}. متوسط زمن التوصيل ${kk.avg_del_min ? kk.avg_del_min.toFixed(0) + ' دقيقة' : '—'} ونسبة الإلغاء ${kk.total ? (kk.cancelled / kk.total * 100).toFixed(1) + '٪' : '—'}.`;
      } else {
        ans = 'أسألني عن: إيراد اليوم، أحسن فرع، المصروفات، الخزنة والكاش، المخزون والنواقص، الشكاوى والتقييمات، الحضور، أو الطلبات والتوصيل.';
      }
      return { ok: 1, q: question, answer: ans, demo: !ov.liveSales };
    })().then(r => { res.writeHead(200, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(r)); })
      .catch(e => { res.writeHead(500, SEC_HEADERS); res.end(JSON.stringify({ error: e.message })); });
    return;
  }
  if (url.pathname === '/api/finance') {
    const d = parseInt(url.searchParams.get('days') || '30', 10);
    const days = [7, 30, 90].includes(d) ? d : 30;
    const range = rangeParam(url);
    const liveDays = liveDaysFor(range);
    const liveOk = liveDays > 0;
    (getSummary(liveDays || days).catch(() => ({ live: false }))).then(async sum => {
      const data = api['/api/finance'](days, range, selOf(session));
      const glRange = range || { from: daysAgo(29), to: todayStr() };
      data.gl = buildGL(await getAccMovements(glRange.from, glRange.to), glRange.from, glRange.to);
      const fbc = branchConds(selOf(session)), fbq = fbc.bq;
      data.codPending = q(`SELECT b.name branch, b.currency, SUM(o.total) total, COUNT(*) n FROM orders o JOIN branches b ON b.id=o.branch_id WHERE o.mode='delivery' AND o.status IN ('new','confirmed')${fbq} GROUP BY b.id`);
      data.poOpen = q(`SELECT p.id, p.date, p.total, p.currency, s.name_ar supplier, b.name branch FROM purchase_orders p JOIN suppliers s ON s.id=p.supplier_id JOIN branches b ON b.id=p.branch_id WHERE p.status='قيد التوريد'${fbq} ORDER BY p.date LIMIT 15`);
      if (sum.live && sum.summary && sum.summary.cogs_coverage) data.coverage = { pct: sum.summary.cogs_coverage.pct != null ? sum.summary.cogs_coverage.pct : sum.summary.cogs_coverage.pct_known, pct_complete: sum.summary.cogs_coverage.pct != null, unmapped: sum.summary.cogs_coverage.unmapped_item_count, reliable: sum.summary.margin_reliable !== false };
      if (sum.summary && Array.isArray(sum.summary.day_close)) data.dayClose = sum.summary.day_close.map(x => ({ branch: SLUG_BRANCH[x.branch] || x.branch, date: x.date, z: !!x.z_report_done, variance: x.cash_variance, open: x.open_orders, checklist: !!x.checklist_complete, stock: !!x.stock_counted, waste: !!x.waste_logged }));
      if (sum.live && sum.summary && typeof sum.summary.labor_cost === 'number') {
        const s0 = sum.summary;
        data.labor = { live: !!s0.labor_live, labor_cost: s0.labor_cost, labor_pct: s0.labor_pct, prime_cost_pct: s0.prime_cost_pct, basis: s0.labor_basis || null,
          branches: (s0.branches || []).map(b => ({ branch: b.branch, labor_cost: b.labor_cost, labor_hours: b.labor_hours, shifts: b.shifts, labor_live: !!b.labor_live, labor_demo: !!b.labor_demo })) };
      }
      if (sum.live && sum.summary && sum.summary.labor) {
        const L = sum.summary.labor;
        data.labor = { live: L.complete, complete: L.complete, labor_cost: L.cost, labor_pct: L.labor_pct, hours: L.hours, overtime_hours: L.overtime_hours, prime_cost: L.prime_cost, prime_cost_pct: L.prime_cost_pct, basis: 'cost-app',
          branches: L.by_branch.map(b => ({ branch: b.branch, labor_cost: b.cost, labor_pct: b.labor_pct, revenue: b.revenue, labor_live: L.complete, labor_demo: !L.complete })), daily: L.daily };
      }
      res.writeHead(200, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(scopeData(data, selOf(session))));
    }).catch(e => { res.writeHead(500, SEC_HEADERS); res.end(JSON.stringify({ error: e.message })); });
    return;
  }
  // management targets: the cost app is the system of record (coordinator contract). Owner app proxies read/write.
  const Jt = (code, obj) => { res.writeHead(code, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
  if (url.pathname === '/api/targets' && req.method === 'GET') {
    fetch(COST_FEED + '/api/targets', { headers: { 'x-fh-key': COST_OWNER_KEY }, signal: AbortSignal.timeout(3000) })
      .then(r => r.json().then(j => Jt(r.status, { ...j, live: r.ok, slugs: SLUG_BRANCH })).catch(() => Jt(502, { error: 'رد غير صالح من تطبيق التكاليف' })))
      .catch(e => Jt(502, { error: 'تطبيق التكاليف غير متاح: ' + e.message }));
    return;
  }
  if (url.pathname === '/api/targets' && req.method === 'POST') {
    if (!['owner', 'general_manager'].includes(session.role)) return Jt(403, { error: 'للمالك فقط' });
    let body = '';
    req.on('data', c => { body += c; if (body.length > 8192) req.destroy(); });
    req.on('end', () => {
      try {
        const b = JSON.parse(body);
        const bad = [b.global && typeof b.global !== 'object', b.branches && typeof b.branches !== 'object'].some(Boolean);
        if (bad || (!b.global && !b.branches)) return Jt(400, { error: 'global{} أو branches{} مطلوب' });
      } catch (e) { return Jt(400, { error: 'JSON غير صالح' }); }
      fetch(COST_FEED + '/api/targets', { method: 'POST', headers: { 'content-type': 'application/json', 'x-fh-key': COST_OWNER_KEY }, body, signal: AbortSignal.timeout(4000) })
        .then(async r => { const j = await r.json().catch(() => ({})); if (r.ok) audit(session.username, 'targets_update', 'حدّث أهداف الإدارة في تطبيق التكاليف' + (() => { try { const t = JSON.parse(body); const n = (t.global ? Object.keys(t.global).length : 0) + (t.branches ? Object.keys(t.branches).length : 0); return n ? ' (' + n + ' هدف)' : ''; } catch (e) { return ''; } })()); Jt(r.status, j); })
        .catch(e => Jt(502, { error: 'تطبيق التكاليف غير متاح: ' + e.message }));
    });
    return;
  }
  // CSV export of the live sales summary (daily + per-branch) - opens in Excel (UTF-8 BOM)
  if (url.pathname === '/api/export/sales.csv' && req.method === 'GET') {
    if (!['owner', 'general_manager'].includes(session.role)) return J(403, { error: 'للمالك فقط' });
    const d = parseInt(url.searchParams.get('days') || '30', 10);
    const days = [7, 30, 90].includes(d) ? d : 30;
    getSummary(days).then(sum => {
      const esc = v => { const s = String(v === null || v === undefined ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
      const rows = [];
      const live = sum.live ? 'مباشر' : 'تجريبي';
      rows.push(['تقرير المبيعات', 'آخر ' + days + ' يوم', 'مصدر البيانات: ' + live].join(','));
      rows.push('');
      const s0 = sum.summary || { daily: [], branches: [] };
      rows.push('التاريخ,الإيراد');
      s0.daily.forEach(x => rows.push([x.date, x.revenue].join(',')));
      rows.push('');
      rows.push('الفرع,الإيراد,الطلبات,متوسط الطلب,تكلفة البضاعة,تكلفة العمالة,ساعات العمل,نسبة الهالك %');
      const r2 = v => typeof v === 'number' ? Math.round(v * 100) / 100 : v;
      s0.branches.forEach(b => {
        rows.push([SLUG_BRANCH[b.branch] || b.branch, r2(b.revenue), b.orders || '', b.orders ? Math.round(b.revenue / b.orders) : '', b.cogs === undefined ? '' : r2(b.cogs), b.labor_cost === undefined ? '' : r2(b.labor_cost), b.labor_hours === undefined ? '' : r2(b.labor_hours), b.waste_pct === undefined ? '' : r2(b.waste_pct)].map(esc).join(','));
      });
      const csv = '\uFEFF' + rows.join('\r\n');
      audit(session.username, 'export_csv', 'صدّر تقرير مبيعات CSV (' + days + ' يوم)');
      res.writeHead(200, { ...SEC_HEADERS, 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="demo-sales-' + days + 'd.csv"' });
      res.end(csv);
    }).catch(e => { res.writeHead(500, SEC_HEADERS); res.end(JSON.stringify({ error: e.message })); });
    return;
  }
  // cost-app recipe CSV template (owner-only, session-protected): proxied so the owner
  // can download it from here. Import stays in the cost app (dry-run by default).
  if (url.pathname === '/api/menu/recipe-template') {
    (async () => {
      try {
        const sid = await costSession();
        if (!sid) { res.writeHead(503, SEC_HEADERS); return res.end(JSON.stringify({ error: 'cost feed unavailable' })); }
        const r = await fetch(COST_FEED + '/api/menu/recipe-template.csv', { headers: { cookie: sid }, signal: AbortSignal.timeout(5000) });
        if (r.status === 401) costSid = null;
        if (!r.ok) { res.writeHead(502, SEC_HEADERS); return res.end(JSON.stringify({ error: 'template unavailable (' + r.status + ')' })); }
        const csv = await r.text();
        res.writeHead(200, { ...SEC_HEADERS, 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename=recipe-template.csv', 'Cache-Control': 'no-store' });
        res.end(csv);
      } catch (e) { res.writeHead(502, SEC_HEADERS); res.end(JSON.stringify({ error: e.message })); }
    })();
    return;
  }
  if (url.pathname === '/api/menu') {
    getMenuFeed().then(mf => {
      const data = api['/api/menu']();
      if (mf.live) data.menuFeed = mf.menu;
      res.writeHead(200, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(scopeData(data, selOf(session))));
    }).catch(e => { res.writeHead(500, SEC_HEADERS); res.end(JSON.stringify({ error: e.message })); });
    return;
  }
  if (url.pathname === '/api/inventory') {
    Promise.all([Promise.resolve(api['/api/inventory'](parseInt(url.searchParams.get('days') || '30', 10), rangeParam(url), selOpsOf(session))), getWarehouseFeed()]).then(([data, wh]) => {
      data.warehouse = wh;
      res.writeHead(200, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(scopeData(data, selOpsOf(session))));
    }).catch(e => { res.writeHead(500, SEC_HEADERS); res.end(JSON.stringify({ error: e.message })); });
    return;
  }
  if (url.pathname === '/api/hr') {
    const month = cairoToday().slice(0, 7);
    const range = rangeParam(url);
    Promise.all([getPayrollFeed(month), getSummary(30)]).then(([pf, sum]) => {
      const data = api['/api/hr'](30, range);
      if (sum.live && sum.summary && sum.summary.labor) data.laborBlock = sum.summary.labor;
      const localHead = (data.payroll || []).reduce((s, p) => s + (p.headcount || 0), 0);
      data.costPayroll = (pf.live && pf.payroll && (pf.payroll.employees || []).length >= localHead * 0.5) ? pf.payroll : null;
      scopeData(data, selOf(session));
      res.writeHead(200, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(data));
    }).catch(e => { res.writeHead(500, SEC_HEADERS); res.end(JSON.stringify({ error: e.message })); });
    return;
  }
  if (api[url.pathname]) {
    const d = parseInt(url.searchParams.get('days') || '30', 10);
    const days = [7, 30, 90].includes(d) ? d : 30;
    // فلتر الفرع بيتطبق في السيرفر: المالك يختار فرع من الترويسة (?branch=) والسيرفر بيرفض
    // أي فرع برّه صلاحيات الجلسة، وبيرجع لصلاحيات المستخدم نفسه لو الاختيار مش مسموح.
    const scope = selOf(session);
    const qBranch = branchNameFrom(url.searchParams.get('branch') || '');
    const sel = (qBranch && (!scope || scope.includes(qBranch))) ? [qBranch] : scope;
    res.writeHead(200, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(scopeData(api[url.pathname](days, rangeParam(url), sel), sel)));
    return;
  }
  if (url.pathname.startsWith('/shared/')) {
    if (!/^(fh-ui\.js|fh-ui\.css)$/.test(path.basename(url.pathname))) { res.writeHead(404, SEC_HEADERS); res.end('not found'); return; }
    const sp = path.join(__dirname, '..', '..', 'shared', path.basename(url.pathname));
    fs.readFile(sp, (err, buf) => {
      if (err) { res.writeHead(404, SEC_HEADERS); res.end('not found'); return; }
      res.writeHead(200, { ...SEC_HEADERS, 'Content-Type': MIME[path.extname(sp)] || 'application/octet-stream', 'Cache-Control': 'max-age=600' });
      res.end(buf);
    });
    return;
  }
  let p = url.pathname === '/' ? '/index.html' : url.pathname;
  const file = path.join(__dirname, 'public', path.normalize(p).replace(/^([.][.][/\\])+/, ''));
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, SEC_HEADERS); res.end('not found'); return; }
    const ext = path.extname(file);
    const mime = MIME[ext] || 'application/octet-stream';
    const cache = ext === '.html' ? 'no-cache' : 'max-age=3600';
    const texty = /^text\/|javascript|svg|json/.test(mime);
    const h = { ...SEC_HEADERS, 'Content-Type': mime, 'Cache-Control': cache };
    if (texty && data.length > 1024 && /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''))) {
      res.writeHead(200, { ...h, 'Content-Encoding': 'gzip', 'Vary': 'Accept-Encoding' });
      res.end(zlib.gzipSync(data));
    } else { res.writeHead(200, h); res.end(data); }
  });
};
// one bad request (for example a database error) must never take the whole app down: answer 500 and keep running
const server = http.createServer((req, res) => {
  // v3.54: فحص حياة مفتوح للجميع (بيدق من اللانشر) — مش بيانات
  // v3.68: عقد خدمة — عدّاد الفشل (الهب بيسأل بمفتاح الخدمة، وفحص الإقلاع كذلك)
  if (String(req.url).split('?')[0] === '/api/failures') {
    const svc = String(req.headers['x-fh-service'] || '');
    const k = String(process.env.FH_SESSION_KEY || '');
    const okKey = !!svc && k.length > 0 && svc.length === k.length && require('crypto').timingSafeEqual(Buffer.from(svc), Buffer.from(k));
    if (!okKey) { res.writeHead(401, { 'content-type': 'application/json; charset=utf-8' }); return res.end(JSON.stringify({ error: 'login required' })); }
    const mq = /[?&]minutes=(\d+)/.exec(String(req.url));
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    return res.end(JSON.stringify(require('../../shared/failures.cjs').health(mq ? Number(mq[1]) : 60)));
  }
  if (String(req.url).split('?')[0] === '/api/health') {
    res.writeHead(200, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify(Object.assign({ ok: true, app: 'owner' }, BUILD_ID_JSON)));
  }
  // v3.81: جاهزية بتفصيل — قاعدة · ترحيلات
  if (String(req.url).split('?')[0] === '/api/ready') {
    const checks = [];
    try { const r = db.prepare('SELECT 1 AS x').get(); checks.push({ name: 'db_read', ok: !!r && r.x === 1, detail: 'select 1' }); }
    catch (e) { checks.push({ name: 'db_read', ok: false, detail: String(e && e.message || e).slice(0, 90) }); }
    try { const v = M.currentVersion(db, 'owner'); checks.push({ name: 'migrations', ok: v >= 1, detail: 'schema_migrations v' + v }); }
    catch (e) { checks.push({ name: 'migrations', ok: false, detail: 'تعذّر قراءة schema_migrations: ' + String(e && e.message || e).slice(0, 70) }); }
    const body = hr.ready('owner', checks);
    res.writeHead(body.ok ? 200 : 503, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify(body));
  }
  // v2.51: بوابة الجلسة الموحّدة
  if (!require('../../shared/sso-app.cjs').gate(req, res, 'owner')) return;
  try { ownerHandler(req, res); }
  catch (e) { console.error('request failed:', req.method, String(req.url).split('?')[0], e && e.message); if (!res.headersSent) { try { res.writeHead(500, SEC_HEADERS); res.end('server error'); } catch {} } else { try { res.end(); } catch {} } }
});
process.on('uncaughtException', (e) => console.error('uncaught:', e && e.message));
process.on('unhandledRejection', (e) => console.error('unhandled:', e && e.message));

// ---- Live ordering-app feed (read-only, server-side, permission + branch gated)
const ORD_URL_FILE = path.join(os.tmpdir(), 'ordering-feed.url');
function ordBase() { try { const u = fs.readFileSync(ORD_URL_FILE, 'utf8').trim(); if (u) return u.replace(/\/$/, ''); } catch (e) {} return (process.env.ORDERING_FEED_URL || '').replace(/\/$/, ''); }
const ORD_KEY = process.env.ORDERING_FEED_KEY || '';
const BR_SLUG = { 'فرع ١': 'b1', 'فرع ٢': 'b2', 'فرع ٣': 'b4', 'فرع ٤': 'b3' };
const BR_NAME = Object.fromEntries(Object.entries(BR_SLUG).map(([a, b]) => [b, a]));
async function ordFetch(path) {
  const base = ordBase();
  if (!base || !ORD_KEY) throw new Error('مصدر الطلبات الحي غير مضبوط');
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 6000);
  try {
    const r = await fetch(base + path, { headers: { Authorization: 'Bearer ' + ORD_KEY }, signal: ac.signal });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
    return j;
  } catch (e) { throw new Error(e.name === 'AbortError' ? 'تطبيق الطلبات لا يرد' : e.message); } finally { clearTimeout(t); }
}

const PORT = process.env.PORT || 8090;
server.headersTimeout = 15000; server.requestTimeout = 60000; server.keepAliveTimeout = 5000; server.maxHeadersCount = 60; // slow-client (slowloris) limits
applyLinks();  // v2.25: روابط التطبيقات المحفوظة في القاعدة (لو .env فاضي)
server.listen(PORT, () => console.log(`Nour El Bahr owner app on http://localhost:${PORT}`));
