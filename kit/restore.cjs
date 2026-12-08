#!/usr/bin/env node
/**
 * v3.89 — استرجاع نسخة احتياطية (من kit/backup.cjs).
 * بيتحقق من بصمة كل ملف في manifest.json الأول، وبعدين بيرجّع القواعد والأسرار مكانها.
 * مهم: المنظومة لازم تكون واقفة (اللانشر مقفول) قبل ما تشغّله.
 *
 *   node kit/restore.cjs data/backups/suite-20261207-213000
 *   node kit/restore.cjs <dir> --root /مسار/نسخة/تانية   # استرجاع في شجرة تانية للمراجعة
 *   node kit/restore.cjs <dir> --force                   # يستمر لو البصمة مختلفة (بيقولك إيه اللي اتغيّر)
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const sha256 = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');

function runRestore({ root = ROOT, backupDir, force = false } = {}) {
  const dir = path.resolve(root, backupDir || '');
  const manPath = path.join(dir, 'manifest.json');
  if (!fs.existsSync(manPath)) throw new Error('مفيش manifest.json في ' + dir + ' — ده مش مجلد نسخة احتياطية');
  const man = JSON.parse(fs.readFileSync(manPath, 'utf8'));
  const bad = [], missing = [];
  for (const f of man.files) {
    const p = path.join(dir, f.path);
    if (!fs.existsSync(p)) { missing.push(f.path); continue; }
    if (sha256(p) !== f.sha256) bad.push(f.path);
  }
  if ((missing.length || bad.length) && !force) {
    throw new Error('النسخة مش سليمة — ناقص: ' + missing.length + ' · بصمة مختلفة: ' + bad.length + ' (' + [...missing, ...bad].slice(0, 5).join('، ') + '). لو متأكد شغّل --force');
  }
  const restored = [];
  for (const f of man.files) {
    const src = path.join(dir, f.path);
    if (!fs.existsSync(src)) continue;
    const dest = path.join(root, f.path);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    if (/\.db$/i.test(f.path)) { // ملفات WAL القديمة تتنضف عشان ما تخلطش بيانات قديمة بالمرجّعة
      for (const suf of ['-wal', '-shm']) { try { fs.rmSync(dest + suf, { force: true }); } catch (e) {} }
    }
    fs.copyFileSync(src, dest);
    try { if (/^data\/(\.secrets|\.secret)$/.test(f.path)) fs.chmodSync(dest, 0o600); } catch (e) {}
    restored.push(f.path);
  }
  return { backup: dir, created_at: man.created_at, restored: restored.length, missing, bad };
}

module.exports = { runRestore };

if (require.main === module) {
  const args = process.argv.slice(2);
  const dir = args.find((a) => !a.startsWith('--'));
  const ri = args.indexOf('--root');
  const root = ri > 0 ? args[ri + 1] : ROOT;
  if (!dir) { console.error('usage: node kit/restore.cjs <backup-dir> [--root DIR] [--force]'); process.exit(2); }
  try {
    const r = runRestore({ root, backupDir: dir, force: args.includes('--force') });
    console.log('اترجعت النسخة: ' + r.backup);
    console.log('تاريخ النسخة: ' + r.created_at);
    console.log('ملفات مرجّعة: ' + r.restored + (r.missing.length ? ' · ناقص: ' + r.missing.length : '') + (r.bad.length ? ' · بصمة مختلفة: ' + r.bad.length : ''));
    console.log('شغّل المنظومة تاني: node launcher.cjs');
  } catch (e) { console.error('✗ ' + e.message); process.exit(1); }
}
