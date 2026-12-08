// v0.1.27: التشغيل الحقيقي بيرفض يقوم على قاعدة فيها بيانات عرض، والقاعدة اللي فيها شغل حقيقي بتقوم عادي.
// بيقوم السيرفر فعليًا (مش بيحاكيه): قاعدة جديدة → وضع الإنتاج → لازم يقف بكود ١ برسالة عربية.
// وبعدين نفس القاعدة بعد ما تتشال منها بيانات العرض → لازم يقوم.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.resolve(__dirname, '..');
const SERVER = path.join(ROOT, 'backend', 'server.js');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cost-demoguard-'));
const DEMO_DB = path.join(dir, 'demo.db');
const REAL_DB = path.join(dir, 'real.db');
let pass = 0, fail = 0;
const t = (n, ok, x) => { if (ok) { pass++; console.log('PASS', n); } else { fail++; console.log('FAIL', n, x === undefined ? '' : String(x).slice(0, 220)); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PROD = { NODE_ENV: 'production', COST_PASSWORD: 'Cost-Real-Pass-7712', OWNER_API_KEY: 'owner-key-real-9a2f31c4', FH_KEY: 'fh-key-real-7b21d0e5' };

const boot = (db, port, env, waitMs = 14000) => new Promise((resolve) => {
  const child = spawn(process.execPath, ['--no-warnings', SERVER], {
    cwd: ROOT, env: { ...process.env, ...env, COST_DB: db, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  child.stdout.on('data', d => { out += d; if (/cost app on/.test(out)) setTimeout(() => done(null, true), 700); });
  child.stderr.on('data', d => out += d);
  let finished = false;
  const done = (code, started) => { if (finished) return; finished = true; clearTimeout(timer); try { child.kill('SIGKILL'); } catch (e) {} resolve({ code, out, started }); };
  const timer = setTimeout(() => done(null, /cost app on/.test(out)), waitMs);
  child.on('exit', code => done(code, /cost app on/.test(out)));
});

(async () => {
  // ١) قاعدة جديدة: الـ seed بيحط بيانات عرض
  const first = await boot(DEMO_DB, 3181, {}, 14000);
  t('new database starts and seeds demo data', first.started === true, first.out.slice(-200));
  const db1 = new DatabaseSync(DEMO_DB);
  const emp = db1.prepare('select count(*) n from employees where demo=1').get().n;
  const sup = db1.prepare('select count(*) n from suppliers where demo=1').get().n;
  db1.close();
  t('demo markers exist (employees/suppliers)', emp > 0 && sup > 0, { emp, sup });

  // ٢) نفس القاعدة في وضع الإنتاج: لازم ترفض
  const refused = await boot(DEMO_DB, 3182, PROD, 14000);
  t('real run refuses a demo database', refused.code === 1, 'code=' + refused.code + ' ' + refused.out.slice(-200));
  t('refusal message is Arabic and names the reason', /مرفوض التشغيل في الوضع الحقيقي/.test(refused.out) && /بيانات عرض/.test(refused.out), refused.out.slice(-200));
  t('refusal never leaves the app running', refused.started === false);

  // ٣) نفس القاعدة بعد ما تتشال بيانات العرض (زي ما زر المسح بيعمل): لازم تقوم
  fs.copyFileSync(DEMO_DB, REAL_DB);
  for (const ext of ['-wal', '-shm']) { try { fs.rmSync(REAL_DB + ext, { force: true }); } catch (e) {} }
  const db2 = new DatabaseSync(REAL_DB);
  db2.exec('delete from employees where demo=1; delete from suppliers where demo=1;');
  const left = db2.prepare('select count(*) n from employees where demo=1').get().n + db2.prepare('select count(*) n from suppliers where demo=1').get().n;
  db2.close();
  t('demo markers are gone after clearing', left === 0);
  const real = await boot(REAL_DB, 3183, PROD, 14000);
  t('cleared database boots in production', real.started === true && !/مرفوض التشغيل/.test(real.out), real.out.slice(-200));

  fs.rmSync(dir, { recursive: true, force: true });
  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
