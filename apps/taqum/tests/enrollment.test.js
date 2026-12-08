'use strict';
/* Any-device enrollment: creating an employee links the approved branch devices with the employee number; a device code can be entered; unknown devices wait for approval; branch isolation. */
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
test('new employee is linked to approved devices of the branch with a number to type on the device', async () => {
  const d1 = (await call('/api/devices', 't', 'POST', { serial: 'ZK-E-1', name: 'المدخل', active: true })).j.id;
  const d2 = (await call('/api/devices', 't', 'POST', { serial: 'OTHER-MODEL-9', name: 'جهاز تاني', active: true })).j.id;
  const dOff = (await call('/api/devices', 't', 'POST', { serial: 'ZK-E-OFF', name: 'مش معتمد', active: false })).j.id;
  const r = await call('/api/employees', 't', 'POST', { name_ar: 'موظف جديد' });
  assert.strictEqual(r.s, 200);
  assert.strictEqual(r.j.enroll_no, String(r.j.id));
  assert.deepStrictEqual(r.j.enrollment.map(x => x.device_id).sort(), [d1, d2].sort(), 'only approved devices of the branch (any model)');
  assert.ok(!r.j.enrollment.some(x => x.device_id === dOff));
  const en = await call(`/api/employees/${r.j.id}/enrollment`, 't');
  assert.strictEqual(en.s, 200); assert.strictEqual(en.j.linked.length, 2); assert.strictEqual(en.j.free.length, 0);
  // punch with the number works on both devices
  assert.ok((await punch('ZK-E-1', r.j.id)).length >= 0);
  const n = db.prepare("SELECT COUNT(*) c FROM punches WHERE employee_code=?").get(r.j.code).c; assert.strictEqual(n, 1);
  // a code the device gives is entered and replaces the number on that device
  assert.strictEqual((await call(`/api/devices/${d1}/employees`, 't', 'POST', { employee_id: r.j.id, enroll_id: 4242 })).s, 200);
  assert.strictEqual((await call(`/api/employees/${r.j.id}/enrollment`, 't')).j.linked.find(x => x.id === d1).enroll_id, '4242');
});
test('enrollment: employee role, other branch HR and unapproved device are refused', async () => {
  const r = await call('/api/employees', 't', 'POST', { name_ar: 'موظف فرع ١' });
  assert.strictEqual((await call(`/api/employees/${r.j.id}/enrollment`, 'e')).s, 403, 'plain employee');
  assert.strictEqual((await call(`/api/employees/${r.j.id}/enrollment`, 'm')).s, 403, 'other branch HR');
  // unknown device: auto-listed as unapproved, its punches are not trusted
  await punch('NEW-DEVICE-1', r.j.id);
  const dev = db.prepare("SELECT active FROM devices WHERE serial='NEW-DEVICE-1'").get();
  assert.ok(dev && dev.active === 0, 'unknown device waits for approval');
  assert.strictEqual(db.prepare("SELECT COUNT(*) c FROM punches WHERE device_id='NEW-DEVICE-1'").get().c, 0);
  // not-linked-only default: a device keeps accepting employees by number unless restricted
  assert.strictEqual(db.prepare("SELECT restrict_assigned FROM devices WHERE serial='ZK-E-1'").get().restrict_assigned, 0);
});
