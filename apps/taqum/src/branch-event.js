'use strict';
// Branch master (cashier) -> signed event: add / close / reopen a branch. HMAC-SHA256 with BRANCH_SYNC_SECRET, no session.
const express = require('express');
const crypto = require('crypto');
const { db, audit } = require('./db');
const router = express.Router();
router.post('/api/events/branch', (req, res) => {
  const b = req.body || {}, secret = process.env.BRANCH_SYNC_SECRET || '', ts = Number(req.headers['x-fh-ts']);
  const slug = String(b.slug || ''), action = String(b.action || '');
  const want = secret.length >= 16 ? crypto.createHmac('sha256', secret).update(`${ts}.${action}.${slug}.${b.name_ar || ''}`).digest('hex') : '';
  const got = String(req.headers['x-fh-sig'] || '');
  if (!want || got.length !== want.length || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want)) || Math.abs(Date.now() - ts) > 300000 || Number(b.ts) !== ts) return res.status(401).json({ error: 'unauthorized' });
  if (!/^[a-z][a-z0-9-]{1,29}$/.test(slug) || !['create', 'close', 'reopen'].includes(action)) return res.status(400).json({ error: 'bad branch event' });
  let br = db.prepare('SELECT * FROM branches WHERE slug=? OR code=?').get(slug, slug);
  if (!br) { db.prepare('INSERT INTO branches (code, slug, name_ar, name_en) VALUES (?,?,?,?)').run(slug, slug, String(b.name_ar || slug).slice(0, 60), String(b.name_en || '').slice(0, 60)); br = db.prepare('SELECT * FROM branches WHERE slug=?').get(slug); }
  else if (!br.slug) db.prepare('UPDATE branches SET slug=? WHERE id=?').run(slug, br.id);
  if (action !== 'create') db.prepare('UPDATE branches SET active=? WHERE id=?').run(action === 'reopen' ? 1 : 0, br.id);
  audit({ username: 'branch-master', role: 'system' }, 'branch_' + action, 'branches', br.id, slug, req.ip);
  res.json({ ok: true });
});
module.exports = { router };
