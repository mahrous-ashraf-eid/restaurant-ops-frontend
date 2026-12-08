'use strict';
/* v0.90: سجل الميزات — 18 ميزة (7 أساسية مقفولة + 11 اختيارية).
   الافتراضي شغال، ومفيش صف = شغال. التعديل للإدارة العليا بس، وكل تغيير في سجل المراجعة.
   ميزة مقفولة: مساراتها 403 feature_disabled، والجيران زي ما هم، والفتح بيرجّعها. */
process.env.TAQUUM_DB = ':memory:';
const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { db } = require('../src/db');
const { seedRolePermissions } = require('../src/permissions');
const { seedPayrollSettings } = require('../src/payroll');
const { sessionMiddleware } = require('../src/auth');
const FF = require('../src/feature-flags');
seedRolePermissions(); seedPayrollSettings();
db.prepare(`INSERT INTO branches (id, code, name_ar) VALUES (1,'B1','فرع ١')`).run();
const mk = (id, u, role) => db.prepare(`INSERT INTO users (id, username, password_hash, display_name, role, employee_id, branch_id, must_change, active, demo) VALUES (?,?,?,?,?,NULL,NULL,0,1,1)`).run(id, u, 'x', u, role);
mk(1, 'owner', 'owner'); mk(2, 'hrm', 'hr_manager');
const sess = (t, u) => db.prepare(`INSERT INTO sessions (token, user_id, expires_at) VALUES (?,?,?)`).run(t, u, new Date(Date.now() + 3600e3).toISOString());
sess('o', 1); sess('h', 2);
const app = express(); app.use(express.json()); app.use(sessionMiddleware);
app.use('/api/auth', require('../src/auth').router);
app.use('/api', FF.gate);
app.use('/api', require('../src/routes').router);
app.use('/api', require('../src/system').router);
let base, srv;
test.before(async () => { await new Promise(r => { srv = app.listen(0, () => { base = 'http://127.0.0.1:' + srv.address().port; r(); }); }); });
test.after(() => { srv.close(); });
const H = (t) => ({ 'Content-Type': 'application/json', Cookie: 'taqum_session=' + t });
const call = async (t, m, p, b) => { const r = await fetch(base + '/api' + p, { method: m, headers: H(t), body: b === undefined ? undefined : JSON.stringify(b) }); let j = null; try { j = await r.json(); } catch (e) { } return { s: r.status, j }; };

const OPTIONAL = FF.FEATURES.filter(f => !f.locked);
const LOCKED = FF.FEATURES.filter(f => f.locked);
const PROBE = { requirements: '/requirements', shifts: '/shifts', leaves: '/leaves', swaps: '/shift-swaps', advances: '/advances', tips: '/tips', devices: '/devices', reports: '/reports/month', integrations: '/integrations', audit: '/audit' };

test('السجل: 18 ميزة، 7 أساسية و11 اختيارية، كلها بأسماء ووصف', () => {
  assert.equal(FF.FEATURES.length, 18);
  assert.equal(LOCKED.length, 7);
  assert.equal(OPTIONAL.length, 11);
  for (const f of FF.FEATURES) { assert.ok(f.name_ar && f.desc_ar, f.key); }
});

test('كل ميزة شغالة افتراضيًا من غير أي صف في قاعدة البيانات', async () => {
  const g = await call('o', 'GET', '/features');
  assert.equal(g.s, 200);
  assert.equal(g.j.features.length, 18);
  assert.ok(g.j.features.every(f => f.enabled === true));
  assert.equal(g.j.can_edit, true);
});

test('/auth/me بيبعت حالة الميزات للواجهة', async () => {
  const me = await call('o', 'GET', '/auth/me');
  assert.equal(me.s, 200);
  assert.equal(me.j.features.tips, true);
  assert.equal(me.j.features.settings, true);
});

test('غير الإدارة العليا يقرا بس وما يعدّلش', async () => {
  const g = await call('h', 'GET', '/features');
  assert.equal(g.s, 200);
  assert.equal(g.j.can_edit, false);
  const p = await call('h', 'POST', '/features', { key: 'tips', enabled: false });
  assert.equal(p.s, 403);
  assert.equal((await call('o', 'GET', '/features')).j.features.find(f => f.key === 'tips').enabled, true);
});

test('قيم غير صالحة: مفتاح مجهول 404، ميزة أساسية 400، قيمة غلط 400', async () => {
  assert.equal((await call('o', 'POST', '/features', { key: 'nope', enabled: false })).s, 404);
  assert.equal((await call('o', 'POST', '/features', { key: 'payroll', enabled: false })).s, 400);
  assert.equal((await call('o', 'POST', '/features', { key: 'tips', enabled: 'maybe' })).s, 400);
});

for (const f of OPTIONAL.filter(x => PROBE[x.key])) test('عزل ' + f.key + ': مقفولة 403 feature_disabled، الجيران زي ما هم، والفتح بيرجّعها', async () => {
  {
    const p = PROBE[f.key];
    const before = (await call('o', 'GET', p)).s;
    assert.notEqual(before, 403, f.key + ' قبل الإقفال');
    const off = await call('o', 'POST', '/features', { key: f.key, enabled: false });
    assert.equal(off.s, 200, f.key);
    const blocked = await call('o', 'GET', p);
    assert.equal(blocked.s, 403, f.key + ' بعد الإقفال');
    assert.equal(blocked.j.error, 'feature_disabled');
    const other = PROBE[Object.keys(PROBE).find(k => k !== f.key && !OPTIONAL.find(x => x.key === k && x.key === f.key))];
    const nb = (await call('o', 'GET', other)).s;
    assert.notEqual(nb, 403, f.key + ' مش بيأثر على ' + other);
    const on = await call('o', 'POST', '/features', { key: f.key, enabled: true });
    assert.equal(on.s, 200);
    assert.equal((await call('o', 'GET', p)).s, before, f.key + ' رجعت');
  }
});

test('الميزة المقفولة بتختفي من التنقل في الواجهة', async () => {
  const app = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'public', 'js', 'app.js'), 'utf8');
  assert.ok(app.includes('featOn(f)'), 'فلتر التنقل');
  const money = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'public', 'js', 'screens-money.js'), 'utf8');
  assert.ok(money.includes('role="switch"') && money.includes('data-fk'), 'سويتش الميزة');
  assert.ok(money.includes('ميزات اختيارية'), 'عنوان القسم مع العدد');
});

test('كل تغيير ميزة متسجل في سجل المراجعة بالقيمة قبل وبعد', async () => {
  await call('o', 'POST', '/features', { key: 'tips', enabled: false });
  await call('o', 'POST', '/features', { key: 'tips', enabled: true });
  const rows = db.prepare("SELECT details FROM audit_log WHERE action='feature.toggle' ORDER BY id DESC LIMIT 4").all();
  assert.ok(rows.length >= 2);
  assert.ok(rows.some(r => /on إلى off|off إلى on/.test(r.details || '')), JSON.stringify(rows));
});

test('كل الميزات رجعت شغالة في الآخر', async () => {
  const g = await call('o', 'GET', '/features');
  assert.ok(g.j.features.every(f => f.enabled === true));
});
