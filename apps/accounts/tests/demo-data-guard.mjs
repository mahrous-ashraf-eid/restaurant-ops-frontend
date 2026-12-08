// v3.10: التشغيل الحقيقي بيرفض يقوم على قاعدة فيها بيانات عرض، والقاعدة النضيفة بتقوم عادي.
// الاختبار بيقوم السيرفر فعليًا (مش بيحاكيه): بيولّد قاعدة ديمو بالـ seed، وبيشغّل السيرفر عليها
// في وضع الإنتاج وبيتأكد إنه بيقف بكود ١ برسالة عربية، وبعدين على قاعدة نضيفة وبيتأكد إنه بيقوم.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const SERVER = path.join(ROOT, 'server.js');
const SEED = path.join(ROOT, 'scripts', 'seed-demo.js');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'acc-demoguard-'));
const DEMO_DB = path.join(dir, 'demo.db');
const CLEAN_DB = path.join(dir, 'clean.db');
const PROD = { NODE_ENV: 'production', ACC_OWNER_PASSWORD: 'Acc-Real-Pass-4417', ACC_FEED_KEY: 'acc-feed-key-real-3c81' };
let pass = 0, fail = 0;
const t = (n, ok, x) => { if (ok) { pass++; console.log('PASS', n); } else { fail++; console.log('FAIL', n, x === undefined ? '' : String(x).slice(0, 240)); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));

const boot = (db, port, env, waitMs = 15000) => new Promise((resolve) => {
  const child = spawn(process.execPath, ['--no-warnings', SERVER], {
    cwd: ROOT, env: { ...process.env, ...env, ACC_DB: db, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '', finished = false;
  const done = (code, started) => { if (finished) return; finished = true; clearTimeout(timer); try { child.kill('SIGKILL'); } catch (e) {} resolve({ code, out, started }); };
  child.stdout.on('data', d => { out += d; if (/Nour El Bahr ledger on/.test(out)) setTimeout(() => done(null, true), 700); });
  child.stderr.on('data', d => out += d);
  const timer = setTimeout(() => done(null, /Nour El Bahr ledger on/.test(out)), waitMs);
  child.on('exit', code => done(code, /Nour El Bahr ledger on/.test(out)));
});

// ١) قاعدة عرض: الـ seed بيحط دفتر الديمو (من غير إنتاج)
const sd = spawnSync(process.execPath, [SEED], { cwd: ROOT, env: { ...process.env, ACC_DB: DEMO_DB }, encoding: 'utf8', timeout: 120000 });
t('demo seed runs in dev mode', sd.status === 0, (sd.stderr || sd.stdout || '').slice(-200));
t('demo database file exists', fs.existsSync(DEMO_DB));

// ٢) نفس القاعدة في وضع الإنتاج: لازم ترفض
const refused = await boot(DEMO_DB, 4291, PROD, 15000);
t('real run refuses a demo database', refused.code === 1, 'code=' + refused.code + ' ' + refused.out.slice(-200));
t('refusal message is Arabic', /مرفوض التشغيل في الوضع الحقيقي/.test(refused.out) && /بيانات عرض/.test(refused.out), refused.out.slice(-200));
t('refusal never leaves the app running', refused.started === false);

// ٣) الـ seed نفسه بيرفض يشتغل في وضع الإنتاج
const seedProd = spawnSync(process.execPath, [SEED], { cwd: ROOT, env: { ...process.env, ...PROD, ACC_DB: path.join(dir, 'never.db') }, encoding: 'utf8', timeout: 60000 });
t('demo seed refuses to run in production', seedProd.status === 1 && !fs.existsSync(path.join(dir, 'never.db')), 'status=' + seedProd.status);

// ٤) قاعدة نضيفة (سكيما بس، من غير ديمو): لازم تقوم في وضع الإنتاج
const mk = spawnSync(process.execPath, ['-e', "require(process.argv[1]).openDb(process.argv[2]).close()", SERVER, CLEAN_DB], { cwd: ROOT, encoding: 'utf8', timeout: 60000 });
t('clean database was created', mk.status === 0 && fs.existsSync(CLEAN_DB), (mk.stderr || '').slice(-200));
const clean = await boot(CLEAN_DB, 4292, PROD, 15000);
t('clean database boots in production', clean.started === true && !/مرفوض التشغيل/.test(clean.out), clean.out.slice(-200));

fs.rmSync(dir, { recursive: true, force: true });
console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
