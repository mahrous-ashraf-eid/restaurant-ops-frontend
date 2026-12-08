// Ledger permission matrix: anonymous, accountant, financial manager, top. Every session route is tried by every role; read permissions can be revoked one by one.
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rm-')), DB = path.join(dir, 'a.db'), PORT = 4937;
const srv = spawn('node', ['--no-warnings', 'server.js'], { cwd: process.env.LEDGER_DIR || '/tmp/demo-accounts', env: { ...process.env, PORT, ACC_DB: DB, ACC_FEED_KEY: 'demo-rm-key-0123456789abcdef', ACC_OWNER_PASSWORD: process.env.ACC_OWNER_PASSWORD || 'acc-test-pass-1' }, stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); let pass = 0, fail = 0; const ok = (n, c, x = '') => { c ? pass++ : (fail++, console.log('FAIL', n, x)); };
const B = `http://127.0.0.1:${PORT}`;
for (let i = 0; i < 40; i++) { try { await fetch(B + '/api/health'); break; } catch { await sleep(250); } }
const login = async (body) => { const r = await fetch(B + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { s: r.status, cookie: (r.headers.getSetCookie?.() || []).map(c => c.split(';')[0]).join('; ') }; };
const call = (ck, m, p, body) => fetch(B + p, { method: m, headers: { 'content-type': 'application/json', ...(ck ? { cookie: ck } : {}), 'x-requested-with': 'ledger' }, body: body ? JSON.stringify(body) : undefined }).then(r => r.status);
try {
  const top = await login({ password: process.env.ACC_OWNER_PASSWORD || 'acc-test-pass-1' }); ok('top login', top.s === 200);
  for (const [un, role] of [['acc-user-1', 'accountant'], ['fin-user-1', 'financial_manager']]) ok('create ' + un, await call(top.cookie, 'POST', '/api/users', { username: un, name: un, role, password: 'Long-pass-12345' }) === 201);
  const acc = await login({ username: 'acc-user-1', password: 'Long-pass-12345' }), fin = await login({ username: 'fin-user-1', password: 'Long-pass-12345' });
  ok('role logins', acc.s === 200 && fin.s === 200, acc.s + '/' + fin.s);
  const reads = ['/api/dashboard', '/api/accounts', '/api/journal', '/api/audit', '/api/staff', '/api/staff/movements', '/api/day-closes', '/api/reports/trial-balance', '/api/reports/income', '/api/settings', '/api/periods', '/api/branches', '/api/vendors', '/api/users', '/api/roles'];
  const writes = [['/api/journal', {}], ['/api/expense', {}], ['/api/salary-payment', {}], ['/api/settings', {}], ['/api/periods', {}], ['/api/branches', {}], ['/api/vendors', {}], ['/api/users', {}], ['/api/roles', {}], ['/api/journal/1/reverse', {}], ['/api/unknown-new-route', {}]];
  for (const p of reads) ok('anon GET ' + p, await call(null, 'GET', p) === 401);
  for (const [p, b] of writes) ok('anon POST ' + p, await call(null, 'POST', p, b) === 401);
  const expect = { acc: { '/api/audit': 403, '/api/settings': 403, '/api/users': 403, '/api/roles': 403 }, fin: { '/api/users': 403, '/api/roles': 403 } };
  for (const p of reads) { const a = await call(acc.cookie, 'GET', p), f = await call(fin.cookie, 'GET', p);
    ok('accountant GET ' + p, expect.acc[p] ? a === 403 : a === 200, a); ok('fin GET ' + p, expect.fin[p] ? f === 403 : f === 200, f); }
  for (const [p, b] of [['/api/users', {}], ['/api/roles', {}], ['/api/unknown-new-route', {}], ['/api/periods', {}], ['/api/branches', {}], ['/api/settings', {}], ['/api/journal/1/reverse', {}]]) ok('accountant POST ' + p + ' refused', await call(acc.cookie, 'POST', p, b) === 403);
  for (const [p, b] of [['/api/users', {}], ['/api/roles', {}], ['/api/unknown-new-route', {}]]) ok('fin POST ' + p + ' refused', await call(fin.cookie, 'POST', p, b) === 403);
  // revoke the new read permissions from the accountant, one by one, through the roles API (needs confirm only for sensitive grants)
  const grants = JSON.parse(await (await fetch(B + '/api/roles', { headers: { cookie: top.cookie } })).text()).grants.accountant;
  ok('accountant holds the split read perms', ['staff_view', 'dayclose_view', 'vendors_view'].every(x => grants.includes(x)), grants.join());
  for (const [perm, p] of [['staff_view', '/api/staff'], ['dayclose_view', '/api/day-closes'], ['vendors_view', '/api/vendors']]) {
    ok('revoke ' + perm, await call(top.cookie, 'POST', '/api/roles', { role: 'accountant', perms: grants.filter(x => x !== perm) }) === 200);
    const s = await login({ username: 'acc-user-1', password: 'Long-pass-12345' }); ok(perm + ' now blocks ' + p, await call(s.cookie, 'GET', p) === 403);
    ok('other reads still work', await call(s.cookie, 'GET', '/api/dashboard') === 200);
    await call(top.cookie, 'POST', '/api/roles', { role: 'accountant', perms: grants });
  }
  ok('top role cannot be edited', await call(top.cookie, 'POST', '/api/roles', { role: 'top', perms: [] }) === 400);
} finally { srv.kill(); }
console.log(`route-matrix ${pass}/${pass + fail}`); process.exit(fail ? 1 : 0);
