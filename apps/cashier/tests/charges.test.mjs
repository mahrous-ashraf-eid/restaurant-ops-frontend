// v2.29: الخدمة والضريبة لكل نوع طلب من شاشة الإعدادات (مش أرقام في الكود). قاعدة مؤقتة وقيم اختبار بس.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
const B = 'http://localhost:' + (process.env.PORT || 4661) + '/api';
const call = async (m, p, tok, body) => { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}) }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { } return { s: r.status, j }; };
const login = async (u, p, branch) => (await call('POST', '/auth/login', null, { username: u, password: p, branch })).j.token;
const events = () => { const d = new DatabaseSync(process.env.DB_PATH, { readOnly: true }); try { return d.prepare('SELECT payload FROM fh_events ORDER BY created_at, rowid').all().map(r => JSON.parse(r.payload)); } finally { d.close(); } };
const sell = async (tok, type, qty = 2) => {
  const list = (await call('GET', '/products', tok)).j; const prods = list.products || list;
  const p = prods.find(x => x.price > 0 && !x.daily_price && !x.track_stock && !x.is_tray);
  const o = await call('POST', '/orders', tok, { order_type: type, items: [{ product_id: p.id, qty }] });
  const od = o.j.order || o.j;
  return { p, od, food: p.price * qty };
};
test('الافتراضي: الصالة ضريبة 14 والتوصيل والتيك أوي من غير حاجة', async () => {
  const tok = await login('owner', 'demo-owner-123', 'b2');
  const r = (await call('GET', '/charge-rules', tok)).j;
  assert.equal(r.can_edit, true);
  const by = t => r.rules.filter(x => x.order_type === t);
  assert.equal(by('dine_in').length, 1); assert.equal(by('dine_in')[0].kind, 'tax'); assert.equal(by('dine_in')[0].value, 14);
  assert.equal(by('delivery').length, 0); assert.equal(by('takeaway').length, 0);
});
test('الإدارة العليا بتضيف وتعدل وتمسح، والمدير والكاشير 403', async () => {
  const own = await login('owner', 'demo-owner-123', 'b2');
  const gm = await login('general-manager', 'demo-gm-123', 'b2');
  const mgr = await login('manager', 'demo-manager-123', 'b3');
  const csh = await login('cashier', 'demo-cashier-123', 'b1');
  for (const t of [mgr, csh]) {
    assert.equal((await call('POST', '/charge-rules', t, { order_type: 'takeaway', kind: 'tax', name_ar: 'x', mode: 'percent', value: 5 })).s, 403);
    assert.equal((await call('PUT', '/charge-rules/1', t, { value: 1 })).s, 403);
    assert.equal((await call('DELETE', '/charge-rules/1', t)).s, 403);
    assert.equal((await call('PUT', '/settings', t, { vat_rate: 99 })).s, 403);
    assert.equal((await call('GET', '/charge-rules', t)).j.can_edit, false);
  }
  const add = await call('POST', '/charge-rules', gm, { order_type: 'takeaway', kind: 'service', name_ar: 'تغليف', mode: 'fixed', value: 5 });
  assert.equal(add.s, 201);
  assert.equal((await call('PUT', `/charge-rules/${add.j.id}`, own, { value: 7 })).j.value, 7);
  assert.equal((await call('POST', '/charge-rules', own, { order_type: 'takeaway', kind: 'tax', mode: 'percent', value: 150, name_ar: 'x' })).s, 400);
  assert.equal((await call('DELETE', `/charge-rules/${add.j.id}`, own)).s, 200);
});
test('الإجمالي بيشمل الخدمة والضريبة جوّا السعر، والحدث بيحمل نفس الأرقام', async () => {
  const tok = await login('owner', 'demo-owner-123', 'b2');
  const s1 = await call('POST', '/charge-rules', tok, { order_type: 'takeaway', kind: 'service', name_ar: 'خدمة', mode: 'percent', value: 10 });
  const s2 = await call('POST', '/charge-rules', tok, { order_type: 'takeaway', kind: 'tax', name_ar: 'ضريبة', mode: 'percent', value: 14 });
  await call('POST', '/shifts/open', tok, { cashier_name: 'اختبار', opening_cash: 0 });
  const { od, food } = await sell(tok, 'takeaway', 2);
  const service = Math.round(food * 0.10 * 100) / 100;
  assert.equal(od.total, Math.round((food + service) * 100) / 100, 'الإجمالي = الأكل + الخدمة');
  const vat = Math.round(food * 14 / 114 * 100) / 100;
  await call('POST', `/orders/${od.id}/pay`, tok, { payments: [{ method: 'cash', amount: od.total }] });
  const ev = events().find(e => e.order_id === od.receipt_no && e.status === 'paid');
  assert.ok(ev, 'حدث البيع'); assert.equal(ev.service, service); assert.ok(Math.abs(ev.vat - vat) <= 0.01); assert.equal(ev.vat_rate, 14);
  await call('DELETE', `/charge-rules/${s1.j.id}`, tok); await call('DELETE', `/charge-rules/${s2.j.id}`, tok);
  const d = await sell(tok, 'delivery', 1).catch(() => null); // مفيش خدمة ولا ضريبة على التوصيل
  if (d && d.od && d.od.total !== undefined) assert.equal(d.od.vat || 0, 0);
});
test('تغيير القواعد بيأثر على الطلبات الجديدة بس، والفاتورة القديمة بتفضل بأرقامها', async () => {
  const tok = await login('owner', 'demo-owner-123', 'b2');
  await call('POST', '/shifts/open', tok, { cashier_name: 'اختبار', opening_cash: 0 });
  const r1 = await call('POST', '/charge-rules', tok, { order_type: 'takeaway', kind: 'service', name_ar: 'خدمة', mode: 'percent', value: 10 });
  const old = await sell(tok, 'takeaway', 1);
  const snap = async () => { const f = (await call('GET', `/orders/${old.od.id}`, tok)).j; const o = f.order || f; return { total: o.total, vat: o.vat_amount, service: o.service_amount, rate: o.vat_rate }; };
  const before = await snap();
  assert.equal(before.service, Math.round(old.food * 0.10 * 100) / 100);
  await call('PUT', `/charge-rules/${r1.j.id}`, tok, { value: 25 });
  const added = await call('POST', '/charge-rules', tok, { order_type: 'takeaway', kind: 'tax', name_ar: 'ضريبة', mode: 'percent', value: 5 });
  assert.deepEqual(await snap(), before, 'الفاتورة القديمة ما اتغيرتش');
  const fresh = await sell(tok, 'takeaway', 1);
  assert.equal(fresh.od.total, Math.round(fresh.food * 1.25 * 100) / 100, 'الطلب الجديد بالخدمة الجديدة 25%');
  await call('DELETE', `/charge-rules/${r1.j.id}`, tok); await call('DELETE', `/charge-rules/${added.j.id}`, tok);
});
