'use strict';
/* Employee onboarding requirements: a checklist per employee (documents, insurance, health card, licences),
   each item yes/no with number, issue and expiry dates, and alerts for missing / expired / expiring items.
   The list of items is data: HR adds, edits and switches items off from the screen, no code.
   Default items come from web research (Labour Law 14/2025 Art. 33, 35, 89, 90, 92; social insurance form 1 and medical form 111 per nosi.gov.eg;
   Ministry of Health decision 243/2016 Art. 4, health card valid one year). Still to be confirmed by an accountant or lawyer.
   Employee records are never hard-deleted by the app: Art. 92 asks to keep the file at least 5 years after employment ends. */
const { db } = require('./db');

db.exec(`CREATE TABLE IF NOT EXISTS requirement_types (
  id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT UNIQUE, name_ar TEXT NOT NULL, hint TEXT DEFAULT '',
  has_expiry INTEGER DEFAULT 0, has_number INTEGER DEFAULT 0, required INTEGER DEFAULT 0, alert_days INTEGER DEFAULT 30,
  applies_to TEXT DEFAULT 'all', sort INTEGER DEFAULT 100, active INTEGER DEFAULT 1, builtin INTEGER DEFAULT 0, created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS employee_requirements (
  employee_id INTEGER NOT NULL REFERENCES employees(id), type_id INTEGER NOT NULL REFERENCES requirement_types(id),
  done INTEGER DEFAULT 0, number TEXT DEFAULT '', issue_date TEXT, expiry_date TEXT, note TEXT DEFAULT '',
  updated_by INTEGER, updated_at TEXT DEFAULT (datetime('now')), PRIMARY KEY (employee_id, type_id));`);

// key, name, hint, has_expiry, has_number, required, alert_days, applies_to, sort
const DEFAULT_TYPES = [
  ['national_id', 'صورة بطاقة الرقم القومي', 'صورة واضحة من الوجهين. البطاقة بتنتهي، سجّل تاريخ الانتهاء.', 1, 1, 1, 60, 'all', 10],
  ['photo', 'صورة شخصية', 'صورة حديثة للملف وللكارت.', 0, 0, 1, 30, 'all', 20],
  ['contract', 'عقد العمل المكتوب (4 نسخ)', 'عقد مكتوب بالعربي من 4 نسخ: صاحب العمل والعامل ومكتب التأمينات ومكتب القوى العاملة. سلّم العامل إيصال بأي أوراق أو شهادات استلمتها منه.', 0, 0, 1, 30, 'all', 30],
  ['labour_registration', 'شهادة القيد من مكتب القوى العاملة', 'اكتب رقمها وتاريخ إصدارها. ممكن تعيّنه قبلها بشرط تسجيله خلال 30 يوم.', 0, 1, 1, 30, 'all', 35],
  ['social_insurance', 'التسجيل في التأمينات الاجتماعية', 'اكتب رقم التأمين. تسجيله لازم يتم خلال أسبوعين من بداية الشغل.', 0, 1, 1, 30, 'all', 40],
  ['insurance_form1', 'استمارة التأمينات س1', 'استمارة التأمينات الأولى للعامل الجديد (خلال أسبوعين من بدء العمل) مع صورة العقد.', 0, 0, 1, 30, 'all', 42],
  ['medical_fitness', 'استمارة اللياقة الطبية (111)', 'الكشف الطبي الابتدائي واستمارة اللياقة، وبيتحفظ في ملف الموظف.', 0, 0, 1, 30, 'all', 44],
  ['health_card', 'الشهادة الصحية (الكارت الصحي) للعاملين في الأغذية', 'مدتها سنة، وبتتجدد قبل انتهائها بـ 30 يوم على الأقل (تحليل براز ودم وكشف صدر). سجّل تاريخ الانتهاء.', 1, 1, 1, 30, 'all', 50],
  ['health_insurance', 'التأمين الصحي', 'تأمين صحي (حكومي أو خاص) لو متاح للموظف.', 0, 1, 0, 30, 'all', 60],
  ['criminal_record', 'صحيفة الحالة الجنائية (فيش)', 'حسب سياسة الشركة. تُطلب غالبًا عند التعيين.', 1, 0, 0, 30, 'all', 70],
  ['military_status', 'موقف التجنيد (للذكور)', 'شهادة أداء الخدمة أو الإعفاء أو التأجيل، حسب سن الموظف.', 1, 0, 0, 30, 'all', 80],
  ['education', 'صورة المؤهل الدراسي', 'اختياري حسب الوظيفة.', 0, 0, 0, 30, 'all', 90],
  ['food_safety', 'شهادة سلامة الغذاء (تدريب)', 'تدريب سلامة الغذاء لفريق المطبخ.', 1, 0, 0, 30, 'kitchen', 100],
  ['driving_license', 'رخصة القيادة', 'للسواقين ومندوبي التوصيل. بتنتهي، سجّل تاريخ الانتهاء.', 1, 1, 1, 30, 'driver', 110],
  ['vehicle_license', 'رخصة المركبة (موتوسيكل / عربية)', 'للسواقين اللي بيستخدموا مركبة في التوصيل.', 1, 1, 1, 30, 'driver', 120],
  ['payroll_account', 'حساب بنكي أو محفظة لصرف المرتب', 'اختياري لو المرتب بيتصرف نقدًا.', 0, 1, 0, 30, 'all', 130],
  ['policy_ack', 'إقرار الاطلاع على لائحة العمل والسلامة', 'إقرار موقّع بقراءة لائحة العمل وتعليمات السلامة.', 0, 0, 0, 30, 'all', 140],
];
const ins = db.prepare(`INSERT OR IGNORE INTO requirement_types (key, name_ar, hint, has_expiry, has_number, required, alert_days, applies_to, sort, builtin) VALUES (?,?,?,?,?,?,?,?,?,1)`);
for (const t of DEFAULT_TYPES) ins.run(...t);
// refresh wording of built-in items on existing databases; required/alert days/active stay as HR set them
const upd = db.prepare('UPDATE requirement_types SET name_ar=?, hint=? WHERE key=? AND builtin=1');
for (const t of DEFAULT_TYPES) upd.run(t[1], t[2], t[0]);

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const isoOk = (v) => { if (!ISO.test(String(v || ''))) return false; const d = new Date(v + 'T00:00:00Z'); return !isNaN(d) && d.toISOString().slice(0, 10) === v; };
const bad = (v, max) => v != null && v !== '' && (typeof v !== 'string' || v.length > max || /[<>]/.test(v));
const KITCHEN = /kitchen|مطبخ|شيف|طباخ|chef|cook/i, DRIVER = /driver|سائق|سواق|دليفري|مندوب|delivery/i;
const applies = (t, e) => t.applies_to === 'all' || (t.applies_to === 'driver' && (e.platform_role === 'driver' || DRIVER.test(e.job_title || ''))) || (t.applies_to === 'kitchen' && (e.platform_role === 'kitchen' || KITCHEN.test(e.job_title || '')));
const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);

// status of one item for one employee: ok | expiring | expired | no_date | missing (required, not done) | todo (optional, not done)
function itemStatus(t, row, today) {
  if (!row || !row.done) return t.required ? 'missing' : 'todo';
  if (t.has_expiry) {
    if (!row.expiry_date) return 'no_date';
    const left = daysBetween(today, row.expiry_date);
    if (left < 0) return 'expired';
    if (left <= (t.alert_days || 30)) return 'expiring';
  }
  return 'ok';
}
function checklist(emp, today, pre) { // pre = { types, rows } loaded once by the alerts list, so 400 employees do not cost 800 queries
  const types = (pre ? pre.types : db.prepare('SELECT * FROM requirement_types WHERE active=1 ORDER BY sort, id').all()).filter(t => applies(t, emp));
  const rows = pre ? (pre.rows[emp.id] || {}) : Object.fromEntries(db.prepare('SELECT * FROM employee_requirements WHERE employee_id=?').all(emp.id).map(r => [r.type_id, r]));
  const items = types.map(t => {
    const row = rows[t.id] || null; const status = itemStatus(t, row, today);
    return { type_id: t.id, key: t.key, name_ar: t.name_ar, hint: t.hint, required: !!t.required, has_expiry: !!t.has_expiry, has_number: !!t.has_number, alert_days: t.alert_days,
      done: !!(row && row.done), number: row ? row.number : '', issue_date: row ? row.issue_date : null, expiry_date: row ? row.expiry_date : null, note: row ? row.note : '', status,
      days_left: row && row.done && row.expiry_date ? daysBetween(today, row.expiry_date) : null };
  });
  const req = items.filter(i => i.required), reqOk = req.filter(i => i.done && i.status !== 'expired');
  return { items, required_total: req.length, required_done: reqOk.length, complete: req.length === reqOk.length, problems: items.filter(i => ['missing', 'expired', 'expiring', 'no_date'].includes(i.status)).length };
}

function mount(r, d) {
  const { q, requirePerm, branchScope, isBranchBound, scopeIn, scopeKey, audit, empAccess, todayCairo } = d;
  const typeBody = (b, creating) => {
    if (creating && (typeof b.name_ar !== 'string' || !b.name_ar.trim() || b.name_ar.length > 100 || /[<>]/.test(b.name_ar))) return { error: 'bad_name', message: 'اكتب اسم البند (بحد أقصى 100 حرف وبدون رموز)' };
    if (b.name_ar !== undefined && !creating && (typeof b.name_ar !== 'string' || !b.name_ar.trim() || b.name_ar.length > 100 || /[<>]/.test(b.name_ar))) return { error: 'bad_name', message: 'الاسم مش مظبوط' };
    if (bad(b.hint, 300)) return { error: 'bad_text', message: 'الشرح فيه رموز مش مسموحة أو طويل' };
    if (b.alert_days !== undefined && (!Number.isInteger(b.alert_days) || b.alert_days < 0 || b.alert_days > 365)) return { error: 'bad_days', message: 'أيام التنبيه من 0 لـ 365' };
    if (b.applies_to !== undefined && !['all', 'driver', 'kitchen'].includes(b.applies_to)) return { error: 'bad_applies', message: 'ينطبق على: الكل أو السواقين أو المطبخ' };
    return null;
  };
  r.get('/requirements/types', requirePerm('requirements', 'view'), (req, res) => res.json({ types: q('SELECT * FROM requirement_types ORDER BY sort, id').all() }));
  r.post('/requirements/types', requirePerm('requirements', 'create'), (req, res) => {
    const b = req.body || {}, err = typeBody(b, true); if (err) return res.status(400).json(err);
    const info = q('INSERT INTO requirement_types (key, name_ar, hint, has_expiry, has_number, required, alert_days, applies_to, sort) VALUES (?,?,?,?,?,?,?,?,200)')
      .run(null, b.name_ar.trim(), b.hint || '', b.has_expiry ? 1 : 0, b.has_number ? 1 : 0, b.required ? 1 : 0, b.alert_days ?? 30, b.applies_to || 'all');
    audit(req.user, 'requirement_type_created', 'requirement_types', info.lastInsertRowid, b.name_ar.trim(), req.ip);
    res.json({ ok: true, id: info.lastInsertRowid });
  });
  r.patch('/requirements/types/:id', requirePerm('requirements', 'edit'), (req, res) => {
    const t = q('SELECT * FROM requirement_types WHERE id=?').get(Number(req.params.id)); if (!t) return res.status(404).json({ error: 'not_found', message: 'البند مش موجود' });
    const b = req.body || {}, err = typeBody(b, false); if (err) return res.status(400).json(err);
    for (const f of ['name_ar', 'hint', 'has_expiry', 'has_number', 'required', 'alert_days', 'applies_to', 'active'])
      if (b[f] !== undefined) q(`UPDATE requirement_types SET ${f}=? WHERE id=?`).run(['has_expiry', 'has_number', 'required', 'active'].includes(f) ? (b[f] ? 1 : 0) : b[f], t.id);
    audit(req.user, 'requirement_type_updated', 'requirement_types', t.id, Object.keys(b).join(','), req.ip);
    res.json({ ok: true });
  });
  r.get('/employees/:id/requirements', requirePerm('requirements', 'view'), (req, res) => {
    const e = empAccess(req, res, req.params.id); if (!e) return;
    res.json(checklist(q('SELECT id, platform_role, job_title, name_ar, code FROM employees WHERE id=?').get(e.id), todayCairo()));
  });
  r.put('/employees/:id/requirements/:typeId', requirePerm('requirements', 'edit'), (req, res) => {
    const e = empAccess(req, res, req.params.id); if (!e) return;
    const t = q('SELECT * FROM requirement_types WHERE id=? AND active=1').get(Number(req.params.typeId)); if (!t) return res.status(404).json({ error: 'not_found', message: 'البند مش موجود' });
    const b = req.body || {};
    if (typeof b.done !== 'boolean') return res.status(400).json({ error: 'bad_done', message: 'حدد تم أو لا' });
    if (bad(b.number, 40) || bad(b.note, 300)) return res.status(400).json({ error: 'bad_text', message: 'الرقم أو الملاحظة فيها رموز مش مسموحة أو طويلة' });
    for (const f of ['issue_date', 'expiry_date']) if (b[f] && !isoOk(b[f])) return res.status(400).json({ error: 'bad_date', message: 'التاريخ مش مفهوم، اكتبه بالشكل 2026-12-31' });
    if (b.issue_date && b.expiry_date && b.expiry_date < b.issue_date) return res.status(400).json({ error: 'bad_dates', message: 'تاريخ الانتهاء قبل تاريخ الإصدار' });
    if (b.done && t.has_expiry && !b.expiry_date) return res.status(400).json({ error: 'need_expiry', message: 'البند ده بينتهي، اكتب تاريخ الانتهاء عشان يوصلك تنبيه قبله' });
    q(`INSERT INTO employee_requirements (employee_id, type_id, done, number, issue_date, expiry_date, note, updated_by, updated_at) VALUES (?,?,?,?,?,?,?,?,datetime('now'))
      ON CONFLICT(employee_id, type_id) DO UPDATE SET done=excluded.done, number=excluded.number, issue_date=excluded.issue_date, expiry_date=excluded.expiry_date, note=excluded.note, updated_by=excluded.updated_by, updated_at=excluded.updated_at`)
      .run(e.id, t.id, b.done ? 1 : 0, t.has_number ? (b.number || '') : '', b.issue_date || null, t.has_expiry ? (b.expiry_date || null) : null, b.note || '', req.user.id);
    audit(req.user, 'requirement_updated', 'employees', e.id, `${t.key || t.name_ar}: ${b.done ? 'done' : 'not done'}${b.expiry_date ? ' exp ' + b.expiry_date : ''}`, req.ip);
    res.json({ ok: true });
  });
  // counts only, for the home card of branch managers and HR (a warning: it never blocks payroll or the schedule). Cached 60s per branch scope.
  const sumCache = new Map();
  r.get('/requirements/summary', requirePerm('requirements', 'view'), (req, res) => {
    const scope = branchScope(req), today = todayCairo(), realOnly = req.query.real === '1';
    const key = scopeKey(scope) + ':' + today + (realOnly ? ':real' : ''), hit = sumCache.get(key);
    if (hit && Date.now() - hit.t < 60000) return res.json(hit.v);
    const w = scopeIn(scope, 'e.branch_id');
    const emps = q(`SELECT e.id, e.code, e.branch_id, e.platform_role, e.job_title FROM employees e WHERE e.status='active' ${w.sql}${realOnly ? ' AND coalesce(e.demo,0)=0' : ''}`).all(...w.params);
    const pre = { types: q('SELECT * FROM requirement_types WHERE active=1 ORDER BY sort, id').all(), rows: {} };
    for (const r2 of q('SELECT * FROM employee_requirements').all()) (pre.rows[r2.employee_id] = pre.rows[r2.employee_id] || {})[r2.type_id] = r2;
    const counts = { missing: 0, expired: 0, expiring: 0 }; let people = 0;
    for (const e of emps) { const c = checklist(e, today, pre); let any = false; for (const i of c.items) if (counts[i.status] !== undefined) { counts[i.status]++; any = true; } if (any) people++; }
    const v = { counts, people, employees: emps.length };
    if (sumCache.size > 50) sumCache.clear(); sumCache.set(key, { t: Date.now(), v });
    res.json(v);
  });
  // all employees in scope with something that needs attention (missing required item, expired, expiring soon, expiry date not entered)
  r.get('/requirements/alerts', requirePerm('requirements', 'view'), (req, res) => {
    const scope = branchScope(req), today = todayCairo();
    const emps = q(`SELECT e.id, e.code, e.name_ar, e.branch_id, e.platform_role, e.job_title, b.name_ar AS branch_name FROM employees e LEFT JOIN branches b ON b.id=e.branch_id
      WHERE e.status='active' ${scopeIn(scope, 'e.branch_id').sql}${req.query.real === '1' ? ' AND coalesce(e.demo,0)=0' : ''} ORDER BY b.name_ar, e.name_ar`).all(...scopeIn(scope, 'e.branch_id').params);
    const pre = { types: q('SELECT * FROM requirement_types WHERE active=1 ORDER BY sort, id').all(), rows: {} };
    for (const r of q('SELECT * FROM employee_requirements').all()) (pre.rows[r.employee_id] = pre.rows[r.employee_id] || {})[r.type_id] = r;
    const out = []; const counts = { missing: 0, expired: 0, expiring: 0, no_date: 0 }; let complete = 0;
    for (const e of emps) {
      const c = checklist(e, today, pre); if (c.complete && !c.problems) complete++;
      for (const i of c.items) if (counts[i.status] !== undefined) { counts[i.status]++; out.push({ employee_id: e.id, code: e.code, name_ar: e.name_ar, branch_name: e.branch_name, item: i.name_ar, status: i.status, expiry_date: i.expiry_date, days_left: i.days_left }); }
    }
    const rank = { expired: 0, missing: 1, expiring: 2, no_date: 3 };
    out.sort((a, b) => rank[a.status] - rank[b.status] || (a.days_left ?? 9999) - (b.days_left ?? 9999));
    res.json({ today, employees: emps.length, fully_ready: complete, counts, alerts: out.slice(0, 500) });
  });
}
module.exports = { mount, checklist, itemStatus };
