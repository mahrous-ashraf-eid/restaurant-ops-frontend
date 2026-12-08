#!/usr/bin/env node
// نور البحر — مشغّل المنظومة على ويندوز / ماك / لينكس (محتاج Node 20 أو أحدث بس)
// البورتات: الهب 4600 · الكاشير 4601 · المخزن 4602 · التكاليف 4603 · الحسابات 4604 · المالك 4605 · طقم 4606
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const crypto = require('crypto');

const ROOT = __dirname;
const DATA = path.join(ROOT, 'data');
const READY_FILE = path.join(DATA, 'apps_ready.json');
try { fs.rmSync(READY_FILE, { force: true }); } catch (e) {}
const LOGS = path.join(ROOT, 'logs');
const IS_WIN = process.platform === 'win32';
const say = (...a) => console.log(...a);
const pause = () => { if (IS_WIN) spawnSync('cmd', ['/c', 'pause'], { stdio: 'inherit' }); };

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  say('نسخة Node عندك ' + process.version + ' — المنظومة محتاجة Node 22.13 أو أحدث (يفضّل Node 22 LTS). نزّلها من https://nodejs.org');
  pause();
  process.exit(1);
}
// قاعدة الكاشير: بنجرّب better-sqlite3 الأول (الأفضل على السيرفر)، ولو تسطيبها فشل (ويندوز من غير أدوات بناء) بنكمّل على node:sqlite المدمج.
const NO_NATIVE = process.env.FH_NO_NATIVE === '1'; // للاختبار: يمنع أي مكتبة native ويجبر node:sqlite
if (NO_NATIVE) process.env.FH_SQLITE = 'node';
// بورتات المنظومة لازم تكون فاضية (لو المنظومة شغالة في شباك تاني، أو برنامج تاني حاجز بورت)
{
  const chk = "const n=require('net');const ps=[4600,4601,4602,4603,4604,4605,4606];let b=[],d=0;"
    + "ps.forEach(p=>{const s=n.createServer();s.once('error',()=>{b.push(p);if(++d==ps.length)console.log(b.join(','))});"
    + "s.once('listening',()=>s.close(()=>{if(++d==ps.length)console.log(b.join(','))}));s.listen(p,'127.0.0.1')});";
  const r = spawnSync(process.execPath, ['-e', chk], { encoding: 'utf8' });
  const busy = String(r.stdout || '').trim();
  if (busy) {
    say('البورتات دي مشغولة: ' + busy + ' — يا إما المنظومة شغالة في شباك تاني (اقفله الأول)، يا إما برنامج تاني حاجزها. اقفل اللي حاجزها وشغّل الملف تاني.');
    pause();
    process.exit(1);
  }
}
// v2.68: وضع الشبكة المحلية — التطبيقات تفتح لباقي الأجهزة على نفس الواي فاي
if (process.env.FH_LAN === '1') {
  try {
    const os = require('os');
    const nets = os.networkInterfaces();
    const ips = [];
    for (const k of Object.keys(nets)) for (const n of nets[k] || []) if (n.family === 'IPv4' && !n.internal) ips.push(n.address);
    say('');
    say('وضع الشبكة المحلية شغّال — افتح المنظومة من الأجهزة التانية (موبايل/تابلت) على العنوان ده:');
    for (const ip of ips) say('   http://' + ip + ':4600');
    if (!ips.length) say('   (مفيش شبكة — وصّل الجهاز بالواي فاي الأول)');
    say('ملاحظة: أي جهاز على نفس الشبكة يقدر يوصل — ما تسيبهاش شغالة على شبكة عامة.');
    say('');
  } catch (e) {}
}
say('Node ' + process.version + ' ✓');
fs.mkdirSync(DATA, { recursive: true });
fs.mkdirSync(LOGS, { recursive: true });

const SEC = path.join(DATA, '.secrets');
// v2.48: مفاتيح الربط بتتولد عشوائية لكل تثبيت، وبتتحفظ — الترقية ما بتغيّرش مفتاح موجود
const { ensure: ensureSecrets } = require('./kit/secrets.cjs');
ensureSecrets(SEC);

const secrets = {};
for (const line of fs.readFileSync(SEC, 'utf8').split(/\r?\n/)) {
  const i = line.indexOf('=');
  if (i > 0) secrets[line.slice(0, i).trim()] = line.slice(i + 1).trim();
}
const PW = secrets.PWD || '';
const PIN = secrets.PIN || '';
if (!PW) { say('ملف data/.secrets ناقص كلمة السر — امسحه وشغّل الملف تاني.'); pause(); process.exit(1); }
// v3.52: مفيش ملف بيانات دخول بيتشحن مع الحزمة — بيتولّد هنا أول تشغيل (hub/ensure-demo-users.js)
// بكلمات سر عشوائية لكل حساب، وبيتطبع مرة واحدة في الشباك ده وبس.

const env = Object.assign({}, process.env, secrets, {
  NODE_ENV: 'production', FH_PROD: '0',
  // v3.52: كلمة سر مستقلة لكل تطبيق (متولدة محليًا) بدل كلمة سر واحدة للسبعة
  COST_PASSWORD: secrets.PW_COST || PW, ACC_OWNER_PASSWORD: secrets.PW_ACCOUNTS || PW, OWNER_PASSWORD: secrets.PW_OWNER || PW, OWNER_PIN: PIN, STAFF_PASSWORD: secrets.PW_STAFF || PW,
  WH_PW_OWNER: secrets.PW_WAREHOUSE || PW, WH_PW_AMIN: secrets.PW_WAREHOUSE || PW, WH_PW_WORKER1: secrets.PW_WAREHOUSE || PW, WH_PW_AUDITOR: secrets.PW_WAREHOUSE || PW,
  FH_SUITE_PASSWORD: PW, FH_KEY: secrets.FH_SHARED_KEY,
  FH_COST_URL: 'http://127.0.0.1:4603', COST_URL: 'http://127.0.0.1:4603',
  // v3.38: مبيعات المنظومة الحقيقية مش تجريبية — الأحداث بتوصل للتكاليف بـdemo=false
  FH_EVENTS_DEMO: 'false',
  ACC_URL: 'http://127.0.0.1:4604', ACC_FEED_URL: 'http://127.0.0.1:4604',
  FH_WAREHOUSE_URL: 'http://127.0.0.1:4602', WH_FEED_URL: 'http://127.0.0.1:4602',
  HR_FEED_URL: 'http://127.0.0.1:4606', CASHIER_URL: 'http://127.0.0.1:4601',
  COST_FEED_URL: 'http://127.0.0.1:4603', COST_OWNER_KEY: secrets.OWNER_API_KEY,
  COST_TRACE_KEY: secrets.OWNER_API_KEY, WH_FEED_KEY: secrets.FH_WAREHOUSE_KEY,
  HR_FEED_KEY: secrets.FH_HR_KEY, CASHIER_FEED_KEY: secrets.FH_FEED_KEY,
  FH_COST_KEY: secrets.FH_COST_KEY,
  // v3.82: مفتاح التكاليف من مصدر واحد — نفس القيمة اللي الكاشير/طقم/المالك بيبعتوها،
  // فتتسجل في api_keys بتاع التكاليف وقت الإقلاع بدل ما كل تطبيق يخمّن مفتاح لوحده.
  // v3.91: طقم بيبعت للتكاليف بمفتاح hr نفسه اللي التكاليف بتسجّله — مفتاح تاني = 401 وطابور واقف
  COST_PUSH_KEY: secrets.FH_HR_KEY,
  COST_KEY: '', COST_KEY_CASHIER: secrets.FH_COST_KEY, COST_KEY_HR: secrets.FH_HR_KEY, COST_KEY_HUB: secrets.FH_HUB_KEY,
  COST_KEY_WAREHOUSE: secrets.FH_WAREHOUSE_KEY, COST_KEY_OWNER: secrets.FH_FEED_KEY,
  PUBLIC_BASE_URL: 'http://127.0.0.1:4601', ORDERING_PUBLIC_URL: 'http://127.0.0.1:4601',
  TAQUM_REAL: '0', TAQUUM_TZ: 'Africa/Cairo',
  FH_AUTH_STATE: path.join(DATA, 'auth-state.json'),
});

const npm = IS_WIN ? 'npm.cmd' : 'npm';
for (const app of ['cashier', 'taqum']) {
  const nm = path.join(ROOT, 'apps', app, 'node_modules', 'express');
  if (!fs.existsSync(nm)) {
    say('بسطّب مكتبات ' + app + ' (مرة واحدة، محتاج إنترنت)...');
    const inst = (extra) => spawnSync(npm, ['install', '--omit=dev', '--no-audit', '--no-fund', '--loglevel=error'].concat(extra), {
      cwd: path.join(ROOT, 'apps', app), stdio: 'inherit', env, shell: IS_WIN,
    });
    let r = inst(NO_NATIVE ? ['--ignore-scripts'] : []);
    if (r.status !== 0 && !NO_NATIVE) {
      say('تسطيب المكتبات فشل (غالباً مكتبة قاعدة البيانات محتاجة أدوات بناء). بجرّب تاني من غير بناء — قاعدة البيانات هتشتغل على node:sqlite المدمج في Node.');
      r = inst(['--ignore-scripts']);
    }
    if (r.status !== 0) say('تحذير: تعذّر تسطيب مكتبات ' + app + ' — التطبيق مش هيقوم.');
  }
}

// v2.53: مستخدمو الدخول الموحّد — بعد تسطيب المكتبات، بيضيف الناقص بس
try {
  const r = require('./hub/ensure-demo-users.js').run();
  say('مستخدمو الدخول: ' + r.users + (r.created.length ? ' — جداد: ' + r.created.join(', ') : ''));
} catch (e) {
  say('تحذير: تعذّر تجهيز مستخدمي الدخول — ' + e.message);
}

// أقفال قديمة من تشغيل اتقفل غلط
for (const f of fs.readdirSync(DATA)) {
  if (!f.endsWith('.lock')) continue;
  const p = path.join(DATA, f);
  let pid = 0;
  try { pid = Number(JSON.parse(fs.readFileSync(p, 'utf8')).pid) || 0; } catch (e) {}
  let alive = false;
  if (pid) { try { process.kill(pid, 0); alive = true; } catch (e) { alive = e.code === 'EPERM'; } }
  if (!alive) { try { fs.unlinkSync(p); say('شلت قفل قديم: ' + f); } catch (e) {} }
}

const run = (cwd, args, extraEnv) => spawnSync(process.execPath, args, {
  cwd: path.join(ROOT, 'apps', cwd), env: Object.assign({}, env, extraEnv || {}), stdio: 'ignore',
});
if (!fs.existsSync(path.join(DATA, 'owner.db'))) {
  try { fs.unlinkSync(path.join(DATA, 'owner.db.lock')); } catch (e) {}
  say('بهيّئ قاعدة المالك أول مرة...');
  const r = run('owner', ['seed.js'], { OWNER_DB: path.join(DATA, 'owner.db') });
  if (r.status !== 0) say('تحذير: تهيئة قاعدة المالك فشلت — شوف logs/owner.log');
}
if (!fs.existsSync(path.join(DATA, 'taqum.db'))) {
  say('بهيّئ قاعدة طقم أول مرة...');
  const r = run('taqum', ['scripts/seed.js'], { TAQUUM_DB: path.join(DATA, 'taqum.db'), FH_KEY: secrets.FH_SHARED_KEY });
  if (r.status !== 0) say('تحذير: تهيئة قاعدة طقم فشلت — شوف logs/taqum.log');
}

const kids = [];
const logFd = {};
const logStart = {}; // من فين نقرا سطر الرفض الجديد في لوج كل تطبيق
function startApp(name, port, entry, dbEnv, dbFile, mode) {
  const cwd = path.join(ROOT, 'apps', name);
  const lp = path.join(LOGS, name + '.log');
  try { logStart[name] = fs.statSync(lp).size; } catch (e) { logStart[name] = 0; }
  logFd[name] = fs.openSync(lp, 'a');
  const e = Object.assign({}, env, { NODE_ENV: mode || 'production', PORT: String(port) });
  e[dbEnv] = path.join(DATA, dbFile);
  const p = spawn(process.execPath, [entry], { cwd, env: e, stdio: ['ignore', logFd[name], logFd[name]] });
  kids.push(p);
  say('  ' + name + ' → http://127.0.0.1:' + port);
  return p;
}
function startHub() {
  logFd.hub = fs.openSync(path.join(LOGS, 'hub.log'), 'a');
  const p = spawn(process.execPath, ['hub.js'], { cwd: path.join(ROOT, 'hub'), env, stdio: ['ignore', logFd.hub, logFd.hub] });
  kids.push(p);
  say('  hub → http://127.0.0.1:4600');
}

function stopAll() {
  say('');
  say('بوقف المنظومة...');
  for (const k of kids) { try { k.kill(); } catch (e) {} }
  process.exit(0);
}
process.on('SIGINT', stopAll);
process.on('SIGTERM', stopAll);

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
// v3.54: العدّ من فحص الحياة بتاع كل تطبيق مباشرة (/api/status بقى محتاج جلسة)
const APPS = [
  { name: 'cashier', port: 4601 }, { name: 'warehouse', port: 4602 }, { name: 'cost', port: 4603 },
  { name: 'accounts', port: 4604 }, { name: 'owner', port: 4605 }, { name: 'taqum', port: 4606 },
];
const APP_PORTS = APPS.map((a) => a.port);
async function upCount() {
  let n = 0;
  for (const port of APP_PORTS) {
    try {
      const r = await fetch('http://127.0.0.1:' + port + '/api/health', { signal: AbortSignal.timeout(1500) });
      if (r.status === 200) n++;
    } catch (e) {}
  }
  return n;
}
// v3.82: «مش قايم» يبقى معروف بالاسم — بدل ما الرقم يقول «2 من 6» وسيب المستخدم يدوّر.
async function downApps() {
  const out = [];
  for (const a of APPS) {
    let ok = false;
    try {
      const r = await fetch('http://127.0.0.1:' + a.port + '/api/health', { signal: AbortSignal.timeout(1500) });
      ok = r.status === 200;
    } catch (e) { ok = false; }
    if (!ok) out.push(a);
  }
  return out;
}
// آخر سطر خطأ حقيقي في لوج التطبيق — السطر اللي فوقه هو مكانه (file:line)
function lastError(name) {
  try {
    const txt = fs.readFileSync(path.join(LOGS, name + '.log'), 'utf8').split('\n').filter(Boolean);
    const isErr = (l) => /\b(Error|Exception|EADDRINUSE|ENOENT|SyntaxError|TypeError|ReferenceError)\b|فشل|خطأ|مرفوض/.test(l);
    for (let i = txt.length - 1; i >= 0; i--) {
      if (isErr(txt[i])) {
        const where = i > 0 && /^\s+at\s|^\s*\^|^file:\/\//.test(txt[i - 1]) ? txt[i - 1].trim() : '';
        const above = i > 1 && /^file:\/\//.test(txt[i - 2]) ? txt[i - 2].trim() : '';
        return (above ? above + ' → ' : '') + txt[i].trim().slice(0, 200);
      }
    }
  } catch (e) {}
  return '';
}

say('بشغّل التطبيقات:');
startApp('cashier', 4601, 'server/index.js', 'DB_PATH', 'cashier.db');
startApp('warehouse', 4602, 'server.js', 'WH_DB', 'warehouse.db', 'development');
startApp('cost', 4603, 'backend/server.js', 'COST_DB', 'cost.db');
startApp('accounts', 4604, 'server.js', 'ACC_DB', 'accounts.db');
startApp('owner', 4605, 'server.js', 'OWNER_DB', 'owner.db', 'development');
startApp('taqum', 4606, 'server.js', 'TAQUUM_DB', 'taqum.db', 'development');
startHub();

(async () => {
  say('بستنى التطبيقات تقوم...');
  let up = 0;
  for (let i = 0; i < 45; i++) {
    up = await upCount();
    if (up === 6) break;
    await new Promise((r) => setTimeout(r, 1000));
  }
  // مفتاح ربط الكاشير بالحسابات: بيتولّد مرة واحدة لكل تنصيب (مش في الكود ولا في الريبو)
  try {
    const { ensureAccKey } = require('./kit/acc-key.cjs');
    for (let i = 0; i < 12; i++) { if (ensureAccKey(DATA)) break; await new Promise((r) => setTimeout(r, 2000)); }
  } catch (e) {}
  // v3.54: القرار من مخرجات الكاشير نفسه — بنقرا سطر الرفض اللي بيكتبه، مش بنخمّن من فشل fetch
  let refused = false;
  const cashierKid = kids.find((k) => k.spawnargs && k.spawnargs.join(' ').includes('server/index.js'));
  for (let i = 0; i < 24; i++) {
    if (cashierKid && cashierKid.exitCode !== null) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  if (cashierKid && cashierKid.exitCode !== null) {
    try {
      const all = fs.readFileSync(path.join(LOGS, 'cashier.log'), 'utf8');
      refused = all.slice(logStart.cashier || 0).includes('مرفوض التشغيل في الوضع الحقيقي');
    } catch (e) {}
  }
  if (refused) {
    say('الكاشير رفض يقوم في الوضع الحقيقي (قاعدة البيانات فيها بيانات عرض). بشغّله في وضع التطوير — شوف السطر اللي فوق.');
    const i = kids.findIndex((k) => k.spawnargs && k.spawnargs.join(' ').includes('server/index.js'));
    if (i >= 0) { try { kids[i].kill(); } catch (err) {} }
    startApp('cashier', 4601, 'server/index.js', 'DB_PATH', 'cashier.db', 'development');
    await new Promise((r) => setTimeout(r, 6000));
    up = await upCount();
  }
  // v2.70: التطبيقات بتقوم بتفاوت (الكاشير بيتعاد تشغيله، طقم بيسخّن) — بنعدّ تاني بدل ما نصدّق أول قراية.
  for (let i = 0; i < 30 && up < 6; i++) { await new Promise((r) => setTimeout(r, 3000)); up = await upCount(); }
  // v3.82: لو تطبيق مش قايم، المنظومة مش جاهزة — بنقول أسماؤهم وأخطاءهم ونقفل. مفيش صفحة بتتفتح على 4 تطبيقات ميتة.
  const down = await downApps();
  // v3.91: تطبيق واقف مش بيقفل المنظومة. اللي قام بيفتح، واللي وقع بنقول اسمه وسببه، والباقي شغال.
  if (down.length) {
    say('');
    say('ناقص ' + down.length + ' من 6 — الباقي شغال:');
    for (const a of down) {
      const err = lastError(a.name);
      say('  ✗ ' + a.name + ' (بورت ' + a.port + ')' + (err ? ' — ' + err : ' — مفيش سطر خطأ في اللوج، شوف logs/' + a.name + '.log'));
    }
    say('هتفتح الصفحة الرئيسية والتطبيقات الشغالة بتشتغل عادي. اللي واقف بيقولك سببه من السطر اللي فوق.');
  }
  say('شغال: ' + up + ' من 6 — الصفحة الرئيسية: http://127.0.0.1:4600');
  // v2.70: علامة جاهزية بيكتبها اللانشر بعد ما التطبيقات تقوم — الزرع بيستناها (قبل first-run عشان ما يستناش دخول الحسابات)
  try { fs.writeFileSync(READY_FILE, JSON.stringify({ at: new Date().toISOString(), up: up, expected: 6, down: down.map((a) => a.name) })); } catch (e) {}
  // v3.89: نسخة احتياطية تلقائية عند كل تشغيل — data/backups/suite-<التاريخ>-<الوقت>
  try {
    const b = require('./kit/backup.cjs').runBackup({});
    say('نسخة احتياطية: ' + path.basename(b.dir) + ' (' + b.count + ' ملف)');
  } catch (e) { say('تحذير: النسخة الاحتياطية فشلت — ' + (e && e.message)); }
  const fr = spawnSync(process.execPath, [path.join(ROOT, 'hub', 'first-run.js')], { stdio: 'inherit', env });
  if (fr.status !== 0) say('تحذير: فيه تطبيق مش بيدخل — شوف الرسالة فوق.');
  // v2.70: علامة جاهزية واحدة بيكتبها اللانشر بعد ما كل التطبيقات تقوم — الزرع بيستناها.
  // علامة العمالة: الزرع بيسيبها لما صفوف العمالة تكون لسه ماوصلتش. أول تشغيل بعدها بيقيّدها لوحده،
  // عشان المستخدم مايحتاجش يشغّل الزرع مرتين ولا يقرا حاجة.
  try {
    const flag = path.join(DATA, 'labor_pending');
    if (fs.existsSync(flag)) {
      const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'seed-demo.js'), '--expenses-only'], { stdio: 'inherit', env });
      if (r.status === 0 && !fs.existsSync(flag)) say('قيود العمالة اتكتبت تلقائيًا بعد ما صفوف الموارد البشرية وصلت.');
      else say('صفوف العمالة لسه ماوصلتش من طاقم — هحاول تاني في التشغيل الجاي.');
    }
  } catch (e) {}
  const url = 'http://127.0.0.1:4600';
  // فتح المتصفح اختياري: لو فشل (مفيش متصفح افتراضي) المنظومة تكمّل والرابط مكتوب فوق
  try {
    const opener = IS_WIN ? spawn('cmd', ['/c', 'start', '""', url], { detached: true, stdio: 'ignore' }) : spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { detached: true, stdio: 'ignore' });
    opener.on('error', () => say('مقدرتش أفتح المتصفح لوحدي. افتح الرابط ده بإيدك: ' + url));
    opener.unref();
  } catch (e) { say('افتح الرابط ده بإيدك: ' + url); }
  say('');
  say('المنظومة شغالة. سيب الشباك ده مفتوح. للإيقاف: Ctrl+C');
})();
