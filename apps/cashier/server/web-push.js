// Minimal Web Push (RFC 8030 + VAPID RFC 8292 + message encryption RFC 8291) using only node:crypto.
// No third-party package, no account: the VAPID key pair is made on this machine and kept in the database.
// Browsers deliver the message through their own push service (Google/Mozilla/Apple/Microsoft), which needs internet.
import crypto from 'crypto';

const b64u = (buf) => Buffer.from(buf).toString('base64url');
const unb64u = (s) => Buffer.from(String(s), 'base64url');

// Only the browsers' real push services are accepted, so a staff login cannot make the server call arbitrary addresses (SSRF).
const HOST_OK = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^[a-z0-9-]+\.notify\.windows\.com$/, /^([a-z0-9-]+\.)?push\.apple\.com$/, /^web\.push\.apple\.com$/];
export function endpointAllowed(endpoint) {
  let u; try { u = new URL(endpoint); } catch { return false; }
  const extra = (process.env.PUSH_TEST_HOSTS || '').split(',').map(s => s.trim()).filter(Boolean); // tests only: "127.0.0.1:4999"
  if (extra.includes(u.host)) return true;
  return u.protocol === 'https:' && !u.port && HOST_OK.some(r => r.test(u.hostname)) && endpoint.length <= 600;
}

export function initPush(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS push_kv (k TEXT PRIMARY KEY, v TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS push_subs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      endpoint TEXT NOT NULL UNIQUE,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      branch TEXT,
      user_name TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
  `);
  let row = db.prepare("SELECT v FROM push_kv WHERE k = 'vapid'").get();
  if (!row) {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const pubRaw = publicKey.export({ format: 'jwk' });
    const pub = Buffer.concat([Buffer.from([4]), unb64u(pubRaw.x), unb64u(pubRaw.y)]);
    const v = JSON.stringify({ pub: b64u(pub), priv: privateKey.export({ format: 'pem', type: 'pkcs8' }) });
    db.prepare("INSERT INTO push_kv (k, v) VALUES ('vapid', ?)").run(v);
    row = { v };
  }
  const k = JSON.parse(row.v);
  return { publicKey: k.pub, privateKey: crypto.createPrivateKey(k.priv) };
}

function vapidHeader(vapid, endpoint, subject) {
  const aud = new URL(endpoint).origin;
  const head = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const body = b64u(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject }));
  const sig = crypto.sign('sha256', Buffer.from(`${head}.${body}`), { key: vapid.privateKey, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${vapid.publicKey}`;
}

// RFC 8291 aes128gcm, one record.
export function encryptPayload(sub, payload) {
  const uaPub = unb64u(sub.p256dh), auth = unb64u(sub.auth);
  if (uaPub.length !== 65 || uaPub[0] !== 4 || auth.length < 16) throw new Error('bad subscription keys');
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  const asPub = ecdh.getPublicKey();
  const secret = ecdh.computeSecret(uaPub);
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPub, asPub]);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', secret, auth, keyInfo, 32));
  const salt = crypto.randomBytes(16);
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const c = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const data = Buffer.concat([c.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPub.length]), asPub, data]);
}

export async function sendPush(vapid, sub, payloadObj, { subject = 'mailto:admin@example.invalid', ttl = 3600 } = {}) {
  if (!endpointAllowed(sub.endpoint)) return { ok: false, status: 0, gone: true };
  const body = encryptPayload(sub, JSON.stringify(payloadObj));
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetch(sub.endpoint, {
      method: 'POST', body, signal: ctl.signal, redirect: 'error',
      headers: { 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: String(ttl), Urgency: 'high', Authorization: vapidHeader(vapid, sub.endpoint, subject) },
    });
    return { ok: r.status >= 200 && r.status < 300, status: r.status, gone: r.status === 404 || r.status === 410 };
  } catch { return { ok: false, status: 0, gone: false }; } finally { clearTimeout(t); }
}

export function mountPush(app, db, vapid) {
  app.get('/api/push/key', (req, res) => res.json({ key: vapid.publicKey }));
  app.post('/api/push/subscribe', (req, res) => {
    const b = req.body || {};
    const endpoint = String(b.endpoint || ''), p256dh = String(b.keys?.p256dh || ''), auth = String(b.keys?.auth || '');
    if (!endpointAllowed(endpoint) || !/^[A-Za-z0-9_-]{80,100}$/.test(p256dh) || !/^[A-Za-z0-9_-]{16,32}$/.test(auth)) return res.status(400).json({ error: 'bad subscription' });
    const n = db.prepare('SELECT count(*) c FROM push_subs WHERE branch = ?').get(req.user.branch).c;
    if (n >= 60) return res.status(400).json({ error: 'too many devices' });
    db.prepare(`INSERT INTO push_subs (endpoint, p256dh, auth, branch, user_name) VALUES (?,?,?,?,?)
      ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, branch = excluded.branch, user_name = excluded.user_name`)
      .run(endpoint, p256dh, auth, req.user.branch, req.user.name || null);
    res.json({ ok: true });
  });
  app.post('/api/push/unsubscribe', (req, res) => {
    db.prepare('DELETE FROM push_subs WHERE endpoint = ? AND branch = ?').run(String(req.body?.endpoint || ''), req.user.branch);
    res.json({ ok: true });
  });
}

// fire and forget: never lets a push problem break the customer's request
export function notifyBranch(db, vapid, branch, payload) {
  const subs = db.prepare('SELECT * FROM push_subs WHERE branch = ?').all(branch);
  for (const s of subs) {
    sendPush(vapid, s, payload).then((r) => { if (r.gone) db.prepare('DELETE FROM push_subs WHERE id = ?').run(s.id); }).catch(() => { });
  }
  return subs.length;
}
