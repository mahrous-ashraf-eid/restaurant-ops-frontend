#!/usr/bin/env node
// نور البحر — تفعيل/إلغاء صلاحيات نوع الطلب في الكاشير بأمر واحد.
//   node tools/enable-order-types.cjs            → عرض الوضع الحالي (مفيش تغيير)
//   node tools/enable-order-types.cjs --apply    → تفعيل التقييد على المستخدمين الموجودين والجدد
//   node tools/enable-order-types.cjs --off      → إلغاء التقييد (الكل يشوف الكل)
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const POL = path.join(ROOT, 'apps', 'cashier', 'server', 'order-types-policy.json');
const CANDIDATES = [
  process.env.CASHIER_DB,
  path.join(ROOT, 'apps', 'cashier', 'data', 'cashier.db'),
  path.join(ROOT, 'data', 'cashier.db'),
].filter(Boolean);
const DB = CANDIDATES.find((f) => fs.existsSync(f)) || CANDIDATES[0];
const TYPES = ['dine_in', 'takeaway', 'delivery'];
const AR = { dine_in: 'الصالة', takeaway: 'التيك أواي', delivery: 'الدليفري' };
const mode = process.argv.includes('--apply') ? 'apply' : process.argv.includes('--off') ? 'off' : 'show';

const pol = JSON.parse(fs.readFileSync(POL, 'utf8'));
function save() { fs.writeFileSync(POL, JSON.stringify(pol, null, 2) + '\n'); }
const list = (r) => { const v = pol.roles && pol.roles[r]; return Array.isArray(v) && v.length && v.length < TYPES.length ? v.join(',') : null; };

if (mode === 'show') {
  console.log('الوضع الحالي: ' + (pol.enforce ? 'مفعّل (مقيّد)' : 'متوقف (الكل يشوف كل الأنواع)'));
  for (const r of Object.keys(pol.roles || {})) console.log('  ' + r + ' → ' + (list(r) ? list(r).split(',').map((x) => AR[x]).join(' + ') : 'كل الأنواع'));
  console.log('\nللتفعيل: node tools/enable-order-types.cjs --apply   · للإلغاء: --off');
  process.exit(0);
}

if (mode === 'off') {
  pol.enforce = false; save();
  console.log('تم إلغاء التقييد. المستخدمين الموجودين سايبين زي ما هما (لو حد متقيّد يدويًا، شيله من شاشة المستخدمين).');
  process.exit(0);
}

// apply
let DatabaseSync;
try { ({ DatabaseSync } = require('node:sqlite')); } catch (e) { console.error('node:sqlite مش متاح'); process.exit(1); }
if (!fs.existsSync(DB)) { console.error('قاعدة بيانات الكاشير مش موجودة: ' + DB); process.exit(1); }
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const bak = DB + '.before-order-types-' + stamp;
fs.copyFileSync(DB, bak);
console.log('نسخة أمان: ' + path.basename(bak));

const db = new DatabaseSync(DB);
const users = db.prepare('SELECT id, name, role, order_types FROM users').all();
const upd = db.prepare('UPDATE users SET order_types = ? WHERE id = ?');
let changed = 0;
for (const u of users) {
  const want = list(u.role);
  const has = u.order_types || null;
  if (want === has) continue;
  if (has && want === null) continue; // متظبط يدويًا — مش بنلمسه
  upd.run(want, u.id); changed++;
  console.log('  ' + (u.name || u.id) + ' (' + u.role + '): ' + (has ? has : 'كل الأنواع') + ' → ' + (want || 'كل الأنواع'));
}
db.close();
pol.enforce = true; save();
console.log('\nتم التفعيل. المستخدمين اللي اتغيّروا: ' + changed + ' من ' + users.length + '.');
console.log('المستخدمين الجدد هياخدوا نفس القاعدة تلقائيًا.');
