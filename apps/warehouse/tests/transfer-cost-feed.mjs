// Transfer price (sender decides; never below average cost). Server :4696 + ledger :4697 (see transfer-price.sh). Local demo data only.
import { DatabaseSync } from 'node:sqlite';
const B = 'http://127.0.0.1:4696', L = 'http://127.0.0.1:4697', LK = 'demo-chain-key-0123456789abcdef';
async function call(m, p, b, ck) { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', 'x-requested-with': 'warehouse-app', ...(ck ? { cookie: ck } : {}) }, body: b && m !== 'GET' ? JSON.stringify(b) : undefined }); let j = {}; try { j = await r.json(); } catch {} return { s: r.status, j, ck: (r.headers.get('set-cookie') || '').split(';')[0] }; }
const led = p => fetch(L + p, { headers: { 'x-fh-key': LK } }).then(r => r.json());
let bad = 0; Object.defineProperty(globalThis, "__bad", { get: () => bad }); const t = (n, ok, x) => { if (!ok) bad++; console.log(ok ? 'PASS' : 'FAIL', n, ok ? '' : JSON.stringify(x)); };
const lg = async (u, p) => { const x = await call('POST', '/api/login', { username: u, password: p }); if (x.j && x.j.must_change) await call('POST', '/api/password', { old: p, new: p + 'x9' }, x.ck); const y = x.j && x.j.must_change ? await call('POST', '/api/login', { username: u, password: p + 'x9' }) : x; return y.ck; };
const sleep = ms => new Promise(r => setTimeout(r, ms)); const near = (a, b) => Math.abs(a - b) < 0.011;
const DB = process.env.WH_DB || '/tmp/wh-pr.db'; // v2.16: نفس قاعدة السيرفر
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
  const CB = 'http://127.0.0.1:4698';
  const cc = async (m, p, b, ck) => { const r = await fetch(CB + p, { method: m, headers: { 'content-type': 'application/json', 'x-requested-with': 'fh', ...(ck ? { cookie: ck } : {}) }, body: b ? JSON.stringify(b) : undefined }); const ct = r.headers.get('set-cookie'); let j = null; try { j = await r.json(); } catch {} return { s: r.status, j, ck: ct ? ct.split(';')[0] : null }; };
  const CK = (await cc('POST', '/api/login', { password: 'demo1234' })).ck; t('cost owner login', !!CK);
  const feed = async () => { await sleep(1800); return (await cc('GET', '/api/wh-transfers', null, CK)).j || []; };
  const stockBefore = JSON.stringify((await cc('GET', '/api/items', null, CK)).j.map(i => [i.id, i.qty]));
  const mk2 = async (q, idem) => { const r = await call('POST', '/api/transfers', { from: id('b1'), to: id('b3'), lines: [{ item_id: it.id, qty: q }], idem }, T); return r.j.id; };
  // the cost app must know the item by name; add it there so the feed line is matched
  let tid = await mk2(10, 'cf-req-000001'); let r = await send(tid, [{ item_id: it.id, price: 150 }]); t('sent', r.s === 200, r);
  let f = await feed(); let g = f.find(x => x.code === 'TR-' + String(tid).padStart(6, '0')) || f[0];
  t('cost sees the transfer as in transit: 10 sent, nothing received', g && g.status === 'sent' && g.lines[0].sent === 10 && g.lines[0].received === 0, f);
  r = await call('POST', '/api/transfers/act', { id: tid, action: 'receive', received: [{ item_id: it.id, qty: 6 }], reason: 'كرتونتين اتبهدلوا' }, M); t('receive 6 of 10', r.s === 200, r);
  f = await feed(); g = f.find(x => x.code === (g && g.code));
  t('cost now shows received 6, short 4, status received, with reason', g && g.status === 'received' && g.lines[0].sent === 10 && g.lines[0].received === 6 && g.lines[0].short === 4 && /بهدل/.test(g.reason), f);
  t('one row per transfer item (no duplicates)', g && g.lines.length === 1);
  // cancel after send returns to sender: cost shows returned
  tid = await mk2(3, 'cf-req-000002'); r = await send(tid); r = await call('POST', '/api/transfers/act', { id: tid, action: 'cancel', reason: 'الغاء للتجربة' }, T); t('cancel ok', r.s === 200, r);
  f = await feed(); t('cancelled-in-transit shows as returned in cost', f.some(x => x.status === 'returned' && x.lines[0].sent === 3 && x.lines[0].received === 0), f);
  // no money, kitchen stock unchanged
  t('cost kitchen stock numbers unchanged by transfers', JSON.stringify((await cc('GET', '/api/items', null, CK)).j.map(i => [i.id, i.qty])) === stockBefore);
  // replays are safe
  const raw = await fetch(CB + '/api/events/warehouse-transfer', { method: 'POST', headers: { 'content-type': 'application/json', 'x-fh-key': 'whcostkey-0123456789abcdef0123' }, body: JSON.stringify({ event_id: 'wh-trr-replay-001', status: 'received', code: 'X', from_branch: 'b1', to_branch: 'b3', lines: [{ item: 'x', unit: 'u', sent: 1, received: 1, short: 0 }] }) }); const raw2 = await fetch(CB + '/api/events/warehouse-transfer', { method: 'POST', headers: { 'content-type': 'application/json', 'x-fh-key': 'whcostkey-0123456789abcdef0123' }, body: JSON.stringify({ event_id: 'wh-trr-replay-001', status: 'received', code: 'X', from_branch: 'b1', to_branch: 'b3', lines: [{ item: 'x', unit: 'u', sent: 1, received: 1, short: 0 }] }) });
  t('feed accepts then ignores a replay', raw.status === 200 && (await raw2.json()).duplicate === true);
  const bad = await fetch(CB + '/api/events/warehouse-transfer', { method: 'POST', headers: { 'content-type': 'application/json', 'x-fh-key': 'whcostkey-0123456789abcdef0123' }, body: JSON.stringify({ event_id: 'wh-trr-bad-0001', status: 'received', code: 'X', from_branch: 'b1', to_branch: 'b3', lines: [{ item: 'x', unit: 'u', sent: 1, received: 5, short: 0 }] }) }); t('received > sent refused', bad.status === 400);
  const nokey = await fetch(CB + '/api/events/warehouse-transfer', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }); t('no key refused', nokey.status === 401 || nokey.status === 403);
  console.log(globalThis.__bad ? 'FAILED ' + globalThis.__bad : 'ALL PASSED'); process.exit(globalThis.__bad ? 1 : 0);
})();
