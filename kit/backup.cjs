#!/usr/bin/env node
/**
 * v3.89 — نسخة احتياطية واحدة لكل المنظومة.
 * بتاخد: كل قواعد البيانات (لقطة متسقة بـVACUUM INTO، مش نسخ ملف وخلاص)،
 *         data/.secrets و data/.secret و data/auth-state.json و data/credentials.txt،
 *         وأي مجلد صور/فواتير (uploads / invoices / receipts) تحت التطبيقات.
 * بتحطها في data/backups/suite-<التاريخ>-<الوقت>/ ومعاها manifest.json فيه بصمة كل ملف.
 * الاسترجاع في kit/restore.cjs — والفحص في scripts/backup-check.cjs.
 *
 *   node kit/backup.cjs            # نسخة واحدة
 *   node kit/backup.cjs --keep 30  # عدد النسخ اللي تتحفظ (الافتراضي 14)
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const DATA = path.join(ROOT, 'data');
const BACKUPS = path.join(DATA, 'backups');

function stamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
}
function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}
function snapshotDb(src, dest) {
  // لقطة متسقة: VACUUM INTO بيقرا داخل نفس العملية فمفيش كتابة نص-نص زي نسخ الملف
  try {
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(src);
    try { db.exec("VACUUM INTO '" + String(dest).replace(/'/g, "''") + "'"); } finally { db.close(); }
    return 'vacuum';
  } catch (e) {
    fs.copyFileSync(src, dest); // احتياطي: نسخ مباشر لو القاعدة مش متاحة للفتح
    return 'copy';
  }
}
function listImageDirs(root) {
  const out = [];
  const walk = (dir, depth) => {
    if (depth > 3) return;
    let ents = [];
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const e of ents) {
      if (!e.isDirectory()) continue;
      if (e.name === 'node_modules' || e.name === 'dist' || e.name === '.git') continue;
      const full = path.join(dir, e.name);
      if (/^(uploads?|invoices?|receipts?)$/i.test(e.name)) out.push(full);
      else walk(full, depth + 1);
    }
  };
  for (const app of ['apps', 'data']) walk(path.join(root, app), 0);
  return out;
}

function runBackup(opts = {}) {
  const root = opts.root || ROOT;
  const dataDir = path.join(root, 'data');
  const backups = path.join(dataDir, 'backups');
  fs.mkdirSync(backups, { recursive: true });
  const dir = path.join(backups, 'suite-' + stamp());
  fs.mkdirSync(dir, { recursive: true });

  const files = [];
  const add = (src, rel, mode) => {
    const dest = path.join(dir, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    if (mode === 'db') snapshotDb(src, dest); else fs.copyFileSync(src, dest);
    const st = fs.statSync(dest);
    files.push({ path: rel.split(path.sep).join('/'), bytes: st.size, sha256: sha256(dest), how: mode });
  };

  // ١) قواعد البيانات
  let dbs = [];
  try { dbs = fs.readdirSync(dataDir).filter((f) => /\.db$/i.test(f)); } catch (e) {}
  for (const f of dbs) add(path.join(dataDir, f), path.join('data', f), 'db');
  // قواعد التطبيقات المنفصلة (لو فيه نسخة مفتوحة لوحدها)
  for (const app of ['cashier', 'cost', 'owner', 'warehouse', 'accounts', 'taqum']) {
    for (const sub of [path.join('apps', app, 'data'), path.join('apps', app, 'backend')]) {
      const d = path.join(root, sub);
      let ents = [];
      try { ents = fs.readdirSync(d).filter((f) => /\.db$/i.test(f)); } catch (e) { continue; }
      for (const f of ents) add(path.join(d, f), path.join(sub, f), 'db');
    }
  }
  // ٢) الأسرار والإعدادات
  for (const f of ['.secrets', '.secret', 'auth-state.json', 'credentials.txt']) {
    const p = path.join(dataDir, f);
    if (fs.existsSync(p)) add(p, path.join('data', f), 'file');
  }
  // ٣) الصور والفواتير
  for (const d of listImageDirs(root)) {
    const walk = (cur) => {
      for (const e of fs.readdirSync(cur, { withFileTypes: true })) {
        const full = path.join(cur, e.name);
        if (e.isDirectory()) walk(full);
        else if (e.isFile() && fs.statSync(full).size < 25 * 1024 * 1024) add(full, path.relative(root, full), 'file');
      }
    };
    try { walk(d); } catch (e) {}
  }

  const manifest = { created_at: new Date().toISOString(), root, files, count: files.length, bytes: files.reduce((a, f) => a + f.bytes, 0) };
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));

  // ٤) تقليم النسخ القديمة (بنسيب آخر keep نسخة)
  const keep = Number(opts.keep || 14);
  let all = [];
  try { all = fs.readdirSync(backups).filter((f) => /^suite-\d{8}-\d{6}$/.test(f)).sort(); } catch (e) {}
  while (all.length > keep) {
    const old = all.shift();
    try { fs.rmSync(path.join(backups, old), { recursive: true, force: true }); } catch (e) {}
  }
  return { dir, count: files.length, bytes: manifest.bytes, kept: all.length };
}

module.exports = { runBackup, snapshotDb, sha256, stamp };

if (require.main === module) {
  const i = process.argv.indexOf('--keep');
  const r = runBackup({ keep: i > 0 ? Number(process.argv[i + 1]) : 14 });
  console.log('نسخة احتياطية: ' + r.dir);
  console.log('الملفات: ' + r.count + ' — الحجم: ' + (r.bytes / 1048576).toFixed(2) + ' ميجا — نسخ محفوظة: ' + r.kept);
}
