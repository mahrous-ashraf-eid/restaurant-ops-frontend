// Customer collections (تحصيل آجل) from the cashier to the accounting ledger.
// A settlement at the till must reach the ledger as a customer receipt, in its own outbox,
// so the debt drops there and the cost app never counts a collection as a sale.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import http from 'node:http';
import { enqueueCollection, pushCollectionsToAccounting } from '../server/fh-acc.js';

function shim() {
  const d = new DatabaseSync(':memory:');
  return { exec: (s) => d.exec(s), prepare: (s) => { const st = d.prepare(s); return { run: (...a) => st.run(...a), all: (...a) => st.all(...a), get: (...a) => st.get(...a) }; } };
}

test('a settlement is queued as a customer receipt and pushed once', async () => {
  const db = shim();
  const seen = [];
  const srv = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
      seen.push({ path: req.url, key: req.headers['x-fh-key'], body: JSON.parse(b) });
      res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true}');
    });
  });
  await new Promise((r) => srv.listen(0, r));
  const url = `http://127.0.0.1:${srv.address().port}`;

  // no key: nothing is sent and nothing is lost
  assert.deepEqual(await pushCollectionsToAccounting({ db, url, key: '' }), { skipped: true, reason: 'no ACC_FEED_KEY' });

  // no customer name: nothing the ledger could post against, so nothing is queued
  assert.equal(enqueueCollection(db, { customer: '   ', amount: 50, method: 'cash', branch: 'b1' }), null);
  assert.equal(enqueueCollection(db, { customer: 'عميل', amount: 0, method: 'cash', branch: 'b1' }), null);

  const id = enqueueCollection(db, { customer: 'أ. محمود الشربيني', amount: 125.555, method: 'vodafone_cash', branch: 'b1', ref: 'settle-7' });
  assert.ok(id && id.startsWith('collect-b1-'));
  enqueueCollection(db, { customer: 'عميل تاني', amount: 40, method: 'cash', branch: 'b2' });

  const r1 = await pushCollectionsToAccounting({ db, url, key: 'k1' });
  assert.equal(r1.results.filter((x) => x.ok).length, 2);
  assert.ok(seen.every((s) => s.path === '/api/events/customer-receipt' && s.key === 'k1'));
  const first = seen.find((s) => s.body.branch === 'b1').body;
  assert.equal(first.customer, 'أ. محمود الشربيني');
  assert.equal(first.amount, 125.56, 'amount is rounded to piastres');
  assert.equal(first.paid_to, 'wallet', 'vodafone cash maps to the wallet account');
  assert.equal(first.source, 'cashier');
  assert.equal(first.ref, 'settle-7');
  assert.match(first.day, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(seen.find((s) => s.body.branch === 'b2').body.paid_to, 'cash');
  // the payload never carries contact data, only the name
  assert.ok(!('phone' in first) && !('address' in first));

  // already sent: a second push sends nothing
  const r2 = await pushCollectionsToAccounting({ db, url, key: 'k1' });
  assert.equal(r2.results.length, 0);
  srv.close();
});

test('a failed push stays queued and retries, and never touches the sale outbox', async () => {
  const db = shim();
  db.exec(`CREATE TABLE fh_events (event_id TEXT PRIMARY KEY, payload TEXT, created_at TEXT DEFAULT (datetime('now','localtime')))`);
  let calls = 0;
  const srv = http.createServer((req, res) => {
    calls++;
    req.resume(); req.on('end', () => { res.writeHead(calls === 1 ? 500 : 200); res.end('{}'); });
  });
  await new Promise((r) => srv.listen(0, r));
  const url = `http://127.0.0.1:${srv.address().port}`;
  enqueueCollection(db, { customer: 'عميل', amount: 10, method: 'cash', branch: 'b1' });
  const r1 = await pushCollectionsToAccounting({ db, url, key: 'k1' });
  assert.equal(r1.results[0].ok, false);
  assert.equal(r1.results[0].error, 'HTTP 500');
  const row = db.prepare('SELECT sent, attempts, next_attempt_at FROM acc_collections').get();
  assert.equal(row.sent, 0, 'a failed collection stays unsent');
  assert.equal(row.attempts, 1);
  assert.ok(row.next_attempt_at, 'a retry time is set');
  // the cost feed must not see collections
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM fh_events').get().n, 0);
  srv.close();
});
