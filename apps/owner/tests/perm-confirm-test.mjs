// sensitive grants need confirmation (owner app). cd app && node seed.js && PORT=8096 OWNER_PASSWORD=Owner-pass-12345 node server.js
const B = 'http://localhost:' + (process.env.PORT || 8096); let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  (' + x + ')' : ''}`); };
const lg = await fetch(B + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'owner', password: 'Owner-pass-12345' }) });
const ck = (lg.headers.getSetCookie?.() || []).map(c => c.split(';')[0]).join('; ');
const call = async (m, p, b) => { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', cookie: ck }, body: b ? JSON.stringify(b) : undefined }); let j = {}; try { j = await r.json(); } catch {} return { s: r.status, ...j }; };
ok('owner login', lg.status === 200 && !!ck);
const roles = await call('GET', '/api/roles'); const feat = roles.features[0].id; const role = roles.roles.find(r => r.id !== 'owner').id;
let r = await call('POST', '/api/roles', { role, feature: feat, actions: 'view edit export' }); ok('new edit/export without confirm -> 409', r.s === 409 && r.code === 'confirm_required', r.s + ' ' + (r.error || '').slice(0, 60));
r = await call('POST', '/api/roles', { role, feature: feat, actions: 'view edit export', confirm: true }); ok('confirmed grant saved', r.s === 200 && r.ok);
r = await call('POST', '/api/roles', { role, feature: feat, actions: 'view edit export' }); ok('same grant again (nothing new) needs no confirm', r.s === 200);
r = await call('POST', '/api/roles', { role, feature: feat, actions: 'view' }); ok('lowering needs no confirm', r.s === 200);
r = await call('POST', '/api/roles', { role, feature: feat, actions: 'view edit', confirm: 'yes' }); ok('confirm must be true', r.s === 409);
const a = await call('GET', '/api/auditlog'); ok('audit marks it SENSITIVE', /SENSITIVE confirmed/.test(JSON.stringify(a)));
await call('POST', '/api/roles', { role, feature: feat, actions: 'view' });
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
