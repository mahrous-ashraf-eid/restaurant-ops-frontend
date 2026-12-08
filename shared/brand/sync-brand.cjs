#!/usr/bin/env node
// v2.67 — مكان واحد لتبديل لوجو «نور البحر».
// القاعدة المعتمدة: الفاتح والمتوسط = البادج الأخضر · الغامق = الشعار الدهبي.
// حطّ الملفين هنا بالأسماء دي:
//   shared/brand/logo-light.png   (الأخضر على أبيض — الفاتح والمتوسط)
//   shared/brand/logo-gold.png    (الدهبي على غامق — الوضع الغامق)
// وبعدها من جذر المشروع:  node shared/brand/sync-brand.cjs
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const LIGHT = path.join(__dirname, 'logo-light.png');
const GOLD = path.join(__dirname, 'logo-gold.png');

// كل مسار هنا هو ملف بيقراه تطبيق فعليًا.
const TARGETS = [
  // الوضع الفاتح + المتوسط
  { from: LIGHT, to: 'kit/logo.png' },
  { from: LIGHT, to: 'apps/accounts/public/logo.png' },
  { from: LIGHT, to: 'apps/warehouse/public/logo.png' },
  { from: LIGHT, to: 'apps/owner/public/logo.png' },
  { from: LIGHT, to: 'apps/cashier/public/logo.png' },
  { from: LIGHT, to: 'apps/cost/frontend/logo.png' },
  // الوضع الغامق
  { from: GOLD, to: 'kit/logo-gold.png' },
  { from: GOLD, to: 'apps/accounts/public/logo-dark.png' },
  { from: GOLD, to: 'apps/warehouse/public/logo-dark.png' },
  { from: GOLD, to: 'apps/owner/public/logo-dark.png' },
  { from: GOLD, to: 'apps/cashier/public/logo-night.png' },
  { from: GOLD, to: 'apps/cost/frontend/brand/logo-dark.png' },
  { from: GOLD, to: 'apps/taqum/public/icons/logo-night.png' },
];

const missing = [LIGHT, GOLD].filter((f) => !fs.existsSync(f));
if (missing.length) {
  console.error('ناقص: ' + missing.map((f) => path.relative(ROOT, f)).join(' , '));
  process.exit(1);
}
let ok = 0, skip = 0;
for (const t of TARGETS) {
  const dest = path.join(ROOT, t.to);
  if (!fs.existsSync(path.dirname(dest))) { console.log('تخطي (المجلد مش موجود): ' + t.to); skip++; continue; }
  fs.copyFileSync(t.from, dest); ok++;
  console.log('✔ ' + t.to + '  ← ' + path.basename(t.from));
}
console.log(`\nتم: ${ok} ملف، اتخطى ${skip}.`);
