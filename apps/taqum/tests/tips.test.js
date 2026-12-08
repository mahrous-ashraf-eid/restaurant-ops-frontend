'use strict';
/* Tips distribution (الإكراميات): exact piaster math with hand-computed expectations,
   the four methods, restricted permissions (owner/admin only), and audit coverage. */
process.env.TAQUUM_DB = ':memory:';
const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { db } = require('../src/db');
const { seedRolePermissions } = require('../src/permissions');
const { seedPayrollSettings } = require('../src/payroll');
const { sessionMiddleware } = require('../src/auth');
const TIPS = require('../src/tips');

/* ---------- unit: parsePiasters ---------- */
test('parsePiasters accepts pounds and piasters, rejects junk', () => {
  assert.equal(TIPS.parsePiasters('123.45'), 12345);
  assert.equal(TIPS.parsePiasters('100'), 10000);
  assert.equal(TIPS.parsePiasters('0.05'), 5);
  assert.equal(TIPS.parsePiasters(7.5), 750);
  assert.equal(TIPS.parsePiasters('1.234'), null);  // more than 2 decimals
  assert.equal(TIPS.parsePiasters('-5'), null);
  assert.equal(TIPS.parsePiasters('abc'), null);
  assert.equal(TIPS.parsePiasters(''), null);
});

/* ---------- unit: distribute, hand-computed ---------- */
test('distribute: 100.00 over 3 equal shares = 33.34 + 33.33 + 33.33 (no piaster lost)', () => {
  // 10000 piasters / 3 = 3333.33…; the extra piaster goes to the first (remainder tie -> order)
  const s = TIPS.distribute(10000, [1, 1, 1]);
  assert.deepEqual(s, [3334, 3333, 3333]);
  assert.equal(s.reduce((a, b) => a + b, 0), 10000);
});
test('distribute: quarter points stay exact (0.25 vs 0.75 of 10.00)', () => {
  const s = TIPS.distribute(1000, [0.25, 0.75]);
  assert.deepEqual(s, [250, 750]);
});
test('distribute: hours basis with a zero, hand-computed', () => {
  // 123.45 over minutes [60, 30, 0]: 12345*60/90 = 8230 exactly, 12345*30/90 = 4115 exactly
  const s = TIPS.distribute(12345, [60, 30, 0]);
  assert.deepEqual(s, [8230, 4115, 0]);
  assert.equal(s.reduce((a, b) => a + b, 0), 12345);
});
test('distribute: 1 piaster over 3 goes to one person; total always preserved (fuzz)', () => {
  assert.deepEqual(TIPS.distribute(1, [1, 1, 1]), [1, 0, 0]);
  let rng = 12345;
  const rnd = () => (rng = (rng * 1103515245 + 12345) & 0x7fffffff);
  for (let t = 0; t < 200; t++) {
    const total = rnd() % 1000000, n = 1 + (rnd() % 40);
    const basis = Array.from({ length: n }, () => (rnd() % 2000) / 4); // fractions on purpose
    const s = TIPS.distribute(total, basis);
    if (basis.every(b => b === 0)) { assert.equal(s, null); continue; }
    assert.equal(s.reduce((a, b) => a + b, 0), total, `lost piasters: total ${total} basis ${basis}`);
    assert.ok(s.every(x => Number.isInteger(x) && x >= 0));
    s.forEach((x, i) => { if (basis[i] === 0) assert.equal(x, 0, 'zero basis gets zero'); });
  }
});
test('distribute: all-zero basis returns null (no division by zero)', () => {
  assert.equal(TIPS.distribute(500, [0, 0]), null);
});

/* ---------- integration over real HTTP ---------- */
seedRolePermissions(); seedPayrollSettings();
db.prepare(`INSERT INTO branches (id, code, name_ar) VALUES (1,'B1','فرع ١'),(2,'B3','فرع ٤')`).run();
db.prepare(`INSERT INTO employees (id, code, name_ar, branch_id, base_salary, status, platform_role) VALUES
  (1,'DEM-0001','أحمد',1,6000,'active','cashier'),(2,'DEM-0002','محمد',1,5000,'active','kitchen'),
  (3,'DEM-0003','سامي',2,5000,'active','cashier'),(4,'DEM-0004','خالد',1,5000,'inactive','cashier')`).run();
// November attendance: emp1 600 min, emp2 300 min, emp3 300 min (emp4 inactive, no rows)
db.prepare(`INSERT INTO attendance_daily (employee_id, date, branch_id, worked_min, status) VALUES
  (1,'2026-11-03',1,600,'present'),(2,'2026-11-03',1,300,'present'),(3,'2026-11-03',2,300,'present')`).run();
const mk = (id, u, role, br) => db.prepare(`INSERT INTO users (id, username, password_hash, display_name, role, employee_id, branch_id, must_change, active, demo) VALUES (?,?,?,?,?,NULL,?,0,1,1)`).run(id, u, 'x', u, role, br);
mk(1, 'owner', 'owner', null); mk(2, 'hr', 'hr_manager', null); mk(3, 'gm', 'general_manager', null); mk(4, 'emp', 'employee', 1);
db.prepare("UPDATE users SET branches='[1,2]' WHERE id=3").run(); // v0.76: the general manager is branch-bound; this fixture's GM covers both branches
const sess = (t, u) => db.prepare(`INSERT INTO sessions (token, user_id, expires_at) VALUES (?,?,?)`).run(t, u, new Date(Date.now() + 3600e3).toISOString());
sess('o', 1); sess('h', 2); sess('g', 3); sess('e', 4);
const app = express(); app.use(express.json()); app.use(sessionMiddleware); app.use('/api', require('../src/routes').router);
let base, srv;
test.before(async () => { await new Promise(r => { srv = app.listen(0, () => { base = 'http://127.0.0.1:' + srv.address().port; r(); }); }); });
test.after(() => { srv.close(); });
const call = async (p, tok, method = 'GET', body) => { const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', Cookie: 'taqum_session=' + tok }, body: body ? JSON.stringify(body) : undefined }); let j = null; try { j = await r.json(); } catch {} return { s: r.status, j }; };

test('permissions: only owner/admin manage tips; gm reads; hr_manager and employee blocked', async () => {
  assert.equal((await call('/api/tips/runs', 'e')).s, 403);
  assert.equal((await call('/api/tips/points', 'h')).s, 403);              // hr_manager has no tips grant by default
  assert.equal((await call('/api/tips/runs', 'g')).s, 200);                // general_manager reads
  assert.equal((await call('/api/tips/runs', 'e', 'POST', { month: '2026-11', method: 'equal', total: '10' })).s, 403);
  assert.equal((await call('/api/tips/points', 'h', 'PUT', { employee_id: 1, points: 2 })).s, 403);
  assert.equal((await call('/api/tips/points', 'g', 'PUT', { employee_id: 1, points: 2 })).s, 403); // gm is view-only
  assert.equal((await call('/api/tips/points', 'o', 'PUT', { employee_id: 1, points: 0.25 })).s, 200);
});

test('points accept fractions and every edit is audited', async () => {
  assert.equal((await call('/api/tips/points', 'o', 'PUT', { employee_id: 2, points: 0.75 })).s, 200);
  assert.equal((await call('/api/tips/points', 'o', 'PUT', { employee_id: 3, points: 2 })).s, 200);
  assert.equal((await call('/api/tips/points', 'o', 'PUT', { employee_id: 1, points: -1 })).s, 400);
  assert.equal((await call('/api/tips/points', 'o', 'PUT', { employee_id: 99, points: 1 })).s, 404);
  const rows = db.prepare(`SELECT * FROM audit_log WHERE action='tip_points_updated'`).all();
  assert.ok(rows.length >= 3, 'points edits audited');
});

test('method by points: hand-computed quarter-point split', async () => {
  // branch 1 only: emp1=0.25, emp2=0.75 (emp3 lives in branch 2, emp4 inactive). total 12.00 EGP = 1200 piasters.
  // sum = 1 -> emp1: 1200*0.25 = 300, emp2: 1200*0.75 = 900.
  const r = await call('/api/tips/runs', 'o', 'POST', { month: '2026-11', branch_id: 1, method: 'points', total: '12' });
  assert.equal(r.s, 200, JSON.stringify(r.j));
  const d = (await call('/api/tips/runs/' + r.j.run_id, 'o')).j;
  const got = Object.fromEntries(d.items.map(i => [i.employee_id, i.share_piasters]));
  assert.deepEqual(got, { 1: 300, 2: 900 });
  assert.equal(d.items.reduce((a, i) => a + i.share_piasters, 0), 1200, 'distributed = pool exactly');
});

test('method by hours: hand-computed from attendance', async () => {
  // all branches, November: emp1 600 min, emp2 300, emp3 300. total 90.00 = 9000 piasters.
  // emp1: 9000*600/1200 = 4500, emp2: 2250, emp3: 2250.
  const r = await call('/api/tips/runs', 'o', 'POST', { month: '2026-11', branch_id: 0, method: 'hours', total: '90' });
  assert.equal(r.s, 200, JSON.stringify(r.j));
  const d = (await call('/api/tips/runs/' + r.j.run_id, 'o')).j;
  const got = Object.fromEntries(d.items.map(i => [i.employee_id, i.share_piasters]));
  assert.deepEqual(got, { 1: 4500, 2: 2250, 3: 2250 });
  assert.equal(d.items.reduce((a, i) => a + i.share_piasters, 0), 9000);
});

test('method equal and roles; duplicate month+branch refused; export audited', async () => {
  // equal over branch 2 (only emp3): the whole 5.00 = 500 piasters
  let r = await call('/api/tips/runs', 'o', 'POST', { month: '2026-11', branch_id: 2, method: 'equal', total: '5' });
  assert.equal(r.s, 200);
  let d = (await call('/api/tips/runs/' + r.j.run_id, 'o')).j;
  assert.equal(d.items.length, 1); assert.equal(d.items[0].share_piasters, 500);
  // roles with weights cashier=2, kitchen=1 (all branches): basis emp1=2, emp2=1, emp3=2; total 10.00
  assert.equal((await call('/api/tips/role-weights', 'o', 'PUT', { role: 'cashier', weight: 2 })).s, 200);
  assert.equal((await call('/api/tips/role-weights', 'o', 'PUT', { role: 'kitchen', weight: 1 })).s, 200);
  r = await call('/api/tips/runs', 'o', 'POST', { month: '2026-10', branch_id: 0, method: 'roles', total: '10' });
  assert.equal(r.s, 200, JSON.stringify(r.j));
  d = (await call('/api/tips/runs/' + r.j.run_id, 'o')).j;
  const got = Object.fromEntries(d.items.map(i => [i.employee_id, i.share_piasters]));
  assert.deepEqual(got, { 1: 400, 2: 200, 3: 400 }); // 1000 * 2/5, 1/5, 2/5
  assert.equal(d.items.reduce((a, i) => a + i.share_piasters, 0), 1000);
  // same month+branch again -> 409
  assert.equal((await call('/api/tips/runs', 'o', 'POST', { month: '2026-10', branch_id: 0, method: 'equal', total: '10' })).s, 409);
  // bad input
  assert.equal((await call('/api/tips/runs', 'o', 'POST', { month: '2026-13x', branch_id: 0, method: 'equal', total: '10' })).s, 400);
  assert.equal((await call('/api/tips/runs', 'o', 'POST', { month: '2026-10', branch_id: 0, method: 'magic', total: '10' })).s, 400);
  assert.equal((await call('/api/tips/runs', 'o', 'POST', { month: '2026-10', branch_id: 0, method: 'equal', total: '10.005' })).s, 400);
  // export: a run of the GM's own branches is exportable; a company-wide run stays with the owner and admin (v0.76)
  const gr = await call('/api/tips/runs', 'o', 'POST', { month: '2026-08', branch_id: 1, method: 'equal', total: '5' });
  assert.equal(gr.s, 200);
  const csv = await fetch(base + '/api/tips/runs/' + gr.j.run_id + '/csv', { headers: { Cookie: 'taqum_session=g' } });
  assert.equal(csv.status, 200);
  assert.ok((await csv.text()).length > 0);
  const csvAll = await fetch(base + '/api/tips/runs/' + r.j.run_id + '/csv', { headers: { Cookie: 'taqum_session=g' } });
  assert.equal(csvAll.status, 403, 'a company-wide run is owner/admin only');
  assert.ok(db.prepare(`SELECT * FROM audit_log WHERE action='tips_exported'`).all().length >= 1);
  assert.ok(db.prepare(`SELECT * FROM audit_log WHERE action='tips_run_created'`).all().length >= 3, 'run creation audited');
  assert.ok(db.prepare(`SELECT * FROM audit_log WHERE action='tip_role_weight_updated'`).all().length >= 2);
});

test('hours method with no attendance in the month -> clear error, nothing saved', async () => {
  const r = await call('/api/tips/runs', 'o', 'POST', { month: '2025-01', branch_id: 0, method: 'hours', total: '10' });
  assert.equal(r.s, 400);
  assert.equal(r.j.error, 'no_basis');
  assert.equal(db.prepare(`SELECT count(*) n FROM tip_runs WHERE month='2025-01'`).get().n, 0);
});

test('preview computes without saving', async () => {
  const r = await call('/api/tips/preview', 'o', 'POST', { month: '2026-11', branch_id: 0, method: 'equal', total: '9.99' });
  assert.equal(r.s, 200);
  assert.equal(r.j.items.length, 3);
  assert.equal(r.j.distributed, 999); // 9.99 exactly, largest remainder
  assert.equal(r.j.items.reduce((a, i) => a + i.share_piasters, 0), 999);
  assert.equal(db.prepare(`SELECT count(*) n FROM tip_runs WHERE month='2026-11' AND total_piasters=999`).get().n, 0);
});
