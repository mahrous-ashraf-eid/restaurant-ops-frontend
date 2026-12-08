#!/usr/bin/env node
// v2.51 — مستخدمو الديمو للدخول الموحّد + ملف بيانات الدخول.
// آمن على الترقية: بيضيف الناقص بس، وما بيغيّرش باسورد موجود ولا يمسح مستخدم.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const auth = require('./auth');

const ROOT = path.resolve(__dirname, '..');
const DATA = path.join(ROOT, 'data');
const SEC = path.join(DATA, '.secrets');
const DEMO = path.join(DATA, 'demo-users.json');

// المصفوفة المتفق عليها مع المستخدم: الدور → التطبيقات → الفروع
const ROSTER = [
  { username: 'engineer', name: 'المهندس — منشئ المنظومة', role: 'engineer', apps: auth.APP_KEYS, branches: [], bootstrap: true },
  { username: 'owner', name: 'نور البحر — المالك', role: 'owner', apps: auth.APP_KEYS, branches: [], fixed: 'PWD' },
  { username: 'hall-manager', name: 'مدير صالة — فرع ١', role: 'hall_manager', apps: ['cashier'], branches: ['b1'] },
  { username: 'cashier', name: 'كاشير — فرع ١', role: 'cashier', apps: ['cashier'], branches: ['b1'] },
  { username: 'finance', name: 'مدير مالي', role: 'finance', apps: ['accounts', 'cashier'], branches: ['b1'] },
  { username: 'cost-control', name: 'كوست كنترول', role: 'cost_control', apps: ['cost'], branches: ['b1'] },
  { username: 'hr-manager', name: 'موارد بشرية — فرع ١', role: 'hr', apps: ['taqum'], branches: ['b1'] },
  { username: 'chef', name: 'شيف — فرع ١', role: 'chef', apps: ['cashier'], branches: ['b1'] },
  // v3.44: أمين مخزن — التطبيق الوحيد اللي مالوش يوزر ديمو في القايمة
  { username: 'storekeeper', name: 'أمين مخزن — فرع ١', role: 'hall_manager', apps: ['warehouse'], branches: ['b1'] },
  { username: 'backup', name: 'باك أب — قراءة', role: 'backup', apps: ['owner'], branches: ['b1'] },
];

function readSecrets() {
  const out = {};
  if (!fs.existsSync(SEC)) return out;
  for (const line of fs.readFileSync(SEC, 'utf8').split(/\r?\n/)) {
    const i = line.indexOf('=');
    if (i > 0) out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return out;
}
const newPw = () => crypto.randomBytes(9).toString('base64url').replace(/[^A-Za-z0-9]/g, 'x').slice(0, 12);

function loadDemo() {
  try { return JSON.parse(fs.readFileSync(DEMO, 'utf8')) || {}; } catch (e) { return {}; }
}
function saveDemo(obj) {
  const tmp = DEMO + '.tmp-' + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), { mode: 0o600 });
  try { fs.chmodSync(tmp, 0o600); } catch (e) {}
  try { fs.renameSync(tmp, DEMO); } catch (e) { try { fs.unlinkSync(DEMO); } catch (e2) {} fs.renameSync(tmp, DEMO); }
}

// نسخة احتياطية قبل أي كتابة على قاعدة موجودة (وما بتتكررش في نفس اليوم)
function backup(file) {
  try {
    if (!fs.existsSync(file)) return;
    const dir = path.join(DATA, 'backup');
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().slice(0, 10);
    const dst = path.join(dir, path.basename(file) + '.' + stamp + '.bak');
    if (!fs.existsSync(dst)) fs.copyFileSync(file, dst);
  } catch (e) { /* النسخة الاحتياطية مش حرجة */ }
}

function run() {
  const secrets = readSecrets();
  backup(path.join(DATA, 'auth.db'));
  const db = auth.openDb(path.join(DATA, 'auth.db'));
  // v3.52: demo-users.json مش بيتشحن مع الحزمة — غيابه = أول تشغيل محلي على الجهاز ده.
  // وقتها كلمات السر اللي جوه القاعدة (لو القاعدة جاية مع الحزمة) بتبقى منشورة، فبتتبدل كلها.
  const firstLocal = !fs.existsSync(DEMO);
  const demo = loadDemo();
  const created = [], kept = [], rotated = [];

  for (const r of ROSTER) {
    const exists = db.prepare('SELECT id FROM users WHERE username = ?').get(r.username);
    if (exists && !firstLocal) { kept.push(r.username); continue; }
    let pw;
    if (r.fixed === 'PWD') pw = secrets.PWD || '';
    if (!pw) pw = demo[r.username] || newPw();
    if (!pw) continue;
    demo[r.username] = pw;
    if (exists) {
      const up = auth.updateUser(db, exists.id, { password: pw, must_change: 1 }, { allowEngineer: true });
      if (up.ok) rotated.push(r.username);
      continue;
    }
    const res = auth.createUser(db, { username: r.username, name: r.name, password: pw, role: r.role, apps: r.apps, branches: r.branches, must_change: 1 }, { bootstrap: !!r.bootstrap });
    if (res.ok) created.push(r.username);
  }
  saveDemo(demo);

  // ملف بيانات الدخول — بيتجدد كل تشغيل عشان يطابق اللي في القاعدة فعلاً
  const users = db.prepare('SELECT * FROM users WHERE is_active = 1 ORDER BY id').all().map(auth.publicUser);
  const branchesAr = { b1: 'فرع ١', b2: 'فرع ٢', 'b4': 'فرع ٣', b3: 'فرع ٤', b5: 'فرع ٥', b6: 'فرع ٦' };
  const appAr = { cashier: 'الكاشير (4601)', warehouse: 'المخزن (4602)', cost: 'التكاليف (4603)', accounts: 'الحسابات (4604)', owner: 'المالك (4605)', taqum: 'طقم (4606)' };
  const lines = [
    'بيانات دخول المنظومة (الجهاز ده بس — ما تبعتهاش لأي حد)',
    '=========================================================',
    'الدخول من مكان واحد: http://127.0.0.1:4600',
    'كل موظف بيدخل بيوزره وباسورده، وبيوصل على تطبيقه وفرعه بس.',
    '',
  ];
  for (const u of users) {
    const pw = u.role === 'owner' ? (secrets.PWD || demo.owner || '') : (demo[u.username] || '');
    lines.push('— ' + u.name + '  (' + u.username + ')');
    lines.push('   كلمة السر: ' + (pw || 'مش محفوظة — الإدارة تعيد تعيينها من شاشة المستخدمين'));
    lines.push('   التطبيقات: ' + (u.apps.length ? u.apps.map((a) => appAr[a] || a).join('، ') : '—'));
    lines.push('   الفروع: ' + (u.branches.length ? u.branches.map((b) => branchesAr[b] || b).join('، ') : 'كل الفروع'));
    lines.push('');
  }
  lines.push('الرقم السري لتطبيق المالك: ' + (secrets.PIN || '—'));
  lines.push('غيّر كلمات السر من شاشة المستخدمين في الهب بعد أول دخول.');
  lines.push('أول دخول لأي حساب هيطلب منك تحدد كلمة سر خاصة بك — ده مقصود، وبيتعمل مرة واحدة.');
  lines.push('الورقة دي للجهاز ده بس. سيبها في مكان مقفول أو امسحها بعد ما كل موظف يغيّر كلمته.');
  const credPath = path.join(DATA, 'credentials.txt');
  // v3.52: الملف مش بيتشحن مع الحزمة — أول تشغيل بيتطبع مرة واحدة في الشباك ده وبس، وبعدها بيتقرا من الملف
  const firstTime = !fs.existsSync(credPath);
  fs.writeFileSync(credPath, lines.join('\n') + '\n', { mode: 0o600 });
  try { fs.chmodSync(credPath, 0o600); } catch (e) {}
  if (firstTime) {
    console.log('');
    console.log('===== بيانات الدخول اتولدت على الجهاز ده (مرة واحدة بس) =====');
    console.log(lines.join('\n'));
    console.log('===========================================================');
    console.log('الملف: data/credentials.txt — مش بيتشحن مع أي نسخة، وما تبعتهوش لأي حد.');
    console.log('');
  }

  // v2.73: الملف اللي بيتكتب وقت التشغيل لازم اسمه ASCII — «اقرأني.txt» كان بيتكتب على جهاز المستخدم
  // بأسماء مشوّشة على ويندوز. بقى READ-ME-FIRST.txt (مش موجود في الزيب، بيتولّد أول تشغيل).
  const readme = path.join(ROOT, 'READ-ME-FIRST.txt');
  const note = [
    'نور البحر — المنظومة الكاملة',
    '==============================',
    'التشغيل: افتح ملف التشغيل المناسب لنظامك (ويندوز: START-SUITE-WINDOWS.bat — ماك: START-SUITE-MAC.command).',
    'بعد التشغيل بيفتح المتصفح على http://127.0.0.1:4600 — صفحة الدخول الموحّدة.',
    '',
    'بيانات الدخول كلها في ملف data/credentials.txt على الجهاز ده.',
    'كل موظف له يوزر وباسورد وبيشوف تطبيقه وفرعه بس؛ الإدارة العليا بس بتشوف لوحة المركز.',
    '',
    'لو نسيت كلمة السر: الإدارة العليا تفتح شاشة المستخدمين من الهب وتعيد تعيينها.',
    'النسخ الاحتياطية: data/backup — وبيتعمل نسخة تلقائي قبل أي تعديل على قاعدة موجودة.',
  ].join('\n') + '\n';
  try { fs.writeFileSync(readme, note); } catch (e) {}

  return { created, rotated, kept, users: users.length };
}

module.exports = { run, ROSTER };
if (require.main === module) {
  const r = run();
  console.log('مستخدمو الدخول: ' + r.users + ' — جداد: ' + (r.created.join(', ') || 'مفيش') + ' — كلمات سر اتبدلت: ' + (r.rotated.join(', ') || 'مفيش') + ' — موجودين: ' + (r.kept.join(', ') || 'مفيش'));
}
