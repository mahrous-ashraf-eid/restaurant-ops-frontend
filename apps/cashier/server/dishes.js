// v2.74 — الطبق صف واحد، والفرع علاقة (BACKLOG §٥٥)
// قبل كده: كل فرع كان بيعمل صف منتج مستقل، فالطبق الواحد موجود 3–4 مرات بأسماء متطابقة.
// أي تقرير بيجمع بـproduct_id كان بيقسّم إيراد الطبق على صفوف. الحل: جدول dishes
// بمفتاح اسم مطبَّع، وproducts.dish_id بيشاور عليه، والتقارير بتجمع على dish_id.
// الأسعار والمخزون بيفضلوا لكل فرع زي ما هما — اللي بقى واحد هو هوية الطبق.

// تطبيع الاسم: نفس اللي الهب بيعمله في طبقة العرض، عشان الرقمين يتفقوا
export function nameKey(name) {
  let s = String(name == null ? '' : name);
  try { s = s.normalize('NFKC'); } catch (e) { /* محرك قديم */ }
  s = s.replace(/[\u064B-\u0652\u0670\u0640]/g, ''); // تشكيل وتطويل
  s = s.replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي').replace(/ة/g, 'ه');
  s = s.replace(/[\u200B-\u200F\u202A-\u202E]/g, ''); // محارف اتجاه مخفية
  s = s.replace(/\s+/g, ' ').trim().toLowerCase();
  return s;
}

// v2.75: الوحدة جزء من هوية الطبق. "سبيط" بالكجم (خام) و"سبيط" بالطبق (جاهز) صنفين مختلفين،
// وكانوا بيتجمّعوا في طبق واحد لأن الاسم لوحده هو المفتاح. الوحدات المترادفة بتتوحّد، والمقاسات لأ.
export function unitClass(unit) {
  let s = String(unit == null ? '' : unit);
  try { s = s.normalize('NFKC'); } catch (e) { }
  s = s.replace(/[\u064B-\u0652\u0670\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/\s+/g, ' ').trim().toLowerCase();
  if (!s) return '';
  if (/^(كجم|كج|كيلو|كيلوجرام|كيلو جرام|kg|kgs|kilogram|kilograms)$/.test(s)) return 'kg';
  if (/^(جرام|جم|g|gram|grams)$/.test(s)) return 'g';
  if (/^(لتر|ل|liter|litre|l)$/.test(s)) return 'l';
  if (/^(طبق|صحن|plate|dish)$/.test(s)) return 'plate';
  return s;
}

export function dishKey(name, unit) {
  const k = nameKey(name);
  const u = unitClass(unit);
  return u ? k + '|' + u : k;
}

// migration: الجدول + العمود + تعبئة الصفوف الموجودة
export function migrateDishes(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS dishes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    key TEXT NOT NULL UNIQUE,
    name_ar TEXT NOT NULL,
    is_supply INTEGER DEFAULT 0,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`);
  const cols = db.prepare('PRAGMA table_info(products)').all().map((c) => c.name);
  if (!cols.includes('dish_id')) db.exec('ALTER TABLE products ADD COLUMN dish_id INTEGER');
  db.exec('CREATE INDEX IF NOT EXISTS idx_products_dish ON products(dish_id)');
  backfillDishes(db);
  // v2.75: مفاتيح الطبق بقت فيها الوحدة، فصفوف قديمة ممكن تفضل من غير منتجات — تتشال
  try { db.exec('DELETE FROM dishes WHERE id NOT IN (SELECT dish_id FROM products WHERE dish_id IS NOT NULL)'); } catch (e) { }
}

// كل منتج ليه dish_id؛ الاسم الأول اللي اتشاف هو اللي بيتسجل كاسم الطبق
export function backfillDishes(db) {
  // is_supply ممكن يكون لسه ماتضافش على قاعدة جديدة — الترحيل لازم يشتغل قبل وبعد العمود
  const pcols = db.prepare('PRAGMA table_info(products)').all().map((c) => c.name);
  const supplySel = pcols.includes('is_supply') ? 'COALESCE(is_supply,0)' : '0';
  const unitSel = pcols.includes('unit') ? 'unit' : "''";
  const rows = db.prepare(`SELECT id, name_ar, ${supplySel} AS is_supply, dish_id, ${unitSel} AS unit FROM products ORDER BY id`).all();
  const findDish = db.prepare('SELECT id FROM dishes WHERE key = ?');
  const addDish = db.prepare('INSERT INTO dishes (key, name_ar, is_supply) VALUES (?,?,?)');
  const setDish = db.prepare('UPDATE products SET dish_id = ? WHERE id = ? AND (dish_id IS NULL OR dish_id != ?)');
  const seen = new Map();
  let linked = 0;
  for (const r of rows) {
    const key = dishKey(r.name_ar, r.unit);
    if (!key) continue;
    let id = seen.get(key);
    if (!id) {
      const found = findDish.get(key);
      if (found) id = found.id;
      else { id = Number(addDish.run(key, r.name_ar, r.is_supply).lastInsertRowid); }
      seen.set(key, id);
    }
    if (r.dish_id !== id) { setDish.run(id, r.id, id); linked += 1; }
  }
  return linked;
}

// وقت إنشاء/تعديل منتج: نضمن إن الطبق موجود ونربطه
export function dishIdFor(db, name, unit) {
  const key = dishKey(name, unit);
  if (!key) return null;
  const found = db.prepare('SELECT id FROM dishes WHERE key = ?').get(key);
  if (found) return found.id;
  return Number(db.prepare('INSERT INTO dishes (key, name_ar) VALUES (?,?)').run(key, String(name)).lastInsertRowid);
}
