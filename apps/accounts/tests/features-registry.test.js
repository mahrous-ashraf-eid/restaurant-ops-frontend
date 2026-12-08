// v3.3: سجل الميزات (نفس نمط الكاشير). لكل ميزة اختيارية: شغالة افتراضيًا، ولما تتقفل مساراتها بترجع 403
// والجيران بنفس النتيجة قبل وبعد، والفتح بيرجّعها، وكل تغيير في السجل. الميزات الأساسية ما تتقفلش. داتابيز مؤقتة، بورت 4817.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const db = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'acc-feat-')), 't.db');
let pass = 0, fail = 0;
const ok = (n, c, x) => { c ? pass++ : (fail++, console.log('FAIL', n, c ? '' : JSON.stringify(x === undefined ? '' : x).slice(0, 200))); };
const B = 'http://127.0.0.1:4817';
const J = { 'content-type': 'application/json', 'x-requested-with': 'ledger' };
const { FEATURE_REGISTRY } = require('../features.js');
const optional = FEATURE_REGISTRY.filter((f) => !f.locked && f.paths.length);
const locked = FEATURE_REGISTRY.filter((f) => f.locked);
(async () => {
  const srv = spawn('node', ['--no-warnings', 'server.js'], { cwd: path.resolve(__dirname, '..'), env: { ...process.env, PORT: '4817', ACC_DB: db, ACC_OWNER_PASSWORD: 'acc-test-pass-1' }, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 2000));
  const login = (u, p) => fetch(B + '/api/login', { method: 'POST', headers: J, body: JSON.stringify({ username: u, password: p }) });
  const lg = await login('owner', 'acc-test-pass-1');
  const H = { ...J, cookie: (lg.headers.get('set-cookie') || '').split(';')[0] };
  const call = async (m, p, body, h = H) => { const r = await fetch(B + p, { method: m, headers: h, body: m === 'GET' ? undefined : JSON.stringify(body || {}) }); return { s: r.status, j: await r.json().catch(() => null) }; };

  const g = await call('GET', '/api/features');
  ok('قايمة الميزات بترجع كل السجل', g.s === 200 && g.j.features.length === FEATURE_REGISTRY.length, [g.s, g.j && g.j.features.length]);
  ok('كل ميزة شغالة افتراضيًا ومعاها اسم ووصف وشاشة', g.j.features.every((f) => f.enabled === true && f.default === true && f.name_ar && f.desc_ar && f.screen));
  ok('الإدارة العليا تقدر تعدّل', g.j.can_edit === true);
  const me = await call('GET', '/api/me');
  ok('/api/me بيبعت حالة الميزات', !!(me.j && me.j.features && me.j.features.assets !== undefined));
  const appjs = await (await fetch(B + '/app.js')).text();
  ok('الواجهة فيها سويتش (role=switch) مش زر ممتلئ', appjs.includes('role="switch"') && appjs.includes('data-fk'));
  ok('الواجهة فيها عنوان القسم مع عدد الميزات', appjs.includes('ميزات اختيارية'));

  // مستخدم مش إدارة عليا
  ok('إنشاء مدير مالي', (await call('POST', '/api/users', { username: 'fm2', name: 'مدير مالي', role: 'financial_manager', password: 'Fm-pass-12345' })).s < 300);
  const fl = await login('fm2', 'Fm-pass-12345');
  const HF = { ...J, cookie: (fl.headers.get('set-cookie') || '').split(';')[0] };
  const gf = await call('GET', '/api/features', null, HF);
  ok('غير الإدارة العليا يقرا بس (can_edit=false)', gf.s === 200 && gf.j.can_edit === false, [gf.s, gf.j && gf.j.can_edit]);
  ok('غير الإدارة العليا ما يعدّلش (403)', (await call('POST', '/api/features/assets', { enabled: false }, HF)).s === 403);
  ok('الحالة ما اتغيرتش بعد المنع', (await call('GET', '/api/features')).j.features.find((f) => f.key === 'assets').enabled === true);

  ok('مفتاح مجهول 404', (await call('POST', '/api/features/nope', { enabled: false })).s === 404);
  ok('قيمة غلط 400', (await call('POST', '/api/features/assets', { enabled: 'maybe' })).s === 400);
  ok('ميزة أساسية ما تتقفلش 400', (await call('POST', '/api/features/' + locked[0].key, { enabled: false })).s === 400);

  const snap = async () => { const o = {}; for (const f of optional) o[f.key] = (await call('GET', f.paths[0])).s; return o; };
  const base = await snap();
  ok('مفيش ميزة اختيارية مقفولة افتراضيًا', Object.values(base).every((s) => s !== 403), base);
  for (const f of optional) {
    const off = await call('POST', '/api/features/' + f.key, { enabled: false });
    const after = await snap();
    let good = off.s === 200;
    for (const p of f.paths) { const r = await call('GET', p); if (r.s !== 403 || (r.j && r.j.error !== 'feature_disabled')) { good = false; console.log('  path', p, r.s, r.j && r.j.error); } }
    const list = await call('GET', '/api/features');
    if (list.j.features.find((x) => x.key === f.key).enabled !== false) good = false;
    const meOff = await call('GET', '/api/me');
    if (meOff.j.features[f.key] !== false) good = false;
    for (const y of optional) if (y.key !== f.key && after[y.key] !== base[y.key]) { good = false; console.log('  neighbor changed', y.key, base[y.key], after[y.key]); }
    const back = await call('POST', '/api/features/' + f.key, { enabled: true });
    const restored = await snap();
    if (back.s !== 200 || JSON.stringify(restored) !== JSON.stringify(base)) good = false;
    const aud = JSON.stringify((await call('GET', '/api/audit')).j || '');
    if (!(aud.includes('feature.toggle') && aud.includes(f.key + ' 1 -> 0') && aud.includes(f.key + ' 0 -> 1'))) good = false;
    ok('عزل «' + f.key + '»: قفل 403 + الجيران ما اتأثروش + فتح يرجّعها + السجل', good, [off.s, back.s]);
  }
  console.log(pass + ' ناجح من ' + (pass + fail));
  try { srv.kill(); } catch {}
  process.exit(fail ? 1 : 0);
})();
