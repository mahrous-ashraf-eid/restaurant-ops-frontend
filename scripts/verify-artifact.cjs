#!/usr/bin/env node
// v3.81: التحقق بيتعمل على الأرتيفاكت مش على الشجرة.
// السبب: التغليف كان بيعمل الـzip الأول وبعدين يكتب البصمة، فكل زيب مسلَّم كان جواه sw.js
// ببصمة النسخة اللي قبلها ومن غير build.json — والعيب مكانش بيبان لأننا كنا بنفحص الشجرة.
//
// الاستخدام: node scripts/verify-artifact.cjs <zip> [البصمة-المتوقعة]
// بيفشل (كود 1) لو: build.json ناقص في أي تطبيق · أو البصمة جواه مش هي المتوقعة ·
// أو اسم الكاش في sw.js مش fh-<app>-<نفس البصمة>.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const zip = process.argv[2];
const expected = process.argv[3] || null;
if (!zip || !fs.existsSync(zip)) { console.error('مفيش ملف: ' + zip); process.exit(2); }

const list = execFileSync('unzip', ['-Z1', zip], { encoding: 'utf8' }).split('\n').filter(Boolean);
const read = (entry) => execFileSync('unzip', ['-p', zip, entry], { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 });

const buildFiles = list.filter((e) => /\/apps\/[^/]+\/dist\/build\.json$/.test(e));
if (!buildFiles.length) { console.error('فشل: مفيش أي build.json جوه الـzip — الحزمة مش مختومة'); process.exit(1); }

const problems = [];
const seen = [];
for (const bf of buildFiles) {
  const app = bf.match(/\/apps\/([^/]+)\/dist\/build\.json$/)[1];
  let meta = null;
  try { meta = JSON.parse(read(bf)); } catch (e) { problems.push(app + ': build.json مش JSON صالح'); continue; }
  const stamp = String(meta.stamp || '');
  if (!stamp) { problems.push(app + ': build.json من غير بصمة'); continue; }
  if (expected && stamp !== expected) problems.push(app + ': بصمة build.json ' + stamp + ' ≠ المتوقعة ' + expected);
  const swEntry = list.find((e) => e.endsWith('/apps/' + app + '/dist/sw.js'));
  if (!swEntry) { problems.push(app + ': مفيش dist/sw.js في الحزمة'); }
  else {
    const sw = read(swEntry);
    const m = /const (?:CACHE|VERSION) = '([^']+)'/.exec(sw);
    const want = 'fh-' + app + '-' + stamp;
    if (!m) problems.push(app + ': sw.js مفيهوش اسم كاش مقروء');
    else if (m[1] !== want) problems.push(app + ': اسم الكاش ' + m[1] + ' ≠ ' + want);
  }
  seen.push({ app, stamp });
}

const stamps = [...new Set(seen.map((s) => s.stamp))];
if (stamps.length > 1) problems.push('بصمات مختلفة بين التطبيقات: ' + stamps.join(' · '));

const out = { ok: problems.length === 0, zip: path.basename(zip), apps: seen, stamp: stamps[0] || null, expected, problems };
console.log(JSON.stringify(out, null, 1));
process.exit(problems.length ? 1 : 0);
