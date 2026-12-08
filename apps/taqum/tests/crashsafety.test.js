'use strict';
/* Crash safety: aw() forwards async rejections to the error middleware -> Arabic 500 JSON, server survives. */
const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { aw } = require('../src/util');

test('async throw inside aw() becomes a 500 JSON, and the server keeps serving', async () => {
  const app = express();
  app.get('/boom', aw(async () => { throw new Error('kaboom'); }));
  app.get('/alive', (req, res) => res.json({ ok: true }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => res.status(500).json({ error: 'server_error', message: 'حصل خطأ — جرّب تاني' }));
  const srv = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const base = 'http://127.0.0.1:' + srv.address().port;
  const r1 = await fetch(base + '/boom');
  const j1 = await r1.json();
  assert.strictEqual(r1.status, 500);
  assert.strictEqual(j1.error, 'server_error');
  assert.strictEqual(j1.message, 'حصل خطأ — جرّب تاني');
  const r2 = await fetch(base + '/alive');
  assert.strictEqual(r2.status, 200); // process survived
  srv.close();
});

test('sync throw inside aw() also reaches the error middleware', async () => {
  const app = express();
  app.get('/boom', aw(async () => { JSON.parse('not json'); }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => res.status(500).json({ error: 'server_error' }));
  const srv = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const r = await fetch('http://127.0.0.1:' + srv.address().port + '/boom');
  assert.strictEqual(r.status, 500);
  srv.close();
});
