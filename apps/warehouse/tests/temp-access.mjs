// v2.13 temporary access (إعارة مؤقتة): an employee code gets a host warehouse for a window only.
// Run: TEMP_ACCESS_KEY=<16+ chars> node tests/run-with-server.mjs --port 4691 --env WH_DB=<fresh.db> \
//      --env WH_PW_OWNER=Owner-pass-12345 --env TEMP_ACCESS_KEY=Temp-key-0123456789 --server server.js \
//      --test tests/temp-access.mjs
const B = 'http://127.0.0.1:' + (process.env.PORT || 4691);
const KEY = process.env.TEMP_ACCESS_KEY || 'Temp-key-0123456789';
async function call(m, p, b, ck, extra) { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', 'x-requested-with': 'warehouse-app', ...(ck ? { cookie: ck } : {}), ...(extra || {}) }, body: m === 'GET' ? undefined : JSON.stringify(b || {}) }); return { s: r.status, ck: (r.headers.get('set-cookie') || '').split(';')[0], j: await r.json().catch(() => null) }; }
let bad = 0; const t = (n, ok, x) => { if (!ok) bad++; console.log(ok ? 'PASS' : 'FAIL', n, ok ? '' : JSON.stringify(x)); };
const lg = async (u, p) => { const x = await call('POST', '/api/login', { username: u, password: p }); if (x.j && x.j.must_change) { await call('POST', '/api/password', { old: p, new: p + 'x9' }, x.ck); return (await call('POST', '/api/login', { username: u, password: p + 'x9' })).ck; } return x.ck; };
const local = off => new Date(Date.now() + 2 * 3600e3 + off).toISOString().slice(0, 19); // EET
const grant = (b, k) => call('POST', '/api/events/temp-access', b, null, k === null ? {} : { 'x-fh-key': k || KEY });
(async () => {
  const O = await lg('owner', 'Owner-pass-12345');
  const me = await call('GET', '/api/me', null, O); t('owner login', me.s === 200 && me.j.all_branches, me);
  const br = (await call('GET', '/api/branches', null, O)).j; const id = s => (br.find(x => x.slug === s) || {}).id;
  const items = (await call('GET', '/api/items', null, O)).j; const dry = items.find(i => !i.perishable) || items[0];
  let r = await call('POST', '/api/users', { username: 'ta-b1', name: 'أمين معار', role: 'storekeeper', branch: 'b1', password: 'Store-pass-1234', employee_code: 'emp-100' }, O); t('storekeeper with employee code', r.s === 200, r);
  const T = await lg('ta-b1', 'Store-pass-1234');
  let mm = (await call('GET', '/api/me', null, T)).j;
  t('/api/me carries the employee code (normalised)', mm.employee_code === 'EMP-100', mm);
  t('no temporary access yet', Array.isArray(mm.temp_whs) && mm.temp_whs.length === 0, mm.temp_whs);
  // key gate
  r = await grant({ event_id: 'ta-1', employee_code: 'EMP-100', wh: 'b3', ends_at: local(7 * 86400e3) }, null); t('no key refused 401', r.s === 401, r);
  r = await grant({ event_id: 'ta-1', employee_code: 'EMP-100', wh: 'b3', ends_at: local(7 * 86400e3) }, 'wrong-key-aaaaaaaaaaaa'); t('wrong key refused 401', r.s === 401, r);
  // grant
  r = await grant({ event_id: 'ta-1', employee_code: 'EMP-100', wh: 'b3', starts_at: local(-3600e3), ends_at: local(7 * 86400e3), loan_id: 'L-1', source: 'taqum' });
  t('grant accepted', r.s === 200 && r.j.ok === 1 && r.j.wh === id('b3'), r);
  mm = (await call('GET', '/api/me', null, T)).j;
  t('/api/me shows the host warehouse', (mm.temp_whs || []).some(x => x.id === id('b3')), mm.temp_whs);
  const stockAt = async wh => (await call('GET', '/api/stock?wh=' + wh, null, O)).j.items.reduce((a, x) => a + x.qty, 0);
  const beforeM = await stockAt(id('b3'));
  r = await call('POST', '/api/receive', { item_id: dry.id, qty: 4, unit_cost: 10, wh: id('b3'), idem: 'ta-rcv-0001' }, T);
  t('write on the granted warehouse accepted', r.s === 200, r);
  t('the write landed in the host warehouse', (await stockAt(id('b3'))) === beforeM + 4, [beforeM, await stockAt(id('b3'))]);
  // duplicate event is ignored, not applied twice
  r = await grant({ event_id: 'ta-1', employee_code: 'EMP-100', wh: 'b3', starts_at: local(-3600e3), ends_at: local(7 * 86400e3) });
  t('duplicate event_id ignored', r.s === 200 && r.j.duplicate === 1, r);
  // a warehouse nobody granted is still refused
  r = await call('POST', '/api/receive', { item_id: dry.id, qty: 1, unit_cost: 10, wh: id('central') || id('b1'), idem: 'ta-rcv-0002' }, T);
  t('a warehouse outside own+granted still refused 403', id('central') ? (r.s === 403 && r.j.code === 'foreign_branch') : r.s === 200, r);
  // v2.20: no built-in cap (owner decision); optional limit is tested in temp-access-limit.mjs
  r = await grant({ event_id: 'ta-2', employee_code: 'EMP-777', wh: 'b3', starts_at: local(0), ends_at: local(400 * 86400e3) });
  t('v2.20: 400-day grant accepted (no cap)', r.s === 200 && r.j.ok === 1, r);
  // expired grant gives nothing
  r = await grant({ event_id: 'ta-3', employee_code: 'EMP-100', wh: 'b3', starts_at: local(-10 * 86400e3), ends_at: local(-9 * 86400e3) });
  t('expired grant accepted as history', r.s === 200, r);
  mm = (await call('GET', '/api/me', null, T)).j;
  t('expired grant does not appear', (mm.temp_whs || []).length === 1, mm.temp_whs);
  // cancel takes effect immediately
  r = await grant({ event_id: 'ta-4', action: 'cancel', employee_code: 'EMP-100', loan_id: 'L-1' });
  t('cancel accepted', r.s === 200 && r.j.canceled >= 1, r);
  mm = (await call('GET', '/api/me', null, T)).j;
  t('cancel clears the host warehouse', (mm.temp_whs || []).length === 0, mm.temp_whs);
  r = await call('POST', '/api/receive', { item_id: dry.id, qty: 1, unit_cost: 10, wh: id('b3'), idem: 'ta-rcv-0003' }, T);
  t('write refused again after cancel (403)', r.s === 403 && r.j.code === 'foreign_branch', r);
  t('owner is never limited', (await call('POST', '/api/receive', { item_id: dry.id, qty: 1, unit_cost: 10, wh: id('b3'), idem: 'ta-rcv-0004' }, O)).s === 200);
  console.log(bad ? 'FAILURES ' + bad : 'ALL PASS');
  process.exit(bad ? 1 : 0);
})();
