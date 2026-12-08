'use strict';
/* Backup/restore (JSON snapshot of all data tables) + go-live checklist. Owner/HR via settings perm. */
const express = require('express');
const { db, audit } = require('./db');
const { requirePerm, isBranchBound } = require('./permissions');

const r = express.Router();
const q = (sql) => db.prepare(sql);

/* Data tables included in a backup. Sessions are excluded on purpose: a restore
   forces everyone to log in again. */
const TABLES = ['branches', 'employees', 'users', 'role_permissions', 'user_overrides', 'shifts',
  'employee_shifts', 'schedule_overrides', 'shift_swaps', 'holidays', 'devices', 'punches', 'punch_fixes',
  'fix_requests', 'exception_reviews', 'attendance_daily', 'leaves', 'comp_grants', 'leave_balances',
  'advances', 'adjustments', 'payroll_settings', 'payroll_runs', 'payroll_items', 'integration_keys',
  'outbound_events', 'webauthn_credentials', 'branch_loans', 'advance_overrides', 'advance_payments', 'device_employees', 'import_batches', 'import_batch_rows', 'employee_availability', 'roster_weeks', 'audit_log', 'go_live_items'];

// a full backup holds every branch, so a branch-bound user (HR of one branch) may never download or restore it
const wholeCompany = (req, res, next) => (isBranchBound(req.user) ? res.status(403).json({ error: 'forbidden', message: 'النسخة الاحتياطية للإدارة العليا فقط' }) : next());
r.get('/backup', requirePerm('settings', 'edit'), wholeCompany, (req, res) => {
  const tables = {};
  for (const t of TABLES) {
    try { tables[t] = q(`SELECT * FROM ${t}`).all(); } catch { /* table may not exist yet */ }
  }
  const payload = { app: 'taqum-hr', format: 1, exported_at: new Date().toISOString(), demo: true, tables };
  audit(req.user, 'backup_downloaded', 'system', '', `${Object.keys(tables).length} tables`, req.ip);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="taqum-backup-${require('./util').todayCairo()}.json"`);
  res.send(JSON.stringify(payload));
});

// v2.59 (طلب المستخدم 2026-12-04): قبل أي استعادة بنقارن بالأرقام. نسخة أقدم من الحالية (آخر بصمة أقدم أو عدد بصمات أقل) = 409
// إلا بموافقة صريحة allow_older=yes. وبنحفظ نسخة أمان مؤرّخة من الوضع الحالي (JSON) قبل المسح، ومبتتمسحش.
const tFacts = (t) => {
  const p = Array.isArray(t && t.punches) ? t.punches : [];
  let latest = null; for (const x of p) if (x && x.ts && (!latest || String(x.ts) > latest)) latest = String(x.ts);
  return { rows: p.length, employees: Array.isArray(t && t.employees) ? t.employees.length : null, latest };
};
const curTables = () => { const tables = {}; for (const t of TABLES) { try { tables[t] = q(`SELECT * FROM ${t}`).all(); } catch { /* table may not exist yet */ } } return tables; };
r.post('/backup/restore', requirePerm('settings', 'edit'), wholeCompany, (req, res) => {
  const b = req.body && req.body.backup;
  if (!b || b.app !== 'taqum-hr' || typeof b.tables !== 'object' || !b.tables)
    return res.status(400).json({ error: 'bad_backup', message: 'الملف ليس نسخة احتياطية من طاقم' });
  if (!Array.isArray(b.tables.branches) || !Array.isArray(b.tables.employees))
    return res.status(400).json({ error: 'bad_backup', message: 'النسخة ناقصة جداول أساسية' });
  const curT = curTables(), cur = tFacts(curT), bak = tFacts(b.tables);
  const older = !!((bak.latest && cur.latest && bak.latest < cur.latest) || bak.rows < cur.rows);
  const message = (older ? 'النسخة أقدم من البيانات الحالية: ' : 'هيتم استبدال البيانات الحالية: ') + `النسخة فيها ${bak.rows} بصمة (${bak.employees} موظف) لآخر بصمة ${bak.latest || '—'}، والحالية فيها ${cur.rows} بصمة (${cur.employees} موظف) لآخر بصمة ${cur.latest || '—'}.`;
  if (String(req.query.dry_run || '') === '1') return res.json({ ok: true, dry_run: true, current: cur, backup: bak, older, message });
  const allowOlder = String(req.query.allow_older || req.headers['x-allow-older'] || '') === 'yes' || (req.body && req.body.allow_older === true);
  if (older && !allowOlder) { audit(req.user, 'backup_restore_rejected_older', 'system', '', message, req.ip); return res.status(409).json({ error: 'backup_older_than_current', current: cur, backup: bak, older: true, message }); }
  let safety;
  try {
    const dir = require('path').join(require('path').dirname(require('./db').DB_PATH), 'backups'); require('fs').mkdirSync(dir, { recursive: true });
    safety = 'pre-restore-' + new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19) + '.json';
    require('fs').writeFileSync(require('path').join(dir, safety), JSON.stringify({ app: 'taqum-hr', format: 1, exported_at: new Date().toISOString(), demo: true, tables: curT }));
  } catch (e) { return res.status(500).json({ error: 'safety_copy_failed', message: 'تعذر عمل نسخة أمان، الاستعادة اتلغت' }); }
  db.exec('PRAGMA foreign_keys = OFF');
  try {
    db.exec('BEGIN IMMEDIATE');
    for (const t of TABLES) {
      try { db.exec(`DELETE FROM ${t}`); } catch { /* missing table */ }
    }
    db.exec('DELETE FROM sessions');
    let restored = 0;
    for (const t of TABLES) {
      const rows = b.tables[t];
      if (!Array.isArray(rows) || !rows.length) continue;
      let cols;
      try { cols = q(`PRAGMA table_info(${t})`).all().map(c => c.name); } catch { continue; }
      const colSet = new Set(cols);
      for (const row of rows) {
        const keys = Object.keys(row).filter(k => colSet.has(k));
        if (!keys.length) continue;
        q(`INSERT OR REPLACE INTO ${t} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`)
          .run(...keys.map(k => row[k]));
        restored++;
      }
      try { db.exec(`UPDATE sqlite_sequence SET seq=(SELECT COALESCE(MAX(id),0) FROM ${t}) WHERE name='${t}'`); } catch { /* no AUTOINCREMENT */ }
    }
    audit(req.user, 'backup_restored', 'system', '', `${restored} rows from ${b.exported_at || 'unknown'} | punches ${cur.rows}->${bak.rows} (latest ${cur.latest}->${bak.latest}) | older_approved=${older} | safety ${safety}`, req.ip);
    db.exec('COMMIT');
    res.json({ ok: true, restored_rows: restored, before: cur, after: bak, older_approved: older, safety_backup: safety, note: 'اتحذفت كل الجلسات — كل المستخدمين هيسجلوا دخول من جديد' });
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch { /* no txn */ }
    res.status(500).json({ error: 'restore_failed', message: 'فشلت الاستعادة — لم يتغير شيء' });
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
  }
});

/* ---------------- go-live checklist ---------------- */
const GO_LIVE_ITEMS = [
  ['disable_demo_key', 'اربط التطبيقات بمفاتيح حقيقية (مفيش مفتاح تجريبي ثابت في الكود)'],
  ['disable_demo_logins', 'عطّل حسابات الدخول التجريبية (demo-*)'],
  ['force_password_change', 'فعّل «لازم تغيير كلمة السر» لكل المستخدمين الحقيقيين'],
  ['import_employees', 'استورد الموظفين الحقيقيين (CSV) واحذف بيانات العرض'],
  ['set_geofences', 'اضبط إحداثيات النطاق الجغرافي لكل فرع حقيقي'],
  ['register_devices', 'سجّل أجهزة البصمة الحقيقية واعتمدها وعطّل أجهزة العرض'],
  ['review_payroll', 'راجع إعدادات المرتبات (مضاعفات الأوفرتايم والخصومات)'],
  ['pdpl_lawyer', 'راجع قانونية حفظ بيانات البصمة مع المحامي (قانون حماية البيانات الشخصية المصري) — سؤال مفتوح'],
  ['test_backup', 'جرّب تنزيل نسخة احتياطية واستعادتها قبل التشغيل'],
  ['no_demo_data', 'مفيش بيانات تجريبية في قاعدة البيانات (بند بيتقفل لوحده لما تتشال)'],
];

function ensureGoLive() {
  const ins = q('INSERT OR IGNORE INTO go_live_items (key, label_ar) VALUES (?,?)');
  for (const [key, label] of GO_LIVE_ITEMS) ins.run(key, label);
}

r.get('/golive', requirePerm('settings', 'view'), (req, res) => {
  ensureGoLive();
  const items = q(`SELECT g.*, u.username AS done_by_name FROM go_live_items g LEFT JOIN users u ON u.id=g.done_by
    ORDER BY g.rowid`).all();
  const demoLeft = demoTotal();
  for (const it of items) if (it.key === 'no_demo_data') { it.done = demoLeft === 0 ? 1 : 0; it.auto = 1; it.demo_rows = demoLeft; }
  res.json({ items, done: items.filter(i => i.done).length, total: items.length });
});

r.post('/golive/:key', requirePerm('settings', 'edit'), (req, res) => {
  ensureGoLive();
  const item = q('SELECT * FROM go_live_items WHERE key=?').get(req.params.key);
  if (!item) return res.status(404).json({ error: 'not_found', message: 'البند غير موجود' });
  if (item.key === 'no_demo_data') return res.status(409).json({ error: 'auto_item', message: 'البند ده بيتقفل لوحده لما مفيش بيانات تجريبية — امسح البيانات التجريبية من نفس الشاشة.' });
  const done = req.body && req.body.done ? 1 : 0;
  q('UPDATE go_live_items SET done=?, done_by=?, done_at=CASE WHEN ?=1 THEN datetime(\'now\') ELSE NULL END WHERE key=?')
    .run(done, done ? req.user.id : null, done, item.key);
  audit(req.user, done ? 'golive_checked' : 'golive_unchecked', 'go_live_items', item.key, '', req.ip);
  res.json({ ok: true });
});

/* ---------------- demo data: status + one confirmed "clear" action ---------------- */
const CLEAR_PHRASE = 'امسح البيانات التجريبية';
const demoCounts = () => ({
  employees: q('SELECT COUNT(*) n FROM employees WHERE demo=1').get().n,
  users: q('SELECT COUNT(*) n FROM users WHERE demo=1').get().n,
  devices: q('SELECT COUNT(*) n FROM devices WHERE demo=1').get().n,
  punches: q('SELECT COUNT(*) n FROM punches WHERE demo=1').get().n,
});
const demoTotal = () => { const c = demoCounts(); return c.employees + c.users + c.devices + c.punches; };
module.exports.demoTotal = demoTotal;

r.get('/system/demo-status', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'login_required' });
  const c = demoCounts();
  const hasDemo = c.employees + c.users + c.devices + c.punches > 0;
  // only people with the settings permission see counts; everyone else just gets the yes/no for the demo banner
  if (!require('./permissions').can(req.user, 'settings', 'view')) return res.json({ has_demo: hasDemo });
  res.json({ has_demo: c.employees + c.users + c.devices + c.punches > 0, counts: c, phrase: CLEAR_PHRASE,
    real: { employees: q('SELECT COUNT(*) n FROM employees WHERE demo=0').get().n, users: q('SELECT COUNT(*) n FROM users WHERE demo=0 AND active=1').get().n } });
});
r.post('/system/clear-demo', requirePerm('settings', 'edit'), (req, res) => {
  if (req.user.role !== 'owner') return res.status(403).json({ error: 'forbidden', message: 'مسح البيانات التجريبية للمالك فقط' });
  if (String((req.body || {}).confirm || '').trim() !== CLEAR_PHRASE) return res.status(400).json({ error: 'confirm_required', message: 'اكتب الجملة بالظبط للتأكيد', confirm_with: CLEAR_PHRASE });
  // never lock the owner out: a real (non-demo) active owner account must exist first
  if (!q(`SELECT 1 FROM users WHERE demo=0 AND active=1 AND role='owner'`).get()) return res.status(409).json({ error: 'no_real_owner', message: 'اعمل حساب مالك حقيقي الأول (من شاشة المستخدمون) وبعدين امسح التجريبي' });
  const ids = q('SELECT id, code FROM employees WHERE demo=1').all();
  const idList = ids.map(e => e.id), codes = ids.map(e => e.code);
  const inList = (arr) => arr.length ? arr.map(() => '?').join(',') : 'NULL';
  const removed = {};
  db.exec('PRAGMA foreign_keys = OFF');
  try {
    db.exec('BEGIN');
    const del = (label, sql, params = []) => { removed[label] = (removed[label] || 0) + q(sql).run(...params).changes; };
    for (const t of q("SELECT name FROM sqlite_master WHERE type='table'").all().map(x => x.name)) {
      if (['employees', 'audit_log', 'sessions'].includes(t)) continue;
      const cols = q(`PRAGMA table_info(${t})`).all().map(c => c.name);
      if (cols.includes('employee_id') && idList.length) del(t, `DELETE FROM ${t} WHERE employee_id IN (${inList(idList)})`, idList);
    }
    if (idList.length) { del('shift_swaps', `DELETE FROM shift_swaps WHERE requester_id IN (${inList(idList)}) OR target_id IN (${inList(idList)})`, [...idList, ...idList]); }
    if (codes.length) del('punches', `DELETE FROM punches WHERE employee_code IN (${inList(codes)})`, codes);
    const demoUsers = q('SELECT id FROM users WHERE demo=1').all().map(u => u.id);
    if (demoUsers.length) {
      del('sessions', `DELETE FROM sessions WHERE user_id IN (${inList(demoUsers)})`, demoUsers);
      del('user_overrides', `DELETE FROM user_overrides WHERE user_id IN (${inList(demoUsers)})`, demoUsers);
      const bs = q(`SELECT id FROM import_batches WHERE created_by IN (${inList(demoUsers)})`).all().map(b => b.id);
      if (bs.length) { del('import_batch_rows', `DELETE FROM import_batch_rows WHERE batch_id IN (${inList(bs)})`, bs); del('import_batches', `DELETE FROM import_batches WHERE id IN (${inList(bs)})`, bs); }
      del('users', `DELETE FROM users WHERE id IN (${inList(demoUsers)})`, demoUsers);
    }
    del('devices', 'DELETE FROM devices WHERE demo=1');
    del('employees', 'DELETE FROM employees WHERE demo=1');
    del('payroll_runs', 'DELETE FROM payroll_runs WHERE id NOT IN (SELECT DISTINCT run_id FROM payroll_items)');
    audit(req.user, 'demo_data_cleared', 'system', '', JSON.stringify(removed), req.ip);
    db.exec('COMMIT');
  } catch (e) { try { db.exec('ROLLBACK'); } catch { /* none */ } db.exec('PRAGMA foreign_keys = ON'); return res.status(500).json({ error: 'failed', message: 'فشل المسح ولم يتغير شيء' }); }
  db.exec('PRAGMA foreign_keys = ON');
  res.json({ ok: true, removed });
});

module.exports = { router: r, demoTotal };

/* v0.90: سجل الميزات — القراءة لأي مستخدم داخل، والتعديل للإدارة العليا بس */
r.get('/features', requirePerm('settings', 'view'), (req, res) => res.json(require('./feature-flags').list(req.user)));
r.post('/features', requirePerm('settings', 'edit'), (req, res) => { // الإدارة العليا بس (المالك/المدير العام)، مش أي حد عنده تعديل الإعدادات
  if (!['owner', 'admin', 'general_manager'].includes(req.user && req.user.role)) return res.status(403).json({ error: 'forbidden', message: 'الميزة دي بتتغير من الإدارة العليا بس' });
  const b = req.body || {}, out = require('./feature-flags').setFeature(req.user, String(b.key || ''), b.enabled);
  if (out.code) return res.status(out.code).json({ error: out.error, message: out.error });
  res.json(out);
});
