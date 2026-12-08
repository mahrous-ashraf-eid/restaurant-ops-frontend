#!/usr/bin/env node
// v3.81: اختبار الترحيلات المحكومة (shared/migrate.cjs) — على قاعدة مؤقتة، مش على داتا حقيقية.
// بيثبت ٥ حاجات: الترقية · إن الترحيل اللي عدّى مبيتعملش تاني · إن الفشل بيرجّع كل حاجة (rollback)
// · إن رقم الإصدار الغلط بيرمي · وإن التطبيق بيخرج بكود 78 بدل ما يقلع على قاعدة نص مرتحّلة.
const { DatabaseSync } = require('node:sqlite');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const mig = require('../shared/migrate.cjs');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fh-mig-'));
let fails = 0;
const check = (name, cond, extra) => { if (!cond) { fails++; console.log('✗ ' + name + (extra ? ' → ' + JSON.stringify(extra) : '')); } else console.log('✓ ' + name); };

function freshDb(file) {
  const db = new DatabaseSync(path.join(dir, file));
  db.exec('CREATE TABLE IF NOT EXISTS items(id INTEGER PRIMARY KEY, name TEXT)');
  return db;
}

// ١) ترقية من صفر
const db1 = freshDb('a.db');
const M = [
  { v: 1, name: 'cost_sent', up: (d) => d.exec('ALTER TABLE items ADD COLUMN cost_sent INTEGER DEFAULT 0') },
  { v: 2, name: 'note', up: (d) => d.exec("ALTER TABLE items ADD COLUMN note TEXT DEFAULT ''") },
];
const r1 = mig.run(db1, 'cashier', M);
check('ترقية 0 → 2', r1.from === 0 && r1.to === 2 && r1.applied.length === 2, r1);

// ٢) إعادة التشغيل مبتعيدش الترحيل
const r2 = mig.run(db1, 'cashier', M);
check('إعادة التشغيل: مفيش ترحيل تاني', r2.already === true && r2.applied.length === 0 && r2.to === 2, r2);

// ٣) الفشل بيرجّع كل حاجة (العمود الجديد مبيتضافش)
const db2 = freshDb('b.db');
mig.run(db2, 'cashier', M);
const bad = [
  { v: 1, name: 'cost_sent', up: (d) => d.exec('ALTER TABLE items ADD COLUMN cost_sent INTEGER DEFAULT 0') },
  { v: 2, name: 'note', up: (d) => d.exec("ALTER TABLE items ADD COLUMN note TEXT DEFAULT ''") },
  { v: 3, name: 'broken', up: (d) => { d.exec('ALTER TABLE items ADD COLUMN extra TEXT'); throw new Error('عمود مكرر'); } },
];
let threw = null;
try { mig.run(db2, 'cashier', bad); } catch (e) { threw = e; }
const cols = db2.prepare('PRAGMA table_info(items)').all().map((c) => c.name);
check('الفشل بيرمي MigrationFailed', !!threw && threw.name === 'MigrationFailed' && threw.version === 3, threw && threw.message);
check('الفشل بيرجّع التغيير (rollback)', !cols.includes('extra'), cols);
check('رقم الإصدار فضل 2 بعد الفشل', mig.currentVersion(db2, 'cashier') === 2, mig.currentVersion(db2, 'cashier'));

// ٤) رقم إصدار غلط بيرمي
let mismatch = null;
try { mig.assertVersion(db2, 'cashier', 5); } catch (e) { mismatch = e; }
check('assertVersion بيرفض التطابق الغلط', !!mismatch && mismatch.name === 'SchemaMismatch', mismatch && mismatch.message);

// ٥) bootOrExit بيخرج بكود 78 مش بيقلع
const runner = path.join(dir, 'runner.cjs');
fs.writeFileSync(runner, `
const { DatabaseSync } = require('node:sqlite');
const mig = require(${JSON.stringify(path.resolve(__dirname, '..', 'shared', 'migrate.cjs'))});
const db = new DatabaseSync(${JSON.stringify(path.join(dir, 'c.db'))});
db.exec('CREATE TABLE t(id INTEGER PRIMARY KEY)');
mig.bootOrExit(db, 'demo', [{ v: 1, name: 'boom', up: () => { throw new Error('فشل مقصود'); } }]);
console.log('BOOTED');
`);
const out = spawnSync(process.execPath, [runner], { encoding: 'utf8' });
check('bootOrExit بيخرج بكود 78', out.status === 78, { status: out.status, err: String(out.stderr || '').slice(0, 120) });
check('bootOrExit مش بيكمّل إقلاع', !String(out.stdout || '').includes('BOOTED'), out.stdout);

console.log(fails ? '\nفشل ' + fails + ' اختبار' : '\nكل اختبارات الترحيلات عدّت');
try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* tmp */ }
process.exit(fails ? 1 : 0);
