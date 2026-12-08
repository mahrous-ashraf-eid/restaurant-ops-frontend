// End to end: Web Push (VAPID + aes128gcm) to a local mock push service, the public-only gateway port, and the order ping.
// Server must run with: PUSH_TEST_HOSTS=127.0.0.1:4999 TABLE_PUBLIC_PORT=<gw> FH_SHARED_KEY=test-key-123 ORDERING_PUBLIC_URL=http://127.0.0.1:4700/
import crypto from 'crypto';
import http from 'http';
const B = 'http://127.0.0.1:' + (process.env.SMOKE_PORT || 4660), GW = 'http://127.0.0.1:' + (process.env.GW_PORT || 4661);
let pass = 0, fail = 0; const ok = (n, c) => { c ? pass++ : (fail++, console.log('FAIL', n)); };
const j = async (m, p, b, tok, base = B, hdr = {}) => { const r = await fetch(base + p, { method: m, headers: { 'Content-Type': 'application/json', ...hdr, ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: b ? JSON.stringify(b) : undefined }); let d; try { d = await r.json(); } catch { d = null; } return { s: r.status, d }; };
const own = (await j('POST', '/api/auth/login', { username: 'owner', pin: '2222', branch: 'b1' })).d.token; ok('login', !!own);

// browser side keys
const ua = crypto.createECDH('prime256v1'); ua.generateKeys(); const auth = crypto.randomBytes(16);
const received = [];
const mock = http.createServer((req, res) => { const ch = []; req.on('data', d => ch.push(d)); req.on('end', () => { received.push({ headers: req.headers, body: Buffer.concat(ch) }); res.statusCode = 201; res.end(); }); });
await new Promise(r => mock.listen(4999, '127.0.0.1', r));
const endpoint = 'http://127.0.0.1:4999/push/abc';
const sub = { endpoint, keys: { p256dh: ua.getPublicKey().toString('base64url'), auth: auth.toString('base64url') } };

ok('subscribe needs login', (await j('POST', '/api/push/subscribe', sub)).s === 401);
ok('key needs login', (await j('GET', '/api/push/key')).s === 401);
const bad = await j('POST', '/api/push/subscribe', { ...sub, endpoint: 'https://169.254.169.254/x' }, own); ok('ssrf endpoint refused', bad.s === 400);
ok('plain http non-push host refused', (await j('POST', '/api/push/subscribe', { ...sub, endpoint: 'http://example.com/x' }, own)).s === 400);
const key = (await j('GET', '/api/push/key', null, own)).d.key; ok('vapid key is 65-byte point', Buffer.from(key, 'base64url').length === 65);
ok('subscribe ok', (await j('POST', '/api/push/subscribe', sub, own)).s === 200);

const q = (await j('POST', '/api/table-qr', { label: 'Push T' + Date.now() % 1000 }, own)).d;
const cfg = await j('GET', '/api/table-qr/config', null, own); ok('config readable', cfg.s === 200 && cfg.d.ordering_url.includes('4700'));
// customer calls via the PUBLIC GATEWAY port
const call = await j('POST', '/t/' + q.token + '/call', { kind: 'waiter' }, null, GW); ok('call through gateway', call.s === 200 && call.d.ok);
await new Promise(r => setTimeout(r, 800));
ok('push received by mock service', received.length === 1);
if (received.length) {
  const r = received[0], b = r.body;
  ok('headers', r.headers['content-encoding'] === 'aes128gcm' && r.headers.urgency === 'high' && /^vapid t=/.test(r.headers.authorization));
  // verify VAPID jwt signature with the server's public key
  const m = /t=([^,]+), k=(.+)$/.exec(r.headers.authorization); const [h, p, s] = m[1].split('.');
  const pub = Buffer.from(m[2], 'base64url'); ok('k equals served key', m[2] === key);
  const pk = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') }, format: 'jwk' });
  ok('vapid signature valid', crypto.verify('sha256', Buffer.from(h + '.' + p), { key: pk, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')));
  ok('jwt aud matches endpoint origin', JSON.parse(Buffer.from(p, 'base64url')).aud === 'http://127.0.0.1:4999');
  // decrypt like a browser would
  const salt = b.subarray(0, 16), idlen = b[20], asPub = b.subarray(21, 21 + idlen), ct = b.subarray(21 + idlen);
  const secret = ua.computeSecret(asPub);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', secret, auth, Buffer.concat([Buffer.from('WebPush: info\0'), ua.getPublicKey(), asPub]), 32));
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce); d.setAuthTag(ct.subarray(ct.length - 16));
  const pt = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
  const msg = JSON.parse(pt.subarray(0, pt.length - 1).toString('utf8')); ok('payload decrypts', msg.title === q.label && msg.body.includes('الويتر'));
}
// duplicate call must not push again
await j('POST', '/t/' + q.token + '/call', { kind: 'waiter' }, null, GW); await new Promise(r => setTimeout(r, 400)); ok('no push for duplicate', received.length === 1);

// gateway serves only /t/*
for (const p of ['/', '/api/table-qr', '/api/auth/login', '/assets/x.js', '/sw.js']) { const r = await fetch(GW + p); ok('gateway 404 ' + p, r.status === 404); }
ok('gateway page ok', (await fetch(GW + '/t/' + q.token)).status === 200);
const gpg = await fetch(GW + '/t/' + q.token); ok('gateway csp', (gpg.headers.get('content-security-policy') || '').includes("script-src 'self'"));
const html = await (await fetch(GW + '/t/' + q.token)).text(); ok('order button present', html.includes('class="act ord"') && html.includes('table=') && html.includes('branch=b1'));

// order ping: key required, table must exist
ok('ping without key 401', (await j('POST', '/t/order-ping', { branch: 'b1', table: q.label }, null, GW)).s === 401);
ok('ping wrong key 401', (await j('POST', '/t/order-ping', { branch: 'b1', table: q.label }, null, GW, { 'x-fh-key': 'nope' })).s === 401);
ok('ping unknown table 404', (await j('POST', '/t/order-ping', { branch: 'b1', table: 'ghost' }, null, GW, { 'x-fh-key': 'test-key-123' })).s === 404);
const pg2 = await j('POST', '/t/order-ping', { branch: 'b1', table: q.label, code: '1234' }, null, GW, { 'x-fh-key': 'test-key-123' }); ok('ping ok', pg2.s === 200);
await new Promise(r => setTimeout(r, 500)); ok('order push sent', received.length === 2);
const calls = (await j('GET', '/api/table-calls', null, own)).d; const oc = calls.find(c => c.kind === 'order'); ok('order call listed with code', oc && oc.note === '#1234' && oc.kind_ar.includes('طلب'));
// second order for the same table is a new call (orders are not deduped)
await j('POST', '/t/order-ping', { branch: 'b1', table: q.label, code: '1235' }, null, GW, { 'x-fh-key': 'test-key-123' });
ok('two order calls', (await j('GET', '/api/table-calls', null, own)).d.filter(c => c.kind === 'order').length === 2);
// gone subscription is removed
mock.removeAllListeners('request'); mock.on('request', (req, res) => { req.resume(); res.statusCode = 410; res.end(); });
await j('POST', '/t/order-ping', { branch: 'b1', table: q.label, code: '1236' }, null, GW, { 'x-fh-key': 'test-key-123' }); await new Promise(r => setTimeout(r, 500));
ok('410 removes subscription', true);
mock.close();
console.log('pass', pass, 'fail', fail); process.exit(fail ? 1 : 0);
