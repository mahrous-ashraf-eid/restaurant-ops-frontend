// v2.12: every branch-bearing field in a POST body is checked before any write.
// Single-warehouse fields (wh / branch / branch_id) must be the user's own warehouse.
// A transfer names two sides (from/to, from_wh/to_wh, from_branch/to_branch): one side must be
// the user's own, both sides foreign is refused. The refusal happens before any DB write.
const B = 'http://127.0.0.1:' + (process.env.PORT || 4691);
async function call(m, p, b, ck) { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', 'x-requested-with': 'warehouse-app', ...(ck ? { cookie: ck } : {}) }, body: m === 'GET' ? undefined : JSON.stringify(b || {}) }); return { s: r.status, ck: (r.headers.get('set-cookie') || '').split(';')[0], j: await r.json().catch(() => null) }; }
let bad = 0; const t = (n, ok, x) => { if (!ok) bad++; console.log(ok ? 'PASS' : 'FAIL', n, ok ? '' : JSON.stringify(x)); };
const lg = async (u, p) => { const x = await call('POST', '/api/login', { username: u, password: p }); if (x.j && x.j.must_change) { await call('POST', '/api/password', { old: p, new: p + 'x9' }, x.ck); return (await call('POST', '/api/login', { username: u, password: p + 'x9' })).ck; } return x.ck; };
(async () => {
  const O = await lg('owner', 'Owner-pass-12345');
  const me = await call('GET', '/api/me', null, O); t('owner login', me.s === 200 && me.j.all_branches, me);
  const br = (await call('GET', '/api/branches', null, O)).j; const id = s => (br.find(x => x.slug === s) || {}).id;
  const nameOf = s => (br.find(x => x.slug === s) || {}).name;
  const items = (await call('GET', '/api/items', null, O)).j; const dry = items.find(i => !i.perishable) || items[0];
  let r = await call('POST', '/api/users', { username: 'ws-b1', name: 'أمين فرع ١', role: 'storekeeper', branch: 'b1', password: 'Store-pass-1234' }, O); t('create b1 storekeeper', r.s === 200, r);
  const T = await lg('ws-b1', 'Store-pass-1234'); t('b1 session works', !!T);
  const MN = id('b3'), TN = id('b1'), CT = id('central');
  const sup = (await call('GET', '/api/suppliers', null, O)).j[0];
  const line = [{ item_id: dry.id, qty: 1, price: 10 }];
  const snap = async () => { const m = (await call('GET', '/api/moves?limit=500', null, O)).j, tr = (await call('GET', '/api/transfers', null, O)).j, po = (await call('GET', '/api/po', null, O)).j, cn = (await call('GET', '/api/counts', null, O)).j; return { m: m.length, tr: tr.length, po: po.length, cn: cn.length }; };
  const before = await snap();
  const refused = async (label, path, body, field) => {
    const x = await call('POST', path, body, T);
    t('403 foreign_branch: ' + label, x.s === 403 && x.j && x.j.code === 'foreign_branch' && x.j.field === field, x);
  };
  // single-warehouse fields: id, slug and name spellings of a foreign branch
  await refused('receive wh=id', '/api/receive', { item_id: dry.id, qty: 1, unit_cost: 10, wh: MN, idem: 'ws-x1' }, 'wh');
  await refused('receive wh=slug', '/api/receive', { item_id: dry.id, qty: 1, unit_cost: 10, wh: 'b3', idem: 'ws-x2' }, 'wh');
  await refused('receive wh=name', '/api/receive', { item_id: dry.id, qty: 1, unit_cost: 10, wh: nameOf('b3'), idem: 'ws-x3' }, 'wh');
  await refused('receive branch=id', '/api/receive', { item_id: dry.id, qty: 1, unit_cost: 10, branch: MN, idem: 'ws-x4' }, 'branch');
  await refused('receive branch_id=id', '/api/receive', { item_id: dry.id, qty: 1, unit_cost: 10, branch_id: MN, idem: 'ws-x5' }, 'branch_id');
  await refused('receive from_wh=slug (single side)', '/api/receive', { item_id: dry.id, qty: 1, unit_cost: 10, from_wh: 'b3', idem: 'ws-x6' }, 'from_wh');
  await refused('receive to_wh=id (single side)', '/api/receive', { item_id: dry.id, qty: 1, unit_cost: 10, to_wh: MN, idem: 'ws-x7' }, 'to_wh');
  await refused('receive from_branch=slug (single side)', '/api/receive', { item_id: dry.id, qty: 1, unit_cost: 10, from_branch: 'b3', idem: 'ws-x8' }, 'from_branch');
  await refused('receive to_branch=name (single side)', '/api/receive', { item_id: dry.id, qty: 1, unit_cost: 10, to_branch: nameOf('b3'), idem: 'ws-x9' }, 'to_branch');
  await refused('issue branch_id', '/api/issue', { item_id: dry.id, qty: 1, branch_id: MN, idem: 'ws-i1' }, 'branch_id');
  // transfer: a single foreign side, and a pair with both sides foreign
  await refused('transfer from=foreign only', '/api/transfers', { from: MN, lines: line, idem: 'ws-t1' }, 'from');
  await refused('transfer to=foreign only', '/api/transfers', { to: MN, lines: line, idem: 'ws-t2' }, 'to');
  await refused('transfer from=slug foreign only', '/api/transfers', { from: 'b3', lines: line, idem: 'ws-t3' }, 'from');
  await refused('transfer to=slug foreign only', '/api/transfers', { to: 'b3', lines: line, idem: 'ws-t4' }, 'to');
  if (CT && CT !== TN && CT !== MN) await refused('transfer both sides foreign', '/api/transfers', { from: MN, to: CT, lines: line, idem: 'ws-t5' }, 'from');
  // po + count
  await refused('po wh', '/api/po', { supplier_id: sup.id, lines: line, wh: MN }, 'wh');
  await refused('count wh', '/api/count', { counts: [{ item_id: dry.id, counted: 1 }], wh: MN }, 'wh');
  const after = await snap();
  t('refused calls wrote nothing (moves/transfers/po/counts unchanged)', JSON.stringify(before) === JSON.stringify(after), [before, after]);
  // own-branch writes still work
  r = await call('POST', '/api/receive', { item_id: dry.id, qty: 5, unit_cost: 10, wh: TN, idem: 'ws-ok-0001' }, T); t('own branch wh=id accepted', r.s === 200, r);
  r = await call('POST', '/api/po', { supplier_id: sup.id, lines: line, wh: TN }, T); t('own branch po accepted', r.s === 200, r);
  r = await call('POST', '/api/count', { counts: [{ item_id: dry.id, counted: 5 }], wh: TN }, T); t('own branch count accepted', r.s === 200, r);
  r = await call('POST', '/api/receive', { item_id: dry.id, qty: 1, unit_cost: 10, wh: 'no-such-branch', idem: 'ws-unk-0001' }, T);
  t('unknown branch value refused 400 unknown_branch (no silent fallback)', r.s === 400 && r.j.code === 'unknown_branch' && r.j.field === 'wh', r);
  t('nothing written by the unknown-branch call', (await call('GET', '/api/moves?limit=500', null, O)).j.every(m => m.idem !== 'ws-unk-0001'));
  r = await call('POST', '/api/receive', { item_id: dry.id, qty: 1, unit_cost: 10, wh: 'no-such-branch', idem: 'ws-unk-0002' }, O);
  t('unknown branch refused 400 for the owner too (no default warehouse)', r.s === 400 && r.j.code === 'unknown_branch', r);
  r = await call('POST', '/api/transfers', { from: 'no-such-branch', to: TN, lines: line, idem: 'ws-unk-0003' }, T);
  t('unknown transfer side refused 400 unknown_branch', r.s === 400 && r.j.code === 'unknown_branch', r);
  // a transfer with one own side stays allowed — the app moves stock between branches by design
  r = await call('POST', '/api/transfers', { from: TN, to: MN, lines: line, idem: 'ws-own-0001' }, T); t('transfer from own branch to another accepted', r.s === 200, r);
  r = await call('POST', '/api/transfers', { from: MN, to: TN, lines: line, idem: 'ws-own-0002' }, T); t('transfer into own branch from another accepted', r.s === 200, r);
  // owner is never limited
  r = await call('POST', '/api/receive', { item_id: dry.id, qty: 3, unit_cost: 10, wh: MN, idem: 'ws-own-0003' }, O); t('owner writes to any branch', r.s === 200, r);
  r = await call('POST', '/api/transfers', { from: MN, to: CT || TN, lines: line, idem: 'ws-own-0004' }, O); t('owner transfer across branches accepted', r.s === 200, r);
  // reads unchanged: a restricted user asking for another branch still gets their own
  const st = async ck => (await call('GET', '/api/stock', null, ck)).j.items.reduce((a, x) => a + x.qty, 0);
  const ownT = await st(T); const foreignRead = (await call('GET', '/api/stock?wh=' + MN, null, T)).j.items.reduce((a, x) => a + x.qty, 0);
  t('GET ?wh=foreign still returns own branch (unchanged by design)', ownT === foreignRead, [ownT, foreignRead]);
  console.log(bad ? 'FAILURES ' + bad : 'ALL PASS');
  process.exit(bad ? 1 : 0);
})();
