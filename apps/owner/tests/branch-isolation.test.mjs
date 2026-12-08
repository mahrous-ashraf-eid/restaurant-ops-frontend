// Branch isolation (owner app): a user bound to one branch must never receive another branch's rows.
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
const PORT = '4932', B = 'http://127.0.0.1:' + PORT;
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
ok('owner login', (await own('POST', '/api/login', { username: 'owner', password: OWNER_PW })).s === 200);
const users = JSON.parse((await own('GET', '/api/users')).t);
const branches = users.branches || [];
ok('four branches seeded', branches.length === 4, JSON.stringify(branches));
const mine = branches[0], others = branches.slice(1);

const created = await own('POST', '/api/users', { action: 'create', username: 'acc_bound', name: 'محاسب فرع', role: 'admin', branch: mine, password: ACC_PW });
ok('bound accountant created', created.s === 200, created.t.slice(0, 80));
const acc = mk();
ok('accountant login', (await acc('POST', '/api/login', { username: 'acc_bound', password: ACC_PW })).s === 200);
await acc('POST', '/api/profile', { current: ACC_PW, next: ACC_PW + 'x' });
const acc2 = mk();
ok('accountant login after pin change', (await acc2('POST', '/api/login', { username: 'acc_bound', password: ACC_PW + 'x' })).s === 200);
const me = JSON.parse((await acc2('GET', '/api/me')).t);
ok('session carries the branch', me.branch === mine, JSON.stringify(me.branch));

ok('owner grants admin the customers view', (await own('POST', '/api/roles', { role: 'admin', feature: 'customers', actions: 'view' })).s === 200);
const EPS = ['/api/overview', '/api/finance', '/api/costs', '/api/compare', '/api/orders', '/api/alerts', '/api/hr', '/api/inventory', '/api/menu', '/api/production', '/api/quality', '/api/analytics'];
for (const ep of EPS) {
  const r = await acc2('GET', ep);
  ok(ep + ' answers 200 for the bound user', r.s === 200, String(r.s));
  // transfers legitimately name the branch on the other side of his own transfer (checked below)
  const body = ep === '/api/inventory' ? r.t.replace(/"transfers":\[[^\]]*\]/g, '"transfers":[]') : r.t;
  const leaked = others.filter(n => body.includes(n));
  ok(ep + ' has no other-branch rows', leaked.length === 0, leaked.join('|'));
}
// transfers may name the other side of a transfer that involves his branch, but never one that does not
const inv = JSON.parse((await acc2('GET', '/api/inventory')).t);
const foreign = (inv.transfers || []).filter(t => t.from_branch !== mine && t.to_branch !== mine);
ok('transfers are only ones involving his branch', foreign.length === 0, String(foreign.length));
// direct id / slug attempts
ok('live order of another branch is refused', (await acc2('GET', '/api/live-order?id=lc-b2-999')).s !== 200);
ok('cashier events of another branch are refused', (await acc2('GET', '/api/cashier-events?branch=b2')).s !== 200);
// owner still sees everything
const ov = JSON.parse((await own('GET', '/api/overview')).t);
ok('owner sees all four branches', ov.byBranch.length === 4, String(ov.byBranch.length));
const accOv = JSON.parse((await acc2('GET', '/api/overview')).t);
ok('accountant sees one branch in overview', accOv.byBranch.length === 1 && accOv.byBranch[0].name === mine);
ok('accountant kpi revenue equals his branch row', Math.round(accOv.kpis.revenue30) === Math.round(accOv.byBranch[0].revenue || 0), accOv.kpis.revenue30 + ' vs ' + accOv.byBranch[0].revenue);
const sum = ov.byBranch.reduce((s, b) => s + (b.revenue || 0), 0);
ok('owner kpi revenue equals the sum of branches', Math.abs(sum - ov.kpis.revenue30) < 1, sum + ' vs ' + ov.kpis.revenue30);

// v2.11: دليل الموردين معزول بفرع — المالك بيشارك مورد مع فرع، والمستخدم المقيّد مايشوفهوش
const supAll = JSON.parse((await acc2('GET', '/api/inventory')).t).suppliers || [];
ok('legacy suppliers are visible to the bound user (migrated to all branches)', supAll.length > 0, String(supAll.length));
const sid = supAll[0] && supAll[0].id;
if (sid) {
  ok('owner narrows a supplier to another branch', (await own('POST', '/api/suppliers/share', { id: sid, branches: [others[0]] })).s === 200);
  const supAfter = JSON.parse((await acc2('GET', '/api/inventory')).t).suppliers || [];
  ok('bound user no longer sees that supplier', !supAfter.some(x => x.id === sid));
  const stAcc = await acc2('GET', '/api/supplier-statement?id=' + sid);
  ok('bound user statement for it is 404', stAcc.s === 404, 'status=' + stAcc.s + ' body=' + String(stAcc.t).slice(0, 160));
  ok('owner statement still 200', (await own('GET', '/api/supplier-statement?id=' + sid)).s === 200);
  ok('bound user cannot share suppliers', (await acc2('POST', '/api/suppliers/share', { id: sid, branches: '*' })).s === 403);
}
// customers are branch-scoped too
const cAccJ = JSON.parse((await acc2('GET', '/api/customers')).t);
const cOwn = JSON.parse((await own('GET', '/api/customers')).t).kpis.total;
const cAcc = (cAccJ.kpis || {}).total;
ok('bound user sees fewer customers than the owner', cAcc < cOwn, cAcc + ' vs ' + cOwn);

srv.kill();
await new Promise(r => setTimeout(r, 500));
fs.rmSync(dir, { recursive: true, force: true });
console.log(pass + ' pass ' + fail + ' fail');
process.exit(fail ? 1 : 0);
