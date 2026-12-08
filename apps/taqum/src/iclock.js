'use strict';
// ZKTeco ADMS / Push protocol endpoints. Real devices initiate every
// connection: handshake + heartbeat on GET /iclock/cdata, attendance logs on
// POST /iclock/cdata (table=ATTLOG), command polling on /iclock/getrequest.
// We store only the punch event + employee code — templates stay on the device.
const express = require('express');
const { db } = require('./db');
const { recordPunch, findEmployeeByEnroll } = require('./punches');
const { nowIso } = require('./util');

const router = express.Router();
const INOUT = { 0: 'in', 1: 'out', 2: 'break_start', 3: 'break_end', 4: 'in', 5: 'out' };

const pendingByIp = new Map();
function ipAllowed(dev, req) { // optional per-device allow-list (comma separated); empty = any address
  const list = String((dev && dev.allowed_ips) || '').split(',').map(x => x.trim()).filter(Boolean);
  if (!list.length) return true;
  const ip = String(req.ip || '').replace(/^::ffff:/, '');
  return list.includes(ip);
}
function touchDevice(sn, req) {
  const dev = db.prepare('SELECT * FROM devices WHERE serial=?').get(sn);
  if (dev) {
    db.prepare(`UPDATE devices SET last_seen=? WHERE serial=?`).run(nowIso(), sn);
    return dev;
  }
  // Demo convenience: auto-register unknown devices, labeled demo, inactive until approved.
  // Cap unapproved devices so an anonymous caller cannot fill the table.
  // an anonymous caller cannot fill the pending list: at most 3 new serials per IP per hour
  { const ip = String((req && req.ip) || ''), now = Date.now(), h = (pendingByIp.get(ip) || []).filter(t => now - t < 3600e3);
    if (h.length >= 3) { pendingByIp.set(ip, h); return null; } h.push(now); pendingByIp.set(ip, h); if (pendingByIp.size > 500) pendingByIp.clear(); }
  if (db.prepare('SELECT COUNT(*) c FROM devices WHERE active=0').get().c >= 20 || sn.length > 40 || !/^[A-Za-z0-9._-]+$/.test(sn)) return null;
  db.prepare(`INSERT OR IGNORE INTO devices (serial, name, type, active, demo) VALUES (?,?,?,0,1)`)
    .run(sn, 'جهاز جديد ' + sn, 'zk_adms');
  return null;
}

router.get('/cdata', (req, res) => {
  const sn = String(req.query.SN || '');
  if (!sn) return res.status(400).send('ERROR: no SN');
  touchDevice(sn, req);
  res.setHeader('Content-Type', 'text/plain');
  res.send([
    `GET OPTION FROM: ${sn}`,
    'Stamp=9999', 'OpStamp=9999', 'PhotoStamp=9999',
    'ErrorDelay=30', 'Delay=10', 'TransTimes=00:00;14:05', 'TransInterval=1',
    'TransFlag=1111000000', 'Realtime=1', 'Encrypt=0',
  ].join('\n'));
});

router.post('/cdata', (req, res) => {
  const sn = String(req.query.SN || '');
  const table = String(req.query.table || '');
  const dev = touchDevice(sn, req);
  const body = typeof req.body === 'string' ? req.body : '';
  let accepted = 0, rejected = 0;
  if (table.toUpperCase() === 'ATTLOG' || (!table && body.includes('\t'))) {
    for (const line of body.split(/\r?\n/)) {
      const cols = line.trim().split('\t');
      if (cols.length < 2 || !/^\d+$/.test(cols[0])) continue;
      const [enroll, dt, verifyMode, inOut] = cols;
      // linked on this device -> that employee; a restricted device accepts only linked employees; otherwise the old numbering applies
      let link = dev ? db.prepare(`SELECT e.* FROM device_employees de JOIN employees e ON e.id=de.employee_id WHERE de.device_id=? AND de.enroll_id=?`).get(dev.id, String(parseInt(enroll, 10))) : null;
      if (!link && dev && dev.restrict_assigned) {
        // a visitor on loan to this branch today may punch on this device even though he is not enrolled on it
        const cand = findEmployeeByEnroll(enroll);
        const day0 = dt.slice(0, 10).replace(/\//g, '-');
        const onLoan = cand && dev.branch_id && require('./rules').loanHost(cand.id, day0) === dev.branch_id;
        if (!onLoan) { rejected++; continue; }
        link = cand;
      }
      const emp = link || findEmployeeByEnroll(enroll);
      if (!emp) { rejected++; continue; }
      if (!dev || dev.active === 0) { rejected++; continue; } // unknown or unapproved device: seen but never trusted (also its first punch)
      if (!ipAllowed(dev, req)) { rejected++; continue; } // device allow-list: a punch from another address is not this device
      // a device of one branch does not take punches of another branch's employee (unless he is on loan to that branch that day)
      { const day = dt.slice(0, 10).replace(/\//g, '-'); if (dev.branch_id && emp.branch_id && dev.branch_id !== emp.branch_id && require('./rules').loanHost(emp.id, day) !== dev.branch_id) { rejected++; continue; } }
      const ts = dt.replace(/\//g, '-');
      const type = INOUT[parseInt(inOut || '0', 10)] || 'in';
      const rp = recordPunch({
        employeeCode: emp.code, ts, type,
        method: verifyMode === '1' ? 'fingerprint' : verifyMode === '15' ? 'face' : 'card',
        deviceId: sn, source: 'terminal', verifyMode: verifyMode || '',
        demo: dev ? dev.demo : 1, raw: line.trim().slice(0, 200),
      });
      if (rp && rp.ok === false) { rejected++; continue; }
      accepted++;
    }
  }
  res.setHeader('Content-Type', 'text/plain');
  res.send(`OK: ${accepted}` + (rejected ? `, rejected: ${rejected}` : ''));
});

router.get('/getrequest', (req, res) => {
  const sn = String(req.query.SN || '');
  if (sn) touchDevice(sn, req);
  res.setHeader('Content-Type', 'text/plain');
  res.send('OK');
});

router.post('/devicecmd', (req, res) => { res.send('OK'); });

module.exports = { router };
