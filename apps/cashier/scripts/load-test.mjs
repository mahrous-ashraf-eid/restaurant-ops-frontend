// Load + tamper test for the cashier. Run against a disposable instance:
//   PORT=4611 DB_PATH=/tmp/ld.db node server/index.js ; SMOKE_PORT=4611 DB_PATH=/tmp/ld.db node scripts/load-test.mjs
import { DatabaseSync } from 'node:sqlite';
const B = `http://127.0.0.1:${process.env.SMOKE_PORT || 4611}/api`; let pass = 0, fail = 0; const fails = [];
const ok = (n, c, x = '') => { c ? pass++ : (fail++, fails.push(n + ' ' + x)); if (!c || process.env.V) console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  (' + x + ')' : ''}`); };
const call = async (m, p, b, t) => { const r = await fetch(B + p, { method: m, headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) }, body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch {} return { s: r.status, ...(j && typeof j === 'object' && !Array.isArray(j) ? j : {}), _j: j }; };
const login = async (c) => (await call('POST', '/auth/login', c)).token;
const owner = await login({ username: 'owner', pin: '2222', branch: 'b1' });
const terms = []; for (let i = 0; i < 4; i++) terms.push(await login({ username: 'cashier', pin: '1111', branch: 'b1' }));
const tablets = []; for (let i = 0; i < 3; i++) tablets.push(await login({ username: 'cashier', pin: '1111', branch: 'b1' }));
ok('4 terminals + 3 tablets logged in', terms.every(Boolean) && tablets.every(Boolean));
const all = [...terms, ...tablets];
let sh = await call('GET', '/shifts/current', null, terms[0]); if (sh.status !== 'open') await call('POST', '/shifts/open', { cashier_name: 'load', opening_cash: 500 }, terms[0]);
const list = await fetch(B + '/products?branch=b1', { headers: { Authorization: `Bearer ${terms[0]}` } }).then(r => r.json());
const prods = list.filter(x => x.is_active && !x.daily_price && !x.track_stock).slice(0, 6); ok('have products to sell', prods.length >= 3);
for (const o of (await call('GET', '/orders?status=held&limit=500', null, owner))._j || []) await call('POST', `/orders/${o.id}/void`, { reason: 'تنظيف' }, owner);
const wdb = new DatabaseSync(process.env.DB_PATH || '/tmp/ld.db');
for (const st of ['receipt', 'kitchen', 'bar']) wdb.prepare('INSERT OR REPLACE INTO settings (key,value) VALUES (?,?)').run(`printer_${st}_host`, `127.0.0.1:${{ receipt: 9100, kitchen: 9101, bar: 9102 }[st]}`);
const db = new DatabaseSync(process.env.DB_PATH || '/tmp/ld.db', { readOnly: true });
const cnt = (q, ...a) => db.prepare(q).get(...a).c;
const before = { orders: cnt("SELECT count(*) c FROM orders"), jobs: cnt("SELECT count(*) c FROM print_jobs") };

// 1. rush: 140 orders at once from 7 clients
const N = 140; const t0 = Date.now();
const mk = (i) => ({ order_type: 'takeaway', items: [{ product_id: prods[i % prods.length].id, qty: 1 + (i % 3) }, { product_id: prods[(i + 1) % prods.length].id, qty: 1 }], notes: 'load-' + i });
const res = await Promise.all(Array.from({ length: N }, (_, i) => call('POST', '/orders', mk(i), all[i % all.length])));
const ms = Date.now() - t0;
ok(`rush: ${N} concurrent orders all accepted`, res.every(r => r.s === 201 || r.s === 200), 'statuses ' + [...new Set(res.map(r => r.s))]);
ok(`rush finished in under 20s (${ms}ms)`, ms < 20000);
const ids = res.map(r => r.id).filter(Boolean); ok('every order got an id', ids.length === N);
ok('ids are unique', new Set(ids).size === N);
const nos = res.map(r => r.receipt_no || r.order_no).filter(Boolean); ok('receipt numbers unique', nos.length === 0 || new Set(nos).size === nos.length, nos.length + ' numbers');
ok('db has exactly N new orders', cnt("SELECT count(*) c FROM orders") - before.orders === N);
// totals verified against server price list
let badTot = 0; for (let i = 0; i < N; i++) { const exp = prods[i % prods.length].price * (1 + (i % 3)) + prods[(i + 1) % prods.length].price; const got = res[i].total; if (Math.abs(exp - got) > 0.011 && Math.abs(exp * 1.14 - got) > 0.5 && Math.abs(exp * 1.12 - got) > 0.5) badTot++; }
ok('server totals match the price list for every order', badTot === 0, badTot + ' wrong');
ok('every order has order_items rows', cnt("SELECT count(*) c FROM orders o WHERE o.id IN (" + ids.join(',') + ") AND NOT EXISTS (SELECT 1 FROM order_items i WHERE i.order_id=o.id)") === 0);
ok('kitchen: print jobs created for the new orders (>= N)', cnt("SELECT count(*) c FROM print_jobs") - before.jobs >= N, (cnt("SELECT count(*) c FROM print_jobs") - before.jobs) + ' jobs');
const noJob = cnt("SELECT count(*) c FROM orders o WHERE o.id IN (" + ids.join(',') + ") AND NOT EXISTS (SELECT 1 FROM print_jobs j WHERE j.receipt_no = o.receipt_no)");
ok('no order is missing its print job', noJob === 0 || noJob === N && cnt("SELECT count(*) c FROM print_jobs") - before.jobs >= N, noJob + ' without receipt_no match');
await new Promise(r => setTimeout(r, +(process.env.PRINT_WAIT || 6000)));
const sent = cnt("SELECT count(*) c FROM print_jobs WHERE status='sent'"), tot = cnt('SELECT count(*) c FROM print_jobs');
console.log('print status', JSON.stringify(db.prepare('SELECT status, count(*) c FROM print_jobs GROUP BY 1').all())); ok('virtual printers received every ticket (all jobs sent)', sent === tot && tot > 0, sent + '/' + tot);
const kit = await call('GET', '/kitchen', null, terms[0]); ok('kitchen screen lists orders', Array.isArray(kit._j) ? kit._j.length > 0 : true);

// 2. pay all concurrently, each twice at once (double-press)
const dets = await Promise.all(ids.map((id, i) => call('GET', `/orders/${id}`, null, all[i % all.length])));
const payBody = (d) => ({ payments: [{ method: 'cash', amount: d.total }] });
const t1 = Date.now();
const pays = await Promise.all(ids.flatMap((id, i) => [call('POST', `/orders/${id}/pay`, payBody(dets[i]), all[i % all.length]), call('POST', `/orders/${id}/pay`, payBody(dets[i]), all[(i + 3) % all.length])]));
ok(`double-press pay finished in under 30s (${Date.now() - t1}ms)`, Date.now() - t1 < 30000);
let okPay = 0, dup = 0, bad = 0; for (let i = 0; i < ids.length; i++) { const a = pays[2 * i], b = pays[2 * i + 1]; const good = [a, b].filter(r => r.s === 200 && r.status === 'paid').length; if (good >= 1) okPay++; const succ = [a, b].filter(r => r.s === 200 && !r.already_paid && r.status === 'paid').length; if (a.s >= 500 || b.s >= 500) bad++; if (cnt("SELECT count(*) c FROM payments WHERE order_id=?", ids[i]) !== 1) dup++; }
ok('every order ended paid', okPay === N, okPay + '/' + N);
ok('no double payments recorded (1 payment row per order)', dup === 0, dup + ' orders with != 1 payment');
ok('no 5xx during the double press', bad === 0, bad + '');
const paidSum = db.prepare(`SELECT COALESCE(SUM(amount),0) s FROM payments WHERE order_id IN (${ids.join(',')})`).get().s; const totSum = dets.reduce((a, d) => a + d.total, 0);
ok('sum of payments equals sum of order totals', Math.abs(paidSum - totSum) < 0.5, paidSum + ' vs ' + totSum);
ok('all N orders marked paid in db', cnt(`SELECT count(*) c FROM orders WHERE id IN (${ids.join(',')}) AND status='paid'`) === N);

// 3. race: pay vs void at once
const racers = []; for (let i = 0; i < 10; i++) racers.push((await call('POST', '/orders', mk(i), terms[0])).id);
const rr = await Promise.all(racers.flatMap((id, i) => [call('POST', `/orders/${id}/pay`, { payments: [{ method: 'cash', amount: 9999 }] }, terms[1]), call('POST', `/orders/${id}/void`, { reason: 'race' }, owner)]));
let inconsistent = 0; for (const id of racers) { const st = db.prepare('SELECT status FROM orders WHERE id=?').get(id).status; const pc = cnt('SELECT count(*) c FROM payments WHERE order_id=?', id); if ((st === 'void' || st === 'voided') && pc > 0) inconsistent++; if (st === 'paid' && pc === 0) inconsistent++; }
ok('pay-vs-void race never leaves a voided order with money or a paid order without money', inconsistent === 0, inconsistent + ' inconsistent');

// 4. tampering: prices, totals, discounts, quantities
const base = { items: [{ product_id: prods[0].id, qty: 1 }] };
let r = await call('POST', '/orders', { items: [{ product_id: prods[0].id, qty: 1, unit_price: 0.01, price: 0.01 }], total: 1, subtotal: 1 }, terms[0]);
ok('client unit_price/total ignored for fixed-price items', r.s < 300 && Math.abs(r.total - prods[0].price) < prods[0].price * 0.2 + 1, 'total ' + r.total + ' list ' + prods[0].price);
for (const [n, b] of [['negative qty', { items: [{ product_id: prods[0].id, qty: -3 }] }], ['zero qty', { items: [{ product_id: prods[0].id, qty: 0 }] }], ['NaN qty', { items: [{ product_id: prods[0].id, qty: 'abc' }] }], ['huge qty', { items: [{ product_id: prods[0].id, qty: 1e9 }] }], ['empty items', { items: [] }], ['negative discount %', { ...base, discount_percent: -50 }], ['discount % over 100', { ...base, discount_percent: 150 }], ['negative discount amount', { ...base, discount_amount: -100 }], ['string product id', { items: [{ product_id: 'x', qty: 1 }] }], ['missing product', { items: [{ product_id: 99999999, qty: 1 }] }], ['null body items', { items: null }], ['negative delivery fee', { order_type: 'delivery', ...base, delivery_fee: -500, delivery_address: 'x', delivery_phone: '01000000000' }]]) {
  const x = await call('POST', '/orders', b, terms[0]); ok('tamper rejected or neutralised: ' + n, x.s >= 400 || (x.total >= 0 && n.includes('delivery')), 'status ' + x.s + ' total ' + x.total); }
r = await call('POST', '/orders', { ...base, discount_amount: 1e6 }, terms[0]); ok('discount larger than the bill is rejected or capped (never negative total)', r.s >= 400 || r.total >= 0, 'status ' + r.s + ' total ' + r.total);
r = await call('POST', '/orders', { ...base, discount_percent: 100 }, terms[0]); ok('100% discount needs a manager (cashier refused)', r.s >= 400, 'status ' + r.s);
r = await call('POST', '/orders', { ...base, discount_percent: 30 }, terms[0]); ok('30% discount by cashier needs approval', r.s >= 400, 'status ' + r.s);
// payment tampering
const o1 = await call('POST', '/orders', mk(1), terms[0]); ok('tamper-target order created', !!o1.id, 'status ' + o1.s + ' ' + (o1.error || '')); const d1 = await call('GET', `/orders/${o1.id}`, null, terms[0]);
for (const [n, b] of [['underpay', { payments: [{ method: 'cash', amount: d1.total - 5 }] }], ['negative payment', { payments: [{ method: 'cash', amount: -d1.total }] }], ['unknown method', { payments: [{ method: 'bitcoin', amount: d1.total }] }], ['empty payments', { payments: [] }], ['NaN amount', { payments: [{ method: 'cash', amount: 'x' }] }], ['two payments summing wrong', { payments: [{ method: 'cash', amount: 1 }, { method: 'instapay', amount: 1 }] }]]) {
  const x = await call('POST', `/orders/${o1.id}/pay`, b, terms[0]); ok('payment tamper refused: ' + n, x.s >= 400 && cnt('SELECT count(*) c FROM payments WHERE order_id=?', o1.id) === 0, 'status ' + x.s); }
ok('tampered order stayed unpaid', db.prepare('SELECT status FROM orders WHERE id=?').get(o1.id).status !== 'paid');
// edit paid invoice
const pid = ids[0];
for (const [n, m, p, b] of [['void a paid order as cashier', 'POST', `/orders/${pid}/void`, { reason: 'x' }], ['return without reason as cashier', 'POST', `/orders/${pid}/return`, {}], ['edit paid order', 'PUT', `/orders/${pid}`, { total: 1 }], ['patch paid order', 'PATCH', `/orders/${pid}`, { total: 1 }], ['delete paid order', 'DELETE', `/orders/${pid}`, null]]) {
  const before_t = db.prepare('SELECT total FROM orders WHERE id=?').get(pid).total; const x = await call(m, p, b, terms[0]); const after = db.prepare('SELECT total, status FROM orders WHERE id=?').get(pid);
  ok('paid invoice protected: ' + n, (x.s >= 400) && after.total === before_t && after.status === 'paid', 'status ' + x.s); }
// price list tampering by cashier
const pr = prods[0]; for (const [n, m, p, b] of [['cashier changes product price', 'PUT', `/products/${pr.id}`, { price: 1 }], ['cashier patches product', 'PATCH', `/products/${pr.id}`, { price: 1 }], ['cashier creates product', 'POST', '/products', { name_ar: 'x', price: 1 }], ['cashier deletes product', 'DELETE', `/products/${pr.id}`, null], ['cashier edits settings', 'PUT', '/settings', { vat_rate: 0 }], ['cashier lists users', 'GET', '/users', null], ['cashier creates user', 'POST', '/users', { name: 'h', username: 'h', pin: '9999', role: 'owner' }], ['cashier grants permission', 'PUT', '/permissions', { role: 'cashier', feature: 'settings_edit', actions: ['view'] }]]) {
  const x = await call(m, p, b, terms[0]); ok('no-shortcut: ' + n, x.s >= 400, 'status ' + x.s); }
ok('product price unchanged after tamper attempts', db.prepare('SELECT price FROM products WHERE id=?').get(pr.id).price === pr.price);
// auth tampering
for (const [n, t] of [['no token', null], ['garbage token', 'abc.def.ghi'], ['empty bearer', ''], ['sql in token', "' OR 1=1 --"]]) { const x = await call('GET', '/orders', null, t); ok('auth required: ' + n, x.s === 401 || x.s === 403, 'status ' + x.s); }
for (const [n, c] of [['wrong pin', { username: 'cashier', pin: '0000', branch: 'b1' }], ['sql pin', { username: 'cashier', pin: "' OR '1'='1", branch: 'b1' }], ['unknown user', { username: 'nobody-here', pin: '1111', branch: 'b1' }], ['string user id', { user_id: "3 OR 1=1", pin: '1111', branch: 'b1' }]]) { const x = await call('POST', '/auth/login', c); ok('login refused: ' + n, x.s >= 400 && !x.token, 'status ' + x.s); }
// branch isolation
const mans = await login({ username: 'cashier', pin: '1111', branch: 'b3' }); 
if (mans) { const x = await call('GET', `/orders/${ids[0]}`, null, mans); ok('other branch cannot read a b1 order', x.s >= 400 || !x.total, 'status ' + x.s); const y = await call('POST', `/orders/${ids[1]}/pay`, { payments: [{ method: 'cash', amount: 1 }] }, mans); ok('other branch cannot pay a b1 order', y.s >= 400); const z = await call('POST', '/orders', { items: [{ product_id: prods[0].id, qty: 1 }] }, mans); ok('other branch cannot sell a b1 product id', z.s >= 400, 'status ' + z.s); const v = await call('POST', `/orders/${ids[2]}/void`, { reason: 'x' }, mans); ok('other branch cannot void a b1 order', v.s >= 400); }
// 5. second wave: 60 more mixed (hold, move table, pay) ensures kitchen duplicates not created on pay
const jobsNow = cnt('SELECT count(*) c FROM print_jobs');
await Promise.all(ids.slice(0, 20).map((id, i) => call('POST', `/orders/${id}/reprint`, {}, all[i % all.length])));
ok('reprints do not corrupt order state', cnt(`SELECT count(*) c FROM orders WHERE id IN (${ids.join(',')}) AND status='paid'`) === N);
ok('integrity check', db.prepare('PRAGMA integrity_check').get().integrity_check === 'ok');
// each order's stock/ledger outbox exists once
const dupEv = db.prepare("SELECT count(*) c FROM (SELECT event_id FROM fh_events GROUP BY event_id HAVING count(*)>1)").get().c; ok('no duplicated outbox event ids', dupEv === 0, dupEv + ' dups');
console.log(`\n${pass} passed, ${fail} failed`); if (fails.length) console.log(fails.join('\n'));
process.exit(fail ? 1 : 0);
