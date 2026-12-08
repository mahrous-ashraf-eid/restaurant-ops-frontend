// v2.74 — تست انحدار لدين §٥٥: الطبق صف واحد مهما كان عدد فروعه.
// لو حد رجّع التجميع على product_id، التست ده بيفشل.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrateDishes, dishKey, dishIdFor } from '../server/dishes.js';

function build() {
  const dir = mkdtempSync(join(tmpdir(), 'fh-dishes-'));
  const db = new DatabaseSync(join(dir, 'c.db'));
  db.exec(`CREATE TABLE products (id INTEGER PRIMARY KEY AUTOINCREMENT, name_ar TEXT, branch TEXT, cost REAL DEFAULT 0, is_supply INTEGER DEFAULT 0);
           CREATE TABLE orders (id INTEGER PRIMARY KEY AUTOINCREMENT, status TEXT, paid_at TEXT);
           CREATE TABLE order_items (id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER, product_id INTEGER, name TEXT, qty REAL, returned_qty REAL DEFAULT 0, total REAL, cogs_unit REAL);`);
  const addP = db.prepare('INSERT INTO products (name_ar, branch) VALUES (?,?)');
  // نفس الطبق في 3 فروع، بأشكال كتابة مختلفة (تطويل/تاء مربوطة/مسافة زيادة)
  const a = Number(addP.run('شوربة بطارخ', 'b1').lastInsertRowid);
  const b = Number(addP.run('شوربة بطارخ', 'b2').lastInsertRowid);
  const c = Number(addP.run('شوربه  بطارخ', 'b4').lastInsertRowid);
  const d = Number(addP.run('طاجن جمبري', 'b1').lastInsertRowid);
  db.prepare("INSERT INTO orders (status, paid_at) VALUES ('paid','2026-12-05 10:00:00')").run();
  const addI = db.prepare('INSERT INTO order_items (order_id, product_id, name, qty, total) VALUES (1,?,?,?,?)');
  addI.run(a, 'شوربة بطارخ', 2, 480);
  addI.run(b, 'شوربة بطارخ', 3, 720);
  addI.run(c, 'شوربه  بطارخ', 1, 325);
  addI.run(d, 'طاجن جمبري', 4, 1400);
  return { db, dir, ids: [a, b, c, d] };
}

const topQuery = (db) => db.prepare(`
  SELECT COALESCE(d.name_ar, oi.name) AS name, SUM(oi.qty - oi.returned_qty) AS qty, SUM(oi.total) AS revenue
  FROM order_items oi JOIN orders o ON o.id = oi.order_id
  LEFT JOIN products p ON p.id = oi.product_id
  LEFT JOIN dishes d ON d.id = p.dish_id
  WHERE o.status = 'paid'
  GROUP BY COALESCE(d.id, -oi.product_id) ORDER BY revenue DESC`).all();

test('الطبق الواحد بيطلع صف واحد مهما اختلف الفرع أو شكل الكتابة', () => {
  const { db, dir } = build();
  try {
    // قبل الترحيل: التجميع على صف المنتج نفسه — ده الباج اللي بنقيسه
    const before = db.prepare(`SELECT oi.name, SUM(oi.qty - oi.returned_qty) qty, SUM(oi.total) revenue
      FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.status='paid'
      GROUP BY oi.product_id`).all();
    migrateDishes(db);
    const after = topQuery(db);
    assert.equal(after.length, 2, 'لازم يبقوا طبقين مش أربع صفوف');
    const soup = after.find((r) => r.name.includes('بطارخ'));
    assert.equal(soup.qty, 6, 'كمية الشوربة = 2 + 3 + 1');
    assert.equal(soup.revenue, 1525, 'إيراد الشوربة = 480 + 720 + 325');
    const totalBefore = before.reduce((s, r) => s + r.revenue, 0);
    const totalAfter = after.reduce((s, r) => s + r.revenue, 0);
    assert.equal(totalAfter, totalBefore, 'الإجمالي مايتغيّرش — التجميع بس');
  } finally { try { db.close(); } catch (e) {} rmSync(dir, { recursive: true, force: true }); }
});

test('كل منتج بياخد dish_id بعد الترحيل، والمنتج الجديد بيرتبط بالطبق الموجود', () => {
  const { db, dir } = build();
  try {
    migrateDishes(db);
    const unlinked = db.prepare('SELECT COUNT(*) c FROM products WHERE dish_id IS NULL').get().c;
    assert.equal(unlinked, 0, 'مفيش منتج من غير طبق');
    const existing = db.prepare("SELECT dish_id FROM products WHERE name_ar = 'شوربة بطارخ' LIMIT 1").get().dish_id;
    const again = dishIdFor(db, 'شوربه بطارخ');
    assert.equal(again, existing, 'اسم متطابق بعد التطبيع بيرجع نفس الطبق مش طبق جديد');
    const brandNew = dishIdFor(db, 'طاجن سبيط');
    assert.ok(brandNew && brandNew !== existing, 'الطبق الجديد بياخد صف جديد');
  } finally { try { db.close(); } catch (e) {} rmSync(dir, { recursive: true, force: true }); }
});

test('الترحيل بيشتغل على قاعدة جديدة لسه مفيهاش عمود is_supply', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fh-dishes2-'));
  const db = new DatabaseSync(join(dir, 'c.db'));
  try {
    db.exec('CREATE TABLE products (id INTEGER PRIMARY KEY AUTOINCREMENT, name_ar TEXT, branch TEXT);');
    db.prepare('INSERT INTO products (name_ar, branch) VALUES (?,?)').run('شوربة بطارخ', 'b1');
    db.prepare('INSERT INTO products (name_ar, branch) VALUES (?,?)').run('شوربة بطارخ', 'b2');
    migrateDishes(db);
    assert.equal(db.prepare('SELECT COUNT(*) c FROM dishes').get().c, 1);
  } finally { try { db.close(); } catch (e) {} rmSync(dir, { recursive: true, force: true }); }
});

test('dishKey بيطبّع التشكيل والتطويل والمسافات', () => {
  assert.equal(dishKey('  شوربة   بطارخ '), dishKey('شوربه بطارخ'));
  assert.equal(dishKey('أرز'), dishKey('ارز'));
  assert.equal(dishKey('سِبيط'), dishKey('سبيط'));
  assert.notEqual(dishKey('طاجن جمبري'), dishKey('طاجن سبيط'));
});

// v2.75: "سبيط" بالكجم (خام) مش نفس "سبيط" بالطبق (جاهز) — كانوا بيتجمّعوا في طبق واحد
test('الوحدة جزء من هوية الطبق: الكيلو مش الطبق', () => {
  assert.notEqual(dishKey('سبيط', 'كجم'), dishKey('سبيط', 'طبق'));
  assert.notEqual(dishKey('كاليماري', 'كجم'), dishKey('كاليماري', 'طبق'));
  assert.equal(dishKey('سبيط', 'كيلو'), dishKey('سبيط', 'كجم'), 'كيلو وكجم وحدة واحدة');
  assert.equal(dishKey('سبيط', 'KG'), dishKey('سبيط', 'كجم'));
  assert.notEqual(dishKey('سبيط', 'طبق كبير'), dishKey('سبيط', 'طبق'), 'المقاس مش مرادف');
});

test('الترحيل بيفصل الخام عن الجاهز بنفس الاسم', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fh-dishes3-'));
  const db = new DatabaseSync(join(dir, 'c.db'));
  try {
    db.exec('CREATE TABLE products (id INTEGER PRIMARY KEY AUTOINCREMENT, name_ar TEXT, unit TEXT, branch TEXT, is_supply INTEGER DEFAULT 0);');
    const add = db.prepare('INSERT INTO products (name_ar, unit, branch) VALUES (?,?,?)');
    add.run('سبيط', 'كجم', 'b1');
    add.run('سبيط', 'طبق', 'b1');
    add.run('سبيط', 'طبق', 'b2');
    migrateDishes(db);
    const n = db.prepare('SELECT COUNT(*) c FROM dishes').get().c;
    assert.equal(n, 2, 'طبقين: واحد بالكيلو وواحد بالطبق');
    const plate = db.prepare("SELECT COUNT(*) c FROM products WHERE dish_id = (SELECT dish_id FROM products WHERE unit='طبق' LIMIT 1)").get().c;
    assert.equal(plate, 2, 'الطبق في الفرعين ليه نفس الـdish_id');
  } finally { try { db.close(); } catch (e) {} rmSync(dir, { recursive: true, force: true }); }
});
