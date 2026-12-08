// v3.8: شاشة أول تشغيل — اختيار كلمة السر من الشاشة بدل الكونسول.
// بيفشل على v3.7 (مفيش /api/setup/* ولا setup.html، وكلمة السر كانت بتتطبع في الكونسول).
// بيغطي: الإعداد من نفس الجهاز بس، رفض أي طلب من الشبكة قبل التهيئة (fail closed)، التحقق،
// الدخول على طول من غير إعادة تشغيل، التزامن (واحد بس ينجح)، تغيير كلمة السر من الإعدادات،
// مفيش كلمة سر في الكونسول ولا ملف، وتنصيبة قديمة ما بتتعادش تهيئتها.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { fileURLToPath } from 'node:url';

const src = process.env.LEDGER_DIR || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'acc-setup-'));
const skip = /[\\/]node_modules[\\/]|[\\/]data[\\/].*\.db$|[\\/]backups[\\/]/;
fs.cpSync(src, dir, { recursive: true, filter: (s) => !skip.test(s) });
const PORT = 4971, B = 'http://127.0.0.1:' + PORT;
const lanIp = Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address)[0];
const L = lanIp ? 'http://' + lanIp + ':' + PORT : '';
const DB = path.join(dir, 'data', 'acc-setup-test.db');
fs.mkdirSync(path.dirname(DB), { recursive: true });
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { if (c) { pass++; console.log('ok  -', n); } else { fail++; console.log('FAIL-', n, x); } };

let out = '', srv = null;
const start = async () => {
  out = '';
  const env = { ...process.env, PORT: String(PORT), ACC_DB: DB, HOST: '0.0.0.0' };
  for (const k of ['ACC_OWNER_PASSWORD', 'ACC_FEED_KEY', 'ACC_ALLOW_DEMO']) delete env[k];
  srv = spawn(process.execPath, ['--no-warnings', path.join(dir, 'server.js')], { cwd: dir, env });
  srv.stdout.on('data', (d) => out += d);
  srv.stderr.on('data', (d) => out += d);
  for (let i = 0; i < 240; i++) {
    try { const r = await fetch(B + '/setup.html'); if (r.status) return; } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('السيرفر ما قامش: ' + out.slice(-600));
};
const stop = async () => { if (srv) { srv.kill('SIGTERM'); srv = null; await new Promise((r) => setTimeout(r, 1500)); } };
const post = async (p, body, cookie, base) => {
  const r = await fetch((base || B) + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'ledger', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
  let j = {}; try { j = await r.json(); } catch {}
  return { status: r.status, body: j, cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
};
const get = async (p, cookie, base) => {
  const r = await fetch((base || B) + p, { headers: cookie ? { cookie } : {}, redirect: 'manual' });
  let t = ''; try { t = await r.text(); } catch {}
  return { status: r.status, location: r.headers.get('location') || '', text: t };
};

const PW = 'Owner-Ledger-2026-ok';
try {
  await start();

  const st = await get('/api/setup/status');
  ok('أول تشغيل: الشاشة مطلوبة', st.status === 200 && JSON.parse(st.text || '{}').needs_setup === true, st.status + ' ' + st.text);

  if (L) {
    ok('من الشبكة قبل الإعداد: الحالة مرفوضة', (await get('/api/setup/status', '', L)).status === 403);
    ok('من الشبكة قبل الإعداد: شاشة الإعداد مرفوضة', (await get('/setup.html', '', L)).status === 403);
    ok('من الشبكة قبل الإعداد: مفيش حد يحط كلمة سر', (await post('/api/setup/password', { password: 'Hacker-2026-pass', confirm: 'Hacker-2026-pass' }, '', L)).status === 403);
    ok('من الشبكة قبل الإعداد: الدفتر مقفول', (await get('/', '', L)).status === 403);
  } else ok('من الشبكة قبل الإعداد: لقينا عنوان شبكة للاختبار', false, 'مفيش واجهة شبكة');

  const root = await get('/');
  ok('فتح الدفتر بيوّدي على شاشة الإعداد', root.status === 302 && /setup\.html/.test(root.location), root.status + ' ' + root.location);
  const page = await get('/setup.html');
  ok('صفحة الإعداد فيها كلمة السر والتأكيد', page.status === 200 && page.text.includes('اختار كلمة السر') && page.text.includes('تأكيد كلمة السر') && page.text.includes('حفظ ودخول'), page.status);
  ok('قبل الإعداد مفيش دخول على البيانات', (await get('/api/me')).status === 409);

  ok('كلمة سر قصيرة بتترفض', (await post('/api/setup/password', { password: '123', confirm: '123' })).status === 400);
  ok('تأكيد مش مطابق بيترفض', (await post('/api/setup/password', { password: PW, confirm: 'nope-nope' })).status === 400);
  ok('كلمة سر شهيرة بتترفض', (await post('/api/setup/password', { password: 'owner123', confirm: 'owner123' })).status === 400);

  const two = await Promise.all([
    post('/api/setup/password', { password: PW, confirm: PW }),
    post('/api/setup/password', { password: 'Other-Simultaneous-2026', confirm: 'Other-Simultaneous-2026' })
  ]);
  const codes = two.map((x) => x.status).sort();
  ok('اتنين في نفس اللحظة: واحد بس نجح', codes[0] === 200 && codes[1] === 409, JSON.stringify(codes));
  const good = two.find((x) => x.status === 200) || { body: {}, cookie: '' };
  ok('الحفظ نجح وطلع جلسة', good.body.ok === 1 && /^acc=/.test(good.cookie), JSON.stringify(good.body) + ' ' + good.cookie);
  const cookie = good.cookie;
  ok('كلمة السر بتاعة الطلب الخسران مش شغالة', (await post('/api/login', { username: 'owner', password: 'Other-Simultaneous-2026' })).status === 401);

  ok('دخل على طول بعد الحفظ من غير إعادة تشغيل', (await get('/api/me', cookie)).status === 200);
  ok('الإعداد التاني مرفوض', (await post('/api/setup/password', { password: 'Other-2026-pass', confirm: 'Other-2026-pass' })).status === 409);

  ok('تغيير كلمة السر بكلمة حالية غلط بيترفض', (await post('/api/owner-password', { old: 'wrong-one', new: 'Owner-New-2026' }, cookie)).status === 400);
  ok('تغيير كلمة السر من الإعدادات نجح', (await post('/api/owner-password', { old: PW, new: 'Owner-New-2026' }, cookie)).body.ok === 1);

  if (L) {
    ok('من الشبكة بعد الإعداد: صفحة الدخول مفتوحة', (await get('/', '', L)).status === 200);
    const nAuth = await post('/api/login', { username: 'owner', password: 'Owner-New-2026' }, '', L);
    ok('من الشبكة بعد الإعداد: الدخول شغال', nAuth.status === 200 && nAuth.body.ok === true, JSON.stringify(nAuth.body));
    ok('من الشبكة بعد الإعداد: مسار الإعداد قفل', (await get('/api/setup/status', '', L)).status === 403);
  }

  ok('مفيش كلمة سر مطبوعة في الكونسول', !out.includes(PW) && !out.includes('Owner-New-2026'), out.slice(0, 400));
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? (e.name === 'node_modules' ? [] : walk(path.join(d, e.name))) : [path.join(d, e.name)]);
  ok('مفيش ملف كلمات سر على القرص', walk(dir).filter((f) => /كلمات|password|passwd/i.test(path.basename(f)) && !/\.(js|mjs|cjs|html|md|json)$/i.test(f)).length === 0);

  await stop(); await start();
  ok('بعد الإعداد الشاشة مش مطلوبة', JSON.parse((await get('/api/setup/status')).text || '{}').needs_setup === false);
  ok('الدخول بكلمة السر الجديدة شغال', (await post('/api/login', { username: 'owner', password: 'Owner-New-2026' })).status === 200);
  ok('كلمة السر القديمة بقت مرفوضة', (await post('/api/login', { username: 'owner', password: PW })).status === 401);

  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(DB);
  db.prepare("DELETE FROM settings WHERE k='owner_pw_set'").run();
  try { db.close(); } catch (e) {}
  await stop(); await start();
  ok('تنصيبة قديمة فيها كلمة سر: مفيش إعادة تهيئة', JSON.parse((await get('/api/setup/status')).text || '{}').needs_setup === false);
  ok('تنصيبة قديمة: الدخول بكلمتها زي ما هو', (await post('/api/login', { username: 'owner', password: 'Owner-New-2026' })).status === 200);
} catch (e) {
  fail++; console.log('FAIL- خطأ غير متوقع:', e && e.message);
} finally {
  await stop();
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
}
console.log(`${pass} ناجح من ${pass + fail}`);
process.exit(fail ? 1 : 0);
