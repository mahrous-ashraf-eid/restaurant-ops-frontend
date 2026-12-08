import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { db, setSetting } from './db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Nour El Bahr (نور البحر) cashier — menu data comes from the ordering store's
// menu export (docs/demo-menu.json). sku = ordering-store product id as a
// string, unique across branches. Prices include VAT. Kuwait branches are
// hidden until their menu arrives (visible = 0).

const BRANCH_COLORS = ['#E8B429', '#D4A017', '#C08F1F', '#F0C445', '#B8860B', '#E5C158', '#CDA434', '#DDBB55', '#C9A227', '#E0B73E', '#D9A520', '#C59418'];

export function seedIfEmpty() {
  const count = db.prepare('SELECT COUNT(*) AS c FROM products').get().c;
  if (count > 0) return false;

  const menuPath = path.join(__dirname, '..', 'docs', 'demo-menu.json');
  const menu = JSON.parse(fs.readFileSync(menuPath, 'utf8'));

  const tx = db.transaction(() => {
    setSetting('store_name_ar', 'نور البحر - نسخة تجريبية');
    setSetting('store_name_en', 'Nour El Bahr (demo)');
    setSetting('business_type', 'restaurant');
    setSetting('currency_ar', 'ج.م');
    setSetting('currency_en', 'EGP');
    setSetting('vat_rate', '14');
    setSetting('vat_enabled', '1'); // prices include VAT; receipts show the extracted VAT share
    setSetting('tax_reg_no', '');
    setSetting('receipt_footer_ar', 'شكراً لزيارتكم نور البحر - نسخة تجريبية');
    setSetting('receipt_footer_en', 'Thank you - demo build');
    setSetting('low_stock_alerts', '0');
    setSetting('default_payment_method', 'cash');

    const insBranch = db.prepare('INSERT INTO branches (code, name_ar, name_en, currency, visible) VALUES (?,?,?,?,?)');
    const BRANCH_EN = { 'b1': 'Branch 1', 'b2': 'Branch 2', 'b3': 'Branch 4', 'b4': 'Branch 3', 'b5': 'Branch 5', 'b6': 'Branch 6' };
    const insCat = db.prepare('INSERT INTO categories (name_ar, name_en, color, sort) VALUES (?,?,?,?)');
    const insProd = db.prepare(`INSERT INTO products
      (sku, barcode, name_ar, name_en, category_id, unit, cost, price, stock, low_stock_at, branch, is_tray, daily_price, offer_only, description, track_stock)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0)`);
    const insOffer = db.prepare('INSERT INTO fh_offers (branch, sku, price, days, h_from, h_to, channels) VALUES (?,?,?,?,?,?,?)');

    for (const [code, b] of Object.entries(menu.branches)) {
      insBranch.run(code, b.name, BRANCH_EN[code] || code, b.currency || 'EGP', b.visible ? 1 : 0);
      const catIds = {};
      let sort = 0;
      for (const p of b.products) {
        if (!catIds[p.category]) {
          const r = insCat.run(`${p.category} - ${b.name}`, p.category, BRANCH_COLORS[sort % BRANCH_COLORS.length], sort++);
          catIds[p.category] = r.lastInsertRowid;
        }
        insProd.run(String(p.sku), null, p.name, p.name, catIds[p.category], p.daily_price ? 'كجم' : 'طبق', 0, p.price, 0, 0,
          code, p.is_tray ? 1 : 0, p.daily_price ? 1 : 0, p.offer_only ? 1 : 0, (p.description || '').slice(0, 500));
      }
      for (const o of (b.offers || [])) {
        insOffer.run(code, String(o.sku), o.price, o.days || '', o.h_from ?? null, o.h_to ?? null, o.channels || '');
      }
    }

    const insTable = db.prepare('INSERT INTO tables_map (name, seats, floor) VALUES (?,?,?)');
    // فرع حقيقي: ١٥ طاولة على ٣ أدوار (٦ + ٥ + ٤) بمقاسات مختلفة
    const tablePlan = [[1, 2], [2, 2], [3, 4], [4, 4], [5, 6], [6, 2], [7, 4], [8, 6], [9, 2], [10, 4], [11, 4], [12, 6], [13, 2], [14, 4], [15, 6]];
    for (const [n, seats] of tablePlan) insTable.run(String(n), seats, n <= 6 ? 1 : n <= 11 ? 2 : 3);

    const insCust = db.prepare('INSERT INTO customers (name, phone, notes) VALUES (?,?,?)');
    insCust.run('عميل نقدي', null, 'العميل الافتراضي بدون بيانات');
  });

  tx();
  return true;
}

// users seed separately so existing demo databases get the demo users too
function hashPin(pin) {
  const salt = crypto.randomBytes(8).toString('hex');
  return salt + ':' + crypto.scryptSync(String(pin), salt, 32).toString('hex');
}
// v3.52: الحسابات التجريبية مبقاش ليها كلمة سر معروفة — كلمة سر عشوائية ولازم تتغيّر من أول دخول.
// الـ PIN لسه 2222/1111/3333 عشان فحص «قاعدة عرض» (/api/go-live) يفضل يعرفها، والـ PIN بيتغيّر في اللفة الجاية.
const randSecret = () => crypto.randomBytes(12).toString('base64url');
const randPin = () => String(crypto.randomInt(0, 10000)).padStart(4, '0'); // v3.53: PIN عشوائي لكل حساب

export function seedUsersIfEmpty() {
  // v3.54: مفيش حسابات محلية تجريبية بتتزرع في قاعدة الكاشير.
  // الدخول بالهوية الموحّدة من الهب، وأول تشغيل مستقل بينشئ المالك من شاشة الإعداد (/api/setup).
  return false;
}

// demo owner, idempotent: any database without an active owner gets one, so the demo
// scenario can always reach owner-only routes (branch management). Clearly labeled demo;
// the go-live check flags its credentials by name and by hash before any real use.
// v3.53: password and PIN are random per install and printed once; no demo PIN ships.
// demo branch bindings, idempotent: the demo cashier is bound to b1 so the
// branch-restriction scenario works out of the box (owner/manager stay unrestricted).
// Idempotent and non-destructive: only fills users who have no binding yet.
export function seedDemoBranchBindings() {
  const r = db.prepare("UPDATE users SET allowed_branches = ? WHERE role = 'cashier' AND allowed_branches IS NULL AND demo = 1").run(JSON.stringify(['b1']));
  return r.changes;
}

export function seedDemoOwnerIfMissing() {
  // v3.54: مفيش مالك تجريبي بيتزرع — المالك بيتعمل من شاشة أول تشغيل
  return false;
}

// demo captains (كباتن الصالة), idempotent: any branch without captains gets
// three clearly demo-named ones; the real list is managed from Settings.
// dining floors (الأدوار): named + activatable, managed from Settings under the
// floors permission. Seeded from the floors already used by existing tables so
// tables_map.floor keeps matching floors.id.
export function seedFloorsIfMissing() {
  const n = db.prepare('SELECT COUNT(*) AS n FROM floors').get().n;
  if (n > 0) return;
  const rows = db.prepare('SELECT DISTINCT floor FROM tables_map ORDER BY floor').all();
  const ins = db.prepare('INSERT OR IGNORE INTO floors (id, name, active) VALUES (?,?,1)');
  if (!rows.length) { ins.run(1, 'الدور 1'); return; }
  for (const r of rows) { const f = Math.max(1, Number(r.floor) || 1); ins.run(f, `الدور ${f}`); }
}

export function seedCookMethodsIfEmpty() {
  // default cooking methods (تسويات) — codes are the cost-contract keys, fixed forever
  const rows = [
    ['grill', 'مشوي', 'Grilled'], ['fry', 'مقلي', 'Fried'],
    ['oven', 'فرن', 'Oven'], ['tagen', 'طاجن', 'Tagin'], ['special', 'تسوية خاصة', 'Special'],
  ];
  const ins = db.prepare('INSERT OR IGNORE INTO cook_methods (code, name_ar, name_en, active) VALUES (?,?,?,1)');
  for (const r of rows) ins.run(...r);
}

export function seedCaptainsIfEmpty() {
  const branches = db.prepare('SELECT code FROM branches').all();
  const ins = db.prepare('INSERT INTO captains (name, branch, active) VALUES (?,?,1)');
  let added = 0;
  for (const b of branches) {
    const c = db.prepare('SELECT COUNT(*) AS n FROM captains WHERE branch = ?').get(b.code).n;
    if (c > 0) continue;
    for (const n of ['كابتن أحمد (تجريبي)', 'كابتن محمود (تجريبي)', 'كابتن كريم (تجريبي)']) { ins.run(n, b.code); added++; }
  }
  return added;
}

// default cooking-method enablement per category: on for fish / shrimp /
// seafood-style categories, off elsewhere (admin toggles per category in
// Settings). Idempotent: only fills the setting when it was never set.
export function seedCookMethodCatsIfMissing() {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'cook_method_cats'").get();
  if (row) return false;
  const cats = db.prepare('SELECT id, name_ar FROM categories').all();
  const on = cats.filter((c) => /أسماك|جمبري|قشريات|فيليه|سبيط|سي فود/.test(c.name_ar || '')).map((c) => c.id);
  setSetting('cook_method_cats', JSON.stringify(on));
  return true;
}

// one-time migration: hash any legacy plaintext PINs
export function migratePinHashes() {
  const rows = db.prepare('SELECT id, pin FROM users WHERE pin_hash IS NULL').all();
  for (const r of rows) db.prepare('UPDATE users SET pin_hash = ? WHERE id = ?').run(hashPin(r.pin), r.id);
  return rows.length;
}

if (process.argv[1] && process.argv[1].endsWith('seed.js')) {
  const created = seedIfEmpty();
  console.log(created ? 'Seeded demo data.' : 'Database already has data, skipped.');
}
