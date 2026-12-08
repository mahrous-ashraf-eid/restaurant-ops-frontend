// run-suite.mjs — يشغّل كل اختبارات تطبيق المخزن، كل واحد على قاعدة جديدة وسيرفر خاص بيه.
// Usage: node tests/run-suite.mjs [nameFilter]
// الاختبارات اللي محتاجة تطبيق تاني (الحسابات على 4697/4695) بتتخطّى بوضوح: «SKIP» + سببها.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const sleep = ms => new Promise(r => setTimeout(r, ms));

// كل اختبار: [الملف, البورت] — null يعني الاختبار بيقوم سيرفره بنفسه
const TESTS = [
  ['branch-scope.mjs', 4691], ['branch-write-scope.mjs', 4691], ['temp-access.mjs', 4691],
  ['fefo-verify.mjs', 4691], ['item-edit.mjs', 4691],
  ['transfer.mjs', 4693], ['transfer-price.mjs', 4694], ['transfer-partial.mjs', 4696],
  ['supplier-credit.mjs', 4696], ['load-test.mjs', 4696],
  ['dayclose-test.mjs', 4698], ['roles-matrix.mjs', 4699], ['redteam-warehouse.mjs', 4690],
  ['test.js', null], ['day-boundary.mjs', null], ['day-boundary-local.mjs', null], ['day-boundary-today-totals.mjs', null], ['temp-access-limit.mjs', null], ['valuation-setting.mjs', null], ['settings-isolation.mjs', null], ['reorder.mjs', null, 1], ['restore-roundtrip.mjs', null, 1],
  ['accounting-feed.test.cjs', null, 1], ['security-hardening.test.mjs', null, 1], ['mobile-header.test.mjs', null, 1], ['nav-icons.test.mjs', null, 1], ['features-registry.test.mjs', null, 1], ['link-pairing.mjs', null], ['demo-data-guard.mjs', null]
];
// الاختبارات اللي بتشتغل بـnode:test بتتشغّل بـ--test عشان تطلع «# pass N» ويتعدّ صح
const ENV = {
  WH_PW_OWNER: 'Owner-pass-12345', WH_PW_AMIN: 'Amin-pass-12345',
  WH_PW_WORKER1: 'Work-pass-12345', WH_PW_AUDITOR: 'Audit-pass-12345',
  TEMP_ACCESS_KEY: 'Temp-key-0123456789'
};
const filter = process.argv[2] || '';
const tests = TESTS.filter(([t]) => t.includes(filter));

const free = async port => { for (let i = 0; i < 40; i++) { try { await fetch('http://127.0.0.1:' + port + '/'); } catch { return true; } await sleep(200); } return false; };
const run = (args, env, timeoutMs) => new Promise(resolve => {
  const p = spawn(process.execPath, ['--no-warnings', ...args], { cwd: ROOT, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; });
  const timer = setTimeout(() => { try { p.kill('SIGKILL'); } catch {} }, timeoutMs);
  p.on('exit', code => { clearTimeout(timer); resolve({ code, out }); });
});

let pass = 0, fail = 0, skipped = 0;
const problems = [];
for (const [t, port, nodeTest] of tests) {
  const file = path.join(HERE, t);
  if (!fs.existsSync(file)) { fail++; problems.push(t + ' (ملف مش موجود)'); console.log('FAIL  ' + t + ' — الملف مش موجود'); continue; }
  const db = path.join(os.tmpdir(), 'wh-suite-' + process.pid + '-' + t.replace(/\W/g, '_') + '.db');
  for (const s of ['', '-wal', '-shm']) { try { fs.rmSync(db + s, { force: true }); } catch {} }
  const env = { ...ENV, WH_DB: db, ...(port ? { PORT: String(port) } : {}) };
  let server = null;
  if (port) {
    if (!(await free(port))) { fail++; problems.push(t + ' (البورت ' + port + ' مشغول)'); console.log('FAIL  ' + t + ' — البورت ' + port + ' مشغول'); continue; }
    server = spawn(process.execPath, ['--no-warnings', 'server.js'], { cwd: ROOT, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    server.stdout.on('data', () => {}); server.stderr.on('data', () => {});
    let up = false;
    for (let i = 0; i < 60; i++) { try { await fetch('http://127.0.0.1:' + port + '/api/health'); up = true; break; } catch { await sleep(250); } }
    if (!up) { try { server.kill('SIGKILL'); } catch {} fail++; problems.push(t + ' (السيرفر ما قامش)'); console.log('FAIL  ' + t + ' — السيرفر ما قامش'); continue; }
  }
  const res = await run([...(nodeTest ? ['--test'] : []), file], env, 180000);
  if (server) { try { server.kill('SIGKILL'); } catch {} }
  for (const s of ['', '-wal', '-shm']) { try { fs.rmSync(db + s, { force: true }); } catch {} }
  const skipLine = (res.out.match(/^SKIP.*$/m) || [''])[0];
  if (res.code === 3 && skipLine) { skipped++; console.log('skip  ' + t + '  — ' + skipLine.replace(/^SKIP\s*/, '').slice(0, 110)); continue; }
  const f = (res.out.match(/^FAIL/gm) || []).length, p = (res.out.match(/^PASS/gm) || []).length;
  const summary = (res.out.match(/[0-9]+ passed, [0-9]+ failed|[0-9]+\/[0-9]+|ALL PASS(ED)?|FAILED [0-9]+|[0-9]+ holes of [0-9]+/g) || []).pop() || '';
  const n = t => Number((t.match(/^([0-9]+)/) || [])[1] || 0);
  let tp = p, tf = f;
  if (/passed,/.test(summary)) { tp = n(summary); tf = Number((summary.match(/,\s*([0-9]+) failed/) || [])[1] || 0); }
  else if (/^\d+\/\d+$/.test(summary)) { tp = n(summary); tf = Number(summary.split('/')[1]) - tp; }
  else if (/holes of/.test(summary)) { const h = n(summary), tot = Number((summary.match(/of\s*([0-9]+)/) || [])[1] || 0); tp = tot - h; tf = h; }
  else if (/^FAILED/.test(summary)) { tf = n(summary); }
  else if (/ALL PASS/.test(summary)) { tf = 0; }
  const nt = res.out.match(/^# pass (\d+)/m), ntf = res.out.match(/^# fail (\d+)/m);
  if (nt) { tp = Number(nt[1]); tf = Number((ntf || [])[1] || 0); }
  pass += tp; fail += tf;
  if (tp === 0 && tf === 0) { skipped++; console.log('skip  ' + t + '  — مفيش أي تأكيدات مقروءة من مخرج الاختبار، مش محسوب ناجح'); continue; }
  const ok = res.code === 0 && tf === 0 && !/FAILURES|FAILED/.test(res.out.replace(/0 failed/g, ''));
  if (!ok) problems.push(t);
  console.log((ok ? 'ok    ' : 'FAIL  ') + t + ' — ' + tp + ' ناجح' + (tf ? ' / ' + tf + ' فاشل' : ''));
  if (!ok) console.log((res.out.match(/^(FAIL.*|Error.*)$/m) || [''])[0].slice(0, 140));
}
console.log('\n' + pass + ' ناجح، ' + fail + ' فاشل، ' + skipped + ' متخطّى (SKIP) من ' + tests.length + ' اختبار');
if (problems.length) { console.log('فشل: ' + problems.join(', ')); process.exit(1); }
