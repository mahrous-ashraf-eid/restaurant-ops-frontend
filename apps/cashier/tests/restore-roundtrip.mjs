// Red-team probe for the cashier app (local throwaway DB). Prints one line per scenario: BLOCKED / HOLE.
const B = 'http://localhost:4650/api';
const call = async (m, p, tok, body, hdr = {}) => { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}), ...hdr }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} return { s: r.status, t, j }; };
const login = async (u, p, b) => (await call('POST', '/auth/login', null, { username: u, password: p, branch: b })).j.token;
const out = []; const rec = (name, blocked, note = '') => { out.push((blocked ? 'BLOCKED ' : 'HOLE    ') + name + (note ? ' -> ' + note : '')); };
const own = await login('owner', 'demo-owner-123', 'b1'), csh = await login('cashier', 'demo-cashier-123', 'b1'), mgr = await login('manager', 'demo-manager-123', 'b1');
const approve = async () => (await call('POST', '/auth/verify-manager', csh, { username: 'manager', password: 'demo-manager-123' })).j.approval_token;
await call('POST', '/shifts/open', csh, { cashier_name: 'كاشير', opening_cash: 0 });
const prods = (await call('GET', '/products', csh)).j; const list = prods.products || prods;
const fixed = list.find(p => !p.daily_price && p.price > 0 && !p.track_stock) || list.find(p => p.price > 0);
const cnt = async () => { const r = await call('GET', '/orders?limit=500', own); const a = r.j.orders || r.j; return Array.isArray(a) ? a.length : -1; };
const dl = await fetch('http://localhost:4650/api/backup', { headers: { authorization: 'Bearer ' + own } }); const file = Buffer.from(await dl.arrayBuffer());
const c0 = await cnt();
await call('POST', '/orders', csh, { order_type: 'retail', items: [{ product_id: fixed.id, qty: 1 }] });
const c1 = await cnt();
const rs = await fetch('http://localhost:4650/api/backup/restore', { method: 'POST', headers: { authorization: 'Bearer ' + own, 'content-type': 'application/octet-stream' }, body: file });
const c2 = await cnt();
const bad = await fetch('http://localhost:4650/api/backup/restore', { method: 'POST', headers: { authorization: 'Bearer ' + csh }, body: file });
console.log(JSON.stringify({ dl: dl.status, bytes: file.length, c0, c1, restore: rs.status, c2, cashierRestore: bad.status }));
