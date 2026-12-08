// 60 failed logins in 15 minutes (any IP) block further logins, also after a restart. Runs against a throwaway DB, port 4812.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const db = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'acc-lg-')), 't.db');
let pass = 0, fail = 0; const ok = (n, c) => { c ? pass++ : (fail++, console.log('FAIL', n)); };
const start = () => new Promise(r => { const p = spawn('node', ['--no-warnings', 'server.js'], { cwd: path.resolve(__dirname, '..'), env: { ...process.env, PORT: '4812', ACC_DB: db, ACC_OWNER_PASSWORD: 'acc-test-pass-1' }, stdio: 'ignore' }); setTimeout(() => r(p), 2000); });
const login = (pw) => fetch('http://127.0.0.1:4812/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'owner', password: pw }) }).then(r => r.status);
(async () => {
  let s = await start(); let last = 0;
  for (let i = 0; i < 70; i++) { /* a new process every 7 attempts resets the per-IP map, the DB count must still stop it */ if (i && i % 7 === 0) { s.kill(); await new Promise(r => setTimeout(r, 300)); s = await start(); } last = await login('wrong' + i); }
  ok('guessing is stopped (429) even when the process restarts', last === 429);
  s.kill(); fs.rmSync(path.dirname(db), { recursive: true, force: true });
  console.log(pass + ' pass ' + fail + ' fail'); process.exit(fail ? 1 : 0);
})();
