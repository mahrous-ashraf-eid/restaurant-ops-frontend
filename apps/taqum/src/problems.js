'use strict';
/* Report-a-problem: any user files a bug/suggestion; owner+HR triage from settings. */
const express = require('express');
const { db, audit } = require('./db');
const { requirePerm } = require('./permissions');

const r = express.Router();
const q = (sql) => db.prepare(sql);

r.post('/problems', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'login_required', message: 'سجّل الدخول أولًا' });
  const b = req.body || {};
  const message = String(b.message || '').trim();
  if (message.length < 3) return res.status(400).json({ error: 'missing', message: 'اكتب وصف المشكلة' });
  const severity = ['bug', 'suggestion', 'question'].includes(b.severity) ? b.severity : 'bug';
  const info = q('INSERT INTO problem_reports (user_id, username, screen, message, severity) VALUES (?,?,?,?,?)')
    .run(req.user.id, req.user.username, String(b.screen || '').slice(0, 80), message.slice(0, 2000), severity);
  audit(req.user, 'problem_reported', 'problem_reports', info.lastInsertRowid, severity, req.ip);
  res.json({ ok: true, id: info.lastInsertRowid });
});

r.get('/problems', requirePerm('settings', 'view'), (req, res) => {
  const rows = q(`SELECT p.*, c.username AS closed_by_name FROM problem_reports p
    LEFT JOIN users c ON c.id=p.closed_by ORDER BY p.status='closed', p.id DESC LIMIT 100`).all();
  res.json({ problems: rows });
});

r.post('/problems/:id/close', requirePerm('settings', 'edit'), (req, res) => {
  const p = q('SELECT * FROM problem_reports WHERE id=?').get(req.params.id);
  if (!p) return res.status(404).json({ error: 'not_found', message: 'البلاغ غير موجود' });
  const reply = String((req.body && req.body.reply) || '').slice(0, 500);
  q(`UPDATE problem_reports SET status='closed', closed_by=?, closed_at=datetime('now'), reply=? WHERE id=?`)
    .run(req.user.id, reply, p.id);
  audit(req.user, 'problem_closed', 'problem_reports', p.id, reply, req.ip);
  res.json({ ok: true });
});

r.post('/problems/:id/reopen', requirePerm('settings', 'edit'), (req, res) => {
  const p = q('SELECT * FROM problem_reports WHERE id=?').get(req.params.id);
  if (!p) return res.status(404).json({ error: 'not_found', message: 'البلاغ غير موجود' });
  q(`UPDATE problem_reports SET status='open', closed_by=NULL, closed_at=NULL, reply='' WHERE id=?`).run(p.id);
  res.json({ ok: true });
});

module.exports = { router: r };
