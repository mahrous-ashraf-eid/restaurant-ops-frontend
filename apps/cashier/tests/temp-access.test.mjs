// v2.20: cross-app temp access (وصول مؤقت) — طاقم sends grant/cancel events with X-FH-Key.
// Covers: bad key, bad branch, closed branch, span cap, idempotency, expiry by date, cancel,
// home branch unchanged, no cross-branch leakage of master data, no role escalation, key never logged.
const B = 'http://localhost:' + (process.env.PORT || 4662) + '/api';
const KEY = process.env.FH_SHARED_KEY || 'fh-test-temp-9f3a';
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : (fail++, console.log('FAIL', n, x)); };
const call = async (m, p, tok, body, hdr) => { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}), ...(hdr || {}) }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} return { s: r.status, j, t }; };
const login = async (u, p, b) => (await call('POST', '/auth/login', null, { username: u, password: p, branch: b })).j || {};
const ev = (body, key) => call('POST', '/events/temp-access', null, body, { 'x-fh-key': key === undefined ? KEY : key });
const d = (n) => { const x = new Date(Date.now() + n * 86400000); return x.toISOString().slice(0, 10); };

try {
  const own = (await login('owner', 'demo-owner-123', 'b1')).token;
  ok('owner login', !!own);
  const brs = (await call('GET', '/branches', own)).j.map(b => b.code);
  ok('need >=3 branches', brs.length >= 3, brs.join());
  const [home, host, third] = brs;

  // ---- machine auth ----
  ok('no key rejected', (await ev({ event_id: 'e0', action: 'grant', employee_code: 'E100', branch: host, starts_at: d(0), ends_at: d(30) }, '')).s === 401);
  ok('wrong key rejected', (await ev({ event_id: 'e0b', action: 'grant', employee_code: 'E100', branch: host, starts_at: d(0), ends_at: d(30) }, 'wrong-key-value')).s === 401);
  ok('demo default key rejected', (await ev({ event_id: 'e0c', action: 'grant', employee_code: 'E100', branch: host, starts_at: d(0), ends_at: d(30) }, 'CHANGE_ME')).s === 401);
  ok('unknown branch rejected', (await ev({ event_id: 'e0d', action: 'grant', employee_code: 'E100', branch: 'nowhere', starts_at: d(0), ends_at: d(30) })).s === 400);
  ok('bad action rejected', (await ev({ event_id: 'e0e', action: 'widen', employee_code: 'E100', branch: host, starts_at: d(0), ends_at: d(30) })).s === 400);
  ok('missing employee_code rejected', (await ev({ event_id: 'e0f', action: 'grant', branch: host, starts_at: d(0), ends_at: d(30) })).s === 400);
  ok('ends before starts rejected', (await ev({ event_id: 'e0g', action: 'grant', employee_code: 'E100', branch: host, starts_at: d(10), ends_at: d(2) })).s === 400);
  const long = await ev({ event_id: 'e0h', action: 'grant', employee_code: 'E999', branch: host, starts_at: d(0), ends_at: d(400) });
  ok('v2.27: no built-in cap, 400-day grant accepted (201)', long.s === 201, [long.s, long.j]);

  // ---- users with an employee code ----
  const mkUser = async (name, uname, role, code) => call('POST', '/users', own, { name, role, username: uname, password: 'Temp-pass-12345', allowed_branches: [home], ...(code ? { employee_code: code } : {}) });
  const u1 = await mkUser('موظف معار', 'tmp_loaned', 'manager', 'E100');
  ok('user created with employee code', (u1.s === 200 || u1.s === 201) && u1.j.employee_code === 'E100', u1.s + ' ' + JSON.stringify(u1.j));
  const u2 = await mkUser('موظف بدون كود', 'tmp_plain', 'cashier', null);
  ok('plain user created', u2.s === 200 || u2.s === 201, u2.s);
  ok('duplicate employee code rejected', (await mkUser('مكرر', 'tmp_dup', 'cashier', 'E100')).s === 409);
  ok('bad employee code rejected', (await call('PUT', '/users/' + u2.j.id, own, { employee_code: 'a b/c' })).s === 400);

  // ---- grant + login on the host branch ----
  const g1 = await ev({ event_id: 'evt-grant-1', action: 'grant', employee_code: 'E100', branch: host, starts_at: d(0), ends_at: d(30), loan_id: 'loan-77', demo: true });
  ok('grant accepted', g1.s === 201 && g1.j.users_matched === 1, g1.s + ' ' + g1.t);
  ok('grant idempotent', (await ev({ event_id: 'evt-grant-1', action: 'grant', employee_code: 'E100', branch: host, starts_at: d(0), ends_at: d(30), loan_id: 'loan-77' })).j.dedup === true);
  const list1 = (await call('GET', '/temp-access', own)).j;
  ok('one grant row after duplicate', list1.grants.filter(g => g.event_id === 'evt-grant-1').length === 1);
  ok('grant row links the user name', (list1.grants.find(g => g.event_id === 'evt-grant-1') || {}).user_name === 'موظف معار');

  const L = await login('tmp_loaned', 'Temp-pass-12345', host);
  ok('loaned user can log in on host branch', !!L.token, JSON.stringify(L));
  ok('login flags the temp branch', L.on_temp_branch === true && (L.temp_branches || []).includes(host));
  ok('home branch still listed as allowed', JSON.stringify(L.allowed_branches) === JSON.stringify([home]));
  const tok = L.token;
  ok('third branch still refused', (await login('tmp_loaned', 'Temp-pass-12345', third)).error !== undefined);

  // ---- no leakage: master data + reports stay on the home branch ----
  const cust = await call('POST', '/customers', own, { name: 'عميل الفرع المستضيف', phone: '01000000077', branches: [host] });
  ok('host-branch customer created', cust.s === 201, cust.s);
  const myCust = (await call('GET', '/customers', tok)).j || [];
  ok('loaned user does NOT see host-branch customer', !myCust.some(c => c.id === cust.j.id));
  const sup = await call('POST', '/suppliers', own, { name: 'مورد الفرع المستضيف', branches: [host] });
  ok('host-branch supplier created', sup.s === 201, sup.s);
  ok('loaned user does NOT see host-branch supplier', !((await call('GET', '/suppliers', tok)).j || []).some(x => x.id === sup.j.id));
  ok('branch override to host refused on money routes', (await call('GET', '/reports/summary?branch=' + host, tok)).s === 403);
  ok('branch override to host refused on customers', (await call('GET', '/customers?branch=' + host, tok)).s === 403);

  // ---- no role escalation ----
  ok('loaned manager cannot list users', (await call('GET', '/users', tok)).s === 403);
  ok('loaned manager cannot widen own branches', (await call('PUT', '/users/' + u1.j.id, tok, { allowed_branches: [home, host, third] })).s === 403);
  ok('loaned manager cannot read temp-access', (await call('GET', '/temp-access', tok)).s === 403);
  ok('cashier cannot read temp-access', (await call('GET', '/temp-access', (await login('tmp_plain', 'Temp-pass-12345', home)).token)).s === 403);

  // ---- expiry by date ----
  ok('expired grant accepted as history', (await ev({ event_id: 'evt-grant-old', action: 'grant', employee_code: 'E100', branch: third, starts_at: d(-40), ends_at: d(-10), loan_id: 'loan-old' })).s === 201);
  ok('expired grant gives no access', (await login('tmp_loaned', 'Temp-pass-12345', third)).error !== undefined);
  ok('future grant gives no access', (await ev({ event_id: 'evt-grant-future', action: 'grant', employee_code: 'E100', branch: third, starts_at: d(5), ends_at: d(20), loan_id: 'loan-future' })).s === 201 && (await login('tmp_loaned', 'Temp-pass-12345', third)).error !== undefined);

  // ---- cancel ----
  const c1 = await ev({ event_id: 'evt-cancel-1', action: 'cancel', employee_code: 'E100', branch: host, loan_id: 'loan-77' });
  ok('cancel accepted', c1.s === 200 && c1.j.cancelled === 1, c1.s + ' ' + c1.t);
  ok('cancel idempotent (no double count)', (await ev({ event_id: 'evt-cancel-1', action: 'cancel', employee_code: 'E100', branch: host, loan_id: 'loan-77' })).j.cancelled === 0);
  ok('host branch access revoked after cancel', (await login('tmp_loaned', 'Temp-pass-12345', host)).error !== undefined);
  ok('home branch still works after cancel', !!(await login('tmp_loaned', 'Temp-pass-12345', home)).token);
  const uAfter = ((await call('GET', '/users', own)).j || []).find(u => u.id === u1.j.id);
  ok('home branch binding unchanged', JSON.stringify(JSON.parse(uAfter.allowed_branches)) === JSON.stringify([home]), uAfter.allowed_branches);
  ok('cancelled grant marked cancelled', ((await call('GET', '/temp-access', own)).j.grants.find(g => g.event_id === 'evt-grant-1') || {}).status === 'cancelled');

  // ---- the key never lands in the audit log ----
  const audit = (await call('GET', '/audit', own)).j || [];
  const flat = JSON.stringify(audit);
  ok('audit has the grant event', flat.includes('temp_access.grant'));
  ok('key never written to the audit log', !flat.includes(KEY) && !flat.includes('wrong-key-value'));
  ok('grant audit has no key field', !/fh[-_]?key/i.test(flat));
} catch (e) { fail++; console.log('ERR', e); }
console.log(`temp-access: ${pass} ناجح, ${fail} فاشل`);
process.exit(fail ? 1 : 0);
