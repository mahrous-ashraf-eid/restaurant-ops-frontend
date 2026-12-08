// v0.1.18: سجل الميزات (نفس نمط الكاشير). لكل ميزة اختيارية: شغالة افتراضيًا، ولما تتقفل مساراتها بترجع 403
// والجيران بنفس النتيجة قبل وبعد، والفتح بيرجّعها، وكل تغيير في السجل. ميزات أساسية ما تتقفلش. قيم اختبار بس.
const B = 'http://localhost:3003';
const { FEATURE_REGISTRY } = require('../backend/features.js');
let p = 0, f = 0;
const t = (n, ok, x) => { ok ? p++ : f++; console.log(ok ? 'PASS' : 'FAIL', n, ok ? '' : String(JSON.stringify(x) ?? '').slice(0, 220)); };
async function call(m, path, b, ck) {
  const r = await fetch(B + path, { method: m, headers: { 'content-type': 'application/json', 'x-requested-with': 'cost-app', ...(ck ? { cookie: ck } : {}) }, body: m === 'GET' ? undefined : JSON.stringify(b || {}) });
  const sc = r.headers.get('set-cookie') || '';
  return { s: r.status, ck: sc.split(';')[0], j: await r.json().catch(() => null) };
}
const optional = FEATURE_REGISTRY.filter(x => !x.locked && x.paths.length);
const locked = FEATURE_REGISTRY.filter(x => x.locked);
const probe = async (ck, path) => (await call('GET', path, 0, ck)).s;
(async () => {
  const o = await call('POST', '/api/login', { user: 'owner', password: 'demo1234' });
  const O = o.ck;
  t('دخول المالك', o.s === 200, o.s);
  const g = await call('GET', '/api/features', 0, O);
  t('قايمة الميزات بترجع كل السجل', g.s === 200 && g.j.features.length === FEATURE_REGISTRY.length, g.j && g.j.features.length);
  t('كل ميزة شغالة افتراضيًا ومعاها اسم ووصف وشاشة', g.j.features.every(x => x.enabled === true && x.default === true && x.name_ar && x.desc_ar && x.screen));
  t('المالك يقدر يعدّل', g.j.can_edit === true);
  for (const x of optional) { if (await probe(O, x.paths[0]) === 403) { t('المسار ' + x.paths[0] + ' مش مقفول افتراضيًا', false); break; } }
  t('مفيش ميزة اختيارية مقفولة على داتابيز جديدة', true);
  // موظف: قراءة بس
  const u = await call('POST', '/api/users', { username: 'fr_staff', name: 'موظف', password: 'Staff-pass-12345', role: 'staff', branch_id: 1 }, O);
  let S = null;
  if (u.s === 200) {
    let l = await call('POST', '/api/login', { user: 'fr_staff', password: 'Staff-pass-12345' });
    if (l.s === 200) {
      await call('POST', '/api/password', { old: 'Staff-pass-12345', new: 'Staff-pass-12345z', current: 'Staff-pass-12345', password: 'Staff-pass-12345z' }, l.ck);
      l = await call('POST', '/api/login', { user: 'fr_staff', password: 'Staff-pass-12345z' });
      S = l.ck;
    }
  }
  if (S) {
    const gs = await call('GET', '/api/features', 0, S);
    t('الموظف يقرا القايمة بس (can_edit=false)', gs.s === 200 && gs.j.can_edit === false, [gs.s, gs.j && gs.j.can_edit]);
    t('الموظف ما يقدرش يعدّل (403)', (await call('POST', '/api/features/mods', { enabled: false }, S)).s === 403);
  } else { t('تعذّر إنشاء حساب موظف للاختبار', false, u.s); }
  // قيم غلط
  t('مفتاح مجهول 404', (await call('POST', '/api/features/nope', { enabled: false }, O)).s === 404);
  t('قيمة غلط 400', (await call('POST', '/api/features/mods', { enabled: 'maybe' }, O)).s === 400);
  t('ميزة أساسية ما تتقفلش 400', (await call('POST', '/api/features/' + locked[0].key, { enabled: false }, O)).s === 400);
  // v0.1.19: شكل قسم الميزات — عنوان بعدد + سويتش تحكم (مش زر ممتلئ متكرر)
  const html2 = await (await fetch(B + '/')).text();
  t('قسم الميزات له عنوان مع عدد', html2.includes('ميزة اختيارية'));
  t('التحكم سويتش (role=switch + knob) مش زر ممتلئ', html2.includes('role="switch"') && html2.includes('.sw .knob'));
  const me = await call('GET', '/api/me', 0, O);
  t('ME بيبعت حالة الميزات عشان القايمة تخفي المقفول', !!(me.j && me.j.features && me.j.features.menu !== undefined), me.j && me.j.features);
  // عزل كل ميزة
  const snap = async () => { const r = {}; for (const x of optional) r[x.key] = await probe(O, x.paths[0]); return r; };
  const base = await snap();
  for (const x of optional) {
    const off = await call('POST', '/api/features/' + x.key, { enabled: false }, O);
    const after = await snap();
    let ok = off.s === 200;
    for (const path of x.paths) { const r = await call('GET', path, 0, O); if (r.s !== 403 || (r.j && r.j.error !== 'feature_disabled')) { ok = false; break; } }
    const list = await call('GET', '/api/features', 0, O);
    if (list.j.features.find(y => y.key === x.key).enabled !== false) ok = false;
    for (const y of optional) if (y.key !== x.key && after[y.key] !== base[y.key]) ok = false;
    const back = await call('POST', '/api/features/' + x.key, { enabled: true }, O);
    const restored = await snap();
    if (back.s !== 200 || JSON.stringify(restored) !== JSON.stringify(base)) ok = false;
    const aud = await call('GET', '/api/audit', 0, O);
    const at = JSON.stringify(aud.j || '');
    if (!(at.includes('feature.toggle') && at.includes(x.key + ' 1 -> 0') && at.includes(x.key + ' 0 -> 1'))) ok = false;
    t('عزل «' + x.key + '»: قفل يرفض 403، الجيران ما اتأثروش، فتح يرجّعها، وفي السجل', ok, [off.s, back.s]);
  }
  console.log(p + ' ناجح من ' + (p + f)); process.exit(f ? 1 : 0);
})();
