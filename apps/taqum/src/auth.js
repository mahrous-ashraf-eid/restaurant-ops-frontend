'use strict';
// Username/password auth: argon2id, lockout, session expiry, must-change-password.
const argon2 = require('argon2');
const express = require('express');
const { db, audit } = require('./db');
const { token, nowIso, aw } = require('./util');
const { permissionsFor, branchIds } = require('./permissions');
const appRole = require('../../../shared/role-map.cjs'); // v3.52: خريطة الأدوار الموحّدة

// v0.86: attempts, lock and session length are settings (payroll_settings: login_max_fails, login_lock_min, session_hours) with floors in code (payroll.js OPS_LIMITS).
const ops = (k) => require('./payroll').opsSetting(k);

const hash = (pw) => argon2.hash(pw, { type: argon2.argon2id });
const verify = (hashStr, pw) => argon2.verify(hashStr, pw).catch(() => false);

function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

// Session middleware: attaches req.user (or null).
function sessionMiddleware(req, res, next) {
  const t = parseCookies(req).taqum_session;
  req.user = null;
  if (t) {
    const s = db.prepare('SELECT * FROM sessions WHERE token=?').get(t);
    if (s && s.expires_at > nowIso()) {
      const u = db.prepare('SELECT * FROM users WHERE id=? AND active=1').get(s.user_id);
      if (u) req.user = u;
    }
  }
  next();
}

// X-FH-Key auth for sibling apps (server-to-server, separate from user logins).
function keyAuth(req, res, next) {
  const key = req.headers['x-fh-key'] || '';
  if (!key) return res.status(401).json({ error: 'key_required' });
  const row = db.prepare(`SELECT * FROM integration_keys WHERE api_key=? AND active=1 AND direction='in'`).get(key);
  if (!row) return res.status(403).json({ error: 'bad_key' });
  req.callerApp = row.app;
  next();
}

const router = express.Router();

// failed-login limiter per IP: password spraying across many usernames is stopped here, a wrong guess on one account is still locked per account
const LOGIN_FAIL_MAX = Number(process.env.LOGIN_IP_LIMIT) || 15, LOGIN_FAIL_WINDOW = 10 * 60 * 1000, loginFails = new Map();
const failedRecently = (ip) => { const e = loginFails.get(ip); if (!e) return 0; if (Date.now() - e.t > LOGIN_FAIL_WINDOW) { loginFails.delete(ip); return 0; } return e.n; };
const noteFail = (ip) => { const e = loginFails.get(ip); if (!e || Date.now() - e.t > LOGIN_FAIL_WINDOW) loginFails.set(ip, { n: 1, t: Date.now() }); else e.n++; if (loginFails.size > 5000) loginFails.clear(); };
router.post('/login', aw(async (req, res, next) => {
  if (failedRecently(req.ip) >= LOGIN_FAIL_MAX) return res.status(429).json({ error: 'too_many_attempts', message: 'محاولات دخول خاطئة كتير. استنى 10 دقايق وحاول تاني' });
  const { username, password } = req.body || {};
  if (!username || !password) return res.status(400).json({ error: 'missing', message: 'اكتب اسم المستخدم وكلمة السر' });
  const u = db.prepare('SELECT * FROM users WHERE username=?').get(String(username).trim().toLowerCase());
  const fail = (msg) => { noteFail(req.ip); audit(null, 'login_failed', 'users', username, msg, req.ip); res.status(401).json({ error: 'bad_login', message: msg }); };
  if (!u) { await hash(password); return fail('بيانات الدخول غير صحيحة'); } // equalize timing
  if (!u.active) return fail('هذا الحساب موقوف');
  if (u.locked_until && u.locked_until > nowIso())
    return fail(`الحساب مقفل مؤقتًا بعد محاولات خاطئة كثيرة. جرّب بعد ${ops('login_lock_min')} دقيقة`);
  const ok = await verify(u.password_hash, String(password));
  if (!ok) {
    const fails = u.failed_attempts + 1;
    const lock = fails >= ops('login_max_fails') ? new Date(Date.now() + ops('login_lock_min') * 60000).toISOString() : null;
    db.prepare('UPDATE users SET failed_attempts=?, locked_until=? WHERE id=?').run(fails, lock, u.id);
    audit({ id: u.id, username: u.username }, 'login_failed', 'users', u.id, `attempt ${fails}`, req.ip);
    return fail('بيانات الدخول غير صحيحة');
  }
  const t = token();
  const exp = new Date(Date.now() + ops('session_hours') * 3600000).toISOString();
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?,?,?)').run(t, u.id, exp);
  loginFails.delete(req.ip);
  db.prepare('UPDATE users SET failed_attempts=0, locked_until=NULL, last_login=? WHERE id=?').run(nowIso(), u.id);
  audit(u, 'login_success', 'users', u.id, '', req.ip);
  res.setHeader('Set-Cookie', `taqum_session=${t}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${ops('session_hours') * 3600}`);
  res.json(mePayload(u));
}));

// v2.51: دخول موحّد — الجلسة جاية من الهب (كوكي fh_sso) فمفيش تسجيل دخول تاني جوه طقم
router.post('/sso', aw(async (req, res) => {
  const s = req.sso;
  if (!s) return res.status(401).json({ error: 'login_required' });
  const uname = String(s.u || '').toLowerCase();
  let u = db.prepare('SELECT * FROM users WHERE username=?').get(uname);
  if (u && !u.active) return res.status(403).json({ error: 'الحساب موقوف في طقم — الإدارة هي اللي ترجّعه' });
  if (!u) {
    const role = appRole('taqum', s.r); // v3.52: خريطة واحدة — backup مبقاش owner
    // كلمة سر عشوائية غير قابلة للاستخدام — الدخول بالباسورد لسه ممنوع للحسابات اللي جاية من الهوية
    const unusable = 'sso$' + require('crypto').randomBytes(24).toString('hex');
    db.prepare('INSERT INTO users (username, password_hash, display_name, role, must_change, active, demo) VALUES (?,?,?,?,0,1,1)')
      .run(uname, unusable, String(s.n || uname), role);
    u = db.prepare('SELECT * FROM users WHERE username=?').get(uname);
    audit({ id: u.id, username: u.username }, 'sso_provision', 'users', u.id, role, req.ip);
  }
  // v2.58: الحسابات اللي جاية من الهب بتاخد فروعها من الهوية (كانت بتتعمل من غير فروع، فالحساب مش بيشوف أي فرع)
  try {
    const curIds = branchIds(u);
    if (curIds && !curIds.length && Array.isArray(s.br) && s.br.length) {
      const all = db.prepare('SELECT id, code, slug, name_ar FROM branches').all();
      const got = [];
      for (const b of s.br) {
        const k = String(b || '').trim();
        const hit = all.find(x => x.slug === k || x.code === k || x.name_ar === k || String(x.id) === k);
        if (hit && !got.includes(hit.id)) got.push(hit.id);
      }
      if (got.length) {
        db.prepare('UPDATE users SET branches=?, branch_id=COALESCE(branch_id,?) WHERE id=?').run(JSON.stringify(got), got[0], u.id);
        u = db.prepare('SELECT * FROM users WHERE id=?').get(u.id);
      }
    }
  } catch (e) { /* لو الفروع مش متاحة، الحساب يفضل زي ما هو */ }
  const t = token();
  const exp = new Date(Date.now() + ops('session_hours') * 3600000).toISOString();
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?,?,?)').run(t, u.id, exp);
  db.prepare('UPDATE users SET last_login=? WHERE id=?').run(nowIso(), u.id);
  audit(u, 'sso_login', 'users', u.id, '', req.ip);
  res.setHeader('Set-Cookie', `taqum_session=${t}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${ops('session_hours') * 3600}`);
  res.json(mePayload(u));
}));

// v3.91: الخروج بقى بيلغي جلسة الدخول الموحّد على السيرفر كمان (fh_sess_taqum)،
// مش جلسة طقم الداخلية بس. قبل كده إعادة تحميل الصفحة كانت بتدخّله تاني من غير باسورد.
router.post('/logout', async (req, res) => {
  const t = parseCookies(req).taqum_session;
  if (t) db.prepare('DELETE FROM sessions WHERE token=?').run(t);
  let cookies = ['taqum_session=; HttpOnly; Path=/; Max-Age=0'];
  try { cookies = (await require('../../../shared/logout.cjs').revoke(req)).cookies; } catch (e) {}
  res.setHeader('Set-Cookie', cookies);
  res.json({ ok: true });
});

function mePayload(u) {
  const emp = u.employee_id ? db.prepare('SELECT id, code, name_ar, branch_id FROM employees WHERE id=?').get(u.employee_id) : null;
  const ids = branchIds(u); // null = every branch
  const brs = ids && ids.length ? db.prepare(`SELECT id, name_ar FROM branches WHERE id IN (${ids.map(() => '?').join(',')}) ORDER BY id`).all(...ids) : [];
  const br = brs[0] || null;
  return {
    id: u.id, username: u.username, display_name: u.display_name || u.username,
    role: u.role, must_change: !!u.must_change, demo: !!u.demo,
    employee: emp || null, branch: br, branches: brs, all_branches: ids === null,
    permissions: permissionsFor(u),
    features: require('./feature-flags').featureMap(),
  };
}

router.get('/me', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'login_required' });
  res.json(mePayload(req.user));
});

router.post('/change-password', aw(async (req, res, next) => {
  if (!req.user) return res.status(401).json({ error: 'login_required' });
  const { current, next: nextPw } = req.body || {};
  if (!nextPw || String(nextPw).length < 8) return res.status(400).json({ error: 'weak', message: 'كلمة السر الجديدة لازم 8 أحرف على الأقل' });
  if (!(await verify(req.user.password_hash, String(current || ''))))
    return res.status(401).json({ error: 'bad_current', message: 'كلمة السر الحالية غير صحيحة' });
  db.prepare('UPDATE users SET password_hash=?, must_change=0 WHERE id=?').run(await hash(String(nextPw)), req.user.id);
  db.prepare('DELETE FROM sessions WHERE user_id=? AND token<>?').run(req.user.id, parseCookies(req).taqum_session || '');
  audit(req.user, 'password_changed', 'users', req.user.id, '', req.ip);
  res.json({ ok: true });
}));

module.exports = { router, sessionMiddleware, keyAuth, hash, parseCookies };
