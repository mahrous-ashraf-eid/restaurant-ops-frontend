// Order limit (max quantity per item per order) on the cashier. Run against a DISPOSABLE instance, like smoke-test.mjs.
//   PORT=4601 DB_PATH=/tmp/x.db node server/index.js &   then   SMOKE_PORT=4601 node scripts/max-qty-test.mjs
const B = `http://127.0.0.1:${process.env.SMOKE_PORT || 4601}/api`; let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  (' + x + ')' : ''}`); };
const j = r => r.json().catch(() => ({}));
const call = (m, p, b, t) => fetch(B + p, { method: m, headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) }, body: b ? JSON.stringify(b) : undefined }).then(async r => ({ s: r.status, ...(await j(r)) }));
const login = async (c) => (await call('POST', '/auth/login', c)).token;
const cashier = await login({ username: 'cashier', pin: '1111', branch: 'b1' }), owner = await login({ username: 'owner', pin: '2222', branch: 'b1' });
ok('logins', !!cashier && !!owner);
const sh = await call('GET', '/shifts/current', null, cashier); if (sh?.status !== 'open') await call('POST', '/shifts/open', { cashier_name: 'limit test', opening_cash: 500 }, cashier);
const list = await fetch(B + '/products?branch=b1', { headers: { Authorization: `Bearer ${cashier}` } }).then(j);
const p = list.find(x => x.is_active && !x.daily_price && !x.track_stock) || list.find(x => !x.daily_price);
const mk = (qty) => call('POST', '/orders', { table_id: 1, items: [{ product_id: p.id, qty }] }, cashier);
let r = await mk(999); ok('999 refused by the sanity cap (no per-item limit set)', r.s === 400 && /100/.test(r.error || ''), r.error);
r = await mk(101); ok('101 refused', r.s === 400);
r = await mk(0); ok('0 refused', r.s === 400); r = await mk(-3); ok('negative refused', r.s === 400);
r = await call('PUT', `/products/${p.id}`, { max_qty: 2 }, cashier); ok('a cashier cannot set the limit', r.s === 403, 'status ' + r.s);
r = await call('PUT', `/products/${p.id}`, { max_qty: 2 }, owner); ok('management sets max 2', r.s === 200 && r.max_qty === 2, 'status ' + r.s);
r = await mk(3); ok('3 refused with a clear Arabic message', r.s === 400 && /أقصى كمية/.test(r.error || '') && /2/.test(r.error), r.error);
r = await mk(2); ok('2 accepted (at the limit)', r.s === 200 || !!r.id, 'status ' + r.s + ' ' + (r.error || ''));
r = await call('PUT', `/products/${p.id}`, { max_qty: 5000 }, owner); ok('limit above 999 refused', r.s === 400, r.error);
r = await call('PUT', `/products/${p.id}`, { max_qty: -2 }, owner); ok('negative limit refused', r.s === 400);
r = await call('PUT', `/products/${p.id}`, { max_qty: 'abc' }, owner); ok('text limit refused', r.s === 400);
r = await call('PUT', `/products/${p.id}`, { max_qty: 250 }, owner); ok('management may raise it for bulk items (250)', r.s === 200);
r = await mk(200); ok('200 accepted under a raised limit', r.s === 200 || !!r.id, r.error);
r = await call('PUT', `/products/${p.id}`, { max_qty: null }, owner); ok('management clears the limit', r.s === 200 && !r.max_qty);
r = await mk(999); ok('back to the sanity cap: 999 refused again', r.s === 400);
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
