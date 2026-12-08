'use strict';
/* Rotating-QR + geofence phone punch - pure logic, unit-tested.
   The kiosk screen shows a QR with a short-lived HMAC token; the employee's
   phone scans it (or types the code) and posts it with GPS. Server verifies
   signature, freshness, branch match and distance. نسخة تجريبية */
const crypto = require('node:crypto');

const SECRET = process.env.QR_SECRET || crypto.randomBytes(32).toString('hex') // مفيش سر ثابت: عشوائي لكل تشغيل لو QR_SECRET مش متحدد (التوكن عمره 45 ثانية);
// v2.59: مفتاح قديم للتحقق بس (قراءة فقط) بعد ترقية المفاتيح؛ الإصدار دايمًا بالجديد. التوكن عمره دقيقة ونص بالكتير.
const OLD_SECRET = process.env.QR_SECRET_OLD || '';
const WINDOW_SEC = 45; // token lifetime; kiosk rotates every 30s so one is always valid

// Token: <branchId>.<window>.<hmac16> - stateless, verifiable without storage.
function issueToken(branchId, nowMs = Date.now()) {
  const w = Math.floor(nowMs / 1000 / WINDOW_SEC);
  const h = crypto.createHmac('sha256', SECRET).update(`${branchId}.${w}`).digest('hex').slice(0, 16);
  return `${branchId}.${w}.${h}`;
}

// Verify: signature valid AND token window is current or the immediately previous one.
function verifyToken(token, branchId, nowMs = Date.now()) {
  const parts = String(token || '').trim().split('.');
  if (parts.length !== 3) return { ok: false, error: 'bad_format', message: 'الكود غير صالح' };
  const [b, w, h] = parts;
  if (parseInt(b, 10) !== branchId) return { ok: false, error: 'wrong_branch', message: 'الكود لفرع تاني' };
  const expected = crypto.createHmac('sha256', SECRET).update(`${b}.${w}`).digest('hex').slice(0, 16);
  const expectedOld = OLD_SECRET ? crypto.createHmac('sha256', OLD_SECRET).update(`${b}.${w}`).digest('hex').slice(0, 16) : null;
  if (h !== expected && !(expectedOld && h === expectedOld)) return { ok: false, error: 'bad_signature', message: 'الكود غير صالح' };
  const cur = Math.floor(nowMs / 1000 / WINDOW_SEC);
  const age = cur - parseInt(w, 10);
  if (age < 0 || age > 1) return { ok: false, error: 'expired', message: 'الكود انتهى — امسح الكود الجديد من الشاشة' };
  return { ok: true };
}

// Haversine distance in meters.
function distanceM(lat1, lon1, lat2, lon2) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

// Geofence check. If the branch has no coordinates, geofence is off (demo default).
// If employee GPS is missing while geofence is on, reject with a clear message.
function geofenceCheck({ branchLat, branchLon, radiusM, lat, lon }) {
  if (branchLat === null || branchLat === undefined) return { ok: true, skipped: true };
  if (lat === null || lat === undefined || lon === null || lon === undefined)
    return { ok: false, error: 'no_gps', message: 'فعّل تحديد الموقع على الموبايل عشان البصمة' };
  const d = Math.round(distanceM(branchLat, branchLon, lat, lon));
  if (d > radiusM)
    return { ok: false, error: 'too_far', distance_m: d, message: `أنت بعيد عن الفرع بحوالي ${d} متر — المسموح ${radiusM} متر` };
  return { ok: true, distance_m: d };
}

module.exports = { issueToken, verifyToken, geofenceCheck, distanceM, WINDOW_SEC };
