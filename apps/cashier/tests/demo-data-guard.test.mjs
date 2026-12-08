// v2.37: التشغيل الحقيقي بيرفض يقوم على قاعدة فيها بيانات عرض، وعلى قاعدة نضيفة بيقوم عادي.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';

const ROOT = path.resolve(import.meta.dirname, '..');
const KEYS = { FH_SHARED_KEY: 'real-shared-key-9f3a1b', FH_FEED_KEY: 'real-feed-key-7c2d4e' };

const run = (dbPath, port, extra = {}) => new Promise((resolve) => {
  const child = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT,
    env: { ...process.env, NODE_ENV: 'production', DB_PATH: dbPath, PORT: String(port), ...KEYS, ...extra },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  child.stdout.on('data', (d) => out += d); child.stderr.on('data', (d) => out += d);
  const timer = setTimeout(() => child.kill(), 15000);
  child.on('exit', (code) => { clearTimeout(timer); resolve({ code, out }); });
});

test('real run refuses a demo database and starts on a clean one', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ch-demo-'));
  const demoCopy = path.join(dir, 'demo.db');
  // قاعدة ديمو طازة من seed التطبيق نفسه (الزيب سورس من غير قواعد بيانات)
  const seeded = spawnSync(process.execPath, ['server/seed.js'], { cwd: ROOT, env: { ...process.env, DB_PATH: demoCopy }, encoding: 'utf8' });
  assert.equal(seeded.status, 0, 'seed failed: ' + (seeded.stderr || '').slice(0, 300));

  const refused = await run(demoCopy, 4781);
  assert.equal(refused.code, 1, 'exits non-zero: ' + refused.out.slice(0, 300));
  assert.match(refused.out, /مرفوض التشغيل في الوضع الحقيقي/);
  assert.match(refused.out, /بيانات عرض/);

  const clean = path.join(dir, 'clean.db');
  fs.copyFileSync(demoCopy, clean);
  const d = new Database(clean);
  d.prepare("UPDATE users SET password_hash = 'x:deadbeef', pin_hash = 'y:deadbeef'").run();
  d.prepare("DELETE FROM api_keys WHERE key IN ('demo-ordering-read-key','CHANGE_ME')").run();
  d.close();

  const started = await run(clean, 4782);
  assert.notEqual(started.code, 1, 'clean database boots: ' + started.out.slice(0, 300));
  assert.match(started.out, /running on http:\/\/localhost:4782/);

  fs.rmSync(dir, { recursive: true, force: true });
});
