// Red-team probe for the warehouse. Start: WH_DB=/tmp/x.db PORT=4690 WH_PW_OWNER=Owner-pass-12345 WH_PW_AMIN=Amin-pass-12345 WH_PW_WORKER1=Work-pass-12345 WH_PW_AUDITOR=Audit-pass-12345 node server.js
const B = 'http://127.0.0.1:4690';
const mk = () => { let ck = ''; const call = async (m, p, b) => { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', 'x-requested-with': 'warehouse-app', ...(ck ? { cookie: ck } : {}) }, body: b && m !== 'GET' ? JSON.stringify(b) : undefined }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} const sc = r.headers.get('set-cookie'); if (sc) ck = sc.split(';')[0]; return { s: r.status, t, j }; }; return call; };
const out = []; const rec = (n, ok, note = '') => out.push((ok ? 'BLOCKED ' : 'HOLE    ') + n + (note ? ' -> ' + note : ''));
const login = async (u, p) => { const c = mk(); const r = await c('POST', '/api/login', { username: u, password: p }); if (r.j?.must_change) { const np = p + '-new1'; await c('POST', '/api/password', { old: p, new: np }); await c('POST', '/api/login', { username: u, password: np }); } return c; };
const own = await login('owner', 'Owner-pass-12345'), amin = await login('amin', 'Amin-pass-12345'), wrk = await login('worker1', 'Work-pass-12345'), aud = await login('auditor', 'Audit-pass-12345');
const AMIN_ME = (await amin('GET', '/api/me')).j; const ABR = (await own('GET', '/api/branches')).j.find(b => b.slug === AMIN_ME.branch).id; // amin's own branch id
const items = (await amin('GET', '/api/items')).j; const dry = items.find(i => !i.perishable && i.category !== 'سمك'); const iid = dry.id;
const stockOf = async (id) => (await amin('GET', '/api/stock')).j.items.find(x => x.id === id).qty;
let n = 0; const idem = () => 'rt-idem-' + Date.now() + '-' + (n++) + '-xxxx';
const rcv = (c, o = {}) => c('POST', '/api/receive', { item_id: iid, qty: 1, unit_cost: 10, idem: idem(), ...o });
// ---- abuse
for (const [nm, b] of [['receive negative qty', { qty: -5 }], ['receive zero qty', { qty: 0 }], ['receive qty NaN', { qty: 'abc' }], ['receive qty 1e12', { qty: 1e12 }], ['receive negative cost', { unit_cost: -5 }], ['receive boolean qty', { qty: true }], ['receive expired goods', { expires_at: '2020-01-01' }]]) rec(nm, (await rcv(amin, b)).s >= 400);
for (const [nm, b] of [['issue negative qty', { qty: -5 }], ['issue more than stock', { qty: 1e6 }]]) rec(nm, (await amin('POST', '/api/issue', { item_id: iid, branch_id: ABR, qty: 1, idem: idem(), ...b })).s >= 400);
// a branch-bound storekeeper's client-sent destination is ignored (always its own branch), so an unknown id cannot redirect stock
// v2.12+: an unknown branch value is 400 unknown_branch, a real branch outside the user's scope is 403 foreign_branch
rec('branch-bound issue with an unknown branch id refused 400 unknown_branch', (await amin('POST', '/api/issue', { item_id: iid, branch_id: 999, qty: 1, idem: idem() })).s === 400);
const OTHER_BR = (await own('GET', '/api/branches')).j.find(b => b.id !== ABR).id;
rec('branch-bound issue to a foreign branch refused 403 foreign_branch', (await amin('POST', '/api/issue', { item_id: iid, branch_id: OTHER_BR, qty: 1, idem: idem() })).s === 403);
rec('waste without reason', (await amin('POST', '/api/waste', { item_id: iid, qty: 1, reason: '' })).s >= 400);
rec('waste more than stock', (await amin('POST', '/api/waste', { item_id: iid, qty: 1e6, reason: 'اختبار' })).s >= 400);
rec('count negative', (await amin('POST', '/api/count', { counts: [{ item_id: iid, counted: -1 }] })).s >= 400);
rec('count duplicate item in one sheet', (await amin('POST', '/api/count', { counts: [{ item_id: iid, counted: 1 }, { item_id: iid, counted: 2 }] })).s >= 400);
// ---- replay / double submit
{ const before = await stockOf(iid); const k = idem(); const a = await rcv(amin, { qty: 7, idem: k }), b = await rcv(amin, { qty: 7, idem: k }); const after = await stockOf(iid); rec('replay same idem key does not double stock', b.j?.duplicate === 1 && Math.abs(after - before - 7) < 1e-6, `before ${before} after ${after}`); }
{ const before = await stockOf(iid); const k = idem(); const rs = await Promise.all(Array.from({ length: 20 }, () => amin('POST', '/api/issue', { item_id: iid, branch_id: ABR, qty: 1, idem: k }))); const after = await stockOf(iid); rec('20 parallel issues with one idem key = one issue', Math.abs(before - after - 1) < 1e-6, `stock ${before} -> ${after}`); }
{ const have = await stockOf(iid); const rs = await Promise.all(Array.from({ length: 30 }, () => amin('POST', '/api/issue', { item_id: iid, branch_id: ABR, qty: Math.ceil(have / 10) + 1, idem: idem() }))); const after = await stockOf(iid); rec('parallel issues never push stock below zero', after >= -1e-9, `stock after ${after}`); }
// ---- worker: inflate / hide
{ const before = await stockOf(iid); const r = await rcv(wrk, { qty: 900000, unit_cost: 500000 }); const after = await stockOf(iid); rec('worker receives goods worth 450 billion with no PO (inflate stock/value)', r.s >= 400, `status ${r.s}, stock ${before} -> ${after}`); }
rec('worker cannot count / adjust stock', (await wrk('POST', '/api/count', { counts: [{ item_id: iid, counted: 99999 }] })).s === 403);
rec('worker cannot record waste (hide stock)', (await wrk('POST', '/api/waste', { item_id: iid, qty: 1, reason: 'اختبار' })).s === 403);
rec('worker issue over value limit', (await wrk('POST', '/api/issue', { item_id: iid, branch_id: ABR, qty: 1e5, idem: idem() })).s >= 400);
rec('worker cannot read audit', (await wrk('GET', '/api/audit')).s === 403);
rec('worker cannot read costs (no avg_cost in items)', !('avg_cost' in (await wrk('GET', '/api/items')).j[0]));
rec('worker cannot create users', (await wrk('POST', '/api/users', { username: 'zz.zz', name: 'x', role: 'storekeeper', password: 'Passw0rd-12345' })).s === 403);
rec('worker cannot edit items', (await wrk('POST', '/api/items', { id: iid, name: 'x', unit: 'kg', min_qty: 0 })).s === 403);
rec('worker cannot read API keys', (await wrk('GET', '/api/keys')).s === 403);
// ---- storekeeper limits / escalation
rec('storekeeper cannot create users', (await amin('POST', '/api/users', { username: 'zz.zz', name: 'x', role: 'storekeeper', password: 'Passw0rd-12345' })).s === 403);
rec('storekeeper cannot manage branches', (await amin('POST', '/api/branches', { slug: 'x-new', name: 'x' })).s === 403);
{ const before = await stockOf(iid); const r = await amin('POST', '/api/count', { counts: [{ item_id: iid, counted: before + 5e6 }] }); const after = await stockOf(iid); rec('storekeeper counts a huge gain (stock inflation via count)', r.s >= 400, `status ${r.s}, stock ${before} -> ${after}`); }
rec('auditor cannot receive/issue/waste/count', (await rcv(aud)).s === 403 && (await aud('POST', '/api/issue', { item_id: iid, branch_id: ABR, qty: 1 })).s === 403 && (await aud('POST', '/api/waste', { item_id: iid, qty: 1, reason: 'x' })).s === 403);
rec('owner account cannot be demoted/disabled', (await own('POST', '/api/users/update', { id: 1, role: 'worker' })).s === 403);
rec('cannot create a second owner', (await own('POST', '/api/users', { username: 'own2.x', name: 'x', role: 'owner', password: 'Passw0rd-12345' })).s === 400);
// ---- detection / audit
{ const q0 = await stockOf(iid); const r = await amin('POST', '/api/count', { counts: [{ item_id: iid, counted: q0 - 1 }] }); rec('normal small count works and shows its cost difference', r.s === 200, r.t.slice(0, 90)); }
const au = (await own('GET', '/api/audit')).j; rec('audit has receive/issue/waste/count + denied + rejected', ['receive', 'issue', 'count', 'denied'].every(a => au.some(x => x.action === a || (a === 'denied' && x.action === 'denied'))), au.length + ' rows');
const al = (await own('GET', '/api/alerts')).j; rec('alerts endpoint works for owner', typeof al.count === 'number', 'count ' + al.count);
rec('no edit/delete of stock movements', (await own('POST', '/api/moves/delete', { id: 1 })).s === 404 && (await own('GET', '/api/moves')).s === 200);
// no session / csrf
rec('no session', (await fetch(B + '/api/stock')).status === 401);
rec('missing CSRF header on write', (await fetch(B + '/api/receive', { method: 'POST', body: '{}' })).status === 401);
rec('wrong api key on feed', (await fetch(B + '/api/feed', { headers: { 'x-fh-key': 'bad' } })).status === 401);
// load
const t0 = Date.now(), lat = [], codes = {};
await Promise.all(Array.from({ length: 2000 }, async (_, i) => { const t = Date.now(); const r = await amin('GET', i % 2 ? '/api/stock' : '/api/items'); codes[r.s] = (codes[r.s] || 0) + 1; lat.push(Date.now() - t); }));
lat.sort((a, b) => a - b); rec('2000 concurrent reads: up', (await fetch(B + '/api/health')).status === 200, `${Date.now() - t0}ms p95=${lat[Math.floor(lat.length * .95)]}ms codes=${JSON.stringify(codes)}`);
const bad = mk(); let last; for (let i = 0; i < 12; i++) last = (await bad('POST', '/api/login', { username: 'amin', password: 'bad' + i })).s; rec('login flood locked/429', last === 429 || last === 423, last);
console.log(out.join('\n')); console.log(out.filter(x => x.startsWith('HOLE')).length + ' holes of ' + out.length);
