#!/usr/bin/env node
// Role x feature x action matrix review for the cashier app (rig only).
// API side: probe representative endpoints with each role's token; expected allow/deny
// computed from ROLE_DEFAULTS + role_permissions overrides in the rig DB.
// UI side: visible nav items per role vs expected features-with-view.
import Database from 'better-sqlite3';
import puppeteer from 'puppeteer-core';
import { ROLE_DEFAULTS, FEATURES } from '../server/access.js';

const BASE = `http://127.0.0.1:${process.env.RIG_PORT || 4601}`;
const DBPATH = process.env.RIG_DB || '/tmp/fh-rig/rig.db';
const db = new Database(DBPATH, { readonly: true });

// effective perms: defaults overridden by role_permissions rows
function effectivePerms(role) {
  const p = JSON.parse(JSON.stringify(ROLE_DEFAULTS[role] || {}));
  for (const r of db.prepare('SELECT feature, action, allowed FROM role_permissions WHERE role = ?').all(role)) {
    if (r.allowed) { p[r.feature] = [...new Set([...(p[r.feature] || []), r.action])]; }
    else if (p[r.feature]) { p[r.feature] = p[r.feature].filter(a => a !== r.action); if (!p[r.feature].length) delete p[r.feature]; }
  }
  return p;
}
const allows = (perms, feat, act) => (perms[feat] || []).includes(act);

const results = [];
const rec = (role, cell, pass, ev) => { results.push({ role, cell, pass, ev }); if (!pass) console.log(`FAIL [${role}] ${cell} — ${ev}`); };

async function api(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(BASE + '/api' + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null; try { json = await res.json(); } catch { }
  return { status: res.status, json };
}
const login = async (user_id, pin) => (await api('/auth/login', { method: 'POST', body: { user_id, pin, branch: 'b1' } })).json?.token;

// ---- probe table: [feature, action, method, path, opts] ----
// 'dual' notes cells where the endpoint intentionally accepts a second perm
const PROBES = [
  ['pos', 'view', 'GET', '/home'],
  ['bills', 'view', 'GET', '/orders?limit=1', { dual: [['pos', 'view'], ['bills', 'view'], ['delivery', 'view']] }],
  ['tables', 'view', 'GET', '/tables'],
  ['tables', 'edit', 'PUT', '/tables/1', { body: { seats: 4 } }],
  ['kitchen', 'view', 'GET', '/kitchen'],
  ['kitchen', 'edit', 'POST', '/orders/1/items/1/kitchen-toggle', { dual: [['kitchen', 'edit'], ['pos', 'view']] }],
  ['delivery', 'view', 'GET', '/drivers'],
  ['delivery', 'edit', 'POST', '/drivers', { body: {} }],
  ['vault', 'view', 'GET', '/vault'],
  ['vault', 'create', 'POST', '/vault', { body: {} }],
  ['dailyprices', 'edit', 'PUT', '/products/daily-prices', { body: {} }],
  ['inventory', 'view', 'GET', '/inventory'],
  ['inventory', 'edit', 'POST', '/products/1/adjust', { body: {} }],
  ['purchases', 'view', 'GET', '/suppliers'],
  ['purchases', 'create', 'POST', '/suppliers', { body: {} }],
  ['customers', 'view', 'GET', '/customers'],
  ['customers', 'create', 'POST', '/customers', { body: {} }],
  ['customers', 'export', 'GET', '/customers/winback'],
  ['menu', 'view', 'GET', '/products', { uncovered_ok: true }], // POS read: open to signed-in roles by design (menu/prices are in-store public)
  ['menu', 'create', 'POST', '/products', { body: {} }],
  ['menu', 'delete', 'DELETE', '/products/999999'],
  ['reports', 'view', 'GET', '/reports/sales'],
  ['reports', 'export', 'GET', '/backup'],
  ['shifts', 'view', 'GET', '/shifts'],
  ['shifts', 'create', 'POST', '/shifts/open', { body: {} }],
  ['shifts', 'edit', 'POST', '/shifts/close', { body: {} }],
  ['sync', 'view', 'GET', '/fh-events'],
  ['audit', 'view', 'GET', '/audit'],
  ['audit', 'view', 'GET', '/fraud-signals'],
  ['settings', 'edit', 'PUT', '/settings', { body: {} }],
  ['users', 'view', 'GET', '/users'],
  ['users', 'create', 'POST', '/users', { body: {} }],
  ['discounts', 'approve', 'POST', '/orders', { body: { order_type: 'retail', items: [{ product_id: 1, qty: 1 }], discount_percent: 5 } }],
  ['captains', 'view', 'GET', '/captains', { uncovered_ok: true }],
  ['modifiers', 'view', 'GET', '/cook-methods', { uncovered_ok: true }],
  ['floors', 'view', 'GET', '/floors', { uncovered_ok: true }],
  ['attendance', 'view', 'GET', '/attendance'],
  // newly gated (matrix review fixes): least-privilege on previously open routes
  ['pos', 'view', 'POST', '/orders', { body: { order_type: 'retail', items: [{ product_id: 1, qty: 1 }] }, dual: [['pos', 'view'], ['delivery', 'create']] }],
  ['pos', 'view', 'POST', '/orders/1/pay', { body: { payments: [{ method: 'cash', amount: 1 }] } }],
  ['delivery', 'edit', 'POST', '/orders/1/assign-driver', { body: {}, dual: [['delivery', 'create'], ['delivery', 'edit']] }],
  ['pos', 'view', 'POST', '/orders/1/printed', { body: {} }],
  ['menu', 'view', 'GET', '/products/1/recipe', { dual: [['menu', 'view'], ['inventory', 'view']] }],
  ['reports', 'view', 'GET', '/analysis/menu-engineering'],
  ['reports', 'view', 'GET', '/analysis/fish-forecast'],
  ['reports', 'view', 'GET', '/analysis/reorder'],
  ['shifts', 'view', 'GET', '/shifts/suggested-opening'],
];
// void + move need real orders; probed separately
const NAV = [
  ['home', 'pos'], ['pos', 'pos'], ['bills', 'bills'], ['tables', 'tables'], ['kitchen', 'kitchen'],
  ['delivery', 'delivery'], ['vault', 'vault'], ['dailyprices', 'dailyprices'], ['customers', 'customers'],
  ['reports', 'reports'], ['shifts', 'shifts'], ['sync', 'sync'], ['audit', 'audit'], ['settings', 'settings'],
];

// ---- setup: one user per role on the rig ----
const ownerTok = await login(1, '2222');
const rigRoles = ['kitchen', 'driver', 'stock_keeper', 'hr_manager'];
for (const role of rigRoles) {
  const exists = db.prepare('SELECT id FROM users WHERE role = ? LIMIT 1').get(role);
  if (!exists) {
    const r = await api('/users', { method: 'POST', token: ownerTok, body: { name: `${role} تجريبي`, role, pin: '9999' } });
    console.log(`created rig user role=${role}: ${r.status}`);
  }
}
const roleUsers = {};
for (const u of db.prepare("SELECT id, role, name FROM users WHERE is_active = 1").all()) {
  if (!roleUsers[u.role]) roleUsers[u.role] = u;
}
// ensure employee PIN known: reset via owner
const empId = roleUsers.employee?.id;
if (empId) await api(`/users/${empId}/reset-pin`, { method: 'POST', token: ownerTok, body: { pin: '8888' } }).catch(() => {});

const PINS = { owner: '2222', manager: '2222', cashier: '1111', kitchen: '9999', driver: '9999', stock_keeper: '9999', hr_manager: '9999', employee: '8888' };
// manager PIN unknown on rig: use reset to be sure
if (roleUsers.manager) await api(`/users/${roleUsers.manager.id}/reset-pin`, { method: 'POST', token: ownerTok, body: { pin: '2222' } }).catch(() => {});
if (roleUsers.owner) await api(`/users/${roleUsers.owner.id}/reset-pin`, { method: 'POST', token: ownerTok, body: { pin: '2222' } }).catch(() => {});

const tokens = {};
const loginBodies = {};
for (const [role, u] of Object.entries(roleUsers)) {
  const r = await api('/auth/login', { method: 'POST', body: { user_id: u.id, pin: PINS[role] || '9999', branch: 'b1' } });
  if (r.json?.token) { tokens[role] = r.json.token; loginBodies[role] = r.json; }
  else console.log(`LOGIN FAIL role=${role} id=${u.id} status=${r.status}`);
}

// ---- API probes (paced: global limiter is 600 req/5min per IP) ----
const pace = () => new Promise(r => setTimeout(r, 420));
for (const [feat, act, method, path, opts = {}] of PROBES) {
  for (const [role, token] of Object.entries(tokens)) {
    await pace();
    const perms = effectivePerms(role);
    const expected = opts.dual ? opts.dual.some(([f, a]) => allows(perms, f, a)) : allows(perms, feat, act);
    const r = await api(path, { method, token, body: opts.body });
    const denied = r.status === 403;
    if (expected) {
      rec(role, `${feat}.${act} ${method} ${path}`, !denied, `expected allow, got ${r.status}`);
    } else if (opts.uncovered_ok) {
      // intentionally open read for signed-in roles: informational only, never a failure
      if (role === 'employee') console.log(`INFO: zero-grant employee reads ${path} → ${r.status} (accepted: in-store public data)`);
    } else {
      rec(role, `${feat}.${act} ${method} ${path}`, denied, `expected 403, got ${r.status}`);
    }
  }
}

// ---- void + move with real orders ----
{
  const mk = await api('/orders', { method: 'POST', token: ownerTok, body: { order_type: 'retail', items: [{ product_id: 1, qty: 1 }] } });
  for (const [role, token] of Object.entries(tokens)) {
    const perms = effectivePerms(role);
    const expected = allows(perms, 'voids_refunds', 'approve');
    await pace();
    const r = await api(`/orders/${mk.json.id}/void`, { method: 'POST', token });
    // first allowed attempt actually voids the order; recreate for the next role
    const pass = expected ? r.status !== 403 : r.status === 403;
    rec(role, `voids_refunds.approve POST /orders/:id/void`, pass, `expected ${expected ? 'allow' : '403'}, got ${r.status}`);
    if (r.status === 200) {
      const again = await api('/orders', { method: 'POST', token: ownerTok, body: { order_type: 'retail', items: [{ product_id: 1, qty: 1 }] } });
      mk.json.id = again.json.id;
    }
  }
}

// ---- UI nav per role ----
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
for (const role of ['cashier', 'manager', 'employee']) {
  if (!tokens[role]) continue;
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  await page.evaluateOnNewDocument(x => { sessionStorage.setItem('fh-user', JSON.stringify(x)); }, loginBodies[role]);
  await page.goto(BASE, { waitUntil: 'networkidle0' });
  await new Promise(r => setTimeout(r, 1200));
  const visible = await page.evaluate(() => [...document.querySelectorAll('.nav-btn')].map(e => e.textContent.trim()));
  const perms = effectivePerms(role);
  const navLabels = { home: 'الرئيسية', pos: 'الكاشير', bills: 'الفواتير', tables: 'الطاولات', kitchen: 'مطبخ', delivery: 'الدليفري', vault: 'التحصيلات', dailyprices: 'أسعار اليوم', customers: 'العملاء', reports: 'التقارير', shifts: 'الورديات', sync: 'مزامنة', audit: 'سجل التدقيق', settings: 'الإعدادات' };
  let bad = [];
  for (const [navId, feat] of NAV) {
    const should = allows(perms, feat, 'view');
    const isVisible = visible.some(v => v.includes(navLabels[navId]));
    if (should !== isVisible) bad.push(`${navId}(${feat}): expected ${should ? 'visible' : 'hidden'}, got ${isVisible ? 'visible' : 'hidden'}`);
  }
  rec(role, 'UI nav visibility', bad.length === 0, bad.length ? bad.join(' | ') : `${visible.length} nav items match perms`);
  console.log(`UI [${role}] nav: ${visible.join('، ')}`);
  await page.close();
}
await browser.close();

const fails = results.filter(r => !r.pass);
console.log(`\n===== MATRIX: ${results.length - fails.length}/${results.length} cells PASS, ${fails.length} FAIL =====`);
process.exit(fails.length ? 1 : 0);
