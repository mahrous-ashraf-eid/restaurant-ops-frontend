// Warehouse roles: editable permission map, owner fixed, and a generated matrix over every declared route.
import fs from 'node:fs';
const B = 'http://127.0.0.1:4699';
async function call(m, p, b, ck) { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', 'x-requested-with': 'warehouse-app', ...(ck ? { cookie: ck } : {}) }, body: b && m !== 'GET' ? JSON.stringify(b) : undefined }); let j = {}; try { j = await r.json(); } catch {} return { s: r.status, j, ck: (r.headers.getSetCookie?.() || []).map(c => c.split(';')[0]).join('; ') }; }
const lg = async (u, p) => { const x = await call('POST', '/api/login', { username: u, password: p }); if (x.j && x.j.must_change) await call('POST', '/api/password', { old: p, new: p + 'x9' }, x.ck); const y = x.j && x.j.must_change ? await call('POST', '/api/login', { username: u, password: p + 'x9' }) : x; return y.ck; };
let bad = 0, C = 0; const ck = (n, c, x) => { C++; if (!c) { bad++; console.log('FAIL', n, x === undefined ? '' : JSON.stringify(x)); } };
const src = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const routes = [...src.matchAll(/^route\('(GET|POST|PUT|PATCH|DELETE)', '([^']+)', (null|'[a-z_]+')/gm)].map(m => ({ m: m[1], p: m[2], perm: m[3] === 'null' ? null : m[3].slice(1, -1) }));
(async () => {
  ck('routes parsed', routes.length > 40, routes.length);
  const O = await lg('owner', 'Owner-pass-12345');
  for (const [u, r] of [['rm-w', 'worker'], ['rm-s', 'storekeeper'], ['rm-v', 'viewer'], ['rm-g', 'general_manager']]) await call('POST', '/api/users', { username: u, name: u, role: r, branch: 'b1', password: 'Store-pass-1234' }, O);
  const S = await lg('rm-s', 'Store-pass-1234'), W = await lg('rm-w', 'Store-pass-1234'), G = await lg('rm-g', 'Store-pass-1234'), V = await lg('rm-v', 'Store-pass-1234');
  const grants = (await call('GET', '/api/roles', null, O)).j.grants;
  const fix = (p) => p.replace(/:[a-z_]+/g, '1');
  // anonymous: every route refused (login and a few public ones excepted)
  for (const r of routes) { if (!r.perm) continue; const x = await call(r.m, fix(r.p), {}); ck('anon ' + r.m + ' ' + r.p, x.s === 401, x.s); }
  // each role: a route whose permission the role lacks must answer 403
  const roleCk = { storekeeper: S, worker: W, viewer: V, general_manager: G };
  const owns = { storekeeper: grants.storekeeper, worker: grants.worker, viewer: grants.viewer, general_manager: grants.general_manager.concat(['roles']) };
  for (const [role, cookie] of Object.entries(roleCk)) for (const r of routes) { if (!r.perm || (owns[role] || []).includes(r.perm)) continue; const x = await call(r.m, fix(r.p), {}, cookie); ck(role + ' refused ' + r.m + ' ' + r.p + ' (needs ' + r.perm + ')', x.s === 403, x.s); }
  // roles screen: GM can reach it, others cannot
  ck('storekeeper cannot read roles', (await call('GET', '/api/roles', null, S)).s === 403); ck('GM can read roles', (await call('GET', '/api/roles', null, G)).s === 200);
  let x = await call('POST', '/api/roles', { role: 'owner', perms: ['view'] }, O); ck('owner role cannot be edited', x.s === 400, x);
  x = await call('POST', '/api/roles', { role: 'general_manager', perms: ['view'] }, G); ck('GM cannot edit own role', x.s === 403, x);
  x = await call('POST', '/api/roles', { role: 'worker', perms: ['view', 'users'] }, O); ck('owner-only perm cannot be granted', x.s === 400, x);
  x = await call('POST', '/api/roles', { role: 'worker', perms: ['receive'] }, O); ck('view must stay', x.s === 400, x);
  x = await call('POST', '/api/roles', { role: 'worker', perms: ['view', 'receive', 'issue', 'cost'] }, G); ck('sensitive grant asks to confirm (409)', x.s === 409 && x.j.added && x.j.added.includes('cost'), x);
  ck('nothing saved without confirm', !(await call('GET', '/api/roles', null, O)).j.grants.worker.includes('cost'));
  x = await call('POST', '/api/roles', { role: 'worker', perms: ['view', 'receive', 'issue', 'cost'], confirm: true }, G); ck('confirmed grant saved', x.s === 200, x);
  const W2 = W; ck('worker now sees cost data', (await call('GET', '/api/me', null, W2)).j.perms.includes('cost'));
  x = await call('POST', '/api/roles', { role: 'worker', perms: ['view', 'receive', 'issue'] }, O); ck('revoke needs no confirm', x.s === 200, x);
  ck('revoke applies at once', !(await call('GET', '/api/me', null, W2)).j.perms.includes('cost'));
  const au = (await call('GET', '/api/audit', null, O)).j; ck('grants audited', JSON.stringify(au).includes('role_perms') && JSON.stringify(au).includes('SENSITIVE confirmed'));
  console.log(`roles-matrix ${C - bad}/${C}`); process.exit(bad ? 1 : 0);
})();
