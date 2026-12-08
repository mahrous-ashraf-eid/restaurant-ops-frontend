// Owner app: download a backup, restore it, and check the app still answers. Needs the server running (see run-with-server.mjs).
const B = 'http://localhost:' + (process.env.PORT || 8095);
const lg = await fetch(B + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'owner', password: process.env.OWNER_PASSWORD || 'Owner-pass-12345' }) });
const ck = (lg.headers.get('set-cookie') || '').split(';')[0];
const dl = await fetch(B + '/api/backup', { headers: { cookie: ck } }); const file = Buffer.from(await dl.arrayBuffer());
const rs = await fetch(B + '/api/backup/restore', { method: 'POST', headers: { cookie: ck, 'content-type': 'application/octet-stream' }, body: file });
const alive = await fetch(B + '/api/me', { headers: { cookie: ck } }).catch(() => null);
console.log(JSON.stringify({ login: lg.status, download: dl.status, bytes: file.length, restore: rs.status, aliveAfter: alive ? alive.status : 'down' }));
process.exit(dl.status === 200 && rs.status === 200 ? 0 : 1);
