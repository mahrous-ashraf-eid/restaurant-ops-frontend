// v2.29: التشغيل الحقيقي بيرفض يقوم على قاعدة فيها بيانات عرض، والقاعدة اللي فيها بيانات شغل حقيقية بتقوم عادي.
// الاختبار بيقوم السيرفر فعليًا (مش بيحاكيه): بيولّد قاعدة عرض بالـ seed، ويشغّل السيرفر عليها في وضع الإنتاج،
// وبيتأكد إنه بيقف بكود ١ برسالة عربية. وبعدين بيعلّم نفس القاعدة كبيانات شغل حقيقي وبيتأكد إنه بيقوم.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const APP = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const SEED = path.join(APP, 'seed.js');
const SERVER = path.join(APP, 'server.js');
const { inspect } = require(path.join(APP, 'db-health.js'));

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fh-demoguard-'));
const DEMO_DB = path.join(dir, 'demo.db');
const REAL_DB = path.join(dir, 'real.db');
const PROD_ENV = {
  NODE_ENV: 'production',
  OWNER_PASSWORD: 'Owner-Real-Pass-9381',
  OWNER_PIN: '7391',
  OWNER_API_KEY: 'fh-key-real-5f21c9ab7d',
  DEMO_REFRESH: '0',
};

// السيرفر بيقوم ويفضل شغال لحد المهلة؛ بنرجّع اللي طبع والكود (لو وقف) وبنقفله إحنا
const boot = (db, port, env, waitMs = 15000) => new Promise((resolve) => {
  const child = spawn(process.execPath, [SERVER], {
    cwd: APP, env: { ...process.env, ...env, OWNER_DB: db, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  child.stdout.on('data', d => { out += d; if (!done && /owner app on/.test(out)) setTimeout(() => finish(null, true), 600); });
  child.stderr.on('data', d => out += d);
  let done = false;
  const finish = (code, started) => { if (done) return; done = true; clearTimeout(timer); try { child.kill('SIGKILL'); } catch (e) {} resolve({ code, out, started }); };
  const timer = setTimeout(() => finish(null, /owner app on/.test(out)), waitMs);
  child.on('exit', code => finish(code, /owner app on/.test(out)));
});

test('قاعدة العرض بتتولّد معلّمة ديمو', () => {
  const r = spawnSync(process.execPath, [SEED], { cwd: APP, env: { ...process.env, OWNER_DB: DEMO_DB }, encoding: 'utf8', timeout: 240000 });
  assert.equal(r.status, 0, 'الـ seed فشل: ' + (r.stderr || '').slice(-300));
  const st = inspect(DEMO_DB);
  assert.equal(st.state, 'ready');
  assert.equal(st.demo, true, 'قاعدة الـ seed لازم تكون معلّمة ديمو');
});

test('التشغيل الحقيقي بيرفض يقوم على قاعدة العرض', async () => {
  const r = await boot(DEMO_DB, 8471, PROD_ENV);
  assert.equal(r.code, 1, 'لازم يقف بكود ١، لكن طلع: ' + r.out.slice(-300));
  assert.match(r.out, /مرفوض التشغيل في الوضع الحقيقي/, 'لازم رسالة عربية واضحة');
  assert.equal(r.started, false, 'مينفعش يفضل شغال');
});

test('القاعدة اللي فيها بيانات شغل حقيقية بتقوم في وضع الإنتاج', async () => {
  // نفس القاعدة بس من غير علامة الديمو (زي ما بتحصل أول ما المالك يعدّل حاجة بجد)
  fs.copyFileSync(DEMO_DB, REAL_DB);
  for (const ext of ['-wal', '-shm']) { try { fs.rmSync(REAL_DB + ext, { force: true }); } catch (e) {} }
  const d = new DatabaseSync(REAL_DB);
  d.prepare("INSERT INTO app_meta(key,value) VALUES('demo','0') ON CONFLICT(key) DO UPDATE SET value='0'").run();
  d.prepare("INSERT INTO app_meta(key,value) VALUES('user_data','1') ON CONFLICT(key) DO UPDATE SET value='1'").run();
  d.close();
  const st = inspect(REAL_DB);
  assert.equal(st.demo, false, 'العلامة اتشالت');
  const r = await boot(REAL_DB, 8472, PROD_ENV, 12000);
  assert.equal(r.started, true, 'لازم يقوم ويسمع، لكن طلع: ' + r.out.slice(-300));
  assert.doesNotMatch(r.out, /مرفوض التشغيل/, 'مفيش رفض لقاعدة حقيقية');
});

test('رسالة الرفض بتذكر إن القاعدة فيها بيانات عرض وإن الحل إدخال البيانات الحقيقية', async () => {
  const r = await boot(DEMO_DB, 8473, PROD_ENV);
  assert.match(r.out, /بيانات عرض/, 'الرسالة بتقول السبب');
  assert.match(r.out, /بياناتك الحقيقية/, 'الرسالة بتقول الحل');
});
