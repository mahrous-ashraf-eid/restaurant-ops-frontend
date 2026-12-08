// sensitive role grants need confirmation (ledger). ACC_DB=/tmp/pcl.db PORT=4822 ACC_OWNER_PASSWORD=PcOwner-12345 node server.js
const L = 'http://127.0.0.1:' + (process.env.PORT || 4822); let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  (' + x + ')' : ''}`); };
const lg = await fetch(L + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'ledger' }, body: JSON.stringify({ username: 'owner', password: process.env.ACC_OWNER_PASSWORD }) });
const ck = (lg.headers.getSetCookie?.() || []).map(c => c.split(';')[0]).join('; ');
const call = async (m, p, b) => { const r = await fetch(L + p, { method: m, headers: { 'content-type': 'application/json', 'x-requested-with': 'ledger', cookie: ck }, body: b ? JSON.stringify(b) : undefined }); let j = {}; try { j = await r.json(); } catch {} return { s: r.status, ...j }; };
ok('owner logged in', lg.status === 200 && !!ck);
let g = await call('GET', '/api/roles'); const cur = g.grants.accountant;
let r = await call('POST', '/api/roles', { role: 'accountant', perms: [...cur, 'close_period'] }); ok('adding a sensitive permission without confirm is refused (409)', r.s === 409 && r.code === 'confirm_required' && r.added.includes('close_period'));
g = await call('GET', '/api/roles'); ok('not saved after the refusal', !g.grants.accountant.includes('close_period'));
r = await call('POST', '/api/roles', { role: 'accountant', perms: [...cur, 'close_period'], confirm: true }); ok('confirmed grant saved', r.s === 200);
g = await call('GET', '/api/roles'); ok('granted', g.grants.accountant.includes('close_period'));
r = await call('POST', '/api/roles', { role: 'accountant', perms: cur }); ok('removing a sensitive permission needs no confirmation', r.s === 200);
r = await call('POST', '/api/roles', { role: 'accountant', perms: [...cur, 'reports_view'].filter((v, i, a) => a.indexOf(v) === i) }); ok('ordinary change needs no confirmation', r.s === 200);
r = await call('POST', '/api/roles', { role: 'accountant', perms: [...cur, 'reverse'], confirm: 'yes' }); ok('confirm must be exactly true', r.s === 409);
const a = await call('GET', '/api/audit?limit=30'); ok('audit has the sensitive grant', /SENSITIVE confirmed: close_period/.test(JSON.stringify(a)), a.s);
await call('POST', '/api/roles', { role: 'accountant', perms: cur });
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
