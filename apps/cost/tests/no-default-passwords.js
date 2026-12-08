// v0.1.25: مفيش كلمة سر ثابتة في الكود، ومفيش طباعة على الكونسول ولا ملف كلمات سر.
// أول تشغيل من غير COST_PASSWORD بيفتح شاشة الإعداد والمالك بيكتب كلمة السر بنفسه (بتتخزن هاش بس).
// demo1234 وstaff1234 ما بيدخلوش.
const { spawn } = require('child_process'); const fs = require('fs'), os = require('os'), path = require('path');
const PORT = 4966, B = 'http://127.0.0.1:' + PORT; let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? (pass++, console.log('PASS', n)) : (fail++, console.log('FAIL', n, x)); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PW = 'Owner-NoDefault-2026';
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ndp-')), env = { ...process.env, PORT: String(PORT), COST_DB: path.join(dir, 'c.db') };
  for (const k of ['COST_PASSWORD', 'STAFF_PASSWORD', 'OWNER_API_KEY', 'FH_KEY']) delete env[k];
  const out = { s: '' };
  const run = async fn => { const srv = spawn(process.execPath, ['--no-warnings', 'server.js'], { cwd: path.join(__dirname, '..', 'backend'), env, stdio: ['ignore', 'pipe', 'ignore'] }); out.s = ''; srv.stdout.on('data', d => { out.s += d; }); try { for (let i = 0; i < 160; i++) { try { await fetch(B + '/setup.html'); break; } catch { await sleep(300); } } await fn(); } finally { srv.kill(); await sleep(700); } };
  const login = async (u, p) => (await fetch(B + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ user: u, password: p }) })).status;
  const set = async (pw) => { const r = await fetch(B + '/api/setup/password', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: pw, confirm: pw }) }); return { status: r.status, text: await r.text() }; };
  await run(async () => {
    const st = await (await fetch(B + '/api/setup/status')).json();
    ok('أول تشغيل محتاج شاشة إعداد', st.needs_setup === true, JSON.stringify(st));
    ok('مفيش كلمة سر مطبوعة على الكونسول', !/كلمة سر المالك: /.test(out.s) && !out.s.includes(PW), out.s.slice(0, 300));
    ok('مفيش ملف كلمات سر على القرص', !fs.readdirSync(dir).some(x => /كلمات|password|passwd/i.test(x)));
    ok('demo1234 مرفوضة قبل الإعداد', (await login('owner', 'demo1234')) !== 200);
    const r = await set(PW);
    ok('الإعداد من الشاشة نجح', r.status === 200 && JSON.parse(r.text || '{}').ok === 1, r.text);
    ok('الرد ما فيهوش كلمة السر', !r.text.includes(PW));
    ok('demo1234 مرفوضة بعد الإعداد', (await login('owner', 'demo1234')) === 401);
    ok('staff1234 مرفوضة', (await login('staff1', 'staff1234')) === 401);
    ok('الدخول بكلمة السر اللي كتبها المالك شغال', (await login('owner', PW)) === 200);
  });
  await run(async () => { ok('بعد إعادة التشغيل نفس الكلمة شغالة', (await login('owner', PW)) === 200); });
  ok('إعادة التشغيل ما بتطبعش كلمات', !out.s.includes(PW) && !/كلمة سر المالك: /.test(out.s));
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(pass + ' ناجح من ' + (pass + fail)); process.exit(fail ? 1 : 0);
})();
