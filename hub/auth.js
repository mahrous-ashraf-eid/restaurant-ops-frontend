// v2.51 — مخزن المستخدمين وهاش كلمات السر (scrypt) + حد المحاولات. مفيش أي مكتبة خارجية.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

function openDb(dbPath) {
  const Database = require(path.join(ROOT, 'apps', 'cashier', 'server', 'sqlite-compat.cjs'));
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL,
      apps TEXT NOT NULL DEFAULT '[]',
      branches TEXT NOT NULL DEFAULT '[]',
      is_active INTEGER NOT NULL DEFAULT 1,
      failed_attempts INTEGER NOT NULL DEFAULT 0,
      locked_until TEXT,
      must_change_password INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now','localtime')),
      last_login_at TEXT
    );
    CREATE TABLE IF NOT EXISTS sessions (
      sid TEXT PRIMARY KEY,
      username TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now','localtime')),
      expires_at TEXT,
      revoked_at TEXT,
      app TEXT,
      ip TEXT
    );
    CREATE TABLE IF NOT EXISTS auth_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ts TEXT DEFAULT (datetime('now','localtime')),
      username TEXT, event TEXT, detail TEXT
    );
  `);
  // v2.56: عمود إصدار الجلسة — أي تغيير في الصلاحيات/الفروع/الإيقاف بيلغي الجلسات القديمة
  try { db.exec('ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0'); } catch (e) {}
  // v2.59: أعمدة إضافية لشاشة الصلاحيات (المسمى الوظيفي، الموبايل، ملاحظات) — إضافة بس، مفيش تغيير في القديم
  for (const c of ['job_title TEXT', 'phone TEXT', 'notes TEXT']) { try { db.exec('ALTER TABLE users ADD COLUMN ' + c); } catch (e) {} }
  return db;
}

// v2.56: لقطة حالة المستخدمين يقراها كل تطبيق (ملف صغير) عشان الإيقاف وسحب الصلاحية يشتغلوا فورًا
function writeState(db, dataDir) {
  try {
    const rows = db.prepare('SELECT * FROM users').all();
    const users = {};
    for (const r of rows) users[r.username] = {
      id: r.id, tv: r.token_version || 0, active: !!r.is_active, role: r.role,
      apps: safeJson(r.apps), branches: safeJson(r.branches), name: r.name,
    };
    const out = JSON.stringify({ ts: new Date().toISOString(), users, revoked: revokedMap(db) });
    const tmp = path.join(dataDir, 'auth-state.json.tmp-' + process.pid);
    fs.writeFileSync(tmp, out, { mode: 0o600 });
    fs.renameSync(tmp, path.join(dataDir, 'auth-state.json'));
    return true;
  } catch (e) { return false; }
}

// ---------- هاش كلمة السر: scrypt$N$r$p$salt$hash ----------
function hashPassword(pw) {
  const N = 16384, r = 8, p = 1;
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(String(pw), salt, 32, { N, r, p, maxmem: 64 * 1024 * 1024 });
  return `scrypt$${N}$${r}$${p}$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

function verifyPassword(pw, stored) {
  try {
    const [algo, N, r, p, saltB, hashB] = String(stored).split('$');
    if (algo !== 'scrypt') return false;
    const salt = Buffer.from(saltB, 'base64url');
    const want = Buffer.from(hashB, 'base64url');
    const got = crypto.scryptSync(String(pw), salt, want.length, { N: Number(N), r: Number(r), p: Number(p), maxmem: 64 * 1024 * 1024 });
    return got.length === want.length && crypto.timingSafeEqual(got, want);
  } catch { return false; }
}

// ---------- حد المحاولات في الذاكرة (لكل عملية) ----------
const hits = new Map();
function rate(key, limit, windowMs) {
  const now = Date.now();
  const arr = (hits.get(key) || []).filter(t => now - t < windowMs);
  if (arr.length >= limit) { hits.set(key, arr); return false; }
  arr.push(now); hits.set(key, arr); return true;
}

const LOCK_AFTER = 10, LOCK_MIN = 15;

function publicUser(row) {
  if (!row) return null;
  return {
    id: row.id, username: row.username, name: row.name, role: row.role,
    apps: safeJson(row.apps), branches: safeJson(row.branches),
    is_active: !!row.is_active, must_change_password: !!row.must_change_password,
    tv: row.token_version || 0,
    job_title: row.job_title || '', phone: row.phone || '', notes: row.notes || '',
    last_login_at: row.last_login_at || null,
  };
}
const safeJson = (s) => { try { const v = JSON.parse(s || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };

// تحقق كامل: بيرجع {ok, user} أو {ok:false, error, status}
function login(db, username, password, ip) {
  const u = String(username || '').trim().toLowerCase();
  if (!u || !password) return { ok: false, status: 400, error: 'username and password required' };
  if (!rate('ip:' + (ip || 'local'), 60, 60_000)) return { ok: false, status: 429, error: 'too many attempts, wait a minute' };
  if (!rate('u:' + u, 5, 60_000)) return { ok: false, status: 429, error: 'too many attempts, wait a minute' };

  const row = db.prepare('SELECT * FROM users WHERE username = ?').get(u);
  if (!row || !row.is_active) {
    db.prepare("INSERT INTO auth_log (username, event, detail) VALUES (?,?,?)").run(u, 'login_fail', 'no user / inactive');
    return { ok: false, status: 401, error: 'wrong username or password' };
  }
  if (row.locked_until && new Date(row.locked_until.replace(' ', 'T')).getTime() > Date.now()) {
    return { ok: false, status: 423, error: 'account locked, try later' };
  }
  if (!verifyPassword(password, row.password_hash)) {
    const n = (row.failed_attempts || 0) + 1;
    const lock = n >= LOCK_AFTER ? new Date(Date.now() + LOCK_MIN * 60000).toLocaleString('sv-SE') : null;
    db.prepare('UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?').run(n, lock, row.id);
    db.prepare("INSERT INTO auth_log (username, event, detail) VALUES (?,?,?)").run(u, 'login_fail', 'bad password ' + n);
    return { ok: false, status: 401, error: 'wrong username or password' };
  }
  db.prepare("UPDATE users SET failed_attempts = 0, locked_until = NULL, last_login_at = datetime('now','localtime') WHERE id = ?").run(row.id);
  db.prepare("INSERT INTO auth_log (username, event, detail) VALUES (?,?,?)").run(u, 'login_ok', ip || '');
  return { ok: true, user: publicUser(row) };
}

// ---------- v3.91: سجل الجلسات (إلغاء الخروج على السيرفر، مش في المتصفح بس) ----------
function registerSession(db, sid, username, ttlMs, app, ip) {
  if (!sid) return false;
  try {
    const exp = new Date(Date.now() + (Number(ttlMs) || 8 * 3600 * 1000)).toISOString();
    db.prepare('INSERT OR REPLACE INTO sessions (sid, username, expires_at, revoked_at, app, ip) VALUES (?,?,?,NULL,?,?)')
      .run(String(sid), String(username || ''), exp, String(app || ''), String(ip || '').slice(0, 60));
    return true;
  } catch (e) { return false; }
}
function revokeSession(db, sid) {
  if (!sid) return 0;
  try { return db.prepare("UPDATE sessions SET revoked_at = datetime('now','localtime') WHERE sid = ? AND revoked_at IS NULL").run(String(sid)).changes; }
  catch (e) { return 0; }
}
function revokedMap(db) {
  const out = {};
  try {
    // آخر 24 ساعة بس: الجلسة نفسها عمرها 8 ساعات، فمفيش داعي نكبّر الملف
    for (const r of db.prepare("SELECT sid FROM sessions WHERE revoked_at IS NOT NULL AND revoked_at >= datetime('now','localtime','-1 day')").all()) out[r.sid] = 1;
  } catch (e) {}
  return out;
}

// ---------- إدارة المستخدمين (الإدارة العليا) ----------
const ROLES = ['owner', 'admin', 'hall_manager', 'cashier', 'finance', 'cost_control', 'hr', 'chef', 'backup'];
const ROLES_ENG = ROLES.concat(['engineer']); // المهندس: فوق المالك، بيتعمل من التثبيت بس
const APP_KEYS = ['cashier', 'warehouse', 'cost', 'accounts', 'taqum', 'owner'];

function createUser(db, { username, name, password, role, apps, branches, must_change = 0, job_title, phone, notes }, opt = {}) {
  const u = String(username || '').trim().toLowerCase();
  if (!/^[a-z][a-z0-9._-]{3,31}$/.test(u)) return { ok: false, error: 'username must be 4-32 chars, latin letters/digits/._-' };
  if (isTooSimilar(db, u)) return { ok: false, error: 'username too similar to an existing one' };
  if (!(opt.allowEngineer ? ROLES_ENG : ROLES).includes(role) && !(opt.bootstrap && role === 'engineer')) return { ok: false, error: 'unknown role' };
  if (!password || String(password).length < 8) return { ok: false, error: 'password must be at least 8 chars' };
  const list = (apps || []).filter(a => APP_KEYS.includes(a));
  try {
    const r = db.prepare('INSERT INTO users (username, name, password_hash, role, apps, branches, must_change_password, job_title, phone, notes) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(u, name || u, hashPassword(password), role, JSON.stringify(list), JSON.stringify(branches || []), must_change ? 1 : 0, String(job_title || '').slice(0, 60), String(phone || '').slice(0, 30), String(notes || '').slice(0, 300));
    return { ok: true, id: r.lastInsertRowid };
  } catch (e) { return { ok: false, error: 'username already exists' }; }
}

// منع اليوزرنيمز المتشابهة: user1/user2 أو اختلاف حرف واحد
function isTooSimilar(db, username) {
  const rows = db.prepare('SELECT username FROM users').all().map(r => r.username);
  const strip = (s) => s.replace(/[0-9._-]/g, '');
  for (const other of rows) {
    if (other === username) return true;
    if (strip(other) === strip(username)) return true;
    if (Math.abs(other.length - username.length) <= 1 && levenshtein(other, username) <= 1) return true;
  }
  return false;
}
function levenshtein(a, b) {
  const m = a.length, n = b.length;
  const dp = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++)
    dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[m][n];
}

function updateUser(db, id, patch, opt = {}) {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!row) return { ok: false, error: 'user not found' };
  const sets = [], vals = [];
  if (row.role === 'engineer' && !opt.allowEngineer) return { ok: false, error: 'engineer account is protected' };
  if (patch.role && (opt.allowEngineer ? ROLES : ROLES).includes(patch.role)) { sets.push('role = ?'); vals.push(patch.role); }
  if (patch.name) { sets.push('name = ?'); vals.push(patch.name); }
  if (Array.isArray(patch.apps)) { sets.push('apps = ?'); vals.push(JSON.stringify(patch.apps.filter(a => APP_KEYS.includes(a)))); }
  if (Array.isArray(patch.branches)) { sets.push('branches = ?'); vals.push(JSON.stringify(patch.branches)); }
  if (typeof patch.job_title === 'string') { sets.push('job_title = ?'); vals.push(patch.job_title.slice(0, 60)); }
  if (typeof patch.phone === 'string') { sets.push('phone = ?'); vals.push(patch.phone.slice(0, 30)); }
  if (typeof patch.notes === 'string') { sets.push('notes = ?'); vals.push(patch.notes.slice(0, 300)); }
  if (patch.must_change !== undefined && !patch.password) { sets.push('must_change_password = ?'); vals.push(patch.must_change ? 1 : 0); }
  if (patch.is_active !== undefined) { sets.push('is_active = ?'); vals.push(patch.is_active ? 1 : 0); }
  if (patch.password) {
    if (String(patch.password).length < 8) return { ok: false, error: 'password must be at least 8 chars' };
    sets.push('password_hash = ?', 'failed_attempts = 0', 'locked_until = NULL', 'must_change_password = ?');
    vals.push(hashPassword(patch.password), patch.must_change ? 1 : 0);
  }
  if (!sets.length) return { ok: false, error: 'nothing to update' };
  // أي تغيير في الصلاحية أو الفرع أو الحالة أو كلمة السر → إلغاء الجلسات القديمة
  sets.push('token_version = token_version + 1');
  vals.push(id);
  db.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).run(...vals);
  return { ok: true };
}

module.exports = { writeState, openDb, hashPassword, verifyPassword, login, publicUser, createUser, updateUser, isTooSimilar, rate, ROLES, ROLES_ENG, APP_KEYS, registerSession, revokeSession, revokedMap };
