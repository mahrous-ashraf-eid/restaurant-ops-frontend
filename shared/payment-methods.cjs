// المصدر الوحيد لأسماء طرق الدفع في المنظومة.
// الكاشير بيسجّل الاسم، والتكاليف بتقبل أي اسم — والمجهول بيتحفظ باسمه مش بيترفض،
// وبيتجمّع في خانة «غير معروف» عشان يبان. قايمة مكررة في تطبيقين = بيعة بتضيع في السكوت.
const KNOWN = ['cash', 'card', 'vodafone_cash', 'instapay', 'deferred'];
const isKnown = (m) => KNOWN.includes(String(m || ''));
const normalize = (m) => (isKnown(m) ? String(m) : 'unknown');
module.exports = { KNOWN, isKnown, normalize };
