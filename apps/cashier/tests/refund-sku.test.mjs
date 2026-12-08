// v2.28: المرتجع والهالك لازم يبعتوا نفس كود الصنف (product_id) اللي البيع بعته، وإلا التكاليف مابتعرفش تربطه
// فالمخزون والتكلفة ما بيتعدلوش. بيشتغل على قاعدة مؤقتة (DB_PATH من run-with-server) وبقيم اختبار بس.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
const B = 'http://localhost:' + (process.env.PORT || 4660) + '/api';
const call = async (m, p, tok, body) => { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}) }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { } return { s: r.status, j }; };
const events = () => { const d = new DatabaseSync(process.env.DB_PATH, { readOnly: true }); try { return d.prepare('SELECT payload FROM fh_events ORDER BY created_at, rowid').all().map(r => JSON.parse(r.payload)); } finally { d.close(); } };
test('المرتجع بيبعت نفس كود الصنف بتاع البيع', async () => {
  const tok = (await call('POST', '/auth/login', null, { username: 'owner', password: 'demo-owner-123', branch: 'b2' })).j.token;
  await call('POST', '/shifts/open', tok, { cashier_name: 'اختبار', opening_cash: 0 });
  const list = (await call('GET', '/products', tok)).j; const prods = list.products || list;
  const p = prods.find(x => x.price > 0 && !x.daily_price && !x.track_stock && !x.is_tray && x.sku && String(x.sku) !== String(x.id));
  assert.ok(p, 'محتاج صنف كوده القديم (sku) مختلف عن رقمه (id)');
  const o = await call('POST', '/orders', tok, { order_type: 'takeaway', items: [{ product_id: p.id, qty: 2 }] });
  const id = o.j.id ?? o.j.order?.id;
  await call('POST', `/orders/${id}/pay`, tok, { payments: [{ method: 'cash', amount: o.j.total ?? o.j.order?.total }] });
  const full = (await call('GET', `/orders/${id}`, tok)).j; const line = (full.order || full).items[0];
  const rt = await call('POST', `/orders/${id}/return`, tok, { items: [{ order_item_id: line.id, qty: 1 }], refund_method: 'cash', reason: 'اختبار' });
  assert.equal(rt.s, 200);
  const evs = events().filter(e => e.order_id === (full.order || full).receipt_no);
  const paid = evs.find(e => e.status === 'paid'), ref = evs.find(e => e.status === 'refunded');
  assert.ok(paid && ref, 'حدث البيع وحدث المرتجع موجودين');
  assert.equal(paid.items[0].sku, String(p.id), 'البيع بيبعت product_id');
  assert.equal(ref.items[0].sku, paid.items[0].sku, 'المرتجع لازم يبعت نفس الكود');
});
test('الهالك (طاولة الهالك) بيبعت نفس كود الصنف بتاع الطلب', async () => {
  const tok = (await call('POST', '/auth/login', null, { username: 'owner', password: 'demo-owner-123', branch: 'b2' })).j.token;
  const list = (await call('GET', '/products', tok)).j; const prods = list.products || list;
  const p = prods.find(x => x.price > 0 && !x.daily_price && !x.track_stock && !x.is_tray && x.sku && String(x.sku) !== String(x.id));
  const o = await call('POST', '/orders', tok, { order_type: 'takeaway', items: [{ product_id: p.id, qty: 1 }] });
  const id = o.j.id ?? o.j.order?.id; const rn = o.j.receipt_no ?? o.j.order?.receipt_no;
  assert.equal((await call('POST', `/orders/${id}/waste-table`, tok, {})).s, 200);
  const w = await call('POST', `/orders/${id}/waste-decision`, tok, { decision: 'waste', reason: 'اختبار هالك' });
  assert.equal(w.s, 200);
  const ev = events().find(e => e.order_id === rn && e.status === 'waste');
  assert.ok(ev, 'حدث الهالك موجود');
  assert.equal(ev.items[0].sku, String(p.id), 'الهالك لازم يبعت product_id');
});
