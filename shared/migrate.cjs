'use strict';
// v3.81: ترحيلات محكومة — رقم إصدار، معاملة واحدة لكل ترحيل، ورفض إقلاع لو فشل أي ترحيل.
//
// السبب: الشكل القديم كان `try { ALTER ... } catch (e) { /* exists */ }` — أي خطأ حقيقي
// (عمود موجود باسم تاني، جدول مقفول، قرص ممتلئ) بيتاكل في السكات، والقاعدة تفضل نص مرتحّلة
// والتطبيق يقلع عليها ويبيع. ده أخطر من إن التطبيق ما يقلعش.
//
// العقد:
//   run(db, app, migrations) → {app, from, to, applied[], already}
//     migrations = [{ v: 1, name: 'cost_sent', up(db) {...} }, ...]  (v لازم يزيد)
//     كل ترحيل في معاملة: BEGIN → up() → سطر في schema_migrations → COMMIT
//     أي خطأ: ROLLBACK + رمي MigrationFailed فيه app/v/name/السبب
//   assertVersion(db, app, expected) → بيرمي لو الرقم اللي في القاعدة مش اللي التطبيق متوقعه
//   bootOrExit(db, app, migrations) → لو فشل: يطبع سبب واضح ويخرج بكود 78 (مش بيقلع)
// ملاحظة: SQLite بيدعم معاملات DDL، فـROLLBACK بيرجّع الجدول زي ما كان.

const EXIT_MIGRATION_FAILED = 78;

class MigrationFailed extends Error {
  constructor(app, m, cause) {
    super('migration failed: ' + app + ' v' + (m && m.v) + ' (' + (m && m.name) + ') — ' + String((cause && cause.message) || cause));
    this.name = 'MigrationFailed';
    this.app = app;
    this.version = m && m.v;
    this.migration = m && m.name;
    this.cause = cause;
  }
}

function ensureTable(db) {
  db.exec("CREATE TABLE IF NOT EXISTS schema_migrations(app TEXT NOT NULL, version INTEGER NOT NULL, name TEXT, applied_at TEXT, PRIMARY KEY(app, version))");
}

function currentVersion(db, app) {
  ensureTable(db);
  const row = db.prepare('SELECT MAX(version) AS v FROM schema_migrations WHERE app=?').get(String(app));
  return row && row.v != null ? Number(row.v) : 0;
}

function appliedList(db, app) {
  ensureTable(db);
  return db.prepare('SELECT version, name, applied_at FROM schema_migrations WHERE app=? ORDER BY version').all(String(app));
}

function run(db, app, migrations) {
  const list = (Array.isArray(migrations) ? migrations : []).slice().sort((a, b) => a.v - b.v);
  for (let i = 0; i < list.length; i++) {
    if (!Number.isInteger(list[i].v) || list[i].v < 1) throw new MigrationFailed(app, list[i], new Error('bad version'));
    if (i && list[i].v === list[i - 1].v) throw new MigrationFailed(app, list[i], new Error('duplicate version'));
  }
  const from = currentVersion(db, app);
  const applied = [];
  for (const m of list) {
    if (m.v <= from) continue;
    try {
      db.exec('BEGIN');
      m.up(db);
      db.prepare('INSERT INTO schema_migrations(app, version, name, applied_at) VALUES(?,?,?,?)')
        .run(String(app), m.v, String(m.name || ''), new Date().toISOString());
      db.exec('COMMIT');
      applied.push({ v: m.v, name: m.name || '' });
    } catch (e) {
      try { db.exec('ROLLBACK'); } catch (_) { /* المعاملة اتقفلت خلاص */ }
      throw new MigrationFailed(app, m, e);
    }
  }
  return { app: String(app), from, to: currentVersion(db, app), applied, already: applied.length === 0 };
}

function assertVersion(db, app, expected) {
  const have = currentVersion(db, app);
  if (Number(expected) !== have) {
    const e = new Error('schema mismatch: ' + app + ' عند ' + have + ' والتطبيق متوقع ' + expected + ' — التطبيق مش هيقلع على قاعدة نص مرتحّلة');
    e.name = 'SchemaMismatch';
    throw e;
  }
  return have;
}

function bootOrExit(db, app, migrations, log) {
  const say = typeof log === 'function' ? log : (s) => console.error(s);
  try {
    const r = run(db, app, migrations);
    if (!r.already) say('[migrations] ' + app + ': ' + r.from + ' → ' + r.to + ' (' + r.applied.length + ' applied)');
    return r;
  } catch (e) {
    say('[migrations] فشل ترحيل تطبيق ' + app + ' — التطبيق مش هيقلع. السبب: ' + String(e.message || e));
    say('[migrations] القاعدة رجعت لحالتها قبل الترحيل الفاشل (rollback). صلّح الترحيل وشغّل تاني.');
    if (typeof process !== 'undefined' && process.exit) process.exit(EXIT_MIGRATION_FAILED);
    throw e;
  }
}

// ---------- إضافة أعمدة بأمان (بديل الـtry/catch الفاضي) ----------
// القديم: try { ALTER } catch { /* exists */ } — أي خطأ حقيقي بيتاكل في السكات والقاعدة تفضل نص مرتحّلة.
// الجديد: بنسأل الجدول الأول. العمود موجود = مفيش شغل. مش موجود = بنضيفه، ولو الإضافة فشلت بنرمي.
function hasColumn(db, table, column) {
  const cols = db.prepare('PRAGMA table_info("' + String(table).replace(/"/g, '""') + '")').all();
  return cols.some((c) => String(c.name).toLowerCase() === String(column).toLowerCase());
}
function addColumn(db, table, column, decl) {
  if (hasColumn(db, table, column)) return false;
  db.exec('ALTER TABLE "' + String(table).replace(/"/g, '""') + '" ADD COLUMN "' + String(column).replace(/"/g, '""') + '" ' + String(decl || ''));
  return true;
}
function ensureColumns(db, table, cols) {
  const done = [];
  for (const [col, decl] of cols) if (addColumn(db, table, col, decl)) done.push(col);
  return done;
}

// نفس الفكرة لكن من نص ALTER جاهز (بيستخدمه التكاليف والمخزن اللي عندهم قوائم ALTER في مصفوفات)
function addColumnSql(db, sql) {
  const m = /^\s*ALTER\s+TABLE\s+"?([A-Za-z_][A-Za-z0-9_]*)"?\s+ADD\s+COLUMN\s+"?([A-Za-z_][A-Za-z0-9_]*)"?\s+(.+?)\s*$/i.exec(String(sql || ''));
  if (!m) { const e = new Error('مش قادر أفهم ALTER: ' + String(sql).slice(0, 120)); e.name = 'BadMigrationSql'; throw e; }
  return addColumn(db, m[1], m[2], m[3]);
}

module.exports = { run, assertVersion, bootOrExit, currentVersion, appliedList, hasColumn, addColumn, addColumnSql, ensureColumns, MigrationFailed, EXIT_MIGRATION_FAILED };
