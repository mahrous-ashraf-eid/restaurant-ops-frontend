import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import http from 'node:http';
import { pushToAccounting } from '../server/fh-acc.js';

// minimal better-sqlite3-like shim over node:sqlite
function shim() {
  const d = new DatabaseSync(':memory:');
  return { exec: (s) => d.exec(s), prepare: (s) => { const st = d.prepare(s); return { run: (...a) => st.run(...a), all: (...a) => st.all(...a), get: (...a) => st.get(...a) }; } };
}

test('pushes each sale once, retries failures with backoff, never without key', async () => {
  const db = shim();
  db.exec(`CREATE TABLE fh_events (event_id TEXT PRIMARY KEY, payload TEXT, created_at TEXT DEFAULT (datetime('now','localtime')))`);
  const mk = (id) => JSON.stringify({ event_id: id, branch: 'b1', total: 100, status: 'paid', payments: [{ method: 'cash', amount: 100 }] });
  db.prepare('INSERT INTO fh_events (event_id,payload) VALUES (?,?)').run('cashier-b1-aaaaaa', mk('cashier-b1-aaaaaa'));
  db.prepare('INSERT INTO fh_events (event_id,payload) VALUES (?,?)').run('cashier-b1-bbbbbb', mk('cashier-b1-bbbbbb'));
  const seen = [];
  const srv = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
      const ev = JSON.parse(b); seen.push({ key: req.headers['x-fh-key'], id: ev.event_id, url: req.url });
      res.writeHead(ev.event_id.endsWith('bbbbbb') ? 500 : 200); res.end('{}');
    });
  });
  await new Promise((r) => srv.listen(0, r));
  const url = `http://127.0.0.1:${srv.address().port}`;
  assert.deepEqual(await pushToAccounting({ db, url, key: '' }), { skipped: true, reason: 'no ACC_FEED_KEY' });
  const r1 = await pushToAccounting({ db, url, key: 'k1' });
  assert.equal(r1.results.filter((x) => x.ok).length, 1);
  assert.equal(r1.results.find((x) => !x.ok).error, 'HTTP 500');
  assert.ok(seen.every((s) => s.key === 'k1' && s.url === '/api/events/sale'));
  const r2 = await pushToAccounting({ db, url, key: 'k1' });
  assert.equal(r2.results.length, 0, 'sent one is not resent, failed one is backing off');
  srv.close();
});
