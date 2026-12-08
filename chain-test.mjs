// اختبار السلسلة الكامل — منظومة نور البحر (v3.91-logout-fix)
// -----------------------------------------------------------------------------
// يمشي سيناريو واحد من الأول للآخر على تنصيب نضيف ويسجّل نفس الرقم من كل شاشة:
//   صنف + وصفة → بيعة → دفع → تيكت مطبخ → حركة مخزن → تكلفة → قيد حسابات →
//   إقفال وردية → إقفال يوم → تقارير → لوحة المالك
// كل رقم هنا مقروء من واجهة برمجية (نفس اللي الشاشة بتنادي عليه) أو من قاعدة بيانات
// التطبيق نفسه — مفيش رقم مكتوب بالإيد ومفيش تعديل على أي كود.
//
// التشغيل:  node chain-test.mjs            (المنظومة شغالة: node launcher.cjs)
// متغيرات:  FH_ROOT=/path/to/suite · SCENARIO=recipe|norecipe · OUT=/tmp/result.json
// -----------------------------------------------------------------------------
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';

const require = createRequire(import.meta.url);
const ROOT = process.env.FH_ROOT || '/downloads/fh';
const BRANCH = process.env.FH_BRANCH || 'b1';
const SCENARIO = process.env.SCENARIO || 'recipe';   // recipe = الصنف مربوط بوصفة · norecipe = مش مربوط
const OUT = process.env.OUT || `/tmp/chain-${SCENARIO}.json`;
const PORT = { hub: 4600, cashier: 4601, warehouse: 4602, cost: 4603, accounts: 4604, owner: 4605, taqum: 4606 };

const sec = Object.fromEntries(fs.readFileSync(ROOT + '/data/.secrets', 'utf8').trim().split(/\r?\n/)
  .map(l => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1)]; }));
const sso = require(ROOT + '/shared/sso.cjs');
const state = JSON.parse(fs.readFileSync(ROOT + '/data/auth-state.json', 'utf8'));

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const out = { scenario: SCENARIO, branch: BRANCH, root: ROOT, started_at: new Date().toISOString(), steps: [], numbers: {}, deltas: {}, checks: [] };
const step = (name, detail) => { out.steps.push({ at: new Date().toISOString(), name, detail }); console.log('\n## ' + name + (detail !== undefined ? '  ' + JSON.stringify(detail).slice(0, 500) : '')); };
const check = (name, ok, detail) => { out.checks.push({ name, ok: !!ok, detail }); console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (detail !== undefined ? '  ' + JSON.stringify(detail).slice(0, 500) : '')); };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// ---------- جلسة موحّدة: نفس الكوكي الموقّع اللي الهب بيسلّمه ----------
const JAR = {};
function hubCookie(app) {
  const live = state.users.owner;
  const tok = sso.sign({ sub: 1, u: 'owner', r: live.role, n: live.name, apps: live.apps, br: live.branches || [],
    tv: live.tv || 0, exp: Date.now() + 7 * 86400e3, iat: Date.now() }, sec.FH_SESSION_KEY);
  return `fh_sess_${app}=` + tok;
}
const CSRF = { warehouse: 'warehouse-app', cost: 'cost-app', accounts: 'ledger', owner: 'owner-app', cashier: 'cashier', taqum: 'taqum' };
async function api(app, method, path, body, headers = {}) {
  const r = await fetch(`http://127.0.0.1:${PORT[app]}${path}`, {
    method, headers: { 'content-type': 'application/json', cookie: JAR[app] || '', 'x-requested-with': CSRF[app] || app, ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const set = r.headers.getSetCookie ? r.headers.getSetCookie() : [];
  if (set.length) {
    const keep = (JAR[app] || '').split('; ').filter(Boolean);
    for (const c of set) { const kv = c.split(';')[0]; const name = kv.split('=')[0]; const i = keep.findIndex(x => x.split('=')[0] === name); if (i >= 0) keep[i] = kv; else keep.push(kv); }
    JAR[app] = keep.join('; ');
  }
  const txt = await r.text();
  let j; try { j = JSON.parse(txt); } catch { j = { raw: txt.slice(0, 400) }; }
  return { s: r.status, j };
}
const C = (m, p, b, h) => api('cashier', m, p, b, h);
const dbRO = (file) => new DatabaseSync(ROOT + '/data/' + file, { readOnly: true });

async function openSessions() {
  const res = {};
  for (const app of ['cashier', 'warehouse', 'cost', 'accounts', 'owner', 'taqum']) {
    JAR[app] = hubCookie(app);
    const r = await api(app, 'POST', '/api/sso');
    res[app] = { status: r.s, body: r.j && (r.j.ok ? 'ok' : r.j.error || r.j) };
  }
  out.numbers.sessions = res;
  step('sessions', res);
}

// ---------- 0) تنصيب نضيف ----------
async function bootstrap() {
  JAR.cashier = hubCookie('cashier');
  const st = await C('GET', '/api/setup/status');
  if (st.s === 200 && st.j && st.j.needs_setup) {
    const su = await C('POST', '/api/setup', { store_name: 'نور البحر', username: 'owner', password: sec.PWD, pin: sec.PIN || '1234', keep_demo: false });
    step('setup.first_run', { status: su.s, body: su.j });
  } else step('setup.already_done', { status: st.s });
  { const db = dbRO('cashier.db');
    const demoOrders = db.prepare('SELECT COUNT(*) n FROM orders WHERE coalesce(demo,0)=1').get().n;
    const realOrders = db.prepare('SELECT COUNT(*) n FROM orders WHERE coalesce(demo,0)=0').get().n;
    db.close();
    out.numbers.install_state = { demo_orders: demoOrders, real_orders: realOrders };
    if (demoOrders > 0 && realOrders === 0) {
      const cl = await C('POST', '/api/demo/clear', { confirm: 'امسح البيانات التجريبية' });
      step('demo.clear', { status: cl.s, body: cl.j });
    }
  }
  await openSessions();
  const me = await C('GET', '/api/me');
  check('جلسة المالك مفتوحة على الكاشير', me.s === 200, { status: me.s, user: me.j && me.j.username });
}

// ---------- 1) الأصناف: خامة + صنف بوصفة + صنف من غير وصفة ----------
async function setupItems() {
  const ingName = 'سمك بلطي (خامة اختبار السلسلة)';
  let ing = null;
  { const db = dbRO('cashier.db'); ing = db.prepare('SELECT * FROM products WHERE branch=? AND name_ar=?').get(BRANCH, ingName); db.close(); }
  if (!ing) {
    const r = await C('POST', '/api/products', { name_ar: ingName, name_en: 'tilapia', price: 0, cost: 100, stock: 100, unit: 'كجم' });
    if (r.s !== 201) throw new Error('ingredient create ' + r.s + ' ' + JSON.stringify(r.j));
    ing = r.j;
  }
  let withRecipe = null;
  { const db = dbRO('cashier.db'); withRecipe = db.prepare("SELECT * FROM products WHERE branch=? AND name_ar='طبق سمك مشوي (وصفة)'").get(BRANCH); db.close(); }
  if (!withRecipe) {
    const r = await C('POST', '/api/products', { name_ar: 'طبق سمك مشوي (وصفة)', price: 250, cost: 0, stock: 0, unit: 'طبق' });
    if (r.s !== 201) throw new Error('dish create ' + r.s);
    withRecipe = r.j;
    const put = await C('PUT', `/api/products/${withRecipe.id}/recipe`, { lines: [{ ingredient_id: ing.id, qty: 0.25 }] });
    if (put.s !== 200) throw new Error('recipe ' + put.s + ' ' + JSON.stringify(put.j));
  }
  let noRecipe = null;
  { const db = dbRO('cashier.db'); noRecipe = db.prepare("SELECT * FROM products WHERE branch=? AND name_ar='طبق بدون وصفة (اختبار)'").get(BRANCH); db.close(); }
  if (!noRecipe) {
    const r = await C('POST', '/api/products', { name_ar: 'طبق بدون وصفة (اختبار)', price: 200, cost: 0, stock: 10, unit: 'طبق' });
    if (r.s !== 201) throw new Error('norecipe dish create ' + r.s);
    noRecipe = r.j;
  }
  await sleep(1500); // دفعة لقطة المنيو للتكاليف
  step('items', { ingredient: { id: ing.id, cost: ing.cost, stock: ing.stock }, with_recipe: { id: withRecipe.id, price: withRecipe.price, dish_id: withRecipe.dish_id }, no_recipe: { id: noRecipe.id, price: noRecipe.price } });
  return { ing, withRecipe, noRecipe };
}

// ---------- 2) مخزن: استلام 10 كجم من صنف موجود في المخزن والتكاليف ----------
async function warehouseReceive() {
  const st0 = await api('warehouse', 'GET', '/api/stock?real=1');
  if (st0.s !== 200) { out.numbers.warehouse_error = { status: st0.s, body: st0.j }; return; }
  const items = st0.j.items || [];
  const fish = items.find(i => /سمك بوري/.test(String(i.name))) || items[0];
  const before = { qty: fish && fish.qty, value: fish && fish.value, total_value: st0.j.total_value };
  // R3: مخزون التكاليف لنفس الصنف قبل الاستلام (لازم يزيد 10 كجم و1400 ج بعد الإصلاح)
  const costBefore = { qty: costItemQty(fish.name), value: costStockValue() };
  const rec = await api('warehouse', 'POST', '/api/receive', { item_id: fish.id, qty: 10, unit_cost: 140, temp_c: 2, note: 'استلام اختبار السلسلة' });
  await sleep(2500);
  const st1 = await api('warehouse', 'GET', '/api/stock?real=1');
  const fish1 = (st1.j.items || []).find(i => i.id === fish.id);
  out.numbers.cost_stock_on_receive = { item: fish.name, before: costBefore, after: { qty: costItemQty(fish.name), value: costStockValue() } };
  out.numbers.warehouse_receive = { item: fish.name, before, after: { qty: fish1 && fish1.qty, value: fish1 && fish1.value, total_value: st1.j.total_value }, status: rec.s, body: rec.j };
  step('warehouse.receive', out.numbers.warehouse_receive);
  check('استلام المخزن زوّد رصيد الصنف 10', r2(fish1 && fish1.qty) - r2(fish && fish.qty) === 10, { before: fish && fish.qty, after: fish1 && fish1.qty });
}

// ---------- 3) وردية + بيع + دفع + تيكت مطبخ + حركة مخزن ----------
function stockCashier(pid) { const db = dbRO('cashier.db'); const x = db.prepare('SELECT stock FROM products WHERE id=?').get(pid); db.close(); return x ? x.stock : null; }
function costItemQty(name) { try { const db = dbRO('cost.db'); const r = db.prepare("SELECT coalesce(sum(case m.kind when 'in' then m.qty else -m.qty end),0) qty FROM items i LEFT JOIN stock_moves m ON m.item_id=i.id WHERE i.name=?").get(name); db.close(); return r ? r2(r.qty) : null; } catch (e) { return null; } }
function costStockValue() {
  try {
    const db = dbRO('cost.db');
    const r = db.prepare("SELECT coalesce(sum(qty * avg_cost),0) v FROM (SELECT i.avg_cost, coalesce(sum(case m.kind when 'in' then m.qty else -m.qty end),0) qty FROM items i LEFT JOIN stock_moves m ON m.item_id=i.id GROUP BY i.id)").get();
    db.close();
    return r ? r2(r.v) : null;
  } catch (e) { return null; }
}
function whItemQty(name) { try { const db = dbRO('warehouse.db'); const r = db.prepare("SELECT coalesce(sum(case m.kind when 'in' then m.qty else -m.qty end),0) qty FROM items i LEFT JOIN moves m ON m.item_id=i.id WHERE i.name=?").get(name); db.close(); return r ? r2(r.qty) : null; } catch (e) { return null; } }

async function sellDay(items) {
  const ingName = items.ing.name_ar;
  const before = { cashier_stock: stockCashier(items.ing.id), cost_fish_qty: costItemQty('سمك بوري'), wh_fish_qty: whItemQty('سمك بوري') };
  const open = await C('POST', '/api/shifts/open', { cashier_name: 'كاشير اختبار السلسلة', opening_cash: 1000 });
  if (open.s !== 201) throw new Error('shift open ' + open.s + ' ' + JSON.stringify(open.j));
  step('shift.open', { id: open.j.id, opening_cash: open.j.opening_cash });

  const want = SCENARIO === 'recipe' ? items.withRecipe : items.noRecipe;
  const o = await C('POST', '/api/orders', { order_type: 'dine_in', items: [{ product_id: want.id, qty: 2 }] });
  if (o.s !== 201) throw new Error('order ' + o.s + ' ' + JSON.stringify(o.j));
  const order = o.j;
  step('order.created', { id: order.id, receipt_no: order.receipt_no, item: want.name_ar, qty: 2, unit_price: want.price, subtotal: order.subtotal, vat: order.vat_amount, total: order.total });
  const pay = await C('POST', `/api/orders/${order.id}/pay`, { payments: [{ method: 'cash', amount: order.total }] });
  if (pay.s !== 200) throw new Error('pay ' + pay.s + ' ' + JSON.stringify(pay.j));
  step('order.paid', { status: (pay.j && pay.j.status) || (pay.j.order && pay.j.order.status), total: order.total });

  { const db = dbRO('cashier.db');
    const jobs = db.prepare("SELECT station,kind,status,COALESCE(last_error,'') last_error FROM print_jobs WHERE receipt_no=?").all(order.receipt_no);
    db.close();
    out.numbers.print_jobs = jobs;
    step('kitchen.ticket', { jobs });
    check('تيكت مطبخ اتولد للفاتورة (sent أو skipped برسالة)', jobs.length > 0, { jobs: jobs.length });
  }
  const after = { cashier_stock: stockCashier(items.ing.id), cost_fish_qty: costItemQty('سمك بوري'), wh_fish_qty: whItemQty('سمك بوري') };
  out.numbers.stock = { ingredient: ingName, before, after,
    cashier_consumed: r2((before.cashier_stock || 0) - (after.cashier_stock || 0)),
    cost_consumed: r2((before.cost_fish_qty || 0) - (after.cost_fish_qty || 0)),
    warehouse_consumed: r2((before.wh_fish_qty || 0) - (after.wh_fish_qty || 0)) };
  step('stock.after_sale', out.numbers.stock);
  return { order, shiftId: open.j.id, product: want };
}

// ---------- 4) الأرقام بعد البيع: التكاليف والحسابات ----------
async function waitForAccounts(date, n = 12) {
  for (let i = 0; i < n; i++) {
    const db = dbRO('accounts.db');
    const c = db.prepare("SELECT COUNT(*) n FROM journals WHERE day=? AND source='cashier'").get(date).n;
    db.close();
    if (c > 0) return c;
    await sleep(2000);
  }
  return 0;
}

async function captureAfterSale(ctx, items, date) {
  // التكاليف: صف البيع (سعر وتكلفة وقت البيع) + مطابقة المنيو + هامش الطبق
  const costSale = await api('cost', 'GET', `/api/sales?from=${date}&to=${date}`);
  out.numbers.cost_sales = costSale.s === 200 ? (costSale.j || []).map(x => ({ dish: x.dish, qty: x.qty, price_each: x.price_each, cost_each: x.cost_each, cost_missing: x.cost_missing })) : { error: costSale.s, body: costSale.j };

  const menu = await api('cost', 'GET', '/api/menu');
  if (menu.s === 200) out.numbers.cost_menu = { loaded: menu.j.loaded, items_total: menu.j.items_total, items_active: menu.j.items_active, recipes_done: menu.j.recipes_done, unmapped: menu.j.unmapped, no_recipe: menu.j.no_recipe };
  else out.numbers.cost_menu_error = { status: menu.s, body: menu.j };

  const dishes = await api('cost', 'GET', '/api/dishes');
  if (dishes.s === 200) {
    const list = Array.isArray(dishes.j) ? dishes.j : (dishes.j.dishes || []);
    out.numbers.cost_dishes = { n: list.length, sample: list.filter(d => /سمك|وصفة/.test(String(d.name))).map(d => ({ name: d.name, price: d.price, cost: r2(d.cost), margin: d.margin })) };
  } else out.numbers.cost_dishes_error = { status: dishes.s, body: dishes.j };

  // الحسابات: انتظار وصول الحدث ثم قراءة القيد
  const jn = await waitForAccounts(date);
  { const db = dbRO('accounts.db');
    const js = db.prepare("SELECT id,day,memo,source,event_id FROM journals WHERE day=? AND source='cashier' ORDER BY id DESC LIMIT 5").all(date);
    const lines = js.length ? db.prepare(`SELECT account,debit,credit,memo FROM lines WHERE journal_id IN (${js.map(() => '?').join(',')}) ORDER BY id`).all(...js.map(x => x.id)) : [];
    db.close();
    out.numbers.accounts_journals = js; out.numbers.accounts_lines = lines; out.numbers.accounts_wait_cycles = jn;
  }
  step('accounts.entry', { journals: out.numbers.accounts_journals, lines: out.numbers.accounts_lines });
  check('قيد الحسابات اتكتب للفاتورة (مدين = دائن)', (out.numbers.accounts_lines || []).length > 0 &&
    Math.abs((out.numbers.accounts_lines || []).reduce((a, l) => a + (l.debit || 0), 0) - (out.numbers.accounts_lines || []).reduce((a, l) => a + (l.credit || 0), 0)) < 0.02,
    { lines: (out.numbers.accounts_lines || []).length });
}

// ---------- 5) إقفال وردية ----------
async function closeShift() {
  const v = await C('GET', '/api/vault');
  const drawer = v.j && v.j.drawer;
  const expected = drawer ? drawer.expected : null;
  const cl = await C('POST', '/api/shifts/close', { closing_cash: expected, notes: 'عدّ مطابق — اختبار السلسلة' });
  if (cl.s !== 200) throw new Error('shift close ' + cl.s + ' ' + JSON.stringify(cl.j));
  out.numbers.shift = { opening: drawer && drawer.opening, cash_sales: drawer && drawer.cash_sales, expected: drawer && drawer.expected, closing: cl.j.closing_cash, difference: cl.j.difference, status: cl.j.status };
  step('shift.close', out.numbers.shift);
  check('فرق الخزنة في الوردية = صفر (العدّ = المتوقع)', Math.abs(Number(cl.j.difference) || 0) < 0.011, { difference: cl.j.difference });
}

// ---------- 6) إقفال اليوم ----------
async function closeDay(date) {
  const prev = await C('GET', '/api/day-close/preview?real=1');
  if (prev.s !== 200) throw new Error('preview ' + prev.s + ' ' + JSON.stringify(prev.j).slice(0, 300));
  const z0 = prev.j.z || {};
  out.numbers.z_preview = { date: z0.date, window_from: z0.window_from, orders: z0.orders, net_sales: z0.net_sales, subtotal: z0.subtotal, vat: z0.vat, discount: z0.discount, avg_basket: z0.avg_basket, cash: z0.cash, variance: z0.cash_variance, can_close: prev.j.can_close, blockers: (prev.j.blockers || []).map(b => b.code) };
  step('day-close.preview', out.numbers.z_preview);
  let cl = await C('POST', '/api/day-close', { business_date: z0.date, notes: 'اختبار السلسلة' });
  if (cl.s === 409) {
    out.numbers.day_close_first_try = { status: cl.s, code: cl.j && cl.j.code, error: cl.j && cl.j.error };
    await sleep(5000);
    cl = await C('POST', '/api/day-close', { business_date: z0.date, notes: 'اختبار السلسلة' });
  }
  if (cl.s !== 201) { out.numbers.day_close_error = { status: cl.s, body: cl.j }; step('day-close.failed', out.numbers.day_close_error); return null; }
  const z = cl.j.z || z0;
  out.numbers.z = { date: z.date, seq: cl.j.seq, orders: z.orders, subtotal: z.subtotal, vat: z.vat, discount: z.discount, net_sales: z.net_sales, avg_basket: z.avg_basket, refunds: z.refunds, returns_total: z.returns_total, pay_total: z.pay_total, by_method: z.by_method, cash: z.cash, variance: z.cash_variance, shifts: (z.shifts || []).map(s => ({ id: s.id, opening: s.opening_cash, expected: s.expected_cash, closing: s.closing_cash, difference: s.difference })) };
  step('day-close.closed', out.numbers.z);
  return z.date;
}

// ---------- 7) تقارير كل تطبيق لنفس اليوم ----------
async function captureReports(date) {
  const rep = await C('GET', `/api/reports/summary?from=${encodeURIComponent(date + ' 00:00:00')}&to=${encodeURIComponent(date + ' 23:59:59')}`);
  if (rep.s === 200) {
    const d = rep.j;
    out.numbers.cashier_report = { sales: d.sales, orders: d.orders, avg_basket: d.avg_basket, vat: d.vat, discount: d.discounts, refunds: d.refunds, gross_profit: d.gross_profit, margin: d.sales ? r2(d.gross_profit / d.sales * 100) : null, no_cost_rows: d.no_cost_rows, legacy_cost_rows: d.legacy_cost_rows, top_products: (d.top_products || []).map(p => ({ name: p.name, qty: p.qty, revenue: p.revenue, cogs: p.cogs, profit: r2(p.revenue - p.cogs) })) };
  } else out.numbers.cashier_report_error = { status: rep.s, body: rep.j };

  const sum = await api('cost', 'GET', `/api/summary?days=7&day=${date}&branch=${BRANCH}`);
  if (sum.s === 200) {
    const t = sum.j.today || {};
    out.numbers.cost_summary = { date: t.date, revenue: t.revenue, revenue_net: t.revenue_net, vat: t.vat, revenue_mapped: t.revenue_mapped, revenue_unmapped: t.revenue_unmapped, cogs: t.cogs, waste: t.waste, gross_profit: t.gross_profit, margin: t.margin, orders: t.orders, units: t.units, cogs_coverage: sum.j.cogs_coverage, labor: sum.j.labor && { cost: sum.j.labor.cost, hours: sum.j.labor.hours, complete: sum.j.labor.complete, source: sum.j.labor.source, pct: sum.j.labor.labor_pct_of_sales, prime_pct: sum.j.labor.prime_cost_pct }, margin_reliable: sum.j.margin_reliable };
  } else out.numbers.cost_summary_error = { status: sum.s, body: sum.j };

  const crep = await api('cost', 'GET', `/api/report?from=${date}&to=${date}&branch=${BRANCH}`);
  if (crep.s === 200) out.numbers.cost_report = { revenue: crep.j.revenue, revenue_mapped: crep.j.revenue_mapped, revenue_unmapped: crep.j.revenue_unmapped, cogs: crep.j.cogs, waste: crep.j.waste, gross_profit: crep.j.gross_profit, margin: crep.j.margin, orders: crep.j.orders, unmapped: crep.j.unmapped, byDish: (crep.j.byDish || []).filter(x => /سمك|وصفة/.test(String(x.name))) };
  else out.numbers.cost_report_error = { status: crep.s, body: crep.j };

  const inc = await api('accounts', 'GET', `/api/reports/income?from=${date}&to=${date}&real=1`);
  if (inc.s === 200) {
    const i = inc.j;
    out.numbers.accounts_income = { revenue: i.revenue, net_revenue: i.net_revenue, cogs: i.cogs, waste: i.waste, gross_profit: i.gross_profit, cogs_known: i.cogs_known, labor: i.labor, ratios: i.ratios, vat: i.vat };
  } else out.numbers.accounts_income_error = { status: inc.s, body: inc.j };

  const vat = await api('accounts', 'GET', `/api/reports/vat?from=${date}&to=${date}&real=1`);
  out.numbers.accounts_vat = vat.s === 200 ? vat.j : { error: vat.s, body: vat.j };

  const tb = await api('accounts', 'GET', `/api/reports/trial-balance?from=${date}&to=${date}&real=1`);
  if (tb.s === 200) {
    const rows = Array.isArray(tb.j) ? tb.j : (tb.j.rows || tb.j.accounts || []);
    const codeOf = (r) => String(r.code || r.account || '');
    const bal = (acc) => r2(rows.filter(r => codeOf(r) === acc).reduce((a, r) => a + (Number(r.credit) || 0) - (Number(r.debit) || 0), 0));
    out.numbers.accounts_tb = { revenue_4: r2(rows.filter(r => codeOf(r).startsWith('4')).reduce((a, r) => a + (Number(r.credit) || 0) - (Number(r.debit) || 0), 0)), vat_2201: bal('2201'), cogs_5101: r2(-bal('5101')), balanced: tb.j.balanced, total_debit: tb.j.total_debit, total_credit: tb.j.total_credit, rows_n: rows.length, sample: rows.filter(r => /^(4|2201|5101|1101)/.test(codeOf(r))).map(r => ({ code: codeOf(r), name: r.name, debit: r.debit, credit: r.credit })) };
  } else out.numbers.accounts_tb_error = { status: tb.s, body: tb.j };

  const ov = await api('owner', 'GET', '/api/overview');
  if (ov.s === 200) {
    const k = ov.j.kpis || {};
    out.numbers.owner = { cards: (ov.j.cards || []).map(c => ({ key: c.key, label: c.label, value: c.value, source: c.source })), kpis: { revenueToday: k.revenueToday, ordersToday: k.ordersToday, revenue30: k.revenue30, cost30: k.cost30, profit30: k.profit30, laborCost: k.laborCost, laborPct: k.laborPct, primePct: k.primePct, cogsCoverage: k.cogsCoverage, marginReliable: k.marginReliable, gpStatus: k.gpStatus }, dataSources: ov.j.dataSources, dayClose: ov.j.dayClose };
  } else out.numbers.owner_error = { status: ov.s, body: ov.j };

  const st = await api('warehouse', 'GET', '/api/stock?real=1');
  if (st.s === 200) {
    const its = st.j.items || [];
    out.numbers.warehouse_stock = { total_value: st.j.total_value, items_n: its.length, fish: its.filter(i => /سمك بوري/.test(String(i.name))).map(i => ({ name: i.name, qty: i.qty, value: i.value })) };
  } else out.numbers.warehouse_stock_error = { status: st.s, body: st.j };

  // المفتاح اللي تطبيق المالك بيبعته فعلاً للتكاليف (FH_KEY = FH_SHARED_KEY من اللانشر)
  { const r = await fetch(`http://127.0.0.1:${PORT.cost}/api/summary?days=7`, { headers: { 'x-fh-key': sec.FH_SHARED_KEY } });
    out.numbers.owner_key_probe = { key_used_by_owner_app: 'FH_SHARED_KEY', cost_status: r.status, cost_status_with_feed_key: (await fetch(`http://127.0.0.1:${PORT.cost}/api/summary?days=7`, { headers: { 'x-fh-key': sec.FH_FEED_KEY } })).status };
  }

  const rec = await C('GET', `/api/reconcile?day=${date}&branch=${BRANCH}&fresh=1`);
  if (rec.s === 200) out.numbers.reconcile = { ok: rec.j.ok, sent_n: rec.j.sent_n, sent_total_cost: rec.j.sent_total_cost, sent_total_acc: rec.j.sent_total_acc, flows: (rec.j.flows || []).map(f => ({ key: f.key, status: f.status, sent: f.sent, received: f.received, diff: f.diff, unexplained: f.unexplained, basis: f.basis })) };
  else out.numbers.reconcile_error = { status: rec.s, body: rec.j };
}

// ---------- 8) المقارنة: نفس الرقم في كل مكان ----------
function compare() {
  const n = out.numbers, D = out.deltas;
  const cr = n.cashier_report || {}, cs = n.cost_summary || {}, ai = n.accounts_income || {}, z = n.z || {}, ow = n.owner || {};
  const card = (k) => { const c = (ow.cards || []).find(x => x.key === k); return c ? c.value : null; };
  const tb = n.accounts_tb || {};
  D.revenue = {
    cashier_report_sales: cr.sales, z_net_sales: z.net_sales, cost_revenue: cs.revenue, accounts_revenue: ai.revenue,
    owner_revenue_today: ow.kpis && ow.kpis.revenueToday, owner_card_revenue: card('revenue'),
    cashier_minus_cost: r2((cr.sales || 0) - (cs.revenue || 0)),
    cashier_minus_accounts: r2((cr.sales || 0) - (ai.revenue || 0)),
    cost_minus_accounts: r2((cs.revenue || 0) - (ai.revenue || 0)),
    z_vat: z.vat, cashier_report_vat: cr.vat, accounts_output_vat: n.accounts_vat && n.accounts_vat.output_vat, tb_vat_2201: tb.vat_2201,
  };
  D.orders = { cashier: cr.orders, z: z.orders, cost: cs.orders, owner_today: ow.kpis && ow.kpis.ordersToday, owner_card: card('orders') };
  D.avg_ticket = { cashier_avg_basket: cr.avg_basket, z_avg_basket: z.avg_basket, owner_avgTicket: card('avgTicket'), cost_avg: cs.orders ? r2((cs.revenue || 0) / cs.orders) : null };
  D.cost = { cashier_cogs: r2((cr.sales || 0) - (cr.gross_profit || 0)), cost_cogs: cs.cogs, accounts_cogs: ai.cogs, accounts_tb_5101: tb.cogs_5101, cashier_top_cogs: (cr.top_products || []).reduce((a, p) => a + (p.cogs || 0), 0) };
  D.profit = { cashier_gross_profit: cr.gross_profit, cashier_margin_pct: cr.margin, cost_gross_profit: cs.gross_profit, cost_margin: cs.margin, accounts_gross_profit: ai.gross_profit, owner_profit30: ow.kpis && ow.kpis.profit30, owner_foodCost_pct: card('foodCost') };
  D.labor = { cost_labor: n.cost_summary && n.cost_summary.labor && n.cost_summary.labor.cost, owner_labor: ow.kpis && ow.kpis.laborCost, accounts_labor: ai.labor, cost_labor_complete: n.cost_summary && n.cost_summary.labor && n.cost_summary.labor.complete };
  D.drawer = { shift_expected: n.shift && n.shift.expected, shift_difference: n.shift && n.shift.difference, z_expected: z.cash && z.cash.expected, z_variance: z.variance };
  D.stock = { ingredient: n.stock && n.stock.ingredient, cashier_consumed: n.stock && n.stock.cashier_consumed, cost_consumed: n.stock && n.stock.cost_consumed, warehouse_consumed: n.stock && n.stock.warehouse_consumed, warehouse_total_value: n.warehouse_stock && n.warehouse_stock.total_value };

  const near = (a, b, tol = 0.011) => a != null && b != null && Math.abs(Number(a) - Number(b)) <= tol;
  check('نفس إجمالي اليوم في تقرير الكاشير والـZ', near(cr.sales, z.net_sales), { cashier: cr.sales, z: z.net_sales });
  check('نفس عدد الفواتير في الكاشير والـZ', cr.orders === z.orders, { cashier: cr.orders, z: z.orders });
  check('إيراد التكاليف = إيراد الحسابات', near(cs.revenue_net, ai.revenue, 0.5), { cost_net: cs.revenue_net, cost_gross: cs.revenue, cost_vat: cs.vat, accounts: ai.revenue, delta: r2((cs.revenue_net || 0) - (ai.revenue || 0)) });
  check('إجمالي الكاشير = إيراد الحسابات + الضريبة', near(cr.sales, r2((ai.revenue || 0) + (z.vat || 0)), 0.5), { cashier: cr.sales, accounts_plus_vat: r2((ai.revenue || 0) + (z.vat || 0)) });
  check('الضريبة: الكاشير = الـZ = الحسابات', near(cr.vat, z.vat, 0.05) && near(z.vat, n.accounts_vat && n.accounts_vat.output_vat, 0.5), { cashier: cr.vat, z: z.vat, accounts: n.accounts_vat && n.accounts_vat.output_vat });
  check('الدرج المتوقع في الوردية = الدرج المتوقع في الـZ', near(n.shift && n.shift.expected, z.cash && z.cash.expected), { shift: n.shift && n.shift.expected, z: z.cash && z.cash.expected });
  check('فرق الخزنة = صفر في الوردية والـZ', near(n.shift && n.shift.difference, 0) && near(z.variance, 0), { shift: n.shift && n.shift.difference, z: z.variance });
  check('تكلفة الكاشير = تكلفة التكاليف = تكلفة الحسابات', near(D.cost.cashier_cogs, D.cost.cost_cogs, 0.5) && near(D.cost.cost_cogs, D.cost.accounts_cogs, 0.5), D.cost);
  check('إجمالي الكاشير = صافي المبيعات (net_sales في الـZ) — التسمية', near(z.net_sales, r2((z.subtotal || 0))), { net_sales: z.net_sales, subtotal: z.subtotal, vat: z.vat });

  // ================= فحوص الإصلاح (R1–R5) =================
  // الحالة المتوقعة قبل الإصلاح: كلها FAIL. بعد الإصلاح: كلها PASS.
  // دي بتقيس الهدف اللي الخطة بتوصله، مش بتشخّص الوضع الحالي.
  const cm = n.cost_menu || {};
  const csStock = n.cost_stock_on_receive || {};
  const labor = (n.cost_summary && n.cost_summary.labor) || {};

  // R1 — تطبيق المالك بيقرأ نفس أرقام التكاليف (بعد إصلاح المفتاح)
  check('R1: لوحة المالك بتقرأ نفس إيراد وطلبات التكاليف',
    ow.kpis != null && near(ow.kpis.revenueToday, cs.revenue, 0.5) && Number(ow.kpis.ordersToday) === Number(cs.orders),
    { owner_revenue: ow.kpis && ow.kpis.revenueToday, cost_revenue: cs.revenue, owner_orders: ow.kpis && ow.kpis.ordersToday, cost_orders: cs.orders });

  // R1/س٢ — مفيش قسم مالي في اللوحة شغّال على داتا ديمو
  {
    const fin = (ow.dataSources || []).filter(x => /إيراد|تكلفة|كاش|مبيعات/.test(String(x.section || '')));
    check('R1: الأقسام المالية في لوحة المالك مش ديمو',
      fin.length > 0 && fin.every(x => x.status !== 'demo'),
      { sections: fin.map(x => ({ section: x.section, status: x.status })) });
  }

  // R2 — هامش التكاليف = هامش الكاشير (نفس اليوم، نفس البيع)
  check('R2: هامش التكاليف = هامش الكاشير',
    cs.margin != null && cr.margin != null && Math.abs(Number(cs.margin) - Number(cr.margin) / 100) <= 0.01,
    { cost_margin: cs.margin, cashier_margin_pct: cr.margin, cost_cogs: cs.cogs, cashier_cogs: D.cost.cashier_cogs });

  // R2/بند ٤٠ — مجمل ربح الحسابات = الإيراد − التكلفة (مش = الإيراد)
  check('R2: مجمل ربح الحسابات = الإيراد − التكلفة',
    Number(ai.cogs) > 0 && near(ai.gross_profit, r2((ai.revenue || 0) - (ai.cogs || 0)), 0.5),
    { accounts_revenue: ai.revenue, accounts_cogs: ai.cogs, accounts_gross_profit: ai.gross_profit, tb_5101: tb.cogs_5101 });

  // R2/بند ٣٠ — كل أصناف المنيو مربوطة بوصفة
  check('R2: كل أصناف المنيو مربوطة بوصفة',
    cm.loaded === true && Number(cm.items_active) > 0 && Number(cm.unmapped) === 0 && Number(cm.recipes_done) === Number(cm.items_active),
    { items_active: cm.items_active, recipes_done: cm.recipes_done, unmapped: cm.unmapped, no_recipe: cm.no_recipe });

  // R3/بند ٢٤ — استلام المخزن بيزوّد مخزون التكاليف بنفس الكمية والقيمة
  {
    const b = csStock.before || {}, a = csStock.after || {};
    check('R3: استلام المخزن زوّد مخزون التكاليف ١٠ كجم و١٤٠٠ ج',
      b.qty != null && a.qty != null && near(r2(a.qty - b.qty), 10, 0.011) && near(r2((a.value || 0) - (b.value || 0)), 1400, 1),
      { cost_qty_before: b.qty, cost_qty_after: a.qty, cost_value_before: b.value, cost_value_after: a.value, warehouse_value: n.warehouse_stock && n.warehouse_stock.total_value });
  }

  // R4/بنود ٣١،٥٢،٥٣ — تكلفة العمالة موجودة ومصدرها معروف (HR أو تقدير من الساعات)
  check('R4: تكلفة العمالة ظاهرة ومصدرها معروف',
    Number(labor.cost) > 0 && labor.complete === true && labor.source && labor.source !== 'none',
    { labor_cost: labor.cost, source: labor.source, complete: labor.complete, hours: labor.hours, owner_labor: ow.kpis && ow.kpis.laborCost });

  // R5/بند ٢٥ — ض.ق.م في التكاليف = ض.ق.م في الكاشير، والإيراد الصافي = إيراد الحسابات
  check('R5: ض.ق.م في التكاليف = الكاشير، والصافي = الحسابات',
    near(n.cost_summary && n.cost_summary.vat, cr.vat, 0.5) && near(n.cost_summary && n.cost_summary.revenue_net, ai.revenue, 0.5),
    { cost_vat: n.cost_summary && n.cost_summary.vat, cashier_vat: cr.vat, cost_revenue_net: n.cost_summary && n.cost_summary.revenue_net, accounts_revenue: ai.revenue });
}

// ---------- run ----------
try {
  await bootstrap();
  const items = await setupItems();
  await warehouseReceive();
  const today = new Date().toLocaleDateString('sv');
  out.numbers.date = today;
  const ctx = await sellDay(items);
  await captureAfterSale(ctx, items, today);
  await closeShift();
  const date = await closeDay(today);
  if (date) await captureReports(date);
  compare();
} catch (e) {
  out.error = String((e && e.stack) || e);
  console.log('ERROR', out.error);
}
out.finished_at = new Date().toISOString();
fs.mkdirSync(OUT.replace(/\/[^/]+$/, ''), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
const failed = out.checks.filter(c => !c.ok);
console.log(`\n=== ${out.checks.length - failed.length}/${out.checks.length} فحص ناجح · النتيجة في ${OUT} ===`);
