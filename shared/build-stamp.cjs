'use strict';
// v3.81: بصمة البناء من مكان واحد — كل تطبيق بيقراها من build.json اللي جنبه في مجلد الخدمة.
// القاعدة: مفيش رقم بيشبه البصمة. لو الملف مش موجود، البصمة null وسببها مكتوب — مش صفر ولا «تمام».
const fs = require('fs');
const path = require('path');

function readStamp(servedDir) {
  const file = path.join(String(servedDir || ''), 'build.json');
  try {
    if (!fs.existsSync(file)) return { stamp: null, reason: 'build.json مش موجود في ' + path.basename(String(servedDir || '')) + '/ — شغّل scripts/package.cjs' };
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!j || !j.stamp) return { stamp: null, reason: 'build.json من غير بصمة' };
    return { stamp: String(j.stamp), reason: null, app: j.app || null, built_at: j.built_at || null };
  } catch (e) {
    return { stamp: null, reason: 'build.json مش مقروء: ' + String((e && e.message) || e).slice(0, 80) };
  }
}

module.exports = { readStamp };
