// v3.2: login lock and session length are settings for top management (floors in code). Throwaway DB, port 4815.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const db = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'acc-ss-')), 't.db');
let pass = 0, fail = 0; const ok = (n, c) => { c ? pass++ : (fail++, console.log('FAIL', n)); };
const B = 'http://127.0.0.1:4815';
const J = { 'content-type': 'application/json', 'x-requested-with': 'ledger' };
const login = (u, p) => fetch(B + '/api/login', { method: 'POST', headers: J, body: JSON.stringify({ username: u, password: p }) });
(async () => {
  const p = spawn('node', ['--no-warnings', 'server.js'], { cwd: path.resolve(__dirname, '..'), env: { ...process.env, PORT: '4815', ACC_DB: db, ACC_OWNER_PASSWORD: 'acc-test-pass-1' }, stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 2000));
  const lg = await login('owner', 'acc-test-pass-1');
  const h = { ...J, cookie: (lg.headers.get('set-cookie') || '').split(';')[0] };
  const get = async (hh = h) => (await fetch(B + '/api/security-settings', { headers: hh })).json();
  const post = (b, hh = h) => fetch(B + '/api/security-settings', { method: 'POST', headers: hh, body: JSON.stringify(b) });
  const g0 = await get(); ok('defaults 8/10/12', g0.login_max_fails === 8 && g0.login_lock_min === 10 && g0.session_hours === 12);
  ok('session cookie 12h by default', /Max-Age=43200/.test(lg.headers.get('set-cookie')));
  // financial manager: has the settings permission but is not top management
  ok('create FM', (await fetch(B + '/api/users', { method: 'POST', headers: h, body: JSON.stringify({ username: 'fm1', name: 'مدير مالي', role: 'financial_manager', password: 'Fm-pass-12345' }) })).status < 300);
  const fl = await login('fm1', 'Fm-pass-12345'); const hf = { ...J, cookie: (fl.headers.get('set-cookie') || '').split(';')[0] };
  const rf = await post({ login_max_fails: 20 }, hf); ok('non-top denied 403', rf.status === 403);
  ok('value unchanged after denial', (await get()).login_max_fails === 8);
  for (const b of [{ login_max_fails: 2 }, { login_lock_min: 4 }, { session_hours: 13 }, { session_hours: 0 }, { login_max_fails: 'x' }])
    ok('floor refused ' + JSON.stringify(b), (await post(b)).status === 400);
  ok('nothing changed after refusals', JSON.stringify(await get()) === JSON.stringify(g0));
  const settingsBefore = JSON.stringify(await (await fetch(B + '/api/settings', { headers: h })).json());
  ok('top saves 3/5/2', (await post({ login_max_fails: 3, login_lock_min: 5, session_hours: 2 })).status === 200);
  ok('isolation: business settings (/api/settings) unchanged', JSON.stringify(await (await fetch(B + '/api/settings', { headers: h })).json()) === settingsBefore);
  const l2 = await login('owner', 'acc-test-pass-1'); ok('new session 2h', /Max-Age=7200/.test(l2.headers.get('set-cookie')));
  let st = []; for (let i = 0; i < 4; i++) st.push((await login('fm1', 'wrong-pass-xx')).status);
  ok('locks after 3 fails (401,401,401,429)', st.join() === '401,401,401,429', st.join());
  const au = await (await fetch(B + '/api/audit', { headers: h })).json(); const txt = JSON.stringify(au);
  ok('audit has before->after', /sec_login_max_fails 8 -> 3/.test(txt) && /sec_session_hours 12 -> 2/.test(txt));
  p.kill(); fs.rmSync(path.dirname(db), { recursive: true, force: true });
  console.log(pass + ' ناجح من ' + (pass + fail)); process.exit(fail ? 1 : 0);
})();
