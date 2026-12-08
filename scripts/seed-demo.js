#!/usr/bin/env node

// v2.74: `sleep` مش موجود على ويندوز — الانتظار بقى داخل العملية نفسها
const sleepMs = (ms) => { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch (e) {} };
/*
 * seed-demo.js — يزرع ديمو واقعي في قواعد نور البحر، مرة واحدة أو أكتر بأمان.
 *
 * التشغيل:
 *   node scripts/seed-demo.js            # يزرع ويتحقق ويطبع الأرقام
 *   node scripts/seed-demo.js --dry-run  # يقول هيعمل إيه من غير ما يكتب
 *
 * إيه اللي بيتزرع:
 *   1. تكلفة لكل منتج في الكاشير بنسبة فئته (سمك 42٪ · أرز/سلطات/شوربة/مكرونة 27٪ · الباقي 30٪)
 *   2. كتالوج التكاليف (dishes) مرآة لمنتجات الكاشير + sku_map لكل منتج
 *   3. أوردرات مدفوعة: 4 فروع × 14 يوم، متوسط فاتورة ~500 ج.م
 *   4. sales في التكاليف مشتقة من أوردرات الكاشير (كل صف له source و event_id)
 *   5. hr_labor_day: 28 يوم فرع من مرتبات الموظفين (المرتب الشهري ÷ 30)
 *   6. مشتريات (stock_moves kind='in') ≈ 34٪ من إيراد أصناف اليوم
 *
 * idempotent: كل صف بيكتبه السكربت متعلّم (source='cashier' / event_id / note='demo-seed')
 * وبيتشال قبل ما يتكتب تاني، فتشغيله مرتين مش بيضاعف الأرقام.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DATA = process.env.FH_DATA || path.join(ROOT, 'data');
const DRY = process.argv.includes('--dry-run');
// نسب ضريبية للديمو فقط — بتتقري من إعدادات الكاشير لو موجودة، والافتراضي 14٪ ضريبة قيمة مضافة و12٪ خدمة.
// الـREADME بيقول إنها افتراضي ديمو مش فتوى ضريبية.
const VAT_RATE = (() => { try { const { DatabaseSync } = require('node:sqlite'); const d = new DatabaseSync(path.join(process.env.FH_DATA || path.join(require('path').resolve(__dirname, '..'), 'data'), 'cashier.db')); const r = d.prepare("SELECT value FROM settings WHERE key='vat_rate'").get(); d.close(); const v = Number(r && r.value); return Number.isFinite(v) && v >= 0 && v <= 50 ? v : 14; } catch (e) { return 14; } })();
const SERVICE_RATE = (() => { try { const { DatabaseSync } = require('node:sqlite'); const d = new DatabaseSync(path.join(process.env.FH_DATA || path.join(require('path').resolve(__dirname, '..'), 'data'), 'cashier.db')); const r = d.prepare("SELECT value FROM settings WHERE key='service_rate'").get(); d.close(); const v = Number(r && r.value); return Number.isFinite(v) && v >= 0 && v <= 50 ? v : 12; } catch (e) { return 12; } })();
const FORCE = process.argv.includes('--force');
// أي صف مصدره مش demo-* = بيانات مستخدم. الافتراضي إن الزرع ما يمسحهاش أبدًا.
const BRANCHES = [['b1', 1, 'B1'], ['b2', 2, 'B2'], ['b4', 3, 'B4'], ['b3', 4, 'B3']];
const DAYS = 14;
const TARGET_TICKET = 500;
let _seed = 20261205;
function rnd() { _seed |= 0; _seed = _seed + 0x6D2B79F5 | 0; let t = Math.imul(_seed ^ _seed >>> 15, 1 | _seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }
const FOOD_PCT = 0.34;      // حصة المشتريات من إيراد الأصناف
// v3.91: الرقم ده بيحدد نسبة العمالة من الإيراد. 760k كانت بتطلع 11.5٪ (أقل من مدى 13–15٪)، 890k بتطلع ~13.5٪
const PAYROLL_TARGET = 890000; // إجمالي المرتبات الشهرية المستهدف
const STAFF_PER_BRANCH = 25;

function loadDb(file) {
  let Database;
  for (const p of [path.join(ROOT, 'apps/cashier/node_modules/better-sqlite3'), 'better-sqlite3']) {
    try { Database = require(p); break; } catch (e) {}
  }
  if (!Database) throw new Error('better-sqlite3 مش موجود — شغّل npm install في apps/cashier الأول');
  const f = path.join(DATA, file);
  // v2.65: القاعدة بتتولد لما التطبيقات تقوم، والزرع ممكن يتشغّل قبلها بثواني.
  // بنستنى بدل ما نقع: محاولة كل ثانية لحد 3 دقايق (أول تشغيل بياخد ~100 ثانية)، ورسالة كل 10 ثواني.
  if (!fs.existsSync(f)) {
    const t0 = Date.now();
    let last = -10;
    process.stdout.write('مستني التطبيقات تقوم… (' + file + ')\n');
    while (!fs.existsSync(f) && Date.now() - t0 < 180000) {
      const sec = Math.round((Date.now() - t0) / 1000);
      if (sec - last >= 10) { last = sec; process.stdout.write('مستني التطبيقات تقوم… ' + sec + ' ثانية\n'); }
      sleepMs(1000);
    }
    if (!fs.existsSync(f)) throw new Error('قاعدة مش موجودة: ' + f + ' — شغّل التطبيقات مرة عشان تنشئها (استنيت 3 دقايق)');
    process.stdout.write('التطبيقات قامت — القاعدة ظهرت بعد ' + Math.round((Date.now() - t0) / 1000) + ' ثانية\n');
  }
  return new Database(f);
}

const r2 = (n) => Math.round(n * 100) / 100;
const dstr = (d) => d.toISOString().slice(0, 10);


// ===== صفحة بيضاء أول مرة =====
// التطبيقات بتزرع ديمو من نفسها أول تشغيل. أول مرة السكربت بيمسح كل جداول الديمو ويبدأ نضيف،
// وبعد كده أي إعادة تشغيل بتمسح صفوف السكربت بس — أوردرات المستخدم الحقيقية مابتتمسحش.
function metaDb(db) { db.exec('CREATE TABLE IF NOT EXISTS app_meta(k TEXT PRIMARY KEY, v TEXT)'); }
function seededBefore(db) { metaDb(db); return !!db.prepare("SELECT v FROM app_meta WHERE k='demo_seeded'").get(); }
function markSeeded(db) { metaDb(db); db.prepare("INSERT OR REPLACE INTO app_meta(k,v) VALUES('demo_seeded','1')").run(); }
function foreignOrders(cash) {
  try { return cash.prepare("SELECT COUNT(*) n FROM orders WHERE COALESCE(TRIM(source),'') NOT LIKE 'demo-%'").get().n; } catch (e) { return 0; }
}

function wipeFirstRun(cash, cost, dry) {
  const out = {};
  const del = (db, t) => { try { const n = db.prepare('SELECT COUNT(*) n FROM ' + t).get().n; if (!dry && n) db.prepare('DELETE FROM ' + t).run(); out[t] = n; } catch (e) { out[t] = 'skip'; } };
  // الأوردرات: بيمسح ديمو التطبيقات والزرع بس، إلا لو المستخدم طلب --force
  try {
    const ids = cash.prepare('SELECT id FROM orders' + (FORCE ? '' : " WHERE COALESCE(TRIM(source),'') LIKE 'demo-%'")).all().map((r) => r.id);
    if (!dry) for (let i = 0; i < ids.length; i += 500) {
      const q = ids.slice(i, i + 500).join(',');
      cash.prepare('DELETE FROM order_items WHERE order_id IN (' + q + ')').run();
      cash.prepare('DELETE FROM payments WHERE order_id IN (' + q + ')').run();
      cash.prepare('DELETE FROM orders WHERE id IN (' + q + ')').run();
    }
    out.orders = ids.length;
  } catch (e) { out.orders = 'skip'; }
  // hr_labor_seen: كاتب الدمج في التكاليف بيسجّل فيه event_id، ولو مااتمسحش طاقم مايقدرش يعيد الدفع بعد الزرع
  for (const t of ['sales', 'stock_moves', 'hr_labor_day', 'hr_labor_seen']) del(cost, t);
  return out;
}

function seedProducts(cash, dry) {
  const cats = Object.fromEntries(cash.prepare('SELECT id,name_ar FROM categories').all().map((c) => [c.id, c.name_ar]));
  const FISH = ['صواني', 'أسماك', 'قشريات', 'جمبري', 'فيليه', 'سبيط', 'طواجن', 'وجبات'];
  const LIGHT = ['أرز', 'سلطات', 'سلطل', 'شورب', 'مكرون', 'أطباق جانبية', 'الأطباق', 'المكرونة'];
  // v3.91: 0.42/0.27/0.30 كانت بتطلع تكلفة أكل 30٪ بالظبط، فـprime كان 43.5٪ (أقل من مدى 44–48).
  // ٣٪ أعلى بتطلع ~31٪ تكلفة أكل و~44.5٪ prime، والاتنين جوه مداهم.
  const pct = (name) => (FISH.some((w) => name.includes(w)) ? 0.434 : LIGHT.some((w) => name.includes(w)) ? 0.279 : 0.31);
  const rows = cash.prepare('SELECT id,price,category_id FROM products').all();
  let n = 0;
  const upd = cash.prepare('UPDATE products SET cost=? WHERE id=?');
  for (const p of rows) {
    const price = Number(p.price || 0);
    const cost = price > 0 ? r2(price * pct(cats[p.category_id] || '')) : 0;
    if (!dry) upd.run(cost, p.id);
    n++;
  }
  return n;
}

// المستلزمات والتغليف: الأكياس والعلب مش أطباق. بنعلّم عليها is_supply=1 وبنسيبها في تصنيف «مستلزمات وتغليف»
// بتاع الفرع. الأسعار والمبيعات ما بتتلمسش — الفلوس دخلت فعلًا، بس مكانها في التقرير مش «أكثر طبق مبيعًا».
// v2.68: أول تشغيل بارد القاعدة بتتولد قبل ما التطبيق يخلّص الترحيل، فالعمود ممكن يبقى لسه مش موجود.
// بنستنى التطبيق يجهّز الجدول بدل ما نقع بـ no such column.
function waitColumn(db, table, column, label) {
  const has = () => { try { return db.prepare('PRAGMA table_info(' + table + ')').all().some((c) => c.name === column); } catch (e) { return false; } };
  if (has()) return;
  const t0 = Date.now(); let last = -10;
  process.stdout.write('مستني التطبيقات تجهّز قاعدة ' + (label || table) + '…\n');
  while (!has() && Date.now() - t0 < 180000) {
    const sec = Math.round((Date.now() - t0) / 1000);
    if (sec - last >= 10) { last = sec; process.stdout.write('مستني التطبيقات تجهّز قاعدة ' + (label || table) + '… ' + sec + ' ثانية\n'); }
    sleepMs(1000);
  }
  if (!has()) throw new Error('قاعدة ' + (label || table) + ' لسه مش جاهزة: العمود ' + column + ' مش موجود بعد 3 دقايق — شغّل التطبيقات تاني');
}

// v2.70: اللانشر بيكتب data/apps_ready.json بعد ما التطبيقات تقوم. الزرع بيستناها،
// وبعدين بيتأكد إن كل تطبيق بيرد على /api/health — ولو واحد ناقص بيقول اسمه.
const HEALTH_PORTS = [['الكاشير', 4601], ['المخزن', 4602], ['التكاليف', 4603], ['الحسابات', 4604], ['لوحة المالك', 4605], ['طقم', 4606]];
function readyFile() {
  try { return JSON.parse(fs.readFileSync(path.join(DATA, 'apps_ready.json'), 'utf8')); } catch (e) { return null; }
}
function downApps() {
  const code = "const http=require('http');const A=" + JSON.stringify(HEALTH_PORTS) + ";" +
    "let i=0,down=[];(function n(){if(i>=A.length){console.log(down.join('|'));return}const k=A[i][0],p=A[i][1];i++;" +
    "const rq=http.get({host:'127.0.0.1',port:p,path:'/api/health',timeout:1500},res=>{res.resume();res.on('end',()=>{if(res.statusCode>=500)down.push(k);n()})});" +
    "rq.on('timeout',()=>{rq.destroy();down.push(k);n()});rq.on('error',()=>{down.push(k);n()})})();";
  try {
    const out = require('child_process').execFileSync(process.execPath, ['-e', code], { timeout: 20000 }).toString().trim();
    return out ? out.split('|').filter(Boolean) : [];
  } catch (e) { return []; }
}
function waitAllApps() {
  const t0 = Date.now(); let last = -10;
  if (!readyFile()) process.stdout.write('مستني التطبيقات تقوم…\n');
  while ((!readyFile() || downApps().length) && Date.now() - t0 < 180000) {
    const sec = Math.round((Date.now() - t0) / 1000);
    if (sec - last >= 10) { last = sec; const d = downApps(); process.stdout.write('مستني التطبيقات تقوم… ' + sec + ' ثانية' + (d.length ? ' (ناقص: ' + d.join(' · ') + ')' : '') + '\n'); }
    sleepMs(5000);
  }
  const d = downApps();
  if (!readyFile()) throw new Error('المنظومة لسه بتقوم بعد 3 دقايق — شوف نافذة npm start وبعدها شغّل npm run seed');
  // v3.91: تطبيق واقف مش بيمنع الزرع — بنزرع اللي قاعد شغال، واللي واقف بيتخطى بسطر واضح
  if (d.length) process.stdout.write('ناقص: ' + d.join(' · ') + ' — هزرع اللي شغال، والباقي هيتخطى\n');
  else process.stdout.write('التطبيقات جاهزة كلها بعد ' + Math.round((Date.now() - t0) / 1000) + ' ثانية\n');
}

function markSupplies(cash, dry) {
  const SUPPLY_RE = /كيس|أكياس|اكياس|تغليف|علب|علبة|منديل|بلاستيك|شنطة|شنط/;
  const rows = cash.prepare('SELECT id,name_ar,category_id,branch FROM products').all();
  const branches = cash.prepare('SELECT code,name_ar FROM branches').all();
  const bname = Object.fromEntries(branches.map((b) => [b.code, b.name_ar]));
  const cats = cash.prepare('SELECT id,name_ar FROM categories').all();
  const catFor = (br) => {
    const want = 'مستلزمات وتغليف - ' + (bname[br] || br);
    const found = cats.find((c) => c.name_ar === want);
    if (found) return found.id;
    if (dry) return null;
    const r = cash.prepare("INSERT INTO categories(name_ar,name_en,color,sort,station) VALUES(?,?,?,?,?)").run(want, 'مستلزمات وتغليف', '#8A8F98', 99, 'store');
    const id = Number(r.lastInsertRowid);
    cats.push({ id, name_ar: want });
    return id;
  };
  const upd = cash.prepare('UPDATE products SET is_supply=1, category_id=? WHERE id=?');
  const zero = cash.prepare('UPDATE products SET is_supply=0 WHERE id=?');
  let n = 0;
  for (const p of rows) {
    if (SUPPLY_RE.test(String(p.name_ar || ''))) {
      const cid = catFor(p.branch);
      if (!dry && cid) upd.run(cid, p.id);
      n++;
    } else if (!dry) zero.run(p.id);
  }
  return n;
}

function seedCatalog(cash, cost, dry) {
  const prods = cash.prepare('SELECT id,name_ar,category_id,price,branch,COALESCE(is_supply,0) is_supply FROM products').all();
  const cats = Object.fromEntries(cash.prepare('SELECT id,name_ar FROM categories').all().map((c) => [c.id, c.name_ar]));
  const bn = Object.fromEntries(cash.prepare('SELECT code,name_ar FROM branches').all().map((b) => [b.code, b.name_ar]));
  // تطبيق التكاليف لازم يعرف مين مستلزمات عشان يفصل تكلفتها عن تكلفة الأكل
  if (!dry) { try { cost.prepare('ALTER TABLE dishes ADD COLUMN is_supply INTEGER DEFAULT 0').run(); } catch (e) {} }
  if (!dry) {
    cost.prepare('DELETE FROM sku_map').run();
    cost.prepare("DELETE FROM dishes WHERE name LIKE '% · %'").run();
  }
  let id = cost.prepare('SELECT COALESCE(MAX(id),0) m FROM dishes').get().m;
  const insD = cost.prepare('INSERT INTO dishes(id,name,type,price,portions,is_supply) VALUES(?,?,?,?,1,?)');
  const insS = cost.prepare('INSERT INTO sku_map(sku,dish_id) VALUES(?,?)');
  // كل طبق لازم يكون له تكلفة، وإلا تطبيق التكاليف بيقول «صنف من غير تكلفة» والكروت تفضل «غير متاح».
  // التكلفة من فئة الصنف: سمك 42٪ · أرز وسلطات وشوربة ومكرونة 27٪ · الباقي 30٪ (نفس نسب الكاشير).
  const pctFor = (cat) => {
    const c = String(cat || '');
    if (/سمك|بحري|سي ?فود|جمبري|روبيان/.test(c)) return 0.42;
    if (/أرز|رز|سلط|شورب|مكرون|مقبل/.test(c)) return 0.27;
    return 0.30;
  };
  const ingIds = {};
  if (!dry) {
    const findIng = cost.prepare('SELECT id FROM items WHERE name=?');
    const insIng = cost.prepare("INSERT INTO items(name,unit,avg_cost,category,unit_kind,yield_pct) VALUES(?,?,?,?,?,?)");
    for (const [key, nm] of [['fish', 'سمك طازج (ديمو)'], ['side', 'أرز وسلطات (ديمو)'], ['other', 'مستلزمات عامة (ديمو)']]) {
      const row = findIng.get(nm);
      ingIds[key] = row ? row.id : insIng.run(nm, 'كجم', 100, 'ديمو', 'weight', 100).lastInsertRowid;
    }
    cost.prepare("DELETE FROM recipe WHERE dish_id IN (SELECT id FROM dishes WHERE name LIKE '% · %')").run();
  }
  const insR = cost.prepare('INSERT INTO recipe(dish_id,item_id,qty) VALUES(?,?,?)');
  for (const p of prods) {
    id++;
    const cat = cats[p.category_id] || '';
    const type = cat.includes('صواني') ? 'tray' : 'meal';
    const name = String(p.name_ar || '').trim() + ' · ' + (bn[p.branch] || p.branch);
    if (!dry) {
      insD.run(id, name, type, Number(p.price || 0), Number(p.is_supply) ? 1 : 0); insS.run(String(p.id), id);
      const pc = pctFor(cat);
      const key = pc === 0.42 ? 'fish' : (pc === 0.27 ? 'side' : 'other');
      const qty = r2((Number(p.price || 0) * pc) / 100);
      if (qty > 0) insR.run(id, ingIds[key], qty);
    }
  }
  return prods.length;
}

function seedOrders(cash, dry) {
  const prods = cash.prepare('SELECT id,name_ar,price,cost FROM products WHERE is_active=1 AND price BETWEEN 120 AND 420').all();
  if (!prods.length) throw new Error('مفيش منتجات بأسعار 120–420 في الكاشير');
  const del = cash.prepare("SELECT id FROM orders WHERE source='demo-seed'").all();
  for (const o of del) {
    if (dry) continue;
    cash.prepare('DELETE FROM order_items WHERE order_id=?').run(o.id);
    cash.prepare('DELETE FROM payments WHERE order_id=?').run(o.id);
    cash.prepare('DELETE FROM orders WHERE id=?').run(o.id);
  }
  if (dry) return 0;
  const startSeq = {};
  for (const [b, , pre] of BRANCHES) {
    const r = cash.prepare('SELECT MAX(CAST(substr(receipt_no,4) AS INTEGER)) m FROM orders WHERE receipt_no LIKE ?').get(pre + '-%');
    startSeq[b] = (r.m || 0) + 1;
  }
  let oid = cash.prepare('SELECT COALESCE(MAX(id),0) m FROM orders').get().m;
  let iid = cash.prepare('SELECT COALESCE(MAX(id),0) m FROM order_items').get().m;
  let pid = cash.prepare('SELECT COALESCE(MAX(id),0) m FROM payments').get().m;
  // الأعمدة بتتحدد من القاعدة نفسها: القاعدة الجديدة عندها أعمدة أقل من اللي اتضافت بالترقية
  const OCOLS = cash.prepare('PRAGMA table_info(orders)').all().map((c) => c.name);
  const ODEF = { id: null, receipt_no: null, order_type: 'takeaway', status: 'paid', kitchen_status: 'done', subtotal: 0, discount_amount: 0, discount_percent: 0, vat_amount: 0, total: 0, created_at: null, paid_at: null, delivery_fee: 0, daily_seq: 0, seq_day: null, branch: null, source: 'demo-seed', vat_rate: 0, service_amount: 0, close_id: null, on_waste_table: 0, urgent: 0, print_count: 0, points_redeemed: 0, cod: 0 };
  const OKEYS = Object.keys(ODEF).filter((k) => OCOLS.includes(k));
  const insO = cash.prepare('INSERT INTO orders(' + OKEYS.join(',') + ') VALUES(' + OKEYS.map(() => '?').join(',') + ')');
  const oRun = (v) => insO.run(...OKEYS.map((k) => (k in v ? v[k] : ODEF[k])));
  const insI = cash.prepare('INSERT INTO order_items(id,order_id,product_id,name,qty,unit,unit_price,discount,total,returned_qty,cogs_unit,kitchen_done) VALUES(?,?,?,?,?,?,?,0,?,0,?,1)');
  const insP = cash.prepare('INSERT INTO payments(id,order_id,method,amount,created_at) VALUES(?,?,?,?,?)');
  const today = new Date();
  let made = 0;
  let sum = 0;
  cash.transaction(() => {
    for (const [b, , pre] of BRANCHES) {
      let seq = startSeq[b];
      for (let back = DAYS - 1; back >= 0; back--) {
        const d = new Date(today.getTime() - back * 86400000);
        const day = dstr(d);
        const n = back === 0 ? 30 : 85 + Math.floor(rnd() * 16);
        for (let i = 0; i < n; i++) {
          const hour = back === 0 ? 9 + Math.floor(rnd() * 3) : 12 + Math.floor(rnd() * 12);
          const ts = day + ' ' + String(hour).padStart(2, '0') + ':' + String(Math.floor(rnd() * 60)).padStart(2, '0') + ':00';
          const k = rnd() < 0.45 ? 1 : rnd() < 0.75 ? 2 : 3;
          const picked = [];
          const used = new Set();
          while (picked.length < k) { const p = prods[Math.floor(rnd() * prods.length)]; if (!used.has(p.id)) { used.add(p.id); picked.push(p); } }
          let sub = 0;
          const items = picked.map((p) => { const qty = rnd() < 0.75 ? 1 : 2; const tot = r2(p.price * qty); sub += tot; return { p, qty, tot }; });
          sub = r2(sub);
          const fee = rnd() < 0.3 ? 15 : 0;
          // الترتيب: أصناف → خدمة (نسبة من الأصناف) → ضريبة على (أصناف + خدمة) → إجمالي + رسوم توصيل
          // النسب إعدادات (افتراضي ديمو 12٪ خدمة و14٪ ضريبة) — مش أرقام مثبتة في الكود
          const svc = r2(sub * SERVICE_RATE / 100);
          const vat = r2((sub + svc) * VAT_RATE / 100);
          const total = r2(sub + svc + vat + fee);
          oid++;
          oRun({ id: oid, receipt_no: pre + '-' + String(seq).padStart(6, '0'), order_type: fee ? 'delivery' : 'takeaway', status: 'paid', kitchen_status: 'done', subtotal: sub, vat_amount: vat, service_amount: svc, vat_rate: VAT_RATE, total: total, created_at: ts, paid_at: ts, delivery_fee: fee, daily_seq: seq, seq_day: day, branch: b, cod: fee ? 1 : 0 });
          for (const it of items) { iid++; insI.run(iid, oid, it.p.id, it.p.name_ar, it.qty, 'طبق', it.p.price, it.tot, it.p.cost); }
          pid++;
          insP.run(pid, oid, rnd() < 0.6 ? 'cash' : rnd() < 0.6 ? 'vodafone_cash' : 'instapay', total, ts);
          seq++; made++; sum += total;
        }
      }
    }
  })();
  return { made, sum: r2(sum) };
}

// قيود الحسابات من نفس أوردرات الزرع: كل أوردر مدفوع بياخد قيد في دفتر الحسابات
// بنفس قواعد الكاشير الحقيقي (إيراد حسب نوع الأوردر، خدمة، ضريبة، وتحصيل على الخزنة/المحفظة).
// معلّم بـsource='cashier-seed' وevent_id='seed:<رقم الفاتورة>'، فإعادة الزرع بتمسح قيوده بس.
function seedLedger(cash, dry) {
  const accFile = path.join(DATA, 'accounts.db');
  if (!fs.existsSync(accFile)) return { n: 0, skipped: 'no accounts.db' };
  const acc = loadDb('accounts.db');
  const REV = { dine_in: '4101', delivery: '4102', takeaway: '4103' };
  const PAY = { cash: '1101', drawer: '1102', vodafone_cash: '1120', instapay: '1120', wallet: '1120', card: '1110', visa: '1110', mastercard: '1110', meeza: '1110' };
  const rows = cash.prepare("SELECT id,receipt_no,paid_at,branch,order_type,COALESCE(total,0) total,COALESCE(vat_amount,0) vat,COALESCE(service_amount,0) svc,COALESCE(delivery_fee,0) fee FROM orders WHERE source='demo-seed' AND status='paid'").all();
  if (dry) { acc.close(); return { n: rows.length }; }
  const pays = {};
  for (const p of cash.prepare('SELECT order_id,method,amount FROM payments').all()) (pays[p.order_id] = pays[p.order_id] || []).push(p);
  // الدفتر append-only (فيه trigger بيمنع الحذف) — فمفيش مسح: القيد الموجود بنفس الـevent_id بيتخطى،
  // والقيد اللي أوردره اتمسح بيتعملّه قيد عكسي (وليس حذف).
  const insJ = acc.prepare('INSERT INTO journals(no,day,memo,source,event_id,created,who) VALUES(?,?,?,?,?,?,?)');
  const insL = acc.prepare('INSERT INTO lines(journal_id,account,debit,credit,branch,memo) VALUES(?,?,?,?,?,?)');
  const haveEv = new Set(acc.prepare('SELECT event_id FROM journals WHERE event_id IS NOT NULL').all().map((r) => r.event_id));
  const orderRc = new Set(cash.prepare('SELECT receipt_no FROM orders').all().map((r) => r.receipt_no));
  let reversed = 0;
  for (const j of acc.prepare("SELECT id,day,event_id,memo FROM journals WHERE source='cashier-seed' AND (event_id LIKE 'seed:%' OR event_id LIKE 'exp:%')").all()) {
    const rc = String(j.event_id).replace(/^(seed|exp):/, '');
    if (orderRc.has(rc)) continue;                       // الأوردر لسه موجود — القيد سليم
    const rev = 'seedrev:' + j.event_id;
    if (haveEv.has(rev)) continue;                       // اتعمل عكس قبل كده
    const old = acc.prepare('SELECT account,debit,credit,branch FROM lines WHERE journal_id=?').all(j.id);
    if (!old.length) continue;
    const rid = insJ.run('R' + String(j.id).padStart(6, '0') + '-' + j.day, j.day, 'عكس قيد ديمو — ' + j.memo, 'cashier-seed', rev, new Date().toISOString(), 'seed').lastInsertRowid;
    for (const l of old) insL.run(rid, l.account, r2(l.credit), r2(l.debit), l.branch, 'عكس ديمو');
    haveEv.add(rev); reversed++;
  }
  let n = 0;
  acc.transaction(() => {
    for (const o of rows) {
      const day = String(o.paid_at || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
      if (haveEv.has('seed:' + o.receipt_no)) continue;   // القيد موجود بالفعل — مفيش تكرار
      const lines = [];
      for (const p of (pays[o.id] || [])) lines.push([PAY[p.method] || '1101', r2(p.amount), 0]);
      if (!lines.length) lines.push(['1101', r2(o.total), 0]);
      const fee = r2(o.fee || 0);
      const net = r2(o.total - o.vat - o.svc - fee);
      lines.push([REV[o.order_type] || '4103', 0, net]);
      if (fee > 0) lines.push(['4106', 0, fee]);
      if (o.svc > 0) lines.push(['4105', 0, r2(o.svc)]);
      if (o.vat > 0) lines.push(['2201', 0, r2(o.vat)]);
      const dr = r2(lines.reduce((a, l) => a + l[1], 0));
      const cr = r2(lines.reduce((a, l) => a + l[2], 0));
      const diff = r2(dr - cr);
      if (Math.abs(diff) > 0.01) lines.push(diff > 0 ? ['1102', 0, diff] : ['1102', -diff, 0]);
      n++;
      const id = insJ.run('S' + String(n).padStart(6, '0') + '-' + day, day, 'فاتورة ' + o.receipt_no, 'cashier-seed', 'seed:' + o.receipt_no, new Date().toISOString(), 'seed').lastInsertRowid;
      for (const [a, d, c] of lines) insL.run(id, a, d, c, o.branch, 'مبيعات');
    }
  })();
  // قيود الكاشير الحقيقية اللي أوردرها اتمسح: بتتعكس (مش بتتمسح) وتتعدّ
  let orphans = 0;
  // قيود الكاشير الحقيقية: بتتعكس بس في حالة --force (يعني المستخدم طلب «ابدأ من جديد»)،
  // ومش بنعتمد على رقم الفاتورة لأنه بيتعاد استخدامه بعد المسح — بنعتمد على event_id بتاع الحدث.
  const evIds = new Set(cash.prepare('SELECT event_id FROM fh_events').all().map((r) => String(r.event_id)));
  for (const j of (FORCE ? acc.prepare("SELECT id,day,event_id,memo FROM journals WHERE source='cashier'").all() : [])) {
    if (j.event_id && evIds.has(String(j.event_id))) continue;
    const rev = 'orphanrev:' + j.id;
    if (haveEv.has(rev)) continue;
    const old = acc.prepare('SELECT account,debit,credit,branch FROM lines WHERE journal_id=?').all(j.id);
    if (!old.length) continue;
    const rid = insJ.run('O' + String(j.id).padStart(6, '0') + '-' + j.day, j.day, 'عكس قيد مالوش أوردر — ' + j.memo, 'cashier-seed', rev, new Date().toISOString(), 'seed').lastInsertRowid;
    for (const l of old) insL.run(rid, l.account, r2(l.credit), r2(l.debit), l.branch, 'عكس يتيم');
    haveEv.add(rev); orphans++;
  }
  acc.close();
  return { n, orphans, reversed };
}

// جانب المصروف في الدفتر: تكلفة مبيعات + مشتريات + عمالة.
// نفس القاعدة: السكربت بيقرأ المدخلات المزروعة (بنود الأوردر، stock_moves، hr_labor_day) وبيقيّدها،
// والتطبيق بيقرأ القيود. مفيش رقم مصروف مكتوب بالإيد جوه السكربت.
function seedLedgerExpenses(cash, cost, dry) {
  const accFile = path.join(DATA, 'accounts.db');
  if (!fs.existsSync(accFile)) return { n: 0, skipped: 'no accounts.db' };
  const acc = loadDb('accounts.db');
  const BR = Object.fromEntries(BRANCHES.map(([slug, id]) => [id, slug]));
  const insJ = acc.prepare('INSERT INTO journals(no,day,memo,source,event_id,created,who) VALUES(?,?,?,?,?,?,?)');
  const insL = acc.prepare('INSERT INTO lines(journal_id,account,debit,credit,branch,memo) VALUES(?,?,?,?,?,?)');
  const haveEv = new Set(acc.prepare('SELECT event_id FROM journals WHERE event_id IS NOT NULL').all().map((r) => r.event_id));
  const now = new Date().toISOString();
  // ترقيم القيود يكمل من آخر رقم موجود — الأرقام بتتكرر عبر التشغيلات والسكربت idempotent
  let n = Number((acc.prepare("SELECT COALESCE(MAX(CAST(substr(no,2,6) AS INTEGER)),0) m FROM journals WHERE no LIKE 'E%'").get() || {}).m) || 0;
  const post = (day, memo, eventId, lines) => {
    if (haveEv.has(eventId)) return;
    const dr = r2(lines.reduce((a, l) => a + l[1], 0));
    const cr = r2(lines.reduce((a, l) => a + l[2], 0));
    if (Math.abs(dr - cr) > 0.01) return;              // مش متوازن = مدخلات ناقصة، مش هنخترع فرق
    if (dr < 0.01) return;
    const id = insJ.run('E' + String(++n).padStart(6, '0') + '-' + day, day, memo, 'cashier-seed', eventId, now, 'seed').lastInsertRowid;
    for (const [a, d, c, br, m] of lines) insL.run(id, a, r2(d), r2(c), br || null, m);
    haveEv.add(eventId);
  };
  // ١) تكلفة المبيعات: من بنود الأوردر (qty × cogs_unit) — مدين 5101 / دائن 1201 مخزون
  const cogs = cash.prepare(`SELECT o.id,o.receipt_no,o.paid_at,o.branch,ROUND(SUM(oi.qty*COALESCE(oi.cogs_unit,0)),2) c
    FROM orders o JOIN order_items oi ON oi.order_id=o.id
    WHERE o.source='demo-seed' AND o.status='paid' GROUP BY o.id`).all();
  // ٢) المشتريات: stock_moves الواردة المزروعة — مدين 1201 / دائن 2101 موردين
  const purch = cost.prepare(`SELECT substr(ts,1,10) day, branch_id, ROUND(SUM(qty*COALESCE(unit_cost,booked_cost,0)),2) c
    FROM stock_moves WHERE kind='in' AND note='demo-seed' GROUP BY 1,2`).all();
  // ٣) العمالة: hr_labor_day (كاتبها تطبيق الموارد البشرية) — مدين 5301 / دائن 2501 مرتبات مستحقة
  const labor = cost.prepare('SELECT day, branch_id, ROUND(SUM(cost),2) c FROM hr_labor_day GROUP BY 1,2').all();
  if (dry) { acc.close(); return { n: cogs.length + purch.length + labor.length }; }
  acc.transaction(() => {
    for (const r of cogs) {
      const day = String(r.paid_at || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !(r.c > 0)) continue;
      post(day, 'تكلفة مبيعات ' + r.receipt_no, 'exp:' + r.receipt_no, [['5101', r.c, 0, r.branch, 'تكلفة مبيعات'], ['1201', 0, r.c, r.branch, 'تكلفة مبيعات']]);
    }
    for (const r of purch) {
      if (!(r.c > 0)) continue;
      post(r.day, 'مشتريات مخزون', 'purch:' + r.day + ':' + r.branch_id, [['1201', r.c, 0, BR[r.branch_id], 'مشتريات'], ['2101', 0, r.c, BR[r.branch_id], 'مشتريات']]);
    }
    // ٢ب) دفعات موردين جزئية: 65٪ من مشتريات اليوم تتدفع نفس اليوم من الخزنة (مدين 2101 / دائن 1101)
    //     الديمو من غير دفعات كان بيطلّع موردين مستحقة 100٪ — ميزان مش واقعي
    for (const r of purch) {
      const pay = r2(r.c * 0.65);
      if (!(pay > 0)) continue;
      post(r.day, 'دفعة مورد', 'pay:' + r.day + ':' + r.branch_id, [['2101', pay, 0, BR[r.branch_id], 'دفعة مورد'], ['1101', 0, pay, BR[r.branch_id], 'دفعة مورد']]);
    }
    for (const r of labor) {
      if (!(r.c > 0)) continue;
      post(r.day, 'مرتبات اليوم — ' + r.day, 'lab:' + r.day + ':' + r.branch_id, [['5301', r.c, 0, BR[r.branch_id], 'مرتبات'], ['2501', 0, r.c, BR[r.branch_id], 'مرتبات']]);
    }
  })();
  acc.close();
  return { n, cogs: cogs.length, purch: purch.length, labor: labor.length };
}

function seedSales(cash, cost, dry) {
  const map = Object.fromEntries(cost.prepare('SELECT sku,dish_id FROM sku_map').all().map((r) => [r.sku, r.dish_id]));
  const pcost = Object.fromEntries(cash.prepare('SELECT id,cost FROM products').all().map((r) => [String(r.id), Number(r.cost || 0)]));
  const br = Object.fromEntries(BRANCHES.map(([slug, id]) => [slug, id]));
  const rows = cash.prepare(`SELECT o.id,o.paid_at,o.branch,oi.product_id,oi.qty,oi.unit_price,COALESCE(oi.cogs_unit,0) cost
    FROM orders o JOIN order_items oi ON oi.order_id=o.id
    WHERE o.status IN ('paid','partially_returned','returned') AND o.paid_at IS NOT NULL`).all();
  if (!dry) cost.prepare("DELETE FROM sales WHERE source='cashier'").run();
  const ins = cost.prepare('INSERT INTO sales(ts,branch_id,dish_id,qty,price_each,cost_each,source,event_id) VALUES(?,?,?,?,?,?,?,?)');
  let n = 0, rev = 0, cogs = 0, miss = 0;
  const insIds = [];
  cost.transaction(() => {
    for (const r of rows) {
      const bid = br[r.branch]; const did = map[String(r.product_id)];
      if (!bid || !did) { miss++; continue; }
      const dt = new Date(String(r.paid_at).replace(' ', 'T'));
      const ts = new Date(dt.getTime() - 2 * 3600000).toISOString().replace(/\.\d+Z$/, '.000Z');
      const c = pcost[String(r.product_id)] || 0;
      if (!dry) { const res = ins.run(ts, bid, did, r.qty, r.unit_price, c, 'cashier', 'order-' + r.id); insIds.push([res.lastInsertRowid, c]); }
      n++; rev += r.qty * r.unit_price; cogs += r.qty * c;
    }
  })();
  // trigger trg_sale_cost بيحسب cost_each من الوصفة، والأطباق دي مفيهاش وصفات — فبنكتب التكلفة من سعر المنتج بعد الإدخال
  if (!dry && insIds.length) {
    const upd = cost.prepare('UPDATE sales SET cost_each=? WHERE id=?');
    cost.transaction(() => { for (const [id, c] of insIds) upd.run(c, id); })();
    const chk = cost.prepare('SELECT ROUND(SUM(qty*cost_each),2) v FROM sales WHERE source=?').get('cashier');
    cogs = Number(chk.v || 0);
  }
  return { n, miss, rev: r2(rev), cogs: r2(cogs), pct: rev > 0 ? r2((cogs / rev) * 100) : null };
}

function seedEmployees(taqum, dry) {
  const per = Math.round(PAYROLL_TARGET / BRANCHES.length / STAFF_PER_BRANCH);
  const first = ['أحمد','محمد','محمود','مصطفى','كريم','حسن','عمرو','طارق','إسلام','باسل','عمر','فهد','ياسر','شريف','هشام','منى','سارة','دينا','شيماء','ياسمين','هبة','هدى','نورهان','مي','رنا'];
  const last = ['عبد الله','سيد','فؤاد','علي','كامل','رأفت','حسين','سالم','نبيل','سامي','عادل','فاروق','حمدي','رمضان','عاطف','محمود','الشريف','السيد','حسن','إبراهيم'];
  const jobs = [['كاشير',5500],['ويتير',5000],['شيف',7500],['مساعد شيف',5200],['طيار',4800],['أمين مخزن',5500],['مشرف صالة',8000],['عامل نظافة',4500]];
  const have = Object.fromEntries(taqum.prepare("SELECT branch_id,COUNT(*) n FROM employees WHERE status='active' GROUP BY 1").all().map((r) => [r.branch_id, r.n]));
  const names = new Set(taqum.prepare('SELECT name_ar FROM employees').all().map((r) => r.name_ar));
  let code = taqum.prepare('SELECT COALESCE(MAX(CAST(substr(code,5) AS INTEGER)),0) m FROM employees').get().m;
  const ins = taqum.prepare(`INSERT INTO employees(code,name_ar,branch_id,dept,job_title,platform_role,hire_date,contract_type,base_salary,insurance_salary,weekly_day_off,status,demo,created_at)
    VALUES(?,?,?,?,?,'staff','2024-01-01','دوام كامل',?,?,NULL,'active',1,datetime('now'))`);
  let n = 0;
  taqum.transaction(() => {
    for (const [slug, bid] of BRANCHES) {
      const need = STAFF_PER_BRANCH - (have[bid] || 0);
      for (let i = 0; i < need; i++) {
        let nm;
        do { nm = first[Math.floor(rnd() * first.length)] + ' ' + last[Math.floor(rnd() * last.length)]; } while (names.has(nm));
        names.add(nm);
        const [job, base] = jobs[Math.floor(rnd() * jobs.length)];
        const sal = Math.round((base + per - 5500) / 100) * 100;
        code++;
        if (!dry) ins.run('DEM-' + String(code).padStart(4, '0'), nm, bid, 'الفرع', job, sal, sal);
        n++;
      }
    }
    // موازنة: إجمالي المرتبات = PAYROLL_TARGET بالظبط
    const all = taqum.prepare("SELECT id,base_salary FROM employees WHERE status='active'").all();
    const tot = all.reduce((a, e) => a + Number(e.base_salary || 0), 0) || 1;
    const f = PAYROLL_TARGET / tot;
    taqum.prepare('UPDATE employees SET weekly_day_off=NULL WHERE demo=1').run();
    const upd = taqum.prepare('UPDATE employees SET base_salary=?,insurance_salary=? WHERE id=?');
    for (const e of all) { const v = Math.round(Number(e.base_salary) * f / 100) * 100; upd.run(v, v, e.id); }
  })();
  return n;
}

// حركات مخزن لليوم: من غيرها كارت «حركات اليوم» بيطلع صفر والصور مش بتوري إن الشاشة شغالة
function seedWarehouseMoves(whdb, dry) {
  const br = whdb.prepare('SELECT id FROM branches ORDER BY id LIMIT 1').get();
  const wh = br ? br.id : null;
  if (!wh) return { skipped: 'مفيش فروع' };
  const lots = whdb.prepare('SELECT id,item_id,qty,unit_cost FROM lots WHERE coalesce(seeded,0)=1 AND qty>0 ORDER BY id LIMIT 8').all();
  if (!lots.length) return { skipped: 'مفيش دفعات' };
  if (!dry) whdb.prepare("DELETE FROM moves WHERE seeded=1 AND user='demo-seed'").run();
  const today = new Date().toISOString().slice(0, 10);
  const at = (h, m) => today + 'T' + String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + ':00';
  const ins = whdb.prepare('INSERT INTO moves(ts,kind,item_id,lot_id,qty,unit_cost,supplier_id,reason,note,user,idem,seeded,wh) VALUES(?,?,?,?,?,?,?,?,?,?,?,1,?)');
  let n = 0;
  const rows = [
    [at(9, 10), 'in', lots[0], Math.round(lots[0].qty * 0.2 * 100) / 100, 1, null, 'استلام من المورد'],
    [at(9, 40), 'in', lots[1] || lots[0], Math.round((lots[1] || lots[0]).qty * 0.15 * 100) / 100, 1, null, 'استلام من المورد'],
    [at(11, 5), 'out', lots[2] || lots[0], Math.round((lots[2] || lots[0]).qty * 0.1 * 100) / 100, null, 1, 'صرف لفرع ١'],
    [at(12, 30), 'out', lots[3] || lots[0], Math.round((lots[3] || lots[0]).qty * 0.08 * 100) / 100, null, 1, 'صرف لفرع ١'],
    [at(13, 15), 'waste', lots[4] || lots[0], 1, null, null, 'تالف أثناء النقل'],
  ];
  if (!dry) {
    whdb.transaction(() => {
      for (const r of rows) {
        ins.run(r[0], r[1], r[2].item_id, r[2].id, r[3], r[2].unit_cost || 0, r[4], r[5], r[6], 'demo-seed', 'demo-wh-' + r[1] + '-' + r[2].id, wh);
        n++;
      }
    })();
  } else n = rows.length;
  return { n };
}

function seedRoster(taqum, dry) {
  // جدول أسبوعي بس — الحضور ملك طاقم، والسكربت مابيكتبش فيه
  const emps = taqum.prepare("SELECT id,branch_id,coalesce(weekly_day_off,6) off FROM employees WHERE status='active' ORDER BY id").all();
  // يوم الراحة بيتوزّع على أيام الأسبوع: مطعم كله أجازة نفس اليوم مش واقعي، وساعات الشغل بتطلع ناقصة
  // في اليوم ده والتكاليف بتقرا نسبة عمالة أقل من الحقيقة.
  if (!dry) {
    const setOff = taqum.prepare('UPDATE employees SET weekly_day_off=? WHERE id=?');
    emps.forEach((e, i) => { const off = i % 7; if (e.off !== off) { setOff.run(off, e.id); e.off = off; } });
  }
  const sh = taqum.prepare('SELECT id,branch_id,start_time FROM shifts WHERE active=1').all();
  if (!sh.length) return { skipped: 'مفيش شيفتات' };
  // القيد على (الموظف، اليوم) مش على التلاتة: إعادة الزرع مايضيفش وردية تانية لنفس اليوم
  const has = taqum.prepare('SELECT 1 x FROM employee_shifts WHERE employee_id=? AND weekday=?');
  const ins = taqum.prepare('INSERT OR IGNORE INTO employee_shifts(employee_id,weekday,shift_id) VALUES(?,?,?)');
  const delOff = taqum.prepare('DELETE FROM employee_shifts WHERE employee_id=?');
  let n = 0;
  taqum.transaction(() => {
    for (const e of emps) {
      const mine = sh.filter((x) => x.branch_id === e.branch_id);
      const pool = mine.length ? mine : sh;
      // وردية نهارية: الفرق بين نهاية يوم وبداية اللي بعده يبقى 16 ساعة (الحد 11)، مش 8
      const use = pool.find((x) => String(x.start_time || '') < '12:00') || pool[0];
      // أسبوع 6 أيام = 48 ساعة بالظبط، ويوم الراحة بتاع الموظف فاضي
      if (!dry) delOff.run(e.id); // نمسح جدول الموظف كله ونكتبه من جديد: صف قديم بودية تانية بيعمل تحذير راحة كداب
      for (let wd = 0; wd <= 6; wd++) {
        if (wd === e.off) continue;
        if (!dry && !has.get(e.id, wd)) { ins.run(e.id, wd, use.id); n++; }
      }
    }
  })();
  return { n };
}

function seedLabor(cost, taqum, dry) {
  const emp = taqum.prepare("SELECT branch_id,COUNT(*) n,SUM(base_salary) s FROM employees WHERE status='active' GROUP BY 1").all();
  const pay = {};
  for (const e of emp) pay[e.branch_id] = Number(e.s || 0);
  if (!dry) cost.prepare("DELETE FROM hr_labor_day WHERE event_id LIKE 'lc-%'").run();
  const ins = cost.prepare('INSERT INTO hr_labor_day(branch_id,day,cost,overtime,hours,event_id,demo) VALUES(?,?,?,0,?,?,1)');
  const today = new Date();
  let n = 0, total = 0;
  cost.transaction(() => {
    for (const [, bid] of BRANCHES) {
      const monthly = pay[bid];
      if (!monthly) continue;
      for (let back = 6; back >= 0; back--) {
        const day = dstr(new Date(today.getTime() - back * 86400000));
        const c = r2(monthly / 30);
        if (!dry) ins.run(bid, day, c, 160, 'lc-' + bid + '-' + day);
        n++; total += c;
      }
    }
  })();
  return { n, total: r2(total) };
}

function seedWaste(cost, dry) {
  const items = cost.prepare('SELECT id,COALESCE(avg_cost,0) c FROM items').all();
  if (!items.length) return { skipped: true };
  if (!dry) { cost.prepare("DELETE FROM stock_moves WHERE kind='waste' AND note='demo-seed'").run(); cost.prepare("DELETE FROM stock_moves WHERE kind='waste' AND note='هالك'").run(); }
  const revB = {};
  for (const r of cost.prepare('SELECT substr(ts,1,10) d,branch_id b,SUM(qty*price_each) v FROM sales GROUP BY 1,2').all()) revB[r.d + '|' + r.b] = Number(r.v);
  const ins = cost.prepare("INSERT INTO stock_moves(ts,branch_id,item_id,kind,qty,unit_cost,note,booked_cost) VALUES(?,?,?,'waste',?,?, 'demo-seed',?)");
  let n = 0, total = 0;
  cost.transaction(() => {
    for (const key of Object.keys(revB)) {
      const [day, bidS] = key.split('|'); const bid = Number(bidS);
      // هالك ~0.5٪ من إيراد اليوم للفرع، على صنفين
      const share = revB[key] * 0.005;
      for (let k = 0; k < 2; k++) {
        const it = items[Math.floor(rnd() * items.length)];
        const unit = Math.max(1, it.c || 50);
        const qty = r2(Math.max(0.1, share / 2 / unit));
        if (!dry) ins.run(day + 'T22:00:00.000Z', bid, it.id, qty, unit, unit);
        n++; total += qty * unit;
      }
    }
  })();
  return { n, total: r2(total) };
}

function seedPurchases(cost, dry) {
  const revB = {};
  for (const r of cost.prepare('SELECT substr(ts,1,10) d,branch_id b,SUM(qty*price_each) v FROM sales GROUP BY 1,2').all()) revB[r.d + '|' + r.b] = Number(r.v);
  if (!dry) { cost.prepare("DELETE FROM stock_moves WHERE note='demo-seed'").run(); cost.prepare("DELETE FROM stock_moves WHERE note='شراء'").run(); }
  const items = cost.prepare('SELECT id,COALESCE(avg_cost,0) c FROM items').all();
  if (!items.length) return { skipped: true };
  const ins = cost.prepare("INSERT INTO stock_moves(ts,branch_id,item_id,kind,qty,unit_cost,note,booked_cost) VALUES(?,?,?,'in',?,?, 'demo-seed',?)");
  let n = 0, total = 0;
  cost.transaction(() => {
    for (const key of Object.keys(revB)) {
      const [day, bidS] = key.split('|'); const bid = Number(bidS);
      const r = revB[key];
      if (!r) continue;
      {
        const share = (r * FOOD_PCT) / items.length;
        for (const it of items) {
          const qty = r2(Math.max(1, share / Math.max(1, it.c || 50)));
          const unit = r2(share / qty);
          if (!dry) ins.run(day + 'T08:00:00.000Z', bid, it.id, qty, unit, unit);
          n++; total += unit * qty;
        }
      }
    }
  })();
  return { n, total: r2(total) };
}

function report(cash, cost) {
  const q = (db, sql, ...a) => db.prepare(sql).get(...a);
  // كل النسب على نفس الفترة: آخر 7 أيام
  const from = "date('now','-6 days')";
  const cmpFrom = "date('now','-6 days')", cmpTo = "date('now','-1 days')";
  const rev = q(cost, 'SELECT ROUND(SUM(qty*price_each),2) rev, ROUND(SUM(qty*cost_each),2) cogs FROM sales WHERE substr(ts,1,10) >= ' + from);
  const labor = q(cost, 'SELECT ROUND(SUM(cost),2) c FROM hr_labor_day WHERE day >= ' + from);
  const purch = q(cost, "SELECT ROUND(SUM(qty*COALESCE(unit_cost,booked_cost,0)),2) p FROM stock_moves WHERE kind='in' AND note='demo-seed' AND substr(ts,1,10) >= " + from);
  const purchC = q(cost, "SELECT ROUND(SUM(qty*COALESCE(unit_cost,booked_cost,0)),2) p FROM stock_moves WHERE kind='in' AND note='demo-seed' AND substr(ts,1,10) >= " + cmpFrom + " AND substr(ts,1,10) <= " + cmpTo);
  const wasteC = q(cost, "SELECT ROUND(COALESCE(SUM(m.qty*COALESCE(m.unit_cost,m.booked_cost,i.avg_cost)),0),2) w FROM stock_moves m JOIN items i ON i.id=m.item_id WHERE m.kind='waste' AND substr(m.ts,1,10) >= " + cmpFrom + " AND substr(m.ts,1,10) <= " + cmpTo);
  const zero = q(cash, 'SELECT COUNT(*) n FROM products WHERE price>0 AND cost=0');
  const noEv = q(cost, "SELECT COUNT(*) n FROM sales WHERE event_id IS NULL OR event_id=''");
  // متوسط الفاتورة = إيراد الأصناف ÷ عدد الأوردرات (من غير ضريبة وخدمة وتوصيل) — نفس قاعدة الإيراد
  const orders = q(cash, "SELECT COUNT(*) n, ROUND(AVG(subtotal),2) a FROM orders WHERE status='paid' AND substr(paid_at,1,10) >= " + from);
  // النسب اللي على الشاشة بتتحسب على الأيام المكتملة بس (من غير النهاردة)
  const cr = q(cost, "SELECT ROUND(SUM(qty*price_each),2) rev, ROUND(SUM(qty*cost_each),2) cogs FROM sales WHERE substr(ts,1,10) >= " + cmpFrom + " AND substr(ts,1,10) <= " + cmpTo);
  const cl = q(cost, "SELECT ROUND(SUM(cost),2) c FROM hr_labor_day WHERE day >= " + cmpFrom + " AND day <= " + cmpTo);
  const tr = q(cost, "SELECT ROUND(SUM(qty*price_each),2) rev, ROUND(SUM(qty*cost_each),2) cogs FROM sales WHERE substr(ts,1,10) = date('now')");
  const foodPct = cr.rev > 0 ? r2((cr.cogs / cr.rev) * 100) : null;
  const laborPct = cr.rev > 0 ? r2((cl.c / cr.rev) * 100) : null;
  const out = {
    orders: orders.n, avg_ticket: orders.a,
    revenue_items: cr.rev, cogs: cr.cogs, food_cost_pct: foodPct,
    labor_completed: cl.c, labor_pct: laborPct,
    today_revenue: tr.rev, today_food_cost_pct: tr.rev > 0 ? r2((tr.cogs / tr.rev) * 100) : null,
    prime_cost_pct: cr.rev > 0 && cl.c !== null ? r2(((cr.cogs + cl.c) / cr.rev) * 100) : null,
    waste_completed: wasteC.w,
    gross_profit_completed: cr.rev > 0 ? r2(cr.rev - cr.cogs - wasteC.w) : null,
    purchases_completed: purchC.p,
    purchases_pct_of_revenue: cr.rev > 0 ? r2((purchC.p / cr.rev) * 100) : null,
    purchases_7d: purch.p,
    revenue_7d_incl_today: rev.rev, labor_7d_incl_today: labor.c,
    products_without_cost: zero.n, sales_without_event_id: noEv.n,
  };
  const ok = (c, v) => (c ? 'OK ' : 'FAIL ') + v;
  console.log('\n=== نتيجة الزرع ===');
  for (const [k, v] of Object.entries(out)) console.log('  ' + k + ': ' + v);
  console.log('\n=== التحقق ===');
  console.log('  ' + ok(foodPct !== null && foodPct >= 30 && foodPct <= 34, 'تكلفة الأكل 30–34٪ (أيام مكتملة) → ' + foodPct));
  console.log('  ' + ok(laborPct !== null && laborPct >= 13 && laborPct <= 15, 'العمالة 13–15٪ (أيام مكتملة) → ' + laborPct));
  console.log('  ' + ok(zero.n === 0, 'مفيش منتج بتكلفة صفر'));
  console.log('  ' + ok(noEv.n === 0, 'مفيش صف sales من غير event_id'));
  console.log('  ' + ok(orders.a >= 400 && orders.a <= 600, 'متوسط الفاتورة 400–600 → ' + orders.a));
  const lrows = q(cost, "SELECT COUNT(*) n FROM hr_labor_day WHERE day >= " + cmpFrom + " AND day <= " + cmpTo);
  const need = 6 * 4;
  console.log('  ' + (lrows.n >= need ? 'OK ' : 'بانتظار إعادة التشغيل ') + 'صفوف العمالة من طاقم: ' + lrows.n + ' من ' + need);
  const pp = cr.rev > 0 ? r2((purchC.p / cr.rev) * 100) : null;
  console.log('  ' + (pp !== null && pp >= 34 && pp <= 36 ? 'OK ' : 'FAIL ') + 'المشتريات 34–36٪ من الإيراد → ' + pp);
  const pr = cr.rev > 0 ? r2(((cr.cogs + cl.c) / cr.rev) * 100) : null;
  console.log('  ' + (pr !== null && pr >= 44 && pr <= 48 ? 'OK ' : 'FAIL ') + 'prime 44–48٪ → ' + pr);
  // مدى تاريخ من غير ساعة بيقص آخر يوم: مجموع المدى لازم يساوي مجموع أيامه — الفرق لازم صفر
  // المقارنة بحدود التطبيق نفسه (cairo.rng: حدود يوم القاهرة على ts المخزّن UTC)، مش نص تاريخ فاضي
  const RANGE_DAYS = 6;
  let rngDiff = null, naiveDiff = null;
  try {
    const CD = require('../apps/cost/backend/cairo.js');
    const to = CD.today(), from = CD.addDays(to, -RANGE_DAYS);
    const [lo, hi] = CD.rng(from, to);
    const rngSum = q(cost, 'SELECT ROUND(COALESCE(SUM(qty*price_each),0),2) v FROM sales WHERE ts >= ? AND ts <= ?', lo, hi).v;
    const daySum = q(cost, "SELECT ROUND(COALESCE(SUM(v),0),2) v FROM (SELECT SUM(qty*price_each) v FROM sales WHERE ts >= ? AND ts <= ? GROUP BY " + CD.day('ts') + ")", lo, hi).v;
    rngDiff = r2(Math.abs(rngSum - daySum));
    const naive = q(cost, 'SELECT ROUND(COALESCE(SUM(qty*price_each),0),2) v FROM sales WHERE ts >= ? AND ts <= ?', from, to).v;
    naiveDiff = r2(Math.abs(rngSum - naive));
  } catch (e) { rngDiff = null; naiveDiff = null; }
  console.log('  ' + (rngDiff !== null && rngDiff < 0.01 ? 'OK ' : 'FAIL ') + 'مدى آخر ' + RANGE_DAYS + ' أيام = مجموع أيامه (الفرق ' + rngDiff + ')');
  console.log('      المدى بنص تاريخ من غير ساعة بيضيّع: ' + naiveDiff + ' ج.م');
  if (lrows.n < need) console.log('      طاقم بيبعت صفوف العمالة عند التشغيل: اقفل npm start بـCtrl+C وشغّله تاني، وبعدها npm run verify');
  return out;
}

// علامة العمالة: بتتكتب لو الصفوف لسه ماوصلتش، وبتتشال أول ما العمالة تتقيّد — كاتب واحد للعلامة
function laborFlag(xe) {
  const flag = path.join(DATA, 'labor_pending');
  try {
    if (!xe || xe.labor === 0) {
      if (!fs.existsSync(flag)) {
        fs.writeFileSync(flag, 'قيود العمالة مستنية صفوف hr_labor_day\n');
        console.log('\nالعمالة لسه ماوصلتش من تطبيق الموارد البشرية — سيبت علامة، وأول تشغيل للمنظومة هيقيّدها لوحده.');
      }
    } else if (fs.existsSync(flag)) {
      fs.unlinkSync(flag);
      console.log('علامة العمالة اتشالت: القيود اتكتبت (' + xe.labor + ').');
    }
  } catch (e) {}
}

// v3.91: قسم الزرع اللي بيتخطى (تطبيقه واقف أو قاعدته مش موجودة) بيتقال بسطر واضح، والباقي بيكمّل
function safeSeed(label, fn, fallback) {
  try { return fn(); } catch (err) {
    console.log('  ⏭ اتخطى ' + label + ': ' + String((err && err.message) || err).slice(0, 160));
    return fallback;
  }
}

(function main() {
  const cash = loadDb('cashier.db');
  const cost = loadDb('cost.db');
  const taqum = loadDb('taqum.db');
  const VERIFY = process.argv.includes('--verify');
  const FIRST = !seededBefore(cash);
  console.log('البيانات في: ' + DATA + (DRY ? '  (dry-run: مفيش كتابة)' : ''));
  if (VERIFY) { report(cash, cost); return; }
  waitAllApps(); // v2.69: مفيش أي كتابة قبل ما الست تطبيقات تجهّز قواعدها
  if (process.argv.includes('--expenses-only')) { const xe = safeSeed('قيود المصروف', () => seedLedgerExpenses(cash, cost, DRY), {}); console.log('قيود مصروف اتكتبت: ' + (xe.n || 0) + ' (تكلفة مبيعات ' + (xe.cogs || 0) + ' · مشتريات ' + (xe.purch || 0) + ' · عمالة ' + (xe.labor || 0) + ')'); laborFlag(xe); cash.close(); cost.close(); return; }
  if (FIRST) {
    const foreign = foreignOrders(cash);
    if (foreign > 0 && !FORCE) {
      console.log('');
      console.log('⛔ وقفت قبل أي مسح: فيه ' + foreign + ' أوردر في الكاشير مش من الزرع (بيانات مستخدم).');
      console.log('الزرع مش بيمسح بياناتك. اختار واحد من اتنين:');
      console.log('  • لو متأكد إنك عايز يمسحها ويبدأ من جديد: npm run seed -- --force');
      console.log('  • أو ابدأ من قاعدة فاضية: اقفل المنظومة (Ctrl+C)، امسح مجلد data، شغّل npm start وبعدها npm run seed');
      cash.close(); cost.close(); taqum.close();
      process.exit(2);
    }
    if (foreign > 0) console.log('\n⚠ --force: هيمسح ' + foreign + ' أوردر مش من الزرع كمان.');
    const w = wipeFirstRun(cash, cost, DRY);
    console.log('\n=== أول زرع: صفحة بيضاء ===');
    for (const [t, n] of Object.entries(w)) console.log('  ' + t + ': ' + (n === 'skip' ? 'الجدول مش موجود' : n + ' صف اتمسح'));
  } else {
    console.log('\n=== إعادة زرع: بيمسح صفوف السكربت بس، أوردرات المستخدم بتفضل ===');
  }
  // نسب الضريبة والخدمة إعدادات قابلة للتغيير من الشاشة، الافتراضي ديمو 14٪ و12٪
  if (!DRY) {
    cash.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)');
    if (!cash.prepare("SELECT 1 x FROM settings WHERE key='vat_rate'").get()) cash.prepare("INSERT INTO settings(key,value) VALUES('vat_rate','14')").run();
    if (!cash.prepare("SELECT 1 x FROM settings WHERE key='service_rate'").get()) cash.prepare("INSERT INTO settings(key,value) VALUES('service_rate','12')").run();
  }
  // المستلزمات الأول عشان نسبة تكلفتها تتحسب من تصنيفها الصح، وبعدين تكلفة الأصناف كلها
  const sup = safeSeed('تعليم المستلزمات', () => markSupplies(cash, DRY), 0);
  const p = safeSeed('المنتجات', () => seedProducts(cash, DRY), 0);
  const c = safeSeed('الكتالوج', () => seedCatalog(cash, cost, DRY), 0);
  const o = safeSeed('الأوردرات', () => seedOrders(cash, DRY), {});
  const lg = safeSeed('قيود الحسابات', () => seedLedger(cash, DRY), {});
  const s = safeSeed('المبيعات', () => seedSales(cash, cost, DRY), {});
  const e = safeSeed('الموظفين', () => seedEmployees(taqum, DRY), 0);
  const at = safeSeed('جدول الأسبوع', () => seedRoster(taqum, DRY), {});
  const wm = safeSeed('حركات المخزن', () => seedWarehouseMoves(loadDb('warehouse.db'), DRY), {});
  // جدول hr_labor_day كاتب واحد بس: تطبيق الموارد البشرية. السكربت مابيكتبش فيه خالص.
  const l = { skipped: true };
  const b = safeSeed('المشتريات', () => seedPurchases(cost, DRY), {});
  // طابور طاقم بيصرّف أحداث العمالة بالتدريج — بنستنى يفضى قبل ما نطبع الأرقام
  if (!DRY) {
    const t0 = Date.now();
    let pend = -1;
    while (Date.now() - t0 < 120000) {
      try { pend = taqum.prepare("SELECT COUNT(*) n FROM outbound_events WHERE path LIKE '%labor%' AND status IN ('pending','failed')").get().n; } catch { pend = 0; }
      if (pend === 0) break;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2000);
    }
    const secs = Math.round((Date.now() - t0) / 1000);
    if (pend > 0) console.log('\n⚠ طابور العمالة لسه فيه ' + pend + ' حدث بعد ' + secs + ' ثانية — النسبة تحت مش نهائية، استنى دقيقة وشغّل --verify.');
    else console.log('\nطابور العمالة فضى بعد ' + secs + ' ثانية.');
  }
  // قيود المصروف بعد ما طابور العمالة يفضى — عشان العمالة تتقيّد بأرقامها النهائية
  const xe = seedLedgerExpenses(cash, cost, DRY);
  // علامة العمالة: لو الصفوف لسه ماوصلتش، نسيب علامة والتشغيل الجاي بيقيّدها لوحده (مش المستخدم اللي يفتكر)
  if (!DRY && xe) laborFlag(xe);
  if (!DRY) { markSeeded(cash); markSeeded(cost); }
  const w = safeSeed('الهالك', () => seedWaste(cost, DRY), {});
  console.log('مستلزمات اتعلّمت: ' + sup + ' · موظفين اتضافوا: ' + e + ' · منتجات اتظبطت: ' + p + ' · كتالوج: ' + c + ' · أوردرات: ' + (o.made || 0) + ' · sales: ' + s.n + ' · عمالة: (بيكتبها تطبيق الموارد البشرية) · مشتريات: ' + (b.n || 0) + ' · قيود الحسابات: ' + (lg.n || 0) + (lg.reversed ? ' (اتعكس ' + lg.reversed + ' قيد ديمو)' : '') + (lg.orphans ? ' (اتعكس ' + lg.orphans + ' قيد يتيم)' : ''));
  if (!DRY) report(cash, cost);
  cash.close(); cost.close(); taqum.close();
})();
