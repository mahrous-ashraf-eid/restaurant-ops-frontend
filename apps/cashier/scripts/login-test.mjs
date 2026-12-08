// Sign-in: username + PIN, no public staff list, 5-try lockout, branch binding checked on the server.
const B = `http://127.0.0.1:${process.env.SMOKE_PORT || 4618}`; let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : (fail++, console.log('FAIL', n, x)); };
const post = async (p, b, t) => { const r = await fetch(B + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: JSON.stringify(b) }); let j = {}; try { j = await r.json(); } catch (e) {} return { s: r.status, ...j }; };
const get = async (p, t) => { const r = await fetch(B + p, { headers: t ? { Authorization: 'Bearer ' + t } : {} }); let j = null; try { j = await r.json(); } catch (e) {} return { s: r.status, j }; };
let r = await get('/api/auth/users'); ok('public staff list is gone', r.s === 404 || r.s === 401 || (r.s === 200 && !Array.isArray(r.j)), r.s);
r = await get('/api/branches'); ok('branch list (names only) still available for the login screen', r.s === 200 && Array.isArray(r.j) && !r.j.some(b => b.username || b.pin));
r = await post('/api/auth/login', { username: 'cashier', pin: '1111', branch: 'b1' }); ok('username + PIN works', r.s === 200 && !!r.token && r.role === 'cashier', r.s);
const cash = r.token;
r = await post('/api/auth/login', { username: 'CASHIER', pin: '1111', branch: 'b1' }); ok('username is case-insensitive', r.s === 200);
r = await post('/api/auth/login', { user_id: 3, pin: '1111', branch: 'b1' }); ok('old user_id login is refused', r.s === 400 || r.s === 401, r.s);
r = await post('/api/auth/login', { pin: '1111', branch: 'b1' }); ok('PIN without username refused', r.s === 400, r.s);
r = await post('/api/auth/login', { username: ['cashier'], pin: '1111', branch: 'b1' }); ok('array username refused', r.s === 400, r.s);
r = await post('/api/auth/login', { username: 'cashier', pin: ['1111'], branch: 'b1' }); ok('array PIN refused', r.s === 400, r.s);
r = await post('/api/auth/login', { username: 'cashier', pin: { a: 1 }, branch: 'b1' }); ok('object PIN refused', r.s === 400, r.s);
r = await post('/api/auth/login', { username: 'nobody-here', pin: '1111', branch: 'b1' }); ok('unknown user gets the same generic 401', r.s === 401 && /wrong username or PIN/.test(r.error), r.error);
r = await post('/api/auth/login', { username: "' OR '1'='1", pin: "' OR '1'='1", branch: 'b1' }); ok('SQL text refused', r.s === 401, r.s);
r = await post('/api/auth/login', { username: 'cashier', pin: '1111', branch: 'b3' }); ok('cashier bound to b1 cannot sign in to b3', r.s === 403, r.s);
r = await post('/api/auth/login', { username: 'manager', pin: '2222', branch: 'b1' }); ok('branch manager bound to b3 refused at b1', r.s === 403, r.s);
r = await post('/api/auth/login', { username: 'manager', pin: '2222', branch: 'b3' }); ok('branch manager signs in to his own branch', r.s === 200, r.s); const mgr = r.token;
r = await post('/api/auth/login', { username: 'owner', pin: '2222', branch: 'b1' }); ok('owner signs in to any branch (b1)', r.s === 200, r.s);
r = await post('/api/auth/login', { username: 'owner', pin: '2222', branch: 'b2' }); ok('owner signs in to any branch (b2)', r.s === 200, r.s);
r = await post('/api/auth/login', { username: 'general-manager', pin: '3333', branch: 'b4' }); ok('general manager signs in to any branch', r.s === 200, r.s);
// lockout: 5 wrong PINs on one account, then even the right PIN is refused for a while
for (let i = 1; i <= 4; i++) { r = await post('/api/auth/login', { username: 'cashier', pin: '9999', branch: 'b1' }); ok('wrong PIN #' + i + ' is 401', r.s === 401, r.s); }
r = await post('/api/auth/login', { username: 'cashier', pin: '9999', branch: 'b1' }); ok('5th wrong PIN locks the account (423)', r.s === 423, r.s);
r = await post('/api/auth/login', { username: 'cashier', pin: '1111', branch: 'b1' }); ok('right PIN refused while locked', r.s === 423, r.s);
r = await post('/api/auth/login', { username: 'owner', pin: '2222', branch: 'b1' }); ok('other accounts are not affected by the lock', r.s === 200, r.s);
// branch scoping on the server: manager token sees only his branch, whatever the client sends
const ords = await get('/api/orders?branch=b1', mgr); ok('manager asking for another branch gets his own data or nothing', ords.s === 200 || ords.s === 403, ords.s);
if (Array.isArray(ords.j)) ok('no b1 orders in the b3 manager answer', ords.j.every(o => !o.branch || o.branch === 'b3'), ords.j.length);
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
