// فحص حالة قاعدة البيانات + نسخة احتياطية قبل أي استبدال
// الهدف: مفيش استبدال ولا تهيئة فوق بيانات موجودة من غير مسار واضح ونسخة ترجع.
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

// الجداول اللي من غيرها التطبيق مش بيشتغل أصلاً (جداول المالك بتتعمل بعد كده في السيرفر)
const REQUIRED = ['orders', 'order_items', 'branches', 'products', 'categories'];

// حالة القاعدة:
//   missing    = مفيش ملف (تثبيت جديد)
//   empty      = ملف موجود بس مفيهوش أي جدول (ملف فاضي أو لسه بيتعمل)
//   ready      = فيها الجداول المطلوبة (قاعدة شغالة)
//   partial    = فيها جداول ناقصة
//   unreadable = الملف مش قاعدة SQLite سليمة
function inspect(p) {
  if (!p || !fs.existsSync(p)) return { state: 'missing', demo: false, userData: false, tables: 0, missing: REQUIRED.slice(), detail: 'مفيش ملف' };
  let size = 0;
  try { size = fs.statSync(p).size; } catch (e) { return { state: 'missing', demo: false, userData: false, tables: 0, missing: REQUIRED.slice(), detail: 'مفيش ملف' }; }
  if (!size) return { state: 'empty', demo: false, userData: false, tables: 0, missing: REQUIRED.slice(), detail: 'ملف فاضي' };
  let names = [], demo = false, userData = false, err = null;
  try {
    // فتح للقراءة بس لو ينفع (مايلامسش الملف)؛ لو SQLite محتاج استرجاع بسيط بنفتح عادي
    let c;
    try { c = new DatabaseSync(p, { readOnly: true }); } catch (e0) { c = new DatabaseSync(p); }
    try {
      names = c.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()
        .map(r => r.name).filter(n => n && !n.startsWith('sqlite_'));
      if (names.includes('app_meta')) {
        try { const r = c.prepare("SELECT value FROM app_meta WHERE key='demo'").get(); demo = !!r && String(r.value) === '1'; } catch (e) { demo = false; }
        try { const r2 = c.prepare("SELECT value FROM app_meta WHERE key='user_data'").get(); userData = !!r2 && String(r2.value) === '1'; } catch (e) { userData = false; }
      }
    } finally { try { c.close(); } catch (e) {} }
  } catch (e) { err = e.message || String(e); }
  if (err) return { state: 'unreadable', demo: false, userData: false, tables: 0, missing: REQUIRED.slice(), detail: err };
  if (!names.length) return { state: 'empty', demo: false, userData: false, tables: 0, missing: REQUIRED.slice(), detail: 'مفيش جداول' };
  const missing = REQUIRED.filter(t => !names.includes(t));
  if (missing.length) return { state: 'partial', demo, userData, tables: names.length, missing, detail: 'ناقص: ' + missing.join('، ') };
  return { state: 'ready', demo, userData, tables: names.length, missing: [], detail: 'تمام' };
}

// نسخة احتياطية كاملة (الملف + -wal + -shm) قبل أي استبدال. بترجع مسار النسخة.
function backup(p, keep) {
  const dir = path.join(path.dirname(p), 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const base = path.join(dir, path.basename(p) + '.' + stamp + '.bak');
  fs.copyFileSync(p, base);
  const saved = [base];
  for (const ext of ['-wal', '-shm']) {
    if (fs.existsSync(p + ext)) { try { fs.copyFileSync(p + ext, base + ext); saved.push(base + ext); } catch (e) {} }
  }
  // نحتفظ بآخر N نسخ بس عشان المجلد ميكبرش
  try {
    const keepN = keep || 5;
    const all = fs.readdirSync(dir).filter(f => f.endsWith('.bak')).sort();
    const groups = {};
    for (const f of all) { const k = f.replace(/\.\d{4}-\d{2}-\d{2}T.*$/, ''); (groups[k] = groups[k] || []).push(f); }
    for (const k of Object.keys(groups)) {
      const list = groups[k];
      const drop = list.slice(0, Math.max(0, list.length - keepN));
      for (const f of drop) {
        for (const ext of ['', '-wal', '-shm']) { try { fs.unlinkSync(path.join(dir, f + ext)); } catch (e) {} }
      }
    }
  } catch (e) {}
  return base;
}

// تعليمات الاسترجاع - تتكتب جنب النسخ عشان تبقى واضحة لو احتجناها
function restoreHint(base) {
  return 'للاسترجاع: وقف التطبيق، وبعدين انسخ "' + path.basename(base) + '" فوق ملف القاعدة، ' +
    'ومعاه ملفات -wal و -shm لو موجودة بنفس الاسم.';
}

// قفل بسيط: يمنع إن عملية seed تشتغل في نفس الوقت اللي سيرفر فاتح فيه نفس القاعدة
// (ملف جنب القاعدة فيه pid العملية؛ القفل اللي صاحبه مات بيتشال تلقائياً)
// v2.59: القفل فيه نبض. صاحب القفل بيكتب وقت آخر نبضة، ولو النبض وقف أكتر من LOCK_STALE_MS
// بنعتبره قفل قديم وبنشيله — ده بيمنع إن رقم عملية قديم يتعاد استخدامه (زي ما بيحصل على ويندوز)
// فتتحسب العملية إنها شغالة والقاعدة تفضل مقفولة على الفاضي.
const LOCK_STALE_MS = 3 * 60 * 1000;
function lockToken() { return require('crypto').randomBytes(8).toString('hex'); }
function readLock(lf) { try { return JSON.parse(fs.readFileSync(lf, 'utf8')); } catch (e) { return null; } }
function beatAge(info) {
  if (!info) return Infinity;
  const t = Date.parse(info.beat || info.at || '');
  return isNaN(t) ? Infinity : (Date.now() - t);
}
function acquireLock(p, who) {
  const lf = p + '.lock';
  const token = lockToken();
  const now = new Date().toISOString();
  try {
    const fd = fs.openSync(lf, 'wx');
    fs.writeSync(fd, JSON.stringify({ pid: process.pid, who: who || '', at: now, beat: now, token }));
    fs.closeSync(fd);
    return { ok: true, path: lf, token };
  } catch (e) {
    if (e.code !== 'EEXIST') return { ok: false, reason: 'مش قادر أعمل قفل على القاعدة: ' + e.message };
    const info = readLock(lf);
    const pid = info && Number(info.pid);
    let alive = false;
    if (pid) { try { process.kill(pid, 0); alive = true; } catch (e3) { alive = e3.code === 'EPERM'; } }
    const stale = !alive || beatAge(info) > LOCK_STALE_MS;
    if (stale) { try { fs.unlinkSync(lf); } catch (e4) {} return acquireLock(p, who); }
    return { ok: false, reason: 'قاعدة البيانات مفتوحة دلوقتي على عملية تانية (pid ' + pid + (info && info.who ? ' - ' + info.who : '') + ')' };
  }
}
// النبض: بيتكتب كل نص دقيقة من صاحب القفل، وبيسيب القفل لو حد تاني بقى صاحبه
function beatLock(p, token) {
  const lf = p + '.lock';
  const info = readLock(lf);
  if (!info || info.token !== token) return false;
  info.beat = new Date().toISOString();
  try { fs.writeFileSync(lf, JSON.stringify(info)); return true; } catch (e) { return false; }
}
function releaseLock(p) { try { fs.unlinkSync(p + '.lock'); } catch (e) {} }

module.exports = { inspect, backup, restoreHint, acquireLock, beatLock, releaseLock, REQUIRED, LOCK_STALE_MS };
