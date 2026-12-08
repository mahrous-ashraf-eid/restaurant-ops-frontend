#!/usr/bin/env node
// v2.48 — مفاتيح الربط بين التطبيقات: بتتولد عشوائية لكل تثبيت، وبتتحفظ في data/.secrets
// القاعدة: مفتاح موجود ما يتغيّرش أبداً (عشان الترقية ما تكسرش الربط)، والناقص بس هو اللي بيتولّد.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const KEYS = [
  'FH_SHARED_KEY', 'FH_WAREHOUSE_KEY', 'ACC_FEED_KEY', 'FH_FEED_KEY',
  'COST_KEY', 'COST_READ_KEY', 'TEMP_ACCESS_KEY',
  // v3.88 (أمان): مفتاح لكل قناة على حدة بدل مفتاح واحد بيفتح كل التطبيقات
  'FH_COST_KEY', 'FH_HR_KEY', 'FH_HUB_KEY',
  'BRANCH_SYNC_SECRET', 'OWNER_API_KEY', 'QR_SECRET',
  'FH_SESSION_KEY', // v2.51: مفتاح توقيع جلسة الدخول الموحّد (SSO) — بيتولد مرة وبيفضل
];

function newKey() { return 'fh-' + crypto.randomBytes(24).toString('base64url'); }
function newPassword() { return crypto.randomBytes(9).toString('base64url'); }
function newPin() { return String(crypto.randomInt(1000, 10000)); }

function ensure(secPath) {
  const dir = path.dirname(secPath);
  fs.mkdirSync(dir, { recursive: true });

  const cur = {};
  const order = [];
  if (fs.existsSync(secPath)) {
    for (const line of fs.readFileSync(secPath, 'utf8').split(/\r?\n/)) {
      const i = line.indexOf('=');
      if (i > 0) {
        const k = line.slice(0, i).trim();
        cur[k] = line.slice(i + 1).trim();
        order.push(k);
      }
    }
  }

  const added = [];
  const put = (k, v) => { cur[k] = v; order.push(k); added.push(k); };

  // v2.59 — ترقية المفاتيح القديمة الثابتة: لو لقينا مفتاح قيمته معروفة/تجريبية أو قصيرة (من إصدارات قديمة)،
  // بنولّد مفتاح عشوائي جديد ونبدّله، ونسجّل الاستبدال (أسماء المفاتيح بس، من غير قيمها) في data/key-upgrade.log،
  // ونحفظ نسخة من الملف القديم. مفيش مفتاح عشوائي سليم بيتغيّر. التطبيقات كلها بتقرا نفس الملف فالربط بيفضل شغال.
  const STATIC = new Set(['demo1234', 'demo-owner-key', 'staff1234', 'demo-fh-key', 'owner123', '1234', 'CHANGE_ME', 'CHANGE_ME_FH_KEY',
    'demo-qr-secret-not-real', 'demo', 'password', 'wakeel_app_dev', 'wakeel_auth_dev', 'wakeel_platform_dev', '0000', 'change-me']);
  const isStatic = (v) => !v || STATIC.has(v) || v.length < 16 || /^(sim|demo|test|dev)[-_]/i.test(v);
  const swapped = [];
  for (const k of KEYS) if (cur[k] && isStatic(cur[k])) swapped.push(k);
  if (swapped.length) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    try { fs.copyFileSync(secPath, secPath + '.pre-key-upgrade-' + stamp); } catch (e) {}
    for (const k of swapped) {
      if (k === 'QR_SECRET') { cur['QR_SECRET_OLD'] = cur[k]; if (!order.includes('QR_SECRET_OLD')) order.push('QR_SECRET_OLD'); }
      cur[k] = newKey(); added.push(k + ' (بدل قديم)');
    }
    try { fs.appendFileSync(path.join(dir, 'key-upgrade.log'), stamp + ' — اتبدّلت مفاتيح ثابتة قديمة: ' + swapped.join(', ') + (swapped.includes('QR_SECRET') ? ' | QR_SECRET القديم اتحفظ باسم QR_SECRET_OLD' : '') + '\n'); } catch (e) {}
  }

  // v3.52: كلمة سر مستقلة لكل تطبيق — تسريب كلمة سر تطبيق ما يفتحش الباقي
  const APP_PW = ['PW_CASHIER', 'PW_WAREHOUSE', 'PW_COST', 'PW_ACCOUNTS', 'PW_OWNER', 'PW_TAQUM', 'PW_STAFF'];

  // v3.52: ملف أسرار جاي من الحزمة (أو منسوخ من جهاز تاني) = مفاتيحه منشورة، فبيتولّد كله من جديد محليًا.
  // الملف اللي اتولّد هنا بياخد MARK، والمرة الجاية بيتعامل معاملة الترقية العادية (الناقص بس).
  const MARK = 'LOCAL_GENERATED';
  if (!cur[MARK]) {
    const fresh = [];
    for (const k of KEYS) { cur[k] = newKey(); fresh.push(k); }
    cur.PWD = newPassword(); fresh.push('PWD');
    cur.PIN = newPin(); fresh.push('PIN');
    for (const k of APP_PW) { cur[k] = newPassword(); fresh.push(k); }
    for (const k of fresh) if (!order.includes(k)) order.push(k);
    if (!order.includes(MARK)) order.push(MARK);
    cur[MARK] = '1';
    added.push('كل المفاتيح وكلمات السر اتولدت محليًا (' + fresh.length + ')');
  } else {
    if (!cur.PWD) put('PWD', newPassword());
    if (!cur.PIN) put('PIN', newPin());
    for (const k of KEYS) if (!cur[k]) put(k, newKey());
    for (const k of APP_PW) if (!cur[k]) put(k, newPassword());
  }

  // كتابة ذرّية: ملف مؤقت بنفس المجلد وبعدين إعادة تسمية، بصلاحية 600
  const tmp = secPath + '.tmp-' + process.pid;
  fs.writeFileSync(tmp, order.map(k => k + '=' + cur[k]).join('\n') + '\n', { mode: 0o600 });
  try { fs.chmodSync(tmp, 0o600); } catch {} // على ويندوز chmod مش مدعوم — بنتجاهله بأمان
  // على ويندوز إعادة التسمية فوق ملف موجود ممكن ترمي EPERM — بنمسح الهدف الأول ونجرّب تاني
  try {
    fs.renameSync(tmp, secPath);
  } catch (e) {
    try { fs.unlinkSync(secPath); } catch (e2) {}
    fs.renameSync(tmp, secPath);
  }
  try { fs.chmodSync(secPath, 0o600); } catch {}
  return { added, keys: cur };
}

module.exports = { ensure, KEYS };

if (require.main === module) {
  const target = process.argv[2];
  if (!target) { console.error('usage: node kit/secrets.cjs <path/to/.secrets>'); process.exit(2); }
  const r = ensure(target);
  console.log(r.added.length ? 'اتولدت مفاتيح جديدة: ' + r.added.join(', ') : 'كل المفاتيح موجودة — مفيش تغيير');
}
