#!/usr/bin/env node
/*
 mark-demo.cjs — يعلّم صفوف جلسات الاختبار كديمو من غير ما يعدّل الصفوف نفسها.
 دفتر الحسابات append-only (تريجر journals_no_update بيرفض أي UPDATE)، فالتعليم بيتكتب
 في جدول جانبى: demo_marks(tbl, row_id, marked_at, by) — وده قابل للتراجع بحذف الصف.

 الاستخدام:
   node mark-demo.cjs --db data/accounts.db --table journals --where "source='cashier' AND coalesce(event_id,'')=''" --list
   node mark-demo.cjs --db data/accounts.db --table journals --ids 1,2,3 --apply
   node mark-demo.cjs --db data/accounts.db --table journals --where "day >= '2026-12-05'" --apply
   node mark-demo.cjs --db data/accounts.db --table journals --ids 1,2,3 --unmark --apply
   node mark-demo.cjs --db data/cashier.db --table orders --where "source='pos'" --apply

 الفلتر في الباك-إند:
   coalesce(j.event_id,'') NOT LIKE 'seed-%'
   AND NOT EXISTS (SELECT 1 FROM demo_marks dm WHERE dm.tbl='journals' AND dm.row_id=j.id)
 (شوف realWhere() في apps/accounts/server.js)
*/
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');

const args = process.argv.slice(2);
const val = (k, d) => { const i = args.indexOf('--' + k); if (i < 0) return d; const v = args[i + 1]; return v && !v.startsWith('--') ? v : true; };
const has = (k) => args.includes('--' + k);
const dbPath = val('db');
const table = String(val('table', 'journals'));
const where = val('where', null);
const idsArg = val('ids', null);
const apply = has('apply');
const unmark = has('unmark');
const list = has('list') || !apply;

if (!dbPath || !fs.existsSync(dbPath)) { console.error('استخدم --db مسار القاعدة'); process.exit(1); }
if (idsArg === null && where === null) { console.error('محتاج --ids أو --where'); process.exit(1); }
if (!/^[a-z_][a-z0-9_]*$/i.test(table)) { console.error('اسم جدول غير صالح'); process.exit(1); }

const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
if (apply) {
  for (const sfx of ['', '-wal', '-shm']) { const p = dbPath + sfx; if (fs.existsSync(p)) fs.copyFileSync(p, `${dbPath}.bak-${stamp}${sfx}`); }
  console.log('نسخة احتياطية:', `${dbPath}.bak-${stamp}`);
}

const db = new DatabaseSync(dbPath);
const cols = db.prepare(`PRAGMA table_info(${table})`).all();
if (!cols.length) { console.error('الجدول مش موجود:', table); process.exit(1); }
const hasMarks = db.prepare("SELECT 1 x FROM sqlite_master WHERE type='table' AND name='demo_marks'").get();

const conds = [], params = [];
if (idsArg) {
  const ids = String(idsArg).split(',').map((x) => Number(x.trim())).filter((x) => Number.isInteger(x));
  if (!ids.length) { console.error('--ids فاضي'); process.exit(1); }
  conds.push(`id IN (${ids.map(() => '?').join(',')})`); params.push(...ids);
}
if (where) conds.push(`(${where})`);
const whereSql = conds.length ? conds.join(' AND ') : '1=1';
const rows = db.prepare(`SELECT id FROM ${table} WHERE ${whereSql} ORDER BY id`).all(...params);
const marked = hasMarks ? db.prepare('SELECT row_id FROM demo_marks WHERE tbl=?').all(table).map((r) => r.row_id) : [];
const markedSet = new Set(marked);
console.log(`الجدول ${table} · المرشحون: ${rows.length} · متعلّم قبل كده: ${rows.filter((r) => markedSet.has(r.id)).length}`);
console.log('أول 10:', rows.slice(0, 10).map((r) => r.id).join(', '));
if (list && !apply) { console.log('عرض بس. ضيف --apply عشان التنفيذ.'); db.close(); process.exit(0); }

db.exec('CREATE TABLE IF NOT EXISTS demo_marks(tbl TEXT NOT NULL, row_id INTEGER NOT NULL, marked_at TEXT NOT NULL, by TEXT, PRIMARY KEY(tbl,row_id))');
if (unmark) {
  const del = db.prepare('DELETE FROM demo_marks WHERE tbl=? AND row_id=?');
  for (const r of rows) del.run(table, r.id);
  console.log(`اتشال التعليم عن ${rows.length} صف`);
} else {
  const ins = db.prepare("INSERT OR IGNORE INTO demo_marks(tbl,row_id,marked_at,by) VALUES(?,?,datetime('now'),'mark-demo')");
  for (const r of rows) ins.run(table, r.id);
  console.log(`اتعلّم ${rows.length} صف`);
}
console.log('إجمالي المتعلّم في', table, '=', db.prepare('SELECT COUNT(*) n FROM demo_marks WHERE tbl=?').get(table).n);
db.close();
