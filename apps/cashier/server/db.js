import Database from './sqlite-compat.cjs';
import { fileURLToPath } from 'url';
import path from 'path';
import fs from 'fs';
import M from '../../../shared/migrate.cjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(__dirname, '..', 'data');
if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

export const DB_FILE = process.env.DB_PATH || path.join(dataDir, 'demo.db');
export const db = new Database(DB_FILE);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name_ar TEXT NOT NULL,
  name_en TEXT NOT NULL,
  color TEXT DEFAULT '#E8B429',
  sort INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS suppliers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT,
  notes TEXT
);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sku TEXT UNIQUE,
  barcode TEXT UNIQUE,
  name_ar TEXT NOT NULL,
  name_en TEXT NOT NULL,
  category_id INTEGER REFERENCES categories(id),
  unit TEXT DEFAULT 'قطعة',
  cost REAL DEFAULT 0,
  price REAL NOT NULL,
  stock REAL DEFAULT 0,
  low_stock_at REAL DEFAULT 5,
  supplier_id INTEGER REFERENCES suppliers(id),
  is_active INTEGER DEFAULT 1,
  vat_included INTEGER DEFAULT 1,
  track_stock INTEGER DEFAULT 1,
  sold_out_date TEXT
);


CREATE TABLE IF NOT EXISTS drivers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  branch TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT,
  is_active INTEGER DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS zones (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  branch TEXT NOT NULL,
  name TEXT NOT NULL,
  fee REAL DEFAULT 0,
  min_order REAL DEFAULT 0,
  free_over REAL DEFAULT 0,
  eta_minutes INTEGER DEFAULT 45
);

CREATE TABLE IF NOT EXISTS customer_addresses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL,
  label TEXT,
  area TEXT, street TEXT, building TEXT, floor TEXT, flat TEXT, landmark TEXT,
  last_used_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS driver_settlements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  driver_id INTEGER NOT NULL,
  expected REAL NOT NULL,
  counted REAL NOT NULL,
  variance REAL NOT NULL,
  orders_count INTEGER DEFAULT 0,
  note TEXT,
  settled_by TEXT,
  branch TEXT,
  created_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT,
  phone_norm TEXT,
  phone_type TEXT,
  loyalty_points REAL DEFAULT 0,
  notes TEXT,
  blocked INTEGER DEFAULT 0,
  blocked_reason TEXT,
  marketing_opt_in INTEGER DEFAULT 0,
  order_count INTEGER DEFAULT 0,
  total_spent REAL DEFAULT 0,
  first_order_at TEXT,
  last_order_at TEXT,
  created_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS tables_map (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  seats INTEGER DEFAULT 4,
  status TEXT DEFAULT 'free' CHECK (status IN ('free','occupied','bill')),
  current_order_id INTEGER,
  floor INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS floors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS cook_methods (
  code TEXT PRIMARY KEY,
  name_ar TEXT NOT NULL,
  name_en TEXT DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS captains (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  branch TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  pin TEXT NOT NULL,
  pin_hash TEXT,
  role TEXT NOT NULL DEFAULT 'cashier' CHECK (role IN ('owner','manager','cashier')),
  is_active INTEGER DEFAULT 1,
  perms TEXT
);


CREATE TABLE IF NOT EXISTS shifts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cashier_name TEXT NOT NULL,
  opened_at TEXT DEFAULT (datetime('now','localtime')),
  closed_at TEXT,
  opening_cash REAL DEFAULT 0,
  closing_cash REAL,
  expected_cash REAL,
  difference REAL,
  notes TEXT,
  status TEXT DEFAULT 'open' CHECK (status IN ('open','closed'))
);

CREATE TABLE IF NOT EXISTS deferred_settlements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  shift_id INTEGER REFERENCES shifts(id),
  amount REAL NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('cash','vodafone_cash','instapay')),
  created_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shift_id INTEGER NOT NULL REFERENCES shifts(id),
  amount REAL NOT NULL,
  reason TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS recipe_steps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id),
  position INTEGER NOT NULL,
  text TEXT NOT NULL
);

-- v2.49: كارت الوصفة اللي الشيف بيشوفه (المحطة + وقت التحضير + الخطوات). الكميات بتتخزن في recipes.
CREATE TABLE IF NOT EXISTS recipe_cards (
  product_id INTEGER PRIMARY KEY REFERENCES products(id),
  station TEXT,
  prep_minutes INTEGER,
  steps TEXT,
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS recipes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id),
  ingredient_id INTEGER NOT NULL REFERENCES products(id),
  qty REAL NOT NULL,
  UNIQUE(product_id, ingredient_id)
);

-- Sale-time recipe consumption snapshot: preserves historical COGS and the
-- exact quantities a return must restore, immune to later recipe/cost edits.
CREATE TABLE IF NOT EXISTS order_item_consumptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_item_id INTEGER NOT NULL REFERENCES order_items(id),
  ingredient_id INTEGER NOT NULL REFERENCES products(id),
  qty_per_unit REAL NOT NULL,
  unit_cost REAL NOT NULL,
  qty_total REAL NOT NULL DEFAULT 0,
  qty_returned REAL NOT NULL DEFAULT 0
);


CREATE TABLE IF NOT EXISTS branches (
  code TEXT PRIMARY KEY,
  name_ar TEXT NOT NULL,
  name_en TEXT NOT NULL,
  currency TEXT DEFAULT 'EGP',
  visible INTEGER DEFAULT 1
);

CREATE TABLE IF NOT EXISTS fh_offers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  branch TEXT NOT NULL,
  sku TEXT NOT NULL,
  price REAL NOT NULL,
  days TEXT,
  h_from INTEGER,
  h_to INTEGER,
  channels TEXT
);

-- التحصيلات والمدفوعات النقدية خارج المبيعات (collections / payouts ledger)
CREATE TABLE IF NOT EXISTS vault_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('collect','payout')),
  method TEXT NOT NULL CHECK (method IN ('cash','vodafone_cash','instapay')),
  amount REAL NOT NULL,
  note TEXT,
  branch TEXT NOT NULL,
  user_name TEXT,
  shift_id INTEGER REFERENCES shifts(id),
  created_at TEXT DEFAULT (datetime('now','localtime'))
);

-- outbox for Nour El Bahr contract events (sale/refund) pushed to cost-control
CREATE TABLE IF NOT EXISTS fh_events (
  event_id TEXT PRIMARY KEY,
  ts TEXT NOT NULL,
  branch TEXT NOT NULL,
  order_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('paid','refunded','waste')),
  payload TEXT NOT NULL,
  sent INTEGER DEFAULT 0,
  attempts INTEGER DEFAULT 0,
  last_error TEXT,
  created_at TEXT DEFAULT (datetime('now','localtime')),
  sent_at TEXT
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_name TEXT,
  role TEXT,
  action TEXT NOT NULL,
  details TEXT,
  created_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  receipt_no TEXT UNIQUE,
  order_type TEXT DEFAULT 'takeaway' CHECK (order_type IN ('dine_in','takeaway','delivery','retail')),
  table_id INTEGER REFERENCES tables_map(id),
  customer_id INTEGER REFERENCES customers(id),
  shift_id INTEGER REFERENCES shifts(id),
  status TEXT DEFAULT 'held' CHECK (status IN ('held','paid','void','returned','partially_returned')),
  kitchen_status TEXT DEFAULT 'pending' CHECK (kitchen_status IN ('pending','preparing','done')),
  subtotal REAL DEFAULT 0,
  discount_amount REAL DEFAULT 0,
  discount_percent REAL DEFAULT 0,
  vat_amount REAL DEFAULT 0,
  total REAL DEFAULT 0,
  notes TEXT,
  created_at TEXT DEFAULT (datetime('now','localtime')),
  paid_at TEXT
);

CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  product_id INTEGER REFERENCES products(id),
  name TEXT NOT NULL,
  qty REAL NOT NULL,
  unit TEXT DEFAULT 'قطعة',
  unit_price REAL NOT NULL,
  discount REAL DEFAULT 0,
  total REAL NOT NULL,
  returned_qty REAL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  method TEXT NOT NULL CHECK (method IN ('cash','vodafone_cash','instapay','deferred','card','refund_cash','refund_vodafone_cash','refund_instapay','refund_card')),
  amount REAL NOT NULL,
  created_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS returns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  refund_method TEXT DEFAULT 'cash',
  amount REAL NOT NULL,
  reason TEXT,
  created_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS purchases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  supplier_id INTEGER REFERENCES suppliers(id),
  total REAL DEFAULT 0,
  notes TEXT,
  created_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS purchase_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  purchase_id INTEGER NOT NULL REFERENCES purchases(id),
  product_id INTEGER REFERENCES products(id),
  name TEXT NOT NULL,
  qty REAL NOT NULL,
  cost REAL NOT NULL,
  total REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS stock_movements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id),
  change REAL NOT NULL,
  reason TEXT,
  ref TEXT,
  created_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at);
`);

// v3.57: الفيزا/الماستر (card) بقت طريقة دفع مسموحة — عمود method في payments كان CHECK من غيرها،
// وSQLite مابيعدّلش CHECK، فالجدول بيتبني من جديد بنفس الأعمدة + القيمتين الجديدتين (card / refund_card).
// بيشتغل مرة واحدة بس على أي قاعدة قديمة؛ الصفوف كلها بتتنقل زي ما هي.
try {
  const paySql = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='payments'").get()?.sql || '';
  if (paySql && !paySql.includes("'card'")) {
    db.transaction(() => {
      db.exec(`CREATE TABLE payments_mig (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id INTEGER NOT NULL REFERENCES orders(id),
        method TEXT NOT NULL CHECK (method IN ('cash','vodafone_cash','instapay','deferred','card','refund_cash','refund_vodafone_cash','refund_instapay','refund_card')),
        amount REAL NOT NULL,
        created_at TEXT DEFAULT (datetime('now','localtime'))
      )`);
      db.exec('INSERT INTO payments_mig (id,order_id,method,amount,created_at) SELECT id,order_id,method,amount,created_at FROM payments');
      db.exec('DROP TABLE payments');
      db.exec('ALTER TABLE payments_mig RENAME TO payments');
    })();
  }
} catch (e) { console.error('payments card migration failed:', e.message); }
// roles & permissions upgrade: rebuild users with owner role + per-user permission map,
// promote the first active manager to owner (full access, not toggleable)
const _ucols = db.prepare('PRAGMA table_info(users)').all();
if (!_ucols.some(c => c.name === 'perms')) {
  const cols = _ucols.map(c => c.name);
  db.exec('ALTER TABLE users RENAME TO users_old');
  db.exec(`CREATE TABLE users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    pin TEXT NOT NULL DEFAULT '',
    pin_hash TEXT,
    role TEXT NOT NULL DEFAULT 'cashier' CHECK (role IN ('owner','manager','cashier')),
    is_active INTEGER DEFAULT 1,
    perms TEXT
  )`);
  db.exec(`INSERT INTO users (${cols.join(',')}) SELECT ${cols.join(',')} FROM users_old`);
  db.exec('DROP TABLE users_old');
  db.exec("UPDATE users SET role = 'owner' WHERE id = (SELECT MIN(id) FROM users WHERE role = 'manager' AND is_active = 1)");
}


// migrations for existing databases
M.addColumn(db, "products", "supplier_id", "INTEGER REFERENCES suppliers(id)");
M.addColumn(db, "orders", "delivery_fee", "REAL DEFAULT 0");
M.addColumn(db, "orders", "delivery_address", "TEXT");
M.addColumn(db, "orders", "delivery_phone", "TEXT");
M.addColumn(db, "products", "branch", "TEXT DEFAULT ''");
M.addColumn(db, "products", "is_tray", "INTEGER DEFAULT 0");
M.addColumn(db, "products", "max_qty", "REAL");
M.addColumn(db, "products", "daily_price", "INTEGER DEFAULT 0");
M.addColumn(db, "products", "offer_only", "INTEGER DEFAULT 0");
M.addColumn(db, "products", "description", "TEXT DEFAULT ''");
M.addColumn(db, "branches", "hours_open", "TEXT DEFAULT '10:00'");
M.addColumn(db, 'users', 'demo', 'INTEGER DEFAULT 0'); // v3.81: علامة الصفوف التجريبية — التنظيف بيلمس المعلّم بس
M.addColumn(db, "users", "order_types", "TEXT");
M.addColumn(db, "branches", "hours_close", "TEXT DEFAULT '02:00'");
M.addColumn(db, "branches", "accepting_orders", "TEXT DEFAULT 'open'");

// daily per-type order number (kitchen calls "60", not TN-000060): each order
// type counts separately, counters reset every local day. receipt_no stays the
// unique internal key for accounts/invoices/cost linking.
M.addColumn(db, "orders", "daily_seq", "INTEGER");
M.addColumn(db, "orders", "seq_day", "TEXT");
db.exec(`CREATE TABLE IF NOT EXISTS daily_counters (
  day TEXT NOT NULL,
  order_type TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, order_type)
)`);

// daily open/close checklists (coordinator decision d: cashier owns cash float, Z report, rider settlement)
db.exec(`CREATE TABLE IF NOT EXISTS daily_checklist (
  branch TEXT NOT NULL,
  date TEXT NOT NULL,
  item TEXT NOT NULL,
  done INTEGER DEFAULT 0,
  done_by TEXT,
  done_at TEXT,
  PRIMARY KEY (branch, date, item)
)`);
M.addColumn(db, "products", "sold_out_date", "TEXT");
M.addColumn(db, "orders", "branch", "TEXT DEFAULT ''");
M.addColumn(db, "shifts", "branch", "TEXT DEFAULT ''");
// branch isolation: purchases and audit rows belong to a branch,
// so a branch-bound user only ever sees his own branch's rows
M.addColumn(db, "purchases", "branch", "TEXT DEFAULT ''");
M.addColumn(db, "audit_log", "branch", "TEXT DEFAULT ''");
M.addColumn(db, "users", "pin_hash", "TEXT");
M.addColumn(db, "order_items", "cogs_unit", "REAL");
M.addColumn(db, "order_item_consumptions", "qty_total", "REAL NOT NULL DEFAULT 0");
M.addColumn(db, "order_item_consumptions", "qty_returned", "REAL NOT NULL DEFAULT 0");
M.addColumn(db, "products", "favorite", "INTEGER DEFAULT 0");
// أيقونة الصنف على شاشة الكاشير: NULL = افتراضي حسب القسم (شوف catIconFor في POS.jsx)
M.addColumn(db, "products", "icon", "TEXT");
// وقت التثبيت في المفضلة: بيحدد ترتيب المثبتة (الأحدث فوق) — عشان الصنف اللي بتثبته يطلع أول واحد فعلاً
M.addColumn(db, "products", "favorite_at", "TEXT");
// دفتر تغيير السعر: كل تغيير في سعر صنف بيتسجل (مين، إمتى، من كام لكام، وليه)
db.exec(`CREATE TABLE IF NOT EXISTS price_changes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER, product_name TEXT, branch TEXT,
  field TEXT NOT NULL, old_value REAL, new_value REAL,
  user_name TEXT, user_role TEXT, source TEXT, reason TEXT,
  created_at TEXT DEFAULT (datetime('now','localtime'))
)`);
db.exec("CREATE INDEX IF NOT EXISTS idx_price_changes_created ON price_changes(created_at)");
M.addColumn(db, "orders", "points_redeemed", "REAL DEFAULT 0");
M.addColumn(db, "order_items", "kitchen_done", "INTEGER DEFAULT 0");
M.addColumn(db, "order_items", "kitchen_done_at", "TEXT");
M.addColumn(db, "orders", "kitchen_done_at", "TEXT");
M.addColumn(db, "expenses", "category", "TEXT");
M.addColumn(db, "order_items", "note", "TEXT");
M.addColumn(db, "orders", "delivery_status", "TEXT");
M.addColumn(db, "orders", "delivery_name", "TEXT");
M.addColumn(db, "orders", "zone", "TEXT");
M.addColumn(db, "orders", "cod", "INTEGER DEFAULT 0");
M.addColumn(db, "orders", "print_count", "INTEGER DEFAULT 0");
M.addColumn(db, "orders", "eta_minutes", "INTEGER");
M.addColumn(db, "orders", "source", "TEXT DEFAULT 'pos'");
M.addColumn(db, "orders", "driver_id", "INTEGER");
M.addColumn(db, "orders", "assigned_at", "TEXT");
M.addColumn(db, "orders", "out_at", "TEXT");
M.addColumn(db, "orders", "delivered_at", "TEXT");
M.addColumn(db, "orders", "settled_at", "TEXT");
M.addColumn(db, "orders", "failed_reason", "TEXT");
M.addColumn(db, "orders", "order_label", "TEXT");
// v3.81: أعمدة العناوين — إضافة آمنة بترمي لو فشلت (مفيش catch فاضي)
M.ensureColumns(db, 'customers', ['area', 'street', 'building', 'floor', 'flat', 'landmark'].map((c) => [c, 'TEXT']));
M.addColumn(db, "orders", "urgent", "INTEGER DEFAULT 0");
M.addColumn(db, "orders", "captain_id", "INTEGER");
M.addColumn(db, "orders", "captain_name", "TEXT");
M.addColumn(db, "order_items", "cook_method", "TEXT");
// customer spec v1: normalized phones, blocked flag, order stats, richer addresses
// v3.81: أعمدة العملاء — نفس القاعدة: إضافة آمنة، وفشل حقيقي بيوقف الإقلاع
M.addColumn(db, 'customers', 'phone_norm', 'TEXT');
M.addColumn(db, 'customers', 'phone_type', 'TEXT');
M.addColumn(db, 'customers', 'blocked', 'INTEGER DEFAULT 0');
M.addColumn(db, 'customers', 'blocked_reason', 'TEXT');
M.addColumn(db, 'customers', 'marketing_opt_in', 'INTEGER DEFAULT 0');
M.addColumn(db, 'customers', 'order_count', 'INTEGER DEFAULT 0');
M.addColumn(db, 'customers', 'total_spent', 'REAL DEFAULT 0');
M.addColumn(db, 'customers', 'first_order_at', 'TEXT');
M.addColumn(db, 'customers', 'last_order_at', 'TEXT');
M.addColumn(db, 'customer_addresses', 'map_link', 'TEXT');
M.addColumn(db, 'customer_addresses', 'is_default', 'INTEGER DEFAULT 0');
try { db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_phone_norm ON customers(phone_norm) WHERE phone_norm IS NOT NULL"); } catch (e) { /* exists */ }

// Query-speed indexes (Nov 29): safe and idempotent. These columns are filtered or joined on in the
// receipt, reports, customer history and stock screens; without them each lookup scans the whole table.
for (const ddl of [
  'CREATE INDEX IF NOT EXISTS idx_payments_order ON payments(order_id)',
  'CREATE INDEX IF NOT EXISTS idx_returns_order ON returns(order_id)',
  'CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_id)',
  'CREATE INDEX IF NOT EXISTS idx_orders_branch_created ON orders(branch, created_at)',
  'CREATE INDEX IF NOT EXISTS idx_stock_mov_product ON stock_movements(product_id, created_at)',
  'CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at)',
  'CREATE INDEX IF NOT EXISTS idx_purchase_items_purchase ON purchase_items(purchase_id)',
  'CREATE INDEX IF NOT EXISTS idx_consumptions_item ON order_item_consumptions(order_item_id)',
  'CREATE INDEX IF NOT EXISTS idx_print_jobs_status ON print_jobs(status, branch)',
]) { try { db.exec(ddl); } catch (e) { /* table or column missing in an older schema: skip */ } }
// Nov 29: the separate 'retail' (محل) type was folded into takeaway (تيك أواي) by the owner's decision.
try { db.exec("UPDATE orders SET order_type = 'takeaway' WHERE order_type = 'retail'"); } catch (e) { /* orders table may differ */ }
try { db.exec("UPDATE users SET pin = 'hashed' WHERE pin_hash IS NOT NULL AND pin != 'hashed'"); } catch (e) { /* users table may differ */ }


export function getSetting(key, fallback = null) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : fallback;
}

export function setSetting(key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, String(value));
}

export function allSettings() {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const out = {};
  for (const r of rows) out[r.key] = r.value;
  return out;
}

// v2.55: علامة الصف المزروع على الطلبات — كروت /api/cards بتحسب منها «مزروع N». الافتراضي 0 = صف حقيقي.
M.addColumn(db, "orders", "demo", "INTEGER DEFAULT 0");

// v3.81: الأساس اتسجل كترحيل رقم ١ — الأعمدة اللي فوق بتتضاف بترتيبها وبترمي لو فشلت (مفيش catch فاضي)
M.run(db, 'cashier', [{ v: 1, name: 'baseline-columns', up: () => {} }]);
// مرة واحدة: قاعدة اتعمل لها سيد الديمو أصلاً = كل طلباتها مزروعة، فبنعلّمها
try {
  const sd = db.prepare("SELECT value FROM settings WHERE key='mig_delivery_v1'").get();
  const mk = db.prepare('SELECT COUNT(*) AS n FROM orders WHERE demo = 1').get();
  if (sd && sd.value === '1' && mk && mk.n === 0) db.exec("UPDATE orders SET demo = 1 WHERE demo = 0 AND source = 'demo-app'");
} catch (e) { /* ignore */ }
