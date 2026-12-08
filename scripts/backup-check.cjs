#!/usr/bin/env node
/**
 * v3.89 — بصمة أرقام المنظومة. بتتقرا قبل النسخة الاحتياطية وبعد الاسترجاع، ولازم تتطابق.
 *
 *   node scripts/backup-check.cjs            # بصمة الشجرة دي
 *   node scripts/backup-check.cjs --json     # نفس الحاجة JSON للقارن الآلي
 *   node scripts/backup-check.cjs --root DIR # بصمة شجرة تانية (مقارنة)
 */
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const ri = args.indexOf('--root');
const root = ri >= 0 ? args[ri + 1] : ROOT;

function one(db, sql, params = []) { try { return db.prepare(sql).get(...params); } catch (e) { return null; } }
function num(x) { return x === undefined || x === null ? 0 : Number(x); }

function fingerprint(dir) {
  const out = { root: dir, at: new Date().toISOString(), apps: {} };
  const open = (name) => {
    const p = path.join(dir, 'data', name);
    if (!fs.existsSync(p)) return null;
    for (let i = 0; i < 5; i++) {
      try { const d = new DatabaseSync(p, { readOnly: true }); try { d.exec('PRAGMA busy_timeout=4000'); } catch (e2) {} return d; }
      catch (e) { const t = Date.now(); while (Date.now() - t < 600) {} }
    }
    return null;
  };
  let db;
  if ((db = open('cashier.db'))) {
    const paid = one(db, "SELECT COUNT(*) n, COALESCE(SUM(total),0) s FROM orders WHERE status IN ('paid','partially_returned','returned')");
    const all = one(db, 'SELECT COUNT(*) n FROM orders');
    const closes = one(db, 'SELECT COUNT(*) n FROM day_closes');
    let variance = 0;
    try { variance = num(one(db, "SELECT COALESCE(SUM(json_extract(z,'$.cash_variance')),0) v FROM day_closes").v); } catch (e) {}
    const users = one(db, 'SELECT COUNT(*) n FROM users');
    out.apps.cashier = { orders_all: num(all && all.n), invoices_paid: num(paid && paid.n), sales_total: Math.round(num(paid && paid.s) * 100) / 100, day_closes: num(closes && closes.n), cash_variance_sum: Math.round(variance * 100) / 100, users: num(users && users.n) };
    db.close();
  }
  if ((db = open('cost.db'))) {
    const dc = one(db, 'SELECT COUNT(*) n, COALESCE(SUM(cash_variance),0) v FROM day_close');
    out.apps.cost = { day_close_rows: num(dc && dc.n), cash_variance_sum: Math.round(num(dc && dc.v) * 100) / 100 };
    db.close();
  }
  if ((db = open('accounts.db'))) {
    const j = one(db, 'SELECT COUNT(*) n FROM journals');
    const l = one(db, 'SELECT COUNT(*) n FROM lines');
    const d = one(db, 'SELECT COALESCE(SUM(debit),0) s FROM lines');
    out.apps.accounts = { journals: num(j && j.n), lines: num(l && l.n), debit_total: Math.round(num(d && d.s) * 100) / 100 };
    db.close();
  }
  if ((db = open('warehouse.db'))) {
    const it = one(db, 'SELECT COUNT(*) n FROM items');
    const q = one(db, 'SELECT COALESCE(SUM(qty),0) s FROM lots');
    const m = one(db, 'SELECT COUNT(*) n FROM moves');
    out.apps.warehouse = { items: num(it && it.n), stock_qty_total: Math.round(num(q && q.s) * 100) / 100, moves: num(m && m.n) };
    db.close();
  }
  if ((db = open('auth.db'))) {
    const u = one(db, 'SELECT COUNT(*) n FROM users');
    out.apps.auth = { users: num(u && u.n) };
    db.close();
  }
  if ((db = open('taqum.db'))) {
    const e = one(db, 'SELECT COUNT(*) n FROM employees');
    out.apps.taqum = { employees: num(e && e.n) };
    db.close();
  }
  return out;
}

const fp = fingerprint(root);
if (args.includes('--json')) console.log(JSON.stringify(fp, null, 2));
else {
  console.log('بصمة أرقام: ' + root);
  for (const [app, v] of Object.entries(fp.apps)) {
    console.log('  ' + app + ': ' + Object.entries(v).map(([k, x]) => k + '=' + x).join(' · '));
  }
}
