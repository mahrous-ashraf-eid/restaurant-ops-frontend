'use strict';
/* Import commit idempotency: same idem_key twice -> one batch, no duplicate employees. */
process.env.TAQUUM_DB = ':memory:';
const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { db } = require('../src/db');
const { seedRolePermissions } = require('../src/permissions');

test('import commit dedupes by idem_key', async () => {
  db.prepare('INSERT INTO branches (id, code, name_ar, slug) VALUES (1, ?, ?, ?)').run('B1', 'فرع ١', 'b1');
  db.prepare('INSERT INTO users (id, username, display_name, role, password_hash) VALUES (1, ?, ?, ?, ?)')
    .run('hr', 'اتش آر', 'hr_manager', 'x');
  seedRolePermissions();
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => { req.user = { id: 1, username: 'hr', role: 'hr_manager' }; next(); });
  app.use('/api', require('../src/import').router);
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next2) => res.status(500).json({ error: 'server_error' }));
  const srv = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const base = 'http://127.0.0.1:' + srv.address().port;
  const csv = 'الاسم,الهاتف,الفرع,القسم,الوظيفة,المرتب الأساسي\nموظف أول,01000000001,b1,المطبخ,شيف,6000\nموظف تاني,01000000002,b1,الكاشير,كاشير,5000';
  const body = JSON.stringify({ csv, file_name: 't.csv', idem_key: 'test-key-1' });
  const post = () => fetch(base + '/api/employees/import/commit', { method: 'POST', headers: { 'content-type': 'application/json' }, body }).then((r) => r.json());
  const r1 = await post();
  assert.strictEqual(r1.ok, 2);
  assert.ok(r1.batch_id);
  const r2 = await post(); // retry with same key
  assert.strictEqual(r2.ok, 2);
  assert.strictEqual(r2.batch_id, r1.batch_id);
  assert.strictEqual(r2.deduped, true);
  const cnt = db.prepare('SELECT COUNT(*) c FROM employees').get().c;
  assert.strictEqual(cnt, 2); // no duplicates
  const batches = db.prepare('SELECT COUNT(*) c FROM import_batches').get().c;
  assert.strictEqual(batches, 1);
  const r3body = JSON.stringify({ csv, file_name: 't.csv' }); // no key -> imports again (legacy behavior)
  const r3 = await fetch(base + '/api/employees/import/commit', { method: 'POST', headers: { 'content-type': 'application/json' }, body: r3body }).then((r) => r.json());
  assert.strictEqual(r3.ok, 2);
  assert.notStrictEqual(r3.batch_id, r1.batch_id);
  assert.strictEqual(db.prepare('SELECT COUNT(*) c FROM employees').get().c, 4);
  srv.close();
});
