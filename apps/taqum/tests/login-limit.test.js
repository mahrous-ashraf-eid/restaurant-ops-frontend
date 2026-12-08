'use strict';
/* Failed-login limiter per IP and no-store on API responses. */
process.env.TAQUUM_DB = ':memory:'; process.env.LOGIN_IP_LIMIT = '5';
const test = require('node:test'); const assert = require('node:assert'); const express = require('express');
const { db } = require('../src/db'); const { seedRolePermissions } = require('../src/permissions'); const { sessionMiddleware } = require('../src/auth');
seedRolePermissions();
const app = express(); app.use('/api', (req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); }); app.use(express.json()); app.use(sessionMiddleware); app.use('/api/auth', require('../src/auth').router);
let base, srv; test.before(async () => { await new Promise(r => { srv = app.listen(0, () => { base = 'http://127.0.0.1:' + srv.address().port; r(); }); }); }); test.after(() => srv.close());
const login = (u, p) => fetch(base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: u, password: p }) });
test('spraying many usernames from one IP is stopped after the limit', async () => {
  for (let i = 0; i < 5; i++) assert.strictEqual((await login('nobody' + i, 'wrong-pass-123')).status, 401);
  const r = await login('another', 'wrong-pass-123'); assert.strictEqual(r.status, 429);
  assert.strictEqual(r.headers.get('cache-control'), 'no-store');
});
