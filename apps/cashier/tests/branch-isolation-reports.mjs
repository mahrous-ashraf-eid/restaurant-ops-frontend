// Branch isolation for reports/aggregates (owner decision 2026-12-01): a branch-bound
// manager sees only his own branch in reports, purchases, inventory, audit and shift
// reports (even by direct id); top management keeps the all-branch view.
// Seed-agnostic: compares the bound manager's view against the owner's ?branch= view.
// Throw-away DB and port; demo users from the seed.
const B = 'http://localhost:4653/api';
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : (fail++, console.log('FAIL', n, x)); };
const call = async (m, p, tok, body) => { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}) }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); return { s: r.status, t }; };
const login = async (u, p, b) => { const r = await call('POST', '/auth/login', null, { username: u, password: p, branch: b }); try { return JSON.parse(r.t).token; } catch { return null; } };

try {
  const ownT = await login('owner', 'demo-owner-123', 'b1');
  const ownM = await login('owner', 'demo-owner-123', 'b3');
  ok('owner logins', !!ownT && !!ownM);

  // owner creates a branch-bound manager (allowed_branches = b1 only)
  const mk = await call('POST', '/users', ownT, { name: 'محاسب فرع ١', role: 'manager', username: 'b1mgr', password: 'Branch 1-pass-12345', allowed_branches: ['b1'] });
  ok('bound manager created', mk.s === 201 || mk.s === 200, mk.t.slice(0, 120));
  const mgr = await login('b1mgr', 'Branch 1-pass-12345', 'b1');
  ok('bound manager login on own branch', !!mgr);
  const mgrDenied = await login('b1mgr', 'Branch 1-pass-12345', 'b3');
  ok('bound manager cannot log into another branch', !mgrDenied);

  // one NEW paid order per branch, paying the exact total from the order response
  const mkOrder = async (tok) => {
    await call('POST', '/shifts/open', tok, { opening_cash: 0, cashier_name: 'iso' });
    const prods = JSON.parse((await call('GET', '/products', tok)).t);
    const p = (prods.products || prods)[0];
    const o = JSON.parse((await call('POST', '/orders', tok, { order_type: 'takeaway', items: [{ product_id: p.id, qty: 1 }] })).t);
    const pay = await call('POST', '/orders/' + o.id + '/pay', tok, { payments: [{ method: 'cash', amount: o.total }] });
    return pay.s;
  };
  ok('new b1 order paid', (await mkOrder(ownT)) === 200);
  ok('new b3 order paid', (await mkOrder(ownM)) === 200);

  // summary: the bound manager's numbers equal the owner's ?branch=b1 numbers, and differ from the all-branch view
  // explicit window: the default window is the shop's local day, which can straddle a UTC date change
  const d0 = new Date(Date.now() - 86400000), d1 = new Date(Date.now() + 86400000);
  const day = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const RANGE = `from=${day(d0)} 00:00:00&to=${day(d1)} 23:59:59`;
  const ms = JSON.parse((await call('GET', '/reports/summary?' + RANGE, mgr)).t);
  const osT = JSON.parse((await call('GET', '/reports/summary?branch=b1&' + RANGE, ownM)).t);
  const osM = JSON.parse((await call('GET', '/reports/summary?branch=b3&' + RANGE, ownM)).t);
  const osAll = JSON.parse((await call('GET', '/reports/summary?' + RANGE, ownM)).t);
  const mgrOther = await call('GET', '/reports/summary?branch=b3&' + RANGE, mgr);
  ok('bound manager cannot ask for another branch summary', mgrOther.s === 403, mgrOther.s);
  ok('owner default summary covers every branch (b1 + b3)', Math.abs(osAll.sales - (osT.sales + osM.sales)) < 0.01, `all ${osAll.sales} vs b1 ${osT.sales} + b3 ${osM.sales}`);
  ok('manager summary == owner branch=b1 summary', ms.sales === osT.sales && ms.orders === osT.orders, `mgr ${ms.sales}/${ms.orders} vs owner-b1 ${osT.sales}/${osT.orders}`);
  ok('owner default summary is bigger than one branch', osAll.sales >= osT.sales && osAll.sales >= osM.sales, `all ${osAll.sales} vs b1 ${osT.sales} / b3 ${osM.sales}`);
  ok('manager gross_profit matches owner branch=b1', ms.gross_profit === osT.gross_profit, `${ms.gross_profit} vs ${osT.gross_profit}`);

  // daily + heatmap scoped the same way
  const md = JSON.parse((await call('GET', '/reports/daily', mgr)).t);
  const od = JSON.parse((await call('GET', '/reports/daily?branch=b1', ownM)).t);
  ok('manager daily == owner branch=b1 daily', JSON.stringify(md) === JSON.stringify(od));
  const mh = JSON.parse((await call('GET', '/reports/heatmap', mgr)).t);
  const oh = JSON.parse((await call('GET', '/reports/heatmap?branch=b1', ownM)).t);
  ok('manager heatmap == owner branch=b1 heatmap', JSON.stringify(mh) === JSON.stringify(oh));

  // purchases: scoped list + cross-branch write by product id refused
  await call('POST', '/purchases', ownT, { items: [{ product_id: (JSON.parse((await call('GET', '/products', ownT)).t).products || [])[0]?.id || 1, qty: 1, cost: 10 }], notes: 'iso-b1' });
  await call('POST', '/purchases', ownM, { items: [{ product_id: (JSON.parse((await call('GET', '/products', ownM)).t).products || [])[0]?.id || 1, qty: 1, cost: 10 }], notes: 'iso-b3' });
  const mp = JSON.parse((await call('GET', '/purchases', mgr)).t);
  const op = JSON.parse((await call('GET', '/purchases', ownM)).t);
  ok('manager purchases only b1', mp.length >= 1 && mp.every(x => x.branch === 'b1'), JSON.stringify(mp.map(x => x.branch)));
  ok('owner purchases sees more (all branches)', op.length > mp.length, `${op.length} vs ${mp.length}`);
  const mansPid = ((JSON.parse((await call('GET', '/products', ownM)).t).products || [])[0] || {}).id;
  const crossWrite = await call('POST', '/purchases', mgr, { items: [{ product_id: mansPid, qty: 1, cost: 5 }] });
  ok('manager cannot purchase into a b3 product (400)', crossWrite.s === 400, crossWrite.t.slice(0, 120));

  // shift Z-report by direct id: other branch's shift invisible to the bound manager
  const mansShift = JSON.parse((await call('GET', '/shifts/current', ownM)).t);
  if (mansShift) {
    const z = await call('GET', '/reports/z/' + mansShift.id, mgr);
    ok('manager gets 404 for b3 shift Z-report', z.s === 404, String(z.s));
    const zOwn = await call('GET', '/reports/z/' + mansShift.id, ownM);
    ok('owner still reads the shift report', zOwn.s === 200, String(zOwn.s));
  } else { ok('b3 shift found for Z test', false, 'no open b3 shift'); }

  // inventory scoped to session branch
  const low = JSON.parse((await call('GET', '/inventory/low-stock', mgr)).t);
  ok('manager low-stock only b1 products', low.every(x => x.branch === 'b1'), JSON.stringify(low).slice(0, 160));
  const mov = JSON.parse((await call('GET', '/inventory/movements', mgr)).t);
  ok('manager movements only b1 products', mov.every(x => !('branch' in x) || x.branch === 'b1'), JSON.stringify(mov).slice(0, 160));

  // audit: manager sees only own-branch rows; owner sees more
  const ma = JSON.parse((await call('GET', '/audit', mgr)).t);
  ok('manager audit scoped to b1', ma.every(x => x.branch === 'b1'), JSON.stringify(ma).slice(0, 200));
  const oa = JSON.parse((await call('GET', '/audit', ownM)).t);
  ok('owner audit sees all', oa.length >= ma.length);
// --- v2.12: customers per branch (owner shares, a bound user sees his branches only)
const mkC = await call('POST', '/customers', ownT, { name: 'عميل عزل ١', phone: '01000000111' });
const cust = JSON.parse(mkC.t);
ok('owner creates a customer', mkC.s === 201 && cust && cust.id, mkC.t.slice(0, 120));
const mgrC0 = JSON.parse((await call('GET', '/customers', mgr)).t) || [];
ok('bound manager sees the customer while it is shared with his branch', mgrC0.some(c => c.id === cust.id));
const mgrShare = await call('POST', '/customers/share', mgr, { id: cust.id, branches: ['b1'] });
ok('bound manager cannot share customers', mgrShare.s === 403, mgrShare.s);
const ownShare = await call('POST', '/customers/share', ownT, { id: cust.id, branches: ['b3'] });
ok('owner narrows the customer to b3', ownShare.s === 200, ownShare.t.slice(0, 120));
const mgrC1 = JSON.parse((await call('GET', '/customers', mgr)).t) || [];
ok('b1 manager no longer lists the b3 customer', !mgrC1.some(c => c.id === cust.id));
const mgrSearch = JSON.parse((await call('GET', '/customers?search=' + encodeURIComponent('عميل عزل'), mgr)).t) || [];
ok('search hides the foreign customer', !mgrSearch.some(c => c.id === cust.id));
const mgrPut = await call('PUT', '/customers/' + cust.id, mgr, { name: 'محاولة' });
ok('bound manager cannot edit a foreign customer', mgrPut.s === 403, mgrPut.s);
const ownList = JSON.parse((await call('GET', '/customers', ownT)).t) || [];
ok('owner still lists every customer', ownList.some(c => c.id === cust.id));
const ownBack = await call('POST', '/customers/share', ownT, { id: cust.id, branches: '*' });
ok('owner shares the customer back to every branch', ownBack.s === 200);
const mgrC2 = JSON.parse((await call('GET', '/customers', mgr)).t) || [];
ok('b1 manager sees it again', mgrC2.some(c => c.id === cust.id));

} catch (e) { fail++; console.log('ERR', e); }
console.log(`branch-isolation-reports: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
