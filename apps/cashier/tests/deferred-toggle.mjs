// آجل on/off switch: off by default, only top management flips it, the server refuses credit sales while it is off.
import { DatabaseSync } from 'node:sqlite';
const B = `http://localhost:${process.env.PORT || 4662}/api`;
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (note ? ' -> ' + note : '')); } };
const call = async (m, p, tok, body) => { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}) }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j = null; try { j = JSON.parse(t) } catch {} return { s: r.status, j, t }; };
const login = async (u, p, b = 'b1') => (await call('POST', '/auth/login', null, { username: u, password: p, branch: b })).j?.token;

const owner = await login('owner', 'demo-owner-123');
const cashier = await login('cashier', 'demo-cashier-123');
ok('logins work', !!owner && !!cashier);

const prods = (await call('GET', '/products', owner)).j;
const list = Array.isArray(prods) ? prods : (prods.products || []);
const prod = list.find(p => !p.daily_price && p.price > 0 && !p.track_stock) || list[0];
const custR = await call('POST', '/customers', owner, { name: 'عميل آجل تجريبي', phone: '01000007777' });
const cust = custR.j || {};

// a credit sale needs an open shift
await call('POST', '/shifts/open', owner, { cashier_name: 'اختبار', opening_cash: 0 });
// the real POS flow: create the order, then pay it (that is where the payment method is checked)
const cid = () => cust.id || cust.customer?.id;
const sale = async (tok) => { const o = await call('POST', '/orders', tok, { order_type: 'takeaway', customer_id: cid(), items: [{ product_id: prod.id, qty: 1 }] }); const id = o.j?.id || o.j?.order?.id; if (!id) return { s: o.s, j: o.j, t: 'order not created: ' + o.t.slice(0, 80) }; return call('POST', '/orders/' + id + '/pay', tok, { payments: [{ method: 'deferred', amount: prod.price }], customer_id: cid() }); };

// 1. default: off, refused, and the POS is told it is off
let r = await call('GET', '/settings', cashier);
ok('POS sees the switch, default off', String(r.j?.deferred_enabled ?? '0') === '0', JSON.stringify(r.j?.deferred_enabled));
r = await sale(owner);
ok('owner credit sale refused while off', r.s === 403 && r.j?.code === 'deferred_disabled', r.s + ' ' + r.t.slice(0, 90));
r = await sale(cashier);
ok('cashier credit sale refused while off', r.s === 403, r.s + ' ' + r.t.slice(0, 60));

// 2. only top management can flip it
r = await call('PUT', '/settings', cashier, { deferred_enabled: '1' });
ok('a cashier cannot turn it on', r.s === 403 || r.s === 401, r.s + ' ' + r.t.slice(0, 80));
r = await call('PUT', '/settings', owner, { deferred_enabled: '1' });
ok('owner turns it on', r.s === 200, r.s + ' ' + r.t.slice(0, 80));
r = await call('GET', '/settings', cashier);
ok('POS now sees it on', String(r.j?.deferred_enabled) === '1');

// 3. on: it behaves exactly like v2.8
r = await sale(owner);
ok('credit sale works once enabled', r.s === 201 || r.s === 200, r.s + ' ' + r.t.slice(0, 90));
const orderId = r.j?.order?.id || r.j?.id;
r = await call('GET', '/customers/' + cid() + '/statement', owner);
ok('the customer carries the balance again', r.s === 200 && r.j?.deferred > 0, r.s + ' ' + JSON.stringify(r.j?.deferred));

// 4. off again: no new credit, but collecting an old debt still works
r = await call('PUT', '/settings', owner, { deferred_enabled: '0' });
ok('owner turns it off again', r.s === 200);
r = await sale(owner);
ok('credit sale refused again', r.s === 403 && r.j?.code === 'deferred_disabled', r.s);
const so = await call('POST', '/shifts/open', owner, { cashier_name: 'اختبار', opening_cash: 0 });
console.log('   shift open ->', so.s, so.t.slice(0, 60));
r = await call('POST', '/customers/' + cid() + '/settle', owner, { amount: 1, method: 'cash' });
ok('settling an existing debt still works while off', r.s === 200 || r.s === 201, r.s + ' ' + r.t.slice(0, 90));

// 5. nothing else changed: a normal cash sale is unaffected
{ const o = await call('POST', '/orders', cashier, { order_type: 'takeaway', items: [{ product_id: prod.id, qty: 1 }] }); const pay = await call('POST', '/orders/' + (o.j?.id || o.j?.order?.id) + '/pay', cashier, { payments: [{ method: 'cash', amount: prod.price }] }); ok('a cash sale is unaffected', pay.s === 201 || pay.s === 200, pay.s + ' ' + pay.t.slice(0, 80)); }

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
