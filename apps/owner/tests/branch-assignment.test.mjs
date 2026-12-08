// v2.9 branch assignment: 1 branch, 2 branches, explicit all, none refused, legacy branchless account blocked.
// Copies the app to a temp dir, seeds it, starts it on port 4934. usage: node tests/branch-assignment.test.mjs
import { spawn } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const src = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'own-bra-'));
const skip = /[\\/]node_modules[\\/]|[\\/]data[\\/](owner\.db|\.secret|backups)/;
fs.cpSync(src, dir, { recursive: true, filter: s => !skip.test(s) });
const PORT = '4934', B = 'http://127.0.0.1:' + PORT, PW = 'Owner-pass-12345';
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : (fail++, console.log('FAIL', n, x)); };
const runSeed = () => new Promise(r => spawn(process.execPath, ['seed.js'], { cwd: dir, stdio: 'ignore' }).on('exit', r));
const up = async () => { try { return (await fetch(B + '/login.html')).ok; } catch { return false; } };
const start = () => new Promise(r => {
  const p = spawn(process.execPath, ['--no-warnings', 'server.js'], { cwd: dir, env: { ...process.env, PORT, OWNER_PASSWORD: PW }, stdio: 'ignore' });
  let n = 0; const t = setInterval(async () => { if (await up()) { clearInterval(t); r(p); } else if (++n > 90) { clearInterval(t); r(p); } }, 400);
});
const mk = () => { let ck = ''; const call = async (m, p, b) => { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', ...(ck ? { cookie: ck } : {}) }, body: b ? JSON.stringify(b) : undefined }); const t = await r.text(); const sc = r.headers.getSetCookie?.() || []; if (sc.length) ck = sc.map(c => c.split(';')[0]).join('; '); let j = null; try { j = JSON.parse(t); } catch {} return { s: r.status, t, j }; }; return call; };

await runSeed();
const srv = await start();
// never leave a server on the fixed port if an assertion throws (it would poison the next run)
for (const ev of ['uncaughtException', 'unhandledRejection']) process.on(ev, e => { try { srv.kill('SIGKILL'); } catch {} console.error(e); process.exit(1); });
// a legacy account from before v2.9: exists, active, but has no branch at all
const dbFile = path.join(dir, 'data', 'owner.db');
const legacyPw = 'Legacy-pass-1234', salt = crypto.randomBytes(16).toString('hex');
const hash = crypto.scryptSync(legacyPw, salt, 32).toString('hex');
{ const d = new DatabaseSync(dbFile); d.prepare("INSERT INTO users(username,name,role,branch,branches,pass_hash,salt,must_change,active,created) VALUES(?,?,?,?,?,?,?,0,1,?)").run('legacy_nobr', 'قديم بدون فرع', 'admin', '', '', hash, salt, new Date().toISOString()); d.close(); }
ok('server is up', await up());
const own = mk();
ok('owner login', (await own('POST', '/api/login', { username: 'owner', password: PW })).s === 200);
const branches = (await own('GET', '/api/users')).j.branches;
const [b0, b1, b2] = branches;
ok('four branches', branches.length === 4, JSON.stringify(branches));

const create = (u, role, branches) => own('POST', '/api/users', { action: 'create', username: u, name: u, role, branches, password: 'Temp-pass-1234' });
const loginAs = async (u, p = 'Temp-pass-1234') => {
  const c = mk();
  if ((await c('POST', '/api/login', { username: u, password: p })).s !== 200) return null;
  // new accounts must change the temporary password before any screen opens
  await c('POST', '/api/profile', { current: p, next: 'Final-pass-1234' });
  const c2 = mk();
  return (await c2('POST', '/api/login', { username: u, password: 'Final-pass-1234' })).s === 200 ? c2 : null;
};

ok('one branch: created', (await create('acc_one', 'admin', [b0])).s === 200);
ok('two branches: created', (await create('acc_two', 'admin', [b0, b1])).s === 200);
ok('explicit all branches: created', (await create('acc_all', 'admin', '*')).s === 200);
ok('no branch: refused (400)', (await create('acc_none', 'admin', [])).s === 400);
ok('branch_manager with two branches: refused', (await create('bm_two', 'branch_manager', [b0, b1])).s === 400);
ok('unknown branch: refused', (await create('acc_bad', 'admin', ['ZZZ'])).s === 400);
ok('branch_manager with one branch: created', (await create('bm_one', 'branch_manager', [b1])).s === 200);
// v2.10: الإدارة العليا (مدير عام) مقيّدة بفروع زي المحاسب — المالك بس على كل الفروع
ok('general_manager with one branch: created', (await create('gm_one', 'general_manager', [b0])).s === 200);
ok('general_manager without a branch: refused', (await create('gm_none', 'general_manager', [])).s === 400);


const c1 = await loginAs('acc_one'), c2 = await loginAs('acc_two'), c3 = await loginAs('acc_all');
ok('one-branch user logs in', !!c1); ok('two-branch user logs in', !!c2); ok('all-branches user logs in', !!c3);
const me = async (c) => (await c('GET', '/api/me')).j;
ok('one-branch: me.branches == [b0]', JSON.stringify((await me(c1)).branches) === JSON.stringify([b0]), JSON.stringify((await me(c1)).branches));
ok('two-branch: me.branches == [b0,b1]', JSON.stringify((await me(c2)).branches) === JSON.stringify([b0, b1]));
ok('all: me.allBranches true', (await me(c3)).allBranches === true);

const ovNames = async (c) => { const r = await c('GET', '/api/overview'); return ((r.j && r.j.byBranch) || []).map(x => x.name).sort(); };
ok('one-branch sees exactly his branch', JSON.stringify(await ovNames(c1)) === JSON.stringify([b0]), JSON.stringify(await ovNames(c1)));
ok('two-branch sees exactly his two', JSON.stringify(await ovNames(c2)) === JSON.stringify([b0, b1].sort()), JSON.stringify(await ovNames(c2)));
ok('explicit-all sees all four', (await ovNames(c3)).length === 4);
const gm = await loginAs('gm_one');
ok('general_manager logs in', !!gm);
ok('general_manager sees only his branch', JSON.stringify(await ovNames(gm)) === JSON.stringify([b0]), JSON.stringify(await ovNames(gm)));
ok('two-branch overview has no third branch', !JSON.stringify(await c2('GET', '/api/overview')).includes(b2));

// editing the branch set takes effect on the next request (no re-login)
const idOne = (await own('GET', '/api/users')).j.users.find(u => u.username === 'acc_one').id;
ok('branches can be edited', (await own('POST', '/api/users', { action: 'branches', id: idOne, branches: [b1] })).s === 200);
ok('edited user now sees only the new branch', JSON.stringify(await ovNames(c1)) === JSON.stringify([b1]), JSON.stringify(await ovNames(c1)));
ok('emptying branches is refused', (await own('POST', '/api/users', { action: 'branches', id: idOne, branches: [] })).s === 400);

// legacy branchless account cannot log in
const lg = mk();
const legacy = await lg('POST', '/api/login', { username: 'legacy_nobr', password: legacyPw });
ok('legacy branchless login refused (403 noBranch)', legacy.s === 403 && legacy.j && legacy.j.noBranch === true, legacy.s + ' ' + legacy.t.slice(0, 60));

// write path: a two-branch user cannot touch a product of a branch he does not have
// give admin the edit permission on the menu so the write gate is the branch, not the role
ok('owner grants admin menu edit', (await own('POST', '/api/roles', { role: 'admin', feature: 'menu', actions: 'view edit export', confirm: true })).s === 200);
const menu = (await own('GET', '/api/menu')).j;
const foreign = (menu.products || []).find(p => p.branch_name === b2);
const mineP = (menu.products || []).find(p => p.branch_name === b0);
if (foreign) {
  const w = await c2('POST', '/api/menu/update', { id: foreign.id, price: 1, cost: 1, active: true });
  ok('price write outside his branches refused', w.s === 400, String(w.s));
} else ok('price write outside his branches refused', false, 'no product found for ' + b2);
if (mineP) ok('price write inside his branches allowed', (await c2('POST', '/api/menu/update', { id: mineP.id, price: mineP.price, cost: mineP.cost, active: true })).s === 200);
else ok('price write inside his branches allowed', false, 'no product found for ' + b0);

srv.kill();
await new Promise(r => setTimeout(r, 400));
fs.rmSync(dir, { recursive: true, force: true });
console.log(pass + ' pass ' + fail + ' fail');
process.exit(fail ? 1 : 0);
