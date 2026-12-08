'use strict';
// Nour El Bahr warehouse (المخزن) - standalone app. Node 22+, no dependencies. DEMO data.
const os = require('os'), http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const BS = require('../../shared/build-stamp.cjs');
const BUILD_ID_JSON = (() => { const r = BS.readStamp(path.join(__dirname, 'public')); return { build_id: r.stamp, build_reason: r.reason }; })();
const hr = require('../../shared/health-ready.cjs');
const { DatabaseSync } = require('node:sqlite');
const { hubName } = require('../../shared/hub-name.cjs'); // v3.50: اسم العرض من الهب
const PORT = +process.env.PORT || 3007;
const DB_PATH = process.env.WH_DB || path.join(__dirname, 'warehouse.db');
const BK_DIR = process.env.WH_BACKUP_DIR || path.join(path.dirname(DB_PATH), 'backups');
const COST_URL = process.env.COST_URL || '';           // e.g. http://localhost:3003
// v3.96 (R3): المفتاح المشترك COST_KEY فاضي في اللانشر عن قصد، فالـoutbox كان بيفضل pending للأبد
// (حتى الصرف والتحويل مكانوش بيوصلوا). المخزن عنده مفتاحه المسجّل عند التكاليف باسم المصدر warehouse.
const COST_KEY = process.env.WH_FEED_KEY || process.env.COST_KEY || '';
const ACC_URL = process.env.ACC_URL || '';             // accounting ledger (optional)
const ACC_KEY = process.env.ACC_FEED_KEY || '';           // key the cost app issued for source "warehouse"
const HTTPS = process.env.HTTPS === '1';
const BIG_LIMIT_DEFAULT = +process.env.WH_BIG_LIMIT || 1000000; // EGP: bigger single receipts / stock-count differences need the owner
const WORKER_ISSUE_LIMIT = +process.env.WH_WORKER_LIMIT || 5000; // EGP per single issue for the worker role
const COLD_MAX_C = 4;                                   // fish above this at receiving is flagged
const EXPIRY_SOON_DAYS = +process.env.WH_EXPIRY_DAYS || 2;
const VERSION = 'warehouse-0.1-demo';

// staged restore (owner screen): swap the uploaded backup in before the database is opened. Same on Windows.
try { const rf = DB_PATH + '.restore'; if (fs.existsSync(rf)) { if (fs.existsSync(DB_PATH)) fs.renameSync(DB_PATH, DB_PATH + '.before-restore-' + Date.now()); for (const x of ['-wal', '-shm']) { try { fs.unlinkSync(DB_PATH + x); } catch {} } fs.renameSync(rf, DB_PATH); console.log('Backup restored'); } } catch (e) { console.error('restore apply failed:', e.message); }
const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode=WAL;PRAGMA busy_timeout=5000;PRAGMA synchronous=NORMAL;PRAGMA foreign_keys=ON');
db.exec(`
CREATE TABLE IF NOT EXISTS wh_settings(key TEXT PRIMARY KEY,value TEXT,updated_by TEXT,updated_at TEXT);
CREATE TABLE IF NOT EXISTS branches(id INTEGER PRIMARY KEY,name TEXT,slug TEXT);
CREATE TABLE IF NOT EXISTS items(id INTEGER PRIMARY KEY,name TEXT UNIQUE,unit TEXT,category TEXT,min_qty REAL DEFAULT 0,avg_cost REAL DEFAULT 0,perishable INT DEFAULT 0,shelf_days INT,active INT DEFAULT 1);
CREATE TABLE IF NOT EXISTS suppliers(id INTEGER PRIMARY KEY,name TEXT UNIQUE,phone TEXT,active INT DEFAULT 1);
CREATE TABLE IF NOT EXISTS po(id INTEGER PRIMARY KEY,ts TEXT,supplier_id INT,status TEXT,user TEXT,note TEXT);
CREATE TABLE IF NOT EXISTS po_lines(id INTEGER PRIMARY KEY,po_id INT,item_id INT,qty REAL,price REAL,received REAL DEFAULT 0);
CREATE TABLE IF NOT EXISTS lots(id INTEGER PRIMARY KEY,item_id INT,qty REAL,unit_cost REAL,received_at TEXT,expires_at TEXT,supplier_id INT,temp_c REAL,po_id INT,flag TEXT,seeded INT DEFAULT 0);
CREATE TABLE IF NOT EXISTS moves(id INTEGER PRIMARY KEY,ts TEXT,kind TEXT,item_id INT,lot_id INT,qty REAL,unit_cost REAL,branch_id INT,supplier_id INT,po_id INT,reason TEXT,note TEXT,user TEXT,idem TEXT UNIQUE,seeded INT DEFAULT 0);
CREATE TABLE IF NOT EXISTS counts(id INTEGER PRIMARY KEY,ts TEXT,item_id INT,system_qty REAL,counted_qty REAL,diff REAL,diff_cost REAL,user TEXT);
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,username TEXT UNIQUE,name TEXT,role TEXT,salt TEXT,hash TEXT,must_change INT DEFAULT 0,active INT DEFAULT 1,fails INT DEFAULT 0,locked_until INT DEFAULT 0,created TEXT);
CREATE TABLE IF NOT EXISTS sessions(h TEXT PRIMARY KEY,user_id INT,created INT,last INT);
CREATE TABLE IF NOT EXISTS temp_grants(event_id TEXT PRIMARY KEY, employee_code TEXT, wh INT, starts_at TEXT, ends_at TEXT, status TEXT, loan_id TEXT, cancel_event_id TEXT, source TEXT, demo INT DEFAULT 1, created_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS temp_grants_event ON temp_grants(event_id);
CREATE INDEX IF NOT EXISTS temp_grants_code ON temp_grants(employee_code, status);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY,ts TEXT,user TEXT,role TEXT,action TEXT,detail TEXT,ip TEXT);
CREATE TABLE IF NOT EXISTS outbox(id INTEGER PRIMARY KEY,event_id TEXT UNIQUE,payload TEXT,status TEXT DEFAULT 'pending',tries INT DEFAULT 0,last_error TEXT,ts TEXT,sent_ts TEXT);
CREATE TABLE IF NOT EXISTS acc_outbox(id INTEGER PRIMARY KEY,event_id TEXT UNIQUE,payload TEXT,status TEXT DEFAULT 'pending',tries INT DEFAULT 0,last_error TEXT,ts TEXT,sent_ts TEXT);
CREATE TABLE IF NOT EXISTS api_keys(consumer TEXT PRIMARY KEY,hash TEXT,active INT DEFAULT 1,last_used TEXT);
CREATE TABLE IF NOT EXISTS par_levels(item_id INT NOT NULL, wh INT NOT NULL, par_qty REAL NOT NULL, updated TEXT, PRIMARY KEY(item_id, wh));
CREATE INDEX IF NOT EXISTS ix_lots_item ON lots(item_id);CREATE INDEX IF NOT EXISTS ix_moves_ts ON moves(ts);CREATE INDEX IF NOT EXISTS ix_moves_idem ON moves(idem);
`);
const q = (s, ...a) => db.prepare(s).all(...a), one = (s, ...a) => db.prepare(s).get(...a), run = (s, ...a) => db.prepare(s).run(...a);
const now = () => new Date().toISOString();
const tx = fn => { db.exec('BEGIN IMMEDIATE'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { try { db.exec('ROLLBACK'); } catch {} throw e; } };
class Rej extends Error { constructor(code, msg, extra) { super(msg); this.code = code; this.extra = extra || {}; } }

// ---------- roles (enforced on the server for every request) ----------
const ROLE_AR = { general_manager: 'مدير عام (كل الفروع)', owner: 'المالك', storekeeper: 'أمين مخزن', worker: 'موظف مخزن', viewer: 'مراجع (قراءة فقط)' };
const PERMS = {
  owner: ['view', 'cost', 'receive', 'issue', 'transfer', 'transfer_price', 'waste', 'count', 'po', 'supplier', 'item', 'audit', 'users', 'keys', 'roles', 'outbox', 'dayclose', 'dayreopen'],
  general_manager: ['view', 'cost', 'receive', 'issue', 'transfer', 'transfer_price', 'waste', 'count', 'po', 'supplier', 'item', 'audit', 'roles', 'outbox', 'dayclose', 'dayreopen'],
  storekeeper: ['view', 'cost', 'receive', 'issue', 'transfer', 'transfer_price', 'waste', 'count', 'po', 'supplier', 'item', 'audit', 'outbox', 'dayclose'],
  worker: ['view', 'receive', 'issue'],
  viewer: ['view', 'cost', 'audit']
};
// the map above is the starting point: it is copied into role_perms once, and top management edits it from the roles screen (owner stays fixed)
const PERM_AR = { view: 'عرض المخزون', cost: 'رؤية التكلفة والأسعار', receive: 'استلام بضاعة', issue: 'صرف لفرع', transfer: 'تحويل بين الفروع', transfer_price: 'تحديد سعر التحويل', waste: 'تسجيل هالك', count: 'جرد', po: 'أوامر الشراء', supplier: 'الموردين', item: 'إدارة الأصناف', audit: 'سجل العمليات', outbox: 'الربط وإعادة الإرسال', dayclose: 'إقفال اليوم', dayreopen: 'إعادة فتح يوم مقفول' };
const OWNER_ONLY_PERMS = ['users', 'keys', 'roles']; // never grantable to another role
const DEFAULT_PERMS = JSON.parse(JSON.stringify(PERMS));
db.exec('CREATE TABLE IF NOT EXISTS role_perms(role TEXT NOT NULL, perm TEXT NOT NULL, PRIMARY KEY(role, perm))');
function loadPerms() {
  if (!db.prepare('SELECT COUNT(*) c FROM role_perms').get().c) { const ins = db.prepare('INSERT OR IGNORE INTO role_perms(role,perm) VALUES(?,?)'); for (const [r, ps] of Object.entries(DEFAULT_PERMS)) if (r !== 'owner') for (const pm of ps) ins.run(r, pm); }
  for (const r of Object.keys(DEFAULT_PERMS)) PERMS[r] = r === 'owner' ? DEFAULT_PERMS.owner.slice() : db.prepare('SELECT perm FROM role_perms WHERE role=?').all(r).map(x => x.perm).filter(x => !OWNER_ONLY_PERMS.includes(x) || DEFAULT_PERMS[r].includes(x));
}
loadPerms();
const UNRESTRICTED = ['owner', 'general_manager']; // see and act on every branch; everyone else is locked to the branch on their user record
const can = (u, p) => !!(u && PERMS[u.role] && PERMS[u.role].includes(p));

// ---------- password hashing ----------
const hashPw = (pw, salt) => crypto.scryptSync(pw, salt, 32).toString('hex');
const eqs = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
function pwPolicy(pw) { if (typeof pw !== 'string' || pw.length < 8 || pw.length > 100) return 'كلمة السر لازم 8 حروف على الأقل'; if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'كلمة السر لازم فيها حروف وأرقام'; return null; }
function addUser(username, name, role, pw, must) { const salt = crypto.randomBytes(16).toString('hex'); run('insert into users(username,name,role,salt,hash,must_change,created) values(?,?,?,?,?,?,?)', username, name, role, salt, hashPw(pw, salt), must ? 1 : 0, now()); }
const rnd = () => crypto.randomBytes(6).toString('base64url').replace(/[-_]/g, 'x') + '7a';

// ---------- seed (demo) ----------
// v2.30: في الوضع الحقيقي مفيش أي بيانات عرض بتتزرع — القاعدة الحقيقية بيبدأها المالك من الشاشات.
if (process.env.NODE_ENV !== 'production' && !one('select 1 x from branches')) {
  [['فرع ١', 'b1'], ['فرع ٢', 'b2'], ['فرع ٣', 'b4'], ['فرع ٤', 'b3']].forEach(b => run('insert into branches(name,slug) values(?,?)', ...b));
  // item order/names match the cost app so names map 1:1
  const it = [['سمك بوري', 'كجم', 'سمك', 20, 140, 1, 3], ['جمبري', 'كجم', 'سمك', 10, 380, 1, 3], ['سبيط', 'كجم', 'سمك', 8, 260, 1, 3], ['أرز', 'كجم', 'جاف', 30, 32, 0, 0], ['زيت', 'لتر', 'جاف', 20, 60, 0, 0], ['بهارات سمك', 'كجم', 'جاف', 3, 120, 0, 0], ['طحينة', 'كجم', 'جاف', 5, 90, 0, 0], ['خبز', 'رغيف', 'مخبوزات', 100, 2, 1, 2], ['ليمون', 'كجم', 'خضار', 10, 25, 1, 7], ['علب تغليف', 'قطعة', 'تغليف', 200, 3, 0, 0]];
  it.forEach(i => run('insert into items(name,unit,category,min_qty,avg_cost,perishable,shelf_days) values(?,?,?,?,?,?,?)', ...i));
  [['مزرعة الدلتا للأسماك', '01000000001'], ['سوق العبور للجمبري', '01000000002'], ['شركة النيل للمواد الغذائية', '01000000003']].forEach(s => run('insert into suppliers(name,phone) values(?,?)', ...s));
  const d = n => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date(Date.now() + n * 864e5));
  const lot = (item, qty, cost, exp, sup, temp) => run('insert into lots(item_id,qty,unit_cost,received_at,expires_at,supplier_id,temp_c,seeded) values(?,?,?,?,?,?,?,1)', item, qty, cost, now(), exp, sup, temp);
  lot(1, 60, 140, d(2), 1, 2); lot(1, 25, 138, d(1), 1, 3); lot(2, 22, 380, d(3), 2, 2); lot(3, 14, 260, d(3), 2, 2); lot(4, 120, 32, null, 3, null); lot(5, 40, 60, null, 3, null);
  lot(6, 6, 120, null, 3, null); lot(7, 4, 90, null, 3, null); lot(8, 260, 2, d(2), 3, null); lot(9, 8, 25, d(6), 3, null); lot(10, 500, 3, null, 3, null);
  // production: never create demo accounts with generated passwords (see security/prod-guard.cjs)
  require('./security/prod-guard.cjs').guard([{ name: 'WH_PW_OWNER', why: 'warehouse owner password' }, { name: 'WH_PW_AMIN', why: 'storekeeper password' }, { name: 'WH_PW_WORKER1', why: 'worker password' }, { name: 'WH_PW_AUDITOR', why: 'auditor password' }]);
  // v2.28: مفيش كلمة سر موظفين بتتولد لوحدها ومفيش ملف بيانات دخول على الجهاز (قرار المالك).
  // الحسابات التجريبية بتتعمل بس لما المسؤول يكتب كلمة السر بنفسه في WH_PW_*، غير كده المالك يضيف المستخدمين من شاشة المستخدمين.
  const noPw = [];
  for (const [u, n, r] of [['owner', 'المالك', 'owner'], ['amin', 'أمين المخزن', 'storekeeper'], ['worker1', 'موظف المخزن', 'worker'], ['auditor', 'المراجع', 'viewer']]) { const pw = String(process.env['WH_PW_' + u.toUpperCase()] || ''); if (!pw) { noPw.push(u); continue; } addUser(u, n, r, pw, false); }
  console.log(noPw.length ? 'Demo users not created (no password given): ' + noPw.join(', ') + ' — the owner adds them from the users screen.' : 'Demo users created from the passwords given in the environment.');
}
// ---------- بيانات العرض: تعريف واحد يستخدمه حرس الإقلاع وشاشة الجهوزية ----------
// العلامة اللي متتزيّفش: الموردين اللي بيزرعهم seed بس (تليفونات 01000000001..3).
// الصنف/الحركة العادية مش علامة ديمو لأن الشغل الحقيقي بيملا نفس الجداول.
const DEMO_SUPPLIER_PHONES = ['01000000001', '01000000002', '01000000003'];
function demoData() {
  const ph = DEMO_SUPPLIER_PHONES.map(() => '?').join(',');
  const suppliers = one(`select count(*) n from suppliers where phone in (${ph})`, ...DEMO_SUPPLIER_PHONES).n;
  let lots = 0; try { lots = one('select count(*) n from lots where coalesce(seeded,0)=1').n || 0; } catch (e) { lots = 0; }
  return { suppliers, lots, total: suppliers + lots };
}
function demoRefusalMessage(d) {
  return [
    `مرفوض التشغيل في الوضع الحقيقي: قاعدة البيانات دي فيها بيانات عرض (${d.suppliers} مورد من موردين النسخة التجريبية).`,
    'ابدأ بقاعدة نضيفة للتشغيل الحقيقي، أو شغّل النسخة التجريبية من غير NODE_ENV=production.',
  ];
}
if (process.env.NODE_ENV === 'production') {
  try {
    const d = demoData();
    if (d.total > 0) { for (const line of demoRefusalMessage(d)) console.error(line); process.exit(1); }
  } catch (e) {
    console.error('مرفوض التشغيل في الوضع الحقيقي: مش قادر أتأكد من بيانات العرض (' + e.message + ').');
    process.exit(1);
  }
}

// integration keys: WH_KEY_<CONSUMER> (24-120 chars). Stored hashed, never logged.
for (const c of ['cost', 'owner', 'accounts', 'cashier']) { const k = String(process.env['WH_KEY_' + c.toUpperCase()] || '').trim(); if (/^[A-Za-z0-9._-]{24,120}$/.test(k)) run('insert or ignore into api_keys(consumer,hash) values(?,?)', c, sha(k)); }

// ---------- helpers ----------
const num = (v, max = 1e7) => { if (v === '' || v === null || v === undefined || typeof v === 'boolean' || (typeof v !== 'number' && typeof v !== 'string')) return null; const n = Number(v); return Number.isFinite(n) && n >= 0 && n <= max ? n : null; };
const clean = (s, n = 200) => String(s ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').trim().slice(0, n);
const r2 = n => Math.round(n * 100) / 100, r3 = n => Math.round(n * 1000) / 1000;
// ---- branch-scoped warehouses: every lot, move, count and purchase order belongs to one branch ----
for (const sql of ['alter table users add column branch text', 'alter table lots add column wh integer', 'alter table moves add column wh integer', 'alter table counts add column wh integer', 'alter table po add column wh integer', 'alter table lots add column xmargin real default 0', 'alter table suppliers add column terms_days integer default 30', 'alter table po add column due_date text', 'alter table users add column employee_code text', 'alter table lots add column seeded integer default 0', 'alter table moves add column seeded integer default 0']) { try { db.exec(sql); } catch (e) { /* exists */ } }
const LEGACY_SLUG = 'b3'; // existing data (it was one single store) is kept under this branch as ordinary demo data
const LEGACY_WH = (one('select id from branches where slug=?', LEGACY_SLUG) || one('select id from branches order by id limit 1') || {}).id || 1;
for (const t of ['lots', 'moves', 'counts', 'po']) run(`update ${t} set wh=? where wh is null`, LEGACY_WH);
run("update users set branch=? where role in ('storekeeper','worker','viewer') and (branch is null or branch='')", LEGACY_SLUG);
// v3.91: بيانات العرض وأمين المخزن التجريبي لازم يكونوا على نفس الفرع، وإلا كارت المخزون بيطلع صفر
// (الديمو بيتزرع على LEGACY_WH والهب بيعمل حساب storekeeper على أول فرع). البيانات القديمة الحقيقية تفضل على LEGACY_WH.
const DEMO_WH = (one('select id from branches order by id limit 1') || {}).id || LEGACY_WH;
run('update lots set wh=? where coalesce(seeded,0)=1 and (wh is null or wh<>?)', DEMO_WH, DEMO_WH);
run('update moves set wh=? where coalesce(seeded,0)=1 and (wh is null or wh<>?)', DEMO_WH, DEMO_WH);
run("update users set branch=(select slug from branches where id=?) where username='amin' and role='storekeeper'", DEMO_WH); // migration: existing branch-bound roles go to this branch
const whBySlug = sl => (one('select id from branches where slug=?', String(sl || '')) || {}).id || null;
const whByAny = v => { const n = Number(v); return (Number.isInteger(n) && one('select 1 x from branches where id=?', n)) ? n : whBySlug(v); };
// «اليوم» بتقويم القاهرة (مش UTC): قبل كده أول ساعتين (3 صيفاً) من كل يوم كانوا بيتحسبوا على اليوم اللي فات
const _cairoFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' });
const today = () => _cairoFmt.format(new Date());
// v2.27: أول لحظة في اليوم بتوقيت القاهرة كـUTC ISO. «today()+'T00:00:00'» كان نص منتصف ليل القاهرة بيتقارن بـts المخزّن UTC،
// فحركة بين 00:00 و02:00 (3:00 صيفاً) القاهرة كانت بتتحسب على اليوم اللي فات.
const _cairoOffMin = (d) => {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Cairo', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(d);
  const p = Object.fromEntries(parts.map(x => [x.type, x.value]));
  const asUTC = Date.UTC(+p.year, +p.month - 1, +p.day, (+p.hour) % 24, +p.minute, +p.second);
  return Math.round((asUTC - d.getTime()) / 60000);
};
const dayStartUTC = (ds) => {
  const guess = Date.parse(ds + 'T00:00:00Z');
  const o1 = _cairoOffMin(new Date(guess));
  let t = guess - o1 * 60000;
  const o2 = _cairoOffMin(new Date(t));
  if (o2 !== o1) t = guess - o2 * 60000;
  return new Date(t).toISOString();
};
const addDays = (ds, n) => { const p = ds.split('-').map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2] + n)).toISOString().slice(0, 10); };
const validDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !isNaN(Date.parse(s));
function audit(user, role, action, detail, ip) { run('insert into audit(ts,user,role,action,detail,ip) values(?,?,?,?,?,?)', now(), user || '-', role || '-', action, clean(typeof detail === 'string' ? detail : JSON.stringify(detail), 500), ip || ''); }
// v2.21: الإعدادات اللي بتأثر على الشغل بتتغير من الإدارة العليا (مالك / مدير عام) ومتسجلة في السجل، مش أرقام في الكود
const SETTING_DEFS = {
  valuation_method: { def: 'average', ok: v => ['average', 'lot'].includes(v), label: 'طريقة تقييم الهالك وعجز الجرد' },
  big_limit: { def: String(BIG_LIMIT_DEFAULT), ok: v => /^\d{1,12}(\.\d{1,2})?$/.test(v) && +v > 0, label: 'حد الموافقة (جنيه)' },
  worker_issue_limit: { def: String(WORKER_ISSUE_LIMIT), ok: v => /^\d{1,9}(\.\d{1,2})?$/.test(v) && +v > 0, label: 'حد قيمة الصرف والاستلام لموظف المخزن (جنيه)' },
  cold_max_c: { def: String(COLD_MAX_C), ok: v => /^-?\d{1,2}(\.\d)?$/.test(v) && +v >= -30 && +v <= 30, label: 'أعلى حرارة مقبولة للسمك عند الاستلام (°م)' },
  login_max_fails: { def: '5', ok: v => /^\d{1,2}$/.test(v) && +v >= 3 && +v <= 20, label: 'عدد محاولات الدخول الغلط قبل القفل (الحد الأدنى 3)' },
  login_lock_min: { def: '15', ok: v => /^\d{1,4}$/.test(v) && +v >= 5 && +v <= 1440, label: 'مدة قفل الحساب بالدقايق (الحد الأدنى 5)' },
  session_idle_min: { def: '60', ok: v => /^\d{1,3}$/.test(v) && +v >= 5 && +v <= 720, label: 'مدة الخمول قبل خروج الجلسة بالدقايق' },
  session_max_hours: { def: '12', ok: v => /^\d{1,2}$/.test(v) && +v >= 1 && +v <= 12, label: 'أقصى مدة للجلسة بالساعات (الحد الأقصى 12)' },
  expiry_soon_days: { def: String(EXPIRY_SOON_DAYS), ok: v => /^\d{1,3}$/.test(v) && +v <= 365, label: 'أيام التنبيه قبل انتهاء الصلاحية' },
};
const getSetting = k => { const r = db.prepare('SELECT value FROM wh_settings WHERE key=?').get(k); return r ? r.value : SETTING_DEFS[k].def; };
const valuationAvg = () => getSetting('valuation_method') !== 'lot';
const storeName = () => ((one("select value v from wh_settings where key='store_name'") || {}).v || 'نور البحر');
const setupDone = () => !!one("select 1 x from wh_settings where key='setup_done'");
// v3.87 (أمان): نفس تعريف باقي التطبيقات — عنوان السوكت نفسه، مفيش اعتماد على هيدر يقدر العميل يزوّره
const isLoopback = (req) => { const a = String((req.socket && req.socket.remoteAddress) || ''); return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1'; };
const bigLimit = () => +getSetting('big_limit');
const workerLimit = () => +getSetting('worker_issue_limit');
const coldMax = () => +getSetting('cold_max_c');
const expiryDays = () => +getSetting('expiry_soon_days');
function itemQty(id, wh = null) { return one('select coalesce(sum(qty),0) s from lots where item_id=? and (? is null or wh=?)', id, wh, wh).s; }
function addLot(item_id, qty, cost, exp, sup, temp, po, flag, wh, xm) { return Number(run('insert into lots(item_id,qty,unit_cost,received_at,expires_at,supplier_id,temp_c,po_id,flag,wh,xmargin) values(?,?,?,?,?,?,?,?,?,?,?)', item_id, qty, cost, now(), exp, sup, temp, po, flag, wh || LEGACY_WH, xm || 0).lastInsertRowid); }
// FEFO consumes the oldest (usually cheapest) lots first, so after any consumption the weighted
// average must be rebuilt from the remaining lots — otherwise stock value drifts away from lot truth
function syncAvg(item_id) { const s = one('select coalesce(sum(qty),0) q, coalesce(sum(qty*unit_cost),0) v from lots where item_id=?', item_id); if (s && s.q > 1e-9) run('update items set avg_cost=? where id=?', r2(s.v / s.q), item_id); }
function setAvg(item_id, qty, cost) { const it = one('select avg_cost from items where id=?', item_id); const have = itemQty(item_id); const nq = have + qty; run('update items set avg_cost=? where id=?', nq > 0 ? r2((have * it.avg_cost + qty * cost) / nq) : cost, item_id); }
function logMove(m) { return Number(run('insert into moves(ts,kind,item_id,lot_id,qty,unit_cost,branch_id,supplier_id,po_id,reason,note,user,idem,wh) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?)', now(), m.kind, m.item_id, m.lot_id || null, m.qty, m.unit_cost || 0, m.branch_id || null, m.supplier_id || null, m.po_id || null, m.reason || null, m.note || null, m.user, m.idem || null, m.wh || LEGACY_WH).lastInsertRowid); }
const idemOf = b => { const k = b && b.idem; if (k === undefined || k === null || k === '') return null; if (!/^[A-Za-z0-9._:-]{8,80}$/.test(String(k))) throw new Rej(400, 'idem غير صالح'); return String(k); };
const dupOf = idem => idem ? one('select id,kind,qty from moves where idem=?', idem) : null;
const expired = l => l.expires_at && l.expires_at < today();
// money scope: roles without 'cost' (the worker) never receive costs, values or prices from any endpoint
const noCost = u => !can(u, 'cost');
const scopeW = u => UNRESTRICTED.includes(u.role) ? null : (whBySlug(u.branch) || -1); // null = all branches, -1 = no branch assigned (sees nothing)
// v2.13: temporary access (إعارة مؤقتة). A grant gives an employee code access to one host warehouse
// for a window; the code travels on the user row so every request can recompute what is allowed now.
const TEMP_CAP_DAYS = Math.max(0, parseInt(process.env.TEMP_ACCESS_MAX_DAYS || '0', 10) || 0); // v2.20: قرار المالك — بلا حد؛ حد اختياري مقفول بمتغير بيئة السيرفر (0 = بلا حد)
const _localFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
const nowLocal = () => { const p = Object.fromEntries(_localFmt.formatToParts(new Date()).map(x => [x.type, x.value])); return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`; }; // توقيت القاهرة (صيفي/شتوي)
const normEmp = v => String(v || '').trim().toUpperCase();
const tempKeyOk = () => { const k = process.env.TEMP_ACCESS_KEY || ''; return k.length >= 16 && k !== 'CHANGE_ME'; };
const tempGrantRows = u => { const c = normEmp(u && u.employee_code); if (!c) return []; const t = nowLocal(); return q("select wh, max(ends_at) ends_at from temp_grants where employee_code=? and status='active' and starts_at<=? and ends_at>=? group by wh", c, t, t).map(r => ({ id: r.wh, slug: slugOf(r.wh), name: (one('select name from branches where id=?', r.wh) || {}).name, ends_at: r.ends_at })); };
const tempWhs = code => { const c = normEmp(code); if (!c) return []; const t = nowLocal(); return q("select distinct wh from temp_grants where employee_code=? and status='active' and starts_at<=? and ends_at>=?", c, t, t).map(r => r.wh); };
const scopeSet = u => { if (UNRESTRICTED.includes(u.role)) return null; const own = whBySlug(u.branch), t = tempWhs(u.employee_code); return own ? [own, ...t] : t; }; // null = all, [] = none
// v2.12 (تغيير سلوك متعمد): أي كتابة على مخزن/فرع بره نطاق المستخدم بترفض 403 قبل أي كتابة في قاعدة البيانات.
// قبل كده المسارات كانت بتقرا الفرع من الحقول وتكتب على أي مخزن، أو تحوّل بصمت. القراءة (GET) زي ما هي.
const whAnyId = v => { const n = Number(v); if (Number.isInteger(n) && one('select 1 x from branches where id=?', n)) return n; const bySlug = whBySlug(v); if (bySlug) return bySlug; const byName = one('select id from branches where name=?', String(v || '').trim()); return byName ? byName.id : null; };
// v2.12: one place that decides whether a POST body points at a warehouse outside the user's scope.
// Single-warehouse fields must be the user's own warehouse. A transfer names two sides, and this app
// deliberately lets a branch move stock to or from another branch, so a pair is fine as long as one
// side is the user's own — a pair with both sides foreign is refused. Checked before any write.
const BRANCH_FIELDS = ['wh', 'branch', 'branch_id'];
const BRANCH_SIDES = [['from', 'from_wh', 'from_branch'], ['to', 'to_wh', 'to_branch']];
const foreignBranch = k => new Rej(403, 'مش مسموح تكتب على مخزن مش من فروعك — العملية اترفضت ومفيش أي حاجة اتسجلت', { code: 'foreign_branch', field: k });
const unknownBranch = k => new Rej(400, 'المخزن أو الفرع اللي في الطلب مش موجود — راجع الاسم أو الكود، العملية اترفضت ومفيش أي حاجة اتسجلت', { code: 'unknown_branch', field: k });
const scopeAssert = (u, b, opts) => { // v2.12/2.13: unknown branch value = 400 for everyone, foreign branch = 403, never a silent default
  if (!b || typeof b !== 'object') return;
  const ids = scopeSet(u);
  // v3.70: في الصرف «branch_id» هو الفرع المستلِم مش مخزن بنكتب عليه — البوابة العامة مترفضهوش،
  // وصرف() نفسه بيرفض ب رسالة واضحة (الصرف لفرع تاني بيتم من «تحويل بين الفروع»).
  const fields = (opts && opts.skipBranchId) ? BRANCH_FIELDS.filter((k) => k !== 'branch_id') : BRANCH_FIELDS;
  for (const k of fields) { const v = b[k]; if (v === undefined || v === null || v === '') continue; const id = whAnyId(v); if (!id) throw unknownBranch(k); if (ids !== null && !ids.includes(id)) throw foreignBranch(k); }
  const sides = BRANCH_SIDES.map(keys => { for (const k of keys) { const v = b[k]; if (v === undefined || v === null || v === '') continue; return { k, id: whAnyId(v) }; } return null; }).filter(Boolean);
  const unk = sides.find(x => !x.id); if (unk) throw unknownBranch(unk.k);
  if (ids !== null && sides.length && sides.every(x => !ids.includes(x.id))) throw foreignBranch(sides[0].k);
};
const whw = (u, b) => { // the warehouse a write goes to: restricted users always their own, never from the client
  if (!UNRESTRICTED.includes(u.role)) { // v2.13: a host warehouse granted temporarily wins when the client names it
    const own = whBySlug(u.branch), temp = tempWhs(u.employee_code), asked = (b && b.wh !== undefined && b.wh !== null && b.wh !== '') ? whByAny(b.wh) : null;
    if (asked && temp.includes(asked)) return asked;
    if (own) return own;
    if (temp.length === 1) return temp[0];
    throw new Rej(403, 'حسابك مش مربوط بفرع. كلّم المالك'); }
  if (b && b.wh !== undefined && b.wh !== null && b.wh !== '') { const w = whByAny(b.wh); if (!w) throw new Rej(400, 'فرع غير موجود'); return w; }
  return LEGACY_WH; };
const rw = (u, url) => { const s = scopeW(u); if (s !== null) return s; const v = url && url.searchParams.get('wh'); return v ? (whByAny(v) || -1) : null; };
const scrubStock = (u, st) => noCost(u) ? { items: st.items.map(({ avg_cost, value, ...r }) => r) } : st;
try { run('alter table branches add column active integer default 1'); } catch (e) { /* exists */ }
for (const c of ['note text', 'img blob']) { try { run('alter table items add column ' + c); } catch (e) { /* exists */ } }
// v3.46: رقم أمر شراء متسلسل لكل فرع (B1-001 ...) — المستخدم مابيكتبهوش
try { run('alter table po add column code text'); } catch (e) { /* exists */ }
const slugOf = id => (one('select slug from branches where id=?', id) || {}).slug;
function nextPoCode(wh) {
  const br = one('select slug from branches where id=?', wh) || {};
  const PREFIX = { b1: 'B1', b2: 'B2', 'b4': 'B4', b3: 'B3' };
  const prefix = PREFIX[String(br.slug || '').toLowerCase()] || String(br.slug || 'b1').replace(/[^a-zA-Z]/g, '').slice(0, 3).toUpperCase() || 'B1';
  let n = ((one('select count(*) c from po where wh=?', wh) || {}).c || 0) + 1;
  let code = prefix + '-' + String(n).padStart(3, '0');
  let guard = 0;
  while (one('select id from po where code=?', code) && guard++ < 5000) { n++; code = prefix + '-' + String(n).padStart(3, '0'); }
  return code;
}
// أمر شراء مفتوح للمورد والفرع النهاردة، ولو مفيش بيتولّد واحد جديد برقم متسلسل
function ensureOpenPo(wh, sup, u, note) {
  let po = sup ? one("select * from po where wh=? and supplier_id=? and status='open' and date(ts)=date('now','localtime') order by id desc limit 1", wh, sup.id) : null;
  if (!po) {
    const code = nextPoCode(wh);
    const id = Number(run('insert into po(ts,supplier_id,status,user,note,wh,code) values(?,?,?,?,?,?,?)', now(), sup ? sup.id : null, 'open', u.username, note || 'أمر شراء تلقائي عند الاستلام', wh, code).lastInsertRowid);
    po = one('select * from po where id=?', id);
    audit(u.username, u.role, 'po_auto', { id, code, wh });
  }
  return po;
}

// ---------- business logic ----------
function receive(u, b) {
  const wh = whw(u, b);
  const item = one('select * from items where id=? and active=1', +b.item_id); if (!item) throw new Rej(400, 'صنف غير موجود');
  const qty = num(b.qty, 1e6), cost = num(b.unit_cost, 1e6); if (!qty || qty <= 0) throw new Rej(400, 'الكمية لازم رقم أكبر من صفر'); if (cost === null) throw new Rej(400, 'سعر الوحدة مطلوب');
  // red-team fix: a receipt with no purchase order, or a very large one, can't be used to inflate stock/value without a higher role
  { const val = qty * cost; if (u.role === 'worker' && !b.po_id && val > workerLimit()) throw new Rej(403, 'استلام من غير أمر شراء بقيمة أعلى من حد الموظف (' + workerLimit() + ' جنيه). محتاج أمين مخزن');
    if (!UNRESTRICTED.includes(u.role) && val > bigLimit()) throw new Rej(403, 'قيمة الاستلام أعلى من ' + bigLimit() + ' جنيه، محتاج موافقة المالك أو المدير العام'); }
  const idem = idemOf(b), dup = dupOf(idem); if (dup) return { ok: 1, duplicate: 1, move_id: dup.id };
  const PAYS = { credit: 'vendor', cash: 'cash', bank: 'bank', wallet: 'wallet' }; // how this purchase is paid: credit (آجل) is the default, as before
  const pay = b.pay === undefined || b.pay === null || b.pay === '' ? 'credit' : String(b.pay); if (!(pay in PAYS)) throw new Rej(400, 'طريقة الدفع: آجل أو نقدي أو بنك أو محفظة');
  let sup = null; if (b.supplier_id) { sup = one('select id from suppliers where id=? and active=1', +b.supplier_id); if (!sup) throw new Rej(400, 'مورد غير موجود'); }
  let exp = b.expires_at ? String(b.expires_at) : null;
  if (exp && !validDate(exp)) throw new Rej(400, 'تاريخ الصلاحية غير صالح');
  if (exp && exp < today()) throw new Rej(409, 'ممنوع استلام صنف منتهي الصلاحية');
  if (item.perishable && !exp) { if (item.shelf_days) exp = addDays(today(), +item.shelf_days); else throw new Rej(400, 'الصنف سريع التلف: تاريخ الصلاحية مطلوب'); }
  let temp = null, flag = null;
  if (b.temp_c !== undefined && b.temp_c !== null && b.temp_c !== '') { temp = Number(b.temp_c); if (!Number.isFinite(temp) || temp < -40 || temp > 60) throw new Rej(400, 'درجة الحرارة غير صالحة'); }
  if (item.category === 'سمك') { if (temp === null) throw new Rej(400, 'سجل درجة حرارة السمك عند الاستلام'); if (temp > coldMax()) flag = 'حرارة عالية'; }
  let po = null, pl = null, overPrice = null;
  if (b.po_id) {
    po = one('select * from po where id=?', +b.po_id);
    if (po && po.wh !== wh) po = null;
    // v3.46: لو الأمر مقفول/ملغي بنولّد أمر جديد بنفس المورد بدل ما نوقف الاستلام
    if (po && !['open', 'partial'].includes(po.status)) po = null;
    if (po) {
      pl = one('select * from po_lines where po_id=? and item_id=?', po.id, item.id);
      if (pl && pl.received + qty > pl.qty * 1.1 + 1e-9) throw new Rej(409, 'الكمية أكبر من المطلوب في أمر الشراء (حد 10%)');
    }
  }
  // v3.46: أمر شراء تلقائي برقم متسلسل لكل فرع — الاستلام مايقفش على «أمر الشراء مش مفتوح»
  if (!po) { po = ensureOpenPo(wh, sup, u, clean(b.note, 120)); if (!sup && po.supplier_id) sup = { id: po.supplier_id }; }
  if (!pl) {
    pl = one('select * from po_lines where po_id=? and item_id=?', po.id, item.id);
    if (!pl) { run('insert into po_lines(po_id,item_id,qty,price) values(?,?,?,?)', po.id, item.id, qty, cost); pl = one('select * from po_lines where po_id=? and item_id=?', po.id, item.id); }
    else if (pl.received + qty > pl.qty * 1.1 + 1e-9) run('update po_lines set qty=? where id=?', pl.received + qty, pl.id);
  }
  if (po) {
    // red-team fix (scenario 13): receiving above the agreed PO price is how a kickback is booked as stock value.
    // >10% over the PO price is blocked for everyone except the owner/GM, and even then only with a written reason.
    const pprice = Number(pl.price) || 0;
    if (pprice > 0 && cost > pprice * 1.1 + 1e-9) {
      const pct = Math.round((cost / pprice - 1) * 100);
      if (!UNRESTRICTED.includes(u.role)) throw new Rej(409, 'سعر الاستلام أعلى من سعر أمر الشراء بـ' + pct + '%. الحد المسموح 10%، ومحتاج موافقة المالك أو المدير العام');
      const why = String(b.override_reason || '').trim();
      if (why.length < 5) throw new Rej(400, 'تجاوز سعر أمر الشراء لازم سبب مكتوب (5 حروف على الأقل)');
      overPrice = { pct, why };
    } else if (pprice > 0 && cost > pprice + 1e-9) {
      overPrice = { pct: Math.round((cost / pprice - 1) * 100), why: null };
    }
    if (po.supplier_id) sup = { id: po.supplier_id };
  }
  return tx(() => {
    setAvg(item.id, qty, cost);
    const lot = addLot(item.id, qty, cost, exp, sup ? sup.id : null, temp, po ? po.id : null, flag, wh);
    const mid = logMove({ wh, kind: 'in', item_id: item.id, lot_id: lot, qty, unit_cost: cost, supplier_id: sup ? sup.id : null, po_id: po ? po.id : null, note: clean(b.note, 120), user: u.username, idem });
    // v3.96 (R3): الاستلام كان بيسجل في المخزن وبس، فمخزون التكاليف مكانش بيعرف إن بضاعة دخلت.
    // الحدث بيروح بنفس الـoutbox (نوع receive + item_id مشترك) عشان التكاليف تزوّد المخزون.
    enqueue('wh-cost-in-' + mid, { type: 'receive', item_id: item.id, item: item.name, qty, unit_cost: cost, ts: now() });
    if (overPrice) { run('update lots set flag=? where id=?', 'سعر أعلى من أمر الشراء +' + overPrice.pct + '%', lot); audit(u.username, u.role, 'receive_over_po_price', { item: item.name, qty, cost, po: po ? po.id : null, pct: overPrice.pct, reason: overPrice.why }); }
    if (pl) { run('update po_lines set received=received+? where id=?', qty, pl.id); const left = one('select count(*) c from po_lines where po_id=? and received < qty*0.98', po.id).c; run('update po set status=? where id=?', left ? 'partial' : 'received', po.id); }
    // purchase event for the accounting ledger, written in the same transaction as the receipt
    const supRow = sup ? one('select name,terms_days from suppliers where id=?', sup.id) : null;
    const invAcc = item.category === 'تغليف' ? '1203' : item.category === 'جاف' ? '1202' : '1201';
    run('insert or ignore into acc_outbox(event_id,payload,ts) values(?,?,?)', 'wh-in-' + mid, JSON.stringify({
      source: 'warehouse', branch: slugOf(wh) || 'central', date: today(), vendor: supRow ? supRow.name : 'مورد غير محدد',
      doc_no: po ? 'PO-' + po.id : null, total: r2(qty * cost), paid_from: PAYS[pay], inventory_account: invAcc, vat: false,
      terms_days: supRow && supRow.terms_days !== null && supRow.terms_days !== undefined ? supRow.terms_days : undefined, due_date: po && po.due_date && pay === 'credit' ? po.due_date : undefined }), now());
    setImmediate(flushAcc);
    return { ok: 1, move_id: mid, lot_id: lot, expires_at: exp, flag, price_over_po: overPrice ? overPrice.pct : 0, po_id: po ? po.id : null, po_code: po ? po.code : null };
  });
}
// inter-branch transfer margin: stock received through a transfer carries (transfer price - sender cost) per unit in lots.xmargin.
// While it sits in stock the ledger cancels it in the all-branch view; when the receiver uses it up (issue, waste, shortage) the cancel is reversed.
function relMargin(taken, key, ref, wh) { // taken: [{lot, take}]
  const amt = r2(taken.reduce((s, p) => s + p.take * (p.lot.xmargin || 0), 0)); if (!amt) return;
  setImmediate(flushAcc); run('insert or ignore into acc_outbox(event_id,payload,ts) values(?,?,?)', 'wh-xrel-' + key, JSON.stringify({ path: '/api/events/transfer-release', source: 'warehouse', branch: slugOf(wh) || 'central', date: today(), amount: amt, ref }), now());
}
function takeFEFO(item_id, qty, wh) { // returns [{lot, take}] using earliest expiry first, never expired lots
  const lots = q('select * from lots where item_id=? and wh=? and qty>0 order by coalesce(expires_at,\'9999-12-31\'),id', item_id, wh);
  const ok = lots.filter(l => !expired(l)); const avail = ok.reduce((s, l) => s + l.qty, 0);
  if (avail + 1e-9 < qty) { const ex = lots.length - ok.length; throw new Rej(409, 'الرصيد غير كافي' + (ex ? ' (فيه دفعات منتهية الصلاحية لازم تتسجل هالك)' : ''), { available: r3(avail) }); }
  let left = qty; const out = [];
  for (const l of ok) { if (left <= 1e-9) break; const t = Math.min(l.qty, left); out.push({ lot: l, take: t }); left -= t; }
  return out;
}
function issue(u, b) {
  const wh = whw(u, b);
  if (!UNRESTRICTED.includes(u.role)) {
    if (b.branch_id !== undefined && b.branch_id !== null && b.branch_id !== '' && +b.branch_id !== wh) {
      const own = one('select name from branches where id=?', wh) || {};
      throw new Rej(409, 'الصرف بيتسجّل لفرعك بس («' + (own.name || wh) + '»). نقل خامات لفرع تاني بيتم من «تحويل بين الفروع» عشان الفرع المستلِم يأكّد الاستلام');
    }
    b = { ...b, branch_id: wh }; // a branch warehouse only issues to its own branch
  }
  const item = one('select * from items where id=? and active=1', +b.item_id); if (!item) throw new Rej(400, 'صنف غير موجود');
  const br = one('select * from branches where id=?', +b.branch_id); if (!br) throw new Rej(400, 'فرع غير موجود'); if (br.active === 0) throw new Rej(409, 'الفرع مقفول، مفيش صرف جديد له');
  const qty = num(b.qty, 1e6); if (!qty || qty <= 0) throw new Rej(400, 'الكمية لازم رقم أكبر من صفر');
  const idem = idemOf(b), dup = dupOf(idem); if (dup) return { ok: 1, duplicate: 1, move_id: dup.id };
  if (u.role === 'worker' && qty * item.avg_cost > workerLimit()) throw new Rej(403, 'قيمة الصرف أعلى من حد الموظف (' + workerLimit() + ' جنيه). محتاج أمين مخزن');
  return tx(() => {
    const plan = takeFEFO(item.id, qty, wh); let mid = null, value = 0;
    plan.forEach((p, i) => { run('update lots set qty=qty-? where id=?', p.take, p.lot.id); value += p.take * p.lot.unit_cost; mid = logMove({ wh, kind: 'out', item_id: item.id, lot_id: p.lot.id, qty: p.take, unit_cost: p.lot.unit_cost, branch_id: br.id, note: clean(b.note, 120), user: u.username, idem: i == 0 ? idem : null }); });
    syncAvg(item.id); const unitCost = r2(value / qty); relMargin(plan, 'issue-' + (idem || mid), 'صرف ' + item.name, wh);
    enqueue('wh-issue-' + (idem || mid), { type: 'issue', branch: br.slug, branch_id: br.id, item: item.name, qty, unit_cost: unitCost, ts: now() });
    return { ok: 1, move_id: mid, lots_used: plan.length, value: r2(value) };
  });
}
// ledger events for stock changes that cost money (waste, stock-count differences). Same transaction as the stock move.
function accStock(kind, item, amount, ref, key, wh) {
  if (!(amount > 0)) return;
  const inv = item.category === 'تغليف' ? '1203' : item.category === 'جاف' ? '1202' : '1201';
  run('insert or ignore into acc_outbox(event_id,payload,ts) values(?,?,?)', key, JSON.stringify({ path: '/api/events/stock', source: 'warehouse', kind, branch: slugOf(wh) || 'central', date: today(), amount: r2(amount), inventory_account: inv, ref: ref + ' / ' + item.name }), now());
}
function waste(u, b) {
  const wh = whw(u, b);
  const item = one('select * from items where id=?', +b.item_id); if (!item) throw new Rej(400, 'صنف غير موجود');
  const qty = num(b.qty, 1e6); if (!qty || qty <= 0) throw new Rej(400, 'الكمية لازم رقم أكبر من صفر');
  const reason = clean(b.reason, 80); if (reason.length < 3) throw new Rej(400, 'سبب الهالك مطلوب');
  const idem = idemOf(b), dup = dupOf(idem); if (dup) return { ok: 1, duplicate: 1, move_id: dup.id };
  return tx(() => {
    let lots = b.lot_id ? q('select * from lots where id=? and item_id=? and wh=? and qty>0', +b.lot_id, item.id, wh) : q('select * from lots where item_id=? and wh=? and qty>0 order by coalesce(expires_at,\'9999-12-31\'),id', item.id, wh);
    if (b.lot_id && !lots.length) throw new Rej(400, 'دفعة غير موجودة');
    const have = lots.reduce((s, l) => s + l.qty, 0); if (have + 1e-9 < qty) throw new Rej(409, 'الرصيد غير كافي', { available: r3(have) });
    let left = qty, mid = null, value = 0, i = 0; const tk = [];
    for (const l of lots) { if (left <= 1e-9) break; const t = Math.min(l.qty, left); left -= t; tk.push({ lot: l, take: t }); run('update lots set qty=qty-? where id=?', t, l.id); const uc = valuationAvg() ? item.avg_cost : l.unit_cost; value += t * uc; mid = logMove({ wh, kind: 'waste', item_id: item.id, lot_id: l.id, qty: t, unit_cost: uc, reason, note: clean(b.note, 120), user: u.username, idem: i++ == 0 ? idem : null }); }
    syncAvg(item.id); accStock('waste', item, value, 'هالك: ' + reason, 'wh-waste-' + (idem || mid), wh); relMargin(tk, 'waste-' + (idem || mid), 'هالك ' + item.name, wh);
    setImmediate(flushAcc);
    return { ok: 1, move_id: mid, value: r2(value) };
  });
}
function countStock(u, b) {
  const wh = whw(u, b);
  if (!Array.isArray(b.counts) || !b.counts.length || b.counts.length > 200) throw new Rej(400, 'counts[] مطلوب (حد أقصى 200)');
  const rows = []; const seen = new Set();
  for (const c of b.counts) { const id = +c.item_id, cq = num(c.counted, 1e7); if (!one('select 1 x from items where id=?', id) || cq === null || seen.has(id)) throw new Rej(400, 'بيانات جرد غير صالحة'); seen.add(id); rows.push({ id, cq }); }
  const out = tx(() => rows.map(r => {
    const it = one('select * from items where id=?', r.id), sys = itemQty(r.id, wh), diff = r3(r.cq - sys);
    let dc = r2(diff * it.avg_cost);
    if (diff < 0 && !valuationAvg()) { let lf = -diff, lv = 0; for (const l of q('select * from lots where item_id=? and wh=? and qty>0 order by coalesce(expires_at,\'9999-12-31\'),id', r.id, wh)) { if (lf <= 1e-9) break; const t = Math.min(l.qty, lf); lf -= t; lv += t * l.unit_cost; } dc = -r2(lv); }
    if (!UNRESTRICTED.includes(u.role) && (Math.abs(dc) > bigLimit() || Math.abs(diff) > Math.max(1000, sys * 5))) throw new Rej(403, 'فرق الجرد كبير جدًا (' + it.name + '). محتاج المالك يوافق قبل التسجيل');
    const cid = run('insert into counts(ts,item_id,system_qty,counted_qty,diff,diff_cost,user,wh) values(?,?,?,?,?,?,?,?)', now(), r.id, sys, r.cq, diff, dc, u.username, wh).lastInsertRowid;
    if (diff !== 0) accStock(diff > 0 ? 'count_gain' : 'count_loss', it, Math.abs(dc), 'جرد', 'wh-count-' + cid, wh);
    if (diff > 0) { const lot = addLot(r.id, diff, it.avg_cost, null, null, null, null, 'جرد', wh); logMove({ wh, kind: 'count_adj', item_id: r.id, lot_id: lot, qty: diff, unit_cost: it.avg_cost, reason: 'زيادة جرد', user: u.username }); }
    else if (diff < 0) { let left = -diff; const tk = []; for (const l of q('select * from lots where item_id=? and wh=? and qty>0 order by coalesce(expires_at,\'9999-12-31\'),id', r.id, wh)) { if (left <= 1e-9) break; const t = Math.min(l.qty, left); left -= t; tk.push({ lot: l, take: t }); run('update lots set qty=qty-? where id=?', t, l.id); logMove({ wh, kind: 'count_adj', item_id: r.id, lot_id: l.id, qty: -t, unit_cost: valuationAvg() ? it.avg_cost : l.unit_cost, reason: 'عجز جرد', user: u.username }); } relMargin(tk, 'count-' + cid, 'عجز جرد ' + it.name, wh); }
    syncAvg(r.id); return { item_id: r.id, item: it.name, system: sys, counted: r.cq, diff, diff_cost: dc };
  }));
  setImmediate(flushAcc); return out;
}
let _dmWh = null;
function hasDemoMarks() { if (_dmWh === null) { try { _dmWh = !!one("select 1 x from sqlite_master where type='table' and name='demo_marks'"); } catch (e) { _dmWh = false; } } return _dmWh; }
// v3.91: دفعة/حركة معلَّمة في demo_marks بتتشال في الوضع المخفي زي المزروعة بالظبط
function dmSql(tbl, alias) { const a = alias || tbl; return hasDemoMarks() ? ` and not exists (select 1 from demo_marks dm where dm.tbl='${tbl}' and dm.row_id=${a}.id)` : ''; }
function stockRows(wh = null, realOnly = false) {
  const items = q('select * from items where active=1 order by category,name'); const lots = q('select * from lots where qty>0 and (? is null or wh=?) and (?=0 or coalesce(seeded,0)=0)' + (realOnly ? dmSql('lots') : ''), wh, wh, realOnly ? 1 : 0);
  // v2.32: صنف عمره ما اتسجل له أي رصيد (لا دفعات ولا حركات) = محتاج رصيد افتتاحي، مش «تحت الحد»
  // v3.90: وضع «مخفية» بيعتبر الدفعات المزروعة مش موجودة، فالصنف اللي مالوش غيرها يرجع «محتاج رصيد افتتاحي»
  const touched = new Set([...q('select distinct item_id from lots where (?=0 or coalesce(seeded,0)=0)' + (realOnly ? dmSql('lots') : ''), realOnly ? 1 : 0), ...q('select distinct item_id from moves where (?=0 or coalesce(seeded,0)=0)' + (realOnly ? dmSql('moves') : ''), realOnly ? 1 : 0)].map(x => x.item_id));
  return items.map(i => { const l = lots.filter(x => x.item_id === i.id); const qty = l.reduce((s, x) => s + x.qty, 0); const exp = l.filter(x => x.expires_at).map(x => x.expires_at).sort()[0] || null;
    const ex = l.filter(expired).reduce((s, x) => s + x.qty, 0);
    return { id: i.id, note: i.note || '', has_img: !!i.img, perishable_raw: i.perishable, shelf_days: i.shelf_days, name: i.name, unit: i.unit, category: i.category, qty: r3(qty), min_qty: i.min_qty, avg_cost: i.avg_cost, value: r2(l.reduce((s, x) => s + x.qty * x.unit_cost, 0)), low: qty < i.min_qty, opening: qty <= 0 && !touched.has(i.id), nearest_expiry: exp, expired_qty: r3(ex), perishable: !!i.perishable, lots: l.length }; });
}
function alerts(wh = null, realOnly = false) {
  const out = []; const st = stockRows(wh, realOnly);
  for (const s of st) if (s.low) {
    // في وضع «مخفية» تنبيه «محتاج رصيد افتتاحي» مش حقيقي: الصنف مفيهوش دفعات ظاهرة لأن دفعاته مزروعة
    if (s.opening) { if (!realOnly) out.push({ type: 'opening', severity: 'low', item_id: s.id, text: `${s.name}: صنف محتاج رصيد افتتاحي (مفيش أي رصيد مسجل)` }); }
    else out.push({ type: 'low', severity: s.qty <= 0 ? 'high' : 'mid', item_id: s.id, text: `${s.name}: الرصيد ${s.qty} ${s.unit} أقل من الحد ${s.min_qty}` });
  }
  const lim = addDays(today(), expiryDays());
  const rq = realOnly ? ' and coalesce(l.seeded,0)=0' + dmSql('lots', 'l') : '';
  for (const l of q('select l.*,i.name,i.unit from lots l join items i on i.id=l.item_id where l.qty>0 and (? is null or l.wh=?) and l.expires_at is not null and l.expires_at<=?'+rq+' order by l.expires_at', wh, wh, lim)) {
    out.push(expired(l) ? { type: 'expired', severity: 'high', lot_id: l.id, item_id: l.item_id, text: `${l.name}: دفعة #${l.id} منتهية (${l.expires_at}) ${l.qty} ${l.unit}. سجّلها هالك` } : { type: 'expiring', severity: 'mid', lot_id: l.id, item_id: l.item_id, text: `${l.name}: دفعة #${l.id} تنتهي ${l.expires_at} (${l.qty} ${l.unit})` });
  }
  for (const l of q('select l.*,i.name from lots l join items i on i.id=l.item_id where l.qty>0 and (? is null or l.wh=?) and l.flag=?'+rq, wh, wh, 'حرارة عالية')) out.push({ type: 'cold', severity: 'mid', lot_id: l.id, item_id: l.item_id, text: `${l.name}: دفعة #${l.id} اتسلمت بحرارة ${l.temp_c}° (الحد ${coldMax()}°)` });
  for (const c of q('select c.*,i.name from counts c join items i on i.id=c.item_id where c.ts>=? and (? is null or c.wh=?) and abs(c.diff_cost)>=500', new Date(Date.now() - 7 * 864e5).toISOString(), wh, wh)) out.push({ type: 'variance', severity: 'mid', item_id: c.item_id, text: `${c.name}: فرق جرد ${c.diff} (${c.diff_cost} جنيه)` });
  out.sort((a, b) => (a.type === 'opening' ? 1 : 0) - (b.type === 'opening' ? 1 : 0));
  const failed = one("select count(*) c from outbox where status='pending' and tries>=3").c; if (failed) out.push({ type: 'sync', severity: 'mid', text: `${failed} حركة صرف لسه ما وصلتش لتطبيق التكاليف` });
  const rej = one("select count(*) c from outbox where status='rejected'").c; if (rej) out.push({ type: 'sync', severity: 'high', text: `${rej} حركة صرف رفضها تطبيق التكاليف (اسم صنف أو فرع غلط). راجع تبويب الربط` });
  return out;
}

// ---------- outbox to cost app (idempotent, retried) ----------
function enqueue(event_id, payload) { run('insert or ignore into outbox(event_id,payload,ts) values(?,?,?)', event_id, JSON.stringify(payload), now()); setImmediate(flush); }
let flushing = false;
async function flush() {
  if (flushing) return; if (!COST_URL || !COST_KEY) return; flushing = true;
  try {
    for (const r of q("select * from outbox where status='pending' order by id limit 50")) {
      const p = JSON.parse(r.payload);
      try {
        const res = await fetch(COST_URL.replace(/\/$/, '') + (p.type === 'transfer' ? '/api/events/warehouse-transfer' : '/api/events/warehouse-move'), { method: 'POST', headers: { 'content-type': 'application/json', 'x-fh-key': COST_KEY }, body: JSON.stringify({ event_id: r.event_id, ...p }), signal: AbortSignal.timeout(5000) });
        if (res.ok) run("update outbox set status='sent',sent_ts=?,tries=tries+1 where id=?", now(), r.id);
        else if ([400, 403, 409, 422].includes(res.status)) run("update outbox set status='rejected',tries=tries+1,last_error=? where id=?", 'HTTP ' + res.status + ' (not retried)', r.id);
        else run('update outbox set tries=tries+1,last_error=? where id=?', 'HTTP ' + res.status, r.id);
      } catch (e) { run('update outbox set tries=tries+1,last_error=? where id=?', clean(e.message, 100), r.id); break; }
    }
  } finally { flushing = false; }
  if (q("select 1 x from outbox where status='pending' and tries=0 limit 1")[0]) setImmediate(flush); // an event queued while we were sending
}
setInterval(flush, 60000).unref();
let flushingAcc = false;
async function flushAcc() {
  if (flushingAcc || !ACC_URL || !ACC_KEY) return; flushingAcc = true;
  try {
    for (const r of q("select * from acc_outbox where status='pending' order by id limit 50")) {
      try {
        const pl = JSON.parse(r.payload), apath = pl.path || '/api/events/purchase'; delete pl.path; const res = await fetch(ACC_URL.replace(/\/$/, '') + apath, { method: 'POST', headers: { 'content-type': 'application/json', 'x-fh-key': ACC_KEY }, body: JSON.stringify({ event_id: r.event_id, ...pl }), signal: AbortSignal.timeout(5000) });
        if (res.ok) run("update acc_outbox set status='sent',sent_ts=?,tries=tries+1 where id=?", now(), r.id);
        else if ([400, 403, 409, 422].includes(res.status)) run("update acc_outbox set status='rejected',tries=tries+1,last_error=? where id=?", 'HTTP ' + res.status + ' (not retried)', r.id);
        else run('update acc_outbox set tries=tries+1,last_error=? where id=?', 'HTTP ' + res.status, r.id);
      } catch (e) { run('update acc_outbox set tries=tries+1,last_error=? where id=?', clean(e.message, 100), r.id); break; }
    }
  } finally { flushingAcc = false; }
  if (one("select 1 x from acc_outbox where status='pending' and tries=0 limit 1")) setImmediate(flushAcc);
}
setInterval(flushAcc, 60000).unref();

// ---------- web layer ----------
const MAXBODY = 100 * 1024;
const body = req => new Promise((res, rej) => { let n = 0; const c = []; req.on('data', d => { n += d.length; if (n > MAXBODY) { if (n - d.length <= MAXBODY) rej(new Rej(413, 'الطلب كبير')); } else c.push(d); }); req.on('end', () => { if (!c.length) return res({}); try { const o = JSON.parse(Buffer.concat(c).toString()); if (!o || typeof o !== 'object' || Array.isArray(o)) throw 0; res(o); } catch { rej(new Rej(400, 'JSON غير صالح')); } }); req.on('error', () => rej(new Rej(400, 'bad request'))); });
const ipFails = new Map();
function ipBlocked(ip) { const f = ipFails.get(ip); return f && f.n >= 20 && Date.now() - f.t < 15 * 60000; }
function ipFail(ip) { const f = ipFails.get(ip); if (!f || Date.now() - f.t > 15 * 60000) ipFails.set(ip, { n: 1, t: Date.now() }); else f.n++; }
const COOKIE = 'wh_s';
const cookieOf = req => { const m = /(?:^|;\s*)wh_s=([A-Za-z0-9_-]{20,80})/.exec(req.headers.cookie || ''); return m ? m[1] : null; };
// v2.21: مدة الجلسة وقفل الدخول إعدادات للإدارة العليا (تشدّد بس): أقل محاولات 3، أقل قفل 5 دقايق، أقصى جلسة 12 ساعة. الحدود دي في الكود ومتتنزلش تحتها.
const IDLE_FN = () => Math.min(720, Math.max(5, +getSetting('session_idle_min'))) * 60000, ABS_FN = () => Math.min(12, Math.max(1, +getSetting('session_max_hours'))) * 3600000;
const maxFails = () => Math.min(20, Math.max(3, +getSetting('login_max_fails'))), lockMin = () => Math.min(1440, Math.max(5, +getSetting('login_lock_min')));
function sessionUser(req) {
  const t = cookieOf(req); if (!t) return null; const h = sha(t); const s = one('select * from sessions where h=?', h); if (!s) return null;
  const n = Date.now(); if (n - s.last > IDLE_FN() || n - s.created > ABS_FN()) { run('delete from sessions where h=?', h); return null; }
  const u = one('select * from users where id=? and active=1', s.user_id); if (!u) { run('delete from sessions where h=?', h); return null; }
  run('update sessions set last=? where h=?', n, h); return u;
}
const SEC = { 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer', 'cache-control': 'no-store', 'content-security-policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" };
const J = (res, o, code = 200, h = {}) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', ...SEC, ...h }); res.end(JSON.stringify(o)); };
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon' };
const PUB = path.join(__dirname, 'public');
function serveStatic(req, res, p) {
  if (p.startsWith('/shared/')) { if (!/^(fh-ui\.js|fh-ui\.css)$/.test(p.slice(8))) { res.writeHead(404, SEC); return res.end('not found'); } const sd = path.join(__dirname, '..', '..', 'shared'); const sf = path.normalize(path.join(sd, p.slice(8))); if (!sf.startsWith(sd + path.sep) || !fs.existsSync(sf)) { res.writeHead(404, SEC); return res.end('not found'); } res.writeHead(200, { 'content-type': MIME[path.extname(sf)] || 'application/octet-stream', ...SEC, 'cache-control': 'no-cache' }); return fs.createReadStream(sf).pipe(res); }
  if (p === '/') p = '/index.html'; const f = path.normalize(path.join(PUB, p)); if (!f.startsWith(PUB + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404, SEC); return res.end('not found'); }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', ...SEC, 'cache-control': 'no-cache' }); fs.createReadStream(f).pipe(res);
}
function keyConsumer(req) { const k = req.headers['x-fh-key']; if (!k) return null; const h = sha(k); const r = q('select * from api_keys where active=1').find(x => eqs(x.hash, h)); if (r) run('update api_keys set last_used=? where consumer=?', now(), r.consumer); return r ? r.consumer : null; }

// route table: [method, path, permission, handler]
const R = [];
const route = (m, p, perm, fn) => R.push({ m, p, perm, fn });

// ---------- v2.24: سجل الميزات (features) ----------
// ميزة مقفولة من الإدارة العليا = تبويب مختفي + 403 feature_disabled على مساراتها. مفيش صف = شغالة.
const { FEATURES, BY_KEY, featureOfPath } = require('./features.js');
run('create table if not exists feature_flags(key text primary key, enabled integer not null, updated_at text, updated_by text)');
const flagRow = k => one('select enabled from feature_flags where key=?', k);
const featureOn = k => { const r = flagRow(k); return r ? r.enabled === 1 : true; };
const featureMap = () => Object.fromEntries(FEATURES.map(f => [f.key, featureOn(f.key)]));
route('GET', '/api/features', null, (u) => ({ can_edit: UNRESTRICTED.includes(u.role), features: FEATURES.map(f => ({ key: f.key, name_ar: f.name_ar, desc_ar: f.desc_ar, screen: f.screen, locked: !!f.locked, enabled: featureOn(f.key), can_edit: UNRESTRICTED.includes(u.role) })) }));
route('POST', '/api/features', null, (u, b) => { // الإدارة العليا بس
  if (!UNRESTRICTED.includes(u.role)) { audit(u.username, u.role, 'denied', 'POST /api/features'); throw new Rej(403, 'الميزة دي بتتغير من الإدارة العليا بس'); }
  const key = String(b.key || '');
  if (!key) throw new Rej(400, 'مفتاح الميزة مطلوب');
  const f = BY_KEY[key];
  if (!f) throw new Rej(404, 'ميزة غير معروفة');
  if (f.locked) throw new Rej(400, 'الميزة دي أساسية ومينفعش تتقفل');
  if (typeof b.enabled !== 'boolean') throw new Rej(400, 'قيمة غير صالحة');
  const before = featureOn(key);
  run('insert into feature_flags(key,enabled,updated_at,updated_by) values(?,?,?,?) on conflict(key) do update set enabled=excluded.enabled, updated_at=excluded.updated_at, updated_by=excluded.updated_by', key, b.enabled ? 1 : 0, now(), u.username);
  audit(u.username, u.role, 'feature.toggle', key + ': ' + (before ? 'on' : 'off') + ' إلى ' + (b.enabled ? 'on' : 'off'));
  return { ok: true, key, enabled: b.enabled, was: before };
});
// reorder suggestions: a par level per item per warehouse (falls back to the item's own minimum), the quantity on hand,
// the suggested order quantity and where the item was last bought (supplier + price) so a purchase order can be raised in one step
function parOf(item, wh) { const r = one('select par_qty from par_levels where item_id=? and wh=?', item.id, wh); return r ? r.par_qty : (item.min_qty || 0); }
function reorderList(W, realOnly) {
  const items = q('select id,name,unit,category,min_qty,avg_cost from items where active=1 order by category,name');
  const out = [];
  for (const it of items) {
    const onHand = one('select coalesce(sum(qty),0) s from lots where item_id=? and wh=? and (?=0 or coalesce(seeded,0)=0)' + (realOnly ? dmSql('lots') : ''), it.id, W, realOnly ? 1 : 0).s;
    const par = parOf(it, W);
    if (!(par > 0) || onHand >= par) continue;
    const last = one('select l.unit_cost,l.supplier_id,l.received_at,s.name supplier from lots l left join suppliers s on s.id=l.supplier_id where l.item_id=? and l.supplier_id is not null and (?=0 or coalesce(l.seeded,0)=0) order by l.id desc limit 1', it.id, realOnly ? 1 : 0);
    out.push({ item_id: it.id, name: it.name, unit: it.unit, category: it.category, qty: r3(onHand), par: r3(par), suggest: r3(par - onHand),
      last_price: last ? last.unit_cost : (it.avg_cost || 0), last_supplier_id: last ? last.supplier_id : null, last_supplier: last ? last.supplier : null, last_date: last ? last.received_at : null });
  }
  return out;
}

route('GET', '/api/me', null, (u) => ({ store_name: storeName(), branch: u.branch || '', employee_code: u.employee_code || '', temp_whs: tempGrantRows(u), all_branches: UNRESTRICTED.includes(u.role), username: u.username, name: (hubName(u.username) || u.name), role: u.role, role_ar: ROLE_AR[u.role], perms: PERMS[u.role], features: featureMap(), must_change: !!u.must_change, worker_issue_limit: u.role === 'worker' ? workerLimit() : null, scope: u.role === 'worker' ? 'تشغيل المخزن (كميات وصلاحيات) بدون أي تكلفة أو قيمة' : u.role === 'viewer' ? 'قراءة فقط (كميات وقيم وسجل)' : 'كل بيانات المخزن' }));
route('GET', '/api/roles', 'roles', (u) => ({ roles: Object.fromEntries(Object.entries(ROLE_AR).filter(([k]) => k !== 'owner')), perms: PERM_AR, grants: Object.fromEntries(Object.keys(DEFAULT_PERMS).filter(r => r !== 'owner').map(r => [r, PERMS[r].filter(x => PERM_AR[x])])), you: u.role }));
route('POST', '/api/roles', 'roles', (u, b) => { // top management sets which permissions a role holds; owner is fixed, nobody edits their own role, sensitive grants need confirm
  const role = String(b.role || ''); if (!DEFAULT_PERMS[role] || role === 'owner') throw new Rej(400, 'دور غير صالح');
  if (role === u.role) throw new Rej(403, 'مينفعش تعدّل صلاحيات دورك انت');
  if (!Array.isArray(b.perms) || b.perms.some(x => !PERM_AR[x])) throw new Rej(400, 'صلاحيات غير صالحة');
  const want = [...new Set(b.perms)]; if (!want.includes('view')) throw new Rej(400, 'صلاحية العرض لازم تفضل');
  const had = new Set(PERMS[role]); const added = want.filter(x => x !== 'view' && !had.has(x));
  if (added.length && b.confirm !== true) throw new Rej(409, 'انت بتدّي الدور صلاحيات حساسة (' + added.map(x => PERM_AR[x]).join('، ') + '). العملية بتتسجل باسمك. تكمّل؟', { code: 'confirm_required', added });
  tx(() => { run('delete from role_perms where role=?', role); for (const pm of want) run('insert into role_perms(role,perm) values(?,?)', role, pm); });
  PERMS[role] = want.concat(DEFAULT_PERMS[role].filter(x => OWNER_ONLY_PERMS.includes(x)));
  audit(u.username, u.role, 'role_perms', role + ': ' + want.join(',') + (added.length ? ' | SENSITIVE confirmed: ' + added.join(',') : ''));
  return { ok: true, grants: PERMS[role].filter(x => PERM_AR[x]) };
});
route('GET', '/api/branches', 'view', () => q("select id,name,slug,coalesce(active,1) active from branches where not (slug='central' and coalesce(active,1)=0)"));
route('POST', '/api/branches', 'users', (u, b) => { // owner only (the 'users' permission): add a branch or close/reopen one; history stays, a closed branch gets no new issues
  const slug = clean(b.slug, 30).toLowerCase(); if (!/^[a-z][a-z0-9-]{1,29}$/.test(slug)) throw new Rej(400, 'كود الفرع: حروف إنجليزية صغيرة وأرقام وشرطة');
  const cur = one('select * from branches where slug=?', slug);
  if (b.active === undefined) { const nm = clean(b.name, 60); if (cur) throw new Rej(409, 'الفرع موجود'); if (!nm) throw new Rej(400, 'الاسم مطلوب'); run('insert into branches(name,slug,active) values(?,?,1)', nm, slug); audit(u.username, u.role, 'branch_create', { slug }); return { ok: 1, slug }; }
  if (!cur) throw new Rej(404, 'فرع غير موجود');
  if (!b.active && cur.active !== 0 && clean(b.confirm, 30) !== slug) throw new Rej(400, 'لقفل الفرع اكتب كود الفرع للتأكيد (' + slug + ')');
  run('update branches set active=? where slug=?', b.active ? 1 : 0, slug); audit(u.username, u.role, b.active ? 'branch_reopen' : 'branch_close', { slug }); return { ok: 1, slug, active: b.active ? 1 : 0 };
});
// ---- inter-branch transfers: request -> send -> receive (or reject / cancel). Slips are printed from the list for both sides.
// Branch-scoped on the server: a restricted user only creates, sends, receives or cancels on the side of his own branch (never from a client field). No cost or ledger event: stock only moves between two inventory places.
db.exec(`CREATE TABLE IF NOT EXISTS transfers(id INTEGER PRIMARY KEY,code TEXT,ts TEXT,from_wh INT,to_wh INT,status TEXT,note TEXT,created_by TEXT,sent_by TEXT,sent_ts TEXT,recv_by TEXT,recv_ts TEXT,end_by TEXT,end_reason TEXT,end_ts TEXT,idem TEXT UNIQUE);
CREATE TABLE IF NOT EXISTS transfer_lines(id INTEGER PRIMARY KEY,transfer_id INT,item_id INT,qty REAL,unit_cost REAL DEFAULT 0);
CREATE TABLE IF NOT EXISTS transfer_lots(id INTEGER PRIMARY KEY,transfer_id INT,item_id INT,qty REAL,unit_cost REAL,expires_at TEXT,supplier_id INT,temp_c REAL,flag TEXT);
CREATE INDEX IF NOT EXISTS ix_transfers_idem ON transfers(idem);CREATE INDEX IF NOT EXISTS ix_transfer_lots_t ON transfer_lots(transfer_id);`);
for (const sql of ['alter table transfer_lots add column price real', 'alter table transfer_lots add column xm real default 0', 'alter table transfer_lines add column price real']) { try { db.exec(sql); } catch (e) { /* exists */ } }
const whOk = id => { const b = one('select * from branches where id=?', id); return b && b.active !== 0 ? b : null; };
const sideOf = (u, t) => { const s = scopeW(u); return { all: s === null, from: s === null || s === t.from_wh, to: s === null || s === t.to_wh, any: s === null || s === t.from_wh || s === t.to_wh }; };

// read-only feed to the cost app (no second transfer screen there): what was sent, what arrived, what was short. No money fields.
function feedTransfer(t, status, rows, reason) {
  const lines = rows.filter(r => r.sent > 0 || r.received > 0).map(r => { const it = one('select name,unit from items where id=?', r.item_id); return { item: it ? it.name : String(r.item_id), unit: it ? it.unit : '', sent: r3(r.sent), received: r3(r.received), short: r3(Math.max(0, r.sent - r.received)) }; });
  enqueue('wh-tr' + status[0] + '-' + t.id, { type: 'transfer', status, code: t.code, from_branch: slugOf(t.from_wh) || 'central', to_branch: slugOf(t.to_wh) || 'central', lines, reason: reason || '' });
}
function giveBack(t, user, why) { // stock in transit goes back to the sending warehouse
  for (const l of q('select * from transfer_lots where transfer_id=?', t.id)) { const lot = addLot(l.item_id, l.qty, l.unit_cost, l.expires_at, l.supplier_id, l.temp_c, null, l.flag, t.from_wh, l.xm); logMove({ kind: 'in', item_id: l.item_id, lot_id: lot, qty: l.qty, unit_cost: l.unit_cost, branch_id: t.to_wh, reason: 'transfer_back', note: t.code + ' ' + why, user, wh: t.from_wh }); }
}
function tView(u, t) {
  const f = one('select name from branches where id=?', t.from_wh), to = one('select name from branches where id=?', t.to_wh), side = sideOf(u, t);
  const lines = q('select l.item_id,i.name,i.unit,l.qty,l.unit_cost,l.price from transfer_lines l join items i on i.id=l.item_id where l.transfer_id=? order by l.id', t.id).map(l => noCost(u) ? { item_id: l.item_id, name: l.name, unit: l.unit, qty: l.qty } : { ...l, value: r2(l.qty * l.unit_cost), ...(l.price ? { price_value: r2(l.qty * l.price) } : {}) });
  const v = { id: t.id, code: t.code, ts: t.ts, status: t.status, note: t.note, from_id: t.from_wh, to_id: t.to_wh, from_name: f && f.name, to_name: to && to.name, created_by: t.created_by, sent_by: t.sent_by, sent_ts: t.sent_ts, recv_by: t.recv_by, recv_ts: t.recv_ts, end_by: t.end_by, end_reason: t.end_reason, end_ts: t.end_ts, lines, can_send: t.status === 'requested' && side.from, can_receive: t.status === 'sent' && side.to, can_reject: (t.status === 'requested' && side.from) || (t.status === 'sent' && side.to), can_cancel: (t.status === 'requested' && side.any) || (t.status === 'sent' && side.from) };
  if (!noCost(u)) { v.total = r2(lines.reduce((s, l) => s + (l.value || 0), 0)); if (lines.some(l => l.price_value !== undefined)) { v.price_total = r2(lines.reduce((s, l) => s + (l.price_value || l.value || 0), 0)); v.margin = r2(v.price_total - v.total); } } return v;
}
route('POST', '/api/transfers', 'transfer', (u, b) => {
  const s = scopeW(u); if (s === -1) throw new Rej(403, 'حسابك مش مربوط بفرع. كلّم المالك');
  const from = whByAny(b.from), to = whByAny(b.to); if (!from || !to) throw new Rej(400, 'اختار الفرع المُرسِل والفرع المستلِم');
  if (from === to) throw new Rej(400, 'المُرسِل والمستلِم لازم يبقوا فرعين مختلفين');
  if (s !== null && s !== from && s !== to) throw new Rej(403, 'التحويل لازم يكون من فرعك أو إلى فرعك');
  if (!whOk(from) || !whOk(to)) throw new Rej(409, 'أحد الفرعين مقفول أو غير مفعّل');
  const idem = idemOf(b); if (idem) { const d = one('select id,code from transfers where idem=?', idem); if (d) return { ok: 1, duplicate: 1, id: d.id, code: d.code }; }
  if (!Array.isArray(b.lines) || !b.lines.length || b.lines.length > 40) throw new Rej(400, 'أضف صنف واحد على الأقل (حتى 40)');
  const seen = new Set(), lines = b.lines.map(l => { const it = one('select * from items where id=? and active=1', +(l && l.item_id)); const qty = num(l && l.qty, 1e6); if (!it) throw new Rej(400, 'صنف غير موجود'); if (!qty || qty <= 0) throw new Rej(400, 'الكمية لازم رقم أكبر من صفر'); if (seen.has(it.id)) throw new Rej(400, 'الصنف متكرر: ' + it.name); seen.add(it.id); return { it, qty }; });
  return tx(() => { const id = Number(run('insert into transfers(ts,from_wh,to_wh,status,note,created_by,idem) values(?,?,?,?,?,?,?)', now(), from, to, 'requested', clean(b.note, 200), u.username, idem).lastInsertRowid), code = 'TR-' + String(id).padStart(6, '0'); run('update transfers set code=? where id=?', code, id); for (const l of lines) run('insert into transfer_lines(transfer_id,item_id,qty,unit_cost) values(?,?,?,?)', id, l.it.id, l.qty, l.it.avg_cost); audit(u.username, u.role, 'transfer_request', { code, from, to, lines: lines.length }); return { ok: 1, id, code }; });
});
route('GET', '/api/transfers', 'view', (u, b, url) => { const s = scopeW(u); if (s === -1) return []; const st = url && url.searchParams.get('status'); return q('select * from transfers where (? is null or from_wh=? or to_wh=?) and (? is null or status=?) order by id desc limit 200', s, s, s, st || null, st || null).map(t => tView(u, t)); });
function quoteLines(t) { // per line: default price (cost of the lots taken), on-hand average cost, and the floor (50% of the average)
  return q('select l.item_id,i.name,i.unit,l.qty,i.avg_cost from transfer_lines l join items i on i.id=l.item_id where l.transfer_id=? order by l.id', t.id).map(l => {
    const on = q('select qty,unit_cost from lots where item_id=? and wh=? and qty>0', l.item_id, t.from_wh), have = on.reduce((s, x) => s + x.qty, 0), avg = have > 0 ? on.reduce((s, x) => s + x.qty * x.unit_cost, 0) / have : l.avg_cost;
    const plan = takeFEFO(l.item_id, l.qty, t.from_wh), taken = plan.reduce((s, p) => s + p.take * p.lot.unit_cost, 0) / l.qty;
    return { item_id: l.item_id, name: l.name, unit: l.unit, qty: l.qty, avg_cost: r2(avg), taken_cost: r2(taken), default_price: r2(taken), min_price: Math.ceil(avg * 50 - 1e-9) / 100 }; // default = what the lots really cost; floor = half of the average
  });
}
route('GET', '/api/transfers/quote', 'transfer', (u, b, url) => {
  const t = one('select * from transfers where id=?', +(url && url.searchParams.get('id'))), side = t && sideOf(u, t); if (!t || !side.any) throw new Rej(404, 'التحويل غير موجود');
  if (t.status !== 'requested' || !side.from) throw new Rej(409, 'التسعير بيتم عند الإرسال من الفرع المُرسِل');
  if (noCost(u)) throw new Rej(403, 'محتاج صلاحية التكلفة'); return { can_set_price: can(u, 'transfer_price'), lines: quoteLines(t) };
});
route('POST', '/api/transfers/act', 'transfer', (u, b) => {
  const t = one('select * from transfers where id=?', +b.id), side = t && sideOf(u, t); if (!t || !side.any) throw new Rej(404, 'التحويل غير موجود'); // a branch never learns about other branches' transfers
  const act = String(b.action || ''), why = clean(b.reason, 150), user = u.username;
  const end = (status, ok) => { run('update transfers set status=?,end_by=?,end_reason=?,end_ts=? where id=?', status, user, why, now(), t.id); audit(user, u.role, 'transfer_' + ok, { code: t.code, reason: why }); return { ok: 1, code: t.code, status }; };
  if (act === 'send') {
    if (t.status !== 'requested') throw new Rej(409, 'التحويل مش في حالة طلب'); if (!side.from) throw new Rej(403, 'الإرسال من الفرع المُرسِل بس'); if (!whOk(t.from_wh) || !whOk(t.to_wh)) throw new Rej(409, 'أحد الفرعين مقفول أو غير مفعّل');
    const qt = quoteLines(t), asked = new Map(); if (b.prices !== undefined && !Array.isArray(b.prices)) throw new Rej(400, 'prices لازم قائمة');
    for (const x of b.prices || []) { const id = +(x && x.item_id); if (!qt.some(l => l.item_id === id)) throw new Rej(400, 'سعر لصنف مش في التحويل'); if (asked.has(id)) throw new Rej(400, 'سعر مكرر لنفس الصنف'); asked.set(id, x.price); }
    const priceOf = {};
    for (const l of qt) { let p = l.default_price; if (asked.has(l.item_id)) { p = Number(asked.get(l.item_id)); if (asked.get(l.item_id) === '' || asked.get(l.item_id) === null || !Number.isFinite(p) || p <= 0) throw new Rej(400, 'سعر التحويل لـ ' + l.name + ' لازم رقم أكبر من صفر'); p = r2(p); if (p + 1e-9 < l.min_price) throw new Rej(400, 'سعر التحويل لـ ' + l.name + ' (' + p + ') أقل من الحد الأدنى (' + l.min_price + ') وهو نص متوسط التكلفة (' + l.avg_cost + ')'); if (Math.abs(p - l.default_price) > 0.004 && !can(u, 'transfer_price')) throw new Rej(403, 'تغيير سعر التحويل عن تكلفة الأصناف محتاج صلاحية. السعر الافتراضي (' + l.default_price + ')'); } priceOf[l.item_id] = p; }
    return tx(() => { for (const l of q('select * from transfer_lines where transfer_id=?', t.id)) { const pr = priceOf[l.item_id]; for (const p of takeFEFO(l.item_id, l.qty, t.from_wh)) { run('update lots set qty=qty-? where id=?', p.take, p.lot.id); logMove({ kind: 'out', item_id: l.item_id, lot_id: p.lot.id, qty: p.take, unit_cost: p.lot.unit_cost, branch_id: t.to_wh, reason: 'transfer', note: t.code, user, wh: t.from_wh }); run('insert into transfer_lots(transfer_id,item_id,qty,unit_cost,expires_at,supplier_id,temp_c,flag,price,xm) values(?,?,?,?,?,?,?,?,?,?)', t.id, l.item_id, p.take, p.lot.unit_cost, p.lot.expires_at, p.lot.supplier_id, p.lot.temp_c, p.lot.flag, pr, p.lot.xmargin || 0); } const r = one('select sum(qty*unit_cost) v from transfer_lots where transfer_id=? and item_id=?', t.id, l.item_id); run('update transfer_lines set unit_cost=?,price=? where id=?', r2((r.v || 0) / l.qty), pr, l.id); syncAvg(l.item_id); }
      audit(user, u.role, 'transfer_price', { code: t.code, prices: priceOf });
      run("update transfers set status='sent',sent_by=?,sent_ts=? where id=?", user, now(), t.id); feedTransfer(t, 'sent', q('select item_id,sum(qty) sent from transfer_lots where transfer_id=? group by item_id', t.id).map(x => ({ item_id: x.item_id, sent: x.sent, received: 0 }))); audit(user, u.role, 'transfer_send', { code: t.code }); return { ok: 1, code: t.code, status: 'sent' }; });
  }
  if (act === 'receive') {
    if (t.status !== 'sent') throw new Rej(409, 'التحويل لسه ما اتبعتش'); if (!side.to) throw new Rej(403, 'الاستلام من الفرع المستلِم بس');
    // partial receipt (Nov 30): optional b.received = [{item_id, qty}]. Less than sent is allowed; the shortfall goes back to the sender's stock at its original cost and only the received part posts to the ledger.
    const sentBy = {}; for (const l of q('select item_id,sum(qty) q from transfer_lots where transfer_id=? group by item_id', t.id)) sentBy[l.item_id] = l.q;
    const left = { ...sentBy }; let short = 0; const left0 = {};
    if (b.received !== undefined) {
      if (!Array.isArray(b.received)) throw new Rej(400, 'الكميات المستلمة لازم قائمة'); const seen = new Set();
      for (const x of b.received) { const id = +(x && x.item_id); if (!(id in sentBy)) throw new Rej(400, 'صنف مش في التحويل'); if (seen.has(id)) throw new Rej(400, 'صنف مكرر'); seen.add(id); const r = Number(x.qty); if (x.qty === '' || x.qty === null || !Number.isFinite(r) || r < 0) throw new Rej(400, 'الكمية المستلمة لازم رقم صفر أو أكبر'); if (r > sentBy[id] + 1e-9) throw new Rej(400, 'مينفعش تستلم أكتر من المرسل'); left[id] = r; left0[id] = r; short += sentBy[id] - r; }
      if (short > 1e-9 && why.length < 3) throw new Rej(400, 'اكتب سبب النقص (كلمتين على الأقل)');
      if (Object.keys(sentBy).every(id => (left[id] || 0) < 1e-9)) throw new Rej(400, 'لو مستلمتش حاجة استخدم رفض الاستلام');
    }
    return tx(() => { const agg = {}; for (const l of q('select * from transfer_lots where transfer_id=?', t.id)) { const rq = Math.min(l.qty, left[l.item_id] || 0); left[l.item_id] = (left[l.item_id] || 0) - rq; const back = l.qty - rq; if (back > 1e-9) { const bl = addLot(l.item_id, back, l.unit_cost, l.expires_at, l.supplier_id, l.temp_c, null, l.flag, t.from_wh, l.xm); logMove({ kind: 'in', item_id: l.item_id, lot_id: bl, qty: back, unit_cost: l.unit_cost, branch_id: t.to_wh, reason: 'transfer_back', note: t.code + ' نقص استلام ' + why, user, wh: t.from_wh }); } if (rq < 1e-9) continue; const pr = l.price || l.unit_cost, lot = addLot(l.item_id, rq, pr, l.expires_at, l.supplier_id, l.temp_c, null, l.flag, t.to_wh, (l.xm || 0) + (pr - l.unit_cost)); logMove({ kind: 'in', item_id: l.item_id, lot_id: lot, qty: rq, unit_cost: pr, branch_id: t.from_wh, reason: 'transfer', note: t.code, user, wh: t.to_wh }); const it = one('select category from items where id=?', l.item_id), ia = it.category === 'تغليف' ? '1203' : it.category === 'جاف' ? '1202' : '1201', g = agg[l.item_id] || (agg[l.item_id] = { inventory_account: ia, cost: 0, price: 0 }); g.cost += rq * l.unit_cost; g.price += rq * pr; }
      // one ledger event at confirmed receipt: both branches, at the sender's transfer price
      run('insert or ignore into acc_outbox(event_id,payload,ts) values(?,?,?)', 'wh-tr-' + t.id, JSON.stringify({ path: '/api/events/transfer', source: 'warehouse', from_branch: slugOf(t.from_wh) || 'central', to_branch: slugOf(t.to_wh) || 'central', date: today(), ref: t.code, lines: Object.values(agg).map(g => ({ inventory_account: g.inventory_account, cost: r2(g.cost), price: r2(g.price) })) }), now()); setImmediate(flushAcc);
      feedTransfer(t, 'received', Object.keys(sentBy).map(id => ({ item_id: +id, sent: sentBy[id], received: sentBy[id] - (left0[id] === undefined ? 0 : (sentBy[id] - left0[id])) })), short > 1e-9 ? why : ''); run("update transfers set status='received',recv_by=?,recv_ts=?,end_reason=? where id=?", user, now(), short > 1e-9 ? 'نقص استلام: ' + why : null, t.id); audit(user, u.role, 'transfer_receive', { code: t.code, short: r3(short), reason: short > 1e-9 ? why : undefined }); return { ok: 1, code: t.code, status: 'received' }; });
  }
  if (act === 'reject' || act === 'cancel') {
    if (why.length < 3) throw new Rej(400, 'اكتب السبب (كلمتين على الأقل)');
    if (t.status === 'requested') { if (act === 'reject' && !side.from) throw new Rej(403, 'الرفض من الفرع المُرسِل بس'); return end(act === 'reject' ? 'rejected' : 'cancelled', act); }
    if (t.status === 'sent') { if (act === 'cancel' && !side.from) throw new Rej(403, 'إلغاء تحويل اتبعت من الفرع المُرسِل بس'); if (act === 'reject' && !side.to) throw new Rej(403, 'رفض الاستلام من الفرع المستلِم بس'); return tx(() => { giveBack(t, user, why); feedTransfer(t, 'returned', q('select item_id,sum(qty) sent from transfer_lots where transfer_id=? group by item_id', t.id).map(x => ({ item_id: x.item_id, sent: x.sent, received: 0 })), why); return end(act === 'reject' ? 'rejected' : 'cancelled', act); }); }
    throw new Rej(409, 'التحويل خلص ومينفعش يتغير');
  }
  throw new Rej(400, 'إجراء غير معروف');
});
// Central warehouse: a branch row that stays closed (and hidden) until the owner switches it on. Off by default.
// ---- warehouse day close (Nov 29): a per-branch end-of-day snapshot. close = storekeeper / owner / general manager, reopen = owner / general manager with a reason.
// It seals the day's numbers (receipts, issues, waste, count adjustments, stock value). It does not block work: moves made after the close are counted and shown as "after close" so the owner can reopen and close again.
db.exec(`CREATE TABLE IF NOT EXISTS wh_day_close(id INTEGER PRIMARY KEY,wh INT,day TEXT,status TEXT,closed_by TEXT,closed_at TEXT,totals TEXT,note TEXT,reopened_by TEXT,reopened_at TEXT,reopen_reason TEXT,close_count INT DEFAULT 1,UNIQUE(wh,day))`);
const cairoDay = iso => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: 'numeric', day: 'numeric' }).format(new Date(iso)).split('-').map((x, i) => i ? x.padStart(2, '0') : x).join('-');
const dcWh = (u, b, url) => { const s = scopeW(u); if (s === -1) throw new Rej(403, 'مفيش فرع متحدد للمستخدم'); const w = s !== null ? s : whByAny((b && b.wh) || (url && url.searchParams.get('wh'))); if (!w) throw new Rej(400, 'اختار الفرع'); return w; };
function dayTotals(wh, day) {
  const d0 = new Date(Date.parse(day + 'T00:00:00Z') - 36 * 3600e3).toISOString(), d1 = new Date(Date.parse(day + 'T00:00:00Z') + 60 * 3600e3).toISOString();
  const rows = q('select * from moves where wh=? and ts>=? and ts<?', wh, d0, d1).filter(m => cairoDay(m.ts) === day);
  const t = { in: { n: 0, qty: 0, value: 0 }, out: { n: 0, qty: 0, value: 0 }, waste: { n: 0, qty: 0, value: 0 }, count_adj: { n: 0, qty: 0, value: 0 } };
  for (const m of rows) { const k = t[m.kind]; if (!k) continue; k.n++; k.qty += Math.abs(m.qty); k.value += Math.abs(m.qty) * (m.unit_cost || 0); }
  for (const k of Object.values(t)) { k.qty = r2(k.qty); k.value = r2(k.value); }
  const stockValue = r2(one('select coalesce(sum(qty*unit_cost),0) v from lots where wh=? and qty>0', wh).v);
  const transit = one("select count(*) c from transfers where (from_wh=? or to_wh=?) and status in ('requested','sent')", wh, wh).c;
  const low = one('select count(*) c from items i where active=1 and min_qty>0 and (select coalesce(sum(qty),0) from lots where item_id=i.id and wh=?)<min_qty', wh).c;
  return { moves: t, stock_value: stockValue, open_transfers: transit, low_items: low, total_moves: rows.length, last_move_ts: rows.length ? rows.map(m => m.ts).sort().pop() : null };
}
function dayState(wh, day) {
  const rec = one('select * from wh_day_close where wh=? and day=?', wh, day); const live = dayTotals(wh, day);
  let after = 0; if (rec && rec.status === 'closed') { after = Math.max(0, live.total_moves - (JSON.parse(rec.totals || '{}').total_moves || 0)); }
  return { wh, day, record: rec ? { ...rec, totals: JSON.parse(rec.totals || '{}') } : null, live, moves_after_close: after };
}
route('GET', '/api/day-close', 'view', (u, b, url) => { const wh = dcWh(u, null, url); const day = (url.searchParams.get('date') || today()); if (!validDate(day)) throw new Rej(400, 'تاريخ غير صحيح'); return dayState(wh, day); });
route('GET', '/api/day-close/history', 'view', (u, b, url) => { const wh = dcWh(u, null, url); return q('select id,wh,day,status,closed_by,closed_at,note,reopened_by,reopened_at,reopen_reason,close_count,totals from wh_day_close where wh=? order by day desc limit 60', wh).map(r => ({ ...r, totals: JSON.parse(r.totals || '{}') })); });
route('POST', '/api/day-close', 'dayclose', (u, b) => {
  const wh = dcWh(u, b); const day = clean(b.date, 10) || cairoDay(now()); if (!validDate(day)) throw new Rej(400, 'تاريخ غير صحيح');
  if (day > cairoDay(now())) throw new Rej(400, 'مينفعش تقفل يوم لسه مجاش');
  const cur = one('select * from wh_day_close where wh=? and day=?', wh, day); if (cur && cur.status === 'closed') throw new Rej(409, 'اليوم ده مقفول بالفعل. لو محتاج تعدّل اطلب من المالك أو المدير العام يفتحه.');
  const t = dayTotals(wh, day), note = clean(b.note, 300);
  if (cur) run("update wh_day_close set status='closed',closed_by=?,closed_at=?,totals=?,note=?,close_count=close_count+1 where id=?", u.username, now(), JSON.stringify(t), note, cur.id);
  else run("insert into wh_day_close(wh,day,status,closed_by,closed_at,totals,note) values(?,?,'closed',?,?,?,?)", wh, day, u.username, now(), JSON.stringify(t), note);
  { const rec = one('select close_count from wh_day_close where wh=? and day=?', wh, day), mi = t.moves || {};
    run('insert or ignore into acc_outbox(event_id,payload,ts) values(?,?,?)', 'wh-dc-' + wh + '-' + day + '-' + ((rec && rec.close_count) || 1), JSON.stringify({ path: '/api/events/wh-day-close', source: 'warehouse', branch: slugOf(wh) || 'central', date: day, receipts_value: (mi.in || {}).value || 0, issues_value: (mi.out || {}).value || 0, receipts_n: (mi.in || {}).n || 0, issues_n: (mi.out || {}).n || 0, closed_by: u.username }), now()); setImmediate(flushAcc); }
  audit(u.username, u.role, 'day_close', { wh, day, moves: t.total_moves, stock_value: t.stock_value }); return dayState(wh, day);
});
route('POST', '/api/day-close/reopen', 'dayreopen', (u, b) => {
  const wh = dcWh(u, b); const day = clean(b.date, 10); const reason = clean(b.reason, 300); if (!validDate(day)) throw new Rej(400, 'تاريخ غير صحيح');
  if (reason.length < 5) throw new Rej(400, 'اكتب سبب إعادة الفتح (5 حروف على الأقل)');
  const cur = one('select * from wh_day_close where wh=? and day=?', wh, day); if (!cur || cur.status !== 'closed') throw new Rej(404, 'اليوم ده مش مقفول');
  run("update wh_day_close set status='reopened',reopened_by=?,reopened_at=?,reopen_reason=? where id=?", u.username, now(), reason, cur.id);
  audit(u.username, u.role, 'day_reopen', { wh, day, reason }); return dayState(wh, day);
});
route('GET', '/api/central', 'view', () => { const c = one("select active from branches where slug='central'"); return { enabled: !!(c && c.active !== 0) }; });
route('POST', '/api/central', 'users', (u, b) => { const on = b.enabled === true; const c = one("select * from branches where slug='central'"); if (!c) { if (!on) return { ok: 1, enabled: false }; run("insert into branches(name,slug,active) values('المخزن المركزي','central',1)"); } else run("update branches set active=? where slug='central'", on ? 1 : 0); audit(u.username, u.role, on ? 'central_on' : 'central_off', {}); return { ok: 1, enabled: on }; });
// v3.57: /api/items كان بيرجع الأصناف من غير أي رصيد، فمستحيل تتأكد من on_hand من الـAPI
route('GET', '/api/items', 'view', u => {
  const rows = q('select id,name,unit,category,min_qty,avg_cost,perishable,shelf_days,active,note,(img is not null) has_img from items where active=1 order by category,name');
  const sums = {};
  for (const r of q('select item_id, wh, coalesce(sum(qty),0) q from lots group by item_id, wh')) {
    const s = sums[r.item_id] || (sums[r.item_id] = { on_hand: 0, by_wh: {} });
    s.on_hand = Math.round((s.on_hand + r.q) * 1000) / 1000;
    s.by_wh[r.wh || 'central'] = Math.round(r.q * 1000) / 1000;
  }
  return rows.map(i => {
    const s = sums[i.id] || { on_hand: 0, by_wh: {} };
    const o = Object.assign({}, i, { on_hand: s.on_hand, by_wh: s.by_wh });
    if (noCost(u)) delete o.avg_cost;
    return o;
  });
});
// clear demo data: owner only (the 'users' permission), typed phrase, backup first, locked when NODE_ENV=production.
// Clears stock lots, moves, counts, purchase orders and outboxes. Keeps items, suppliers, branches, users, keys, audit.
const DEMO_PHRASE = 'امسح البيانات التجريبية', DEMO_TABLES = ['po_lines', 'po', 'lots', 'moves', 'counts', 'outbox', 'acc_outbox'];
route('GET', '/api/demo/status', 'users', () => { const counts = {}; for (const t of DEMO_TABLES) counts[t] = one(`select count(*) n from ${t}`).n; const locked = process.env.NODE_ENV === 'production'; return { phrase: DEMO_PHRASE, blocked: locked, looks_like_demo: demoData().total > 0, blocked_reason: locked ? 'النسخة دي شغالة كإنتاج فالمسح مقفول.' : null, counts, keeps: 'الأصناف، الفروع، المستخدمين، سجل التدقيق' }; });
route('POST', '/api/demo/clear', 'users', (u, b) => {
  if (String(b.confirm || '').trim() !== DEMO_PHRASE) throw new Rej(400, 'اكتب الجملة بالظبط للتأكيد', { confirm_with: DEMO_PHRASE });
  if (process.env.NODE_ENV === 'production') throw new Rej(409, 'النسخة دي شغالة كإنتاج. مش هنمسح.');
  fs.mkdirSync(BK_DIR, { recursive: true }); const bk = 'warehouse-' + new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14) + '-predemo.db'; db.exec(`VACUUM INTO '${path.join(BK_DIR, bk).replace(/'/g, "''")}'`);
  const removed = {}; db.exec('BEGIN'); try { for (const t of DEMO_TABLES) { const n = one(`select count(*) n from ${t}`).n; if (n) { db.exec(`DELETE FROM ${t}`); removed[t] = n; } } const ph = DEMO_SUPPLIER_PHONES.map(() => '?').join(','); const nSup = one(`select count(*) n from suppliers where phone in (${ph})`, ...DEMO_SUPPLIER_PHONES).n; if (nSup) { run(`delete from suppliers where phone in (${ph})`, ...DEMO_SUPPLIER_PHONES); removed.suppliers = nSup; } db.exec('COMMIT'); } catch (e) { try { db.exec('ROLLBACK'); } catch {} throw e; }
  audit(u.username, u.role, 'demo_clear', removed); return { ok: 1, backup: bk, removed };
});
const IMG_MAX = 90 * 1024;
function parseImg(b64) { // png/jpeg/webp only, checked by magic bytes, small (the browser shrinks it first)
  const m = /^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+\/=]+)$/.exec(String(b64 || '')); if (!m) throw new Rej(400, 'الصورة لازم تكون PNG أو JPG أو WEBP');
  const buf = Buffer.from(m[2], 'base64'); if (buf.length > IMG_MAX || buf.length < 12) throw new Rej(400, 'الصورة كبيرة، صغّرها');
  const ok = (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e) || (buf[0] === 0xff && buf[1] === 0xd8) || (buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP');
  if (!ok) throw new Rej(400, 'الملف مش صورة سليمة'); return buf;
}
route('POST', '/api/items', 'item', (u, b) => {
  const name = clean(b.name, 60), unit = clean(b.unit, 12), cat = clean(b.category, 20) || 'جاف'; const mq = num(b.min_qty, 1e7);
  if (!name || !unit || mq === null) throw new Rej(400, 'الاسم والوحدة والحد الأدنى مطلوبين');
  const per = b.perishable ? 1 : 0, sd = b.shelf_days === undefined || b.shelf_days === '' ? null : num(b.shelf_days, 3650);
  if (b.id) { if (!one('select 1 x from items where id=?', +b.id)) throw new Rej(404, 'صنف غير موجود'); if (one('select 1 x from items where name=? and id<>?', name, +b.id)) throw new Rej(409, 'الصنف موجود'); run('update items set name=?,unit=?,category=?,min_qty=?,perishable=?,shelf_days=?,note=? where id=?', name, unit, cat, mq, per, sd, clean(b.note, 200) || null, +b.id); if (b.image_b64) run('update items set img=? where id=?', parseImg(b.image_b64), +b.id); if (b.remove_image) run('update items set img=null where id=?', +b.id); audit(u.username, u.role, 'item_update', { id: b.id, name }); return { ok: 1 }; }
  if (one('select 1 x from items where name=?', name)) throw new Rej(409, 'الصنف موجود');
  const id = Number(run('insert into items(name,unit,category,min_qty,perishable,shelf_days,note,img) values(?,?,?,?,?,?,?,?)', name, unit, cat, mq, per, sd, clean(b.note, 200) || null, b.image_b64 ? parseImg(b.image_b64) : null).lastInsertRowid); audit(u.username, u.role, 'item_create', { id, name }); return { ok: 1, id };
});
// v3.90: كروت بمصدرها وعلامة «مزروع» — العلامة من البيانات نفسها (lots.seeded) مش من فلاج،
// والرقم في وضع «ظاهرة» يشمل المزروع، وفي «مخفية» يستبعده. نفس عقد تطبيق المالك.
function cardsPayload(wh, demo) {
  const full = stockRows(wh, false), real = stockRows(wh, true);
  const lotWhere = wh ? ' and wh=' + Number(wh) : '';
  const seededLots = one('select count(*) n from lots where coalesce(seeded,0)=1' + lotWhere).n || 0;
  const n = (a, f) => a.filter(f).length;
  const val = a => r2(a.reduce((s, x) => s + (x.value || 0), 0));
  const mk = (key, label, fullV, realV, source, seededRows) => {
    const differs = fullV != null && realV != null && Math.abs(Number(fullV) - Number(realV)) > 0.0005;
    const has = !!demo && differs;
    return { key, label, value: demo ? fullV : realV, full: fullV, real: realV, source, seeded_rows: has ? (seededRows || 0) : 0, has_seeded: has };
  };
  const af = alerts(wh, false), ar = alerts(wh, true);
  const cards = [
    mk('stockValue', 'قيمة المخزون', val(full), val(real), 'lots', seededLots),
    mk('itemsCount', 'عدد الأصناف', full.length, real.length, 'items', 0),
    mk('lowCount', 'أصناف تحت الحد', n(full, i => i.low && !i.opening), n(real, i => i.low && !i.opening), 'lots+items', seededLots),
    mk('expiredCount', 'منتهي الصلاحية', n(full, i => i.expired_qty > 0), n(real, i => i.expired_qty > 0), 'lots', seededLots),
    mk('openingCount', 'تحتاج رصيد افتتاحي', n(full, i => i.opening), n(real, i => i.opening), 'items+lots+moves', seededLots),
    mk('alertsCount', 'تنبيهات', af.length, ar.length, 'lots+moves+outbox', seededLots),
  ];
  return { days: 30, branch: wh || null, demo: !!demo, cards, rule: 'lots.seeded=1 على الدفعة وقت الزرع؛ أي دفعة من غير العلامة = حقيقية. الوضع «ظاهرة» يشمل المزروع، و«مخفية» يستبعده.' };
}
route('GET', '/api/cards', 'view', (u, b, url) => cardsPayload(rw(u, url), url.searchParams.get('demo') === '1'));
route('GET', '/api/stock', 'view', (u, b, url) => { const s = stockRows(rw(u, url), url.searchParams.get('real') === '1'); const out = scrubStock(u, { items: s, total_value: r2(s.reduce((a, x) => a + x.value, 0)) }); out.demo_data = demoData().total > 0; return out; });
route('GET', '/api/lots', 'view', (u, b, url) => { const W = rw(u, url); const ro = url.searchParams.get('real') === '1' ? 1 : 0; return q('select l.*,i.name item,i.unit,s.name supplier from lots l join items i on i.id=l.item_id left join suppliers s on s.id=l.supplier_id where l.qty>0 and (? is null or l.wh=?) and (?=0 or coalesce(l.seeded,0)=0)' + (ro ? dmSql('lots', 'l') : '') + (url.searchParams.get('item_id') ? ' and l.item_id=' + (+url.searchParams.get('item_id') || 0) : '') + ' order by coalesce(l.expires_at,\'9999-12-31\'),l.id limit 300', W, W, ro).map(l => { const o = { ...l, expired: !!expired(l) }; if (noCost(u)) delete o.unit_cost; return o; }); });
route('POST', '/api/receive', 'receive', (u, b) => { const r = receive(u, b); if (!r.duplicate) audit(u.username, u.role, 'receive', { item: b.item_id, qty: b.qty, po: b.po_id || null, flag: r.flag }); return r; });
route('POST', '/api/issue', 'issue', (u, b) => { const r = issue(u, b); if (noCost(u)) delete r.value; if (!r.duplicate) audit(u.username, u.role, 'issue', { item: b.item_id, qty: b.qty, branch: b.branch_id }); return r; });
route('POST', '/api/waste', 'waste', (u, b) => { const r = waste(u, b); if (!r.duplicate) audit(u.username, u.role, 'waste', { item: b.item_id, qty: b.qty, reason: b.reason }); return r; });
route('POST', '/api/count', 'count', (u, b) => { const rows = countStock(u, b); audit(u.username, u.role, 'count', { items: rows.length, diff_cost: r2(rows.reduce((s, x) => s + x.diff_cost, 0)) }); return { ok: 1, rows, total_diff_cost: r2(rows.reduce((s, x) => s + x.diff_cost, 0)) }; });
route('GET', '/api/counts', 'cost', (u, b, url) => { const W = rw(u, url); return q('select c.*,i.name item,i.unit from counts c join items i on i.id=c.item_id where (? is null or c.wh=?) order by c.id desc limit 100', W, W); });
route('GET', '/api/moves', 'view', async (u, b, url) => { const W = rw(u, url), k = url.searchParams.get('kind'); const lim = Math.min(+url.searchParams.get('limit') || 100, 500); return q('select m.*,i.name item,i.unit,br.name branch,s.name supplier from moves m join items i on i.id=m.item_id left join branches br on br.id=m.branch_id left join suppliers s on s.id=m.supplier_id where (? is null or m.wh=?)' + (k && /^[a-z_]+$/.test(k) ? " and m.kind='" + k + "'" : '') + ' order by m.id desc limit ' + lim, W, W).map(m => { if (noCost(u)) { delete m.unit_cost; } return m; }); });
function traceMove(id, hideCost, W = null) {
  const m = one('select m.*,i.name item,i.unit,br.name branch,s.name supplier from moves m join items i on i.id=m.item_id left join branches br on br.id=m.branch_id left join suppliers s on s.id=m.supplier_id where m.id=?', id);
  if (!m || (W !== null && m.wh !== W)) throw new Rej(404, 'الحركة مش موجودة');
  const lot = m.lot_id ? one('select id,received_at,expires_at,temp_c,flag,po_id,unit_cost from lots where id=?', m.lot_id) : null;
  const po = m.po_id ? one('select p.id,p.status,p.ts,s.name supplier from po p left join suppliers s on s.id=p.supplier_id where p.id=?', m.po_id) : null;
  const ob = m.kind === 'out' ? one('select event_id,status,tries,last_error,sent_ts from outbox where event_id in (?,?)', 'wh-issue-' + (m.idem || ''), 'wh-issue-' + m.id) : null;
  const au = q("select ts,user,role,action,detail from audit where ts>=? and action=? and user=? order by id limit 1", m.ts, m.kind === 'in' ? 'receive' : m.kind === 'out' ? 'issue' : m.kind, m.user);
  if (hideCost) { delete m.unit_cost; if (lot) delete lot.unit_cost; }
  return { source_ref: 'warehouse:move:' + m.id, move: m, lot, po, cost_app_push: ob ? { event_id: ob.event_id, status: ob.status, tries: ob.tries, error: ob.last_error, sent: ob.sent_ts } : null, audit: au, note: 'كل حركة مربوطة بالدفعة ثم أمر الشراء ثم سجل التدقيق، والصرف بيظهر حالة وصوله لتطبيق التكاليف' };
}
route('GET', '/api/trace', 'view', (u, b, url) => traceMove(+url.searchParams.get('move') || 0, noCost(u), scopeW(u)));
route('GET', '/api/suppliers', 'view', (u, b, url) => { const ph = DEMO_SUPPLIER_PHONES.map(() => '?').join(','); const ro = url.searchParams.get('real') === '1'; return q('select * from suppliers where active=1' + (ro ? ` and coalesce(phone,\'\') not in (${ph})` : '') + ' order by name', ...(ro ? DEMO_SUPPLIER_PHONES : [])); });
route('POST', '/api/suppliers', 'supplier', (u, b) => { const name = clean(b.name, 80), phone = clean(b.phone, 20); if (!name) throw new Rej(400, 'اسم المورد مطلوب'); if (phone && !/^[0-9+ -]{6,20}$/.test(phone)) throw new Rej(400, 'رقم غير صالح'); const terms = b.terms_days === undefined || b.terms_days === '' || b.terms_days === null ? 30 : Number(b.terms_days); if (!Number.isInteger(terms) || terms < 0 || terms > 365) throw new Rej(400, 'مهلة السداد من 0 إلى 365 يوم'); if (b.id) { run('update suppliers set name=?,phone=?,terms_days=? where id=?', name, phone, terms, +b.id); audit(u.username, u.role, 'supplier_update', { id: b.id }); return { ok: 1 }; } if (one('select 1 x from suppliers where name=?', name)) throw new Rej(409, 'المورد موجود'); const id = Number(run('insert into suppliers(name,phone,terms_days) values(?,?,?)', name, phone, terms).lastInsertRowid); audit(u.username, u.role, 'supplier_create', { id, name }); return { ok: 1, id }; });
route('GET', '/api/po', 'view', (u, b, url) => { const W = rw(u, url); const ph = DEMO_SUPPLIER_PHONES.map(() => '?').join(','); const ro = url.searchParams.get('real') === '1'; return q('select p.*,s.name supplier from po p left join suppliers s on s.id=p.supplier_id where (? is null or p.wh=?)' + (ro ? ` and (s.phone is null or coalesce(s.phone,\'\') not in (${ph}))` + (ro ? dmSql('po', 'p') : '') : '') + ' order by p.id desc limit 100', W, W, ...(ro ? DEMO_SUPPLIER_PHONES : [])).map(p => ({ ...p, lines: q('select l.*,i.name item,i.unit from po_lines l join items i on i.id=l.item_id where l.po_id=?', p.id).map(l => { if (noCost(u)) delete l.price; return l; }) })); });
route('POST', '/api/po', 'po', (u, b) => {
  const sup = one('select id from suppliers where id=? and active=1', +b.supplier_id); if (!sup) throw new Rej(400, 'مورد غير موجود');
  if (!Array.isArray(b.lines) || !b.lines.length || b.lines.length > 50) throw new Rej(400, 'بنود أمر الشراء مطلوبة');
  const lines = b.lines.map(l => { const it = one('select id from items where id=? and active=1', +l.item_id), qty = num(l.qty, 1e6), price = num(l.price, 1e6); if (!it || !qty || qty <= 0 || price === null) throw new Rej(400, 'بند غير صالح'); return { item_id: it.id, qty, price }; });
  const due = b.due_date ? String(b.due_date) : null; if (due && !validDate(due)) throw new Rej(400, 'تاريخ الاستحقاق غير صالح');
  return tx(() => { const id = Number(run('insert into po(ts,supplier_id,status,user,note,wh,due_date) values(?,?,?,?,?,?,?)', now(), sup.id, 'open', u.username, clean(b.note, 120), whw(u, b), due).lastInsertRowid); lines.forEach(l => run('insert into po_lines(po_id,item_id,qty,price) values(?,?,?,?)', id, l.item_id, l.qty, l.price)); audit(u.username, u.role, 'po_create', { id, lines: lines.length }); return { ok: 1, id }; });
});
route('POST', '/api/po/cancel', 'po', (u, b) => { const p = one('select * from po where id=?', +b.id); if (!p || (scopeW(u) !== null && p.wh !== scopeW(u))) throw new Rej(404, 'مش موجود'); if (!['open', 'partial'].includes(p.status)) throw new Rej(409, 'لا يمكن الإلغاء'); run("update po set status='canceled' where id=?", p.id); audit(u.username, u.role, 'po_cancel', { id: p.id }); return { ok: 1 }; });
route('GET', '/api/reorder', 'view', (u, b, url) => { // what to order for one warehouse, grouped by the supplier it was last bought from
  const W = rw(u, url); if (W === null) throw new Rej(400, 'اختار الفرع الأول');
  const realOnly = url.searchParams.get('real') === '1';
  const rows = reorderList(W, realOnly).map(r => { if (noCost(u)) { delete r.last_price; } return r; });
  const wh = one('select name,slug from branches where id=?', W) || {};
  const groups = {};
  for (const r of rows) { const k = r.last_supplier_id || 0; (groups[k] = groups[k] || { supplier_id: r.last_supplier_id || null, supplier: r.last_supplier || 'من غير مورد محدد', lines: [] }).lines.push(r); }
  return { wh: W, wh_name: wh.name || '', slug: wh.slug || '', count: rows.length, items: rows, groups: Object.values(groups), real_only: realOnly };
});
route('POST', '/api/par', 'po', (u, b) => { // set the target level for an item in a warehouse
  const it = one('select id from items where id=? and active=1', +b.item_id); if (!it) throw new Rej(404, 'صنف غير موجود');
  const p = num(b.par_qty, 1e7); if (p === null || p < 0) throw new Rej(400, 'الحد المطلوب غير صالح');
  const wh = whw(u, b);
  run('insert into par_levels(item_id,wh,par_qty,updated) values(?,?,?,?) on conflict(item_id,wh) do update set par_qty=excluded.par_qty,updated=excluded.updated', it.id, wh, p, now());
  audit(u.username, u.role, 'par_set', { item: it.id, wh, par: p });
  return { ok: 1, item_id: it.id, wh, par: p };
});
route('GET', '/api/settings', 'view', (u) => ({ settings: Object.fromEntries(Object.keys(SETTING_DEFS).map(k => [k, getSetting(k)])), labels: Object.fromEntries(Object.entries(SETTING_DEFS).map(([k, d]) => [k, d.label])), can_edit: UNRESTRICTED.includes(u.role) }));
route('POST', '/api/settings', 'view', (u, b) => {
  if (!UNRESTRICTED.includes(u.role)) throw new Rej(403, 'الإعدادات دي للإدارة العليا بس');
  const ch = [];
  for (const k of Object.keys(b || {})) { const d = SETTING_DEFS[k]; if (!d) throw new Rej(400, 'إعداد غير معروف'); const v = String(b[k]).trim(); if (!d.ok(v)) throw new Rej(400, 'قيمة غير صالحة: ' + d.label); ch.push([k, v]); }
  tx(() => { for (const [k, v] of ch) { const old = getSetting(k); if (old === v) continue; run('insert into wh_settings(key,value,updated_by,updated_at) values(?,?,?,?) on conflict(key) do update set value=excluded.value,updated_by=excluded.updated_by,updated_at=excluded.updated_at', k, v, u.username, now()); audit(u.username, u.role, 'setting.change', { key: k, before: old, after: v }); } });
  return { ok: 1, settings: Object.fromEntries(Object.keys(SETTING_DEFS).map(k => [k, getSetting(k)])) };
});
route('GET', '/api/alerts', 'view', (u, b, url) => { const a = alerts(rw(u, url), url.searchParams.get('real') === '1').filter(x => !(noCost(u) && x.type === 'variance')); return { count: a.length, alerts: a, real_only: url.searchParams.get('real') === '1' }; });
route('GET', '/api/branch-stock', 'view', async () => { // read-only view of branch stock, owned by the cost app
  if (!COST_URL || !process.env.COST_READ_KEY) return { live: false, note: 'رصيد الفروع بيتقرا من تطبيق التكاليف (مش متوصل)' };
  try { const r = await fetch(COST_URL.replace(/\/$/, '') + '/api/stock-by-branch', { headers: { 'x-fh-key': process.env.COST_READ_KEY }, signal: AbortSignal.timeout(4000) }); if (!r.ok) return { live: false, note: 'HTTP ' + r.status }; return { live: true, items: await r.json() }; } catch (e) { return { live: false, note: 'تطبيق التكاليف مش متاح' }; }
});
route('GET', '/api/outbox', 'outbox', () => ({ configured: !!(COST_URL && COST_KEY), pending: one("select count(*) c from outbox where status='pending'").c, rejected: one("select count(*) c from outbox where status='rejected'").c, sent: one("select count(*) c from outbox where status='sent'").c, last: q('select event_id,status,tries,last_error,ts from outbox order by id desc limit 20') }));
route('POST', '/api/outbox/retry', 'outbox', async (u) => { await flush(); audit(u.username, u.role, 'outbox_retry', ''); return { ok: 1, pending: one("select count(*) c from outbox where status!='sent'").c }; });
route('GET', '/api/audit', 'audit', () => q('select * from audit order by id desc limit 200'));
route('GET', '/api/users', 'users', () => q('select id,username,name,role,branch,must_change,active,created from users order by id'));
route('POST', '/api/users', 'users', (u, b) => {
  const un = clean(b.username, 30).toLowerCase(), nm = clean(b.name, 60); if (!/^[a-z0-9._-]{3,30}$/.test(un)) throw new Rej(400, 'اسم المستخدم 3-30 حرف إنجليزي/أرقام'); if (!nm) throw new Rej(400, 'الاسم مطلوب');
  if (!PERMS[b.role] || b.role === 'owner') throw new Rej(400, 'دور غير صالح'); const ub = UNRESTRICTED.includes(b.role) ? '' : String(b.branch || ''); if (!UNRESTRICTED.includes(b.role) && !whBySlug(ub)) throw new Rej(400, 'لازم تحدد الفرع للمستخدم ده'); const pe = pwPolicy(b.password); if (pe) throw new Rej(400, pe); if (one('select 1 x from users where username=?', un)) throw new Rej(409, 'المستخدم موجود');
  addUser(un, nm, b.role, b.password, true); run('update users set branch=? where username=?', ub, un); if (b.employee_code !== undefined) run('update users set employee_code=? where username=?', normEmp(b.employee_code) || null, un); audit(u.username, u.role, 'user_create', { username: un, role: b.role }); return { ok: 1 };
});
route('POST', '/api/users/update', 'users', (u, b) => {
  const t = one('select * from users where id=?', +b.id); if (!t) throw new Rej(404, 'مش موجود'); if (t.role === 'owner' && (b.active === false || (b.role && b.role !== 'owner'))) throw new Rej(403, 'حساب المالك لا يتعدل');
  if (b.role !== undefined) { if (!PERMS[b.role] || b.role === 'owner') throw new Rej(400, 'دور غير صالح'); if (!UNRESTRICTED.includes(b.role) && !whBySlug(b.branch !== undefined ? b.branch : t.branch)) throw new Rej(400, 'لازم تحدد الفرع للدور ده'); run('update users set role=?,branch=? where id=?', b.role, UNRESTRICTED.includes(b.role) ? '' : String(b.branch !== undefined ? b.branch : t.branch), t.id); run('delete from sessions where user_id=?', t.id); }
  else if (b.branch !== undefined) { if (!UNRESTRICTED.includes(t.role) && !whBySlug(b.branch)) throw new Rej(400, 'فرع غير موجود'); run('update users set branch=? where id=?', UNRESTRICTED.includes(t.role) ? '' : String(b.branch), t.id); run('delete from sessions where user_id=?', t.id); }
  if (b.employee_code !== undefined) { run('update users set employee_code=? where id=?', normEmp(b.employee_code) || null, t.id); }
  if (b.active !== undefined) { run('update users set active=? where id=?', b.active ? 1 : 0, t.id); if (!b.active) run('delete from sessions where user_id=?', t.id); }
  if (b.password !== undefined) { const pe = pwPolicy(b.password); if (pe) throw new Rej(400, pe); const salt = crypto.randomBytes(16).toString('hex'); run('update users set salt=?,hash=?,must_change=1,fails=0,locked_until=0 where id=?', salt, hashPw(b.password, salt), t.id); run('delete from sessions where user_id=?', t.id); }
  if (b.unlock) run('update users set fails=0,locked_until=0 where id=?', t.id);
  audit(u.username, u.role, 'user_update', { id: t.id, fields: Object.keys(b).filter(k => k !== 'id' && k !== 'password') }); return { ok: 1 };
});
route('GET', '/api/keys', 'keys', () => q('select consumer,active,last_used from api_keys'));
db.exec('CREATE TABLE IF NOT EXISTS link_requests(id TEXT PRIMARY KEY,code TEXT NOT NULL,client TEXT,client_name TEXT,ip TEXT,created INTEGER,used INTEGER DEFAULT 0)');
// v3.52: حارس مسارات الربط — الهوية من الجلسة الموحّدة أو مكالمة خدمة من تطبيق المالك، مش من جسم الطلب
const linkGuard = require('../../shared/link-guard.cjs');
const appRole = require('../../shared/role-map.cjs'); // v3.52: خريطة الأدوار الموحّدة
const linkHasKey = () => !!q('select 1 from api_keys where active=1')[0];
const linkIssue = client => { const k = crypto.randomBytes(32).toString('hex'); run('insert into api_keys(consumer,hash,active) values(?,?,1) on conflict(consumer) do update set hash=excluded.hash,active=1', client, sha(k)); return k; };
route('GET', '/api/link/pending', 'keys', () => { run('delete from link_requests where used=1 or created<?', Date.now() - 600000); return { ok: 1, pending: q('select id request_id,code,client,client_name,ip,created from link_requests where used=0 and created>? order by created desc', Date.now() - 600000), app: 'demo-warehouse', name_ar: 'المخزن' }; });
route('POST', '/api/link/cancel', 'keys', (u, b) => { const r = one('select client_name,ip from link_requests where id=?', String(b.request_id || '')); if (!r) throw new Rej(404, 'مش موجود'); run('delete from link_requests where id=?', String(b.request_id)); audit(u.username, u.role, 'link_cancel', (r.client_name || 'طلب') + ' من ' + r.ip + ' — اتلغى'); return { ok: 1 }; });


// ---------- assistant (free: keyword matching on live data, server-side, role-aware) ----------
const AR = t => String(t).toLowerCase().replace(/[\u064b-\u0652\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[؟?!.,،]/g, ' ');
const has = (t, ...w) => w.some(x => t.includes(AR(x)));
const reply0 = (text, rows) => ({ ok: 1, answer: text, source: 'live', demo: true, rows: rows || undefined });
function workerAssistant(u, t, st, reply) { // worker scope: quantities, shortages, expiry, own activity. No money, no waste/count/audit data, no other users.
  const item = st.slice().sort((a, b) => b.name.length - a.name.length).find(i => t.includes(AR(i.name)));
  const OUT = 'ده خارج نطاق دورك (موظف مخزن). أقدر أساعدك في: النواقص، رصيد صنف، الصلاحيات، حرارة السمك، وحركاتك إنت النهارده.';
  if (has(t, 'قيمه', 'value', 'تكلفه', 'cost', 'سعر', 'price', 'فلوس', 'جنيه', 'هالك', 'waste', 'جرد', 'count', 'فرق', 'مورد', 'supplier', 'who', 'مين', 'سجل', 'audit', 'مرتب', 'كلمه سر', 'كلمات', 'السر', 'password', 'مستخدم', 'مفتاح', 'key')) return reply(OUT);
  if (has(t, 'حركاتي', 'عملت', 'انا', 'my ', 'i did')) { const r = q('select kind,count(*) c from moves where user=? and ts>=? group by kind', u.username, dayStartUTC(today())); const g = k => (r.find(x => x.kind === k) || {}).c || 0; return reply(`حركاتك النهارده: ${g('in')} استلام و ${g('out')} صرف.`); }
  if (item) return reply(`${item.name}: الرصيد ${item.qty} ${item.unit} (الحد الأدنى ${item.min_qty})${item.low ? ' - ناقص' : ''}${item.nearest_expiry ? '، أقرب صلاحية ' + item.nearest_expiry : ''}${item.expired_qty ? '، منتهي ' + item.expired_qty : ''}.`);
  if (has(t, 'ناقص', 'نواقص', 'low', 'تحت الحد')) { const l = st.filter(i => i.low); return reply(l.length ? 'أصناف تحت الحد: ' + l.map(i => `${i.name} (${i.qty}/${i.min_qty} ${i.unit})`).join('، ') : 'مفيش أصناف تحت الحد.'); }
  if (has(t, 'صلاحيه', 'expir', 'منتهي', 'هتخلص', 'تنتهي')) { const a = alerts(scopeW(u)).filter(x => x.type === 'expired' || x.type === 'expiring'); return reply(a.length ? a.map(x => x.text).join(' | ') : 'مفيش دفعات منتهية أو قربت تنتهي.'); }
  if (has(t, 'حرار', 'temp', 'cold')) { const a = alerts(scopeW(u)).filter(x => x.type === 'cold'); return reply(a.length ? a.map(x => x.text).join(' | ') : 'كل دفعات السمك اتسلمت في الحرارة المسموحة.'); }
  if (has(t, 'امر شراء', 'اوامر', 'po')) { const n = one("select count(*) c from po where status in ('open','partial')").c; return reply(n ? `${n} أمر شراء مفتوح (شوف تبويب الأوامر).` : 'مفيش أوامر شراء مفتوحة.'); }
  if (has(t, 'تنبيه', 'alert')) { const a = alerts(scopeW(u)).filter(x => x.type !== 'variance' && x.type !== 'sync'); return reply(a.length ? `${a.length} تنبيه: ` + a.slice(0, 5).map(x => x.text).join(' | ') : 'مفيش تنبيهات.'); }
  return reply('ما فهمتش. جرّب: "إيه النواقص؟"، "رصيد أرز"، "إيه اللي هيخلص صلاحيته؟"، "حركاتي النهارده".');
}
function assistant(u, question) {
  const t = AR(question).slice(0, 300), money = n => Number(n).toLocaleString('en', { maximumFractionDigits: 2 }) + ' ج';
  const st = stockRows(scopeW(u)), d0 = dayStartUTC(today()), mo = today().slice(0, 7) + '%';
  if (noCost(u)) return workerAssistant(u, t, st, reply0);
  const item = st.slice().sort((a, b) => b.name.length - a.name.length).find(i => t.includes(AR(i.name)));
  const reply = (text, rows) => reply0(text, rows);
  if (!t.trim()) return reply('اسألني عن المخزون، النواقص، الصلاحيات، الهالك، الجرد، الموردين أو أوامر الشراء.');
  if (has(t, 'who', 'مين عمل', 'مين سجل', 'اخر عمليه', 'audit', 'سجل العمليات')) { if (!can(u, 'audit')) return reply('السجل متاح لأمين المخزن والمالك والمراجع بس.'); const a = q('select ts,user,action from audit where action not in (\'login\',\'login_fail\') order by id desc limit 5'); return reply('آخر العمليات: ' + a.map(x => `${x.user} (${x.action})`).join('، '), a); }
  if (item && !has(t, 'هالك', 'waste', 'جرد', 'count')) { const l = q('select id,qty,expires_at from lots where item_id=? and qty>0 order by coalesce(expires_at,\'9999-12-31\')', item.id); return reply(`${item.name}: الرصيد ${item.qty} ${item.unit} (الحد الأدنى ${item.min_qty})${item.low ? ' - ناقص' : ''}${item.nearest_expiry ? '، أقرب صلاحية ' + item.nearest_expiry : ''}${item.expired_qty ? '، منتهي ' + item.expired_qty : ''}.`, l); }
  if (has(t, 'ناقص', 'نواقص', 'low', 'تحت الحد', 'محتاج طلب', 'اطلب')) { const l = st.filter(i => i.low); return reply(l.length ? 'أصناف تحت الحد: ' + l.map(i => `${i.name} (${i.qty}/${i.min_qty} ${i.unit})`).join('، ') : 'مفيش أصناف تحت الحد.', l.map(i => ({ item: i.name, qty: i.qty, min: i.min_qty }))); }
  if (has(t, 'صلاحيه', 'expir', 'منتهي', 'هتخلص', 'تنتهي')) { const a = alerts(scopeW(u)).filter(x => x.type === 'expired' || x.type === 'expiring'); return reply(a.length ? a.map(x => x.text).join(' | ') : 'مفيش دفعات منتهية أو قربت تنتهي.'); }
  if (has(t, 'حرار', 'temp', 'cold', 'تبريد')) { const a = alerts(scopeW(u)).filter(x => x.type === 'cold'); return reply(a.length ? a.map(x => x.text).join(' | ') : 'كل دفعات السمك اتسلمت في الحرارة المسموحة.'); }
  if (has(t, 'قيمه', 'value', 'كام المخزن', 'اجمالي المخزن', 'worth')) { const v = st.reduce((a, x) => a + x.value, 0); return reply('قيمة المخزن المركزي بالتكلفة: ' + money(v)); }
  if (has(t, 'هالك', 'waste')) { const d = one('select coalesce(sum(qty*unit_cost),0) v from moves where kind=\'waste\' and ts like ?', mo).v, r = q('select reason,round(sum(qty*unit_cost),2) v from moves where kind=\'waste\' and ts like ? group by reason order by v desc limit 3', mo); return reply(`هالك الشهر: ${money(d)}${r.length ? '، أكبر سبب: ' + r[0].reason : ''}.`, r); }
  if (has(t, 'جرد', 'فرق', 'count', 'variance')) { const c = q('select i.name,c.diff,c.diff_cost from counts c join items i on i.id=c.item_id order by c.id desc limit 5'); return reply(c.length ? 'آخر فروق الجرد: ' + c.map(x => `${x.name} ${x.diff} (${money(x.diff_cost)})`).join('، ') : 'لسه ما اتسجلش جرد.', c); }
  if (has(t, 'امر شراء', 'اوامر', 'po', 'purchase order')) { const o = q('select p.id,s.name supplier,p.status from po p left join suppliers s on s.id=p.supplier_id where p.status in (\'open\',\'partial\')'); return reply(o.length ? `${o.length} أمر شراء مفتوح: ` + o.map(x => `#${x.id} ${x.supplier}`).join('، ') : 'مفيش أوامر شراء مفتوحة.', o); }
  if (has(t, 'مورد', 'supplier')) { const r = q('select s.name,round(sum(m.qty*m.unit_cost),2) v from moves m join suppliers s on s.id=m.supplier_id where m.kind=\'in\' and m.ts like ? group by s.name order by v desc', mo); return reply(r.length ? 'مشتريات الشهر حسب المورد: ' + r.map(x => `${x.name} ${money(x.v)}`).join('، ') : 'مفيش استلام من موردين الشهر ده.', r); }
  if (has(t, 'فرع', 'branch', 'صرف', 'issue')) { const r = q('select b.name,round(sum(m.qty*m.unit_cost),2) v from moves m join branches b on b.id=m.branch_id where m.kind=\'out\' and m.ts like ? group by b.name order by v desc', mo); return reply(r.length ? 'الصرف للفروع هذا الشهر: ' + r.map(x => `${x.name} ${money(x.v)}`).join('، ') : 'لسه ما اتصرفش حاجة للفروع الشهر ده.', r); }
  if (has(t, 'النهارده', 'اليوم', 'today', 'استلام', 'receiv')) { const g = k => one('select coalesce(sum(qty*unit_cost),0) v from moves where kind=? and ts>=?', k, d0).v; return reply(`النهارده: استلام ${money(g('in'))}، صرف ${money(g('out'))}، هالك ${money(g('waste'))}.`); }
  if (has(t, 'تنبيه', 'alert', 'مشاكل', 'problem')) { const a = alerts(scopeW(u)); return reply(a.length ? `${a.length} تنبيه: ` + a.slice(0, 5).map(x => x.text).join(' | ') : 'مفيش تنبيهات.'); }
  return reply('ما فهمتش السؤال. جرّب: "إيه النواقص؟"، "رصيد أرز"، "إيه اللي هيخلص صلاحيته؟"، "هالك الشهر"، "الصرف للفروع"، "أوامر الشراء المفتوحة".');
}
route('POST', '/api/assistant', 'view', (u, b) => { if (typeof b.q !== 'string') throw new Rej(400, 'اكتب سؤالك'); return assistant(u, b.q); });

// feed for the other Nour El Bahr apps (read-only, key per consumer)
function feed() {
  const st = stockRows(); const d0 = dayStartUTC(today()), mo = today().slice(0, 7);
  return { source: 'warehouse', version: VERSION, demo: true, generated: now(), central: { items: st, total_value: r2(st.reduce((a, x) => a + x.value, 0)) }, alerts: alerts(),
    today: { receipts_value: r2(one("select coalesce(sum(qty*unit_cost),0) s from moves where kind='in' and ts>=?", d0).s), issues_value: r2(one("select coalesce(sum(qty*unit_cost),0) s from moves where kind='out' and ts>=?", d0).s), waste_value: r2(one("select coalesce(sum(qty*unit_cost),0) s from moves where kind='waste' and ts>=?", d0).s) },
    month: { purchases_by_supplier: q("select s.name supplier,round(sum(m.qty*m.unit_cost),2) value from moves m left join suppliers s on s.id=m.supplier_id where m.kind='in' and m.ts like ? group by s.name", mo + '%'), issues_by_branch: q("select b.name branch,round(sum(m.qty*m.unit_cost),2) value from moves m join branches b on b.id=m.branch_id where m.kind='out' and m.ts like ? group by b.name", mo + '%'), waste_by_reason: q("select reason,round(sum(qty*unit_cost),2) value from moves where kind='waste' and ts like ? group by reason", mo + '%'), count_variance_cost: r2(one('select coalesce(sum(diff_cost),0) s from counts where ts like ?', mo + '%').s) },
    open_po: q("select p.id,s.name supplier,p.status from po p left join suppliers s on s.id=p.supplier_id where p.status in ('open','partial')") };
}

const SERVER = http.createServer(async (req, res) => {
  if (require('../../shared/csrf-guard.cjs').checkWrite(req, res)) return; // v2.72: CSRF
  // v2.51: بوابة الجلسة الموحّدة
  if (!require('../../shared/sso-app.cjs').gate(req, res, 'warehouse')) return;
  const ip = req.socket.remoteAddress || ''; let url;
  try { url = new URL(req.url, 'http://x'); } catch { return J(res, { error: 'bad url' }, 400); }
  const p = url.pathname;
  try {
    // v3.91: الخروج بيتنفذ قبل أي فحص جلسة داخلية — الجلسة الموحّدة هي اللي بتتكسر،
    // وكان /api/logout بيرجع 401 لما الدخول جاي من الهب (مفيش جلسة مخزن داخلية).
    if (p === '/api/logout') { let _ck = [`${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`]; try { _ck = (await require('../../shared/logout.cjs').revoke(req)).cookies; } catch (e) {} return J(res, { ok: 1 }, 200, { 'set-cookie': _ck }); }
    if (!p.startsWith('/api/')) { if (req.method !== 'GET' && req.method !== 'HEAD') return J(res, { error: 'method not allowed' }, 405); return serveStatic(req, res, p); }
    if (p === '/api/version') return J(res, { app: 'warehouse', version: VERSION, demo: true, port: PORT });
    // v3.68: عقد خدمة — عدّاد الفشل (الهب بيسأل بمفتاح الخدمة)
    if (p === '/api/failures') {
      const _svcOk = (() => { const s = String(req.headers['x-fh-service'] || ''); const k = String(process.env.FH_SESSION_KEY || ''); try { return !!s && k.length > 0 && s.length === k.length && require('crypto').timingSafeEqual(Buffer.from(s), Buffer.from(k)); } catch (e) { return false; } })();
      res.writeHead(_svcOk ? 200 : 401, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(JSON.stringify(_svcOk ? require('../../shared/failures.cjs').health(60) : { error: 'login required' }));
    }
    if (p === '/api/health') return J(res, Object.assign({ ok: 1 }, BUILD_ID_JSON));
    // v3.81: جاهزية بتفصيل
    if (p === '/api/ready') {
      const checks = [];
      try { const r = db.prepare('SELECT 1 AS x').get(); checks.push({ name: 'db_read', ok: !!r && r.x === 1, detail: 'select 1' }); }
      catch (e) { checks.push({ name: 'db_read', ok: false, detail: String(e && e.message || e).slice(0, 90) }); }
      try { const c = db.prepare("SELECT COUNT(*) c FROM sqlite_master WHERE type='table' AND name='schema_migrations'").get(); checks.push({ name: 'migrations', ok: true, critical: false, detail: c && c.c ? 'schema_migrations موجود' : 'مفيش ترحيلات مرقّمة بعد' }); }
      catch (e) { checks.push({ name: 'migrations', ok: null, critical: false, detail: 'تعذّر الفحص' }); }
      const body = hr.ready('warehouse', checks);
      return J(res, body, body.ok ? 200 : 503);
    }
    if (p === '/api/events/branch') { // branch master (cashier) -> signed event: add / close / reopen. HMAC with BRANCH_SYNC_SECRET, no session.
      if (req.method !== 'POST') return J(res, { error: 'method not allowed' }, 405);
      const b = (await body(req)) || {}, secret = process.env.BRANCH_SYNC_SECRET || '', ts = Number(req.headers['x-fh-ts']), slug = String(b.slug || ''), action = String(b.action || '');
      const want = secret.length >= 16 ? crypto.createHmac('sha256', secret).update(`${ts}.${action}.${slug}.${b.name_ar || ''}`).digest('hex') : '', got = String(req.headers['x-fh-sig'] || '');
      if (!want || got.length !== want.length || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want)) || Math.abs(Date.now() - ts) > 300000 || Number(b.ts) !== ts) return J(res, { error: 'unauthorized' }, 401);
      if (!/^[a-z][a-z0-9-]{1,29}$/.test(slug) || !['create', 'close', 'reopen'].includes(action)) return J(res, { error: 'bad branch event' }, 400);
      if (!one('select 1 x from branches where slug=?', slug)) run('insert into branches(name,slug,active) values(?,?,1)', String(b.name_ar || slug).slice(0, 60), slug);
      if (action !== 'create') run('update branches set active=? where slug=?', action === 'reopen' ? 1 : 0, slug);
      audit('branch-master', 'system', 'branch_' + action, { slug }); return J(res, { ok: 1 });
    }
    if (p === '/api/events/temp-access') { // HR (taqum) -> temporary access grant / cancel. Key-authenticated, no session.
      if (req.method !== 'POST') return J(res, { error: 'method not allowed' }, 405);
      if (!tempKeyOk()) return J(res, { error: 'temp access key not set' }, 503);
      if (ipBlocked(ip)) return J(res, { error: 'too many attempts' }, 429);
      const got = String(req.headers['x-fh-key'] || '');
      if (!got || !eqs(got, process.env.TEMP_ACCESS_KEY || '')) { ipFail(ip); return J(res, { error: 'unauthorized' }, 401); }
      const b = (await body(req)) || {}, ev = String(b.event_id || '').slice(0, 80), code = normEmp(b.employee_code), action = String(b.action || 'grant');
      if (!ev || !code) return J(res, { error: 'event_id و employee_code مطلوبين' }, 400);
      if (!['grant', 'cancel'].includes(action)) return J(res, { error: 'action لازم يكون grant أو cancel' }, 400);
      if (one('select 1 x from temp_grants where event_id=?', ev)) return J(res, { ok: 1, duplicate: 1, event_id: ev });
      if (action === 'cancel') {
        const loan = String(b.loan_id || '').slice(0, 80), wh = whAnyId(b.wh);
        const rows = q("select * from temp_grants where employee_code=? and status='active'" + (loan ? ' and loan_id=?' : '') + (wh ? ' and wh=?' : ''), ...[code, ...(loan ? [loan] : []), ...(wh ? [wh] : [])]);
        for (const r of rows) run("update temp_grants set status='canceled', cancel_event_id=? where event_id=?", ev, r.event_id);
        run('insert into temp_grants(event_id,employee_code,wh,starts_at,ends_at,status,loan_id,cancel_event_id,source,created_at) values(?,?,?,?,?,?,?,?,?,?)', ev, code, wh || null, nowLocal(), nowLocal(), 'canceled', loan || null, ev, String(b.source || 'taqum').slice(0, 40), now());
        audit('temp-access', 'system', 'temp_access_cancel', { employee_code: code, wh, loan_id: loan, canceled: rows.length });
        return J(res, { ok: 1, canceled: rows.length });
      }
      const wh = whAnyId(b.wh), st = String(b.starts_at || nowLocal()).slice(0, 19), en = String(b.ends_at || '').slice(0, 19), iso = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/;
      if (!wh) return J(res, { error: 'المخزن المستضيف غير موجود' }, 400);
      if (!iso.test(st) || !iso.test(en) || en <= st) return J(res, { error: 'تواريخ الإعارة غير صالحة' }, 400);
      if ((Date.parse(en + 'Z') - Date.parse(st + 'Z')) / 86400e3 > TEMP_CAP_DAYS && TEMP_CAP_DAYS) return J(res, { error: 'مدة الإعارة أطول من ' + TEMP_CAP_DAYS + ' يوم', code: 'temp_too_long', max_days: TEMP_CAP_DAYS }, 422);
      run('insert into temp_grants(event_id,employee_code,wh,starts_at,ends_at,status,loan_id,source,created_at) values(?,?,?,?,?,?,?,?,?)', ev, code, wh, st, en, 'active', String(b.loan_id || '').slice(0, 80) || null, String(b.source || 'taqum').slice(0, 40), now());
      audit('temp-access', 'system', 'temp_access_grant', { employee_code: code, wh, starts_at: st, ends_at: en });
      return J(res, { ok: 1, wh, employee_code: code, starts_at: st, ends_at: en });
    }
    // ---- ربط التطبيقات (demo-link-v1): التطبيق بيولّد المفتاح ويرجّعه مرة واحدة؛ من نفس الجهاز مباشر، ومن غيره بكود 6 أرقام ----
    if (p === '/api/link/identity' && req.method === 'GET') return J(res, { app: 'demo-warehouse', name_ar: 'المخزن', version: VERSION, port: PORT, contract: 'demo-link-v1' });
    if (p === '/api/link/request' && req.method === 'POST') {
      if (ipBlocked(ip)) return J(res, { error: 'too many attempts' }, 429);
      const g = linkGuard.check(req, { hasActiveKey: linkHasKey() });
      if (!g.ok) return J(res, { error: g.why }, g.code);
      const b = (await body(req)) || {}, client = g.consumer;
      if (['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(ip)) { const key = linkIssue(client); audit('link', 'system', 'link_pair', String(b.client_name || client).slice(0, 60) + ' — ربط مباشر من نفس الجهاز', ip); return J(res, { ok: 1, key, app: 'demo-warehouse', name_ar: 'المخزن' }); }
      const id = crypto.randomBytes(8).toString('hex'), code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
      run('delete from link_requests where used=1 or created<?', Date.now() - 600000); run('delete from link_requests where client=? and ip=?', client, ip);
      run('insert into link_requests(id,code,client,client_name,ip,created,used) values(?,?,?,?,?,?,0)', id, code, client, String(b.client_name || '').slice(0, 60), ip, Date.now());
      audit('link', 'system', 'link_request', String(b.client_name || client).slice(0, 60) + ' من ' + ip + ' — كود اتعرض في التطبيق', ip);
      return J(res, { ok: 1, pending: 1, request_id: id, app: 'demo-warehouse', name_ar: 'المخزن' });
    }
    if (p === '/api/link/confirm' && req.method === 'POST') {
      if (ipBlocked(ip)) return J(res, { error: 'too many attempts' }, 429);
      const g = linkGuard.check(req, { hasActiveKey: linkHasKey() });
      if (!g.ok) return J(res, { error: g.why }, g.code);
      const b = (await body(req)) || {}, id = String(b.request_id || ''), code = String(b.code || '').replace(/[^0-9]/g, '');
      const r = one('select * from link_requests where id=?', id);
      if (!r) { ipFail(ip); return J(res, { error: 'not found', code: 'bad_code' }, 400); }
      if (r.used) return J(res, { error: 'already used', code: 'used' }, 410);
      if (Date.now() - Number(r.created) > 600000) { run('delete from link_requests where id=?', id); return J(res, { error: 'expired', code: 'expired' }, 410); }
      if (!code || !eqs(code, String(r.code))) { ipFail(ip); return J(res, { error: 'wrong code', code: 'bad_code' }, 400); }
      run('update link_requests set used=1 where id=?', id); const key = linkIssue(r.client);
      audit('link', 'system', 'link_pair', String(r.client_name || r.client) + ' — ربط بكود', ip); return J(res, { ok: 1, key, app: 'demo-warehouse', name_ar: 'المخزن' });
    }
    if (p === '/api/link/revoke' && req.method === 'POST') {
      const c = keyConsumer(req); if (!c) return J(res, { error: 'unauthorized' }, 401);
      run('update api_keys set active=0 where consumer=?', c); audit('link', 'system', 'link_disconnect', c + ' — المفتاح اتلغى من التطبيق', ip); return J(res, { ok: 1, revoked: c });
    }
    // key-authenticated read-only feeds
    if (req.headers['x-fh-key']) {
      if (ipBlocked(ip)) return J(res, { error: 'too many attempts' }, 429);
      const c = keyConsumer(req); if (!c) { ipFail(ip); return J(res, { error: 'unauthorized' }, 401); }
      const CASH = c === 'cashier'; // cashier gets quantities only, never cost or value
      if (req.method === 'GET' && p === '/api/feed') { const f = feed(); if (CASH) return J(res, { source: 'warehouse', demo: true, generated: f.generated, central: { items: f.central.items.map(({ avg_cost, value, ...r }) => r) } }); return J(res, f); }
      if (req.method === 'GET' && p === '/api/feed/trace') { if (CASH) return J(res, { error: 'not for this key' }, 403); try { return J(res, traceMove(+url.searchParams.get('move') || 0, false)); } catch (e) { if (e instanceof Rej) return J(res, { error: e.message }, e.code || 404); throw e; } }
      if (req.method === 'GET' && p === '/api/feed/moves') { // the source records behind any figure in the feed
        if (CASH) return J(res, { error: 'not for this key' }, 403);
        const k = url.searchParams.get('kind'), since = url.searchParams.get('since') || '', br = url.searchParams.get('branch') || '', lim = Math.min(+url.searchParams.get('limit') || 200, 1000);
        const rows = q('select m.id,m.ts,m.kind,i.name item,i.unit,m.qty,m.unit_cost,round(m.qty*m.unit_cost,2) value,b.slug branch,s.name supplier,m.po_id,m.lot_id,m.reason,m.user from moves m join items i on i.id=m.item_id left join branches b on b.id=m.branch_id left join suppliers s on s.id=m.supplier_id where (?1=\'\' or m.kind=?1) and m.ts>=?2 and (?3=\'\' or b.slug=?3) order by m.id desc limit ' + lim, /^[a-z_]+$/.test(k || '') ? k : '', since.slice(0, 30), br.slice(0, 40));
        return J(res, { source: 'warehouse', demo: true, count: rows.length, moves: rows.map(m => ({ ...m, source_ref: 'warehouse:move:' + m.id })) });
      }
      if (req.method === 'GET' && p === '/api/stock') { const s = stockRows(); if (CASH) return J(res, { items: s.map(({ avg_cost, value, ...r }) => r) }); return J(res, { items: s, total_value: r2(s.reduce((a, x) => a + x.value, 0)) }); }
      return J(res, { error: 'this key is read-only: /api/feed, /api/feed/moves and /api/stock only' }, 403);
    }
    // ---------- first run (v2.32): المالك يعمل حسابه من الشاشة؛ مفيش أي بيانات دخول مطبوعة ----------
    if (p === '/api/setup/status') {
      // v2.35: الداخل من الهب بهويته الموحّدة مفيش داعي يعمل «أول تشغيل» ويكتب يوزر وباسورد تاني: الهب هو اللي بيعرّف المالك
      if (!setupDone() && require('../../shared/sso-app.cjs').authorize(req, 'warehouse').session) tx(() => { run("update users set active=0 where username in ('amin','worker1','auditor')"); run("update users set active=1 where username='owner'"); run("insert into wh_settings(key,value,updated_by,updated_at) values('setup_done','1','sso',?) on conflict(key) do update set value='1',updated_by='sso',updated_at=excluded.updated_at", now()); });
      return J(res, { needs_setup: !setupDone(), store_name: isLoopback(req) ? storeName() : undefined });
    }
    if (p === '/api/setup') {
      if (req.method !== 'POST') return J(res, { error: 'method not allowed' }, 405);
      // v3.87 (أمان): الإعداد الأول من نفس الجهاز بس — زي الحسابات والمالك والكاشير.
      // قبل كده هيدر x-requested-with لوحده (أي حد يبعته) كان كفاية، فأي جهاز على الشبكة
      // كان يقدر يعمل حساب مالك جديد على تثبيت لسه ما اتهيّأش.
      if (!isLoopback(req)) return J(res, { error: 'setup_local_only' }, 403);
      if (req.headers['x-requested-with'] !== 'warehouse-app') return J(res, { error: 'forbidden' }, 403);
      if (setupDone()) return J(res, { error: 'الإعداد الأول تم قبل كده — سجّل دخول عادي', code: 'already_done' }, 409);
      if (ipBlocked(ip)) return J(res, { error: 'محاولات كتير. استنى 15 دقيقة' }, 429);
      const b = await body(req);
      const store = clean(b.store_name, 60).trim();
      const un = clean(b.username, 30).trim().toLowerCase();
      const pw = typeof b.password === 'string' ? b.password : '';
      if (store.length < 2) return J(res, { error: 'اكتب اسم المحل (حرفين على الأقل)' }, 400);
      if (!/^[a-z0-9._-]{3,30}$/.test(un)) return J(res, { error: 'اسم المستخدم ٣ حروف على الأقل، حروف إنجليزي وأرقام ونقطة أو شرطة بس' }, 400);
      const pe = pwPolicy(pw); if (pe) return J(res, { error: pe }, 400);
      tx(() => {
        run("update users set active=0 where role='owner' or username in ('owner','amin','worker1','auditor')");
        const ex = one('select id from users where username=?', un);
        if (ex) { const salt = crypto.randomBytes(16).toString('hex'); run("update users set role='owner',name=?,salt=?,hash=?,must_change=0,active=1,branch='' where id=?", 'المالك', salt, hashPw(pw, salt), ex.id); }
        else addUser(un, 'المالك', 'owner', pw, false);
        run("insert into wh_settings(key,value,updated_by,updated_at) values('store_name',?,'setup',?) on conflict(key) do update set value=excluded.value,updated_by=excluded.updated_by,updated_at=excluded.updated_at", store, now());
        run("insert into wh_settings(key,value,updated_by,updated_at) values('setup_done','1','setup',?) on conflict(key) do update set value='1',updated_by='setup',updated_at=excluded.updated_at", now());
      });
      audit(un, 'owner', 'setup_first_run', { store }, ip);
      return J(res, { ok: 1, username: un, store_name: store });
    }
    // v2.51: دخول موحّد من الهب — جلسة داخلية بدون كلمة سر
    if (p === '/api/sso' && req.method === 'POST') {
      const ss = req.sso;
      if (!ss) return J(res, { error: 'login_required' }, 401);
      const uname = String(ss.u || '').toLowerCase();
      const wantRole = appRole('warehouse', ss.r); // v3.52: خريطة واحدة — admin مبقاش owner
      let u = db.prepare('SELECT * FROM users WHERE username=?').get(uname);
      if (!u) {
        const role = wantRole;
        const salt = crypto.randomBytes(8).toString('hex');
        db.prepare('INSERT INTO users(username,name,role,salt,hash,must_change,active) VALUES(?,?,?,?,?,0,1)')
          .run(uname, String(ss.n || uname), role, salt, 'sso' + crypto.randomBytes(20).toString('hex'));
        u = db.prepare('SELECT * FROM users WHERE username=?').get(uname);
        db.prepare('INSERT INTO audit(ts,user,role,action,detail) VALUES(datetime(\'now\',\'localtime\'),?,?,?,?)').run(uname, role, 'sso_provision', 'من الهوية الموحّدة');
      } else {
        if (!u.active) return J(res, { error: 'الحساب موقوف في المخزن — الإدارة هي اللي ترجّعه' }, 403);
        // v3.46: الدور والفرع من الهوية الموحّدة — قبل كده أي يوزر جديد كان بيتسجل worker من غير فرع
        const wantRole2 = appRole('warehouse', ss.r);
        if (wantRole2 !== u.role && PERMS[wantRole2]) db.prepare('UPDATE users SET role=? WHERE id=?').run(wantRole2, u.id);
      }
      { const brSlug = (Array.isArray(ss.br) && ss.br.length === 1) ? ss.br[0] : (ss.b || ss.branch || null); const cur = db.prepare('SELECT role,branch FROM users WHERE username=?').get(uname);
        if (brSlug && cur && !UNRESTRICTED.includes(cur.role) && cur.branch !== String(brSlug)) db.prepare('UPDATE users SET branch=? WHERE username=?').run(String(brSlug), uname); }
      const tok = crypto.randomBytes(24).toString('hex');
      const now = Date.now(); // v2.59: كانت بالثواني والجلسة بتتفحص بالملي ثانية فكانت بتنتهي فورًا
      run('insert into sessions(h,user_id,created,last) values(?,?,?,?)', sha(tok), u.id, now, now);
      return J(res, { ok: 1, must_change: false }, 200, { 'set-cookie': `${COOKIE}=${tok}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${ABS_FN() / 1000}${HTTPS ? '; Secure' : ''}` });
    }
    if (p === '/api/login') {
      if (req.method !== 'POST') return J(res, { error: 'method not allowed' }, 405);
      if (req.headers['x-requested-with'] !== 'warehouse-app') return J(res, { error: 'forbidden' }, 403);
      if (ipBlocked(ip)) return J(res, { error: 'محاولات كتير. استنى 15 دقيقة' }, 429);
      const b = await body(req); const u = one('select * from users where username=?', clean(b.username, 30).toLowerCase());
      if (u && u.locked_until > Date.now()) { audit(u.username, u.role, 'login_locked', '', ip); return J(res, { error: 'الحساب مقفول مؤقتاً. حاول بعد شوية' }, 423); }
      const good = u && u.active && typeof b.password === 'string' && eqs(hashPw(b.password, u.salt), u.hash);
      if (!good) { ipFail(ip); if (u) { const f = u.fails + 1; run('update users set fails=?,locked_until=? where id=?', f >= maxFails() ? 0 : f, f >= maxFails() && u.role !== 'owner' ? Date.now() + lockMin() * 60000 : 0, u.id); if (f >= maxFails()) run('update users set fails=0 where id=?', u.id); } audit(u ? u.username : clean(b.username, 30), u ? u.role : '-', 'login_fail', '', ip); return J(res, { error: 'بيانات الدخول غلط' }, 401); }
      run('update users set fails=0,locked_until=0 where id=?', u.id); const tok = crypto.randomBytes(32).toString('base64url'); run('insert into sessions(h,user_id,created,last) values(?,?,?,?)', sha(tok), u.id, Date.now(), Date.now());
      run('delete from sessions where created<?', Date.now() - ABS_FN()); audit(u.username, u.role, 'login', '', ip);
      return J(res, { ok: 1, must_change: !!u.must_change }, 200, { 'set-cookie': `${COOKIE}=${tok}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${ABS_FN() / 1000}${HTTPS ? '; Secure' : ''}` });
    }
    const u = sessionUser(req); if (!u) return J(res, { error: 'unauthorized' }, 401);
    if (req.method !== 'GET' && req.headers['x-requested-with'] !== 'warehouse-app') { audit(u.username, u.role, 'csrf_block', p, ip); return J(res, { error: 'forbidden' }, 403); }
    { // v2.24: ميزة مقفولة = 403 قبل أي صلاحية أو كتابة، وقبل المسارات المكتوبة جوه الـdispatcher
      const fk = featureOfPath(p);
      if (fk && !featureOn(fk)) { audit(u.username, u.role, 'feature_blocked', fk + ': ' + req.method + ' ' + p, ip); return J(res, { error: 'الميزة دي مقفولة من الإدارة العليا', code: 'feature_disabled', feature: fk }, 403); }
    }
    if (p === '/api/item-img' && req.method === 'GET') { const r = one('select img from items where id=?', +url.searchParams.get('id')); if (!r || !r.img) return J(res, { error: 'no image' }, 404); const im = Buffer.from(r.img); const t = im[0] === 0x89 ? 'image/png' : im[0] === 0xff ? 'image/jpeg' : 'image/webp'; res.writeHead(200, { 'content-type': t, ...SEC, 'cache-control': 'private, max-age=300' }); return res.end(im); }
    if (p === '/api/logout') { const t = cookieOf(req); if (t) run('delete from sessions where h=?', sha(t)); let _ck = [`${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`]; try { _ck = (await require('../../shared/logout.cjs').revoke(req)).cookies; } catch (e) {} return J(res, { ok: 1 }, 200, { 'set-cookie': _ck }); }
    if (p === '/api/password') {
      if (req.method !== 'POST') return J(res, { error: 'method not allowed' }, 405); const b = await body(req);
      if (typeof b.old !== 'string' || !eqs(hashPw(b.old, u.salt), u.hash)) return J(res, { error: 'كلمة السر الحالية غلط' }, 403);
      const pe = pwPolicy(b.new); if (pe) return J(res, { error: pe }, 400); if (b.new === b.old) return J(res, { error: 'اختار كلمة سر جديدة مختلفة' }, 400);
      const salt = crypto.randomBytes(16).toString('hex'); run('update users set salt=?,hash=?,must_change=0 where id=?', salt, hashPw(b.new, salt), u.id); run('delete from sessions where user_id=? and h!=?', u.id, sha(cookieOf(req))); audit(u.username, u.role, 'password_change', '', ip); return J(res, { ok: 1 });
    }
    if (u.must_change && p !== '/api/me') return J(res, { error: 'لازم تغيّر كلمة السر الأول', code: 'must_change_password' }, 403);
    if (p === '/api/backup' && req.method === 'GET') { // owner: consistent copy of the database
      if (!can(u, 'users')) { audit(u.username, u.role, 'denied', 'GET ' + p, ip); return J(res, { error: 'مفيش صلاحية لده', code: 'forbidden' }, 403); }
      const tmp = path.join(os.tmpdir(), 'wh-dl-' + Date.now() + '.db'); try { db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`); const buf = fs.readFileSync(tmp); audit(u.username, u.role, 'backup_download', { bytes: buf.length }); res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="warehouse-backup-' + today() + '.db"', 'content-length': buf.length, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); return res.end(buf); } finally { try { fs.unlinkSync(tmp); } catch {} }
    }
    if (p === '/api/backup/restore' && req.method === 'POST') { // owner: validate, safety copy, stage; applied at the next start
      if (!can(u, 'users')) { audit(u.username, u.role, 'denied', 'POST ' + p, ip); return J(res, { error: 'مفيش صلاحية لده', code: 'forbidden' }, 403); }
      if (req.headers['x-confirm-restore'] !== 'RESTORE') return J(res, { error: 'لازم تأكيد الاسترجاع' }, 400);
      const buf = await new Promise((ok, no) => { let n = 0; const c = []; req.on('data', d => { n += d.length; if (n > 200 * 1024 * 1024) { no(new Rej(413, 'الملف كبير')); try { req.pause(); } catch (e) { req.destroy(); } } else c.push(d); }); req.on('end', () => ok(Buffer.concat(c))); req.on('error', no); });
      if (buf.length < 100 || buf.subarray(0, 15).toString('latin1') !== 'SQLite format 3') throw new Rej(400, 'الملف مش نسخة احتياطية صالحة');
      const up = DB_PATH + '.upload-' + Date.now(); fs.writeFileSync(up, buf); let probe; let bakF = null;
      try { probe = new DatabaseSync(up, { readOnly: true }); const ic = probe.prepare('PRAGMA integrity_check').get(); if (!ic || Object.values(ic)[0] !== 'ok') throw new Rej(400, 'النسخة تالفة (فشل فحص السلامة)'); for (const t of ['items', 'moves', 'lots']) if (!probe.prepare("select 1 x from sqlite_master where type='table' and name=?").get(t)) throw new Rej(400, 'النسخة دي مش بتاعة المخزن'); bakF = whFacts(probe); probe.close(); }
      catch (e) { try { probe && probe.close(); } catch {} try { fs.unlinkSync(up); } catch {} if (e instanceof Rej) throw e; throw new Rej(400, 'الملف مش قاعدة بيانات صالحة'); }
      // v2.59 (طلب المستخدم 2026-12-04): نسخة أقدم من القاعدة الحالية مرفوضة (409) إلا بموافقة صريحة، والـdry_run بيرجّع الأرقام بس
      const curF = whFacts(db), olderB = !!(bakF && ((bakF.latest && curF.latest && String(bakF.latest) < String(curF.latest)) || (bakF.rows != null && curF.rows != null && bakF.rows < curF.rows)));
      const urlq = new URL(req.url, 'http://x').searchParams;
      const msgB = (olderB ? 'النسخة أقدم من القاعدة الحالية: ' : 'هيتم استبدال القاعدة الحالية: ') + `النسخة فيها ${bakF && bakF.rows} حركة لآخر تاريخ ${bakF && bakF.latest}، والحالية فيها ${curF.rows} حركة لآخر تاريخ ${curF.latest}.`;
      if (urlq.get('dry_run') === '1') { try { fs.unlinkSync(up); } catch {} return J(res, { ok: 1, dry_run: 1, current: curF, backup: bakF, older: olderB, message: msgB }); }
      if (olderB && (urlq.get('allow_older') || req.headers['x-allow-older'] || '') !== 'yes') { try { fs.unlinkSync(up); } catch {} audit(u.username, u.role, 'rejected', 'restore older backup: ' + msgB, ip); return J(res, { error: 'backup_older_than_current', current: curF, backup: bakF, older: true, message: msgB }, 409); }
      try { fs.mkdirSync(BK_DIR, { recursive: true }); db.exec(`VACUUM INTO '${path.join(BK_DIR, 'warehouse-' + new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14) + '-prerestore.db').replace(/'/g, "''")}'`); } catch (e) { try { fs.unlinkSync(up); } catch {} throw new Rej(500, 'تعذر عمل نسخة أمان، الاسترجاع اتلغى'); }
      fs.renameSync(up, DB_PATH + '.restore'); audit(u.username, u.role, 'backup_restore_staged', { bytes: buf.length, before: curF, after: bakF, older_approved: olderB }); /* v2.59: قبل/بعد بالأرقام */
      return J(res, { ok: 1, before: curF, after: bakF, older_approved: olderB, note: 'النسخة جاهزة. اقفل البرنامج (شباك التشغيل) وافتحه تاني بـ start.bat وهتتطبق، ونسخة أمان من القديمة اتحفظت.' });
    }
    const r = R.find(x => x.m === req.method && x.p === p);
    if (!r) return J(res, { error: 'not found' }, 404);

    if (r.perm && !can(u, r.perm)) { audit(u.username, u.role, 'denied', req.method + ' ' + p, ip); return J(res, { error: 'مفيش صلاحية لده', code: 'forbidden' }, 403); }
    const b = req.method === 'POST' ? await body(req) : {};
    if (req.method === 'POST') scopeAssert(u, b, { skipBranchId: String(req.url).split('?')[0] === '/api/issue' }); // v2.12: 403 قبل أي كتابة لو الفرع/المخزن بره النطاق
    const out = await r.fn(u, b, url); return J(res, out);
  } catch (e) {
    if (e instanceof Rej) { if (e.code === 409 || e.code === 403) { try { const uu = sessionUser(req); audit(uu && uu.username, uu && uu.role, 'rejected', p + ': ' + e.message, ip); } catch {} } return J(res, { error: e.message, ...e.extra }, e.code); }
    console.error('error', p, e && e.stack || e); return J(res, { error: 'خطأ في السيرفر' }, 500);
  }
});
SERVER.requestTimeout = 15000; SERVER.headersTimeout = 10000;

function whFacts(d) { try { const r = d.prepare('select count(*) c, max(ts) m from moves').get(); return { rows: r.c, latest: r.m }; } catch (e) { return { rows: null, latest: null }; } }
function backup() { try { fs.mkdirSync(BK_DIR, { recursive: true }); const f = path.join(BK_DIR, 'warehouse-' + today().replace(/-/g, '') + '.db'); if (!fs.existsSync(f)) db.exec(`VACUUM INTO '${f.replace(/'/g, "''")}'`); const old = fs.readdirSync(BK_DIR).filter(n => /^warehouse-\d+\.db$/.test(n)).sort().slice(0, -14); old.forEach(n => fs.unlinkSync(path.join(BK_DIR, n))); } catch (e) { console.error('backup failed', e.message); } }
if (!process.env.WH_NO_AUTO_BACKUP) { setTimeout(backup, 20000).unref(); setInterval(backup, 6 * 3600000).unref(); }
require('../../shared/schema-ready.cjs').mark(db, 'warehouse', 1); // v2.69: علامة جاهزية بعد كل الترحيلات
if (require.main === module) SERVER.listen(PORT, process.env.HOST || '0.0.0.0', () => console.log('warehouse app on', PORT, VERSION));
process.on('SIGTERM', () => { SERVER.close(); try { db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch {} process.exit(0); });
process.on('unhandledRejection', e => console.error('unhandled', e && e.stack || e));
