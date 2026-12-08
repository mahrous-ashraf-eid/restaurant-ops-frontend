// Transfer price (sender decides; never below average cost). Server :4696 + ledger :4697 (see transfer-price.sh). Local demo data only.
import { DatabaseSync } from 'node:sqlite';
const B = 'http://127.0.0.1:4696', L = 'http://127.0.0.1:4697', LK = 'demo-chain-key-0123456789abcdef';
async function call(m, p, b, ck) { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', 'x-requested-with': 'warehouse-app', ...(ck ? { cookie: ck } : {}) }, body: b && m !== 'GET' ? JSON.stringify(b) : undefined }); let j = {}; try { j = await r.json(); } catch {} return { s: r.status, j, ck: (r.headers.get('set-cookie') || '').split(';')[0] }; }
const led = p => fetch(L + p, { headers: { 'x-fh-key': LK } }).then(r => r.json());
let bad = 0; const t = (n, ok, x) => { if (!ok) bad++; console.log(ok ? 'PASS' : 'FAIL', n, ok ? '' : JSON.stringify(x)); };
const lg = async (u, p) => { const x = await call('POST', '/api/login', { username: u, password: p }); if (x.j && x.j.must_change) await call('POST', '/api/password', { old: p, new: p + 'x9' }, x.ck); const y = x.j && x.j.must_change ? await call('POST', '/api/login', { username: u, password: p + 'x9' }) : x; return y.ck; };
const sleep = ms => new Promise(r => setTimeout(r, ms)); const near = (a, b) => Math.abs(a - b) < 0.011;
const DB = process.env.WH_DB || '/tmp/wh-pr.db'; // v2.16: نفس قاعدة السيرفر، مش مسار ثابت
const wdb = () => new DatabaseSync(DB, { readOnly: true });
(async () => {
  const O = await lg('owner', 'Owner-pass-12345');
  const br = (await call('GET', '/api/branches', null, O)).j, id = s => br.find(x => x.slug === s).id;
  const nr = await call('POST', '/api/items', { name: 'صنف تسعير تحويل', unit: 'كجم', category: 'جاف', min_qty: 1 }, O); const it = (await call('GET', '/api/items', null, O)).j.find(i => i.name === 'صنف تسعير تحويل'); if (!it) throw new Error('item create failed ' + JSON.stringify(nr));
  for (const [u, b2, r] of [['tk-t', 'b1', 'storekeeper'], ['tk-m', 'b3', 'storekeeper'], ['wk-t', 'b1', 'worker'], ['bm-t', 'b1', 'worker'], ['tk-d', 'b2', 'storekeeper']]) await call('POST', '/api/users', { username: u, name: u, role: r, branch: b2, password: 'Store-pass-1234' }, O);
  const T = await lg('tk-t', 'Store-pass-1234'), M = await lg('tk-m', 'Store-pass-1234'), D = await lg('tk-d', 'Store-pass-1234'), BM = await lg('bm-t', 'Store-pass-1234');
  // two lots: 20 @100 and 20 @200  => average 150
  await call('POST', '/api/receive', { item_id: it.id, qty: 20, unit_cost: 100, idem: 'tp-seed-0001' }, T); await call('POST', '/api/receive', { item_id: it.id, qty: 20, unit_cost: 200, idem: 'tp-seed-0002' }, T);
  const mk = async (q, idem) => { const r = await call('POST', '/api/transfers', { from: id('b1'), to: id('b3'), lines: [{ item_id: it.id, qty: q }], idem }, T); return r.j.id; };
  const send = (tid, prices, ck = T) => call('POST', '/api/transfers/act', { id: tid, action: 'send', ...(prices ? { prices } : {}) }, ck);
  const lotsQty = (w) => { const d = wdb(); const r = d.prepare('select coalesce(sum(qty),0) q from lots where item_id=? and wh=?').get(it.id, w); d.close(); return r.q; };
  const T0 = lotsQty(id('b1')), M0 = lotsQty(id('b3')); // 40 / 0
  let tid = await mk(10, 'pr-req-000001');
  let r = await send(tid, [{ item_id: it.id, price: 150 }]); t('send 10 @150', r.s === 200, r);
  const act = (b, ck = M) => call('POST', '/api/transfers/act', { id: tid, action: 'receive', ...b }, ck);
  r = await act({ received: [{ item_id: it.id, qty: 11 }] }); t('more than sent rejected', r.s === 400, r);
  r = await act({ received: [{ item_id: it.id, qty: -1 }] }); t('negative rejected', r.s === 400, r);
  r = await act({ received: [{ item_id: it.id, qty: 'abc' }] }); t('text rejected', r.s === 400, r);
  r = await act({ received: [{ item_id: 99999, qty: 1 }] }); t('unknown item rejected', r.s === 400, r);
  r = await act({ received: [{ item_id: it.id, qty: 6 }] }); t('shortage without reason rejected', r.s === 400, r);
  r = await act({ received: [{ item_id: it.id, qty: 0 }], reason: 'ما وصلش حاجة' }); t('zero everything rejected (use reject)', r.s === 400, r);
  r = await act({ received: [{ item_id: it.id, qty: 6 }], reason: 'كرتونتين اتبهدلوا' }, T); t('sender cannot receive', r.s === 403, r);
  t('after rejects: transfer still sent, receiver stock 0', lotsQty(id('b3')) === 0);
  r = await act({ received: [{ item_id: it.id, qty: 6 }], reason: 'كرتونتين اتبهدلوا' }); t('receive 6 of 10 with reason', r.s === 200 && r.j.status === 'received', r);
  t('receiver got 6', near(lotsQty(id('b3')), 6));
  t('sender got 4 back (40-10+4=34)', near(lotsQty(id('b1')), 34));
  const d = wdb(); const bl = d.prepare("select qty,unit_cost from lots where item_id=? and wh=? and id=(select max(id) from lots where item_id=? and wh=?)").get(it.id, id('b1'), it.id, id('b1')); d.close();
  t('shortfall lot at original cost (not transfer price)', bl && near(bl.qty, 4) && (near(bl.unit_cost, 100) || near(bl.unit_cost, 200)), bl);
  await sleep(1500);
  { const d2 = wdb(); const ev = d2.prepare("select payload from acc_outbox where event_id=?").get('wh-tr-' + tid); d2.close(); const pl = ev && JSON.parse(ev.payload); const ln = pl && pl.lines[0];
    t('ledger event carries only the received part (price 900, cost 6 x lot cost)', ln && near(ln.price, 900) && ln.cost > 0 && ln.cost < 1500, pl); }
  r = await act({ received: [{ item_id: it.id, qty: 1 }], reason: 'x2 again' }); t('already received cannot receive again', r.s === 409, r);
  const v = (await call('GET', '/api/transfers', null, M)).j.find(x => x.id === tid); t('transfer shows shortage note', /نقص/.test(v.end_reason || ''), v);
  // full receipt without body still works
  tid = await mk(5, 'pr-req-000002'); r = await send(tid); t('send 5', r.s === 200, r);
  r = await act({}); t('plain receive (no body) works as before', r.s === 200, r);
  t('receiver 6+5=11', near(lotsQty(id('b3')), 11));
  // full qty given explicitly
  tid = await mk(2, 'pr-req-000003'); r = await send(tid); r = await act({ received: [{ item_id: it.id, qty: 2 }] }); t('explicit full qty needs no reason', r.s === 200, r);
  console.log(bad ? 'FAILED ' + bad : 'ALL PASSED'); process.exit(bad ? 1 : 0);
})();
