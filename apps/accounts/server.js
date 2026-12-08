'use strict';
const { hubName } = require('../../shared/hub-name.cjs'); // v3.50: اسم العرض من الهب
const BS = require('../../shared/build-stamp.cjs');
const hr = require('../../shared/health-ready.cjs');
const M = require('../../shared/migrate.cjs');
const fb = require('../../shared/http-fallback.cjs');

// دفتر نور البحر — تطبيق الحسابات (Nour El Bahr Ledger)
// Node 22+, zero npm dependencies. Double-entry accounting linked to the other
// Nour El Bahr apps (cashier, ordering, warehouse, HR, cost) over the FH event contract.
//
// Design rule of this file: every money value that reaches the ledger comes from
// the server side, never from the browser. Every write is one journal entry and
// every journal entry balances to the piaster.

const http = require('node:http');
// v3.80: حالة البيانات التجريبية — المصدر: صفوف الجداول المحلية + حالة الكاشير اللي البيانات جاية منه
function fhDemoStatus() {
  const out = { demo: false, sources: {}, upstream: { cashier_demo: null }, note: 'demo = الأرقام المعروضة جاية من بيانات مزروعة في الكاشير' };
  const tabs = ['journals','lines','events','customers','wh_day_closes','branch_day_closes'];
  let h = null;
  try { h = new DatabaseSync(DB_PATH, { readOnly: true }); } catch (e) { out.note = 'db unreadable: ' + String(e.message).slice(0, 40); }
  for (const t of tabs) { try { out.sources[t] = h.prepare('select count(*) n from ' + t).get().n; } catch (e) { out.sources[t] = null; } }
  if (h) { try { h.close(); } catch (e) {} }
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

const fs = require('node:fs');
const path = require('node:path');
const BUILD_ID_JSON = (() => { const r = BS.readStamp(path.join(__dirname, 'public')); return { build_id: r.stamp, build_reason: r.reason }; })();

const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { AsyncLocalStorage } = require('node:async_hooks');
// per-request branch scope: a user bound to a branch only ever reads and writes that branch's journal lines. top management (and unbound head-office users) see all.
const scopeStore = new AsyncLocalStorage();
const SC = () => { const x = scopeStore.getStore(); return (x && x.branch) || null; };
const scQ = (col) => (SC() ? ' AND ' + col + '=?' : '');
const scA = () => (SC() ? [SC()] : []);
const { DatabaseSync } = require('node:sqlite');
const guard = require('./security/prod-guard.cjs');
const FEAT = require('./features.js');

const VERSION = '3.8';
const STARTED = new Date().toISOString();
const PORT = +(process.env.PORT || 4800);
const DB_PATH = process.env.ACC_DB || path.join(__dirname, 'data', 'accounts.db');
const cookieSecure = require('../../shared/cookie-secure.cjs'); // v3.53: Secure لما الاتصال HTTPS فعلاً
const secureCookieFor = (req) => cookieSecure.secureFor(req);
const SESSION_HOURS = 12; // v3.2: default; the live value is the security setting 'session_hours' (max 12, set by top management)
// v3.2: login/session limits are settings for top management. Floors live in code: attempts >= 3, lock >= 5 min, session <= 12 h.
const SEC_DEFAULTS = { login_max_fails: 8, login_lock_min: 10, session_hours: 12 };
const SEC_RULES = { login_max_fails: [3, 50], login_lock_min: [5, 1440], session_hours: [1, 12] };
function secSetting(db, k) {
  const r = db.prepare('SELECT v FROM settings WHERE k=?').get('sec_' + k);
  const n = r ? Number(r.v) : NaN; const [lo, hi] = SEC_RULES[k];
  return Number.isFinite(n) && n >= lo && n <= hi ? n : SEC_DEFAULTS[k];
}
// NOTE (accountant): the account maps (which sale/expense/payroll category posts to which account code) stay in code on purpose.
// When an accountant asks to change them, move them to a settings screen for top management (permission-gated + audit log) instead of editing code.
const MAX_BODY = 512 * 1024;

guard.guard([
  { name: 'ACC_OWNER_PASSWORD', why: 'owner login for the accounting app' },
  { name: 'ACC_FEED_KEY', why: 'shared key for the app feeds' },
]);

// ---------------------------------------------------------------------------
// money helpers — every amount is rounded to the piaster at the boundary
// ---------------------------------------------------------------------------
const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const money = (v) => {
  const n = num(v);
  if (n === null || n < 0) return null;
  return r2(n);
};

// ---------------------------------------------------------------------------
// chart of accounts — the shape Egyptian restaurant books actually take
// ---------------------------------------------------------------------------
const CHART = [
  ['1', 'الأصول', 'Assets', 'asset', null, 1],
  ['11', 'النقدية وما يعادلها', 'Cash and equivalents', 'asset', '1', 1],
  ['1101', 'خزنة الفرع — نقدية', 'Branch cash box', 'asset', '11', 0, 'cash'],
  ['1102', 'خزنة الكاشير — وردية', 'Cashier shift drawer', 'asset', '11', 0, 'cash'],
  ['1110', 'البنك — الحساب الجاري', 'Bank current account', 'asset', '11', 0, 'bank'],
  ['1120', 'المحافظ الإلكترونية', 'E-wallets', 'asset', '11', 0, 'wallet'],
  ['12', 'المخزون', 'Inventory', 'asset', '1', 1],
  ['1201', 'مخزون الأسماك والمأكولات البحرية', 'Seafood inventory', 'asset', '12', 0],
  ['1202', 'مخزون الأغذية الجافة', 'Dry goods inventory', 'asset', '12', 0],
  ['1203', 'مخزون التغليف والمستهلكات', 'Packaging inventory', 'asset', '12', 0],
  ['1209', 'هامش تحويلات داخلية غير محقق (إلغاء في الإجمالي)', 'Unrealized inter-branch margin (elimination)', 'asset', '12', 0],
  ['13', 'الأرصدة المدينة', 'Receivables', 'asset', '1', 1],
  ['1301', 'عملاء التوصيل والمنصات', 'Delivery platforms receivable', 'asset', '13', 0],
  ['1302', 'سلف وعُهد الموظفين', 'Employee advances', 'asset', '13', 0],
  ['1303', 'ضريبة قيمة مضافة — مدخلات', 'Input VAT', 'asset', '13', 0],
  ['1304', 'مستحق من الفروع (تحويلات مخزون)', 'Due from branches', 'asset', '13', 0],
  ['1305', 'عملاء آجل (شركات)', 'Customer credit receivable', 'asset', '13', 0],
  ['1306', 'أوراق قبض (شيكات تحت التحصيل)', 'Cheques receivable', 'asset', '13', 0],
  ['14', 'الأصول الثابتة', 'Fixed assets', 'asset', '1', 1],
  ['1401', 'معدات المطبخ', 'Kitchen equipment', 'asset', '14', 0],
  ['1402', 'أثاث وديكور', 'Furniture and fit-out', 'asset', '14', 0],
  ['1403', 'أجهزة الكاشير والطابعات', 'POS hardware', 'asset', '14', 0],
  ['1409', 'مجمع إهلاك الأصول الثابتة', 'Accumulated depreciation', 'asset', '14', 0, null, 1],
  ['2', 'الالتزامات', 'Liabilities', 'liability', null, 1],
  ['21', 'الموردون', 'Vendors', 'liability', '2', 1],
  ['2101', 'الموردون — حسابات دائنة', 'Vendors payable', 'liability', '21', 0],
  ['2102', 'أوراق دفع (شيكات صادرة)', 'Cheques payable', 'liability', '21', 0],
  ['22', 'الضرائب', 'Taxes', 'liability', '2', 1],
  ['2201', 'ضريبة قيمة مضافة — مستحقة', 'VAT payable', 'liability', '22', 0],
  ['2202', 'ضريبة الخصم والإضافة', 'Withholding tax', 'liability', '22', 0],
  ['23', 'التأمينات الاجتماعية', 'Social insurance', 'liability', '2', 1],
  ['2301', 'تأمينات مستحقة', 'Social insurance payable', 'liability', '23', 0],
  ['26', 'أرصدة بين الفروع', 'Inter-branch balances', 'liability', '2', 1],
  ['2601', 'مستحق للفروع (تحويلات مخزون)', 'Due to branches', 'liability', '26', 0],
  ['24', 'ضريبة كسب العمل', 'Payroll tax', 'liability', '2', 1],
  ['2401', 'ضريبة كسب العمل مستحقة', 'Payroll tax payable', 'liability', '24', 0],
  ['25', 'المرتبات', 'Payroll', 'liability', '2', 1],
  ['2501', 'مرتبات مستحقة الدفع', 'Salaries payable', 'liability', '25', 0],
  ['3', 'حقوق الملكية', 'Equity', 'equity', null, 1],
  ['3101', 'رأس المال', 'Capital', 'equity', '3', 0],
  ['3201', 'الأرباح المحتجزة', 'Retained earnings', 'equity', '3', 0],
  ['3301', 'مسحوبات المالك', 'Owner drawings', 'equity', '3', 0],
  ['4', 'الإيرادات', 'Revenue', 'revenue', null, 1],
  ['4101', 'مبيعات الصالة', 'Dine-in sales', 'revenue', '4', 0],
  ['4102', 'مبيعات التوصيل', 'Delivery sales', 'revenue', '4', 0],
  ['4103', 'مبيعات التيك أواي', 'Takeaway sales', 'revenue', '4', 0],
  ['4104', 'مبيعات أخرى', 'Other sales', 'revenue', '4', 0],
  ['4105', 'إيراد خدمة', 'Service charge revenue', 'revenue', '4', 0],
  ['4106', 'إيراد توصيل', 'Delivery revenue', 'revenue', '4', 0],
  ['4801', 'هامش تحويلات بين الفروع', 'Inter-branch transfer margin', 'revenue', '4', 0],
  ['4401', 'خصومات على المبيعات', 'Sales discounts', 'revenue', '4', 0, null, 1],
  ['4501', 'مرتجعات المبيعات', 'Sales returns', 'revenue', '4', 0, null, 1],
  ['4601', 'أرباح بيع أصول ثابتة', 'Gain on asset disposal', 'revenue', '4', 0],
  ['5', 'التكاليف والمصروفات', 'Costs and expenses', 'expense', null, 1],
  ['51', 'تكلفة المبيعات', 'Cost of sales', 'expense', '5', 1],
  ['5101', 'تكلفة الأغذية والمشروبات', 'Food and beverage cost', 'expense', '51', 0],
  ['52', 'الهالك والفاقد', 'Waste and loss', 'expense', '5', 1],
  ['5201', 'هالك مخزون', 'Inventory waste', 'expense', '52', 0],
  ['53', 'العمالة', 'Labour', 'expense', '5', 1],
  ['5301', 'مرتبات وأجور', 'Salaries and wages', 'expense', '53', 0],
  ['5302', 'تأمينات — حصة صاحب العمل', 'Employer social insurance', 'expense', '53', 0],
  ['5303', 'وجبات وبدلات العاملين', 'Staff meals and allowances', 'expense', '53', 0],
  ['54', 'مصروفات تشغيل', 'Operating expenses', 'expense', '5', 1],
  ['5401', 'إيجار', 'Rent', 'expense', '54', 0],
  ['5402', 'كهرباء ومياه وغاز', 'Utilities', 'expense', '54', 0],
  ['5403', 'صيانة وإصلاحات', 'Repairs and maintenance', 'expense', '54', 0],
  ['5404', 'نظافة ومكافحة حشرات', 'Cleaning and pest control', 'expense', '54', 0],
  ['5405', 'تغليف ومواد استهلاكية', 'Packaging and consumables', 'expense', '54', 0],
  ['5406', 'تسويق وإعلان', 'Marketing', 'expense', '54', 0],
  ['5407', 'نقل وانتقالات', 'Transport', 'expense', '54', 0],
  ['5408', 'عمولات منصات التوصيل', 'Delivery platform commissions', 'expense', '54', 0],
  ['55', 'مصروفات إدارية وعمومية', 'General and administrative', 'expense', '5', 1],
  ['5501', 'برامج واشتراكات', 'Software and subscriptions', 'expense', '55', 0],
  ['5502', 'أتعاب مهنية', 'Professional fees', 'expense', '55', 0],
  ['5503', 'اتصالات وإنترنت', 'Telecom and internet', 'expense', '55', 0],
  ['5504', 'مصروفات بنكية', 'Bank charges', 'expense', '55', 0],
  ['56', 'الإهلاك', 'Depreciation', 'expense', '5', 1],
  ['5601', 'إهلاك الأصول الثابتة', 'Depreciation expense', 'expense', '56', 0],
  ['57', 'فروق وعجز الخزنة', 'Cash differences', 'expense', '5', 1],
  ['5701', 'عجز/زيادة الخزنة', 'Cash over and short', 'expense', '57', 0],
  ['5702', 'خسائر بيع أصول ثابتة', 'Loss on asset disposal', 'expense', '57', 0],
];

const ACCOUNT = Object.fromEntries(CHART.map((a) => [a[0], { code: a[0], name: a[1], en: a[2], kind: a[3], parent: a[4], group: a[5] || 0, cash: a[6] || null, contra: a[7] || 0 }]));

// Which account a payment method lands in.
const PAY_ACCOUNT = { cash: '1101', drawer: '1102', card: '1110', bank: '1110', wallet: '1120', instapay: '1120', vcash: '1120', vodafone_cash: '1120', loyalty_points: '4401', deferred: '1301', on_account: '1305', visa: '1110', mastercard: '1110', meeza: '1110', refund_cash: '1101', refund_vodafone_cash: '1120', refund_instapay: '1120' };
const ORDER_REVENUE = { dine_in: '4101', delivery: '4102', takeaway: '4103' };

// expense bucket -> account (used by the manual expense form and the feeds)
const EXPENSE_BUCKETS = {
  rent: '5401', utilities: '5402', repairs: '5403', cleaning: '5404', packaging: '5405',
  marketing: '5406', transport: '5407', commissions: '5408', software: '5501',
  professional: '5502', telecom: '5503', bank: '5504', staff_meals: '5303',
  salaries: '5301', social: '5302', waste: '5201', cogs: '5101', other: '5501',
};

// ---------------------------------------------------------------------------
// read-only feed for the owner app (GET /api/feed/summary, /api/feed/movements)
// ---------------------------------------------------------------------------
const CASH_ACCOUNTS = ['1101', '1102', '1110', '1120'];
const feedAccount = (code, branch) => code === '1101' ? 'treasury' : code === '1102' ? 'drawer:' + (branch || 'b1') : 'bank';
function feedBalance(db, code) {
  const r = db.prepare('SELECT COALESCE(SUM(debit),0) d, COALESCE(SUM(credit),0) c FROM lines WHERE account=?').get(code);
  return r2(r.d - r.c);
}
function feedSummary(db, today, branch) {
  const bq = branch ? ' AND l.branch=?' : '';
  const t = db.prepare(`SELECT COALESCE(SUM(l.debit),0) i, COALESCE(SUM(l.credit),0) o FROM lines l JOIN journals j ON j.id=l.journal_id
    WHERE j.day=? AND l.account IN ('1101','1102','1110','1120')${bq}`).get(...(branch ? [today, branch] : [today]));
  return {
    treasury: feedBalance(db, '1101'), bank: r2(feedBalance(db, '1110') + feedBalance(db, '1120')), drawers: feedBalance(db, '1102'),
    today_in: r2(t.i), today_out: r2(t.o),
    advances_open: feedBalance(db, '1302'),
    // payables_open = الموردين (2101) مش المرتبات — الشاشتين لازم يقولوا نفس الرقم
    payables_open: r2(-feedBalance(db, '2101')),
    vendors_open: r2(-feedBalance(db, '2101')),
    salaries_open: r2(-feedBalance(db, '2501')),
    pending_settlements: 0,
    as_of: today, source: 'demo-accounts',
  };
}
const FEED_CATEGORY = { cashier: 'settlement', warehouse: 'purchase_direct', hr: 'exp_admin', expense: 'exp_admin', settlement: 'other_in' };
function feedMovements(db, from, to) {
  const rows = db.prepare(`SELECT l.id, j.day, j.source, j.memo, l.account, l.debit, l.credit, l.branch FROM lines l JOIN journals j ON j.id=l.journal_id
    WHERE j.day>=? AND j.day<=? AND l.account IN ('1101','1102','1110','1120') ORDER BY j.day DESC, l.id DESC LIMIT 2000`).all(from, to);
  return { rows: rows.map((x) => ({
    id: x.id, ts: String(Date.parse(x.day + 'T12:00:00Z')), kind: x.debit > 0 ? 'in' : 'out', account: feedAccount(x.account, x.branch),
    amount: x.debit > 0 ? x.debit : x.credit, category: FEED_CATEGORY[x.source] || x.source || 'other', branch: x.branch || '', note: x.memo || '' })) };
}

// operating / admin / labour expense totals for a month, from the journal lines.
// Read-only: the cost app shows them next to the month close so the net is not overstated.
function feedExpenses(db, from, to, branch) {
  // v2.73: كان بيدوّر على الفرع في جدول branches، والجدول ده فاضي في التثبيت العادي — فكل فرع كان
  // بياخد إجمالي الشركة (54 و55 و53). بقى: لو مفيش صف مطابق، القيمة نفسها بتتستخدم كـslug.
  const want = String(branch || '').trim();
  const b = want ? ((db.prepare('SELECT slug FROM branches WHERE slug=? OR name_ar=?').get(want, want) || {}).slug || want) : '';
  const grp = (code) => {
    const rows = db.prepare(`SELECT a.code, a.name_ar, ROUND(COALESCE(SUM(l.debit - l.credit),0),2) amt
      FROM lines l JOIN journals j ON j.id=l.journal_id JOIN accounts a ON a.code=l.account
      WHERE j.day>=? AND j.day<=? AND (l.account=? OR a.parent=?)${b ? ' AND l.branch=?' : ''}
      GROUP BY a.code ORDER BY a.code`).all(...(b ? [from, to, code, code, b] : [from, to, code, code]));
    return { total: r2(rows.reduce((s2, x) => s2 + (x.amt || 0), 0)), rows: rows.filter((x) => Math.abs(x.amt) > 0.004).map((x) => ({ code: x.code, name_ar: x.name_ar, amount: x.amt })) };
  };
  return { from, to, branch: b, op: grp('54'), admin: grp('55'), labour: grp('53'), source: 'demo-accounts' };
}

// ---------------------------------------------------------------------------
// database
// ---------------------------------------------------------------------------
function openDb(file = DB_PATH) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode=WAL;PRAGMA busy_timeout=5000;PRAGMA synchronous=NORMAL;PRAGMA foreign_keys=ON');
  db.exec(`
    CREATE TABLE IF NOT EXISTS accounts(code TEXT PRIMARY KEY, name_ar TEXT, name_en TEXT, kind TEXT, parent TEXT, is_group INT DEFAULT 0, cash_kind TEXT, is_contra INT DEFAULT 0, active INT DEFAULT 1);
    CREATE TABLE IF NOT EXISTS branches(id INTEGER PRIMARY KEY, slug TEXT UNIQUE, name_ar TEXT, active INT DEFAULT 1);
    CREATE TABLE IF NOT EXISTS journals(id INTEGER PRIMARY KEY, no TEXT UNIQUE, day TEXT, memo TEXT, source TEXT, event_id TEXT UNIQUE, created TEXT, who TEXT, locked INT DEFAULT 0);
    CREATE TABLE IF NOT EXISTS lines(id INTEGER PRIMARY KEY, journal_id INT, account TEXT, debit REAL DEFAULT 0, credit REAL DEFAULT 0, branch TEXT, memo TEXT, party TEXT);
    CREATE TABLE IF NOT EXISTS customers(id INTEGER PRIMARY KEY, name TEXT UNIQUE, phone TEXT, terms_days INT DEFAULT 30, credit_limit REAL DEFAULT 0, active INT DEFAULT 1, branch TEXT);
    CREATE TABLE IF NOT EXISTS cheques(id INTEGER PRIMARY KEY, event_id TEXT UNIQUE, kind TEXT NOT NULL, no TEXT NOT NULL, party TEXT NOT NULL, bank TEXT, amount REAL NOT NULL, issue_day TEXT, due_day TEXT, status TEXT NOT NULL DEFAULT 'pending', branch TEXT, created TEXT, settled_day TEXT, journal_no TEXT);
    CREATE TABLE IF NOT EXISTS vendors(id INTEGER PRIMARY KEY, name TEXT UNIQUE, phone TEXT, terms_days INT DEFAULT 30, active INT DEFAULT 1);
    CREATE TABLE IF NOT EXISTS assets(id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT UNIQUE, name_ar TEXT NOT NULL, name_en TEXT, account TEXT NOT NULL DEFAULT '1401',
      branch TEXT, cost REAL NOT NULL, salvage REAL DEFAULT 0, life_months INTEGER NOT NULL, start_day TEXT NOT NULL,
      disposed_day TEXT, proceeds REAL, active INT DEFAULT 1, created TEXT);
    CREATE TABLE IF NOT EXISTS asset_depreciation(id INTEGER PRIMARY KEY AUTOINCREMENT, asset_id INT NOT NULL, ym TEXT NOT NULL, amount REAL NOT NULL, journal_id INT, UNIQUE(asset_id, ym));
    CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT);
    CREATE TABLE IF NOT EXISTS periods(ym TEXT PRIMARY KEY, status TEXT DEFAULT 'open', closed_at TEXT);
    CREATE TABLE IF NOT EXISTS api_keys(source TEXT PRIMARY KEY, hash TEXT, created TEXT, active INT DEFAULT 1);
    CREATE TABLE IF NOT EXISTS events(event_id TEXT PRIMARY KEY, kind TEXT, ts TEXT, fingerprint TEXT);
    -- staff section: one row per money movement of an employee (advance given, repaid in cash, deducted from pay, salary due, salary paid).
    CREATE TABLE IF NOT EXISTS staff_movements(id INTEGER PRIMARY KEY AUTOINCREMENT, event_id TEXT UNIQUE, branch TEXT, employee_code TEXT NOT NULL, employee_name TEXT,
      kind TEXT NOT NULL, amount REAL NOT NULL, month TEXT, day TEXT, ref TEXT, created TEXT);
    CREATE INDEX IF NOT EXISTS idx_staffmov ON staff_movements(employee_code, kind);
    CREATE TABLE IF NOT EXISTS wh_day_closes(event_id TEXT PRIMARY KEY, branch TEXT NOT NULL, day TEXT NOT NULL, receipts REAL NOT NULL DEFAULT 0, issues REAL NOT NULL DEFAULT 0, receipts_n INT DEFAULT 0, issues_n INT DEFAULT 0, closed_by TEXT, created TEXT);
    CREATE TABLE IF NOT EXISTS branch_day_closes(event_id TEXT PRIMARY KEY, branch TEXT NOT NULL, day TEXT NOT NULL, seq INT NOT NULL DEFAULT 1, status TEXT NOT NULL DEFAULT 'closed', z TEXT, variance REAL DEFAULT 0, posted_variance REAL DEFAULT 0, created TEXT, reopened TEXT);
    CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, exp INT, who TEXT);
    CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE, name TEXT, role TEXT NOT NULL, pw_hash TEXT NOT NULL, active INT DEFAULT 1, created TEXT);
    CREATE TABLE IF NOT EXISTS role_perms(role TEXT NOT NULL, perm TEXT NOT NULL, PRIMARY KEY(role, perm));
    CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, ts TEXT, who TEXT, action TEXT, detail TEXT, ip TEXT);
    CREATE TABLE IF NOT EXISTS reversals(journal_id INTEGER PRIMARY KEY, reversal_id INTEGER NOT NULL, reason TEXT, ts TEXT, who TEXT);
    -- append-only ledger: posted entries can never be edited or deleted, even by SQL from the app (fix = reversal entry)
    CREATE TRIGGER IF NOT EXISTS journals_no_update BEFORE UPDATE ON journals BEGIN SELECT RAISE(ABORT,'ledger is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS journals_no_delete BEFORE DELETE ON journals BEGIN SELECT RAISE(ABORT,'ledger is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS lines_no_update BEFORE UPDATE ON lines BEGIN SELECT RAISE(ABORT,'ledger is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS lines_no_delete BEFORE DELETE ON lines BEGIN SELECT RAISE(ABORT,'ledger is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit BEGIN SELECT RAISE(ABORT,'audit is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit BEGIN SELECT RAISE(ABORT,'audit is append-only'); END;
    CREATE INDEX IF NOT EXISTS idx_lines_journal ON lines(journal_id);
    CREATE INDEX IF NOT EXISTS idx_lines_account ON lines(account);
    CREATE INDEX IF NOT EXISTS idx_journals_day ON journals(day);
    CREATE INDEX IF NOT EXISTS idx_audit_ts ON audit(ts);
  `);
M.addColumn(db, "users", "branch", "TEXT");
M.addColumn(db, "branch_day_closes", "posted_expenses", "REAL DEFAULT 0");
  try { db.exec('CREATE TABLE IF NOT EXISTS link_requests(id TEXT PRIMARY KEY, code TEXT NOT NULL, client TEXT, client_name TEXT, ip TEXT, created INTEGER, used INTEGER DEFAULT 0)'); } catch (e) { /* exists */ }
M.addColumn(db, "lines", "due", "TEXT");
  seedAccounts(db);
  seedSettings(db);
  seedRolePerms(db);
  try { seedBranches(db); } catch (e) { /* الفروع بتتسجل من الأحداث برضه */ }
  return db;
}

function seedAccounts(db) {
  const ins = db.prepare('INSERT OR IGNORE INTO accounts(code,name_ar,name_en,kind,parent,is_group,cash_kind,is_contra) VALUES(?,?,?,?,?,?,?,?)');
  for (const a of CHART) ins.run(a[0], a[1], a[2], a[3], a[4], a[5] || 0, a[6] || null, a[7] || 0);
}

function seedSettings(db) {
  const defaults = {
    company_name: 'نور البحر',
    vat_rate: '14',
    vat_included: '1',
    fiscal_start_month: '1',
    cash_expected_basis: 'cash_sales',
    si_employee_rate: '11',
    si_employer_rate: '18.75',
    payroll_tax_note: 'شرائح ضريبة كسب العمل 2026 — يراجعها محاسبك سنويًا',
  };
  const ins = db.prepare('INSERT OR IGNORE INTO settings(k,v) VALUES(?,?)');
  for (const [k, v] of Object.entries(defaults)) ins.run(k, v);
}

const setting = (db, k) => (db.prepare('SELECT v FROM settings WHERE k=?').get(k) || {}).v;
const setSetting = (db, k, v) => db.prepare('INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, String(v));

// Arabic names of the four standard branches, so a branch that first appears through an event is not shown as its code
const KNOWN_BRANCH_AR = { b1: 'فرع ١', b2: 'فرع ٢', b3: 'فرع ٤', 'b4': 'فرع ٣' };
function ensureBranch(db, slug, nameAr) {
  if (!slug) return null;
  const s = String(slug).trim().slice(0, 40);
  db.prepare('INSERT OR IGNORE INTO branches(slug,name_ar) VALUES(?,?)').run(s, nameAr || KNOWN_BRANCH_AR[s] || s);
  if (KNOWN_BRANCH_AR[s]) db.prepare('UPDATE branches SET name_ar=? WHERE slug=? AND name_ar=slug').run(KNOWN_BRANCH_AR[s], s); // fix rows created earlier with the code as the name
  return s;
}

// v3.9: الفروع القياسية بتتسجل وقت فتح القاعدة. قبل كده الجدول كان بيفضل فاضي في التثبيت العادي،
// فأي بحث بالاسم كان بيرجع فاضي (يعني فلتر الفرع يتلغى في الكشوف)، وتعيين فرع لمستخدم كان
// بيترفض بـ«الفرع مش موجود»، وشريحة الفرع تفضل «كل الفروع».
function seedBranches(db) {
  for (const [slug, name] of Object.entries(KNOWN_BRANCH_AR)) {
    db.prepare('INSERT OR IGNORE INTO branches(slug,name_ar) VALUES(?,?)').run(slug, name);
    db.prepare('UPDATE branches SET name_ar=? WHERE slug=? AND (name_ar IS NULL OR name_ar=slug)').run(name, slug);
  }
}

// ---------------------------------------------------------------------------
// journal posting — one entry, balanced, never negative
// ---------------------------------------------------------------------------
class Reject extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function nextNo(db, day) {
  const n = db.prepare("SELECT COUNT(*) c FROM journals WHERE day=?").get(day).c + 1;
  return 'JV-' + String(day || '').replace(/-/g, '') + '-' + String(n).padStart(4, '0');
}

function postEntry(db, { day, memo, source, eventId, lines, who, branch, allowLocked = false }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day || ''))) throw new Reject(400, 'التاريخ لازم يكون YYYY-MM-DD');
  const ym = String(day).slice(0, 7);
  const period = db.prepare('SELECT status FROM periods WHERE ym=?').get(ym);
  if (period && period.status === 'closed' && !allowLocked) throw new Reject(409, 'الشهر ' + ym + ' مقفول. افتحه قبل أي قيد جديد.');

  const clean = [];
  for (const l of lines || []) {
    const acc = String(l.account || '');
    if (!ACCOUNT[acc]) throw new Reject(400, 'حساب غير معروف: ' + acc);
    if (ACCOUNT[acc].group) throw new Reject(400, 'الحساب ' + acc + ' حساب تجميعي، مينفعش يتقيد عليه');
    const d = r2(Math.max(0, num(l.debit) || 0));
    const c = r2(Math.max(0, num(l.credit) || 0));
    if (d === 0 && c === 0) continue;
    if (d > 0 && c > 0) throw new Reject(400, 'السطر فيه مدين ودائن في نفس الوقت');
    clean.push({ account: acc, debit: d, credit: c, branch: l.branch || branch || null, memo: String(l.memo || '').slice(0, 120), party: l.party ? String(l.party).slice(0, 80) : null, due: /^\d{4}-\d{2}-\d{2}$/.test(String(l.due || '')) && !isNaN(Date.parse(l.due)) ? String(l.due) : null });
  }
  if (clean.length < 2) throw new Reject(400, 'القيد لازم يكون سطرين على الأقل');
  const dr = r2(clean.reduce((a, l) => a + l.debit, 0));
  const cr = r2(clean.reduce((a, l) => a + l.credit, 0));
  if (Math.abs(dr - cr) > 0.005) throw new Reject(422, 'القيد مش متوازن: مدين ' + dr + ' ودائن ' + cr);

  if (eventId) {
    const seen = db.prepare('SELECT event_id FROM journals WHERE event_id=?').get(String(eventId));
    if (seen) return { duplicate: true, journal: seen.event_id };
  }
  const no = nextNo(db, day);
  const ins = db.prepare('INSERT INTO journals(no,day,memo,source,event_id,created,who) VALUES(?,?,?,?,?,?,?)');
  const insLine = db.prepare('INSERT INTO lines(journal_id,account,debit,credit,branch,memo,party,due) VALUES(?,?,?,?,?,?,?,?)');
  let id;
  db.exec('BEGIN');
  try {
    id = ins.run(no, day, String(memo || '').slice(0, 200), String(source || 'manual'), eventId ? String(eventId) : null, new Date().toISOString(), who || 'system').lastInsertRowid;
    for (const l of clean) insLine.run(id, l.account, l.debit, l.credit, l.branch, l.memo, l.party, l.due);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return { ok: true, id, no, total: dr };
}

// ---------------------------------------------------------------------------
// VAT: Egyptian menus print VAT-inclusive prices, so the tax is backed out
// ---------------------------------------------------------------------------
function splitVat(db, grossAmount) {
  const rate = +(setting(db, 'vat_rate') || 14);
  const included = setting(db, 'vat_included') !== '0';
  const gross = r2(Math.max(0, num(grossAmount) || 0));
  if (!rate) return { net: gross, vat: 0 };
  if (included) {
    const net = r2(gross * 100 / (100 + rate));
    return { net, vat: r2(gross - net) };
  }
  const vat = r2(gross * rate / 100);
  return { net: gross, vat };
}

// ---------------------------------------------------------------------------
// event posting (the link to the other apps)
// ---------------------------------------------------------------------------
function postSale(db, ev) {
  if (!ev || typeof ev !== 'object') throw new Reject(400, 'بيانات ناقصة');
  const eventId = String(ev.event_id || '');
  if (!/^[A-Za-z0-9._:-]{6,120}$/.test(eventId)) throw new Reject(400, 'event_id غير صالح');
  const branch = ensureBranch(db, ev.branch);
  if (branch && (db.prepare('SELECT active FROM branches WHERE slug=?').get(branch) || {}).active === 0) throw new Reject(409, 'branch_closed: الفرع مقفول، مفيش مبيعات جديدة');
  const day = eventDay(ev); // the cashier sends ts as UTC ISO: the ledger day is the Cairo calendar day, not the UTC one
  const status = ev.status === 'refunded' ? 'refunded' : ev.status === 'waste' ? 'waste' : 'paid';
  const total = money(ev.total);
  if (total === null) throw new Reject(400, 'total لازم يكون رقم موجب');

  if (status === 'waste') {
    return postEntry(db, {
      day, memo: 'هالك من الكاشير' + (ev.reason ? ' — ' + String(ev.reason).slice(0, 60) : ''),
      source: 'cashier', eventId, branch,
      lines: [
        { account: '5201', debit: total },
        { account: '1201', credit: total },
      ],
    });
  }

  const revenueAcc = ORDER_REVENUE[ev.order_type] || '4104';
  // tax and service come from the invoice itself (the cashier sends them as charged). The ledger recomputes with its own VAT setting only for older senders that do not send them.
  let vat, service = 0;
  if (ev.vat !== undefined && ev.vat !== null) {
    const v = money(ev.vat), sv = ev.service === undefined || ev.service === null ? 0 : money(ev.service);
    if (v === null || sv === null || r2(v + sv) > total + 0.005) throw new Reject(400, 'الضريبة أو الخدمة غير صالحة');
    service = sv; vat = { net: r2(total - v - sv), vat: v };
  } else vat = splitVat(db, total);
  const discount = money(ev.discount) || 0;
  if (ev.discount != null && money(ev.discount) === null) throw new Reject(400, 'خصم غير صالح');
  // v3.95: الخصم بيتقيد بالقيمة الإجمالية (أسعار البنود قبل الخصم) مش بالصافي بعد الخصم.
  // المقارنة القديمة (discount > total) كانت بترفض فاتورة بخصم ١٠٠٪ (صافي = ٠) بخطأ ٤٠٠،
  // فالقيد مايتسجلش والحدث يفضل في الطابور والكاشير يقول «حدث مش مطابق» وتقفيلة اليوم تقف.
  const _itemsGross = (Array.isArray(ev.items) ? ev.items : []).reduce((a, it) => a + (Number(it.qty) || 0) * (Number(it.unit_price) || 0), 0);
  const _grossCap = r2(Math.max(_itemsGross + (Number(ev.delivery_fee) || 0) + (Number(ev.pack_fee) || 0) + service, total + discount));
  if (discount > _grossCap + 0.005) throw new Reject(400, 'الخصم أكبر من إجمالي الفاتورة');
  const lines = [];
  const pays = Array.isArray(ev.payments) && ev.payments.length ? ev.payments : [{ method: ev.payment || 'cash', amount: total }];
  let paid = 0; const onAcct = [];
  for (const p of pays) {
    const amt = money(p.amount);
    if (amt === null) throw new Reject(400, 'مبلغ دفع غير صالح');
    if (amt === 0) continue;
    const acc = PAY_ACCOUNT[String(p.method || 'cash')] || '1101';
    if (String(p.method) === 'on_account' || (String(p.method) === 'deferred' && String(p.customer || ev.customer || '').trim())) { // cashier 'deferred' with a customer name is a customer account; without a name it stays on 1301 as before
      const cn = String(p.customer || ev.customer || '').trim().slice(0, 80);
      if (!cn) throw new Reject(400, 'اسم العميل مطلوب للبيع الآجل');
      const cr = customerRow(db, cn);
      if (cr && cr.active === 0) throw new Reject(409, 'العميل موقوف');
      onAcct.push({ cn, amt });
      lines.push({ account: '1305', debit: amt, party: cn, due: addDays(day, customerTerms(db, cn)), memo: 'بيع آجل — ' + cn });
      paid = r2(paid + amt);
      continue;
    }
    lines.push({ account: acc, debit: amt, memo: 'تحصيل ' + String(p.method || 'cash') });
    paid = r2(paid + amt);
  }
  if (Math.abs(paid - total) > 0.05) {
    // the cashier guarantees payments sum to the total; if not, park the gap
    // on the drawer so the entry still balances and the gap stays visible
    lines.push({ account: '1102', debit: r2(total - paid), memo: 'فرق تحصيل' });
  }
  if (discount > 0) lines.push({ account: '4401', debit: discount, memo: 'خصم' });
  // the discount is recorded gross: cash + discount = revenue + VAT
  // رسوم التوصيل مش مبيعات أصناف: حساب لوحده (4106) عشان نسبة تكلفة الأكل ما تتلوثش بيها
  const delFee = money(ev.delivery_fee) || 0;
  if (delFee > 0 && delFee <= vat.net) {
    lines.push({ account: revenueAcc, credit: r2(vat.net + discount - delFee), memo: 'مبيعات' });
    lines.push({ account: '4106', credit: r2(delFee), memo: 'إيراد توصيل' });
  } else {
    lines.push({ account: revenueAcc, credit: r2(vat.net + discount), memo: 'مبيعات' });
  }
  if (service > 0) lines.push({ account: '4105', credit: service, memo: 'إيراد خدمة' });
  if (vat.vat > 0) lines.push({ account: '2201', credit: vat.vat, memo: 'ضريبة قيمة مضافة' });

  const sign = status === 'refunded' ? -1 : 1;
  const flipped = lines.map((l) => (sign > 0 ? l : { ...l, debit: l.credit, credit: l.debit }));
  const res = postEntry(db, {
    day, memo: (status === 'refunded' ? 'مرتجع ' : 'فاتورة ') + (ev.order_id || eventId),
    source: 'cashier', eventId, branch, lines: flipped,
  });
  const out = { ...res, vat: vat.vat, net: vat.net, service };
  if (status === 'paid' && !res.duplicate) for (const o of onAcct) { // a cashier sale is already made: never refused for the limit, but flagged so the owner sees it
    const c = customerRow(db, o.cn);
    if (c && +c.credit_limit > 0) { const b = customerStatement(db, o.cn).balance; if (b > +c.credit_limit + 0.005) out.over_limit = { customer: o.cn, balance: b, limit: +c.credit_limit }; }
  }
  return out;
}

function postPurchase(db, ev) {
  const eventId = String(ev.event_id || '');
  if (!/^[A-Za-z0-9._:-]{6,120}$/.test(eventId)) throw new Reject(400, 'event_id غير صالح');
  const day = eventDay(ev);
  const branch = ensureBranch(db, ev.branch);
  const total = money(ev.total);
  if (total === null || total === 0) throw new Reject(400, 'total مطلوب');
  const bucket = EXPENSE_BUCKETS[ev.bucket] || '1201';
  const invAcc = String(ev.inventory_account || bucket);
  if (!ACCOUNT[invAcc]) throw new Reject(400, 'حساب المخزون غير معروف');
  const paidFrom = PAY_ACCOUNT[String(ev.paid_from || 'cash')] || '2101';
  // vat:false = no tax invoice behind this purchase, so no input VAT is claimed
  const vat = ev.vat === false ? { net: total, vat: 0 } : splitVat(db, total);
  const lines = [
    { account: invAcc, debit: vat.net, memo: String(ev.vendor || '').slice(0, 60) },
    { account: paidFrom, credit: total, memo: ev.doc_no ? 'مستند ' + String(ev.doc_no).slice(0, 30) : 'شراء', party: ev.vendor || null, due: paidFrom === '2101' ? ev.due_date : null },
  ];
  if (vat.vat > 0) lines.push({ account: '1303', debit: vat.vat, memo: 'ضريبة مدخلات' });
  const res = postEntry(db, { day, memo: 'مشتريات — ' + (ev.vendor || 'مورد'), source: ev.source || 'warehouse', eventId, branch, lines });
  // the supplier's payment terms travel with the purchase (set in the warehouse); the vendor card is created or updated here
  const nm = String(ev.vendor || '').trim().slice(0, 80), td = Number(ev.terms_days);
  if (nm && ev.terms_days !== undefined && ev.terms_days !== null && ev.terms_days !== '' && Number.isInteger(td) && td >= 0 && td <= 365) {
    db.prepare('INSERT OR IGNORE INTO vendors(name,terms_days) VALUES(?,?)').run(nm, td);
    db.prepare('UPDATE vendors SET terms_days=? WHERE name=?').run(td, nm);
  }
  return res;
}

function postPayroll(db, ev) {
  const eventId = String(ev.event_id || '');
  if (!/^[A-Za-z0-9._:-]{6,120}$/.test(eventId)) throw new Reject(400, 'event_id غير صالح');
  const month = String(ev.month || '');
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Reject(400, 'month لازم يكون YYYY-MM');
  const branch = ensureBranch(db, ev.branch);
  const gross = money(ev.gross);
  if (!gross) throw new Reject(400, 'gross مطلوب');
  const employeeSi = money(ev.employee_si) || 0;
  const employerSi = money(ev.employer_si) || 0;
  const tax = money(ev.payroll_tax) || 0;
  const advances = money(ev.advances) || 0; // advances already paid out, recovered from this month's pay
  const net = r2(gross - employeeSi - tax - advances);
  // v3.58: كان القيد بيتأرخ يوم 28 من شهر المرتبات حتى لو لسه مجاش (مسير ديسمبر اتقيّد 2026-12-28
  // والنهاردة 2026-12-06). القاعدة: يوم 28 للشهور اللي عدّت، والنهاردة لو 28 لسه مجاش.
  const todayL = new Date().toLocaleDateString('sv-SE');
  const day = (month + '-28') > todayL ? todayL : (month + '-28');
  const lines = [
    { account: '5301', debit: gross, memo: 'مرتبات ' + month },
    { account: '2501', credit: net, memo: 'صافي المستحق' },
  ];
  if (advances) lines.push({ account: '1302', credit: advances, memo: 'استرداد سلف' });
  if (employeeSi) lines.push({ account: '2301', credit: employeeSi, memo: 'تأمينات — حصة العامل' });
  if (tax) lines.push({ account: '2401', credit: tax, memo: 'ضريبة كسب العمل' });
  if (employerSi) {
    lines.push({ account: '5302', debit: employerSi, memo: 'تأمينات — حصة صاحب العمل' });
    lines.push({ account: '2301', credit: employerSi, memo: 'تأمينات مستحقة' });
  }
  const out = postEntry(db, { day, memo: 'مرتبات ' + month + ' — ' + (branch || 'كل الفروع'), source: 'hr', eventId, branch, lines });
  // per-employee detail for the staff section (not extra journal lines): salary due and advance recovered
  if (!out.duplicate && Array.isArray(ev.employees)) {
    for (const e of ev.employees.slice(0, 2000)) {
      if (!e || !/^[A-Za-z0-9._-]{1,40}$/.test(String(e.code || ''))) continue;
      const nm = String(e.name || e.code).slice(0, 80);
      if (money(e.net)) staffRow(db, { event_id: eventId + ':due:' + e.code, branch, code: e.code, name: nm, kind: 'salary_due', amount: money(e.net), month, day });
      if (money(e.advances)) staffRow(db, { event_id: eventId + ':adv:' + e.code, branch, code: e.code, name: nm, kind: 'payroll_deduct', amount: money(e.advances), month, day });
    }
  }
  return out;
}


// ---- staff section (Nov 29, requested via Main relay): advances and salaries per employee ----
const STAFF_KINDS = new Set(['advance_issue', 'advance_repay', 'payroll_deduct', 'salary_due', 'salary_paid']);
function staffRow(db, o) {
  db.prepare('INSERT OR IGNORE INTO staff_movements(event_id,branch,employee_code,employee_name,kind,amount,month,day,ref,created) VALUES(?,?,?,?,?,?,?,?,?,?)')
    .run(o.event_id || null, o.branch || null, String(o.code).slice(0, 40), String(o.name || '').slice(0, 80), o.kind, o.amount, o.month || null, o.day || null, o.ref ? String(o.ref).slice(0, 120) : null, new Date().toISOString());
}
const codeOf = (v) => { const c = String(v || '').trim(); if (!/^[A-Za-z0-9._-]{1,40}$/.test(c)) throw new Reject(400, 'كود الموظف مطلوب'); return c; };
// Advance given to an employee (Dr 1302 / Cr cash) or paid back in cash (Dr cash / Cr 1302).
function postStaffAdvance(db, ev) {
  const eventId = String(ev.event_id || '');
  if (!/^[A-Za-z0-9._:-]{6,120}$/.test(eventId)) throw new Reject(400, 'event_id غير صالح');
  const kind = ev.kind === 'repay' ? 'repay' : ev.kind === 'issue' ? 'issue' : null;
  if (!kind) throw new Reject(400, 'kind لازم يكون issue أو repay');
  const day = String(ev.date || '').slice(0, 10), amount = money(ev.amount), code = codeOf(ev.employee_code);
  if (!amount || amount <= 0) throw new Reject(400, 'المبلغ مطلوب');
  const branch = ensureBranch(db, ev.branch), name = String(ev.employee_name || code).slice(0, 80);
  const cash = PAY_ACCOUNT[String(ev.paid_from || 'cash')] || '1101';
  const lines = kind === 'issue'
    ? [{ account: '1302', debit: amount, memo: 'سلفة ' + name, party: name }, { account: cash, credit: amount, memo: 'صرف سلفة' }]
    : [{ account: cash, debit: amount, memo: 'سداد سلفة نقدًا' }, { account: '1302', credit: amount, memo: 'سداد سلفة ' + name, party: name }];
  const out = postEntry(db, { day, memo: (kind === 'issue' ? 'سلفة موظف — ' : 'سداد سلفة — ') + name, source: ev.source || 'hr', eventId, branch, lines });
  if (!out.duplicate) staffRow(db, { event_id: eventId, branch, code, name, kind: kind === 'issue' ? 'advance_issue' : 'advance_repay', amount, month: day.slice(0, 7), day, ref: ev.ref });
  return out;
}
// Salary paid out to one employee: clears the payable (Dr 2501) from cash, bank or wallet.
function postSalaryPayment(db, ev) {
  const eventId = String(ev.event_id || '');
  if (!/^[A-Za-z0-9._:-]{6,120}$/.test(eventId)) throw new Reject(400, 'event_id غير صالح');
  const month = String(ev.month || ''), day = String(ev.date || '').slice(0, 10), amount = money(ev.amount), code = codeOf(ev.employee_code);
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Reject(400, 'month لازم يكون YYYY-MM');
  if (!amount || amount <= 0) throw new Reject(400, 'المبلغ مطلوب');
  const branch = ensureBranch(db, ev.branch), name = String(ev.employee_name || code).slice(0, 80);
  const due = db.prepare("SELECT COALESCE(SUM(amount),0) s FROM staff_movements WHERE employee_code=? AND month=? AND kind='salary_due'").get(code, month).s;
  const paid = db.prepare("SELECT COALESCE(SUM(amount),0) s FROM staff_movements WHERE employee_code=? AND month=? AND kind='salary_paid'").get(code, month).s;
  if (!db.prepare('SELECT 1 FROM staff_movements WHERE event_id=?').get(eventId) && r2(paid + amount) > r2(due) + 0.005) throw new Reject(409, 'المبلغ أكبر من مرتب ' + month + ' المتبقي (' + r2(due - paid) + ')');
  const from = PAY_ACCOUNT[String(ev.paid_from || 'cash')] || '1101';
  const out = postEntry(db, { day, memo: 'صرف مرتب ' + month + ' — ' + name, source: ev.source || 'manual', eventId, branch, who: ev.who, lines: [
    { account: '2501', debit: amount, memo: 'صرف مرتب ' + name, party: name }, { account: from, credit: amount, memo: 'صرف مرتب ' + month }] });
  if (!out.duplicate) staffRow(db, { event_id: eventId, branch, code, name, kind: 'salary_paid', amount, month, day });
  return out;
}
// Past months: fill the staff table from HR without touching the journal. Rows share ids with the payroll event, so nothing is counted twice.
function postStaffDetail(db, ev) {
  const eventId = String(ev.event_id || ''), base = String(ev.row_base || '');
  if (!/^[A-Za-z0-9._:-]{6,120}$/.test(eventId) || !/^[A-Za-z0-9._:-]{6,120}$/.test(base)) throw new Reject(400, 'event_id غير صالح');
  const month = String(ev.month || ''); if (!/^\d{4}-\d{2}$/.test(month)) throw new Reject(400, 'month لازم يكون YYYY-MM');
  if (!Array.isArray(ev.employees)) throw new Reject(400, 'employees مطلوبة');
  const branch = ensureBranch(db, ev.branch); let n = 0;
  for (const e of ev.employees.slice(0, 2000)) {
    if (!e || !/^[A-Za-z0-9._-]{1,40}$/.test(String(e.code || ''))) continue;
    const nm = String(e.name || e.code).slice(0, 80), day = month + '-28';
    if (money(e.advances)) { staffRow(db, { event_id: base + ':adv:' + e.code, branch, code: e.code, name: nm, kind: 'payroll_deduct', amount: money(e.advances), month, day }); n++; }
    if (money(e.net)) { staffRow(db, { event_id: base + ':due:' + e.code, branch, code: e.code, name: nm, kind: 'salary_due', amount: money(e.net), month, day }); n++; }
  }
  return { ok: true, rows: n };
}
function staffSummary(db, { branch, month }) {
  const rows = db.prepare(`SELECT employee_code code, MAX(employee_name) name, MAX(branch) branch,
      SUM(CASE WHEN kind='advance_issue' THEN amount ELSE 0 END) issued, SUM(CASE WHEN kind='advance_repay' THEN amount ELSE 0 END) repaid_cash,
      SUM(CASE WHEN kind='payroll_deduct' THEN amount ELSE 0 END) deducted,
      SUM(CASE WHEN kind='salary_due' AND month=@m THEN amount ELSE 0 END) due, SUM(CASE WHEN kind='salary_paid' AND month=@m THEN amount ELSE 0 END) paid
    FROM staff_movements WHERE (@b IS NULL OR branch=@b) GROUP BY employee_code ORDER BY MAX(branch), MAX(employee_name)`).all({ m: month, b: branch || null });
  return rows.map((x) => ({ ...x, issued: r2(x.issued), repaid_cash: r2(x.repaid_cash), deducted: r2(x.deducted), advance_balance: r2(x.issued - x.repaid_cash - x.deducted), due: r2(x.due), paid: r2(x.paid), unpaid: r2(x.due - x.paid) }));
}

function postExpense(db, ev) {
  const eventId = ev.event_id ? String(ev.event_id) : null;
  if (eventId && !/^[A-Za-z0-9._:-]{6,120}$/.test(eventId)) throw new Reject(400, 'event_id غير صالح');
  const day = String(ev.date || '').slice(0, 10);
  const amount = money(ev.amount);
  if (!amount || amount === 0) throw new Reject(400, 'المبلغ مطلوب');
  const acc = EXPENSE_BUCKETS[ev.bucket] || String(ev.account || '');
  if (!ACCOUNT[acc] || ACCOUNT[acc].group) throw new Reject(400, 'بند المصروف غير معروف');
  const onVendor = String(ev.paid_from) === 'vendor';
  if (onVendor && !String(ev.beneficiary || '').trim()) throw new Reject(400, 'اكتب اسم المورد لما المصروف على حسابه');
  const from = onVendor ? '2101' : (PAY_ACCOUNT[String(ev.paid_from || 'cash')] || '1101');
  const vat = ev.vat ? splitVat(db, amount) : { net: amount, vat: 0 };
  const lines = [
    { account: acc, debit: vat.net, memo: String(ev.beneficiary || '').slice(0, 60) },
    { account: from, credit: amount, memo: ev.doc_no ? 'مستند ' + String(ev.doc_no).slice(0, 30) : 'مصروف', party: ev.beneficiary || null },
  ];
  if (vat.vat > 0) lines.push({ account: '1303', debit: vat.vat, memo: 'ضريبة مدخلات' });
  return postEntry(db, { day, memo: 'مصروف — ' + (ev.beneficiary || ACCOUNT[acc].name), source: ev.source || 'manual', eventId, branch: ensureBranch(db, ev.branch), lines });
}

// Delivery-platform payout (Talabat, elmenus ...): clears what the platform owed us (1301), books its
// commission, and puts the rest in the bank. Platform APIs do not expose settlements, so this comes from the statement.
function postSettlement(db, ev) {
  const eventId = String(ev.event_id || '');
  if (!/^[A-Za-z0-9._:-]{6,120}$/.test(eventId)) throw new Reject(400, 'event_id غير صالح');
  const day = String(ev.date || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Reject(400, 'التاريخ لازم يكون YYYY-MM-DD');
  const branch = ensureBranch(db, ev.branch);
  const gross = money(ev.gross), commission = money(ev.commission) || 0, commVat = money(ev.commission_vat) || 0;
  if (!gross) throw new Reject(400, 'gross (إجمالي المبيعات المسوّاة) مطلوب');
  const received = r2(gross - commission - commVat);
  if (received < 0) throw new Reject(400, 'العمولة أكبر من المبيعات');
  const lines = [{ account: '1301', credit: gross, memo: 'تسوية ' + String(ev.platform || 'منصة').slice(0, 40), party: ev.platform || null }];
  if (received) lines.push({ account: '1110', debit: received, memo: 'تحويل بنكي من المنصة' });
  if (commission) lines.push({ account: '5408', debit: commission, memo: 'عمولة المنصة' });
  if (commVat) lines.push({ account: '1303', debit: commVat, memo: 'ضريبة على العمولة' });
  return postEntry(db, { day, memo: 'تسوية ' + (ev.platform || 'منصة توصيل'), source: 'settlement', eventId, branch, lines });
}

// stock movements that change cost: recipe cost on table close (cogs), warehouse waste and stock-count differences.
// Dr expense / Cr inventory (a count gain is the reverse). Issues to branches only move stock between two
// inventory places, so they never reach the ledger. event_id makes every retry a no-op.
function postStock(db, ev) {
  const eventId = String(ev.event_id || '');
  if (!/^[A-Za-z0-9._:-]{6,120}$/.test(eventId)) throw new Reject(400, 'event_id غير صالح');
  const day = eventDay(ev);
  const branch = ensureBranch(db, ev.branch);
  const kinds = {
    cogs: ['5101', false, 'تكلفة وصفات الأصناف المباعة'],
    waste: ['5201', false, 'هالك مخزون'],
    count_loss: ['5201', false, 'عجز جرد'],
    count_gain: ['5201', true, 'زيادة جرد'],
    cogs_reversal: ['5101', true, 'عكس تكلفة مرتجع أُعيد للمخزن'],
  };
  const k = kinds[ev.kind];
  if (!k) throw new Reject(400, 'kind لازم يكون cogs أو cogs_reversal أو waste أو count_loss أو count_gain');
  const amt = money(ev.amount);
  if (!amt) throw new Reject(400, 'amount لازم رقم أكبر من صفر');
  const inv = { '1201': '1201', '1202': '1202', '1203': '1203' }[String(ev.inventory_account || '1201')] || '1201';
  const memo = k[2] + (ev.ref ? ' — ' + String(ev.ref).slice(0, 60) : '');
  const lines = k[1]
    ? [{ account: inv, debit: amt, memo }, { account: k[0], credit: amt, memo }]
    : [{ account: k[0], debit: amt, memo }, { account: inv, credit: amt, memo }];
  return postEntry(db, { day, memo, source: 'stock-' + ev.kind, eventId, branch, lines });
}

// Inter-branch stock transfer, posted when the receiver confirms receipt (one event, both sides).
// sender: Dr due-from-branches (at transfer price) / Cr inventory (at its cost) / Cr transfer margin (price - cost)
// receiver: Dr inventory (at transfer price) / Cr due-to-branches
// elimination (no branch, so every all-branch view cancels it): Dr margin / Cr unrealized-margin contra, reversed as the receiver uses the stock.
function postTransfer(db, ev) {
  const eventId = String(ev.event_id || '');
  if (!/^[A-Za-z0-9._:-]{6,120}$/.test(eventId)) throw new Reject(400, 'event_id غير صالح');
  const day = eventDay(ev);
  const from = ensureBranch(db, ev.from_branch), to = ensureBranch(db, ev.to_branch);
  if (!from || !to || from === to) throw new Reject(400, 'الفرع المرسل والمستلم لازم يبقوا فرعين مختلفين');
  if (!Array.isArray(ev.lines) || !ev.lines.length || ev.lines.length > 20) throw new Reject(400, 'lines مطلوبة');
  const inv = { '1201': 1, '1202': 1, '1203': 1 };
  const agg = new Map();
  for (const l of ev.lines) {
    const a = String(l.inventory_account || '1201'); if (!inv[a]) throw new Reject(400, 'حساب مخزون غير صالح');
    const cost = money(l.cost), price = money(l.price);
    if (!cost || !price) throw new Reject(400, 'cost و price لازم أرقام أكبر من صفر');
    const g = agg.get(a) || { cost: 0, price: 0 }; g.cost = r2(g.cost + cost); g.price = r2(g.price + price); agg.set(a, g);
  }
  const memo = 'تحويل مخزون ' + String(ev.ref || '').slice(0, 40);
  const lines = []; let margin = 0;
  for (const [a, g] of agg) {
    const m = r2(g.price - g.cost); margin = r2(margin + m);
    lines.push({ account: '1304', debit: g.price, branch: from, memo }, { account: a, credit: g.cost, branch: from, memo }, { account: a, debit: g.price, branch: to, memo }, { account: '2601', credit: g.price, branch: to, memo });
    if (m > 0) lines.push({ account: '4801', credit: m, branch: from, memo: 'هامش ' + memo });
    else if (m < 0) lines.push({ account: '4801', debit: -m, branch: from, memo: 'خسارة تحويل ' + memo });
  }
  if (margin > 0) lines.push({ account: '4801', debit: margin, branch: null, memo: 'إلغاء هامش داخلي ' + memo }, { account: '1209', credit: margin, branch: null, memo: 'إلغاء هامش داخلي ' + memo });
  else if (margin < 0) lines.push({ account: '1209', debit: -margin, branch: null, memo: 'إلغاء خسارة داخلية ' + memo }, { account: '4801', credit: -margin, branch: null, memo: 'إلغاء خسارة داخلية ' + memo });
  return postEntry(db, { day, memo, source: 'stock-transfer', eventId, branch: null, lines });
}
// loan days: the host branch pays for an employee lent by another branch. Payroll stays booked at the home branch (5301);
// this moves the cost: host Dr 5301 / Cr 2601 due-to-branches, home Dr 1304 due-from-branches / Cr 5301. Group profit does not change.
function postLoanCharge(db, ev) {
  const eventId = String(ev.event_id || '');
  if (!/^[A-Za-z0-9._:-]{6,120}$/.test(eventId)) throw new Reject(400, 'event_id غير صالح');
  const month = String(ev.month || ''); if (!/^\d{4}-\d{2}$/.test(month)) throw new Reject(400, 'month لازم يكون YYYY-MM');
  const from = ensureBranch(db, ev.from_branch), to = ensureBranch(db, ev.to_branch);
  if (!from || !to || from === to) throw new Reject(400, 'الفرع الأصلي والمستضيف لازم يبقوا فرعين مختلفين');
  const amt = money(ev.amount); if (!amt) throw new Reject(400, 'amount لازم رقم أكبر من صفر');
  const memo = 'تحميل أيام إعارة ' + month + ' ' + String(ev.ref || '').slice(0, 40);
  return postEntry(db, { day: month + '-28', memo, source: 'hr-loan', eventId, branch: null, lines: [
    { account: '5301', debit: amt, branch: to, memo }, { account: '2601', credit: amt, branch: to, memo },
    { account: '1304', debit: amt, branch: from, memo }, { account: '5301', credit: amt, branch: from, memo }] });
}
// the receiver used (issued, wasted) stock that carried transfer margin: that margin is now real cost, so reverse the elimination
function postTransferRelease(db, ev) {
  const eventId = String(ev.event_id || '');
  if (!/^[A-Za-z0-9._:-]{6,120}$/.test(eventId)) throw new Reject(400, 'event_id غير صالح');
  const day = eventDay(ev); const raw = Number(ev.amount);
  if (!Number.isFinite(raw) || Math.abs(raw) < 0.005 || Math.abs(raw) > 1e9) throw new Reject(400, 'amount لازم رقم مش صفر');
  const amt = r2(Math.abs(raw)); // positive: margin earned by the group now that the stock is used; negative: the reverse (a lot that carried a loss)
  const memo = 'تحقق هامش تحويل داخلي ' + String(ev.ref || '').slice(0, 40);
  return postEntry(db, { day, memo, source: 'stock-transfer-release', eventId, branch: null, lines: raw > 0 ? [{ account: '1209', debit: amt, branch: null, memo }, { account: '4801', credit: amt, branch: null, memo }] : [{ account: '4801', debit: amt, branch: null, memo }, { account: '1209', credit: amt, branch: null, memo }] });
}

function postDayClose(db, ev) {
  const eventId = String(ev.event_id || '');
  if (!/^[A-Za-z0-9._:-]{6,120}$/.test(eventId)) throw new Reject(400, 'event_id غير صالح');
  const day = eventDay(ev);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Reject(400, 'date غير صالح');
  const branch = ensureBranch(db, ev.branch);
  const variance = ev.cash_variance === null || ev.cash_variance === undefined ? 0 : num(ev.cash_variance);
  if (variance === null || Math.abs(variance) > 1e9) throw new Reject(400, 'cash_variance غير صالح');
  if (db.prepare('SELECT 1 FROM branch_day_closes WHERE event_id=?').get(eventId)) return { ok: true, posted: false, duplicate: true };
  // v3.78: فرق خزنة أكبر من ربع مبيعات اليوم (وبأكتر من 5,000) مش «فرق عدّ» — دي بيانات غلط،
  // وممنوع تتقيّد في الدفتر. القيد ده كان بيدخل 37,920 كزيادة في الدرج ويرفع الربح فوق الإيراد.
  const daySales = ev.z && typeof ev.z === 'object' ? Math.abs(num(ev.z.net_sales) || 0) : 0;
  if (Math.abs(variance) > 5000 && daySales > 0 && Math.abs(variance) > 0.25 * daySales) {
    throw new Reject(409, `cash_variance_out_of_range: الفرق ${r2(variance)} أكبر من ربع مبيعات اليوم (${r2(daySales)}) — التقفيلة محتاجة تفسير قبل ما تتقيّد`);
  }
  const seq = Math.max(1, Math.floor(Number(ev.seq) || 1));
  const z = ev.z && typeof ev.z === 'object' ? JSON.stringify(ev.z).slice(0, 4000) : null;
  // a re-closed day (after a reopen) reports the whole day again: post only what was not posted yet
  const posted = db.prepare('SELECT COALESCE(SUM(posted_variance),0) p FROM branch_day_closes WHERE branch=? AND day=?').get(branch, day).p;
  const delta = r2(variance - posted);
  // cashier expenses paid from the drawer (the Z carries the day total): Dr other expense / Cr cash, only the part not posted by an earlier close of this day
  const expTotal = ev.z && typeof ev.z === 'object' ? Math.max(0, r2(num(ev.z.expenses) || 0)) : 0;
  const expPosted = db.prepare('SELECT COALESCE(SUM(posted_expenses),0) p FROM branch_day_closes WHERE branch=? AND day=?').get(branch, day).p;
  const expDelta = expTotal > 1e9 ? 0 : r2(expTotal - expPosted);
  db.prepare('INSERT INTO branch_day_closes(event_id,branch,day,seq,status,z,variance,posted_variance,posted_expenses,created) VALUES(?,?,?,?,?,?,?,?,?,?)').run(eventId, branch, day, seq, 'closed', z, variance, delta, expDelta, new Date().toISOString());
  const lines = [];
  if (Math.abs(expDelta) >= 0.01) lines.push(expDelta > 0 ? { account: '5501', debit: expDelta, memo: 'مصروفات نثرية من الدرج' } : { account: '1101', debit: -expDelta, memo: 'تعديل مصروفات الدرج' }, expDelta > 0 ? { account: '1101', credit: expDelta, memo: 'مصروفات نثرية من الدرج' } : { account: '5501', credit: -expDelta, memo: 'تعديل مصروفات الدرج' });
  if (Math.abs(delta) >= 0.01) {
    const short = delta < 0, amount = r2(Math.abs(delta));
    lines.push(...(short ? [{ account: '5701', debit: amount }, { account: '1101', credit: amount }] : [{ account: '1101', debit: amount }, { account: '5701', credit: amount }]));
  }
  if (!lines.length) return { ok: true, posted: false, note: 'لا يوجد فرق خزنة ولا مصروفات تستحق القيد' };
  return postEntry(db, { day, memo: 'تقفيل يوم ' + branch, source: 'cashier', eventId, branch, lines });
}
// warehouse day close: a record only (receipts and issues). The stock entries were already posted by the stock events, so nothing is posted again here.
function postWhDayClose(db, ev) {
  const eventId = String(ev.event_id || '');
  if (!/^[A-Za-z0-9._:-]{6,120}$/.test(eventId)) throw new Reject(400, 'event_id غير صالح');
  const day = String(ev.date || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Reject(400, 'date غير صالح');
  const branch = ensureBranch(db, ev.branch);
  const rc = num(ev.receipts_value), is = num(ev.issues_value);
  if (rc === null || is === null || rc < 0 || is < 0 || rc > 1e12 || is > 1e12) throw new Reject(400, 'قيم غير صالحة');
  if (db.prepare('SELECT 1 FROM wh_day_closes WHERE event_id=?').get(eventId)) return { ok: true, posted: false, duplicate: true };
  db.prepare('INSERT INTO wh_day_closes(event_id,branch,day,receipts,issues,receipts_n,issues_n,closed_by,created) VALUES(?,?,?,?,?,?,?,?,?)').run(eventId, branch, day, r2(rc), r2(is), Math.max(0, Math.floor(Number(ev.receipts_n) || 0)), Math.max(0, Math.floor(Number(ev.issues_n) || 0)), String(ev.closed_by || '').slice(0, 60), new Date().toISOString());
  return { ok: true, posted: false, note: 'تقفيل مخزن مسجل (استلام وصرف فقط)' };
}
function postDayCloseReopen(db, ev) {
  const eventId = String(ev.event_id || ''); if (!/^[A-Za-z0-9._:-]{6,120}$/.test(eventId)) throw new Reject(400, 'event_id غير صالح');
  const branch = ensureBranch(db, ev.branch), day = String(ev.date || '').slice(0, 10), seq = Math.floor(Number(ev.seq) || 1);
  const r = db.prepare("UPDATE branch_day_closes SET status='reopened', reopened=? WHERE branch=? AND day=? AND seq=? AND status='closed'").run(new Date().toISOString(), branch, day, seq);
  return { ok: true, reopened: r.changes > 0 };
}

// ---------------------------------------------------------------------------
// reports
// ---------------------------------------------------------------------------
let _demoMarks = null;
function hasDemoMarks(db) { if (_demoMarks === null) { try { _demoMarks = !!db.prepare("SELECT 1 x FROM sqlite_master WHERE type='table' AND name='demo_marks'").get(); } catch (e) { _demoMarks = false; } } return _demoMarks; }
// v3.91: علامة الديمو بقت من حاجتين — القيد المزروع (event_id يبدأ بـ seed-) أو قيد معلَّم في demo_marks
// (دفتر الأستاذ append-only، فالتعليم بيتكتب في جدول جانبى عن طريق سكربت mark-demo.cjs)
function realWhere(db, alias) { const a = alias || 'j'; return `coalesce(${a}.event_id,'') NOT LIKE 'seed-%'` + (hasDemoMarks(db) ? ` AND NOT EXISTS (SELECT 1 FROM demo_marks dm WHERE dm.tbl='journals' AND dm.row_id=${a}.id)` : ''); }
function balances(db, { from, to, realOnly } = {}) {
  const where = [];
  const args = [];
  if (realOnly) where.push(realWhere(db));
  if (from) { where.push('j.day >= ?'); args.push(from); }
  if (to) { where.push('j.day <= ?'); args.push(to); }
  if (SC()) { where.push('l.branch = ?'); args.push(SC()); }
  const sql = `SELECT l.account, SUM(l.debit) dr, SUM(l.credit) cr
               FROM lines l JOIN journals j ON j.id=l.journal_id
               ${where.length ? 'WHERE ' + where.join(' AND ') : ''} GROUP BY l.account`;
  const rows = db.prepare(sql).all(...args);
  const map = new Map(rows.map((r) => [r.account, { dr: r2(r.dr), cr: r2(r.cr) }]));
  return map;
}

function trialBalance(db, { from, to, realOnly } = {}) {
  const map = balances(db, { from, to, realOnly });
  const rows = [];
  let tdr = 0, tcr = 0;
  for (const code of Object.keys(ACCOUNT)) {
    if (ACCOUNT[code].group) continue;
    const b = map.get(code) || { dr: 0, cr: 0 };
    if (b.dr === 0 && b.cr === 0) continue;
    const net = r2(b.dr - b.cr);
    if (Math.abs(net) < 0.005) continue;
    const dr = net > 0 ? net : 0;
    const cr = net < 0 ? -net : 0;
    tdr = r2(tdr + dr); tcr = r2(tcr + cr);
    rows.push({ code, name: ACCOUNT[code].name, kind: ACCOUNT[code].kind, debit: dr, credit: cr });
  }
  return { rows, total_debit: tdr, total_credit: tcr, balanced: Math.abs(tdr - tcr) < 0.005 };
}

function incomeStatement(db, { from, to, branch, realOnly } = {}) {
  const map = balances(db, { from, to, realOnly });
  const get = (code) => {
    const b = map.get(code) || { dr: 0, cr: 0 };
    const a = ACCOUNT[code];
    // revenue accounts are credit-normal, contra-revenue accounts are debit-normal
    if (a.kind === 'revenue') return a.contra ? r2(b.dr - b.cr) : r2(b.cr - b.dr);
    return r2(b.dr - b.cr);
  };
  const revenue = ['4101', '4102', '4103', '4104', '4105', '4106'].reduce((a, c) => r2(a + get(c)), 0);
  const discounts = get('4401');
  const returns = get('4501');
  const netRevenue = r2(revenue - discounts - returns);
  const cogs = get('5101');
  const waste = get('5201');
  const labor = r2(get('5301') + get('5302') + get('5303'));
  const opex = ['5401', '5402', '5403', '5404', '5405', '5406', '5407', '5408'].reduce((a, c) => r2(a + get(c)), 0);
  const admin = ['5501', '5502', '5503', '5504'].reduce((a, c) => r2(a + get(c)), 0);
  const depr = get('5601');
  const cashDiff = get('5701');
  // v3.78: هامش التحويلات بين الفروع ممنوع يظهر في أرباح فرع واحد — بيتحسب بس في عرض «كل الفروع»
  // اللي فيه قيد الإلغاء المقابل. فرع لوحده = صفر.
  const transferMargin = branch ? 0 : get('4801');
  const grossProfit = r2(netRevenue - cogs - waste);
  // v3.78: فرق الخزنة **مش مصروف**. قبل كده كان بيدخل total_opex، وفرق موجب (زيادة في الدرج)
  // كان بيطلع المصروفات بالسالب ويزوّد الربح فوق الإيراد (37,920 في فرع واحد = ربح 70,796 على إيراد 32,963).
  // بقى بند لوحده في قائمة الدخل، ومش بيدخل الربح خالص.
  const totalOpex = r2(labor + opex + admin + depr);
  const netProfit = r2(grossProfit + transferMargin - totalOpex);
  // v3.77: نسبة على تكلفة ناقصة ممنوع تطلع رقم. لو الإيراد فيه وتكلفة الأغذية صفر،
  // يبقى التكلفة مش مسجّلة — وكل نسبة (food/labor/prime/net) تبقى غير معروفة، مش 100٪.
  // القاعدة هنا مرة واحدة، والشاشة بتقرا cogs_known بدل ما تكرر الشرط.
  const cogsKnown = !(r2(cogs) === 0 && netRevenue > 0);
  const pct = (v) => (netRevenue && cogsKnown ? Math.round((v / netRevenue) * 1000) / 10 : null);
  return {
    from, to, branch: branch || null,
    cogs_known: cogsKnown,
    revenue, discounts, returns, net_revenue: netRevenue,
    cogs, waste, transfer_margin: transferMargin, gross_profit: grossProfit,
    labor, opex, admin, depreciation: depr, cash_difference: cashDiff,
    total_opex: totalOpex, net_profit: netProfit,
    // v3.78: حكم على التقرير نفسه — ربح أكبر من الإيراد أو نسبة بره 0..100 = تقرير بايت.
    ...(() => {
      const bad = [];
      if (netRevenue > 0 && netProfit > netRevenue) bad.push('الربح أكبر من الإيراد');
      if (netRevenue > 0 && (netProfit < -netRevenue)) bad.push('الخسارة أكبر من الإيراد');
      const negLines = [['تكلفة الأغذية', cogs], ['الهالك', waste], ['العمالة', labor], ['مصروفات تشغيل', opex], ['إدارية', admin], ['إهلاك', depr]].filter(([, v]) => r2(v) < 0).map(([k]) => k);
      if (negLines.length) bad.push('بند مصروف بالسالب: ' + negLines.join(' · '));
      return { consistent: bad.length === 0, inconsistent_reasons: bad };
    })(),
    prime_cost: r2(cogs + waste + labor),
    ratios: {
      food_cost_pct: pct(r2(cogs + waste)),
      labor_pct: pct(labor),
      prime_cost_pct: pct(r2(cogs + waste + labor)),
      net_margin_pct: pct(netProfit),
    },
  };
}

function balanceSheet(db, { asOf, realOnly } = {}) {
  const map = balances(db, { to: asOf, realOnly });
  const sum = (codes, normal) => codes.reduce((a, code) => {
    const b = map.get(code) || { dr: 0, cr: 0 };
    return r2(a + (normal === 'credit' ? b.cr - b.dr : b.dr - b.cr));
  }, 0);
  const assets = {
    cash: sum(['1101', '1102'], 'debit'),
    bank: sum(['1110'], 'debit'),
    wallets: sum(['1120'], 'debit'),
    inventory: sum(['1201', '1202', '1203', '1209'], 'debit'), // 1209 is a negative: transfer margin not yet earned by the group
    receivables: sum(['1301', '1302', '1303'], 'debit'),
    fixed: sum(['1401', '1402', '1403'], 'debit'),
  };
  const liabilities = {
    vendors: sum(['2101'], 'credit'),
    vat: sum(['2201'], 'credit'),
    withholding: sum(['2202'], 'credit'),
    social: sum(['2301'], 'credit'),
    payroll_tax: sum(['2401'], 'credit'),
    salaries: sum(['2501'], 'credit'),
  };
  const equity = {
    capital: sum(['3101'], 'credit'),
    retained: sum(['3201'], 'credit'),
    drawings: sum(['3301'], 'debit'),
  };
  const totalAssets = r2(Object.values(assets).reduce((a, b) => a + b, 0));
  const totalLiabilities = r2(Object.values(liabilities).reduce((a, b) => a + b, 0));
  const totalEquity = r2(equity.capital + equity.retained - equity.drawings);
  return {
    as_of: asOf || null, assets, liabilities, equity,
    total_assets: totalAssets, total_liabilities: totalLiabilities, total_equity: totalEquity,
    // the gap is the profit for the period that has not been closed to retained earnings yet
    unclosed_profit: r2(totalAssets - totalLiabilities - totalEquity),
    interbranch: { due_from: sum(['1304'], 'debit'), due_to: sum(['2601'], 'credit') }, // equal and opposite, left out of the totals above
  };
}

function cashFlow(db, { from, to, realOnly } = {}) {
  const sql = `SELECT l.account, j.day, l.debit, l.credit, j.memo, j.source
               FROM lines l JOIN journals j ON j.id=l.journal_id
               WHERE l.account IN ('1101','1102','1110','1120') AND j.day >= ? AND j.day <= ?${scQ('l.branch')}
               ORDER BY j.day, j.id`;
  const rows = db.prepare(sql).all(from || '0000-01-01', to || '9999-12-31', ...scA());
  const byDay = new Map();
  let inflow = 0, outflow = 0;
  for (const r of rows) {
    const v = r2(r.debit - r.credit);
    if (v > 0) inflow = r2(inflow + v); else outflow = r2(outflow - v);
    const k = r.day;
    byDay.set(k, r2((byDay.get(k) || 0) + v));
  }
  return {
    from, to,
    inflow, outflow, net: r2(inflow - outflow),
    days: [...byDay.entries()].map(([day, v]) => ({ day, net: v })).sort((a, b) => (a.day < b.day ? -1 : 1)),
  };
}

function shiftDay(day, delta) {
  const d = new Date(String(day) + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

function vatReport(db, { from, to, realOnly } = {}) {
  const map = balances(db, { from, to, realOnly });
  const out = (map.get('2201') || { dr: 0, cr: 0 });
  const inp = (map.get('1303') || { dr: 0, cr: 0 });
  const outputVat = r2(out.cr - out.dr);
  const inputVat = r2(inp.dr - inp.cr);
  return {
    from, to,
    output_vat: outputVat, input_vat: inputVat,
    net_due: r2(outputVat - inputVat),
    rate: +(setting(db, 'vat_rate') || 14),
    prices_include_vat: setting(db, 'vat_included') !== '0',
    note: 'حساب تقديري من القيود. الإقرار الرسمي والفواتير الإلكترونية على منظومة مصلحة الضرائب، ويراجعه محاسبك.',
  };
}

// Vendor credit: every 2101 line with a party is that vendor's ledger. Credits are invoices,
// debits are payments (or returns). Payments are applied to the oldest invoice first (FIFO).
function vendorTerms(db, name) {
  const v = db.prepare('SELECT terms_days FROM vendors WHERE name=?').get(name);
  const t = v && Number.isFinite(+v.terms_days) ? Math.max(0, Math.min(365, Math.round(+v.terms_days))) : 30;
  return t;
}
const todayCairo = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); // «اليوم» بتوقيت القاهرة مش UTC
// the cashier, the warehouse and the cost app stamp their events with ts = new Date().toISOString() (UTC).
// Taking ts.slice(0,10) booked every sale paid between 00:00 and 02:00 Cairo time to the previous day. An explicit
// day/date from the sender (already local) always wins; a timestamp is turned into the Cairo calendar day.
const cairoDayOf = (v) => { const d = new Date(v); if (isNaN(d.getTime())) return null; return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d); };
function eventDay(ev) {
  const given = String((ev && (ev.day || ev.date)) || '').slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(given)) return given;
  const ts = String((ev && ev.ts) || '');
  if (/^\d{4}-\d{2}-\d{2}$/.test(ts)) return ts;
  return (ts && cairoDayOf(ts)) || '';
}
function addDays(day, n) { return new Date(Date.parse(day) + n * 864e5).toISOString().slice(0, 10); }
function vendorLedger(db, name, asOf) {
  const rows = db.prepare(`SELECT j.id jid, j.no, j.day, j.memo jmemo, l.memo, l.debit, l.credit, l.due, j.source
    FROM lines l JOIN journals j ON j.id=l.journal_id
    WHERE l.account='2101' AND COALESCE(l.party,'')=? AND j.day <= ?${scQ('l.branch')} ORDER BY j.day, j.id, l.id`).all(name === 'غير محدد' ? '' : name, asOf || '9999-12-31', ...scA());
  const terms = vendorTerms(db, name);
  let pay = r2(rows.reduce((a, r) => a + r.debit, 0));
  const invoices = [];
  for (const r of rows) {
    if (r.credit > 0) invoices.push({ no: r.no, day: r.day, due_date: r.due || addDays(r.day, terms), amount: r.credit, open: r.credit });
  }
  for (const inv of invoices) { const t = Math.min(inv.open, pay); inv.open = r2(inv.open - t); pay = r2(pay - t); }
  return { rows, invoices, terms, prepaid: pay };
}
function vendorStatement(db, name, { asOf } = {}) {
  name = String(name || '').trim();
  if (!name) throw new Reject(400, 'اسم المورد مطلوب');
  const { rows, invoices, terms, prepaid } = vendorLedger(db, name, asOf);
  const dueOf = new Map(invoices.map((i) => [i.no, i.due_date]));
  let run = 0;
  const lines = rows.map((r) => {
    run = r2(run + r.credit - r.debit);
    return { day: r.day, doc: r.no, memo: r.memo || r.jmemo, debit: r.debit, credit: r.credit, balance: run, due_date: r.credit > 0 ? dueOf.get(r.no) : null };
  });
  const today = asOf || todayCairo();
  const open = invoices.filter((i) => i.open > 0.005);
  return { vendor: name, terms_days: terms, balance: run, as_of: today, lines,
    open_invoices: open.map((i) => ({ doc: i.no, day: i.day, due_date: i.due_date, open: i.open, overdue_days: Math.max(0, Math.round((Date.parse(today) - Date.parse(i.due_date)) / 864e5)) })),
    overdue: r2(open.filter((i) => i.due_date < today).reduce((a, i) => a + i.open, 0)), prepaid };
}
function apAging(db, { asOf } = {}) {
  const names = db.prepare(`SELECT DISTINCT COALESCE(l.party,'') n FROM lines l JOIN journals j ON j.id=l.journal_id WHERE l.account='2101' AND j.day <= ?${scQ('l.branch')}`).all(asOf || '9999-12-31', ...scA()).map((r) => r.n);
  const today = asOf || todayCairo();
  const out = [];
  for (const n of names) {
    const label = n || 'غير محدد';
    const { rows, invoices, terms } = vendorLedger(db, label, asOf);
    const bal = r2(rows.reduce((a, r) => a + r.credit - r.debit, 0));
    if (bal <= 0.005) continue;
    const open = invoices.filter((i) => i.open > 0.005);
    const oldest = open.length ? open[0] : null;
    const days = oldest ? Math.max(0, Math.round((Date.parse(today) - Date.parse(oldest.day)) / 864e5)) : 0;
    const overdue = r2(open.filter((i) => i.due_date < today).reduce((a, i) => a + i.open, 0));
    out.push({ vendor: label, balance: bal, days_outstanding: days, bucket: days <= 30 ? '0-30' : days <= 60 ? '31-60' : days <= 90 ? '61-90' : '90+',
      terms_days: terms, next_due: open.length ? open.map((i) => i.due_date).sort()[0] : null, overdue, overdue_days: oldest && oldest.due_date < today ? Math.round((Date.parse(today) - Date.parse(oldest.due_date)) / 864e5) : 0 });
  }
  return out.sort((a, b) => b.balance - a.balance);
}
const VENDOR_PAY_FROM = { cash: '1101', bank: '1110', wallet: '1120' };
function postVendorPayment(db, ev) {
  const vendor = String(ev.vendor || '').trim().slice(0, 80);
  if (!vendor) throw new Reject(400, 'اختار المورد');
  const amount = money(ev.amount);
  if (amount === null || amount <= 0) throw new Reject(400, 'المبلغ لازم يكون أكبر من صفر');
  const from = VENDOR_PAY_FROM[String(ev.paid_from || 'cash')];
  if (!from) throw new Reject(400, 'طريقة الدفع: نقدي أو بنك أو محفظة');
  const eventId = String(ev.event_id || '');
  if (!/^[A-Za-z0-9._:-]{6,120}$/.test(eventId)) throw new Reject(400, 'event_id غير صالح');
  const day = String(ev.day || todayCairo());
  if (db.prepare('SELECT 1 FROM journals WHERE event_id=?').get(eventId)) return { duplicate: true };
  const st = vendorStatement(db, vendor);
  if (amount > st.balance + 0.005) throw new Reject(422, 'المبلغ أكبر من المستحق للمورد (' + st.balance + '). مفيش دفع زيادة.');
  const ref = String(ev.ref || '').slice(0, 40);
  const r = postEntry(db, { day, memo: 'سداد مورد — ' + vendor + (ref ? ' (' + ref + ')' : ''), source: 'vendor-payment', eventId, branch: ev.branch ? ensureBranch(db, ev.branch) : null,
    lines: [{ account: '2101', debit: amount, party: vendor, memo: ref || 'سداد' }, { account: from, credit: amount, memo: vendor }] });
  return { ...r, balance_after: r2(st.balance - amount) };
}

// ---------------------------------------------------------------------------
// customer credit (sales on account to companies) and cheques. Mirror of the vendor side:
// 1305 = what companies owe us (debit = invoice, credit = receipt), FIFO due dates, aging.
// Cheques: received ones sit in 1306 until cleared; issued ones in 2102 until cleared. Every line carries its branch, so a branch user only sees its own.
// ---------------------------------------------------------------------------
function customerRow(db, name) { return db.prepare('SELECT * FROM customers WHERE name=?').get(name); }
function customerTerms(db, name) {
  const c = customerRow(db, name);
  return c && Number.isFinite(+c.terms_days) ? Math.max(0, Math.min(365, Math.round(+c.terms_days))) : 30;
}
function customerLedger(db, name, asOf) {
  const rows = db.prepare(`SELECT j.id jid, j.no, j.day, j.memo jmemo, l.memo, l.debit, l.credit, l.due, j.source
    FROM lines l JOIN journals j ON j.id=l.journal_id
    WHERE l.account='1305' AND COALESCE(l.party,'')=? AND j.day <= ?${scQ('l.branch')} ORDER BY j.day, j.id, l.id`).all(name, asOf || '9999-12-31', ...scA());
  const terms = customerTerms(db, name);
  let got = r2(rows.reduce((a, r) => a + r.credit, 0));
  const invoices = [];
  for (const r of rows) if (r.debit > 0) invoices.push({ no: r.no, day: r.day, due_date: r.due || addDays(r.day, terms), amount: r.debit, open: r.debit });
  for (const inv of invoices) { const t = Math.min(inv.open, got); inv.open = r2(inv.open - t); got = r2(got - t); }
  return { rows, invoices, terms, prepaid: got };
}
function customerStatement(db, name, { asOf } = {}) {
  name = String(name || '').trim();
  if (!name) throw new Reject(400, 'اسم العميل مطلوب');
  const { rows, invoices, terms, prepaid } = customerLedger(db, name, asOf);
  const dueOf = new Map(invoices.map((i) => [i.no, i.due_date]));
  let run = 0;
  const lines = rows.map((r) => {
    run = r2(run + r.debit - r.credit);
    return { day: r.day, doc: r.no, memo: r.memo || r.jmemo, debit: r.debit, credit: r.credit, balance: run, due_date: r.debit > 0 ? dueOf.get(r.no) : null };
  });
  const today = asOf || todayCairo();
  const open = invoices.filter((i) => i.open > 0.005);
  const c = customerRow(db, name);
  const limit = c ? r2(+c.credit_limit || 0) : 0;
  return { customer: name, terms_days: terms, credit_limit: limit, balance: run, available: limit > 0 ? r2(Math.max(0, limit - run)) : null, as_of: today, lines,
    open_invoices: open.map((i) => ({ doc: i.no, day: i.day, due_date: i.due_date, open: i.open, overdue_days: Math.max(0, Math.round((Date.parse(today) - Date.parse(i.due_date)) / 864e5)) })),
    overdue: r2(open.filter((i) => i.due_date < today).reduce((a, i) => a + i.open, 0)), prepaid };
}
function arAging(db, { asOf } = {}) {
  const names = db.prepare(`SELECT DISTINCT COALESCE(l.party,'') n FROM lines l JOIN journals j ON j.id=l.journal_id WHERE l.account='1305' AND j.day <= ?${scQ('l.branch')}`).all(asOf || '9999-12-31', ...scA()).map((r) => r.n);
  const today = asOf || todayCairo();
  const out = [];
  for (const n of names) {
    const label = n || 'غير محدد';
    const { rows, invoices, terms } = customerLedger(db, n, asOf);
    const bal = r2(rows.reduce((a, r) => a + r.debit - r.credit, 0));
    if (bal <= 0.005) continue;
    const open = invoices.filter((i) => i.open > 0.005);
    const oldest = open.length ? open[0] : null;
    const days = oldest ? Math.max(0, Math.round((Date.parse(today) - Date.parse(oldest.day)) / 864e5)) : 0;
    const overdue = r2(open.filter((i) => i.due_date < today).reduce((a, i) => a + i.open, 0));
    const c = customerRow(db, n); const limit = c ? r2(+c.credit_limit || 0) : 0;
    out.push({ customer: label, balance: bal, days_outstanding: days, bucket: days <= 30 ? '0-30' : days <= 60 ? '31-60' : days <= 90 ? '61-90' : '90+',
      terms_days: terms, credit_limit: limit, over_limit: limit > 0 && bal > limit + 0.005, next_due: open.length ? open.map((i) => i.due_date).sort()[0] : null, overdue,
      overdue_days: oldest && oldest.due_date < today ? Math.round((Date.parse(today) - Date.parse(oldest.due_date)) / 864e5) : 0 });
  }
  return out.sort((a, b) => b.balance - a.balance);
}
const CUST_PAY_TO = { cash: '1101', bank: '1110', wallet: '1120' };
function evId(ev) { const id = String(ev.event_id || ''); if (!/^[A-Za-z0-9._:-]{6,120}$/.test(id)) throw new Reject(400, 'event_id غير صالح'); return id; }
function needDay(ev, k) { const d = String(ev[k || 'day'] || todayCairo()); if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Reject(400, 'التاريخ لازم يكون YYYY-MM-DD'); return d; }
function custName(v) { const n = String(v || '').trim().slice(0, 80); if (!n) throw new Reject(400, 'اسم العميل مطلوب'); return n; }
function postCustomerInvoice(db, ev, { enforceLimit = true } = {}) {
  const eventId = evId(ev), customer = custName(ev.customer), day = needDay(ev);
  const amount = money(ev.amount);
  if (amount === null || amount <= 0) throw new Reject(400, 'المبلغ لازم يكون أكبر من صفر');
  const branch = ensureBranch(db, ev.branch);
  if (!branch) throw new Reject(400, 'اختار الفرع');
  if (db.prepare('SELECT 1 FROM journals WHERE event_id=?').get(eventId)) return { duplicate: true };
  const c = customerRow(db, customer);
  if (c && c.active === 0) throw new Reject(409, 'العميل موقوف');
  const st = customerStatement(db, customer);
  if (enforceLimit && c && +c.credit_limit > 0 && st.balance + amount > +c.credit_limit + 0.005) throw new Reject(422, 'تعدّي حد الائتمان (' + c.credit_limit + '). الرصيد الحالي ' + st.balance + '.');
  const v = splitVat(db, amount), due = addDays(day, customerTerms(db, customer));
  const lines = [{ account: '1305', debit: amount, party: customer, due, memo: String(ev.memo || 'فاتورة آجل').slice(0, 100) }, { account: '4104', credit: v.net, memo: 'مبيعات آجل' }];
  if (v.vat > 0) lines.push({ account: '2201', credit: v.vat, memo: 'ضريبة قيمة مضافة' });
  const r = postEntry(db, { day, memo: 'فاتورة آجل — ' + customer + (ev.ref ? ' (' + String(ev.ref).slice(0, 40) + ')' : ''), source: 'customer-invoice', eventId, branch, lines });
  return { ...r, balance_after: r2(st.balance + amount) };
}
function postCustomerReceipt(db, ev) {
  const eventId = evId(ev), customer = custName(ev.customer), day = needDay(ev);
  const amount = money(ev.amount);
  if (amount === null || amount <= 0) throw new Reject(400, 'المبلغ لازم يكون أكبر من صفر');
  const to = CUST_PAY_TO[String(ev.paid_to || 'cash')];
  if (!to) throw new Reject(400, 'طريقة التحصيل: نقدي أو بنك أو محفظة');
  const branch = ensureBranch(db, ev.branch);
  if (!branch) throw new Reject(400, 'اختار الفرع');
  if (db.prepare('SELECT 1 FROM journals WHERE event_id=?').get(eventId)) return { duplicate: true };
  const st = customerStatement(db, customer);
  if (amount > st.balance + 0.005) throw new Reject(422, 'المبلغ أكبر من المستحق على العميل (' + st.balance + '). مفيش تحصيل زيادة.');
  const ref = String(ev.ref || '').slice(0, 40);
  const r = postEntry(db, { day, memo: 'تحصيل من عميل — ' + customer + (ref ? ' (' + ref + ')' : ''), source: 'customer-receipt', eventId, branch,
    lines: [{ account: to, debit: amount, memo: customer }, { account: '1305', credit: amount, party: customer, memo: ref || 'تحصيل' }] });
  return { ...r, balance_after: r2(st.balance - amount) };
}
function chequeRow(db, id) {
  const c = db.prepare('SELECT * FROM cheques WHERE id=?').get(+id);
  if (!c || (SC() && c.branch !== SC())) throw new Reject(404, 'الشيك مش موجود');
  return c;
}
function registerCheque(db, ev) {
  const kind = ev.kind === 'issued' ? 'issued' : ev.kind === 'received' ? 'received' : null;
  if (!kind) throw new Reject(400, 'نوع الشيك: مستلم أو صادر');
  const eventId = evId(ev), day = needDay(ev), due = needDay(ev, 'due_day');
  const party = kind === 'received' ? custName(ev.party || ev.customer) : (String(ev.party || ev.vendor || '').trim().slice(0, 80) || (() => { throw new Reject(400, 'اسم المورد مطلوب'); })());
  const amount = money(ev.amount);
  if (amount === null || amount <= 0) throw new Reject(400, 'المبلغ لازم يكون أكبر من صفر');
  const no = String(ev.no || '').trim().slice(0, 30);
  if (!no) throw new Reject(400, 'رقم الشيك مطلوب');
  const bank = String(ev.bank || '').trim().slice(0, 60);
  const branch = ensureBranch(db, ev.branch);
  if (!branch) throw new Reject(400, 'اختار الفرع');
  if (due < day) throw new Reject(400, 'تاريخ استحقاق الشيك قبل تاريخ استلامه');
  if (db.prepare('SELECT 1 FROM cheques WHERE event_id=?').get(eventId)) return { duplicate: true };
  if (db.prepare("SELECT 1 FROM cheques WHERE kind=? AND no=? AND party=? AND bank=? AND status<>'cancelled'").get(kind, no, party, bank)) throw new Reject(409, 'الشيك ده متسجل قبل كده');
  let lines, bal;
  if (kind === 'received') {
    bal = customerStatement(db, party).balance;
    if (amount > bal + 0.005) throw new Reject(422, 'قيمة الشيك أكبر من المستحق على العميل (' + bal + ').');
    lines = [{ account: '1306', debit: amount, memo: 'شيك ' + no + ' — ' + party }, { account: '1305', credit: amount, party, memo: 'شيك ' + no }];
  } else {
    bal = vendorStatement(db, party).balance;
    if (amount > bal + 0.005) throw new Reject(422, 'قيمة الشيك أكبر من المستحق للمورد (' + bal + ').');
    lines = [{ account: '2101', debit: amount, party, memo: 'شيك ' + no }, { account: '2102', credit: amount, memo: 'شيك ' + no + ' — ' + party }];
  }
  const r = postEntry(db, { day, memo: (kind === 'received' ? 'شيك مستلم — ' : 'شيك صادر — ') + party + ' (' + no + ')', source: 'cheque', eventId, branch, lines });
  const ins = db.prepare('INSERT INTO cheques(event_id,kind,no,party,bank,amount,issue_day,due_day,status,branch,created,journal_no) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(eventId, kind, no, party, bank, amount, day, due, 'pending', branch, new Date().toISOString(), r.no || null);
  return { ...r, id: Number(ins.lastInsertRowid), status: 'pending' };
}
function settleCheque(db, id, ev) {
  const c = chequeRow(db, id);
  const action = String(ev.action || '');
  if (!['clear', 'bounce', 'cancel'].includes(action)) throw new Reject(400, 'الإجراء: صرف أو ارتداد أو إلغاء');
  if (c.status !== 'pending') throw new Reject(409, 'الشيك ده اتقفل قبل كده (' + c.status + ')');
  const day = needDay(ev);
  const evtId = 'chq-' + c.id + '-' + action;
  let lines, status, memo;
  if (c.kind === 'received') {
    if (action === 'cancel') throw new Reject(400, 'الشيك المستلم يا يتصرف يا يرتد');
    if (action === 'clear') {
      if (day < c.due_day) throw new Reject(409, 'معاد الشيك لسه ما جاش (' + c.due_day + ')');
      const to = CUST_PAY_TO[String(ev.deposit_to || 'bank')] === '1101' ? '1101' : '1110';
      lines = [{ account: to, debit: c.amount, memo: 'صرف شيك ' + c.no }, { account: '1306', credit: c.amount, memo: 'شيك ' + c.no }]; status = 'cleared'; memo = 'صرف شيك مستلم';
    } else {
      lines = [{ account: '1305', debit: c.amount, party: c.party, due: day, memo: 'شيك مرتد ' + c.no }, { account: '1306', credit: c.amount, memo: 'ارتداد شيك ' + c.no }]; status = 'bounced'; memo = 'ارتداد شيك مستلم';
    }
  } else {
    if (action === 'clear') {
      if (day < c.due_day) throw new Reject(409, 'معاد الشيك لسه ما جاش (' + c.due_day + ')');
      lines = [{ account: '2102', debit: c.amount, memo: 'صرف شيك ' + c.no }, { account: '1110', credit: c.amount, memo: 'شيك ' + c.no }]; status = 'cleared'; memo = 'صرف شيك صادر';
    } else {
      lines = [{ account: '2102', debit: c.amount, memo: 'إلغاء شيك ' + c.no }, { account: '2101', credit: c.amount, party: c.party, memo: 'شيك ' + c.no + (action === 'bounce' ? ' مرتجع' : ' ملغي') }]; status = action === 'bounce' ? 'bounced' : 'cancelled'; memo = 'إلغاء شيك صادر';
    }
  }
  const r = postEntry(db, { day, memo: memo + ' — ' + c.party + ' (' + c.no + ')', source: 'cheque', eventId: evtId, branch: c.branch, lines });
  db.prepare('UPDATE cheques SET status=?, settled_day=? WHERE id=?').run(status, day, c.id);
  return { ...r, status };
}
function listCheques(db, { status, kind } = {}) {
  const w = [], a = [];
  if (SC()) { w.push('branch=?'); a.push(SC()); }
  if (status) { w.push('status=?'); a.push(status); }
  if (kind) { w.push('kind=?'); a.push(kind); }
  return db.prepare('SELECT id,kind,no,party,bank,amount,issue_day,due_day,status,branch,settled_day,journal_no FROM cheques' + (w.length ? ' WHERE ' + w.join(' AND ') : '') + ' ORDER BY due_day, id LIMIT 500').all(...a);
}

function dailyDigest(db, day, realOnly) {
  const map = balances(db, { from: day, to: day, realOnly });
  const get = (code, normal) => {
    const b = map.get(code) || { dr: 0, cr: 0 };
    return normal === 'credit' ? r2(b.cr - b.dr) : r2(b.dr - b.cr);
  };
  const cash = r2(get('1101', 'debit') + get('1102', 'debit'));
  const vat = get('2201', 'credit');
  const sales = r2(['4101', '4102', '4103', '4104'].reduce((a, c) => a + get(c, 'credit'), 0)); // كارت مبيعات النهارده = إيراد الأصناف بس: الخدمة 4105 والتوصيل 4106 بنود لوحدها
  const expenses = r2(['5101', '5201', '5301', '5302', '5303', '5401', '5402', '5403', '5404', '5405', '5406', '5407', '5408', '5501', '5502', '5503', '5504', '5601', '5701'].reduce((a, c) => a + get(c, 'debit'), 0));
  return { day, cash_movement: cash, sales, expenses, vat_due: vat, profit: r2(sales - expenses) };
}

// ---------------------------------------------------------------------------
// auth
// ---------------------------------------------------------------------------
const sessions = new Map();
const fails = new Map();
const rl = new Map();
setInterval(() => { const t = Date.now(); for (const [k, v] of rl) if (t - v.t > 900_000) rl.delete(k); for (const [k, v] of fails) if (t - v.t > 900_000) fails.delete(k); }, 60_000).unref();

function hashPw(pw, salt = crypto.randomBytes(16).toString('hex')) {
  return salt + ':' + crypto.scryptSync(String(pw), salt, 32).toString('hex');
}
function checkPw(pw, stored) {
  const [salt, hex] = String(stored || 'x:00').split(':');
  const a = crypto.scryptSync(String(pw), salt || 'x', 32);
  const b = Buffer.from(hex || '00', 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const sha = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');
let OWNER_HASH = process.env.ACC_OWNER_PASSWORD ? hashPw(process.env.ACC_OWNER_PASSWORD) : ''; // v3.8: من غير ACC_OWNER_PASSWORD مفيش كلمة سر خالص — المالك بيكتبها من شاشة أول تشغيل
// v3.8: شاشة أول تشغيل — الحالة بتتحسب مع كل طلب، والإعداد من نفس الجهاز بس
const kvSetting = (db, k) => { const r = db.prepare('SELECT v FROM settings WHERE k=?').get(k); return r && r.v; };
const isLoopback = (req) => { const a = String((req.socket && req.socket.remoteAddress) || ''); return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1'; };
const needsSetup = (db) => !process.env.ACC_OWNER_PASSWORD && !OWNER_HASH && !kvSetting(db, 'owner_pw_set');
const cookieOf = (req) => ((req.headers.cookie || '').match(/(?:^|;\s*)acc=([a-f0-9]{64})(?=;|\s|$)/) || [])[1];

// ---- roles and permissions (top management grants them; enforced on the server) ----
const ROLE_LIST = { top: 'الإدارة العليا', financial_manager: 'مدير مالي', accountant: 'محاسب' };
const PERM_LIST = { view: 'عرض الدفتر والحسابات', reports_view: 'التقارير المالية', audit_view: 'سجل المراجعة', post: 'تسجيل قيود ومصروفات', reverse: 'عكس قيد', vendors: 'الموردين', close_period: 'إقفال الفترات', settings: 'إعدادات الدفتر', branches: 'إضافة وإقفال الفروع',
  staff_view: 'قسم الموظفين (مرتبات وسلف)', dayclose_view: 'إقفالات اليوم', settings_view: 'عرض الإعدادات', vendors_view: 'عرض الموردين' };
const ROLE_DEFAULT_PERMS = {
  financial_manager: ['view', 'reports_view', 'audit_view', 'post', 'reverse', 'vendors', 'close_period', 'settings', 'staff_view', 'dayclose_view', 'settings_view', 'vendors_view'],
  accountant: ['view', 'reports_view', 'post', 'vendors', 'staff_view', 'dayclose_view', 'vendors_view'],
};
function seedRolePerms(db) {
  // one-time split of the read permission: roles that already hold `view` keep the new read permissions, each can be revoked from the roles screen
  if (!db.prepare("SELECT 1 FROM settings WHERE k='perm_split_v1'").get() && db.prepare('SELECT COUNT(*) c FROM role_perms').get().c) {
    for (const { role } of db.prepare("SELECT role FROM role_perms WHERE perm='view'").all()) for (const pm of ['staff_view', 'dayclose_view', 'settings_view', 'vendors_view']) db.prepare('INSERT OR IGNORE INTO role_perms(role,perm) VALUES(?,?)').run(role, pm);
    db.prepare("INSERT OR REPLACE INTO settings(k,v) VALUES('perm_split_v1','1')").run();
  }
  if (db.prepare('SELECT COUNT(*) c FROM role_perms').get().c) return;
  const ins = db.prepare('INSERT OR IGNORE INTO role_perms(role,perm) VALUES(?,?)');
  for (const [r, ps] of Object.entries(ROLE_DEFAULT_PERMS)) for (const pm of ps) ins.run(r, pm);
}
function permsOf(db, role) {
  if (role === 'top') return Object.keys(PERM_LIST); // top management always holds everything
  return db.prepare('SELECT perm FROM role_perms WHERE role=?').all(role).map(r => r.perm);
}
// which permission a request needs (null = any signed-in user with the base "view" permission)
function neededPerm(method, p) {
  if (/^\/api\/(users|roles|backup)/.test(p)) return 'top';
  if (/^\/api\/link\/(pending|cancel)$/.test(p)) return 'top';
  if (p === '/api/readiness') return 'top';
  if (method === 'GET') {
    if (p === '/api/audit') return 'audit_view';
    if (p.startsWith('/api/reports/')) return 'reports_view';
    if (p === '/api/me' || p === '/api/assistant') return null;
    if (p === '/api/staff' || p === '/api/staff/movements') return 'staff_view';
    if (p === '/api/day-closes') return 'dayclose_view';
    if (p === '/api/settings' || p === '/api/security-settings') return 'settings_view';
    if (p === '/api/vendors' || p === '/api/vendor-statement' || p === '/api/customers' || p === '/api/customer-statement' || p === '/api/cheques') return 'vendors_view';
    return 'view';
  }
  if (p === '/api/assistant') return null;
  if (/^\/api\/journal\/\d+\/reverse$/.test(p)) return 'reverse';
  if (p === '/api/journal' || p === '/api/vouchers' || p === '/api/expense' || p === '/api/vendor-payment' || p === '/api/salary-payment' || p === '/api/customer-invoice' || p === '/api/customer-receipt' || p === '/api/cheques' || /^\/api\/cheques\/\d+\/settle$/.test(p)) return 'post';
  if (p === '/api/settings' || p === '/api/security-settings') return 'settings';
  if (p === '/api/periods') return 'close_period';
  if (p === '/api/branches') return 'branches';
  if (p === '/api/vendors' || p === '/api/customers') return 'vendors';
  return 'top'; // anything new and unknown is top management only
}
const USERNAME_RE = /^[a-z0-9._-]{3,30}$/;

function currentUser(db, req) {
  const token = cookieOf(req);
  if (!token) return null;
  const s = sessions.get(token);
  if (!s || s.exp < Date.now()) { sessions.delete(token); return null; }
  return s;
}

function rateLimit(req, res, key, max, windowMs) {
  const id = key + '|' + (req.socket.remoteAddress || '');
  const now = Date.now();
  let e = rl.get(id);
  if (!e || now - e.t > windowMs) { e = { n: 0, t: now }; rl.set(id, e); }
  e.n++;
  if (e.n > max) {
    res.writeHead(429, { 'content-type': 'application/json;charset=utf-8', 'retry-after': String(Math.ceil(windowMs / 1000)) });
    res.end(JSON.stringify({ error: 'محاولات كتير، استنى شوية' }));
    return false;
  }
  return true;
}

function keySource(db, key) {
  if (!key) return null;
  const h = sha(key);
  const rows = db.prepare('SELECT source,hash FROM api_keys WHERE active=1').all();
  for (const r of rows) if (r.hash === h) return r.source;
  if (process.env.ACC_FEED_KEY && key === process.env.ACC_FEED_KEY) return 'shared';
  // branch keys: ACC_KEY_BRANCH_B1, ACC_KEY_BRANCH_B4 ... a key like that can only post entries for its own branch
  for (const sl of ['b1', 'b2', 'b3', 'b4']) {
    const bk = process.env['ACC_KEY_BRANCH_' + sl.toUpperCase().replace('-', '_')];
    if (bk && bk.length >= 24 && key === bk) return 'branch@' + sl;
  }
  return null;
}

// ---- ربط التطبيقات (demo-link-v1): التطبيق بيولّد المفتاح ويرجّعه مرة واحدة؛ من نفس الجهاز مباشر، ومن غيره بكود 6 أرقام ----
const LINK_APP = 'demo-accounts', LINK_NAME = 'الحسابات';
const linkLocal = (ip) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(String(ip || ''));
const linkFails = new Map();
const linkBlocked = (ip) => { const f = linkFails.get(ip); return !!f && f.n >= 5 && Date.now() - f.t < 600000; };
const linkFail = (ip) => { const f = linkFails.get(ip); if (!f || Date.now() - f.t > 600000) linkFails.set(ip, { n: 1, t: Date.now() }); else f.n++; };
const linkGuard = require('../../shared/link-guard.cjs'); // v3.52: هوية الربط من الجلسة/الخدمة، مش من جسم الطلب
const appRole = require('../../shared/role-map.cjs'); // v3.52: خريطة الأدوار الموحّدة
const linkClient = (v) => String(v || 'owner').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 20) || 'owner';
const linkIssue = (db, client) => { // المفتاح بيتخزن هاش بس (نفس جدول مفاتيح التطبيقات) وبيترجع مرة واحدة
  const k = crypto.randomBytes(32).toString('hex');
  db.prepare("INSERT INTO api_keys (source, hash, created, active) VALUES (?,?,?,1) ON CONFLICT(source) DO UPDATE SET hash=excluded.hash, active=1, created=excluded.created").run(client, sha(k), new Date().toISOString());
  return k;
};

// ---------------------------------------------------------------------------
// Fixed assets and monthly depreciation (الأصول الثابتة والإهلاك)
// Straight line, monthly, idempotent per asset per month. The register never books
// the purchase itself; the accountant books that (expense or journal entry).
// ---------------------------------------------------------------------------
const ASSET_ACCOUNTS = ['1401', '1402', '1403'];
function assetRow(db, id) {
  const a = db.prepare('SELECT * FROM assets WHERE id=?').get(+id);
  if (!a) throw new Reject(404, 'الأصل مش موجود');
  if (SC() && a.branch !== SC()) throw new Reject(404, 'الأصل مش موجود');
  return a;
}
function assetAccum(db, id) {
  return r2((db.prepare('SELECT COALESCE(SUM(amount),0) AS t FROM asset_depreciation WHERE asset_id=?').get(+id) || {}).t || 0);
}
function assetsList(db, { branch } = {}) {
  const rows = SC() ? db.prepare('SELECT * FROM assets WHERE branch=? ORDER BY id').all(SC())
    : branch ? db.prepare('SELECT * FROM assets WHERE branch=? ORDER BY id').all(branch)
      : db.prepare('SELECT * FROM assets ORDER BY id').all();
  return rows.map((a) => {
    const accum = assetAccum(db, a.id);
    return { ...a, accum, book: r2(a.cost - accum), monthly: r2((a.cost - (a.salvage || 0)) / a.life_months) };
  });
}
function postAsset(db, ev) {
  const code = String(ev.code || '').trim().slice(0, 30);
  if (!code) throw new Reject(400, 'كود الأصل مطلوب');
  const name = String(ev.name_ar || '').trim().slice(0, 80);
  if (!name) throw new Reject(400, 'اسم الأصل مطلوب');
  const account = String(ev.account || '1401');
  if (!ASSET_ACCOUNTS.includes(account) || !ACCOUNT[account] || ACCOUNT[account].group) throw new Reject(400, 'حساب الأصل لازم يكون 1401 أو 1402 أو 1403');
  const cost = money(ev.cost);
  if (cost === null || cost <= 0) throw new Reject(400, 'تكلفة الأصل لازم تكون أكبر من صفر');
  const salvage = ev.salvage == null || ev.salvage === '' ? 0 : money(ev.salvage);
  if (salvage === null || salvage < 0) throw new Reject(400, 'القيمة التخريدية غير صالحة');
  if (salvage >= cost) throw new Reject(400, 'القيمة التخريدية لازم تكون أقل من التكلفة');
  const life = Math.round(Number(ev.life_months));
  if (!(life >= 1 && life <= 600)) throw new Reject(400, 'العمر الافتراضي بالشهور لازم يكون بين 1 و 600');
  const start = String(ev.start_day || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) throw new Reject(400, 'تاريخ التشغيل لازم يكون YYYY-MM-DD');
  const branch = String(ev.branch || SC() || '').trim();
  if (!branch) throw new Reject(400, 'اختار الفرع');
  ensureBranch(db, branch);
  if (db.prepare('SELECT 1 FROM assets WHERE code=?').get(code)) throw new Reject(409, 'الكود ده متسجل قبل كده');
  // where the money came from; 'none' keeps the register only (the purchase was booked elsewhere)
  const paidFrom = String(ev.paid_from || '1101').trim();
  if (paidFrom !== 'none' && !['1101', '1110', '1120', '2101'].includes(paidFrom)) throw new Reject(400, 'مصدر الدفع: خزنة أو بنك أو محفظة أو موردين');
  const r = db.prepare(`INSERT INTO assets(code,name_ar,name_en,account,branch,cost,salvage,life_months,start_day,created)
    VALUES(?,?,?,?,?,?,?,?,?,?)`).run(code, name, String(ev.name_en || '').trim().slice(0, 80) || null, account, branch, cost, salvage, life, start, new Date().toISOString());
  let journal = null;
  if (paidFrom !== 'none') {
    journal = postEntry(db, { day: start, memo: 'شراء أصل — ' + name, source: 'asset', eventId: 'asset-' + code, who: ev.who || 'system', branch,
      lines: [{ account, debit: cost, branch, memo: name }, { account: paidFrom, credit: cost, branch, memo: name }] });
  }
  return { ok: true, id: r.lastInsertRowid, monthly: r2((cost - salvage) / life), journal };
}
function monthEnd(ym) {
  const [y, m] = String(ym).split('-').map(Number);
  if (!y || !m || m < 1 || m > 12) throw new Reject(400, 'الشهر لازم يكون YYYY-MM');
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}
function runDepreciation(db, { ym, who } = {}) {
  const month = String(ym || '').slice(0, 7);
  const day = monthEnd(month);
  const period = db.prepare('SELECT status FROM periods WHERE ym=?').get(month);
  if (period && period.status === 'closed') throw new Reject(409, 'الشهر ' + month + ' مقفول. افتحه قبل الإهلاك.');
  const rows = SC() ? db.prepare('SELECT * FROM assets WHERE active=1 AND branch=? ORDER BY id').all(SC())
    : db.prepare('SELECT * FROM assets WHERE active=1 ORDER BY id').all();
  const done = [];
  for (const a of rows) {
    if (String(a.start_day).slice(0, 7) > month) continue;
    if (a.disposed_day && String(a.disposed_day).slice(0, 7) < month) continue;
    const monthly = r2((a.cost - (a.salvage || 0)) / a.life_months);
    if (!(monthly > 0)) continue;
    const accum = assetAccum(db, a.id);
    const room = r2(a.cost - (a.salvage || 0) - accum);
    if (room <= 0.005) continue;
    if (db.prepare('SELECT 1 FROM asset_depreciation WHERE asset_id=? AND ym=?').get(a.id, month)) continue;
    const amount = r2(Math.min(monthly, room));
    const res = postEntry(db, {
      day, memo: 'إهلاك ' + a.name_ar + ' — ' + month, source: 'depreciation', eventId: 'dep-' + a.id + '-' + month, who: who || 'system', branch: a.branch,
      lines: [{ account: '5601', debit: amount, branch: a.branch, memo: a.name_ar }, { account: '1409', credit: amount, branch: a.branch, memo: a.name_ar }],
    });
    db.prepare('INSERT OR IGNORE INTO asset_depreciation(asset_id, ym, amount, journal_id) VALUES(?,?,?,?)').run(a.id, month, amount, res.id || null);
    done.push({ asset_id: a.id, code: a.code, amount, duplicate: !!res.duplicate });
  }
  return { ok: true, ym: month, assets: done.length, total: r2(done.reduce((t, d) => t + d.amount, 0)), done };
}
function disposeAsset(db, { id, day, proceeds, who } = {}) {
  const a = assetRow(db, id);
  if (a.disposed_day) throw new Reject(409, 'الأصل ده خرج من السجل قبل كده');
  const d = String(day || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Reject(400, 'تاريخ الاستبعاد لازم يكون YYYY-MM-DD');
  const price = proceeds == null || proceeds === '' ? 0 : money(proceeds);
  if (price === null || price < 0) throw new Reject(400, 'قيمة البيع غير صالحة');
  const accum = assetAccum(db, a.id);
  const book = r2(a.cost - accum);
  const diff = r2(price - book);
  const lines = [];
  if (price > 0) lines.push({ account: '1101', debit: price, branch: a.branch, memo: 'بيع أصل ' + a.name_ar });
  if (accum > 0) lines.push({ account: '1409', debit: accum, branch: a.branch, memo: 'إهلاك متراكم ' + a.name_ar });
  lines.push({ account: a.account, credit: r2(a.cost), branch: a.branch, memo: 'استبعاد ' + a.name_ar });
  if (diff > 0) lines.push({ account: '4601', credit: diff, branch: a.branch, memo: 'فرق بيع ' + a.name_ar });
  if (diff < 0) lines.push({ account: '5702', debit: r2(-diff), branch: a.branch, memo: 'خسارة بيع ' + a.name_ar });
  const res = postEntry(db, { day: d, memo: 'استبعاد أصل — ' + a.name_ar, source: 'asset-disposal', eventId: 'dispose-' + a.id, who: who || 'system', branch: a.branch, lines });
  db.prepare('UPDATE assets SET disposed_day=?, proceeds=?, active=0 WHERE id=?').run(d, price, a.id);
  return { ok: true, ...res, book, accum, proceeds: price, gain: diff > 0 ? diff : 0, loss: diff < 0 ? r2(-diff) : 0 };
}

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------
const SEC = {
  'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
};
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new Reject(413, 'الطلب أكبر من المسموح')); try { req.pause(); } catch (e) { req.destroy(); } return; }
      chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch { reject(new Reject(400, 'JSON غير صالح')); }
    });
    req.on('error', reject);
  });
}

function createServer(db) {
  return http.createServer(async (req, res) => {
    if (require('../../shared/csrf-guard.cjs').checkWrite(req, res)) return; // v2.72: CSRF
    // v2.51: بوابة الجلسة الموحّدة
    if (!require('../../shared/sso-app.cjs').gate(req, res, 'accounts')) return;
    if (!['GET','HEAD','POST','PUT','PATCH','DELETE','OPTIONS'].includes(req.method)) { res.writeHead(405, { allow: 'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS' }); return res.end(); }
    const u = new URL(req.url, 'http://x');
    const p = decodeURIComponent(u.pathname);
    const send = (code, obj) => {
      const body = Buffer.from(JSON.stringify(obj));
      res.writeHead(code, { ...SEC, 'content-type': 'application/json;charset=utf-8', 'cache-control': 'no-store' });
      res.end(body);
    };
    const audit = (who, action, detail) => db.prepare('INSERT INTO audit(ts,who,action,detail,ip) VALUES(?,?,?,?,?)')
      .run(new Date().toISOString(), who || '-', action, String(detail || '').slice(0, 300), req.socket.remoteAddress || '-');

    try {
      if (!rateLimit(req, res, 'all', 3000, 60_000)) return;

      // ---------- v3.8: أول تشغيل — شاشة اختيار كلمة السر، من نفس الجهاز بس ----------
      if (p === '/api/setup/status' && req.method === 'GET') {
        if (!isLoopback(req)) return send(403, { error: 'setup_local_only' });
        return send(200, { ok: true, needs_setup: needsSetup(db) });
      }
      if (p === '/api/setup/password' && req.method === 'POST') {
        if (!isLoopback(req)) return send(403, { error: 'setup_local_only' }); // مفيش حد على الشبكة يبقى مالك
        if (!needsSetup(db)) return send(409, { error: 'الإعداد خلص خلاص' });
        const b = await readBody(req) || {};
        const pw = String(b.password || ''), cf = String(b.confirm === undefined ? b.password : b.confirm);
        if (pw.length < 8) return send(400, { error: 'كلمة السر لازم 8 حروف أو أرقام على الأقل', field: 'password' });
        if (pw !== cf) return send(400, { error: 'التأكيد مش مطابق لكلمة السر', field: 'confirm' });
        if (['owner123', '12345678', 'password', '123456789', 'admin123'].includes(pw.toLowerCase())) return send(400, { error: 'كلمة السر دي معروفة وسهلة — اختار غيرها', field: 'password' });
        const h = hashPw(pw); let claimed = false;
        try { db.exec('BEGIN IMMEDIATE'); db.prepare("INSERT INTO settings(k,v) VALUES('owner_pw_set','1')").run(); db.prepare("INSERT OR REPLACE INTO settings(k,v) VALUES('owner_pass_hash',?)").run(h); db.exec('COMMIT'); claimed = true; } catch (e) { try { db.exec('ROLLBACK'); } catch (e2) {} }
        if (!claimed) return send(409, { error: 'الإعداد خلص خلاص' }); // ذرية: واحد بس ينجح
        OWNER_HASH = h;
        audit('owner', 'setup_password', 'كلمة السر اتظبطت من شاشة أول تشغيل');
        const token = crypto.randomBytes(32).toString('hex');
        sessions.set(token, { exp: Date.now() + secSetting(db, 'session_hours') * 3600_000, who: 'owner', role: 'top', branch: null });
        res.writeHead(200, { ...SEC, 'content-type': 'application/json;charset=utf-8', 'set-cookie': `acc=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${secSetting(db, 'session_hours') * 3600}` + (secureCookieFor(req) ? '; Secure' : '') });
        return res.end('{"ok":1}');
      }
      if (needsSetup(db)) {
        if (!isLoopback(req)) { // fail closed: مفيش حد على الشبكة يشوف أو يستخدم شاشة الإعداد
          if (p.startsWith('/api/')) return send(403, { error: 'setup_local_only' });
          res.writeHead(403, { ...SEC, 'content-type': 'text/html;charset=utf-8' });
          return res.end('<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><title>التطبيق لسه مش مهيأ</title><body style="font-family:sans-serif;padding:40px;text-align:center"><h2>التطبيق لسه مش مهيأ</h2><p>الإعداد الأولي بيتعمل من نفس الجهاز اللي عليه التطبيق.</p></body></html>');
        }
        if (p.startsWith('/api/')) return send(409, { error: 'setup_required' });
        if (p === '/' || p === '/index.html') { res.writeHead(302, { ...SEC, location: '/setup.html' }); return res.end(); }
      }
      if ((p === '/setup.html' || p === '/setup.js') && !isLoopback(req)) return send(403, { error: 'setup_local_only' });

      // ---------- feeds (machine to machine, key auth, no session) ----------
      if (p.startsWith('/api/feed/')) {
        if (req.method !== 'GET') return send(405, { error: 'method not allowed' });
        if (!rateLimit(req, res, 'feedread', 120, 60_000)) return;
        { const ks0 = keySource(db, req.headers['x-fh-key'] || req.headers['x-api-key']); if (!ks0) return send(401, { error: 'unauthorized' }); if (ks0.startsWith('branch@')) return send(403, { error: 'branch keys can only post their own branch events' }); }
        const day = (v, d) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? v : d);
        const today = todayCairo();
        if (p === '/api/feed/summary') return send(200, feedSummary(db, today, /^(b1|b2|b3|b4)$/.test(u.searchParams.get('branch') || '') ? u.searchParams.get('branch') : ''));
        if (p === '/api/feed/movements') return send(200, feedMovements(db, day(u.searchParams.get('from'), today.slice(0, 8) + '01'), day(u.searchParams.get('to'), today)));
        if (p === '/api/feed/expenses') return send(200, feedExpenses(db, day(u.searchParams.get('from'), today.slice(0, 8) + '01'), day(u.searchParams.get('to'), today), u.searchParams.get('branch') || ''));
        // v3.81: مطابقة — إيصال استلام لكل حدث بيع، بالمعرّف والمبلغ. الكاشير بيسأل بيها
        // عشان يعرف الحدث اللي اتبعت ومارجعش، وقيمته كام. قراءة فقط.
        if (p === '/api/feed/ack') {
          const d = day(u.searchParams.get('day'), todayCairo());
          const br = /^(b1|b2|b3|b4)$/.test(u.searchParams.get('branch') || '') ? u.searchParams.get('branch') : '';
          const rows = db.prepare(`SELECT j.event_id e, COALESCE(SUM(l.debit),0) d FROM journals j JOIN lines l ON l.journal_id=j.id
            WHERE j.day=? AND j.source='cashier' AND j.event_id LIKE 'cashier-%'${br ? ' AND l.branch=?' : ''} GROUP BY j.event_id`)
            .all(...(br ? [d, br] : [d]));
          return send(200, { app: 'accounts', day: d, branch: br || null, count: rows.length, total: r2(rows.reduce((a, x) => a + x.d, 0)), rows: rows.map(x => ({ event_id: x.e, amount: r2(x.d) })), at: new Date().toISOString() });
        }
        return send(404, { error: 'unknown feed' });
      }
      if (p === '/api/events/branch') { // branch master (cashier) -> signed event: add / close / reopen. HMAC with BRANCH_SYNC_SECRET, no session.
        if (req.method !== 'POST') return send(405, { error: 'method not allowed' });
        if (!rateLimit(req, res, 'feed', 240, 60_000)) return;
        const body = await readBody(req), secret = process.env.BRANCH_SYNC_SECRET || '', ts = Number(req.headers['x-fh-ts']);
        const slug = String((body && body.slug) || ''), action = String((body && body.action) || '');
        const want = secret.length >= 16 ? crypto.createHmac('sha256', secret).update(`${ts}.${action}.${slug}.${(body && body.name_ar) || ''}`).digest('hex') : '';
        const got = String(req.headers['x-fh-sig'] || '');
        if (!want || got.length !== want.length || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want)) || Math.abs(Date.now() - ts) > 300000 || Number(body.ts) !== ts) return send(401, { error: 'unauthorized' });
        if (!/^[a-z][a-z0-9-]{1,29}$/.test(slug) || !['create', 'close', 'reopen'].includes(action)) return send(400, { error: 'bad branch event' });
        ensureBranch(db, slug, String(body.name_ar || slug).slice(0, 60));
        if (action !== 'create') db.prepare('UPDATE branches SET active=? WHERE slug=?').run(action === 'reopen' ? 1 : 0, slug);
        audit('branch-master', 'branch_' + action, slug); return send(200, { ok: true });
      }
      // v3.78: فحص قراءة للتقرير — بوابة التسليم بتقارن الربح بالإيراد من غير جلسة مستخدم.
      // نفس دالة incomeStatement اللي الشاشة بتقرا منها، فمفيش تعريف تاني للقاعدة.
      if (p === '/api/report-check' && req.method === 'GET') {
        const key = req.headers['x-fh-key'] || req.headers['x-api-key'];
        if (!keySource(db, key)) return send(401, { error: 'unauthorized' });
        const dq = String(u.searchParams.get('day') || todayCairo()).slice(0, 10);
        const d0 = /^\d{4}-\d{2}-\d{2}$/.test(dq) ? dq : todayCairo();
        const st = incomeStatement(db, { from: d0.slice(0, 8) + '01', to: d0, realOnly: u.searchParams.get('real') === '1' });
        return send(200, { day: d0, month_from: d0.slice(0, 8) + '01', ...st });
      }
      if (p.startsWith('/api/events/')) {
        if (req.method !== 'POST') return send(405, { error: 'method not allowed' });
        // load finding: 240/min per IP would throttle a rush (one cashier server pushes every sale). Key-authenticated pushes get 1500/min; wrong keys stay at 30/min.
        if (!rateLimit(req, res, 'feed', 1500, 60_000)) return;
        const key = req.headers['x-fh-key'] || req.headers['x-api-key'];
        const source = keySource(db, key);
        if (!source) { if (!rateLimit(req, res, 'feedbad', 30, 60_000)) return; return send(401, { error: 'unauthorized' }); }
        const body = await readBody(req);
        if (source.startsWith('branch@') && String(body && body.branch) !== source.slice(7)) return send(403, { error: 'this key belongs to branch ' + source.slice(7) + ' only' });
        const handlers = {
          '/api/events/sale': postSale,
          '/api/events/purchase': postPurchase,
          '/api/events/payroll': postPayroll,
          '/api/events/staff-advance': postStaffAdvance,
          '/api/events/staff-detail': postStaffDetail,
          '/api/events/salary-payment': postSalaryPayment,
          '/api/events/expense': postExpense,
          '/api/events/customer-receipt': postCustomerReceipt,
          '/api/events/day-close': postDayClose,
          '/api/events/day-close-reopen': postDayCloseReopen,
          '/api/events/wh-day-close': postWhDayClose,
          '/api/events/settlement': postSettlement,
          '/api/events/stock': postStock,
          '/api/events/transfer': postTransfer,
          '/api/events/loan-charge': postLoanCharge,
          '/api/events/transfer-release': postTransferRelease,
        };
        const fn = handlers[p];
        if (!fn) return send(404, { error: 'unknown event' });
        const out = fn(db, body);
        db.prepare('INSERT OR IGNORE INTO events(event_id,kind,ts,fingerprint) VALUES(?,?,?,?)')
          .run(String(body.event_id || ''), p, new Date().toISOString(), sha(JSON.stringify(body)).slice(0, 16));
        return send(200, { ok: true, ...out });
      }

      // ---------- session auth ----------
      // v2.51: دخول موحّد من الهب
      if (p === '/api/sso' && req.method === 'POST') {
        const ss = req.sso;
        if (!ss) return send(401, { error: 'login_required' });
        const uname = String(ss.u || '').toLowerCase();
        const wantRole = appRole('accounts', ss.r); // v3.52: خريطة واحدة — admin مبقاش top
        let row = db.prepare('SELECT * FROM users WHERE username=?').get(uname);
        if (!row) {
          const role = wantRole;
          db.prepare('INSERT INTO users(username,name,role,pw_hash,active) VALUES(?,?,?,?,1)').run(uname, String(ss.n || uname), role, 'sso$' + crypto.randomBytes(20).toString('hex'));
          row = db.prepare('SELECT * FROM users WHERE username=?').get(uname);
          audit(uname, 'sso_provision', role);
        } else if (!row.active) { audit(uname, 'sso_suspended', row.role); return send(403, { error: 'الحساب موقوف في الحسابات — الإدارة هي اللي ترجّعه' }); }
        else if (String(row.pw_hash || '').startsWith('sso$') && row.role !== wantRole) { db.prepare('UPDATE users SET role=? WHERE id=?').run(wantRole, row.id); row.role = wantRole; audit(uname, 'sso_sync_role', wantRole); }
        // v2.58: الفرع بييجي من الهوية — الحساب اللي ليه فرع واحد بيتقفل عليه، وأي حد تاني زي ما هو
        let ssoBranch = null;
        try {
          let raw = ss.br;
          if (typeof raw === 'string') { try { raw = JSON.parse(raw); } catch (e) { raw = raw.split(','); } }
          if (Array.isArray(raw) && raw.length === 1) {
            const k = String(raw[0]).trim();
            // v2.61: الفرع اللي جاي من الهوية بيتسجل في جدول فروع الحسابات الأول (بالاسم العربي)،
            // وإلا الجدول يفضل فاضي وشريحة الفرع تفضل "كل الفروع"
            try { ensureBranch(db, k); } catch (e) {}
            const hit = db.prepare('SELECT slug FROM branches WHERE slug=? OR name_ar=?').get(k, k);
            if (hit && hit.slug) ssoBranch = hit.slug;
          }
          if (ssoBranch && row.role !== 'top' && !row.branch) {
            db.prepare('UPDATE users SET branch=? WHERE id=?').run(ssoBranch, row.id);
            row = db.prepare('SELECT * FROM users WHERE id=?').get(row.id);
          }
        } catch (e) { /* لو الفروع مش متاحة، الحساب يفضل زي ما هو */ }
        const sessBranch = row.role === 'top' ? null : (row.branch || null);
        const token = crypto.randomBytes(32).toString('hex');
        sessions.set(token, { exp: Date.now() + secSetting(db, 'session_hours') * 3600_000, who: row.username, role: row.role, branch: sessBranch });
        res.writeHead(200, { ...SEC, 'content-type': 'application/json;charset=utf-8', 'set-cookie': `acc=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${secSetting(db, 'session_hours') * 3600}` + (secureCookieFor(req) ? '; Secure' : '') });
        return res.end('{"ok":1}');
      }
      if (p === '/api/login' && req.method === 'POST') {
        if (!rateLimit(req, res, 'login', 8, 10 * 60_000)) return;
        const ip = req.socket.remoteAddress || '-';
        const f = fails.get(ip) || { n: 0, t: Date.now() };
        const LOCK_MIN = secSetting(db, 'login_lock_min'), MAX_FAILS = secSetting(db, 'login_max_fails');
        if (Date.now() - f.t > LOCK_MIN * 60_000) { f.n = 0; f.t = Date.now(); }
        if (f.n >= MAX_FAILS) return send(429, { error: 'محاولات كتير. استنى ' + LOCK_MIN + ' دقايق.' });
        // failures from every address together, counted from the audit table: survives a restart and stops password guessing spread over many IPs
        if (db.prepare("SELECT COUNT(*) n FROM audit WHERE action='login_failed' AND ts>?").get(new Date(Date.now() - 15 * 60_000).toISOString()).n >= 60) return send(429, { error: 'محاولات كتير. استنى شوية.' });
        const body = await readBody(req);
        const uname = String(body.username || '').trim().toLowerCase();
        let who = 'owner', role = 'top', ok, ubranch = null;
        if (uname && uname !== 'owner') {
          const urow = db.prepare('SELECT * FROM users WHERE username=? AND active=1').get(uname);
          ok = checkPw(String(body.password || ''), urow ? urow.pw_hash : OWNER_HASH) && !!urow; // same scrypt cost whether the user exists or not
          if (ok) { who = urow.username; role = urow.role; ubranch = role === 'top' ? null : (urow.branch || null); }
        } else ok = checkPw(String(body.password || ''), OWNER_HASH);
        if (!ok) {
          f.n++; fails.set(ip, f);
          audit('-', 'login_failed', ip);
          return send(401, { error: 'اسم المستخدم أو كلمة المرور غلط' });
        }
        fails.delete(ip);
        const token = crypto.randomBytes(32).toString('hex');
        sessions.set(token, { exp: Date.now() + secSetting(db, 'session_hours') * 3600_000, who, role, branch: ubranch });
        audit(who, 'login', ip);
        res.writeHead(200, {
          ...SEC, 'content-type': 'application/json;charset=utf-8',
          'set-cookie': `acc=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${secSetting(db, 'session_hours') * 3600}` + (secureCookieFor(req) ? '; Secure' : ''),
        });
        return res.end(JSON.stringify({ ok: true }));
      }

      if (p === '/api/logout') {
        const t = cookieOf(req);
        if (t) sessions.delete(t);
        // v3.91: خروج كامل — إلغاء جلسة الدخول الموحّد على السيرفر + مسح كل كوكيز المنظومة
        let _ck = ['acc=; HttpOnly; Path=/; Max-Age=0'];
        try { _ck = (await require('../../shared/logout.cjs').revoke(req)).cookies; } catch (e) {}
        res.writeHead(200, { ...SEC, 'content-type': 'application/json', 'set-cookie': _ck });
        return res.end('{"ok":true}');
      }

      // v3.68: عقد خدمة — عدّاد الفشل (الهب بيسأل بمفتاح الخدمة)
      if (p === '/api/failures') {
        const _svcOk = (() => { const s = String(req.headers['x-fh-service'] || ''); const k = String(process.env.FH_SESSION_KEY || ''); try { return !!s && k.length > 0 && s.length === k.length && require('crypto').timingSafeEqual(Buffer.from(s), Buffer.from(k)); } catch (e) { return false; } })();
        res.writeHead(_svcOk ? 200 : 401, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
        return res.end(JSON.stringify(_svcOk ? require('../../shared/failures.cjs').health(60) : { error: 'login required' }));
      }
      if (p === '/api/health') return send(200, Object.assign({ ok: true, app_version: VERSION, started: STARTED, uptime_s: Math.round((Date.now() - Date.parse(STARTED)) / 1000) }, BUILD_ID_JSON));
      // v3.81: جاهزية بتفصيل
      if (p === '/api/ready') {
        const checks = [];
        let d = null;
        try { d = openDb(); const r = d.prepare('SELECT 1 AS x').get(); checks.push({ name: 'db_read', ok: !!r && r.x === 1, detail: 'select 1' }); }
        catch (e) { checks.push({ name: 'db_read', ok: false, detail: String(e && e.message || e).slice(0, 90) }); }
        try { const v = d ? M.currentVersion(d, 'accounts') : null; checks.push({ name: 'migrations', ok: v != null && v >= 1, detail: v == null ? 'مفيش قاعدة' : ('schema_migrations v' + v) }); }
        catch (e) { checks.push({ name: 'migrations', ok: false, detail: 'تعذّر قراءة schema_migrations' }); }
        try { if (d) d.close(); } catch (e) { /* الاتصال بيتقفل مع الطلب */ }
        const body = hr.ready('accounts', checks);
        return send(body.ok ? 200 : 503, body);
      }
      if (p === '/api/demo/status' && req.method === 'GET') return send(200, fhDemoStatus());

      // ---------- ربط التطبيقات (demo-link-v1) ----------
      if (p === '/api/link/identity' && req.method === 'GET') return send(200, { app: LINK_APP, name_ar: LINK_NAME, version: VERSION, port: PORT, contract: 'demo-link-v1' });
      if (p === '/api/link/revoke' && req.method === 'POST') {
        const got = String(req.headers['x-fh-key'] || ''), h = got ? sha(got) : '';
        const row = h ? db.prepare('SELECT source FROM api_keys WHERE active=1 AND hash=?').get(h) : null;
        if (!row) return send(401, { error: 'unauthorized' });
        db.prepare('UPDATE api_keys SET active = 0 WHERE source = ?').run(row.source);
        audit('ربط التطبيقات', 'link_disconnect', row.source + ' — المفتاح اتلغى من التطبيق');
        return send(200, { ok: 1, revoked: row.source });
      }

      if (p.startsWith('/api/')) {
        // v3.52: مسارات الربط جوه بوابة الـ API، وبصلاحية عليا موثوقة (جلسة موحّدة أو مكالمة خدمة من تطبيق المالك)
      if (p === '/api/link/request' && req.method === 'POST') {
        const g = linkGuard.check(req, { hasActiveKey: !!db.prepare('SELECT 1 FROM api_keys WHERE active = 1').get() });
        if (!g.ok) return send(g.code, { error: g.why });
        if (!rateLimit(req, res, 'link', 30, 60_000)) return;
        const ip = req.socket.remoteAddress || '', b = await readBody(req), client = g.consumer;
        if (linkBlocked(ip)) return send(429, { error: 'too many attempts' });
        if (linkLocal(ip)) { const key = linkIssue(db, client); audit('ربط التطبيقات', 'link_pair', (b.client_name || client) + ' — ربط مباشر من نفس الجهاز'); return send(200, { ok: 1, key, app: LINK_APP, name_ar: LINK_NAME }); }
        const id = crypto.randomBytes(8).toString('hex'), code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
        db.prepare('DELETE FROM link_requests WHERE used = 1 OR created < ?').run(Date.now() - 600000);
        db.prepare('DELETE FROM link_requests WHERE client = ? AND ip = ?').run(client, ip);
        db.prepare('INSERT INTO link_requests (id, code, client, client_name, ip, created, used) VALUES (?,?,?,?,?,?,0)').run(id, code, client, String(b.client_name || '').slice(0, 60), ip, Date.now());
        audit('ربط التطبيقات', 'link_request', (b.client_name || client) + ' من ' + ip + ' — كود اتعرض في التطبيق');
        return send(200, { ok: 1, pending: 1, request_id: id, app: LINK_APP, name_ar: LINK_NAME });
      }
      if (p === '/api/link/confirm' && req.method === 'POST') {
        const g = linkGuard.check(req, { hasActiveKey: !!db.prepare('SELECT 1 FROM api_keys WHERE active = 1').get() });
        if (!g.ok) return send(g.code, { error: g.why });
        if (!rateLimit(req, res, 'link', 30, 60_000)) return;
        const ip = req.socket.remoteAddress || '', b = await readBody(req);
        if (linkBlocked(ip)) return send(429, { error: 'too many attempts' });
        const id = String(b.request_id || ''), code = String(b.code || '').replace(/[^0-9]/g, '');
        const r = db.prepare('SELECT * FROM link_requests WHERE id = ?').get(id);
        if (!r) { linkFail(ip); return send(400, { error: 'not found', code: 'bad_code' }); }
        if (r.used) return send(410, { error: 'already used', code: 'used' });
        if (Date.now() - Number(r.created) > 600000) { db.prepare('DELETE FROM link_requests WHERE id = ?').run(id); return send(410, { error: 'expired', code: 'expired' }); }
        if (!code || sha(code) !== sha(r.code)) { linkFail(ip); return send(400, { error: 'wrong code', code: 'bad_code' }); }
        db.prepare('UPDATE link_requests SET used = 1 WHERE id = ?').run(id);
        const key = linkIssue(db, r.client); audit('ربط التطبيقات', 'link_pair', (r.client_name || r.client) + ' — ربط بكود');
        return send(200, { ok: 1, key, app: LINK_APP, name_ar: LINK_NAME });
      }
        const user = currentUser(db, req);
        if (!user) return send(401, { error: 'لازم تسجل دخول' });
        // v3.58: الرسالة كانت «forbidden» مضللة — السبب الحقيقي إن هيدر CSRF ناقص
        if (req.method !== 'GET' && req.headers['x-requested-with'] !== 'ledger') return send(403, { error: 'forbidden', code: 'csrf_header_missing', message: 'الطلب لازم ييجي من شاشة الحسابات نفسها (هيدر x-requested-with: ledger ناقص) — مش مشكلة صلاحية.' });
        const ownScope = (user.role && user.role !== 'top' && user.branch) ? user.branch : null;
        // فلتر الفرع العام من الهب: للقراءة بس ولغير المقيّدين بفرع؛ المقيّد بيفضل على فرعه من السيرفر
        const pick = String(req.headers['x-fh-branch'] || '');
        let hubPick = req.method === 'GET' && /^(b1|b2|b3|b4)$/.test(pick) ? pick : null;
        const hubBr = req.sso && Array.isArray(req.sso.br) ? req.sso.br : [];
        if (hubPick && hubBr.length && !hubBr.includes(hubPick)) hubPick = hubBr[0]; // مستخدم مقيّد بفرع في الهب: الاختيار برّه فروعه بيترد لفرعه
        scopeStore.enterWith({ branch: ownScope || hubPick });
        { const need = neededPerm(req.method, p), role = user.role || 'top';
          if (need === 'top' ? role !== 'top' : (need && !permsOf(db, role).includes(need))) { audit(user.who, 'denied', req.method + ' ' + p); return send(403, { error: 'مفيش صلاحية للعملية دي' }); }
          if (!need && p !== '/api/me' && !permsOf(db, role).includes('view')) { /* assistant stays read-only for any signed-in user */ } }
        // v3.3: ميزة مقفولة من الإدارة العليا = 403 على مساراتها (والتبويب بيختفي)
        { const df = FEAT.disabledFor(db, p); if (df) return send(403, { error: 'feature_disabled', feature: df.key, message: 'ميزة «' + df.name_ar + '» مقفولة من الإدارة العليا' }); }

        if (p === '/api/owner-password' && req.method === 'POST') { // v3.8: كلمة سر المالك من الإعدادات
          if (user.role !== 'top') return send(403, { error: 'المالك بس' });
          if (process.env.ACC_OWNER_PASSWORD) return send(400, { error: 'كلمة السر متحددة من إعدادات السيرفر' });
          const b = await readBody(req) || {};
          if (!checkPw(String(b.old || ''), OWNER_HASH)) return send(400, { error: 'كلمة السر الحالية غلط', field: 'old' });
          const n = String(b.new || '');
          if (n.length < 8) return send(400, { error: 'كلمة السر الجديدة لازم 8 حروف أو أرقام على الأقل', field: 'new' });
          if (['owner123', '12345678', 'password', '123456789', 'admin123'].includes(n.toLowerCase())) return send(400, { error: 'كلمة السر دي معروفة وسهلة — اختار غيرها', field: 'new' });
          const h = hashPw(n);
          db.prepare("INSERT OR REPLACE INTO settings(k,v) VALUES('owner_pass_hash',?)").run(h);
          try { db.prepare("INSERT INTO settings(k,v) VALUES('owner_pw_set','1')").run(); } catch (e) {}
          OWNER_HASH = h;
          for (const [k, v] of sessions) if (v.who === user.who) sessions.delete(k); // v3.53: كلمة السر اتغيرت = كل جلسات الحساب اتقتلت
          audit(user.who, 'owner_pw', 'كلمة سر المالك اتغيرت من الإعدادات');
          return send(200, { ok: 1 });
        }
        if (p === '/api/link/pending' && req.method === 'GET') { // طلبات الربط المعلّقة: الإدارة العليا بس، والكود هو اللي بيظهر — مش المفتاح
          db.prepare('DELETE FROM link_requests WHERE used = 1 OR created < ?').run(Date.now() - 600000);
          const rows = db.prepare('SELECT id AS request_id, code, client, client_name, ip, created FROM link_requests WHERE used = 0 AND created > ? ORDER BY created DESC').all(Date.now() - 600000);
          return send(200, { ok: 1, pending: rows, app: LINK_APP, name_ar: LINK_NAME });
        }
        if (p === '/api/link/cancel' && req.method === 'POST') {
          const b = await readBody(req);
          const id = String(b.request_id || ''), r = db.prepare('SELECT client_name, ip FROM link_requests WHERE id = ?').get(id);
          if (!r) return send(404, { error: 'not found' });
          db.prepare('DELETE FROM link_requests WHERE id = ?').run(id);
          audit(user.who, 'link_cancel', (r.client_name || 'طلب') + ' من ' + r.ip + ' — اتلغى');
          return send(200, { ok: 1 });
        }
        if (p === '/api/readiness' && req.method === 'GET') { // قايمة الجاهزية: بيانات الديمو متوسمة هنا
          const demo = !!db.prepare("SELECT 1 FROM journals WHERE event_id='seed-marker'").get();
          const real = process.env.ACC_REAL === '1' || process.env.NODE_ENV === 'production';
          const items = [
            { key: 'owner_password', name_ar: 'كلمة سر المالك', ok: !!(process.env.ACC_OWNER_PASSWORD || db.prepare("SELECT 1 FROM settings WHERE k='owner_pass_hash'").get()), detail: process.env.ACC_OWNER_PASSWORD ? 'متظبطة من الإعداد' : 'اتولّدت أول تشغيل ومتخزنة هاش' },
            { key: 'demo_data', name_ar: 'بيانات ديمو', ok: !demo, demo, detail: demo ? 'القاعدة فيها بيانات عرض، ومش هتشتغل في وضع التشغيل الحقيقي' : 'مفيش بيانات ديمو في القاعدة' },
            { key: 'real_mode', name_ar: 'وضع التشغيل الحقيقي', ok: true, demo: false, detail: real ? 'مفعّل' : 'مقفول (ديمو محلي)' },
            { key: 'feed_key', name_ar: 'مفتاح التغذية بين التطبيقات', ok: !!process.env.ACC_FEED_KEY, demo: false, detail: process.env.ACC_FEED_KEY ? 'متظبط' : 'من غير مفتاح مشترك (كل تطبيق بيتوصّل بمفتاحه)' },
          ];
          return send(200, { ok: true, ready: items.every((i) => i.ok), items });
        }

        // Smart assistant (read-only): keyword matching over the ledger's own reports. No external AI, changes nothing.
        if (p === '/api/assistant' && req.method === 'POST') {
          const b = await readBody(req);
          const q = String((b && b.q) || '').slice(0, 200).toLowerCase();
          const day = todayCairo(), ms = day.slice(0, 8) + '01';
          const f = (n) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' ج.م';
          const has = (...w) => w.some((x) => q.includes(x));
          let answer;
          if (has('مبيعات', 'إيراد', 'ايراد', 'sales', 'revenue')) { const d = dailyDigest(db, day), m = incomeStatement(db, { from: ms, to: day }); answer = 'مبيعات النهارده: ' + f(d.sales) + '. صافي إيراد الشهر لحد دلوقتي: ' + f(m.net_revenue) + '.'; }
          else if (has('مصروف', 'مصاريف', 'expense')) { const d = dailyDigest(db, day), m = incomeStatement(db, { from: ms, to: day }); answer = 'مصروفات النهارده: ' + f(d.expenses) + '. مصروفات التشغيل والإدارة للشهر: ' + f(m.total_opex) + '. للتسجيل: تبويب "مصروف".'; }
          else if (has('ربح', 'مكسب', 'profit')) { const m = incomeStatement(db, { from: ms, to: day }); answer = 'مجمل ربح الشهر: ' + f(m.gross_profit) + (m.net_profit !== undefined ? '، وصافي الربح: ' + f(m.net_profit) : '') + '.'; }
          else if (has('خزنة', 'نقدية', 'كاش', 'cash', 'رصيد')) { const bs = balanceSheet(db, { asOf: day }); answer = 'النقدية (الخزنة + البنك): ' + f(bs.assets && bs.assets.cash) + '. إجمالي الأصول: ' + f(bs.total_assets) + '.'; }
          else if (has('ضريبة', 'قيمة مضافة', 'vat')) { const v = vatReport(db, { from: ms, to: day }); answer = 'تقرير الضريبة للشهر موجود في التقارير. الصافي المستحق: ' + f(v.net_due !== undefined ? v.net_due : v.due) + '.'; }
          else if (has('مورد', 'ديون', 'aging')) { answer = 'أرصدة الموردين وأعمارها في التقارير تحت "أعمار الموردين".'; }
          else if (has('قيد', 'journal')) { answer = 'القيود بتتسجل تلقائي من الكاشير والمشتريات والمرتبات. القيد اليدوي من تبويب "القيود". كل قيد لازم المدين يساوي الدائن بالقرش.'; }
          else if (has('إزاي', 'ازاي', 'كيف', 'how')) { answer = 'سجّل مصروف من تبويب "مصروف". اعرض القيود من "القيود". الميزانية وقائمة الدخل من "التقارير". اقفل الشهر من "الإعدادات".'; }
          else answer = 'أقدر أجاوب عن: مبيعات النهارده، المصروفات، الربح، الخزنة والنقدية، الضريبة، وإزاي تسجّل مصروف أو قيد. جرّب واحد من الأسئلة اللي تحت.';
          return send(200, { answer, hints: ['مبيعات النهارده؟', 'مصروفات الشهر', 'ربح الشهر', 'رصيد الخزنة', 'إزاي أسجل مصروف؟'] });
        }
        if (p === '/api/backup' && req.method === 'GET') { // top management: consistent copy of the database
          const tmp = path.join(require('node:os').tmpdir(), 'ledger-dl-' + Date.now() + '.db');
          try { db.exec("VACUUM INTO '" + tmp.replace(/'/g, "''") + "'"); const buf = fs.readFileSync(tmp); audit(user.who, 'backup_download', String(buf.length));
            res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="ledger-backup-' + new Date().toISOString().slice(0, 10) + '.db"', 'content-length': buf.length, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); return res.end(buf); }
          finally { try { fs.unlinkSync(tmp); } catch {} }
        }
        if (p === '/api/backup/restore' && req.method === 'POST') { // top management: validate, keep a safety copy, stage; applied at the next start
          if (req.headers['x-confirm-restore'] !== 'RESTORE') return send(400, { error: 'لازم تأكيد الاسترجاع' });
          const buf = await readRaw(req, 200 * 1024 * 1024);
          const ropt = { db, dry: String(new URL(req.url, 'http://x').searchParams.get('dry_run')) === '1', allowOlder: (new URL(req.url, 'http://x').searchParams.get('allow_older') || req.headers['x-allow-older'] || '') === 'yes' };
          stageRestore(buf, DB_PATH, ropt);
          if (ropt.stop === 'dry') return send(200, { ok: true, dry_run: true, ...ropt.result });
          if (ropt.stop === 'older') { audit(user.who, 'backup_restore_rejected_older', ropt.result.message); return send(409, { error: 'backup_older_than_current', ...ropt.result }); }
          try { fs.mkdirSync(path.join(path.dirname(DB_PATH), 'backups'), { recursive: true }); db.exec("VACUUM INTO '" + path.join(path.dirname(DB_PATH), 'backups', 'pre-restore-' + new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19) + '.db').replace(/'/g, "''") + "'"); } catch (e) { try { fs.unlinkSync(DB_PATH + '.restore'); } catch {} return send(500, { error: 'تعذر عمل نسخة أمان، الاسترجاع اتلغى' }); }
          audit(user.who, 'backup_restore_staged', String(buf.length) + ' | قبل ' + ropt.result.current.rows + ' قيد (' + ropt.result.current.latest + ') بعد ' + ropt.result.backup.rows + ' (' + ropt.result.backup.latest + ') older_approved=' + ropt.result.older);
          return send(200, { ok: true, before: ropt.result.current, after: ropt.result.backup, older_approved: ropt.result.older, note: 'النسخة جاهزة. اقفل البرنامج (شباك التشغيل) وافتحه تاني بـ start.bat وهتتطبق، ونسخة أمان من القديمة اتحفظت.' });
        }
        if (p === '/api/roles' && req.method === 'GET') return send(200, { roles: ROLE_LIST, perms: PERM_LIST, grants: Object.fromEntries(Object.keys(ROLE_LIST).filter(r => r !== 'top').map(r => [r, permsOf(db, r)])) });
        if (p === '/api/roles' && req.method === 'POST') { // top management sets which permissions a role holds
          const b = await readBody(req);
          if (!b || !ROLE_LIST[b.role] || b.role === 'top' || !Array.isArray(b.perms) || b.perms.some(x => !PERM_LIST[x])) return send(400, { error: 'دور أو صلاحيات غير صالحة' });
          // sensitive grant: first call answers 409 with the warning; saved only when resent with confirm:true
          const SENS = ['post', 'reverse', 'vendors', 'close_period', 'settings', 'branches'];
          const had = new Set(permsOf(db, b.role)); const added = [...new Set(b.perms)].filter(x => SENS.includes(x) && !had.has(x));
          if (added.length && b.confirm !== true) return send(409, { error: 'CONFIRM: انت بتدّي الدور صلاحية حساسة (' + added.map(x => PERM_LIST[x]).join('، ') + '). العملية بتتسجل في سجل المراجعة باسمك. تكمّل؟', code: 'confirm_required', added });
          db.prepare('DELETE FROM role_perms WHERE role=?').run(b.role);
          for (const pm of new Set(b.perms)) db.prepare('INSERT INTO role_perms(role,perm) VALUES(?,?)').run(b.role, pm);
          audit(user.who, 'role_perms', b.role + ': ' + [...new Set(b.perms)].join(',') + (added.length ? ' | SENSITIVE confirmed: ' + added.join(',') : ''));
          return send(200, { ok: true });
        }
        if (p === '/api/users' && req.method === 'GET') return send(200, db.prepare('SELECT id,username,name,role,branch,active,created FROM users ORDER BY id').all());
        if (p === '/api/users' && req.method === 'POST') {
          const b = await readBody(req);
          const un = String((b && b.username) || '').trim().toLowerCase();
          if (!USERNAME_RE.test(un) || un === 'owner') return send(400, { error: 'اسم المستخدم 3 إلى 30 حرف إنجليزي أو رقم' });
          if (!b || !ROLE_LIST[b.role]) return send(400, { error: 'دور غير صالح' });
          if (typeof b.password !== 'string' || b.password.length < 10 || b.password.length > 100) return send(400, { error: 'كلمة المرور 10 حروف على الأقل' });
          if (db.prepare('SELECT 1 FROM users WHERE username=?').get(un)) return send(409, { error: 'اسم المستخدم موجود، اختار غيره' });
          const ubr = b.role === 'top' ? null : (b.branch ? String(b.branch).trim().toLowerCase() : null);
          if (ubr && !db.prepare('SELECT 1 FROM branches WHERE slug=?').get(ubr)) return send(400, { error: 'الفرع مش موجود' });
          const r = db.prepare('INSERT INTO users(username,name,role,branch,pw_hash,created) VALUES(?,?,?,?,?,?)').run(un, String(b.name || un).slice(0, 80), b.role, ubr, hashPw(b.password), new Date().toISOString());
          audit(user.who, 'user_create', un + ' (' + b.role + ')');
          return send(201, { id: Number(r.lastInsertRowid) });
        }
        { const m = p.match(/^\/api\/users\/(\d+)$/);
          if (m && req.method === 'POST') {
            const b = await readBody(req) || {}; const t = db.prepare('SELECT * FROM users WHERE id=?').get(+m[1]);
            if (!t) return send(404, { error: 'مش موجود' });
            const role = b.role === undefined ? t.role : b.role, active = b.active === undefined ? t.active : (b.active ? 1 : 0);
            if (!ROLE_LIST[role]) return send(400, { error: 'دور غير صالح' });
            if (b.password !== undefined && (typeof b.password !== 'string' || b.password.length < 10 || b.password.length > 100)) return send(400, { error: 'كلمة المرور 10 حروف على الأقل' });
            let nb = b.branch === undefined ? t.branch : (b.branch ? String(b.branch).trim().toLowerCase() : null);
            if (role === 'top') nb = null;
            if (nb && !db.prepare('SELECT 1 FROM branches WHERE slug=?').get(nb)) return send(400, { error: 'الفرع مش موجود' });
            db.prepare('UPDATE users SET role=?, branch=?, active=?, pw_hash=? WHERE id=?').run(role, nb, active, b.password !== undefined ? hashPw(b.password) : t.pw_hash, t.id);
            for (const [k, v] of sessions) if (v.who === t.username) sessions.delete(k); // changes apply at once: the user signs in again
            audit(user.who, 'user_update', t.username + ' role=' + role + ' active=' + active + (b.password !== undefined ? ' password reset' : ''));
            return send(200, { ok: true });
          } }
        if (p === '/api/me') return send(200, { who: user.who, name: (hubName(user.who) || user.who), branch: SC(), role: user.role || 'top', role_name: ROLE_LIST[user.role || 'top'], perms: permsOf(db, user.role || 'top'), company: setting(db, 'company_name'), vat_rate: setting(db, 'vat_rate'), features: FEAT.featureMap(db) });
        if (p === '/api/features') {
          if (req.method !== 'GET') return send(405, { error: 'method not allowed' });
          const top = (user.role || 'top') === 'top';
          return send(200, { features: FEAT.listFeatures(db, top), can_edit: top });
        }
        if (p.startsWith('/api/features/') && req.method === 'POST') {
          if ((user.role || 'top') !== 'top') return send(403, { error: 'تشغيل وإيقاف الميزات من الإدارة العليا فقط' });
          const key = p.slice('/api/features/'.length);
          const f = FEAT.FEATURE_BY_KEY[key];
          if (!f) return send(404, { error: 'unknown_feature' });
          if (f.locked) return send(400, { error: 'locked_feature', message: 'ميزة أساسية ما تتقفلش' });
          const body = await readBody(req);
          const v = body && body.enabled;
          if (![true, false, 1, 0, '1', '0'].includes(v)) return send(400, { error: 'bad_value' });
          const on = (v === true || v === 1 || v === '1');
          const old = FEAT.setFeature(db, f.key, on, user.who);
          audit(user.who, 'feature.toggle', f.key + ' ' + (old ? 1 : 0) + ' -> ' + (on ? 1 : 0));
          return send(200, { ok: true, key: f.key, enabled: on, before: old });
        }

        // ---------- v2.61: مصدر رقم كارت "دفتر اليوم" — كل كارت بيوريك منين جاله الرقم ----------
        if (p === '/api/card-source' && req.method === 'GET') {
          const day = String(u.searchParams.get('day') || todayCairo()).slice(0, 10);
          const card = String(u.searchParams.get('card') || '');
          const mFrom = day.slice(0, 7) + '-01';
          const REV = ['4101', '4102', '4103', '4104']; // إيراد الأصناف — الخدمة والتوصيل بنود لوحدها
          const EXP = ['5101', '5201', '5301', '5302', '5303', '5401', '5402', '5403', '5404', '5405', '5406', '5407', '5408', '5501', '5502', '5503', '5504', '5601', '5701'];
          const DEF = {
            sales: { title: 'مبيعات النهارده', from: day, to: day, codes: REV, normal: 'credit', formula: 'مجموع حسابات المبيعات (4101–4105) من قيود اليوم.' },
            cash: { title: 'حركة الخزنة', from: day, to: day, codes: ['1101', '1102'], normal: 'debit', formula: 'اللي دخل الخزنة والبنك ناقص اللي خرج منها، من قيود اليوم.' },
            vat: { title: 'ضريبة مستحقة (الشهر)', from: mFrom, to: day, codes: ['2201'], normal: 'credit', formula: 'ضريبة المخرجات المسجلة على القيود من أول الشهر ناقص ضريبة المدخلات.' },
            profit: { title: 'صافي ربح الشهر', from: mFrom, to: day, codes: REV.concat(EXP), normal: 'credit', formula: 'مبيعات الشهر ناقص مصاريفه، من قيود اليومية. المبيعات بالموجب والمصاريف بالسالب.' },
          };
          const def = DEF[card];
          if (!def) return send(400, { error: 'كارت مش معروف' });
          const where = ['j.day >= ?', 'j.day <= ?', 'l.account IN (' + def.codes.map(() => '?').join(',') + ')'];
          const args = [def.from, def.to, ...def.codes];
          if (SC()) { where.push('l.branch = ?'); args.push(SC()); }
          const rows = db.prepare(`SELECT j.day, j.no, j.memo, j.source, l.account, l.branch, l.debit, l.credit,
              a.name_ar, b.name_ar AS branch_name
            FROM lines l JOIN journals j ON j.id = l.journal_id
            LEFT JOIN accounts a ON a.code = l.account
            LEFT JOIN branches b ON b.slug = l.branch
            WHERE ${where.join(' AND ')} ORDER BY j.day DESC, j.id DESC, l.id LIMIT 400`).all(...args);
          const list = rows.map((r) => ({
            day: r.day, no: r.no, memo: r.memo, source: r.source, account: r.account,
            account_name: r.name_ar || r.account, branch: r.branch, branch_name: r.branch_name || '',
            amount: def.normal === 'debit' ? r2(r.debit - r.credit) : r2(r.credit - r.debit),
          }));
          const total = r2(list.reduce((a, r) => a + r.amount, 0));
          const gmap = new Map();
          for (const r of list) {
            const g = gmap.get(r.account) || { account: r.account, name: r.account_name, amount: 0, count: 0 };
            g.amount = r2(g.amount + r.amount); g.count += 1; gmap.set(r.account, g);
          }
          const groups = [...gmap.values()].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
          return send(200, { card, title: def.title, formula: def.formula, from: def.from, to: def.to, total, rows: list, groups });
        }

        if (p === '/api/dashboard') {
          const day = u.searchParams.get('day') || todayCairo();
          const monthStart = day.slice(0, 7) + '-01';
          const realOnly = u.searchParams.get('real') === '1'; // v3.91: وضع «البيانات التجريبية: مخفية» — كل رقم في الشاشة يستبعد القيود المزروعة
          const bs = balanceSheet(db, { asOf: day, realOnly });
          return send(200, {
            day,
            real_only: realOnly,
            digest: dailyDigest(db, day, realOnly),
            month: incomeStatement(db, { from: monthStart, to: day, realOnly }),
            balance: bs,
            vat: vatReport(db, { from: monthStart, to: day, realOnly }),
            recent: db.prepare('SELECT j.no,j.day,j.memo,j.source,SUM(l.debit) total FROM journals j JOIN lines l ON l.journal_id=j.id WHERE 1=1' + (SC() ? ' AND l.branch=?' : '') + (realOnly ? ' AND ' + realWhere(db) : '') + ' GROUP BY j.id ORDER BY j.id DESC LIMIT 8').all(...scA()),
          });
        }

        if (p === '/api/cards') { // كروت الشاشة الرئيسية: نفس العقد اللي في المخزن والتكاليف
          const demo = u.searchParams.get('demo') === '1';
          const day = u.searchParams.get('day') || todayCairo();
          const monthStart = day.slice(0, 7) + '-01';
          const D1 = dailyDigest(db, day, false), D2 = dailyDigest(db, day, true);
          const M1 = incomeStatement(db, { from: monthStart, to: day }), M2 = incomeStatement(db, { from: monthStart, to: day, realOnly: true });
          const V1 = vatReport(db, { from: monthStart, to: day }), V2 = vatReport(db, { from: monthStart, to: day, realOnly: true });
          const seedDay = db.prepare("SELECT COUNT(*) n FROM journals WHERE day=? AND coalesce(event_id,'') LIKE 'seed-%'").get(day).n || 0;
          const seedMonth = db.prepare("SELECT COUNT(*) n FROM journals WHERE day BETWEEN ? AND ? AND coalesce(event_id,'') LIKE 'seed-%'").get(monthStart, day).n || 0;
          const mk = (key, label, full, real, source, seededRows) => {
            const differs = full != null && real != null && Math.abs(Number(full) - Number(real)) > 0.005;
            const has = demo && differs;
            return { key, label, value: demo ? full : real, full, real, source, seeded_rows: has ? (seededRows || 0) : 0, has_seeded: has };
          };
          return send(200, {
            day, month_from: monthStart, demo,
            cards: [
              mk('salesToday', 'مبيعات أصناف النهارده', D1.sales, D2.sales, 'journals+lines (4101-4104)', seedDay),
              mk('cashToday', 'حركة الخزنة', D1.cash_movement, D2.cash_movement, 'journals+lines (1101,1102)', seedDay),
              mk('vatDue', 'ضريبة مستحقة (الشهر)', V1.net_due, V2.net_due, 'journals+lines (2201,1303)', seedMonth),
              mk('profitMonth', 'صافي ربح الشهر', M1.net_profit, M2.net_profit, 'income statement (4101-5701)', seedMonth),
            ],
            rule: "الصف المزروع = قيد في journals معرّفه يبدأ بـ seed- (نفس علامة سكربت الديمو). الوضع «ظاهرة» بيشمله، و«مخفية» بيستبعده.",
          });
        }

        if (p === '/api/accounts') {
          const rows = db.prepare('SELECT * FROM accounts ORDER BY code').all();
          const bal = balances(db, { from: u.searchParams.get('from') || undefined, to: u.searchParams.get('to') || undefined });
          return send(200, rows.map((a) => {
            const b = bal.get(a.code) || { dr: 0, cr: 0 };
            return { ...a, debit: b.dr, credit: b.cr, balance: r2(b.dr - b.cr) };
          }));
        }

        if (p === '/api/journal' && req.method === 'GET') {
          const from = u.searchParams.get('from') || '0000-01-01';
          const to = u.searchParams.get('to') || '9999-12-31';
          const limit = Math.min(200, Math.max(1, +(u.searchParams.get('limit') || 50)));
          const rows = db.prepare(`SELECT j.*, (SELECT SUM(debit) FROM lines WHERE journal_id=j.id${scQ('branch')}) total FROM journals j WHERE j.day BETWEEN ? AND ?${SC() ? ' AND EXISTS(SELECT 1 FROM lines x WHERE x.journal_id=j.id AND x.branch=?)' : ''} ORDER BY j.id DESC LIMIT ?`).all(...scA(), from, to, ...scA(), limit);
          const ids = rows.map((r) => r.id);
          const lines = ids.length ? db.prepare(`SELECT l.*, a.name_ar, a.name_en FROM lines l JOIN accounts a ON a.code=l.account WHERE l.journal_id IN (${ids.map(() => '?').join(',')})${scQ('l.branch')}`).all(...ids, ...scA()) : [];
          return send(200, rows.map((j) => ({ ...j, lines: lines.filter((l) => l.journal_id === j.id) })));
        }

        if (p === '/api/journal' && req.method === 'POST') {
          const b = await readBody(req);
          { // back-dating / future-dating guard for manual entries
            const d = Date.parse(String(b.day) + 'T00:00:00Z'); const now = Date.now();
            if (!Number.isFinite(d) || d < now - 400 * 864e5 || d > now + 31 * 864e5) return send(400, { error: 'تاريخ القيد خارج المسموح (أقصى رجوع 400 يوم، وأقصى تقديم 31 يوم)' });
            for (const l of Array.isArray(b.lines) ? b.lines : []) if (Math.max(Number(l.debit) || 0, Number(l.credit) || 0) > 1e9) return send(400, { error: 'مبلغ كبير جدًا' });
          }
          const out = postEntry(db, { day: b.day, memo: b.memo, source: 'manual', lines: SC() && Array.isArray(b.lines) ? b.lines.map((l) => ({ ...l, branch: SC() })) : b.lines, who: user.who, branch: SC() || b.branch });
          audit(user.who, 'journal_manual', (out.no || '') + ' · تاريخ القيد ' + b.day + ' · إجمالي ' + (out.total || '') + ' · اتسجل ' + todayCairo());
          return send(200, out);
        }

        // v3.16 — سندات القبض والصرف: قيد متوازن جاهز (نقدية/بنك ↔ حساب مقابل) بنفس قواعد القيد اليدوي
        if (p === '/api/vouchers' && req.method === 'POST') {
          const b = await readBody(req);
          const type = b.type === 'payment' ? 'payment' : b.type === 'receipt' ? 'receipt' : '';
          if (!type) return send(400, { error: 'اختار نوع السند: قبض أو صرف' });
          const amount = r2(num(b.amount) || 0);
          if (!(amount > 0) || amount > 1e9) return send(400, { error: 'المبلغ لازم يكون أكبر من صفر' });
          const d = Date.parse(String(b.day) + 'T00:00:00Z'); const now = Date.now();
          if (!Number.isFinite(d) || d < now - 400 * 864e5 || d > now + 31 * 864e5) return send(400, { error: 'تاريخ السند خارج المسموح (أقصى رجوع 400 يوم، وأقصى تقديم 31 يوم)' });
          const cashAcc = db.prepare('SELECT code FROM accounts WHERE code=? AND cash_kind IS NOT NULL AND is_group=0').get(String(b.cash_account || ''));
          if (!cashAcc) return send(400, { error: 'اختار خزنة أو بنك صحيح' });
          if (String(b.account || '') === cashAcc.code) return send(400, { error: 'الحساب المقابل لازم يختلف عن الخزنة' });
          const party = String(b.party || '').trim().slice(0, 80);
          const title = (type === 'receipt' ? 'سند قبض' : 'سند صرف') + (party ? ' — ' + party : '') + (b.memo ? ' — ' + String(b.memo).slice(0, 100) : '');
          const lines = type === 'receipt'
            ? [{ account: cashAcc.code, debit: amount, credit: 0, party }, { account: String(b.account || ''), debit: 0, credit: amount, party }]
            : [{ account: String(b.account || ''), debit: amount, credit: 0, party }, { account: cashAcc.code, debit: 0, credit: amount, party }];
          const out = postEntry(db, { day: b.day, memo: title, source: 'voucher-' + type, lines: SC() ? lines.map((l) => ({ ...l, branch: SC() })) : lines, who: user.who, branch: SC() || b.branch || null });
          audit(user.who, 'voucher_' + type, (out.no || '') + ' · ' + amount + ' · ' + String(b.account || '') + ' · اتسجل ' + todayCairo());
          return send(200, out);
        }

        { const m = p.match(/^\/api\/journal\/(\d+)\/reverse$/);
          if (m && req.method === 'POST') { // reversal = a new mirror entry linked to the original; nothing is edited or deleted
            const body = await readBody(req);
            const j = db.prepare('SELECT * FROM journals WHERE id=?').get(+m[1]);
            if (!j || (SC() && !db.prepare('SELECT 1 FROM lines WHERE journal_id=? AND branch=?').get(j.id, SC()))) return send(404, { error: 'القيد مش موجود' });
            if (SC() && db.prepare('SELECT 1 FROM lines WHERE journal_id=? AND COALESCE(branch,\'\')<>?').get(j.id, SC())) return send(403, { error: 'القيد ده فيه أطراف فرع تاني. الإدارة العليا بس تعكسه.' });
            if (j.source === 'reversal') return send(409, { error: 'ده قيد عكس، مينفعش يتعكس تاني' });
            if (db.prepare('SELECT 1 FROM reversals WHERE journal_id=?').get(j.id)) return send(409, { error: 'القيد ده اتعكس قبل كده' });
            const reason = String(body.reason || '').trim().slice(0, 120);
            if (!reason) return send(400, { error: 'اكتب سبب العكس' });
            const lines = db.prepare('SELECT * FROM lines WHERE journal_id=?').all(j.id).map((l) => ({ account: l.account, debit: l.credit, credit: l.debit, branch: l.branch, memo: l.memo, party: l.party }));
            const day = todayCairo();
            const out = postEntry(db, { day, memo: 'عكس قيد ' + j.no + ' — ' + reason, source: 'reversal', lines, who: user.who });
            db.prepare('INSERT INTO reversals(journal_id,reversal_id,reason,ts,who) VALUES(?,?,?,?,?)').run(j.id, out.id, reason, new Date().toISOString(), 'owner');
            audit(user.who, 'journal_reverse', j.no + ' -> ' + out.no + ' · ' + reason);
            return send(200, { ...out, reverses: j.no });
          } }
        if (p === '/api/audit' && req.method === 'GET') {
          if (SC()) return send(403, { error: 'مفيش صلاحية للعملية دي' });
          const limit = Math.min(500, Math.max(1, +(u.searchParams.get('limit') || 100)));
          return send(200, db.prepare('SELECT ts,who,action,detail FROM audit ORDER BY id DESC LIMIT ?').all(limit));
        }
        if (p === '/api/expense' && req.method === 'POST') {
          const b = await readBody(req);
          const out = postExpense(db, { ...b, ...(SC() ? { branch: SC() } : {}), source: 'manual' });
          audit(user.who, 'expense', b.bucket + ' ' + b.amount);
          return send(200, out);
        }

        if (p === '/api/staff' && req.method === 'GET') {
          const m = u.searchParams.get('month') || todayCairo().slice(0, 7), br = SC() || u.searchParams.get('branch');
          if (!/^\d{4}-\d{2}$/.test(m)) return send(400, { error: 'month لازم يكون YYYY-MM' });
          const rows = staffSummary(db, { branch: br || null, month: m });
          const sum = (k) => r2(rows.reduce((a, x) => a + x[k], 0));
          const totals = { advance_balance: sum('advance_balance'), due: sum('due'), paid: sum('paid'), unpaid: sum('unpaid') };
          // optional search and paging for companies with thousands of employees; totals stay for the whole branch.
          // Without ?limit the answer is exactly what it was before.
          const lim = parseInt(u.searchParams.get('limit'), 10);
          if (!(lim > 0)) return send(200, { month: m, employees: rows, totals });
          const qs = String(u.searchParams.get('q') || '').trim().toLowerCase().slice(0, 60);
          const hit = qs ? rows.filter((x) => String(x.name || '').toLowerCase().includes(qs) || String(x.code || '').toLowerCase().includes(qs)) : rows;
          const off = Math.max(0, parseInt(u.searchParams.get('offset'), 10) || 0), size = Math.min(lim, 500);
          return send(200, { month: m, employees: hit.slice(off, off + size), totals, all_count: rows.length, total: hit.length, limit: size, offset: off });
        }
        if (p === '/api/staff/movements' && req.method === 'GET') {
          const code = String(u.searchParams.get('code') || '');
          return send(200, { movements: db.prepare('SELECT kind, amount, month, day, branch, ref FROM staff_movements WHERE employee_code=?' + (SC() ? ' AND branch=?' : '') + ' ORDER BY COALESCE(day, month) DESC, id DESC LIMIT 200').all(code, ...scA()) });
        }
        if (p === '/api/salary-payment' && req.method === 'POST') {
          const b = await readBody(req);
          const m = String(b.month || ''), code = codeOf(b.employee_code);
          const stamp = String(Date.now());
          const out = postSalaryPayment(db, { ...b, ...(SC() ? { branch: SC() } : {}), event_id: 'salpay-' + m + '-' + code + '-' + stamp, date: b.date || todayCairo(), source: 'manual', who: user.who });
          audit(user.who, 'salary_payment', code + ' ' + m + ' ' + b.amount);
          return send(200, out);
        }
        if (p === '/api/day-closes' && req.method === 'GET') {
          const br = SC() || u.searchParams.get('branch'), from = u.searchParams.get('from'), to = u.searchParams.get('to');
          const rows = db.prepare('SELECT branch, day, seq, status, z, variance, created, reopened FROM branch_day_closes WHERE (? IS NULL OR branch=?) AND (? IS NULL OR day>=?) AND (? IS NULL OR day<=?) ORDER BY day DESC, seq DESC LIMIT 400').all(br, br, from, from, to, to);
          return send(200, { closes: rows.map((r) => ({ ...r, z: r.z ? JSON.parse(r.z) : null })) });
        }
        if (p === '/api/reports/trial-balance') return send(200, trialBalance(db, { from: u.searchParams.get('from'), to: u.searchParams.get('to'), realOnly: u.searchParams.get('real') === '1' }));

        // v3.16 — دفتر الأستاذ: حركة حساب واحد بالتفصيل ورصيد جاري (قراءة بس، بنفس نطاق الفرع)
        if (p === '/api/reports/ledger') {
          const code = String(u.searchParams.get('account') || '');
          const acc = db.prepare('SELECT code,name_ar,kind,is_group FROM accounts WHERE code=?').get(code);
          if (!acc) return send(400, { error: 'اختار حساب من القايمة' });
          const from = /^\d{4}-\d{2}-\d{2}$/.test(u.searchParams.get('from') || '') ? u.searchParams.get('from') : '0000-01-01';
          const to = /^\d{4}-\d{2}-\d{2}$/.test(u.searchParams.get('to') || '') ? u.searchParams.get('to') : '9999-12-31';
          const kids = acc.is_group ? db.prepare('SELECT code FROM accounts WHERE code LIKE ? AND is_group=0').all(code + '%').map((x) => x.code) : [code];
          if (!kids.length) return send(200, { account: acc, opening: 0, rows: [], total_debit: 0, total_credit: 0, closing: 0 });
          const ph = kids.map(() => '?').join(',');
          const roL = u.searchParams.get('real') === '1' ? ' AND ' + realWhere(db) : '';
          const op = db.prepare(`SELECT COALESCE(SUM(l.debit),0) dr, COALESCE(SUM(l.credit),0) cr FROM lines l JOIN journals j ON j.id=l.journal_id WHERE l.account IN (${ph}) AND j.day < ?${scQ('l.branch')}${roL}`).get(...kids, from, ...scA());
          const rowsq = db.prepare(`SELECT j.day, j.no, j.memo jmemo, j.source, l.account, l.debit, l.credit, l.branch, l.memo, l.party FROM lines l JOIN journals j ON j.id=l.journal_id WHERE l.account IN (${ph}) AND j.day BETWEEN ? AND ?${scQ('l.branch')}${roL} ORDER BY j.day, j.id, l.id LIMIT 2000`).all(...kids, from, to, ...scA());
          let run = r2(op.dr - op.cr), td = 0, tc = 0;
          const rows = rowsq.map((r) => { run = r2(run + r.debit - r.credit); td = r2(td + r.debit); tc = r2(tc + r.credit); return { day: r.day, no: r.no, memo: r.memo || r.jmemo, source: r.source, account: r.account, branch: r.branch, party: r.party, debit: r.debit, credit: r.credit, balance: run }; });
          return send(200, { account: acc, opening: r2(op.dr - op.cr), rows, total_debit: td, total_credit: tc, closing: run, truncated: rowsq.length >= 2000 });
        }

        // v3.16 — الربط مع الكاشير والمخزن والتكاليف: كام قيد وصل من كل تطبيق وآخر مرة (قراءة بس)
        if (p === '/api/reports/linkage') {
          const sc = SC();
          const srcs = db.prepare(`SELECT j.source, COUNT(DISTINCT j.id) n, COALESCE(SUM(l.debit),0) total, MAX(j.day) last_day FROM journals j JOIN lines l ON l.journal_id=j.id${sc ? ' WHERE l.branch=?' : ''} GROUP BY j.source ORDER BY n DESC`).all(...scA());
          const evs = sc ? [] : db.prepare('SELECT kind, COUNT(*) n, MAX(ts) last_ts FROM events GROUP BY kind ORDER BY n DESC').all();
          const unbal = sc ? 0 : db.prepare('SELECT COUNT(*) n FROM (SELECT journal_id FROM lines GROUP BY journal_id HAVING ABS(SUM(debit)-SUM(credit)) > 0.005)').get().n;
          return send(200, { sources: srcs.map((x) => ({ source: x.source, journals: x.n, total: r2(x.total), last_day: x.last_day })), events: evs, unbalanced_entries: unbal, scoped: !!sc });
        }

        if (p === '/api/reports/daily-revenue') {
          // net revenue per day (sales minus discounts and returns), for the trend line on the Today screen; read-only, from the same journal lines
          const iso = /^\d{4}-\d{2}-\d{2}$/, f = u.searchParams.get('from'), t = u.searchParams.get('to');
          if (!f || !t || !iso.test(f) || !iso.test(t) || f > t) return send(400, { error: 'from and to must be dates (YYYY-MM-DD), from not after to' });
          if ((Date.parse(t) - Date.parse(f)) / 86400000 > 92) return send(400, { error: 'range too long (92 days at most)' });
          const rows = db.prepare(`SELECT j.day, SUM(CASE WHEN l.account IN ('4101','4102','4103','4104','4105') THEN l.credit - l.debit WHEN l.account IN ('4401','4501') THEN l.debit - l.credit ELSE 0 END) * 1.0 AS v
            FROM lines l JOIN journals j ON j.id=l.journal_id WHERE j.day >= ? AND j.day <= ?${scQ('l.branch')}${u.searchParams.get('real') === '1' ? ' AND ' + realWhere(db) : ''} AND l.account IN ('4101','4102','4103','4104','4105','4401','4501') GROUP BY j.day ORDER BY j.day`).all(f, t, ...scA());
          const byDay = new Map(rows.map((r) => [r.day, r2(r.v)]));
          const days = []; for (let d = Date.parse(f); d <= Date.parse(t); d += 86400000) { const k = new Date(d).toISOString().slice(0, 10); days.push({ day: k, net: byDay.get(k) || 0 }); }
          return send(200, { from: f, to: t, days });
        }
        if (p === '/api/reports/income') return send(200, incomeStatement(db, { from: u.searchParams.get('from'), to: u.searchParams.get('to'), realOnly: u.searchParams.get('real') === '1' }));
        if (p === '/api/reports/balance-sheet') return send(200, balanceSheet(db, { asOf: u.searchParams.get('as_of'), realOnly: u.searchParams.get('real') === '1' }));
        if (p === '/api/reports/cash-flow') return send(200, cashFlow(db, { from: u.searchParams.get('from'), to: u.searchParams.get('to'), realOnly: u.searchParams.get('real') === '1' }));
        if (p === '/api/reports/vat') return send(200, vatReport(db, { from: u.searchParams.get('from'), to: u.searchParams.get('to'), realOnly: u.searchParams.get('real') === '1' }));
        if (p === '/api/vendor-statement' && req.method === 'GET') return send(200, vendorStatement(db, u.searchParams.get('vendor'), { asOf: u.searchParams.get('as_of') }));
        if (p === '/api/vendor-payment' && req.method === 'POST') {
          const b = await readBody(req);
          const out = postVendorPayment(db, SC() ? { ...b, branch: SC() } : b);
          audit(user.who, 'vendor_payment', String(b.vendor).slice(0, 60) + ' ' + b.amount);
          return send(200, out);
        }
        if (p === '/api/reports/ap-aging') return send(200, apAging(db, { asOf: u.searchParams.get('as_of') }));

        if (p === '/api/security-settings') {
          if (req.method === 'GET') return send(200, { ...Object.fromEntries(Object.keys(SEC_DEFAULTS).map((k) => [k, secSetting(db, k)])), defaults: SEC_DEFAULTS, floors: SEC_RULES, can_edit: user.role === 'top' });
          if (req.method !== 'POST') return send(405, { error: 'method not allowed' });
          if (user.role !== 'top') return send(403, { error: 'إعدادات الدخول والجلسة للإدارة العليا فقط' });
          const b = await readBody(req);
          const keys = Object.keys(b).filter((k) => SEC_RULES[k]);
          const bad = keys.filter((k) => { const n = Number(b[k]); return !Number.isInteger(n) || n < SEC_RULES[k][0] || n > SEC_RULES[k][1]; });
          if (bad.length) return send(400, { error: 'قيمة غير مقبولة في: ' + bad.join(', ') + '، ما اتغيرش حاجة' });
          for (const k of keys) { const old = secSetting(db, k); setSetting(db, 'sec_' + k, Number(b[k])); audit(user.who, 'setting.change', 'sec_' + k + ' ' + old + ' -> ' + Number(b[k])); }
          return send(200, { ok: true });
        }

        if (p === '/api/settings' && req.method === 'GET') return send(200, Object.fromEntries(db.prepare("SELECT k,v FROM settings WHERE substr(k,1,4)!='sec_'").all().map((r) => [r.k, r.v])));
        if (p === '/api/settings' && req.method === 'POST') {
          const b = await readBody(req);
          const allowed = ['company_name', 'vat_rate', 'vat_included', 'si_employee_rate', 'si_employer_rate'];
          // numbers must be sane: VAT -100 would divide by zero in every sale entry, text would give NaN
          const RNG = { vat_rate: [0, 30], si_employee_rate: [0, 40], si_employer_rate: [0, 40] };
          const bad = Object.keys(b).filter((k) => {
            if (!allowed.includes(k)) return false;
            const v = b[k];
            if (v !== null && typeof v === 'object') return true;
            if (k === 'company_name') return String(v).length > 200;
            if (k === 'vat_included') return !['0', '1', 0, 1, true, false, 'true', 'false'].includes(v);
            const n = typeof v === 'number' ? v : (typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN);
            return !Number.isFinite(n) || n < RNG[k][0] || n > RNG[k][1];
          });
          if (bad.length) return send(400, { error: 'قيمة غير مقبولة في: ' + bad.join(', ') + '، ما اتغيرش حاجة' });
          for (const k of Object.keys(b)) if (allowed.includes(k)) setSetting(db, k, b[k]);
          audit(user.who, 'settings', Object.keys(b).join(','));
          return send(200, { ok: true });
        }

        if (p === '/api/periods' && req.method === 'GET') return send(200, db.prepare('SELECT * FROM periods ORDER BY ym DESC').all());
        if (p === '/api/periods' && req.method === 'POST') {
          const b = await readBody(req);
          if (!/^\d{4}-\d{2}$/.test(String(b.ym || ''))) return send(400, { error: 'ym لازم يكون YYYY-MM' });
          if (b.status === 'closed') {
            const tb = trialBalance(db, { from: b.ym + '-01', to: b.ym + '-31' });
            if (!tb.balanced) return send(422, { error: 'ميزان المراجعة مش متوازن، مينفعش تقفل الشهر' });
          }
          db.prepare('INSERT INTO periods(ym,status,closed_at) VALUES(?,?,?) ON CONFLICT(ym) DO UPDATE SET status=excluded.status, closed_at=excluded.closed_at')
            .run(b.ym, b.status === 'closed' ? 'closed' : 'open', b.status === 'closed' ? new Date().toISOString() : null);
          audit(user.who, 'period', b.ym + ' ' + b.status);
          return send(200, { ok: true });
        }

        if (p === '/api/branches' && req.method === 'POST') { // owner session: add a branch, or close/reopen one (history is kept)
          const b = await readBody(req);
          const slug = String(b.slug || '').trim().toLowerCase();
          if (!/^[a-z][a-z0-9-]{1,29}$/.test(slug)) return send(400, { error: 'الكود: حروف إنجليزية صغيرة وأرقام وشرطة، يبدأ بحرف' });
          const cur = db.prepare('SELECT * FROM branches WHERE slug=?').get(slug);
          if (b.active === undefined) {
            if (cur) return send(409, { error: 'الفرع موجود بالفعل' });
            if (!String(b.name_ar || '').trim()) return send(400, { error: 'اكتب اسم الفرع' });
            ensureBranch(db, slug, String(b.name_ar).trim()); audit(user.who, 'branch_create', slug); return send(201, { ok: true, slug });
          }
          if (!cur) return send(404, { error: 'فرع غير موجود' });
          if (!b.active && cur.active && String(b.confirm || '') !== slug) return send(400, { error: 'لقفل الفرع اكتب كود الفرع للتأكيد', code: 'confirm_required', confirm_with: slug });
          db.prepare('UPDATE branches SET active=? WHERE slug=?').run(b.active ? 1 : 0, slug);
          audit(user.who, b.active ? 'branch_reopen' : 'branch_close', slug); return send(200, { ok: true, slug, active: b.active ? 1 : 0 });
        }
        if (p === '/api/branches') return send(200, SC() ? db.prepare('SELECT * FROM branches WHERE slug=?').all(SC()) : db.prepare('SELECT * FROM branches ORDER BY id').all());
        if (p === '/api/reports/ar-aging') return send(200, arAging(db, { asOf: u.searchParams.get('as_of') }));
        if (p === '/api/customer-statement' && req.method === 'GET') return send(200, customerStatement(db, u.searchParams.get('customer'), { asOf: u.searchParams.get('as_of') }));
        if (p === '/api/customers' && req.method === 'GET') {
          const rows = db.prepare('SELECT id,name,phone,terms_days,credit_limit,active,branch FROM customers' + (SC() ? ' WHERE branch IS NULL OR branch=?' : '') + ' ORDER BY name').all(...scA());
          return send(200, rows.map((c) => ({ ...c, balance: customerStatement(db, c.name).balance })));
        }
        if (p === '/api/customers' && req.method === 'POST') {
          const b = await readBody(req) || {};
          const name = custName(b.name);
          const terms = Math.max(0, Math.min(365, Math.round(+b.terms_days || 30))), lim = Math.max(0, Math.min(1e9, +b.credit_limit || 0));
          const ex = customerRow(db, name);
          if (ex) {
            if (SC() && ex.branch !== SC()) return send(403, { error: 'العميل ده تابع للإدارة أو لفرع تاني' });
            db.prepare('UPDATE customers SET phone=?, terms_days=?, credit_limit=?, active=? WHERE id=?').run(String(b.phone || ex.phone || '').slice(0, 20), terms, lim, b.active === undefined ? ex.active : (b.active ? 1 : 0), ex.id);
            audit(user.who, 'customer_update', name + ' limit=' + lim); return send(200, { ok: true, updated: true });
          }
          const br = SC() || (b.branch ? ensureBranch(db, b.branch) : null);
          db.prepare('INSERT INTO customers(name,phone,terms_days,credit_limit,branch) VALUES(?,?,?,?,?)').run(name, String(b.phone || '').slice(0, 20), terms, lim, br);
          audit(user.who, 'customer_create', name + ' limit=' + lim); return send(200, { ok: true });
        }
        if (p === '/api/customer-invoice' && req.method === 'POST') {
          const b = await readBody(req) || {};
          const out = postCustomerInvoice(db, { ...b, ...(SC() ? { branch: SC() } : {}) }, { enforceLimit: !(b.override && !SC()) });
          audit(user.who, 'customer_invoice', String(b.customer).slice(0, 60) + ' ' + b.amount + (b.override && !SC() ? ' (limit override)' : '')); return send(200, out);
        }
        if (p === '/api/customer-receipt' && req.method === 'POST') {
          const b = await readBody(req) || {};
          const out = postCustomerReceipt(db, { ...b, ...(SC() ? { branch: SC() } : {}) });
          audit(user.who, 'customer_receipt', String(b.customer).slice(0, 60) + ' ' + b.amount); return send(200, out);
        }
        if (p === '/api/cheques' && req.method === 'GET') return send(200, listCheques(db, { status: u.searchParams.get('status') || undefined, kind: u.searchParams.get('kind') || undefined }));
        if (p === '/api/assets' && req.method === 'GET') return send(200, assetsList(db, { branch: u.searchParams.get('branch') || undefined }));
        if (p === '/api/assets' && req.method === 'POST') {
          const b = await readBody(req) || {};
          const out = postAsset(db, { ...b, ...(SC() ? { branch: SC() } : {}) });
          audit(user.who, 'asset_create', String(b.code || '').slice(0, 30) + ' ' + String(b.name_ar || '').slice(0, 60) + ' ' + b.cost);
          return send(200, out);
        }
        if (p === '/api/assets/depreciate' && req.method === 'POST') {
          const b = await readBody(req) || {};
          const out = runDepreciation(db, { ym: b.ym, who: user.who });
          audit(user.who, 'asset_depreciate', String(b.ym || '') + ' ' + out.assets + ' أصل / ' + out.total);
          return send(200, out);
        }
        { const m = p.match(/^\/api\/assets\/(\d+)\/dispose$/);
          if (m && req.method === 'POST') {
            const b = await readBody(req) || {};
            const out = disposeAsset(db, { id: m[1], day: b.day, proceeds: b.proceeds, who: user.who });
            audit(user.who, 'asset_dispose', '#' + m[1] + ' ' + (b.proceeds || 0));
            return send(200, out);
          } }
        if (p === '/api/cheques' && req.method === 'POST') {
          const b = await readBody(req) || {};
          const out = registerCheque(db, { ...b, ...(SC() ? { branch: SC() } : {}) });
          audit(user.who, 'cheque_register', (b.kind || '') + ' ' + String(b.no || '').slice(0, 30) + ' ' + b.amount); return send(200, out);
        }
        { const m = p.match(/^\/api\/cheques\/(\d+)\/settle$/);
          if (m && req.method === 'POST') {
            const b = await readBody(req) || {};
            const out = settleCheque(db, m[1], b);
            audit(user.who, 'cheque_' + out.status, 'id ' + m[1]); return send(200, out);
          } }
        if (p === '/api/vendors' && req.method === 'GET') return send(200, db.prepare('SELECT * FROM vendors ORDER BY name').all());
        if (p === '/api/vendors' && req.method === 'POST') {
          const b = await readBody(req);
          const name = String(b.name || '').trim().slice(0, 80);
          if (!name) return send(400, { error: 'اسم المورد مطلوب' });
          db.prepare('INSERT OR IGNORE INTO vendors(name,phone,terms_days) VALUES(?,?,?)').run(name, String(b.phone || '').slice(0, 20), +(b.terms_days || 30));
          return send(200, { ok: true });
        }

        return send(404, { error: 'not found' });
      }

      // ---------- static ----------
      if (p.startsWith('/shared/')) {
        if (!/^(fh-ui\.js|fh-ui\.css)$/.test(p.slice(8))) { res.writeHead(404, SEC); return res.end('not found'); }
        const sd = path.join(__dirname, '..', '..', 'shared');
        const sf = path.join(sd, path.normalize(p.slice(8)));
        if (sf.startsWith(sd) && fs.existsSync(sf)) { res.writeHead(200, { ...SEC, 'content-type': MIME[path.extname(sf)] || 'application/octet-stream', 'cache-control': 'no-cache' }); return fs.createReadStream(sf).pipe(res); }
        res.writeHead(404, SEC); return res.end('not found');
      }
      let file = p === '/' ? '/index.html' : p;
      const full = path.join(__dirname, 'public', path.normalize(file).replace(/^(\.\.[/\\])+/, ''));
      if (full.startsWith(path.join(__dirname, 'public')) && fs.existsSync(full) && fs.statSync(full).isFile()) {
        const ext = path.extname(full);
        const etag = 'W/"' + fs.statSync(full).size + '-' + Math.floor(fs.statSync(full).mtimeMs) + '"';
        const headers = { ...SEC, 'content-type': MIME[ext] || 'application/octet-stream', etag, 'cache-control': ext === '.html' || full.endsWith('sw.js') ? 'no-cache' : 'public, max-age=86400' };
        if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); return res.end(); }
        res.writeHead(200, headers);
        return fs.createReadStream(full).pipe(res);
      }
      // v3.81: القاعدة المشتركة — ملف ناقص = 404 JSON، غير كده صفحة HTML 404 عادية
      if (!fb.allowPage(p, res, 'accounts')) return;
      res.writeHead(404, { ...SEC, 'content-type': 'text/html; charset=utf-8' });
      return res.end('<!doctype html><html dir="rtl" lang="ar"><meta charset="utf-8"><title>مش موجود</title><body style="font-family:system-ui;padding:40px"><h1>الصفحة مش موجودة</h1><p><a href="/">ارجع للدفتر</a></p>');
    } catch (e) {
      if (e instanceof Reject) return send(e.code || 400, { error: e.message });
      console.error('request failed', req.method, String(req.url).split('?')[0], e && e.message);
      try { send(500, { error: 'حصل خطأ في السيرفر' }); } catch { /* headers already sent */ }
    }
  });
}

// Daily consistent backup (VACUUM INTO) next to the database, keeps the last 14. Never touches the live file.
function dailyBackup(db) {
  try {
    if (!DB_PATH || DB_PATH === ':memory:') return null;
    const dir = path.join(path.dirname(DB_PATH), 'backups');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'ledger-' + new Date().toISOString().slice(0, 10) + '.db');
    if (fs.existsSync(file)) return null;
    db.exec("VACUUM INTO '" + file.replace(/'/g, "''") + "'");
    const old = fs.readdirSync(dir).filter((f) => /^ledger-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort().slice(0, -14);
    for (const f of old) fs.unlinkSync(path.join(dir, f));
    return file;
  } catch (e) { console.error('backup failed:', e.message); return null; }
}


// ---- backup download / staged restore (top management only). Restore is staged as <db>.restore and swapped in at the next start,
// because the open database cannot be replaced safely while the server runs. Works the same on Windows.
function applyStagedRestore(file = DB_PATH) {
  try {
    const rf = file + '.restore';
    if (file === ':memory:' || !fs.existsSync(rf)) return;
    if (fs.existsSync(file)) fs.renameSync(file, file + '.before-restore-' + Date.now());
    for (const x of ['-wal', '-shm']) { try { fs.unlinkSync(file + x); } catch {} }
    fs.renameSync(rf, file);
    console.log('Backup restored from ' + rf);
  } catch (e) { console.error('restore apply failed:', e.message); }
}
function readRaw(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Reject(413, 'الملف أكبر من المسموح')); try { req.pause(); } catch (e) { req.destroy(); } return; } chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
function accFacts(d) { try { const r = d.prepare('SELECT count(*) c, max(day) m FROM journals').get(); const l = d.prepare('SELECT count(*) c FROM lines').get(); return { rows: r.c, lines: l.c, latest: r.m }; } catch (e) { return { rows: null, latest: null }; } }
function stageRestore(buf, file = DB_PATH, opt = {}) {
  if (!Buffer.isBuffer(buf) || buf.length < 100 || buf.subarray(0, 15).toString('latin1') !== 'SQLite format 3') throw new Reject(400, 'الملف مش نسخة احتياطية صالحة');
  const tmp = file + '.upload-' + Date.now();
  fs.writeFileSync(tmp, buf);
  let probe;
  try {
    probe = new DatabaseSync(tmp, { readOnly: true });
    const ic = probe.prepare('PRAGMA integrity_check').get();
    if (!ic || Object.values(ic)[0] !== 'ok') throw new Reject(400, 'النسخة تالفة (فشل فحص السلامة)');
    for (const t of ['accounts', 'journals']) { if (!probe.prepare("SELECT 1 x FROM sqlite_master WHERE type='table' AND name=?").get(t)) throw new Reject(400, 'النسخة دي مش بتاعة دفتر الحسابات'); }
    opt.bak = accFacts(probe);
  } catch (e) { try { probe && probe.close(); } catch {} try { fs.unlinkSync(tmp); } catch {} if (e instanceof Reject) throw e; throw new Reject(400, 'الملف مش قاعدة بيانات صالحة'); }
  probe.close();
  // v2.59 (طلب المستخدم 2026-12-04): مقارنة بالأرقام. نسخة أقدم من الحالية = 409 إلا بموافقة صريحة، والـdry_run بيرجّع الأرقام بس
  if (opt.db) {
    const cur = accFacts(opt.db), bak = opt.bak, older = !!(bak && ((bak.latest && cur.latest && String(bak.latest) < String(cur.latest)) || (bak.rows != null && cur.rows != null && bak.rows < cur.rows)));
    const message = (older ? 'النسخة أقدم من الدفتر الحالي: ' : 'هيتم استبدال الدفتر الحالي: ') + `النسخة فيها ${bak.rows} قيد لآخر يوم ${bak.latest}، والحالي فيه ${cur.rows} قيد لآخر يوم ${cur.latest}.`;
    opt.result = { current: cur, backup: bak, older, message };
    if (opt.dry) { try { fs.unlinkSync(tmp); } catch {} opt.stop = 'dry'; return; }
    if (older && !opt.allowOlder) { try { fs.unlinkSync(tmp); } catch {} opt.stop = 'older'; return; }
  }
  fs.renameSync(tmp, file + '.restore');
}

function start() {
  applyStagedRestore();
  const db = openDb();
  const REAL = process.env.ACC_REAL === '1' || process.env.NODE_ENV === 'production';
  // v3.10: التشغيل الحقيقي بيرفض يقوم على قاعدة فيها بيانات عرض — والرفض آمن: لو مش قادر يقرا القاعدة بيقف كمان.
  if (REAL && process.env.ACC_ALLOW_DEMO !== '1') {
    let demo = false;
    try { demo = !!db.prepare("SELECT 1 FROM journals WHERE event_id='seed-marker'").get(); }
    catch (e) { console.error('مرفوض التشغيل في الوضع الحقيقي: مش قادر أتأكد من بيانات العرض (' + e.message + ').'); process.exit(1); }
    if (demo) {
      console.error('مرفوض التشغيل في الوضع الحقيقي: قاعدة البيانات دي فيها بيانات عرض (دفتر الديمو).');
      console.error('   امسح بيانات العرض أو اعمل قاعدة جديدة ببياناتك، وشغّل تاني. للعرض المؤقت بس: ACC_ALLOW_DEMO=1.');
      process.exit(1);
    }
  }
  if (!process.env.ACC_OWNER_PASSWORD) {
    const r0 = db.prepare("SELECT v FROM settings WHERE k='owner_pass_hash'").get();
    if (r0) OWNER_HASH = r0.v; // تنصيبة قديمة: كلمة السر زي ما هي
    // مفيش كلمة مولّدة ومفيش طباعة: أول تشغيل بيفتح شاشة «اختار كلمة السر» من نفس الجهاز
    if (OWNER_HASH && !kvSetting(db, 'owner_pw_set')) { try { db.prepare("INSERT INTO settings(k,v) VALUES('owner_pw_set','1')").run(); } catch (e) {} } // تنصيبة قديمة: الإعداد خلص خلاص
  }
  FEAT.ensureFeatureTable(db);
  const server = createServer(db);
  server.headersTimeout = 15000; server.requestTimeout = 60000; server.keepAliveTimeout = 5000; server.maxHeadersCount = 60; // slow-client (slowloris) limits
  require('../../shared/schema-ready.cjs').mark(db, 'accounts', 1); // v2.69: علامة جاهزية بعد كل الترحيلات
  // schema_migrations-baseline: بيسجّل الترحيل الأساسي (v1) بعد ما الأعمدة كلها اتظبطت فوق
  try { M.run(db, 'accounts', [{ v: 1, name: 'baseline-columns', up: () => {} }]); } catch (e) { console.error('[migrations] accounts baseline: ' + (e && e.message)); process.exit(78); }
  server.listen(PORT, process.env.HOST || (process.env.FH_LAN === '1' ? '0.0.0.0' : '127.0.0.1'), () => {
    console.log('Nour El Bahr ledger on http://' + (process.env.HOST || '127.0.0.1') + ':' + PORT);
  });
  dailyBackup(db);
  const bk = setInterval(() => dailyBackup(db), 60 * 60_000); bk.unref();
  const tick = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of sessions) if (v.exp < now) sessions.delete(k);
    for (const [k, v] of fails) if (now - v.t > 10 * 60_000) fails.delete(k);
    for (const [k, v] of rl) if (now - v.t > 10 * 60_000) rl.delete(k);
  }, 5 * 60_000);
  tick.unref();
  return server;
}

if (require.main === module) start();

module.exports = {
  customerStatement, arAging, postCustomerInvoice, postCustomerReceipt, registerCheque, settleCheque, listCheques,
  openDb, createServer, start, postEntry, postSale, postPurchase, postPayroll, postExpense, postDayClose, postSettlement, feedSummary, feedMovements,
  trialBalance, postDayClose, postLoanCharge, postTransfer, postTransferRelease, incomeStatement, balanceSheet, cashFlow, vatReport, apAging, vendorStatement, postVendorPayment, dailyDigest,
  postStock, postDayCloseReopen, splitVat, setting, setSetting, ACCOUNT, CHART, EXPENSE_BUCKETS, r2, VERSION,
  postAsset, assetsList, runDepreciation, disposeAsset,
};
