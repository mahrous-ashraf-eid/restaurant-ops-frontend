// v2.24: سجل الميزات (نفس نمط الكاشير والتكاليف والحسابات). لكل ميزة اختيارية: شغالة افتراضيًا،
// ولما تتقفل مساراتها بترجع 403 feature_disabled، والجيران بنفس النتيجة قبل وبعد، والفتح بيرجّعها،
// وكل تغيير في السجل. الميزات الأساسية ما تتقفلش. داتابيز مؤقتة، بورت 4961.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wh-feat-'));
const DB = path.join(dir, 'w.db'), PORT = 4961;
let pass = 0, fail = 0;
const t = (m, ok, x) => { if (ok) pass++; else { fail++; console.log('FAIL', m, JSON.stringify(x === undefined ? '' : x).slice(0, 220)); } };
const B = 'http://127.0.0.1:' + PORT;
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function call(m, p, b, ck) {
  const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', 'x-requested-with': 'warehouse-app', ...(ck ? { cookie: ck } : {}) }, body: b === undefined ? undefined : JSON.stringify(b) });
  const tx = await r.text(); let j = null; try { j = JSON.parse(tx); } catch { }
  return { s: r.status, j, ck: (r.headers.get('set-cookie') || '').split(';')[0] };
}
const login = async (u, p) => (await call('POST', '/api/login', { username: u, password: p })).ck;

const { FEATURES } = await import('../features.js');
const optional = FEATURES.filter(f => !f.locked && f.paths.length);
const locked = FEATURES.filter(f => f.locked);

// مسار فحص لكل ميزة اختيارية
const PROBE = {
  waste: ['POST', '/api/waste', {}], count: ['GET', '/api/counts'], po: ['GET', '/api/po'], reorder: ['GET', '/api/reorder'],
  alerts: ['GET', '/api/alerts'], link: ['GET', '/api/keys'], users: ['GET', '/api/users'], backup: ['GET', '/api/backup'],
  roles: ['GET', '/api/roles'], dayclose: ['GET', '/api/day-close/history'], audit: ['GET', '/api/audit'], assistant: ['POST', '/api/assistant', {}],
};

const srv = spawn('node', ['--no-warnings', 'server.js'], {
  cwd: process.env.WH_DIR || path.resolve(import.meta.dirname, '..'),
  env: { ...process.env, PORT: String(PORT), WH_DB: DB, WH_PW_OWNER: 'Owner-pass-12345', WH_PW_AMIN: 'Amin-pass-12345', WH_PW_WORKER1: 'Work-pass-12345', WH_PW_AUDITOR: 'Audit-pass-12345' },
  stdio: 'ignore',
});

try {
  for (let i = 0; i < 60; i++) { try { await fetch(B + '/api/health'); break; } catch { await sleep(250); } }
  const O = await login('owner', 'Owner-pass-12345');
  t('المالك دخل', !!O);

  // 1) السجل نفسه
  t('features.js فيه 19 ميزة (7 أساسية + 12 اختيارية)', FEATURES.length === 19 && locked.length === 7 && optional.length === 12, [FEATURES.length, locked.length, optional.length]);
  const g = await call('GET', '/api/features', undefined, O);
  t('GET /api/features بيرجع كل السجل', g.s === 200 && g.j.features.length === FEATURES.length, [g.s, g.j && g.j.features.length]);
  t('كل ميزة شغالة افتراضيًا ومعاها اسم ووصف وشاشة', g.j.features.every(f => f.enabled === true && f.name_ar && f.desc_ar && f.screen));
  t('الإدارة العليا تقدر تعدّل', g.j.can_edit === true);
  const me = await call('GET', '/api/me', undefined, O);
  t('/api/me بيبعت حالة الميزات', !!(me.j && me.j.features && me.j.features.waste === true && me.j.features.settings === true), me.j && me.j.features);
  const appjs = await (await fetch(B + '/app.js')).text();
  t('الواجهة فيها سويتش role=switch', /role:\s*'switch'|role="switch"/.test(appjs));
  t('الواجهة بتخفي التبويب المقفول', appjs.includes('featOff'));
  t('الواجهة فيها عنوان القسم مع عدد الميزات', appjs.includes('ميزات اختيارية'));
  t('صفوف الميزات عمود واحد (flist)', appjs.includes("class:'flist'") && (await (await fetch(B + '/')).text()).includes('.flist{display:flex;flex-direction:column'));

  // 2) مستخدم مش إدارة عليا
  const W = await login('worker1', 'Work-pass-12345');
  const gw = await call('GET', '/api/features', undefined, W);
  t('غير الإدارة العليا يقرا بس (can_edit=false)', gw.s === 200 && gw.j.can_edit === false, [gw.s, gw.j && gw.j.can_edit]);
  t('غير الإدارة العليا ما يعدّلش (403)', (await call('POST', '/api/features', { key: 'waste', enabled: false }, W)).s === 403);
  t('الحالة ما اتغيرتش بعد المنع', (await call('GET', '/api/features', undefined, O)).j.features.find(f => f.key === 'waste').enabled === true);

  // 3) قيم غير صالحة
  t('مفتاح مجهول 404', (await call('POST', '/api/features', { key: 'nope', enabled: false }, O)).s === 404);
  t('ميزة أساسية ما تتقفلش 400', (await call('POST', '/api/features', { key: 'stock', enabled: false }, O)).s === 400);
  t('قيمة غلط 400', (await call('POST', '/api/features', { key: 'waste', enabled: 'maybe' }, O)).s === 400);
  t('مفيش مفتاح 400', (await call('POST', '/api/features', { enabled: false }, O)).s === 400);

  // 4) عزل كل ميزة: قبل -> مقفولة 403 -> الجيران زي ما هم -> رجوع
  const before = {};
  for (const f of optional) {
    const [m, p, b] = PROBE[f.key];
    const r = await call(m, p, b, O);
    before[f.key] = r.s;
    t('قبل الإقفال: ' + f.key + ' مسارها مش ممنوع', r.s !== 403 || (r.j && r.j.code !== 'feature_disabled'), r.s);
  }
  for (const f of optional) {
    const off = await call('POST', '/api/features', { key: f.key, enabled: false }, O);
    t('إقفال ' + f.key, off.s === 200 && off.j.enabled === false, off.s);
    const [m, p, b] = PROBE[f.key];
    const r = await call(m, p, b, O);
    t('مقفولة: ' + f.key + ' بترجع 403 feature_disabled', r.s === 403 && r.j && r.j.code === 'feature_disabled', [r.s, r.j]);
    // جار مختلف لازم يفضل زي ما كان
    const other = optional.find(x => x.key !== f.key && !Object.keys(before).includes('_'));
    const nb = PROBE[other.key], nr = await call(nb[0], nb[1], nb[2], O);
    t('مقفولة: ' + f.key + ' مش بتأثر على ' + other.key, nr.s === before[other.key], [nr.s, before[other.key]]);
    const on = await call('POST', '/api/features', { key: f.key, enabled: true }, O);
    t('فتح ' + f.key + ' بيرجّعها', on.s === 200 && (await call(m, p, b, O)).s === before[f.key], on.s);
  }

  // 5) البيانات القديمة بتفضل مقروءة: صنف موجود قبل الإقفال، والمخزون بيفضل شغال
  const stockBefore = (await call('GET', '/api/stock', undefined, O)).s;
  await call('POST', '/api/features', { key: 'po', enabled: false }, O);
  const stockOff = await call('GET', '/api/stock', undefined, O);
  t('قفل الموردين مش بيمنع قراءة المخزون', stockOff.s === stockBefore && stockBefore === 200, [stockOff.s, stockBefore]);
  await call('POST', '/api/features', { key: 'po', enabled: true }, O);

  // 6) السجل
  const aud = (await call('GET', '/api/audit', undefined, O)).j;
  const list = Array.isArray(aud) ? aud : (aud && aud.rows) || [];
  const toggles = list.filter(x => x.action === 'feature.toggle');
  t('كل تغيير ميزة متسجل في السجل', toggles.length >= optional.length * 2, toggles.length);
  t('السجل بيقول القيمة قبل وبعد', toggles.some(x => /off إلى on|on إلى off/.test(x.detail || '')), toggles[0] && toggles[0].detail);

  // 7) بعد كل ده كل الميزات رجعت شغالة
  const fin = await call('GET', '/api/features', undefined, O);
  t('كل الميزات رجعت شغالة في الآخر', fin.j.features.every(f => f.enabled === true));
} finally {
  srv.kill();
}
console.log(`\nfeatures-registry: ${pass} ناجح من ${pass + fail}`);
if (fail) { console.log('فشل:', fail); process.exit(1); }
