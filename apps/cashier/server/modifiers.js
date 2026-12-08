// Cooking-method modifiers (تسويات): a fixed-code catalog shared with the cost
// app (contract: items[i].modifiers = [{ code, qty? }]). A modifier is a cooking
// choice only — it never changes the price. The cost app owns the material
// consumption definition per code and deducts on paid / returns on refund /
// treats as waste on waste events. Unknown codes are accepted by consumers.
// 'special' (تسوية خاصة) carries the cashier's free-text note in the order line's
// existing note field and inside the modifier object as { note }.
export const MODIFIERS = [
  { code: 'grill', ar: 'مشوي', en: 'Grilled' },
  { code: 'fry', ar: 'مقلي', en: 'Fried' },
  { code: 'singari', ar: 'سنجاري', en: 'Singari' },
  { code: 'oven', ar: 'صينية فرن', en: 'Oven tray' },
  { code: 'lemon_oil', ar: 'زيت وليمون', en: 'Lemon & oil' },
  { code: 'special', ar: 'تسوية خاصة', en: 'Special' },
];

export const MODIFIER_CODES = MODIFIERS.map((m) => m.code);

export function modifierLabel(code, lang = 'ar') {
  const m = MODIFIERS.find((x) => x.code === code);
  return m ? (lang === 'en' ? m.en : m.ar) : String(code || '');
}

// DB-backed catalog (cook_methods table): the owner/manager can add methods at
// runtime. Code is fixed at creation (it is the cost-contract key); the cost
// app owns the ingredient definition per code. Static MODIFIERS above stays as
// the offline fallback.
export function loadMethodLabels(db, lang = 'ar') {
  try {
    const rows = db.prepare('SELECT code, name_ar, name_en FROM cook_methods WHERE active = 1').all();
    const m = {};
    for (const r of rows) m[r.code] = lang === 'en' ? (r.name_en || r.name_ar) : r.name_ar;
    return m;
  } catch (e) { return {}; }
}

export function activeMethodCodes(db) {
  try { return db.prepare('SELECT code FROM cook_methods WHERE active = 1').all().map((r) => r.code); }
  catch (e) { return MODIFIER_CODES; }
}

export const METHOD_CODE_RE = /^[a-z0-9_-]{1,30}$/;
