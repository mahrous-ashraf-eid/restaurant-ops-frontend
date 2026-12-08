// v2.61 — وصفات تقديرية (إضافة بس). الكميات دي تقدير مبدئي لحد ما المالك يكتب الكميات الحقيقية من شاشة الوصفات.
// السطور التقديرية (recipes.estimated = 1) مش بتخصم مخزون ومش بتدخل في التكلفة ولا في المرتجعات: مفيش أي تغيير في الأرقام الشغّالة.
import fs from 'fs';

export function ensureEstimatedColumn(db) {
  try { db.exec('ALTER TABLE recipes ADD COLUMN estimated INTEGER NOT NULL DEFAULT 0'); } catch (e) { /* موجود */ }
}

const ING = {
  fish: ['سمك خام', 'كجم'], shrimp: ['جمبري خام', 'كجم'], squid: ['سبيط خام', 'كجم'],
  rice: ['أرز (مكوّن)', 'كجم'], oil: ['زيت قلي (مكوّن)', 'لتر'], spice: ['توابل وليمون (مكوّن)', 'كجم'], veg: ['خضار وسلطة (مكوّن)', 'كجم'],
};
const r3 = (n) => Math.round(n * 1000) / 1000;
const cap = (n, hi) => Math.min(n, hi);

function plan(cat, name, price) {
  const p = Number(price) || 0;
  if (/صواني/.test(cat)) return [['fish', cap(0.0011 * p, 1.5)], ['rice', 0.4], ['oil', 0.12], ['spice', 0.03], ['veg', 0.25]];
  if (/جمبري|قشري|سي فود/.test(cat)) return [['shrimp', cap(0.0006 * p, 0.6)], ['oil', 0.08], ['spice', 0.02], ['veg', 0.1]];
  if (/فيليه|سبيط/.test(cat)) return [[/سبيط|كاليماري/.test(name) ? 'squid' : 'fish', cap(0.0005 * p, 0.5)], ['oil', 0.08], ['spice', 0.02]];
  if (/وجبات/.test(cat)) return [['fish', cap(0.0022 * p, 0.5)], ['rice', 0.2], ['oil', 0.05], ['spice', 0.02], ['veg', 0.15]];
  return null;
}

export function seedEstimatedRecipes(db, getSetting, setSetting, dbFile) {
  ensureEstimatedColumn(db);
  if (getSetting('mig_est_recipes_v1')) return { skipped: true };
  const rows = db.prepare(`
    SELECT MIN(p.id) AS id, p.name_ar, MAX(p.price) AS price, MAX(cat.name_ar) AS cat
    FROM products p LEFT JOIN categories cat ON cat.id = p.category_id
    WHERE p.is_active = 1 AND p.price > 0
    GROUP BY p.name_ar`).all()
    .filter((r) => !db.prepare('SELECT 1 FROM recipes WHERE product_id = ?').get(r.id) && plan(r.cat || '', r.name_ar, r.price));
  if (!rows.length) { setSetting('mig_est_recipes_v1', 'none'); return { added: 0 }; }
  // نسخة احتياطية قبل أي إضافة
  try { db.pragma('wal_checkpoint(TRUNCATE)'); fs.copyFileSync(dbFile, dbFile + '.pre-est-recipes'); } catch (e) { /* لو النسخة فشلت بنكمل لأن الإضافة بس */ }
  const ids = {};
  const ingId = (k) => {
    if (ids[k]) return ids[k];
    const [name, unit] = ING[k];
    let r = db.prepare('SELECT id FROM products WHERE name_ar = ? AND is_active = 0 AND price = 0').get(name);
    if (!r) { const x = db.prepare('INSERT INTO products (name_ar, name_en, unit, price, cost, is_active, stock) VALUES (?,?,?,0,0,0,0)').run(name, name, unit); r = { id: x.lastInsertRowid }; }
    return (ids[k] = r.id);
  };
  let lines = 0;
  db.transaction(() => {
    for (const r of rows) {
      for (const [k, q] of plan(r.cat || '', r.name_ar, r.price)) {
        db.prepare('INSERT OR IGNORE INTO recipes (product_id, ingredient_id, qty, estimated) VALUES (?,?,?,1)').run(r.id, ingId(k), r3(q)); lines++;
      }
    }
  })();
  setSetting('mig_est_recipes_v1', String(rows.length));
  return { added: rows.length, lines };
}
