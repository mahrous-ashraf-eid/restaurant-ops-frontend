// Independent FEFO valuation audit: drive the warehouse API, recompute everything by hand, compare.
const B = 'http://127.0.0.1:4691';
let ck = '';
const call = async (m, p, b) => {
  const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', 'x-requested-with': 'warehouse-app', cookie: ck }, body: b && m !== 'GET' ? JSON.stringify(b) : undefined });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
  const sc = r.headers.get('set-cookie'); if (sc) ck = sc.split(';')[0];
  return { s: r.status, j };
};
let pass = 0, fail = 0;
const t = (n, ok, d) => { console.log((ok ? 'PASS ' : 'FAIL ') + n + (d !== undefined ? ' -> ' + JSON.stringify(d) : '')); ok ? pass++ : fail++; };
const uid = Date.now().toString(36);

await call('POST', '/api/login', { username: 'owner', password: 'Owner-pass-12345' });
const brId = (await call('GET', '/api/branches')).j[0].id;
const it = await call('POST', '/api/items', { name: 'تدقيق-' + uid, unit: 'كجم', category: 'مستلزمات', min_qty: 1 });
t('item created', it.s === 200 && it.j.id, it.j);
const id = it.j.id;

// three lots at rising costs
for (const [i, c] of [[1, 10], [2, 20], [3, 30]]) {
  const r = await call('POST', '/api/receive', { item_id: id, qty: 5, unit_cost: c, idem: 'fefo-recv-' + uid + '-' + i });
  t('receive lot ' + i + ' @' + c, r.s === 200, r.j.error || '');
}
// duplicate replay of lot 2 must not double-add
const dup = await call('POST', '/api/receive', { item_id: id, qty: 5, unit_cost: 20, idem: 'fefo-recv-' + uid + '-2' });
t('replayed receipt is a duplicate', dup.s === 200 && dup.j.duplicate === 1, dup.j);

let lots = (await call('GET', '/api/lots?item_id=' + id)).j.filter(l => l.item_id === id);
t('3 lots, qty 15, value 300', lots.length === 3 && lots.reduce((s, l) => s + l.qty, 0) === 15 && Math.abs(lots.reduce((s, l) => s + l.qty * l.unit_cost, 0) - 300) < 1e-9, lots.map(l => [l.qty, l.unit_cost]));

// FEFO issue of 7: expect 5@10 + 2@20
const iss = await call('POST', '/api/issue', { item_id: id, branch_id: brId, qty: 7, idem: 'fefo-issue-' + uid });
t('issue 7 ok, value 90 (5*10+2*20)', iss.s === 200 && Math.abs(iss.j.value - 90) < 1e-9, iss.j);
lots = (await call('GET', '/api/lots?item_id=' + id)).j.filter(l => l.item_id === id);
const expLots = [[3, 20], [5, 30]];
t('remaining lots = 3@20 + 5@30 (oldest consumed first)', lots.length === 2 && lots.every((l, i) => l.qty === expLots[i][0] && l.unit_cost === expLots[i][1]), lots.map(l => [l.qty, l.unit_cost]));

// waste 1: FEFO takes from the 20-lot
const w = await call('POST', '/api/waste', { item_id: id, qty: 1, reason: 'تدقيق', idem: 'fefo-waste-' + uid });
t('waste 1 ok, value = average cost 26.25 (v2.21 default; the lot cost was 20)', w.s === 200 && Math.abs(w.j.value - 26.25) < 1e-9, w.j);

const st = (await call('GET', '/api/stock')).j.items.find(x => x.id === id);
// independent: qty 7, value 2*20+5*30 = 190, avg = 190/7
const avg = Math.round((190 / 7) * 100) / 100;
t('stock row: qty 7', st.qty === 7, st.qty);
t('stock row: value 190, avg ' + avg, Math.abs(st.avg_cost - avg) < 0.011, { qty: st.qty, avg: st.avg_cost, val: st.value });

// ledger identity: ins - outs - waste = on hand
const mv = (await call('GET', '/api/moves?item_id=' + id + '&limit=50')).j.filter(m => m.item_id === id);
const tin = mv.filter(m => m.kind === 'in').reduce((s, m) => s + m.qty, 0);
const tout = mv.filter(m => m.kind === 'out').reduce((s, m) => s + m.qty, 0);
const twa = mv.filter(m => m.kind === 'waste').reduce((s, m) => s + m.qty, 0);
t('ledger identity 15-7-1=7', Math.abs(tin - tout - twa - 7) < 1e-9, { tin, tout, twa });
// value identity on lots
lots = (await call('GET', '/api/lots?item_id=' + id)).j.filter(l => l.item_id === id);
t('lots value = 190', Math.abs(lots.reduce((s, l) => s + l.qty * l.unit_cost, 0) - 190) < 1e-9, lots.map(l => [l.qty, l.unit_cost]));

// edge: issue more than on hand must fail, not go negative
const over = await call('POST', '/api/issue', { item_id: id, branch_id: brId, qty: 999, idem: 'fefo-over-' + uid });
t('over-issue rejected (no negative stock)', over.s === 409, over.j);
const st2 = (await call('GET', '/api/stock')).j.items.find(x => x.id === id);
t('stock unchanged after rejected issue', st2.qty === 7, st2.qty);

console.log(fail === 0 ? 'ALL ' + pass + ' PASS' : pass + ' pass ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
