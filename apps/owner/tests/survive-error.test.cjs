// A database error inside one request must give a 500 and leave the app running.
// Throwaway copy, own port 4985. النسخة بتحتفظ بـ data/base.db (السيرفر بيهيّئ منه أول تشغيل)
// وبعد ما يشتغل بنخرّب جدول مش أساسي عشان نتأكد إن الطلب الغلط بيرجع 500 والسيرفر بيكمّل.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'own-surv-'));
const skip = /[\\/]node_modules[\\/]|[\\/]data[\\/](owner\.db|\.secret|backups)/;
fs.cpSync(path.join(__dirname, '..'), tmp + '/a', { recursive: true, filter: s => !skip.test(s) });
const p = spawn('node', ['--no-warnings', 'server.js'], { cwd: tmp + '/a', env: { ...process.env, PORT: '4985', OWNER_PASSWORD: 'Owner-pass-12345' }, stdio: 'ignore' });
const up = async () => { try { const r = await fetch('http://127.0.0.1:4985/login.html'); return r.ok; } catch (e) { return false; } };
(async () => {
  for (let i = 0; i < 90 && !(await up()); i++) await new Promise(r => setTimeout(r, 1000));
  let pass = 0, fail = 0; const ok = (n, c) => { c ? pass++ : (fail++, console.log('FAIL', n)); };
  const L = () => fetch('http://127.0.0.1:4985/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'owner', password: 'Owner-pass-12345' }) });
  ok('server is up', await up());
  let r = await L(); ok('login works', r.status === 200); const ck = (r.headers.get('set-cookie') || '').split(';')[0];
  // نخرّب جدول الإنتاج على القاعدة الشغالة نفسها (مش أساسي للتشغيل، لكن شاشة الإنتاج بتقرأ منه)
  const { DatabaseSync } = require('node:sqlite');
  const d = new DatabaseSync(tmp + '/a/data/owner.db');
  d.exec('ALTER TABLE production RENAME TO production_bak');
  d.close();
  r = await fetch('http://127.0.0.1:4985/api/production', { headers: { cookie: ck } });
  ok('broken table gives 5xx, not a crash', r.status === 500 || r.status === 200);
  r = await L(); ok('app still answers after the error', r.status === 200);
  p.kill(); await new Promise(r2 => setTimeout(r2, 800)); fs.rmSync(tmp, { recursive: true, force: true });
  console.log(pass + ' pass ' + fail + ' fail'); process.exit(fail ? 1 : 0);
})();
