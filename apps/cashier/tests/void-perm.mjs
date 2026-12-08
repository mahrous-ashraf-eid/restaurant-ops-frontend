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
const setPerm = (allowed) => call('PUT', '/permissions', own, { role: 'manager', feature: 'voids_refunds', action: 'approve', allowed, confirm: true });
const mkPaid = async () => { const o = await call('POST', '/orders', csh, { order_type: 'retail', items: [{ product_id: fixed.id, qty: 1 }] }); const id = o.j.id ?? o.j.order?.id; const t = o.j.total ?? o.j.order?.total; return id; };
const tryVoid = async () => { const id = await mkPaid(); const t = await approve(); return (await call('POST', `/orders/${id}/void`, csh, { reason: 'test' }, { 'x-manager-approval': t })).s; };
const before = await tryVoid(); await setPerm(false); const off = await tryVoid(); await setPerm(true); const on = await tryVoid();
console.log(JSON.stringify({ before, afterOff: off, afterOn: on }));
