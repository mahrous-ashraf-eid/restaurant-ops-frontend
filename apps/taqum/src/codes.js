'use strict';
// Employee codes: every code is globally unique (DB UNIQUE constraint). New employees get a per-branch prefix:
// B1-001, B2-002... The prefix is branches.code_prefix (owner-editable), else the branch code if it is already
// letters (B1), else the first 3 letters of its slug. Old codes (DEM-0007) keep working and are never reused.
const { db } = require('./db');
const M = require('../../../shared/migrate.cjs');
M.addColumn(db, "branches", "code_prefix", "TEXT DEFAULT ''");

function prefixOf(branch) {
  if (!branch) return 'DEM';
  if (branch.code_prefix) return branch.code_prefix;
  if (/^[A-Z]{2,5}$/.test(branch.code || '')) return branch.code;
  const KNOWN = { b1: 'B1', b2: 'B2', b3: 'B3', b4: 'B4', b5: 'B5', b6: 'B6' };
  if (KNOWN[String(branch.slug || branch.code || '').toLowerCase()]) return KNOWN[String(branch.slug || branch.code).toLowerCase()];
  const letters = String(branch.slug || branch.code || '').replace(/[^a-zA-Z]/g, '').toUpperCase();
  return (letters.slice(0, 3) || 'EMP');
}
function nextEmployeeCode(branchId) {
  const branch = branchId ? db.prepare('SELECT * FROM branches WHERE id=?').get(branchId) : null;
  const prefix = prefixOf(branch);
  const rows = db.prepare('SELECT code FROM employees WHERE code LIKE ?').all(prefix + '-%');
  let n = 0;
  for (const r of rows) { const m = /^[A-Z]+-(\d+)$/.exec(r.code); if (m) n = Math.max(n, parseInt(m[1], 10)); }
  let code;
  do { n++; code = prefix + '-' + String(n).padStart(3, '0'); } while (db.prepare('SELECT 1 FROM employees WHERE code=?').get(code));
  return code;
}
module.exports = { prefixOf, nextEmployeeCode };
