// Nour El Bahr owner app - demo data seeder v3 (schema v2, branch-scoped menu)
// Builds on the customer app's real DB: seeds 30 days of demo orders into the
// shared orders/order_items tables (branch currency), then adds owner-module
// tables (HR, expenses, quality, production, inventory) keyed to real IDs.
const { DatabaseSync } = require('node:sqlite');
const fs = require('fs');
const path = require('path');

const { inspect, backup, restoreHint, acquireLock, releaseLock } = require('./db-health');

const args = process.argv.slice(2);
const FORCE = args.includes('--force');
const SRC = args.find(a => !a.startsWith('--')) || path.join(__dirname, 'data', 'base.db');
const dbPath = process.env.OWNER_DB || path.join(__dirname, 'data', 'owner.db');
fs.mkdirSync(path.dirname(dbPath), { recursive: true });
// الشجرة النظيفة مفيهاش base.db: بنبنيه من النسخة النصية base.seed.sql أول تشغيل
if (!fs.existsSync(SRC)) {
  const seedSql = path.join(__dirname, 'data', 'base.seed.sql');
  if (fs.existsSync(seedSql)) {
    const fresh = new DatabaseSync(SRC);
    fresh.exec(fs.readFileSync(seedSql, 'utf8'));
    fresh.close();
    console.log('built data/base.db from base.seed.sql');
  }
}

if (!fs.existsSync(SRC)) {
  console.error('❌ ملف البيانات الأساسي مش موجود: ' + SRC);
  process.exit(1);
}

// قفل: ممنوع seed يشتغل وسيرفر تاني فاتح نفس القاعدة
const lk = acquireLock(dbPath, 'seed');
if (!lk.ok) {
  console.error('❌ ' + lk.reason + ' — مفيش أي تغيير في الملف.');
  console.error('   اقفل التطبيق/السيرفر الأول وبعدين جرب تاني.');
  process.exit(4);
}
process.on('exit', () => releaseLock(dbPath));

// قواعد التهيئة (مفيش استبدال لأي بيانات موجودة من غير مسار واضح):
//   مفيش ملف أو ملف فاضي            -> تهيئة مباشرة (مفيش حاجة تتفقد)
//   قاعدة ديمو شغالة (app_meta.demo) -> تهيئة مع نسخة احتياطية
//   قاعدة فيها بيانات مش ديمو        -> ممنوع، إلا بـ --force ومع نسخة احتياطية
//   قاعدة ناقصة الجداول أو مش مقروءة -> ممنوع، إلا بـ --force ومع نسخة احتياطية
const st = inspect(dbPath);
if (st.state === 'ready' && !st.demo && !FORCE) {
  console.error('❌ قاعدة البيانات فيها بيانات (' + st.tables + ' جدول) ومش معلّمة كديمو — مفيش استبدال ولا كتابة فوقها.');
  console.error('   الملف زي ما هو: ' + dbPath);
  console.error('   لو متأكد إنك عايز تعيد التهيئة: npm run seed -- --force (بياخد نسخة احتياطية الأول).');
  process.exit(3);
}
if ((st.state === 'partial' || st.state === 'unreadable') && !FORCE) {
  console.error('❌ قاعدة البيانات ناقصة أو مش مقروءة (' + st.detail + ') — مفيش استبدال تلقائي.');
  console.error('   الملف زي ما هو: ' + dbPath);
  console.error('   راجع الملف الأول. لو عايز تعيد التهيئة: npm run seed -- --force (بياخد نسخة احتياطية الأول).');
  process.exit(3);
}
if (st.state !== 'missing' && st.state !== 'empty') {
  const bk = backup(dbPath);
  console.log('backup: ' + bk);
  console.log(restoreHint(bk));
}
// بعد النسخة الاحتياطية (اللي بتشمل -wal و -shm) نشيل ملفات WAL القديمة قبل الاستبدال:
// لو سابت على حالها بتتطبق على النسخة الجديدة وتطلع جداول ناقصة
for (const ext of ['-wal', '-shm']) { try { fs.unlinkSync(dbPath + ext); } catch (e) {} }
fs.copyFileSync(SRC, dbPath);
const db = new DatabaseSync(dbPath);
// the base snapshot comes from the customer app: drop its legacy auth table so the owner app creates its own schema
db.exec('DROP TABLE IF EXISTS users;');
// demo is Egyptian branches only (Kuwait removed from the whole suite): purge KWD branches + their data
db.exec(`
DELETE FROM orders WHERE branch_id IN (SELECT id FROM branches WHERE currency='KWD');
DELETE FROM order_items WHERE order_id NOT IN (SELECT id FROM orders);
DELETE FROM offers WHERE branch_id IN (SELECT id FROM branches WHERE currency='KWD');
DELETE FROM products WHERE branch_id IN (SELECT id FROM branches WHERE currency='KWD');
DELETE FROM categories WHERE branch_id IN (SELECT id FROM branches WHERE currency='KWD');
DELETE FROM zones WHERE branch_id IN (SELECT id FROM branches WHERE currency='KWD');
DELETE FROM coupons WHERE branch_id IN (SELECT id FROM branches WHERE currency='KWD');
DELETE FROM promos WHERE branch_id IN (SELECT id FROM branches WHERE currency='KWD');
DELETE FROM branches WHERE currency='KWD';
`);

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(20261124);
const ri = (min, max) => Math.floor(rnd() * (max - min + 1)) + min;
const rf = (min, max) => rnd() * (max - min) + min;
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const pad = (n) => String(n).padStart(2, '0');
const dateStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const daysAgoStr = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return dateStr(d); };

const DAYS = 30;
const today = new Date(); today.setHours(12, 0, 0, 0);
const days = [];
for (let i = DAYS - 1; i >= 0; i--) { const d = new Date(today); d.setDate(d.getDate() - i); days.push(d); }

db.exec(`
CREATE TABLE IF NOT EXISTS employees (id INTEGER PRIMARY KEY, branch_id INTEGER, name_ar TEXT, role_ar TEXT, salary REAL, currency TEXT, hire_date TEXT, status TEXT);
CREATE TABLE IF NOT EXISTS attendance (id INTEGER PRIMARY KEY, employee_id INTEGER, date TEXT, status TEXT, check_in TEXT, check_out TEXT);
CREATE TABLE IF NOT EXISTS expenses (id INTEGER PRIMARY KEY, branch_id INTEGER, date TEXT, category TEXT, amount REAL, currency TEXT, description TEXT);
CREATE TABLE IF NOT EXISTS quality_inspections (id INTEGER PRIMARY KEY, branch_id INTEGER, date TEXT, score REAL, inspector TEXT, notes TEXT);
CREATE TABLE IF NOT EXISTS complaints (id INTEGER PRIMARY KEY, branch_id INTEGER, date TEXT, type TEXT, status TEXT, rating INTEGER);
CREATE TABLE IF NOT EXISTS production (id INTEGER PRIMARY KEY, branch_id INTEGER, date TEXT, product_id INTEGER, qty_produced INTEGER, qty_sold INTEGER, qty_wasted INTEGER);
CREATE TABLE IF NOT EXISTS suppliers (id INTEGER PRIMARY KEY, name_ar TEXT, category TEXT, country TEXT, phone TEXT, rating REAL);
CREATE TABLE IF NOT EXISTS purchase_orders (id INTEGER PRIMARY KEY, supplier_id INTEGER, branch_id INTEGER, date TEXT, total REAL, currency TEXT, status TEXT);
CREATE TABLE IF NOT EXISTS inventory_items (id INTEGER PRIMARY KEY, branch_id INTEGER, name_ar TEXT, category TEXT, unit TEXT, qty REAL, min_qty REAL, unit_cost REAL, currency TEXT);
CREATE TABLE IF NOT EXISTS stock_transfers (id INTEGER PRIMARY KEY, from_branch_id INTEGER, to_branch_id INTEGER, item_name TEXT, qty REAL, unit TEXT, date TEXT, status TEXT);
`);
try { db.exec('ALTER TABLE orders ADD COLUMN rating INTEGER'); } catch (e) { /* exists */ }

for (const t of ['orders', 'order_items', 'employees', 'attendance', 'expenses', 'quality_inspections', 'complaints', 'production', 'suppliers', 'purchase_orders', 'inventory_items', 'stock_transfers'])
  db.exec(`DELETE FROM ${t}`);

const branches = db.prepare('SELECT * FROM branches ORDER BY id').all();
// revenue mix targets (7-day, EGP, cost-app canonical): Branch 1 434,490 / Branch 2 390,300 / Branch 4 361,610 / Branch 3 381,020
const branchFactor = { 1: 1.14, 2: 1.02, 3: 1.0, 4: 0.95 };
// demo Kuwait menus (until the customer app ships its KW menu): insert if branch has none
const kwCats = [['الصواني', '🥘'], ['الأسماك', '🐟'], ['الجمبري', '🦐'], ['الشوربات', '🍲'], ['الأرز والمقبلات', '🍚'], ['المشروبات', '🥤']];
const kwProds = {
  'الصواني': [['صينية نور البحر المشكلة', 'زبيدي + هامور + روبيان + شوربة + أرز', 22, 12, 1], ['صينية الزبيدي الكويتية', 'زبيدي مشوي على الطريقة الكويتية مع أرز بخاري', 14, 7.5, 1], ['صينية العائلة', 'تكفي 4 أفراد - مشكل أسماك الخليج', 28, 15, 1]],
  'الأسماك': [['زبيدي مشوي (كيلو)', '', 9, 5.5, 0], ['هامور مشوي (كيلو)', '', 6.5, 3.8, 0], ['شعري مشوي', '', 5.5, 3, 0], ['صافي مقلي', '', 5, 2.8, 0], ['بلطي مشوي', '', 3.5, 1.8, 0]],
  'الجمبري': [['روبيان جامبو مشوي (كيلو)', '', 8.5, 5, 0], ['روبيان مقلي', '', 5.5, 3.2, 0], ['كاليماري مقلي', '', 4.2, 2.4, 0]],
  'الشوربات': [['شوربة سي فود', '', 2.2, 1, 0], ['شوربة كراب', '', 2.5, 1.2, 0]],
  'الأرز والمقبلات': [['أرز بخاري', '', 1.2, 0.5, 0], ['أرز صيادية', '', 1.5, 0.6, 0], ['سلطة طحينة', '', 0.5, 0.15, 0], ['خبز إيراني', '', 0.3, 0.1, 0]],
  'المشروبات': [['مشروب غازي', '', 0.5, 0.2, 0], ['مياه', '', 0.3, 0.1, 0]],
};
for (const b of branches.filter(x => x.currency === 'KWD')) {
  const has = db.prepare('SELECT COUNT(*) c FROM products WHERE branch_id=?').get(b.id).c;
  if (has > 0) continue;
  for (const [cat, icon] of kwCats) {
    const cid = db.prepare('INSERT INTO categories (branch_id,name,icon,sort) VALUES (?,?,?,?)').run(b.id, cat, icon, kwCats.findIndex(c => c[0] === cat)).lastInsertRowid;
    for (const [name, descr, price, cost, isTray] of kwProds[cat])
      db.prepare('INSERT INTO products (branch_id,cat_id,name,descr,price,cost,stock,img,active,daily,offer_only,is_tray) VALUES (?,?,?,?,?,?,999,?,1,0,0,?)').run(b.id, cid, name, descr, price, cost, '/img/dish.jpg', isTray);
  }
}
const prodsByBranch = {};
const drinkCatIds = new Set(db.prepare(`SELECT id FROM categories WHERE name LIKE '%مشروب%' OR name LIKE '%مياه%'`).all().map(r => r.id));
for (const b of branches) {
  const prods = db.prepare('SELECT * FROM products WHERE branch_id=? AND active=1').all(b.id);
  prodsByBranch[b.id] = { all: prods, kitchen: prods.filter(p => !drinkCatIds.has(p.cat_id)) };
}

// ---------- demo orders ----------
const firstNames = ['أحمد', 'محمد', 'محمود', 'مصطفى', 'كريم', 'حسن', 'علي', 'إبراهيم', 'طارق', 'ياسر', 'خالد', 'عمرو', 'سارة', 'منى', 'هبة', 'فاطمة', 'نور', 'مريم', 'أميرة', 'دينا'];
const lastNames = ['السيد', 'عبد الله', 'إسماعيل', 'حمدان', 'الشريف', 'النجار', 'الحداد', 'عثمان', 'الصايغ', 'مرسي', 'العطار', 'شعبان', 'غنيم', 'البدري', 'سليمان'];
const streets = ['شارع الجيش', 'شارع سعيد', 'شارع الاستاد', 'شارع عباس العقاد', 'شارع الملك فهد', 'شارع الخليج', 'شارع النيل', 'شارع الجمهورية'];
const zonesByBranch = {};
db.prepare('SELECT * FROM zones').all().forEach(z => { (zonesByBranch[z.branch_id] = zonesByBranch[z.branch_id] || []).push(z); });
const couponByBranch = {};
db.prepare(`SELECT * FROM coupons WHERE active=1`).all().forEach(c => { couponByBranch[c.branch_id] = c.code; });
const rateW = [[5, 0.40], [4, 0.35], [3, 0.15], [2, 0.07], [1, 0.03]];
const rollRating = () => { let r = rnd(), acc = 0; for (const [v, w] of rateW) { acc += w; if (r <= acc) return v; } return 5; };
const ratingBias = { 1: 0.3, 2: -0.4, 3: 0.8, 4: -0.2, 5: 0.1, 6: -0.1 };
const wasteBias = { 1: 0.03, 2: 0.05, 3: 0.025, 4: 0.07, 5: 0.04, 6: 0.06 };
const qualityBase = { 1: 86, 2: 80, 3: 92, 4: 84, 5: 88, 6: 82 };

// v3.93: seeded=1 — من غير العلَم ده كل فلتر «حقيقي بس» في التطبيق (kpis/daily/byBranch) بيعدّي الديمو
const insOrder = db.prepare('INSERT INTO orders (branch_id,code,name,phone,mode,zone,address,pay,notes,subtotal,discount,fee,pack,total,cost,coupon,status,created,updated,rating,seeded) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)');
const insOI = db.prepare('INSERT INTO order_items (order_id,product_id,name,price,cost,qty) VALUES (?,?,?,?,?,?)');
const insProd = db.prepare('INSERT INTO production (branch_id,date,product_id,qty_produced,qty_sold,qty_wasted) VALUES (?,?,?,?,?,?)');

let codeSeq = 1003;
const todayDs = dateStr(today);
const elapsedFrac = Math.min(1, Math.max(0.35, (new Date().getHours() - 11) / 12));
// plan daily order counts per branch; today mirrors last week's same weekday so WoW reads realistic
const plan = {};
for (const b of branches) {
  const f = branchFactor[b.id] || 1;
  const isEG = b.currency === 'EGP';
  plan[b.id] = days.map(day => {
    const dow = day.getDay();
    let wd = 1.0;
    if (isEG) { if (dow === 5) wd = 1.5; else if (dow === 6) wd = 1.3; else if (dow === 4) wd = 1.15; }
    else { if (dow === 5) wd = 1.45; else if (dow === 4) wd = 1.25; }
    return Math.round(ri(55, 105) * f * wd);
  });
  const lwi = DAYS - 8;
  if (lwi >= 0) plan[b.id][DAYS - 1] = Math.round(plan[b.id][lwi] * elapsedFrac * rf(1.02, 1.08));
}
for (const b of branches) {
  const f = branchFactor[b.id] || 1;
  const isEG = b.currency === 'EGP';
  const zones = zonesByBranch[b.id] || [{ name: 'وسط البلد', fee: isEG ? 25 : 1 }];
  const prods = prodsByBranch[b.id].all;
  if (!prods.length) continue;
  for (const day of days) {
    const dow = day.getDay();
    let wd = 1.0;
    if (isEG) { if (dow === 5) wd = 1.5; else if (dow === 6) wd = 1.3; else if (dow === 4) wd = 1.15; }
    else { if (dow === 5) wd = 1.45; else if (dow === 4) wd = 1.25; }
    const isToday = dateStr(day) === todayDs;
    const nOrders = isToday ? plan[b.id][DAYS - 1] : plan[b.id][days.indexOf(day)];
    for (let i = 0; i < nOrders; i++) {
      const d = new Date(day);
      const maxHour = isToday ? Math.max(12, Math.min(23, new Date().getHours())) : 23;
      d.setHours(ri(11, maxHour), ri(0, 59), ri(0, 59), 0);
      const nItems = ri(1, 4);
      let subtotal = 0, cost = 0;
      const chosen = [];
      for (let j = 0; j < nItems; j++) {
        const p = pick(prods);
        const qty = p.is_tray ? 1 : ri(1, 3);
        chosen.push([p, qty]);
        subtotal += qty * p.price;
        cost += qty * p.cost;
      }
      const zone = pick(zones);
      const fee = subtotal >= b.free_ship_over ? 0 : (zone.fee || 0);
      const pack = b.pack_fee || 0;
      const useCoupon = couponByBranch[b.id] && rnd() < 0.15;
      const discount = useCoupon ? Math.round(subtotal * 0.1 * 100) / 100 : 0;
      const total = Math.round((subtotal + fee + pack - discount) * 100) / 100;
      let status;
      if (isToday) {
        const recent = (Date.now() - d.getTime()) < 75 * 60000;
        if (recent) {
          const r = rnd();
          status = r < 0.45 ? 'delivered' : r < 0.6 ? 'out' : r < 0.72 ? 'ready' : r < 0.84 ? 'preparing' : r < 0.94 ? 'confirmed' : r < 0.98 ? 'new' : 'cancelled';
        } else status = rnd() < 0.93 ? 'delivered' : 'cancelled';
      } else {
        status = rnd() < 0.93 ? 'delivered' : 'cancelled';
      }
      const rating = status === 'delivered' ? Math.min(5, Math.max(1, Math.round(rollRating() + (ratingBias[b.id] || 0)))) : null;
      const mode = rnd() < 0.7 ? 'delivery' : 'pickup';
      const pay = isEG ? pick(['cash', 'cash', 'vcash', 'instapay']) : pick(['cash', 'knet', 'knet']);
      const phone = isEG ? '01' + pick(['0', '1', '2', '5']) + String(ri(10000000, 99999999)) : '9' + String(ri(1000000, 9999999));
      const created = d.getTime();
      // fulfillment time: pickup 12-30 min, delivery 25-60 min (only for completed orders)
      const updated = status === 'delivered' ? created + (mode === 'delivery' ? ri(25, 60) : ri(12, 30)) * 60000 : created;
      const oid = insOrder.run(b.id, String(codeSeq++), pick(firstNames) + ' ' + pick(lastNames), phone, mode, zone.name,
        pick(streets) + ' ' + ri(1, 120), pay, '', Math.round(subtotal * 100) / 100, discount, fee, pack, total,
        Math.round(cost * 100) / 100, useCoupon ? couponByBranch[b.id] : null, status, created, updated, rating).lastInsertRowid;
      for (const [p, qty] of chosen) insOI.run(oid, p.id, p.name, p.price, p.cost, qty);
    }
    for (const p of prodsByBranch[b.id].kitchen) {
      if (rnd() < 0.55) continue;
      const produced = Math.max(5, Math.round(ri(8, 45) * f * wd));
      const waste = Math.round(produced * Math.max(0.01, (wasteBias[b.id] || 0.04) + rf(-0.01, 0.01)));
      const sold = Math.max(0, produced - waste - ri(0, 5));
      insProd.run(b.id, dateStr(day), p.id, produced, sold, waste);
    }
  }
}

// ---------- normalize food cost to ~31.5-35.5% of revenue per branch (realistic spread) ----------
const foodTargets = { 1: 0.34, 2: 0.33, 3: 0.315, 4: 0.35, 5: 0.335, 6: 0.355 };
const econ = {};
for (const b of branches) {
  const r = db.prepare(`SELECT SUM(CASE WHEN status='delivered' THEN total END) rev, SUM(CASE WHEN status='delivered' THEN cost END) cost FROM orders WHERE branch_id=?`).get(b.id);
  if (!r.rev || !r.cost) continue;
  const f = (foodTargets[b.id] || 0.34) * r.rev / r.cost;
  db.prepare('UPDATE orders SET cost = ROUND(cost * ?, 2) WHERE branch_id=?').run(f, b.id);
  db.prepare(`UPDATE order_items SET cost = ROUND(cost * ?, 2) WHERE order_id IN (SELECT id FROM orders WHERE branch_id=?)`).run(f, b.id);
  db.prepare('UPDATE products SET cost = ROUND(cost * ?, 2) WHERE branch_id=?').run(f, b.id);
  econ[b.id] = { rev: r.rev, cogs: r.cost * f };
}

// ---------- align today's revenue with last week's same weekday (same hours), ~+4% ----------
{
  const tds = dateStr(today);
  const nowH = new Date().getHours();
  const lwD = dateStr(new Date(today.getTime() - 7 * 864e5));
  const tRev = db.prepare(`SELECT SUM(total) v FROM orders WHERE status='delivered' AND date(created/1000,'unixepoch','localtime')=?`).get(tds).v || 0;
  const lwRev = db.prepare(`SELECT SUM(total) v FROM orders WHERE status='delivered' AND date(created/1000,'unixepoch','localtime')=? AND CAST(strftime('%H',created/1000,'unixepoch','localtime') AS INTEGER) <= ?`).get(lwD, nowH).v || 0;
  if (tRev && lwRev) {
    const f2 = lwRev * 1.04 / tRev;
    db.prepare(`UPDATE orders SET subtotal=ROUND(subtotal*?,2), total=ROUND(total*?,2), cost=ROUND(cost*?,2) WHERE date(created/1000,'unixepoch','localtime')=?`).run(f2, f2, f2, tds);
    db.prepare(`UPDATE order_items SET price=ROUND(price*?,2), cost=ROUND(cost*?,2) WHERE order_id IN (SELECT id FROM orders WHERE date(created/1000,'unixepoch','localtime')=?)`).run(f2, f2, tds);
  }
}

// ---------- exact 7-day alignment with the cost app (revenue per branch + food-cost total) ----------
// targets: revenue Branch 1 434,490 / Branch 2 390,300 / Branch 4 361,610 / Branch 3 381,020 (= 1,567,420), food cost 515,395
{
  const ms7 = new Date(today); ms7.setDate(ms7.getDate() - 6); ms7.setHours(0, 0, 0, 0);
  const rev7 = { 1: 399950, 2: 404370, 3: 389910, 4: 380650 }; // cost-app canonical Nov 19-25 (= 1,574,880)
  const costRatio = { 1: 0.325, 2: 0.345, 4: 0.328, 3: 0.322 }; // Branch 2 worst, overall ~32.8% (target 32%)
  const gScale = 517308 / Object.keys(rev7).reduce((s, k) => s + rev7[k] * costRatio[k], 0);
  for (const b of branches) {
    const cur = db.prepare(`SELECT SUM(total) t, SUM(cost) c FROM orders WHERE branch_id=? AND status='delivered' AND created>=?`).get(b.id, ms7.getTime());
    if (!cur.t) continue;
    const f = rev7[b.id] / cur.t;
    db.prepare(`UPDATE orders SET subtotal=ROUND(subtotal*?,2), total=ROUND(total*?,2), discount=ROUND(discount*?,2), cost=ROUND(cost*?,2) WHERE branch_id=? AND status='delivered' AND created>=?`).run(f, f, f, f, b.id, ms7.getTime());
    db.prepare(`UPDATE order_items SET price=ROUND(price*?,2), cost=ROUND(cost*?,2) WHERE order_id IN (SELECT id FROM orders WHERE branch_id=? AND status='delivered' AND created>=?)`).run(f, f, b.id, ms7.getTime());
    const c2 = db.prepare(`SELECT SUM(cost) c FROM orders WHERE branch_id=? AND status='delivered' AND created>=?`).get(b.id, ms7.getTime()).c;
    const fc = (rev7[b.id] * costRatio[b.id] * gScale) / c2;
    db.prepare(`UPDATE orders SET cost=ROUND(cost*?,2) WHERE branch_id=? AND status='delivered' AND created>=?`).run(fc, b.id, ms7.getTime());
    db.prepare(`UPDATE order_items SET cost=ROUND(cost*?,2) WHERE order_id IN (SELECT id FROM orders WHERE branch_id=? AND status='delivered' AND created>=?)`).run(fc, b.id, ms7.getTime());
  }
  // scale the older 23 days to the same run-rate (prior weeks ~5% softer) so AOV and WoW stay consistent
  for (const b of branches) {
    const cur = db.prepare(`SELECT SUM(total) t FROM orders WHERE branch_id=? AND status='delivered' AND created<?`).get(b.id, ms7.getTime());
    if (!cur.t) continue;
    const h = (rev7[b.id] * 23 / 7 * 0.95) / cur.t;
    db.prepare(`UPDATE orders SET subtotal=ROUND(subtotal*?,2), total=ROUND(total*?,2), discount=ROUND(discount*?,2), cost=ROUND(cost*?,2) WHERE branch_id=? AND status='delivered' AND created<?`).run(h, h, h, h, b.id, ms7.getTime());
    db.prepare(`UPDATE order_items SET price=ROUND(price*?,2), cost=ROUND(cost*?,2) WHERE order_id IN (SELECT id FROM orders WHERE branch_id=? AND status='delivered' AND created<?)`).run(h, h, b.id, ms7.getTime());
  }
  // refresh 30-day economics after alignment (drives expenses sizing)
  for (const b of branches) {
    const r = db.prepare(`SELECT SUM(CASE WHEN status='delivered' THEN total END) rev, SUM(CASE WHEN status='delivered' THEN cost END) cost FROM orders WHERE branch_id=?`).get(b.id);
    if (r.rev) econ[b.id] = { rev: r.rev, cogs: r.cost };
  }
}

// ---------- employees + attendance (canonical HR-app demo roster, 18 staff) ----------
// Branch 1 6 (basic 60,000) / Branch 2 4 (29,800) / Branch 3 4 (28,300) / Branch 4 4 (29,800) = 147,900 EGP
const roster = {
  1: [['محمد أمين', 'مدير عام', 25000], ['أحمد الشريف', 'مدير فرع', 12000], ['سارة عبد الله', 'كاشير', 5500], ['محمود سيد', 'شيف أسماك', 8000], ['كريم فؤاد', 'سو شيف', 5000], ['حسن علي', 'رانر', 4500]],
  2: [['مصطفى كمال', 'مدير فرع', 12000], ['منى رأفت', 'كاشير', 5500], ['طارق حسين', 'شيف', 7500], ['هدى سالم', 'جرسونة', 4800]],
  3: [['إسلام نبيل', 'مدير فرع', 13000], ['دينا سامي', 'كاشير', 6000], ['شيماء عادل', 'جرسونة', 4500], ['عمر فاروق', 'رانر', 4800]],
  4: [['ياسمين حمدي', 'مديرة فرع', 12000], ['باسل رمضان', 'شيف', 7000], ['نور الدين عاطف', 'أمين مخزن', 5000], ['فهد محمود', 'كاشير', 5800]],
};
// today's attendance per HR app: Branch 1 6/6 present; Branch 2 3 present + 1 absent (طارق حسين);
// Branch 3 4/4; Branch 4 3 present (1 late: باسل رمضان) + 1 on leave (نور الدين عاطف). 6 missing check-outs over the week.
const todayAtt = {
  'محمد أمين': 'حاضر', 'أحمد الشريف': 'حاضر', 'سارة عبد الله': 'حاضر', 'محمود سيد': 'حاضر', 'كريم فؤاد': 'حاضر', 'حسن علي': 'حاضر',
  'مصطفى كمال': 'حاضر', 'منى رأفت': 'حاضر', 'طارق حسين': 'غائب', 'هدى سالم': 'حاضر',
  'إسلام نبيل': 'حاضر', 'دينا سامي': 'حاضر', 'شيماء عادل': 'حاضر', 'عمر فاروق': 'حاضر',
  'ياسمين حمدي': 'حاضر', 'باسل رمضان': 'متأخر', 'نور الدين عاطف': 'إجازة', 'فهد محمود': 'حاضر',
};
const insEmp = db.prepare('INSERT INTO employees (branch_id,name_ar,role_ar,salary,currency,hire_date,status) VALUES (?,?,?,?,?,?,?)');
const insAtt = db.prepare('INSERT INTO attendance (employee_id,date,status,check_in,check_out) VALUES (?,?,?,?,?)');
let missingCo = 6;
for (const b of branches) {
  const staff = roster[b.id] || [];
  for (const [name, role, sal] of staff) {
    const hire = new Date(today); hire.setDate(hire.getDate() - ri(60, 900));
    const eid = insEmp.run(b.id, name, role, sal, 'EGP', dateStr(hire), 'نشط').lastInsertRowid;
    for (let i = 6; i >= 0; i--) {
      const d = new Date(today); d.setDate(d.getDate() - i);
      if (d.getDay() === 0) continue;
      const ds = dateStr(d);
      let st, ci, co;
      if (i === 0) {
        st = todayAtt[name] || 'حاضر';
        ci = st === 'حاضر' ? `10:${pad(ri(0, 25))}` : st === 'متأخر' ? `11:${pad(ri(0, 45))}` : null;
        co = null; // today still in progress
      } else {
        const r = rnd();
        st = r < 0.9 ? 'حاضر' : (r < 0.95 ? 'متأخر' : (r < 0.98 ? 'غائب' : 'إجازة'));
        ci = st === 'حاضر' || st === 'متأخر' ? `10:${pad(ri(0, st === 'متأخر' ? 59 : 25))}` : null;
        co = st === 'حاضر' || st === 'متأخر' ? `22:${pad(ri(0, 59))}` : null;
        if (co && missingCo > 0 && rnd() < 0.25) { co = null; missingCo--; } // forgotten check-outs
      }
      insAtt.run(eid, ds, st, ci, co);
    }
  }
}

// ---------- expenses (scaled to revenue so net profit margin lands ~13-18%) ----------
const insExp = db.prepare('INSERT INTO expenses (branch_id,date,category,amount,currency,description) VALUES (?,?,?,?,?,?)');
const expCats = [
  ['إيجار', 0.16, 'month', 'إيجار شهري'],
  ['كهرباء ومياه', 0.07, 'month', 'فواتير شهرية'],
  ['غاز وثلج ومستهلكات', 0.10, 'day', 'مستهلكات تشغيل يومية'],
  ['صيانة', 0.05, 6, ''],
  ['تسويق', 0.14, 5, ''],
  ['توصيل', 0.14, 'day', 'وقود وتشغيل ديليفري'],
  ['عمولات وأتعاب التوصيل', 0.20, 'day', 'عمولة تطبيقات التوصيل'],
  ['مصاريف إدارية وعمومية', 0.10, 'month', 'حصة الفرع من الإدارة العامة'],
  ['أخرى', 0.04, 3, 'مصروفات متنوعة'],
];
for (const b of branches) {
  const e = econ[b.id]; if (!e || !e.rev) continue;
  const pay = db.prepare(`SELECT SUM(salary) t FROM employees WHERE branch_id=? AND status='نشط'`).get(b.id).t || 0;
  let opex = e.rev - e.cogs - pay - e.rev * rf(0.13, 0.18);
  opex = Math.min(Math.max(opex, e.rev * 0.30), e.rev * 0.48);
  const tds2 = dateStr(today);
  const tAgg = db.prepare(`SELECT SUM(total) t, SUM(cost) c FROM orders WHERE branch_id=? AND status='delivered' AND date(created/1000,'unixepoch','localtime')=?`).get(b.id, tds2);
  const tOpex = tAgg && tAgg.t ? Math.max(tAgg.t - tAgg.c - pay / 30 - tAgg.t * 0.135, tAgg.t * 0.2) : 0;
  const dayW = expCats.filter(x => typeof x[2] !== 'number').reduce((s, x) => s + x[1], 0);
  for (const [cat, w, mode, descr] of expCats) {
    const amt = opex * w;
    if (mode === 'month' || mode === 'day') { for (const day of days) { const ds = dateStr(day); const a2 = ds === tds2 && tOpex ? tOpex * (w / dayW) : amt / DAYS * rf(0.7, 1.3); insExp.run(b.id, ds, cat, Math.round(a2), b.currency, descr); } }
    else {
      const dscr = cat === 'صيانة' ? pick(['صيانة ثلاجات', 'صيانة قلايات', 'سباكة', 'تكييف']) : (cat === 'تسويق' ? pick(['إعلانات فيسبوك', 'منشورات', 'عروض ترويجية']) : descr);
      for (let i2 = 0; i2 < mode; i2++) insExp.run(b.id, dateStr(days[ri(0, DAYS - 2)]), cat, Math.round(amt / mode * rf(0.6, 1.4)), b.currency, dscr);
    }
  }
}

// ---------- audit log seed (demo history so the owner's audit screen isn't empty) ----------
db.exec("CREATE TABLE IF NOT EXISTS audit_log(id INTEGER PRIMARY KEY, ts TEXT, username TEXT, action TEXT, details TEXT)");
const insAudit = db.prepare('INSERT INTO audit_log(ts,username,action,details) VALUES(?,?,?,?)');
const auditSeed = [
  ['user_create', 'owner', 'manager_b1 (branch_manager)'],
  ['user_create', 'owner', 'hr_cairo (hr_manager)'],
  ['role_perms_update', 'owner', 'تحديث صلاحيات دور branch_manager'],
  ['targets_update', 'owner', 'حدّث أهداف الإدارة في تطبيق التكاليف: {"global":{"food_cost_pct":0.32}}'],
  ['password_change', 'owner', 'غيّر كلمة المرور'],
  ['export_csv', 'owner', 'تصدير تقرير المبيعات الكامل'],
  ['feedback', 'manager_b1', '[الطلبات والتوصيل] تأخير ديليفري فرع ١ وقت الذروة'],
  ['login', 'owner', 'تسجيل دخول ناجح'],
];
auditSeed.forEach((a, i) => insAudit.run(new Date(Date.now() - (auditSeed.length - i) * 37 * 60000).toISOString(), a[1], a[0], a[2]));

// ---------- quality + complaints ----------
const insQI = db.prepare('INSERT INTO quality_inspections (branch_id,date,score,inspector,notes) VALUES (?,?,?,?,?)');
const inspNotes = ['نظافة المطبخ ممتازة', 'درجات حرارة التخزين سليمة', 'يحتاج تحسين سرعة الخدمة', 'ملاحظة على ترتيب المخزن', 'التزام كامل بمعايير السلامة', 'تحسين تغطية الشعر لبعض العاملين'];
for (const b of branches) {
  for (let i = DAYS - 2; i >= 0; i -= 7) {
    const d = new Date(today); d.setDate(d.getDate() - i);
    const base = qualityBase[b.id] || 85;
    insQI.run(b.id, dateStr(d), Math.min(99, Math.round(base + rf(-4, 4))), pick(['م. سامي الجوهري', 'م. هالة فؤاد']), pick(inspNotes));
  }
}
// a couple of recent below-80 inspections so quality alerts read real (branch + inspector + score)
insQI.run(2, daysAgoStr(2), 76, 'م. هالة فؤاد', 'ملاحظة على ترتيب المخزن ونظافة الأرفف');
insQI.run(4, daysAgoStr(4), 78, 'م. سامي الجوهري', 'يحتاج تحسين تغطية الشعر لبعض العاملين');
const insComp = db.prepare('INSERT INTO complaints (branch_id,date,type,status,rating) VALUES (?,?,?,?,?)');
const compTypes = ['تأخير التوصيل', 'جودة الطعام', 'خطأ في الطلب', 'النظافة', 'خدمة العملاء'];
for (const b of branches) {
  for (const day of days) {
    if (rnd() > 0.3) continue;
    insComp.run(b.id, dateStr(day), pick(compTypes), pick(['تم الحل', 'تم الحل', 'تم الحل', 'تم الحل', 'تم الحل', 'تم الحل', 'تم الحل', 'تم الحل', 'قيد المعالجة', 'قيد المعالجة']), ri(1, 3));
  }
}

// ---------- suppliers + purchase orders ----------
const insSup = db.prepare('INSERT INTO suppliers (name_ar,category,country,phone,rating) VALUES (?,?,?,?,?)');
const suppliers = [
  ['شركة إسكندرية للأسماك الطازجة', 'أسماك طازجة', 'EG', '0100' + ri(1000000, 9999999), 4.6],
  ['مزارع كفر الشيخ السمكية', 'أسماك بلطي وبوري', 'EG', '0100' + ri(1000000, 9999999), 4.4],
  ['شركة النيل للخضروات', 'خضروات', 'EG', '0122' + ri(1000000, 9999999), 4.1],
  ['المتحدة للزيوت والمستلزمات', 'زيوت ومستلزمات', 'EG', '0111' + ri(1000000, 9999999), 4.3],
  ['شركة التغليف الحديث', 'تغليف وعبوات', 'EG', '0106' + ri(1000000, 9999999), 4.0],
  ['الأهرام للمشروبات', 'مشروبات', 'EG', '0109' + ri(1000000, 9999999), 4.5],
];
const supRows = suppliers.map(s => ({ id: insSup.run(...s).lastInsertRowid, country: s[2] }));
const insPO = db.prepare('INSERT INTO purchase_orders (supplier_id,branch_id,date,total,currency,status) VALUES (?,?,?,?,?,?)');
for (const b of branches) {
  const mySups = supRows.filter(s => s.country === b.country);
  for (let i = 27; i >= 0; i -= 3) {
    const d = new Date(today); d.setDate(d.getDate() - i);
    insPO.run(pick(mySups).id, b.id, dateStr(d), Math.round((b.currency === 'EGP' ? ri(8000, 30000) : rf(200, 900)) * 100) / 100, b.currency, pick(['مستلمة', 'مستلمة', 'مستلمة', 'قيد التوريد']));
  }
}

// ---------- inventory (raw materials) + a few low product stocks ----------
const insInv = db.prepare('INSERT INTO inventory_items (branch_id,name_ar,category,unit,qty,min_qty,unit_cost,currency) VALUES (?,?,?,?,?,?,?,?)');
const invEG = [
  ['بلطي طازج', 'أسماك', 'كجم', 180, 60, 95], ['بوري طازج', 'أسماك', 'كجم', 90, 40, 210],
  ['قاروص', 'أسماك', 'كجم', 55, 25, 260], ['جمبري جامبو', 'مجمدات', 'كجم', 40, 20, 380],
  ['كاليماري', 'مجمدات', 'كجم', 35, 15, 220], ['أرز', 'مستلزمات', 'كجم', 250, 100, 28],
  ['زيت قلي', 'مستلزمات', 'لتر', 120, 60, 65], ['دقيق', 'مستلزمات', 'كجم', 80, 30, 22],
  ['خليط بهارات البحر', 'مستلزمات', 'كجم', 12, 5, 340], ['ليمون', 'خضروات', 'كجم', 45, 20, 35],
  ['طماطم', 'خضروات', 'كجم', 70, 30, 18], ['بقدونس وكزبرة', 'خضروات', 'كجم', 15, 6, 25],
  ['طحينة', 'مستلزمات', 'كجم', 25, 10, 90], ['عبوات تغليف كبيرة', 'تغليف', 'قطعة', 2400, 800, 3.5],
  ['عبوات تغليف صغيرة', 'تغليف', 'قطعة', 3200, 1000, 2], ['مشروبات غازية', 'مشروبات', 'علبة', 900, 300, 12],
];
const invKW = [
  ['هامور طازج', 'أسماك', 'كجم', 120, 50, 3.2], ['زبيدي طازج', 'أسماك', 'كجم', 70, 30, 5.8],
  ['شعري', 'أسماك', 'كجم', 60, 25, 2.6], ['روبيان', 'مجمدات', 'كجم', 45, 20, 4.5],
  ['كاليماري', 'مجمدات', 'كجم', 30, 15, 2.2], ['أرز باسمتي', 'مستلزمات', 'كجم', 200, 80, 0.9],
  ['زيت قلي', 'مستلزمات', 'لتر', 100, 50, 0.55], ['دقيق', 'مستلزمات', 'كجم', 60, 25, 0.28],
  ['خليط بهارات البحر', 'مستلزمات', 'كجم', 10, 4, 2.9], ['ليمون', 'خضروات', 'كجم', 40, 15, 0.32],
  ['طماطم', 'خضروات', 'كجم', 55, 25, 0.45], ['بقدونس وكزبرة', 'خضروات', 'كجم', 12, 5, 0.25],
  ['طحينة', 'مستلزمات', 'كجم', 20, 8, 0.8], ['عبوات تغليف كبيرة', 'تغليف', 'قطعة', 2000, 700, 0.03],
  ['عبوات تغليف صغيرة', 'تغليف', 'قطعة', 2600, 900, 0.02], ['مشروبات غازية', 'مشروبات', 'علبة', 750, 250, 0.12],
];
for (const b of branches) {
  const list = b.currency === 'EGP' ? invEG : invKW;
  const f = branchFactor[b.id] || 1;
  for (const it of list) {
    let qty = Math.round(it[3] * f * rf(0.6, 1.3));
    if (rnd() < 0.18) qty = Math.round(it[4] * rf(0.2, 0.85));
    insInv.run(b.id, it[0], it[1], it[2], qty, it[4], it[5], b.currency);
  }
  // a few low-stock menu products for alerts
  const lowCount = ri(1, 3);
  const prods = prodsByBranch[b.id].all;
  for (let i = 0; i < lowCount && prods.length; i++) {
    const p = pick(prods);
    db.prepare('UPDATE products SET stock=? WHERE id=?').run(ri(0, 6), p.id);
  }
}

// ---------- stock transfers ----------
const insTr = db.prepare('INSERT INTO stock_transfers (from_branch_id,to_branch_id,item_name,qty,unit,date,status) VALUES (?,?,?,?,?,?,?)');
for (let i = 0; i < 14; i++) {
  const from = ri(1, 4); let to = ri(1, 4); if (to === from) to = (to % 4) + 1;
  const d = new Date(today); d.setDate(d.getDate() - ri(0, 25));
  insTr.run(from, to, pick(['بلطي طازج', 'بوري طازج', 'زيت قلي', 'أرز', 'عبوات تغليف كبيرة', 'جمبري جامبو']), ri(10, 120), pick(['كجم', 'لتر', 'قطعة']), dateStr(d), pick(['تمت', 'تمت', 'في الطريق']));
}
insTr.run(3, 1, 'روبيان', 25, 'كجم', dateStr(days[DAYS - 3]), 'في الطريق');

// علامة إن القاعدة دي قاعدة ديمو: السيرفر بيعتمد عليها عشان يعرف إنه مسموح يجدّد بيانات
// العرض (تواريخها نسبية ليوم التهيئة) — وقاعدة بيانات حقيقية عمرها ما بتتجدّد تلقائياً
db.exec('CREATE TABLE IF NOT EXISTS app_meta(key TEXT PRIMARY KEY, value TEXT)');
db.prepare("INSERT INTO app_meta(key,value) VALUES('demo','1') ON CONFLICT(key) DO UPDATE SET value='1'").run();
db.prepare("INSERT INTO app_meta(key,value) VALUES('seeded_at',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(new Date().toISOString());
db.prepare("INSERT INTO app_meta(key,value) VALUES('user_data','0') ON CONFLICT(key) DO UPDATE SET value='0'").run();
db.exec('VACUUM');
const counts = {};
for (const t of ['branches', 'products', 'offers', 'orders', 'order_items', 'employees', 'attendance', 'expenses', 'quality_inspections', 'complaints', 'production', 'suppliers', 'purchase_orders', 'inventory_items', 'stock_transfers'])
  counts[t] = db.prepare(`SELECT COUNT(*) c FROM ${t}`).get().c;
console.log('Seeded', dbPath, JSON.stringify(counts));
db.close();
