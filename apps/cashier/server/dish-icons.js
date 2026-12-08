// أيقونات الأصناف المسموح بيها — مصدر واحد للسيرفر والواجهة.
// كل اسم هنا موجود في src/icons.json (نفس مجموعة Lucide المحزومة)، فاللي بيتخزن في الداتابيز
// بيرسم دايمًا؛ ولو الاسم مش هنا الطلب بيترفض بدل ما تتخزن أيقونة مش موجودة وتطلع مربع فاضي.
export const DISH_ICONS = [
  'fish', 'waves', 'hand-platter', 'soup', 'wheat', 'utensils-crossed', 'cooking-pot',
  'carrot', 'salad', 'cup-soda', 'cake', 'utensils', 'flame', 'scale', 'box', 'tag',
];

const SET = new Set(DISH_ICONS);

// '' أو null = «افتراضي حسب القسم». أي اسم مش في القايمة بيرجع null (يعني مرفوض).
export function cleanIcon(v) {
  const s = String(v ?? '').trim();
  if (!s) return '';
  return SET.has(s) ? s : null;
}
