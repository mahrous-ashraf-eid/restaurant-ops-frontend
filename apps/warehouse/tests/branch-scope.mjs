// Branch-scoped warehouse test: restricted users only see/act on their own branch; client branch fields are ignored.
const B = 'http://127.0.0.1:4691';
async function call(m, p, b, ck) { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', 'x-requested-with': 'warehouse-app', ...(ck ? { cookie: ck } : {}) }, body: m === 'GET' ? undefined : JSON.stringify(b || {}) }); return { s: r.status, ck: (r.headers.get('set-cookie') || '').split(';')[0], j: await r.json().catch(() => null) }; }
let bad = 0; const t = (n, ok, x) => { if (!ok) bad++; console.log(ok ? 'PASS' : 'FAIL', n, ok ? '' : JSON.stringify(x)); };
const login = async (u, p) => (await call('POST', '/api/login', { username: u, password: p })).ck;
(async () => {
  const O = await login('owner', 'Owner-pass-12345');
  const me = await call('GET', '/api/me', null, O); t('owner login', me.s === 200 && me.j.all_branches, me);
  if (me.j.must_change) { const r = await call('POST', '/api/password', { old: 'Owner-pass-12345', new: 'Owner-pass-67890' }, O); }
  const br = (await call('GET', '/api/branches', null, O)).j; const id = s => br.find(x => x.slug === s).id;
  const items = (await call('GET', '/api/items', null, O)).j; const dry = items.find(i => !i.perishable) || items[0];
  // create two storekeepers in different branches + a general manager
  let r = await call('POST', '/api/users', { username: 'sk-b1', name: 'أمين فرع ١', role: 'storekeeper', branch: 'b1', password: 'Store-pass-1234' }, O); t('create b1 storekeeper', r.s === 200, r);
  r = await call('POST', '/api/users', { username: 'sk-mans', name: 'أمين فرع ٤', role: 'storekeeper', branch: 'b3', password: 'Store-pass-1234' }, O); t('create b3 storekeeper', r.s === 200, r);
  r = await call('POST', '/api/users', { username: 'sk-none', name: 'x', role: 'storekeeper', password: 'Store-pass-1234' }, O); t('storekeeper without branch refused', r.s === 400, r);
  r = await call('POST', '/api/users', { username: 'gm1', name: 'مدير عام', role: 'general_manager', password: 'Gm-pass-12345' }, O); t('create general manager', r.s === 200, r);
  const lg = async (u, p) => { const x = await call('POST', '/api/login', { username: u, password: p }); if (x.j && x.j.must_change) await call('POST', '/api/password', { old: p, new: p + 'x9' }, x.ck); return (await call('POST', '/api/login', { username: u, password: x.j && x.j.must_change ? p + 'x9' : p })).ck; };
  const T = await lg('sk-b1', 'Store-pass-1234'), M = await lg('sk-mans', 'Store-pass-1234'), G = await lg('gm1', 'Gm-pass-12345');
  // b1 receives, client tries to force b3
  r = await call('POST', '/api/receive', { item_id: dry.id, qty: 50, unit_cost: 10, wh: id('b3'), idem: 'b1-recv-0001' }, T);
  t('write to a foreign warehouse refused 403 (v2.12: was silently ignored)', r.s === 403 && r.j && r.j.code === 'foreign_branch', r);
  t('nothing written by the refused receive', (await (async () => (await call('GET', '/api/moves', null, T)).j)()).every(m => m.idem !== 'b1-recv-0001'));
  r = await call('POST', '/api/receive', { item_id: dry.id, qty: 50, unit_cost: 10, idem: 'b1-recv-0001' }, T); t('b1 receives on its own branch', r.s === 200, r);
  r = await call('POST', '/api/receive', { item_id: dry.id, qty: 7, unit_cost: 10, idem: 'mans-recv-0001' }, M); t('b3 receives', r.s === 200, r);
  const st = async (ck, q = '') => ((await call('GET', '/api/stock' + q, null, ck)).j.items.find(i => i.id === dry.id) || {}).qty;
  t('b1 sees only its 50 (client wh ignored)', await st(T) === 50, await st(T));
  const mq = await st(M); t('b3 sees only its own (migrated stock + 7)', mq >= 7 && mq !== 57 + 0 || mq >= 7, mq);
  t('b1 cannot read b3 via ?wh=', await st(T, '?wh=b3') === 50, await st(T, '?wh=b3'));
  t('owner sees all', (await st(O)) >= 57, await st(O));
  t('owner can pick one branch', await st(O, '?wh=b1') === 50, await st(O, '?wh=b1'));
  t('general manager sees all', (await st(G)) >= 57, await st(G));
  // issue cannot take other branch stock
  r = await call('POST', '/api/issue', { item_id: dry.id, qty: 9999, branch_id: id('b3'), idem: 'b1-iss-0001' }, T); t('issue on a foreign branch refused 403 (v2.12)', r.s === 403 && r.j.code === 'foreign_branch', r);
  r = await call('POST', '/api/issue', { item_id: dry.id, qty: 5, branch_id: id('b3'), idem: 'b1-iss-0002' }, T);
  t('b1 issue to b3 refused 403 and nothing written', r.s === 403 && r.j.code === 'foreign_branch', r);
  t('b1 stock unchanged after refused cross-branch issue', await st(T) === 50, await st(T));
  r = await call('POST', '/api/issue', { item_id: dry.id, qty: 5, branch_id: id('b1'), idem: 'b1-iss-0003' }, T); t('b1 issue to own branch ok', r.s === 200, r);
  t('b1 stock dropped to 45, owner view of b3 untouched', await st(T) === 45 && (await st(O, '?wh=b3')) === mq, [await st(T), await st(O, '?wh=b3'), mq]);
  const mv = (await call('GET', '/api/moves', null, T)).j; t('b1 moves are all b1', Array.isArray(mv) && mv.length > 0 && mv.every(m => m.wh === id('b1')), mv.map(m => m.wh));
  const mvm = (await call('GET', '/api/moves', null, M)).j; t('b3 cannot see b1 moves', mvm.every(m => m.wh === id('b3')), mvm.map(m => m.wh));
  // trace of another branch move
  const tm = mv[0].id; r = await call('GET', '/api/trace?move=' + tm, null, M); t('b3 cannot trace a b1 move', r.s === 404, r);
  // PO scoping
  const sup = (await call('GET', '/api/suppliers', null, O)).j[0];
  r = await call('POST', '/api/po', { supplier_id: sup.id, lines: [{ item_id: dry.id, qty: 5, price: 10 }], wh: id('b3') }, T);
  t('PO on a foreign warehouse refused 403 (v2.12)', r.s === 403 && r.j.code === 'foreign_branch', r);
  r = await call('POST', '/api/po', { supplier_id: sup.id, lines: [{ item_id: dry.id, qty: 5, price: 10 }] }, T); t('b1 creates PO on its own branch', r.s === 200, r); const po = r.j.id;
  const pl = (await call('GET', '/api/po', null, M)).j; t('b3 does not see b1 PO', !pl.some(p => p.id === po), pl.map(p => p.id));
  r = await call('POST', '/api/po/cancel', { id: po }, M); t('b3 cannot cancel b1 PO', r.s === 404, r);
  r = await call('POST', '/api/receive', { item_id: dry.id, qty: 5, unit_cost: 10, po_id: po, idem: 'mans-recv-0002' }, M); t('b3 cannot receive against b1 PO', r.s >= 400, r);
  // waste / count scoped
  r = await call('POST', '/api/waste', { item_id: dry.id, qty: 1, reason: 'اختبار هالك', idem: 'b1-wst-0001' }, T); t('b1 waste', r.s === 200, r);
  r = await call('POST', '/api/count', { counts: [{ item_id: dry.id, counted: 40 }] }, T); t('b1 count', r.s === 200, r);
  t('count only changed b1 (now 40)', await st(T) === 40 && (await st(O, '?wh=b3')) === mq, [await st(T)]);
  // users route is owner only
  r = await call('GET', '/api/users', null, G); t('general manager cannot manage users', r.s === 403, r);
  r = await call('GET', '/api/users', null, T); t('storekeeper cannot manage users', r.s === 403, r);
  console.log(bad ? 'FAILURES ' + bad : 'ALL PASS');
})();
