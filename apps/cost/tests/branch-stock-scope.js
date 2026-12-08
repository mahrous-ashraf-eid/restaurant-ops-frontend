// Per-branch stock: a branch user sees only their own branch's stock, the owner sees all. Own throw-away DB and port.
const { spawn } = require('child_process'); const fs = require('fs'), os = require('os'), path = require('path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bss-')), PORT = 4961;
const srv = spawn(process.execPath, ['--no-warnings', 'server.js'], { cwd: path.join(__dirname, '..', 'backend'), env: { ...process.env, PORT, COST_DB: path.join(dir, 'c.db'), COST_PASSWORD: 'demo1234', STAFF_PASSWORD: 'staff1234' }, stdio: 'ignore' });
process.on('exit', () => { try { srv.kill('SIGKILL'); } catch {} }); // مفيش سيرفر بيفضل سامع على البورت بعد الاختبار
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); let pass = 0, fail = 0; const ok = (n, c, x = '') => { c ? (pass++, console.log('PASS', n)) : (fail++, console.log('FAIL', n, x)); };
const B = 'http://127.0.0.1:' + PORT;
const sess = async (user, password) => { const r = await fetch(B + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'cost-app' }, body: JSON.stringify({ user, username: user, password }) }); const c = (r.headers.getSetCookie ? r.headers.getSetCookie() : []).map((x) => x.split(';')[0]).join('; '); return { st: r.status, g: (p) => fetch(B + p, { headers: { cookie: c, 'x-requested-with': 'cost-app' } }).then(async (x) => ({ s: x.status, j: await x.json().catch(() => null) })), p: (p, b) => fetch(B + p, { method: 'POST', headers: { cookie: c, 'x-requested-with': 'cost-app', 'x-idempotency-key': 'k' + Math.random().toString(36).slice(2) + Date.now(), 'content-type': 'application/json' }, body: JSON.stringify(b) }).then(async (x) => ({ s: x.status, j: await x.json().catch(() => null) })) }; };
(async () => {
  for (let i = 0; i < 40; i++) { try { await fetch(B + '/api/health'); break; } catch { await sleep(250); } }
  const o = await sess('', 'demo1234'); ok('owner login', o.st === 200, o.st);
  const full = await o.g('/api/stock-by-branch'); ok('owner sees all branches per item', full.s === 200 && full.j.length > 0 && full.j[0].branches.length >= 4, JSON.stringify(full.j && full.j[0]));
  const br = (await o.g('/api/branches')).j; const b1 = br.find((b) => b.name === 'فرع ١');
  const mk = await o.p('/api/users', { username: 'b1staff', name: 't', branch_id: b1.id, password: 'Staff-pass-12345', role: 'staff' }); ok('create staff user', mk.s < 300, JSON.stringify(mk));
  const s = await sess('b1staff', 'Staff-pass-12345'); ok('staff login', s.st === 200, s.st);
  await s.p('/api/password', { old: 'Staff-pass-12345', new: 'Staff-pass-12345x9' }); const s2 = await sess('b1staff', 'Staff-pass-12345x9'); const sb = await s2.g('/api/stock-by-branch');
  ok('staff sees only own branch', sb.s === 200 && sb.j.length > 0 && sb.j.every((i) => i.branches.length === 1 && i.branches[0].branch === 'فرع ١'), JSON.stringify(sb.j && sb.j[0]));
  ok('staff sees no other branch name anywhere', !JSON.stringify(sb.j).includes('فرع ٢') && !JSON.stringify(sb.j).includes('فرع ٤'));
  const it = await s2.g('/api/items'); ok('staff items show only qty of own branch and no cost', it.s === 200 && it.j.every((x) => x.avg_cost === undefined && x.value === undefined));
  console.log(`branch-stock-scope: ${pass} pass, ${fail} fail`); srv.kill(); process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('ERR', e); srv.kill(); process.exit(1); });
