const B = 'http://localhost:4610/api';
import fs from 'fs';
const T = fs.readFileSync('/tmp/fhtest/token.txt', 'utf8').trim();
const H = { 'content-type': 'application/json', authorization: `Bearer ${T}` };
const j = r => r.json().catch(() => null);
let pass = 0, fail = 0;
const ok = (name, cond) => { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name); } };

// 1. partial lookup 6+ digits
let r = await fetch(`${B}/customers/lookup?phone=0123456`, { headers: H }).then(j);
ok('partial lookup returns candidates', Array.isArray(r.candidates) && r.candidates.length > 0);

// 2. exact lookup returns full card
r = await fetch(`${B}/customers/lookup?phone=01001234567`, { headers: H }).then(j);
ok('exact lookup card', !!r.customer && r.customer.name === 'أحمد عبد الله' && r.addresses.length >= 1 && 'tag' in r.customer);
console.log('  card:', r.customer?.name, 'tag:', r.customer?.tag, 'addrs:', r.addresses?.length, 'last_orders:', r.last_orders?.length);

// 3. Arabic-Indic digits normalize to the same customer
r = await fetch(`${B}/customers/lookup?phone=٠١٠٠١٢٣٤٥٦٧`, { headers: H }).then(j);
ok('arabic digits normalize', r.customer?.phone_norm === '01001234567');

// 4. +20 format
r = await fetch(`${B}/customers/lookup?phone=%2B201001234567`, { headers: H }).then(j);
ok('+20 normalize', r.customer?.phone_norm === '01001234567');

// 5. new delivery order: new customer created, zone fee applied, address saved
const prod = await fetch(`${B}/products`, { headers: H }).then(j);
const p = (Array.isArray(prod) ? prod : prod.products || []).find(x => x.is_active !== 0 && x.price > 0);
r = await fetch(`${B}/orders`, { method: 'POST', headers: H, body: JSON.stringify({
  order_type: 'delivery', delivery_phone: '01099887766', delivery_name: 'زبون تيست',
  addr_area: 'وسط البلد', addr_street: '15', addr_building: '3', addr_flat: '7',
  zone: 'وسط البلد', cod: true, source: 'pos',
  items: [{ product_id: p.id, qty: 1 }] }) }).then(j);
ok('order created', !!r.id);
ok('zone fee applied (15)', Number(r.delivery_fee) === 15);
ok('address snapshot on order', (r.delivery_address || '').includes('وسط البلد'));
const oid1 = r.id, cust1 = r.customer_id;
r = await fetch(`${B}/customers/lookup?phone=01099887766`, { headers: H }).then(j);
ok('new customer auto-created', r.customer?.phone_norm === '01099887766' && r.addresses?.length === 1);

// 6. min-order enforcement: أول فرع ١ min 100 — cheap item should 400 if subtotal < 100
r = await fetch(`${B}/orders`, { method: 'POST', headers: H, body: JSON.stringify({
  order_type: 'delivery', delivery_phone: '01099887766', delivery_name: 'زبون تيست',
  addr_area: 'وسط البلد', zone: 'أول فرع ١', cod: true, items: [{ product_id: p.id, qty: 1 }] }) });
if (r.status === 400) { ok('min order enforced', true); }
else {
  const o = await r.json();
  ok('min order enforced (or subtotal >= 100)', Number(o.subtotal) >= 100);
  // cleanup: void it if created
  if (o.id) await fetch(`${B}/orders/${o.id}/void`, { method: 'POST', headers: H, body: '{}' });
}

// 7. free-over: zone أول فرع ١ free_over 400 — big order gets fee 0
const pBig = (Array.isArray(prod) ? prod : prod.products || []).filter(x => x.price > 0).sort((a, b) => b.price - a.price)[0];
r = await fetch(`${B}/orders`, { method: 'POST', headers: H, body: JSON.stringify({
  order_type: 'delivery', delivery_phone: '01099887766', zone: 'أول فرع ١', cod: true,
  items: [{ product_id: pBig.id, qty: 10 }] }) }).then(j);
if (r.id) {
  const expectFree = (Number(r.subtotal)) >= 400;
  ok('free-over zone fee', expectFree ? Number(r.delivery_fee) === 0 : Number(r.delivery_fee) === 25);
  await fetch(`${B}/orders/${r.id}/void`, { method: 'POST', headers: H, body: '{}' });
} else ok('free-over zone fee', false);

// 8. pay → sale event with is_new_customer true + delivery fields
r = await fetch(`${B}/orders/${oid1}/pay`, { method: 'POST', headers: H, body: JSON.stringify({ payments: [{ method: 'cash', amount: 5000 }] }) }).then(j);
ok('paid', r.status === 'paid');

// 9. assign driver + statuses
const drivers = await fetch(`${B}/drivers`, { headers: H }).then(j);
const drv = drivers[0];
r = await fetch(`${B}/orders/${oid1}/assign-driver`, { method: 'POST', headers: H, body: JSON.stringify({ driver_id: drv.id }) }).then(j);
ok('assigned', r.delivery_status === 'assigned' && r.driver_id === drv.id);
r = await fetch(`${B}/orders/${oid1}/delivery-status`, { method: 'POST', headers: H, body: JSON.stringify({ status: 'out' }) }).then(j);
ok('out', r.delivery_status === 'out' && !!r.out_at);
r = await fetch(`${B}/orders/${oid1}/delivery-status`, { method: 'POST', headers: H, body: JSON.stringify({ status: 'delivered' }) }).then(j);
ok('delivered', r.delivery_status === 'delivered' && !!r.delivered_at);
r = await fetch(`${B}/orders/${oid1}/delivery-status`, { method: 'POST', headers: H, body: JSON.stringify({ status: 'failed' }) });
ok('reason required for failed', r.status === 400);

// 10. same phone, different format → same customer, second order is_new false
r = await fetch(`${B}/orders`, { method: 'POST', headers: H, body: JSON.stringify({
  order_type: 'delivery', delivery_phone: '+201099887766', delivery_name: 'زبون تيست',
  addr_area: 'وسط البلد', zone: 'وسط البلد', cod: true, items: [{ product_id: p.id, qty: 1 }] }) }).then(j);
ok('normalized dup → same customer', r.customer_id === cust1);
const oid2 = r.id;
await fetch(`${B}/orders/${oid2}/pay`, { method: 'POST', headers: H, body: JSON.stringify({ payments: [{ method: 'cash', amount: 5000 }] }) });

// 11. events: check the two paid events
const ev = await fetch(`${B}/events?since=0`, { headers: { 'x-fh-key': process.env.FH_SHARED_KEY || 'fh-test-delivery-key' } }).then(j);
const sales = (ev.events || ev || []).filter(e => e.status === 'paid');
const o1full = await fetch(`${B}/orders/${oid1}`, { headers: H }).then(j);
const o2full = await fetch(`${B}/orders/${oid2}`, { headers: H }).then(j);
const e1 = sales.find(e => e.order_id === o1full.receipt_no);
const e2 = sales.find(e => e.order_id === o2full.receipt_no);
ok('event1 is_new_customer=true', e1 && e1.is_new_customer === true);
ok('event2 is_new_customer=false', e2 && e2.is_new_customer === false);
ok('event has order_type/delivery_fee/zone', e1 && e1.order_type === 'delivery' && e1.delivery_fee === 15 && e1.zone === 'وسط البلد');
ok('no phone/address in event', e1 && !JSON.stringify(e1).includes('01099887766') && !JSON.stringify(e1).includes('bldg'));

// 12. settle driver: expected = delivered unsettled cash for this driver
r = await fetch(`${B}/drivers/${drv.id}/settle`, { method: 'POST', headers: H, body: JSON.stringify({ counted: 0 }) }).then(j);
ok('settle expected>0', r.ok && r.expected > 0);
console.log('  settle:', JSON.stringify(r));

// 13. stats
r = await fetch(`${B}/drivers/stats?period=day`, { headers: H }).then(j);
const st = r.find(x => x.driver.id === drv.id);
ok('stats row', !!st && st.delivered >= 1);
console.log('  driver stats:', JSON.stringify(st));

// 14. blocked customer: block, attempt order → 423, then manager PIN override
const mgr = await fetch(`${B}/auth/users`, { headers: H }).then(j).catch(() => null);
await fetch(`${B}/customers/${cust1}`, { method: 'PUT', headers: H, body: JSON.stringify({ blocked: true, blocked_reason: 'رفض استلام ٣ مرات' }) });
r = await fetch(`${B}/orders`, { method: 'POST', headers: H, body: JSON.stringify({
  order_type: 'delivery', delivery_phone: '01099887766', zone: 'وسط البلد', items: [{ product_id: p.id, qty: 1 }] }) });
ok('blocked → 423', r.status === 423);
r = await fetch(`${B}/orders`, { method: 'POST', headers: H, body: JSON.stringify({
  order_type: 'delivery', delivery_phone: '01099887766', zone: 'وسط البلد', manager_pin: '2222', items: [{ product_id: p.id, qty: 1 }] }) });
const o3 = await r.json();
ok('manager PIN overrides block', !!o3.id);
if (o3.id) await fetch(`${B}/orders/${o3.id}/void`, { method: 'POST', headers: H, body: '{}' });
await fetch(`${B}/customers/${cust1}`, { method: 'PUT', headers: H, body: JSON.stringify({ blocked: false, blocked_reason: '' }) });

// 15. upsert endpoint (ordering store)
r = await fetch(`${B}/customers/upsert`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-fh-key': process.env.FH_SHARED_KEY || 'fh-test-delivery-key' },
  body: JSON.stringify({ phone: '٠١٠٧٧٧٨٨٨٩٩', name: 'عميل الأونلاين', address: { area: 'المنشية', street: '8', label: 'home' } }) }).then(j);
ok('upsert creates', r.ok && r.is_new === true);
r = await fetch(`${B}/customers/upsert`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-fh-key': process.env.FH_SHARED_KEY || 'fh-test-delivery-key' },
  body: JSON.stringify({ phone: '+201077788899' }) }).then(j);
ok('upsert idempotent', r.ok && r.is_new === false);
r = await fetch(`${B}/customers/upsert`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-fh-key': 'wrong' }, body: JSON.stringify({ phone: '01077788899', name: 'x' }) });
ok('upsert bad key 401', r.status === 401);

// 16. merge
r = await fetch(`${B}/customers/lookup?phone=01077788899`, { headers: H }).then(j);
const dupId = r.customer.id;
r = await fetch(`${B}/customers/merge`, { method: 'POST', headers: H, body: JSON.stringify({ from_id: dupId, to_id: cust1 }) }).then(j);
ok('merge', !!r.customer && r.customer.id === cust1);
r = await fetch(`${B}/customers/lookup?phone=01077788899`, { headers: H }).then(j);
ok('merged phone gone', !r.customer);

// 17. winback csv manager-only
r = await fetch(`${B}/customers/winback.csv`, { headers: H });
ok('winback csv 200', r.status === 200);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
