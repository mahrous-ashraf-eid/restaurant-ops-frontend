// سجل الميزات (v0.1.18) — نفس نمط الكاشير (server/features.js) على تطبيق التكاليف.
// كل ميزة اختيارية لها مفتاح ثابت، اسم عربي، وصف، الشاشة اللي بتنتمي لها، والمسارات اللي بتملكها، والافتراضي شغالة.
// الإدارة العليا (مالك / مدير عام) بس تقدر تقفلها أو تفتحها من شاشة الإعدادات، وكل تغيير بيتسجل في السجل (audit).
// مقفولة يعني: الشاشة بتختفي من القايمة، مساراتها بترجع 403 {error:'feature_disabled'}، والبيانات القديمة بتفضل في الداتابيز
// وبتتقري من الشاشات اللي مش جزء من الميزة. مفيش صف في feature_flags = شغالة، فمفيش حاجة تتقفل بالغلط على داتابيز جديدة أو قديمة.
// الميزات الأساسية موجودة في السجل كمان (locked) عشان الشاشة تعرض التطبيق كله، بس ما تتقفلش.
const FEATURE_REGISTRY = [
  { key: 'dash', name_ar: 'الملخص', desc_ar: 'لوحة الملخص اليومية وتنبيهات الأسعار', screen: 'dash', paths: [], locked: true },
  { key: 'stock', name_ar: 'المخزون', desc_ar: 'أرصدة الأصناف والمخزون لكل فرع', screen: 'stock', paths: [], locked: true },
  { key: 'moves', name_ar: 'حركة المخزون', desc_ar: 'الوارد والصادر والتحويلات', screen: 'moves', paths: [], locked: true },
  { key: 'sales', name_ar: 'المبيعات', desc_ar: 'أحداث المبيعات الجاية من الكاشير', screen: 'sales', paths: [], locked: true },
  { key: 'pl', name_ar: 'الأرباح والخسائر', desc_ar: 'تقرير الدخل وتكلفة البضاعة المباعة', screen: 'pl', paths: [], locked: true },
  { key: 'users', name_ar: 'المستخدمون', desc_ar: 'المستخدمون والصلاحيات ومفاتيح الربط', screen: 'users', paths: [], locked: true },
  { key: 'set', name_ar: 'الإعدادات', desc_ar: 'إعدادات التطبيق والفروع', screen: 'set', paths: [], locked: true },
  { key: 'dishes', name_ar: 'الأطباق والوصفات', desc_ar: 'تكلفة الأطباق والوصفات وحساب الأجزاء', screen: 'dishes', paths: ['/api/dishes', '/api/recipe', '/api/portion-calc', '/api/price-hints', '/api/yield', '/api/yield-defaults', '/api/yield-test'] },
  { key: 'mods', name_ar: 'الإضافات', desc_ar: 'إضافات الأطباق وتكلفتها', screen: 'mods', paths: ['/api/modifiers'] },
  { key: 'prod', name_ar: 'الإنتاج', desc_ar: 'تحويل المكونات لأطباق وتسجيل الإنتاج', screen: 'prod', paths: ['/api/production'] },
  { key: 'count', name_ar: 'الجرد', desc_ar: 'الجرد الدوري وفروق الجرد', screen: 'count', paths: ['/api/counts'] },
  { key: 'stocktake', name_ar: 'جرد كامل (ورقة)', desc_ar: 'ورقة جرد كامل لكل الأصناف', screen: 'stocktake', paths: ['/api/stocktake', '/api/stocktake-sheet', '/api/stocktakes'] },
  { key: 'bal', name_ar: 'الأرصدة أول وآخر المدة', desc_ar: 'رصيد كل صنف أول وآخر الفترة', screen: 'bal', paths: ['/api/stock-balance', '/api/consistency'] },
  { key: 'var', name_ar: 'الفعلي مقابل النظري', desc_ar: 'تحليل الفروق بين الاستهلاك النظري والفعلي', screen: 'var', paths: ['/api/variance-analysis'] },
  { key: 'fcst', name_ar: 'توقع الطلب', desc_ar: 'توقع المبيعات وإعدادات التوقع', screen: 'fcst', paths: ['/api/forecast', '/api/forecast-settings'] },
  { key: 'waste', name_ar: 'الهالك', desc_ar: 'أسباب الهالك وأعلى الأصناف هالكًا', screen: 'waste', paths: ['/api/waste-top', '/api/waste-reasons'] },
  { key: 'sup', name_ar: 'الموردون وأسعارهم', desc_ar: 'الموردون وأسعارهم وتاريخ التوريد', screen: 'sup', paths: ['/api/suppliers', '/api/supplier-prices', '/api/supplier-history'] },
  { key: 'po', name_ar: 'اقتراح طلبية شراء', desc_ar: 'اقتراح الكميات المطلوب شراؤها', screen: 'po', paths: ['/api/purchase-suggestions'] },
  { key: 'menu', name_ar: 'هندسة المنيو', desc_ar: 'تحليل ربحية أصناف المنيو', screen: 'menu', paths: ['/api/menu-engineering'] },
  { key: 'map', name_ar: 'ربط الأصناف', desc_ar: 'ربط أصناف الكاشير بأطباق التكاليف', screen: 'map', paths: ['/api/menu-map-suggestions', '/api/unmapped', '/api/sku-map'] },
  { key: 'fish', name_ar: 'استلام السمك والاستفادة', desc_ar: 'استلام السمك ونسبة الاستفادة', screen: 'fish', paths: ['/api/fish-receipts'] },
  { key: 'cold', name_ar: 'سلسلة التبريد والجودة', desc_ar: 'حرارة التبريد وفحوصات الجودة', screen: 'cold', paths: ['/api/cold-chain', '/api/quality'] },
  { key: 'pay', name_ar: 'الموظفين والمرتبات', desc_ar: 'الموظفون والمرتبات في التكاليف', screen: 'pay', paths: ['/api/employees', '/api/payroll'] },
  { key: 'close', name_ar: 'قفل الشهر', desc_ar: 'إقفال الشهر ومقارنته', screen: 'close', paths: ['/api/month-close'] },
  { key: 'feed', name_ar: 'الربط مع تطبيق المالك', desc_ar: 'اللي تطبيق المالك بيقرأه من التكاليف', screen: 'feed', paths: ['/api/owner-feed'] },
  { key: 'assistant', name_ar: 'المساعد', desc_ar: 'مساعد الأسئلة داخل التطبيق', screen: 'assistant', paths: ['/api/assistant'] },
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
    if (f.paths.some((p) => pathname === p || pathname.startsWith(p + '/') || pathname.startsWith(p + '?')) && !featureEnabled(db, f.key)) return f;
  }
  return null;
}
function listFeatures(db, canEdit) {
  return FEATURE_REGISTRY.map((f) => ({ key: f.key, name_ar: f.name_ar, desc_ar: f.desc_ar, app: 'cost', screen: f.screen, default: true, locked: !!f.locked, enabled: featureEnabled(db, f.key), who: 'الإدارة العليا (مالك، مدير عام)', can_edit: !!canEdit && !f.locked }));
}
function setFeature(db, key, enabled, who) {
  const old = featureEnabled(db, key);
  db.prepare("INSERT INTO feature_flags(key, enabled, updated_by, updated_at) VALUES (?,?,?,datetime('now','localtime')) ON CONFLICT(key) DO UPDATE SET enabled=excluded.enabled, updated_by=excluded.updated_by, updated_at=excluded.updated_at").run(key, enabled ? 1 : 0, who || '');
  return old;
}
module.exports = { FEATURE_REGISTRY, FEATURE_BY_KEY: byKey, ensureFeatureTable, featureEnabled, disabledFor, listFeatures, setFeature };
