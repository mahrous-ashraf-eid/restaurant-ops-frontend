// v2.24: سجل الميزات — كل ميزة ليها مفتاح واسم ووصف وتبويب وحالة، القفل بيتسجل في سجل الإجراءات،
// والميزة المقفولة بترد 403 على مساراتها وبتختفي من الشريط، والبيانات القديمة بتفضل مقروءة في التصدير.
// بيفشل على v2.23 (مفيش features.js ولا /api/features). بيشتغل على نسخة في مجلد مؤقت، بورت 4935.
import { spawn } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

const src = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'own-feat-'));
const skip = /[\\/]node_modules[\\/]|[\\/]data[\\/](owner\.db|\.secret|backups)/;
fs.cpSync(src, dir, { recursive: true, filter: s => !skip.test(s) });
const PORT = '4935', B = 'http://127.0.0.1:' + PORT;
const OWNER_PW = 'Owner-pass-12345', ACC_PW = 'Acc-pass-12345678';
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : (fail++, console.log('FAIL', n, x)); };

const runSeed = () => new Promise(r => {
  const p = spawn(process.execPath, ['seed.js'], { cwd: dir, stdio: 'ignore', env: { ...process.env } });
  p.on('exit', r);
});
const up = async () => { try { const r = await fetch(B + '/login.html'); return r.ok; } catch { return false; } };
const start = () => new Promise(r => {
  const p = spawn(process.execPath, ['--no-warnings', 'server.js'], { cwd: dir, env: { ...process.env, PORT, OWNER_PASSWORD: OWNER_PW }, stdio: 'ignore' });
  let n = 0;
  const t = setInterval(async () => { if (await up()) { clearInterval(t); r(p); } else if (++n > 90) { clearInterval(t); r(p); } }, 500);
});
const mk = () => { let ck = ''; const call = async (m, p, b) => { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', ...(ck ? { cookie: ck } : {}) }, body: b ? JSON.stringify(b) : undefined }); const t = await r.text(); const sc = r.headers.getSetCookie?.() || []; if (sc.length) ck = sc.map(c => c.split(';')[0]).join('; '); return { s: r.status, t, h: r.headers }; }; return call; };
const J = (r) => { try { return JSON.parse(r.t); } catch { return null; } };

// ---------- قراءة الملفات: السجل والواجهة ----------
const reg = fs.readFileSync(path.join(src, 'features.js'), 'utf8');
const appjs = fs.readFileSync(path.join(src, 'public/app.js'), 'utf8');
const css = fs.readFileSync(path.join(src, 'public/styles.css'), 'utf8');
const srvjs = fs.readFileSync(path.join(src, 'server.js'), 'utf8');
ok('features.js موجود', fs.existsSync(path.join(src, 'features.js')));
const entries = [...reg.matchAll(/\{ key: '([a-z]+)', name_ar: '([^']+)', desc_ar: '([^']+)', tab: (null|'[a-z]+')/g)];
ok('السجل فيه ١٩ ميزة على الأقل', entries.length >= 19, 'لقيت ' + entries.length);
ok('كل ميزة ليها مفتاح واسم عربي ووصف', entries.every(e => e[1] && e[2] && e[3].length > 8));
ok('المفاتيح مش مكررة', new Set(entries.map(e => e[1])).size === entries.length);
ok('فيه ميزات أساسية وفيه اختيارية', /locked: true/.test(reg) && entries.filter(e => !/locked: true/.test(reg.slice(e.index, e.index + 400))).length >= 10);
ok('الافتراضي شغالة لو مفيش صف', /return r \? Number\(r\.enabled\) === 1 : true/.test(srvjs));
ok('البوابة بترد feature_disabled', /feature_disabled/.test(srvjs));
ok('الشاشة فيها سويتش ونمط الصف', /fx-sw/.test(appjs) && /\.fx-row/.test(css) && /\.fx-state/.test(css));
ok('الشريط بيتبع الحالة', /function applyNav\(me\)/.test(appjs) && /me\.features\.includes\(t\)/.test(appjs));

await runSeed();
let srv = await start();
for (const ev of ['uncaughtException', 'unhandledRejection']) process.on(ev, e => { try { srv.kill('SIGKILL'); } catch {} console.error(e); process.exit(1); });
const done = () => { try { srv.kill('SIGKILL'); } catch {} console.log(`${pass} ناجح من ${pass + fail}`); process.exit(fail ? 1 : 0); };
ok('السيرفر اشتغل', await up());

const own = mk();
ok('دخول المالك', (await own('POST', '/api/login', { username: 'owner', password: OWNER_PW })).s === 200);

// ---------- القائمة الافتراضية ----------
const F0 = J(await own('GET', '/api/features'));
ok('GET /api/features بيرد', !!F0 && F0.ok === true);
ok('المالك يقدر يدير الميزات', F0.canManage === true);
const fl = (F0 && F0.features) || [];
ok('كل الميزات شغالة من الأول', fl.length >= 19 && fl.every(f => f.enabled === true), 'عدد ' + fl.length);
ok('كل صف فيه اسم ووصف وحالة', fl.every(f => f.name_ar && f.desc_ar && typeof f.enabled === 'boolean'));
ok('الأساسية معلّمة', fl.filter(f => f.locked).length >= 4);

// ---------- الميزة الأساسية مينفعش تتقفل ----------
const lockedKey = (fl.find(f => f.locked) || {}).key;
ok('قفل ميزة أساسية مرفوض', (await own('POST', '/api/features', { key: lockedKey, enabled: false })).s === 400);
ok('مفتاح غلط مرفوض', (await own('POST', '/api/features', { key: 'nope', enabled: false })).s === 400);

// ---------- ميزة اختيارية: 403 + اختفاء من /api/me + سجل ----------
const before = J(await own('GET', '/api/me'));
ok('compare شغالة قبل القفل', before.features.includes('compare') && before.flags.compare === true);
const cmpOn = (await own('GET', '/api/compare')).s;
ok('GET /api/compare 200 وهي شغالة', cmpOn === 200, 'status ' + cmpOn);
ok('قفل compare', (await own('POST', '/api/features', { key: 'compare', enabled: false })).s === 200);
const cmpOff = await own('GET', '/api/compare');
ok('GET /api/compare 403 بعد القفل', cmpOff.s === 403, 'status ' + cmpOff.s);
ok('الرد فيه feature_disabled', J(cmpOff) && J(cmpOff).error === 'feature_disabled');
const after = J(await own('GET', '/api/me'));
ok('compare اختفت من features', !after.features.includes('compare'));
ok('الحالة في flags مقفولة', after.flags.compare === false);
ok('overview لسه شغالة (عزل)', (await own('GET', '/api/overview')).s === 200);
ok('finance لسه شغالة (عزل)', (await own('GET', '/api/finance')).s === 200);
ok('التصدير لسه مقروء (البيانات القديمة)', (await own('GET', '/api/export/sales.csv')).s === 200);
const al = J(await own('GET', '/api/auditlog'));
const rows = (al && (al.rows || al.entries || al.log)) || [];
ok('القفل اتسجل في سجل الإجراءات', JSON.stringify(rows).includes('feature_toggle'), 'صفوف ' + rows.length);

// ---------- الرجوع شغالة ----------
ok('إرجاع compare شغالة', (await own('POST', '/api/features', { key: 'compare', enabled: true })).s === 200);
ok('GET /api/compare رجع 200', (await own('GET', '/api/compare')).s === 200);

// ---------- موظف مش من الإدارة العليا ----------
const br = (J(await own('GET', '/api/users')).branches || [])[0];
ok('إنشاء مدير', (await own('POST', '/api/users', { action: 'create', username: 'adm1', name: 'adm', role: 'admin', branch: br, password: ACC_PW })).s === 200);
const adm = mk();
await adm('POST', '/api/login', { username: 'adm1', password: ACC_PW });
await adm('POST', '/api/profile', { current: ACC_PW, next: ACC_PW + 'x' });
const adm2 = mk();
ok('دخول المدير', (await adm2('POST', '/api/login', { username: 'adm1', password: ACC_PW + 'x' })).s === 200);
const FA = J(await adm2('GET', '/api/features'));
ok('المدير يشوف القائمة بس مش يدير', !!FA && FA.canManage === false, JSON.stringify(FA && FA.canManage));
ok('المدير مرفوض يقفل ميزة', (await adm2('POST', '/api/features', { key: 'quality', enabled: false })).s === 403);
ok('الميزة ما اتقفلتش بسببه', J(await own('GET', '/api/features')).features.find(f => f.key === 'quality').enabled === true);

// ---------- قفل ميزة تانية: كل مساراتها ----------
ok('قفل الطلبات', (await own('POST', '/api/features', { key: 'orders', enabled: false })).s === 200);
for (const p of ['/api/orders', '/api/live-orders', '/api/records'])
  ok('403 على ' + p, (await own('GET', p)).s === 403, 'status ' + (await own('GET', p)).s);
ok('المخزون لسه شغال (عزل)', (await own('GET', '/api/inventory')).s === 200);

done();
