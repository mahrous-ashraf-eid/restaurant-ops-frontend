// Splitting a check by item at the POS: the moved lines leave the first check, totals on both
// checks are recomputed from their lines, and a table with a split check still open stays occupied.
const B = `http://localhost:${process.env.PORT || 4662}/api`;
let pass = 0, fail = 0;
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (note ? ' -> ' + note : '')); } };
const call = async (m, p, tok, body, hdr = {}) => {
  const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}), ...hdr }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
  return { s: r.status, j };
};
const login = async (u, p, b = 'b1') => (await call('POST', '/auth/login', null, { username: u, password: p, branch: b })).j?.token;

const owner = await login('owner', 'demo-owner-123');
const cashier = await login('cashier', 'demo-cashier-123');
ok('logins', !!owner && !!cashier);
await call('POST', '/shifts/open', cashier, { cashier_name: 'كاشير', opening_cash: 0 });

const prods = (await call('GET', '/products', cashier)).j;
const list = prods.products || prods;
const fixed = list.filter(p => !p.daily_price && p.price > 0 && !p.track_stock).slice(0, 2);
ok('two fixed-price products for the test', fixed.length === 2, 'found ' + fixed.length);
const [A, Bp] = fixed;

const mkOrder = async (items, extra = {}) => (await call('POST', '/orders', cashier, { order_type: 'takeaway', items, ...extra })).j;

// 1. move one of two pieces of A into a second check
const o1 = await mkOrder([{ product_id: A.id, qty: 2 }, { product_id: Bp.id, qty: 1 }]);
const lineA = o1.items.find(it => it.product_id === A.id);
const sp1 = await call('POST', `/orders/${o1.id}/split`, cashier, { items: [{ order_item_id: lineA.id, qty: 1 }] });
ok('split accepted', sp1.s === 201 && !!sp1.j?.to?.id, sp1.s + ' ' + JSON.stringify(sp1.j).slice(0, 160));
const fromA = sp1.j?.from?.items?.find(it => it.product_id === A.id);
const toA = sp1.j?.to?.items?.find(it => it.product_id === A.id);
ok('moved quantity leaves the first check', fromA && fromA.qty === 1, JSON.stringify(fromA));
ok('moved quantity arrives on the second check', toA && toA.qty === 1, JSON.stringify(toA));
ok('first check keeps its other line', sp1.j.from.items.some(it => it.product_id === Bp.id));
ok('second check has only the moved line', sp1.j.to.items.length === 1);
ok('first check total recomputed', sp1.j.from.total === Math.round((A.price * 1 + Bp.price) * 100) / 100, String(sp1.j.from.total));
ok('second check total recomputed', sp1.j.to.total === Math.round(A.price * 100) / 100, String(sp1.j.to.total));
ok('both checks stay held', sp1.j.from.status === 'held' && sp1.j.to.status === 'held');
ok('new check got its own receipt number', sp1.j.to.receipt_no && sp1.j.to.receipt_no !== sp1.j.from.receipt_no, sp1.j.to.receipt_no);

// 2. guards
const o2 = await mkOrder([{ product_id: A.id, qty: 1 }, { product_id: Bp.id, qty: 1 }]);
const all = await call('POST', `/orders/${o2.id}/split`, cashier, { items: o2.items.map(it => ({ order_item_id: it.id, qty: it.qty })) });
ok('splitting every line away is refused', all.s === 400, all.s + ' ' + JSON.stringify(all.j).slice(0, 120));
const unknown = await call('POST', `/orders/${o2.id}/split`, cashier, { items: [{ order_item_id: 999999, qty: 1 }] });
ok('unknown line refused', unknown.s === 400);
const tooMany = await call('POST', `/orders/${o2.id}/split`, cashier, { items: [{ order_item_id: o2.items[0].id, qty: 99 }] });
ok('quantity above the line refused', tooMany.s === 400);
const dup = await call('POST', `/orders/${o2.id}/split`, cashier, { items: [{ order_item_id: o2.items[0].id, qty: 1 }, { order_item_id: o2.items[0].id, qty: 1 }] });
ok('duplicate line refused', dup.s === 400);

// 3. a discounted check cannot be split (the discount belongs to the whole check)
const o3 = (await call('POST', '/orders', owner, { order_type: 'takeaway', items: [{ product_id: A.id, qty: 1 }, { product_id: Bp.id, qty: 1 }], discount_amount: 5 })).j; // owner may discount without a manager token
const disc = await call('POST', `/orders/${o3.id}/split`, cashier, { items: [{ order_item_id: o3.items[0].id, qty: 1 }] });
ok('discounted check refused', disc.s === 409, disc.s);

// 4. a paid check cannot be split
const o4 = await mkOrder([{ product_id: A.id, qty: 2 }]);
await call('POST', `/orders/${o4.id}/pay`, cashier, { payments: [{ method: 'cash', amount: o4.total }] });
const paidSplit = await call('POST', `/orders/${o4.id}/split`, cashier, { items: [{ order_item_id: o4.items[0].id, qty: 1 }] });
ok('paid check refused', paidSplit.s === 409, paidSplit.s);

// 5. a table with a split check still open stays occupied until the last check is paid
const readTables = async () => { const j = (await call('GET', '/tables', cashier)).j; return Array.isArray(j) ? j : (j.tables || []); };
const tableList = await readTables();
const free = tableList.find(t => !t.current_order_id && (t.status === 'free' || !t.status));
if (free) {
  const dine = (await call('POST', '/orders', cashier, { order_type: 'dine_in', table_id: free.id, items: [{ product_id: A.id, qty: 2 }, { product_id: Bp.id, qty: 1 }] })).j;
  const dineLine = dine.items.find(it => it.product_id === A.id);
  const dsplit = await call('POST', `/orders/${dine.id}/split`, cashier, { items: [{ order_item_id: dineLine.id, qty: 1 }] });
  ok('dine-in split accepted', dsplit.s === 201, dsplit.s + ' ' + JSON.stringify(dsplit.j).slice(0, 120));
  const t1 = (await readTables()).find(t => t.id === free.id);
  ok('table still occupied after the split', t1 && t1.status === 'occupied', JSON.stringify(t1));
  await call('POST', `/orders/${dsplit.j.to.id}/pay`, cashier, { payments: [{ method: 'cash', amount: dsplit.j.to.total }] });
  const t2 = (await readTables()).find(t => t.id === free.id);
  ok('paying one check keeps the table occupied', t2 && t2.status === 'occupied', JSON.stringify(t2));
  await call('POST', `/orders/${dsplit.j.from.id}/pay`, cashier, { payments: [{ method: 'cash', amount: dsplit.j.from.total }] });
  const t3 = (await readTables()).find(t => t.id === free.id);
  ok('paying the last check frees the table', t3 && t3.status === 'free' && !t3.current_order_id, JSON.stringify(t3));
} else {
  console.log('SKIP dine-in table case: no free table in the demo data');
}

// 6. both checks pay like any other check, and the money adds up
const o6 = await mkOrder([{ product_id: A.id, qty: 2 }, { product_id: Bp.id, qty: 1 }]);
const line6 = o6.items.find(it => it.product_id === A.id);
const sp6 = (await call('POST', `/orders/${o6.id}/split`, cashier, { items: [{ order_item_id: line6.id, qty: 1 }] })).j;
const p1 = await call('POST', `/orders/${sp6.from.id}/pay`, cashier, { payments: [{ method: 'cash', amount: sp6.from.total }] });
const p2 = await call('POST', `/orders/${sp6.to.id}/pay`, cashier, { payments: [{ method: 'cash', amount: sp6.to.total }] });
ok('both checks pay', p1.s === 200 && p2.s === 200, p1.s + '/' + p2.s);
ok('paid money equals the original bill', Math.round((p1.j.total + p2.j.total) * 100) / 100 === Math.round(o6.total * 100) / 100, `${p1.j.total}+${p2.j.total} vs ${o6.total}`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
