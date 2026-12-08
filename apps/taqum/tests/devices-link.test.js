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



const punch = (sn, enroll, ts = '2026-11-20 09:00:00') => fetch(base + '/iclock/cdata?SN=' + sn + '&table=ATTLOG', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: `${enroll}\t${ts}\t1\t0\n` }).then(r => r.text());
const punches = (code) => db.prepare('SELECT device_id FROM punches WHERE employee_code=?').all(code).map(x => x.device_id);
test('several devices per branch; links, custom enroll ids, restricted device', async () => {
  const d1 = (await call('/api/devices', 't', 'POST', { serial: 'ZK-T-ENTRANCE', name: 'المدخل', active: true })).j.id;
  const d2 = (await call('/api/devices', 't', 'POST', { serial: 'ZK-T-KITCHEN', name: 'المطبخ', active: true })).j.id;
  assert.ok(d1 && d2);
  assert.strictEqual(db.prepare('SELECT branch_id FROM devices WHERE id=?').get(d1).branch_id, 1, 'branch comes from the HR user, not the client');
  assert.strictEqual((await call('/api/devices', 't', 'POST', { serial: 'ZK-T-ENTRANCE' })).s, 409, 'duplicate serial');
  for (const bad of ['', 'a b', "x';--", 'ab', 'x'.repeat(41), 5]) assert.strictEqual((await call('/api/devices', 't', 'POST', { serial: bad })).s, 400, String(bad));
  // employee 1 linked to BOTH devices, with a different number on each
  assert.strictEqual((await call(`/api/devices/${d1}/employees`, 't', 'POST', { employee_id: 1, enroll_id: 77 })).s, 200);
  assert.strictEqual((await call(`/api/devices/${d2}/employees`, 't', 'POST', { employee_id: 1, enroll_id: 5 })).s, 200);
  assert.strictEqual((await call(`/api/devices/${d2}/employees`, 't', 'POST', { employee_id: 3, enroll_id: 5 })).s, 409, 'same number on one device for two people is refused');
  await punch('ZK-T-ENTRANCE', 77, '2026-11-20 09:00:00'); await punch('ZK-T-KITCHEN', 5, '2026-11-20 17:00:00');
  assert.deepStrictEqual(punches('DEM-0001').sort(), ['ZK-T-ENTRANCE', 'ZK-T-KITCHEN'], 'the same person punches on both devices with each device number');
  assert.strictEqual((await call(`/api/devices/${d1}/employees`, 't', 'POST', { employee_id: 1, enroll_id: 'abc' })).s, 400);
  assert.strictEqual((await call(`/api/devices/${d1}/employees`, 't', 'POST', { employee_id: 999, enroll_id: 3 })).s, 400, 'unknown employee');
  const dl = await call('/api/employees/1/devices', 't'); assert.strictEqual(dl.j.devices.length, 2);
  // restricted device: unlinked numbers are refused
  await call(`/api/devices/${d1}`, 't', 'PATCH', { restrict_assigned: 1 });
  const before = db.prepare('SELECT COUNT(*) n FROM punches').get().n;
  await punch('ZK-T-ENTRANCE', 1, '2026-11-21 09:00:00'); // employee number 1 is NOT linked here under that number (his number is 77)
  assert.strictEqual(db.prepare('SELECT COUNT(*) n FROM punches').get().n, before, 'restricted device refuses an unlinked number');
  await punch('ZK-T-ENTRANCE', 77, '2026-11-21 09:00:00'); assert.strictEqual(db.prepare('SELECT COUNT(*) n FROM punches').get().n, before + 1);
  // an open (unrestricted) device keeps the old numbering
  await punch('ZK-T-KITCHEN', 3, '2026-11-21 09:00:00'); assert.ok(punches('DEM-0003').includes('ZK-T-KITCHEN'), 'open device still maps number 3 to employee 3 (same branch)');
  await punch('ZK-T-KITCHEN', 2, '2026-11-21 09:00:00'); assert.ok(!punches('DEM-0002').includes('ZK-T-KITCHEN'), 'a branch-1 device refuses a branch-2 employee');
  // inactive device is not trusted
  await call(`/api/devices/${d2}`, 't', 'PATCH', { active: false }); const b2 = db.prepare('SELECT COUNT(*) n FROM punches').get().n;
  await punch('ZK-T-KITCHEN', 5, '2026-11-22 09:00:00'); assert.strictEqual(db.prepare('SELECT COUNT(*) n FROM punches').get().n, b2);
  // branch link in one click
  const d3 = (await call('/api/devices', 't', 'POST', { serial: 'ZK-T-BAR', active: true })).j.id;
  const bl = await call(`/api/devices/${d3}/employees/branch`, 't', 'POST'); assert.strictEqual(bl.j.linked, 2, 'only active employees of the branch');
  // unlink
  assert.strictEqual((await call(`/api/devices/${d1}/employees/1`, 't', 'DELETE')).s, 200); assert.strictEqual((await call(`/api/devices/${d1}/employees`, 't')).j.employees.length, 0);
});
test('permissions and branch isolation for devices', async () => {
  const d = db.prepare("SELECT id FROM devices WHERE serial='ZK-T-ENTRANCE'").get().id;
  assert.ok(!(await call('/api/devices', 'm')).j.devices.some(x => x.serial.startsWith('ZK-T')), 'b3 HR does not see b1 devices');
  assert.strictEqual((await call(`/api/devices/${d}/employees`, 'm')).s, 403);
  assert.strictEqual((await call(`/api/devices/${d}/employees`, 'm', 'POST', { employee_id: 2, enroll_id: 9 })).s, 403);
  assert.strictEqual((await call(`/api/devices/${d}`, 'm', 'PATCH', { active: false })).s, 403);
  assert.strictEqual((await call(`/api/devices/${d}/employees/branch`, 'm', 'POST')).s, 403);
  assert.strictEqual((await call('/api/devices', 'm', 'POST', { serial: 'ZK-M-X', branch_id: 1 })).s, 403, 'a foreign branch in the body is refused');
  const md = (await call('/api/devices', 'm', 'POST', { serial: 'ZK-M-DOOR', active: true })).j.id;
  assert.strictEqual(db.prepare('SELECT branch_id FROM devices WHERE id=?').get(md).branch_id, 2, 'branch comes from the session');
  assert.strictEqual((await call(`/api/devices/${md}/employees`, 'm', 'POST', { employee_id: 1, enroll_id: 4 })).s, 403, 'cannot link a b1 employee');
  assert.strictEqual((await call(`/api/devices/${md}/employees`, 'm', 'POST', { employee_id: 2, enroll_id: 4 })).s, 200);
  assert.strictEqual((await call(`/api/devices/${md}`, 'm', 'PATCH', { branch_id: 1 })).s, 403, 'cannot move it to b1');
  assert.strictEqual((await call('/api/devices', 'g')).s, 403, 'GM has no device screen by default'); assert.strictEqual((await call(`/api/devices/${md}/employees`, 'g', 'POST', { employee_id: 2 })).s, 403, 'GM views only');
  assert.strictEqual((await call('/api/devices', 'e')).s, 403, 'employee has no device screen');
  assert.strictEqual((await call('/api/devices/9999/employees', 'o')).s, 404);
  assert.strictEqual((await call('/api/devices', 'o')).j.devices.length >= 4, true, 'owner sees all');
  assert.ok(db.prepare("SELECT 1 FROM audit_log WHERE action='device_employee_linked'").get(), 'audited');
});
