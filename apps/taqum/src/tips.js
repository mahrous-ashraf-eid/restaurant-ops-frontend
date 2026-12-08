'use strict';
/* Tips distribution (الإكراميات) — exact piaster arithmetic.
   The pool is integer piasters; each basis is scaled to an integer (x10000, so quarter points
   and minute counts are exact) and every share is computed with BigInt: no float drift, and the
   largest-remainder split guarantees sum(shares) === pool, never a piaster more or less. */

const METHODS = ['hours', 'roles', 'equal', 'points'];

// "123.45" | 123.45 | 123 -> integer piasters; null when invalid (max 2 decimals, no negatives)
function parsePiasters(v) {
  if (typeof v === 'number') { if (!Number.isFinite(v)) return null; v = String(v); }
  if (typeof v !== 'string') return null;
  const m = v.trim().match(/^(\d{1,9})(?:\.(\d{1,2}))?$/);
  if (!m) return null;
  return parseInt(m[1], 10) * 100 + (m[2] ? parseInt(m[2].padEnd(2, '0'), 10) : 0);
}

// Largest-remainder split. basis: non-negative numbers (fractions ok). Returns integer piaster
// shares summing EXACTLY to totalPiasters, or null when every basis is zero. Deterministic:
// leftover piasters go one each by remainder (desc), ties by employee order (asc).
function distribute(totalPiasters, basis) {
  const scaled = basis.map(b => BigInt(Math.max(0, Math.round(Number(b) * 10000))));
  const S = scaled.reduce((a, b) => a + b, 0n);
  if (S <= 0n) return null;
  const T = BigInt(totalPiasters);
  const shares = scaled.map(s => (T * s) / S);
  const rems = scaled.map((s, i) => ({ i, r: (T * s) % S }));
  let left = T - shares.reduce((a, b) => a + b, 0n);
  rems.sort((x, y) => (x.r > y.r ? -1 : x.r < y.r ? 1 : x.i - y.i));
  for (let k = 0; left > 0n; k = (k + 1) % rems.length) { shares[rems[k].i] += 1n; left -= 1n; }
  return shares.map(Number);
}

// Employees in scope + the basis of each, for one method. scope: branch id or 0/null = all branches.
function computeBasis(db, month, branchId, method) {
  const scope = branchId ? Number(branchId) : 0;
  const emps = db.prepare(
    `SELECT e.id, e.code, e.name_ar, e.platform_role, e.branch_id, b.name_ar AS branch
     FROM employees e LEFT JOIN branches b ON b.id = e.branch_id
     WHERE e.status = 'active' ${scope ? 'AND e.branch_id = ' + scope : ''} ORDER BY e.code`).all();
  if (!emps.length) return { error: 'no_employees' };
  let basis;
  if (method === 'equal') {
    basis = emps.map(() => 1);
  } else if (method === 'hours') {
    const rows = db.prepare(`SELECT employee_id, sum(worked_min) m FROM attendance_daily WHERE date LIKE ? GROUP BY employee_id`).all(month + '-%');
    const map = new Map(rows.map(r => [r.employee_id, r.m || 0]));
    basis = emps.map(e => map.get(e.id) || 0);
  } else if (method === 'roles') {
    const w = new Map(db.prepare('SELECT role, weight FROM tip_role_weights').all().map(r => [r.role, r.weight]));
    basis = emps.map(e => (w.has(e.platform_role) ? Number(w.get(e.platform_role)) : 1));
  } else if (method === 'points') {
    const w = new Map(db.prepare('SELECT employee_id, points FROM tip_points').all().map(r => [r.employee_id, r.points]));
    basis = emps.map(e => (w.has(e.id) ? Number(w.get(e.id)) : 1)); // unset point = 1, documented in the UI
  } else {
    return { error: 'bad_method' };
  }
  return { emps, basis };
}

// Full preview: items with exact shares. totalPiasters integer; returns { items, distributed } or { error }.
function preview(db, month, branchId, method, totalPiasters) {
  const c = computeBasis(db, month, branchId, method);
  if (c.error) return c;
  const shares = distribute(totalPiasters, c.basis);
  if (!shares) return { error: 'no_basis' }; // e.g. hours method in a month with no attendance
  const items = c.emps.map((e, i) => ({
    employee_id: e.id, code: e.code, name: e.name_ar, branch: e.branch || '',
    role: e.platform_role, basis: c.basis[i], share_piasters: shares[i],
  }));
  return { items, distributed: shares.reduce((a, b) => a + b, 0) };
}

module.exports = { METHODS, parsePiasters, distribute, computeBasis, preview };
