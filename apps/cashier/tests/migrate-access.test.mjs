// تست انحدار لترحيل جدول المستخدمين (v2.71).
// الباج اللي اتصلح: الترحيل كان بيعيد بناء users من أعمدة الجدول القديم، والجدول الجديد مش فيه
// كل الأعمدة (زي order_types) → SqliteError: table users has no column named order_types
// والكاشير يقع على أي قاعدة جديدة. التست ده بيعمل قاعدة قديمة بأعمدة ناقصة ويتأكد إن الترحيل بيعدّي.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { migrateAccess } from '../server/access.js';

const require = createRequire(import.meta.url);
const Database = require('../node_modules/better-sqlite3');

const file = path.join(os.tmpdir(), 'migrate-access-test-' + Date.now() + '.db');
const db = new Database(file);
let fails = 0;
const ok = (cond, label, extra) => {
  console.log((cond ? '  OK ' : '  FAIL ') + label + (extra !== undefined ? ' → ' + extra : ''));
  if (!cond) fails++;
};

// قاعدة "قديمة": users بأعمدة قليلة + عمود order_types اللي الجدول الجديد مش فيه
db.exec(`CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  pin TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'cashier' CHECK (role IN ('owner','manager','cashier')),
  is_active INTEGER DEFAULT 1,
  perms TEXT,
  order_types TEXT
)`);
db.prepare("INSERT INTO users(name,pin,role,order_types) VALUES('كاشير تجريبي','1234','cashier','dine_in')").run();

let threw = null;
try {
  migrateAccess(db, (s) => 'x:' + String(s));
} catch (e) {
  threw = e;
}
ok(!threw, 'الترحيل عدّى على قاعدة بأعمدة ناقصة', threw ? threw.message : 'بدون خطأ');

let cols = [];
try { cols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name); } catch (e) { cols = []; }
ok(cols.includes('order_types'), 'عمود order_types فضل موجود', cols.join(','));
ok(cols.includes('username') && cols.includes('password_hash'), 'أعمدة الدخول اتضافت');
let row = null;
try { row = db.prepare('SELECT name, order_types FROM users').get(); } catch (e) { row = null; }
ok(row && row.name === 'كاشير تجريبي', 'الصف القديم فضل زي ما هو', row && row.name);
ok(row && row.order_types === 'dine_in', 'قيمة order_types اتنقلت', row && row.order_types);

db.close();
try { fs.unlinkSync(file); } catch (e) {}
console.log(fails ? '\nفشل ' + fails + ' تحقق' : '\nكله تمام');
process.exit(fails ? 1 : 0);
