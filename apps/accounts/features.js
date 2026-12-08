// سجل الميزات (v3.3) — نفس نمط الكاشير (server/features.js) على دفتر الحسابات.
// كل ميزة اختيارية لها مفتاح ثابت، اسم عربي، وصف، الشاشة اللي بتنتمي لها، والمسارات اللي بتملكها، والافتراضي شغالة.
// الإدارة العليا بس (role === 'top') تقدر تقفلها أو تفتحها، وكل تغيير بيتسجل في السجل (audit).
// مقفولة يعني: الشاشة بتختفي من التبويبات، مساراتها بترجع 403 {error:'feature_disabled'}، والقيود القديمة بتفضل في الداتابيز
// وبتتقري من التقارير وميزان المراجعة. مفيش صف في feature_flags = شغالة، فمفيش حاجة تتقفل بالغلط على داتابيز جديدة أو قديمة.
// الميزات الأساسية موجودة في السجل (locked) عشان الشاشة تعرض التطبيق كله، بس ما تتقفلش.
const FEATURE_REGISTRY = [
  { key: 'today', name_ar: 'اليوم', desc_ar: 'ملخص اليوم وتقفيلات الأيام', screen: 'today', paths: [], locked: true },
  { key: 'journal', name_ar: 'القيود', desc_ar: 'دفتر القيود المزدوجة والمرتجع', screen: 'journal', paths: [], locked: true },
  { key: 'expense', name_ar: 'مصروف', desc_ar: 'تسجيل المصروفات', screen: 'expense', paths: [], locked: true },
  { key: 'reports', name_ar: 'التقارير', desc_ar: 'ميزان المراجعة وقائمة الدخل والميزانية والضريبة', screen: 'reports', paths: [], locked: true },
  { key: 'users', name_ar: 'المستخدمين', desc_ar: 'المستخدمون والصلاحيات', screen: 'users', paths: [], locked: true },
  { key: 'settings', name_ar: 'الإعدادات', desc_ar: 'إعدادات الضريبة وتقفيل الشهور', screen: 'settings', paths: [], locked: true },
  { key: 'assets', name_ar: 'الأصول', desc_ar: 'الأصول الثابتة وإهلاكها', screen: 'assets', paths: ['/api/assets'] },
  { key: 'staff', name_ar: 'الموظفين والمرتبات', desc_ar: 'حركة الموظفين وصرف المرتبات', screen: 'staff', paths: ['/api/staff', '/api/salary-payment'] },
  { key: 'vendors', name_ar: 'الموردون والمدفوعات', desc_ar: 'أرصدة الموردين ومدفوعاتهم', screen: 'reports', paths: ['/api/vendors', '/api/vendor-payment', '/api/vendor-statement'] },
  { key: 'customers', name_ar: 'العملاء والتحصيل', desc_ar: 'فواتير العملاء وتحصيلاتهم', screen: 'reports', paths: ['/api/customers', '/api/customer-invoice', '/api/customer-receipt', '/api/customer-statement'] },
  { key: 'cheques', name_ar: 'الشيكات', desc_ar: 'الشيكات الواردة والصادرة وتحصيلها', screen: 'reports', paths: ['/api/cheques'] },
  { key: 'aging', name_ar: 'أعمار الديون', desc_ar: 'أعمار أرصدة الموردين والعملاء', screen: 'reports', paths: ['/api/reports/ap-aging', '/api/reports/ar-aging'] },
  { key: 'assistant', name_ar: 'المساعد', desc_ar: 'مساعد الأسئلة داخل الدفتر', screen: 'assistant', paths: ['/api/assistant'] },
  { key: 'backup', name_ar: 'النسخ الاحتياطي', desc_ar: 'نسخة احتياطية واسترجاع', screen: 'settings', paths: ['/api/backup'] },
];
const byKey = Object.fromEntries(FEATURE_REGISTRY.map((f) => [f.key, f]));
function ensureFeatureTable(db) {
  db.exec('CREATE TABLE IF NOT EXISTS feature_flags (key TEXT PRIMARY KEY, enabled INTEGER NOT NULL DEFAULT 1, updated_by TEXT, updated_at TEXT)');
}
function featureEnabled(db, key) {
  const f = byKey[key]; if (!f) return true;
  if (f.locked) return true;
  const r = db.prepare('SELECT enabled FROM feature_flags WHERE key = ?').get(key);
  return r ? !!r.enabled : true;
}
// المسار ده مملوك لميزة مقفولة؟ بيرجع الميزة، أو null لو مفيش.
function disabledFor(db, pathname) {
  for (const f of FEATURE_REGISTRY) {
    if (!f.paths.length || f.locked) continue;
    if (f.paths.some((p) => pathname === p || pathname.startsWith(p + '/'))) {
      if (!featureEnabled(db, f.key)) return f;
    }
  }
  return null;
}
function listFeatures(db, canEdit) {
  return FEATURE_REGISTRY.map((f) => ({ key: f.key, name_ar: f.name_ar, desc_ar: f.desc_ar, app: 'ledger', screen: f.screen, default: true, locked: !!f.locked, enabled: featureEnabled(db, f.key), who: 'الإدارة العليا', can_edit: !!canEdit && !f.locked }));
}
function setFeature(db, key, enabled, who) {
  const old = featureEnabled(db, key);
  db.prepare("INSERT INTO feature_flags(key, enabled, updated_by, updated_at) VALUES (?,?,?,datetime('now','localtime')) ON CONFLICT(key) DO UPDATE SET enabled=excluded.enabled, updated_by=excluded.updated_by, updated_at=excluded.updated_at").run(key, enabled ? 1 : 0, who || '');
  return old;
}
function featureMap(db) {
  return Object.fromEntries(FEATURE_REGISTRY.filter((f) => !f.locked).map((f) => [f.key, featureEnabled(db, f.key)]));
}
module.exports = { FEATURE_REGISTRY, FEATURE_BY_KEY: byKey, ensureFeatureTable, featureEnabled, disabledFor, listFeatures, setFeature, featureMap };
