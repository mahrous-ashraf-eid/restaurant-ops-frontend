'use strict';
// v2.24: سجل الميزات — نفس نمط الكاشير والتكاليف والحسابات.
// كل ميزة ليها مفتاح واسم عربي ووصف والشاشة اللي بتنتمي لها ومسارات الـAPI اللي بتملكها.
// الأساسية (locked) مينفعش تتقفل. الاختيارية افتراضيها شغالة، ومفيش صف في feature_flags = شغالة،
// فقاعدة بيانات قديمة أو جديدة مبتقفلش حاجة بالغلط.
// لما ميزة تتقفل: تبويبها بيختفي، ومساراتها بترد 403 feature_disabled، والبيانات القديمة بتفضل مقروءة من التقارير.

const FEATURES = [
  // ---------- أساسية: مينفعش تتقفل ----------
  { key: 'home', name_ar: 'الرئيسية', desc_ar: 'لوحة المخزن: الأرصدة والنواقص وأقرب أصناف للنفاد', screen: 'الرئيسية', locked: true, paths: [] },
  { key: 'stock', name_ar: 'المخزون', desc_ar: 'أرصدة الأصناف والدفعات وقيمة المخزن', screen: 'المخزون', locked: true, paths: [] },
  { key: 'receive', name_ar: 'الاستلام', desc_ar: 'استلام من الموردين وتسجيل الحرارة والصلاحية', screen: 'استلام', locked: true, paths: [] },
  { key: 'issue', name_ar: 'الصرف للفروع', desc_ar: 'صرف أصناف من المخزن للفرع', screen: 'صرف لفرع', locked: true, paths: [] },
  { key: 'transfer', name_ar: 'التحويل بين الفروع', desc_ar: 'طلب وبعت واستلام بين الفروع', screen: 'تحويل بين الفروع', locked: true, paths: [] },
  { key: 'moves', name_ar: 'الحركات', desc_ar: 'كل حركة داخلة أو خارجة على المخزن', screen: 'الحركات', locked: true, paths: [] },
  { key: 'settings', name_ar: 'إعدادات التشغيل', desc_ar: 'أرقام التشغيل اللي بتغيّرها الإدارة العليا', screen: 'إعدادات التشغيل', locked: true, paths: [] },

  // ---------- اختيارية ----------
  { key: 'waste', name_ar: 'تسجيل الهالك', desc_ar: 'تسجيل الأصناف التالفة وتقييمها بطريقة التقييم المختارة', screen: 'هالك', paths: ['/api/waste'] },
  { key: 'count', name_ar: 'الجرد', desc_ar: 'جرد فعلي للكميات وتسويات الفرق', screen: 'جرد', paths: ['/api/count', '/api/counts'] },
  { key: 'po', name_ar: 'الموردين وأوامر الشراء', desc_ar: 'بيانات الموردين وأوامر الشراء والاستلام عليها', screen: 'موردين وأوامر شراء', paths: ['/api/po', '/api/suppliers'] },
  { key: 'reorder', name_ar: 'إعادة الطلب', desc_ar: 'حد الطلب لكل صنف واقتراح الكميات الناقصة', screen: 'إعادة الطلب', paths: ['/api/reorder', '/api/par'] },
  { key: 'alerts', name_ar: 'التنبيهات', desc_ar: 'تنبيهات النواقص والصلاحية القريبة والحرارة', screen: 'تنبيهات', paths: ['/api/alerts'] },
  { key: 'link', name_ar: 'الربط مع التكاليف', desc_ar: 'مفاتيح الربط وطابور إرسال البيانات لتطبيق التكاليف', screen: 'الربط', paths: ['/api/keys', '/api/outbox'] },
  { key: 'users', name_ar: 'المستخدمين', desc_ar: 'إضافة المستخدمين وأدوارهم وفروعهم', screen: 'المستخدمين', paths: ['/api/users'] },
  { key: 'backup', name_ar: 'النسخ الاحتياطي', desc_ar: 'تنزيل نسخة من قاعدة البيانات واسترجاعها', screen: 'نسخة احتياطية', paths: ['/api/backup'] },
  { key: 'roles', name_ar: 'الصلاحيات', desc_ar: 'توزيع الصلاحيات على الأدوار', screen: 'الصلاحيات', paths: ['/api/roles'] },
  { key: 'dayclose', name_ar: 'إقفال اليوم', desc_ar: 'إقفال يوم المخزن وسجل الإقفالات', screen: 'إقفال اليوم', paths: ['/api/day-close'] },
  { key: 'audit', name_ar: 'السجل', desc_ar: 'سجل العمليات: مين عمل إيه وامتى', screen: 'السجل', paths: ['/api/audit'] },
  { key: 'assistant', name_ar: 'مساعد المخزن', desc_ar: 'أسئلة عربية عن أرقام المخزن الحية', screen: 'مساعد المخزن', paths: ['/api/assistant'] },
];

const BY_KEY = Object.fromEntries(FEATURES.map((f) => [f.key, f]));
// أطول مسار الأول: عشان /api/counts ما يتغطاش بـ/api/count بالغلط
const GATED = FEATURES.filter((f) => !f.locked && f.paths.length)
  .flatMap((f) => f.paths.map((p) => ({ key: f.key, p })))
  .sort((a, b) => b.p.length - a.p.length);

// مسار الطلب → مفتاح الميزة اللي بتملكه (أو null لو مفيش ميزة بتملكه)
function featureOfPath(pathname) {
  const p = String(pathname || '');
  const hit = GATED.find((g) => p === g.p || p.startsWith(g.p + '/'));
  return hit ? hit.key : null;
}

module.exports = { FEATURES, BY_KEY, featureOfPath };
