// owner-app traceability feed tests (rig). Key under test: FH_FEED_KEY on the server.
const BASE = 'http://127.0.0.1:4601';
const FEED_KEY = 'CHANGE_ME_FEED';
let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { if (ok) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name, String(extra).slice(0, 160)); } };
const get = (p, key) => fetch(BASE + p, { headers: key ? { 'X-FH-Key': key } : {} });

// pick a real receipt + event from the rig via a manager session
const login = await (await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'cashier', pin: '2222', branch: 'b1' }) })).json();
const H = { Authorization: 'Bearer ' + login.token };
const orders = await (await fetch(BASE + '/api/orders?limit=1', { headers: H })).json();
const o = orders[0];

let r = await get(`/api/fh-feed/order/${o.receipt_no}`);
check('no key -> 401', r.status === 401, r.status);
r = await get(`/api/fh-feed/order/${o.receipt_no}`, 'wrong-key');
check('wrong key -> 401', r.status === 401, r.status);
r = await get(`/api/fh-feed/order/${o.receipt_no}`, 'CHANGE_ME');
check('cost-app shared key does NOT open the feed', r.status === 401, r.status);
r = await get(`/api/fh-feed/order/${o.receipt_no}`, FEED_KEY);
const good = r.status === 200 ? await r.json() : null;
check('feed key -> 200 + found', r.status === 200 && good?.found === true && good?.source === 'cashier', r.status);
check('receipt matches source record', good?.order?.receipt_no === o.receipt_no && good?.order?.id === o.id, JSON.stringify(good?.order?.receipt_no));
check('items + payments present', Array.isArray(good?.order?.items) && good.order.items.length > 0 && Array.isArray(good?.order?.payments), '');
const flat = JSON.stringify(good);
check('no customer phone/address in feed', !/customer_phone|delivery_phone|delivery_address/.test(flat), flat.match(/customer_phone|delivery_phone|delivery_address/));
r = await get('/api/fh-feed/order/NOPE-999999', FEED_KEY);
check('unknown receipt -> 404', r.status === 404, r.status);

const evs = await (await fetch(BASE + '/api/fh-events?limit=1', { headers: H })).json().catch(() => []);
const ev = Array.isArray(evs) ? evs[0] : (evs?.recent?.[0] || evs?.events?.[0]);
if (ev) {
  r = await get(`/api/fh-feed/event/${ev.event_id}`, FEED_KEY);
  const eg = r.status === 200 ? await r.json() : null;
  check('event endpoint -> payload + outbox state', r.status === 200 && eg?.event?.event_id === ev.event_id && eg?.event?.payload?.order_id, r.status);
} else check('event endpoint -> payload + outbox state', false, 'no events on rig');
r = await get('/api/fh-feed/event/nope', FEED_KEY);
check('unknown event -> 404', r.status === 404, r.status);
r = await get(`/api/fh-feed/event/${ev?.event_id || 'x'}`);
check('event without key -> 401', r.status === 401, r.status);

// no auth regression: session routes still work, feed gives nothing to a browser session
r = await fetch(BASE + '/api/orders?limit=1', { headers: H });
check('session API still fine', r.status === 200, r.status);
r = await fetch(BASE + `/api/fh-feed/order/${o.receipt_no}`, { headers: H });
check('session token alone does NOT open the feed', r.status === 401, r.status);

console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
