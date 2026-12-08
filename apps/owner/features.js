'use strict';
/* v2.24: سجل الميزات — نفس نمط الكاشير والتكاليف والحسابات والمخزن وتقم.
   الأساسية مينفعش تتقفل. الاختيارية افتراضيها شغالة، ومفيش صف في feature_flags = شغالة.
   ميزة مقفولة: تبويبها بيختفي من الشريط، ومسارات الـAPI اللي بتملكها بترد 403 feature_disabled،
   والبيانات القديمة بتفضل مقروءة من التقارير والتصدير. */

const FEATURES = [
  // ---------- أساسية ----------
  { key: 'overview', name_ar: 'نظرة عامة', desc_ar: 'لوحة اليوم: المبيعات والتكاليف والمقارنة السريعة', tab: 'overview', locked: true, paths: ['/api/overview'] },
  { key: 'settings', name_ar: 'الإعدادات', desc_ar: 'إعدادات التطبيق والنسخ الاحتياطي', tab: 'settings', locked: true, paths: ['/api/settings'] },
  { key: 'users', name_ar: 'المستخدمون', desc_ar: 'حسابات الدخول وصلاحياتها وفروعها', tab: 'users', locked: true, paths: ['/api/users'] },
  { key: 'roles', name_ar: 'الصلاحيات', desc_ar: 'توزيع الصلاحيات على الأدوار', tab: 'roles', locked: true, paths: ['/api/roles'] },
  { key: 'links', name_ar: 'ربط التطبيقات', desc_ar: 'ربط التطبيقات على نفس الجهاز أو على جهاز تاني بكود', tab: 'links', locked: true, paths: [] },

  // ---------- اختيارية ----------
  { key: 'finance', name_ar: 'الحسابات والمالية', desc_ar: 'الإيراد والتكلفة والربح والالتزامات', tab: 'finance', paths: ['/api/finance'] },
  { key: 'costs', name_ar: 'مراقبة التكاليف', desc_ar: 'تكلفة الأطباق والمواد والانحرافات', tab: 'costs', paths: ['/api/costs', '/api/cost-trace'] },
  { key: 'analytics', name_ar: 'التحليلات', desc_ar: 'تحليلات المبيعات والاتجاهات', tab: 'analytics', paths: ['/api/analytics'] },
  { key: 'compare', name_ar: 'مقارنة الفروع', desc_ar: 'مقارنة أداء الفروع جنب بعض', tab: 'compare', paths: ['/api/compare'] },
  { key: 'orders', name_ar: 'الطلبات والتوصيل', desc_ar: 'الطلبات الحية وسجل الطلبات والفواتير', tab: 'orders', paths: ['/api/orders', '/api/live-orders', '/api/live-order', '/api/records', '/api/receipt'] },
  { key: 'customers', name_ar: 'العملاء والموردون', desc_ar: 'الاحتفاظ بالعملاء وكشوف الموردين', tab: 'customers', paths: ['/api/customers', '/api/supplier-statement', '/api/suppliers/share'] },
  { key: 'alerts', name_ar: 'التنبيهات', desc_ar: 'تنبيهات الأسعار والنواقص', tab: 'alerts', paths: ['/api/alerts'] },
  { key: 'hr', name_ar: 'الموارد البشرية', desc_ar: 'الحضور والمرتبات من تطبيق تقم', tab: 'hr', paths: ['/api/hr', '/api/hr-trace'] },
  { key: 'quality', name_ar: 'الجودة', desc_ar: 'متابعة الجودة والشكاوى', tab: 'quality', paths: ['/api/quality'] },
  { key: 'production', name_ar: 'الإنتاج', desc_ar: 'خطة الإنتاج والكميات المنتجة', tab: 'production', paths: ['/api/production'] },
  { key: 'inventory', name_ar: 'المخزون والموردين', desc_ar: 'حركات المخزن والأرصدة من تطبيق المخزن', tab: 'inventory', paths: ['/api/inventory', '/api/wh-moves', '/api/wh-trace'] },
  { key: 'menu', name_ar: 'قائمة الطعام والأسعار', desc_ar: 'الأصناف والأسعار والتكلفة المخططة', tab: 'menu', paths: ['/api/menu', '/api/menu-engineering', '/api/menu/update', '/api/menu/recipe-template'] },
  { key: 'targets', name_ar: 'أهداف الإدارة', desc_ar: 'أهداف المبيعات والتكلفة ومتابعتها', tab: 'targets', paths: ['/api/targets'] },
  { key: 'auditlog', name_ar: 'سجل الإجراءات', desc_ar: 'آخر 100 إجراء: مين عمل إيه وامتى', tab: 'auditlog', paths: ['/api/auditlog'] },
  { key: 'assistant', name_ar: 'المساعد الذكي', desc_ar: 'أسئلة عربية على أرقام التطبيق', tab: null, paths: ['/api/assistant'] },
];

const BY_KEY = Object.fromEntries(FEATURES.map((f) => [f.key, f]));
const GATED = FEATURES.filter((f) => !f.locked && f.paths.length)
  .flatMap((f) => f.paths.map((p) => ({ key: f.key, p })))
  .sort((a, b) => b.p.length - a.p.length);

function featureOfPath(pathname) {
  const p = String(pathname || '');
  const hit = GATED.find((g) => p === g.p || p.startsWith(g.p + '/'));
  return hit ? hit.key : null;
}

module.exports = { FEATURES, BY_KEY, featureOfPath };
