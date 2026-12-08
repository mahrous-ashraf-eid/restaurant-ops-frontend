'use strict';
/* v0.92: مفيش أسرار ثابتة في الكود: سر QR الافتراضي القديم ما بيوقّعش توكن مقبول، ومفاتيح الدخول (in) في البيانات التجريبية عشوائية. */
delete process.env.QR_SECRET; delete process.env.FH_KEY;
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs'); const path = require('node:path');
const QR = require('../src/qr');
test('توكن موقّع بالسر القديم الثابت مرفوض', () => {
  const now = Date.now(), w = Math.floor(now / 1000 / 45);
  const h = crypto.createHmac('sha256', 'demo-qr-secret-not-real').update(`7.${w}`).digest('hex').slice(0, 16);
  const forged = `7.${w}.${h}`;
  const r = QR.verifyToken(forged, 7, now);
  assert.ok(!(r === true || (r && r.ok)), 'التوكن المزوّر لازم يترفض: ' + JSON.stringify(r));
  const good = QR.issueToken(7, now); const g = QR.verifyToken(good, 7, now);
  assert.ok(g === true || (g && g.ok), 'التوكن الصحيح بيتقبل');
});
test('مفيش CHANGE_ME ولا سر QR ثابت في كود التطبيق', () => {
  const bad = [];
  const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { if (f.name === 'node_modules' || f.name === 'tests' || f.name === 'docs') continue; const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (/\.(js|cjs|mjs)$/.test(f.name) && !/prod-guard/.test(f.name)) { const t = fs.readFileSync(p, 'utf8'); if (/CHANGE_ME|demo-qr-secret-not-real/.test(t)) bad.push(p); } } };
  for (const d of ['src', 'scripts']) walk(path.join(__dirname, '..', d));
  assert.deepEqual(bad, []);
});
