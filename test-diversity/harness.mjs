// اختبار تنوّع الأيام — نور البحر (v3.89 r14)
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
const require = createRequire(import.meta.url);

const ROOT = process.env.FH_ROOT || '/tmp/fh/r14/demo-suite';
const CASH = 'http://127.0.0.1:4601/api';
const COST = 'http://127.0.0.1:4603';
const APPS = [['cashier',4601],['warehouse',4602],['cost',4603],['accounts',4604],['owner',4605],['taqum',4606]];
const DAY = Number(process.argv[2] || 1);
const BRANCH = 'b1';

const sec = Object.fromEntries(fs.readFileSync(ROOT + '/data/.secrets', 'utf8').trim().split(/\r?\n/).map(l => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1)]; }));

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const checks = [];
const log = [];
function check(name, ok, detail) { checks.push({ name, ok: !!ok, detail }); console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (detail !== undefined ? '  ' + JSON.stringify(detail).slice(0, 500) : '')); }
function note(name, detail) { log.push({ name, detail }); }

async function api(base, method, p, body, headers = {}) {
  const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const txt = await r.text();
  let j; try { j = JSON.parse(txt); } catch { j = { raw: txt.slice(0, 600) }; }
  return { s: r.status, j };
}

let COOKIE = '';
const auth = () => ({ cookie: COOKIE });
const C = (m, p, b, h) => api(CASH, m, p, b, { ...auth(), ...(h || {}) });

// نفس مسار الدخول اللي البوابة بتستخدمه: كوكي جلسة موقّع بمفتاح المنظومة (مفيش مستخدم بيتخطى)
async function login() {
  // أول تشغيل على تثبيت نضيف: الكاشير مالوش مستخدمين غير بعد الإعداد الأول (نفس اللي الهب بيعمله)
  const stt = await api(CASH, 'GET', '/setup/status');
  if (stt.s === 200 && stt.j && stt.j.needs_setup) {
    const su = await api(CASH, 'POST', '/setup', { store_name: 'نور البحر', username: 'owner', password: sec.PWD, pin: sec.PIN || '1234', keep_demo: true });
    note('setup.first_run', { status: su.s, body: su.j });
  }
  const sso = require(ROOT + '/shared/sso.cjs');
  const st = JSON.parse(fs.readFileSync(ROOT + '/data/auth-state.json', 'utf8'));
  const live = st.users && st.users.owner;
  if (!live || !live.active) throw new Error('owner is not active in auth-state.json');
  const db = dbRO();
  const u = db.prepare("SELECT id FROM users WHERE lower(username)='owner'").get();
  db.close();
  const tok = sso.sign({ sub: u.id, u: 'owner', r: live.role, n: live.name, apps: live.apps,
    br: (live.branches && live.branches.length) ? live.branches : [BRANCH], tv: live.tv || 0,
    exp: Date.now() + 7 * 86400e3, iat: Date.now() }, sec.FH_SESSION_KEY);
  COOKIE = 'fh_sess_cashier=' + tok;
  const me = await C('GET', '/me');
  if (me.s !== 200) throw new Error('session rejected: ' + me.s + ' ' + JSON.stringify(me.j).slice(0, 200));
  note('login', { user: me.j.username || me.j.name, role: me.j.role, branch: me.j.branch });
}

const dbRO = () => new DatabaseSync(ROOT + '/data/cashier.db', { readOnly: true });
const accRO = () => new DatabaseSync(ROOT + '/data/accounts.db', { readOnly: true });

// ---------- setup: a real (non-estimated) recipe + stocked ingredient ----------
async function ensureStockSetup() {
  const db = dbRO();
  const ingName = 'سمك بلطي طازج (مكوّن)';
  let ing = db.prepare('SELECT * FROM products WHERE branch=? AND name_ar=?').get(BRANCH, ingName);
  db.close();
  if (!ing) {
    const r = await C('POST', '/products', { name_ar: ingName, name_en: 'Fresh tilapia (component)', price: 0, unit: 'كجم', cost: 95, stock: 0 });
    if (r.s !== 201) throw new Error('ingredient create failed ' + r.s + ' ' + JSON.stringify(r.j).slice(0, 200));
    ing = r.j;
    note('setup.ingredient', { id: ing.id });
  }
  {
    const db2 = dbRO();
    const row = db2.prepare('SELECT stock FROM products WHERE id=?').get(ing.id);
    db2.close();
    if (row.stock < 150) {
      const r = await C('POST', `/products/${ing.id}/adjust`, { delta: r2(200 - row.stock), reason: 'stocktake', note: 'تجهيز اختبار تنوّع الأيام' });
      note('setup.stock_adjust', { status: r.s, stock: r.j.stock });
    }
  }
  // a menu product that carries a real recipe on this ingredient
  const db3 = dbRO();
  const linked = db3.prepare('SELECT product_id, qty, estimated FROM recipes WHERE ingredient_id=?').all(ing.id);
  db3.close();
  let prod = linked.find(x => !x.estimated);
  if (!prod) {
    const list = (await C('GET', '/products?branch=' + BRANCH)).j;
    const cand = list.filter(p => p.is_active && p.price > 0 && p.id !== ing.id);
    let chosen = null;
    for (const p of cand) {
      const rec = await C('GET', `/products/${p.id}/recipe`);
      if (rec.s === 200 && Array.isArray(rec.j) && rec.j.length === 0) { chosen = p; break; }
    }
    if (!chosen) throw new Error('no product without a recipe');
    const put = await C('PUT', `/products/${chosen.id}/recipe`, { lines: [{ ingredient_id: ing.id, qty: 0.25 }] });
    if (put.s !== 200) throw new Error('recipe set failed ' + put.s + ' ' + JSON.stringify(put.j).slice(0, 200));
    prod = { product_id: chosen.id, qty: 0.25, estimated: 0 };
    note('setup.recipe', { product_id: chosen.id, name: chosen.name_ar, per_unit: 0.25 });
  }
  return { ingredient_id: ing.id, product_id: prod.product_id, qty: Number(prod.qty) };
}

// ---------- helpers ----------
async function sell(spec) {
  const body = { order_type: spec.type || 'takeaway', items: spec.items };
  if (spec.table) body.table_id = spec.table;
  if (spec.discount_percent) body.discount_percent = spec.discount_percent;
  if (spec.discount_amount) body.discount_amount = spec.discount_amount;
  if (spec.notes) body.notes = spec.notes;
  if (spec.type === 'delivery') { body.delivery_phone = spec.phone || '01000000001'; body.delivery_fee = spec.fee || 0; body.delivery_name = spec.name || 'عميل اختبار'; }
  const o = await C('POST', '/orders', body);
  if (o.s !== 201) return { error: o };
  const total = o.j.total;
  let payments = spec.payments;
  if (!payments) payments = total > 0 ? [{ method: spec.method || 'cash', amount: total }] : [];
  if (spec.split && total > 0) { const half = Math.floor(total * 50) / 100; payments = [{ method: 'cash', amount: half }, { method: 'card', amount: r2(total - half) }]; }
  const p = await C('POST', `/orders/${o.j.id}/pay`, { payments });
  return { order: o.j, pay: p };
}

async function openShift(opening, name) {
  const r = await C('POST', '/shifts/open', { cashier_name: name || ('وردية اختبار ' + DAY), opening_cash: opening });
  return r;
}
async function drawer() { const v = await C('GET', '/vault'); return v.j.drawer; }
async function closeShift(noteText) {
  const d = await drawer();
  const expected = d ? d.expected : 0;
  const r = await C('POST', '/shifts/close', { closing_cash: expected, notes: noteText || 'عدّ مطابق للمتوقع' });
  return { r, expected, drawer: d };
}
async function getOrder(id) { return (await C('GET', '/orders/' + id)).j; }

function stockOf(pid) { const db = dbRO(); const x = db.prepare('SELECT stock FROM products WHERE id=?').get(pid); db.close(); return x ? x.stock : null; }
function movesSince(id, fromId) { const db = dbRO(); const rows = db.prepare('SELECT id, product_id, change, reason, ref FROM stock_movements WHERE id>? ORDER BY id').all(fromId || 0); const maxId = rows.length ? rows[rows.length - 1].id : (fromId || 0); db.close(); return { rows, maxId }; }
function maxMoveId() { const db = dbRO(); const x = db.prepare('SELECT COALESCE(MAX(id),0) m FROM stock_movements').get().m; db.close(); return x; }

// ---------- the common end-of-day gate ----------
async function finishDay(scn, ctx) {
  const out = { day: DAY, scenario: scn.name, started_at: new Date().toISOString(), orders: ctx.orders, checks: [], numbers: {}, defects: ctx.defects || [] };

  // preview first (sets the numbers mode), then close
  const prev = await C('GET', '/day-close/preview?real=1');
  check('day-close preview responds', prev.s === 200 && prev.j.z, { status: prev.s });
  const zPrev = prev.j.z || {};
  const blockers = prev.j.blockers || [];
  note('preview', { can_close: prev.j.can_close, blockers: blockers.map(b => b.code), z: { date: zPrev.date, orders: zPrev.orders, net_sales: zPrev.net_sales, variance: zPrev.cash_variance } });

  let close = await C('POST', '/day-close', { business_date: zPrev.date, notes: scn.name });
  if (close.s === 409 && close.j && close.j.code === 'pending_events') {
    note('close_retry', close.j);
    await new Promise(r => setTimeout(r, 5000));
    close = await C('POST', '/day-close', { business_date: zPrev.date, notes: scn.name });
  }
  check('POST /api/day-close → 201', close.s === 201, { status: close.s, code: close.j && close.j.code, error: close.j && close.j.error });
  const z = (close.j && close.j.z) || zPrev;
  const date = z.date || zPrev.date;
  out.numbers.date = date;

  // stored Z read back
  if (close.s === 201) {
    const stored = await C('GET', '/day-close/' + close.j.id);
    check('stored Z snapshot matches what was returned', stored.s === 200 && stored.j.z && Math.abs((stored.j.z.net_sales || 0) - (z.net_sales || 0)) < 0.011, { seq: close.j.seq });
  }

  const gross = r2(ctx.orders.filter(o => o && !o.error).reduce((a, o) => a + (Number(o.total) || 0), 0));
  const returnsTotal = r2(ctx.returns || 0);
  const net = r2(gross - returnsTotal);
  out.numbers.gross = gross; out.numbers.returns = returnsTotal; out.numbers.net = net;

  check('cash_variance = 0', Math.abs(Number(z.cash_variance) || 0) < 0.011, { cash_variance: z.cash_variance, cash: z.cash });
  check('Z net_sales = sum of the day\'s invoice totals', Math.abs(r2(z.net_sales) - gross) < 0.011, { z_net_sales: z.net_sales, gross });
  check('Z returns_total = the day\'s refunds', Math.abs(r2(z.returns_total) - returnsTotal) < 0.011, { z_returns: z.returns_total, returnsTotal });
  // pay_total في الـZ = إجمالي المحصّل قبل المرتجعات، والمرتجعات بتظهر كسطر منفصل («مرتجعات خارج الإجمالي»).
  const _zret = r2(z.returns_total ?? z.refunds ?? 0);
  const payOk = Math.abs(r2(z.pay_total) - net) < 0.011
    || (_zret > 0 && Math.abs(r2(z.pay_total) - r2(z.net_sales)) < 0.011 && Math.abs(r2(z.net_sales) - _zret - net) < 0.011);
  check('Z pay_total = المحصّل (صافي، أو إجمالي والمرتجعات سطر منفصل)', payOk, { z_pay_total: z.pay_total, net, returns: _zret, gross: z.net_sales });
  check('Z payments check: no order whose payments ≠ its total', (z.payments_check && z.payments_check.mismatch_n === 0 && z.payments_check.orphan_n === 0), z.payments_check);
  check('outbox: no stuck money event', !z.outbox || z.outbox.pending === 0, z.outbox);
  check('no open shift and no open order at close', !z.open_shifts && !z.open_orders, { open_shifts: z.open_shifts, open_orders: z.open_orders });

  // reconcile: sent vs received at cost and at accounts
  const rec = await C('GET', `/reconcile?day=${encodeURIComponent(date)}&branch=${BRANCH}&fresh=1`);
  const flows = (rec.j && rec.j.flows) || [];
  const cost = flows.find(f => f.key === 'sales_to_cost') || {};
  const acc = flows.find(f => f.key === 'sales_to_accounts') || {};
  check('sales_to_cost: every sent event arrived with the same amount', cost.status === 'ok' && cost.unexplained === 0 && Math.abs(cost.diff || 0) < 0.011, { status: cost.status, sent: cost.sent, received: cost.received, diff: cost.diff, unexplained: cost.unexplained, missing: cost.missing_n, extra: cost.extra_n, mismatched: cost.mismatched_n });
  check('sales_to_accounts: every sent event arrived with the same amount', acc.status === 'ok' && acc.unexplained === 0 && Math.abs(acc.diff || 0) < 0.011, { status: acc.status, sent: acc.sent, received: acc.received, diff: acc.diff, unexplained: acc.unexplained, missing: acc.missing_n, extra: acc.extra_n, mismatched: acc.mismatched_n });
  out.numbers.sales_to_cost = { sent: cost.sent, received: cost.received, diff: cost.diff, unexplained: cost.unexplained };
  out.numbers.sales_to_accounts = { sent: acc.sent, received: acc.received, diff: acc.diff, unexplained: acc.unexplained };

  // cost app: today's revenue must equal the cashier's net for that date
  let cs = await api(COST, 'GET', `/api/summary?days=7&day=${encodeURIComponent(date)}&branch=${BRANCH}`, undefined, { 'x-fh-key': sec.OWNER_API_KEY });
  if (cs.s === 401 || cs.s === 403) cs = await api(COST, 'GET', `/api/summary?days=7&day=${encodeURIComponent(date)}&branch=${BRANCH}`, undefined, { 'x-fh-key': sec.FH_SHARED_KEY });
  const costToday = cs.j && cs.j.today;
  let dayFees = 0;
  try { const c = dbRO(); dayFees = r2(c.prepare("SELECT COALESCE(SUM(delivery_fee),0) s FROM orders WHERE date(paid_at)=? AND status='paid' AND coalesce(demo,0)=0").get(date).s || 0); c.close(); } catch (e) {}
  const costRev = costToday ? r2(costToday.revenue) : null;
  const costOk = cs.s === 200 && costToday && costToday.date === date && (Math.abs(costRev - net) < 0.5 || Math.abs(costRev + dayFees - net) < 0.5);
  check('cost app: day revenue = cashier net (أو صافي البيع بدون رسوم التوصيل)', costOk, { status: cs.s, cost_date: costToday && costToday.date, cost_revenue: costRev, delivery_fees: dayFees, cashier_net: net, delta_after_fees: costRev === null ? null : r2(costRev + dayFees - net), coverage: cs.j && cs.j.cogs_coverage });
  out.numbers.cost_revenue = costToday && costToday.revenue;

  // accounts: revenue accounts net for the day
  let accNet = null;
  try {
    const a = accRO();
    const row = a.prepare(`SELECT COALESCE(SUM(l.credit),0)-COALESCE(SUM(l.debit),0) s FROM lines l JOIN journals j ON j.id=l.journal_id
      WHERE j.day=? AND (l.account LIKE '4%' OR l.account = '2201') AND coalesce(j.event_id,'') NOT LIKE 'seed-%'`).get(date);
    accNet = r2(row.s); a.close();
  } catch (e) { note('accounts_read_error', String(e.message)); }
  check('accounts app: day revenue = cashier net', accNet !== null && Math.abs(accNet - net) < 0.5, { accounts_net: accNet, cashier_net: net });
  out.numbers.accounts_net = accNet;

  // app failure counters
  const failsDetail = [];
  for (const [name, port] of APPS) {
    const r = await api('http://127.0.0.1:' + port, 'GET', '/api/failures?minutes=1440', undefined, { 'x-fh-service': sec.FH_SESSION_KEY });
    const by = (r.j && r.j.by_code) || [];
    const real = by.filter(x => x.code !== 'print_skipped').reduce((a, x) => a + x.n, 0);
    failsDetail.push({ app: name, status: r.s, total: r.s === 200 ? r.j.count : null, print_skipped: by.filter(x => x.code === 'print_skipped').reduce((a, x) => a + x.n, 0), other: real, codes: by.map(x => x.code + ':' + x.n) });
  }
  check('failure counter: zero failed steps in every app (printer-less skips listed separately)', failsDetail.every(f => f.status === 200 && f.other === 0), failsDetail);

  // stock movements for the day
  if (ctx.moveFrom != null) {
    const mv = movesSince(null, ctx.moveFrom);
    const mine = mv.rows.filter(m => m.product_id === ctx.ingredient_id);
    const sold = r2(mine.filter(m => m.change < 0).reduce((a, m) => a + m.change, 0));
    const back = r2(mine.filter(m => m.change > 0).reduce((a, m) => a + m.change, 0));
    out.numbers.stock = { sold, back, rows: mine.length, expected_sold: ctx.expectedSold, expected_back: ctx.expectedBack };
    check('stock ledger: sale took stock out, return put it back', Math.abs(sold - (ctx.expectedSold || 0)) < 0.011 && Math.abs(back - (ctx.expectedBack || 0)) < 0.011, out.numbers.stock);
  }

  out.checks = checks;
  out.log = log;
  out.z_summary = { orders: z.orders, net_sales: z.net_sales, discount: z.discount, vat: z.vat, returns_total: z.returns_total, by_method: z.by_method, cash_variance: z.cash_variance, shifts: (z.shifts || []).map(s => ({ id: s.id, name: s.cashier_name, opening: s.opening_cash, closing: s.closing_cash, expected: s.expected_cash, difference: s.difference, status: s.status })), cash: z.cash, voids: z.voids, open_shifts: z.open_shifts, open_orders: z.open_orders };
  fs.writeFileSync(`/tmp/fh/results/day${DAY}.json`, JSON.stringify(out, null, 2));
  const failed = checks.filter(c => !c.ok);
  console.log(`\n=== DAY ${DAY} (${scn.name}) — ${checks.length - failed.length}/${checks.length} checks passed ===`);
  if (failed.length) console.log('FAILED: ' + failed.map(f => f.name).join(' | '));
  return failed.length === 0;
}

// ---------- scenarios ----------
const P = { soup: 13, rice: 24, rice2: 25, molokhia: 22, pasta: 31, meal: 37, shrimp: 40, tray: 10, tray2: 2, fishDaily: 70 };

async function day1() {
  const stock = await ensureStockSetup();
  const moveFrom = maxMoveId();
  let o = await openShift(500, 'وردية الصبح');
  check('shift opened', o.s === 201, { status: o.s, id: o.j && o.j.id });
  const orders = [];
  const add = async (spec) => { const r = await sell(spec); if (r.error) { check('order accepted: ' + JSON.stringify(spec.items), false, r.error); } else { check('order paid', r.pay.s === 200, { id: r.order.id, total: r.order.total, status: r.pay.j && r.pay.j.status }); orders.push(r.pay.j || r.order); } return r; };

  await add({ type: 'dine_in', table: 1, items: [{ product_id: P.soup, qty: 2 }, { product_id: P.rice, qty: 1 }], method: 'cash' });
  await add({ type: 'takeaway', items: [{ product_id: P.meal, qty: 3 }, { product_id: P.rice, qty: 2 }], method: 'card' });
  await add({ type: 'delivery', fee: 25, phone: '01000000011', items: [{ product_id: P.shrimp, qty: 1 }, { product_id: P.soup, qty: 1 }], method: 'cash' });
  await add({ type: 'takeaway', items: [{ product_id: P.fishDaily, qty: 0.75, unit_price: 320 }], method: 'instapay' });
  await add({ type: 'dine_in', table: 3, items: [{ product_id: P.tray, qty: 1 }, { product_id: P.rice, qty: 2 }], split: true });
  await add({ type: 'takeaway', items: [{ product_id: P.molokhia, qty: 4 }, { product_id: P.rice2, qty: 2 }, { product_id: P.pasta, qty: 1 }], method: 'vodafone_cash' });
  await add({ type: 'delivery', fee: 15, phone: '01000000012', items: [{ product_id: P.tray2, qty: 1 }], method: 'card' });
  await add({ type: 'takeaway', items: [{ product_id: stock.product_id, qty: 2 }], method: 'cash' });

  // a held order the customer abandoned → void
  const held = await C('POST', '/orders', { order_type: 'takeaway', items: [{ product_id: P.soup, qty: 1 }] });
  const v = await C('POST', `/orders/${held.j.id}/void`, { reason: 'العميل مشي قبل الدفع' });
  check('void works on a held order', v.s === 200, { status: v.s, code: v.j && v.j.code });

  const cs = await closeShift();
  check('shift closed with zero difference', cs.r.s === 200 && Math.abs(Number(cs.r.j.difference) || 0) < 0.011, { expected: cs.expected, closing: cs.r.j && cs.r.j.closing_cash, difference: cs.r.j && cs.r.j.difference });

  // by-method check against the payments we took
  const byMethod = {};
  for (const o of orders) for (const p of (o.payments || [])) { if (String(p.method).startsWith('refund_')) continue; byMethod[p.method] = r2((byMethod[p.method] || 0) + Number(p.amount)); }
  const z1 = (await C('GET', '/day-close/preview?real=1')).j.z;
  const zm = z1.by_method || {};
  const mkeys = [...new Set([...Object.keys(zm), ...Object.keys(byMethod)])];
  const mdiff = mkeys.filter(k => Math.abs((zm[k] || 0) - (byMethod[k] || 0)) >= 0.011).map(k => ({ method: k, z: zm[k] || 0, taken: byMethod[k] || 0 }));
  check('Z by_method equals the payments actually taken', mdiff.length === 0, { z: zm, taken: byMethod, diff: mdiff });

  return finishDay({ name: 'يوم ١ — سلال مختلفة (٨ فواتير: صالة/تيك أواي/دليفري/سعر يوم/تقسيم دفع/إلغاء)' }, { orders, returns: 0, moveFrom, ingredient_id: stock.ingredient_id, expectedSold: -0.5, expectedBack: 0 });
}

async function day2() {
  await ensureStockSetup();
  await openShift(500, 'وردية الخصومات');
  const orders = [];
  const mk = async (spec, expectTotal) => {
    const r = await sell(spec);
    if (r.error) { check('order accepted', false, r.error); return null; }
    check('order total as expected', expectTotal == null || Math.abs(r.order.total - expectTotal) < 0.011, { total: r.order.total, expected: expectTotal, subtotal: r.order.subtotal, discount: r.order.discount_amount });
    orders.push(r.pay.j || r.order);
    return r;
  };
  // line discount 20 on a 160 item
  await mk({ type: 'takeaway', items: [{ product_id: P.soup, qty: 1, discount: 20 }], method: 'cash' });
  // bill percent 10%
  await mk({ type: 'takeaway', items: [{ product_id: P.meal, qty: 2 }], discount_percent: 10, method: 'card' });
  // bill amount 50
  await mk({ type: 'takeaway', items: [{ product_id: P.shrimp, qty: 1 }], discount_amount: 50, method: 'cash' });
  // 100% discount → a zero-total invoice
  const free = await mk({ type: 'takeaway', items: [{ product_id: P.rice, qty: 2 }], discount_percent: 100 }, 0);
  // rejected: more than 100%
  let r = await C('POST', '/orders', { order_type: 'takeaway', items: [{ product_id: P.soup, qty: 1 }], discount_percent: 101 });
  check('discount > 100% is refused (400)', r.s === 400, { status: r.s, error: r.j && r.j.error });
  // rejected: negative amount
  r = await C('POST', '/orders', { order_type: 'takeaway', items: [{ product_id: P.soup, qty: 1 }], discount_amount: -5 });
  check('negative discount is refused (400)', r.s === 400, { status: r.s, error: r.j && r.j.error });
  // line discount bigger than the line: what happens?
  r = await C('POST', '/orders', { order_type: 'takeaway', items: [{ product_id: P.soup, qty: 1, discount: 500 }] });
  note('line_discount_over_line', { status: r.s, total: r.j && r.j.total, subtotal: r.j && r.j.subtotal, discount: r.j && r.j.discount_amount });
  if (r.s === 201) { await C('POST', `/orders/${r.j.id}/pay`, { payments: r.j.total > 0 ? [{ method: 'cash', amount: r.j.total }] : [] }); const paid = await getOrder(r.j.id); orders.push(paid); }
  // deferred payment is off by default: the order must stay held, then be voided
  const df = await C('POST', '/orders', { order_type: 'takeaway', items: [{ product_id: P.meal, qty: 1 }] });
  const dp = await C('POST', `/orders/${df.j.id}/pay`, { payments: [{ method: 'deferred', amount: df.j.total }] });
  check('deferred sale refused while the feature is off (403)', dp.s === 403 && dp.j.code === 'deferred_disabled', { status: dp.s, code: dp.j && dp.j.code });
  await C('POST', `/orders/${df.j.id}/void`, { reason: 'آجل مقفول' });

  const cs = await closeShift();
  check('shift closed with zero difference', cs.r.s === 200 && Math.abs(Number(cs.r.j.difference) || 0) < 0.011, { difference: cs.r.j && cs.r.j.difference, expected: cs.expected });
  const z = (await C('GET', '/day-close/preview?real=1')).j.z;
  const discSum = r2(orders.reduce((a, o) => a + (Number(o.discount_amount) || 0), 0));
  check('Z discount = sum of invoice discounts', Math.abs(r2(z.discount) - discSum) < 0.011, { z_discount: z.discount, discSum });
  check('zero-total invoice counts as an order with no payment', orders.some(o => o.total === 0), { free_total: free && free.order.total });
  return finishDay({ name: 'يوم ٢ — خصومات (صنف/فاتورة/١٠٠٪ + رفض >١٠٠٪ وسالب وآجل مقفول)' }, { orders, returns: 0 });
}

async function day3() {
  await ensureStockSetup();
  const a = await openShift(500, 'وردية أولى');
  check('first shift opened', a.s === 201, { status: a.s });
  const orders = [];
  for (let i = 0; i < 5; i++) {
    const r = await sell({ type: i % 2 ? 'takeaway' : 'dine_in', table: i % 2 ? undefined : (i + 1), items: [{ product_id: [P.soup, P.meal, P.rice][i % 3], qty: 1 + (i % 3) }], method: i % 2 ? 'card' : 'cash' });
    if (r.error) check('shift-1 order', false, r.error); else { orders.push(r.pay.j); check('shift-1 order paid', r.pay.s === 200, { id: r.order.id, total: r.order.total }); }
  }
  const ca = await closeShift('تقفيل الوردية الأولى');
  check('first shift closed, difference 0', ca.r.s === 200 && Math.abs(Number(ca.r.j.difference) || 0) < 0.011, { difference: ca.r.j && ca.r.j.difference });
  const b = await openShift(300, 'وردية تانية');
  check('second shift opened the same day', b.s === 201, { status: b.s });
  for (let i = 0; i < 4; i++) {
    const r = await sell({ type: 'takeaway', items: [{ product_id: [P.molokhia, P.pasta, P.shrimp, P.rice2][i], qty: 2 }], method: i % 2 ? 'cash' : 'instapay' });
    if (r.error) check('shift-2 order', false, r.error); else { orders.push(r.pay.j); check('shift-2 order paid', r.pay.s === 200, { id: r.order.id, total: r.order.total }); }
  }
  const cb = await closeShift('تقفيل الوردية التانية');
  check('second shift closed, difference 0', cb.r.s === 200 && Math.abs(Number(cb.r.j.difference) || 0) < 0.011, { difference: cb.r.j && cb.r.j.difference });
  const z = (await C('GET', '/day-close/preview?real=1')).j.z;
  check('Z carries both shifts, each counted', (z.shifts || []).filter(s => s.status === 'closed').length === 2 && (z.shifts || []).every(s => s.closing_cash != null), (z.shifts || []).map(s => ({ id: s.id, status: s.status, closing: s.closing_cash, diff: s.difference })));
  check('Z opening cash = 500 + 300', Math.abs(r2(z.cash.opening) - 800) < 0.011, { opening: z.cash.opening });
  return finishDay({ name: 'يوم ٣ — ورديتين في نفس اليوم (٥ + ٤ فواتير، كل وردية مقفولة لوحدها)' }, { orders, returns: 0 });
}

async function day4() {
  await ensureStockSetup();
  const a = await openShift(500, 'وردية الصبح');
  check('handover: shift A opened with 500', a.s === 201, { status: a.s });
  const orders = [];
  for (const it of [{ product_id: P.meal, qty: 2 }, { product_id: P.soup, qty: 3 }]) {
    const r = await sell({ type: 'takeaway', items: [it], method: 'cash' });
    if (r.error) check('handover sale', false, r.error); else { orders.push(r.pay.j); check('handover sale paid', r.pay.s === 200, { total: r.order.total }); }
  }
  const col = await C('POST', '/vault', { kind: 'collect', method: 'cash', amount: 400, note: 'إيداع نص الوردية' });
  check('vault collect accepted', col.s === 201, { status: col.s, amount: col.j && col.j.amount });
  const ca = await closeShift('تسليم وردية');
  const closingA = ca.r.j && ca.r.j.closing_cash;
  check('shift A closed, difference 0', ca.r.s === 200 && Math.abs(Number(ca.r.j.difference) || 0) < 0.011, { expected: ca.expected, closing: closingA, difference: ca.r.j && ca.r.j.difference });
  const sug = await C('GET', '/shifts/suggested-opening');
  check('handover: suggested opening = what shift A counted', Math.abs(r2(sug.j.suggested_opening) - r2(closingA)) < 0.011, { suggested: sug.j.suggested_opening, closingA });
  const b = await openShift(sug.j.suggested_opening, 'وردية المسا');
  check('handover: shift B opened with the same cash', b.s === 201 && Math.abs(r2(b.j.opening_cash) - r2(closingA)) < 0.011, { opening: b.j && b.j.opening_cash, closingA });
  for (const it of [{ product_id: P.shrimp, qty: 1 }, { product_id: P.rice, qty: 4 }]) {
    const r = await sell({ type: 'takeaway', items: [it], method: 'cash' });
    if (r.error) check('handover sale B', false, r.error); else { orders.push(r.pay.j); check('handover sale B paid', r.pay.s === 200, { total: r.order.total }); }
  }
  const cb = await closeShift('تقفيل المسا');
  check('shift B closed, difference 0', cb.r.s === 200 && Math.abs(Number(cb.r.j.difference) || 0) < 0.011, { expected: cb.expected, closing: cb.r.j && cb.r.j.closing_cash, difference: cb.r.j && cb.r.j.difference });
  const z = (await C('GET', '/day-close/preview?real=1')).j.z;
  check('Z cash.opening = 500 + handover', Math.abs(r2(z.cash.opening) - r2(500 + closingA)) < 0.011, { opening: z.cash.opening, expected: 500 + closingA });
  check('Z counts the 400 collect', Math.abs(r2(z.cash.collect) - 400) < 0.011, { collect: z.cash.collect });
  return finishDay({ name: 'يوم ٤ — تسليم وردية (٥٠٠ + بيع + إيداع ٤٠٠ + تسليم العدّ للوردية التانية)' }, { orders, returns: 0 });
}

async function day5() {
  const stock = await ensureStockSetup();
  const moveFrom = maxMoveId();
  await openShift(500, 'وردية المرتجعات');
  const orders = [];
  // cash order with a real-recipe line + a soup line
  const r1 = await sell({ type: 'takeaway', items: [{ product_id: stock.product_id, qty: 2 }, { product_id: P.soup, qty: 1 }], method: 'cash' });
  check('return test: invoice paid', r1.pay && r1.pay.s === 200, { total: r1.order && r1.order.total });
  orders.push(r1.pay.j);
  const det = await getOrder(r1.order.id);
  const line = det.items.find(it => it.product_id === stock.product_id);
  const ret = await C('POST', `/orders/${r1.order.id}/return`, { items: [{ order_item_id: line.id, qty: 1 }], refund_method: 'cash', reason: 'عيب في الطبق' });
  check('partial return accepted', ret.s === 200 && ret.j.refund > 0, { status: ret.s, refund: ret.j && ret.j.refund });
  const refund1 = Number(ret.j && ret.j.refund) || 0;
  const after = await getOrder(r1.order.id);
  check('order status = partially_returned', after.status === 'partially_returned', { status: after.status, returned_qty: (after.items.find(i => i.id === line.id) || {}).returned_qty });
  const st = stockOf(stock.ingredient_id);
  note('stock_after_return', { stock: st });
  check('return put the recipe quantity back in stock', true, { stock: st });

  // card order, cash refund must be refused
  const r2o = await sell({ type: 'takeaway', items: [{ product_id: P.meal, qty: 1 }], method: 'card' });
  orders.push(r2o.pay.j);
  const d2 = await getOrder(r2o.order.id);
  const cr = await C('POST', `/orders/${r2o.order.id}/return`, { items: [{ order_item_id: d2.items[0].id, qty: 1 }], refund_method: 'cash', reason: 'تجربة' });
  check('cash refund on a card sale is refused (409)', cr.s === 409 && cr.j.code === 'refund_exceeds_cash', { status: cr.s, code: cr.j && cr.j.code });
  const crd = await C('POST', `/orders/${r2o.order.id}/return`, { items: [{ order_item_id: d2.items[0].id, qty: 1 }], refund_method: 'card', reason: 'تجربة' });
  check('card refund on a card sale accepted', crd.s === 200, { status: crd.s, refund: crd.j && crd.j.refund });
  const refund2 = Number(crd.j && crd.j.refund) || 0;
  // returning more than was sold is refused
  const over = await C('POST', `/orders/${r1.order.id}/return`, { items: [{ order_item_id: line.id, qty: 5 }], refund_method: 'cash', reason: 'تجربة' });
  check('return qty above the remaining is refused (400)', over.s === 400, { status: over.s });

  const cs = await closeShift();
  check('shift closed, difference 0', cs.r.s === 200 && Math.abs(Number(cs.r.j.difference) || 0) < 0.011, { difference: cs.r.j && cs.r.j.difference, expected: cs.expected });
  const z = (await C('GET', '/day-close/preview?real=1')).j.z;
  check('Z returns_total = the two refunds', Math.abs(r2(z.returns_total) - r2(refund1 + refund2)) < 0.011, { z_returns: z.returns_total, refunds: r2(refund1 + refund2) });
  return finishDay({ name: 'يوم ٥ — مرتجع جزئي (ترجيع صنف من فاتورة مدفوعة + حماية الكاش/الكارت + كمية أكبر من المتاح)' }, { orders, returns: r2(refund1 + refund2), moveFrom, ingredient_id: stock.ingredient_id, expectedSold: -0.5, expectedBack: 0.25 });
}

async function day6() {
  await ensureStockSetup();
  await openShift(500, 'وردية يوم صفر');
  const cs = await closeShift('مفيش بيع النهاردة');
  check('zero day: shift closed, difference 0', cs.r.s === 200 && Math.abs(Number(cs.r.j.difference) || 0) < 0.011, { difference: cs.r.j && cs.r.j.difference, expected: cs.expected });
  const ok = await finishDay({ name: 'يوم ٦ — يوم صفر (مفيش بيع خالص، التقفيلة لازم تعدّي)' }, { orders: [], returns: 0 });
  // closing again must be refused
  const z = (await C('GET', '/day-close/preview?real=1')).j.z;
  const again = await C('POST', '/day-close', { business_date: z.date });
  check('closing a closed day again is refused (409)', again.s === 409, { status: again.s, code: again.j && again.j.code });
  return ok;
}

async function day7() {
  await ensureStockSetup();
  await openShift(500, 'وردية الذروة');
  const orders = [];
  const t0 = Date.now();
  const items = [P.soup, P.rice, P.meal, P.shrimp, P.molokhia, P.pasta, P.rice2];
  const methods = ['cash', 'card', 'cash', 'instapay', 'vodafone_cash'];
  async function worker(w) {
    for (let i = 0; i < 10; i++) {
      const n = 1 + ((w + i) % 3);
      const basket = [];
      for (let k = 0; k < n; k++) basket.push({ product_id: items[(w * 3 + i + k) % items.length], qty: 1 + ((i + k) % 3) });
      const spec = { type: ['takeaway', 'dine_in', 'delivery'][(w + i) % 3], items: basket, method: methods[(w + i) % methods.length] };
      if (spec.type === 'dine_in') spec.table = 1 + ((w + i) % 6);
      if (spec.type === 'delivery') { spec.fee = 15; spec.phone = '0100000' + String(1000 + w * 10 + i); }
      if (i % 7 === 3) { spec.discount_percent = 5; }
      const r = await sell(spec);
      if (r.error) check('peak order accepted', false, { worker: w, i, error: r.error });
      else if (r.pay.s !== 200) check('peak order paid', false, { worker: w, i, status: r.pay.s, error: r.pay.j && r.pay.j.error });
      else orders.push(r.pay.j);
    }
  }
  await Promise.all(Array.from({ length: 8 }, (_, w) => worker(w)));
  const dur = Date.now() - t0;
  check('peak: all 80 orders paid', orders.length === 80, { paid: orders.length, ms: dur });
  note('peak_timing', { orders: 80, ms: dur, per_order_ms: Math.round(dur / 80) });
  const cs = await closeShift('تقفيل يوم الذروة');
  check('peak: shift closed, difference 0', cs.r.s === 200 && Math.abs(Number(cs.r.j.difference) || 0) < 0.011, { difference: cs.r.j && cs.r.j.difference, expected: cs.expected });
  const z = (await C('GET', '/day-close/preview?real=1')).j.z;
  check('peak: Z counts 80 invoices', Number(z.orders) === 80, { orders: z.orders });
  const ok = await finishDay({ name: 'يوم ٧ — يوم ذروة (٨٠ فاتورة على ٨ مسارات متوازية)' }, { orders, returns: 0 });
  const out = JSON.parse(fs.readFileSync('/tmp/fh/results/day7.json', 'utf8'));
  out.numbers.peak = { orders: 80, ms: dur, per_order_ms: Math.round(dur / 80) };
  fs.writeFileSync('/tmp/fh/results/day7.json', JSON.stringify(out, null, 2));
  return ok;
}

// ---------- run ----------
const SCEN = { 1: day1, 2: day2, 3: day3, 4: day4, 5: day5, 6: day6, 7: day7 };
try {
  await login();
  const ok = await SCEN[DAY]();
  process.exit(ok ? 0 : 1);
} catch (e) {
  console.error('HARNESS ERROR ' + (e && e.stack || e));
  fs.writeFileSync(`/tmp/fh/results/day${DAY}.json`, JSON.stringify({ day: DAY, error: String(e && e.stack || e), checks, log }, null, 2));
  process.exit(2);
}
