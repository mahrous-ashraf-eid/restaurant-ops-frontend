'use strict';
/* سجل الميزات (features) — نفس نمط الكاشير والتكاليف والحسابات والمخزن.
   الأساسية مينفعش تتقفل. الاختيارية افتراضيها شغالة، ومفيش صف في feature_flags = شغالة،
   فقاعدة بيانات قديمة أو جديدة مبتقفلش حاجة بالغلط.
   ميزة مقفولة: شاشتها بتختفي من التنقل، ومساراتها بترد 403 feature_disabled،
   والبيانات القديمة بتفضل مقروءة من التقارير. */
const { db, audit } = require('./db');

const FEATURES = [
  // ---------- أساسية ----------
  { key: 'dashboard', name_ar: 'لوحة التحكم', desc_ar: 'ملخص اليوم: الحضور والغياب والتأخير', locked: true, paths: [] },
  { key: 'employees', name_ar: 'الموظفون', desc_ar: 'بيانات الموظفين وعقودهم وإعارتهم', locked: true, paths: [] },
  { key: 'attendance', name_ar: 'الحضور والانصراف', desc_ar: 'البصمات اليومية والتأخير والانصراف', locked: true, paths: [] },
  { key: 'payroll', name_ar: 'المرتبات', desc_ar: 'احتساب المرتبات والصرف والقسائم', locked: true, paths: [] },
  { key: 'users', name_ar: 'المستخدمون', desc_ar: 'حسابات الدخول وربطها بالموظفين', locked: true, paths: [] },
  { key: 'roles', name_ar: 'الصلاحيات', desc_ar: 'توزيع الصلاحيات على الأدوار', locked: true, paths: [] },
  { key: 'settings', name_ar: 'الإعدادات', desc_ar: 'أرقام الاحتساب وإعدادات الدخول والفروع', locked: true, paths: [] },

  // ---------- اختيارية ----------
  { key: 'requirements', name_ar: 'المستندات والتراخيص', desc_ar: 'مستندات الموظفين وتواريخ انتهاء التراخيص', paths: ['/requirements'] },
  { key: 'kiosk', name_ar: 'شاشة البصمة', desc_ar: 'شاشة البصمة بالـQR أو الكود على تابلت الفرع', paths: [] },
  { key: 'shifts', name_ar: 'الورديات وجدول الأسبوع', desc_ar: 'الورديات وتوزيعها الأسبوعي على الموظفين', paths: ['/shifts', '/roster', '/schedule'] },
  { key: 'leaves', name_ar: 'الإجازات', desc_ar: 'طلبات الإجازات وأرصدتها', paths: ['/leaves'] },
  { key: 'swaps', name_ar: 'تبديل الورديات', desc_ar: 'طلب تبديل وردية بين موظفين وموافقة المدير', paths: ['/shift-swaps'] },
  { key: 'advances', name_ar: 'السلف والحوافز', desc_ar: 'السلف والجزاءات والحوافز الشهرية', paths: ['/advances', '/adjustments'] },
  { key: 'tips', name_ar: 'الإكراميات', desc_ar: 'توزيع الإكراميات على الموظفين', paths: ['/tips'] },
  { key: 'devices', name_ar: 'أجهزة البصمة', desc_ar: 'ربط أجهزة البصمة ومتابعة اتصالها', paths: ['/devices'] },
  { key: 'reports', name_ar: 'التقارير والتحليلات', desc_ar: 'تقارير الشهر والتكاليف والتحليلات', paths: ['/reports', '/analytics', '/labor-cost'] },
  { key: 'integrations', name_ar: 'الربط مع التطبيقات', desc_ar: 'مفاتيح الربط مع المالك والتكاليف والحسابات', paths: ['/integrations', '/labor'] },
  { key: 'audit', name_ar: 'سجل المراجعة', desc_ar: 'كل عملية: مين عملها وامتى', paths: ['/audit', '/trace'] },
];

const BY_KEY = Object.fromEntries(FEATURES.map((f) => [f.key, f]));
const GATED = FEATURES.filter((f) => !f.locked && f.paths.length)
  .flatMap((f) => f.paths.map((p) => ({ key: f.key, p })))
  .sort((a, b) => b.p.length - a.p.length);

try {
  db.prepare('CREATE TABLE IF NOT EXISTS feature_flags (key TEXT PRIMARY KEY, enabled INTEGER NOT NULL, updated_at TEXT, updated_by TEXT)').run();
} catch (e) { /* exists */ }

function featureOn(key) {
  const r = db.prepare('SELECT enabled FROM feature_flags WHERE key=?').get(key);
  return r ? Number(r.enabled) === 1 : true;
}
function featureMap() { return Object.fromEntries(FEATURES.map((f) => [f.key, featureOn(f.key)])); }
function featureOfPath(p) {
  const path = '/' + String(p || '').replace(/^\/+/, '');
  const hit = GATED.find((g) => path === g.p || path.startsWith(g.p + '/'));
  return hit ? hit.key : null;
}
function setFeature(user, key, enabled) {
  const f = BY_KEY[key];
  if (!f) return { code: 404, error: 'ميزة غير معروفة' };
  if (f.locked) return { code: 400, error: 'الميزة دي أساسية ومينفعش تتقفل' };
  if (typeof enabled !== 'boolean') return { code: 400, error: 'قيمة غير صالحة' };
  const before = featureOn(key);
  db.prepare('INSERT INTO feature_flags(key,enabled,updated_at,updated_by) VALUES(?,?,?,?) ON CONFLICT(key) DO UPDATE SET enabled=excluded.enabled, updated_at=excluded.updated_at, updated_by=excluded.updated_by')
    .run(key, enabled ? 1 : 0, new Date().toISOString(), user ? user.username : '-');
  audit(user, 'feature.toggle', 'settings', key, `${before ? 'on' : 'off'} إلى ${enabled ? 'on' : 'off'}`);
  return { ok: true, key, enabled, was: before };
}
// ميدلوير: بيمنع مسارات الميزة المقفولة قبل أي صلاحية أو كتابة
function gate(req, res, next) {
  const key = featureOfPath(req.path);
  if (!key || featureOn(key)) return next();
  try { audit(req.user, 'feature_blocked', key, req.method + ' ' + req.path); } catch (e) { /* audit must never block the answer */ }
  return res.status(403).json({ error: 'feature_disabled', feature: key, message: 'الميزة دي مقفولة من الإدارة العليا' });
}
function list(user) {
  const canEdit = !!(user && ['owner', 'admin', 'general_manager'].includes(user.role));
  return { can_edit: canEdit, features: FEATURES.map((f) => ({ key: f.key, name_ar: f.name_ar, desc_ar: f.desc_ar, locked: !!f.locked, enabled: featureOn(f.key), can_edit: canEdit })) };
}

module.exports = { FEATURES, BY_KEY, featureOn, featureMap, featureOfPath, setFeature, gate, list };
