'use strict';
const crypto = require('node:crypto');
const express = require('express');
const argon2 = require('argon2');
const { db, audit } = require('./db');
const { hubName } = require('../../../shared/hub-name.cjs'); // v3.50: اسم العرض من الهب
const { requirePerm, can, branchScope, isBranchBound, branchIds, canSeeBranch, scopeIds, scopeIn, scopeKey, inScope, branchesOf, FEATURES, ACTIONS, operationalBranchIds, ROLE_RANK, PRORATE_ONLY_ROLES } = require('./permissions');
const { keyAuth, hash } = require('./auth');
const { recordPunch } = require('./punches');
const { recompute } = require('./rules');
const { buildRun, finalizeRun, getSettings } = require('./payroll');
const { pushLaborCost, pushPayrollToLedger, pushAdvanceEvents, pushDailyLaborCost, readSummary, flushQueue, pushTempAccess } = require('./integration');
const { uuid, token, todayCairo, csv, weekdayOf, addDays, normalizeArabic, normalizePhone, aw } = require('./util');
const S = require('./swaps');
const QR = require('./qr');

const r = express.Router();
const q = (sql) => db.prepare(sql);

// Branch guard: a user created under a branch (branch manager, or any non-owner/admin role with a branch) can only
// touch rows of that branch. The target row's branch is read from the database, never trusted from the request.
r.use((req, res, next) => {
  const u = req.user;
  if (!u || !isBranchBound(u)) return next();
  const mine = branchIds(u), has = (b) => mine.includes(Number(b)), deny = (m) => res.status(403).json({ error: 'forbidden', message: m || 'ده خارج فرعك' });
  const p = req.path, bodyBranch = req.body && req.body.branch_id !== undefined && req.body.branch_id !== null && req.body.branch_id !== '' ? Number(req.body.branch_id) : null;
  if (req.method !== 'GET' && bodyBranch !== null && !has(bodyBranch)) return deny();
  let m;
  if ((m = p.match(/^\/employees\/(\d+)(\/|$)/)) && req.method !== 'GET') {
    const e = q('SELECT branch_id FROM employees WHERE id=?').get(m[1]);
    if (e && !has(e.branch_id)) return deny();
  } else if ((m = p.match(/^\/shifts\/(\d+)$/)) && req.method !== 'GET') {
    const s0 = q('SELECT branch_id FROM shifts WHERE id=?').get(m[1]);
    if (s0 && !has(s0.branch_id)) return deny();
  } else if ((m = p.match(/^\/branches\/(\d+)$/)) && req.method !== 'GET') {
    if (!has(m[1])) return deny();
  } else if ((m = p.match(/^\/payroll\/runs\/(\d+)(\/|$)/)) && req.method !== 'GET') {
    const run = q('SELECT branch_id FROM payroll_runs WHERE id=?').get(m[1]);
    if (run && !has(run.branch_id)) return deny();
  } else if (req.method === 'POST' && p === '/shifts' && bodyBranch === null) {
    return deny('حدد فرعك'); // a branch user cannot create a company-wide shift
  }
  next();
});

/* ---------------- dashboard ---------------- */
// the dashboard refreshes on its own every few seconds; recomputing a whole day for every refresh cost ~200 ms at 400 employees.
// Recompute only when a new punch arrived or the last recompute is older than 10 seconds.
const recomputeSeen = new Map();
function recomputeThrottled(date, scope) {
  const key = date + '|' + scopeKey(scope), lastPunch = (q('SELECT MAX(id) m FROM punches').get() || {}).m || 0, seen = recomputeSeen.get(key);
  if (seen && seen.punch === lastPunch && Date.now() - seen.t < 10000) return;
  recompute(date, scope); recomputeSeen.set(key, { punch: lastPunch, t: Date.now() });
  if (recomputeSeen.size > 200) recomputeSeen.clear();
}
r.get('/dashboard', requirePerm('dashboard', 'view'), (req, res) => {
  const date = req.query.date || todayCairo();
  const realOnly = req.query.real === '1'; // v0.94: وضع «البيانات التجريبية: مخفية» — أرقام الشاشة كلها تستبعد صفوف demo
  // v0.81: الموظف المعار بيشوف فروعه + فرع الإعارة الساري (حضور/ورديات/إجازات/تبديلات بس)
  const scope = req.user.role === 'employee' ? (operationalBranchIds(req.user, date) || []) : branchScope(req); // an employee is always held to own branches, whatever ?branch_id says
  recomputeThrottled(date, scope);
  const where = scopeIn(scope, 'e.branch_id').sql;
  const daily = q(`SELECT d.*, e.name_ar, e.code, e.job_title, e.branch_id, b.name_ar AS branch_name
    FROM attendance_daily d JOIN employees e ON e.id=d.employee_id LEFT JOIN branches b ON b.id=e.branch_id
    WHERE d.date=? AND e.status='active' ${where}${realOnly ? ' AND coalesce(e.demo,0)=0' : ''}`).all(date);
  // live "in now" = latest punch of the day per employee is in/break_end
  const lastPunches = q(`SELECT p.employee_code, p.type, p.ts FROM punches p
    JOIN (SELECT employee_code, MAX(ts) mts FROM punches WHERE ts LIKE ? GROUP BY employee_code) latest
    ON latest.employee_code=p.employee_code AND latest.mts=p.ts${realOnly ? ' WHERE coalesce(p.demo,0)=0' : ''}`).all(date + '%');
  const inNowCodes = new Set(lastPunches.filter(p => p.type === 'in' || p.type === 'break_end').map(p => p.employee_code));
  const onBreakCodes = new Set(lastPunches.filter(p => p.type === 'break_start').map(p => p.employee_code));
  const sum = {
    date,
    headcount: daily.length,
    present: daily.filter(d => ['present', 'late'].includes(d.status)).length,
    in_now: daily.filter(d => inNowCodes.has(d.code)).length,
    on_break: daily.filter(d => onBreakCodes.has(d.code)).length,
    late: daily.filter(d => d.status === 'late').length,
    absent: daily.filter(d => d.status === 'absent').length,
    on_leave: daily.filter(d => d.status === 'leave').length,
    off: daily.filter(d => ['off', 'holiday'].includes(d.status)).length,
    missing_punches: daily.filter(d => (d.flags || '').includes('missing')).length,
  };
  const board = daily.map(d => ({
    code: d.code, name: d.name_ar, job: d.job_title, branch: d.branch_name,
    status: d.status, first_in: d.first_in, last_out: d.last_out,
    late_min: d.late_min, ot_min: d.ot_min, flags: JSON.parse(d.flags || '[]'),
    state: inNowCodes.has(d.code) ? 'in' : onBreakCodes.has(d.code) ? 'break' : (['present', 'late'].includes(d.status) ? 'out' : d.status),
  }));
  const branches = q(`SELECT b.id, b.name_ar,
      SUM(CASE WHEN d.status IN ('present','late') THEN 1 ELSE 0 END) present,
      SUM(CASE WHEN d.status='late' THEN 1 ELSE 0 END) late,
      SUM(CASE WHEN d.status='absent' THEN 1 ELSE 0 END) absent,
      COUNT(d.id) total
    FROM branches b LEFT JOIN attendance_daily d ON d.branch_id=b.id AND d.date=?${realOnly ? ' AND d.employee_id IN (SELECT id FROM employees WHERE coalesce(demo,0)=0)' : ''}
    WHERE b.active=1 ${scopeIn(scope, 'b.id').sql} GROUP BY b.id ORDER BY b.id`).all(date, ...scopeIn(scope, 'b.id').params);
  const pendingLeaves = q(`SELECT COUNT(*) c FROM leaves l JOIN employees e ON e.id=l.employee_id WHERE l.status='pending' ${where}${realOnly ? ' AND coalesce(e.demo,0)=0' : ''}`).get(...scopeIn(scope, 'e.branch_id').params).c;
  if (req.user.role === 'employee') { // colleagues: name + state only; no punch times, flags or leave counts
    const mine = (q('SELECT code FROM employees WHERE id=?').get(req.user.employee_id) || {}).code;
    for (const b of board) if (b.code !== mine) { b.first_in = null; b.last_out = null; b.late_min = 0; b.ot_min = 0; b.flags = []; }
    sum.missing_punches = 0;
    return res.json({ sum, board, branches, pending_leaves: 0 });
  }
  res.json({ sum, board, branches, pending_leaves: pendingLeaves });
});

/* ---------------- employees ---------------- */
// Dual-auth: sibling apps with X-FH-Key get the limited master list (codes only).
// v0.93: كروت الشاشة الرئيسية — نفس عقد /api/cards في المخزن والتكاليف والحسابات
r.get('/cards', requirePerm('dashboard', 'view'), (req, res) => {
  const date = req.query.date || todayCairo();
  const scope = req.user.role === 'employee' ? (operationalBranchIds(req.user, date) || []) : branchScope(req);
  const demo = req.query.demo === '1';
  const build = (realOnly) => {
    const where = scopeIn(scope, 'e.branch_id').sql;
    const daily = q(`SELECT d.status, d.flags, e.code FROM attendance_daily d JOIN employees e ON e.id=d.employee_id
      WHERE d.date=? AND e.status='active' ${where}${realOnly ? ' AND coalesce(e.demo,0)=0' : ''}`).all(date);
    const lp = q(`SELECT p.employee_code, p.type FROM punches p
      JOIN (SELECT employee_code, MAX(ts) mts FROM punches WHERE ts LIKE ? GROUP BY employee_code) l
      ON l.employee_code=p.employee_code AND l.mts=p.ts${realOnly ? ' WHERE coalesce(p.demo,0)=0' : ''}`).all(date + '%');
    const inNow = new Set(lp.filter((p) => p.type === 'in' || p.type === 'break_end').map((p) => p.employee_code));
    return {
      inNow: daily.filter((d) => inNow.has(d.code)).length,
      late: daily.filter((d) => d.status === 'late').length,
      absent: daily.filter((d) => d.status === 'absent').length,
      onLeave: daily.filter((d) => d.status === 'leave').length,
      missingPunches: daily.filter((d) => String(d.flags || '').includes('missing')).length,
    };
  };
  const F = build(false);
  const R = build(true);
  const seedRows = q(`SELECT COUNT(*) n FROM attendance_daily d JOIN employees e ON e.id=d.employee_id
    WHERE d.date=? AND coalesce(e.demo,0)=1`).get(date).n || 0;
  const mk = (key, label, source) => {
    const full = F[key], real = R[key];
    const differs = full != null && real != null && Number(full) !== Number(real);
    const has = demo && differs;
    return { key, label, value: demo ? full : real, full, real, source, seeded_rows: has ? seedRows : 0, has_seeded: has };
  };
  res.json({
    date, demo,
    cards: [
      mk('inNow', 'موجود الآن', 'punches+attendance_daily'),
      mk('late', 'متأخر النهارده', 'attendance_daily'),
      mk('absent', 'غايب', 'attendance_daily'),
      mk('onLeave', 'في إجازة', 'attendance_daily'),
      mk('missingPunches', 'بصمة ناقصة', 'attendance_daily'),
    ],
    rule: 'الصف المزروع = موظف أو بصمة عليهم demo=1 (نفس علامة سكربت الزرع). الوضع «ظاهرة» بيشمله، و«مخفية» بيستبعده.',
  });
});

r.get('/employees', (req, res, next) => {
  if (req.headers['x-fh-key']) {
    return keyAuth(req, res, () => {
      const rows = q(`SELECT e.id, e.code, e.platform_role AS role, b.code AS branch, e.status='active' AS active
        FROM employees e LEFT JOIN branches b ON b.id=e.branch_id`).all();
      res.json({ employees: rows });
    });
  }
  requirePerm('employees', 'view')(req, res, () => {
    const scope = branchScope(req);
    const params = [];
    let sql = `SELECT e.id, e.code, e.name_ar, e.name_en, e.phone, e.dept, e.job_title, e.platform_role,
      e.branch_id, b.name_ar AS branch_name, e.hire_date, e.base_salary, e.status, e.demo
      FROM employees e LEFT JOIN branches b ON b.id=e.branch_id WHERE 1=1`;
    { const w = scopeIn(scope, 'e.branch_id'); sql += w.sql; params.push(...w.params); }
    if (req.query.q) {
      const nq = normalizeArabic(req.query.q), pq = normalizePhone(req.query.q);
      sql += ' AND (e.name_search LIKE ? OR e.code LIKE ? OR e.phone_search LIKE ?)';
      params.push('%' + nq + '%', '%' + String(req.query.q).trim().toUpperCase() + '%', pq ? '%' + pq + '%' : '');
    }
    if (req.query.status) { sql += ' AND e.status=?'; params.push(req.query.status); }
    // v3.58: فلتر «البيانات التجريبية: مخفية» مايتطبقش على قائمة الموظفين — كل الموظفين في النسخة
    // دي صفوف عرض، فالفلتر كان بيخلي الشاشة تقول «0 موظف» وقاعدة البيانات فيها 19.
    const hideDemo = req.query.real === '1';
    sql += ' ORDER BY e.id';
    // optional paging for big companies: ?limit=200&offset=0 adds a total; without limit the answer is the same as before
    const lim = parseInt(req.query.limit, 10);
    if (lim > 0) {
      const off = Math.max(0, parseInt(req.query.offset, 10) || 0);
      const total = q('SELECT COUNT(*) c FROM (' + sql.replace(/^SELECT .*? FROM employees e/s, 'SELECT e.id FROM employees e').replace(' ORDER BY e.id', '') + ')').get(...params).c;
      return res.json({ employees: q(sql + ' LIMIT ? OFFSET ?').all(...params, Math.min(lim, 1000), off), total, limit: Math.min(lim, 1000), offset: off });
    }
    const rows = q(sql).all(...params);
    const hiddenDemo = hideDemo ? rows.filter(r => r.demo).length : 0;
    res.json({ employees: rows, hidden_demo: hiddenDemo });
  });
});

r.post('/employees', requirePerm('employees', 'create'), aw(async (req, res, next) => {
  const b = req.body || {};
  if (isBranchBound(req.user)) { const ids = branchIds(req.user); if (!b.branch_id) b.branch_id = ids[0] || null; } // branch comes from the server-side user, never from the client
  if (!b.name_ar) return res.status(400).json({ error: 'missing', message: 'اسم الموظف مطلوب' });
  { const bad = validateEmployeeFields(b); if (bad) return res.status(400).json({ error: 'invalid', message: bad }); }
  const code = require('./codes').nextEmployeeCode(b.branch_id || null);
  const pinHash = b.kiosk_pin ? await argon2.hash(String(b.kiosk_pin)) : '';
  const info = q(`INSERT INTO employees (code, name_ar, name_en, phone, national_id, branch_id, dept, job_title,
    platform_role, hire_date, contract_type, base_salary, insurance_salary, insurance_number, weekly_day_off, kiosk_pin_hash, notes, name_search, phone_search, demo)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0)`)
    .run(code, b.name_ar, b.name_en || '', b.phone || '', b.national_id || '', b.branch_id || null, b.dept || '',
      b.job_title || '', b.platform_role || 'employee', b.hire_date || todayCairo(), b.contract_type || 'دوام كامل',
      Number(b.base_salary) || 0, Number(b.insurance_salary) || 0, b.insurance_number || '',
      b.weekly_day_off ?? 6, pinHash, b.notes || '', normalizeArabic(b.name_ar), normalizePhone(b.phone));
  audit(req.user, 'employee_created', 'employees', info.lastInsertRowid, code, req.ip);
  // fingerprint enrollment: the number to type on the device is the employee's system number; link it on every approved device of the branch
  const enrollment = [];
  for (const d of q(`SELECT * FROM devices WHERE active=1 AND (branch_id IS NULL OR branch_id IS ?)`).all((q('SELECT branch_id FROM employees WHERE id=?').get(info.lastInsertRowid) || {}).branch_id || null)) {
    const out = linkEmployee(d, info.lastInsertRowid, null, req.user.id);
    if (out.ok) enrollment.push({ device_id: d.id, device: d.name || d.serial, enroll_id: String(info.lastInsertRowid) });
  }
  res.json({ ok: true, id: info.lastInsertRowid, code, enroll_no: String(info.lastInsertRowid), enrollment });
}));

r.get('/employees/:id', requirePerm('employees', 'view'), (req, res) => {
  const e = q(`SELECT e.*, b.name_ar AS branch_name FROM employees e LEFT JOIN branches b ON b.id=e.branch_id WHERE e.id=?`).get(req.params.id);
  if (!e) return res.status(404).json({ error: 'not_found' });
  if (!canSeeBranch(req.user, e.branch_id)) return res.status(403).json({ error: 'forbidden' });
  delete e.kiosk_pin_hash;
  const recent = q(`SELECT * FROM attendance_daily WHERE employee_id=? ORDER BY date DESC LIMIT 14`).all(e.id);
  const leaves = q(`SELECT * FROM leaves WHERE employee_id=? ORDER BY id DESC LIMIT 10`).all(e.id);
  const balances = q(`SELECT * FROM leave_balances WHERE employee_id=?`).all(e.id);
  const advances = q(`SELECT * FROM advances WHERE employee_id=? ORDER BY id DESC LIMIT 10`).all(e.id);
  const schedule = q(`SELECT es.weekday, s.id AS shift_id, s.name_ar, s.start_time, s.end_time
    FROM employee_shifts es JOIN shifts s ON s.id=es.shift_id WHERE es.employee_id=?`).all(e.id);
  const passkeys = q(`SELECT id, device_name, created_at FROM webauthn_credentials WHERE employee_id=?`).all(e.id);
  res.json({ employee: e, recent, leaves, balances, advances, schedule, passkeys });
});

function validateEmployeeFields(b) {
  for (const f of ['base_salary', 'insurance_salary']) {
    if (b[f] !== undefined && b[f] !== null && b[f] !== '' && !(Number.isFinite(Number(b[f])) && Number(b[f]) >= 0 && Number(b[f]) < 10000000)) return 'المرتب لازم يكون رقم صحيح من صفر وأكتر';
  }
  if (b.status !== undefined && !['active', 'inactive', 'terminated', 'suspended', 'resigned'].includes(b.status)) return 'حالة الموظف مش مفهومة، اختار من القايمة';
  for (const f of ['name_ar', 'name_en', 'dept', 'job_title', 'notes']) {
    if (b[f] !== undefined && b[f] !== null && (typeof b[f] !== 'string' || b[f].length > 200 || /[<>]/.test(b[f]))) return 'النص فيه رموز مش مسموحة أو طويل زيادة';
  }
  return null;
}
r.patch('/employees/:id', requirePerm('employees', 'edit'), aw(async (req, res, next) => {
  if (isOwnRecord(req, req.params.id) && ['base_salary', 'insurance_salary', 'status', 'branch_id', 'platform_role', 'weekly_day_off'].some(k => req.body && req.body[k] !== undefined)) return res.status(403).json(SELF_MSG);
  if (req.body && (req.body.name_ar !== undefined || req.body.phone !== undefined)) {
    const cur = q('SELECT name_ar, phone FROM employees WHERE id=?').get(req.params.id);
    if (cur) q('UPDATE employees SET name_search=?, phone_search=? WHERE id=?')
      .run(normalizeArabic(req.body.name_ar !== undefined ? req.body.name_ar : cur.name_ar),
           normalizePhone(req.body.phone !== undefined ? req.body.phone : cur.phone), req.params.id);
  }
  const e = q('SELECT * FROM employees WHERE id=?').get(req.params.id);
  if (!e) return res.status(404).json({ error: 'not_found' });
  const b = req.body || {};
  const fields = ['name_ar', 'name_en', 'phone', 'national_id', 'branch_id', 'dept', 'job_title', 'platform_role',
    'hire_date', 'contract_type', 'base_salary', 'insurance_salary', 'insurance_number', 'weekly_day_off', 'status', 'notes'];
  const bad = validateEmployeeFields(b);
  if (bad) return res.status(400).json({ error: 'invalid', message: bad });
  for (const f of fields) if (b[f] !== undefined) db.prepare(`UPDATE employees SET ${f}=? WHERE id=?`).run(b[f], e.id);
  if (b.kiosk_pin) db.prepare('UPDATE employees SET kiosk_pin_hash=? WHERE id=?').run(await argon2.hash(String(b.kiosk_pin)), e.id);
  audit(req.user, 'employee_updated', 'employees', e.id, Object.keys(b).join(','), req.ip);
  res.json({ ok: true });
}));

r.delete('/employees/:id', requirePerm('employees', 'delete'), (req, res) => {
  db.prepare(`UPDATE employees SET status='inactive', termination_date=COALESCE(NULLIF(termination_date,''), ?) WHERE id=?`).run(todayCairo(), req.params.id);
  audit(req.user, 'employee_deactivated', 'employees', req.params.id, '', req.ip);
  res.json({ ok: true });
});

/* ---------------- branches (dual-auth) ---------------- */
r.get('/branches', (req, res, next) => {
  if (req.headers['x-fh-key']) {
    return keyAuth(req, res, () => res.json({ branches: q('SELECT id, code, name_ar, name_en, country, city FROM branches WHERE active=1').all() }));
  }
  requirePerm('dashboard', 'view')(req, res, () => res.json({ branches: q('SELECT * FROM branches WHERE active=1').all() }));
});
const ownerOnly = (req, res, next) => (['owner', 'admin'].includes(req.user.role) ? next() : res.status(403).json({ error: 'forbidden', message: 'إدارة الفروع للمالك فقط' }));
r.post('/branches', requirePerm('settings', 'edit'), ownerOnly, (req, res) => {
  const b = req.body || {};
  if (!/^[a-z][a-z0-9-]{1,29}$/.test(String(b.slug || b.code || ''))) return res.status(400).json({ error: 'bad_slug', message: 'الكود: حروف إنجليزية صغيرة وأرقام وشرطة، يبدأ بحرف' });
  if (!b.name_ar || !String(b.name_ar).trim()) return res.status(400).json({ error: 'name_required' });
  if (q('SELECT 1 FROM branches WHERE code=? OR slug=?').get(b.code || b.slug, b.slug || b.code)) return res.status(409).json({ error: 'branch_exists', message: 'الفرع موجود بالفعل' });
  if (!b.code) b.code = b.slug;
  const info = q('INSERT INTO branches (code, name_ar, name_en, country, city) VALUES (?,?,?,?,?)')
    .run(b.code, b.name_ar, b.name_en || '', b.country || 'مصر', b.city || '');
  audit(req.user, 'branch_created', 'branches', info.lastInsertRowid, b.code, req.ip);
  res.json({ ok: true, id: info.lastInsertRowid });
});
r.patch('/branches/:id', requirePerm('settings', 'edit'), ownerOnly, (req, res) => {
  const br = q('SELECT * FROM branches WHERE id=?').get(req.params.id);
  if (!br) return res.status(404).json({ error: 'not_found' });
  const b = req.body || {};
  if (b.active !== undefined) { // close / reopen a branch: history stays, new punches are refused; closing needs the branch code typed
    const on = b.active ? 1 : 0;
    if (!on && br.active && String(b.confirm || '') !== br.code) return res.status(400).json({ error: 'confirm_required', message: 'لقفل الفرع اكتب كود الفرع للتأكيد', confirm_with: br.code });
    q('UPDATE branches SET active=? WHERE id=?').run(on, br.id);
    audit(req.user, on ? 'branch_reopened' : 'branch_closed', 'branches', br.id, br.code, req.ip);
  }
  if (b.code_prefix !== undefined) { // prefix for NEW employee codes; must be unique across branches
    const p = String(b.code_prefix).toUpperCase();
    if (!/^[A-Z]{2,5}$/.test(p)) return res.status(400).json({ error: 'bad_prefix', message: 'البادئة 2 إلى 5 حروف إنجليزية' });
    if (q('SELECT 1 FROM branches WHERE id<>? AND (code_prefix=? OR (COALESCE(code_prefix,\'\')=\'\' AND code=?))').get(br.id, p, p)) return res.status(409).json({ error: 'prefix_taken', message: 'البادئة مستخدمة في فرع آخر' });
    q('UPDATE branches SET code_prefix=? WHERE id=?').run(p, br.id);
    audit(req.user, 'branch_prefix_changed', 'branches', br.id, p, req.ip);
  }
  const num = (v) => (v === null || v === undefined || v === '') ? null : +v;
  q('UPDATE branches SET name_ar=?, lat=?, lon=?, geofence_radius=? WHERE id=?')
    .run(b.name_ar !== undefined ? b.name_ar : br.name_ar,
      b.lat !== undefined ? num(b.lat) : br.lat,
      b.lon !== undefined ? num(b.lon) : br.lon,
      b.geofence_radius !== undefined ? (+b.geofence_radius || 150) : br.geofence_radius, br.id);
  audit(req.user, 'branch_updated', 'branches', br.id, br.code, req.ip);
  res.json({ ok: true });
});

/* ---------------- QR phone punch ---------------- */
// Kiosk displays this rotating token as a QR; rotates every QR.WINDOW_SEC.
r.get('/qr-punch/token', requirePerm('kiosk', 'use'), (req, res) => {
  if (req.user.role === 'employee') return res.status(403).json({ error: 'forbidden', message: 'كود الـQR بيظهر على شاشة الفرع بس، اطلب من مديرك يفتحها' });
  const ids0 = branchIds(req.user), askedQr = parseInt(req.query.branch_id || '0', 10) || 0;
  if (ids0 && askedQr && !ids0.includes(askedQr)) return res.status(403).json({ error: 'forbidden', message: 'ده فرع تاني، مش من صلاحيتك' });
  const branchId = ids0 ? (askedQr || ids0[0] || null) : (askedQr || req.user.branch_id); // a branch user can only open the QR of their own branches
  if (!branchId) return res.status(400).json({ error: 'no_branch', message: 'حدّد الفرع' });
  const br = q('SELECT id, name_ar FROM branches WHERE id=? AND active=1').get(branchId);
  if (!br) return res.status(404).json({ error: 'not_found' });
  res.json({ token: QR.issueToken(br.id), window_sec: QR.WINDOW_SEC, branch: br.name_ar });
});
// Employee punches from the phone with the scanned token + GPS.
// Offline mode (demo): when the kitchen has no signal, the phone queues the punch
// with its capture time and resends later; geofence is then REQUIRED (no QR).
r.post('/me/qr-punch', (req, res) => {
  const e = myEmployee(req, res); if (!e) return;
  if (e.status !== 'active') return res.status(403).json({ error: 'inactive', message: 'هذا الموظف موقوف' });
  const { token, lat, lon, offline, captured_at } = req.body || {};
  const type = ['in', 'out', 'break_start', 'break_end'].includes((req.body || {}).type) ? req.body.type : 'in';
  const br = q('SELECT * FROM branches WHERE id=?').get(e.branch_id);
  let ts, verifyMode, rawExtra = '';
  if (offline) {
    if (!br || br.lat === null || br.lat === undefined)
      return res.status(400).json({ error: 'offline_needs_fence', message: 'البصمة بدون نت محتاجة نطاق جغرافي مفعّل للفرع' });
    const m = /^(\d{4}-\d{2}-\d{2}) (\d{2}):(\d{2})(:\d{2})?$/.exec(String(captured_at || ''));
    if (!m) return res.status(400).json({ error: 'bad_captured_at', message: 'وقت الالتقاط غير صالح' });
    const ageMs = Date.now() - new Date(String(captured_at).replace(' ', 'T') + '+02:00').getTime();
    if (isNaN(ageMs) || ageMs < -5 * 60000 || ageMs > 12 * 3600000)
      return res.status(400).json({ error: 'stale_capture', message: 'البصمة المؤجلة أقدم من 12 ساعة — سجّل يدوي مع المدير' });
    const g = QR.geofenceCheck({ branchLat: br.lat, branchLon: br.lon, radiusM: br.geofence_radius, lat: lat !== undefined ? +lat : null, lon: lon !== undefined ? +lon : null });
    if (!g.ok) return res.status(400).json({ error: g.error, message: g.message, distance_m: g.distance_m });
    ts = String(captured_at).slice(0, 16);
    verifyMode = 'gps-offline';
    rawExtra = `offline_queued distance_m=${g.distance_m}`;
    const r2 = recordPunch({ employeeCode: e.code, ts, type, method: 'offline', source: 'phone', verifyMode, deviceId: 'phone', demo: e.demo, raw: rawExtra });
    if (!r2.ok) return res.status(400).json({ error: r2.error });
    audit(req.user, 'offline_punch', 'employees', e.id, `${type} captured ${ts}`, req.ip);
    return res.json({ ok: true, employee: r2.employee, ts, type, offline: true, geofence: g });
  }
  // v0.81: الموظف المعار بيبصم على فرع الإعارة كمان — التوكن بيتأكد على أي فرع في نطاقه التشغيلي
  let v = QR.verifyToken(token, e.branch_id);
  let punchBranchId = Number(e.branch_id) || null;
  if (!v.ok) {
    for (const bid of (operationalBranchIds(req.user) || [])) {
      if (Number(bid) === Number(e.branch_id)) continue;
      const v2 = QR.verifyToken(token, bid);
      if (v2.ok) { v = v2; punchBranchId = bid; break; }
    }
  }
  if (!v.ok) return res.status(400).json({ error: v.error, message: v.message });
  const pb = punchBranchId && Number(punchBranchId) !== Number(e.branch_id) ? q('SELECT * FROM branches WHERE id=?').get(punchBranchId) : br;
  const g = QR.geofenceCheck({ branchLat: pb ? pb.lat : null, branchLon: pb ? pb.lon : null, radiusM: pb ? pb.geofence_radius : 150, lat: lat !== undefined ? +lat : null, lon: lon !== undefined ? +lon : null });
  if (!g.ok) return res.status(400).json({ error: g.error, message: g.message, distance_m: g.distance_m });
  ts = new Date().toLocaleString('sv-SE', { timeZone: 'Africa/Cairo' });
  const r2 = recordPunch({ employeeCode: e.code, ts, type, method: 'qr', source: 'phone', verifyMode: g.skipped ? 'qr' : 'qr+gps', deviceId: 'phone', demo: e.demo, raw: g.distance_m !== undefined ? `distance_m=${g.distance_m}` : '' });
  if (!r2.ok) return res.status(400).json({ error: r2.error });
  audit(req.user, 'qr_punch', 'employees', e.id, `${type}${punchBranchId && Number(punchBranchId) !== Number(e.branch_id) ? ' loan-branch ' + punchBranchId : ''}${g.distance_m !== undefined ? ' ' + g.distance_m + 'm' : ''}`, req.ip);
  res.json({ ok: true, employee: r2.employee, ts, type, geofence: g });
});

/* ---------------- shifts & schedule ---------------- */
r.get('/shifts', requirePerm('shifts', 'view'), (req, res) => {
  const scope = branchScope(req), ids = scopeIds(scope);
  res.json({ shifts: ids ? q(`SELECT * FROM shifts WHERE (branch_id IN (${ids.map(() => '?').join(',')}) OR branch_id IS NULL)`).all(...ids) : q('SELECT * FROM shifts').all() });
});
r.post('/shifts', requirePerm('shifts', 'create'), (req, res) => {
  const b = req.body || {};
  if (!/^\d{2}:\d{2}$/.test(b.start_time || '') || !/^\d{2}:\d{2}$/.test(b.end_time || ''))
    return res.status(400).json({ error: 'bad_time', message: 'صيغة الوقت HH:MM' });
  const info = q('INSERT INTO shifts (branch_id, name_ar, start_time, end_time, grace_min, ot_after_min) VALUES (?,?,?,?,?,?)')
    .run(b.branch_id || null, b.name_ar, b.start_time, b.end_time, b.grace_min ?? 15, b.ot_after_min ?? 30);
  audit(req.user, 'shift_created', 'shifts', info.lastInsertRowid, b.name_ar, req.ip);
  res.json({ ok: true, id: info.lastInsertRowid });
});
r.patch('/shifts/:id', requirePerm('shifts', 'edit'), (req, res) => {
  const b = req.body || {};
  for (const f of ['name_ar', 'start_time', 'end_time', 'grace_min', 'ot_after_min', 'active', 'branch_id'])
    if (b[f] !== undefined) db.prepare(`UPDATE shifts SET ${f}=? WHERE id=?`).run(b[f], req.params.id);
  res.json({ ok: true });
});
r.delete('/shifts/:id', requirePerm('shifts', 'delete'), (req, res) => {
  db.prepare('DELETE FROM employee_shifts WHERE shift_id=?').run(req.params.id);
  db.prepare('UPDATE shifts SET active=0 WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});

r.put('/employees/:id/schedule', requirePerm('shifts', 'edit'), (req, res) => {
  const { weekday, shift_id } = req.body || {};
  // v0.69 fix: employee_shifts allows several shifts per weekday since the split-shift migration, so the old
  // ON CONFLICT(employee_id, weekday) target no longer matched any unique index and every drop from the weekly
  // grid answered 500. This screen sets ONE shift for the day: replace whatever was there.
  if (weekday === undefined || weekday === null || !Number.isInteger(Number(weekday)) || Number(weekday) < 0 || Number(weekday) > 6)
    return res.status(400).json({ error: 'bad_weekday', message: 'اليوم لازم يكون من 0 لـ 6' });
  if (shift_id) {
    db.prepare('DELETE FROM employee_shifts WHERE employee_id=? AND weekday=?').run(req.params.id, Number(weekday));
    db.prepare('INSERT INTO employee_shifts (employee_id, weekday, shift_id) VALUES (?,?,?)').run(req.params.id, Number(weekday), shift_id);
  } else {
    db.prepare('DELETE FROM employee_shifts WHERE employee_id=? AND weekday=?').run(req.params.id, weekday);
  }
  audit(req.user, 'schedule_updated', 'employees', req.params.id, `weekday ${weekday}`, req.ip);
  res.json({ ok: true });
});
// Weekly schedule grid for the drag-drop calendar
r.get('/schedule', requirePerm('shifts', 'view'), (req, res) => {
  const scope = branchScope(req), ids = scopeIds(scope);
  const emps = ids
    ? q(`SELECT id, code, name_ar FROM employees WHERE status='active' AND branch_id IN (${ids.map(() => '?').join(',')}) ORDER BY id`).all(...ids)
    : q(`SELECT id, code, name_ar FROM employees WHERE status='active' ORDER BY id`).all();
  const rows = q(`SELECT es.employee_id, es.weekday, es.shift_id, s.name_ar, s.start_time, s.end_time, s.branch_id
    FROM employee_shifts es JOIN shifts s ON s.id=es.shift_id`).all();
  res.json({ employees: emps, cells: rows });
});

/* ---------------- weekly roster (v0.69) ----------------
   A dated week for one branch: each employee's shift per day (a per-date override wins over the
   weekly pattern), approved leave, the employee's own availability, holidays, and the conflicts
   that follow from them. Publishing a week is what the employee portal shows; a draft is HR's
   working copy. The old /schedule and /employees/:id/schedule behaviour is untouched. */
const ROSTER_LEAVE_T = { annual: 'سنوية', sick: 'مرضية', unpaid: 'بدون أجر', emergency: 'طارئة', comp_off: 'بدل راحة' };
/* Advisory limits shown while building a roster (Egyptian labour law: 48 hours a week, 11 hours rest between two shifts).
   They never change payroll, attendance or the rules engine — they are warnings on the schedule screen only. */
// v0.86: the two limits are settings (roster_week_limit_h / roster_rest_h), never below the legal 48 h / 11 h (floor in payroll.js OPS_LIMITS).
const rosterWeekLimitMin = () => require('./payroll').opsSetting('roster_week_limit_h') * 60, rosterRestMin = () => require('./payroll').opsSetting('roster_rest_h') * 60;
const hmMin = (hm) => { const [h, m] = String(hm).split(':').map(Number); return h * 60 + m; };
const shiftMinutes = (sh) => { const d = hmMin(sh.end_time) - hmMin(sh.start_time); return d > 0 ? d : d + 1440; }; // an end before the start crosses midnight
const weekDates = (weekStart) => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
const isIsoDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s);

function rosterRows(branchId, weekStart) {
  const dates = weekDates(weekStart);
  const emps = branchId
    ? q(`SELECT id, code, name_ar, branch_id FROM employees WHERE status='active' AND branch_id=? ORDER BY name_ar`).all(branchId)
    : q(`SELECT id, code, name_ar, branch_id FROM employees WHERE status='active' ORDER BY branch_id, name_ar`).all();
  const inList = emps.length ? emps.map(e => e.id).join(',') : '-1'; // ids come from the database, never from the request
  const shiftById = new Map(q('SELECT id, name_ar, start_time, end_time FROM shifts').all().map(s => [s.id, s]));
  const pattern = new Map();
  for (const row of q(`SELECT employee_id, weekday, shift_id FROM employee_shifts WHERE employee_id IN (${inList})`).all()) {
    const k = row.employee_id + '|' + row.weekday;
    if (!pattern.has(k)) pattern.set(k, []);
    pattern.get(k).push(row.shift_id);
  }
  const overrides = new Map();
  for (const row of q(`SELECT employee_id, date, shift_id FROM schedule_overrides WHERE employee_id IN (${inList}) AND date BETWEEN ? AND ?`).all(dates[0], dates[6]))
    overrides.set(row.employee_id + '|' + row.date, row.shift_id);
  const leaves = q(`SELECT employee_id, type, from_date, to_date FROM leaves WHERE employee_id IN (${inList}) AND status='approved' AND from_date<=? AND to_date>=?`).all(dates[6], dates[0]);
  const avail = new Map();
  for (const row of q(`SELECT employee_id, weekday, available, from_time, to_time, note FROM employee_availability WHERE employee_id IN (${inList})`).all())
    avail.set(row.employee_id + '|' + row.weekday, row);
  const holidays = new Map();
  for (const h of q('SELECT date, name_ar FROM holidays WHERE date BETWEEN ? AND ?').all(dates[0], dates[6])) holidays.set(h.date, h.name_ar);

  return emps.map(e => {
    const days = {};
    for (const date of dates) {
      const wd = weekdayOf(date);
      const ov = overrides.get(e.id + '|' + date);
      const shiftIds = ov !== undefined ? [ov] : (pattern.get(e.id + '|' + wd) || []);
      const list = shiftIds.map(id => shiftById.get(id)).filter(Boolean)
        .map(s => ({ id: s.id, name_ar: s.name_ar, start_time: s.start_time, end_time: s.end_time }));
      const lv = leaves.find(l => l.employee_id === e.id && l.from_date <= date && l.to_date >= date) || null;
      const av = avail.get(e.id + '|' + wd) || null;
      const conflicts = [];
      if (lv && list.length) conflicts.push('leave');
      if (av && av.available === 0 && list.length) conflicts.push('unavailable');
      if (list.length > 1) conflicts.push('double');
      days[date] = {
        shift: list[0] || null, shifts: list,
        source: ov !== undefined ? 'override' : (list.length ? 'pattern' : null),
        leave: lv ? { type: lv.type, label: ROSTER_LEAVE_T[lv.type] || lv.type } : null,
        availability: av ? { available: av.available !== 0, from_time: av.from_time, to_time: av.to_time, note: av.note } : null,
        holiday: holidays.get(date) || null, conflicts,
      };
    }
    let worked = 0;
    for (const date of dates) for (const sh of days[date].shifts) worked += shiftMinutes(sh);
    const warnings = [];
    if (worked > rosterWeekLimitMin()) warnings.push({ type: 'weekly_hours', hours: Math.round(worked / 6) / 10, limit: rosterWeekLimitMin() / 60 });
    for (let i = 0; i < dates.length - 1; i++) {
      const a = days[dates[i]].shifts, b = days[dates[i + 1]].shifts;
      if (!a.length || !b.length) continue;
      const endA = Math.max(...a.map(sh => hmMin(sh.start_time) + shiftMinutes(sh)));
      const startB = 1440 + Math.min(...b.map(sh => hmMin(sh.start_time)));
      const gap = startB - endA;
      if (gap < rosterRestMin()) warnings.push({ type: 'rest', from: dates[i], to: dates[i + 1], gap_min: gap });
    }
    return { id: e.id, code: e.code, name_ar: e.name_ar, branch_id: e.branch_id, days, weekly_hours: Math.round(worked / 6) / 10, warnings };
  });
}

r.get('/roster', requirePerm('shifts', 'view'), (req, res) => {
  const weekStart = String(req.query.week_start || '').slice(0, 10);
  if (!isIsoDate(weekStart)) return res.status(400).json({ error: 'bad_week', message: 'ابدأ الأسبوع بتاريخ صحيح (YYYY-MM-DD)' });
  const scope = branchScope(req);
  const asked = req.query.branch_id ? Number(req.query.branch_id) : null;
  if (scope && asked && !scope.includes(asked)) return res.status(403).json({ error: 'forbidden', message: 'ده خارج فرعك' });
  const branchId = scope ? (asked || scope[0] || null) : (asked || null); // the roster is one branch at a time
  const pub = branchId ? q('SELECT status, published_at, published_by FROM roster_weeks WHERE branch_id=? AND week_start=?').get(branchId, weekStart) : null;
  res.json({
    week_start: weekStart, week_end: addDays(weekStart, 6), branch_id: branchId,
    days: weekDates(weekStart).map(d => ({ date: d, weekday: weekdayOf(d) })),
    published: pub ? { status: pub.status, published_at: pub.published_at, published_by: pub.published_by } : { status: 'draft' },
    employees: rosterRows(branchId, weekStart),
  });
});

// set or clear one employee's shift on one date (a per-date override; the weekly pattern is not changed)
r.put('/roster/cell', requirePerm('shifts', 'edit'), (req, res) => {
  const b = req.body || {};
  const emp = q('SELECT id, branch_id FROM employees WHERE id=?').get(b.employee_id);
  if (!emp) return res.status(404).json({ error: 'not_found', message: 'الموظف غير موجود' });
  const scope = branchScope(req);
  if (!inScope(scope, emp.branch_id)) return res.status(403).json({ error: 'forbidden', message: 'ده خارج فرعك' });
  const date = String(b.date || '').slice(0, 10);
  if (!isIsoDate(date)) return res.status(400).json({ error: 'bad_date', message: 'تاريخ غير صحيح' });
  if (b.shift_id) {
    const s = q('SELECT id, branch_id, active FROM shifts WHERE id=?').get(b.shift_id);
    if (!s || !s.active) return res.status(400).json({ error: 'bad_shift', message: 'الوردية غير موجودة أو موقوفة' });
    if (s.branch_id && emp.branch_id && s.branch_id !== emp.branch_id) return res.status(400).json({ error: 'bad_shift', message: 'الوردية دي لفرع تاني' });
    q(`INSERT INTO schedule_overrides (employee_id, date, shift_id, reason, source) VALUES (?,?,?,?,?)
       ON CONFLICT(employee_id, date) DO UPDATE SET shift_id=excluded.shift_id, reason=excluded.reason, source=excluded.source`)
      .run(emp.id, date, s.id, String(b.reason || 'جدول الأسبوع').slice(0, 200), 'manual');
    audit(req.user, 'schedule_updated', 'employees', emp.id, `roster ${date} shift ${s.id}`, req.ip);
  } else {
    q('DELETE FROM schedule_overrides WHERE employee_id=? AND date=?').run(emp.id, date);
    audit(req.user, 'schedule_updated', 'employees', emp.id, `roster ${date} back to weekly pattern`, req.ip);
  }
  res.json({ ok: true });
});

// publish a week to the employees of one branch (re-publishing updates the timestamp)
r.post('/roster/publish', requirePerm('shifts', 'edit'), (req, res) => {
  const b = req.body || {};
  const weekStart = String(b.week_start || '').slice(0, 10);
  if (!isIsoDate(weekStart)) return res.status(400).json({ error: 'bad_week', message: 'ابدأ الأسبوع بتاريخ صحيح (YYYY-MM-DD)' });
  const scope = branchScope(req);
  const asked = b.branch_id ? Number(b.branch_id) : null;
  if (scope && asked && !scope.includes(asked)) return res.status(403).json({ error: 'forbidden', message: 'ده خارج فرعك' });
  const branchId = scope ? (asked || scope[0] || null) : (asked || null);
  if (!branchId) return res.status(400).json({ error: 'branch_required', message: 'حدد الفرع' });
  if (!q('SELECT id FROM branches WHERE id=?').get(branchId)) return res.status(404).json({ error: 'not_found', message: 'الفرع غير موجود' });
  q(`INSERT INTO roster_weeks (branch_id, week_start, status, published_at, published_by) VALUES (?,?, 'published', datetime('now'), ?)
     ON CONFLICT(branch_id, week_start) DO UPDATE SET status='published', published_at=datetime('now'), published_by=excluded.published_by`)
    .run(branchId, weekStart, req.user.username);
  audit(req.user, 'roster_published', 'branches', branchId, weekStart, req.ip);
  res.json({ ok: true, week_start: weekStart, branch_id: branchId, status: 'published' });
});

// an employee's own week: only a published week is visible, a draft is not
r.get('/me/roster', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'unauthorized' });
  if (!req.user.employee_id) return res.json({ published: { status: 'none' }, days: [], rows: {} });
  const emp = q('SELECT id, code, name_ar, branch_id FROM employees WHERE id=?').get(req.user.employee_id);
  if (!emp) return res.json({ published: { status: 'none' }, days: [], rows: {} });
  const asked = String(req.query.week_start || '').slice(0, 10);
  const today = todayCairo();
  const weekStart = isIsoDate(asked) ? asked : addDays(today, -weekdayOf(today));
  const pub = emp.branch_id
    ? q(`SELECT published_at FROM roster_weeks WHERE branch_id=? AND week_start=? AND status='published'`).get(emp.branch_id, weekStart)
    : null;
  if (!pub) return res.json({ week_start: weekStart, published: { status: 'draft' }, days: [], rows: {}, message: 'الجدول لسه ما اتنشرش' });
  const mine = rosterRows(emp.branch_id, weekStart).find(x => x.id === emp.id);
  res.json({
    week_start: weekStart, week_end: addDays(weekStart, 6),
    published: { status: 'published', published_at: pub.published_at },
    days: weekDates(weekStart).map(d => ({ date: d, weekday: weekdayOf(d) })),
    rows: mine ? mine.days : {},
  });
});

// employee availability: no row for a weekday means "available as usual", so existing behaviour is unchanged
r.get('/employees/:id/availability', requirePerm('shifts', 'view'), (req, res) => {
  const e = q('SELECT id FROM employees WHERE id=?').get(req.params.id);
  if (!e) return res.status(404).json({ error: 'not_found', message: 'الموظف غير موجود' });
  res.json({ rows: q('SELECT weekday, available, from_time, to_time, note FROM employee_availability WHERE employee_id=? ORDER BY weekday').all(e.id) });
});
r.put('/employees/:id/availability', requirePerm('shifts', 'edit'), (req, res) => {
  const e = q('SELECT id FROM employees WHERE id=?').get(req.params.id);
  if (!e) return res.status(404).json({ error: 'not_found', message: 'الموظف غير موجود' });
  const rows = Array.isArray((req.body || {}).rows) ? req.body.rows : null;
  if (!rows || !rows.length) return res.status(400).json({ error: 'bad_input', message: 'ابعت أيام الأسبوع' });
  if (rows.length > 7) return res.status(400).json({ error: 'bad_input', message: '٧ أيام بالكتير' });
  const tm = (v) => (typeof v === 'string' && /^\d{2}:\d{2}$/.test(v) ? v : null);
  const clean = [];
  for (const row of rows) {
    const wd = Number(row.weekday);
    if (!Number.isInteger(wd) || wd < 0 || wd > 6) return res.status(400).json({ error: 'bad_input', message: 'يوم غير صحيح' });
    const from = tm(row.from_time), to = tm(row.to_time);
    if (from && to && from >= to) return res.status(400).json({ error: 'bad_input', message: '«من» لازم تكون قبل «إلى»' });
    clean.push([wd, row.available === false || row.available === 0 ? 0 : 1, from, to, String(row.note || '').slice(0, 200)]);
  }
  for (const [wd, av, from, to, note] of clean) {
    q(`INSERT INTO employee_availability (employee_id, weekday, available, from_time, to_time, note) VALUES (?,?,?,?,?,?)
       ON CONFLICT(employee_id, weekday) DO UPDATE SET available=excluded.available, from_time=excluded.from_time, to_time=excluded.to_time, note=excluded.note`)
      .run(e.id, wd, av, from, to, note);
  }
  audit(req.user, 'availability_updated', 'employees', e.id, `${clean.length} day(s)`, req.ip);
  res.json({ ok: true });
});

/* ---------------- attendance ---------------- */
/* Kiosk PIN throttle: 4-digit PINs are brute-forceable, so failed attempts per
   employee code lock the code for a while (in-memory, per process — fine for the
   single-process local deployment). */
const kioskFails = new Map(); // code -> {n, until}
const KIOSK_MAX_FAILS = 5, KIOSK_LOCK_MIN = 10;
r.post('/attendance/punch', aw(async (req, res, next) => { // kiosk: code + PIN, from a signed-in kiosk screen only
  // the kiosk screen lives inside the signed-in app: a code + PIN typed from anywhere else is not accepted (no remote buddy punching)
  if (!req.user) return res.status(401).json({ error: 'unauthorized', message: 'سجّل الدخول الأول' });
  if (!can(req.user, 'kiosk', 'use')) return res.status(403).json({ error: 'forbidden', message: 'مش مسموح لك بشاشة البصمة' });
  const { code, pin, type = 'in' } = req.body || {};
  const codeNorm = String(code || '').trim().toUpperCase();
  const kSess = codeNorm + '|' + req.user.id, kGlob = codeNorm + '|*';
  const kf = [kioskFails.get(kSess), kioskFails.get(kGlob)].find(x => x && x.until && x.until > Date.now());
  if (kf)
    return res.status(429).json({ error: 'locked', message: `محاولات كتير غلط — الكود متقفل مؤقتًا، جرّب بعد ${KIOSK_LOCK_MIN} دقايق أو كلم مديرك` });
  if (typeof code !== 'string' || codeNorm.length > 40 || (pin !== undefined && typeof pin !== 'string' && typeof pin !== 'number')) return res.status(400).json({ error: 'bad_input', message: 'بيانات غير صالحة' });
  const emp = q('SELECT * FROM employees WHERE code=?').get(codeNorm);
  if (!emp) { await argon2.hash('dummy').catch(() => {}); return res.status(401).json({ error: 'bad_pin', message: 'الكود أو الرقم السري غير صحيح — جرّب تاني بهدوء' }); } // same answer as a wrong PIN: codes cannot be probed
  if (emp.status !== 'active') return res.status(403).json({ error: 'inactive', message: 'هذا الموظف موقوف' });
  // a branch kiosk takes only its own branch's people (or someone on loan to it today)
  if (!canSeeBranch(req.user, emp.branch_id) && !canSeeBranch(req.user, require('./rules').loanHost(emp.id, todayCairo())))
    return res.status(401).json({ error: 'bad_pin', message: 'الكود أو الرقم السري غير صحيح — جرّب تاني بهدوء' });
  { const eb = emp.branch_id && q('SELECT active FROM branches WHERE id=?').get(emp.branch_id); if (eb && !eb.active) return res.status(403).json({ error: 'branch_closed', message: 'الفرع ده مقفول' }); }
  const pinOk = emp.kiosk_pin_hash && await argon2.verify(emp.kiosk_pin_hash, String(pin || '')).catch(() => false);
  if (!pinOk) {
    // lock per code + kiosk session (5 fails), so one bad screen cannot lock a colleague out everywhere;
    // a much higher per-code ceiling (25 fails across all sessions) still stops a spread-out brute force
    for (const [k, max] of [[kSess, KIOSK_MAX_FAILS], [kGlob, KIOSK_MAX_FAILS * 5]]) {
      const cur = kioskFails.get(k) || { n: 0, until: 0 };
      cur.n += 1;
      if (cur.n >= max) { cur.until = Date.now() + KIOSK_LOCK_MIN * 60000; cur.n = 0; }
      kioskFails.set(k, cur);
    }
    audit(null, 'kiosk_pin_failed', 'employees', emp.id, '', req.ip);
    return res.status(401).json({ error: 'bad_pin', message: 'الرقم السري غير صحيح — جرّب تاني بهدوء' });
  }
  kioskFails.delete(kSess); kioskFails.delete(kGlob);
  const ts = new Date().toLocaleString('sv-SE', { timeZone: 'Africa/Cairo' });
  { // load finding: a double tap one second apart made two punches. Same employee + same type within 20s = the same press.
    const pt = ['in', 'out', 'break_start', 'break_end'].includes(type) ? type : 'in';
    const recent = q("SELECT ts FROM punches WHERE employee_code=? AND type=? AND source='kiosk' ORDER BY ts DESC LIMIT 1").get(emp.code, pt);
    if (recent && Math.abs(new Date(ts.replace(' ', 'T')) - new Date(String(recent.ts).replace(' ', 'T'))) < 20000) return res.json({ ok: true, duplicate: true, employee: { code: emp.code, name: emp.name_ar }, ts: recent.ts, type: pt });
  }
  const r2 = recordPunch({ employeeCode: emp.code, ts, type: ['in', 'out', 'break_start', 'break_end'].includes(type) ? type : 'in', method: 'pin', source: 'kiosk', deviceId: req.headers['x-kiosk-id'] || 'kiosk', demo: emp.demo });
  if (!r2.ok) {
    if (r2.error === 'period_closed') {
      const MN = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
      const mm = +String(ts).slice(5, 7) - 1;
      return res.status(409).json({ error: 'period_closed', closed_until: r2.closed_until || '', message: `شهر ${MN[mm] || String(ts).slice(5, 7)} مقفول بكشف مرتبات معتمد — كلم المدير لو ده مش صح` });
    }
    return res.status(400).json({ error: r2.error, message: 'البصمة متسجلة قبل كده أو في مشكلة — كلم مديرك' });
  }
  audit(null, 'kiosk_punch', 'employees', emp.id, type, req.ip);
  res.json({ ok: true, employee: r2.employee, ts, type });
}));

/* Employee role self-scope: list endpoints return only the caller's own rows.
   Returns the employee id to filter by, false after responding, null when not an employee. */
function selfScope(req, res) {
  if (!req.user || req.user.role !== 'employee') return null;
  if (!req.user.employee_id) { res.status(400).json({ error: 'no_employee', message: 'هذا الحساب غير مرتبط بموظف' }); return false; }
  return Number(req.user.employee_id);
}

r.get('/attendance/daily', requirePerm('attendance', 'view'), (req, res) => {
  const date = req.query.date || todayCairo();
  const selfId = selfScope(req, res); if (selfId === false) return;
  const scope = branchScope(req);
  recompute(date, scope); // keep it fresh on read
  const selfWhere = selfId ? ` AND d.employee_id=${selfId}` : '';
  const wd = scopeIn(scope, 'd.branch_id');
  const roD = req.query.real === '1' ? ' AND coalesce(e.demo,0)=0' : ''; // attendance_daily مفيهاش عمود demo — الموظف هو اللي بيحددها
  const rows = q(`SELECT d.*, e.name_ar, e.code, e.job_title, s.name_ar AS shift_name, s.start_time, s.end_time
      FROM attendance_daily d JOIN employees e ON e.id=d.employee_id LEFT JOIN shifts s ON s.id=d.shift_id
      WHERE d.date=?${selfWhere}${wd.sql}${roD} ORDER BY d.branch_id, e.id`).all(date, ...wd.params);
  res.json({ date, rows: rows.map(x => ({ ...x, flags: JSON.parse(x.flags || '[]') })) });
});

r.get('/attendance/punches', requirePerm('attendance', 'view'), (req, res) => {
  const selfId = selfScope(req, res); if (selfId === false) return;
  const scope = branchScope(req);
  const date = req.query.date || todayCairo();
  const wp = scopeIn(scope, 'p.branch_id');
  const roP = req.query.real === '1' ? ' AND coalesce(p.demo,0)=0 AND coalesce(e.demo,0)=0' : '';
  let rows = q(`SELECT p.*, e.name_ar FROM punches p JOIN employees e ON e.code=p.employee_code WHERE p.ts LIKE ?${wp.sql}${roP} ORDER BY p.ts DESC LIMIT 300`).all(date + '%', ...wp.params);
  if (selfId) { const code = (q('SELECT code FROM employees WHERE id=?').get(selfId) || {}).code; rows = rows.filter(x => x.employee_code === code); }
  res.json({ rows });
});


/* Guard for manual attendance edits: a finalized payroll month is closed (owner only),
   and a branch manager can only touch his own branch. Returns true after responding. */
function blockAttendanceEdit(req, res, employeeCode, ts) {
  const emp = q('SELECT id, branch_id FROM employees WHERE code=?').get(employeeCode);
  if (emp && isOwnRecord(req, emp.id)) { res.status(403).json(SELF_MSG); return true; }
  if (emp && !canSeeBranch(req.user, emp.branch_id)) {
    res.status(403).json({ error: 'forbidden', message: 'ده موظف في فرع تاني، مش من صلاحيتك' }); return true;
  }
  // v3.55: التعديل على شهر مقفول بيعدّي وبيفتح المسير للمراجعة بدل 409
  return false;
}
r.post('/attendance/fix', requirePerm('attendance', 'edit'), (req, res) => {
  const { employee_code, ts, type, reason } = req.body || {};
  if (!reason) return res.status(400).json({ error: 'reason_required', message: 'سبب التعديل مطلوب' });
  // red-team: a missing/garbled time crashed the handler (500); a future time would pre-fill attendance
  if (typeof employee_code !== 'string' || typeof ts !== 'string' || !/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(ts) || isNaN(Date.parse(ts.replace(' ', 'T'))))
    return res.status(400).json({ error: 'bad_time', message: 'وقت البصمة مش مفهوم' });
  if (!['in', 'out'].includes(type)) return res.status(400).json({ error: 'bad_type', message: 'نوع البصمة لازم دخول أو خروج' });
  if (typeof reason !== 'string' || reason.length > 300) return res.status(400).json({ error: 'bad_text', message: 'السبب طويل زيادة' });
  if (String(ts).replace('T', ' ').slice(0, 10) > todayCairo()) return res.status(400).json({ error: 'future', message: 'لا يمكن تسجيل بصمة في يوم جاي' }); // v3.55
  if (blockAttendanceEdit(req, res, employee_code, ts)) return;
  const r2 = recordPunch({ employeeCode: employee_code, ts, type, method: 'manual', source: 'manual', demo: 1, raw: 'fix: ' + reason, allowClosed: true });
  if (r2.error === 'period_closed') return res.status(409).json({ error: 'period_closed', closed_until: r2.closed_until || '', message: 'الشهر ده مقفول بكشف مرتبات معتمد — التصحيح بيتعمل بتسوية في الشهر الجديد أو بفتح الكشف من المالك' });
  if (!r2.ok) return res.status(400).json({ error: r2.error });
  db.prepare('INSERT INTO punch_fixes (employee_code, punch_ts, type, action, reason, by_user) VALUES (?,?,?,?,?,?)')
    .run(employee_code, ts, type, 'add', reason, req.user.username);
  audit(req.user, 'punch_fix_added', 'employees', employee_code, `${ts} ${type}: ${reason}`, req.ip);
  const mth = String(ts).slice(0, 7);
  const closedRun = q("SELECT id FROM payroll_runs WHERE month=? AND status='final'").get(mth);
  if (closedRun) {
    db.prepare("UPDATE payroll_runs SET status='draft', note=coalesce(nullif(note,''),'')||' | فُتح للمراجعة بعد تعديل حضور '||? WHERE id=?").run(req.user.username || '', closedRun.id);
    audit(req.user, 'payroll_reopened', 'payroll_runs', String(closedRun.id), `${mth}: تعديل حضور بعد الاعتماد`, req.ip);
    return res.json({ ok: true, payroll_reopened: mth });
  }
  res.json({ ok: true });
});

/* ---------------- daily attendance exceptions checklist (HR's checklist) ---------------- */
r.get('/attendance/exceptions', requirePerm('attendance', 'view'), (req, res) => {
  const date = req.query.date || todayCairo();
  const selfId = selfScope(req, res); if (selfId === false) return;
  const scope = branchScope(req);
  recompute(date, scope);
  const wsc = scopeIn(scope, 'e.branch_id');
  let where = wsc.sql;
  if (selfId) where += ` AND e.id=${selfId}`;
  const daily = q(`SELECT d.*, e.name_ar, e.code, b.name_ar AS branch_name FROM attendance_daily d
    JOIN employees e ON e.id=d.employee_id LEFT JOIN branches b ON b.id=e.branch_id
    WHERE d.date=? AND e.status='active' ${where}`).all(date, ...wsc.params);
  const reviews = q('SELECT * FROM exception_reviews WHERE date=?').all(date);
  const reviewed = new Map(reviews.map(r => [r.employee_id + '|' + r.kind, r]));
  const items = [];
  for (const d of daily) {
    const push = (kind, detail) => {
      const rv = reviewed.get(d.employee_id + '|' + kind);
      items.push({ employee_id: d.employee_id, name: d.name_ar, code: d.code, branch: d.branch_name, kind, detail,
        reviewed: !!rv, note: rv ? rv.note : '', by: rv ? rv.by_user : '' });
    };
    if (d.status === 'absent') push('absent', 'غياب بدون إجازة');
    if ((d.flags || '').includes('missing_out')) push('missing_out', 'بدون بصمة انصراف');
    if (d.status === 'late') push('late', `تأخير ${d.late_min} دقيقة`);
  }
  const wf2 = scopeIn(scope, 'e.branch_id');
  const pendFix = q(`SELECT COUNT(*) c FROM fix_requests f JOIN employees e ON e.id=f.employee_id WHERE f.status='pending' ${wf2.sql}`).get(...wf2.params).c;
  res.json({ date, items, done: items.filter(i => i.reviewed).length, total: items.length, pending_fix_requests: pendFix });
});

r.post('/attendance/exceptions/review', requirePerm('attendance', 'edit'), (req, res) => {
  const { date, employee_id, kind } = req.body || {};
  if (!date || !employee_id || !kind) return res.status(400).json({ error: 'missing' });
  const e = q('SELECT branch_id FROM employees WHERE id=?').get(employee_id);
  if (!e) return res.status(404).json({ error: 'not_found' });
  if (!canSeeBranch(req.user, e.branch_id)) return res.status(403).json({ error: 'forbidden' });
  const note = String((req.body || {}).note || '').slice(0, 300);
  const done = (req.body || {}).done !== false;
  if (done) {
    q(`INSERT INTO exception_reviews (date, employee_id, kind, note, by_user) VALUES (?,?,?,?,?)
      ON CONFLICT(date, employee_id, kind) DO UPDATE SET note=excluded.note, by_user=excluded.by_user, created_at=datetime('now')`)
      .run(date, employee_id, kind, note, req.user.username);
    audit(req.user, 'exception_reviewed', 'employees', employee_id, `${date} ${kind}`, req.ip);
  } else {
    q('DELETE FROM exception_reviews WHERE date=? AND employee_id=? AND kind=?').run(date, employee_id, kind);
  }
  res.json({ ok: true });
});

/* ---------------- punch-fix requests (employee asks, manager decides) ---------------- */
r.post('/me/fix-requests', (req, res) => {
  const e = myEmployee(req, res); if (!e) return;
  const b = req.body || {};
  const date = String(b.date || '');
  const punchTime = String(b.punch_time || '');
  const type = String(b.type || '');
  const reason = String(b.reason || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ error: 'bad_date', message: 'التاريخ مطلوب بصيغة صحيحة' });
  if (date > todayCairo()) return res.status(400).json({ error: 'future_date', message: 'مينفعش طلب تصحيح ليوم جاي' });
  if (!/^\d{2}:\d{2}$/.test(punchTime)) return res.status(400).json({ error: 'bad_time', message: 'الوقت مطلوب بصيغة HH:MM' });
  if (!['in', 'out'].includes(type)) return res.status(400).json({ error: 'bad_type', message: 'نوع البصمة: دخول أو خروج' });
  if (reason.length < 3 || reason.length > 300) return res.status(400).json({ error: 'reason_required', message: 'اكتب سبب التصحيح (٣ حروف على الأقل)' });
  const dupe = q(`SELECT id FROM fix_requests WHERE employee_id=? AND date=? AND type=? AND status='pending'`).get(e.id, date, type);
  if (dupe) return res.status(400).json({ error: 'duplicate_pending', message: 'في طلب مستني لنفس اليوم ونفس النوع — استنى قرار المدير' });
  const info = q('INSERT INTO fix_requests (employee_id, date, punch_time, type, reason) VALUES (?,?,?,?,?)')
    .run(e.id, date, punchTime, type, reason);
  audit(req.user, 'fix_request_submitted', 'fix_requests', info.lastInsertRowid, `${date} ${punchTime} ${type}`, req.ip);
  res.json({ ok: true, id: info.lastInsertRowid });
});

r.get('/fix-requests', requirePerm('attendance', 'edit'), (req, res) => {
  const scope = branchScope(req);
  const sql = `SELECT f.*, e.name_ar, e.code, b.name_ar AS branch_name FROM fix_requests f
    JOIN employees e ON e.id=f.employee_id LEFT JOIN branches b ON b.id=e.branch_id`;
  const wf = scopeIn(scope, 'e.branch_id');
  const rows = q(sql + ` WHERE 1=1${wf.sql} ORDER BY f.id DESC LIMIT 100`).all(...wf.params);
  res.json({ requests: rows });
});

r.post('/fix-requests/:id/decide', requirePerm('attendance', 'edit'), (req, res) => {
  const fr = q('SELECT * FROM fix_requests WHERE id=?').get(req.params.id);
  if (!fr) return res.status(404).json({ error: 'not_found' });
  if (fr.status !== 'pending') return res.status(400).json({ error: 'bad_state', message: 'الطلب اتقرر قبل كده' });
  const e = q('SELECT * FROM employees WHERE id=?').get(fr.employee_id);
  if (isOwnRecord(req, fr.employee_id)) return res.status(403).json(SELF_MSG);
  if (!canSeeBranch(req.user, e.branch_id)) return res.status(403).json({ error: 'forbidden' });
  const { decision } = req.body || {};
  if (!['approved', 'rejected'].includes(decision)) return res.status(400).json({ error: 'bad_decision' });
  const note = String((req.body || {}).note || '').slice(0, 200);
  if (decision === 'approved') {
    const ts = `${fr.date} ${fr.punch_time}`;
    const r2 = recordPunch({ employeeCode: e.code, ts, type: fr.type, method: 'manual', source: 'fix-request', demo: 1, raw: `fix-request #${fr.id}: ${fr.reason}` });
    if (!r2.ok) return res.status(400).json({ error: r2.error, message: 'البصمة اترفضت — راجع حالة الموظف' });
    db.prepare('INSERT INTO punch_fixes (employee_code, punch_ts, type, action, reason, by_user) VALUES (?,?,?,?,?,?)')
      .run(e.code, ts, fr.type, 'add', `طلب تصحيح #${fr.id}: ${fr.reason}`, req.user.username);
  }
  db.prepare(`UPDATE fix_requests SET status=?, decided_by=?, decided_at=datetime('now'), decision_note=? WHERE id=?`)
    .run(decision, req.user.username, note, fr.id);
  audit(req.user, 'fix_request_' + decision, 'fix_requests', fr.id, `${fr.date} ${fr.punch_time} ${fr.type}`, req.ip);
  res.json({ ok: true });
});

r.post('/attendance/void', requirePerm('attendance', 'edit'), (req, res) => {
  const { event_id, reason } = req.body || {};
  if (!reason) return res.status(400).json({ error: 'reason_required' });
  const p = q('SELECT * FROM punches WHERE event_id=?').get(event_id);
  if (!p) return res.status(404).json({ error: 'not_found' });
  if (blockAttendanceEdit(req, res, p.employee_code, p.ts)) return;
  db.prepare('DELETE FROM punches WHERE event_id=?').run(event_id);
  db.prepare('INSERT INTO punch_fixes (employee_code, punch_ts, type, action, reason, by_user) VALUES (?,?,?,?,?,?)')
    .run(p.employee_code, p.ts, p.type, 'void', reason, req.user.username);
  const emp = q('SELECT * FROM employees WHERE code=?').get(p.employee_code);
  recompute(p.ts.slice(0, 10), p.branch_id);
  audit(req.user, 'punch_voided', 'punches', event_id, reason, req.ip);
  res.json({ ok: true });
});

// sibling-app reads (X-FH-Key)
r.get('/attendance/summary', keyAuth, (req, res) => {
  const date = req.query.date || todayCairo();
  const branchId = req.query.branch ? (q('SELECT id FROM branches WHERE slug=? OR code=?').get(req.query.branch, req.query.branch) || {}).id : null;
  recompute(date, branchId || null);
  const rows = branchId
    ? q(`SELECT d.*, e.code FROM attendance_daily d JOIN employees e ON e.id=d.employee_id WHERE d.date=? AND d.branch_id=?`).all(date, branchId)
    : q(`SELECT d.*, e.code FROM attendance_daily d JOIN employees e ON e.id=d.employee_id WHERE d.date=?`).all(date);
  res.json({ date, rows: rows.map(d => ({ employee_code: d.code, branch_id: d.branch_id, status: d.status, worked_min: d.worked_min, late_min: d.late_min, ot_min: d.ot_min, first_in: d.first_in, last_out: d.last_out })) });
});

r.get('/labor/summary', requirePerm('reports', 'view'), aw(async (req, res, next) => {
  try {
    const data = await readSummary(Math.min(parseInt(req.query.days || '7', 10), 92), req.query.branch || '');
    res.json({ available: true, ...data });
  } catch (e) {
    res.json({ available: false, reason: 'تطبيق التكاليف غير متصل حاليًا — تظهر النسبة بعد الربط' });
  }
}));
r.post('/integrations/push-daily-labor', requirePerm('integrations', 'edit'), (req, res) => {
  const n = pushDailyLaborCost(req.body.date || todayCairo());
  flushQueue().then(() => res.json({ ok: true, rows: n }));
});

/* Source trace for sibling apps (X-FH-Key): given an id we pushed, return the Taqum records behind it.
   No names, no salaries/amounts: employee codes, counts, days and times only (salaries stay in Taqum). */
r.get('/trace/:id', keyAuth, (req, res) => {
  const id = String(req.params.id || '').slice(0, 120);
  const punch = q('SELECT event_id, employee_code, branch_id, ts, type, method, source, device_id, demo FROM punches WHERE event_id=?').get(id);
  if (punch) return res.json({ kind: 'attendance_event', record: punch, voids: q('SELECT 1 FROM punch_fixes WHERE employee_code=? AND punch_ts=?').all(punch.employee_code, punch.ts).length });
  const m = /^lc-(.+)-(\d{4}-\d{2})$/.exec(id);
  if (m) {
    const [, slug, month] = m;
    const rows = q(`SELECT e.code employee_code, pi.days_worked, pi.absent_days, pi.late_min, pi.ot_min, pr.status run_status
      FROM payroll_items pi JOIN payroll_runs pr ON pr.id=pi.run_id JOIN employees e ON e.id=pi.employee_id LEFT JOIN branches b ON b.id=e.branch_id
      WHERE pr.month=? AND COALESCE(NULLIF(b.slug,''), b.code)=?`).all(month, slug);
    if (rows.length) return res.json({ kind: 'labor_cost_period', branch: slug, month, headcount: rows.length, run_status: rows[0].run_status, employees: rows.map(({ run_status, ...x }) => x) });
  }
  const d = /^lc-(.+)-(\d{4}-\d{2}-\d{2})-[0-9a-f]{8}$/.exec(id);
  if (d) {
    const rows = q(`SELECT e.code employee_code, a.status, a.first_in, a.last_out, a.worked_min, a.ot_min FROM attendance_daily a JOIN employees e ON e.id=a.employee_id LEFT JOIN branches b ON b.id=a.branch_id
      WHERE a.date=? AND COALESCE(NULLIF(b.slug,''), b.code)=? AND a.status IN ('present','late')`).all(d[2], d[1]);
    if (rows.length) return res.json({ kind: 'labor_cost_day', branch: d[1], date: d[2], headcount: rows.length, employees: rows });
  }
  res.status(404).json({ error: 'not_found', message: 'مفيش سجل بالمعرّف ده في طاقم' });
});

r.get('/labor-cost', keyAuth, (req, res) => {
  const days = Math.min(parseInt(req.query.days || '30', 10), 92);
  const rows = q(`SELECT d.branch_id, b.code AS branch, COUNT(DISTINCT d.employee_id) headcount,
      SUM(d.worked_min)/60.0 hours, SUM(d.ot_min)/60.0 ot_hours
    FROM attendance_daily d LEFT JOIN branches b ON b.id=d.branch_id
    WHERE d.date >= date('now', ?) AND d.status IN ('present','late')
    GROUP BY d.branch_id`).all(`-${days} days`);
  res.json({ days, rows });
});

/* ---------------- leaves ---------------- */
r.get('/leaves', requirePerm('leaves', 'view'), (req, res) => {
  const scope = branchScope(req);
  if (req.user.role === 'employee') {
    return res.json({ rows: q(`SELECT l.*, e.name_ar, e.code FROM leaves l JOIN employees e ON e.id=l.employee_id WHERE l.employee_id=? ORDER BY l.id DESC LIMIT 100`).all(Number(req.user.employee_id) || -1) });
  }
  const wl = scopeIn(scope, 'e.branch_id');
  const roL = req.query.real === '1' ? ' AND coalesce(e.demo,0)=0' : '';
  const rows = q(`SELECT l.*, e.name_ar, e.code FROM leaves l JOIN employees e ON e.id=l.employee_id WHERE 1=1${wl.sql}${roL} ORDER BY l.id DESC LIMIT 200`).all(...wl.params);
  res.json({ rows });
});
r.post('/leaves', requirePerm('leaves', 'create'), (req, res) => {
  const b = req.body || {};
  let empId = b.employee_id;
  if (req.user.role === 'employee') empId = req.user.employee_id; // employees only for themselves
  if (!empId || !b.from_date || !b.to_date) return res.status(400).json({ error: 'missing', message: 'اكتب تاريخ البداية والنهاية' });
  if (!isoDate(b.from_date) || !isoDate(b.to_date)) return res.status(400).json({ error: 'bad_date', message: 'التاريخ مش مفهوم، اكتبه بالشكل 2026-12-31' });
  if (b.to_date < b.from_date) return res.status(400).json({ error: 'bad_range', message: 'تاريخ النهاية لازم يكون بعد البداية أو نفس اليوم' });
  if ((new Date(b.to_date) - new Date(b.from_date)) / 86400000 > 60) return res.status(400).json({ error: 'too_long', message: 'الإجازة أطول من 60 يوم، قسّمها أو كلّم المدير' });
  if (b.type !== undefined && !['annual', 'sick', 'unpaid', 'emergency', 'comp_off'].includes(b.type)) return res.status(400).json({ error: 'bad_type', message: 'نوع الإجازة مش مفهوم، اختار من القايمة' });
  if (badText(b.reason)) return res.status(400).json({ error: 'bad_text', message: 'السبب فيه رموز مش مسموحة أو طويل زيادة' });
  if (!empAccess(req, res, empId)) return;
  if (b.type === 'comp_off') {
    const year = parseInt(String(b.from_date).slice(0, 4), 10);
    const bal = q(`SELECT total, used FROM leave_balances WHERE employee_id=? AND year=? AND type='comp_off'`).get(empId, year);
    const available = (bal ? bal.total - bal.used : 0);
    const pendingDays = q(`SELECT COALESCE(SUM(CAST(julianday(to_date) - julianday(from_date) AS INTEGER) + 1),0) d FROM leaves WHERE employee_id=? AND type='comp_off' AND status='pending'`).get(empId).d;
    const days = Math.round((new Date(b.to_date) - new Date(b.from_date)) / 86400000) + 1;
    if (days > available - pendingDays)
      return res.status(400).json({ error: 'no_comp_balance', message: `رصيد بدل الراحة المتاح ${Math.max(0, available - pendingDays)} يوم — أقل من المطلوب (${days})` });
  }
  const info = q('INSERT INTO leaves (employee_id, type, from_date, to_date, reason) VALUES (?,?,?,?,?)')
    .run(empId, b.type || 'annual', b.from_date, b.to_date, b.reason || '');
  audit(req.user, 'leave_requested', 'leaves', info.lastInsertRowid, '', req.ip);
  res.json({ ok: true, id: info.lastInsertRowid });
});
r.post('/leaves/:id/decide', requirePerm('leaves', 'approve'), (req, res) => {
  const { decision } = req.body || {};
  if (!['approved', 'rejected'].includes(decision)) return res.status(400).json({ error: 'bad_decision' });
  const l = q('SELECT * FROM leaves WHERE id=?').get(req.params.id);
  if (!l) return res.status(404).json({ error: 'not_found' });
  // red-team: a decided leave cannot be decided again (replay deducted the balance twice)
  if (l.status && l.status !== 'pending') return res.status(409).json({ error: 'already_decided', message: 'تم البت في هذا الطلب بالفعل' });
  if (isOwnRecord(req, l.employee_id)) return res.status(403).json(SELF_MSG);
  { const e = q('SELECT branch_id FROM employees WHERE id=?').get(l.employee_id); if (e && !canSeeBranch(req.user, e.branch_id)) return res.status(403).json({ error: 'forbidden' }); }
  db.prepare(`UPDATE leaves SET status=?, decided_by=?, decided_at=datetime('now') WHERE id=?`).run(decision, req.user.username, l.id);
  if (decision === 'approved') {
    // Annual/comp_off leave: weekly rest days and official holidays inside the
    // range do NOT consume balance (they are non-working days anyway).
    let days = Math.round((new Date(l.to_date) - new Date(l.from_date)) / 86400000) + 1;
    if (['annual', 'comp_off'].includes(l.type)) {
      const e2 = q('SELECT weekly_day_off FROM employees WHERE id=?').get(l.employee_id);
      const hols = new Set(q('SELECT date FROM holidays WHERE date BETWEEN ? AND ?').all(l.from_date, l.to_date).map(h => h.date));
      let free = 0;
      for (let d = new Date(l.from_date); d <= new Date(l.to_date); d = new Date(d.getTime() + 86400000)) {
        const ds = d.toISOString().slice(0, 10);
        if (d.getUTCDay() === e2.weekly_day_off || hols.has(ds)) free++; // both are 0=Sunday..6=Saturday
      }
      days = Math.max(0, days - free);
    }
    db.prepare(`INSERT INTO leave_balances (employee_id, year, type, total, used) VALUES (?,?,?,0,?)
      ON CONFLICT(employee_id, year, type) DO UPDATE SET used=used+excluded.used`)
      .run(l.employee_id, parseInt(l.from_date.slice(0, 4), 10), l.type, days);
  }
  audit(req.user, 'leave_' + decision, 'leaves', l.id, '', req.ip);
  res.json({ ok: true });
});

/* ---------------- shift swaps ---------------- */
// helpers
function myEmployee(req, res) {
  if (!req.user) { res.status(401).json({ error: 'unauthorized', message: 'سجّل الدخول الأول' }); return null; }
  if (!req.user.employee_id) { res.status(400).json({ error: 'no_employee', message: 'هذا الحساب غير مرتبط بموظف' }); return null; }
  const e = q('SELECT * FROM employees WHERE id=?').get(req.user.employee_id);
  if (!e) { res.status(404).json({ error: 'not_found' }); return null; }
  return e;
}
function shiftFor(empId, date) {
  const ov = q('SELECT shift_id FROM schedule_overrides WHERE employee_id=? AND date=?').get(empId, date);
  if (ov) return ov.shift_id;
  const es = q('SELECT shift_id FROM employee_shifts WHERE employee_id=? AND weekday=?').get(empId, weekdayOf(date));
  return es ? es.shift_id : null;
}
const SWAP_COLS = `s.*, er.name_ar AS requester_name, er.code AS requester_code, et.name_ar AS target_name, et.code AS target_code`;
const SWAP_JOIN = `FROM shift_swaps s JOIN employees er ON er.id=s.requester_id JOIN employees et ON et.id=s.target_id`;

r.use('/me', (req, res, next) => (req.user ? next() : res.status(401).json({ error: 'login_required', message: 'سجّل دخول الأول' })));
/* v3.50: اسم العرض من الهب — مستقل عن ربط الموظف، عشان حساب زي المالك ملوش سجل موظف */
r.get('/whoami', (req, res) => res.json({ name: (hubName(req.user && req.user.username) || ''), username: (req.user && req.user.username) || '' }));
r.get('/me', (req, res) => {
  // v3.55: حساب من غير ملف موظف بيفتح بملف فاضي بدل 400
  if (req.user && !req.user.employee_id) {
    return res.json({ employee: { id: null, code: '', name_ar: (hubName(req.user.username) || req.user.username || ''), branch_id: null }, no_employee: true,
      hub_name: (hubName(req.user.username) || ''), username: req.user.username || '', role: req.user.role || '', branch: '',
      swaps: [], recent: [], balances: [], leaves: [], advances: [], adjustments: [], payslips: [], schedule: [], fix_requests: [] });
  }
  const e = myEmployee(req, res); if (!e) return;
  delete e.kiosk_pin_hash;
  delete e.national_id; // never shown in self-service demo view
  const swaps = q(`SELECT ${SWAP_COLS} ${SWAP_JOIN} WHERE s.requester_id=? OR s.target_id=? ORDER BY s.id DESC LIMIT 20`).all(e.id, e.id);
  const recent = q(`SELECT date, first_in, last_out, worked_min, late_min, ot_min, status FROM attendance_daily WHERE employee_id=? ORDER BY date DESC LIMIT 14`).all(e.id);
  const balances = q(`SELECT * FROM leave_balances WHERE employee_id=?`).all(e.id);
  const leaves = q(`SELECT type, from_date, to_date, status, reason FROM leaves WHERE employee_id=? ORDER BY id DESC LIMIT 10`).all(e.id);
  const advances = q(`SELECT amount, reason, date, status FROM advances WHERE employee_id=? ORDER BY id DESC LIMIT 10`).all(e.id);
  const adjustments = q(`SELECT kind, amount, month, reason FROM adjustments WHERE employee_id=? ORDER BY id DESC LIMIT 10`).all(e.id);
  const schedule = q(`SELECT es.weekday, s.name_ar, s.start_time, s.end_time FROM employee_shifts es JOIN shifts s ON s.id=es.shift_id WHERE es.employee_id=? ORDER BY es.weekday`).all(e.id);
  const payslips = q(`SELECT i.*, r.month FROM payroll_items i JOIN payroll_runs r ON r.id=i.run_id WHERE i.employee_id=? AND r.status='final' ORDER BY r.month DESC LIMIT 6`).all(e.id);
  const fixRequests = q('SELECT * FROM fix_requests WHERE employee_id=? ORDER BY id DESC LIMIT 10').all(e.id);
  const branch = q('SELECT name_ar FROM branches WHERE id=?').get(e.branch_id);
  res.json({ employee: e, hub_name: (hubName(req.user && req.user.username) || ''), branch: branch ? branch.name_ar : '', swaps, recent, balances, leaves, advances, adjustments, payslips, schedule, fix_requests: fixRequests });
});

r.get('/me/colleagues', (req, res) => {
  const e = myEmployee(req, res); if (!e) return;
  res.json({ employees: q(`SELECT id, name_ar, code, branch_id FROM employees WHERE status='active' AND id<>? AND branch_id IS ? ORDER BY name_ar`).all(e.id, e.branch_id === undefined ? null : e.branch_id) });
});

r.get('/me/shift-swaps', (req, res) => {
  const e = myEmployee(req, res); if (!e) return;
  res.json({ swaps: q(`SELECT ${SWAP_COLS} ${SWAP_JOIN} WHERE s.requester_id=? OR s.target_id=? ORDER BY s.id DESC LIMIT 50`).all(e.id, e.id) });
});

r.post('/me/shift-swaps', (req, res) => {
  const e = myEmployee(req, res); if (!e) return;
  const { target_id, date, reason } = req.body || {};
  const t = q('SELECT * FROM employees WHERE id=?').get(+target_id || 0);
  if (!t || t.status !== 'active' || t.branch_id !== e.branch_id) return res.status(404).json({ error: 'not_found', message: 'الزميل غير موجود' }); // swaps are between colleagues of the same branch
  const open = q(`SELECT requester_id, target_id, date FROM shift_swaps WHERE status IN ('pending_peer','pending_manager')`).all();
  const v = S.validateSwapRequest({
    requesterId: e.id, targetId: t.id, date, today: todayCairo(),
    requesterShiftId: shiftFor(e.id, date), targetShiftId: shiftFor(t.id, date), openSwaps: open,
  });
  if (!v.ok) return res.status(400).json({ error: v.error, message: v.message });
  const info = q('INSERT INTO shift_swaps (requester_id, target_id, date, reason) VALUES (?,?,?,?)')
    .run(e.id, t.id, date, String(reason || '').slice(0, 200));
  audit(req.user, 'swap_requested', 'shift_swaps', info.lastInsertRowid, `date ${date} target ${t.code}`, req.ip);
  res.json({ ok: true, id: info.lastInsertRowid });
});

r.post('/me/shift-swaps/:id/peer', (req, res) => {
  const e = myEmployee(req, res); if (!e) return;
  const s = q('SELECT * FROM shift_swaps WHERE id=?').get(req.params.id);
  if (!s || s.target_id !== e.id) return res.status(404).json({ error: 'not_found' });
  if (s.status !== 'pending_peer') return res.status(400).json({ error: 'bad_state', message: 'الطلب ليس بانتظار ردك' });
  const accept = (req.body || {}).action === 'accept';
  q(`UPDATE shift_swaps SET status=?, peer_decided_at=datetime('now') WHERE id=?`).run(accept ? 'pending_manager' : 'declined', s.id);
  audit(req.user, accept ? 'swap_peer_accepted' : 'swap_peer_declined', 'shift_swaps', s.id, '', req.ip);
  res.json({ ok: true });
});

r.post('/me/shift-swaps/:id/cancel', (req, res) => {
  const e = myEmployee(req, res); if (!e) return;
  const s = q('SELECT * FROM shift_swaps WHERE id=?').get(req.params.id);
  if (!s || s.requester_id !== e.id) return res.status(404).json({ error: 'not_found' });
  if (!['pending_peer', 'pending_manager'].includes(s.status)) return res.status(400).json({ error: 'bad_state', message: 'لا يمكن إلغاء الطلب الآن' });
  q(`UPDATE shift_swaps SET status='cancelled' WHERE id=?`).run(s.id);
  audit(req.user, 'swap_cancelled', 'shift_swaps', s.id, '', req.ip);
  res.json({ ok: true });
});

r.get('/shift-swaps', requirePerm('swaps', 'view'), (req, res) => {
  const scope = branchScope(req);
  if (req.user.role === 'employee') {
    const me = Number(req.user.employee_id) || -1;
    return res.json({ swaps: q(`SELECT ${SWAP_COLS} ${SWAP_JOIN} WHERE s.requester_id=? OR s.target_id=? ORDER BY s.id DESC LIMIT 100`).all(me, me) });
  }
  const ids = scopeIds(scope), ph = ids ? ids.map(() => '?').join(',') : '';
  const rows = ids
    ? q(`SELECT ${SWAP_COLS} ${SWAP_JOIN} WHERE er.branch_id IN (${ph}) OR et.branch_id IN (${ph}) ORDER BY CASE WHEN s.status='pending_manager' THEN 0 ELSE 1 END, s.id DESC LIMIT 100`).all(...ids, ...ids)
    : q(`SELECT ${SWAP_COLS} ${SWAP_JOIN} ORDER BY CASE WHEN s.status='pending_manager' THEN 0 ELSE 1 END, s.id DESC LIMIT 100`).all();
  res.json({ swaps: rows });
});

r.post('/shift-swaps/:id/decide', requirePerm('swaps', 'approve'), (req, res) => {
  const s = q('SELECT * FROM shift_swaps WHERE id=?').get(req.params.id);
  if (!s) return res.status(404).json({ error: 'not_found' });
  if (s.status !== 'pending_manager') return res.status(400).json({ error: 'bad_state', message: 'الطلب ليس بانتظار اعتماد المدير' });
  if (isOwnRecord(req, s.requester_id) || isOwnRecord(req, s.target_id)) return res.status(403).json(SELF_MSG);
  const decision = (req.body || {}).decision;
  if (!['approved', 'rejected'].includes(decision)) return res.status(400).json({ error: 'bad_decision' });
  const req_emp = q('SELECT * FROM employees WHERE id=?').get(s.requester_id);
  const tgt_emp = q('SELECT * FROM employees WHERE id=?').get(s.target_id);
  if (!canSeeBranch(req.user, req_emp.branch_id) && !canSeeBranch(req.user, tgt_emp.branch_id))
    return res.status(403).json({ error: 'forbidden' });
  const note = String((req.body || {}).note || '').slice(0, 200);
  q('BEGIN IMMEDIATE').run();
  try {
    if (decision === 'approved') {
      const rows = S.swapOverrideRows({
        requesterId: s.requester_id, targetId: s.target_id, date: s.date,
        requesterShiftId: shiftFor(s.requester_id, s.date), targetShiftId: shiftFor(s.target_id, s.date),
      });
      const ins = q(`INSERT INTO schedule_overrides (employee_id, date, shift_id, reason, source) VALUES (?,?,?,?,?)
        ON CONFLICT(employee_id, date) DO UPDATE SET shift_id=excluded.shift_id, reason=excluded.reason, source=excluded.source`);
      for (const row of rows) ins.run(row.employee_id, row.date, row.shift_id, `تبديل وردية #${s.id}`, row.source);
    }
    q(`UPDATE shift_swaps SET status=?, decided_by=?, decided_at=datetime('now'), note=? WHERE id=?`)
      .run(decision, req.user.username, note, s.id);
    q('COMMIT').run();
  } catch (e) { q('ROLLBACK').run(); throw e; }
  if (decision === 'approved') recompute(s.date); // whole-date recompute picks up both override rows
  audit(req.user, 'swap_' + decision, 'shift_swaps', s.id, `date ${s.date}`, req.ip);
  res.json({ ok: true });
});

/* ---------------- advances & adjustments ---------------- */
r.get('/advances', requirePerm('advances', 'view'), (req, res) => {
  const scope = branchScope(req);
  const wa = scopeIn(scope, 'e.branch_id');
  const adv = q(`SELECT a.*, e.name_ar, e.code FROM advances a JOIN employees e ON e.id=a.employee_id WHERE 1=1${wa.sql} ORDER BY a.id DESC LIMIT 200`).all(...wa.params);
  const adj = q(`SELECT a.*, e.name_ar, e.code FROM adjustments a JOIN employees e ON e.id=a.employee_id WHERE 1=1${wa.sql} ORDER BY a.id DESC LIMIT 200`).all(...wa.params);
  res.json({ advances: adv, adjustments: adj });
});

/* ---- input validation helpers (plain Arabic messages) ---- */
const isoDate = (v) => { if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v || ''))) return false; const d = new Date(v + 'T00:00:00Z'); return !isNaN(d) && d.toISOString().slice(0, 10) === v; };
const badText = (v, max = 300) => v != null && v !== '' && (typeof v !== 'string' || v.length > max || /[<>]/.test(v));
const money2 = (v, max = 1000000) => { const n = Number(v); return Number.isFinite(n) && n > 0 && n <= max && Math.abs(n * 100 - Math.round(n * 100)) < 1e-6 ? n : null; };
// Nobody approves or edits money, leave or attendance about themselves: a manager whose account is linked to an employee record needs someone else (the owner) for their own rows.
const SELF_MSG = { error: 'self_action', message: 'مينفعش تعتمد أو تعدّل حاجة تخص نفسك، اطلب من المالك' };
function isOwnRecord(req, empId) { return !!req.user && !!req.user.employee_id && Number(req.user.employee_id) === Number(empId) && !['owner', 'admin'].includes(req.user.role); }
function empAccess(req, res, empId) {
  if (isOwnRecord(req, empId)) { res.status(403).json(SELF_MSG); return null; }
  const e = q('SELECT id, branch_id FROM employees WHERE id=?').get(Number(empId));
  if (!e) { res.status(400).json({ error: 'no_employee', message: 'الموظف مش موجود، اختاره من القايمة' }); return null; }
  if (!canSeeBranch(req.user, e.branch_id)) { res.status(403).json({ error: 'forbidden', message: 'ده موظف في فرع تاني، مش من صلاحيتك' }); return null; }
  return e;
}
r.post('/advances', requirePerm('advances', 'create'), (req, res) => {
  const b = req.body || {};
  if (!empAccess(req, res, b.employee_id)) return;
  const amt = money2(b.amount);
  if (amt === null) return res.status(400).json({ error: 'bad_amount', message: 'المبلغ لازم يكون رقم أكبر من صفر (بحد أقصى مليون وقرشين بس)' });
  // Any amount, any number of months: HR gives the installment, or the number of months (installment = amount / months, rounded up to the piaster).
  let inst = b.installment === undefined || b.installment === '' || b.installment === null ? 0 : Number(b.installment);
  let months = b.months === undefined || b.months === '' || b.months === null ? null : Number(b.months);
  if (months !== null && (!Number.isInteger(months) || months < 1 || months > 120)) return res.status(400).json({ error: 'bad_months', message: 'عدد الشهور لازم يكون رقم صحيح من 1 لحد 120' });
  if (months !== null && !inst) inst = Math.ceil(amt / months * 100) / 100;
  if (!Number.isFinite(inst) || inst < 0 || inst > amt) return res.status(400).json({ error: 'bad_installment', message: 'القسط لازم يكون من صفر لحد قيمة السلفة' });
  if (months === null && inst > 0) months = Math.ceil(amt / inst - 1e-9);
  if (b.date && !isoDate(b.date)) return res.status(400).json({ error: 'bad_date', message: 'التاريخ مش مفهوم، اكتبه بالشكل 2026-12-31' });
  if (badText(b.reason)) return res.status(400).json({ error: 'bad_text', message: 'السبب فيه رموز مش مسموحة أو طويل زيادة' });
  const info = q('INSERT INTO advances (employee_id, amount, date, reason, installment, remaining, months) VALUES (?,?,?,?,?,?,?)')
    .run(Number(b.employee_id), amt, b.date || todayCairo(), b.reason || '', inst, amt, months);
  audit(req.user, 'advance_created', 'advances', info.lastInsertRowid, String(amt), req.ip);
  try { pushAdvanceEvents(); } catch { /* ledger feed is best effort */ }
  res.json({ ok: true, id: info.lastInsertRowid });
});
/* ---- advance detail, monthly override, early payoff (Nov 29, requested via Main relay; see APP-NOTES) ---- */
const r2m = (x) => Math.round(x * 100) / 100;
function advAccess(req, res, id) {
  const a = q('SELECT a.*, e.name_ar, e.code, e.branch_id FROM advances a JOIN employees e ON e.id=a.employee_id WHERE a.id=?').get(Number(id));
  if (!a) { res.status(404).json({ error: 'not_found', message: 'السلفة مش موجودة' }); return null; }
  if (!canSeeBranch(req.user, a.branch_id)) { res.status(403).json({ error: 'forbidden', message: 'دي سلفة موظف في فرع تاني' }); return null; }
  return a;
}
const advMonthFinal = (m) => !!q(`SELECT 1 FROM payroll_runs WHERE month=? AND status='final'`).get(m);
function advSchedule(a) {
  const rem = a.remaining != null ? a.remaining : a.amount;
  const ovs = Object.fromEntries(q('SELECT month, amount FROM advance_overrides WHERE advance_id=?').all(a.id).map(o => [o.month, o.amount]));
  const rows = []; let left = rem; let [y, m] = todayCairo().slice(0, 7).split('-').map(Number);
  // the current month counts only while its run is not final
  if (advMonthFinal(`${y}-${String(m).padStart(2, '0')}`)) { m++; if (m > 12) { m = 1; y++; } }
  for (let i = 0; i < 240 && left > 0.004; i++) {
    const key = `${y}-${String(m).padStart(2, '0')}`;
    const planned = key in ovs ? ovs[key] : (a.installment > 0 ? a.installment : left);
    const due = r2m(Math.min(left, planned)); rows.push({ month: key, amount: due, override: key in ovs }); left = r2m(left - due);
    if (rows.length >= 36) break;
    m++; if (m > 12) { m = 1; y++; }
  }
  return { rows, left_after: left };
}
r.get('/advances/:id', requirePerm('advances', 'view'), (req, res) => {
  const a = advAccess(req, res, req.params.id); if (!a) return;
  const payments = q('SELECT amount, kind, month, date, note FROM advance_payments WHERE advance_id=? ORDER BY id').all(a.id);
  res.json({ advance: { ...a, remaining: a.remaining != null ? a.remaining : a.amount, paid: r2m(a.amount - (a.remaining != null ? a.remaining : a.amount)) }, payments, schedule: a.status === 'open' ? advSchedule(a) : { rows: [], left_after: 0 } });
});
// change the default plan: new monthly installment (or number of months) for what is left
r.post('/advances/:id/plan', requirePerm('advances', 'edit'), (req, res) => {
  const a = advAccess(req, res, req.params.id); if (!a) return;
  if (a.status !== 'open') return res.status(409).json({ error: 'closed', message: 'السلفة دي اتسددت خلاص' });
  const b = req.body || {}; const rem = a.remaining != null ? a.remaining : a.amount;
  let inst = b.installment === undefined || b.installment === '' || b.installment === null ? null : Number(b.installment);
  const months = b.months === undefined || b.months === '' || b.months === null ? null : Number(b.months);
  if (months !== null) { if (!Number.isInteger(months) || months < 1 || months > 120) return res.status(400).json({ error: 'bad_months', message: 'عدد الشهور لازم يكون رقم صحيح من 1 لحد 120' }); inst = Math.ceil(rem / months * 100) / 100; }
  if (inst === null || !Number.isFinite(inst) || inst <= 0 || inst > rem) return res.status(400).json({ error: 'bad_installment', message: 'القسط لازم يكون أكبر من صفر ومايزيدش عن المتبقي' });
  q('UPDATE advances SET installment=?, months=? WHERE id=?').run(inst, Math.ceil(rem / inst - 1e-9), a.id);
  audit(req.user, 'advance_plan_changed', 'advances', a.id, `installment ${a.installment} -> ${inst}`, req.ip);
  res.json({ ok: true, installment: inst });
});
// HR decides how much to deduct in one payroll month (0 = skip that month)
r.post('/advances/:id/override', requirePerm('advances', 'edit'), (req, res) => {
  const a = advAccess(req, res, req.params.id); if (!a) return;
  if (a.status !== 'open') return res.status(409).json({ error: 'closed', message: 'السلفة دي اتسددت خلاص' });
  const b = req.body || {}; const rem = a.remaining != null ? a.remaining : a.amount;
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(b.month || ''))) return res.status(400).json({ error: 'bad_month', message: 'الشهر مش مفهوم، اكتبه بالشكل 2026-12' });
  if (advMonthFinal(b.month)) return res.status(409).json({ error: 'month_final', message: 'مرتب الشهر ده اتقفل، مينفعش يتعدل' });
  const amt = Number(b.amount);
  if (b.amount === '' || b.amount === null || !Number.isFinite(amt) || amt < 0 || amt > rem + 1e-9 || Math.abs(amt * 100 - Math.round(amt * 100)) > 1e-6)
    return res.status(400).json({ error: 'bad_amount', message: 'المبلغ لازم يكون من صفر لحد المتبقي (' + rem + ')' });
  q('INSERT INTO advance_overrides (advance_id, month, amount, set_by) VALUES (?,?,?,?) ON CONFLICT(advance_id, month) DO UPDATE SET amount=excluded.amount, set_by=excluded.set_by').run(a.id, b.month, amt, req.user.id);
  audit(req.user, 'advance_override', 'advances', a.id, `${b.month} -> ${amt}`, req.ip);
  res.json({ ok: true });
});
r.delete('/advances/:id/override/:month', requirePerm('advances', 'edit'), (req, res) => {
  const a = advAccess(req, res, req.params.id); if (!a) return;
  if (advMonthFinal(req.params.month)) return res.status(409).json({ error: 'month_final', message: 'مرتب الشهر ده اتقفل، مينفعش يتعدل' });
  q('DELETE FROM advance_overrides WHERE advance_id=? AND month=?').run(a.id, req.params.month);
  audit(req.user, 'advance_override_removed', 'advances', a.id, req.params.month, req.ip);
  res.json({ ok: true });
});
// Early payoff: the employee hands HR cash (all or part of the balance). It reduces the balance now and is on the history.
r.post('/advances/:id/payoff', requirePerm('advances', 'edit'), (req, res) => {
  const a = advAccess(req, res, req.params.id); if (!a) return;
  if (a.status !== 'open') return res.status(409).json({ error: 'closed', message: 'السلفة دي اتسددت خلاص' });
  const b = req.body || {}; const rem = a.remaining != null ? a.remaining : a.amount;
  const amt = b.all === true ? rem : Number(b.amount);
  if (!Number.isFinite(amt) || amt <= 0 || amt > rem + 1e-9 || Math.abs(amt * 100 - Math.round(amt * 100)) > 1e-6)
    return res.status(400).json({ error: 'bad_amount', message: 'المبلغ لازم يكون أكبر من صفر ومايزيدش عن المتبقي (' + rem + ')' });
  if (badText(b.note)) return res.status(400).json({ error: 'bad_text', message: 'الملاحظة فيها رموز مش مسموحة أو طويلة زيادة' });
  const left = r2m(rem - amt);
  q(`UPDATE advances SET remaining=?, status=? WHERE id=? AND status='open'`).run(left, left <= 0 ? 'deducted' : 'open', a.id);
  q(`INSERT INTO advance_payments (advance_id, amount, kind, month, note, by_user) VALUES (?,?,'cash',?,?,?)`).run(a.id, amt, todayCairo().slice(0, 7), b.note || '', req.user.id);
  audit(req.user, 'advance_payoff', 'advances', a.id, `${amt} cash, left ${left}`, req.ip);
  try { pushAdvanceEvents(); } catch { /* ledger feed is best effort */ }
  res.json({ ok: true, remaining: left, closed: left <= 0 });
});
r.post('/adjustments', requirePerm('advances', 'create'), (req, res) => {
  const b = req.body || {};
  if (!['bonus', 'penalty'].includes(b.kind)) return res.status(400).json({ error: 'bad_kind' });
  if (!empAccess(req, res, b.employee_id)) return;
  const amt = money2(b.amount, 100000);
  if (amt === null) return res.status(400).json({ error: 'bad_amount', message: 'المبلغ لازم يكون رقم أكبر من صفر' });
  if (b.month && !/^\d{4}-(0[1-9]|1[0-2])$/.test(String(b.month))) return res.status(400).json({ error: 'bad_month', message: 'الشهر مش مفهوم، اكتبه بالشكل 2026-12' });
  if (badText(b.reason)) return res.status(400).json({ error: 'bad_text', message: 'السبب فيه رموز مش مسموحة أو طويل زيادة' });
  const info = q('INSERT INTO adjustments (employee_id, kind, amount, month, reason) VALUES (?,?,?,?,?)')
    .run(Number(b.employee_id), b.kind, amt, b.month || todayCairo().slice(0, 7), b.reason || '');
  audit(req.user, 'adjustment_created', 'adjustments', info.lastInsertRowid, `${b.kind} ${b.amount}`, req.ip);
  res.json({ ok: true, id: info.lastInsertRowid });
});

/* ---------------- tips (الإكراميات) ---------------- */
// Owner/admin only by default (general_manager: view+export). Method choice, points and weights are edit-gated and audited.
const TIPS = require('./tips');
const TIPS_METHOD_AR = { hours: 'على ساعات العمل', roles: 'على الأدوار', equal: 'بالتساوي', points: 'بالنقاط' };

r.get('/tips/points', requirePerm('tips', 'view'), (req, res) => {
  const scope = branchScope(req);
  const rows = q(`SELECT e.id, e.code, e.name_ar, b.name_ar AS branch, coalesce(p.points, 1) AS points, p.updated_by, p.updated_at
    FROM employees e LEFT JOIN branches b ON b.id=e.branch_id LEFT JOIN tip_points p ON p.employee_id=e.id
    WHERE e.status='active' ${scopeIn(scope, 'e.branch_id').sql} ORDER BY e.code`).all(...scopeIn(scope, 'e.branch_id').params);
  res.json({ employees: rows });
});
r.put('/tips/points', requirePerm('tips', 'edit'), (req, res) => {
  const b = req.body || {}, eid = parseInt(b.employee_id, 10), p = Number(b.points);
  if (!Number.isFinite(p) || p < 0 || p > 10000) return res.status(400).json({ error: 'bad_points', message: 'النقاط لازم تكون رقم بين 0 و 10000 (كسور مسموحة)' });
  if (!q('SELECT id FROM employees WHERE id=?').get(eid)) return res.status(404).json({ error: 'not_found', message: 'الموظف مش موجود' });
  const pts = Math.round(p * 10000) / 10000;
  db.prepare(`INSERT INTO tip_points (employee_id, points, updated_by, updated_at) VALUES (?,?,?,datetime('now'))
    ON CONFLICT(employee_id) DO UPDATE SET points=excluded.points, updated_by=excluded.updated_by, updated_at=excluded.updated_at`).run(eid, pts, req.user.username);
  audit(req.user, 'tip_points_updated', 'employees', eid, 'points=' + pts, req.ip);
  res.json({ ok: true, points: pts });
});
r.get('/tips/role-weights', requirePerm('tips', 'view'), (req, res) => {
  const saved = new Map(q('SELECT role, weight FROM tip_role_weights').all().map(r => [r.role, r.weight]));
  const roles = q(`SELECT DISTINCT platform_role AS role FROM employees WHERE status='active' ORDER BY role`).all().map(r => r.role || 'employee');
  for (const role of saved.keys()) if (!roles.includes(role)) roles.push(role);
  res.json({ weights: roles.map(role => ({ role, weight: saved.has(role) ? saved.get(role) : 1 })) });
});
r.put('/tips/role-weights', requirePerm('tips', 'edit'), (req, res) => {
  const b = req.body || {}, role = String(b.role || ''), w = Number(b.weight);
  if (!/^[a-z_]{2,40}$/.test(role)) return res.status(400).json({ error: 'bad_role' });
  if (!Number.isFinite(w) || w < 0 || w > 10000) return res.status(400).json({ error: 'bad_weight', message: 'الوزن لازم يكون رقم بين 0 و 10000' });
  db.prepare('INSERT INTO tip_role_weights (role, weight) VALUES (?,?) ON CONFLICT(role) DO UPDATE SET weight=excluded.weight').run(role, Math.round(w * 10000) / 10000);
  audit(req.user, 'tip_role_weight_updated', 'tip_role_weights', role, 'weight=' + w, req.ip);
  res.json({ ok: true });
});
r.get('/tips/runs', requirePerm('tips', 'view'), (req, res) => {
  const scope = branchScope(req);
  const runs = q(`SELECT r.*, (SELECT count(*) FROM tip_run_items i WHERE i.run_id=r.id) AS employees,
    (SELECT coalesce(sum(i.share_piasters),0) FROM tip_run_items i WHERE i.run_id=r.id) AS distributed
    FROM tip_runs r WHERE 1=1${scopeIn(scope, 'r.branch_id').sql} ORDER BY r.month DESC, r.id DESC`).all(...scopeIn(scope, 'r.branch_id').params)
    .map(r0 => ({ ...r0, method_ar: TIPS_METHOD_AR[r0.method] || r0.method, branch_name: r0.branch_id ? (q('SELECT name_ar FROM branches WHERE id=?').get(r0.branch_id) || {}).name_ar || '' : 'كل الفروع' }));
  res.json({ runs });
});
r.post('/tips/preview', requirePerm('tips', 'view'), (req, res) => {
  const { month, method } = req.body || {}, branchId = parseInt(req.body.branch_id || '0', 10) || 0;
  if (!/^\d{4}-\d{2}$/.test(month || '')) return res.status(400).json({ error: 'bad_month', message: 'حدد الشهر' });
  if (!TIPS.METHODS.includes(method)) return res.status(400).json({ error: 'bad_method', message: 'اختار طريقة توزيع صحيحة' });
  const total = TIPS.parsePiasters(req.body.total);
  if (total === null || total <= 0) return res.status(400).json({ error: 'bad_total', message: 'اكتب إجمالي إكراميات صحيح (بالجنيه، حد أقصى خانتين للقروش)' });
  const scope = branchScope(req);
  if (scope && !scope.includes(branchId)) return res.status(403).json({ error: 'forbidden', message: 'ده خارج فرعك' });
  const out = TIPS.preview(db, month, branchId, method, total);
  if (out.error === 'no_employees') return res.status(400).json({ error: out.error, message: 'مفيش موظفين نشطين في النطاق ده' });
  if (out.error === 'no_basis') return res.status(400).json({ error: out.error, message: 'مفيش أساس للتوزيع (مثلًا مفيش حضور مسجل في الشهر ده لطريقة الساعات)' });
  res.json({ month, branch_id: branchId, method, method_ar: TIPS_METHOD_AR[method], total_piasters: total, distributed: out.distributed, items: out.items });
});
r.post('/tips/runs', requirePerm('tips', 'create'), (req, res) => {
  const { month, method } = req.body || {}, branchId = parseInt(req.body.branch_id || '0', 10) || 0;
  if (!/^\d{4}-\d{2}$/.test(month || '')) return res.status(400).json({ error: 'bad_month', message: 'حدد الشهر' });
  if (!TIPS.METHODS.includes(method)) return res.status(400).json({ error: 'bad_method', message: 'اختار طريقة توزيع صحيحة' });
  const total = TIPS.parsePiasters(req.body.total);
  if (total === null || total <= 0) return res.status(400).json({ error: 'bad_total', message: 'اكتب إجمالي إكراميات صحيح (بالجنيه، حد أقصى خانتين للقروش)' });
  const scope = branchScope(req);
  if (scope && !scope.includes(branchId)) return res.status(403).json({ error: 'forbidden', message: 'ده خارج فرعك' });
  if (branchId && !q('SELECT id FROM branches WHERE id=?').get(branchId)) return res.status(404).json({ error: 'not_found', message: 'الفرع مش موجود' });
  const out = TIPS.preview(db, month, branchId, method, total);
  if (out.error === 'no_employees') return res.status(400).json({ error: out.error, message: 'مفيش موظفين نشطين في النطاق ده' });
  if (out.error === 'no_basis') return res.status(400).json({ error: out.error, message: 'مفيش أساس للتوزيع (مثلًا مفيش حضور مسجل في الشهر ده لطريقة الساعات)' });
  let runId;
  db.exec('BEGIN IMMEDIATE');
  try {
    const info = db.prepare('INSERT INTO tip_runs (month, branch_id, method, total_piasters, note, created_by) VALUES (?,?,?,?,?,?)')
      .run(month, branchId, method, total, String(req.body.note || '').slice(0, 200), req.user.username);
    const ins = db.prepare('INSERT INTO tip_run_items (run_id, employee_id, code, name, branch, basis, share_piasters) VALUES (?,?,?,?,?,?,?)');
    for (const it of out.items) ins.run(info.lastInsertRowid, it.employee_id, it.code, it.name, it.branch, it.basis, it.share_piasters);
    db.exec('COMMIT');
    runId = info.lastInsertRowid;
  } catch (e) {
    db.exec('ROLLBACK');
    if (String(e.message).includes('UNIQUE')) return res.status(409).json({ error: 'exists', message: 'اتعمل توزيع للشهر ده في النطاق ده قبل كده' });
    throw e;
  }
  audit(req.user, 'tips_run_created', 'tip_runs', runId, `${month} ${method} ${ (total / 100).toFixed(2) } EGP over ${out.items.length}`, req.ip);
  res.json({ ok: true, run_id: runId, employees: out.items.length, distributed: out.distributed });
});
r.get('/tips/runs/:id', requirePerm('tips', 'view'), (req, res) => {
  const run = q('SELECT * FROM tip_runs WHERE id=?').get(req.params.id);
  if (!run) return res.status(404).json({ error: 'not_found' });
  const scope = branchScope(req);
  if (!inScope(scope, run.branch_id)) return res.status(403).json({ error: 'forbidden', message: 'ده كشف لكل الفروع أو لفرع تاني، مش من نطاقك' });
  const items = q('SELECT * FROM tip_run_items WHERE run_id=? ORDER BY share_piasters DESC, code').all(run.id);
  res.json({ run: { ...run, method_ar: TIPS_METHOD_AR[run.method] || run.method, branch_name: run.branch_id ? (q('SELECT name_ar FROM branches WHERE id=?').get(run.branch_id) || {}).name_ar || '' : 'كل الفروع' }, items });
});
r.get('/tips/runs/:id/csv', requirePerm('tips', 'export'), (req, res) => {
  const run = q('SELECT * FROM tip_runs WHERE id=?').get(req.params.id);
  if (!run) return res.status(404).json({ error: 'not_found' });
  const scope = branchScope(req);
  if (!inScope(scope, run.branch_id)) return res.status(403).json({ error: 'forbidden', message: 'ده كشف لكل الفروع أو لفرع تاني، مش من نطاقك' });
  const items = q('SELECT * FROM tip_run_items WHERE run_id=? ORDER BY share_piasters DESC, code').all(run.id);
  const safe = (v) => { const s = String(v == null ? '' : v); return /^[=+@]/.test(s) || /^-\D/.test(s) ? "'" + s : s; }; // CSV formula neutralization, same rule as payroll exports
  const rows = [['الكود', 'الاسم', 'الفرع', 'الأساس', 'النصيب (جنيه)']];
  for (const i of items) rows.push([safe(i.code), safe(i.name), safe(i.branch), i.basis, (i.share_piasters / 100).toFixed(2)]);
  audit(req.user, 'tips_exported', 'tip_runs', run.id, run.month, req.ip);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="tips-${run.month}.csv"`);
  res.send(csv(rows));
});

/* ---------------- payroll ---------------- */
r.get('/payroll/settings', requirePerm('payroll', 'view'), (req, res) => {
  res.json({ settings: q("SELECT * FROM payroll_settings WHERE key != 'prorate_default_v084'").all() });
});
// v0.85: استثناء لمفتاح واحد بس — «الإدارة العليا» (general_manager) يقدر يغيّر prorate_partial_month من غير صلاحية «الإعدادات» الكاملة.
function settingsEditOrProrateException(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'login_required', message: 'سجّل الدخول أولًا' });
  if (can(req.user, 'settings', 'edit')) return next();
  const keys = Object.keys(req.body || {});
  if (PRORATE_ONLY_ROLES.includes(req.user.role) && keys.length === 1 && keys[0] === 'prorate_partial_month' && ['0', '1'].includes(String(req.body.prorate_partial_month))) return next();
  return res.status(403).json({ error: 'forbidden', message: 'مش عندك صلاحية لهذه الشاشة أو الإجراء' });
}
r.put('/payroll/settings', settingsEditOrProrateException, (req, res) => {
  const { OPS_LIMITS } = require('./payroll');
  // v0.86: the operating limits are checked against their floors before anything is saved (a refused value changes nothing at all)
  const bad = Object.entries(req.body || {}).filter(([k, v]) => OPS_LIMITS[k] && !(Number.isFinite(Number(v)) && String(v).trim() !== '' && Number(v) >= OPS_LIMITS[k][0] && Number(v) <= OPS_LIMITS[k][1])).map(([k]) => k);
  if (bad.length) return res.status(400).json({ error: 'bad_setting', keys: bad, message: 'قيمة برا الحدود المسموحة: ' + bad.join('، ') });
  const before = {}; for (const k of Object.keys(req.body || {})) { const row = db.prepare('SELECT value FROM payroll_settings WHERE key=?').get(k); if (row) before[k] = row.value; }
  for (const [k, v] of Object.entries(req.body || {}))
    db.prepare('UPDATE payroll_settings SET value=? WHERE key=?').run(String(v), k);
  audit(req.user, 'payroll_settings_updated', 'payroll_settings', '', Object.keys(req.body).map(k => k in before ? `${k}: ${before[k]} -> ${req.body[k]}` : k).join(' | '), req.ip);
  res.json({ ok: true });
});
r.get('/payroll/runs', requirePerm('payroll', 'view'), (req, res) => {
  // totals are counted only over the employees this user may see (a branch user never gets other branches' amounts)
  const wp = scopeIn(branchScope(req), 'e.branch_id'), br = wp.sql;
  const runs = q('SELECT * FROM payroll_runs ORDER BY month DESC').all().map(r => {
    const roE = req.query.real === '1' ? ' AND coalesce(e.demo,0)=0' : '';
    const t = q(`SELECT count(*) n, coalesce(sum(i.net),0) net FROM payroll_items i JOIN employees e ON e.id=i.employee_id WHERE i.run_id=?${br}${roE}`).get(r.id, ...wp.params);
    return { ...r, employees: t.n, total_net: Math.round(t.net * 100) / 100 };
  });
  res.json({ runs });
});
r.post('/payroll/run', requirePerm('payroll', 'create'), (req, res) => {
  const { month, branch_id } = req.body || {};
  if (!/^\d{4}-\d{2}$/.test(month || '')) return res.status(400).json({ error: 'bad_month' });
  const ids = branchScope(req), asked = parseInt(branch_id, 10) || 0;
  if (ids && asked && !ids.includes(asked)) return res.status(403).json({ error: 'forbidden', message: 'ده خارج فرعك' });
  const out = buildRun(month, ids ? (asked || ids[0] || null) : (asked || null), req.user.username); // one payroll run per branch
  if (out.error) return res.status(409).json({ error: out.error, message: 'هذا الشهر معتمد بالفعل' });
  audit(req.user, 'payroll_run_built', 'payroll_runs', out.run_id, month, req.ip);
  res.json(out);
});
r.get('/payroll/runs/:id', requirePerm('payroll', 'view'), (req, res) => {
  const run = q('SELECT * FROM payroll_runs WHERE id=?').get(req.params.id);
  if (!run) return res.status(404).json({ error: 'not_found' });
  const scope = branchScope(req);
  let items = q('SELECT * FROM payroll_items WHERE run_id=?' + (req.query.real === '1' ? ' AND EXISTS (SELECT 1 FROM employees e WHERE e.id=payroll_items.employee_id AND coalesce(e.demo,0)=0)' : '') + ' ORDER BY branch, code').all(run.id);
  if (scope) {
    const names = new Set(scope.map(id => (q('SELECT name_ar FROM branches WHERE id=?').get(id) || {}).name_ar).filter(Boolean));
    items = items.filter(i => names.has(i.branch));
  }
  res.json({ run, items });
});
r.get('/payroll/runs/:id/csv', requirePerm('payroll', 'export'), (req, res) => {
  const run = q('SELECT * FROM payroll_runs WHERE id=?').get(req.params.id);
  if (!run) return res.status(404).json({ error: 'not_found' });
  let items = q('SELECT * FROM payroll_items WHERE run_id=?' + (req.query.real === '1' ? ' AND EXISTS (SELECT 1 FROM employees e WHERE e.id=payroll_items.employee_id AND coalesce(e.demo,0)=0)' : '') + ' ORDER BY branch, code').all(run.id);
  const scopeCsv = branchScope(req); // a branch-bound user exports only own-branch rows, same as the JSON view
  if (scopeCsv) { const names = new Set(scopeCsv.map(id => (q('SELECT name_ar FROM branches WHERE id=?').get(id) || {}).name_ar).filter(Boolean)); items = items.filter(i => names.has(i.branch)); }
  const rows = [['الكود', 'الاسم', 'الفرع', 'أيام العمل', 'غياب', 'دقائق تأخير', 'دقائق أوفر تايم', 'الأساسي', 'أوفر تايم', 'خصم تأخير', 'خصم غياب', 'تأمينات', 'ضريبة', 'سلف', 'جزاءات', 'حوافز', 'الصافي']];
  for (const i of items) rows.push([i.code, i.name, i.branch, i.days_worked, i.absent_days, i.late_min, i.ot_min, i.base, i.ot_pay, i.late_deduct, i.absence_deduct, i.insurance_emp, i.tax, i.advances, i.penalties, i.bonuses, i.net]);
  audit(req.user, 'payroll_exported', 'payroll_runs', run.id, run.month, req.ip);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="payroll-${run.month}.csv"`);
  res.send(csv(rows));
});
r.post('/payroll/runs/:id/finalize', requirePerm('payroll', 'approve'), (req, res) => {
  const out = finalizeRun(req.params.id, req.user);
  if (out.error === 'already_final') return res.status(409).json({ error: 'already_final', message: 'هذا الكشف معتمد بالفعل' });
  if (out.error) return res.status(404).json(out);
  const run = q('SELECT * FROM payroll_runs WHERE id=?').get(req.params.id);
  pushLaborCost(run.month);
  try { pushPayrollToLedger(run.month); } catch { /* ledger feed is best effort */ }
  res.json(out);
});

/* ---------------- devices ---------------- */
r.get('/devices', requirePerm('devices', 'view'), (req, res) => {
  const scope = branchScope(req);
  const rows = q(`SELECT d.*, b.name_ar AS branch_name,
    (SELECT COUNT(*) FROM punches p WHERE p.device_id=d.serial) AS punch_count,
    (SELECT COUNT(*) FROM device_employees de WHERE de.device_id=d.id) AS employee_count
    FROM devices d LEFT JOIN branches b ON b.id=d.branch_id WHERE 1=1${scopeIn(scope, 'd.branch_id').sql} ORDER BY d.id`).all(...scopeIn(scope, 'd.branch_id').params);
  res.json({ devices: rows });
});
// a branch-bound HR works only on the devices of his own branch
function devAccess(req, res, id) {
  const d = q('SELECT * FROM devices WHERE id=?').get(Number(id));
  if (!d) { res.status(404).json({ error: 'not_found', message: 'الجهاز مش موجود' }); return null; }
  if (!canSeeBranch(req.user, d.branch_id)) { res.status(403).json({ error: 'forbidden', message: 'ده جهاز فرع تاني' }); return null; }
  return d;
}
r.post('/devices', requirePerm('devices', 'create'), (req, res) => {
  const b = req.body || {};
  if (typeof b.serial !== 'string' || !/^[A-Za-z0-9._-]{3,40}$/.test(b.serial)) return res.status(400).json({ error: 'bad_serial', message: 'الرقم التسلسلي حروف وأرقام بس (من 3 لـ 40)' });
  if (badText(b.name, 80)) return res.status(400).json({ error: 'bad_text', message: 'الاسم فيه رموز مش مسموحة أو طويل زيادة' });
  let branchId = b.branch_id || null;
  if (isBranchBound(req.user)) { const ids = branchIds(req.user); branchId = b.branch_id && ids.includes(Number(b.branch_id)) ? Number(b.branch_id) : (ids[0] || null); } // never from the client
  if (q('SELECT 1 FROM devices WHERE serial=?').get(b.serial)) return res.status(409).json({ error: 'exists', message: 'الجهاز ده متسجل قبل كده' });
  const info = q('INSERT INTO devices (serial, name, branch_id, type, active, demo) VALUES (?,?,?,?,?,0)')
    .run(b.serial, b.name || '', branchId, ['zk_adms', 'kiosk', 'phone'].includes(b.type) ? b.type : 'zk_adms', b.active ? 1 : 0);
  audit(req.user, 'device_created', 'devices', info.lastInsertRowid, b.serial, req.ip);
  res.json({ ok: true, id: info.lastInsertRowid });
});
r.patch('/devices/:id', requirePerm('devices', 'edit'), (req, res) => {
  const d = devAccess(req, res, req.params.id); if (!d) return;
  const b = req.body || {};
  if (b.branch_id !== undefined && !canSeeBranch(req.user, b.branch_id)) return res.status(403).json({ error: 'forbidden', message: 'ده فرع تاني' });
  if (b.allowed_ips !== undefined) { // optional address allow-list for the device, e.g. "192.168.1.50, 41.2.3.4"
    const list = String(b.allowed_ips).split(',').map(x => x.trim()).filter(Boolean);
    if (list.length > 10 || list.some(x => !/^[0-9a-fA-F:.]{3,45}$/.test(x))) return res.status(400).json({ error: 'bad_ips', message: 'عناوين الـ IP غير صالحة (حتى 10 عناوين مفصولة بفاصلة)' });
    b.allowed_ips = list.join(',');
  }
  for (const f of ['name', 'branch_id', 'active', 'type', 'restrict_assigned', 'allowed_ips'])
    if (b[f] !== undefined) db.prepare(`UPDATE devices SET ${f}=? WHERE id=?`).run(f === 'restrict_assigned' || f === 'active' ? (b[f] ? 1 : 0) : b[f], req.params.id);
  audit(req.user, 'device_updated', 'devices', req.params.id, Object.keys(b).join(','), req.ip);
  res.json({ ok: true });
});
/* ---- employees linked to a device (several devices per branch; an employee can be on several devices) ---- */
r.get('/devices/:id/employees', requirePerm('devices', 'view'), (req, res) => {
  const d = devAccess(req, res, req.params.id); if (!d) return;
  res.json({ device: { id: d.id, serial: d.serial, name: d.name, restrict_assigned: d.restrict_assigned || 0, branch_id: d.branch_id },
    employees: q(`SELECT e.id, e.code, e.name_ar, de.enroll_id FROM device_employees de JOIN employees e ON e.id=de.employee_id WHERE de.device_id=? ORDER BY e.name_ar`).all(d.id) });
});
function linkEmployee(d, empId, enroll, by) {
  const e = q('SELECT id, branch_id FROM employees WHERE id=?').get(Number(empId));
  if (!e) return { s: 400, error: 'no_employee', message: 'الموظف مش موجود' };
  const en = String(enroll == null || enroll === '' ? e.id : enroll);
  if (!/^\d{1,9}$/.test(en) || parseInt(en, 10) < 1) return { s: 400, error: 'bad_enroll', message: 'رقم البصمة على الجهاز لازم يكون رقم' };
  const enN = String(parseInt(en, 10));
  const clash = q('SELECT employee_id FROM device_employees WHERE device_id=? AND enroll_id=? AND employee_id<>?').get(d.id, enN, e.id);
  if (clash) return { s: 409, error: 'enroll_taken', message: 'رقم البصمة ده مستخدم لموظف تاني على نفس الجهاز' };
  q('INSERT INTO device_employees (device_id, employee_id, enroll_id, created_by) VALUES (?,?,?,?) ON CONFLICT(device_id, employee_id) DO UPDATE SET enroll_id=excluded.enroll_id').run(d.id, e.id, enN, by);
  return { ok: true, branch_id: e.branch_id };
}
r.post('/devices/:id/employees', requirePerm('devices', 'edit'), (req, res) => {
  const d = devAccess(req, res, req.params.id); if (!d) return;
  const b = req.body || {};
  { const e = q('SELECT branch_id FROM employees WHERE id=?').get(Number(b.employee_id)); if (e && !canSeeBranch(req.user, e.branch_id)) return res.status(403).json({ error: 'forbidden', message: 'ده موظف في فرع تاني' }); }
  const out = linkEmployee(d, b.employee_id, b.enroll_id, req.user.id);
  if (out.error) return res.status(out.s).json(out);
  audit(req.user, 'device_employee_linked', 'devices', d.id, `emp ${b.employee_id}`, req.ip);
  res.json({ ok: true });
});
// link every active employee of the device's branch in one click (enroll id = the employee number, as the device already uses)
r.post('/devices/:id/employees/branch', requirePerm('devices', 'edit'), (req, res) => {
  const d = devAccess(req, res, req.params.id); if (!d) return;
  if (!d.branch_id) return res.status(400).json({ error: 'no_branch', message: 'الجهاز مش مربوط بفرع' });
  let n = 0;
  for (const e of q(`SELECT id FROM employees WHERE branch_id=? AND status='active'`).all(d.branch_id)) { if (linkEmployee(d, e.id, null, req.user.id).ok) n++; }
  audit(req.user, 'device_branch_linked', 'devices', d.id, String(n), req.ip);
  res.json({ ok: true, linked: n });
});
r.delete('/devices/:id/employees/:eid', requirePerm('devices', 'edit'), (req, res) => {
  const d = devAccess(req, res, req.params.id); if (!d) return;
  q('DELETE FROM device_employees WHERE device_id=? AND employee_id=?').run(d.id, Number(req.params.eid));
  audit(req.user, 'device_employee_unlinked', 'devices', d.id, `emp ${req.params.eid}`, req.ip);
  res.json({ ok: true });
});
// everything HR needs to enroll a fingerprint: the number, where it is linked, and the approved devices still free for this employee
r.get('/employees/:id/enrollment', requirePerm('devices', 'view'), (req, res) => {
  const e = empAccess(req, res, req.params.id); if (!e) return;
  const linked = q(`SELECT d.id, d.serial, d.name, de.enroll_id FROM device_employees de JOIN devices d ON d.id=de.device_id WHERE de.employee_id=? ORDER BY d.id`).all(e.id);
  const free = q(`SELECT d.id, d.serial, d.name FROM devices d WHERE d.active=1 AND (d.branch_id IS NULL OR d.branch_id IS ?) AND d.id NOT IN (SELECT device_id FROM device_employees WHERE employee_id=?) ORDER BY d.id`).all(e.branch_id || null, e.id);
  res.json({ enroll_no: String(e.id), linked, free });
});
r.get('/employees/:id/devices', requirePerm('devices', 'view'), (req, res) => {
  const e = empAccess(req, res, req.params.id); if (!e) return;
  res.json({ devices: q(`SELECT d.id, d.serial, d.name, de.enroll_id FROM device_employees de JOIN devices d ON d.id=de.device_id WHERE de.employee_id=? ORDER BY d.id`).all(e.id) });
});

/* red-team: user/role management guards. Nobody can create, promote, edit, deactivate or reset someone ranked above them,
   nobody changes their own role/branch/active flag, roles and branches must exist, and the last active owner stays. */
const rankOf = role => ROLE_RANK[role] !== undefined ? ROLE_RANK[role] : 45; // custom roles sit between
function userGuard(actor, targetRole, newRole, newBranch, newBranches) {
  if (newRole !== undefined && (typeof newRole !== 'string' || !q('SELECT 1 FROM role_permissions WHERE role=? LIMIT 1').get(newRole) && ROLE_RANK[newRole] === undefined))
    return { s: 400, error: 'bad_role', message: 'دور غير معروف' };
  if (newBranch !== undefined && newBranch !== null && !q('SELECT 1 FROM branches WHERE id=?').get(newBranch))
    return { s: 400, error: 'bad_branch', message: 'فرع غير موجود' };
  if (actor.role !== 'owner') {
    if (targetRole !== undefined && rankOf(targetRole) >= rankOf(actor.role)) return { s: 403, error: 'rank', message: 'لا يمكنك تعديل مستخدم بنفس مستواك أو أعلى' };
    if (newRole !== undefined && rankOf(newRole) >= rankOf(actor.role)) return { s: 403, error: 'rank', message: 'لا يمكنك منح دور بنفس مستواك أو أعلى' };
    if (newBranch !== undefined && newBranch !== null && !canSeeBranch(actor, newBranch)) return { s: 403, error: 'branch', message: 'فرعك فقط' };
    const nb = branchesOf(newBranches);
    if (nb && nb.some(x => !canSeeBranch(actor, x))) return { s: 403, error: 'branch', message: 'فرعك فقط' };
  }
  return null;
}
/* ---------------- users & roles ---------------- */
r.get('/users', requirePerm('users', 'view'), (req, res) => {
  const scope = branchScope(req), names = new Map(q('SELECT id, name_ar FROM branches').all().map(b => [b.id, b.name_ar]));
  const all = q(`SELECT u.id, u.username, u.display_name, u.role, u.branch_id, u.branches,
    u.employee_id, e.name_ar AS employee_name, u.active, u.must_change, u.last_login, u.demo
    FROM users u LEFT JOIN employees e ON e.id=u.employee_id ORDER BY u.id`).all();
  const rows = all.map(u => {
    const ids = branchIds(u) || []; // null (owner/admin) = every branch
    const bnames = ids.map(id => names.get(id)).filter(Boolean);
    return { ...u, branches: ids, branch_names: bnames, branch_name: ids.length ? bnames.join('، ') : 'كل الفروع' };
  }).filter(u => !scope || u.branches.some(id => scope.includes(id))); // a branch-bound account only lists the users of its own branches
  res.json({ users: rows });
});
r.post('/users', requirePerm('users', 'create'), aw(async (req, res, next) => {
  const b = req.body || {};
  if (!b.username || !b.password) return res.status(400).json({ error: 'missing' });
  if (String(b.password).length < 8) return res.status(400).json({ error: 'weak', message: 'كلمة السر 8 أحرف على الأقل' });
  if (q('SELECT 1 FROM users WHERE username=?').get(String(b.username).trim().toLowerCase())) return res.status(409).json({ error: 'exists', message: 'اسم المستخدم مستخدم بالفعل' });
  const role = b.role || 'employee';
  let set = branchesOf(b.branches !== undefined ? b.branches : b.branch_id);
  if (set === null && isBranchBound(req.user)) set = branchIds(req.user).slice(0, 1);
  if (role === 'owner' || role === 'admin') set = []; // the owner and admin roles are never branch-bound
  else if (!set || !set.length) return res.status(400).json({ error: 'branch_required', message: 'أي دور غير المالك والإدارة لازم يتعيّن على فرع واحد على الأقل' });
  if (set.some(id => !q('SELECT 1 FROM branches WHERE id=?').get(id))) return res.status(400).json({ error: 'bad_branch', message: 'فرع غير موجود' });
  const g0 = userGuard(req.user, undefined, role, set[0] || null, set);
  if (g0) return res.status(g0.s).json({ error: g0.error, message: g0.message });
  try {
    const info = q('INSERT INTO users (username, password_hash, display_name, role, employee_id, branch_id, branches, must_change, demo) VALUES (?,?,?,?,?,?,?,1,0)')
      .run(String(b.username).trim().toLowerCase(), await hash(String(b.password)), b.display_name || '', role, b.employee_id || null, set[0] || null, set.length ? JSON.stringify(set) : '');
    audit(req.user, 'user_created', 'users', info.lastInsertRowid, b.username, req.ip);
    res.json({ ok: true, id: info.lastInsertRowid });
  } catch (e) {
    res.status(409).json({ error: 'exists', message: 'اسم المستخدم مستخدم بالفعل' });
  }
}));
r.patch('/users/:id', requirePerm('users', 'edit'), aw(async (req, res, next) => {
  const b = req.body || {};
  const tgt = q('SELECT id, role, branch_id, branches, active FROM users WHERE id=?').get(req.params.id);
  if (!tgt) return res.status(404).json({ error: 'not_found' });
  const tgtIds = branchIds(tgt) || [];
  const role = b.role !== undefined ? b.role : tgt.role;
  let finalSet = null; // null = the branch assignment stays as it is
  if (b.branches !== undefined) finalSet = branchesOf(b.branches) || [];
  else if (b.branch_id !== undefined) finalSet = branchesOf(b.branch_id) || [];
  else if (b.role !== undefined && b.role !== tgt.role) finalSet = tgtIds.slice();
  if (finalSet !== null) {
    if (role === 'owner' || role === 'admin') finalSet = [];
    else if (!finalSet.length) return res.status(400).json({ error: 'branch_required', message: 'أي دور غير المالك والإدارة لازم يتعيّن على فرع واحد على الأقل' });
    if (finalSet.some(id => !q('SELECT 1 FROM branches WHERE id=?').get(id))) return res.status(400).json({ error: 'bad_branch', message: 'فرع غير موجود' });
  }
  const g = userGuard(req.user, tgt.role, b.role, b.branch_id, finalSet);
  if (g) return res.status(g.s).json({ error: g.error, message: g.message });
  if (isBranchBound(req.user) && !tgtIds.some(id => branchIds(req.user).includes(id))) return res.status(403).json({ error: 'branch', message: 'فرعك فقط' });
  if (tgt.id === req.user.id && ['role', 'branch_id', 'branches', 'active', 'employee_id'].some(f => b[f] !== undefined && String(b[f]) !== String(tgt[f] === undefined ? '' : tgt[f])))
    return res.status(403).json({ error: 'self', message: 'لا يمكنك تغيير دورك أو فرعك أو حالتك بنفسك' });
  if (tgt.role === 'owner' && (b.active === 0 || b.active === false || (b.role !== undefined && b.role !== 'owner')) &&
      q("SELECT count(*) n FROM users WHERE role='owner' AND active=1").get().n <= 1)
    return res.status(409).json({ error: 'last_owner', message: 'لا يمكن إيقاف آخر مالك' });
  for (const f of ['display_name', 'role', 'employee_id', 'active'])
    if (b[f] !== undefined) db.prepare(`UPDATE users SET ${f}=? WHERE id=?`).run(b[f], req.params.id);
  if (finalSet !== null) db.prepare('UPDATE users SET branches=?, branch_id=? WHERE id=?').run(finalSet.length ? JSON.stringify(finalSet) : '', finalSet[0] || null, req.params.id);
  if (b.reset_password) {
    if (String(b.reset_password).length < 8) return res.status(400).json({ error: 'weak' });
    db.prepare('UPDATE users SET password_hash=?, must_change=1 WHERE id=?').run(await hash(String(b.reset_password)), req.params.id);
  }
  audit(req.user, 'user_updated', 'users', req.params.id, Object.keys(b).join(','), req.ip);
  res.json({ ok: true });
}));
r.get('/roles', requirePerm('roles', 'view'), (req, res) => {
  const rows = q('SELECT * FROM role_permissions').all();
  res.json({ features: FEATURES, actions: ACTIONS, permissions: rows });
});
r.put('/roles/:role', requirePerm('roles', 'edit'), (req, res) => {
  const role = req.params.role;
  if (role === 'owner') return res.status(403).json({ error: 'owner_locked', message: 'صلاحيات المالك لا تتغير' });
  if (!q('SELECT 1 FROM role_permissions WHERE role=? LIMIT 1').get(role) && ROLE_RANK[role] === undefined) return res.status(404).json({ error: 'bad_role' });
  if (req.user.role !== 'owner') {
    if (rankOf(role) >= rankOf(req.user.role)) return res.status(403).json({ error: 'rank', message: 'لا يمكنك تعديل صلاحيات دور بمستواك أو أعلى' });
    for (const cell of (req.body.cells || [])) if (cell.allowed && !can(req.user, cell.feature, cell.action)) return res.status(403).json({ error: 'escalation', message: 'لا يمكنك منح صلاحية لا تملكها' });
  }
  for (const cell of (req.body.cells || [])) if (!FEATURES.some(f => f[0] === cell.feature) || !ACTIONS.some(a => a[0] === cell.action)) return res.status(400).json({ error: 'bad_cell' });
  // sensitive grant: a newly allowed edit/delete/approve/export needs confirm:true (first call answers 409 with the warning)
  const SENS_ACTIONS = ['edit', 'delete', 'approve', 'export'];
  const addedSens = (req.body.cells || []).filter(c => c.allowed && SENS_ACTIONS.includes(c.action) && !q('SELECT 1 FROM role_permissions WHERE role=? AND feature=? AND action=? AND allowed=1').get(role, c.feature, c.action)).map(c => c.feature + ':' + c.action);
  if (addedSens.length && req.body.confirm !== true) return res.status(409).json({ error: 'confirm_required', message: 'انت بتدّي الدور «' + role + '» صلاحيات حساسة (' + addedSens.length + ' صلاحية: تعديل/حذف/اعتماد/تصدير). العملية بتتسجل في سجل المراجعة باسمك. تكمّل؟', added: addedSens });
  for (const cell of (req.body.cells || []))
    db.prepare('INSERT INTO role_permissions (role, feature, action, allowed) VALUES (?,?,?,?) ON CONFLICT(role, feature, action) DO UPDATE SET allowed=excluded.allowed')
      .run(role, cell.feature, cell.action, cell.allowed ? 1 : 0);
  audit(req.user, 'role_updated', 'roles', role, `${(req.body.cells || []).length} cells` + (addedSens.length ? ' | SENSITIVE confirmed: ' + addedSens.join(',') : ''), req.ip);
  res.json({ ok: true });
});

/* ---------------- audit ---------------- */
r.get('/audit', requirePerm('audit', 'view'), (req, res) => {
  const rows = q('SELECT * FROM audit_log ORDER BY id DESC LIMIT 300').all();
  res.json({ rows });
});

/* ---------------- integrations ---------------- */
r.get('/integrations', requirePerm('integrations', 'view'), (req, res) => {
  const keys = q(`SELECT id, app, direction, target_url, active, created_at FROM integration_keys`).all();
  const queue = q(`SELECT target, path, status, COUNT(*) c, MAX(created_at) last FROM outbound_events GROUP BY target, path, status`).all();
  res.json({ keys, queue, cost_linked: keys.some(k => k.app === 'cost' && k.direction === 'out' && k.active) });
});
/* ---- ربط التطبيقات (demo-link-v1): التطبيق بيولّد المفتاح ويرجّعه مرة واحدة؛ من نفس الجهاز مباشر، ومن غيره بكود 6 أرقام ---- */
db.exec('CREATE TABLE IF NOT EXISTS link_requests(id TEXT PRIMARY KEY, code TEXT NOT NULL, client TEXT, client_name TEXT, ip TEXT, created INTEGER, used INTEGER DEFAULT 0)');
const LINK_APP = 'demo-taqum', LINK_NAME = 'طاقم';
const linkLocal = (ip) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(String(ip || ''));
const linkFails = new Map();
const linkBlocked = (ip) => { const f = linkFails.get(ip); return !!f && f.n >= 5 && Date.now() - f.t < 600000; };
const linkFail = (ip) => { const f = linkFails.get(ip); if (!f || Date.now() - f.t > 600000) linkFails.set(ip, { n: 1, t: Date.now() }); else f.n++; };
const linkClient = (v) => { const c = String(v || 'owner').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 20) || 'owner'; return c; };
const linkIssue = (client) => {
  const k = 'fhk_' + token(32);
  db.prepare("UPDATE integration_keys SET active=0 WHERE app=? AND direction='in'").run(client);
  db.prepare("INSERT INTO integration_keys (app, api_key, direction, target_url) VALUES (?,?,'in','')").run(client, k);
  return k;
};
const linkAudit = (action, details, ip) => audit(null, action, 'integration_keys', '', details, ip);
r.get('/link/identity', (req, res) => res.json({ app: LINK_APP, name_ar: LINK_NAME, version: require('../package.json').version, port: Number(process.env.PORT || 4700), contract: 'demo-link-v1' }));
r.post('/link/request', (req, res) => {
  const ip = req.socket.remoteAddress || '', b = req.body || {}, client = linkClient(b.client);
  if (linkBlocked(ip)) return res.status(429).json({ error: 'too many attempts' });
  if (linkLocal(ip)) { const key = linkIssue(client); linkAudit('link_pair', String(b.client_name || client).slice(0, 60) + ' — ربط مباشر من نفس الجهاز', ip); return res.json({ ok: 1, key, app: LINK_APP, name_ar: LINK_NAME }); }
  const id = token(8), code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  db.prepare('DELETE FROM link_requests WHERE used=1 OR created<?').run(Date.now() - 600000);
  db.prepare('DELETE FROM link_requests WHERE client=? AND ip=?').run(client, ip);
  db.prepare('INSERT INTO link_requests (id, code, client, client_name, ip, created, used) VALUES (?,?,?,?,?,?,0)').run(id, code, client, String(b.client_name || '').slice(0, 60), ip, Date.now());
  linkAudit('link_request', String(b.client_name || client).slice(0, 60) + ' من ' + ip + ' — كود اتعرض في التطبيق', ip);
  res.json({ ok: 1, pending: 1, request_id: id, app: LINK_APP, name_ar: LINK_NAME });
});
r.post('/link/confirm', (req, res) => {
  const ip = req.socket.remoteAddress || '', b = req.body || {};
  if (linkBlocked(ip)) return res.status(429).json({ error: 'too many attempts' });
  const id = String(b.request_id || ''), code = String(b.code || '').replace(/[^0-9]/g, '');
  const row = db.prepare('SELECT * FROM link_requests WHERE id=?').get(id);
  if (!row) { linkFail(ip); return res.status(400).json({ error: 'not found', code: 'bad_code' }); }
  if (row.used) return res.status(410).json({ error: 'already used', code: 'used' });
  if (Date.now() - Number(row.created) > 600000) { db.prepare('DELETE FROM link_requests WHERE id=?').run(id); return res.status(410).json({ error: 'expired', code: 'expired' }); }
  const A = Buffer.from(code), B = Buffer.from(String(row.code));
  if (!code || A.length !== B.length || !crypto.timingSafeEqual(A, B)) { linkFail(ip); return res.status(400).json({ error: 'wrong code', code: 'bad_code' }); }
  db.prepare('UPDATE link_requests SET used=1 WHERE id=?').run(id);
  const key = linkIssue(row.client); linkAudit('link_pair', String(row.client_name || row.client) + ' — ربط بكود', ip);
  res.json({ ok: 1, key, app: LINK_APP, name_ar: LINK_NAME });
});
r.post('/link/revoke', (req, res) => {
  const got = String(req.headers['x-fh-key'] || '');
  const row = got ? db.prepare("SELECT app FROM integration_keys WHERE api_key=? AND active=1 AND direction='in'").get(got) : null;
  if (!row) return res.status(401).json({ error: 'unauthorized' });
  db.prepare("UPDATE integration_keys SET active=0 WHERE api_key=?").run(got); linkAudit('link_disconnect', row.app + ' — المفتاح اتلغى من التطبيق', req.ip);
  res.json({ ok: 1, revoked: row.app });
});
r.get('/link/pending', requirePerm('integrations', 'edit'), (req, res) => {
  db.prepare('DELETE FROM link_requests WHERE used=1 OR created<?').run(Date.now() - 600000);
  const rows = db.prepare('SELECT id AS request_id, code, client, client_name, ip, created FROM link_requests WHERE used=0 AND created>? ORDER BY created DESC').all(Date.now() - 600000);
  res.json({ ok: 1, pending: rows, app: LINK_APP, name_ar: LINK_NAME });
});
r.post('/link/cancel', requirePerm('integrations', 'edit'), (req, res) => {
  const id = String((req.body || {}).request_id || ''), row = db.prepare('SELECT client_name, ip FROM link_requests WHERE id=?').get(id);
  if (!row) return res.status(404).json({ error: 'not found' });
  db.prepare('DELETE FROM link_requests WHERE id=?').run(id); audit(req.user, 'link_cancel', 'integration_keys', '', (row.client_name || 'طلب') + ' من ' + row.ip + ' — اتلغى', req.ip);
  res.json({ ok: 1 });
});
r.post('/integrations/keys', requirePerm('integrations', 'edit'), (req, res) => {
  const { app, direction = 'in', target_url = '' } = req.body || {};
  if (!['cost', 'owner', 'cashier', 'warehouse', 'accounting', 'ordering'].includes(app)) return res.status(400).json({ error: 'التطبيق غير معروف' });
  if (!['in', 'out'].includes(direction)) return res.status(400).json({ error: 'الاتجاه لازم يكون إرسال أو قراءة' });
  const key = 'fhk_' + token(16);
  db.prepare('INSERT INTO integration_keys (app, api_key, direction, target_url) VALUES (?,?,?,?)').run(app, key, direction, target_url);
  audit(req.user, 'integration_key_created', 'integration_keys', app, direction, req.ip);
  res.json({ ok: true, api_key: key }); // shown once
});
r.post('/integrations/push-labor-cost', requirePerm('integrations', 'edit'), (req, res) => {
  pushLaborCost(req.body.month || todayCairo().slice(0, 7));
  flushQueue().then(() => res.json({ ok: true }));
});

/* ---------------- analytics (items 16+17: suggestions only, explainable) ---------------- */
const analyticsCache = new Map(); // 60 s cache: the answer is an estimate over 30 days and scanning 240k punches for every refresh is wasteful
r.get('/analytics/overview', requirePerm('reports', 'view'), (req, res) => {
  const A = require('./analytics');
  const days = Math.min(parseInt(req.query.days || '30', 10), 92);
  const scope = branchScope(req);
  const ckey = days + '|' + scopeKey(scope), hit = analyticsCache.get(ckey);
  if (hit && Date.now() - hit.t < 60000) return res.json(hit.v);
  const _json = res.json.bind(res);
  res.json = (v) => { analyticsCache.set(ckey, { t: Date.now(), v }); if (analyticsCache.size > 50) analyticsCache.clear(); return _json(v); };
  const since = `-${days} days`;
  const wa = scopeIn(scope, 'd.branch_id');
  const rows = q(`SELECT d.*, e.code FROM attendance_daily d JOIN employees e ON e.id=d.employee_id
    WHERE d.date >= date('now', ?)${wa.sql}`).all(since, ...wa.params);
  const we = scopeIn(scope, 'branch_id');
  const empScope = q(`SELECT * FROM employees WHERE 1=1${we.sql}`).all(...we.params);
  const active = empScope.filter(e => e.status === 'active').length;
  const hires = empScope.filter(e => e.hire_date >= require('./util').todayCairo(-days)).length;
  const exits = A.countExits(empScope, require('./util').todayCairo(-days));
  const punches = scope
    ? q(`SELECT employee_code, ts, type FROM punches WHERE ts >= datetime('now', ?) AND branch_id=?`).all(since, scope)
    : q(`SELECT employee_code, ts, type FROM punches WHERE ts >= datetime('now', ?)`).all(since);
  const S = getSettings();
  const avgDaily = empScope.length ? empScope.reduce((s2, e) => s2 + e.base_salary, 0) / empScope.length : 0;
  const avgHourly = avgDaily / (parseFloat(S.work_days_per_month) || 30) / (parseFloat(S.hours_per_day) || 8);
  res.json({
    days,
    estimated: true,
    lateness: A.latenessPattern(rows),
    absenteeism: A.absenteeism(rows),
    overtime: A.overtimeSummary(rows),
    turnover: A.turnover({ hiresInPeriod: hires, termsInPeriod: exits.terms, avgHeadcount: active, periodDays: days, estimated: exits.estimated }),
    laborByHour: A.laborCostByHour(punches, avgHourly),
    inputs: { headcount: active, hires, inactive: exits.terms, exitsDated: exits.dated, exitsUndated: exits.undated, avgHourly: Math.round(avgHourly * 100) / 100, punches: punches.length, attendanceRows: rows.length },
  });
});

r.get('/analytics/staffing', requirePerm('reports', 'view'), (req, res) => {
  const A = require('./analytics');
  const S = getSettings();
  const capacity = parseFloat(S.orders_capacity_per_hour || '6');
  let forecast;
  try { forecast = JSON.parse(S.forecast_orders_by_hour || '[]'); } catch { forecast = []; }
  if (!Array.isArray(forecast) || forecast.length !== 24) forecast = Array(24).fill(0);
  const wd = req.query.weekday !== undefined ? +req.query.weekday : new Date().getDay();
  const scope = branchScope(req);
  const wst = scopeIn(scope, 'e.branch_id');
  const shiftRows = q(`SELECT s.start_time, s.end_time, COUNT(*) count FROM employee_shifts es
      JOIN shifts s ON s.id=es.shift_id JOIN employees e ON e.id=es.employee_id
      WHERE es.weekday=? AND e.status='active' AND s.active=1${wst.sql} GROUP BY s.id`).all(wd, ...wst.params);
  const scheduled = A.scheduledByHour(shiftRows);
  res.json({ weekday: wd, capacity, forecast, scheduled, suggestion: A.staffingSuggestion(forecast, capacity, scheduled) });
});

/* ---------------- reports ---------------- */
r.get('/reports/monthly', requirePerm('reports', 'view'), (req, res) => {
  const month = /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : todayCairo().slice(0, 7);
  const scope = branchScope(req);
  // summed by the database (one row per employee) instead of loading every employee-day row into JavaScript
  const employees = q(`SELECT e.code, e.name_ar AS name, b.name_ar AS branch,
      SUM(CASE WHEN d.status IN ('present','late') THEN 1 ELSE 0 END) AS present,
      SUM(CASE WHEN d.status='late' THEN 1 ELSE 0 END) AS late,
      SUM(CASE WHEN d.status='absent' THEN 1 ELSE 0 END) AS absent,
      SUM(CASE WHEN d.status='leave' THEN 1 ELSE 0 END) AS leave,
      SUM(CASE WHEN d.status IN ('off','holiday') THEN 1 ELSE 0 END) AS off,
      SUM(d.late_min) AS late_min, SUM(d.ot_min) AS ot_min, SUM(d.worked_min) AS worked_min
    FROM attendance_daily d JOIN employees e ON e.id=d.employee_id LEFT JOIN branches b ON b.id=e.branch_id
    WHERE d.date >= ? AND d.date <= ?${scopeIn(scope, 'e.branch_id').sql}
    GROUP BY d.employee_id ORDER BY d.employee_id`).all(month + '-01', month + '-31', ...scopeIn(scope, 'e.branch_id').params);
  res.json({ month, employees });
});
r.get('/reports/monthly/csv', requirePerm('reports', 'export'), (req, res) => {
  const month = /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : todayCairo().slice(0, 7);
  const rows = q(`SELECT e.code, e.name_ar, b.name_ar branch,
    SUM(CASE WHEN d.status IN ('present','late') THEN 1 ELSE 0 END) present,
    SUM(CASE WHEN d.status='late' THEN 1 ELSE 0 END) late,
    SUM(CASE WHEN d.status='absent' THEN 1 ELSE 0 END) absent,
    SUM(d.late_min) late_min, SUM(d.ot_min) ot_min, SUM(d.worked_min) worked_min
    FROM attendance_daily d JOIN employees e ON e.id=d.employee_id LEFT JOIN branches b ON b.id=e.branch_id
    WHERE d.date LIKE ?${scopeIn(branchScope(req), 'e.branch_id').sql} GROUP BY e.id ORDER BY e.code`).all(month + '-%', ...scopeIn(branchScope(req), 'e.branch_id').params);
  const out = [['الكود', 'الاسم', 'الفرع', 'حضور', 'مرات تأخير', 'غياب', 'دقائق تأخير', 'دقائق أوفر تايم', 'ساعات عمل']];
  for (const x of rows) out.push([x.code, x.name_ar, x.branch, x.present, x.late, x.absent, x.late_min, x.ot_min, Math.round(x.worked_min / 60 * 10) / 10]);
  audit(req.user, 'report_exported', 'reports', 'monthly', month, req.ip);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="attendance-${month}.csv"`);
  res.send(csv(out));
});

/* ---------------- attendance CSV export (daily sheet range + raw punches) ---------------- */
const STATUS_CSV = { present: 'حاضر', absent: 'غائب', late: 'متأخر', partial: 'جزئي', rest_worked: 'شغل يوم راحة', holiday_worked: 'شغل عطلة', day_off: 'راحة أسبوعية', leave: 'إجازة', no_shift: 'بدون وردية' };
r.get('/attendance/export.csv', requirePerm('attendance', 'export'), (req, res) => {
  const from = /^\d{4}-\d{2}-\d{2}$/.test(req.query.from || '') ? req.query.from : todayCairo();
  const to = /^\d{4}-\d{2}-\d{2}$/.test(req.query.to || '') ? req.query.to : from;
  if (to < from) return res.status(400).json({ error: 'bad_range', message: 'النهاية قبل البداية' });
  const days = (Date.parse(to) - Date.parse(from)) / 86400000;
  if (days > 62) return res.status(400).json({ error: 'range_too_long', message: 'أقصى مدى للتصدير 62 يوم' });
  const scope = branchScope(req);
  const type = req.query.type === 'punches' ? 'punches' : 'daily';
  let rows, name;
  if (type === 'punches') {
    const wpx = scopeIn(scope, 'p.branch_id');
    const raw = q(`SELECT p.ts, p.type, p.method, p.source, e.code, e.name_ar, b.name_ar AS branch FROM punches p JOIN employees e ON e.code=p.employee_code LEFT JOIN branches b ON b.id=p.branch_id WHERE substr(p.ts,1,10) BETWEEN ? AND ?${wpx.sql} ORDER BY p.ts`).all(from, to, ...wpx.params);
    const T = { in: 'حضور', out: 'انصراف', break_start: 'بداية استراحة', break_end: 'نهاية استراحة' };
    rows = [['التاريخ', 'الوقت', 'الكود', 'الاسم', 'الفرع', 'النوع', 'الطريقة', 'المصدر'],
      ...raw.map(p => [p.ts.slice(0, 10), p.ts.slice(11), p.code, p.name_ar, p.branch || '', T[p.type] || p.type, p.method, p.source])];
    name = `punches-${from}_${to}.csv`;
  } else {
    const wdx = scopeIn(scope, 'd.branch_id');
    const raw = q(`SELECT d.*, e.code, e.name_ar, b.name_ar AS branch, s.name_ar AS shift_name FROM attendance_daily d JOIN employees e ON e.id=d.employee_id LEFT JOIN branches b ON b.id=d.branch_id LEFT JOIN shifts s ON s.id=d.shift_id WHERE d.date BETWEEN ? AND ?${wdx.sql} ORDER BY d.date, e.id`).all(from, to, ...wdx.params);
    rows = [['التاريخ', 'الكود', 'الاسم', 'الفرع', 'الوردية', 'الحالة', 'أول بصمة', 'آخر بصمة', 'دقائق العمل', 'تأخير (د)', 'أوفر تايم (د)', 'شغل راحة (د)', 'شغل عطلة (د)'],
      ...raw.map(x => [x.date, x.code, x.name_ar, x.branch || '', x.shift_name || '', STATUS_CSV[x.status] || x.status,
        x.first_in || '', x.last_out || '', x.worked_min, x.late_min, x.ot_min + (x.ot_night_min || 0), x.rest_min || 0, x.holiday_min || 0])];
    name = `attendance-${from}_${to}.csv`;
  }
  audit(req.user, 'attendance_exported', 'attendance_daily', '', `${type} ${from}..${to}`, req.ip);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  res.send(csv(rows));
});

// ---- Visiting employees (إعارة موظف لفرع آخر لعدة أيام) ----
// Home branch sends, host branch picks up, or owner/admin does either. Branch is read from the logged-in user, never from the client.
const loanRow = (id) => q(`SELECT l.*, e.code, e.name_ar, fb.name_ar AS from_name, tb.name_ar AS to_name FROM branch_loans l
  JOIN employees e ON e.id=l.employee_id LEFT JOIN branches fb ON fb.id=l.from_branch_id LEFT JOIN branches tb ON tb.id=l.to_branch_id WHERE l.id=?`).get(id);
r.get('/loans/lookup', requirePerm('employees', 'view'), (req, res) => {
  const code = String(req.query.code || '').trim().toUpperCase();
  const e = code && q(`SELECT e.code, e.name_ar, e.job_title, e.dept, e.branch_id, b.name_ar AS branch_name FROM employees e LEFT JOIN branches b ON b.id=e.branch_id WHERE e.code=? AND e.status='active'`).get(code);
  if (!e) return res.status(404).json({ error: 'not_found', message: 'كود الموظف غير موجود' });
  res.json({ employee: { code: e.code, name_ar: e.name_ar, job_title: e.job_title || '', dept: e.dept || '', branch_id: e.branch_id, branch_name: e.branch_name } });
});
r.get('/loans', requirePerm('employees', 'view'), (req, res) => {
  const ids = branchIds(req.user), ph = ids ? ids.map(() => '?').join(',') : '';
  const rows = ids
    ? q(`SELECT l.*, e.code, e.name_ar, fb.name_ar AS from_name, tb.name_ar AS to_name FROM branch_loans l
        JOIN employees e ON e.id=l.employee_id LEFT JOIN branches fb ON fb.id=l.from_branch_id LEFT JOIN branches tb ON tb.id=l.to_branch_id
        WHERE l.from_branch_id IN (${ph}) OR l.to_branch_id IN (${ph}) ORDER BY l.start_date DESC, l.id DESC LIMIT 300`).all(...ids, ...ids)
    : q(`SELECT l.*, e.code, e.name_ar, fb.name_ar AS from_name, tb.name_ar AS to_name FROM branch_loans l
        JOIN employees e ON e.id=l.employee_id LEFT JOIN branches fb ON fb.id=l.from_branch_id LEFT JOIN branches tb ON tb.id=l.to_branch_id
        ORDER BY l.start_date DESC, l.id DESC LIMIT 300`).all();
  res.json({ loans: rows, mine: ids ? ids[0] : null });
});
r.post('/loans', requirePerm('employees', 'edit'), (req, res) => {
  const b = req.body || {};
  const e = q(`SELECT * FROM employees WHERE code=? AND status='active'`).get(String(b.employee_code || '').trim().toUpperCase());
  if (!e) return res.status(404).json({ error: 'not_found', message: 'كود الموظف غير موجود' });
  const re = /^\d{4}-\d{2}-\d{2}$/;
  if (!re.test(b.start_date || '') || !re.test(b.end_date || '') || b.end_date < b.start_date) return res.status(400).json({ error: 'invalid', message: 'التواريخ غير صحيحة' });
  { const mx = loanMaxDays(); if (mx && (new Date(b.end_date) - new Date(b.start_date)) / 864e5 > mx) return res.status(400).json({ error: 'invalid', code: 'temp_too_long', message: `أقصى مدة إعارة ${mx} يوم وقابلة للتجديد` }); }
  const bonus = Number(b.bonus_per_day || 0);
  if (!(bonus >= 0 && bonus <= 100000)) return res.status(400).json({ error: 'invalid', message: 'قيمة المكافأة غير صحيحة' });
  if (isBranchBound(req.user) && bonus > Math.ceil((e.base_salary || 0) / 30)) return res.status(400).json({ error: 'invalid', message: 'بدل الزيارة لفرع أعلى من أجر يوم الموظف يحتاج اعتماد المالك' });
  let from = e.branch_id, to; let dayRate = null;
  if (b.day_rate !== undefined && b.day_rate !== null && b.day_rate !== '') { dayRate = Number(b.day_rate); if (!(dayRate > 0 && dayRate <= 100000)) return res.status(400).json({ error: 'invalid', message: 'أجر يوم الإعارة لازم رقم أكبر من صفر' }); }
  const ids = branchIds(req.user);
  if (ids) {
    const homeMine = ids.includes(Number(e.branch_id)), askedTo = Number(b.to_branch_id) || 0;
    if (homeMine) to = askedTo;                                      // sending out my own employee
    else to = ids.includes(askedTo) ? askedTo : (ids[0] || -1);       // picking up a visitor into one of my branches
    if (!homeMine && !ids.includes(to)) return res.status(403).json({ error: 'forbidden', message: 'ده خارج فرعك' });
  } else to = Number(b.to_branch_id);
  if (dayRate !== null && ids && ids.includes(Number(e.branch_id))) dayRate = null; // the home branch does not set the host's rate
  if (dayRate !== null && isBranchBound(req.user) && dayRate > 3 * Math.ceil((e.base_salary || 0) / 30)) return res.status(400).json({ error: 'invalid', message: 'أجر يوم الإعارة أعلى من 3 أضعاف أجر يوم الموظف يحتاج اعتماد المالك' });
  const tb = q('SELECT id, active FROM branches WHERE id=?').get(to);
  if (!tb || from == null || to === from) return res.status(400).json({ error: 'invalid', message: 'اختر فرعًا مختلفًا عن فرع الموظف' });
  if (tb.active === 0) return res.status(409).json({ error: 'branch_closed', message: 'الفرع مقفول' });
  const clash = q(`SELECT id FROM branch_loans WHERE employee_id=? AND status='active' AND start_date<=? AND end_date>=?`).get(e.id, b.end_date, b.start_date);
  if (clash) return res.status(409).json({ error: 'overlap', message: 'الموظف معار بالفعل في الفترة دي' });
  const id = q(`INSERT INTO branch_loans (employee_id, from_branch_id, to_branch_id, start_date, end_date, bonus_per_day, day_rate, note, created_by) VALUES (?,?,?,?,?,?,?,?,?)`)
    .run(e.id, from, to, b.start_date, b.end_date, bonus, dayRate, String(b.note || '').slice(0, 200), req.user.username).lastInsertRowid;
  audit(req.user, 'loan_created', 'branch_loans', id, `${e.code} ${from}->${to} ${b.start_date}..${b.end_date} bonus ${bonus}`, req.ip);
  // v0.80: بلّغ تطبيقات التشغيل بالوصول المؤقت (منحة). فشل الطابور ما يوقفش إنشاء الإعارة.
  try { pushTempAccess(q('SELECT * FROM branch_loans WHERE id=?').get(id), 'grant'); } catch (err) { audit(req.user, 'temp_access_queue_failed', 'branch_loans', id, String(err && err.message || err).slice(0, 200), req.ip); }
  const { recompute } = require('./rules');
  for (let d = b.start_date; d <= b.end_date && d <= todayCairo(); d = require('./util').addDays(d, 1)) recompute(d, to);
  res.json({ ok: true, loan: loanRow(id) });
});
// The host branch HR sets (and edits) the day rate for a loan. Home branch cannot. Refused once a payroll month the loan touches is final.
r.post('/loans/:id/rate', requirePerm('employees', 'edit'), (req, res) => {
  const l = q('SELECT l.*, e.base_salary FROM branch_loans l JOIN employees e ON e.id=l.employee_id WHERE l.id=?').get(req.params.id);
  if (!l) return res.status(404).json({ error: 'not_found' });
  if (!canSeeBranch(req.user, l.to_branch_id)) return res.status(403).json({ error: 'forbidden', message: 'أجر يوم الإعارة بيحدده الفرع المستضيف بس' });
  if (l.status !== 'active') return res.status(409).json({ error: 'cancelled', message: 'الإعارة ملغية' });
  const rate = Number((req.body || {}).day_rate);
  if (!(rate > 0 && rate <= 100000)) return res.status(400).json({ error: 'invalid', message: 'أجر يوم الإعارة لازم رقم أكبر من صفر' });
  if (isBranchBound(req.user) && rate > 3 * Math.ceil((l.base_salary || 0) / 30)) return res.status(400).json({ error: 'invalid', message: 'أجر يوم الإعارة أعلى من 3 أضعاف أجر يوم الموظف يحتاج اعتماد المالك' });
  if (q(`SELECT 1 FROM payroll_runs WHERE status='final' AND month>=? AND month<=?`).get(l.start_date.slice(0, 7), l.end_date.slice(0, 7))) return res.status(409).json({ error: 'month_final', message: 'مرتب الشهر اتقفل، مينفعش تغيّر الأجر' });
  q('UPDATE branch_loans SET day_rate=? WHERE id=?').run(rate, l.id);
  audit(req.user, 'loan_rate_set', 'branch_loans', l.id, `rate ${l.day_rate == null ? 'default' : l.day_rate} -> ${rate}`, req.ip);
  res.json({ ok: true, loan: loanRow(l.id) });
});
// Renew a loan: extend its end date, owner/admin/HR only (employees.edit). v0.84: no built-in cap; optional `loan_max_days` setting (0 = none).
function loanMaxDays() { const r = q("SELECT value FROM payroll_settings WHERE key='loan_max_days'").get(); const n = r ? parseInt(r.value, 10) : 0; return n > 0 ? n : 0; }
// The renewed stretch must not collide with another active loan of the same employee. Audited; attendance recomputed for the added days.
r.post('/loans/:id/renew', requirePerm('employees', 'edit'), (req, res) => {
  const l = q('SELECT * FROM branch_loans WHERE id=?').get(req.params.id);
  if (!l) return res.status(404).json({ error: 'not_found' });
  if (l.status !== 'active') return res.status(409).json({ error: 'cancelled', message: 'الإعارة ملغية، مينفعش تتجدد' });
  if (!canSeeBranch(req.user, l.from_branch_id) && !canSeeBranch(req.user, l.to_branch_id)) return res.status(403).json({ error: 'forbidden', message: 'ده خارج فرعك' });
  const ne = String((req.body || {}).new_end_date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ne)) return res.status(400).json({ error: 'invalid', message: 'التاريخ غير صحيح' });
  if (ne <= l.end_date) return res.status(400).json({ error: 'invalid', message: 'تاريخ التجديد لازم يكون بعد نهاية الإعارة الحالية' });
  { const mx = loanMaxDays(); if (mx && (new Date(ne) - new Date(l.end_date)) / 864e5 > mx) return res.status(400).json({ error: 'invalid', code: 'temp_too_long', message: `أقصى تجديد ${mx} يوم في المرة` }); }
  const tb = q('SELECT active FROM branches WHERE id=?').get(l.to_branch_id);
  if (tb && tb.active === 0) return res.status(409).json({ error: 'branch_closed', message: 'الفرع مقفول' });
  const clash = q(`SELECT id FROM branch_loans WHERE employee_id=? AND id!=? AND status='active' AND start_date<=? AND end_date>=?`).get(l.employee_id, l.id, ne, l.end_date);
  if (clash) return res.status(409).json({ error: 'overlap', message: 'الموظف معار بالفعل في الفترة دي' });
  q('UPDATE branch_loans SET end_date=? WHERE id=?').run(ne, l.id);
  audit(req.user, 'loan_renewed', 'branch_loans', l.id, `end ${l.end_date} -> ${ne}`, req.ip);
  // v0.80: التجديد = منحة جديدة بتاريخ نهاية جديد (حدث مستقل، فالوصول المؤقت بيتمدد)
  try { pushTempAccess(q('SELECT * FROM branch_loans WHERE id=?').get(l.id), 'grant'); } catch (err) { audit(req.user, 'temp_access_queue_failed', 'branch_loans', l.id, String(err && err.message || err).slice(0, 200), req.ip); }
  const { recompute } = require('./rules');
  const today = todayCairo();
  for (let d = addDays(l.end_date, 1); d <= ne && d <= today; d = addDays(d, 1)) recompute(d, l.to_branch_id);
  res.json({ ok: true, loan: loanRow(l.id) });
});
r.post('/loans/:id/cancel', requirePerm('employees', 'edit'), (req, res) => {
  const l = q('SELECT * FROM branch_loans WHERE id=?').get(req.params.id);
  if (!l) return res.status(404).json({ error: 'not_found' });
  if (!canSeeBranch(req.user, l.from_branch_id) && !canSeeBranch(req.user, l.to_branch_id)) return res.status(403).json({ error: 'forbidden', message: 'ده خارج فرعك' });
  q(`UPDATE branch_loans SET status='cancelled' WHERE id=?`).run(l.id);
  audit(req.user, 'loan_cancelled', 'branch_loans', l.id, '', req.ip);
  // v0.80: الإلغاء بيقفل الوصول المؤقت في تطبيقات التشغيل فورًا
  try { pushTempAccess(l, 'cancel'); } catch (err) { audit(req.user, 'temp_access_queue_failed', 'branch_loans', l.id, String(err && err.message || err).slice(0, 200), req.ip); }
  res.json({ ok: true });
});

require('./requirements').mount(r, { q, requirePerm, branchScope, isBranchBound, scopeIn, scopeKey, audit, empAccess, todayCairo });

module.exports = { router: r };
