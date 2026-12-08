'use strict';
/* Route guard audit: every API route must refuse anonymous callers, and a plain employee (no management features) may only reach the routes on the self-service allow list. */
process.env.TAQUUM_DB = ':memory:';
const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { db } = require('../src/db');
const { seedRolePermissions } = require('../src/permissions');
const { seedPayrollSettings, buildRun } = require('../src/payroll');
const { sessionMiddleware } = require('../src/auth');
const { recordPunch } = require('../src/punches');
seedRolePermissions(); seedPayrollSettings();
db.prepare(`INSERT INTO branches (id, code, name_ar) VALUES (1,'B1','فرع ١'),(2,'B3','فرع ٤'),(3,'B2','فرع ٢')`).run();
db.prepare(`INSERT INTO employees (id, code, name_ar, branch_id, base_salary, status) VALUES (1,'DEM-0001','موظف فرع ١',1,6000,'active'),(3,'DEM-0003','موظف فرع ١ 2',1,5000,'active'),(2,'DEM-0002','موظف منصورة',2,5000,'active')`).run();
const mk = (id, u, role, br) => db.prepare(`INSERT INTO users (id, username, password_hash, display_name, role, employee_id, branch_id, must_change, active, demo) VALUES (?,?,?,?,?,NULL,?,0,1,1)`).run(id, u, 'x', u, role, br);
mk(1, 'owner', 'owner', null); mk(5, 'gm', 'general_manager', null); mk(6, 'emp', 'employee', 1); mk(2, 'b1-hr', 'hr_manager', 1); mk(3, 'b3-hr', 'hr_manager', 2); mk(4, 'b2-hr', 'hr_manager', 3);
db.prepare("UPDATE users SET branches='[1,2,3]' WHERE id=5").run(); // v0.76: the general manager is branch-bound; this fixture's GM covers every branch
const sess = (t, u) => db.prepare(`INSERT INTO sessions (token, user_id, expires_at) VALUES (?,?,?)`).run(t, u, new Date(Date.now() + 3600e3).toISOString());
sess('o', 1); sess('g', 5); sess('e', 6); sess('t', 2); sess('m', 3); sess('d', 4);
const app = express(); app.use(express.json()); app.use(sessionMiddleware);
app.use('/iclock', express.text({ type: '*/*' }), require('../src/iclock').router); app.use('/api/auth', require('../src/auth').router); for (const m of ['routes', 'import', 'system', 'problems', 'assistant']) app.use('/api', require('../src/' + m).router);
let base, srv;
test.before(async () => { await new Promise(r => { srv = app.listen(0, () => { base = 'http://127.0.0.1:' + srv.address().port; r(); }); }); });
test.after(() => { srv.close(); });
const call = async (p, tok, method = 'GET', body) => { const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', Cookie: 'taqum_session=' + tok }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} return { s: r.status, t, j }; };
const routes = [];
for (const mod of ['routes', 'import', 'system', 'problems', 'assistant']) for (const l of require('../src/' + mod).router.stack) if (l.route) for (const m of Object.keys(l.route.methods)) routes.push([m.toUpperCase(), l.route.path]);
// routes a signed-in plain employee may use: own profile, own data, kiosk, assistant, own passkey, notifications
const SELF = [/^\/me(\/|$)/, /^\/my(\/|$)/, /^\/assistant/, /^\/passkey/, /^\/kiosk/, /^\/notifications/, /^\/leaves(\/|$)/, /^\/swaps(\/|$)/, /^\/dashboard/, /^\/attendance/, /^\/help/, /^\/feedback/, /^\/bug/];
// open by design: kiosk punch (code + PIN, rate limited); /branches is gated by dashboard view or the integration key; /shift-swaps is gated by swaps view and scoped to the employee's own swaps
const LINK_OPEN = ['GET /link/identity', 'POST /link/request', 'POST /link/confirm']; // ربط التطبيقات: مفتوحة بالتصميم (محلي مباشر أو كود 6 أرقام بحد محاولات)؛ revoke/pending/cancel مقفولة
const ANON_OK = ['POST /attendance/punch', ...LINK_OPEN], EMP_OK = [...LINK_OPEN, 'GET /branches', 'GET /shift-swaps', 'POST /problems', 'GET /system/demo-status']; // problems: any signed-in user may report a bug; demo-status: yes/no only for them (checked below)
const fill = (p) => p.replace(/:[A-Za-z_]+/g, '1');
test('route inventory', () => { assert.ok(routes.length >= 80, 'found ' + routes.length); });
test('anonymous callers are refused on every route', async () => {
  const open = [];
  for (const [m, p] of routes) { const r = await call('/api' + fill(p), null, m, m === 'GET' ? undefined : {}); if (![401, 403, 404, 429].includes(r.s) && !ANON_OK.includes(m + ' ' + p)) open.push(`${m} ${p} -> ${r.s}`); }
  console.log('ANON-OPEN', JSON.stringify(open)); assert.deepStrictEqual(open, [], 'unexpected open routes: ' + open.join(' | '));
});
test('plain employee reaches only self-service routes', async () => {
  const open = [];
  for (const [m, p] of routes) { if (SELF.some(re => re.test(p)) || EMP_OK.includes(m + ' ' + p)) continue; const r = await call('/api' + fill(p), 'e', m, m === 'GET' ? undefined : {}); if (![401, 403].includes(r.s)) open.push(`${m} ${p} -> ${r.s}`); }
  console.log('EMP-OPEN', JSON.stringify(open, null, 1)); assert.deepStrictEqual(open, []);
});

test('demo-status shows counts only to people with settings view', async () => {
  const e = (await call('/api/system/demo-status', 'e')).j; assert.deepStrictEqual(Object.keys(e), ['has_demo']);
  const o = (await call('/api/system/demo-status', 'o')).j; assert.ok(o.counts && o.real);
});
