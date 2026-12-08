// مفتاح ربط الكاشير بالحسابات.
// بيتولّد مرة واحدة لكل تنصيب بـ crypto.randomBytes، الهاش بيتخزن في جدول api_keys
// في قاعدة الحسابات، والمفتاح نفسه في إعدادات الكاشير (acc_feed_key).
// ممنوع يتكتب في الكود أو في الريبو أو في أي ملف بيتوزّع.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const sha = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');

function ensureAccKey(dataDir) {
  const accPath = path.join(dataDir, 'accounts.db');
  const cashPath = path.join(dataDir, 'cashier.db');
  if (!fs.existsSync(accPath) || !fs.existsSync(cashPath)) return '';
  let DatabaseSync;
  try { ({ DatabaseSync } = require('node:sqlite')); } catch (e) { return ''; }
  const now = new Date().toISOString();
  let key = '';
  let cash, acc;
  try {
    cash = new DatabaseSync(cashPath);
    cash.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)');
    const row = cash.prepare("SELECT value FROM settings WHERE key='acc_feed_key'").get();
    key = row && row.value ? String(row.value) : '';
    acc = new DatabaseSync(accPath);
    acc.exec('CREATE TABLE IF NOT EXISTS api_keys(source TEXT PRIMARY KEY, hash TEXT, created TEXT, active INT DEFAULT 1)');
    const known = key ? acc.prepare("SELECT hash FROM api_keys WHERE source='cashier' AND active=1").get() : null;
    if (!key || !known || known.hash !== sha(key)) {
      key = crypto.randomBytes(32).toString('hex');
      acc.prepare("INSERT INTO api_keys (source, hash, created, active) VALUES ('cashier', ?, ?, 1) ON CONFLICT(source) DO UPDATE SET hash=excluded.hash, active=1, created=excluded.created").run(sha(key), now);
      cash.prepare("INSERT INTO settings (key, value) VALUES ('acc_feed_key', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(key);
    }
  } catch (e) {
    return '';
  } finally {
    try { if (acc) acc.close(); } catch (e) {}
    try { if (cash) cash.close(); } catch (e) {}
  }
  return key;
}
module.exports = { ensureAccKey };
