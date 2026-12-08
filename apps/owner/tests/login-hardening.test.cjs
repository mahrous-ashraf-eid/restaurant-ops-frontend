// Owner login hardening: cross-origin POST refused, failed-login limit shared across IPs and surviving a restart.
// Runs on a throwaway copy. usage: node tests/login-hardening.test.cjs   (copies the app to a temp dir, port 4931)
// ملاحظة: النسخة المؤقتة بتحتفظ بـ data/base.db (من غيره السيرفر مش بيقدر يهيّئ قاعدة) وتشيل owner.db و .secret والنسخ القديمة.
const { spawn } = require('child_process'), path = require('path'), os = require('os'), fs = require('fs');
const src = path.resolve(__dirname, '..'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'own-hard-'));
const skip = /[\\/]node_modules[\\/]|[\\/]data[\\/](owner\.db|\.secret|backups)/;
fs.cpSync(src, dir, { recursive: true, filter: s => !skip.test(s) });
let pass = 0, fail = 0; const ok = (n, c) => { c ? pass++ : (fail++, console.log('FAIL', n)); };
const up = async () => { try { const r = await fetch('http://127.0.0.1:4931/login.html'); return r.ok; } catch (e) { return false; } };
const start = () => new Promise(r => {
  const p = spawn('node', ['--no-warnings', 'server.js'], { cwd: dir, env: { ...process.env, PORT: '4931', OWNER_PASSWORD: 'owner123', OWNER_TRUST_PROXY: '1' }, stdio: 'ignore' });
  let n = 0;
  const t = setInterval(async () => { if (await up()) { clearInterval(t); r(p); } else if (++n > 90) { clearInterval(t); r(p); } }, 1000);
});
const login = (b, h = {}) => fetch('http://127.0.0.1:4931/api/login', { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify(b) }).then(r => r.status);
(async () => {
  let s = await start();
  ok('server is up', await up());
  ok('right password logs in', await login({ username: 'owner', password: 'owner123' }, { 'x-forwarded-for': '9.9.9.9' }) === 200);
  ok('cross-origin POST refused (403)', await login({ username: 'owner', password: 'owner123' }, { origin: 'http://evil.example', 'x-forwarded-for': '9.9.9.9' }) === 403);
  ok('same-origin POST allowed', await login({ username: 'owner', password: 'owner123' }, { origin: 'http://127.0.0.1:4931', 'x-forwarded-for': '9.9.9.9' }) === 200);
  for (let i = 0; i < 22; i++) await login({ username: 'owner', password: 'wrong' + i }, { 'x-forwarded-for': '10.1.' + i + '.1' });
  ok('locked after many failures from many IPs', await login({ username: 'owner', password: 'owner123' }, { 'x-forwarded-for': '10.7.7.7' }) === 429);
  s.kill(); await new Promise(r => setTimeout(r, 1200)); s = await start();
  ok('still locked after restart', await login({ username: 'owner', password: 'owner123' }, { 'x-forwarded-for': '10.8.8.8' }) === 429);
  s.kill(); await new Promise(r => setTimeout(r, 500)); fs.rmSync(dir, { recursive: true, force: true });
  console.log(pass + ' pass ' + fail + ' fail'); process.exit(fail ? 1 : 0);
})();
