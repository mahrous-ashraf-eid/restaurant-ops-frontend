// Warehouse receipt -> accounting ledger purchase event. Spawns the warehouse against a stub ledger.
const test = require('node:test'), assert = require('node:assert/strict');
const { spawn } = require('child_process'), http = require('http'), fs = require('fs'), path = require('path'), os = require('os');

test('a receipt queues one purchase event, sends it with the key, and a repeat adds nothing', async () => {
  const got = [];
  const stub = http.createServer((req, res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { got.push({ url: req.url, key: req.headers['x-fh-key'], body: JSON.parse(b) }); res.writeHead(200); res.end('{"ok":true}'); }); });
  await new Promise((r) => stub.listen(0, r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whacc-')), PORT = 3600 + Math.floor(Math.random() * 300), B = 'http://localhost:' + PORT;
  const srv = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), stdio: 'ignore', env: { ...process.env, PORT, WH_DB: path.join(dir, 'w.db'), WH_PW_OWNER: 'Owner12345', WH_PW_AMIN: 'Amin12345', WH_PW_WORKER1: 'Worker12345', WH_PW_AUDITOR: 'Audit12345', ACC_URL: 'http://127.0.0.1:' + stub.address().port, ACC_FEED_KEY: 'acc-test-key' } });
  try {
    for (let i = 0; i < 50; i++) { try { await fetch(B + '/api/health'); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
    const h = { 'content-type': 'application/json', 'x-requested-with': 'warehouse-app' };
    const lg = await fetch(B + '/api/login', { method: 'POST', headers: h, body: JSON.stringify({ username: 'amin', password: 'Amin12345' }) });
    const cookie = (lg.headers.get('set-cookie') || '').split(';')[0];
    const rec = () => fetch(B + '/api/receive', { method: 'POST', headers: { ...h, cookie }, body: JSON.stringify({ item_id: 4, qty: 10, unit_cost: 33, idem: 'acc-recv-0001' }) }).then((r) => r.json());
    const a = await rec(); assert.ok(a.ok);
    const b = await rec(); assert.equal(b.duplicate, 1);
    for (let i = 0; i < 40 && !got.length; i++) await new Promise((r) => setTimeout(r, 100));
    assert.equal(got.length, 1, 'exactly one purchase event for one receipt');
    assert.equal(got[0].url, '/api/events/purchase');
    assert.equal(got[0].key, 'acc-test-key');
    assert.equal(got[0].body.total, 330);
    assert.equal(got[0].body.paid_from, 'vendor');
    assert.equal(got[0].body.vat, false);
    assert.match(got[0].body.event_id, /^wh-in-\d+$/);
  } finally { srv.kill('SIGKILL'); stub.close(); }
});
