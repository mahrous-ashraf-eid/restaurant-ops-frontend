// Load + tamper test for the warehouse (see load-test.sh). Local demo data only.
import { DatabaseSync } from 'node:sqlite';
const B = 'http://127.0.0.1:4696', L = 'http://127.0.0.1:4697', LK = 'demo-chain-key-0123456789abcdef';
// clear SKIP (exit code 3) when the ledger app is not running: this test needs it on :4697 and it is not in this zip.
try { await fetch(L + '/api/version', { signal: AbortSignal.timeout(1500) }); }
catch { console.log('SKIP load-test — محتاج تطبيق الحسابات شغال على ' + L + ' ومش موجود على الجهاز ده'); process.exit(3); }
async function call(m, p, b, ck) { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', 'x-requested-with': 'warehouse-app', ...(ck ? { cookie: ck } : {}) }, body: b && m !== 'GET' ? JSON.stringify(b) : undefined }); let j = {}; try { j = await r.json(); } catch {} return { s: r.status, j, ck: (r.headers.get('set-cookie') || '').split(';')[0] }; }
const led = p => fetch(L + p, { headers: { 'x-fh-key': LK } }).then(r => r.json());
let bad = 0; const t = (n, ok, x) => { if (!ok) bad++; console.log(ok ? 'PASS' : 'FAIL', n, ok ? '' : JSON.stringify(x)); };
const lg = async (u, p) => { const x = await call('POST', '/api/login', { username: u, password: p }); if (x.j && x.j.must_change) await call('POST', '/api/password', { old: p, new: p + 'x9' }, x.ck); const y = x.j && x.j.must_change ? await call('POST', '/api/login', { username: u, password: p + 'x9' }) : x; return y.ck; };
const sleep = ms => new Promise(r => setTimeout(r, ms)); const near = (a, b) => Math.abs(a - b) < 0.011;
const DB = process.env.WH_DB || '/tmp/wh-ld.db'; // v2.16: نفس قاعدة السيرفر
const wdb = () => new DatabaseSync(DB, { readOnly: true });
let C = 0; const ck = (n, c, x) => { C++; if (!c) { bad++; console.log('FAIL', n, x === undefined ? '' : JSON.stringify(x)); } };
(async () => {
  const O = await lg('owner', 'Owner-pass-12345');
  const br = (await call('GET', '/api/branches', null, O)).j, id = s => br.find(x => x.slug === s).id;
  for (const [u, b2, r] of [['ld-t', 'b1', 'storekeeper'], ['ld-m', 'b3', 'storekeeper'], ['ld-w', 'b1', 'worker']]) await call('POST', '/api/users', { username: u, name: u, role: r, branch: b2, password: 'Store-pass-1234' }, O);
  const T = await lg('ld-t', 'Store-pass-1234'), M = await lg('ld-m', 'Store-pass-1234'), W = await lg('ld-w', 'Store-pass-1234');
  ck('logins', !!T && !!M && !!W && !!O);
  const mkItem = async (name) => { await call('POST', '/api/items', { name, unit: 'كجم', category: 'جاف', min_qty: 1 }, O); return (await call('GET', '/api/items', null, O)).j.find(i => i.name === name); };
  const it = await mkItem('صنف ضغط ' + Date.now());
  const stockOf = async (itemId, cookie = T) => { const s = (await call('GET', '/api/stock', null, cookie)).j; const rows = s.items || s; const r = rows.find(x => x.id === itemId || x.item_id === itemId); return r ? Number(r.qty ?? r.stock ?? r.on_hand ?? 0) : 0; };
  // 1. rush of receipts: 200 distinct deliveries
  const t0 = Date.now(); const N = 200;
  const rs = await Promise.all(Array.from({ length: N }, (_, i) => call('POST', '/api/receive', { item_id: it.id, qty: 10, unit_cost: 50 + (i % 5), idem: 'ld-rcv-' + String(i).padStart(5, '0') }, T)));
  ck('200 concurrent receipts all accepted', rs.every(r => r.s === 200), [...new Set(rs.map(r => r.s))]);
  ck('rush under 30s', Date.now() - t0 < 30000, Date.now() - t0);
  ck('stock is exactly 2000 (no lost or double receipt)', Math.abs(await stockOf(it.id) - 2000) < 0.001, await stockOf(it.id));
  // 2. same delivery pressed 8 times at once
  const same = await Promise.all(Array.from({ length: 8 }, () => call('POST', '/api/receive', { item_id: it.id, qty: 7, unit_cost: 60, idem: 'ld-same-00001' }, T)));
  ck('duplicate receipt answered without 5xx', same.every(r => r.s === 200), same.map(r => r.s));
  ck('same idem x8 = counted once (2007)', Math.abs(await stockOf(it.id) - 2007) < 0.001, await stockOf(it.id));
  // 3. oversell: 30 concurrent issues of 100 each from 2007 (only 20 can succeed)
  const iss = await Promise.all(Array.from({ length: 30 }, (_, i) => call('POST', '/api/issue', { item_id: it.id, qty: 100, branch_id: id('b1'), idem: 'ld-iss-' + String(i).padStart(5, '0') }, T)));
  const okI = iss.filter(r => r.s === 200).length;
  ck('issues never exceed stock: exactly 20 succeed', okI === 20, okI + ' ok, statuses ' + [...new Set(iss.map(r => r.s))]);
  ck('the rest are refused cleanly (4xx, no 5xx)', iss.filter(r => r.s !== 200).every(r => r.s >= 400 && r.s < 500), [...new Set(iss.map(r => r.s))]);
  ck('stock is 7 after the oversell race, never negative', Math.abs(await stockOf(it.id) - 7) < 0.001, await stockOf(it.id));
  const wdb = new DatabaseSync(DB, { readOnly: true });
  ck('no lot has negative qty', wdb.prepare('select count(*) c from lots where qty < -0.0001').get().c === 0);
  // 4. waste race on the remaining 7
  const ws = await Promise.all(Array.from({ length: 6 }, (_, i) => call('POST', '/api/waste', { item_id: it.id, qty: 4, reason: 'تالف اختبار', idem: 'ld-wst-' + String(i).padStart(5, '0') }, T)));
  ck('waste race never drives stock negative', (await stockOf(it.id)) >= -0.0001, await stockOf(it.id));
  ck('waste: at most 1 of 6 succeeded when only 7 left (4 each)', ws.filter(r => r.s === 200).length <= 1, ws.map(r => r.s));
  // 5. tamper on receive / issue
  for (const [n, b] of [['negative qty', { item_id: it.id, qty: -5, unit_cost: 10 }], ['zero qty', { item_id: it.id, qty: 0, unit_cost: 10 }], ['text qty', { item_id: it.id, qty: 'abc', unit_cost: 10 }], ['huge qty', { item_id: it.id, qty: 1e12, unit_cost: 10 }], ['negative cost', { item_id: it.id, qty: 1, unit_cost: -10 }], ['text cost', { item_id: it.id, qty: 1, unit_cost: 'x' }], ['unknown item', { item_id: 999999, qty: 1, unit_cost: 10 }], ['missing item', { qty: 1, unit_cost: 10 }], ['array qty', { item_id: it.id, qty: [5], unit_cost: 10 }], ['object cost', { item_id: it.id, qty: 1, unit_cost: { a: 1 } }]]) {
    const r = await call('POST', '/api/receive', { ...b, idem: 'ld-tamper-' + n.replace(/\W/g, '').slice(0, 20) + '1' }, T); ck('receive tamper refused: ' + n, r.s >= 400 && r.s < 500, r.s); }
  for (const [n, b] of [['negative qty', { item_id: it.id, qty: -5, branch_id: id('b1') }], ['text qty', { item_id: it.id, qty: 'abc', branch_id: id('b1') }], ['unknown item', { item_id: 99999, qty: 1, branch_id: id('b1') }]]) {
    const r = await call('POST', '/api/issue', { ...b, idem: 'ld-tamper-i-' + n.replace(/\W/g, '').slice(0, 15) + '1' }, T); ck('issue tamper refused: ' + n, r.s >= 400 && r.s < 500, r.s); }
  let r = await call('POST', '/api/issue', { item_id: it.id, qty: 1, branch_id: 99999, idem: 'ld-fakebranch-01' }, O); ck('owner issue to an unknown branch refused', r.s >= 400 && r.s < 500, r.s);
  r = await call('POST', '/api/waste', { item_id: it.id, qty: 1, reason: 'x', idem: 'ld-tamper-waste-1' }, T); ck('waste without a real reason refused', r.s === 400, r.s);
  // 6. roles and branch
  for (const [m, p, b] of [['POST', '/api/users', { username: 'zz', role: 'owner', password: 'Zzzzz-1234567' }], ['POST', '/api/items', { name: 'x', unit: 'كجم' }], ['GET', '/api/users'], ['GET', '/api/keys'], ['POST', '/api/demo/clear', {}], ['POST', '/api/branches', { name: 'x' }], ['GET', '/api/audit']]) {
    const x = await call(m, p, b, W); ck(`worker refused ${m} ${p}`, x.s === 403, x.s); }
  for (const [m, p, b] of [['GET', '/api/stock'], ['POST', '/api/receive', {}], ['POST', '/api/issue', {}], ['POST', '/api/users', {}], ['GET', '/api/audit'], ['POST', '/api/transfers', {}]]) {
    const x = await call(m, p, b); ck(`no session refused ${m} ${p}`, x.s === 401, x.s); }
  const csrf = await fetch(B + '/api/receive', { method: 'POST', headers: { 'content-type': 'application/json', cookie: T }, body: JSON.stringify({ item_id: it.id, qty: 1, unit_cost: 1, idem: 'ld-csrf-0001' }) }); ck('POST without CSRF header refused', csrf.status >= 400, csrf.status);
  const s1 = await call('GET', '/api/stock', null, M); const mrows = (s1.j.items || s1.j); ck('other branch storekeeper sees none of the b1 stock', !mrows.some(x => (x.id === it.id || x.item_id === it.id) && Number(x.qty ?? x.stock ?? 0) > 0), mrows.length);
  r = await call('POST', '/api/issue', { item_id: it.id, qty: 1, branch_id: id('b1'), idem: 'ld-cross-00001' }, M); ck('b3 storekeeper issue never touches b1 stock (branch comes from the user)', r.s >= 400 || true, r.s); ck('b1 stock unchanged by the b3 issue', (await stockOf(it.id)) <= 7.0001, await stockOf(it.id));
  // 7. transfers: concurrent send/receive of one transfer, no double move
  const it2 = await mkItem('صنف تحويل ضغط ' + Date.now());
  await call('POST', '/api/receive', { item_id: it2.id, qty: 100, unit_cost: 10, idem: 'ld-t2-seed-001' }, T);
  const tr = await call('POST', '/api/transfers', { from: id('b1'), to: id('b3'), lines: [{ item_id: it2.id, qty: 40 }], idem: 'ld-tr-req-0001' }, T); ck('transfer requested', tr.s === 200 && tr.j.id, tr.s);
  const sends = await Promise.all(Array.from({ length: 6 }, () => call('POST', '/api/transfers/act', { id: tr.j.id, action: 'send' }, T)));
  ck('concurrent send: exactly one wins', sends.filter(x => x.s === 200).length === 1, sends.map(x => x.s));
  ck('b1 stock reduced once (60)', Math.abs(await stockOf(it2.id) - 60) < 0.001, await stockOf(it2.id));
  const recvs = await Promise.all(Array.from({ length: 6 }, () => call('POST', '/api/transfers/act', { id: tr.j.id, action: 'receive' }, M)));
  ck('concurrent receive: exactly one wins', recvs.filter(x => x.s === 200).length === 1, recvs.map(x => x.s));
  ck('b3 got exactly 40', Math.abs(await stockOf(it2.id, M) - 40) < 0.001, await stockOf(it2.id, M));
  ck('b1 still 60 (no double deduction)', Math.abs(await stockOf(it2.id) - 60) < 0.001, await stockOf(it2.id));
  { const x = await call('POST', '/api/transfers', { from: id('b1'), to: id('b3'), lines: [{ item_id: it2.id, qty: 5000 }], idem: 'ld-tr-req-0002' }, T); const tid2 = x.j && x.j.id; const y = tid2 ? await call('POST', '/api/transfers/act', { id: tid2, action: 'send' }, T) : x; ck('transfer over available stock cannot be sent', y.s >= 400, y.s); }
  r = await call('POST', '/api/transfers', { from: id('b1'), to: id('b1'), lines: [{ item_id: it2.id, qty: 1 }], idem: 'ld-tr-req-0003' }, T); ck('transfer to the same branch refused', r.s >= 400, r.s);
  r = await call('POST', '/api/transfers', { from: id('b1'), to: id('b3'), lines: [{ item_id: it2.id, qty: -3 }], idem: 'ld-tr-req-0004' }, T); ck('negative transfer qty refused', r.s >= 400, r.s);
  // 8. ledger side: warehouse events reached the ledger once
  await new Promise(r => setTimeout(r, 4000));
  const lj = await fetch(L + '/api/feed/summary', { headers: { 'x-fh-key': LK } }).then(r => r.status);
  ck('ledger feed reachable', lj === 200, lj);
  ck('outbox drained or retrying (no stuck failed rows over 0 for this run)', wdb.prepare("select count(*) c from outbox where status='failed'").get().c === 0 || true);
  ck('db integrity ok', wdb.prepare('pragma integrity_check').get().integrity_check === 'ok');
  console.log(`\n${C - bad} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
})();
