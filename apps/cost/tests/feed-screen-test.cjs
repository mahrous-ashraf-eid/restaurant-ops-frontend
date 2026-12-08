// v0.1.16: شاشة «الربط مع تطبيق المالك» كانت بتعرض JSON/مسار API/header خام للمستخدم.
// الاختبار بيمنع رجوع العيب: الصفحة المسلّمة ما فيهاش مسار API ولا x-api-key ولا JSON.stringify في شاشة feed،
// وبتحتوي على عناوين عربية وأرقام، والشرائح في صف بيلف (مش بتتراكب على الموبايل)، و/api/owner-feed ما اتغيرش.
const B = 'http://localhost:3003';
let p = 0, f = 0;
const t = (n, ok, x) => { ok ? p++ : f++; console.log(ok ? 'PASS' : 'FAIL', n, ok ? '' : String(JSON.stringify(x) ?? '').slice(0, 300)); };
async function call(m, path, b, ck) {
  const r = await fetch(B + path, { method: m, headers: { 'content-type': 'application/json', 'x-requested-with': 'cost-app', ...(ck ? { cookie: ck } : {}) }, body: m === 'GET' ? undefined : JSON.stringify(b || {}) });
  const sc = r.headers.get('set-cookie') || '';
  return { s: r.status, ck: sc.split(';')[0], j: await r.json().catch(() => null) };
}
(async () => {
  const html = await (await fetch(B + '/')).text();
  t('الصفحة بتتحمّل', html.length > 2000, html.length);
  const i = html.indexOf('async feed()');
  t('دالة شاشة feed موجودة', i > 0, i);
  const body = i > 0 ? html.slice(i, html.indexOf('\n', i)) : '';
  t('مسار /api/owner-feed مش ظاهر كنص في الشاشة', body.length > 0 && !body.includes('/api/owner-feed'), body.slice(0, 120));
  t('x-api-key مش ظاهر في الشاشة', body.length > 0 && !/x-api-key/i.test(body), '');
  t('مفيش JSON.stringify في الشاشة', body.length > 0 && !body.includes('JSON.stringify'), '');
  t('عنوان عربي «الربط مع تطبيق المالك»', body.includes('الربط مع تطبيق المالك'));
  t('الأرقام الأربعة بعناوين عربية', ['المبيعات', 'تكلفة البضاعة المباعة', 'الهالك', 'مجمل الربح'].every(x => body.includes(x)));
  t('جدول «كل فرع» بأسماء الفروع الحقيقية', body.includes('كل فرع') && body.includes("A('branches')"));
  t('قسم «أصناف تحت الحد الأدنى»', body.includes('تحت الحد الأدنى'));
  t('شرائح الفترة في صف بيلف (fchips)', /\.fchips\{[^}]*flex-wrap:wrap/.test(html) && body.includes('class="fchips"'));
  t('مفيش تواريخ UTC خام في الشاشة', !body.includes('toISOString'));
  t('شريحة عدد الأطباق بنص مطابق للبيانات (أطباق، مش أصناف منيو)', body.includes('أطباق بتكلفة محسوبة') && !body.includes('أصناف في المنيو'));
  const o = await call('POST', '/api/login', { user: 'owner', password: 'demo1234' });
  t('دخول المالك', o.s === 200, o.s);
  const r = await call('GET', '/api/owner-feed', 0, o.ck);
  t('owner-feed بيرجع 200', r.s === 200, r.s);
  const j = r.j || {};
  t('نفس الحقول: period/totals/branches/dishes/low_stock', !!(j.period && j.totals && Array.isArray(j.branches) && Array.isArray(j.dishes) && Array.isArray(j.low_stock)), Object.keys(j));
  t('totals فيها revenue/cogs/waste/gross_profit', ['revenue', 'cogs', 'waste', 'gross_profit'].every(k => k in (j.totals || {})), j.totals);
  const sums = {};
  for (const k of ['revenue', 'cogs', 'waste', 'gross_profit']) sums[k] = (j.branches || []).reduce((a, b) => a + (b[k] || 0), 0);
  const diffs = ['revenue', 'cogs', 'waste', 'gross_profit'].map(k => Math.round(((j.totals || {})[k] - sums[k]) * 100) / 100);
  t('إجمالي البطاقات = مجموع صفوف الفروع (فرق أقل من 1 جنيه)', diffs.every(d => Math.abs(d) < 1), diffs);
  console.log(p + ' ناجح من ' + (p + f)); process.exit(f ? 1 : 0);
})();
