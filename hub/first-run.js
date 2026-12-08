const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
function secrets() {
  const o = {};
  try {
    for (const line of fs.readFileSync(path.join(ROOT, 'data', '.secrets'), 'utf8').split('\n')) {
      const i = line.indexOf('='); if (i > 0) o[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
  } catch (e) {}
  return o;
}
async function req(port, method, p, body, headers) {
  const h = Object.assign({ 'content-type': 'application/json' }, headers || {});
  try {
    const r = await fetch('http://127.0.0.1:' + port + p, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(9000) });
    const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (e) {}
    return { ok: r.ok, status: r.status, json: j, text: t, cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
  } catch (e) { return { ok: false, status: 0, text: String(e.message), json: null, cookie: '' }; }
}
const APPS = [
  { key: 'cashier', name: 'الكاشير', port: 4601, login: (pw) => req(4601, 'POST', '/api/auth/login', { username: 'owner', password: pw, branch: 'b1' }) },
  { key: 'warehouse', name: 'المخزن', port: 4602, login: (pw) => req(4602, 'POST', '/api/login', { username: 'owner', password: pw }, { 'x-requested-with': 'warehouse-app' }) },
  { key: 'cost', name: 'التكاليف', port: 4603, login: (pw) => req(4603, 'POST', '/api/login', { user: 'owner', password: pw }) },
  { key: 'accounts', name: 'الحسابات', port: 4604, login: (pw) => req(4604, 'POST', '/api/login', { username: 'owner', password: pw }) },
  { key: 'owner', name: 'المالك', port: 4605, login: (pw) => req(4605, 'POST', '/api/login', { username: 'owner', password: pw }) },
  { key: 'taqum', name: 'طقم', port: 4606, login: (pw) => req(4606, 'POST', '/api/auth/login', { username: 'demo-owner', password: pw }) }
];
// v2.51: على تثبيت جديد ديمو الكاشير فيه مستخدمين تانيين ومفيش owner — بنضيفه بنفس كلمة سر المنظومة
function ensureCashierOwner(pw) {
  try {
    const Database = require(path.join(ROOT, 'apps', 'cashier', 'server', 'sqlite-compat.cjs'));
    const crypto = require('crypto');
    const dbPath = path.join(ROOT, 'data', 'cashier.db');
    if (!fs.existsSync(dbPath)) return null;
    const db = new Database(dbPath);
    const row = db.prepare("SELECT id FROM users WHERE username = 'owner'").get();
    if (row) { db.close(); return null; }
    const salt = crypto.randomBytes(8).toString('hex');
    const hash = salt + ':' + crypto.scryptSync(String(pw), salt, 32).toString('hex');
    db.prepare("INSERT INTO users (name, pin, pin_hash, role, is_active, perms, allowed_branches, allowed_floors, username, password_hash, must_change_password) VALUES (?,?,?,?,1,NULL,?,NULL,'owner',?,0)")
      .run('نور البحر — المالك', '', null, 'owner', JSON.stringify(['b1', 'b2', 'b4', 'b3']), hash);
    db.close();
    return 'اتضاف مستخدم owner للكاشير';
  } catch (e) { return 'تعذّر إضافة owner للكاشير: ' + e.message; }
}

async function ensureCashierSetup(pw, pin) {
  const st = await req(4601, 'GET', '/api/setup/status');
  if (!st.ok || !st.json || !st.json.needs_setup) return null;
  const r = await req(4601, 'POST', '/api/setup', { store_name: 'نور البحر', username: 'owner', password: pw, pin: pin || '1234', keep_demo: true });
  return r.ok ? 'اتعمل إعداد أول مرة تلقائي (مع الاحتفاظ ببيانات العرض)' : ('إعداد أول مرة فشل ' + r.status + ' ' + String(r.text).slice(0, 60));
}
// v2.51: الحسابات والتكاليف عندهم شاشة أول تشغيل بكلمة سر — بنظبطها من هنا (من نفس الجهاز)
async function ensureSetup(port, path, pw) {
  const st = await req(port, 'GET', path + '/status');
  if (!st.ok || !st.json || !st.json.needs_setup) return null;
  const r = await req(port, 'POST', path + '/password', { password: pw, confirm: pw });
  return r.ok ? 'اتعمل إعداد أول مرة' : ('إعداد أول مرة فشل ' + r.status);
}
// v3.88 (أمان): إعداد المخزن الأول كان بيتسيب لحد ما حد يفتح المخزن، فبيفضل needs_setup للأبد.
// الهب بيكمّله وقت أول تشغيل من نفس الجهاز (المخزن بيقبل الإعداد من loopback بس، والحارس ده سايبه شغّال).
async function ensureWarehouseSetup(pw) {
  try {
    const st = await fetch('http://127.0.0.1:4602/api/setup/status', { signal: AbortSignal.timeout(3000) });
    const j = await st.json().catch(() => null);
    if (!st.ok || !j || !j.needs_setup) return null;
    const post = async (pass) => fetch('http://127.0.0.1:4602/api/setup', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'warehouse-app' },
      body: JSON.stringify({ store_name: 'نور البحر', username: 'owner', password: pass }), signal: AbortSignal.timeout(6000),
    });
    let r = await post(pw);
    if (r.status === 400) r = await post(pw + 'Aa9'); // سياسة كلمة السر عند المخزن أضيق من كلمة سر المنظومة
    return r.ok ? 'اتعمل إعداد المخزن أول مرة' : ('إعداد المخزن فشل ' + r.status);
  } catch (e) { return 'إعداد المخزن تعذّر: ' + String((e && e.message) || e).slice(0, 80); }
}

// v2.51: الاختبار الحقيقي بقى من الهب — دخول واحد لكل التطبيقات بالجلسة الموحّدة
const SSO_PATH = { cashier: '/api/auth/sso', taqum: '/api/auth/sso', warehouse: '/api/sso', accounts: '/api/sso', cost: '/api/sso', owner: '/api/sso' };
async function hubLogin(pw) {
  const r = await req(4600, 'POST', '/auth/login', { username: 'owner', password: pw });
  if (!r.ok) return null;
  return r.cookie || null;
}
async function ssoCheck(pw) {
  const ck = await hubLogin(pw);
  if (!ck) return null;
  const out = [];
  for (const a of APPS) {
    const r = await req(a.port, 'POST', SSO_PATH[a.key] || '/api/sso', {}, { cookie: ck });
    out.push({ app: a.name, ok: r.ok, msg: r.ok ? 'دخول موحّد ناجح' : ('فشل ' + r.status + ' ' + String(r.text || '').slice(0, 60)) });
  }
  return out;
}

async function main() {
  const s = secrets();
  const pw = process.env.FH_SUITE_PASSWORD || s.PWD || '';
  if (!pw) { console.log('✗ مفيش كلمة سر في data/.secrets'); process.exit(1); }
  // v3.52: أول تشغيل محلي = كل الحسابات محتاجة تغيير كلمة السر، ففحص الدخول على التطبيقات هيفشل بالتصميم.
  const ownerNeedsChange = (() => {
    try {
      const Database = require(path.join(ROOT, 'apps', 'cashier', 'server', 'sqlite-compat.cjs'));
      const db = new Database(path.join(ROOT, 'data', 'auth.db'));
      const r = db.prepare("select must_change_password m from users where username='owner'").get();
      db.close();
      return !!(r && r.m);
    } catch (e) { return false; }
  })();
  const setupNote = await ensureCashierSetup(pw, s.PIN || '');
  if (setupNote) console.log('\nالكاشير: ' + setupNote);
  const accNote = await ensureSetup(4604, '/api/setup', pw);
  if (accNote) console.log('الحسابات: ' + accNote);
  const costNote = await ensureSetup(4603, '/api/setup', pw);
  if (costNote) console.log('التكاليف: ' + costNote);
  const whNote = await ensureWarehouseSetup(pw);
  if (whNote) console.log('المخزن: ' + whNote);
  const ownerNote = ensureCashierOwner(pw);
  if (ownerNote) console.log('الكاشير: ' + ownerNote);
  // v3.52: مفيش كلمة سر ديمو معروفة جوه قواعد التطبيقات — بتتغيّر هنا (آمنة على التكرار: مابتلمسش حساب مش بكلمة معروفة)
  console.log('بفحص كلمات سر التطبيقات القديمة (ثواني)…');
  try {
    const rot = await require('../tools/rotate-demo-logins.cjs').run();
    if (rot.rotated.length) console.log('\nاتغيّر ' + rot.rotated.length + ' حساب تطبيق كان بكلمة سر ديمو معروفة (التفاصيل فوق وفي data/credentials.txt).');
  } catch (e) { console.log('تحذير: تعذّر تغيير كلمات سر التطبيقات: ' + e.message); }
  if (ownerNeedsChange) {
    console.log('');
    console.log('أول تشغيل على الجهاز ده: كل الحسابات اتولدت بكلمات سر عشوائية (data/credentials.txt).');
    console.log('الدخول من http://127.0.0.1:4600 هيطلب تغيير كلمة السر قبل فتح أي تطبيق — ده مقصود.');
    console.log('');
    return;
  }
  // الأول: الدخول الموحّد من الهب (ده اللي المستخدم بيعمله فعلاً)
  const ssoOut = await ssoCheck(pw);
  if (ssoOut && ssoOut.every((x) => x.ok)) {
    console.log('');
    for (const r of ssoOut) console.log('  ✓ ' + r.app + ' — ' + r.msg);
    console.log('');
    console.log('6 من 6 تطبيق بيدخل من صفحة الدخول الموحّدة ✓');
    return;
  }
  if (ssoOut) console.log('\nالدخول الموحّد: ' + ssoOut.filter((x) => !x.ok).map((x) => x.app).join('، ') + ' لسه بيحتاج مراجعة — بجرّب الدخول القديم كمان.');

  const out = []; let failed = 0;
  for (const a of APPS) {
    let r = await a.login(pw); let note = '';
    if (!r.ok) failed++;
    out.push({ app: a.name, ok: !!r.ok, msg: r.ok ? ('دخول ناجح' + note) : ('فشل ' + r.status + ' ' + String(r.text || '').slice(0, 70) + note) });
  }
  console.log('\n=== فحص الدخول على التطبيقات (' + out.length + ' تطبيقات) ===');
  for (const o of out) console.log((o.ok ? '  ✓ ' : '  ✗ ') + o.app + ' — ' + o.msg);
  if (failed) { console.log('\n' + failed + ' من ' + out.length + ' تطبيق مش بيدخل بكلمة السر اللي في data/credentials.txt — شوف logs/<اسم التطبيق>.log'); process.exit(1); }
  console.log('\nكل التطبيقات بتدخل بنفس البيانات اللي في data/credentials.txt (' + out.length + ' من ' + out.length + ').');
}
main().catch((e) => { console.log('✗ ' + e.message); process.exit(1); });
