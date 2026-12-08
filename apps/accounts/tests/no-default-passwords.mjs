// v3.8: مفيش كلمة سر افتراضية ومفيش ملف كلمات سر. أول تشغيل: المالك بيكتب كلمة السر من شاشة الإعداد،
// بتتخزن هاش بس، ومفيش أي طباعة على الكونسول. على v3.7 الاختبار بيفشل (كانت بتتطبع على الكونسول).
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const root = process.env.LEDGER_DIR || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0; const ok = (n, c, x = '') => { c ? pass++ : (fail++, console.log('FAIL', n, x)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'anp-'));
const DB = path.join(dir, 'a.db'), PORT = 4942;
fs.mkdirSync(path.dirname(DB), { recursive: true });
const B = `http://127.0.0.1:${PORT}`;
const boot = () => {
  const env = { ...process.env, PORT: String(PORT), ACC_DB: DB, ACC_FEED_KEY: 'demo-np-key-0123456789abcdef' };
  delete env.ACC_OWNER_PASSWORD; delete env.ACC_ALLOW_DEMO;
  const out = [];
  const p = spawn(process.execPath, ['--no-warnings', 'server.js'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
  p.stdout.on('data', (d) => out.push(String(d)));
  p.stderr.on('data', (d) => out.push(String(d)));
  return { p, out };
};
const waitUp = async () => { for (let i = 0; i < 200; i++) { try { await fetch(B + '/setup.html'); return true; } catch { await sleep(200); } } return false; };
const login = async (pw) => (await fetch(B + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'owner', password: pw }) })).status;
const PW = 'Owner-NoDefault-2026';
try {
  // 1) أول تشغيل من غير ACC_OWNER_PASSWORD
  const a = boot(); ok('السيرفر قام', await waitUp());
  const text1 = a.out.join('');
  ok('مفيش كلمة سر مطبوعة على الكونسول', !/كلمة سر المالك/.test(text1) && !text1.includes(PW), text1.slice(0, 200));
  const st = await (await fetch(B + '/api/setup/status')).json();
  ok('أول تشغيل محتاج شاشة إعداد', st.needs_setup === true, JSON.stringify(st));
  ok('demo1234 مرفوضة', (await login('demo1234')) !== 200);
  const set = await fetch(B + '/api/setup/password', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PW, confirm: PW }) });
  ok('الإعداد من الشاشة نجح', set.status === 200, String(set.status));
  ok('كلمة السر اللي كتبها المالك بتفتح', (await login(PW)) === 200);
  const d1 = new DatabaseSync(DB, { readOnly: true });
  const row = d1.prepare("SELECT v FROM settings WHERE k='owner_pass_hash'").get();
  d1.close();
  ok('متخزنة هاش في القاعدة', !!row && row.v !== PW && String(row.v).includes(':'), row && String(row.v).slice(0, 12));
  a.p.kill(); await sleep(700);
  // 2) إعادة التشغيل: مفيش طباعة، ونفس الكلمة شغالة
  const b = boot(); ok('السيرفر قام تاني', await waitUp());
  const text2 = b.out.join('');
  ok('مفيش طباعة تانية للكلمة', !/كلمة سر المالك/.test(text2) && !text2.includes(PW), text2.slice(0, 200));
  ok('نفس الكلمة شغالة بعد إعادة التشغيل', (await login(PW)) === 200);
  b.p.kill(); await sleep(700);
  // 3) مفيش ملف كلمات سر في الشجرة ولا كلمة افتراضية في الكود
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.name === 'node_modules' ? [] : e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
  const bad = walk(root).filter((f) => /كلمات-السر|password.*\.txt$|pass.*\.txt$/i.test(path.basename(f)));
  ok('مفيش ملف كلمات سر في الشجرة', bad.length === 0, bad.join(','));
  const src = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
  ok('مفيش demo1234 في السيرفر', !src.includes('demo1234'));
  ok('مفيش كلمة سر ثابتة كقيمة افتراضية', !/process\.env\.ACC_OWNER_PASSWORD\s*\|\|\s*'/.test(src));
} finally { fs.rmSync(dir, { recursive: true, force: true }); }
console.log(pass + ' ناجح من ' + (pass + fail));
process.exit(fail ? 1 : 0);
