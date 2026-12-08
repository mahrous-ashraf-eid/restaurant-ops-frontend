#!/usr/bin/env node
'use strict';
/* v3.52 — مفيش كلمة سر ديمو معروفة جوه أي قاعدة بتتشحن.
   التطبيقات كانت بتتشحن بحسابات بكلمات سر معروفة (demo-owner-123 في الكاشير، demo-1234 في طقم، ...).
   الأداة دي بتشتغل في أول تشغيل على جهاز المستخدم: بتجرّب الكلمات المعروفة على كل حساب بكلمة سر حقيقية،
   ولو واحدة منها نفعت بتستبدلها بكلمة سر عشوائية وتكتبها في data/credentials.txt (اللي مش بيتشحن).
   آمنة على التكرار: لو مفيش حساب بكلمة سر معروفة، مابتلمسش حاجة. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.resolve(__dirname, '..');
const DATA = process.env.FH_DATA_DIR || path.join(ROOT, 'data'); // FH_DATA_DIR للاختبار بس
const CRED = path.join(DATA, 'credentials.txt');

// الكلمات اللي كانت معروفة/متشحنة في نسخ قديمة — أي حساب لسه بيفتح بواحدة منها بيتغيّر
const KNOWN = [
  'demo-1234', 'demo-owner-123', 'demo-manager-123', 'demo-cashier-123', 'demo-gm-123',
  'demo-123', 'demo-owner', 'demo1234', 'demo',
  'owner123', 'admin123', 'password', '12345678', '123456789', 'change-me',
  'wakeel_app_dev', 'wakeel_auth_dev', 'wakeel_platform_dev', '1111', '0000', '1234',
];

// طقم بيستخدم argon2 (غالي): بنجرّب بس كلمات الديمو اللي طقم اتشحن بيها فعلًا
const ARGON_KNOWN = ['demo-1234', 'demo-owner-123', 'demo-123'];

const MARK = path.join(DATA, '.demo-logins-rotated');

// v3.53: أرقام سر الكاشير المعروفة اللي كانت بتتشحن — بتتبدّل بأرقام عشوائية لكل حساب
const KNOWN_PINS = ['2222', '1111', '3333'];

function rotateKnownPins() {
  const f = path.join(DATA, 'cashier.db');
  if (!fs.existsSync(f)) return [];
  const db = openDb(f);
  if (!db) return [];
  const out = [];
  try {
    const rows = db.prepare("SELECT id, name, username, role, pin_hash FROM users WHERE pin_hash IS NOT NULL AND pin_hash <> ''").all();
    for (const r of rows) {
      const parts = String(r.pin_hash).split(':');
      if (parts.length !== 2) continue;
      const salt = parts[0], hex = parts[1];
      const hit = KNOWN_PINS.find((p) => {
        try { return crypto.timingSafeEqual(Buffer.from(scryptHex(p, salt), 'hex'), Buffer.from(hex, 'hex')); } catch (e) { return false; }
      });
      if (!hit) continue;
      const np = String(crypto.randomInt(0, 10000)).padStart(4, '0');
      const s2 = crypto.randomBytes(8).toString('hex');
      db.prepare("UPDATE users SET pin = 'hashed', pin_hash = ? WHERE id = ?").run(s2 + ':' + scryptHex(np, s2), r.id);
      out.push({ name: r.name, username: r.username, role: r.role, pin: np });
    }
  } catch (e) { /* قاعدة قديمة من غير pin_hash */ }
  try { db.close(); } catch (e) {}
  return out;
}

const scryptHex = (pw, salt) => crypto.scryptSync(String(pw), salt, 32).toString('hex');
const newPw = () => crypto.randomBytes(9).toString('base64url');
const eq = (a, b) => {
  const x = Buffer.from(String(a), 'hex'), y = Buffer.from(String(b), 'hex');
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
};

function openDb(file) {
  if (!fs.existsSync(file)) return null;
  try { return new DatabaseSync(file); } catch (e) { return null; }
}

function cols(db) {
  try { return db.prepare('pragma table_info(users)').all().map((c) => c.name); } catch (e) { return []; }
}

// يرجّع كلمة السر المعروفة اللي الحساب بيفتح بيها، أو null
function matchesKnownScrypt(hash, salt) {
  if (!hash || !hash.includes(':') || /^sso\$/.test(hash)) return null;
  const [hSalt, hHex] = hash.split(':');
  for (const pw of KNOWN) if (eq(hHex, scryptHex(pw, hSalt))) return pw;
  return null;
}
function matchesKnownSaltHash(hash, salt) {
  if (!hash || !salt || /^sso/.test(hash)) return null;
  for (const pw of KNOWN) if (eq(hash, scryptHex(pw, salt))) return pw;
  return null;
}

async function argon2Check() {
  try { return require(path.join(ROOT, 'apps', 'taqum', 'node_modules', 'argon2')); } catch (e) {
    try { return require('argon2'); } catch (e2) { return null; }
  }
}

async function rotate() {
  const out = [];
  const skipped = [];

  // الكاشير — password_hash بصيغة salt:hex
  {
    const db = openDb(path.join(DATA, 'cashier.db'));
    if (db) {
      for (const r of db.prepare('SELECT id, username, password_hash FROM users').all()) {
        if (!matchesKnownScrypt(r.password_hash, null)) continue;
        const salt = crypto.randomBytes(8).toString('hex');
        const pw = newPw();
        db.prepare('UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?')
          .run(salt + ':' + scryptHex(pw, salt), r.id);
        out.push({ app: 'الكاشير', username: r.username, password: pw });
      }
      db.close();
    }
  }

  // المخزن — salt + hash
  {
    const db = openDb(path.join(DATA, 'warehouse.db'));
    if (db) {
      for (const r of db.prepare('SELECT id, username, salt, hash FROM users').all()) {
        if (!matchesKnownSaltHash(r.hash, r.salt)) continue;
        const salt = crypto.randomBytes(16).toString('hex');
        const pw = newPw();
        db.prepare('UPDATE users SET salt = ?, hash = ?, must_change = 1 WHERE id = ?').run(salt, scryptHex(pw, salt), r.id);
        out.push({ app: 'المخزن', username: r.username, password: pw });
      }
      db.close();
    }
  }

  // التكاليف — pw بصيغة salt:hex
  {
    const db = openDb(path.join(DATA, 'cost.db'));
    if (db) {
      const c = cols(db);
      if (c.includes('pw')) for (const r of db.prepare('SELECT id, username, pw FROM users').all()) {
        if (!matchesKnownScrypt(r.pw, null)) continue;
        const salt = crypto.randomBytes(16).toString('hex');
        const pw = newPw();
        db.prepare('UPDATE users SET pw = ?, must_change = 1 WHERE id = ?').run(salt + ':' + scryptHex(pw, salt), r.id);
        out.push({ app: 'التكاليف', username: r.username, password: pw });
      }
      db.close();
    }
  }

  // طقم — argon2id
  {
    const argon2 = fs.existsSync(MARK) ? null : await argon2Check();
    const db = openDb(path.join(DATA, 'taqum.db'));
    if (db && !argon2) db.close();
    if (db && argon2) {
      const seen = new Map(); // هاش → كلمة السر المعروفة اللي فتحته (الديمو بيستخدم نفس الكلمة لحسابات كتير)
      const hits = [];        // الكلمات اللي نفعِت قبل كده: بتتجرّب الأول
      for (const r of db.prepare('SELECT id, username, password_hash FROM users').all()) {
        const h = String(r.password_hash || '');
        if (!h.startsWith('$argon2')) continue;
        let hit = seen.has(h) ? seen.get(h) : null;
        if (!seen.has(h)) {
          for (const pw of hits.concat(ARGON_KNOWN)) {
            try { if (await argon2.verify(h, pw)) { hit = pw; hits.push(pw); break; } } catch (e) { break; }
          }
          seen.set(h, hit);
        }
        if (!hit) continue;
        const pw = newPw();
        db.prepare('UPDATE users SET password_hash = ?, must_change = 1 WHERE id = ?').run(await argon2.hash(pw, { type: argon2.argon2id }), r.id);
        out.push({ app: 'طقم', username: r.username, password: pw });
      }
      db.close();
    } else if (db) { skipped.push('طقم: argon2 مش متاح'); db.close(); }
  }

  // تطبيق المالك — pass_hash + salt
  {
    const db = openDb(path.join(DATA, 'owner.db'));
    if (db) {
      const c = cols(db);
      if (c.includes('pass_hash')) for (const r of db.prepare('SELECT id, username, pass_hash, salt FROM users').all()) {
        if (!matchesKnownSaltHash(r.pass_hash, r.salt)) continue;
        const salt = crypto.randomBytes(16).toString('hex');
        const pw = newPw();
        db.prepare('UPDATE users SET pass_hash = ?, salt = ?, must_change = 1 WHERE id = ?').run(scryptHex(pw, salt), salt, r.id);
        out.push({ app: 'تطبيق المالك', username: r.username, password: pw });
      }
      db.close();
    }
  }

  // نسخ احتياطية/بذور قديمة بتتشحن مع الحزمة ولسه فيها كلمات الديمو المعروفة
  {
    const extras = [];
    const push = (f) => { if (fs.existsSync(f)) extras.push(f); };
    push(path.join(DATA, 'cashier.db.pre-est-recipes'));
    push(path.join(DATA, 'demo.db'));
    push(path.join(ROOT, 'apps', 'cashier', 'data', 'demo.db'));
    push(path.join(ROOT, 'apps', 'cashier', 'data', 'demo.db.pre-est-recipes'));
    try { for (const f of fs.readdirSync(path.join(DATA, 'backups'))) if (/\.db$/.test(f)) push(path.join(DATA, 'backups', f)); } catch (e) {}
    for (const file of extras) {
      const db = openDb(file);
      if (!db) continue;
      let touched = 0;
      try {
        for (const r of db.prepare('SELECT id, username, password_hash FROM users').all()) {
          if (!matchesKnownScrypt(r.password_hash, null)) continue;
          const salt = crypto.randomBytes(8).toString('hex');
          db.prepare('UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?')
            .run(salt + ':' + scryptHex(newPw(), salt), r.id);
          touched++;
        }
      } catch (e) { /* ملف مش من شكل الكاشير */ }
      db.close();
      if (touched) out.push({ app: path.basename(file), username: '(' + touched + ' حساب قديم)', password: '—' });
    }
  }

  // حسابات المالك المحلية في التطبيقات اللي دخولها من القاعدة نفسها: كلمة سرها = PW_* المحلي (مش PWD)
  {
    const secPath = path.join(DATA, '.secrets');
    const sec = {};
    try {
      for (const line of fs.readFileSync(secPath, 'utf8').split('\n')) {
        const i = line.indexOf('='); if (i > 0) sec[line.slice(0, i).trim()] = line.slice(i + 1).trim();
      }
    } catch (e) {}
    const targets = [
      { app: 'الكاشير', file: 'cashier.db', col: 'password_hash', saltCol: null, key: 'PW_CASHIER' },
      { app: 'المخزن', file: 'warehouse.db', col: 'hash', saltCol: 'salt', key: 'PW_WAREHOUSE' },
      { app: 'التكاليف', file: 'cost.db', col: 'pw', saltCol: null, key: 'PW_COST' },
    ];
    for (const t of targets) {
      const pw = sec[t.key];
      if (!pw || pw.length < 8) continue;
      const db = openDb(path.join(DATA, t.file));
      if (!db) continue;
      const row = db.prepare('SELECT id, ' + (t.saltCol ? t.saltCol + ', ' : '') + t.col + ' AS cur FROM users WHERE username = \'owner\'').get();
      if (row) {
        // لو الحساب أصلاً على كلمة سر التطبيق المحلية، مفيش حاجة تتغيّر (عشان مايتطبعش كل تشغيل)
        const already = t.saltCol
          ? (row.cur && row[t.saltCol] && eq(row.cur, scryptHex(pw, row[t.saltCol])))
          : (String(row.cur || '').includes(':') && eq(String(row.cur).split(':')[1], scryptHex(pw, String(row.cur).split(':')[0])));
        if (!already) {
          if (t.saltCol) {
            const salt = crypto.randomBytes(16).toString('hex');
            db.prepare('UPDATE users SET ' + t.saltCol + ' = ?, ' + t.col + ' = ? WHERE id = ?').run(salt, scryptHex(pw, salt), row.id);
          } else {
            const salt = crypto.randomBytes(16).toString('hex');
            db.prepare('UPDATE users SET ' + t.col + ' = ? WHERE id = ?').run(salt + ':' + scryptHex(pw, salt), row.id);
          }
          out.push({ app: t.app, username: 'owner', password: pw });
        }
      }
      db.close();
    }
  }

  try { if (!fs.existsSync(MARK)) fs.writeFileSync(MARK, new Date().toISOString() + '\n'); } catch (e) {}

  if (out.length) {
    const lines = ['', '--- كلمات سر حسابات التطبيقات المحلية (اتغيّرت في أول تشغيل: كانت كلمات ديمو معروفة) ---'];
    for (const r of out) lines.push(r.app + ' · ' + r.username + ': ' + r.password);
    try { fs.appendFileSync(CRED, lines.join('\n') + '\n', { mode: 0o600 }); } catch (e) {}
    console.log('');
    console.log('كلمات سر التطبيقات القديمة (المعروفة) اتغيّرت — الحسابات دي بتدخل من الهب زي الباقي:');
    for (const r of out) console.log('  ' + r.app + ' · ' + r.username + ': ' + r.password);
    console.log('(نفس البيانات اتكتبت في data/credentials.txt)');
    console.log('');
  }
  // v3.53: أرقام سر الكاشير المعروفة بتتبدّل هنا — بتتطبع مرة واحدة وبتتكتب في credentials.txt
  const pins = rotateKnownPins();
  if (pins.length) {
    const pl = ['', '--- أرقام سر الكاشير (اتغيّرت في أول تشغيل: كانت 2222/1111/3333) ---'];
    for (const p of pins) pl.push((p.name || p.username) + ' (' + (p.username || p.role) + '): ' + p.pin);
    pl.push('غيّرها من شاشة المستخدمين في الهب بعد أول دخول.');
    try { fs.appendFileSync(CRED, pl.join('\n') + '\n', { mode: 0o600 }); } catch (e) {}
    console.log('');
    console.log('أرقام سر الكاشير القديمة (المعروفة) اتغيّرت — بتتطبع مرة واحدة بس:');
    for (const p of pins) console.log('  ' + (p.name || p.username) + ' (' + (p.username || p.role) + '): ' + p.pin);
  }
  return { rotated: out, skipped, pins };
}

module.exports = { run: rotate, KNOWN };

if (require.main === module) {
  rotate().then((r) => {
    console.log('اتغيّر ' + r.rotated.length + ' حساب' + (r.skipped.length ? ' — ' + r.skipped.join('، ') : ''));
  }).catch((e) => { console.error('فشل: ' + e.message); process.exit(1); });
}
