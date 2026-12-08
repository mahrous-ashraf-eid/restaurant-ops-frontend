// طبقة قاعدة البيانات للكاشير والصفحة الرئيسية.
// الأصل: better-sqlite3 (مكتبة native). لو مش متسطبة أو مش شغالة (مثلاً ويندوز من غير أدوات بناء)،
// أو لو FH_SQLITE=node، بنستخدم node:sqlite المدمج في Node 22.13+ بنفس الواجهة (prepare/get/all/run/exec/pragma/transaction).
// ملفات القاعدة نفسها بنفس صيغة SQLite، فالانتقال بين الاتنين مفيهوش أي تحويل.
'use strict';

let Native = null;
if (process.env.FH_SQLITE !== 'node') {
  try {
    const N = require('better-sqlite3');
    new N(':memory:').close(); // يتأكد إن الملف الـ native بيتحمّل فعلاً
    Native = N;
  } catch (e) { Native = null; }
}
if (Native) { module.exports = Native; module.exports.engine = 'better-sqlite3'; return; }

const { DatabaseSync } = require('node:sqlite');

const plain = (r) => (r == null ? r : Object.assign({}, r));
function norm(args) {
  const out = [];
  for (const a of args) {
    if (Array.isArray(a)) out.push(...a);
    else if (typeof a === 'boolean') out.push(a ? 1 : 0);
    else out.push(a);
  }
  return out;
}

class Statement {
  constructor(st) { this.st = st; }
  get(...a) { return plain(this.st.get(...norm(a))); }
  all(...a) { return this.st.all(...norm(a)).map(plain); }
  run(...a) {
    const r = this.st.run(...norm(a));
    return { changes: Number(r.changes), lastInsertRowid: r.lastInsertRowid };
  }
  *iterate(...a) { for (const r of this.st.all(...norm(a))) yield plain(r); }
}

class Database {
  constructor(file, opts) {
    const o = opts || {};
    this.db = new DatabaseSync(file, o.readonly ? { readOnly: true } : {});
    this._depth = 0;
    this._sp = 0;
    this.name = file;
    if (!o.readonly) { try { this.db.exec('PRAGMA busy_timeout = 5000'); } catch (e) {} }
  }
  get open() { return this.db.isOpen !== false; }
  get inTransaction() { return this._depth > 0; }
  prepare(sql) { return new Statement(this.db.prepare(sql)); }
  exec(sql) { this.db.exec(sql); return this; }
  pragma(str, opts) {
    const rows = this.db.prepare('PRAGMA ' + str).all().map(plain);
    if (opts && opts.simple) { const f = rows[0]; return f ? Object.values(f)[0] : undefined; }
    return rows;
  }
  close() { this.db.close(); return this; }
  transaction(fn) {
    const self = this;
    const make = (begin) => function (...args) {
      const nested = self._depth > 0;
      const sp = 'fh_sp' + (++self._sp);
      self.db.exec(nested ? 'SAVEPOINT ' + sp : begin);
      self._depth++;
      try {
        const r = fn.apply(this, args);
        self._depth--;
        self.db.exec(nested ? 'RELEASE ' + sp : 'COMMIT');
        return r;
      } catch (e) {
        self._depth--;
        try { self.db.exec(nested ? 'ROLLBACK TO ' + sp + '; RELEASE ' + sp : 'ROLLBACK'); } catch (_) {}
        throw e;
      }
    };
    const t = make('BEGIN');
    t.deferred = t;
    t.immediate = make('BEGIN IMMEDIATE');
    t.exclusive = make('BEGIN EXCLUSIVE');
    return t;
  }
}
module.exports = Database;
module.exports.engine = 'node:sqlite';
