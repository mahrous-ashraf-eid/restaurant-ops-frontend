// Access control layer: roles, feature x action permission matrix (stored as data),
// auth migrations, machine API keys. Demo build — demo accounts are labeled demo.
import crypto from 'crypto';

export const ROLES = ['owner', 'admin', 'general_manager', 'manager', 'cashier', 'kitchen', 'driver', 'stock_keeper', 'hr_manager', 'employee'];

// feature -> allowed actions
export const FEATURES = {
  pos: ['view'],
  bills: ['view', 'export'],
  tables: ['view', 'edit'],
  kitchen: ['view', 'edit'],
  delivery: ['view', 'create', 'edit'],
  vault: ['view', 'create', 'edit'],
  collections: ['view'], // v3.47: قراءة تحصيلات وردية الكاشير نفسه بس
  dailyprices: ['view', 'edit'],
  inventory: ['view', 'edit', 'export'],
  purchases: ['view', 'create', 'edit'],
  customers: ['view', 'create', 'edit', 'export'],
  menu: ['view', 'create', 'edit', 'delete'],
  reports: ['view', 'export'],
  shifts: ['view', 'create', 'edit'],
  sync: ['view'],
  audit: ['view', 'export'],
  settings: ['view', 'edit'],
  users: ['view', 'create', 'edit'],
  discounts: ['approve'],
  voids_refunds: ['approve'],
  tables_move: ['approve'],
  captains: ['view', 'edit'],
  modifiers: ['view', 'edit'],
  floors: ['view', 'edit'],
  attendance: ['view', 'edit'],
  dayclose: ['view', 'close', 'reopen'],
};

const EVERYTHING = Object.fromEntries(Object.entries(FEATURES).map(([f, acts]) => [f, acts]));

export const ROLE_DEFAULTS = {
  owner: EVERYTHING,
  admin: {
    reports: ['view', 'export'], audit: ['view', 'export'], bills: ['view', 'export'],
    vault: ['view', 'create', 'edit'], purchases: ['view'], customers: ['view', 'export'],
    shifts: ['view'], inventory: ['view', 'export'], menu: ['view'], dailyprices: ['view'],
    tables_move: ['approve'], discounts: ['approve'],
    deferred: ['view'],
    attendance: ['view'],
  },
  manager: {
    pos: ['view'], bills: ['view'], tables: ['view', 'edit'], kitchen: ['view', 'edit'],
    delivery: ['view', 'create', 'edit'], vault: ['view', 'create', 'edit'],
    dailyprices: ['view', 'edit'], inventory: ['view', 'edit', 'export'],
    purchases: ['view', 'create', 'edit'], customers: ['view', 'create', 'edit', 'export'],
    menu: ['view', 'create', 'edit', 'delete'], reports: ['view'],
    shifts: ['view', 'create', 'edit'], sync: ['view'], audit: ['view'],
    settings: ['view', 'edit'], discounts: ['approve'], voids_refunds: ['approve'],
    captains: ['view', 'edit'], modifiers: ['view', 'edit'], floors: ['view', 'edit'],
    attendance: ['view'],
    dayclose: ['view', 'close'],
    deferred: ['view', 'sell', 'settle'],
  },
  cashier: {
    pos: ['view'], bills: ['view'], tables: ['view'], kitchen: ['view'], collections: ['view'],
    customers: ['view', 'create'], delivery: ['view', 'create'],
    captains: ['view'], modifiers: ['view'], floors: ['view'],
    shifts: ['view', 'create', 'edit'], dayclose: ['view', 'close'],
  },
  kitchen: { kitchen: ['view', 'edit'] },
  driver: { delivery: ['view'] },
  stock_keeper: {
    inventory: ['view', 'edit', 'export'], purchases: ['view', 'create', 'edit'],
    menu: ['view'], suppliers: ['view'],
  },
  hr_manager: { attendance: ['view', 'edit'], shifts: ['view'], reports: ['view'] },
  employee: {},
};
// general manager: bound to the branch(es) in allowed_branches, exactly like a plain 'manager'.
// Only the owner and admin are unrestricted.
ROLE_DEFAULTS.general_manager = JSON.parse(JSON.stringify(ROLE_DEFAULTS.manager));
ROLE_DEFAULTS.general_manager.dayclose = ['view', 'close', 'reopen'];
ROLE_DEFAULTS.general_manager.reports = ['view', 'export'];
ROLE_DEFAULTS.general_manager.audit = ['view', 'export'];
ROLE_DEFAULTS.general_manager.bills = ['view', 'export'];
export const UNRESTRICTED_ROLES = ['owner', 'admin'];
// v2.29: the ONE place role groups are defined. A new role is added to ROLES (and to a group here if it belongs in one); other files import these.
export const TOP_MANAGEMENT_ROLES = ['owner', 'admin', 'general_manager']; // edit tax, service, limits and settings
export const MANAGEMENT_ROLES = [...TOP_MANAGEMENT_ROLES, 'manager']; // floor setters, reprint

export function migrateAccess(db, hashSecret) {
  // per-user branch bindings: NULL/empty = unrestricted (owner/admin/manager
  // are always unrestricted by role). Stored as a JSON array of branch codes.
  try { db.exec('ALTER TABLE users ADD COLUMN allowed_branches TEXT'); } catch (e) { /* exists */ }
  // per-user floor bindings (دور معين لكل كاشير): NULL/empty = unrestricted; owner/admin/manager always unrestricted by role. JSON array of floor ids.
  try { db.exec('ALTER TABLE users ADD COLUMN allowed_floors TEXT'); } catch (e) { /* exists */ }
  // widen the users.role CHECK to the full role list (SQLite: rebuild the table)
  const uSql = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'").get()?.sql || '';
  if (uSql.includes("'owner','manager','cashier')") || !uSql.includes('general_manager')) {
    const cols = db.prepare('PRAGMA table_info(users)').all().map(c => c.name);
    db.exec('ALTER TABLE users RENAME TO users_old');
    db.exec(`CREATE TABLE users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      pin TEXT NOT NULL DEFAULT '',
      pin_hash TEXT,
      role TEXT NOT NULL DEFAULT 'cashier' CHECK (role IN (${ROLES.map((r) => "'" + r + "'").join(',')})),
      is_active INTEGER DEFAULT 1,
      perms TEXT,
      allowed_branches TEXT,
      allowed_floors TEXT,
      username TEXT, password_hash TEXT,
      must_change_password INTEGER NOT NULL DEFAULT 0,
      failed_attempts INTEGER NOT NULL DEFAULT 0,
      locked_until TEXT
    )`);
    // v2.71: الجدول الجديد مش فيه كل أعمدة القديم (زي order_types) — نضيف الناقص قبل النسخ
    // عشان الترحيل ما يقعش على قاعدة جديدة (كان بيوقع: table users has no column named order_types).
    try {
      const have = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
      for (const c of cols) if (have.indexOf(c) < 0) { try { db.exec('ALTER TABLE users ADD COLUMN "' + c + '"'); } catch (e) {} }
    } catch (e) {}
    db.exec(`INSERT INTO users (${cols.join(',')}) SELECT ${cols.join(',')} FROM users_old`);
    db.exec('DROP TABLE users_old');
    db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username ON users(username) WHERE username IS NOT NULL");
  }
  try { db.exec("ALTER TABLE users ADD COLUMN username TEXT"); } catch (e) { /* exists */ }
  try { db.exec("ALTER TABLE users ADD COLUMN password_hash TEXT"); } catch (e) { /* exists */ }
  try { db.exec("ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0"); } catch (e) { /* exists */ }
  try { db.exec("ALTER TABLE users ADD COLUMN failed_attempts INTEGER NOT NULL DEFAULT 0"); } catch (e) { /* exists */ }
  try { db.exec("ALTER TABLE users ADD COLUMN locked_until TEXT"); } catch (e) { /* exists */ }
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username ON users(username) WHERE username IS NOT NULL");
  db.exec(`CREATE TABLE IF NOT EXISTS role_permissions (
    role TEXT NOT NULL, feature TEXT NOT NULL, action TEXT NOT NULL,
    allowed INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (role, feature, action))`);
  // v2.12: الموردين بقوا لكل فرع. الترحيل مرة واحدة بيربط كل مورد موجود بكل الفروع الحالية،
  // فمفيش مورد بيختفي من حد، والمالك هو اللي يضيّقه بعد كده من شاشة الموردين.
  db.exec(`CREATE TABLE IF NOT EXISTS supplier_branches (
    supplier_id INTEGER NOT NULL, branch_code TEXT NOT NULL, PRIMARY KEY (supplier_id, branch_code))`);
  try {
    const codes = db.prepare('SELECT code FROM branches').all().map(r => r.code);
    const ins = db.prepare('INSERT OR IGNORE INTO supplier_branches (supplier_id, branch_code) VALUES (?,?)');
    for (const sp of db.prepare('SELECT id FROM suppliers').all()) {
      if (!db.prepare('SELECT 1 FROM supplier_branches WHERE supplier_id = ? LIMIT 1').get(sp.id)) for (const c of codes) ins.run(sp.id, c);
    }
  } catch (e) { /* suppliers table not there yet: rows stay unbound and are treated as shared */ }
  // v2.12: العملاء بقوا لكل فرع كمان. الترحيل مرة واحدة بيربط كل عميل موجود بكل الفروع الحالية،
  // فمفيش عميل بيختفي من حد، والمالك هو اللي يضيّقه بعد كده.
  db.exec(`CREATE TABLE IF NOT EXISTS customer_branches (
    customer_id INTEGER NOT NULL, branch_code TEXT NOT NULL, PRIMARY KEY (customer_id, branch_code))`);
  try {
    const codes = db.prepare('SELECT code FROM branches').all().map(r => r.code);
    const ins = db.prepare('INSERT OR IGNORE INTO customer_branches (customer_id, branch_code) VALUES (?,?)');
    for (const c of db.prepare('SELECT id FROM customers').all()) {
      if (!db.prepare('SELECT 1 FROM customer_branches WHERE customer_id = ? LIMIT 1').get(c.id)) for (const code of codes) ins.run(c.id, code);
    }
  } catch (e) { /* customers table not there yet: rows stay unbound and are treated as shared */ }
  db.exec(`CREATE TABLE IF NOT EXISTS api_keys (
    app TEXT PRIMARY KEY, key TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), rotated_at TEXT)`);
  // ordering-read: مفيش مفتاح ثابت في الكود. قاعدة جديدة بتاخد مفتاح عشوائي (32 بايت) بيتخزن هنا بس.
  const hasOrderingKey = db.prepare("SELECT 1 FROM api_keys WHERE app = 'ordering-read' AND active = 1").get();
  if (!hasOrderingKey) db.prepare("INSERT INTO api_keys (app, key, active) VALUES ('ordering-read', ?, 1)").run(crypto.randomBytes(32).toString('hex'));
  db.exec(`CREATE TABLE IF NOT EXISTS attendance_punches (
    id INTEGER PRIMARY KEY AUTOINCREMENT, event_id TEXT UNIQUE,
    employee_code TEXT NOT NULL, branch TEXT, ts TEXT NOT NULL, type TEXT NOT NULL,
    method TEXT, device_id TEXT, source TEXT, demo INTEGER NOT NULL DEFAULT 1,
    forwarded INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')))`);

  // v2.20: جسر كود الموظف مع طاقم + جدول الوصول المؤقت بين الفروع (إعارة/انتداب).
  // users.employee_code = كود الموظف في طاقم (اختياري). مش مفتاح دخول ولا كلمة سر — مجرد ربط.
  try { db.exec('ALTER TABLE users ADD COLUMN employee_code TEXT'); } catch (e) { /* exists */ }
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_employee_code ON users(employee_code) WHERE employee_code IS NOT NULL");
  // temp_grants: كل منحة وصول مؤقت بتيجي من طاقم كحدث موقّع بمفتاح الماكينة.
  // الفروع هنا بتوسّع الشغل التشغيلي بس (كاشير/طاولات/مطبخ/دليفري/حضور) — الفروع الرئيسية وصلاحيات الدور ما بتتغيرش.
  db.exec(`CREATE TABLE IF NOT EXISTS temp_grants (
    event_id TEXT PRIMARY KEY,
    employee_code TEXT NOT NULL,
    branch TEXT NOT NULL,
    starts_at TEXT NOT NULL,
    ends_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','cancelled')),
    loan_id TEXT,
    source TEXT,
    demo INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    cancelled_at TEXT,
    cancel_event_id TEXT)`);
  db.exec('CREATE INDEX IF NOT EXISTS idx_temp_grants_emp ON temp_grants(employee_code, status)');
  // seed permission matrix once
  const count = db.prepare('SELECT COUNT(*) c FROM role_permissions').get().c;
  if (count === 0) {
    const ins = db.prepare('INSERT OR IGNORE INTO role_permissions (role, feature, action, allowed) VALUES (?,?,?,1)');
    for (const [role, feats] of Object.entries(ROLE_DEFAULTS)) {
      for (const [feature, actions] of Object.entries(feats)) {
        for (const action of actions) ins.run(role, feature, action);
      }
    }
  }

  // ensure newer features exist on databases created before them (seed above only runs once)
  const ensurePerm = db.prepare('INSERT OR IGNORE INTO role_permissions (role, feature, action, allowed) VALUES (?,?,?,1)');
  ensurePerm.run('admin', 'tables_move', 'approve');
  ensurePerm.run('manager', 'captains', 'view'); ensurePerm.run('manager', 'captains', 'edit');
  ensurePerm.run('cashier', 'captains', 'view');
  // v3.47: الكاشير يقرا تحصيلات ورديته هو بس
  ensurePerm.run('cashier', 'collections', 'view');
  ensurePerm.run('manager', 'modifiers', 'view'); ensurePerm.run('manager', 'modifiers', 'edit');
  ensurePerm.run('cashier', 'modifiers', 'view');
  ensurePerm.run('manager', 'floors', 'view'); ensurePerm.run('manager', 'floors', 'edit');
  ensurePerm.run('cashier', 'floors', 'view');
  for (const [role, acts] of [['cashier', ['view', 'close']], ['manager', ['view', 'close']], ['general_manager', ['view', 'close', 'reopen']]]) for (const a of acts) ensurePerm.run(role, 'dayclose', a);
  // selling on account (آجل): managers and up sell and settle; admins see it; cashiers need a manager approval on the spot
  for (const [role, acts] of [['manager', ['view', 'sell', 'settle']], ['general_manager', ['view', 'sell', 'settle']], ['admin', ['view']]]) for (const a of acts) ensurePerm.run(role, 'deferred', a);
  // general_manager permissions for databases created before the role existed
  if (!db.prepare("SELECT 1 FROM role_permissions WHERE role = 'general_manager' LIMIT 1").get()) {
    for (const [feature, actions] of Object.entries(ROLE_DEFAULTS.general_manager)) for (const action of actions) ensurePerm.run('general_manager', feature, action);
  }
  // existing managers with no branch binding keep seeing every branch: they become general managers (no lock-out). New managers must be bound.
  // v2.12: مفيش ترقية تلقائية لمدير بلا فروع. المدير العام بقى مقيّد بفروعه كمان،
  // والحساب اللي بلا فروع بيترفض بـ noBranch لحد ما المالك يعيّنله فرع.

  // demo users get demo usernames/passwords (labeled demo everywhere; not real-looking)
  // v3.52: الحسابات القديمة اللي ملهاش username بتاخد اسم الدور + كلمة سر عشوائية (كانت بتاخد كلمة ديمو معروفة)
  for (const username of ['owner', 'manager', 'general-manager', 'cashier']) {
    const u = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
    if (!u) {
      const legacy = db.prepare("SELECT id FROM users WHERE role = ? AND username IS NULL AND is_active = 1 ORDER BY id LIMIT 1")
        .get(username === 'manager' ? 'manager' : username);
      if (legacy) {
        db.prepare('UPDATE users SET username = ?, password_hash = ?, must_change_password = 1 WHERE id = ?')
          .run(username, hashSecret(crypto.randomBytes(12).toString('base64url')), legacy.id);
      }
    }
  }
}

export function makePermHelpers(db) {
  let stmt = null; // prepared on first use: the table may not exist yet when this module loads on a fresh database
  function hasPerm(sess, feature, action) {
    if (!sess) return false;
    if (sess.role === 'owner') return true; // owner: everything, not toggleable
    if (!stmt) stmt = db.prepare('SELECT allowed FROM role_permissions WHERE role = ? AND feature = ? AND action = ?');
    const row = stmt.get(sess.role, feature, action);
    return !!row && !!row.allowed;
  }
  function hasAnyPerm(sess, pairs) {
    return pairs.some(([f, a]) => hasPerm(sess, f, a));
  }
  return { hasPerm, hasAnyPerm };
}

// Route ACL: [path regex, [[feature, action], ...], methods|null(all)]
export const ACL_MUTATIONS = [
  [/^\/products\/\d+\/adjust/, [['inventory', 'edit']], null],
  [/^\/products\/\d+\/sold-out/, [['dailyprices', 'edit'], ['menu', 'edit']], null],
  [/^\/products\/\d+\/recipe/, [['menu', 'edit']], null],
  [/^\/products/, [['menu', 'create'], ['menu', 'edit'], ['menu', 'delete'], ['dailyprices', 'edit']], null],
  [/^\/suppliers/, [['purchases', 'create'], ['purchases', 'edit']], null],
  [/^\/purchases/, [['purchases', 'create'], ['purchases', 'edit']], null],
  [/^\/settings/, [['settings', 'edit']], null],
  // v3.85: إعادة إرسال التيكيتات اللي ما اطبعتش — الكاشير اللي شايف البادچ على شاشة الكاشير
  // لازم يقدر يصلّحه بنفسه (الـpayload المحفوظ هو نفسه، مفيش بيانات جديدة بتطلع).
  [/^\/print\/retry$/, [['pos', 'view'], ['settings', 'edit']], null],
  [/^\/print/, [['settings', 'edit']], null],
  [/^\/drivers/, [['delivery', 'edit']], null],
  [/^\/zones/, [['delivery', 'edit']], null],
  [/^\/delivery/, [['delivery', 'edit']], null],
  [/^\/users/, [['users', 'create'], ['users', 'edit']], null],
  [/^\/customers\/upsert/, null, null], // machine route, key-gated in endpoint
  [/^\/customers/, [['customers', 'create'], ['customers', 'edit']], null],
  [/^\/tables$/, null, null],               // POST /tables: creating a table is a cashier action (working assumption, not confirmed with the user)
  [/^\/tables/, [['tables', 'edit']], null],
  [/^\/expenses/, [['vault', 'create'], ['vault', 'edit']], null],
  [/^\/vault/, [['vault', 'create']], null],
  [/^\/day-close\/reopen/, [['dayclose', 'reopen']], null],
  [/^\/day-close/, [['dayclose', 'close']], null],
  [/^\/shifts\/open/, [['shifts', 'create']], null],
  [/^\/shifts\/close/, [['shifts', 'edit']], null],
  [/^\/backup\/restore/, null, null],        // owner-only in endpoint
  [/^\/backup/, [['reports', 'export']], null],
  [/^\/audit/, [['audit', 'view']], null],
  [/^\/reports/, [['reports', 'view']], null],
  [/^\/integrations\/push-now/, null, null], // owner-only in endpoint
  [/^\/integrations\/shift-rejects\/clear/, null, null], // owner-only in endpoint
  [/^\/integrations\/keys/, null, null],      // owner-only in endpoint
  [/^\/permissions/, null, null],             // owner-only in endpoint
  [/^\/feedback\/\d+\/resolve/, [['audit', 'view']], null],
  [/^\/feedback/, null, null],                 // any signed-in role may report
];

export const ACL_GETS = [
  [/^\/go-live/, null], // session-required; owner check inside
  [/^\/backup/, [['reports', 'export']]],
  [/^\/reports\/z\//, null], // special-cased (cashier own open shift)
  [/^\/reports/, [['reports', 'view']]],
  [/^\/audit/, [['audit', 'view']]],
  [/^\/users/, [['users', 'view']]],
  [/^\/suppliers/, [['purchases', 'view']]],
  [/^\/purchases/, [['purchases', 'view']]],
  [/^\/inventory/, [['inventory', 'view']]],
  [/^\/customers\/winback/, [['customers', 'export']]],
  [/^\/customers/, [['customers', 'view']]],
  [/^\/drivers/, [['delivery', 'view']]],
  [/^\/zones/, [['delivery', 'view']]],
  [/^\/delivery/, [['delivery', 'view']]],
  [/^\/vault/, [['vault', 'view'], ['collections', 'view']]], // v3.47: الكاشير يقرا تحصيلات ورديته بس (التضييق جوه الـendpoint)
  [/^\/expenses/, [['vault', 'view']]],
  [/^\/day-close/, [['dayclose', 'view']]],
  [/^\/shifts$/, [['shifts', 'view']]],
  [/^\/fh-events/, [['sync', 'view']]],
  [/^\/integrations/, [['sync', 'view']]],
  [/^\/kitchen/, [['kitchen', 'view']]],
  [/^\/tables/, [['tables', 'view']]],
  [/^\/home/, [['pos', 'view']]],
  [/^\/cash-recon/, [['reports', 'view']]],
  [/^\/fraud-signals/, [['audit', 'view']]],
  [/^\/attendance/, [['attendance', 'view']]],
  [/^\/permissions/, null], // session-required only; owner check inside
  [/^\/temp-access/, null], // session-required; top-management check inside
  [/^\/events\/attendance/, [['attendance', 'view']]],
  [/^\/feedback/, [['audit', 'view']]],
];

export function newApiKey() {
  return 'fhk_' + crypto.randomBytes(24).toString('hex');
}
