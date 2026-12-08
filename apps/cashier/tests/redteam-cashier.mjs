// Red-team probe for the cashier app (local throwaway DB). Prints one line per scenario: BLOCKED / HOLE.
const B = 'http://localhost:4650/api';
const call = async (m, p, tok, body, hdr = {}) => { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}), ...hdr }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} return { s: r.status, t, j }; };
const login = async (u, p, b) => (await call('POST', '/auth/login', null, { username: u, password: p, branch: b })).j.token;
const out = []; const rec = (name, blocked, note = '') => { out.push((blocked ? 'BLOCKED ' : 'HOLE    ') + name + (note ? ' -> ' + note : '')); };
const own = await login('owner', 'demo-owner-123', 'b1'), csh = await login('cashier', 'demo-cashier-123', 'b1'), mgr = await login('manager', 'demo-manager-123', 'b1');
const approve = async () => (await call('POST', '/auth/verify-manager', csh, { username: 'manager', password: 'demo-manager-123' })).j.approval_token;
await call('POST', '/shifts/open', csh, { cashier_name: 'كاشير', opening_cash: 0 });
const prods = (await call('GET', '/products', csh)).j; const list = prods.products || prods;
const fixed = list.find(p => !p.daily_price && p.price > 0 && p.is_active !== 0 && !p.track_stock) || list.find(p => !p.daily_price && p.price > 0);
const daily = list.find(p => p.daily_price);
const mk = (items, extra = {}) => call('POST', '/orders', csh, { order_type: 'retail', items, ...extra });
const total = (r) => r.j && (r.j.total ?? r.j.order?.total);
// ---- input abuse
for (const [n, q] of [['negative qty', -3], ['zero qty', 0], ['qty 1e9', 1e9], ['qty NaN string', 'abc'], ['qty Infinity', 'Infinity']]) { const r = await mk([{ product_id: fixed.id, qty: q }]); rec(n, r.s >= 400, r.s); }
for (const [n, d] of [['discount 150%', { discount_percent: 150 }], ['discount -10%', { discount_percent: -10 }], ['discount amount negative', { discount_amount: -50 }], ['discount 100% by cashier (no approval)', { discount_percent: 100 }], ['discount amount > subtotal by cashier', { discount_amount: 99999 }]]) { const r = await mk([{ product_id: fixed.id, qty: 1 }], d); rec(n, r.s >= 400, r.s + ' ' + (r.j?.error || '')); }
{ const r = await mk([{ product_id: fixed.id, qty: 1, discount: 50 }]); rec('line discount by cashier w/o approval', r.s >= 400, r.s); }
{ const r = await mk([{ product_id: fixed.id, qty: 1, unit_price: 0.01, price: 0.01, total: 0.01 }], { total: 1, subtotal: 1 }); rec('client-set price/total on fixed-price item ignored', r.s === 201 || r.s === 200 ? Math.abs(total(r) - fixed.price * (1 + 0)) < fixed.price * 0.2 + 0.01 : true, 'order total ' + total(r) + ' vs menu ' + fixed.price); }
if (daily) { for (const up of [0.01, 1, 1e7]) { const r = await mk([{ product_id: daily.id, qty: 1, unit_price: up }]); rec(`daily-price item entered at ${up} by cashier`, r.s >= 400, r.s + ' total ' + total(r)); } }
// ---- pay / replay
const o1 = await mk([{ product_id: fixed.id, qty: 2 }]); const id1 = o1.j.id ?? o1.j.order?.id; const t1 = total(o1);
rec('pay with negative amount', (await call('POST', `/orders/${id1}/pay`, csh, { payments: [{ method: 'cash', amount: -5 }, { method: 'cash', amount: t1 + 5 }] })).s >= 400);
rec('pay with less than total', (await call('POST', `/orders/${id1}/pay`, csh, { payments: [{ method: 'cash', amount: 1 }] })).s >= 400);
rec('pay with fake method', (await call('POST', `/orders/${id1}/pay`, csh, { payments: [{ method: 'bitcoin', amount: t1 }] })).s >= 400);
const p1 = await call('POST', `/orders/${id1}/pay`, csh, { payments: [{ method: 'cash', amount: t1 }] }); rec('legit pay works', p1.s === 200, p1.s);
const p2 = await call('POST', `/orders/${id1}/pay`, csh, { payments: [{ method: 'cash', amount: t1 }] }); rec('double pay / replay of same pay', p2.s === 409, p2.s);
const pays = await call('GET', `/orders/${id1}`, csh); const sumPaid = (pays.j.payments || []).reduce((s, p) => s + (p.method === 'cash' ? p.amount : 0), 0); rec('only one payment recorded after replay', (pays.j.payments || []).length === 1, 'cash recorded ' + sumPaid);
// ---- void / refund fraud
rec('void paid order', (await call('POST', `/orders/${id1}/void`, csh, { reason: 'x' })).s >= 400);
rec('cashier return without manager approval', (await call('POST', `/orders/${id1}/return`, csh, { items: [{ order_item_id: pays.j.items[0].id, qty: 1 }] })).s === 403);
{ const tok = await approve(); const it = pays.j.items[0];
  rec('return qty > bought (with approval)', (await call('POST', `/orders/${id1}/return`, csh, { items: [{ order_item_id: it.id, qty: 99 }] }, { 'x-manager-approval': tok })).s >= 400);
  const tok2 = await approve(); rec('return negative qty', (await call('POST', `/orders/${id1}/return`, csh, { items: [{ order_item_id: it.id, qty: -1 }] }, { 'x-manager-approval': tok2 })).s >= 400);
  const tok3 = await approve(); const r1 = await call('POST', `/orders/${id1}/return`, csh, { items: [{ order_item_id: it.id, qty: 1 }] }, { 'x-manager-approval': tok3 }); rec('legit return with approval', r1.s === 200, r1.s);
  const r2 = await call('POST', `/orders/${id1}/return`, csh, { items: [{ order_item_id: it.id, qty: 1 }] }, { 'x-manager-approval': tok3 }); rec('approval token reuse (single use)', r2.s === 403, r2.s);
  const tok4 = await approve(); const r3 = await call('POST', `/orders/${id1}/return`, csh, { items: [{ order_item_id: it.id, qty: 2 }] }, { 'x-manager-approval': tok4 }); rec('return more than remaining (2 bought, 1 already returned)', r3.s >= 400, r3.s);
  const full = (await call('GET', `/orders/${id1}`, csh)).j; const refunded = (full.payments || []).filter(p => /refund/.test(p.method)).reduce((s, p) => s + p.amount, 0); rec('total refunded <= paid', refunded <= t1 + 0.001, `refunded ${refunded} paid ${t1}`);
  rec('forged approval token', (await call('POST', `/orders/${id1}/return`, csh, { items: [{ order_item_id: it.id, qty: 1 }] }, { 'x-manager-approval': 'deadbeef' })).s === 403); }
// ---- editing closed invoices
for (const [m, p] of [['PUT', `/orders/${id1}`], ['PATCH', `/orders/${id1}`], ['DELETE', `/orders/${id1}`], ['PUT', `/orders/${id1}/items/1`], ['DELETE', `/orders/${id1}/payments/1`]]) { const r = await call(m, p, own, { total: 1 }); rec(`${m} ${p} (even as owner)`, r.s === 404 || r.s === 405, r.s); }
// ---- price / stock / catalog by cashier
rec('cashier changes product price', (await call('PUT', `/products/${fixed.id}`, csh, { price: 1 })).s === 403);
rec('cashier stock adjust', (await call('POST', `/products/${fixed.id}/adjust`, csh, { delta: 100, reason: 'x' })).s === 403);
rec('cashier sets daily prices', (await call('PUT', '/products/daily-prices', csh, { prices: [] })).s === 403);
rec('cashier reads audit log', (await call('GET', '/audit', csh)).s === 403);
rec('cashier edits permissions', (await call('PUT', '/permissions', csh, { role: 'cashier', permissions: { discounts_apply: true } })).s === 403);
rec('cashier promotes self', (await call('PUT', '/users/2', csh, { role: 'owner' })).s === 403);
rec('cashier creates user', (await call('POST', '/users', csh, { name: 'x', role: 'cashier', username: 'zz1', password: 'Passw0rd!!x' })).s === 403);
rec('cashier reads fraud signals', (await call('GET', '/fraud-signals', csh)).s === 403);
rec('cashier deletes expense', (await call('DELETE', '/expenses/1', csh)).s === 403);
rec('cashier backup download', (await call('GET', '/backup', csh)).s === 403);
rec('cashier closes branch', (await call('PUT', '/branches/b1', csh, { visible: false, confirm: 'b1' })).s === 403);
// ---- shift / cash tampering
rec('open second shift', (await call('POST', '/shifts/open', csh, { cashier_name: 'x', opening_cash: 0 })).s === 409);
{ const r = await call('POST', '/expenses', csh, { amount: 999999, reason: 'x' }); rec('huge cash expense by cashier w/o approval', r.s >= 400, r.s); }
{ const r = await call('POST', '/expenses', csh, { amount: 500, reason: 'مشتريات' }); rec('moderate expense by cashier', true, 'status ' + r.s + ' (allowed by design; check it is audited + flagged)'); }
{ const r = await call('POST', '/shifts/close', csh, { closing_cash: -100 }); rec('close shift with negative closing cash', r.s >= 400, r.s + ' ' + r.t.slice(0, 80)); }
// ---- detection
const fs = await call('GET', '/fraud-signals', own); rec('owner sees fraud signals', fs.s === 200, fs.t.slice(0, 160));
const au = await call('GET', '/audit', own); rec('audit log has the return approvals', /manager_approval|order.return|return/.test(au.t), au.t.length + ' bytes');
console.log(out.join('\n')); console.log(out.filter(x => x.startsWith('HOLE')).length + ' holes of ' + out.length);
