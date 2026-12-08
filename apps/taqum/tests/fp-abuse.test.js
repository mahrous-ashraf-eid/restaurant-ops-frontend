'use strict';
/* Fingerprint devices linked to employees: several devices per branch, per-device enroll ids, restricted devices, branch isolation. */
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
app.use('/iclock', express.text({ type: '*/*' }), require('../src/iclock').router); app.use('/api/auth', require('../src/auth').router); app.use('/api', require('../src/routes').router);
let base, srv;
test.before(async () => { await new Promise(r => { srv = app.listen(0, () => { base = 'http://127.0.0.1:' + srv.address().port; r(); }); }); });
test.after(() => { srv.close(); });
const call = async (p, tok, method = 'GET', body) => { const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', Cookie: 'taqum_session=' + tok }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} return { s: r.status, t, j }; };




const punch = (sn, enroll, ts) => fetch(base + '/iclock/cdata?SN=' + sn + '&table=ATTLOG', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: `${enroll}\t${ts}\t1\t0\n` }).then(r => r.text());
const n = () => db.prepare('SELECT COUNT(*) n FROM punches').get().n;
const cairoNow = (addMin = 0) => { const d = new Date(Date.now() + addMin * 60000 + 2 * 3600e3); return d.toISOString().slice(0, 19).replace('T', ' '); };
test('fingerprint abuse: spoofed, unapproved, cross-branch, future, replay', async () => {
  const d = (await call('/api/devices', 't', 'POST', { serial: 'ZK-FP-1', active: true })).j.id; assert.ok(d);
  await call(`/api/devices/${d}/employees`, 't', 'POST', { employee_id: 1, enroll_id: 11 });
  // spoofed serial never registered: no punch
  let b = n(); await punch('ZK-FAKE-9', 1, '2026-11-20 09:00:00'); assert.strictEqual(n(), b, 'unknown serial');
  // cross-branch employee on a branch-1 device
  await punch('ZK-FP-1', 2, '2026-11-20 09:00:00'); assert.strictEqual(n(), b, 'branch-2 employee refused on branch-1 device');
  // future timestamp
  await punch('ZK-FP-1', 11, cairoNow(120)); assert.strictEqual(n(), b, 'future ts refused');
  // garbage timestamp
  await punch('ZK-FP-1', 11, 'not-a-date'); assert.strictEqual(n(), b, 'bad ts refused');
  // good punch, then replay within 60s is collapsed
  await punch('ZK-FP-1', 11, '2026-11-20 09:00:00'); assert.strictEqual(n(), b + 1);
  await punch('ZK-FP-1', 11, '2026-11-20 09:00:20'); assert.strictEqual(n(), b + 1, 'replay within 60s collapsed');
  // allowed_ips: an address that is not ours blocks the device
  assert.strictEqual((await call(`/api/devices/${d}`, 't', 'PATCH', { allowed_ips: '10.9.9.9' })).s, 200);
  await punch('ZK-FP-1', 11, '2026-11-20 13:00:00'); assert.strictEqual(n(), b + 1, 'ip not on the allow-list');
  assert.strictEqual((await call(`/api/devices/${d}`, 't', 'PATCH', { allowed_ips: "x';--" })).s, 400, 'bad ip list rejected');
  assert.strictEqual((await call(`/api/devices/${d}`, 't', 'PATCH', { allowed_ips: '127.0.0.1' })).s, 200);
  await punch('ZK-FP-1', 11, '2026-11-20 13:00:00'); assert.strictEqual(n(), b + 2, 'allowed ip works');
  // another branch HR cannot edit this device
  assert.strictEqual((await call(`/api/devices/${d}`, 'm', 'PATCH', { allowed_ips: '' })).s >= 400, true);
});
test('fingerprint abuse: pending-device flood is capped and kiosk needs a session', async () => {
  for (let i = 0; i < 8; i++) await punch('ZK-FLOOD-' + i, 1, '2026-11-20 09:00:00');
  const c = db.prepare("SELECT COUNT(*) n FROM devices WHERE serial LIKE 'ZK-FLOOD-%'").get().n;
  assert.ok(c <= 3, 'at most 3 new serials per IP per hour, got ' + c);
  assert.strictEqual((await call('/api/attendance/punch', null, 'POST', { code: 'DEM-0001', pin: '1234' })).s, 401);
  assert.strictEqual((await call('/api/attendance/punch', 't', 'POST', { code: 'DEM-0002', pin: '1234' })).s, 401, 'branch kiosk refuses other branch, same answer as wrong PIN or no branch check leaks nothing');
});
test('fingerprint abuse: closed payroll month refuses new punches', async () => {
  db.prepare("INSERT INTO payroll_runs (month, branch_id, status) VALUES ('2026-10',1,'final')").run();
  const r = await recordPunch({ employeeCode: 'DEM-0001', ts: '2026-10-05 09:00:00', type: 'in', source: 'terminal', deviceId: 'ZK-FP-1' });
  assert.strictEqual(r.ok, false); assert.strictEqual(r.error, 'period_closed');
});
