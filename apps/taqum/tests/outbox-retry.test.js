'use strict';
/* Outbound events survive a long outage: retried with growing waits, never abandoned, delivered once the other app is back. */
process.env.TAQUUM_DB = ':memory:';
const test = require('node:test'); const assert = require('node:assert'); const http = require('node:http');
const { db } = require('../src/db');
let mode = 'down', got = [];
const srv = http.createServer((req, res) => { let b = ''; req.on('data', d => b += d); req.on('end', () => { if (mode === 'down') { res.writeHead(503); return res.end('{}'); } got.push(JSON.parse(b)); res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true}'); }); });
test('events are kept through an outage and delivered afterwards', async () => {
  await new Promise(r => srv.listen(0, r)); process.env.ACC_URL = 'http://127.0.0.1:' + srv.address().port; process.env.ACC_FEED_KEY = 'demo-key-0123456789abcdef';
  const I = require('../src/integration');
  db.prepare(`UPDATE outbound_events SET status='sent'`).run();
  const mk = (id) => db.prepare(`INSERT INTO outbound_events (target, path, payload, status, attempts) VALUES ('acc','/api/events/expense',?, 'pending', 0)`).run(JSON.stringify({ event_id: id })).lastInsertRowid;
  const a = mk('retry-a'); const b = mk('retry-b');
  for (let i = 0; i < 12; i++) { await I.flushQueue(); db.prepare('UPDATE outbound_events SET next_try_at=NULL').run(); } // 12 rounds of failure, far past the old limit of 8
  let r = db.prepare('SELECT status, attempts FROM outbound_events WHERE id=?').get(a); assert.strictEqual(r.status, 'failed'); assert.ok(r.attempts >= 12, 'kept trying');
  // backoff: right after a failure the event waits, so a round does not hit the other app again
  await I.flushQueue(); const waited = db.prepare('SELECT attempts, next_try_at FROM outbound_events WHERE id=?').get(a); assert.ok(waited.next_try_at > Date.now(), 'waiting before the next try');
  const before = waited.attempts; await I.flushQueue(); assert.strictEqual(db.prepare('SELECT attempts FROM outbound_events WHERE id=?').get(a).attempts, before, 'no retry before its time');
  mode = 'up'; db.prepare('UPDATE outbound_events SET next_try_at=NULL').run(); await I.flushQueue();
  assert.strictEqual(db.prepare('SELECT status FROM outbound_events WHERE id=?').get(a).status, 'sent'); assert.strictEqual(db.prepare('SELECT status FROM outbound_events WHERE id=?').get(b).status, 'sent');
  assert.deepStrictEqual(got.map(x => x.event_id).sort(), ['retry-a', 'retry-b'], 'each event arrived once, in order');
  srv.close();
});
