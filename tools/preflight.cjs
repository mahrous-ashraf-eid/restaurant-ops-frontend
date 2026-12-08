#!/usr/bin/env node
// نور البحر — فحص جاهزية الجهاز قبل التشغيل (ويندوز / ماك / لينكس)
// الاستخدام: node tools/preflight.cjs   ← بيطبع تقرير عربي، وبيحفظه في data/preflight.txt
const fs = require('fs');
const path = require('path');
const net = require('net');

const ROOT = path.resolve(__dirname, '..');
const OUT = [];
let fail = 0, warn = 0;
const ok = (t) => OUT.push('✔ ' + t);
const bad = (t) => { fail++; OUT.push('✖ ' + t); };
const wrn = (t) => { warn++; OUT.push('! ' + t); };

// ١) نسخة Node
const [maj, min] = process.versions.node.split('.').map(Number);
if (maj > 22 || (maj === 22 && min >= 13)) ok('نسخة Node ' + process.version);
else bad('نسخة Node ' + process.version + ' قديمة — لازم 22.13 أو أحدث (نزّلها من nodejs.org)');

// ٢) قاعدة البيانات المدمجة
try {
  const { DatabaseSync } = require('node:sqlite');
  const d = new DatabaseSync(':memory:');
  d.exec('create table t(a)'); d.prepare('insert into t values (?)').run(1);
  const n = d.prepare('select count(*) c from t').get().c;
  d.close();
  if (n === 1) ok('قاعدة البيانات المدمجة (node:sqlite) شغالة');
  else bad('قاعدة البيانات المدمجة رجّعت نتيجة غلط');
} catch (e) {
  bad('قاعدة البيانات المدمجة (node:sqlite) مش شغالة: ' + e.message);
}

// ٣) better-sqlite3 (اختيارية — أسرع لو موجودة)
try { require(path.join(ROOT, 'apps', 'cashier', 'node_modules', 'better-sqlite3')); ok('better-sqlite3 متسطبة (أسرع — اختياري)'); }
catch { wrn('better-sqlite3 مش متسطبة — تمام، هنشتغل على المدمجة (أبطأ شوية ومفيش مشكلة)'); }

// ٤) المسار فيه مسافات / حروف عربية
if (/[ ]/.test(ROOT)) ok('مسار المشروع فيه مسافات — لازم يشتغل عادي (اتأكدنا إن كل المسارات مقتبسة)');
if (/[^\x00-\x7F]/.test(ROOT)) wrn('مسار المشروع فيه حروف عربية — شغال، بس لو حصلت مشكلة في أي أداة جرّب تحطه في مجلد إنجليزي');

// ٥) الكتابة في مجلدات البيانات واللوجات
for (const dir of ['data', 'logs']) {
  const p = path.join(ROOT, dir);
  try {
    fs.mkdirSync(p, { recursive: true });
    const f = path.join(p, '.write-test-' + Date.now());
    fs.writeFileSync(f, 'ok'); fs.unlinkSync(f);
    ok('الكتابة شغالة في ' + dir + '/');
  } catch (e) { bad('مش قادر أكتب في ' + dir + '/ — ' + e.message); }
}

// ٦) البورتات
const PORTS = [4600, 4601, 4602, 4603, 4604, 4605, 4606];
const checkPort = (p) => new Promise((res) => {
  const s = net.createServer();
  s.once('error', () => res(p));
  s.once('listening', () => s.close(() => res(null)));
  s.listen(p, '127.0.0.1');
});

// ٧) ملفات التشغيل لازم تكون CRLF (ويندوز)
function crlfCheck() {
  const bats = [];
  const walk = (d, depth) => {
    if (depth > 3) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name === '.git' || e.name === 'dist') continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p, depth + 1);
      else if (e.name.toLowerCase().endsWith('.bat')) bats.push(p);
    }
  };
  try { walk(ROOT, 0); } catch {}
  const lf = bats.filter((p) => { const b = fs.readFileSync(p); return b.includes(10) && !b.includes('\r\n'); });
  if (!bats.length) wrn('مفيش ملفات .bat');
  else if (lf.length) bad('ملفات .bat مفيهاش CRLF (مش هتشتغل على ويندوز): ' + lf.map((p) => path.relative(ROOT, p)).join(' , '));
  else ok(bats.length + ' ملف تشغيل .bat سليم (CRLF)');
}

// ٨) سلامة قواعد البيانات الموجودة
function dbCheck() {
  let DatabaseSync;
  try { ({ DatabaseSync } = require('node:sqlite')); } catch { return; }
  const files = [];
  const scan = (d, depth) => {
    if (depth > 3) return;
    let ents = [];
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (e.name === 'node_modules' || e.name === '.git') continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) scan(p, depth + 1);
      else if (e.name.endsWith('.db')) files.push(p);
    }
  };
  scan(path.join(ROOT, 'data'), 0);
  scan(path.join(ROOT, 'apps'), 0);
  if (!files.length) { ok('مفيش قواعد بيانات قديمة — هتتعمل جديدة أول تشغيل'); return; }
  let good = 0;
  for (const f of files) {
    try {
      const db = new DatabaseSync(f);
      const r = db.prepare('PRAGMA integrity_check').get();
      db.close();
      const v = Object.values(r)[0];
      if (v === 'ok') good++;
      else bad('قاعدة البيانات فيها مشكلة: ' + path.relative(ROOT, f) + ' → ' + v);
    } catch (e) { bad('مش قادر أفتح ' + path.relative(ROOT, f) + ': ' + e.message); }
  }
  if (good === files.length) ok(files.length + ' قاعدة بيانات سليمة');
}

(async () => {

  crlfCheck();
  dbCheck();
  const busy = [];
  for (const p of PORTS) { const b = await checkPort(p); if (b) busy.push(b); }
  if (busy.length) wrn('البورتات دي مشغولة دلوقتي: ' + busy.join(', ') + ' — لو المنظومة شغالة اقفلها الأول');
  else ok('كل البورتات فاضية (' + PORTS.join(', ') + ')');
  OUT.push('');
  OUT.push(fail ? ('النتيجة: ' + fail + ' مشكلة لازم تتصلح' + (warn ? ' · ' + warn + ' ملاحظة' : '')) : ('النتيجة: كله تمام' + (warn ? ' · ' + warn + ' ملاحظة' : '')));
  const head = ['فحص جاهزية «نور البحر» — ' + new Date().toLocaleString('ar-EG'),
    'المسار: ' + ROOT,
    'النظام: ' + process.platform + ' · Node ' + process.version, ''];
  const txt = head.concat(OUT).join('\n');
  console.log(txt);
  try { fs.mkdirSync(path.join(ROOT, 'data'), { recursive: true }); fs.writeFileSync(path.join(ROOT, 'data', 'preflight.txt'), txt + '\n'); } catch {}
  process.exit(fail ? 1 : 0);
})();
