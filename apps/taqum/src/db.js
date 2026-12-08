'use strict';
// Database layer: schema + connection. Seed lives in scripts/seed.js.
const { DatabaseSync } = require('node:sqlite');
const M = require('../../../shared/migrate.cjs');
const path = require('path');
const fs = require('fs');

const DB_PATH = process.env.TAQUUM_DB || path.join(__dirname, '..', 'data', 'taqum.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS branches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL,
  slug TEXT DEFAULT '',
  name_ar TEXT NOT NULL,
  name_en TEXT DEFAULT '',
  country TEXT DEFAULT 'مصر',
  city TEXT DEFAULT '',
  active INTEGER DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS employees (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL,              -- DEM-0001 global code, never reused
  name_ar TEXT NOT NULL,
  name_en TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  national_id TEXT DEFAULT '',            -- never leaves Taqum
  branch_id INTEGER REFERENCES branches(id),
  dept TEXT DEFAULT '',
  job_title TEXT DEFAULT '',
  platform_role TEXT DEFAULT 'employee',  -- cashier|kitchen|driver|stock_keeper|hr_manager|branch_manager|admin|employee
  hire_date TEXT DEFAULT '',
  contract_type TEXT DEFAULT 'دوام كامل',
  base_salary REAL DEFAULT 0,             -- never leaves Taqum
  insurance_salary REAL DEFAULT 0,
  insurance_number TEXT DEFAULT '',
  weekly_day_off INTEGER DEFAULT 6,       -- weekday 0..6 (Friday is a normal workday)
  kiosk_pin_hash TEXT DEFAULT '',
  status TEXT DEFAULT 'active',           -- active|inactive
  notes TEXT DEFAULT '',
  demo INTEGER DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  display_name TEXT DEFAULT '',
  role TEXT NOT NULL DEFAULT 'employee',  -- owner|admin|hr_manager|branch_manager|employee
  employee_id INTEGER REFERENCES employees(id),
  branch_id INTEGER REFERENCES branches(id), -- scope for branch_manager
  must_change INTEGER DEFAULT 1,
  active INTEGER DEFAULT 1,
  failed_attempts INTEGER DEFAULT 0,
  locked_until TEXT,
  last_login TEXT,
  demo INTEGER DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  expires_at TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS role_permissions (
  role TEXT NOT NULL,
  feature TEXT NOT NULL,
  action TEXT NOT NULL,                   -- view|create|edit|delete|export|approve|use
  allowed INTEGER DEFAULT 1,
  UNIQUE(role, feature, action)
);
CREATE TABLE IF NOT EXISTS user_overrides (
  user_id INTEGER NOT NULL REFERENCES users(id),
  feature TEXT NOT NULL,
  action TEXT NOT NULL,
  allowed INTEGER NOT NULL,
  UNIQUE(user_id, feature, action)
);
CREATE TABLE IF NOT EXISTS shifts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  branch_id INTEGER REFERENCES branches(id),
  name_ar TEXT NOT NULL,
  start_time TEXT NOT NULL,               -- "HH:MM"
  end_time TEXT NOT NULL,                 -- "HH:MM"; overnight when end<=start
  grace_min INTEGER DEFAULT 15,
  ot_after_min INTEGER DEFAULT 30,        -- OT counts after this many min past shift end
  active INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS employee_shifts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  weekday INTEGER NOT NULL,               -- 0..6
  shift_id INTEGER NOT NULL REFERENCES shifts(id),
  UNIQUE(employee_id, weekday, shift_id)  -- multiple shifts per weekday = split shift
);
CREATE TABLE IF NOT EXISTS schedule_overrides (
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  date TEXT NOT NULL,                    -- YYYY-MM-DD; wins over employee_shifts for this date
  shift_id INTEGER NOT NULL REFERENCES shifts(id),
  reason TEXT DEFAULT '',
  source TEXT DEFAULT 'swap',            -- swap|manual
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE(employee_id, date)
);
CREATE TABLE IF NOT EXISTS shift_swaps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  requester_id INTEGER NOT NULL REFERENCES employees(id),
  target_id INTEGER NOT NULL REFERENCES employees(id),
  date TEXT NOT NULL,
  reason TEXT DEFAULT '',
  status TEXT DEFAULT 'pending_peer',    -- pending_peer|pending_manager|approved|rejected|declined|cancelled
  peer_decided_at TEXT,
  decided_by TEXT,
  decided_at TEXT,
  note TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS holidays (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  name_ar TEXT NOT NULL,
  UNIQUE(date, name_ar)
);
CREATE TABLE IF NOT EXISTS devices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  serial TEXT UNIQUE NOT NULL,
  name TEXT DEFAULT '',
  branch_id INTEGER REFERENCES branches(id),
  type TEXT DEFAULT 'zk_adms',            -- zk_adms|kiosk|phone
  last_seen TEXT,
  active INTEGER DEFAULT 1,
  demo INTEGER DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS punches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT UNIQUE NOT NULL,          -- idempotency key
  employee_code TEXT NOT NULL,            -- code only; no biometric data stored
  branch_id INTEGER REFERENCES branches(id),
  ts TEXT NOT NULL,
  type TEXT NOT NULL,                     -- in|out|break_start|break_end
  method TEXT NOT NULL,                   -- fingerprint|passkey|pin|manual
  device_id TEXT DEFAULT '',
  source TEXT NOT NULL,                   -- terminal|kiosk|web|phone|manual
  verify_mode TEXT DEFAULT '',
  demo INTEGER DEFAULT 1,
  raw TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_punches_code_ts ON punches(employee_code, ts);
CREATE INDEX IF NOT EXISTS idx_punches_branch_ts ON punches(branch_id, ts);
CREATE TABLE IF NOT EXISTS punch_fixes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_code TEXT NOT NULL,
  punch_ts TEXT NOT NULL,
  type TEXT NOT NULL,
  action TEXT NOT NULL,                   -- add|void
  reason TEXT NOT NULL,
  by_user TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS fix_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL,
  date TEXT NOT NULL,
  punch_time TEXT NOT NULL,
  type TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT DEFAULT 'pending',
  decided_by TEXT,
  decided_at TEXT,
  decision_note TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS exception_reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  employee_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  note TEXT DEFAULT '',
  by_user TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE(date, employee_id, kind)
);
CREATE TABLE IF NOT EXISTS attendance_daily (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  date TEXT NOT NULL,
  branch_id INTEGER,
  shift_id INTEGER,
  first_in TEXT, last_out TEXT,
  worked_min INTEGER DEFAULT 0,
  break_min INTEGER DEFAULT 0,
  late_min INTEGER DEFAULT 0,
  ot_min INTEGER DEFAULT 0,
  status TEXT DEFAULT 'absent',           -- present|late|absent|leave|off|holiday
  flags TEXT DEFAULT '[]',                -- missing_out, double_punch, no_shift...
  computed_at TEXT DEFAULT (datetime('now')),
  UNIQUE(employee_id, date)
);
CREATE INDEX IF NOT EXISTS idx_daily_date_branch ON attendance_daily(date, branch_id);
CREATE TABLE IF NOT EXISTS leaves (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  type TEXT NOT NULL,                     -- annual|sick|unpaid|emergency
  from_date TEXT NOT NULL,
  to_date TEXT NOT NULL,
  reason TEXT DEFAULT '',
  status TEXT DEFAULT 'pending',          -- pending|approved|rejected
  decided_by TEXT DEFAULT '',
  decided_at TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS comp_grants (
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  date TEXT NOT NULL,                    -- the rest_worked day that earned a comp day
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE(employee_id, date)
);
CREATE TABLE IF NOT EXISTS leave_balances (
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  year INTEGER NOT NULL,
  type TEXT NOT NULL,
  total REAL DEFAULT 0,
  used REAL DEFAULT 0,
  UNIQUE(employee_id, year, type)
);
CREATE TABLE IF NOT EXISTS advances (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  amount REAL NOT NULL,
  date TEXT NOT NULL,
  reason TEXT DEFAULT '',
  status TEXT DEFAULT 'open',             -- open|deducted
  deducted_run_id INTEGER,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS adjustments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  kind TEXT NOT NULL,                     -- bonus|penalty
  amount REAL NOT NULL,
  month TEXT NOT NULL,                    -- YYYY-MM
  reason TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS payroll_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  label_ar TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS payroll_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  month TEXT NOT NULL,
  branch_id INTEGER,
  status TEXT DEFAULT 'draft',            -- draft|final
  note TEXT DEFAULT '',
  created_by TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE(month, branch_id)
);
CREATE TABLE IF NOT EXISTS payroll_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id INTEGER NOT NULL REFERENCES payroll_runs(id),
  employee_id INTEGER NOT NULL,
  code TEXT DEFAULT '',
  name TEXT DEFAULT '',
  branch TEXT DEFAULT '',
  days_worked REAL DEFAULT 0,
  absent_days REAL DEFAULT 0,
  unpaid_days REAL DEFAULT 0,
  late_min INTEGER DEFAULT 0,
  ot_min INTEGER DEFAULT 0,
  base REAL DEFAULT 0,
  ot_pay REAL DEFAULT 0,
  late_deduct REAL DEFAULT 0,
  absence_deduct REAL DEFAULT 0,
  insurance_emp REAL DEFAULT 0,
  tax REAL DEFAULT 0,
  advances REAL DEFAULT 0,
  penalties REAL DEFAULT 0,
  bonuses REAL DEFAULT 0,
  net REAL DEFAULT 0,
  details TEXT DEFAULT '{}'
);
-- Tips (الإكراميات): money is stored as integer piasters so the distributed sum always equals the pool exactly.
CREATE TABLE IF NOT EXISTS tip_points (
  employee_id INTEGER PRIMARY KEY REFERENCES employees(id),
  points REAL NOT NULL DEFAULT 1,        -- fractions allowed (0.25, 1.5, ...); unset employee = 1
  updated_by TEXT DEFAULT '',
  updated_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS tip_role_weights (
  role TEXT PRIMARY KEY,                 -- platform_role
  weight REAL NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS tip_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  month TEXT NOT NULL,                   -- YYYY-MM
  branch_id INTEGER NOT NULL DEFAULT 0,  -- 0 = كل الفروع
  method TEXT NOT NULL,                  -- hours|roles|equal|points
  total_piasters INTEGER NOT NULL,
  note TEXT DEFAULT '',
  created_by TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE(month, branch_id)
);
CREATE TABLE IF NOT EXISTS tip_run_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id INTEGER NOT NULL REFERENCES tip_runs(id),
  employee_id INTEGER NOT NULL,
  code TEXT DEFAULT '',
  name TEXT DEFAULT '',
  branch TEXT DEFAULT '',
  basis REAL DEFAULT 0,                  -- hours-as-minutes | role weight | 1 | points
  share_piasters INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_tip_items_run ON tip_run_items(run_id);
CREATE TABLE IF NOT EXISTS integration_keys (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  app TEXT NOT NULL,                      -- cost|owner|cashier|ordering
  api_key TEXT UNIQUE NOT NULL,
  direction TEXT DEFAULT 'in',            -- in (they read us) | out (we push)
  target_url TEXT DEFAULT '',
  active INTEGER DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS outbound_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  target TEXT NOT NULL,
  path TEXT NOT NULL,
  payload TEXT NOT NULL,
  status TEXT DEFAULT 'pending',          -- pending|sent|failed
  attempts INTEGER DEFAULT 0,
  last_error TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now')),
  sent_at TEXT
);
CREATE TABLE IF NOT EXISTS webauthn_credentials (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  credential_id TEXT UNIQUE NOT NULL,
  public_key TEXT NOT NULL,
  counter INTEGER DEFAULT 0,
  transports TEXT DEFAULT '',
  device_name TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  username TEXT DEFAULT '',
  action TEXT NOT NULL,
  entity TEXT DEFAULT '',
  entity_id TEXT DEFAULT '',
  details TEXT DEFAULT '',
  ip TEXT DEFAULT '',
  ts TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_audit_ts ON audit_log(ts);
CREATE INDEX IF NOT EXISTS idx_punches_ts ON punches(ts);
CREATE INDEX IF NOT EXISTS idx_outbound_status ON outbound_events(status, id);
`;

db.exec(SCHEMA);
// Demo migrations (idempotent)
M.addColumn(db, "users", "branches", "TEXT DEFAULT ''");
M.addColumn(db, "branches", "lat", "REAL");
M.addColumn(db, "branches", "slug", "TEXT");
M.addColumn(db, "branches", "lon", "REAL");
M.addColumn(db, "branches", "geofence_radius", "INTEGER DEFAULT 150");
M.addColumn(db, "attendance_daily", "ot_night_min", "INTEGER DEFAULT 0");
M.addColumn(db, "attendance_daily", "rest_min", "INTEGER DEFAULT 0");
M.addColumn(db, "attendance_daily", "holiday_min", "INTEGER DEFAULT 0");
M.addColumn(db, "employees", "import_batch_id", "INTEGER");
M.addColumn(db, "employees", "termination_date", "TEXT");
// Natural-key dedupe hardening: collapse exact replays (employee+ts+type) at the DB level,
// then enforce it so concurrent writers can never double-insert. Pre-clean keeps old demo DBs migratable.
try { db.exec('DELETE FROM punches WHERE id NOT IN (SELECT MIN(id) FROM punches GROUP BY employee_code, ts, type)'); } catch { /* fresh */ }
try { db.exec('CREATE UNIQUE INDEX idx_punches_natural ON punches(employee_code, ts, type)'); } catch { /* exists */ }
db.exec(`CREATE TABLE IF NOT EXISTS import_batches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT DEFAULT (datetime('now')),
  file_name TEXT DEFAULT '',
  total_rows INTEGER DEFAULT 0,
  inserted INTEGER DEFAULT 0,
  rejected INTEGER DEFAULT 0,
  status TEXT DEFAULT 'active',             -- active|undone
  undone_at TEXT, undone_by INTEGER
)`);
M.addColumn(db, "import_batches", "idem_key", "TEXT");
try { db.exec('CREATE UNIQUE INDEX idx_import_batches_idem ON import_batches(idem_key) WHERE idem_key IS NOT NULL'); } catch { /* exists */ }
db.exec(`CREATE TABLE IF NOT EXISTS problem_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER, username TEXT,
  screen TEXT DEFAULT '',
  message TEXT NOT NULL,
  severity TEXT DEFAULT 'bug',              -- bug|suggestion|question
  status TEXT DEFAULT 'open',               -- open|closed
  reply TEXT DEFAULT '',
  closed_by INTEGER, closed_at TEXT,
  created_at TEXT DEFAULT (datetime('now'))
)`);
// Split-shift migration: rebuild employee_shifts without UNIQUE(employee_id, weekday)
{
  const row = db.prepare(`SELECT sql FROM sqlite_master WHERE type='table' AND name='employee_shifts'`).get();
  if (row && /UNIQUE\s*\(employee_id,\s*weekday\)/i.test(row.sql)) {
    db.exec('PRAGMA foreign_keys = OFF');
    db.exec(`BEGIN IMMEDIATE;
      CREATE TABLE employee_shifts_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        employee_id INTEGER NOT NULL REFERENCES employees(id),
        weekday INTEGER NOT NULL,
        shift_id INTEGER NOT NULL REFERENCES shifts(id),
        UNIQUE(employee_id, weekday, shift_id));
      INSERT OR IGNORE INTO employee_shifts_new (employee_id, weekday, shift_id) SELECT employee_id, weekday, shift_id FROM employee_shifts;
      DROP TABLE employee_shifts;
      ALTER TABLE employee_shifts_new RENAME TO employee_shifts;
      COMMIT`);
    db.exec('PRAGMA foreign_keys = ON');
  }
}
M.addColumn(db, "advances", "installment", "REAL DEFAULT 0");
M.addColumn(db, "advances", "remaining", "REAL");
db.exec('UPDATE advances SET remaining=amount WHERE remaining IS NULL');
M.addColumn(db, "devices", "restrict_assigned", "INTEGER DEFAULT 0");
M.addColumn(db, "devices", "allowed_ips", "TEXT DEFAULT ''");
// Which employees are linked to which fingerprint device, with the number each device knows them by (enroll_id).
// A device with restrict_assigned=1 accepts only its linked employees; otherwise it keeps the old behaviour (any employee) but still honours links.
db.exec(`CREATE TABLE IF NOT EXISTS device_employees (
  device_id INTEGER NOT NULL REFERENCES devices(id), employee_id INTEGER NOT NULL REFERENCES employees(id), enroll_id TEXT NOT NULL,
  created_by INTEGER, created_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (device_id, employee_id), UNIQUE (device_id, enroll_id));`);
M.addColumn(db, "advances", "months", "INTEGER");
// Monthly override set by HR for one advance and one payroll month (0 = skip that month). Repayment history = every amount that reduced the balance.
db.exec(`CREATE TABLE IF NOT EXISTS advance_overrides (
  advance_id INTEGER NOT NULL REFERENCES advances(id), month TEXT NOT NULL, amount REAL NOT NULL,
  set_by INTEGER, created_at TEXT DEFAULT (datetime('now')), PRIMARY KEY (advance_id, month));
CREATE TABLE IF NOT EXISTS advance_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT, advance_id INTEGER NOT NULL REFERENCES advances(id),
  amount REAL NOT NULL, kind TEXT NOT NULL,            -- payroll | cash (paid back in hand) | writeoff is not offered
  month TEXT, run_id INTEGER, note TEXT DEFAULT '', by_user INTEGER, date TEXT DEFAULT (date('now','localtime')), created_at TEXT DEFAULT (datetime('now')));
CREATE INDEX IF NOT EXISTS idx_advpay ON advance_payments(advance_id);`);
db.exec(`CREATE TABLE IF NOT EXISTS go_live_items (
  key TEXT PRIMARY KEY,
  label_ar TEXT NOT NULL,
  done INTEGER DEFAULT 0,
  done_by INTEGER, done_at TEXT
)`);
db.exec(`CREATE TABLE IF NOT EXISTS import_batch_rows (
  batch_id INTEGER NOT NULL REFERENCES import_batches(id),
  employee_id INTEGER NOT NULL,
  UNIQUE(batch_id, employee_id)
)`);

db.exec(`CREATE TABLE IF NOT EXISTS branch_loans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  from_branch_id INTEGER NOT NULL,
  to_branch_id INTEGER NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  bonus_per_day REAL NOT NULL DEFAULT 0,
  note TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',   -- active | cancelled
  created_by TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
)`);
db.exec('CREATE INDEX IF NOT EXISTS idx_loans_emp ON branch_loans(employee_id, start_date, end_date)');
M.addColumn(db, "branch_loans", "day_rate", "REAL");

function audit(user, action, entity, entityId, details, ip) {
  db.prepare(`INSERT INTO audit_log (user_id, username, action, entity, entity_id, details, ip) VALUES (?,?,?,?,?,?,?)`)
    .run(user ? user.id : null, user ? user.username : '', action, entity || '', String(entityId || ''), details || '', ip || '');
}

module.exports = { db, audit, DB_PATH };

// Search columns for normalized Arabic name / phone lookup (v0.31)
M.addColumn(db, "employees", "name_search", "TEXT");
M.addColumn(db, "employees", "phone_search", "TEXT");
// v0.76: an account that only ever had one branch keeps it, now written as a one-element set. Nothing is widened here:
// owner and admin stay unrestricted by role, and an account with no branch keeps no branches.
try {
  const rows = db.prepare("SELECT id, branch_id FROM users WHERE (branches IS NULL OR branches='') AND branch_id IS NOT NULL").all();
  const up = db.prepare('UPDATE users SET branches=? WHERE id=?');
  for (const u of rows) up.run(JSON.stringify([Number(u.branch_id)]), u.id);
} catch { /* fresh install, the table is created above */ }
try { db.exec('CREATE INDEX IF NOT EXISTS idx_employees_name_search ON employees(name_search)'); } catch { /* exists */ }
{
  const { normalizeArabic, normalizePhone } = require('./util');
  const rows = db.prepare('SELECT id, name_ar, phone FROM employees WHERE name_search IS NULL').all();
  const up = db.prepare('UPDATE employees SET name_search=?, phone_search=? WHERE id=?');
  for (const r of rows) up.run(normalizeArabic(r.name_ar), normalizePhone(r.phone), r.id);
}

/* Weekly roster (v0.69): per-employee availability, and which branch-weeks were published. */
db.exec(`CREATE TABLE IF NOT EXISTS employee_availability (
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  weekday INTEGER NOT NULL,
  available INTEGER NOT NULL DEFAULT 1,
  from_time TEXT,
  to_time TEXT,
  note TEXT DEFAULT '',
  UNIQUE(employee_id, weekday)
)`);
db.exec(`CREATE TABLE IF NOT EXISTS roster_weeks (
  branch_id INTEGER NOT NULL REFERENCES branches(id),
  week_start TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  published_at TEXT,
  published_by TEXT DEFAULT '',
  UNIQUE(branch_id, week_start)
)`);
