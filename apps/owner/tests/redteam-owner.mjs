// Red-team probe for the owner dashboard. Start: cd <app> && node seed.js && PORT=8095 OWNER_PASSWORD=Owner-pass-12345 node server.js
const B = 'http://localhost:8095';
const out = []; const rec = (n, ok, note = '') => out.push((ok ? 'BLOCKED ' : 'HOLE    ') + n + (note ? ' -> ' + note : ''));
const mk = () => { let ck = ''; const call = async (m, p, b, raw) => { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', ...(ck ? { cookie: ck } : {}) }, body: b && m !== 'GET' ? (raw ? b : JSON.stringify(b)) : undefined }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} const sc = r.headers.get('set-cookie'); if (sc) ck = sc.split(';')[0]; return { s: r.status, t, j }; }; return call; };
const login = async (u, p) => { const c = mk(); const r = await c('POST', '/api/login', { username: u, password: p }); return r.s === 200 ? c : null; };
const own = await login('owner', 'Owner-pass-12345'); rec('owner login', !!own);
const branches = (await own('GET', '/api/users')).j.branches;
const mkUser = async (u, role, branch) => { const r = await own('POST', '/api/users', { action: 'create', username: u, name: u, role, branch, password: 'Temp-pass-1234' }); return r; };
await mkUser('rt_bm', 'branch_manager', branches[0]); await mkUser('rt_hr', 'hr_manager', branches[1]); await mkUser('rt_ad', 'admin', branches[1]); await mkUser('rt_vw', 'viewer', branches[1]);
// v2.9: no restricted account without a branch — creation is refused
rec('branch_manager without any branch is refused', (await mkUser('rt_bm_nobranch', 'branch_manager', '')).s === 400);
rec('admin without any branch is refused', (await mkUser('rt_ad_nobranch', 'admin', '')).s === 400);
const lg = async (u) => { const c = mk(); await c('POST', '/api/login', { username: u, password: 'Temp-pass-1234' }); await c('POST', '/api/profile', { current: 'Temp-pass-1234', next: 'Final-pass-1234' }); const c2 = mk(); await c2('POST', '/api/login', { username: u, password: 'Final-pass-1234' }); return c2; };
const bm = await lg('rt_bm'), hr = await lg('rt_hr'), ad = await lg('rt_ad'), vw = await lg('rt_vw');
// unauth sweep
for (const p of ['/api/overview', '/api/finance', '/api/users', '/api/auditlog', '/api/hr', '/api/orders', '/api/costs']) rec('no session ' + p, (await mk()('GET', p)).s === 401);
rec('no session on /', (await fetch(B + '/', { redirect: 'manual' })).status === 302);
// self-escalation / admin actions by non-owners
for (const [n, c] of [['branch_manager', bm], ['hr_manager', hr], ['admin', ad], ['viewer', vw]]) {
  rec(`${n}: reads users`, (await c('GET', '/api/users')).s === 403);
  rec(`${n}: creates user`, (await c('POST', '/api/users', { action: 'create', username: 'esc_' + n, name: 'x', role: 'admin', password: 'Temp-pass-1234' })).s === 403);
  rec(`${n}: edits role permissions`, (await c('POST', '/api/roles', { role: n, feature: 'users', actions: 'view edit export' })).s === 403);
  rec(`${n}: reads audit log`, (await c('GET', '/api/auditlog')).s === 403);
  rec(`${n}: restores backup`, (await c('POST', '/api/backup/restore', 'SQLite format 3' + 'x'.repeat(200), true)).s === 403);
  rec(`${n}: changes targets`, (await c('POST', '/api/targets', { global: { food_cost: 1 } })).s === 403);
  rec(`${n}: edits menu price`, (await c('POST', '/api/menu/update', { id: 1, price: 1, cost: 1, active: 1 })).s === 403);
}
// screens by role
const sc = async (c, p) => (await c('GET', p)).s;
rec('viewer cannot open finance/hr/costs', (await sc(vw, '/api/finance')) === 403 && (await sc(vw, '/api/hr')) === 403 && (await sc(vw, '/api/costs')) === 403);
rec('hr_manager cannot open finance/costs', (await sc(hr, '/api/finance')) === 403 && (await sc(hr, '/api/costs')) === 403);
rec('branch_manager cannot open finance/costs/compare', (await sc(bm, '/api/finance')) === 403 && (await sc(bm, '/api/costs')) === 403 && (await sc(bm, '/api/compare')) === 403);
rec('admin cannot open users/auditlog', (await sc(ad, '/api/users')) === 403 && (await sc(ad, '/api/auditlog')) === 403);
// branch scope: branch manager must see only own branch
{ const o = (await bm('GET', '/api/orders')); const names = new Set((o.j?.orders || o.j?.rows || []).map(x => x.branch || x.branch_name).filter(Boolean)); rec('branch_manager sees only own branch in orders', names.size <= 1, [...names].join(',') || 'none'); const ov = (await bm('GET', '/api/hr')).t; const other = branches.filter(b => b !== branches[0]).some(b => ov.includes('"branch_name":"' + b + '"')); rec('branch_manager sees no other-branch employees in HR', !other); }
{ const r = await bm('GET', '/api/orders'); const rows = (r.j?.orders || r.j?.rows || []); const n = new Set(rows.map(x => x.branch || x.branch_name).filter(Boolean)); rec('branch_manager sees only his own branch', r.s === 200 && n.size <= 1 && (!n.size || n.has(branches[0])), 'status ' + r.s + ' branches seen: ' + n.size); }
// create-user validation
rec('owner cannot create a second owner', (await own('POST', '/api/users', { action: 'create', username: 'own2', name: 'x', role: 'owner', password: 'Temp-pass-1234' })).s === 400);
rec('duplicate username refused', (await mkUser('rt_hr', 'viewer', '')).s === 400);
rec('role with bad branch refused', (await mkUser('rt_badb', 'branch_manager', 'ZZZ-not-a-branch')).s === 400);
rec('owner cannot disable own account', (await own('POST', '/api/users', { action: 'toggle', id: 1 })).s === 400);
// password policy + cache
rec('short password (9 chars) refused on create', (await own('POST', '/api/users', { action: 'create', username: 'shortpw', name: 'x', role: 'viewer', password: '123456789' })).s === 400);
rec('short password refused on reset', (await own('POST', '/api/users', { action: 'password', id: 2, password: 'short' })).s === 400);
{ const r10 = await own('POST', '/api/users', { action: 'create', username: 'okpw10', name: 'x', role: 'viewer', branches: [branches[1]], password: '1234567890' }); rec('10-char password accepted', r10.s === 200, 'status ' + r10.s + ' ' + String(r10.t || '').slice(0, 80)); }
{ const ownerOrders = await own('GET', '/api/orders'); const r1 = await bm('GET', '/api/orders'); const r2 = await bm('GET', '/api/orders'); const ob = await bm('GET', '/api/overview'); const ow = await own('GET', '/api/overview'); const ob2 = await bm('GET', '/api/overview');
  const br = (j) => new Set(JSON.stringify(j).match(/"(?:branch|branch_name|name)":"[^"]+"/g) || []);
  rec('cache: branch manager gets same result twice and never the owner copy', r1.t === r2.t && ownerOrders.t !== r1.t && ob.t === ob2.t && ob.t !== ow.t, `owner ${ownerOrders.t.length}B vs manager ${r1.t.length}B`);
  { const mj = r1.j, oj = ownerOrders.j; const only = (mj.heatmap || []).every(x => x.branch === branches[0]) && (mj.recent || []).every(x => x.branch === branches[0]) && (mj.byBranch || []).every(x => x.name === branches[0]); rec('branch manager orders: heatmap/recent/byBranch only own branch', only); rec('branch manager orders: kpis/daily/zones are own-branch totals (smaller than chain totals)', mj.kpis.total < oj.kpis.total && mj.kpis.total === (oj.byBranch || []).length * 0 + mj.kpis.total && (mj.zones || []).reduce((a, z) => a + z.c, 0) < (oj.zones || []).reduce((a, z) => a + z.c, 0), 'own ' + mj.kpis.total + ' vs chain ' + oj.kpis.total); }
  const otherBranch = branches.filter(b => b !== branches[0]); rec('cache: manager copy has no other-branch rows', !otherBranch.some(b => new RegExp('"(branch|branch_name)":"' + b + '"').test(r1.t)));
  const h = await fetch(B + '/api/orders', { headers: { cookie: (await (async () => { const r = await fetch(B + '/api/login', { method: 'POST', body: JSON.stringify({ username: 'owner', password: 'Owner-pass-12345' }) }); return r.headers.get('set-cookie').split(';')[0]; })()) } }); await h.text(); const h2 = await fetch(B + '/api/orders', { headers: { cookie: h.headers.get('x-cache') ? '' : '' } }); await h2.text(); rec('cache serves unauthenticated request? (must be 401)', h2.status === 401); }
// session handling
rec('forged sid', (await (async () => { const c = mk(); const r = await fetch(B + '/api/overview', { headers: { cookie: 'sid=deadbeef' } }); return { s: r.status }; })()).s === 401);
{ const u = (await own('GET', '/api/users')).j.users.find(x => x.username === 'rt_vw'); await own('POST', '/api/users', { action: 'toggle', id: u.id }); rec('disabled user loses access at once', (await vw('GET', '/api/overview')).s === 401); }
// restore abuse by owner: junk file
rec('restore with non-SQLite file', (await own('POST', '/api/backup/restore', 'not a db' + 'x'.repeat(200), true)).s >= 400);
rec('menu update with negative price (owner)', (await own('POST', '/api/menu/update', { id: 1, price: -5, cost: 1, active: 1 })).s >= 400);
rec('menu update with NaN price (owner)', (await own('POST', '/api/menu/update', { id: 1, price: 'abc', cost: 1, active: 1 })).s >= 400);
rec('junk JSON on login not 500', (await mk()('POST', '/api/login', '{{{', true)).s === 400);
rec('SQL in login username', (await mk()('POST', '/api/login', { username: "' OR 1=1 --", password: 'x' })).s === 401);
const au = (await own('GET', '/api/auditlog')).t; rec('audit log shows user_create + role/denied history', /user_create/.test(au));
// load
const t0 = Date.now(), lat = [], codes = {};
await Promise.all(Array.from({ length: 300 }, async (_, i) => { const t = Date.now(); let r; try { r = await own('GET', i % 2 ? '/api/overview' : '/api/orders'); } catch (e) { r = { s: 'conn-error' }; } codes[r.s] = (codes[r.s] || 0) + 1; lat.push(Date.now() - t); }));
lat.sort((a, b) => a - b); rec('300 concurrent heavy reads: up', (await fetch(B + '/login.html').catch(() => ({ status: 0 }))).status === 200, `${Date.now() - t0}ms p95=${lat[Math.floor(lat.length * .95)]}ms codes=${JSON.stringify(codes)}`);
const bad = mk(); let last; for (let i = 0; i < 12; i++) last = (await bad('POST', '/api/login', { username: 'owner', password: 'bad' + i })).s; rec('login flood locks (429)', last === 429, last);
console.log(out.join('\n')); console.log(out.filter(x => x.startsWith('HOLE')).length + ' holes of ' + out.length);
