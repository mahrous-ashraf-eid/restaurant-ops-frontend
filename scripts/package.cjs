#!/usr/bin/env node
/* scripts/package.cjs — التغليف الرسمي للحزمة. ده المصدر الوحيد للاستثناءات:
   أي zip بيتعمل بالاسكريبت ده، وبيفشل (كود ≠ 0) لو دخل فيه ملف مش بتاعه.
   السبب: نسخة v3.66 شحنت apps/cashier/data/backups/nightly-*.db — النسخ الاحتياطي الليلي
   بكرة الصبح بيبقى فيه بيانات شغل حقيقية. الاستثناء هنا بيمنعه من دلوقتي.
   الاستخدام: node scripts/package.cjs [مسار-الـzip] */
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

// v3.81: بوابة lint قبل التغليف — خطأ واحد = مفيش zip.
// كانت هتمسك React #310 (hook تحت return شرطي) قبل ما يوصل للمراجع.
try {
  execFileSync(process.execPath, [path.join(__dirname, 'lint-checks.cjs')], { stdio: 'inherit' });
} catch (e) {
  console.error('\nالتغليف اتوقف: بوابة الـlint فيها أخطاء. صلّحها وبعدين عيد التغليف.');
  process.exit(1);
}

const ROOT = path.resolve(__dirname, '..');            // .../demo-suite
const OUT = path.resolve(process.argv[2] || path.join(path.dirname(ROOT), 'demo-suite.zip'));
const TOP = path.basename(ROOT);                        // demo-suite

// كل مجلد data/ بيتشال بالكامل، وبعدين القوالب الاتنين بس بيتضافوا صريحًا.
const TEMPLATE_DBS = [
  'apps/cashier/data/demo.db',
  'apps/owner/data/base.db',
];
const EXCLUDE = [
  `${TOP}/node_modules/*`, `${TOP}/*/node_modules/*`, `${TOP}/*/*/node_modules/*`,
  `${TOP}/.git/*`,
  `${TOP}/data/*`, `${TOP}/*/data/*`, `${TOP}/*/*/data/*`,   // أي داتا شغل أو نسخ احتياطي
  `${TOP}/logs/*`, `${TOP}/*/logs/*`,
  `${TOP}/**/backups/*`, `${TOP}/**/backups`,   // أي نسخ احتياطي في أي مكان (cost بيكتب apps/cost/backend/backups)
  '*.db-wal', '*.db-shm', '*.log', '*.map',
  '*.secrets', 'credentials.txt', 'auth-state.json', 'out.txt', '*.out', '*credentials*.txt',
];

if (fs.existsSync(OUT)) fs.unlinkSync(OUT);
// v3.81: التغليف بيبدأ بعد البصمة — قبل كده كان الـzip بيتعمل الأول والبصمة تتكتب بعده،
// فالملف المسلَّم كان فيه sw.js ببصمة قديمة ومن غير build.json خالص (خطوة ٩ مستحيل تعدّي).
// v3.80: بصمة البناء بتتحط في sw.js لكل تطبيق قبل التغليف — اسم الكاش لازم يتغيّر مع كل بناء،
// وإلا الـservice worker بيفضل يخدم ملفات JS قديمة على أي جهاز فتح التطبيق قبل كده.
const BUILD_STAMP = process.env.FH_STAMP || crypto.createHash('sha1').update(String(Date.now())).digest('hex').slice(0, 8);
{
  const appsDir = path.join(ROOT, 'apps');
  // v3.81: كل تطبيق له مجلد خدمة مختلف (dist · frontend · public) — البصمة والكاش بيتكتبوا في اللي بيتخدم فعلًا.
  const SERVED = { cashier: 'dist', cost: 'frontend' };
  for (const app of fs.readdirSync(appsDir)) {
    const servedRoot = path.join(appsDir, app, SERVED[app] || 'public');
    const dirs = [path.join(appsDir, app, 'dist'), path.join(appsDir, app, 'frontend'), path.join(appsDir, app, 'public')].filter((d) => fs.existsSync(d));
    for (const d of dirs) {
      const f = path.join(d, 'sw.js');
      if (!fs.existsSync(f)) continue;
      const t = fs.readFileSync(f, 'utf8');
      // اسم الكاش = البصمة، في أي صيغة (const CACHE = '..' أو const C='..' المضغوطة)
      const out = t.replace(/(const\s+(?:CACHE|VERSION|C)\s*=\s*')([^']*)(')/, `$1fh-${app}-${BUILD_STAMP}$3`);
      if (out !== t) fs.writeFileSync(f, out);
    }
  // الهب صفحته مبنية في الكود، ومجلد خدمته hub/kit — بياخد بصمته هو كمان
  {
    const kit = path.join(ROOT, 'kit');
    if (fs.existsSync(kit)) fs.writeFileSync(path.join(kit, 'build.json'), JSON.stringify({ app: 'hub', stamp: BUILD_STAMP, built_at: new Date().toISOString() }) + '\n');
  }
    // build.json في مجلد الخدمة الفعلي لكل تطبيق (مش الكاشير بس)
    if (fs.existsSync(servedRoot)) fs.writeFileSync(path.join(servedRoot, 'build.json'), JSON.stringify({ app, stamp: BUILD_STAMP, built_at: new Date().toISOString() }) + '\n');
  }
  console.log(`بصمة البناء: ${BUILD_STAMP} — كاش الـservice worker اتسمّى fh-<app>-${BUILD_STAMP}`);
}

execFileSync('zip', ['-qr', OUT, TOP, '-x', ...EXCLUDE], { cwd: path.dirname(ROOT), stdio: 'inherit' });

execFileSync('zip', ['-q', OUT, ...TEMPLATE_DBS.map((d) => `${TOP}/${d}`)], { cwd: path.dirname(ROOT), stdio: 'inherit' });

// v3.81: التحقق على الأرتيفاكت نفسه — البصمة اللي جوه الـzip لازم تكون هي اللي طلعت من التشغيل ده،
// واسم الكاش في sw.js لازم يطابقها. مش متطابق = مفيش تسليم (كود ≠ 0)، مش تحذير.
try {
  execFileSync(process.execPath, [path.join(__dirname, 'verify-artifact.cjs'), OUT, BUILD_STAMP], { stdio: 'inherit' });
} catch (e) {
  console.error('فشل التحقق على الأرتيفاكت — الحزمة مش متسقة مع بصمتها.');
  process.exit(1);
}

const entries = execFileSync('unzip', ['-Z1', OUT], { encoding: 'utf8' }).split('\n').filter(Boolean);
const problems = [];
for (const e of entries) {
  if (/(^|\/)(node_modules|\.git|backups|logs)\//.test(e)) problems.push('مجلد ممنوع: ' + e);
  if (/\.(db-wal|db-shm|log|map)$/.test(e)) problems.push('ملف وقت تشغيل: ' + e);
  if (/(\.secrets|credentials\.txt|auth-state\.json|out\.txt)$/.test(e)) problems.push('ملف أسرار: ' + e);
  const m = /\/data\/(.+)$/.exec(e);
  if (m && !TEMPLATE_DBS.some((d) => e.endsWith('/' + d))) problems.push('ملف داخل data/ مش قالب: ' + e);
}
for (const d of TEMPLATE_DBS) if (!entries.some((e) => e.endsWith('/' + d))) problems.push('القالب ناقص: ' + d);

const buf = fs.readFileSync(OUT);
const md5 = crypto.createHash('md5').update(buf).digest('hex');
console.log(`zip: ${OUT}`);
console.log(`ملفات: ${entries.length} · حجم: ${(buf.length / 1048576).toFixed(1)} MB · md5: ${md5}`);
console.log(`قوالب data/: ${entries.filter((e) => /\/data\//.test(e)).map((e) => e.replace(TOP + '/', '')).join(' · ')}`);
if (problems.length) { console.error('فشل التغليف:\n' + problems.join('\n')); process.exit(1); }
console.log('التغليف سليم: مفيش نسخ احتياطي ولا أسرار ولا ملفات وقت تشغيل، والقوالب موجودة.');
