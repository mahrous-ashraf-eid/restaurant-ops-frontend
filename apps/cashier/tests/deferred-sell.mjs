// On-account (آجل) sales at the POS: server rules, credit ceiling, settlement, ledger payload.
// Runs against a throwaway DB (see run-with-server.mjs --env DB_PATH=...).
import { DatabaseSync } from 'node:sqlite';

const B = `http://localhost:${process.env.PORT || 4661}/api`;
let pass = 0, fail = 0;
const ok = (name, cond, note = '') => { if (cond) { pass++; console.log('PASS ' + name); } else { fail++; console.log('FAIL ' + name + (note ? ' -> ' + note : '')); } };

const call = async (m, p, tok, body, hdr = {}) => {
  const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}), ...hdr }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
  return { s: r.status, j, t };
};
const login = async (u, p, b = 'b1') => (await call('POST', '/auth/login', null, { username: u, password: p, branch: b })).j?.token;

const owner = await login('owner', 'demo-owner-123');
const cashier = await login('cashier', 'demo-cashier-123');
ok('owner and cashier can log in', !!owner && !!cashier);
// آجل is off by default now (top management switch): turn it on for this suite, which tests the feature when enabled
const on = await call('PUT', '/settings', owner, { deferred_enabled: '1' });
ok('owner turns آجل on for the suite', on.s === 200, on.t.slice(0, 80));

await call('POST', '/shifts/open', cashier, { cashier_name: 'كاشير آجل', opening_cash: 0 });
const prods = (await call('GET', '/products', cashier)).j;
const list = prods.products || prods;
const prod = list.find(p => !p.daily_price && p.price > 0 && !p.track_stock) || list.find(p => !p.daily_price && p.price > 0);
ok('a fixed-price product exists for the test', !!prod);
const price = prod.price;

const cust = (await call('POST', '/customers', cashier, { name: 'عميل آجل تجريبي', phone: '01000000999' })).j;
ok('customer created', !!(cust && cust.id), JSON.stringify(cust).slice(0, 200));
const custId = cust.id;

const newOrder = async (tok, customer_id) => (await call('POST', '/orders', tok, { order_type: 'takeaway', items: [{ product_id: prod.id, qty: 1 }], customer_id })).j;
const pay = (tok, id, payments, hdr = {}) => call('POST', `/orders/${id}/pay`, tok, { payments }, hdr);
const bal = async (tok, id) => (await call('GET', `/customers/${id}/statement`, tok)).j?.deferred;

// 1. old behaviour: a plain cash sale still works and records one cash payment
const o1 = await newOrder(cashier, undefined);
const p1 = await pay(cashier, o1.id, [{ method: 'cash', amount: o1.total }]);
ok('cash sale unchanged', p1.s === 200 && p1.j.payments.length === 1 && p1.j.payments[0].method === 'cash', JSON.stringify(p1.j).slice(0, 200));

// 2. unknown method is still rejected
const o2 = await newOrder(cashier, undefined);
const p2 = await pay(cashier, o2.id, [{ method: 'bitcoin', amount: o2.total }]);
ok('unknown method rejected', p2.s === 400 && /invalid payment method/.test(p2.j?.error || ''), p2.s + ' ' + p2.j?.error);

// 3. credit without a customer is refused
const o3 = await newOrder(cashier, undefined);
const p3 = await pay(cashier, o3.id, [{ method: 'deferred', amount: o3.total }]);
ok('deferred needs a customer', p3.s === 400 && /requires a customer/.test(p3.j?.error || ''), p3.s + ' ' + p3.j?.error);

// 4. a short payment is refused even when credit is in the mix (no free food via a tiny deferred line)
const o4 = await newOrder(cashier, custId);
const p4 = await pay(cashier, o4.id, [{ method: 'cash', amount: 1 }, { method: 'deferred', amount: 1 }], { 'x-manager-approval': (await call('POST', '/auth/verify-manager', cashier, { username: 'manager', password: 'demo-manager-123' })).j?.approval_token });
ok('underpaid mix refused', p4.s === 400 && /insufficient payment/.test(p4.j?.error || ''), p4.s + ' ' + p4.j?.error);

// 5. a cashier cannot sell on credit without a manager approval
const o5 = await newOrder(cashier, custId);
const p5 = await pay(cashier, o5.id, [{ method: 'deferred', amount: o5.total }]);
ok('cashier credit blocked without approval', p5.s === 403 && p5.j?.code === 'deferred_needs_approval', p5.s + ' ' + JSON.stringify(p5.j));

// 6. ...and goes through with one (single-use token, recorded under the manager's name)
const tok1 = (await call('POST', '/auth/verify-manager', cashier, { username: 'manager', password: 'demo-manager-123' })).j?.approval_token;
const p6 = await pay(cashier, o5.id, [{ method: 'deferred', amount: o5.total }], { 'x-manager-approval': tok1 });
ok('cashier credit with manager approval', p6.s === 200 && p6.j.payments.some(x => x.method === 'deferred'), p6.s + ' ' + JSON.stringify(p6.j).slice(0, 200));
ok('credit shows on the customer balance', (await bal(cashier, custId)) === Math.round(o5.total * 100) / 100, String(await bal(cashier, custId)));
const reuse = await pay(cashier, (await newOrder(cashier, custId)).id, [{ method: 'deferred', amount: price }], { 'x-manager-approval': tok1 });
ok('approval token is single use', reuse.s === 403, reuse.s);

// 7. owner sells on credit directly
const o7 = await newOrder(owner, custId);
const p7 = await pay(owner, o7.id, [{ method: 'deferred', amount: o7.total }]);
ok('owner credit sale', p7.s === 200, p7.s + ' ' + JSON.stringify(p7.j).slice(0, 200));

// 8. a mixed sale (part cash, part credit) is accepted when it covers the bill
const o8 = await newOrder(owner, custId);
const partCash = Math.round((o8.total - 1) * 100) / 100;
const p8 = await pay(owner, o8.id, [{ method: 'cash', amount: partCash }, { method: 'deferred', amount: 1 }]);
ok('mixed cash + credit accepted', p8.s === 200 && p8.j.payments.length === 2, p8.s + ' ' + JSON.stringify(p8.j).slice(0, 200));

// 9. credit ceiling: settings.deferred_limit caps the customer's outstanding balance
const beforeLimit = await bal(owner, custId);
const setLim = await call('PUT', '/settings', owner, { deferred_limit: Math.round((beforeLimit + 2) * 100) / 100 });
ok('owner can set the credit ceiling', setLim.s === 200, setLim.s + ' ' + setLim.t.slice(0, 120));
const o9 = await newOrder(owner, custId);
const p9 = await pay(owner, o9.id, [{ method: 'deferred', amount: o9.total }]);
ok('ceiling blocks a sale above the limit', p9.s === 409 && p9.j?.code === 'deferred_limit', p9.s + ' ' + JSON.stringify(p9.j).slice(0, 200));
const o9b = await newOrder(owner, custId);
const p9b = await pay(owner, o9b.id, [{ method: 'deferred', amount: 1 }].concat(o9b.total > 1 ? [{ method: 'cash', amount: Math.round((o9b.total - 1) * 100) / 100 }] : []));
ok('ceiling allows a sale inside the limit', p9b.s === 200, p9b.s + ' ' + JSON.stringify(p9b.j).slice(0, 200));

// 10. settlement reduces the balance; an unsupported method is refused before it hits the DB
const beforeSettle = await bal(owner, custId);
const s1 = await call('POST', `/customers/${custId}/settle`, cashier, { amount: 1, method: 'cash' });
ok('settlement accepted', s1.s === 201 && s1.j.balance === Math.round((beforeSettle - 1) * 100) / 100, s1.s + ' ' + JSON.stringify(s1.j).slice(0, 200));
const s2 = await call('POST', `/customers/${custId}/settle`, cashier, { amount: 1, method: 'card' });
ok('settlement rejects an unsupported method', s2.s === 400, s2.s + ' ' + s2.t.slice(0, 120));
const s3 = await call('POST', `/customers/${custId}/settle`, cashier, { amount: 99999, method: 'cash' });
ok('settlement cannot exceed the balance', s3.s === 409, s3.s + ' ' + s3.t.slice(0, 120));

// 11. the cost/accounting ledger event carries the customer name for credit lines, and only the name
const db = new DatabaseSync(process.env.DB_PATH);
const rows = db.prepare("SELECT payload FROM fh_events WHERE payload LIKE '%deferred%' ORDER BY rowid DESC LIMIT 5").all();
const payloads = rows.map(r => JSON.parse(r.payload));
const withCust = payloads.find(p => (p.payments || []).some(x => x.method === 'deferred' && x.customer));
ok('ledger event names the credit customer', !!withCust, JSON.stringify(payloads[0] || {}).slice(0, 300));
ok('ledger event carries no phone or address for the credit line', payloads.every(p => (p.payments || []).every(x => !x.phone && !x.address)), 'payload leaked contact data');

// 12. audit trail records the credit sale
const auditRow = db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'order.deferred'").get();
ok('credit sales are audit-logged', auditRow.n >= 3, 'rows=' + auditRow.n);
// 13. the settlement reaches the accounting outbox as a customer receipt, in its own queue
const col = db.prepare('SELECT payload, sent FROM acc_collections ORDER BY created_at DESC LIMIT 1').get();
const cp = col ? JSON.parse(col.payload) : null;
ok('settlement queued as a customer receipt', !!cp && cp.customer === 'عميل آجل تجريبي' && cp.amount === 1 && cp.paid_to === 'cash' && cp.branch === 'b1', JSON.stringify(cp));
ok('collection is not in the sale outbox', db.prepare("SELECT COUNT(*) AS n FROM fh_events WHERE payload LIKE '%customer-receipt%'").get().n === 0, 'leak into the cost feed');

// 14. kitchen tickets really enqueue: stationLabel used to call itself forever, so every
// fired order silently lost its kitchen ticket (the error was swallowed by the endpoint's try/catch)
await call('PUT', '/settings', owner, { printer_kitchen_host: '127.0.0.1:9' });
await newOrder(owner, undefined);
const kjobs = db.prepare("SELECT COUNT(*) AS n FROM print_jobs WHERE station = 'kitchen'").get();
ok('kitchen ticket enqueued for a new order', kjobs.n >= 1, 'jobs=' + kjobs.n);

db.close();

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
