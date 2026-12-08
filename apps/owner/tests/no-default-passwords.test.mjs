// v2.28: مفيش كلمة سر أو PIN ثابت في الكود، ومفيش طباعة على الكونسول ولا ملف كلمات سر.
// أول تشغيل من غير OWNER_PASSWORD بيفتح شاشة الإعداد والمالك بيكتب كلمة السر بنفسه (بتتخزن هاش بس).
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0; const ok = (n, c, x = '') => { c ? pass++ : (fail++, console.log('FAIL', n, x)); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'own-ndp-')), PORT = 4972, B = 'http://127.0.0.1:' + PORT;
const env = { ...process.env, PORT: String(PORT), OWNER_DB: path.join(dir, 'o.db') }; for (const k of ['OWNER_PASSWORD', 'OWNER_PIN', 'OWNER_API_KEY']) delete env[k];
const out = { s: '' };
const run = async fn => { const srv = spawn(process.execPath, ['--no-warnings', 'server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'ignore'] }); out.s = ''; srv.stdout.on('data', d => { out.s += d; }); try { for (let i = 0; i < 200; i++) { try { if ((await fetch(B + '/setup.html')).ok) break; } catch {} await sleep(300); } await fn(); } finally { srv.kill(); await sleep(600); } };
const login = async (u, p) => (await fetch(B + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: u, password: p }) }));
const PW = 'Owner-NoDefault-2026';
await run(async () => {
  ok('owner123 مرفوضة', (await login('owner', 'owner123')).status !== 200);
  ok('مفيش كلمة سر مطبوعة على الكونسول', !/المالك: /.test(out.s) && !out.s.includes(PW), out.s.slice(0, 200));
  ok('مفيش ملف كلمات سر على القرص', !fs.readdirSync(dir).some(x => /كلمات|password|passwd/i.test(x)));
  const st = await (await fetch(B + '/api/setup/status')).json();
  ok('أول تشغيل محتاج شاشة إعداد', st.needs_setup === true, JSON.stringify(st));
  ok('الدخول قبل الإعداد مرفوض', (await login('owner', '')).status !== 200);
  const set = await fetch(B + '/api/setup/password', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PW, confirm: PW }) });
  const setTxt = await set.text();
  ok('الإعداد من الشاشة نجح', set.status === 200 && JSON.parse(setTxt || '{}').ok === true, setTxt);
  ok('الرد ما فيهوش كلمة السر', !setTxt.includes(PW));
  const r = await login('owner', PW); const txt = await r.text();
  ok('الدخول بكلمة السر اللي كتبها المالك شغال', r.status === 200 && JSON.parse(txt || '{}').ok === true, txt);
  ok('رد الدخول ما فيهوش كلمة السر', !txt.includes(PW));
});
out.s = '';
await run(async () => { ok('بعد إعادة التشغيل نفس الكلمة شغالة', (await login('owner', PW)).status === 200); });
ok('إعادة التشغيل ما بتطبعش كلمات', !/المالك: /.test(out.s) && !out.s.includes(PW));
fs.rmSync(dir, { recursive: true, force: true });
console.log(pass + ' ناجح من ' + (pass + fail)); process.exit(fail ? 1 : 0);
