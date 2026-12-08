'use strict';
// Permissions as data: feature x action, per role, with per-user overrides.
const { db } = require('./db');

const FEATURES = [
  ['dashboard', 'لوحة التحكم'],
  ['employees', 'الموظفون'],
  ['requirements', 'مستندات وتراخيص الموظفين'],
  ['attendance', 'الحضور والانصراف'],
  ['kiosk', 'شاشة البصمة'],
  ['shifts', 'الورديات'],
  ['leaves', 'الإجازات'],
  ['swaps', 'تبديل الورديات'],
  ['advances', 'السلف والجزاءات'],
  ['payroll', 'المرتبات'],
  ['tips', 'الإكراميات'],
  ['devices', 'أجهزة البصمة'],
  ['reports', 'التقارير'],
  ['integrations', 'الربط مع التطبيقات'],
  ['users', 'المستخدمون'],
  ['roles', 'الصلاحيات'],
  ['audit', 'سجل المراجعة'],
  ['settings', 'الإعدادات'],
];
const ACTIONS = [
  ['view', 'عرض'], ['create', 'إضافة'], ['edit', 'تعديل'],
  ['delete', 'حذف'], ['export', 'تصدير'], ['approve', 'اعتماد'], ['use', 'استخدام'],
];

// Sensible defaults; the owner can edit everything from the roles screen.
const DEFAULTS = {
  owner: 'all',
  admin: 'all',
  hr_manager: {
    dashboard: ['view'], employees: ['view', 'create', 'edit', 'delete', 'export'],
    attendance: ['view', 'edit', 'export'], kiosk: ['view', 'use'],
    shifts: ['view', 'create', 'edit', 'delete'], leaves: ['view', 'create', 'edit', 'approve'],
    swaps: ['view', 'approve'],
    requirements: ['view', 'create', 'edit'], advances: ['view', 'create', 'edit'], payroll: ['view', 'create', 'edit', 'export', 'approve'],
    devices: ['view', 'create', 'edit'], reports: ['view', 'export'],
    integrations: ['view'], users: ['view'], audit: ['view'], settings: ['view', 'edit'],
  },
  general_manager: { // all branches, view and reports only; the owner widens it from the roles screen
    dashboard: ['view'], employees: ['view', 'export'], requirements: ['view'], attendance: ['view', 'export'], shifts: ['view'],
    leaves: ['view'], swaps: ['view'], advances: ['view'], payroll: ['view'], tips: ['view', 'export'], reports: ['view', 'export'], audit: ['view'],
  },
  branch_manager: {
    dashboard: ['view'], employees: ['view'], requirements: ['view'], attendance: ['view', 'export'], kiosk: ['view', 'use'],
    shifts: ['view'], leaves: ['view', 'approve'], swaps: ['view', 'approve'], advances: ['view'],
    reports: ['view', 'export'],
  },
  employee: {
    dashboard: ['view'], attendance: ['view'], leaves: ['view', 'create'], kiosk: ['use'], swaps: ['view'],
  },
};

function seedRolePermissions() {
  const ins = db.prepare('INSERT OR IGNORE INTO role_permissions (role, feature, action, allowed) VALUES (?,?,?,1)');
  for (const [role, spec] of Object.entries(DEFAULTS)) {
    for (const [feature] of FEATURES) {
      for (const [action] of ACTIONS) {
        let allow = false;
        if (spec === 'all') allow = true;
        else if (spec[feature]) allow = spec[feature].includes(action);
        if (allow) ins.run(role, feature, action);
      }
    }
  }
}

function can(user, feature, action) {
  if (!user) return false;
  const ov = db.prepare('SELECT allowed FROM user_overrides WHERE user_id=? AND feature=? AND action=?')
    .get(user.id, feature, action);
  if (ov) return !!ov.allowed;
  const rp = db.prepare('SELECT allowed FROM role_permissions WHERE role=? AND feature=? AND action=?')
    .get(user.role, feature, action);
  return !!(rp && rp.allowed);
}

function permissionsFor(user) {
  const rows = db.prepare('SELECT feature, action, allowed FROM role_permissions WHERE role=?').all(user.role);
  const out = {};
  for (const r of rows) { if (r.allowed) { (out[r.feature] = out[r.feature] || []).push(r.action); } }
  for (const o of db.prepare('SELECT feature, action, allowed FROM user_overrides WHERE user_id=?').all(user.id)) {
    out[o.feature] = out[o.feature] || [];
    if (o.allowed && !out[o.feature].includes(o.action)) out[o.feature].push(o.action);
    if (!o.allowed) out[o.feature] = out[o.feature].filter(a => a !== o.action);
  }
  return out;
}

// Express middleware factories
function requirePerm(feature, action) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'login_required', message: 'سجّل الدخول أولًا' });
    if (!can(req.user, feature, action))
      return res.status(403).json({ error: 'forbidden', message: 'مش عندك صلاحية لهذه الشاشة أو الإجراء' });
    next();
  };
}

/* ---------------- Branch scoping (v0.76) ----------------
   Only the owner and admin see every branch. Every other role - the general manager included - is bound to the
   branches assigned to the account. users.branches holds the set as a JSON array; users.branch_id stays as the
   primary branch (the first one) so older code, reports and the employee link keep working. */
const ALL_BRANCH_ROLES = new Set(['owner', 'admin']);
// v0.86: the ONE place role groups and ranks are defined. A new built-in role is added here; other files import these.
const ROLE_RANK = { owner: 100, admin: 80, general_manager: 60, hr_manager: 50, branch_manager: 40, employee: 10 };
const PRORATE_ONLY_ROLES = ['general_manager']; // may change prorate_partial_month without the full settings permission

// null = every branch; otherwise the assigned branch ids (an empty array = nothing assigned, so nothing is visible)
function branchIds(u) {
  if (!u) return [];
  if (ALL_BRANCH_ROLES.has(u.role)) return null;
  let raw = u.branches;
  if (typeof raw === 'string') { try { raw = JSON.parse(raw); } catch { raw = null; } }
  const out = [];
  if (Array.isArray(raw)) for (const x of raw) { const n = Number(x); if (Number.isInteger(n) && n > 0 && !out.includes(n)) out.push(n); }
  if (!out.length && u.branch_id) { const n = Number(u.branch_id); if (n > 0) out.push(n); }
  return out;
}
function isBranchBound(u) { return branchIds(u) !== null; }
function canSeeBranch(u, branchId) { const ids = branchIds(u); return ids === null || ids.includes(Number(branchId)); }

// The scope of this request: null = every branch, otherwise an array of branch ids.
function branchScope(req) {
  const ids = branchIds(req.user);
  if (ids !== null) return ids;
  const asked = parseInt((req.query && req.query.branch_id) || (req.body && req.body.branch_id) || '0', 10);
  return asked ? [asked] : null;
}
// ids for a SQL IN list; an empty scope becomes a list that matches nothing
function scopeIds(scope) { return scope === null || scope === undefined ? null : (scope.length ? scope : [-1]); }
function scopeIn(scope, col) {
  const ids = scopeIds(scope);
  if (ids === null) return { sql: '', params: [] };
  return { sql: ` AND ${col} IN (${ids.map(() => '?').join(',')})`, params: ids.slice() };
}
function scopeKey(scope) { return scope === null || scope === undefined ? 'all' : (scope.join(',') || 'none'); }
function inScope(scope, branchId) { return scope === null || scope === undefined ? true : scope.includes(Number(branchId)); }

// Parse a branches value from a request or a database row: JSON text, an array, or a comma list.
function branchesOf(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  let v = raw;
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch { v = v.split(','); } }
  if (!Array.isArray(v)) v = [v];
  const out = [];
  for (const x of v) { const n = Number(x); if (Number.isInteger(n) && n > 0 && !out.includes(n)) out.push(n); }
  return out;
}

/* ---------------- Loan (temporary) branch access, v0.81 ----------------
   A loaned employee's own account may work the host branch's operational screens
   (attendance, shifts, leaves, swaps) for the loan window. Payroll, advances and tips
   stay on the home branch: those routes use branchIds/branchScope, never this helper. */
function cairoToday() { return require('./util').todayCairo(); } // يوم القاهرة بالصيفي (Intl)، مش +2 ثابتة
function loanBranchIds(employeeId, date) {
  const id = Number(employeeId) || 0;
  if (!id) return [];
  const d = date || cairoToday();
  return db.prepare(`SELECT DISTINCT to_branch_id AS id FROM branch_loans WHERE employee_id=? AND status='active' AND start_date<=? AND end_date>=?`)
    .all(id, d, d).map(r => Number(r.id)).filter(n => n > 0);
}
// home branches + the loan host branch, for operational screens only. null = every branch (owner/admin).
function operationalBranchIds(u, date) {
  const base = branchIds(u);
  if (base === null) return null;
  const out = base.slice();
  for (const id of loanBranchIds(u && u.employee_id, date)) if (!out.includes(id)) out.push(id);
  return out;
}

module.exports = { FEATURES, ACTIONS, seedRolePermissions, can, permissionsFor, requirePerm, branchScope, isBranchBound,
  branchIds, canSeeBranch, scopeIds, scopeIn, scopeKey, inScope, branchesOf, ALL_BRANCH_ROLES, ROLE_RANK, PRORATE_ONLY_ROLES,
  loanBranchIds, operationalBranchIds, cairoToday };
