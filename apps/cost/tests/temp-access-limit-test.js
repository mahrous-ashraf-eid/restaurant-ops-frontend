// v0.1.12: الحد الاختياري لمدة الإعارة (TEMP_ACCESS_MAX_DAYS، الافتراضي 0 = بلا حد). سيرفر بحد 30 يوم على بورت 4979.
const { spawn } = require('child_process'); const fs = require('fs'), os = require('os'), path = require('path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cost-lim-')), PORT = 4979, B = 'http://127.0.0.1:' + PORT, KEY = 'ct-limit-0123456789';
const srv = spawn(process.execPath, ['--no-warnings', 'server.js'], { cwd: path.join(__dirname, '..', 'backend'), env: { ...process.env, PORT: String(PORT), COST_DB: path.join(dir, 'l.db'), COST_PASSWORD: 'demo1234', STAFF_PASSWORD: 'staff1234', TEMP_ACCESS_KEY: KEY, TEMP_ACCESS_MAX_DAYS: '30' }, stdio: 'ignore' });
let C = 0, bad = 0; const ck = (n, c, x) => { C++; if (!c) { bad++; console.log('FAIL', n, JSON.stringify(x)); } };
const day = n => new Date(Date.now() + 2 * 3600e3 + n * 864e5).toISOString().slice(0, 10);
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  try {
    for (let i = 0; i < 80; i++) { try { await fetch(B + '/api/health'); break; } catch { await sleep(250); } }
    const lg = await fetch(B + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'cost-app' }, body: JSON.stringify({ user: '', username: '', password: 'demo1234' }) });
    const cookie = (lg.headers.get('set-cookie') || '').split(';')[0];
    const brs = await (await fetch(B + '/api/branches', { headers: { cookie } })).json();
    const br = brs.find(b => b.name === 'فرع ٢').name;
    const ev = async o => { const r = await fetch(B + '/api/events/temp-access', { method: 'POST', headers: { 'content-type': 'application/json', 'x-fh-key': KEY }, body: JSON.stringify(o) }); let j = {}; try { j = await r.json(); } catch { } return { s: r.status, j }; };
    let r = await ev({ event_id: 'lim-1', action: 'grant', employee_code: 'E-910', branch: br, starts_at: day(0), ends_at: day(40) });
    ck('40 days refused 422 temp_too_long max_days 30', r.s === 422 && r.j.code === 'temp_too_long' && r.j.max_days === 30, r);
    r = await ev({ event_id: 'lim-2', action: 'grant', employee_code: 'E-910', branch: br, starts_at: day(0), ends_at: day(20) });
    ck('20 days accepted 201', r.s === 201, r);
  } catch (e) { ck('no crash', false, String(e)); }
  srv.kill(); await sleep(500); fs.rmSync(dir, { recursive: true, force: true });
  console.log((C - bad) + ' ناجح من ' + C); process.exit(bad ? 1 : 0);
})();
