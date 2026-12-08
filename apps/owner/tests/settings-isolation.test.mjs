// v2.20: alert thresholds + login/session limits are owner-only settings. Copies the app to a temp dir, seeds, starts on port 4933.
// Settings isolation (owner app, v2.20): a user bound to one branch must never receive another branch's rows.
// Copies the app to a temp dir, seeds it, starts it on port 4932, creates a bound accountant, then sweeps
// every data endpoint for other-branch names. usage: node tests/branch-isolation.test.mjs
import { spawn } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

const src = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'own-branch-'));
const skip = /[\\/]node_modules[\\/]|[\\/]data[\\/](owner\.db|\.secret|backups)/;
fs.cpSync(src, dir, { recursive: true, filter: s => !skip.test(s) });
const PORT = '4933', B = 'http://127.0.0.1:' + PORT;
const OWNER_PW = 'Owner-pass-12345', ACC_PW = 'Acc-pass-12345678';
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : (fail++, console.log('FAIL', n, x)); };

const runSeed = () => new Promise(r => {
  const p = spawn(process.execPath, ['seed.js'], { cwd: dir, stdio: 'ignore', env: { ...process.env } });
  p.on('exit', r);
});
const up = async () => { try { const r = await fetch(B + '/login.html'); return r.ok; } catch { return false; } };
const start = () => new Promise(r => {
  const p = spawn(process.execPath, ['--no-warnings', 'server.js'], { cwd: dir, env: { ...process.env, PORT, OWNER_PASSWORD: OWNER_PW }, stdio: 'ignore' });
  let n = 0;
  const t = setInterval(async () => { if (await up()) { clearInterval(t); r(p); } else if (++n > 90) { clearInterval(t); r(p); } }, 500);
});
const mk = () => { let ck = ''; const call = async (m, p, b) => { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', ...(ck ? { cookie: ck } : {}) }, body: b ? JSON.stringify(b) : undefined }); const t = await r.text(); const sc = r.headers.getSetCookie?.() || []; if (sc.length) ck = sc.map(c => c.split(';')[0]).join('; '); return { s: r.status, t }; }; return call; };

await runSeed();
let srv = await start();
for (const ev of ['uncaughtException', 'unhandledRejection']) process.on(ev, e => { try { srv.kill('SIGKILL'); } catch {} console.error(e); process.exit(1); });
ok('server is up', await up());
const own = mk();
const lg = await own('POST', '/api/login', { username: 'owner', password: OWNER_PW });
ok('owner login', lg.s === 200);
const J = (r) => JSON.parse(r.t);
const g0 = J(await own('GET', '/api/settings')).settings;
const dflt = { alert_stock_min: 10, alert_quality_min: 80, alert_margin_min: 25, alert_variance_max: 50000, alert_waste_pct: 18, alert_waste_min_made: 50, alert_drop_pct: 60, alert_drop_min_prev: 50, alert_cogs_cov_pct: 90, login_max_fails: 5, login_lock_min: 5, session_hours: 12 };
ok('defaults equal the old numbers', Object.entries(dflt).every(([k, v]) => g0[k] && g0[k].value === v), JSON.stringify(Object.fromEntries(Object.entries(g0).map(([k, v]) => [k, v.value]))));
// a non-owner role (admin) is refused
ok('create admin', (await own('POST', '/api/users', { action: 'create', username: 'adm1', name: 'adm', role: 'admin', branch: J(await own('GET', '/api/users')).branches[0], password: ACC_PW })).s === 200);
const adm = mk(); await adm('POST', '/api/login', { username: 'adm1', password: ACC_PW }); await adm('POST', '/api/profile', { current: ACC_PW, next: ACC_PW + 'x' });
const adm2 = mk(); ok('admin login', (await adm2('POST', '/api/login', { username: 'adm1', password: ACC_PW + 'x' })).s === 200);
ok('admin POST settings 403', (await adm2('POST', '/api/settings', { alert_stock_min: 500 })).s === 403);
ok('admin GET settings 403', (await adm2('GET', '/api/settings')).s === 403);
ok('value unchanged after the denial', J(await own('GET', '/api/settings')).settings.alert_stock_min.value === 10);
// floors and ranges
for (const b of [{ login_max_fails: 2 }, { login_lock_min: 4 }, { session_hours: 169 }, { session_hours: 0 }, { alert_stock_min: -1 }, { alert_quality_min: 'x' }, { alert_stock_min: 5, login_max_fails: 1 }])
  ok('refused ' + JSON.stringify(b), (await own('POST', '/api/settings', b)).s === 400);
ok('nothing changed after refusals', JSON.stringify(J(await own('GET', '/api/settings')).settings) === JSON.stringify(g0));
// isolation: changing the stock threshold changes stock alerts only
const al = async () => { const r = await own('GET', '/api/alerts'); return r.s === 200 ? J(r) : null; };
const A0 = await al(); const arr = (x) => Array.isArray(x) ? x : (x && x.alerts) || [];
ok('alerts endpoint answers', !!A0, 'status');
const byType = (x, notType) => JSON.stringify(arr(x).filter(a => a.type !== notType));
ok('raise stock threshold to 100000', (await own('POST', '/api/settings', { alert_stock_min: 100000 })).s === 200);
const A1 = await al();
const stock0 = arr(A0).filter(a => a.type === 'مخزون' && /أوشك على النفاد/.test(a.text)).length, stock1 = arr(A1).filter(a => a.type === 'مخزون' && /أوشك على النفاد/.test(a.text)).length;
ok('more products flagged low stock (' + stock0 + ' -> ' + stock1 + ')', stock1 >= stock0 && stock1 > 0);
const strip = (x) => JSON.stringify(arr(x).filter(a => !(a.type === 'مخزون' && /أوشك على النفاد/.test(a.text))));
ok('all other alerts identical before/after', strip(A0) === strip(A1));
ok('lower to 0: none flagged', (await own('POST', '/api/settings', { alert_stock_min: 0 })).s === 200 && arr(await al()).filter(a => /أوشك على النفاد/.test(a.text)).length === 0);
await own('POST', '/api/settings', { alert_stock_min: 10 });
ok('back to default: same alerts as at the start', JSON.stringify(arr(await al())) === JSON.stringify(arr(A0)));
// quality threshold: moves only quality alerts
const Q0 = await al(); await own('POST', '/api/settings', { alert_quality_min: 100 }); const Q1 = await al();
ok('quality threshold changes only quality alerts', byType(Q0, 'جودة') === byType(Q1, 'جودة'));
await own('POST', '/api/settings', { alert_quality_min: 80 });
// audit
const au = JSON.stringify(J(await own('GET', '/api/auditlog')));
ok('audit has before -> after', /alert_stock_min 10 -> 100000/.test(au) && /alert_stock_min 100000 -> 0/.test(au));
// session cookie and lock
const ck0 = await fetch(B + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'owner', password: OWNER_PW }) });
ok('default session cookie is 12h', /Max-Age=43200/.test(ck0.headers.get('set-cookie') || ''));
ok('owner can lengthen up to 168h', (await own('POST', '/api/settings', { session_hours: 168 })).s === 200 && (await own('POST', '/api/settings', { session_hours: 12 })).s === 200);
ok('save lock 3 / 5 min / session 2h', (await own('POST', '/api/settings', { login_max_fails: 3, session_hours: 2 })).s === 200);
const ck2 = await fetch(B + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'owner', password: OWNER_PW }) });
ok('new session cookie 2h', /Max-Age=7200/.test(ck2.headers.get('set-cookie') || ''));
const st = []; for (let i = 0; i < 3; i++) st.push((await fetch(B + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'adm1', password: 'wrong-pass-' + i }) })).status);
const locked = await fetch(B + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'adm1', password: ACC_PW + 'x' }) });
ok('after 3 wrong the right password is refused (' + st.join() + ' then ' + locked.status + ')', locked.status >= 400);

srv.kill();
await new Promise(r => setTimeout(r, 500));
fs.rmSync(dir, { recursive: true, force: true });
console.log(pass + ' ناجح من ' + (pass + fail));
process.exit(fail ? 1 : 0);
