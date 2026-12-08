// v2.28: شاشة أول تشغيل — اختيار كلمة السر من الشاشة بدل الكونسول.
// بيفشل على v2.27 (مفيش /api/setup/* ولا صفحة setup.html، وكلمة السر كانت بتتطبع مرة واحدة في الكونسول).
// بيغطي: شاشة الإعداد أول ما تقراها، التحقق (قصيرة/مش متطابقة/شهيرة)، الدخول على طول من غير إعادة تشغيل،
// رفض الإعداد التاني، تغيير كلمة السر من الإعدادات، الرقم السري بيفضل شغال بعد التغيير،
// مفيش كلمة سر في الكونسول ومفيش ملف كلمات سر، وسجل الإجراءات.
import { spawn } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

const src = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'own-setup-'));
const skip = /[\\/]node_modules[\\/]|[\\/]data[\\/](owner\.db|\.secret|backups)/;
fs.cpSync(src, dir, { recursive: true, filter: s => !skip.test(s) });
const PORT = 4953, B = 'http://127.0.0.1:' + PORT;
// عنوان شبكة حقيقي للجهاز (مش loopback) — عشان نثبت إن الإعداد من الشبكة مرفوض
const lanIp = Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal).map(i => i.address)[0];
const L = lanIp ? 'http://' + lanIp + ':' + PORT : '';
const DB = path.join(dir, 'data', 'setup-test.db');
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { if (c) { pass++; console.log('ok  -', n); } else { fail++; console.log('FAIL-', n, x); } };

let out = '';
let srv = null;
const start = async () => {
  out = '';
  const env = { ...process.env, PORT: String(PORT), OWNER_DB: DB, HOST: '127.0.0.1' };
  delete env.OWNER_PASSWORD;
  srv = spawn(process.execPath, [path.join(dir, 'server.js')], { cwd: dir, env });
  srv.stdout.on('data', d => out += d);
  srv.stderr.on('data', d => out += d);
  for (let i = 0; i < 240; i++) {
    try { const r = await fetch(B + '/api/setup/status'); if (r.status) return; } catch {}
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error('السيرفر ما قامش: ' + out.slice(-600));
};
const stop = async () => { if (srv) { srv.kill('SIGTERM'); srv = null; await new Promise(r => setTimeout(r, 1200)); } };
const post = async (p, body, cookie, base) => {
  const r = await fetch((base || B) + p, { method: 'POST', headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
  let j = {}; try { j = await r.json(); } catch {}
  return { status: r.status, body: j, cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
};
const get = async (p, cookie, base) => {
  const r = await fetch((base || B) + p, { headers: cookie ? { cookie } : {}, redirect: 'manual' });
  let t = ''; try { t = await r.text(); } catch {}
  return { status: r.status, location: r.headers.get('location') || '', text: t };
};

const PW = 'Owner-Setup-2026-ok';
try {
  await start();

  const st = await get('/api/setup/status');
  ok('أول تشغيل: الشاشة مطلوبة', st.status === 200 && JSON.parse(st.text || '{}').needs_setup === true, st.status + ' ' + st.text);

  if (L) {
    const nStatus = await get('/api/setup/status', '', L);
    ok('من الشبكة قبل الإعداد: الحالة مرفوضة', nStatus.status === 403, String(nStatus.status));
    const nPage = await get('/setup.html', '', L);
    ok('من الشبكة قبل الإعداد: شاشة الإعداد مرفوضة', nPage.status === 403, String(nPage.status));
    const nPost = await post('/api/setup/password', { password: 'Hacker-2026-pass', confirm: 'Hacker-2026-pass' }, '', L);
    ok('من الشبكة قبل الإعداد: مفيش حد يقدر يحط كلمة سر', nPost.status === 403, String(nPost.status));
    const nRoot = await get('/', '', L);
    ok('من الشبكة قبل الإعداد: التطبيق مقفول (fail closed)', nRoot.status === 403, String(nRoot.status));
  } else {
    ok('من الشبكة قبل الإعداد: لقينا عنوان شبكة للاختبار', false, 'مفيش واجهة شبكة غير loopback');
  }

  const root = await get('/');
  ok('فتح التطبيق بيوّدي على شاشة الإعداد', root.status === 302 && /setup\.html/.test(root.location), root.status + ' ' + root.location);

  const page = await get('/setup.html');
  ok('صفحة الإعداد فيها كلمة السر والتأكيد', page.status === 200 && page.text.includes('اختار كلمة السر') && page.text.includes('تأكيد كلمة السر') && page.text.includes('حفظ ودخول'), page.status);

  const blocked = await get('/api/overview');
  ok('قبل الإعداد مفيش دخول على البيانات', blocked.status === 409, String(blocked.status));

  const short = await post('/api/setup/password', { password: '123', confirm: '123' });
  ok('كلمة سر قصيرة بتترفض', short.status === 400 && short.body.field === 'password', JSON.stringify(short.body));

  const mismatch = await post('/api/setup/password', { password: PW, confirm: 'nope-nope' });
  ok('تأكيد مش مطابق بيترفض', mismatch.status === 400 && mismatch.body.field === 'confirm', JSON.stringify(mismatch.body));

  const common = await post('/api/setup/password', { password: 'owner123', confirm: 'owner123' });
  ok('كلمة سر شهيرة بتترفض', common.status === 400 && common.body.field === 'password', JSON.stringify(common.body));

  // v2.28: التهيئة ذرية — اتنين في نفس اللحظة، واحد بس ينجح
  const two = await Promise.all([
    post('/api/setup/password', { password: PW, confirm: PW, pin: '4821' }),
    post('/api/setup/password', { password: 'Other-Simultaneous-2026', confirm: 'Other-Simultaneous-2026' })
  ]);
  const codes = two.map(x => x.status).sort();
  ok('اتنين في نفس اللحظة: واحد بس نجح', codes[0] === 200 && codes[1] === 409, JSON.stringify(codes));
  const good = two.find(x => x.status === 200) || { body: {}, cookie: '' };
  ok('الحفظ نجح وطلع جلسة', good.body.ok === true && /^sid=/.test(good.cookie), JSON.stringify(good.body) + ' ' + good.cookie);
  const cookie = good.cookie;
  const loserLogin = await post('/api/login', { username: 'owner', password: 'Other-Simultaneous-2026' });
  ok('كلمة السر بتاعة الطلب الخسران مش شغالة', loserLogin.status === 401, String(loserLogin.status));

  const inside = await get('/api/overview', cookie);
  ok('دخل على طول بعد الحفظ من غير إعادة تشغيل', inside.status === 200, String(inside.status));

  const again = await post('/api/setup/password', { password: 'Other-2026-pass', confirm: 'Other-2026-pass' });
  ok('الإعداد التاني مرفوض', again.status === 409, JSON.stringify(again.body));

  const badCur = await post('/api/password', { current: 'wrong-one', password: 'Owner-New-2026', confirm: 'Owner-New-2026' }, cookie);
  ok('تغيير كلمة السر بكلمة حالية غلط بيترفض', badCur.status === 400 && badCur.body.field === 'current', JSON.stringify(badCur.body));

  const changed = await post('/api/password', { current: PW, password: 'Owner-New-2026', confirm: 'Owner-New-2026' }, cookie);
  ok('تغيير كلمة السر من الإعدادات نجح', changed.status === 200 && changed.body.ok === true, JSON.stringify(changed.body));

  const pinSet = await post('/api/pin', { current: 'Owner-New-2026', pin: '9057' }, cookie);
  ok('حفظ الرقم السري من الإعدادات نجح', pinSet.status === 200 && pinSet.body.ok === true, JSON.stringify(pinSet.body));

  if (L) {
    const nLogin = await get('/login.html', '', L);
    ok('من الشبكة بعد الإعداد: صفحة الدخول مفتوحة', nLogin.status === 200, String(nLogin.status));
    const nAuth = await post('/api/login', { username: 'owner', password: 'Owner-New-2026' }, '', L);
    ok('من الشبكة بعد الإعداد: الدخول شغال', nAuth.status === 200 && nAuth.body.ok === true, JSON.stringify(nAuth.body));
    const nStatus2 = await get('/api/setup/status', '', L);
    ok('من الشبكة بعد الإعداد: مسار الإعداد قفل', nStatus2.status === 403, String(nStatus2.status));
  }

  await stop();
  await start();

  const st2 = await get('/api/setup/status');
  ok('بعد الإعداد الشاشة مش مطلوبة', JSON.parse(st2.text || '{}').needs_setup === false, st2.text);

  const oldLogin = await post('/api/login', { username: 'owner', password: PW });
  ok('كلمة السر القديمة بقت مرفوضة', oldLogin.status === 401, String(oldLogin.status));

  const newLogin = await post('/api/login', { username: 'owner', password: 'Owner-New-2026' });
  ok('الدخول بكلمة السر الجديدة شغال', newLogin.status === 200 && newLogin.body.ok === true, JSON.stringify(newLogin.body));

  const pinLogin = await post('/api/login', { pin: '9057' });
  ok('الرقم السري فضل شغال بعد تغيير كلمة السر', pinLogin.status === 200 && pinLogin.body.ok === true, JSON.stringify(pinLogin.body));

  // مفيش كلمة سر في الكونسول ولا في أي ملف
  ok('مفيش كلمة سر مطبوعة في الكونسول', !out.includes(PW) && !out.includes('Owner-New-2026') && !out.includes('9057'), out.slice(0, 400));
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? (e.name === 'node_modules' ? [] : walk(path.join(d, e.name))) : [path.join(d, e.name)]);
  const files = walk(dir).filter(f => /كلمات|password|passwd|secret\.txt|first-run/i.test(path.basename(f)) && !/\.(js|mjs|cjs|html|md|json)$/i.test(f));
  ok('مفيش ملف كلمات سر على القرص', files.length === 0, files.join(', '));

  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(DB);
  // تنصيبة قديمة: كلمة سر موجودة وعلامة الإعداد مش موجودة — ما تتحولش لشاشة إعداد بعد الترقية
  db.prepare("DELETE FROM app_settings WHERE k='owner_pw_set'").run();
  try { db2.close(); } catch {}
  await stop();
  await start();
  const st3 = await get('/api/setup/status');
  ok('تنصيبة قديمة فيها كلمة سر: مفيش إعادة تهيئة', JSON.parse(st3.text || '{}').needs_setup === false, st3.text);
  const legacyLogin = await post('/api/login', { username: 'owner', password: 'Owner-New-2026' });
  ok('تنصيبة قديمة: الدخول بكلمتها زي ما هو', legacyLogin.status === 200 && legacyLogin.body.ok === true, JSON.stringify(legacyLogin.body));
  await stop();
  await start();
  const db2 = new DatabaseSync(DB);
  const acts = db2.prepare("SELECT action FROM audit_log WHERE action IN ('setup_password','password_change','pin_change')").all().map(r => r.action);
  ok('سجل الإجراءات فيه الإعداد والتغيير', acts.includes('setup_password') && acts.includes('password_change') && acts.includes('pin_change'), acts.join(','));
  const row = db2.prepare("SELECT pass_hash FROM users WHERE username='owner'").get();
  ok('كلمة السر متخزنة مشفّرة مش نص', !!row && !String(row.pass_hash).includes('Owner-New-2026'), String(row && row.pass_hash).slice(0, 12));
  try { db.close(); } catch {}
} catch (e) {
  fail++; console.log('FAIL- خطأ غير متوقع:', e && e.message);
} finally {
  await stop();
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
}
console.log(`${pass} ناجح من ${pass + fail}`);
process.exit(fail ? 1 : 0);
