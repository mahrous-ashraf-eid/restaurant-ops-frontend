// Feature registry (v2.30). Every optional module has a fixed key, an Arabic name and description, the screen it belongs to,
// the API paths it owns, and a default of ON. Top management turns a feature off or on from Settings; each change is audit-logged.
// OFF means: the screen is hidden, the feature's paths answer 403 {error:'feature_disabled'}, and the data already saved stays in the
// database and stays readable through the screens that are not part of the feature (bills, reports, audit).
// Core modules are listed too (locked: true) so the registry shows the whole app, but they cannot be switched off.
// No row in feature_flags means ON, so nothing can be switched off by accident on a fresh or upgraded database.
export const FEATURE_REGISTRY = [
  { key: 'pos', name_ar: 'نقطة البيع', desc_ar: 'تسجيل الطلبات والدفع والفواتير', screen: 'pos', paths: [], locked: true },
  { key: 'bills', name_ar: 'الفواتير', desc_ar: 'سجل الفواتير والمرتجع', screen: 'bills', paths: [], locked: true },
  { key: 'shifts', name_ar: 'الورديات', desc_ar: 'فتح وقفل الوردية وتقرير Z', screen: 'shifts', paths: [], locked: true },
  { key: 'reports', name_ar: 'التقارير', desc_ar: 'تقارير المبيعات واليومية', screen: 'reports', paths: [], locked: true },
  { key: 'sync', name_ar: 'مزامنة الأحداث', desc_ar: 'إرسال المبيعات والأحداث للدفتر والتكاليف والمالك', screen: 'sync', paths: [], locked: true },
  { key: 'delivery', name_ar: 'الدليفري', desc_ar: 'لوحة التوصيل والطيارين والمناطق وتوزيع الطلبات', screen: 'delivery', paths: ['/delivery', '/drivers', '/zones'] },
  { key: 'tables', name_ar: 'الطاولات والصالة', desc_ar: 'الطاولات والأدوار والكباتن وكود QR للطاولة', screen: 'tables', paths: ['/tables', '/floors', '/captains'] },
  { key: 'kitchen', name_ar: 'شاشة المطبخ', desc_ar: 'طلبات المطبخ وإحصائياتها', screen: 'kitchen', paths: ['/kitchen'] },
  { key: 'vault', name_ar: 'الخزينة', desc_ar: 'حركة الخزينة والتحصيلات والمدفوعات', screen: 'vault', paths: ['/vault'] },
  { key: 'daily_prices', name_ar: 'أسعار اليوم', desc_ar: 'تسعير السمك اليومي', screen: 'dailyprices', paths: ['/products/daily-prices'] },
  { key: 'winback', name_ar: 'استرجاع العملاء', desc_ar: 'قايمة العملاء اللي غابوا لفترة', screen: 'customers', paths: ['/customers/winback.csv'] },
  { key: 'analysis', name_ar: 'التحليلات الذكية', desc_ar: 'هندسة المنيو وتوقع السمك وإعادة الطلب', screen: 'reports', paths: ['/analysis'] },
  { key: 'fraud_signals', name_ar: 'إشارات الاحتيال', desc_ar: 'تنبيهات الإلغاء والخصم والمرتجع الغريبة', screen: 'reports', paths: ['/fraud-signals'] },
  { key: 'link_pairing', name_ar: 'كود الربط', desc_ar: 'كود ربط التطبيقات التانية بالكاشير — صلاحيته 10 دقايق ولمرة واحدة', screen: 'sync', paths: ['/link/pending', '/link/cancel'] },
  { key: 'assistant', name_ar: 'المساعد', desc_ar: 'مساعد الأسئلة داخل التطبيق', screen: 'guide', paths: ['/assistant'] },
  { key: 'checklist', name_ar: 'قايمة الفتح والإغلاق', desc_ar: 'خطوات بداية ونهاية اليوم', screen: 'shifts', paths: ['/checklist'] },
  { key: 'expenses', name_ar: 'مصروفات الدرج', desc_ar: 'تسجيل المصروفات النقدية من الدرج', screen: 'shifts', paths: ['/expenses'] },
  { key: 'purchases', name_ar: 'المشتريات والموردين', desc_ar: 'أوامر الشراء والموردين من الكاشير', screen: 'reports', paths: ['/purchases', '/suppliers'] },
  { key: 'eta_sim', name_ar: 'الفاتورة الإلكترونية (محاكاة محلية)', desc_ar: 'محاكاة محلية فقط، مش ربط بمصلحة الضرائب', screen: 'bills', paths: ['/eta'] },
];
const byKey = Object.fromEntries(FEATURE_REGISTRY.map((f) => [f.key, f]));
export function ensureFeatureTable(db) {
  db.exec('CREATE TABLE IF NOT EXISTS feature_flags (key TEXT PRIMARY KEY, enabled INTEGER NOT NULL DEFAULT 1, updated_by TEXT, updated_at TEXT)');
}
export function featureEnabled(db, key) {
  const f = byKey[key]; if (!f) return true;
  if (f.locked) return true;
  const r = db.prepare('SELECT enabled FROM feature_flags WHERE key = ?').get(key);
  return r ? !!r.enabled : true;
}
export function listFeatures(db, canEdit) {
  return FEATURE_REGISTRY.map((f) => ({ key: f.key, name_ar: f.name_ar, desc_ar: f.desc_ar, app: 'cashier', screen: f.screen, default: true, locked: !!f.locked, enabled: featureEnabled(db, f.key), who: 'الإدارة العليا (مالك، أدمن، مدير عام)', can_edit: !!canEdit && !f.locked }));
}
// Express middleware: a path owned by a disabled feature answers 403. Paths of enabled and core features pass untouched.
export function featureGuard(db) {
  return (req, res, next) => {
    // a delivery order is also a use of the delivery feature
    if (req.method === 'POST' && req.path === '/orders' && req.body && typeof req.body === 'object' && req.body.order_type === 'delivery' && !featureEnabled(db, 'delivery'))
      return res.status(403).json({ error: 'feature_disabled', feature: 'delivery', message: `ميزة «${byKey.delivery.name_ar}» مقفولة من الإدارة العليا` });
    for (const f of FEATURE_REGISTRY) {
      if (!f.paths.length || f.locked) continue;
      if (f.paths.some((p) => req.path === p || req.path.startsWith(p + '/')) && !featureEnabled(db, f.key))
        return res.status(403).json({ error: 'feature_disabled', feature: f.key, message: `ميزة «${f.name_ar}» مقفولة من الإدارة العليا` });
    }
    next();
  };
}
export function setFeature(db, key, enabled, who) {
  const old = featureEnabled(db, key);
  db.prepare("INSERT INTO feature_flags(key, enabled, updated_by, updated_at) VALUES (?,?,?,datetime('now','localtime')) ON CONFLICT(key) DO UPDATE SET enabled=excluded.enabled, updated_by=excluded.updated_by, updated_at=excluded.updated_at").run(key, enabled ? 1 : 0, who || '');
  return old;
}
export { byKey as FEATURE_BY_KEY };
