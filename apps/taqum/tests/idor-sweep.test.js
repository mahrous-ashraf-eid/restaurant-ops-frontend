'use strict';
/* IDOR sweep: a branch-1 HR manager, a branch-1 plain employee and a signed-out caller hit EVERY route with the ids of branch-2 records.
   Read routes must not return any branch-2 marker. Write routes must leave every table unchanged. */
process.env.TAQUUM_DB = ':memory:';
const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { db } = require('../src/db');
const { seedRolePermissions } = require('../src/permissions');
const { seedPayrollSettings } = require('../src/payroll');
const { sessionMiddleware } = require('../src/auth');
seedRolePermissions(); seedPayrollSettings();
db.prepare(`INSERT INTO branches (id, code, name_ar) VALUES (1,'B1','فرع ١'),(2,'B3','مدينة ب')`).run();
db.prepare(`INSERT INTO employees (id, code, name_ar, branch_id, base_salary, status, national_id, phone) VALUES (1,'DEM-0001','موظف فرع ١',1,6000,'active','',''),(2,'DEM-9902','ZZLEAKNAME',2,7777.77,'active','NID99029902','PH99029902'),(3,'DEM-0003','موظف فرع ١ 2',1,5000,'active','','')`).run();
const mk = (id, u, role, br, emp) => db.prepare(`INSERT INTO users (id, username, password_hash, display_name, role, employee_id, branch_id, must_change, active, demo) VALUES (?,?,?,?,?,?,?,0,1,1)`).run(id, u, 'x', u, role, emp || null, br);
mk(1, 'owner', 'owner', null); mk(2, 'b1-hr', 'hr_manager', 1); mk(3, 'b3-hr', 'hr_manager', 2); mk(4, 'b1-emp', 'employee', 1, 1);
const sess = (t, u) => db.prepare(`INSERT INTO sessions (token, user_id, expires_at) VALUES (?,?,?)`).run(t, u, new Date(Date.now() + 3600e3).toISOString());
sess('o', 1); sess('t', 2); sess('e', 4);
// branch-2 records, all with id 1 (employee is id 2)
db.prepare(`INSERT INTO leaves (employee_id,type,from_date,to_date,reason) VALUES (2,'annual','2026-12-01','2026-12-02','ZZLEAKREASON')`).run();
db.prepare(`INSERT INTO advances (employee_id,amount,date,reason) VALUES (2,1234,'2026-11-01','ZZLEAKADV')`).run();
db.prepare(`INSERT INTO adjustments (employee_id,kind,amount,month,reason) VALUES (2,'bonus',55,'2026-11','ZZLEAKADJ')`).run();
db.prepare(`INSERT INTO shift_swaps (requester_id,target_id,date,reason,status) VALUES (2,2,'2026-12-03','ZZLEAKSWAP','pending_manager')`).run();
db.prepare(`INSERT INTO devices (serial,name,branch_id) VALUES ('ZZLEAKSERIAL','ZZLEAKDEV',2)`).run();
db.prepare(`INSERT INTO punches (event_id,employee_code,branch_id,ts,type,method,source) VALUES ('ev1','DEM-9902',2,'2026-11-20T09:00:00','in','pin','kiosk')`).run();
db.prepare(`INSERT INTO fix_requests (employee_id,date,punch_time,type,reason) VALUES (2,'2026-11-20','09:00','in','ZZLEAKFIX')`).run();
db.prepare(`INSERT INTO payroll_runs (month,branch_id,status) VALUES ('2026-10',2,'draft')`).run();
db.prepare(`INSERT INTO payroll_items (run_id,employee_id,code,name,branch,net) VALUES (1,2,'DEM-9902','ZZLEAKNAME','مدينة ب',7000)`).run();
db.prepare(`INSERT INTO branch_loans (employee_id,from_branch_id,to_branch_id,start_date,end_date,note) VALUES (2,2,2,'2026-11-01','2026-11-05','ZZLEAKLOAN')`).run();
const app = express(); app.use(express.json()); app.use(sessionMiddleware);
app.use('/iclock', express.text({ type: '*/*' }), require('../src/iclock').router); app.use('/api/auth', require('../src/auth').router);
const mods = ['routes', 'import', 'system', 'problems', 'assistant']; for (const m of mods) app.use('/api', require('../src/' + m).router);
let base, srv;
test.before(async () => { await new Promise(r => { srv = app.listen(0, () => { base = 'http://127.0.0.1:' + srv.address().port; r(); }); }); });
test.after(() => { srv.close(); });
const call = async (p, tok, method = 'GET', body) => { const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', Cookie: tok ? 'taqum_session=' + tok : '' }, body: body ? JSON.stringify(body) : undefined }); return { s: r.status, t: await r.text() }; };
const routes = []; for (const m of mods) for (const l of require('../src/' + m).router.stack) if (l.route) for (const me of Object.keys(l.route.methods)) routes.push([me.toUpperCase(), l.route.path]);
const MARK = /ZZLEAK|DEM-9902|NID9902|PH9902|7777|1234\.?0?\b/;
const TABLES = ['employees', 'leaves', 'advances', 'adjustments', 'shift_swaps', 'devices', 'punches', 'fix_requests', 'payroll_runs', 'payroll_items', 'branch_loans', 'users', 'role_permissions', 'branches', 'device_employees', 'employee_shifts', 'schedule_overrides', 'shifts', 'advance_overrides', 'advance_payments', 'punch_fixes', 'attendance_daily'];
const snap = () => JSON.stringify(TABLES.map(t => db.prepare(`SELECT * FROM ${t} ORDER BY 1`).all()));
const SKIP = [/^\/auth/, /^\/attendance\/punch$/];
// ids: branch-2 records are id 1 everywhere, except employees (2) and users (3 = the branch-2 HR user)
const fills = (p) => { const emp = /^\/employees/.test(p), usr = /^\/(users|roles)/.test(p); return [emp ? '2' : usr ? '3' : '1'].map(id => p.replace(/:month/g, '2026-11').replace(/:eid/g, '2').replace(/:role/g, 'hr_manager').replace(/:[A-Za-z_]+/g, id)); };
for (const [who, tok] of [['branch-1 HR', 't'], ['branch-1 employee', 'e'], ['signed-out', null]]) {
  test('read sweep: ' + who + ' sees no branch-2 data on any GET route', async () => {
    const leaks = [];
    for (const [m, p] of routes) { if (m !== 'GET' || SKIP.some(r => r.test(p))) continue; for (const u of fills(p)) { for (const q of ['', '?branch_id=2', '?employee_id=2&month=2026-11&date=2026-11-20&from=2026-11-01&to=2026-11-30']) { const r = await call('/api' + u + q, tok); if (r.s === 200 && MARK.test(r.t)) leaks.push(`${p} ${u}${q}: ${(r.t.match(MARK) || [])[0]}`); } } }
    assert.deepStrictEqual([...new Set(leaks)], []);
  });
  test('write sweep: ' + who + ' cannot change branch-2 records through any route', async () => {
    const before = snap(), changed = [];
    for (const [m, p] of routes) { if (m === 'GET' || SKIP.some(r => r.test(p))) continue; for (const u of fills(p)) {
      for (const body of [{}, { employee_id: 2, branch_id: 2, amount: 1, status: 'approved', decision: 'approved', approve: true, action: 'approve', kind: 'bonus', month: '2026-11', date: '2026-11-20', name_ar: 'HACK', base_salary: 1, active: 0, role: 'owner', reason: 'x', note: 'x', allowed: 1 }]) {
        const b = snap(); const r = await call('/api' + u, tok, m, body);
        if (snap() !== b) { if (!/audit/.test(p)) changed.push(`${m} ${u} -> ${r.s}`); /* restore by reloading is impossible; record and stop mutating further */ }
      } } }
    assert.deepStrictEqual(changed, []);
    assert.strictEqual(snap(), before);
  });
}

test('named holes: backup, restore, users list, QR of another branch, employee dashboard, cross-branch swap', async () => {
  let r = await call('/api/backup', 't'); assert.strictEqual(r.s, 403, 'branch HR must not download the whole-company backup');
  r = await call('/api/backup/restore', 't', 'POST', { backup: { app: 'taqum-hr', tables: { branches: [], employees: [] } } }); assert.strictEqual(r.s, 403);
  r = await call('/api/users', 't'); const names = JSON.parse(r.t).users.map(u => u.username); assert.deepStrictEqual(names.sort(), ['b1-emp', 'b1-hr']);
  r = await call('/api/qr-punch/token?branch_id=2', 't'); assert.ok(r.s === 200 ? JSON.parse(r.t).branch !== 'مدينة ب' : true, 'QR must be own branch only');
  r = await call('/api/dashboard?branch_id=2', 'e'); assert.ok(!/DEM-9902/.test(r.t));
  r = await call('/api/me/shift-swaps', 'e', 'POST', { target_id: 2, date: '2030-01-05' }); assert.strictEqual(r.s, 404, 'cannot swap with another branch');
});
test('backup round trip keeps loans, advance plans and device links', async () => {
  db.prepare(`INSERT OR IGNORE INTO advance_overrides (advance_id, month, amount) VALUES (1,'2026-12',100)`).run();
  const before = snap(); const bk = JSON.parse((await call('/api/backup', 'o')).t);
  for (const t of ['branch_loans', 'advance_overrides', 'device_employees']) assert.ok(t in bk.tables, t + ' missing from backup');
  const r = await call('/api/backup/restore', 'o', 'POST', { backup: bk }); assert.strictEqual(r.s, 200, r.t);
  assert.strictEqual(snap(), before, 'restore must give back exactly what was backed up');
});

test('self-dealing: a manager linked to an employee record cannot approve or pay themselves', async () => {
  db.prepare(`INSERT INTO users (id, username, password_hash, display_name, role, employee_id, branch_id, must_change, active, demo) VALUES (9,'self-hr','x','self-hr','hr_manager',3,1,0,1,1)`).run(); sess('s', 9); db.prepare("INSERT OR REPLACE INTO sessions (token,user_id,expires_at) VALUES ('t',2,?)").run(new Date(Date.now()+3600e3).toISOString());
  db.prepare(`INSERT INTO leaves (employee_id,type,from_date,to_date,reason) VALUES (3,'annual','2026-12-10','2026-12-11','mine')`).run();
  const leaveId = db.prepare('SELECT max(id) m FROM leaves').get().m;
  let r = await call(`/api/leaves/${leaveId}/decide`, 's', 'POST', { decision: 'approved' }); assert.strictEqual(r.s, 403);
  r = await call('/api/advances', 's', 'POST', { employee_id: 3, amount: 500, months: 1 }); assert.strictEqual(r.s, 403);
  r = await call('/api/adjustments', 's', 'POST', { employee_id: 3, kind: 'bonus', amount: 500 }); assert.strictEqual(r.s, 403);
  r = await call('/api/employees/3', 's', 'PATCH', { base_salary: 99999 }); assert.strictEqual(r.s, 403);
  r = await call(`/api/leaves/${leaveId}/decide`, 't', 'POST', { decision: 'approved' }); assert.strictEqual(r.s, 200, 'a different HR can still approve it');
});
