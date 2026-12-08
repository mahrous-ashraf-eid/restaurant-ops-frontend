// v2.30: التشغيل الحقيقي بيرفض يقوم على قاعدة فيها بيانات عرض، والقاعدة النضيفة بتقوم عادي.
// بيانات العرض بتتعرف بعلامة وحيدة: موردين seed بتليفونات 01000000001..3 (الشغل الحقيقي بيملا نفس الجداول).
// وكمان: «امسح البيانات التجريبية» لازم يشيل العلامة نفسها، وإلا البرنامج يفضل رافض يقوم للأبد.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wh-demo-'));
const DEMO_DB = path.join(dir, 'demo.db'), CLEAN_DB = path.join(dir, 'clean.db');
const OWNER_PW = 'owner-pass-9f3a1b';
const PW = { WH_PW_OWNER: OWNER_PW, WH_PW_AMIN: 'amin-pass-7c2d4e', WH_PW_WORKER1: 'worker-pass-5a6b7c', WH_PW_AUDITOR: 'auditor-pass-1d2e3f' };
let pass = 0, fail = 0;
const t = (m, ok, x) => { if (ok) { pass++; console.log('PASS', m); } else { fail++; console.log('FAIL', m, JSON.stringify(x === undefined ? '' : x).slice(0, 240)); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));

// بيقوم السيرفر ويرجّع {code, out} لما يقف (أو بعد المهلة لو فضل شغال)
const run = (dbPath, port, extra = {}, waitMs = 12000) => new Promise((resolve) => {
  const child = spawn(process.execPath, ['--no-warnings', 'server.js'], {
    cwd: ROOT, env: { ...process.env, ...PW, WH_DB: dbPath, PORT: String(port), WH_NO_AUTO_BACKUP: '1', ...extra }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  child.stdout.on('data', d => out += d); child.stderr.on('data', d => out += d);
  const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch {} }, waitMs);
  child.on('exit', code => { clearTimeout(timer); resolve({ code, out }); });
});

// بيقوم السيرفر ويفضل شغال، ويرجّع دالة تقفله
const up = async (dbPath, port, extra = {}) => {
  const child = spawn(process.execPath, ['--no-warnings', 'server.js'], {
    cwd: ROOT, env: { ...process.env, ...PW, WH_DB: dbPath, PORT: String(port), WH_NO_AUTO_BACKUP: '1', ...extra }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  child.stdout.on('data', d => out += d); child.stderr.on('data', d => out += d);
  for (let i = 0; i < 60; i++) { try { await fetch(`http://127.0.0.1:${port}/api/health`); break; } catch { await sleep(250); } }
  return { stop: () => { try { child.kill('SIGKILL'); } catch {} }, out: () => out };
};
const login = async (port) => {
  const r = await fetch(`http://127.0.0.1:${port}/api/login`, { method: 'POST', headers: { 'x-requested-with': 'warehouse-app', 'content-type': 'application/json' }, body: JSON.stringify({ username: 'owner', password: OWNER_PW }) });
  return (r.headers.get('set-cookie') || '').split(';')[0];
};
const call = (port, ck, p, body) => fetch(`http://127.0.0.1:${port}${p}`, { method: body ? 'POST' : 'GET', headers: { 'x-requested-with': 'warehouse-app', 'content-type': 'application/json', cookie: ck }, body: body ? JSON.stringify(body) : undefined });

// ١) قاعدة ديمو: تشغيل عادي (من غير production) بيزرع البيانات
await run(DEMO_DB, 4965, {}, 9000);
t('demo database was seeded', fs.existsSync(DEMO_DB));

// ٢) نفس القاعدة في الوضع الحقيقي: لازم ترفض
const refused = await run(DEMO_DB, 4966, { NODE_ENV: 'production' }, 12000);
t('real run refuses a demo database', refused.code === 1 && /مرفوض التشغيل في الوضع الحقيقي/.test(refused.out), refused.out.slice(0, 200));

// ٣) قاعدة نضيفة في الوضع الحقيقي: تقوم عادي (ومفيش بيانات عرض بتتزرع)
const started = await up(CLEAN_DB, 4967, { NODE_ENV: 'production' });
t('clean database boots in production', /warehouse app on 4967/.test(started.out()) && !/مرفوض/.test(started.out()), started.out().slice(0, 240));
started.stop();
await sleep(300);

// ٤) المسح بيشيل العلامة: بعد «امسح البيانات التجريبية» مفيش بيانات عرض، والتشغيل الحقيقي بقى بيقوم
const dev = await up(DEMO_DB, 4968, {});
const ck = await login(4968);
const before = await (await call(4968, ck, '/api/demo/status')).json();
const cleared = await (await call(4968, ck, '/api/demo/clear', { confirm: 'امسح البيانات التجريبية' })).json();
const after = await (await call(4968, ck, '/api/demo/status')).json();
t('demo flag is set before clearing', before.looks_like_demo === true, before);
t('clear removes the demo marker itself', cleared.ok === 1 && after.looks_like_demo === false, { cleared, after });
dev.stop();
await sleep(400);
const afterClear = await run(DEMO_DB, 4969, { NODE_ENV: 'production' }, 12000);
t('cleared database boots in production', /warehouse app on 4969/.test(afterClear.out) && !/مرفوض/.test(afterClear.out), afterClear.out.slice(0, 240));

fs.rmSync(dir, { recursive: true, force: true });
console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
