// أيقونات الأصناف: رسمة لكل صنف، وأيقونة القسم كأساس.
// مصدر واحد للكاشير وشاشة الأصناف.

// 1) الاسم بيقول نوع الصنف: دي أدق من القسم
function iconByName(name) {
  const s = String(name || '');
  if (/جمبري|روبيان|قشري|كابوريا|سبيط|كاليماري/.test(s)) return 'waves';
  if (/سمك|أسماك|اسماك|بوري|بلطي|قاروص|دنيس|سلمون|تونة/.test(s)) return 'fish';
  if (/شورب|شربة|شوربة/.test(s)) return 'soup';
  if (/أرز|ارز|رز/.test(s)) return 'wheat';
  if (/مكرون|معكرون|باستا|نودلز|اسباجتي/.test(s)) return 'utensils-crossed';
  if (/طاجن|طواجن/.test(s)) return 'cooking-pot';
  if (/سلط|تبول/.test(s)) return 'salad';
  if (/بطاطس|جانبي|مقبلات|مخلل/.test(s)) return 'carrot';
  if (/مشروب|عصير|شاي|قهوة|بيبسي|كولا|مياه|سفن/.test(s)) return 'cup-soda';
  if (/حلو|ديسر|كيك|بسبوسة|أم علي|ام علي|مهلبية/.test(s)) return 'cake';
  if (/جريل|مشوي|شواية|فحم/.test(s)) return 'flame';
  return '';
}

// 2) القسم: الأساس
function catIconFor(label) {
  const s = String(label || '');
  if (/صواني|صينية/.test(s)) return 'hand-platter';
  if (/شورب/.test(s)) return 'soup';
  if (/أرز|ارز/.test(s)) return 'wheat';
  if (/مكرون|معكرون/.test(s)) return 'utensils-crossed';
  if (/طواجن|طاجن/.test(s)) return 'cooking-pot';
  if (/جانبي/.test(s)) return 'carrot';
  if (/سلط/.test(s)) return 'salad';
  if (/سمك|أسماك|اسماك|قشري/.test(s)) return 'fish';
  if (/مشروب|عصير/.test(s)) return 'cup-soda';
  if (/حلو|ديسر/.test(s)) return 'cake';
  if (/وجب/.test(s)) return 'utensils';
  return 'utensils';
}

// 3) لو الصنف مش واضح من اسمه (زي «صينية سمك مشكل»): بنلف على أشكال مناسبة للقسم
// بالتبادل حسب رقم الصنف، فأي كارتين جنب بعض مش بيطلعوا بنفس الرسمة.
const CAT_CYCLE = {
  'hand-platter': ['hand-platter', 'fish', 'cooking-pot', 'flame', 'utensils', 'salad'],
  soup: ['soup', 'cooking-pot', 'flame', 'utensils'],
  wheat: ['wheat', 'utensils-crossed', 'hand-platter'],
  'utensils-crossed': ['utensils-crossed', 'wheat', 'flame'],
  'cooking-pot': ['cooking-pot', 'flame', 'hand-platter', 'soup'],
  carrot: ['carrot', 'salad', 'utensils'],
  salad: ['salad', 'carrot', 'utensils'],
  fish: ['fish', 'waves', 'flame'],
  'cup-soda': ['cup-soda', 'cake'],
  cake: ['cake', 'cup-soda'],
  utensils: ['utensils', 'flame', 'hand-platter', 'fish'],
};

function catLabelOf(p, categories, lang) {
  const c = (categories || []).find(x => x.id === p?.category_id);
  return c ? (c.label || (lang === 'ar' ? c.name_ar : c.name_en)) : '';
}

// الافتراضي (من غير ما نحسب الأيقونة اللي اتحددت للصنف نفسه)
function defaultIconFor(p, categories, lang) {
  const byName = iconByName(p && (p.name_ar || p.name));
  if (byName) return byName;
  const base = catIconFor(catLabelOf(p, categories, lang));
  const cycle = CAT_CYCLE[base] || [base];
  const id = Math.abs(Number(p && p.id) || 0);
  return cycle[id % cycle.length];
}

// أيقونة الكارت: اللي اتحددت للصنف، وإلا الافتراضي
function dishIconFor(p, categories, lang) {
  if (p && p.icon) return p.icon;
  return defaultIconFor(p, categories, lang);
}

export { catIconFor, defaultIconFor, dishIconFor };
