// v2.30: سجل الميزات. لكل ميزة: شغالة افتراضيا، لما تتقفل تختفي والسيرفر يرفض 403 والجيران بنفس النتيجة قبل وبعد. قيم اختبار بس.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FEATURE_REGISTRY } from '../server/features.js';
const B = 'http://localhost:' + (process.env.PORT || 4661) + '/api';
const call = async (m, p, tok, body) => { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { s: r.status, j: await r.json().catch(() => ({})) }; };
const cache = {};
const login = async (u, p, branch) => cache[u] ||= (await call('POST', '/auth/login', null, { username: u, password: p, branch })).j.token; // one login per user: the login rate limit is not what this test measures
const optional = FEATURE_REGISTRY.filter(f => !f.locked && f.paths.length);
const probe = async (tok, f) => (await call('GET', f.paths[0], tok)).s;
const core = ['/products', '/bills', '/shifts/current', '/settings', '/audit'];
const snap = async (tok) => { const o = {}; for (const f of optional) o[f.key] = await probe(tok, f); for (const c of core) o[c] = (await call('GET', c, tok)).s; return o; };

test('كل الميزات شغالة افتراضيا وولا واحدة اتقفلت بالغلط', async () => {
  const own = await login('owner', 'demo-owner-123', 'b2');
  const g = (await call('GET', '/features', own)).j;
  assert.equal(g.features.length, FEATURE_REGISTRY.length);
  for (const f of g.features) { assert.equal(f.enabled, true, f.key); assert.equal(f.default, true); assert.ok(f.name_ar && f.desc_ar && f.screen); }
  for (const f of optional) assert.notEqual(await probe(own, f), 403, f.key);
});
test('الموظف والمدير: يقرا القايمة بس، والتعديل 403 والحالة ما اتغيرتش', async () => {
  const own = await login('owner', 'demo-owner-123', 'b2');
  for (const [u, p, br] of [['manager', 'demo-manager-123', 'b3'], ['cashier', 'demo-cashier-123', 'b1']]) {
    const t = await login(u, p, br);
    const g = (await call('GET', '/features', t)).j; assert.equal(g.can_edit, false);
    assert.equal((await call('PUT', '/features/kitchen', t, { enabled: false })).s, 403);
  }
  assert.equal((await call('GET', '/features', own)).j.features.find(f => f.key === 'kitchen').enabled, true);
});
test('الميزات الأساسية ما تتقفلش، ومفتاح مجهول 404، وقيمة غلط 400', async () => {
  const own = await login('owner', 'demo-owner-123', 'b2');
  for (const f of FEATURE_REGISTRY.filter(x => x.locked)) assert.equal((await call('PUT', '/features/' + f.key, own, { enabled: false })).s, 400, f.key);
  assert.equal((await call('PUT', '/features/nope', own, { enabled: false })).s, 404);
  assert.equal((await call('PUT', '/features/kitchen', own, { enabled: 'maybe' })).s, 400);
  assert.equal((await call('PUT', '/features/kitchen', own, {})).s, 400);
});
for (const f of optional) {
  test(`عزل «${f.key}»: قفل يخفي ويرفض 403، الجيران زي ما هم، وفتح يرجعها`, async () => {
    const own = await login('owner', 'demo-owner-123', 'b2');
    const before = await snap(own);
    assert.equal((await call('PUT', '/features/' + f.key, own, { enabled: false })).s, 200);
    const off = await snap(own);
    for (const p of f.paths) { const r = await call('GET', p, own); assert.equal(r.s, 403, p); assert.equal(r.j.error, 'feature_disabled'); }
    assert.equal((await call('GET', '/features', own)).j.features.find(x => x.key === f.key).enabled, false);
    for (const k of Object.keys(before)) if (k !== f.key && !f.paths.some(p => k === p || k.startsWith(p + '/'))) assert.equal(off[k], before[k], 'الجار ' + k + ' اتأثر');
    assert.equal((await call('PUT', '/features/' + f.key, own, { enabled: true })).s, 200);
    assert.deepEqual(await snap(own), before);
    const log = JSON.stringify((await call('GET', '/audit', own)).j);
    assert.ok(log.includes(`feature.toggle`) && log.includes(`${f.key} 1 -> 0`) && log.includes(`${f.key} 0 -> 1`), 'السجل');
  });
}
test('الدليفري المقفول يرفض طلب توصيل جديد والتيك أواي شغال', async () => {
  const own = await login('owner', 'demo-owner-123', 'b2');
  const list = (await call('GET', '/products', own)).j; const prods = list.products || list.items || list;
  const p = prods.find(x => x.price > 0 && !x.daily_price && !x.track_stock && !x.is_tray && !(x.max_qty > 0));
  // v2.42: a POS sale needs an open shift, so open one before selling
  const cur = await call('GET', '/shifts/current', own);
  if (!(cur.j && (cur.j.id || (cur.j.shift && cur.j.shift.id)))) await call('POST', '/shifts/open', own, { cashier_name: 'اختبار', opening_cash: 1000 });
  await call('PUT', '/features/delivery', own, { enabled: false });
  const d = await call('POST', '/orders', own, { order_type: 'delivery', items: [{ product_id: p.id, qty: 1 }] });
  assert.equal(d.s, 403); assert.equal(d.j.error, 'feature_disabled');
  const t = await call('POST', '/orders', own, { order_type: 'takeaway', items: [{ product_id: p.id, qty: 1 }] });
  assert.equal(t.s < 300, true, 'التيك أواي لازم يشتغل');
  await call('PUT', '/features/delivery', own, { enabled: true });
});
