// smoke-test.mjs — end-to-end API flow check against a RUNNING disposable instance.
// Never run against the live 4600 demo: it writes orders and closes shifts.
// Usage: copy data/demo.db{,-wal,-shm} to a temp dir, then
//   PORT=4601 DB_PATH=/tmp/x/test.db node server/index.js &
//   SMOKE_PORT=4601 node scripts/smoke-test.mjs
const PORT = process.env.SMOKE_PORT || 4601;
const B = `http://127.0.0.1:${PORT}/api`;
let passed = 0, failed = 0;
const ok = (name, cond, extra = '') => { cond ? passed++ : failed++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  (' + extra + ')' : ''}`); };
const j = (r) => r.json().catch(() => ({}));
const post = (p, body, tok) => fetch(B + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: `Bearer ${tok}` } : {}) }, body: JSON.stringify(body || {}) }).then(j);
const get = (p, tok) => fetch(B + p, { headers: tok ? { Authorization: `Bearer ${tok}` } : {} }).then(j);

const unauth = await get('/home/summary');
ok('unauthenticated request rejected', unauth.error === 'login required');

const bad = await post('/auth/login', { username: 'manager', pin: '9999', branch: 'b1' });
ok('wrong PIN rejected', !!bad.error);

// login is IP-rate-limited (10/min by design); retry once past the window
const login = async (creds) => {
  let r = await post('/auth/login', creds);
  if (!r.token && /rate|كثير|many|limit/i.test(r.error || '')) { await new Promise((s) => setTimeout(s, 61000)); r = await post('/auth/login', creds); }
  return r.token;
};
const cashier = await login({ username: 'cashier', pin: '1111', branch: 'b1' });
const owner = await login({ username: 'owner', pin: '2222', branch: 'b1' });
ok('cashier + owner login', !!cashier && !!owner);

let shift = await get('/shifts/current', cashier);
if (shift?.status !== 'open') {
  await post('/shifts/open', { cashier_name: 'smoke test', opening_cash: 1000 }, cashier);
  shift = await get('/shifts/current', cashier);
}
ok('open shift found', shift?.status === 'open', `shift ${shift?.id}`);

const prods = await get('/products?branch=b1', cashier);
const pid = prods[0]?.id;
ok('products listed', !!pid);

const created = await post('/orders', { table_id: 1, items: [{ product_id: pid, qty: 2 }] }, cashier);
const oid = created.id;
ok('order created', !!oid && created.total > 0, `order ${oid} total ${created.total}`);

const neg = await post('/orders', { table_id: 1, items: [{ product_id: pid, qty: -5 }] }, cashier);
ok('negative qty rejected', !!neg.error);

const kit = await post(`/orders/${oid}/kitchen-done`, {}, cashier);
ok('kitchen done', !kit.error);

const detail = await get(`/orders/${oid}`, cashier);
ok('VAT math correct', Math.abs(detail.vat_amount - Math.round(detail.total * 14 / 114 * 100) / 100) < 0.02, `vat ${detail.vat_amount}`);

const under = await post(`/orders/${oid}/pay`, { payments: [{ method: 'cash', amount: 1 }] }, cashier);
ok('underpayment rejected', /insufficient/.test(under.error || ''));

const pay = await post(`/orders/${oid}/pay`, { payments: [{ method: 'cash', amount: detail.total }] }, cashier);
ok('payment settles order', pay.status === 'paid', pay.receipt_no);

const dbl = await post(`/orders/${oid}/pay`, { payments: [{ method: 'cash', amount: detail.total }] }, cashier);
ok('double payment rejected', !!dbl.error);

const held = await post('/orders', { table_id: 2, items: [{ product_id: pid, qty: 1 }] }, cashier);
const voidAsCashier = await post(`/orders/${held.id}/void`, { reason: 'smoke' }, cashier);
ok('cashier void blocked (manager gate)', !!voidAsCashier.error);
const voidAsOwner = await post(`/orders/${held.id}/void`, { reason: 'smoke test cleanup' }, owner);
ok('owner void allowed', !voidAsOwner.error);

const settings = await get('/settings', cashier);
ok('cashier settings are whitelisted (no secrets)', !('fh_shared_key' in settings) && !('api_key' in settings));

const restore = await post('/backup/restore', {}, cashier);
ok('cashier restore blocked', /owner/.test(restore.error || ''));

const summary = await get('/home/summary', cashier);
ok('home summary loads', typeof summary === 'object' && !summary.error);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
