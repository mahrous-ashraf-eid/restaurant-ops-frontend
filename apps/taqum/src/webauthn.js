'use strict';
// WebAuthn passkeys: the phone's own fingerprint/face unlocks a key stored in
// the phone's security chip. The server only ever sees a public key — never
// biometric data (PDPL-minimal by design).
const express = require('express');
const {
  generateRegistrationOptions, verifyRegistrationResponse,
  generateAuthenticationOptions, verifyAuthenticationResponse,
} = require('@simplewebauthn/server');
const { db, audit } = require('./db');
const { recordPunch } = require('./punches');
const { nowIso, aw } = require('./util');

const router = express.Router();
const RP_NAME = 'طاقم — نور البحر';
const challenges = new Map(); // key -> {challenge, exp, employeeId?}
function setChallenge(key, challenge, employeeId) {
  challenges.set(key, { challenge, exp: Date.now() + 120000, employeeId });
}
function takeChallenge(key) {
  const c = challenges.get(key);
  challenges.delete(key);
  return c && c.exp > Date.now() ? c : null;
}
const rpID = (req) => req.hostname;
const origin = (req) => `${req.protocol}://${req.headers.host}`;

// --- registration (logged-in user with linked employee) ---
router.post('/register/options', aw(async (req, res, next) => {
  if (!req.user || !req.user.employee_id) return res.status(400).json({ error: 'no_employee', message: 'حسابك غير مرتبط بملف موظف' });
  const emp = db.prepare('SELECT * FROM employees WHERE id=?').get(req.user.employee_id);
  const creds = db.prepare('SELECT credential_id, transports FROM webauthn_credentials WHERE employee_id=?').all(emp.id);
  const opts = await generateRegistrationOptions({
    rpName: RP_NAME, rpID: rpID(req),
    userName: emp.code, userDisplayName: emp.name_ar,
    excludeCredentials: creds.map(c => ({ id: c.credential_id, transports: c.transports ? c.transports.split(',') : [] })),
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  });
  setChallenge('reg:' + req.user.id, opts.challenge, emp.id);
  res.json(opts);
}));

router.post('/register/verify', aw(async (req, res, next) => {
  if (!req.user) return res.status(401).json({ error: 'login_required' });
  const ch = takeChallenge('reg:' + req.user.id);
  if (!ch) return res.status(400).json({ error: 'expired', message: 'انتهت المهلة — حاول تاني' });
  try {
    const v = await verifyRegistrationResponse({
      response: req.body, expectedChallenge: ch.challenge,
      expectedOrigin: origin(req), expectedRPID: rpID(req), requireUserVerification: true,
    });
    if (!v.verified) return res.status(400).json({ error: 'not_verified' });
    const { credential } = v.registrationInfo;
    db.prepare(`INSERT INTO webauthn_credentials (employee_id, credential_id, public_key, counter, transports, device_name)
      VALUES (?,?,?,?,?,?)`)
      .run(ch.employeeId, credential.id, Buffer.from(credential.publicKey).toString('base64'),
        credential.counter, (req.body.response?.transports || []).join(','), req.body.deviceName || '');
    audit(req.user, 'passkey_registered', 'employees', ch.employeeId, '', req.ip);
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: 'verify_failed', message: String(e.message).slice(0, 150) });
  }
}));

// --- punch by passkey (no login needed; the credential identifies the employee) ---
router.post('/punch/options', aw(async (req, res, next) => {
  const opts = await generateAuthenticationOptions({ rpID: rpID(req), userVerification: 'required' });
  setChallenge('punch:' + opts.challenge.slice(0, 16), opts.challenge);
  res.json({ ...opts, _key: opts.challenge.slice(0, 16) });
}));

router.post('/punch/verify', aw(async (req, res, next) => {
  const { type = 'in', _key, ...response } = req.body || {};
  const ch = takeChallenge('punch:' + _key);
  if (!ch) return res.status(400).json({ error: 'expired', message: 'انتهت المهلة — حاول تاني' });
  const cred = db.prepare('SELECT * FROM webauthn_credentials WHERE credential_id=?').get(response.id);
  if (!cred) return res.status(404).json({ error: 'unknown_credential', message: 'هذا الجهاز غير مسجل' });
  try {
    const v = await verifyAuthenticationResponse({
      response, expectedChallenge: ch.challenge,
      expectedOrigin: origin(req), expectedRPID: rpID(req), requireUserVerification: true,
      credential: { id: cred.credential_id, publicKey: Buffer.from(cred.public_key, 'base64'), counter: cred.counter },
    });
    if (!v.verified) return res.status(400).json({ error: 'not_verified' });
    db.prepare('UPDATE webauthn_credentials SET counter=? WHERE id=?').run(v.authenticationInfo.newCounter, cred.id);
    const emp = db.prepare('SELECT * FROM employees WHERE id=?').get(cred.employee_id);
    const now = new Date();
    const ts = now.toLocaleString('sv-SE', { timeZone: 'Africa/Cairo' }).replace('T', ' ');
    const r = recordPunch({
      employeeCode: emp.code, ts, type: ['in', 'out', 'break_start', 'break_end'].includes(type) ? type : 'in',
      method: 'passkey', source: 'phone', deviceId: 'passkey:' + cred.id, demo: emp.demo,
    });
    if (!r.ok) return res.status(400).json({ error: r.error });
    res.json({ ok: true, employee: r.employee, ts, type });
  } catch (e) {
    res.status(400).json({ error: 'verify_failed', message: String(e.message).slice(0, 150) });
  }
}));

module.exports = { router };
