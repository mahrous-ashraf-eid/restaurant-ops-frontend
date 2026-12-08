// اختبارات إضافية لسلامة الاستبدال: استعادة نسخة احتياطية لقاعدة فيها WAL،
// منع تشغيل seed متزامن مع سيرفر فاتح نفس القاعدة، وعدم التجديد التلقائي بعد بيانات المستخدم.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const APP = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const SEED = path.join(APP, 'seed.js');
const SERVER = path.join(APP, 'server.js');
const { inspect } = require(path.join(APP, 'db-health.js'));

const tmp = (tag) => fs.mkdtempSync(path.join(os.tmpdir(), 'fh-safety-' + tag + '-'));
const runSeed = (db, args = []) => spawnSync(process.execPath, [SEED, ...args], {
  cwd: APP, env: { ...process.env, OWNER_DB: db }, encoding: 'utf8', timeout: 180000,
});
const countRows = (p, sql) => {
  const db = new DatabaseSync(p);
  try { const r = db.prepare(sql).get(); return r ? Object.values(r)[0] : null; } finally { db.close(); }
};

// قاعدة صغيرة: الجداول المطلوبة + صفوف مميزة. مع keepWal بنسيب صف ملتزم في الـ WAL مش مدموج.
function makeDb(p, { keepWal = false } = {}) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const db = new DatabaseSync(p);
  db.exec('PRAGMA journal_mode=WAL');
  db.exec('PRAGMA wal_autocheckpoint=0');
  db.exec('CREATE TABLE IF NOT EXISTS branches (id INTEGER PRIMARY KEY, name TEXT, currency TEXT)');
  db.exec('CREATE TABLE IF NOT EXISTS orders (id INTEGER PRIMARY KEY, branch_id INTEGER, code TEXT, created INTEGER, status TEXT, total REAL, cost REAL)');
  for (const t of ['order_items', 'products', 'categories']) db.exec(`CREATE TABLE IF NOT EXISTS ${t} (id INTEGER PRIMARY KEY, x TEXT)`);
  db.prepare("INSERT INTO branches(id,name,currency) VALUES(1,'فرع اختبار','EGP')").run();
  db.prepare("INSERT INTO orders(id,branch_id,code,created,status,total,cost) VALUES(1,1,'MARKER-ROW',?,'delivered',123,45)").run(Date.now());
  if (keepWal) {
    db.prepare("INSERT INTO orders(id,branch_id,code,created,status,total,cost) VALUES(2,1,'WAL-ONLY-ROW',?,'delivered',77,21)").run(Date.now());
    const copy = (ext) => { if (fs.existsSync(p + ext)) fs.copyFileSync(p + ext, p + '.open' + ext); };
    copy(''); for (const ext of ['-wal', '-shm']) copy(ext);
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

function markDemo(p, extra = {}) {
  const d = new DatabaseSync(p);
  d.exec('CREATE TABLE IF NOT EXISTS app_meta(key TEXT PRIMARY KEY, value TEXT)');
  d.prepare("INSERT INTO app_meta(key,value) VALUES('demo','1') ON CONFLICT(key) DO UPDATE SET value='1'").run();
  for (const [k, v] of Object.entries(extra)) d.prepare('INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, v);
  d.close();
}

test('6) --force على قاعدة فيها WAL: النسخة الاحتياطية بترجع ومعاها المعاملة الملتزمة', () => {
  const dir = tmp('walforce');
  const db = path.join(dir, 'owner.db');
  makeDb(db, { keepWal: true });
  assert.ok(fs.existsSync(db + '-wal'), 'محتاجين WAL في السيناريو ده');
  const r = runSeed(db, ['--force']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const backups = fs.readdirSync(path.join(dir, 'backups')).filter(f => f.endsWith('.bak'));
  assert.equal(backups.length, 1);
  const bk = path.join(dir, 'backups', backups[0]);
  assert.ok(fs.existsSync(bk + '-wal'), 'النسخة الاحتياطية لازم تشمل ملف الـ WAL');
  const rest = tmp('restorewal');
  const restDb = path.join(rest, 'owner.db');
  fs.copyFileSync(bk, restDb);
  for (const ext of ['-wal', '-shm']) if (fs.existsSync(bk + ext)) fs.copyFileSync(bk + ext, restDb + ext);
  assert.equal(countRows(restDb, "SELECT COUNT(*) c FROM orders WHERE code='WAL-ONLY-ROW'"), 1, 'المعاملة اللي كانت في الـ WAL ضاعت من النسخة!');
  assert.equal(countRows(restDb, "SELECT COUNT(*) c FROM orders WHERE code='MARKER-ROW'"), 1);
});

test('7) seed مستقل ما يشتغلش وسيرفر تاني فاتح نفس القاعدة', async () => {
  const dir = tmp('lock');
  const db = path.join(dir, 'owner.db');
  makeDb(db, {});
  markDemo(db);
  const d = new DatabaseSync(db);
  d.prepare("INSERT INTO orders(id,branch_id,code,created,status,total,cost) VALUES(3,1,'TODAY-ROW',?,'delivered',50,10)").run(Date.now());
  d.close();
  const srv = spawn(process.execPath, [SERVER], { cwd: APP, env: { ...process.env, OWNER_DB: db, PORT: '8197' }, stdio: 'ignore' });
  try {
    let locked = false;
    for (let i = 0; i < 30; i++) { await new Promise(r => setTimeout(r, 500)); if (fs.existsSync(db + '.lock')) { locked = true; break; } }
    assert.ok(locked, 'السيرفر لازم ياخد قفل على القاعدة');
    const r = runSeed(db, ['--force']);
    assert.equal(r.status, 4, 'seed لازم يرفض والقاعدة مفتوحة: ' + r.stdout + r.stderr);
    assert.match(r.stderr, /عملية تانية/);
    assert.equal(countRows(db, "SELECT COUNT(*) c FROM orders WHERE code='TODAY-ROW'"), 1, 'البيانات اتغيرت!');
    assert.equal(countRows(db, "SELECT COUNT(*) c FROM sqlite_master WHERE type='table' AND name='employees'"), 0, 'التهيئة اشتغلت رغم إن القاعدة مفتوحة!');
  } finally { srv.kill('SIGTERM'); }
});

test('8) علامة ديمو + بيانات مستخدم: مفيش تجديد تلقائي حتى لو مفيش طلبات النهاردة', async () => {
  const dir = tmp('userdata');
  const db = path.join(dir, 'owner.db');
  makeDb(db, {});
  markDemo(db, { user_data: '1' });
  const d = new DatabaseSync(db);
  d.prepare('UPDATE orders SET created = ?').run(Date.now() - 40 * 86400000);
  d.close();
  const info = inspect(db);
  assert.equal(info.demo, true);
  assert.equal(info.userData, true);
  const srv = spawn(process.execPath, [SERVER], { cwd: APP, env: { ...process.env, OWNER_DB: db, PORT: '8196' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  srv.stdout.on('data', b => { out += b.toString(); });
  srv.stderr.on('data', b => { out += b.toString(); });
  await new Promise(r => setTimeout(r, 6000));
  srv.kill('SIGTERM');
  assert.doesNotMatch(out, /seeding \(demo data stale\)/, 'مفيش تجديد مسموح بعد بيانات المستخدم: ' + out);
  assert.equal(fs.existsSync(path.join(dir, 'backups')), false, 'مفيش استبدال يعني مفيش نسخة احتياطية');
  assert.equal(countRows(db, "SELECT COUNT(*) c FROM sqlite_master WHERE type='table' AND name='employees'"), 0, 'التهيئة اشتغلت!');
  assert.equal(countRows(db, "SELECT COUNT(*) c FROM orders WHERE code='MARKER-ROW'"), 1, 'البيانات ضاعت!');
});
