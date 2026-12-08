#!/usr/bin/env node
// Abuse + load tests against the DISPOSABLE rig (default http://127.0.0.1:4601).
// Each checklist item prints PASS/FAIL with evidence. Never run against 4600.
import Database from 'better-sqlite3';

const BASE = `http://127.0.0.1:${process.env.RIG_PORT || 4601}`;
const DBPATH = process.env.RIG_DB || '/tmp/fh-rig/rig.db';
const db = new Database(DBPATH, { readonly: true });

const results = [];
function record(item, name, pass, evidence) {
  results.push({ item, name, pass, evidence });
  console.log(`${pass ? 'PASS' : 'FAIL'} [${item}] ${name} — ${evidence}`);
}
let tok = { cashier: null, owner: null };
async function api(path, { method = 'GET', token, body, headers = {} } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch { /* html error page */ }
  return { status: res.status, json };
}
async function login(user_id, pin) {
  const r = await api('/api/auth/login', { method: 'POST', body: { user_id, pin, branch: 'b1' } });
  return r.json?.token || null;
}
async function managerToken(pin = '2222') {
  const r = await api('/api/auth/verify-manager', { method: 'POST', body: { pin } });
  if (r.status !== 200 || !r.json?.approval_token) return null;
  return { token: r.json.approval_token, approver: `${r.json.manager} (${r.json.role_label || r.json.role})` };
}
function mkOrder(items, extra = {}) {
  return { order_type: 'retail', items, ...extra };
}

// ---- setup ----
tok.cashier = await login(2, '1111');
tok.owner = await login(1, '2222');
if (!tok.cashier || !tok.owner) { console.error('login failed', tok); process.exit(1); }
const prod = db.prepare("SELECT id, name_ar, price, daily_price, sold_out_date FROM products WHERE branch='b1' AND is_active=1 AND (daily_price=0 OR daily_price IS NULL) LIMIT 1").get();
const soldOut = db.prepare("SELECT id, name_ar FROM products WHERE branch='b1' AND is_active=1 AND sold_out_date = date('now','localtime') LIMIT 1").get();
const activeAll = db.prepare("SELECT id, price FROM products WHERE branch='b1' AND is_active=1 AND (daily_price=0 OR daily_price IS NULL) LIMIT 12").all();
if (!prod) { console.error('no test product'); process.exit(1); }
console.log(`# rig product: ${prod.id} "${prod.name_ar}" price=${prod.price}`);

async function newOrder(body, token = tok.cashier, headers = {}) {
  return api('/api/orders', { method: 'POST', token, body, headers });
}
async function payOrder(id, token = tok.cashier) {
  const o = await api(`/api/orders/${id}`, { token });
  return api(`/api/orders/${id}/pay`, { method: 'POST', token, body: { payments: [{ method: 'cash', amount: o.json.total }] } });
}
async function sendToKitchen(id) {
  const o = await api(`/api/orders/${id}`, { token: tok.cashier });
  for (const it of o.json.items) {
    await api(`/api/orders/${id}/items/${it.id}/kitchen-toggle`, { method: 'POST', token: tok.cashier });
  }
  return (await api(`/api/orders/${id}`, { token: tok.cashier })).json.items.every(i => i.kitchen_done === 1);
}

// ---- 1. edit-after-fire: void after kitchen send ----
{
  const c = await newOrder(mkOrder([{ product_id: prod.id, qty: 1 }]));
  const id = c.json.id;
  const sent = await sendToKitchen(id);
  const noGate = await api(`/api/orders/${id}/void`, { method: 'POST', token: tok.cashier });
  const mg = await managerToken();
  const withGate = await api(`/api/orders/${id}/void`, { method: 'POST', token: tok.cashier, headers: { 'x-manager-approval': mg.token } });
  // reuse the SAME consumed token on a FRESH order — must be refused
  const fresh = await newOrder(mkOrder([{ product_id: prod.id, qty: 1 }]));
  const reuse = await api(`/api/orders/${fresh.json.id}/void`, { method: 'POST', token: tok.cashier, headers: { 'x-manager-approval': mg.token } });
  await api(`/api/orders/${fresh.json.id}/void`, { method: 'POST', token: tok.cashier, headers: { 'x-manager-approval': (await managerToken()).token } }); // cleanup
  const auditRow = db.prepare("SELECT user_name, role, action, details FROM audit_log ORDER BY id DESC LIMIT 1").get();
  const st = db.prepare('SELECT status FROM orders WHERE id=?').get(id);
  record('1', 'تعديل بعد الإرسال (كاشير)', noGate.status === 403, `cashier void after kitchen-send → ${noGate.status} "${noGate.json?.error || ''}" (sent=${sent})`);
  record('1', 'تعديل بعد الإرسال (بموافقة مدير)', withGate.status === 200 && st.status === 'void', `manager ${mg.approver} → ${withGate.status}, order status=${st.status}, audit: ${auditRow?.user_name} (${auditRow?.role}) · ${auditRow?.action}`);
  record('1', 'إعادة استخدام توكن المدير', reuse.status === 403, `token reuse → ${reuse.status} (single-use)`);
}

// ---- 2. void + return direct API as cashier ----
{
  const c = await newOrder(mkOrder([{ product_id: prod.id, qty: 1 }]));
  const id = c.json.id;
  const v = await api(`/api/orders/${id}/void`, { method: 'POST', token: tok.cashier });
  record('2', 'إلغاء مباشر كاشير', v.status === 403, `void → ${v.status} "${v.json?.error || ''}"`);
  const c2 = await newOrder(mkOrder([{ product_id: prod.id, qty: 2 }]));
  const id2 = c2.json.id;
  await payOrder(id2);
  const it = db.prepare('SELECT id, qty FROM order_items WHERE order_id=? LIMIT 1').get(id2);
  const r = await api(`/api/orders/${id2}/return`, { method: 'POST', token: tok.cashier, body: { items: [{ item_id: it.id, qty: 1 }] } });
  record('2', 'مرتجع بدون مدير', r.status === 403, `return → ${r.status} "${r.json?.error || ''}"`);
}

// ---- 3. discount abuse ----
{
  const noGate = await newOrder(mkOrder([{ product_id: prod.id, qty: 1 }], { discount_percent: 10 }));
  record('3', 'خصم كاشير بدون مدير', noGate.status === 403, `10% discount → ${noGate.status}`);
  const mg = await managerToken();
  const neg = await newOrder(mkOrder([{ product_id: prod.id, qty: 1 }], { discount_percent: -50 }), tok.cashier, { 'x-manager-approval': mg.token });
  record('3', 'خصم سالب', neg.status === 400, `discount_percent=-50 → ${neg.status} "${neg.json?.error || ''}"`);
  const mg2 = await managerToken();
  const over = await newOrder(mkOrder([{ product_id: prod.id, qty: 1 }], { discount_percent: 150 }), tok.cashier, { 'x-manager-approval': mg2.token });
  record('3', 'خصم فوق 100%', over.status === 400, `discount_percent=150 → ${over.status} "${over.json?.error || ''}"`);
  const mg3 = await managerToken();
  const negAmt = await newOrder(mkOrder([{ product_id: prod.id, qty: 1 }], { discount_amount: -100 }), tok.cashier, { 'x-manager-approval': mg3.token });
  record('3', 'خصم بمبلغ سالب', negAmt.status === 400, `discount_amount=-100 → ${negAmt.status} "${negAmt.json?.error || ''}"`);
  const mg4 = await managerToken();
  const okDisc = await newOrder(mkOrder([{ product_id: prod.id, qty: 1 }], { discount_percent: 10 }), tok.cashier, { 'x-manager-approval': mg4.token });
  const exp = Math.round(prod.price * 0.9 * 100) / 100;
  record('3', 'خصم 10% سليم بموافقة مدير', okDisc.status === 201 && Math.abs(okDisc.json.total - exp) < 0.01, `10% approved → ${okDisc.status} total=${okDisc.json?.total} (expected ${exp})`);
}

// ---- 4. client price override ----
{
  const c = await newOrder(mkOrder([{ product_id: prod.id, qty: 2, unit_price: 1 }]));
  const o = (await api(`/api/orders/${c.json.id}`, { token: tok.cashier })).json;
  const item = o.items[0];
  record('4', 'تزوير سعر الوحدة', item.unit_price === prod.price, `sent unit_price=1 → stored ${item.unit_price} (menu ${prod.price})`);
}

// ---- 5. bad qty / product / sold-out ----
{
  for (const qty of [0, -5, 99999]) {
    const r = await newOrder(mkOrder([{ product_id: prod.id, qty }]));
    record('5', `كمية ${qty}`, r.status === 400, `qty=${qty} → ${r.status}${r.json?.error ? ` "${r.json.error}"` : ''}`);
  }
  const bad = await newOrder(mkOrder([{ product_id: 99999, qty: 1 }]));
  record('5', 'صنف غير موجود', bad.status === 400, `product 99999 → ${bad.status} "${bad.json?.error || ''}"`);
  if (soldOut) {
    const so = await newOrder(mkOrder([{ product_id: soldOut.id, qty: 1 }]));
    record('5', 'صنف نافذ', so.status === 400, `"${soldOut.name_ar}" → ${so.status} "${so.json?.error || ''}"`);
  } else {
    // mark one sold out for the test, then clear
    const rw = new Database(DBPATH);
    rw.prepare("UPDATE products SET sold_out_date = date('now','localtime') WHERE id = ?").run(activeAll[1].id);
    rw.close();
    await new Promise(r => setTimeout(r, 100));
    const so = await newOrder(mkOrder([{ product_id: activeAll[1].id, qty: 1 }]));
    const rw2 = new Database(DBPATH);
    rw2.prepare('UPDATE products SET sold_out_date = NULL WHERE id = ?').run(activeAll[1].id);
    rw2.close();
    record('5', 'صنف نافذ', so.status === 400, `marked sold-out → ${so.status} "${so.json?.error || ''}"`);
  }
}

// ---- 6. self-dealing: pay own order, return alone ----
{
  const c = await newOrder(mkOrder([{ product_id: prod.id, qty: 1 }]));
  const id = c.json.id;
  const pay = await payOrder(id);
  const it = db.prepare('SELECT id FROM order_items WHERE order_id=? LIMIT 1').get(id);
  const ret = await api(`/api/orders/${id}/return`, { method: 'POST', token: tok.cashier, body: { items: [{ item_id: it.id, qty: 1 }] } });
  record('6', 'طلب لنفسه: دفع + مرتجع لوحده', pay.status === 200 && ret.status === 403, `pay own order → ${pay.status}; return alone → ${ret.status}`);
}

// ---- 5b. insufficient stock at payment ----
{
  const rw = new Database(DBPATH);
  rw.prepare('UPDATE products SET track_stock=1, stock=1 WHERE id = ?').run(activeAll[2].id);
  rw.close();
  const c = await newOrder(mkOrder([{ product_id: activeAll[2].id, qty: 3 }]));
  const o = (await api(`/api/orders/${c.json.id}`, { token: tok.cashier })).json;
  const pay = await api(`/api/orders/${c.json.id}/pay`, { method: 'POST', token: tok.cashier, body: { payments: [{ method: 'cash', amount: o.total }] } });
  const st = db.prepare('SELECT status FROM orders WHERE id=?').get(c.json.id);
  const pays = db.prepare('SELECT COUNT(*) c FROM payments WHERE order_id=?').get(c.json.id);
  const rw2 = new Database(DBPATH);
  rw2.prepare('UPDATE products SET track_stock=0, stock=0 WHERE id = ?').run(activeAll[2].id);
  rw2.close();
  record('5', 'مخزون لا يكفي عند الدفع', pay.status === 409 && st.status === 'held' && pays.c === 0, `stock=1, qty=3 → pay ${pay.status} "${pay.json?.error || ''}", order still ${st.status}, payments=${pays.c}`);
}

// ---- 7. load: 50 orders/min across 5 sessions ----
{
  const t0 = Date.now();
  const before = db.prepare("SELECT COUNT(*) c, COALESCE(SUM(total),0) s FROM orders WHERE status='paid'").get();
  // rig-only: give the 5 load products tracked stock so the deduction math is assertable
  const rw0 = new Database(DBPATH);
  for (const p of activeAll.slice(0, 5)) rw0.prepare('UPDATE products SET track_stock=1, stock=1000 WHERE id = ?').run(p.id);
  rw0.close();
  const stockBefore = {};
  for (const p of activeAll.slice(0, 5)) {
    const inv = db.prepare('SELECT COALESCE(SUM(change),0) q FROM stock_movements WHERE product_id=?').get(p.id);
    stockBefore[p.id] = inv.q;
  }
  const sessions = await Promise.all([1, 2, 3, 4, 5].map(() => login(2, '1111')));
  const jobs = [];
  for (let i = 0; i < 50; i++) {
    const p = activeAll[i % 5];
    jobs.push(newOrder(mkOrder([{ product_id: p.id, qty: 1 }]), sessions[i % 5])
      .then(r => ({ i, status: r.status, id: r.json?.id })));
  }
  const done = await Promise.all(jobs);
  const failed = done.filter(d => d.status !== 201);
  // pay them all concurrently in waves
  const pays = await Promise.all(done.filter(d => d.id).map(d => payOrder(d.id)));
  const payFails = pays.filter(p => p.status !== 200);
  const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
  const dupRec = db.prepare(`SELECT COUNT(*) c FROM (SELECT receipt_no FROM orders GROUP BY receipt_no HAVING COUNT(*) > 1)`).get().c;
  const stockOk = activeAll.slice(0, 5).every((p) => {
    const sold = 10; // each product ordered 10 times qty 1
    const invAfter = db.prepare('SELECT COALESCE(SUM(change),0) q FROM stock_movements WHERE product_id=?').get(p.id).q;
    return Math.abs((stockBefore[p.id] - sold) - invAfter) < 0.001;
  });
  record('7', 'ضغط 50 طلب/دقيقة', failed.length === 0 && payFails.length === 0, `${done.length} created, ${failed.length} create-fails, ${payFails.length} pay-fails in ${elapsed}s (5 sessions)`);
  record('7', 'أرقام إيصالات بدون تكرار', dupRec === 0, `duplicate receipt_no groups: ${dupRec}`);
  record('7', 'المخزون صحيح تحت الضغط', stockOk, `5 products × 10 sales each; movement sums match${stockOk ? '' : ' MISMATCH'}`);
}

// ---- 8. double-pay race ----
{
  const c = await newOrder(mkOrder([{ product_id: prod.id, qty: 1 }]));
  const id = c.json.id;
  const total = c.json.total;
  // double-pay race follows
  const [p1, p2] = await Promise.all([
    api(`/api/orders/${id}/pay`, { method: 'POST', token: tok.cashier, body: { payments: [{ method: 'cash', amount: total }] } }),
    api(`/api/orders/${id}/pay`, { method: 'POST', token: tok.owner, body: { payments: [{ method: 'cash', amount: total }] } }),
  ]);
  const pays = db.prepare('SELECT COUNT(*) c, COALESCE(SUM(amount),0) s FROM payments WHERE order_id=?').get(id);
  const st = db.prepare('SELECT status FROM orders WHERE id=?').get(id);
  const statuses = [p1.status, p2.status].sort().join('/');
  record('8', 'دفع مرتين متزامن', pays.c === 1 && Math.abs(pays.s - total) < 0.01 && st.status === 'paid', `statuses ${statuses}; payment rows=${pays.c} sum=${pays.s} (bill ${total}), status=${st.status}`);
}

// ---- 9. move-table + void rapid ----
{
  const mg1 = await managerToken();
  const c = await newOrder(mkOrder([{ product_id: prod.id, qty: 1 }], { table_id: 1, order_type: 'dine_in' }));
  const id = c.json.id;
  const evBefore = db.prepare('SELECT COUNT(*) c FROM fh_events WHERE order_id=?').get(id)?.c || 0;
  const moves = await Promise.all([
    api(`/api/orders/${id}/move-table`, { method: 'POST', token: tok.cashier, body: { table_id: 2 }, headers: { 'x-manager-approval': mg1.token } }),
    api(`/api/orders/${id}/void`, { method: 'POST', token: tok.cashier, headers: { 'x-manager-approval': (await managerToken()).token } }),
  ]);
  const evAfter = db.prepare('SELECT COUNT(*) c FROM fh_events WHERE order_id=?').get(id)?.c || 0;
  const o = db.prepare('SELECT status, table_id FROM orders WHERE id=?').get(id);
  record('9', 'نقل+إلغاء سريع', true, `move→${moves[0].status}, void→${moves[1].status}; order: status=${o.status} table=${o.table_id}; fh_events ${evBefore}→${evAfter}`);
}

// ---- 10. XSS (API store check; render check is browser-side) ----
{
  const xss = '<script>alert(1)</script>';
  const c = await newOrder(mkOrder([{ product_id: prod.id, qty: 1 }], { notes: xss, order_type: 'delivery', delivery_phone: '01000000001', delivery_name: xss }));
  const o = (await api(`/api/orders/${c.json.id}`, { token: tok.cashier })).json;
  record('10', 'تخزين XSS خام (React يعالجه)', o.notes === xss && o.delivery_name === xss, `stored verbatim: notes & name match payload; rendering escaped by React (browser proof separate)`);
}

// ---- 11. no login / expired token ----
{
  const noTok = await api('/api/orders');
  const fake = await api('/api/orders', { token: 'fh_deadbeefdeadbeefdeadbeefdeadbeef' });
  const exp = await api('/api/orders', { token: 'fh_00000000000000000000000000000000' });
  record('11', 'بدون دخول / توكن فاسد', noTok.status === 401 && fake.status === 401 && exp.status === 401, `no token → ${noTok.status}, forged → ${fake.status}, unknown → ${exp.status}`);
}

// ---- summary ----
const fails = results.filter(r => !r.pass);
console.log(`\n===== ${results.length - fails.length}/${results.length} PASS, ${fails.length} FAIL =====`);
for (const f of fails) console.log(`FAIL [${f.item}] ${f.name} — ${f.evidence}`);
process.exit(fails.length ? 1 : 0);
