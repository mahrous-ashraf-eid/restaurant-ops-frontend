'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { issueToken, verifyToken, geofenceCheck, distanceM, WINDOW_SEC } = require('../src/qr');

test('fresh token verifies for its branch', () => {
  const t = issueToken(1);
  assert.equal(verifyToken(t, 1).ok, true);
});

test('token for another branch rejected', () => {
  const t = issueToken(1);
  assert.equal(verifyToken(t, 2).error, 'wrong_branch');
});

test('tampered token rejected', () => {
  assert.equal(verifyToken('1.9999999.deadbeefdeadbeef', 1).error, 'bad_signature');
  assert.equal(verifyToken('garbage', 1).error, 'bad_format');
});

test('previous window still valid, older expired', () => {
  const now = Date.now();
  const prev = issueToken(1, now - WINDOW_SEC * 1000);
  assert.equal(verifyToken(prev, 1, now).ok, true);
  const old = issueToken(1, now - 2 * WINDOW_SEC * 1000 - 1000);
  assert.equal(verifyToken(old, 1, now).error, 'expired');
});

test('haversine: known distance Cairo-Branch 1 roughly 84km', () => {
  const d = distanceM(30.0444, 31.2357, 30.7865, 31.0004);
  assert.ok(d > 80000 && d < 90000, `got ${d}`);
  assert.equal(distanceM(30, 31, 30, 31), 0);
});

test('geofence: no branch coords -> skipped; inside -> ok with distance', () => {
  assert.deepEqual(geofenceCheck({ branchLat: null, radiusM: 150 }), { ok: true, skipped: true });
  const r = geofenceCheck({ branchLat: 30.7865, branchLon: 31.0004, radiusM: 150, lat: 30.7866, lon: 31.0005 });
  assert.equal(r.ok, true); assert.ok(r.distance_m < 150);
});

test('geofence: missing GPS rejected when fence on; far point rejected with distance', () => {
  assert.equal(geofenceCheck({ branchLat: 30.7865, branchLon: 31.0004, radiusM: 150 }).error, 'no_gps');
  const r = geofenceCheck({ branchLat: 30.7865, branchLon: 31.0004, radiusM: 150, lat: 30.0444, lon: 31.2357 });
  assert.equal(r.ok, false); assert.equal(r.error, 'too_far'); assert.ok(r.distance_m > 80000);
});
