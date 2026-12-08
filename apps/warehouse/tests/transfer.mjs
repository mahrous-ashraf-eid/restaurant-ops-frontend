// Inter-branch transfer test. Server on :4693 (see transfer.sh). Local demo data only.
const B = 'http://127.0.0.1:4693';
async function call(m, p, b, ck) { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', 'x-requested-with': 'warehouse-app', ...(ck ? { cookie: ck } : {}) }, body: b && m !== 'GET' ? JSON.stringify(b) : undefined }); let j; try { j = await r.json(); } catch { j = null; } return { s: r.status, j, ck: (r.headers.get('set-cookie') || '').split(';')[0] }; }
let bad = 0; const t = (n, ok, x) => { if (!ok) bad++; console.log(ok ? 'PASS' : 'FAIL', n, ok ? '' : JSON.stringify(x)); };
const lg = async (u, p) => { const x = await call('POST', '/api/login', { username: u, password: p }); if (x.j && x.j.must_change) await call('POST', '/api/password', { old: p, new: p + 'x9' }, x.ck); const y = x.j && x.j.must_change ? await call('POST', '/api/login', { username: u, password: p + 'x9' }) : x; return y.ck; };
(async () => {
  const O = await lg('owner', 'Owner-pass-12345');
  const br = (await call('GET', '/api/branches', null, O)).j, id = s => br.find(x => x.slug === s).id;
  t('central warehouse is hidden and off by default', !br.some(x => x.slug === 'central') && (await call('GET', '/api/central', null, O)).j.enabled === false, br);
  const items = (await call('GET', '/api/items', null, O)).j, it = items.find(i => !i.perishable) || items[0], it2 = items.filter(i => i.id !== it.id)[0];
  for (const [u, b2, r] of [['tk-t', 'b1', 'storekeeper'], ['tk-m', 'b3', 'storekeeper'], ['tk-d', 'b2', 'storekeeper'], ['wk-t', 'b1', 'worker']]) await call('POST', '/api/users', { username: u, name: u, role: r, branch: b2, password: 'Store-pass-1234' }, O);
  await call('POST', '/api/users', { username: 'gm-t', name: 'gm', role: 'general_manager', password: 'Gm-pass-12345' }, O);
  const T = await lg('tk-t', 'Store-pass-1234'), M = await lg('tk-m', 'Store-pass-1234'), D = await lg('tk-d', 'Store-pass-1234'), W = await lg('wk-t', 'Store-pass-1234'), G = await lg('gm-t', 'Gm-pass-12345');
  const stock = async (ck) => { const r = (await call('GET', '/api/stock', null, ck)).j.items.find(x => x.id === it.id); return r ? r.qty : 0; };
  let r = await call('POST', '/api/receive', { item_id: it.id, qty: 40, unit_cost: 10, idem: 'tr-seed-b1-01' }, T); t('seed b1 stock 40', r.s === 200, r);
  const t0 = await stock(T), m0 = await stock(M);
  // b3 asks b1 for 15
  r = await call('POST', '/api/transfers', { from: 'b1', to: id('b3'), lines: [{ item_id: it.id, qty: 15 }], note: 'طلب', idem: 'tr-req-0001' }, M); t('b3 requests from b1 (slug accepted)', r.s === 200, r);
  const tid = r.j.id; r = await call('POST', '/api/transfers', { from: id('b1'), to: id('b3'), lines: [{ item_id: it.id, qty: 15 }], idem: 'tr-req-0001' }, M); t('retry with same idem is a duplicate, not a second paper', r.j && r.j.duplicate && r.j.id === tid, r);
  t('request moves no stock', (await stock(T)) === t0 && (await stock(M)) === m0);
  r = await call('POST', '/api/transfers', { from: id('b1'), to: id('b2'), lines: [{ item_id: it.id, qty: 1 }] }, M); t('b3 cannot create a transfer between two other branches', r.s === 403, r);
  r = await call('POST', '/api/transfers', { from: id('b1'), to: id('b1'), lines: [{ item_id: it.id, qty: 1 }] }, T); t('same branch both sides refused', r.s === 400, r);
  r = await call('POST', '/api/transfers', { from: id('b1'), to: id('b3'), lines: [{ item_id: it.id, qty: -3 }] }, T); t('negative qty refused', r.s === 400, r);
  r = await call('POST', '/api/transfers', { from: id('b1'), to: id('b3'), lines: [{ item_id: it.id, qty: 1 }, { item_id: it.id, qty: 2 }] }, T); t('duplicate item refused', r.s === 400, r);
  r = await call('POST', '/api/transfers', { from: id('b1'), to: id('b3'), lines: [{ item_id: it.id, qty: 1 }] }, W); t('worker has no transfer permission', r.s === 403, r);
  t('b2 does not see the transfer', (await call('GET', '/api/transfers', null, D)).j.length === 0);
  r = await call('POST', '/api/transfers/act', { id: tid, action: 'send' }, D); t('b2 cannot even see it to send (404)', r.s === 404, r);
  r = await call('POST', '/api/transfers/act', { id: tid, action: 'send' }, M); t('receiver side cannot send', r.s === 403, r);
  r = await call('POST', '/api/transfers/act', { id: tid, action: 'receive' }, M); t('cannot receive before it is sent', r.s === 409, r);
  r = await call('POST', '/api/transfers/act', { id: tid, action: 'send' }, T); t('b1 sends', r.s === 200 && r.j.status === 'sent', r);
  t('sender stock dropped by 15, receiver not yet', (await stock(T)) === t0 - 15 && (await stock(M)) === m0, [await stock(T), await stock(M)]);
  r = await call('POST', '/api/transfers/act', { id: tid, action: 'send' }, T); t('cannot send twice', r.s === 409, r);
  r = await call('POST', '/api/transfers/act', { id: tid, action: 'receive' }, T); t('sender side cannot receive', r.s === 403, r);
  r = await call('POST', '/api/transfers/act', { id: tid, action: 'receive' }, M); t('b3 receives', r.s === 200 && r.j.status === 'received', r);
  t('receiver stock +15, sender -15, total unchanged', (await stock(M)) === m0 + 15 && (await stock(T)) === t0 - 15);
  r = await call('POST', '/api/transfers/act', { id: tid, action: 'cancel', reason: 'غلط' }, T); t('a received transfer cannot be cancelled', r.s === 409, r);
  const L = (await call('GET', '/api/transfers', null, M)).j.find(x => x.id === tid); t('slip data: code, both branches, lines, who and when', L && /^TR-\d{6}$/.test(L.code) && L.from_name && L.to_name && L.lines.length === 1 && L.sent_by && L.recv_by && L.status === 'received', L);
  // cancel after send returns stock
  r = await call('POST', '/api/transfers', { from: id('b1'), to: id('b3'), lines: [{ item_id: it.id, qty: 5 }] }, T); const t2 = r.j.id;
  await call('POST', '/api/transfers/act', { id: t2, action: 'send' }, T); const afterSend = await stock(T);
  r = await call('POST', '/api/transfers/act', { id: t2, action: 'cancel' }, T); t('cancel needs a reason', r.s === 400, r);
  r = await call('POST', '/api/transfers/act', { id: t2, action: 'cancel', reason: 'اتلغى بالغلط' }, M); t('receiver cannot cancel a sent transfer', r.s === 403, r);
  r = await call('POST', '/api/transfers/act', { id: t2, action: 'cancel', reason: 'اتلغى بالغلط' }, T); t('sender cancels a sent transfer', r.s === 200, r);
  t('cancel returns the stock to the sender', (await stock(T)) === afterSend + 5, [afterSend, await stock(T)]);
  // receiver rejects a sent transfer
  r = await call('POST', '/api/transfers', { from: id('b1'), to: id('b3'), lines: [{ item_id: it.id, qty: 4 }] }, M); const t3 = r.j.id; await call('POST', '/api/transfers/act', { id: t3, action: 'send' }, G);
  const b4 = await stock(T); r = await call('POST', '/api/transfers/act', { id: t3, action: 'reject', reason: 'الكمية غلط' }, M); t('receiver rejects a sent transfer, stock goes back', r.s === 200 && (await stock(T)) === b4 + 4, r);
  // insufficient stock
  r = await call('POST', '/api/transfers', { from: id('b1'), to: id('b3'), lines: [{ item_id: it.id, qty: 99999 }] }, T); const t4 = r.j.id; r = await call('POST', '/api/transfers/act', { id: t4, action: 'send' }, T); t('send with not enough stock refused, nothing moves', r.s === 409, r);
  r = await call('POST', '/api/transfers/act', { id: t4, action: 'reject', reason: 'مفيش رصيد' }, T); t('sender rejects a request', r.s === 200 && r.j.status === 'rejected', r);
  // general manager acts on both sides
  r = await call('POST', '/api/transfers', { from: id('b3'), to: id('b2'), lines: [{ item_id: it.id, qty: 2 }] }, G); t('general manager creates between any two branches', r.s === 200, r);
  r = await call('POST', '/api/transfers/act', { id: r.j.id, action: 'send' }, G); const t5 = r.j.code; t('general manager sends', r.s === 200, r);
  // central warehouse switch
  r = await call('POST', '/api/central', { enabled: true }, T); t('storekeeper cannot switch the central warehouse', r.s === 403, r);
  r = await call('POST', '/api/central', { enabled: true }, O); t('owner switches central on', r.s === 200 && r.j.enabled, r);
  const br2 = (await call('GET', '/api/branches', null, O)).j; t('central now listed', br2.some(x => x.slug === 'central' && x.active !== 0), br2);
  r = await call('POST', '/api/transfers', { from: 'central', to: id('b1'), lines: [{ item_id: it.id, qty: 1 }] }, O); t('transfer from central works when on', r.s === 200, r);
  await call('POST', '/api/central', { enabled: false }, O); r = await call('POST', '/api/transfers', { from: 'central', to: id('b1'), lines: [{ item_id: it.id, qty: 1 }] }, O); t('transfer refused when central is switched off again', r.s === 409, r);
  const au = (await call('GET', '/api/audit', null, O)).j; const s = JSON.stringify(au); t('audit has request, send, receive, cancel, reject, central', ['transfer_request', 'transfer_send', 'transfer_receive', 'transfer_cancel', 'transfer_reject', 'central_on'].every(k => s.includes(k)), null);
  const ob = (await call('GET', '/api/outbox', null, O)).j; t('transfers send nothing to cost or ledger', !JSON.stringify(ob).includes('transfer'), null);
  console.log(bad ? 'FAILURES ' + bad : 'ALL PASS');
})();
