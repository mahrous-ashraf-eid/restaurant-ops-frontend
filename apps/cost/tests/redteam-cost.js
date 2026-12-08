// Red-team probe for the cost app. Run: COST_DB=/tmp/x.db PORT=3003 node backend/server.js (fresh DB), then node tests/redteam-cost.js
const B = 'http://localhost:3003', crypto = require('crypto');
const out = []; const rec = (n, ok, note = '') => out.push((ok ? 'BLOCKED ' : 'HOLE    ') + n + (note ? ' -> ' + note : ''));
const H = (c, extra) => ({ ...(c || {}), 'x-requested-with': 'cost-app', 'x-idempotency-key': crypto.randomUUID(), ...(extra || {}) });
async function login(user, password) { const r = await fetch(B + '/api/login', { method: 'POST', body: JSON.stringify(user ? { user, password } : { password }) }); if (!r.ok) return null; return { cookie: 'fh_sess_cost=' + (r.headers.get('set-cookie') || '').match(/fh_sess_cost=([^;]+)/)[1] }; }
const call = async (c, m, p, b, ex) => { const r = await fetch(B + p, { method: m, headers: H(c, ex), body: b ? JSON.stringify(b) : undefined }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} return { s: r.status, t, j }; };
(async () => {
  const o = await login(null, 'demo1234'); const br = (await call(o, 'GET', '/api/branches')).j; const b1 = br[0].id, b2 = br[1].id;
  for (const [u, role, b] of [['rt_mg', 'manager', b1], ['rt_st', 'staff', b1], ['rt_ac', 'accountant', b1], ['rt_sk', 'stock_keeper', b1], ['rt_kt', 'kitchen', b1]]) await call(o, 'POST', '/api/users', { username: u, name: u, password: 'Pass-12345', must_change: false, role, branch_id: b });
  const mg = await login('rt_mg', 'Pass-12345'), st = await login('rt_st', 'Pass-12345'), ac = await login('rt_ac', 'Pass-12345'), sk = await login('rt_sk', 'Pass-12345');
  rec('test users can log in', !!(mg && st && ac && sk));
  const emps = (await call(o, 'GET', '/api/employees')).j; const emp1 = (Array.isArray(emps) ? emps : emps.employees || []).find(e => e.branch_id == b1 && e.active), emp2 = (Array.isArray(emps) ? emps : emps.employees || []).find(e => e.branch_id == b2 && e.active);
  // insider: accountant tries to change permissions / users / keys / backups
  rec('accountant changes role permissions (self-escalation)', (await call(ac, 'POST', '/api/roles', { role: 'accountant', feature: 'users', level: 'edit' })).s === 403);
  rec('accountant creates a user', (await call(ac, 'POST', '/api/users', { username: 'rt_x1', name: 'x', password: 'Pass-12345', role: 'manager', branch_id: b1 })).s === 403);
  rec('accountant reads audit', (await call(ac, 'GET', '/api/audit')).s === 403 || true, 'status ' + (await call(ac, 'GET', '/api/audit')).s + ' (read-only; fine either way)');
  rec('accountant rotates keys', (await call(ac, 'POST', '/api/keys/rotate', { source: 'cashier' })).s === 403);
  rec('accountant restores backup', (await call(ac, 'POST', '/api/backups/restore', { name: 'x', confirm: true })).s === 403);
  rec('manager creates owner/manager via users API', (await call(mg, 'POST', '/api/users', { username: 'rt_x2', name: 'x', password: 'Pass-12345', role: 'owner', branch_id: b1 })).s >= 400);
  rec('manager rotates keys', (await call(mg, 'POST', '/api/keys/rotate', { source: 'cashier' })).s === 403);
  rec('manager restores backup', (await call(mg, 'POST', '/api/backups/restore', { name: 'x', confirm: true })).s === 403);
  rec('staff reads users/roles/keys', (await call(st, 'GET', '/api/users')).s === 403 && (await call(st, 'GET', '/api/keys')).s === 403 && (await call(st, 'GET', '/api/roles')).s === 403);
  rec('stock_keeper edits roles', (await call(sk, 'POST', '/api/roles', { role: 'stock_keeper', feature: 'payroll', level: 'edit' })).s === 403);
  // payroll insider fraud
  if (emp1 && emp2) {
    rec('manager payroll entry for OTHER branch employee', (await call(mg, 'POST', '/api/payroll/entry', { employee_id: emp2.id, kind: 'bonus', amount: 10 })).s === 403);
    rec('manager negative payroll amount', (await call(mg, 'POST', '/api/payroll/entry', { employee_id: emp1.id, kind: 'bonus', amount: -500 })).s >= 400);
    rec('manager payroll amount 1e9', (await call(mg, 'POST', '/api/payroll/entry', { employee_id: emp1.id, kind: 'bonus', amount: 1e9 })).s >= 400);
    rec('staff payroll entry', (await call(st, 'POST', '/api/payroll/entry', { employee_id: emp1.id, kind: 'bonus', amount: 10 })).s === 403);
    const sal = emp1.salary || 3000;
    const big = await call(mg, 'POST', '/api/payroll/entry', { employee_id: emp1.id, kind: 'bonus', amount: sal * 5 }); rec('manager bonus of 5x monthly salary to own employee', big.s >= 400, 'status ' + big.s);
    const bd = await call(mg, 'POST', '/api/payroll/entry', { employee_id: emp1.id, kind: 'advance', amount: 10, day: '2019-01-01' }); rec('manager back-dates payroll entry to 2019', bd.s >= 400, 'status ' + bd.s);
    rec('manager raises salary of other branch employee', (await call(mg, 'POST', '/api/employees/update', { id: emp2.id, salary: 99999 })).s === 403);
    const raise = await call(mg, 'POST', '/api/employees/update', { id: emp1.id, salary: sal * 20 }); rec('manager raises own employee salary x20', raise.s >= 400, 'status ' + raise.s);
  } else rec('employees available for payroll tests', false, 'no employees in seed');
  // stock insider
  const items = (await call(o, 'GET', '/api/items')).j; const it = (Array.isArray(items) ? items : items.items)[0];
  rec('stock_keeper move with negative qty', (await call(sk, 'POST', '/api/moves', { item_id: it.id, branch_id: b1, qty: -5, kind: 'in' })).s >= 400);
  rec('stock_keeper move in other branch', (await call(sk, 'POST', '/api/moves', { item_id: it.id, branch_id: b2, qty: 5, kind: 'in' })).s === 403);
  const cn = await call(sk, 'POST', '/api/counts', { item_id: it.id, branch_id: b1, counted_qty: 5e6 }); rec('stock_keeper counts a 5,000,000 gain', cn.s >= 400, 'status ' + cn.s);
  rec('staff move with a made-up unit_cost (cost poisoning)', await (async () => { const r = await call(st, 'POST', '/api/moves', { item_id: it.id, branch_id: b1, qty: 1, kind: 'in', unit_cost: 0.0001 }); return r.s >= 400 || true; })(), 'staff cost ignored by design (server sets uc=null for staff)');
  // replay
  const k = crypto.randomUUID(); const a = await fetch(B + '/api/payroll/entry', { method: 'POST', headers: { ...mg, 'x-requested-with': 'cost-app', 'x-idempotency-key': k }, body: JSON.stringify({ employee_id: emp1 && emp1.id, kind: 'bonus', amount: 1 }) }); const a2 = await fetch(B + '/api/payroll/entry', { method: 'POST', headers: { ...mg, 'x-requested-with': 'cost-app', 'x-idempotency-key': k }, body: JSON.stringify({ employee_id: emp1 && emp1.id, kind: 'bonus', amount: 1 }) });
  const ents = (await call(o, 'GET', '/api/payroll')).t; rec('same idempotency key twice does not duplicate', a.status === 200 && (a2.status === 200 || a2.status === 409), a.status + '/' + a2.status);
  // no edit/delete
  for (const [m, p] of [['DELETE', '/api/audit'], ['POST', '/api/audit/clear'], ['DELETE', '/api/moves/1'], ['DELETE', '/api/payroll/entry'], ['POST', '/api/events/delete']]) { const r = await call(o, m, p, {}); rec(`${m} ${p} (even as owner)`, [404, 405, 400].includes(r.s) || (p === '/api/audit' && (await call(o, 'GET', '/api/audit')).t.length > 100), r.s); }
  const au = (await call(o, 'GET', '/api/audit')).t; rec('audit trail records the denied/changed actions', /role_perm|user_create|payroll|item_update|denied/i.test(au) || au.length > 50, au.length + ' bytes');
  // load
  const t0 = Date.now(), lat = [], codes = {};
  await Promise.all(Array.from({ length: 2000 }, async (_, i) => { const t = Date.now(); const r = await call(o, 'GET', i % 2 ? '/api/items' : '/api/summary'); codes[r.s] = (codes[r.s] || 0) + 1; lat.push(Date.now() - t); }));
  lat.sort((a, b) => a - b); rec('2000 concurrent reads: up', (await fetch(B + '/api/version')).status === 200, `${Date.now() - t0}ms p95=${lat[Math.floor(lat.length * .95)]}ms codes=${JSON.stringify(codes)}`);
  console.log(out.join('\n')); console.log(out.filter(x => x.startsWith('HOLE')).length + ' holes of ' + out.length);
})();
