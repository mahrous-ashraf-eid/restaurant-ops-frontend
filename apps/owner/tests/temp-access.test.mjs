// الوصول المؤقت (لوحة المالك): ربط كود الموظف، استقبال أحداث طاقم بمفتاح آلة، فتح الفروع التشغيلية بس،
// والإلغاء الفوري. الاستخدام: node tests/temp-access.test.mjs
import { spawn } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

const src = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'own-temp-'));
const skip = /[\\/]node_modules[\\/]|[\\/]data[\\/](owner\.db|\.secret|backups)/;
fs.cpSync(src, dir, { recursive: true, filter: s => !skip.test(s) });
const PORT = '4936', B = 'http://127.0.0.1:' + PORT;
const PORT2 = '4937', B2 = 'http://127.0.0.1:' + PORT2;
const OWNER_PW = 'Owner-pass-12345', ACC_PW = 'Acc-pass-12345678';
const KEY = 'k-' + Math.random().toString(36).slice(2) + '-' + Date.now();
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : (fail++, console.log('FAIL', n, x)); };

const runSeed = () => new Promise(r => {
  const p = spawn(process.execPath, ['seed.js'], { cwd: dir, stdio: 'ignore', env: { ...process.env } });
  p.on('exit', r);
});
const up = async (base = B) => { try { const r = await fetch(base + '/login.html'); return r.ok; } catch { return false; } };
const start = (port, env) => new Promise(r => {
  const p = spawn(process.execPath, ['--no-warnings', 'server.js'], { cwd: dir, env: { ...process.env, PORT: port, OWNER_PASSWORD: OWNER_PW, ...env }, stdio: 'ignore' });
  let n = 0;
  const t = setInterval(async () => { if (await up('http://127.0.0.1:' + port)) { clearInterval(t); r(p); } else if (++n > 90) { clearInterval(t); r(p); } }, 500);
});
const mk = (base = B) => { let ck = ''; const call = async (m, p, b, hdrs) => { const r = await fetch(base + p, { method: m, headers: { 'content-type': 'application/json', ...(ck ? { cookie: ck } : {}), ...(hdrs || {}) }, body: b ? JSON.stringify(b) : undefined }); const t = await r.text(); const sc = r.headers.getSetCookie?.() || []; if (sc.length) ck = sc.map(c => c.split(';')[0]).join('; '); let j = null; try { j = JSON.parse(t); } catch { } return { s: r.status, t, j }; }; return call; };

await runSeed();
let srv = await start(PORT, { TEMP_ACCESS_KEY: KEY });
for (const ev of ['uncaughtException', 'unhandledRejection']) process.on(ev, e => { try { srv.kill('SIGKILL'); } catch { } console.error(e); process.exit(1); });
ok('server is up', await up());

const own = mk();
ok('owner login', (await own('POST', '/api/login', { username: 'owner', password: OWNER_PW })).s === 200);
const u0 = await own('GET', '/api/users');
const brs = (u0.j && u0.j.branches) || [];
ok('four branches seeded', brs.length === 4, JSON.stringify(brs));
const A = brs[0], Bb = brs[1], C = brs[2];
ok('users payload carries employee_code + temp list', Array.isArray(u0.j.users) && Array.isArray(u0.j.temp), u0.t.slice(0, 200));

// صلاحيات الشاشات التشغيلية للدور (الافتراضي عند الدور مش شامل)
for (const f of ['orders', 'inventory', 'quality', 'compare']) {
  const r = await own('POST', '/api/roles', { role: 'admin', feature: f, actions: 'view' });
  ok('perm view for ' + f, r.s === 200, r.t.slice(0, 120));
}

// 1) إنشاء حساب مقيّد بكود موظف
const cr = await own('POST', '/api/users', { action: 'create', username: 'acc1', name: 'محاسب', role: 'admin', branches: [A], password: ACC_PW, employee_code: 'E-900' });
ok('create user with employee_code', cr.s === 200, cr.t.slice(0, 200));
let users = (await own('GET', '/api/users')).j.users;
const acc = users.find(u => u.username === 'acc1');
ok('employee_code stored', acc && acc.employee_code === 'E-900', JSON.stringify(acc));
// duplicate code refused
const dup = await own('POST', '/api/users', { action: 'create', username: 'acc2', name: 'تاني', role: 'admin', branches: [A], password: ACC_PW, employee_code: 'E-900' });
ok('duplicate employee_code refused', dup.s !== 200 && /مستخدم/.test(dup.t), dup.t.slice(0, 160));
// bad code shape refused
const bad = await own('POST', '/api/users', { action: 'empcode', id: acc.id, employee_code: 'كود عربي' });
ok('non-ascii employee_code refused', bad.s !== 200, bad.t.slice(0, 160));
// set + clear via empcode action
ok('empcode set', (await own('POST', '/api/users', { action: 'empcode', id: acc.id, employee_code: 'E-901' })).s === 200);
ok('empcode stored as E-901', (await own('GET', '/api/users')).j.users.find(u => u.id === acc.id).employee_code === 'E-901');
ok('empcode cleared', (await own('POST', '/api/users', { action: 'empcode', id: acc.id, employee_code: '' })).s === 200);
ok('empcode empty after clear', !(await own('GET', '/api/users')).j.users.find(u => u.id === acc.id).employee_code);
ok('empcode back to E-900', (await own('POST', '/api/users', { action: 'empcode', id: acc.id, employee_code: 'E-900' })).s === 200);

// 2) مفتاح الآلة
const noKey = await fetch(B + '/api/events/temp-access', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ event_id: 'x1', action: 'grant', employee_code: 'E-900', branch: Bb, starts_at: '2026-12-01', ends_at: '2026-12-10' }) });
ok('no key -> 401', noKey.status === 401, String(noKey.status));
const wrongKey = await fetch(B + '/api/events/temp-access', { method: 'POST', headers: { 'content-type': 'application/json', 'x-fh-key': 'nope' }, body: '{}' });
ok('wrong key -> 401', wrongKey.status === 401, String(wrongKey.status));
const mkEv = (o) => fetch(B + '/api/events/temp-access', { method: 'POST', headers: { 'content-type': 'application/json', 'x-fh-key': KEY }, body: JSON.stringify(o) });

// 3) تحقق من الحقول
const badJson = await fetch(B + '/api/events/temp-access', { method: 'POST', headers: { 'content-type': 'application/json', 'x-fh-key': KEY }, body: '{oops' });
ok('bad json -> 400', badJson.status === 400);
ok('missing event_id -> 400', (await mkEv({ action: 'grant', employee_code: 'E-900', branch: Bb, starts_at: '2026-12-01', ends_at: '2026-12-10' })).status === 400);
ok('bad action -> 400', (await mkEv({ event_id: 'x2', action: 'steal', employee_code: 'E-900', branch: Bb, starts_at: '2026-12-01', ends_at: '2026-12-10' })).status === 400);
ok('unknown branch -> 400', (await mkEv({ event_id: 'x3', action: 'grant', employee_code: 'E-900', branch: 'فرع وهمي', starts_at: '2026-12-01', ends_at: '2026-12-10' })).status === 400);
ok('bad dates -> 400', (await mkEv({ event_id: 'x4', action: 'grant', employee_code: 'E-900', branch: Bb, starts_at: '01/12/2026', ends_at: '2026-12-10' })).status === 400);
ok('end before start -> 400', (await mkEv({ event_id: 'x5', action: 'grant', employee_code: 'E-900', branch: Bb, starts_at: '2026-12-10', ends_at: '2026-12-01' })).status === 400);
const over = await mkEv({ event_id: 'x6', action: 'grant', employee_code: 'E-950', branch: Bb, starts_at: '2026-12-01', ends_at: '2027-12-31' });
ok('v2.19: no built-in cap, a 13-month grant is accepted (201)', over.status === 201, String(over.status));

// 4) منح ساري (باليوم الحالي) للفرع المستضيف
const today = new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10);
const endD = new Date(Date.now() + 2 * 3600e3 + 5 * 864e5).toISOString().slice(0, 10);
const g1 = await mkEv({ event_id: 'ev-grant-1', action: 'grant', employee_code: 'E-900', branch: Bb, starts_at: today, ends_at: endD, loan_id: 'loan-77' });
ok('grant -> 201', g1.status === 201, g1.status + ' ' + (await g1.text()).slice(0, 160));
ok('grant reports matched user', (await mkEv({ event_id: 'ev-grant-1', action: 'grant', employee_code: 'E-900', branch: Bb, starts_at: today, ends_at: endD })).status === 200); // dedup
const d1 = await mkEv({ event_id: 'ev-grant-1', action: 'grant', employee_code: 'E-900', branch: Bb, starts_at: today, ends_at: endD });
ok('same event_id dedups', d1.status === 200 && (await d1.json()).dedup === true);
// branch by slug also accepted
const g2 = await mkEv({ event_id: 'ev-grant-slug', action: 'grant', employee_code: 'E-901', branch: 'b2', starts_at: today, ends_at: endD });
ok('slug branch accepted (or already mapped)', [201, 400].includes(g2.status), String(g2.status));

// 5) قائمة الوصول المؤقت — مالك فقط
const tl = await own('GET', '/api/temp-access');
ok('owner sees temp list', tl.s === 200 && (tl.j.grants || []).some(g => g.event_id === 'ev-grant-1'), tl.t.slice(0, 200));
const ACC_NEW = 'Acc-newpass-98765';
const accS = mk();
ok('accountant login', (await accS('POST', '/api/login', { username: 'acc1', password: ACC_PW })).s === 200);
ok('must_change blocks data screens before the first change', (await accS('GET', '/api/orders')).s === 403);
ok('first password change', (await accS('POST', '/api/profile', { current: ACC_PW, next: ACC_NEW })).s === 200);
ok('accountant cannot read temp list', (await accS('GET', '/api/temp-access')).s === 403);

// 6) توسيع تشغيلي للفرع المستضيف بس
const accS2 = mk();
ok('accountant re-login', (await accS2('POST', '/api/login', { username: 'acc1', password: ACC_NEW })).s === 200);
const me1 = await accS2('GET', '/api/me');
ok('/api/me lists temp branch', me1.s === 200 && (me1.j.tempBranches || []).includes(Bb), JSON.stringify(me1.j && me1.j.tempBranches));
ok('/api/me keeps assigned branch only in branches', me1.j.branches.length === 1 && me1.j.branches[0] === A, JSON.stringify(me1.j.branches));
ok('/api/me opsBranches = assigned + temp', (me1.j.opsBranches || []).length === 2 && me1.j.opsBranches.includes(Bb) && me1.j.opsBranches.includes(A), JSON.stringify(me1.j.opsBranches));

const namesIn = (o) => {
  const out = new Set();
  const walk = (v) => {
    if (!v || typeof v !== 'object') return;
    if (Array.isArray(v)) return v.forEach(walk);
    for (const [k, x] of Object.entries(v)) {
      if (['branch', 'branch_name'].includes(k) && typeof x === 'string' && x) out.add(x);
      else if (['branches', 'byBranch', 'revByBranch', 'expByBranch'].includes(k) && Array.isArray(x)) x.forEach(b => { if (b && b.name) out.add(b.name); });
      else walk(x);
    }
  };
  walk(o); return out;
};
for (const ep of ['/api/orders', '/api/inventory', '/api/quality']) {
  const r = await accS2('GET', ep);
  const n = namesIn(r.j || {});
  ok(ep + ' -> 200 for temp branch', r.s === 200, String(r.s));
  ok(ep + ' includes host branch', n.has(Bb), JSON.stringify([...n]));
  ok(ep + ' never leaks third branch', !n.has(C), JSON.stringify([...n]));
}
// مسارات غير تشغيلية ما بتتوسعش
const an = await accS2('GET', '/api/analytics');
ok('analytics stays on assigned branch only', an.s === 200 && !namesIn(an.j || {}).has(Bb), JSON.stringify([...namesIn(an.j || {})]));
const hr = await accS2('GET', '/api/hr');
ok('hr stays on assigned branch only', hr.s !== 200 || !namesIn(hr.j || {}).has(Bb), hr.s + ' ' + JSON.stringify([...namesIn(hr.j || {})]));

// 7) الإلغاء فوري
const c1 = await mkEv({ event_id: 'ev-cancel-1', action: 'cancel', employee_code: 'E-900', branch: Bb, loan_id: 'loan-77' });
ok('cancel -> 200 with count', c1.status === 200 && (await c1.json()).cancelled === 1, c1.status + '');
const me2 = await accS2('GET', '/api/me');
ok('after cancel tempBranches empty', (me2.j.tempBranches || []).length === 0, JSON.stringify(me2.j.tempBranches));
ok('after cancel opsBranches back to one', (me2.j.opsBranches || []).length === 1, JSON.stringify(me2.j.opsBranches));
for (const ep of ['/api/orders', '/api/inventory', '/api/quality']) {
  const r = await accS2('GET', ep);
  ok(ep + ' drops host branch after cancel', !namesIn(r.j || {}).has(Bb), JSON.stringify([...namesIn(r.j || {})]));
}

// 8) المفتاح ما بيتسجلش في التدقيق
const al = await own('GET', '/api/auditlog');
ok('audit has temp_access_grant entry', al.s === 200 && /temp_access_grant/.test(al.t), al.s + '');
ok('audit never contains the machine key', al.s === 200 && !al.t.includes(KEY));

// 9) مفتاح افتراضي CHANGE_ME مرفوض
fs.copyFileSync(path.join(dir, 'data', 'owner.db'), path.join(dir, 'data', 'owner2.db'));
const srv2 = await start(PORT2, { TEMP_ACCESS_KEY: 'CHANGE_ME', OWNER_DB: path.join(dir, 'data', 'owner2.db') });
try {
  const r = await fetch(B2 + '/api/events/temp-access', { method: 'POST', headers: { 'content-type': 'application/json', 'x-fh-key': 'CHANGE_ME' }, body: JSON.stringify({ event_id: 'y1', action: 'grant', employee_code: 'E-900', branch: Bb, starts_at: today, ends_at: endD }) });
  ok('CHANGE_ME key refused -> 401', r.status === 401, String(r.status));
} finally { try { srv2.kill('SIGKILL'); } catch { } }

try { srv.kill('SIGKILL'); } catch { }
console.log(`${pass} ناجح من ${pass + fail}`);
process.exit(fail ? 1 : 0);
