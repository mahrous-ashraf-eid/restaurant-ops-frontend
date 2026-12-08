// Day close on the cashier + ledger. Disposable instances:
//   ledger: ACC_DB=/tmp/dc-acc.db PORT=4821 ACC_FEED_KEY=dc-feed-key-0123456789 node server.js
//   cashier: PORT=4601 DB_PATH=/tmp/dc.db ACC_URL=http://127.0.0.1:4821 ACC_FEED_KEY=dc-feed-key-0123456789 node server/index.js
const B = `http://127.0.0.1:${process.env.SMOKE_PORT || 4601}/api`, L = 'http://127.0.0.1:' + (process.env.LEDGER_PORT || 4821); let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  (' + x + ')' : ''}`); };
const call = (m, p, b, t) => fetch(B + p, { method: m, headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) }, body: b ? JSON.stringify(b) : undefined }).then(async r => { const j = await r.json().catch(() => ({})); return { s: r.status, ...j, _j: j }; });
const login = async (c) => (await call('POST', '/auth/login', c)).token; const sleep = ms => new Promise(r => setTimeout(r, ms));
const cashier = await login({ username: 'cashier', pin: '1111', branch: 'b1' }), owner = await login({ username: 'owner', pin: '2222', branch: 'b1' });
ok('logins', !!cashier && !!owner);
const today = new Date().toLocaleDateString('sv');
let sh = await call('GET', '/shifts/current', null, cashier); if (sh?.status !== 'open') await call('POST', '/shifts/open', { cashier_name: 'dc test', opening_cash: 500 }, cashier);
const list = await fetch(B + '/products?branch=b1', { headers: { Authorization: `Bearer ${cashier}` } }).then(r => r.json()); const p = list.find(x => x.is_active && !x.daily_price && !x.track_stock) || list[0];
// demo data may hold old open orders: void them so the test starts from a clean day (the blocker itself is tested below)
for (const o of (await call('GET', '/orders?status=held&limit=200', null, owner))._j || []) await call('POST', `/orders/${o.id}/void`, { reason: 'تنظيف قبل الاختبار' }, owner);
let r = await call('POST', '/orders', { table_id: 1, items: [{ product_id: p.id, qty: 2 }] }, cashier); const oid = r.id; ok('order created (held)', !!oid);
r = await call('GET', `/day-close/preview?date=${today}`, null, cashier); ok('preview lists blockers: open order and open shift', r.blockers.length === 2 && r.can_close === false, JSON.stringify(r.blockers.map(b => b.code)));
r = await call('POST', '/day-close', { date: today }, cashier); ok('close refused with an open order (409)', r.s === 409 && r.code === 'open_orders', r.error);
const det = await call('GET', `/orders/${oid}`, null, cashier);
r = await call('POST', `/orders/${oid}/pay`, { payments: [{ method: 'cash', amount: det.total }] }, cashier); ok('order paid', r.status === 'paid');
r = await call('POST', '/day-close', { date: today }, cashier); ok('close refused while the shift is open (409)', r.s === 409 && r.code === 'open_shift', r.error);
r = await call('POST', '/day-close', { date: '2999-01-01' }, cashier); ok('future day refused', r.s === 400);
r = await call('POST', '/day-close', { date: 'not-a-date' }, cashier); ok('bad date refused', r.s === 400);
const cur = await call('GET', '/shifts/current', null, cashier);
r = await call('POST', '/shifts/close', { closing_cash: 495 }, cashier); ok('shift closed with a 5 EGP shortage counted blind', r.status === 'closed' && r.difference !== null, 'diff ' + r.difference);
const variance = r.difference;
r = await call('GET', `/day-close/preview?date=${today}`, null, cashier); ok('preview now closable, Z has sales and by-method totals', r.can_close === true && r.z.net_sales > 0 && r.z.by_method.cash > 0 && r.z.orders >= 1, JSON.stringify({ n: r.z.net_sales, m: r.z.by_method, v: r.z.cash_variance }));
ok('Z variance equals the shift difference', Math.abs(r.z.cash_variance - variance) < 0.011, r.z.cash_variance);
const z1 = r.z;
r = await call('POST', '/day-close', { date: today, notes: 'اختبار' }, cashier); ok('day closes (201) with a sequence number', r.s === 201 && r.seq === 1, JSON.stringify(r._j).slice(0, 80)); const cid = r.id;
r = await call('POST', '/day-close', { date: today }, cashier); ok('closing again is refused (409 already_closed)', r.s === 409 && r.code === 'already_closed');
r = await call('POST', '/orders', { table_id: 1, items: [{ product_id: p.id, qty: 1 }] }, cashier); ok('new order refused on the closed day (423)', r.s === 423 && r.code === 'day_closed', r.error);
r = await call('POST', '/shifts/open', { cashier_name: 'late', opening_cash: 1 }, cashier); ok('opening a shift refused on the closed day', r.s === 423);
r = await call('POST', '/expenses', { amount: 5, reason: 'x' }, owner); ok('expense refused on the closed day (even for the owner)', r.s === 423, 'status ' + r.s);
r = await call('GET', `/day-close/${cid}`, null, cashier); ok('Z snapshot is stored and unchanged by later activity', r.z && r.z.net_sales === z1.net_sales && r.status === 'closed');
r = await call('POST', '/day-close/reopen', { date: today, reason: 'غلطة في العد' }, cashier); ok('cashier cannot reopen (403)', r.s === 403);
const mgr = await login({ username: 'general-manager', pin: '1234', branch: 'b1' }).catch(() => null);
r = await call('POST', '/day-close/reopen', { date: today, reason: '' }, owner); ok('reopen needs a reason (400)', r.s === 400);
r = await call('POST', '/day-close/reopen', { date: today, reason: 'غلطة في العد' }, owner); ok('owner reopens with a reason', r.s === 200);
r = await call('POST', '/day-close/reopen', { date: today, reason: 'تاني' }, owner); ok('reopen when not closed refused (404)', r.s === 404);
r = await call('POST', '/shifts/open', { cashier_name: 'after reopen', opening_cash: 100 }, cashier); ok('after reopen the day accepts work again', r.s === 201 || !!r.id, 'status ' + r.s + ' ' + (r.error || ''));
await call('POST', '/shifts/close', { closing_cash: 100 }, cashier);
r = await call('POST', '/day-close', { date: today }, cashier); ok('second close gets seq 2 (history kept)', r.s === 201 && r.seq === 2);
r = await call('GET', '/day-close', null, cashier); ok('history shows both closes, first marked reopened', r.closes.length === 2 && r.closes.some(c => c.status === 'reopened') && r.today_closed === true);
// other branch is independent and cannot see this branch's closes
const other = await login({ username: 'cashier', pin: '1111', branch: 'b3' }).catch(() => null);
if (other) { r = await call('GET', '/day-close', null, other); ok('another branch sees none of these closes', r.closes.length === 0 && r.today_closed === false); }
await sleep(2500);
// ledger: variance posted, close recorded once
const lg = await fetch(L + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'ledger' }, body: JSON.stringify({ username: 'owner', password: process.env.ACC_OWNER_PASSWORD || 'DcOwner-12345' }) }); const ck = (lg.headers.get('set-cookie') || '').split(';')[0];
const led = (p) => fetch(L + p, { headers: { cookie: ck } }).then(r => r.json()).catch(() => null);
const dcs = await led('/api/day-closes?branch=b1'); ok('ledger recorded the day closes (two, one reopened)', dcs && dcs.closes && dcs.closes.length === 2 && dcs.closes.some(c => c.status === 'reopened'), JSON.stringify(dcs).slice(0, 160));
if (dcs && dcs.closes) { const c1 = dcs.closes.find(c => c.seq === 1); ok('ledger kept the detail: sales and by-method', c1 && c1.z && c1.z.net_sales === z1.net_sales && c1.z.by_method.cash > 0, JSON.stringify(c1 && c1.z || null).slice(0, 100)); }
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
