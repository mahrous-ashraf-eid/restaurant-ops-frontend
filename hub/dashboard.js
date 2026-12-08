// داشبورد الصفحة الرئيسية: أرقام حقيقية من التطبيقات الشغالة، و«غير متاح» لأي تطبيق واقف أو رقم مش محسوب.
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
let secrets = {};
try {
  for (const line of fs.readFileSync(path.join(ROOT, 'data', '.secrets'), 'utf8').split('\n')) {
    const i = line.indexOf('='); if (i > 0) secrets[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
} catch (e) {}
const PW = process.env.FH_SUITE_PASSWORD || secrets.PWD || '';

// v3.56: نداءات التطبيقات اللي بتتحقق من كوكي الهوية الموحّدة بتاخد الكوكي بتاعها،
// ومش بنبعت معاها x-fh-service (التطبيقات دي بترفض الطلب لو الاتنين موجودين).
// التكاليف والحسابات بتشتغل بمفتاح الخدمة زي ما هي.
const COOKIE_APPS = { 4601: 'cashier', 4602: 'warehouse', 4605: 'owner', 4606: 'taqum' };
async function call(port, p, opts) {
  const o = opts || {};
  const h = Object.assign({ 'content-type': 'application/json' }, o.headers || {});
  const appKey = COOKIE_APPS[port];
  if (appKey) {
    const ck = mintCookie(appKey);
    const extra = (o.headers && o.headers.cookie) || '';
    h.cookie = extra ? ck + '; ' + extra : ck;
  } else {
    h['x-fh-service'] = process.env.FH_SESSION_KEY || secrets.FH_SESSION_KEY || '';
  }
  try {
    const r = await fetch('http://127.0.0.1:' + port + p, {
      method: o.method || 'GET', headers: h,
      body: o.body === undefined ? undefined : JSON.stringify(o.body),
      signal: AbortSignal.timeout(o.timeout || 2500)
    });
    const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (e) {}
    return { ok: r.ok, status: r.status, json: j, cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
  } catch (e) { return { ok: false, status: 0, error: e.name === 'TimeoutError' ? 'timeout' : 'down' }; }
}
const NA = { error: 'غير متاح' };

// v3.56: الهب بيدخل التطبيقات بالهوية الموحّدة (كوكي موقّع) مش بكلمة سر محفوظة —
// كلمة سر المالك بتتغيّر إجباري في أول دخول، وكل تطبيق ليه كلمة سر محلية مختلفة.
const ssoLib = require('../shared/sso.cjs');
function mintCookie(appKey) {
  const key = process.env.FH_SESSION_KEY || secrets.FH_SESSION_KEY || '';
  let tv = 0;
  try {
    const st = JSON.parse(fs.readFileSync(process.env.FH_AUTH_STATE || path.join(ROOT, 'data', 'auth-state.json'), 'utf8'));
    tv = (st.users && st.users.owner && st.users.owner.tv) || 0;
  } catch (e) {}
  return ssoLib.cookieName(appKey) + '=' + ssoLib.sign({ u: 'owner', r: 'owner', n: 'owner', tv, exp: Date.now() + 5 * 60 * 1000 }, key);
}

// التوكن بيتاخد لفرع واحد بس لو المستخدم اختار فرع. «كل الفروع» = توكن من غير ربط فرع،
// وإلا الهب بيعرض أرقام فرع واحد ويكتب جنبها «كل الفروع».
const CASH_TOK = {};
// v3.13: كل الكروت بتتنادى مع بعض (Promise.allSettled)، فكان بيحصل تسجيل دخول مكرر في نفس اللحظة
// على نفس الحساب → الكاشير يرد 429 (حد المحاولات) → كارت يقول «غير متاح» وهو سليم.
// الحل: طلب واحد جاري لكل مفتاح، واللي بعده يستناه بدل ما يفتح طلب جديد.
const CASH_PENDING = {};
async function cashierToken(br) {
  const k = br || '_all';
  const c = CASH_TOK[k];
  if (c && Date.now() - c.at < 10 * 60 * 1000) return c.t;
  if (CASH_PENDING[k]) return CASH_PENDING[k];
  // «كل الفروع»: مالك من غير فرع بيرد 400 «branch required» دايمًا — منحاولهاش، ده بيحرق محاولة من حد الدخول
  const tries = [{ branch: br || 'b1' }];
  CASH_PENDING[k] = (async () => {
    for (const body of tries) {
      const r = await call(4601, '/api/auth/sso', { method: 'POST', body, headers: { cookie: mintCookie('cashier') } });
      if (r.ok && r.json && r.json.token) { CASH_TOK[k] = { t: r.json.token, at: Date.now() }; return r.json.token; }
    }
    return null;
  })();
  try { return await CASH_PENDING[k]; } finally { delete CASH_PENDING[k]; }
}

// المبيعات: نفس تقرير الكاشير اللي بيستخدمه التطبيق نفسه — مفيش حساب محلي من عندنا
async function cashierSummary(br) {
  const t = await cashierToken(br); if (!t) return NA;
  const r = await call(4601, '/api/reports/summary' + (br ? '?branch=' + encodeURIComponent(br) : ''), { headers: { authorization: 'Bearer ' + t } });
  if (r.status === 401) { delete CASH_TOK[br || '_all']; return NA; }
  if (!r.ok || !r.json) return NA;
  const j = r.json;
  const num = (x) => (Number.isFinite(Number(x)) ? Number(x) : 0);
  const prev = j.prev && Number(String(j.prev.from).slice(0, 4)) >= 2000 ? j.prev : null;
  return {
    sales: num(j.sales), itemsSales: num(j.items_sales), deliveryFees: num(j.delivery_fees), orders: num(j.orders), avg: num(j.avg_basket),
    vat: num(j.vat), service: num(j.service),
    gross: num(j.gross_profit), expenses: num(j.expenses), refunds: num(j.refunds),
    noCostRows: num(j.no_cost_rows), legacyCostRows: num(j.legacy_cost_rows),
    byHour: Array.isArray(j.by_hour) ? j.by_hour.map((h) => ({ hour: num(h.hour), sales: num(h.sales), net: num(h.net), orders: num(h.orders) })) : [],
    prev: prev ? { sales: num(prev.sales), vat: num(prev.vat), orders: num(prev.orders), gross: num(prev.gross_profit), avg: num(prev.avg_basket) } : null,
    window: { from: j.from, to: j.to }, at: Date.now(), href: 'http://127.0.0.1:4601/'
  };
}

const SHIFT_TOK = {};
const SHIFT_PENDING = {};
async function shiftToken(b) {
  const c = SHIFT_TOK[b]; if (c && Date.now() - c.at < 10 * 60 * 1000) return c.t;
  if (SHIFT_PENDING[b]) return SHIFT_PENDING[b];
  SHIFT_PENDING[b] = (async () => {
    const r = await call(4601, '/api/auth/sso', { method: 'POST', body: { branch: b }, headers: { cookie: mintCookie('cashier') } });
    if (r.ok && r.json && r.json.token) { SHIFT_TOK[b] = { t: r.json.token, at: Date.now() }; return r.json.token; }
    return null;
  })();
  try { return await SHIFT_PENDING[b]; } finally { delete SHIFT_PENDING[b]; }
}
async function cashierShifts(br) {
  // الورديات في الكاشير بتتقرا بفرع المستخدم: لكل فرع بنسجل بفرعه، و"كل الفروع" بتجمع الأربعة
  const list = br ? [br] : ['b1', 'b2', 'b3', 'b4'];
  let open = 0, total = 0, got = 0;
  for (const b of list) {
    const t = await shiftToken(b); if (!t) continue;
    const r = await call(4601, '/api/shifts', { headers: { authorization: 'Bearer ' + t } });
    if (!r.ok || !Array.isArray(r.json)) continue;
    got++; total += r.json.length;
    open += r.json.filter((x) => !x.closed_at && !x.closedAt && !x.closed).length;
  }
  if (!got) return NA;
  return { open, total, at: Date.now(), href: 'http://127.0.0.1:4601/' };
}

// تطبيع الاسم قبل الجمع: مسافات زيادة، تطويل، تشكيل، وأشكال الألف/الياء/التاء المربوطة
function normName(x) {
  let s = String(x === null || x === undefined ? '' : x);
  s = s.replace(/[\u064B-\u0652\u0640]/g, '');
  s = s.replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627').replace(/\u0649/g, '\u064A').replace(/\u0629/g, '\u0647');
  s = s.replace(/\s+/g, ' ').trim();
  return s || '—';
}

async function cashierTop(br) {
  const t = await cashierToken(); if (!t) return NA;
  // top_limit=200: نفس الطبق بيتباع من أكتر من فرع فيبقى أكتر من صف — بنجيب سطور أكتر ونجمع بالاسم
  const qs = (br ? 'branch=' + encodeURIComponent(br) + '&' : '') + 'top_limit=200';
  const r = await call(4601, '/api/reports/summary?' + qs, { headers: { authorization: 'Bearer ' + t } });
  if (!r.ok || !r.json || !Array.isArray(r.json.top_products)) return NA;
  const j = r.json;
  const byName = new Map();
  for (const p of j.top_products) {
    const nm = normName(p.name);
    const cur = byName.get(nm) || { name: String(p.name || nm), best: -1, qty: 0, revenue: 0 };
    cur.qty += Number(p.qty) || 0;
    cur.revenue += Number(p.revenue) || 0;
    // الاسم المعروض يفضل زي ما هو في المنيو (بالة والهمزة) — التطبيع للجمع بس
    if ((Number(p.revenue) || 0) > cur.best) { cur.best = Number(p.revenue) || 0; cur.name = String(p.name || nm); }
    byName.set(nm, cur);
  }
  const items = Array.from(byName.values()).sort((a, b) => b.revenue - a.revenue);
  // الأساس لازم يبقى نفس أساس كارت المبيعات: مبيعات الأصناف كلها، مش مجموع أول 8 أصناف بس
  // الفحص جوه الكود: مجموع اللي معروض + سطر الباقي لازم يساوي إيراد الأصناف
  const topSum = items.reduce((a, b) => a + b.revenue, 0);
  // الأساس = إيراد الأطباق بس. المستلزمات والتغليف بتتشال من الأساس وبتتقال في سطر لوحدها،
  // والمجموع (أطباق + مستلزمات) لازم يفضل يساوي إيراد الأصناف.
  const itemsSales = Number(j.items_sales);
  const supplies = Number(j.supplies_sales) || 0;
  const dishSales = Number.isFinite(itemsSales) && itemsSales > 0 ? itemsSales - supplies : topSum;
  let total = dishSales > 0 ? dishSales : topSum;
  if (topSum > total + 0.5) { console.warn('top products: مجموع الأصناف أكبر من إيراد الأصناف — استخدمت المجموع'); total = topSum; }
  const prev = j.prev && Number(String(j.prev.from).slice(0, 4)) >= 2000 ? j.prev : null;
  let prevMap = null;
  if (prev) {
    const r2 = await call(4601, '/api/reports/summary?from=' + encodeURIComponent(prev.from) + '&to=' + encodeURIComponent(prev.to) + (br ? '&branch=' + encodeURIComponent(br) : ''), { headers: { authorization: 'Bearer ' + t } });
    if (r2.ok && r2.json && Array.isArray(r2.json.top_products)) {
      prevMap = {};
      for (const p of r2.json.top_products) prevMap[String(p.name || '—')] = Number(p.qty) || 0;
    }
  }
  return {
    items: items.map((p) => ({
      name: p.name, qty: p.qty, revenue: p.revenue,
      share: total > 0 ? p.revenue / total : null,
      prevQty: prevMap ? (prevMap[p.name] === undefined ? 0 : prevMap[p.name]) : null
    })),
    total, supplies, totalItems: items.length, // عدد الأسماء بعد الجمع — مش طول القائمة اللي رجعت من الـAPI prevWindow: prev ? { from: prev.from, to: prev.to } : null, at: Date.now(), href: 'http://127.0.0.1:4601/'
  };
}

let whCookie = null, whAt = 0;
async function warehouseLogin() {
  if (whCookie && Date.now() - whAt < 10 * 60 * 1000) return whCookie;
  const H = { 'x-requested-with': 'warehouse-app', cookie: mintCookie('warehouse') };
  const r = await call(4602, '/api/sso', { method: 'POST', body: {}, headers: H });
  if (r.ok && r.cookie) { whCookie = r.cookie; whAt = Date.now(); return whCookie; }
  return null;
}
async function warehouseStock(br) {
  const ck = await warehouseLogin(); if (!ck) return NA;
  const r = await call(4602, '/api/stock' + (br ? '?wh=' + encodeURIComponent(br) : ''), { headers: { 'x-requested-with': 'warehouse-app', cookie: ck } });
  if (r.status === 401) { whCookie = null; return NA; }
  if (!r.ok || !r.json || !Array.isArray(r.json.items)) return NA;
  const items = r.json.items;
  const rows = [];
  let low = 0, out = 0;
  for (const it of items) {
    const qty = Number(it.qty ?? it.qty_on_hand ?? 0);
    const min = Number(it.min_qty ?? 0);
    if (qty <= 0) { out++; rows.push({ name: String(it.name || it.item || '—'), qty, min, unit: String(it.unit || ''), out: true }); }
    else if (min > 0 && qty <= min) { low++; rows.push({ name: String(it.name || it.item || '—'), qty, min, unit: String(it.unit || ''), out: false }); }
  }
  rows.sort((a, b) => (b.out ? 1 : 0) - (a.out ? 1 : 0));
  return { low, out, below: rows.slice(0, 6), total: items.length, at: Date.now(), href: 'http://127.0.0.1:4602/' };
}

async function costSummary(br) {
  // الكارت بيقول فترته: النهاردة لو فيه بيانات، وإلا 7 أيام بنفس رقم تطبيق التكاليف
  const q = (d) => '/api/summary?days=' + d + (br ? '&branch=' + encodeURIComponent(br) : '');
  const H = { headers: { 'x-fh-key': secrets.FH_HUB_KEY || '' } };
  const [r, r7] = await Promise.all([call(4603, q(1), H), call(4603, q(7), H)]);
  if (!r.ok || !r.json) return NA;
  const j = r.json;
  const j7 = r7 && r7.ok && r7.json ? r7.json : null;
  const num = (x) => (Number.isFinite(Number(x)) ? Number(x) : null);
  const laborLive = j.labor_live === true || j.labor_source === 'taqum' || j.hr_labor_cost !== undefined;
  return {
    revenue: num(j.revenue), gross: num(j.gross_profit),
    // العمالة من مسار hr_events لو موجود، وإلا من الرقم الأعلى — عشان كارت الربح يطرحها بدل ما يعديها بصفر
    labor: (j.labor && j.labor.source === 'hr_events' && Number.isFinite(Number(j.labor.cost))) ? Number(j.labor.cost) : (laborLive ? num(j.labor_cost ?? j.hr_labor_cost) : null),
    laborBasis: j.labor_basis || '', foodCostPct: (() => { const v = num(j.food_cost_pct); if (v === null) return null; return v <= 1.5 ? v * 100 : v; })(), // التكاليف بترجّع كسر (0.32) والهب بيعرض نسبة — التحويل هنا
    cogsCoverage: num(j.cogs_coverage), benchmark: num(j.benchmark),
    marginReliable: j.margin_reliable === true, days: num(j.days),
    // null معناها «التغطية غير متاحة» (فيه سطر متباع من غير تكلفة) — مش صفر
    coveragePct: j.cogs_coverage && j.cogs_coverage.pct !== null && j.cogs_coverage.pct !== undefined && Number.isFinite(Number(j.cogs_coverage.pct)) ? Number(j.cogs_coverage.pct) : null,
    soldWithoutCost: j.cogs_coverage && Number.isFinite(Number(j.cogs_coverage.sold_without_cost)) ? Number(j.cogs_coverage.sold_without_cost) : 0,
    profitStatus: j.gross_profit_status || '',
    split: j.supplies_split || null, // فصل المستلزمات عن الأطباق (إيراد وتكلفة كل واحد لوحده)
    unmappedCount: Array.isArray(j.unmapped_skus) ? j.unmapped_skus.length : null,
    laborPct7: j7 ? num(j7.labor_pct) : null, revenue7: j7 ? num(j7.revenue) : null,
    labor7: j7 && j7.labor ? num(j7.labor.cost) : null,
    labor7Complete: j7 && j7.labor ? j7.labor.complete === true : null,
    labor7Covered: j7 && j7.labor && Array.isArray(j7.labor.by_branch) ? j7.labor.by_branch.reduce((a, b) => a + (Number(b.hr_days_covered) || 0), 0) : null,
    labor7Days: j7 && j7.labor && Array.isArray(j7.labor.by_branch) ? (Number(j7.days) || 0) * j7.labor.by_branch.length : null,
    // تغطية حضور النهاردة: كام فرع له صفوف عمالة النهاردة من إجمالي الفروع
    laborCoveredToday: j.labor && Array.isArray(j.labor.by_branch) ? j.labor.by_branch.reduce((a, b) => a + (Number(b.hr_days_covered) || 0), 0) : null,
    laborBranchesToday: j.labor && Array.isArray(j.labor.by_branch) ? j.labor.by_branch.length : null,
    at: Date.now(), href: 'http://127.0.0.1:4603/'
  };
}

async function accountsSummary(br) {
  const r = await call(4604, '/api/feed/summary' + (br ? '?branch=' + encodeURIComponent(br) : ''), { headers: { 'x-fh-key': secrets.ACC_FEED_KEY || '' } });
  if (!r.ok || !r.json) return NA;
  const j = r.json;
  return { todayIn: Number(j.today_in) || 0, todayOut: Number(j.today_out) || 0, payables: Number(j.vendors_open !== undefined ? j.vendors_open : j.payables_open) || 0, salaries: Number(j.salaries_open) || 0, at: Date.now(), href: 'http://127.0.0.1:4604/' };
}

let tqCookie = null, tqAt = 0;
let tqBrMap = null;
async function taqumSummary(br) {
  if (!tqCookie || Date.now() - tqAt > 10 * 60 * 1000) {
    const r = await call(4606, '/api/auth/sso', { method: 'POST', body: {}, headers: { cookie: mintCookie('taqum') } });
    if (r.ok && r.cookie) { tqCookie = r.cookie; tqAt = Date.now(); }
  }
  if (!tqCookie) return NA;
  let tqQ = '';
  if (br) {
    if (!tqBrMap) { const rb = await call(4606, '/api/branches', { headers: { cookie: tqCookie } }); const list = rb.ok && rb.json && (rb.json.branches || rb.json); if (Array.isArray(list)) { tqBrMap = {}; list.forEach(x => { if (x && x.slug) tqBrMap[x.slug] = x.id; }); } }
    if (tqBrMap && tqBrMap[br]) tqQ = '?branch_id=' + tqBrMap[br];
  }
  const r = await call(4606, '/api/dashboard' + tqQ, { headers: { cookie: tqCookie } });
  if (r.status === 401) { tqCookie = null; return NA; }
  if (!r.ok || !r.json) return NA;
  const j = r.json;
  const pl = j.pending_leaves;
  const n = Array.isArray(pl) ? pl.length : Number(pl) || 0;
  return { pendingLeaves: n, at: Date.now(), href: 'http://127.0.0.1:4606/' };
}

const CACHE = {};
async function collect(br) {
  br = br || '';
  const c = CACHE[br];
  if (c && c.data && Date.now() - c.at < 20000) return c.data;
  const [sales, shifts, stock, cost, acc, top, tq] = await Promise.allSettled([cashierSummary(br), cashierShifts(br), warehouseStock(br), costSummary(br), accountsSummary(br), cashierTop(br), taqumSummary(br)]);
  const v = (x) => (x.status === 'fulfilled' ? x.value : NA);
  const data = { sales: v(sales), shifts: v(shifts), stock: v(stock), cost: v(cost), accounts: v(acc), top: v(top), taqum: v(tq), branch: br, at: new Date().toISOString() };
  CACHE[br] = { data, at: Date.now() };
  return data;
}
// v3.81: المطابقة — الهب بيسأل الكاشير (اللي بيعرف بعت إيه) عن اللي وصل للتكاليف والحسابات.
async function reconcile(day, branch) {
  const qs = '?day=' + encodeURIComponent(day || '') + (branch ? '&branch=' + encodeURIComponent(branch) : '');
  const r = await call(4601, '/api/reconcile' + qs, { timeout: 9000 });
  if (!r.ok) return { ok: false, error: r.json && r.json.error ? r.json.error : (r.error || ('HTTP ' + r.status)), flows: [] };
  return r.json;
}
module.exports = { collect, reconcile };
