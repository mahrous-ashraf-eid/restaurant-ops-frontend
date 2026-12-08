// اختبارات أول تشغيل وسلامة البيانات
// الهدف: نثبت إن التهيئة (seed) بتحصل بس على قاعدة جديدة فعلاً، وإن أي قاعدة فيها بيانات
// (كاملة أو ناقصة) مش بتتستبدل ولا بيتكتب فوقها من غير مسار واضح ونسخة احتياطية ترجع.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const APP = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const SEED = path.join(APP, 'seed.js');
const SERVER = path.join(APP, 'server.js');
const BASE = path.join(APP, 'data', 'base.db');
const { inspect } = require(path.join(APP, 'db-health.js'));

const tmp = (tag) => fs.mkdtempSync(path.join(os.tmpdir(), 'fh-firstrun-' + tag + '-'));
const sha = (p) => {
  const h = require('node:crypto').createHash('sha256');
  h.update(fs.readFileSync(p));
  return h.digest('hex');
};
const runSeed = (db, args = []) => spawnSync(process.execPath, [SEED, ...args], {
  cwd: APP, env: { ...process.env, OWNER_DB: db }, encoding: 'utf8', timeout: 180000,
});

// نسخة صغيرة من القاعدة: الجداول المطلوبة بس + صف مميز نعرف بيه لو البيانات راحت
function makeDb(p, { tables = ['orders', 'order_items', 'branches', 'products', 'categories'], keepWal = false } = {}) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const db = new DatabaseSync(p);
  db.exec('PRAGMA journal_mode=WAL');
  db.exec('PRAGMA wal_autocheckpoint=0');
  if (tables.includes('branches')) db.exec('CREATE TABLE IF NOT EXISTS branches (id INTEGER PRIMARY KEY, name TEXT, currency TEXT)');
  if (tables.includes('orders')) db.exec('CREATE TABLE IF NOT EXISTS orders (id INTEGER PRIMARY KEY, branch_id INTEGER, code TEXT, created INTEGER, status TEXT, total REAL, cost REAL)');
  for (const t of ['order_items', 'products', 'categories']) if (tables.includes(t)) db.exec(`CREATE TABLE IF NOT EXISTS ${t} (id INTEGER PRIMARY KEY, x TEXT)`);
  if (tables.includes('users')) db.exec('CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, username TEXT)');
  if (tables.includes('branches')) db.prepare("INSERT INTO branches(id,name,currency) VALUES(1,'فرع اختبار','EGP')").run();
  if (tables.includes('orders')) db.prepare("INSERT INTO orders(id,branch_id,code,created,status,total,cost) VALUES(1,1,'MARKER-ROW',?, 'delivered',123,45)").run(Date.now());
  if (keepWal) {
    // نسيب الاتصال مفتوح وننسخ الملفات: ده بيحاكي قاعدة شغالة الـ WAL بتاعها لسه فيه بيانات
    // ملتزمة ومش مدموجة في الملف الرئيسي
    const copy = (ext) => { if (fs.existsSync(p + ext)) fs.copyFileSync(p + ext, p + '.open' + ext); };
    db.prepare("INSERT INTO orders(id,branch_id,code,created,status,total,cost) VALUES(2,1,'WAL-ONLY-ROW',?, 'delivered',77,21)").run(Date.now());
    copy('');
    for (const ext of ['-wal', '-shm']) copy(ext);
    db.close();
    for (const ext of ['', '-wal', '-shm']) {
      const from = p + '.open' + ext;
      if (fs.existsSync(from)) fs.renameSync(from, p + ext);
      else { try { fs.unlinkSync(p + ext); } catch (e) {} }
    }
    return;
  }
  db.close();
}

function countRows(p, sql) {
  const db = new DatabaseSync(p);
  try { const r = db.prepare(sql).get(); return r ? Object.values(r)[0] : null; } finally { db.close(); }
}

test('1) قاعدة جديدة تماماً: التهيئة بتشتغل والقاعدة تبقى جاهزة ومعلّمة ديمو', () => {
  const dir = tmp('fresh');
  const db = path.join(dir, 'owner.db');
  assert.equal(inspect(db).state, 'missing');
  const r = runSeed(db);
  assert.equal(r.status, 0, r.stderr);
  const st = inspect(db);
  assert.equal(st.state, 'ready');
  assert.equal(st.demo, true, 'قاعدة جديدة لازم تتعلّم ديمو');
  assert.ok(countRows(db, 'SELECT COUNT(*) c FROM orders') > 1000);
  assert.equal(countRows(db, "SELECT COUNT(*) c FROM employees"), 18);
  assert.equal(fs.existsSync(path.join(dir, 'backups')), false, 'مفيش نسخة احتياطية لملف مكانش موجود');
});

test('2) قاعدة فيها بيانات + WAL: مفيش استبدال، والبيانات (بما فيها الـ WAL) بتفضل زي ما هي', () => {
  const dir = tmp('wal');
  const db = path.join(dir, 'owner.db');
  makeDb(db, { keepWal: true });
  assert.ok(fs.existsSync(db + '-wal'), 'الاختبار محتاج ملف WAL');
  assert.equal(countRows(db, "SELECT COUNT(*) c FROM orders WHERE code='WAL-ONLY-ROW'"), 1, 'الصف اللي في الـ WAL لازم يبان قبل أي حاجة');

  const st = inspect(db);
  assert.equal(st.state, 'ready');
  assert.equal(st.demo, false, 'قاعدة فيها بيانات مش معلّمة ديمو');

  const r = runSeed(db);
  assert.equal(r.status, 3, 'لازم ترفض: ' + r.stdout + r.stderr);
  assert.match(r.stderr, /مفيش استبدال/);
  // مفيش استبدال: نفس الصفوف زي ما هي، ومفيش جداول التهيئة (employees) ظهرت
  assert.equal(countRows(db, 'SELECT COUNT(*) c FROM orders'), 2, 'عدد الطلبات اتغير!');
  assert.equal(countRows(db, "SELECT COUNT(*) c FROM orders WHERE code='MARKER-ROW'"), 1);
  assert.equal(countRows(db, "SELECT COUNT(*) c FROM orders WHERE code='WAL-ONLY-ROW'"), 1, 'صف الـ WAL ضاع!');
  assert.equal(countRows(db, "SELECT COUNT(*) c FROM sqlite_master WHERE type='table' AND name='employees'"), 0, 'التهيئة اشتغلت رغم إن فيه بيانات!');
  assert.equal(fs.existsSync(path.join(dir, 'backups')), false, 'مفيش استبدال يعني مفيش نسخة احتياطية');
});

test('3) قاعدة ناقصة الجداول: مفيش تهيئة فوقها، السيرفر بيوقف برسالة واضحة والملف زي ما هو', () => {
  const dir = tmp('partial');
  const db = path.join(dir, 'owner.db');
  makeDb(db, { tables: ['users'] });
  assert.equal(inspect(db).state, 'partial');

  const r = runSeed(db);
  assert.equal(r.status, 3, r.stdout + r.stderr);
  assert.match(r.stderr, /ناقصة/);
  assert.equal(countRows(db, "SELECT COUNT(*) c FROM sqlite_master WHERE type='table' AND name='users'"), 1, 'جدول المستخدمين ضاع');
  assert.equal(countRows(db, "SELECT COUNT(*) c FROM sqlite_master WHERE type='table' AND name='orders'"), 0, 'التهيئة اشتغلت على قاعدة ناقصة!');

  const srv = spawnSync(process.execPath, [SERVER], {
    cwd: APP, env: { ...process.env, OWNER_DB: db, PORT: '8199' }, encoding: 'utf8', timeout: 60000,
  });
  assert.equal(srv.status, 1, 'السيرفر لازم يوقف: ' + srv.stdout + srv.stderr);
  assert.match(srv.stderr, /قاعدة البيانات مش جاهزة/);
  assert.match(srv.stderr, /--force/);
  assert.equal(countRows(db, "SELECT COUNT(*) c FROM sqlite_master WHERE type='table' AND name='users'"), 1, 'السيرفر لمس الملف!');
  assert.equal(countRows(db, "SELECT COUNT(*) c FROM sqlite_master WHERE type='table' AND name='orders'"), 0, 'السيرفر جهز القاعدة رغم إنها ناقصة!');
});

test('4) --force على قاعدة ناقصة: نسخة احتياطية كاملة (وموجودة الصف القديم) وبعدها تهيئة', () => {
  const dir = tmp('force');
  const db = path.join(dir, 'owner.db');
  makeDb(db, { tables: ['users'] });
  const r = runSeed(db, ['--force']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /backup: /);

  const backups = fs.readdirSync(path.join(dir, 'backups')).filter(f => f.endsWith('.bak'));
  assert.equal(backups.length, 1, 'لازم نسخة احتياطية واحدة');
  const bk = path.join(dir, 'backups', backups[0]);
  // نسترجع النسخة في مكان نضيف ونتأكد إن البيانات القديمة موجودة فيها
  const rest = tmp('restore');
  const restDb = path.join(rest, 'owner.db');
  fs.copyFileSync(bk, restDb);
  for (const ext of ['-wal', '-shm']) if (fs.existsSync(bk + ext)) fs.copyFileSync(bk + ext, restDb + ext);
  assert.equal(countRows(restDb, "SELECT COUNT(*) c FROM users"), 0, 'النسخة الاحتياطية لازم تتفتح كقاعدة سليمة');
  assert.ok(countRows(restDb, "SELECT COUNT(*) c FROM sqlite_master WHERE type='table'") >= 1);

  const st = inspect(db);
  assert.equal(st.state, 'ready');
  assert.equal(st.demo, true);
  assert.ok(countRows(db, 'SELECT COUNT(*) c FROM orders') > 1000);
});

test('5) قاعدة ديمو قديمة (مفيش طلبات النهاردة): التجديد بيحصل مع نسخة احتياطية', async () => {
  const dir = tmp('demo');
  const db = path.join(dir, 'owner.db');
  makeDb(db, {}); // الجداول المطلوبة موجودة
  const d = new DatabaseSync(db);
  d.exec('CREATE TABLE IF NOT EXISTS app_meta(key TEXT PRIMARY KEY, value TEXT)');
  d.prepare("INSERT INTO app_meta(key,value) VALUES('demo','1')").run();
  // نخلي كل الطلبات قديمة عشان نجهز سيناريو "بيانات العرض بايتة"
  d.prepare('UPDATE orders SET created = ?').run(Date.now() - 40 * 86400000);
  d.close();
  assert.equal(inspect(db).demo, true);

  const srv = spawn(process.execPath, [SERVER], {
    cwd: APP, env: { ...process.env, OWNER_DB: db, PORT: '8198' }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  srv.stdout.on('data', b => { out += b.toString(); });
  srv.stderr.on('data', b => { out += b.toString(); });
  // نستنى لحد ما سطر التجديد يظهر ولحد ما التهيئة تخلص (مش مهلة ثابتة)
  let seen = false, ready = false;
  for (let i = 0; i < 90; i++) {
    await new Promise(r => setTimeout(r, 1000));
    if (/seeding \(demo data stale\)/.test(out)) seen = true;
    if (seen) {
      // القفل بيبقى محجوز لحد ما السيرفر يقلع فعلاً (المهيئ شغال بقفل كتابة + فهارس الأداء بتتبنى بعده)،
      // فالاستعداد الحقيقي = سطر الإقلاع، مش مجرد ظهور الصفوف
      try { if (/Nour El Bahr owner app on/.test(out) && inspect(db).state === 'ready' && countRows(db, 'SELECT COUNT(*) c FROM orders') > 1000) { ready = true; break; } } catch (e) {}
    }
  }
  srv.kill('SIGTERM');
  await new Promise(r => setTimeout(r, 1500));
  assert.ok(seen, 'التجديد لازم يحصل لقاعدة ديمو: ' + out);
  assert.ok(ready, 'التهيئة ما خلصتش: ' + out);
  assert.ok(fs.existsSync(path.join(dir, 'backups')), 'التجديد لازم ياخد نسخة احتياطية');
  const st = inspect(db);
  assert.equal(st.state, 'ready');
  assert.ok(countRows(db, 'SELECT COUNT(*) c FROM orders') > 1000, 'البيانات اتجددت');
});
