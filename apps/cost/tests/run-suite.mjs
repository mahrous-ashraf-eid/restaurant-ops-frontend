// run-suite.mjs — يشغّل كل اختبارات تطبيق التكاليف كل واحد على قاعدة بيانات جديدة.
// Usage: node tests/run-suite.mjs [nameFilter]
// كل اختبار بياخد سيرفر خاص بيه على بورت 3003 وقاعدة مؤقتة في مجلد النظام، وبعد ما يخلص السيرفر بيتقفل.
// الاختبارات اللي بتفتح تطبيقاتها بنفسها (e2e-chain) بتتشغل من غير سيرفر.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const PORT = 3003;
const sleep = ms => new Promise(r => setTimeout(r, ms));

// كل الاختبارات اللي بتشتغل لوحدها على قاعدة جديدة
const SERVER_TESTS = [
  'contract-test.js', 'balance-test.js', 'backup-test.js', 'analytics-test.js',
  'abuse-test.js', 'recipe-copy-test.js', 'security-hardening.test.mjs',
  'account-test.js', 'perms-test.js', 'noauth-matrix-test.js', 'perm-confirm-test.js',
  'lock-test.js', 'day-boundary.js', 'waste-event-test.js', 'dayclose-test.js', 'events-test.js',
  'restock-test.js', 'modifier-test.js', 'packfee-test.js', 'attdedupe-test.js',
  'attendance-test.js', 'hr-labor-test.js', 'labor-contract-test.js', 'map-test.js',
  'branchsku-test.js', 'targets-test.js', 'trace-test.js', 'ratio-test.js',
  'variance-api-test.js', 'forecast-api-test.js', 'alerts-test.js', 'price-alert-setting-test.cjs',
  'assistant-test.js', 'cancel-test.js', 'reject-test.js', 'v12-test.js', 'round2-test.js',
  'branch-stock-scope.js', 'branch-isolation-accountant.js', 'redteam-cost.js', 'stocktake-close.js', 'temp-access-test.js', 'temp-access-limit-test.js', 'ui-cairo-day.js', 'cogs-reversal-test.js', 'feed-screen-test.cjs', 'features-registry-test.cjs'
];
// اختبارات بتفتح التطبيقات بتاعتها بنفسها (مش محتاجة سيرفر من هنا)
const STANDALONE = ['cairo-boundary-attendance-month.js', 'e2e-chain-test.js', 'link-pairing.test.mjs', 'cairo-day-sales-boundary.js', 'no-builtin-keys.js','no-default-passwords.js','setup-screen.test.mjs','demo-data-guard.js'];
// إعدادات إضافية لاختبار معيّن
const EXTRA_ENV = { 'lock-test.js': { LOCK_N: '3' } };

const filter = process.argv[2] || '';
const tests = [...SERVER_TESTS, ...STANDALONE].filter(t => t.includes(filter));

async function freePort() {
  for (let i = 0; i < 40; i++) {
    try { await fetch('http://127.0.0.1:' + PORT + '/'); } catch { return; }
    await sleep(200);
  }
}

function run(file, args, env, timeoutMs) {
  return new Promise(resolve => {
    const p = spawn(process.execPath, ['--no-warnings', ...args], { cwd: ROOT, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.on('data', d => { out += d; });
    p.stderr.on('data', d => { out += d; });
    const timer = setTimeout(() => { try { p.kill('SIGKILL'); } catch {} }, timeoutMs);
    p.on('exit', code => { clearTimeout(timer); resolve({ code, out }); });
  });
}

const results = [];
for (const t of tests) {
  const file = path.join(HERE, t);
  if (!fs.existsSync(file)) { results.push({ t, ok: false, note: 'ملف الاختبار مش موجود' }); continue; }
  const db = path.join(os.tmpdir(), 'cost-suite-' + process.pid + '-' + t.replace(/\W/g, '_') + '.db');
  for (const s of ['', '-wal', '-shm']) { try { fs.rmSync(db + s, { force: true }); } catch {} }
  const baseEnv = { COST_DB: db, PORT: String(PORT), COST_PASSWORD: 'demo1234', STAFF_PASSWORD: 'staff1234', OWNER_API_KEY: 'demo-owner-key', FH_KEY: 'demo-fh-key', ...(EXTRA_ENV[t] || {}) };
  let server = null, res;
  if (!STANDALONE.includes(t)) {
    await freePort();
    server = spawn(process.execPath, ['--no-warnings', 'backend/server.js'], { cwd: ROOT, env: { ...process.env, ...baseEnv }, stdio: ['ignore', 'pipe', 'pipe'] });
    server.stdout.on('data', () => {});
    server.stderr.on('data', () => {});
    // استنى لحد ما السيرفر يرد
    let up = false;
    for (let i = 0; i < 60; i++) { try { await fetch('http://127.0.0.1:' + PORT + '/'); up = true; break; } catch { await sleep(200); } }
    if (!up) { try { server.kill('SIGKILL'); } catch {} results.push({ t, ok: false, note: 'السيرفر ما قامش' }); continue; }
  }
  res = await run(t, [file], baseEnv, 120000);
  if (server) { try { server.kill('SIGKILL'); } catch {} }
  await sleep(300);
  if (res.code === 3 && /^SKIP/m.test(res.out)) { // اختبار متخطّى بسبب تطبيق/مسار مش موجود على الجهاز
    const why = (res.out.match(/^SKIP.*$/m) || [''])[0].slice(0, 140);
    results.push({ t, ok: true, skip: true, note: why });
    console.log('skip ' + t + '  — ' + why);
    for (const s of ['', '-wal', '-shm']) { try { fs.rmSync(db + s, { force: true }); } catch {} }
    continue;
  }
  const fails = (res.out.match(/^FAIL/gm) || []).length;
  const bad = res.code !== 0 || fails > 0 || /FAILURES|FAILED/.test(res.out);
  const firstFail = (res.out.match(/^(FAIL.*|Error.*)$/m) || [''])[0].slice(0, 110);
  results.push({ t, ok: !bad, note: firstFail });
  console.log((bad ? 'FAIL ' : 'ok   ') + t + (bad && firstFail ? '  — ' + firstFail : ''));
  for (const s of ['', '-wal', '-shm']) { try { fs.rmSync(db + s, { force: true }); } catch {} }
}

const bad = results.filter(r => !r.ok), skipped = results.filter(r => r.skip), ran = results.length - skipped.length;
console.log('\n' + (ran - bad.length) + ' ناجح، ' + skipped.length + ' متخطّى (SKIP) من ' + results.length + ' اختبار');
if (skipped.length) console.log('متخطّى: ' + skipped.map(s => s.t + ' (' + (s.note || '').replace(/^SKIP\s*/, '').slice(0, 90) + ')').join(', '));
if (bad.length) { console.log('فشل: ' + bad.map(b => b.t).join(', ')); process.exit(1); }
