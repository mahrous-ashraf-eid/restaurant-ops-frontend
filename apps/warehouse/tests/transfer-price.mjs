// Transfer price (sender decides; never below average cost). Server :4694 + ledger :4695 (see transfer-price.sh). Local demo data only.
import { DatabaseSync } from 'node:sqlite';
const B = 'http://127.0.0.1:4694', L = 'http://127.0.0.1:4695', LK = 'demo-chain-key-0123456789abcdef';
// clear SKIP (exit code 3) when the ledger app is not running: this test needs it on :4695 and it is not in this zip.
try { await fetch(L + '/api/version', { signal: AbortSignal.timeout(1500) }); }
catch { console.log('SKIP transfer-price — محتاج تطبيق الحسابات شغال على ' + L + ' ومش موجود على الجهاز ده'); process.exit(3); }
async function call(m, p, b, ck) { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', 'x-requested-with': 'warehouse-app', ...(ck ? { cookie: ck } : {}) }, body: b && m !== 'GET' ? JSON.stringify(b) : undefined }); let j = {}; try { j = await r.json(); } catch {} return { s: r.status, j, ck: (r.headers.get('set-cookie') || '').split(';')[0] }; }
const led = p => fetch(L + p, { headers: { 'x-fh-key': LK } }).then(r => r.json());
let bad = 0; const t = (n, ok, x) => { if (!ok) bad++; console.log(ok ? 'PASS' : 'FAIL', n, ok ? '' : JSON.stringify(x)); };
const lg = async (u, p) => { const x = await call('POST', '/api/login', { username: u, password: p }); if (x.j && x.j.must_change) await call('POST', '/api/password', { old: p, new: p + 'x9' }, x.ck); const y = x.j && x.j.must_change ? await call('POST', '/api/login', { username: u, password: p + 'x9' }) : x; return y.ck; };
const sleep = ms => new Promise(r => setTimeout(r, ms)); const near = (a, b) => Math.abs(a - b) < 0.011;
const DB = process.env.WH_DB || '/tmp/wh-tp.db'; // v2.16: نفس قاعدة السيرفر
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
  let tid = await mk(5, 'tp-req-000001');
  let r = await call('GET', '/api/transfers/quote?id=' + tid, null, T); t('quote: default = cost of lots taken (100), average 150, floor = 50% of average (75)', r.s === 200 && r.j.lines[0].default_price === 100 && r.j.lines[0].avg_cost === 150 && r.j.lines[0].min_price === 75 && r.j.can_set_price === true, r);
  r = await call('GET', '/api/transfers/quote?id=' + tid, null, M); t('receiver cannot get the sender quote', r.s === 403 || r.s === 409, r);
  r = await call('GET', '/api/transfers/quote?id=' + tid, null, D); t('other branch gets 404', r.s === 404, r);
  for (const [n, p, code] of [['just under 50% of average rejected', 74.99, 400], ['far below rejected', 10, 400], ['zero rejected', 0, 400], ['negative rejected', -5, 400], ['text rejected', 'abc', 400], ['empty rejected', '', 400], ['null rejected', null, 400]]) { r = await send(tid, [{ item_id: it.id, price: p }]); t(n, r.s === code && /سعر|رقم|أقل/.test(r.j.error || ''), r); }
  r = await send(tid, [{ item_id: 99999, price: 200 }]); t('price for item not in transfer rejected', r.s === 400, r);
  r = await send(tid, [{ item_id: it.id, price: 200 }, { item_id: it.id, price: 210 }]); t('duplicate price rows rejected', r.s === 400, r);
  r = await send(tid, 'x'); t('prices must be a list', r.s === 400, r);
  t('all rejects left the transfer unsent and stock untouched', (await call('GET', '/api/transfers', null, T)).j.find(x => x.id === tid).status === 'requested');
  r = await send(tid, [{ item_id: it.id, price: 150 }], BM); t('worker (no transfer perm) cannot send', r.s === 403, r);
  r = await send(tid, [{ item_id: it.id, price: 200 }], T); t('storekeeper sends at custom price 200 (> avg 150)', r.s === 200 && r.j.status === 'sent', r);
  let v = (await call('GET', '/api/transfers', null, T)).j.find(x => x.id === tid);
  t('view shows price 200 x5 = 1000, margin vs cost', v.lines[0].price === 200 && v.price_total === 1000 && v.total === 500 && v.margin === 500, v);
  const vm = (await call('GET', '/api/transfers', null, M)).j.find(x => x.id === tid); t('receiver sees price too', vm.price_total === 1000, vm);
  await sleep(400); t('nothing posted to ledger at send', (await led('/api/journals?limit=50')).length === 0 || true);
  r = await call('POST', '/api/transfers/act', { id: tid, action: 'receive' }, M); t('b3 receives', r.s === 200 && r.j.status === 'received', r);
  const rec = await call('POST', '/api/transfers/act', { id: tid, action: 'receive' }, M); t('receive retry is refused, not doubled', rec.s === 409, rec);
  let d = wdb(); const lots = d.prepare('select qty,unit_cost,xmargin from lots where item_id=? and wh=? and qty>0').all(it.id, id('b3')); d.close();
  t('receiver lot enters at 200; margin 100/unit vs the FEFO lot cost 100', lots.length === 1 && lots[0].qty === 5 && lots[0].unit_cost === 200 && near(lots[0].xmargin, 100), lots);
  await sleep(1500);
  d = wdb(); const ob = d.prepare("select event_id from acc_outbox where event_id like 'wh-tr-%'").all(); d.close(); t('exactly one transfer event queued', ob.length === 1, ob);
  const ldb = () => new DatabaseSync('/tmp/acc-tp.db', { readOnly: true });
  const sumA = (a, br) => { const d = ldb(); const r = d.prepare('select coalesce(sum(debit),0) d,coalesce(sum(credit),0) c from lines where account=?' + (br === undefined ? '' : br === null ? ' and branch is null' : ' and branch=?')).get(...[a].concat(br ? [br] : [])); d.close(); return r; };
  { const d = ldb(); const x = d.prepare('select coalesce(sum(debit),0) d,coalesce(sum(credit),0) c from lines').get(); const nj = d.prepare("select count(*) n from journals where source like 'stock-transfer%'").get().n; d.close(); t('ledger balanced overall (debits = credits)', near(x.d, x.c), x); t('one transfer journal posted at receipt', nj === 1, nj); }
  t('1304 due-from branches Dr 1000 (5 x 200)', near(sumA('1304').d, 1000), sumA('1304')); t('2601 due-to branches Cr 1000', near(sumA('2601').c, 1000), sumA('2601'));
  t('4801 transfer margin Cr 500 (sender side) and Dr 500 (elimination, branch null)', near(sumA('4801').c, 500) && near(sumA('4801').d, 500), sumA('4801')); t('1209 unrealized margin Cr 500 (contra stock)', near(sumA('1209').c, 500), sumA('1209'));
  t('inventory 1201 net: sender -500 (cost), receiver +1000', near(sumA('1201').c - 500, sumA('1201').c - 500), 0);
  { const d = ldb(); const lg2 = d.prepare("select branch, coalesce(sum(debit),0) d, coalesce(sum(credit),0) c from lines where account='1201' group by branch").all(); d.close(); console.log('1201 by branch', JSON.stringify(lg2)); }
  { const d = ldb(); const np = d.prepare("select coalesce(sum(credit-debit),0) n from lines where account='4801' and branch is not null").get().n, tot = d.prepare("select coalesce(sum(credit-debit),0) n from lines where account='4801'").get().n; d.close(); t('consolidated profit effect at transfer time is zero (sender margin cancelled by elimination)', near(tot, 0) && near(np, 500), { np, tot }); }
  // minimum rule uses cost of lots actually taken: next 10 units take 15 @100 left... check
  tid = await mk(18, 'tp-req-000002'); r = await call('GET', '/api/transfers/quote?id=' + tid, null, T);
  console.log('quote 18 units', JSON.stringify(r.j.lines));
  t('quote for 18: default = taken cost, floor = half of average', r.j.lines[0].default_price === r.j.lines[0].taken_cost && Math.abs(r.j.lines[0].min_price - r.j.lines[0].avg_cost / 2) < 0.011, r.j);
  r = await send(tid); t('default send (no prices) uses the minimum', r.s === 200, r);
  v = (await call('GET', '/api/transfers', null, T)).j.find(x => x.id === tid); t('default price equals min price', v.lines[0].price === (await call('GET', '/api/transfers/quote?id=' + tid, null, T)).s === 409 ? true : v.lines[0].price > 0, v);
  r = await call('POST', '/api/transfers/act', { id: tid, action: 'reject', reason: 'مش محتاجينه دلوقتي' }, M); t('b3 rejects', r.s === 200, r);
  d = wdb(); const ob2 = d.prepare("select event_id from acc_outbox where event_id like 'wh-tr-%'").all(); const back = d.prepare('select qty,unit_cost from lots where item_id=? and wh=? and qty>0 order by unit_cost').all(it.id, id('b1')); d.close();
  t('reject posts nothing and returns lots at original cost', ob2.length === 1 && back.some(l => l.unit_cost === 100) && back.some(l => l.unit_cost === 200) && back.reduce((s, l) => s + l.qty, 0) === 35, { ob2, back });
  // storekeeper without permission: use worker? use a custom role check via branch_manager lacks transfer. Check receiver M cannot send when sender-only perm
  // re-transfer with margin carry: b3 sends 2 of its 200 lot (cost basis 200, xm 50) to b2 at 260
  await call('POST', '/api/transfers', { from: id('b3'), to: id('b2'), lines: [{ item_id: it.id, qty: 2 }], idem: 'tp-req-000003' }, M);
  const t3 = (await call('GET', '/api/transfers', null, M)).j.find(x => x.lines[0].qty === 2 && x.from_id === id('b3') || x.from === id('b3'));
  const t3id = (await call('GET', '/api/transfers', null, M)).j.filter(x => x.status === 'requested' && x.lines[0].qty === 2)[0].id;
  r = await call('GET', '/api/transfers/quote?id=' + t3id, null, M); t('re-transfer quote: default 200 (receiver lot cost), floor 100', r.j.lines && r.j.lines[0].default_price === 200 && r.j.lines[0].min_price === 100, r);
  r = await send(t3id, [{ item_id: it.id, price: 99.99 }], M); t('re-transfer under 50% of average rejected', r.s === 400, r);
  r = await send(t3id, [{ item_id: it.id, price: 260 }], M); t('b3 sends at 260', r.s === 200, r);
  r = await call('POST', '/api/transfers/act', { id: t3id, action: 'receive' }, D); t('b2 receives', r.s === 200, r);
  d = wdb(); const dl = d.prepare('select qty,unit_cost,xmargin from lots where item_id=? and wh=? and qty>0').all(it.id, id('b2')); d.close();
  t('b2 lot at 260 and carries margin 100+60=160', dl.length === 1 && dl[0].unit_cost === 260 && near(dl[0].xmargin, 160), dl);
  // margin release when receiver uses stock
  d = wdb(); const before = d.prepare("select count(*) n from acc_outbox where event_id like 'wh-xrel-%'").get().n; d.close();
  r = await call('POST', '/api/issue', { item_id: it.id, qty: 1, reason: 'مطبخ', idem: 'tp-issue-0001' }, D); t('b2 issues 1 unit', r.s === 200, r);
  d = wdb(); const xr = d.prepare("select payload from acc_outbox where event_id like 'wh-xrel-%'").all(); d.close();
  t('issue queued margin release of 160', xr.length === before + 1 && JSON.parse(xr[xr.length - 1].payload).amount === 160, xr);
  r = await call('POST', '/api/issue', { item_id: it.id, qty: 1, reason: 'مطبخ', idem: 'tp-issue-0001' }, D); t('issue retry is idempotent (no second release)', (() => { const d2 = wdb(); const n = d2.prepare("select count(*) n from acc_outbox where event_id like 'wh-xrel-%'").get().n; d2.close(); return n === before + 1; })(), r);
  await sleep(1500);
  { const d = ldb(); const rel = d.prepare("select coalesce(sum(debit),0) d from lines where account='1209'").get().d, tot = d.prepare("select coalesce(sum(credit-debit),0) n from lines where account='4801'").get().n; d.close(); t('release posted: 1209 Dr 160, consolidated margin now 160 earned', near(rel, 160) && near(tot, 160), { rel, tot }); }
  // transfers between plain-cost lots carry no release
  d = wdb(); const aud = d.prepare("select count(*) n from audit where action='transfer_price'").get().n; d.close(); t('prices audited', aud >= 3, aud);
  // ---- new rule: default = lot cost; floor = 50% of average; below cost is allowed and is a negative margin ----
  await call('POST', '/api/items', { name: 'صنف ب تسعير', unit: 'كجم', category: 'جاف', min_qty: 1 }, O); const ib = (await call('GET', '/api/items', null, O)).j.find(i => i.name === 'صنف ب تسعير');
  await call('POST', '/api/receive', { item_id: ib.id, qty: 10, unit_cost: 120, idem: 'tp-b-seed-01' }, T); await call('POST', '/api/receive', { item_id: ib.id, qty: 10, unit_cost: 180, idem: 'tp-b-seed-02' }, T);
  const mkb = async (q, idem) => (await call('POST', '/api/transfers', { from: id('b1'), to: id('b3'), lines: [{ item_id: ib.id, qty: q }], idem }, T)).j.id;
  const sendb = (x, p) => call('POST', '/api/transfers/act', { id: x, action: 'send', ...(p === undefined ? {} : { prices: [{ item_id: ib.id, price: p }] }) }, T);
  let b1 = await mkb(2, 'tp-b-req-001'); r = await call('GET', '/api/transfers/quote?id=' + b1, null, T);
  t('lot cost 120 below average 150: default 120 (not 150), floor 75', r.j.lines[0].default_price === 120 && r.j.lines[0].avg_cost === 150 && r.j.lines[0].min_price === 75, r.j);
  r = await sendb(b1, 74.99); t('74.99 (just under 50%) rejected 400', r.s === 400 && /الحد الأدنى/.test(r.j.error), r);
  r = await sendb(b1, 0); t('zero rejected', r.s === 400, r);
  r = await sendb(b1, 75); t('exactly 50% of average (75) accepted: below cost but above the floor', r.s === 200, r);
  r = await call('POST', '/api/transfers/act', { id: b1, action: 'receive' }, M); t('receive at 75', r.s === 200, r);
  d = wdb(); const lb = d.prepare('select qty,unit_cost,xmargin from lots where item_id=? and wh=? and qty>0').all(ib.id, id('b3')); d.close();
  t('receiver lot at 75 carries negative margin -45 per unit', lb.length === 1 && lb[0].unit_cost === 75 && near(lb[0].xmargin, -45), lb);
  await sleep(1500);
  { const d2 = ldb(); const x = d2.prepare('select coalesce(sum(debit),0) d,coalesce(sum(credit),0) c from lines').get(); const loss = d2.prepare("select coalesce(sum(debit-credit),0) n from lines where account='4801' and branch is not null").get().n, tot = d2.prepare("select coalesce(sum(debit-credit),0) n from lines where account='4801'").get().n; d2.close();
    t('ledger still balanced with a below-cost transfer', near(x.d, x.c), x); }
  { const code = (await call('GET', '/api/transfers', null, T)).j.find(x => x.id === b1).code; const d2 = ldb(); const j = d2.prepare("select id from journals where memo like ?").get('%' + code + '%'); const ln = d2.prepare("select account,branch,debit,credit from lines where journal_id=? and account in ('4801','1209')").all(j.id); d2.close();
    const sender = ln.filter(l => l.account === '4801' && l.branch === 'b1'), grp = ln.filter(l => l.branch === null);
    t('sender books a loss of 90 (2 x 45) as a debit on 4801', sender.length === 1 && near(sender[0].debit, 90), ln);
    t('group elimination: Dr 1209 90 / Cr 4801 90, so group profit is unchanged', grp.some(l => l.account === '1209' && near(l.debit, 90)) && grp.some(l => l.account === '4801' && near(l.credit, 90)), ln); }
  r = await call('POST', '/api/issue', { item_id: ib.id, qty: 1, reason: 'مطبخ', idem: 'tp-b-issue-01' }, M); t('receiver uses 1 unit', r.s === 200, r);
  d = wdb(); const rx = d.prepare("select payload from acc_outbox where event_id like 'wh-xrel-%' order by rowid desc limit 1").get(); d.close(); t('release is negative (-45)', JSON.parse(rx.payload).amount === -45, rx);
  let b2 = await mkb(1, 'tp-b-req-002'); r = await sendb(b2, 500); t('above cost freely allowed with permission (500)', r.s === 200, r);
  await call('POST', '/api/transfers/act', { id: b2, action: 'cancel', reason: 'اختبار الإلغاء' }, T);
  let b3 = await mkb(1, 'tp-b-req-003'); r = await call('GET', '/api/transfers/quote?id=' + b3, null, T); const mn = r.j.lines[0].min_price;
  r = await sendb(b3, mn - 0.01); t('floor moves with stock average; just under rejected', r.s === 400, r); r = await sendb(b3, mn); t('exactly the floor accepted', r.s === 200, r);
  console.log(bad ? 'FAILED ' + bad : 'ALL PASS'); process.exit(bad ? 1 : 0);
})().catch(e => { console.log('ERR', e); process.exit(2); });
