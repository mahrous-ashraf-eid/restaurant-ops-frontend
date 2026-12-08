// Day close (تقفيلة اليوم) for one branch and one business day: Z report snapshot, lock, reopen, push to the ledger.
// Branch always comes from the logged-in user. A closed day refuses new sales, payments, refunds, expenses and shift opening until the owner or a general manager reopens it.
import { ACC_URL, pushToAccounting } from './fh-acc.js';
import { FH_COST_URL, outboxHealth, dispatchEvents } from './fh-events.js';
import { buildReconcile } from './reconcile.js';
const ACC_KEY = process.env.ACC_FEED_KEY || '';
// v2.46: the cost app's day-close contract (day-close-v1.4) is one event per branch per day,
// event_id "dc-<branch>-<date>", flat fields (no z blob). The cashier used to send its own
// shape (zc-… + z{}) that the cost app answers 400 to, so every close was rejected there.
const COST_KEY = process.env.FH_COST_KEY || process.env.FH_SHARED_KEY || '';
const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
export const todayLocal = () => new Date().toLocaleDateString('sv');
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function initDayClose(db) {
  // v3.77: الجدول الأول، وبعدين الترحيل. قبل كده الـALTER على day_closes كانت بتتنفذ قبل CREATE TABLE،
  // فالجدول كان بيتعمل من غير cost_sent في أول تشغيل، والـcatch الصامت كان بياكل الخطأ،
  // و«سجل التقفيلات» بيرجع 500 «no such column: cost_sent» للأبد.
  db.exec(`CREATE TABLE IF NOT EXISTS day_closes (
    id INTEGER PRIMARY KEY AUTOINCREMENT, branch TEXT NOT NULL, date TEXT NOT NULL, seq INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'closed' CHECK (status IN ('closed','reopened')),
    z TEXT NOT NULL, closed_by TEXT, closed_at TEXT DEFAULT (datetime('now','localtime')), notes TEXT,
    reopened_by TEXT, reopened_at TEXT, reopen_reason TEXT,
    acc_sent INTEGER NOT NULL DEFAULT 0, acc_reopen_sent INTEGER NOT NULL DEFAULT 1, acc_error TEXT,
    UNIQUE(branch, date, seq))`);
  // الترحيل: عمود موجود = مفيش مشكلة. أي فشل تاني بيتسجل، مش بيتاكل.
  const addCol = (sql, what) => {
    try { db.exec(sql); } catch (e) {
      if (!/duplicate column|already exists/i.test(String(e && e.message))) console.warn('day-close migration failed (' + what + '):', e && e.message);
    }
  };
  // v2.45: an order that was paid after its branch's day close must still land in the next close.
  addCol('ALTER TABLE orders ADD COLUMN close_id INTEGER', 'orders.close_id');
  // v3.73: الطلب المفتوح اللي المدير أجّله في تقفيلة — بيتسجل عشان يفضل ظاهر ومكتوب مش يتقفل بالسكوت.
  addCol('ALTER TABLE orders ADD COLUMN deferred_close_id INTEGER', 'orders.deferred_close_id');
  addCol('ALTER TABLE orders ADD COLUMN deferred_from_date TEXT', 'orders.deferred_from_date');
  addCol('ALTER TABLE day_closes ADD COLUMN cost_sent INTEGER NOT NULL DEFAULT 0', 'day_closes.cost_sent');
  addCol('ALTER TABLE day_closes ADD COLUMN cost_error TEXT', 'day_closes.cost_error');
  // v3.78: تقفيلة من مرحلة البيانات التجريبية بتتوسم ديمو وتتشال من أي عرض «حقيقي».
  addCol('ALTER TABLE day_closes ADD COLUMN demo INTEGER NOT NULL DEFAULT 0', 'day_closes.demo');
}
// The business day is NOT the calendar date: it stays open from the branch's last close until the next close (a shift that runs past midnight is still the same day).
export const lastClose = (db, branch) => db.prepare("SELECT * FROM day_closes WHERE branch=? AND status='closed' ORDER BY closed_at DESC, id DESC LIMIT 1").get(branch);
export const windowStart = (db, branch) => (lastClose(db, branch) || {}).closed_at || '';
// closed = the latest close exists and nothing new (a shift) was opened after it; opening a shift starts the next business day
export const isDayClosed = (db, branch) => {
  const c = lastClose(db, branch); if (!c) return false;
  return !db.prepare('SELECT 1 FROM shifts WHERE branch=? AND opened_at>? LIMIT 1').get(branch, c.closed_at);
};

// Z snapshot: everything the day produced, computed from the day's own rows (nothing typed in by hand).
export function buildZ(db, branch, date, realOnly = false) {
  // v3.82: التقفيلة ما بتحسبش صفوف ديمو أبدًا، ومش بتعتمد على «الوضع». القياس على تنصيب فيه ديمو:
  // الشاشة قالت 45 والتقفيلة حسبت 35,665 في نفس اللحظة. الديمو مش فلوس.
  realOnly = true;
  // v2.56: وضع «مخفية» — استبعاد صفوف الديمو من تقفيلة اليوم
  const dm = (alias) => { let ok = false; try { ok = !!db.prepare("SELECT 1 x FROM sqlite_master WHERE type='table' AND name='demo_marks'").get(); } catch (e) { ok = false; } return ok ? ` AND NOT EXISTS (SELECT 1 FROM demo_marks d WHERE d.tbl='orders' AND d.row_id=${alias || 'orders'}.id)` : ''; };
  const R = realOnly ? ' AND coalesce(demo,0)=0' + dm() : '';
  const RO = realOnly ? ' AND coalesce(o.demo,0)=0' + dm('o') : '';
  let base = windowStart(db, branch);
  // v3.71: إغلاق الوردية بيفتح يوم عمل جديد كمان — قبل كده النافذة كانت بتقرا تقفيل اليوم بس،
  // فبعد إغلاق وردية حقيقي الشاشة كانت تفضل بتقول «آخر إغلاق» بتاع قبلها.
  const _lastShiftClose = db.prepare("SELECT MAX(closed_at) d FROM shifts WHERE branch=? AND status='closed'").get(branch).d || '';
  // v3.73: إغلاق الوردية بيحرّك الليبل بس، مش نافذة المبيعات. قبل كده كان بيحرّك الاتنين،
  // فأي بيع اتدفع قبل إغلاق الوردية كان بيقع بره كل تقفيلة (net_sales بيطلع صفر ومبيعه ضايع).
  const labelBase = (_lastShiftClose && (!base || String(_lastShiftClose) > String(base))) ? _lastShiftClose : base;
  // v2.45: the window starts at the older of (last close, the oldest paid order that no close has swept yet),
  // so a payment taken after the close is never left outside every Z.
  // v3.73: بس الأوردرات اللي اتدفعت *بعد* بداية النافذة — قبل كده أوردر قديم مش مسحوب كان بيرجّع بداية النافذة لورا،
  // فالشاشة كانت تقول 17:51 بعد ما الوردية اتقفلت 17:52:44.
  const openRow = db.prepare(`SELECT MIN(paid_at) m FROM orders WHERE branch=? AND status IN ('paid','partially_returned','returned') AND close_id IS NULL AND paid_at > ?${R}`).get(branch, base || '');
  let lo = openRow && openRow.m && (!base || String(openRow.m) < String(base)) ? String(openRow.m).slice(0, 19).replace('T', ' ') : base;
  // v3.82: «مبيعات يوم العمل المفتوح = 0» على تنصيب نضيف. البداية كانت أول أوردر غير مقفول
  // وكل الاستعلامات `paid_at > lo` صارمة، فأول بيعة بعد التنصيب كانت بتقع بره نافذتها.
  // النافذة بتبدأ من فتح الوردية **شاملة**، والمقارنة بقت >=.
  const _openShift = db.prepare("SELECT MIN(opened_at) o FROM shifts WHERE branch=? AND status='open'").get(branch).o || '';
  if (_openShift && (!lo || String(_openShift) < String(lo))) lo = String(_openShift).slice(0, 19).replace('T', ' ');
  // v3.94: النافذة بتعدّ الأوردرات اللي لسه ما اتقفلتش (close_id IS NULL) مش اللي بعد طابع زمني —
  // الأوردر اللي اتدفع في نفس ثانية التقفيلة كان بيتحسب مرتين (تقفيلة اليوم اللي فات + الجديدة).
  const w = 'close_id IS NULL AND paid_at>=?';
  const orders = db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(subtotal),0) subtotal, COALESCE(SUM(discount_amount),0) discount, COALESCE(SUM(vat_amount),0) vat, COALESCE(SUM(total),0) total,
      COALESCE(SUM(CASE WHEN discount_amount>0 THEN 1 ELSE 0 END),0) disc_n, COALESCE(SUM(delivery_fee),0) delivery_fees, COALESCE(SUM(service_amount),0) service
    FROM orders WHERE branch=? AND status IN ('paid','partially_returned','returned') AND ${w}${R}`).get(branch, lo);
  const first = db.prepare(`SELECT MIN(paid_at) m, MAX(paid_at) x FROM orders WHERE branch=? AND status IN ('paid','partially_returned','returned') AND ${w}${R}`).get(branch, lo);
  const bizDate = date || (first.m ? String(first.m).slice(0, 10) : todayLocal());
  const voids = db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(total),0) total FROM orders WHERE branch=? AND status='void' AND COALESCE(voided_at, created_at)>?${R}`).get(branch, lo);
  // v3.95 (اختبار تنوّع الأيام): دفعات اليوم = دفعات الفواتير اللي التقفيلة دي بتحسبها (close_id IS NULL)
  // + المرتجعات اللي اتدفعت في نفس اليوم على فواتير اتقفلت قبل كده. قبل كده كان المعيار طابع زمني،
  // فدفعة اتدفعت في نفس ثانية التقفيلة اللي فاتت كانت بتتحسب مرتين (cash_in بيتضخم والدرج يقول رقم تاني)،
  // ودفعة في نفس ثانية فتح النافذة كانت بتختفي من by_method.
  const pay = db.prepare(`SELECT p.method, COALESCE(SUM(p.amount),0) amount, COUNT(*) n FROM payments p JOIN orders o ON o.id=p.order_id
    WHERE o.branch=? AND (o.close_id IS NULL OR (substr(p.method,1,7)='refund_' AND p.created_at>=?))${RO} GROUP BY p.method ORDER BY p.method`).all(branch, lo);
  const byMethod = {}; let refunds = 0;
  for (const p of pay) { byMethod[p.method] = r2(p.amount); if (p.method.startsWith('refund_')) refunds += p.amount; }
  const settled = db.prepare(`SELECT COALESCE(SUM(CASE WHEN ds.method='cash' THEN ds.amount ELSE 0 END),0) cash, COALESCE(SUM(ds.amount),0) total, COUNT(*) n
    FROM deferred_settlements ds JOIN shifts s ON s.id=ds.shift_id WHERE s.branch=? AND ds.created_at>?`).get(branch, lo);
  const byType = {}; for (const t of ['dine_in', 'takeaway', 'delivery', 'retail']) byType[t] = { count: 0, total: 0 };
  for (const x of db.prepare(`SELECT order_type t, COUNT(*) n, COALESCE(SUM(total),0) s FROM orders WHERE branch=? AND status IN ('paid','partially_returned','returned') AND ${w}${R} GROUP BY order_type`).all(branch, lo)) byType[x.t] = { count: x.n, total: r2(x.s) };
  const tablesN = db.prepare(`SELECT COUNT(DISTINCT table_id) c FROM orders WHERE branch=? AND order_type='dine_in' AND table_id IS NOT NULL AND status IN ('paid','partially_returned','returned') AND ${w}${R}`).get(branch, lo).c;
  const items = db.prepare(`SELECT oi.name, ROUND(SUM(oi.qty - COALESCE(oi.returned_qty,0)),3) qty, ROUND(SUM(oi.total * (oi.qty - COALESCE(oi.returned_qty,0)) / NULLIF(oi.qty,0)),2) value
    FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE o.branch=? AND o.status IN ('paid','partially_returned','returned') AND o.${w}${RO} GROUP BY oi.name HAVING qty>0 ORDER BY value DESC, oi.name`).all(branch, lo).map((i) => ({ name: i.name, qty: i.qty, value: r2(i.value) }));
  const cats = db.prepare(`SELECT COALESCE(c.name_ar,'غير مصنف') name, ROUND(SUM(oi.qty - COALESCE(oi.returned_qty,0)),3) qty, ROUND(SUM(oi.total * (oi.qty - COALESCE(oi.returned_qty,0)) / NULLIF(oi.qty,0)),2) value, COUNT(DISTINCT oi.order_id) orders
    FROM order_items oi JOIN orders o ON o.id=oi.order_id LEFT JOIN products p ON p.id=oi.product_id LEFT JOIN categories c ON c.id=p.category_id
    WHERE o.branch=? AND o.status IN ('paid','partially_returned','returned') AND o.${w}${RO} GROUP BY COALESCE(c.name_ar,'غير مصنف') HAVING qty>0 ORDER BY value DESC`).all(branch, lo).map((i) => ({ name: i.name, qty: i.qty, value: r2(i.value), orders: i.orders }));
  const returns = db.prepare(`SELECT COALESCE(NULLIF(TRIM(r.reason),''),'—') reason, COUNT(*) n, ROUND(SUM(r.amount),2) amount FROM returns r JOIN orders o ON o.id=r.order_id
    WHERE o.branch=? AND r.created_at>?${RO} GROUP BY COALESCE(NULLIF(TRIM(r.reason),''),'—') ORDER BY amount DESC`).all(branch, lo).map((x) => ({ reason: x.reason, n: x.n, amount: r2(x.amount) }));
  const returnsTotal = r2(returns.reduce((s2, x) => s2 + x.amount, 0)); const returnsN = returns.reduce((s2, x) => s2 + x.n, 0);
  const shifts = db.prepare(`SELECT id, cashier_name, opened_at, closed_at, opening_cash, closing_cash, expected_cash, difference, status FROM shifts WHERE branch=? AND (opened_at>=? OR closed_at>=?) ORDER BY id`).all(branch, labelBase || lo, labelBase || lo);
  const expenses = db.prepare(`SELECT COALESCE(SUM(e.amount),0) t, COUNT(*) n FROM expenses e JOIN shifts s ON s.id=e.shift_id WHERE s.branch=? AND e.created_at>?`).get(branch, lo);
  const payouts = db.prepare(`SELECT COALESCE(SUM(amount),0) t, COUNT(*) n FROM vault_entries WHERE branch=? AND kind='payout' AND created_at>?`).get(branch, lo);
  const collects = db.prepare(`SELECT COALESCE(SUM(amount),0) t, COUNT(*) n FROM vault_entries WHERE branch=? AND kind='collect' AND created_at>?`).get(branch, lo);
  const cashIn = r2(db.prepare(`SELECT COALESCE(SUM(CASE WHEN p.method='cash' THEN p.amount WHEN p.method='refund_cash' THEN -p.amount ELSE 0 END),0) c FROM payments p JOIN orders o ON o.id=p.order_id
    WHERE o.branch=? AND (o.close_id IS NULL OR (p.method='refund_cash' AND p.created_at>=?))${RO}`).get(branch, lo).c);
  const collectCash = r2(db.prepare("SELECT COALESCE(SUM(amount),0) t FROM vault_entries WHERE branch=? AND kind='collect' AND method='cash' AND created_at>?").get(branch, lo).t);
  const payoutCash = r2(db.prepare("SELECT COALESCE(SUM(amount),0) t FROM vault_entries WHERE branch=? AND kind='payout' AND method='cash' AND created_at>?").get(branch, lo).t);
  const openingCash = r2(shifts.reduce((s2, x) => s2 + (Number(x.opening_cash) || 0), 0));
  const countedCash = r2(shifts.reduce((s2, x) => s2 + (x.status === 'closed' && x.closing_cash != null ? Number(x.closing_cash) : 0), 0));
  // v2.24: نفس معادلة إقفال الوردية بالحرف: العهدة + صافي الكاش + تحصيل الآجلات + الإيداعات (pay-in) − المسحوبات − المصروفات.
  // قبل كده كان بيطرح الإيداعات بدل ما يجمعها، فتقفيلة اليوم كانت تفرق عن إقفال الوردية بضعف مبلغ الإيداع،
  // والفرق الوهمي ده كان بيتبعت لمركز التكلفة في cash_variance.
  // v2.24: كاش الطيارين بنفس قاعدة إقفال الوردية: اللي مع الطيار ومتسلّمش يخرج من المتوقع،
  // واللي اتسلّم في الفترة يتحسب.
  const riderHeld = r2(db.prepare(`SELECT COALESCE(SUM(
      (SELECT SUM(p.amount) FROM payments p WHERE p.order_id = o.id AND p.method = 'cash')), 0) AS t
    FROM orders o WHERE o.branch = ? AND o.order_type = 'delivery'${RO}
      AND o.delivery_status = 'delivered' AND o.settled_at IS NULL`).get(branch).t);
  const riderSettled = r2(db.prepare('SELECT COALESCE(SUM(counted),0) AS t FROM driver_settlements WHERE branch = ? AND created_at > ?').get(branch, lo).t);
  const expectedCash = r2(openingCash + cashIn + r2(settled.cash) + collectCash - payoutCash - r2(expenses.t) - riderHeld + riderSettled);
  // v2.40: فرق الخزنة الحقيقي = مجموع فروق الورديات المقفولة (كل وردية عدّت درجها لوحدها).
  // الطريقة القديمة كانت بتقارن إجمالي عدّ الورديات بالمتوقع اليومي، فأي بيع من غير وردية مفتوحة
  // كان بيخلي الفرق سالب وهمي، والرقم الغلط ده كان بيتبعت للحسابات كعجز خزنة.
  // v3.73: وردية اتقفلت بـ«مفيش عدّ» (closing_cash NULL) مالهاش معدود، فلو دخلت الزوج
  // بتضيف المتوقع كامل وتضيف صفر للعدّ = عجز وهمي بقيمة المتوقع. تتبعد من الزوج خالص
  // وتظهر لوحدها في uncounted عشان الشاشة والحسابات تسمّيها بدل ما تحسبها عجز.
  const closedShifts = shifts.filter((x) => x.status === 'closed' && x.expected_cash != null && x.closing_cash != null);
  const uncountedShifts = shifts.filter((x) => x.status === 'closed' && x.closing_cash == null);
  const uncounted = { n: uncountedShifts.length, expected: r2(uncountedShifts.reduce((s2, x) => s2 + (Number(x.expected_cash) || 0), 0)) };
  const shiftExpected = r2(closedShifts.reduce((s2, x) => s2 + (Number(x.expected_cash) || 0), 0));
  const shiftCounted = r2(closedShifts.reduce((s2, x) => s2 + Number(x.closing_cash), 0));
  const variance = r2(shiftCounted - shiftExpected);
  const payTotal = r2(Object.entries(byMethod).filter(([k]) => !k.startsWith('refund_')).reduce((s2, [, v]) => s2 + v, 0));
  const hours = db.prepare(`SELECT CAST(strftime('%H', paid_at) AS INTEGER) h, COUNT(*) n, ROUND(SUM(total),2) s FROM orders WHERE branch=? AND status IN ('paid','partially_returned','returned') AND ${w}${R} GROUP BY h ORDER BY h`).all(branch, lo).map((x) => ({ hour: x.h, orders: x.n, total: r2(x.s) }));
  // v3.73: الأوردر المفتوح كان بيقفل اليوم كله للأبد. بقى يتأجل بشكل مكتوب: بيخرج من عدّاد
  // «مفتوح» ويدخل deferred_open، وبيتكتب على ورقة التقفيلة — التأجيل مش إخفاء.
  const openRows = db.prepare(`SELECT id, receipt_no, table_id, order_type, total, created_at, COALESCE(deferred_close_id,0) deferred_close_id FROM orders WHERE branch=? AND status='held'${R} ORDER BY id`).all(branch);
  const heldList = openRows.filter((x) => !x.deferred_close_id);
  const heldDeferred = openRows.filter((x) => x.deferred_close_id);
  const held = heldList.length;
  const deferredOpen = { n: heldDeferred.length, total: r2(heldDeferred.reduce((s2, x) => s2 + (Number(x.total) || 0), 0)), rows: heldDeferred.map((x) => ({ id: x.id, receipt_no: x.receipt_no, table_id: x.table_id, total: r2(x.total), since: x.created_at })) };
  const openShifts = db.prepare("SELECT COUNT(*) c FROM shifts WHERE branch=? AND status='open'").get(branch).c;
  // v2.43 (red-team scenario 24): every paid order must equal the sum of its payments.
  // A row edited straight in the database (payment lowered/raised, payment deleted) shows up here.
  const payCheck = db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(ABS(o.total - COALESCE(pp.paid,0))),0) amt
    FROM orders o LEFT JOIN (SELECT order_id, SUM(CASE WHEN substr(method,1,7)='refund_' THEN 0 ELSE amount END) paid FROM payments GROUP BY order_id) pp ON pp.order_id=o.id
    WHERE o.branch=? AND o.status IN ('paid','partially_returned','returned') AND o.paid_at>?${RO}
      AND ABS(o.total - COALESCE(pp.paid,0)) > 0.01`).get(branch, lo);
  // v3.61: المرتجع مش «دفعة» — بيتسجل في payments بمبلغ موجب بس هو فلوس خارجة.
  // نفس قاعدة /api/reports/reconciliation بالحرف، عشان الفحصين ميتناقضوش على نفس البيانات.
  const orphanPay = db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(p.amount),0) amt FROM payments p
    LEFT JOIN orders o ON o.id=p.order_id WHERE o.id IS NULL AND substr(p.method,1,7)<>'refund_' AND p.created_at>?${RO}`).get(lo);
  const mismRows = db.prepare(`SELECT o.receipt_no, o.total, COALESCE(pp.paid,0) paid, ROUND(o.total - COALESCE(pp.paid,0),2) diff
    FROM orders o LEFT JOIN (SELECT order_id, SUM(CASE WHEN substr(method,1,7)='refund_' THEN 0 ELSE amount END) paid FROM payments GROUP BY order_id) pp ON pp.order_id=o.id
    WHERE o.branch=? AND o.status IN ('paid','partially_returned','returned') AND o.paid_at>?${RO}
      AND ABS(o.total - COALESCE(pp.paid,0)) > 0.01 ORDER BY ABS(o.total - COALESCE(pp.paid,0)) DESC LIMIT 10`).all(branch, lo);
  // v3.44: التسمية مصدرها السيرفر مش الشاشة — الكارت بيقول «اليوم» بس لو الفترة فعلاً من 00:00 النهاردة.
  const _wFrom = lo || (first.m || null);
  const _today00 = db.prepare("SELECT date('now','localtime') || ' 00:00:00' AS d").get().d;
  const _isToday = !!_wFrom && String(_wFrom).slice(0, 10) === String(_today00).slice(0, 10);
  return {
    branch, date: bizDate, window_from: _wFrom, window_to: first.x || null,
    window_is_today: _isToday, today_start: _today00,
    window_span_days: (() => { try { return db.prepare("SELECT COUNT(DISTINCT substr(COALESCE(paid_at,created_at),1,10)) n FROM orders WHERE branch=? AND status IN ('paid','partially_returned','returned') AND COALESCE(paid_at,created_at) > ?").get(branch, _wFrom || '1970-01-01 00:00:00').n || 1; } catch { return 1; } })(),
    label_title: _isToday ? 'تقفيلة اليوم' : 'تقفيلة يوم العمل الحالي',
    // v3.69: الليبل بيقول «آخر إغلاق» بس لو فيه صف إغلاق فعلي في day_closes — غير كده «من أول عملية في الفرع»
    // v3.71: الليبل بيوصف بداية النافذة الحقيقية — آخر إغلاق، أو أول عملية في الفرع، أو أول عملية لسه ما اتقفلتش
    label_period: (() => {
      const f = (v) => String(v).slice(0, 16).replace('T', ' ');
      if (labelBase) return `من ${f(labelBase)} (آخر إغلاق) إلى الآن`;
      if (!_wFrom) return 'من أول عملية في الفرع إلى الآن';
      if (first && first.m && String(_wFrom).slice(0, 19) === String(first.m).slice(0, 19)) return `من أول عملية في الفرع (${f(_wFrom)}) إلى الآن`;
      return `من أول عملية لسه ما اتقفلتش (${f(_wFrom)}) إلى الآن`;
    })(),
    orders: orders.n, subtotal: r2(orders.subtotal), discount: r2(orders.discount), disc_n: orders.disc_n, vat: r2(orders.vat), net_sales: r2(orders.total), delivery_fees: r2(orders.delivery_fees), service: r2(orders.service),
    avg_basket: orders.n ? r2(orders.total / orders.n) : 0,
    voids: voids.n, void_total: r2(voids.total), void_pct: orders.n + voids.n ? Math.round((voids.n / (orders.n + voids.n)) * 1000) / 10 : 0,
    refunds: r2(refunds), by_method: byMethod,
    by_order_type: byType, tables_count: tablesN, items, categories: cats,
    returns, returns_total: returnsTotal, returns_n: returnsN,
    settled: { cash: r2(settled.cash), total: r2(settled.total), n: settled.n },
    expenses: r2(expenses.t), expenses_n: expenses.n, payouts: r2(payouts.t), payouts_n: payouts.n, collects: r2(collects.t), collects_n: collects.n,
    pay_total: payTotal,
    cash: { opening: openingCash, cash_in: cashIn, settled_cash: r2(settled.cash), collect: collectCash, payout: payoutCash, expenses: r2(expenses.t), rider_held: riderHeld, rider_settled: riderSettled, expected: expectedCash, counted: countedCash, shift_expected: shiftExpected, shift_counted: shiftCounted },
    shifts, uncounted, cash_variance: variance, hours,
    // v3.74: فواتير لسه ما وصلتش للتكاليف — تقفيلة بأرقام ناقصة لازم تقولها.
    outbox: (() => { try { const h = outboxHealth(); return { pending: h.pending || 0, failed_permanent: h.failed_permanent || 0, failed_rows: h.failed_rows || [] }; } catch { return { pending: 0, failed_permanent: 0, failed_rows: [] }; } })(),
    open_orders: held, open_orders_list: heldList.map((x) => ({ id: x.id, receipt_no: x.receipt_no, table_id: x.table_id, order_type: x.order_type, total: r2(x.total), since: x.created_at })),
    deferred_open: deferredOpen, open_shifts: openShifts,
    payments_check: { mismatch_n: payCheck.n, mismatch_amount: r2(payCheck.amt), orphan_n: orphanPay.n, orphan_amount: r2(orphanPay.amt), rows: mismRows },
  };
}

// cost app: day-close-v1.4 — flat shape, one event per branch per day, same event_id replaces
function costBody(db, row, z) {
  const items = db.prepare('SELECT item, done FROM daily_checklist WHERE branch=? AND date=?').all(row.branch, row.date);
  return {
    event_id: `dc-${row.branch}-${row.date}`,
    branch: row.branch,
    date: row.date,
    z_report_done: !!items.find((i) => i.item === 'z_report' && i.done),
    cash_variance: z.cash_variance,
    uncounted_shifts: z.uncounted ? z.uncounted.n : 0,
    checklist_complete: items.length >= 3 && items.every((i) => i.done),
    stock_counted: false, // stock count is the cost app's own checklist
    waste_logged: false,
    open_orders: z.open_orders || 0,
  };
}
export async function pushClose(db, row, fetchImpl = fetch) {
  const z = JSON.parse(row.z);
  const errs = [];
  if (ACC_URL && ACC_KEY) {
    const post = (path, body) => fetchImpl(`${ACC_URL.replace(/\/$/, '')}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-fh-key': ACC_KEY }, body: JSON.stringify(body) });
    try {
      if (!row.acc_sent) {
        const r = await post('/api/events/day-close', { event_id: `zc-${row.branch}-${row.date}-${row.seq}`, branch: row.branch, date: row.date, seq: row.seq, source: 'cashier', cash_variance: z.cash_variance, uncounted_shifts: z.uncounted ? z.uncounted.n : 0, z: { orders: z.orders, subtotal: z.subtotal, discount: z.discount, vat: z.vat, net_sales: z.net_sales, voids: z.voids, void_total: z.void_total, refunds: z.refunds, by_method: z.by_method, expenses: z.expenses, shifts: z.shifts.length, uncounted_shifts: z.uncounted ? z.uncounted.n : 0, uncounted_expected: z.uncounted ? z.uncounted.expected : 0 } });
        if (!r.ok) throw new Error('ledger ' + r.status);
        db.prepare('UPDATE day_closes SET acc_sent=1, acc_error=NULL WHERE id=?').run(row.id);
      }
      if (row.status === 'reopened' && !row.acc_reopen_sent) {
        const r = await post('/api/events/day-close-reopen', { event_id: `zr-${row.branch}-${row.date}-${row.seq}`, branch: row.branch, date: row.date, seq: row.seq, source: 'cashier' });
        if (!r.ok) throw new Error('ledger ' + r.status);
        db.prepare('UPDATE day_closes SET acc_reopen_sent=1 WHERE id=?').run(row.id);
      }
    } catch (e) { db.prepare('UPDATE day_closes SET acc_error=? WHERE id=?').run(String(e.message).slice(0, 200), row.id); errs.push('ledger: ' + e.message); }
  }
  if (FH_COST_URL && COST_KEY && row.status === 'closed' && !row.cost_sent) {
    try {
      const r = await fetchImpl(`${FH_COST_URL.replace(/\/$/, '')}/api/events/day-close`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-fh-key': COST_KEY }, body: JSON.stringify(costBody(db, row, z)) });
      if (!r.ok) throw new Error('cost ' + r.status);
      db.prepare('UPDATE day_closes SET cost_sent=1, cost_error=NULL WHERE id=?').run(row.id);
    } catch (e) { db.prepare('UPDATE day_closes SET cost_error=? WHERE id=?').run(String(e.message).slice(0, 200), row.id); errs.push('cost: ' + e.message); }
  }
  return errs.length ? { error: errs.join(' | ') } : { ok: true };
}
export async function flushDayCloses(db, fetchImpl = fetch) {
  const rows = db.prepare("SELECT * FROM day_closes WHERE acc_sent=0 OR (status='reopened' AND acc_reopen_sent=0) OR (status='closed' AND cost_sent=0) ORDER BY id LIMIT 20").all();
  for (const r of rows) await pushClose(db, r, fetchImpl);
  return rows.length;
}

// v3.82: وضع واحد (حقيقي/ديمو) للشاشة والقفل — قبل كده المعاينة كانت بتقرا ?real=1
// والقفل بيبني الـZ من غير الفلاج، فاليوم الواحد كان ليه نافذتين ورقمين.
const MODE_KEY = 'dayclose_real_only';
export const getDayMode = (db) => { try { const r = db.prepare('SELECT value FROM settings WHERE key=?').get(MODE_KEY); return r && r.value != null ? String(r.value) : null; } catch (e) { console.warn('day-close: قراءة وضع الديمو فشلت:', e && e.message); return null; } };
export const setDayMode = (db, real) => { try { db.prepare('INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)').run(MODE_KEY, real ? '1' : '0'); } catch (e) { console.warn('day-close: كتابة وضع الديمو فشلت:', e && e.message); } };
export const printMode = (db) => { const r = db.prepare("SELECT value FROM settings WHERE key='dayclose_print_mode'").get(); return r && ['thermal', 'a4', 'both', 'none'].includes(r.value) ? r.value : 'thermal'; };
export function mountDayClose(app, { db, audit, hasAnyPerm, printZ }) {
  initDayClose(db);
  const t = setInterval(() => flushDayCloses(db).catch(() => {}), 60000); t.unref?.();
  const dateOf = (q) => { if (!q) return todayLocal(); const d = String(q); return DATE_RE.test(d) ? d : null; };
  app.get('/api/day-close/preview', async (req, res) => {
    // الشاشة هي اللي بتحدد الوضع، والوضع بيتحفظ عشان القفل يستخدم نفسه (مش يخمّن).
    if (req.query.real !== undefined) setDayMode(db, req.query.real === '1');
    const mode = getDayMode(db);
    const z = buildZ(db, req.user.branch, null, mode === '1');
    z.mode = mode === '1' ? 'real' : mode === '0' ? 'demo' : 'unknown';
    const closed = isDayClosed(db, req.user.branch);
    const blockers = [];
    // v3.81: الفرق غير المفسّر بين المُرسل والمُستلَم بيمنع القفل — قبل كده كان القفل بيمشي
    // على أرقام الكاشير لوحده، والفرق بين «عيب برنامج» و«فلوس ناقصة» مكانش حد يقدر يفرّقه.
    let rec = null;
    try { rec = await buildReconcile({ branch: req.user.branch, from: String(z.window_from || '').slice(0, 10) || z.date, to: z.date }); }
    catch (e) { rec = { ok: false, unreachable: ['المطابقة نفسها'], flows: [], error: String(e.message || e).slice(0, 160) }; }
    if (rec && !rec.ok) blockers.push({
      code: 'reconcile_diff', reconcile: rec,
      n: rec.unexplained_n || 0,
      message: rec.unreachable && rec.unreachable.length
        ? `مش قادر أطابق مع ${rec.unreachable.join(' و')} — القفل من غير مطابقة معناه أرقام مش متأكدة`
        : `فيه ${rec.unexplained_n} حدث مش مطابق بين الكاشير والمستلم (فرق ${r2((rec.flows || []).reduce((a, f) => a + (f.diff || 0), 0))} جنيه). الفرق غير المفسّر بيمنع القفل`
    });
    // v3.78: فرق خزنة أكبر من ربع مبيعات اليوم (وبأكتر من 5,000) مش فرق عدّ — بيانات غلط.
    // القفل بيقف لحد ما حد يكتب تفسير، والتفسير بيتحفظ على التقفيلة.
    if (z.net_sales > 0 && Math.abs(z.cash_variance) > Math.max(5000, 0.25 * Math.abs(z.net_sales))) blockers.push({ code: 'cash_variance_inexplicable', n: 1, amount: z.cash_variance, limit: r2(Math.max(5000, 0.25 * Math.abs(z.net_sales))), message: `فرق الخزنة ${r2(z.cash_variance)} أكبر من المسموح (${r2(Math.max(5000, 0.25 * Math.abs(z.net_sales)))} على مبيعات ${r2(z.net_sales)}). ده مش فرق عدّ — محتاج تفسير مكتوب قبل القفل` });
    if (z.open_orders) blockers.push({ code: 'open_orders', n: z.open_orders, rows: z.open_orders_list, can_defer: !!req.user && (req.user.role === 'owner' || req.user.role === 'general_manager' || req.user.role === 'manager'), message: `فيه ${z.open_orders} طلب مفتوح لسه ما اتدفعش. ادفعه أو الغيه، أو المدير يأجّله في التقفيلة` }); if (z.open_shifts) blockers.push({ code: 'open_shift', n: z.open_shifts, message: 'فيه وردية مفتوحة. اقفلها الأول بعد عدّ الخزنة' });
    res.json({ z, closed, blockers, can_close: !closed && !blockers.length });
  });
  app.get('/api/day-close', (req, res) => {
    // v3.78: وضع «مخفي» بيستثني تقفيلات مرحلة البيانات التجريبية
    const rows = db.prepare(`SELECT id, branch, date, seq, status, closed_by, closed_at, reopened_by, reopened_at, reopen_reason, acc_sent, acc_error, cost_sent, cost_error, demo FROM day_closes WHERE branch=?${req.query.real === '1' ? ' AND coalesce(demo,0)=0' : ''} ORDER BY date DESC, seq DESC LIMIT 60`).all(req.user.branch);
    res.json({ branch: req.user.branch, closes: rows, today_closed: isDayClosed(db, req.user.branch) });
  });
  app.get('/api/day-close/:id', (req, res) => {
    const row = db.prepare('SELECT * FROM day_closes WHERE id=? AND branch=?').get(Number(req.params.id), req.user.branch);
    if (!row) return res.status(404).json({ error: 'غير موجود' });
    res.json({ ...row, z: JSON.parse(row.z) });
  });
  app.get('/api/day-close/:id/print', (req, res) => {
    const row = db.prepare('SELECT * FROM day_closes WHERE id=? AND branch=?').get(Number(req.params.id), req.user.branch);
    if (!row) return res.status(404).json({ error: 'غير موجود' });
    const bn = (db.prepare('SELECT name_ar FROM branches WHERE code=?').get(row.branch) || {}).name_ar || row.branch;
    // v3.77: قائمة اليوم جزء من ورقة التقفيلة — الورقة لازم تقول «N من 3 غير معلّم» بالبنود.
    const items = db.prepare('SELECT item, done FROM daily_checklist WHERE branch=? AND date=?').all(row.branch, row.date);
    const doneSet = new Set(items.filter((i) => i.done).map((i) => i.item));
    const extra = { checklist: { total: CHECKLIST_ITEMS.length, done: CHECKLIST_ITEMS.filter((k) => doneSet.has(k)).length, missing: CHECKLIST_ITEMS.filter((k) => !doneSet.has(k)) } };
    res.type('html').send(zHtml(JSON.parse(row.z), row, bn, undefined, extra));
  });
  app.post('/api/day-close', async (req, res) => {
    const branch = req.user.branch;
    if (isDayClosed(db, branch)) return res.status(409).json({ error: 'اليوم ده مقفول بالفعل', code: 'already_closed' });
    // v3.82: ممنوع القفل بوضع تاني غير اللي الشاشة عرضته. لو الوضع مش متحدد → 409، مش تخمين.
    const mode = getDayMode(db);
    if (mode === null) return res.status(409).json({ code: 'mode_unknown', error: 'وضع الأرقام (حقيقي/ديمو) مش متحدد — افتح شاشة التقفيلة الأول عشان تتحدد، وبعدها اقفل.' });
    const z = buildZ(db, branch, null, mode === '1'); const date = String((req.body || {}).business_date || z.date || '').slice(0, 10);
    z.mode = mode === '1' ? 'real' : 'demo';
    // v3.93: التقفيلة بتتحمل business_date، ومفيش تقفيلة تانية لنفس اليوم إلا بعد إعادة فتح موثقة،
    // ونافذة الـZ اللي عدّت أكتر من يوم تقويمي ما تتقبلش بصمت.
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ error: 'business_date مطلوب بصيغة YYYY-MM-DD', code: 'bad_business_date' });
    z.date = date; z.business_date = date;
    { const _prev = db.prepare("SELECT seq,status FROM day_closes WHERE branch=? AND date=? ORDER BY seq DESC LIMIT 1").get(branch, date);
      if (_prev && _prev.status !== 'reopened') return res.status(409).json({ code: 'already_closed', error: 'اليوم ' + date + ' مقفول بالفعل (تقفيلة #' + _prev.seq + '). لازم إعادة فتح موثقة قبل أي تقفيلة تانية.', business_date: date, seq: _prev.seq }); }
    const _wdates = db.prepare("SELECT DISTINCT substr(COALESCE(paid_at,created_at),1,10) d FROM orders WHERE branch=? AND status IN ('paid','partially_returned','returned') AND COALESCE(paid_at,created_at) > ?").all(branch, z.window_from || '1970-01-01 00:00:00').map((x) => x.d).filter(Boolean);
    const _span = _wdates.length || 1;
    z.window_span_days = _span; z.window_days = _wdates.sort();
    if (_span > 1 && !(req.body || {}).confirm_multi_day) return res.status(409).json({ code: 'window_multi_day', error: 'نافذة التقفيلة فيها عمليات من ' + _span + ' أيام (' + z.window_days.join(' · ') + '). أكّد النطاق قبل القفل.', window_from: z.window_from, window_to: z.window_to, days: _span, dates: z.window_days });
    if (_span > 1) z.multi_day_confirmed = { from: z.window_from, to: z.window_to, days: _span, dates: z.window_days };
    // v3.81: نفس شرط المعاينة — مفيش قفل وانت عارف إن فيه فرق مش مطابق، إلا بقبول مكتوب.
    // v3.82: قبل المطابقة بنطرد الأحداث المعلّقة (تكاليف + حسابات). القياس: إقفال فور البيع
    // بيرجع 409 «1 حدث مش مطابق» لأن دفع الحسابات على مؤقت 15 ثانية، وبعد 20 ثانية 201.
    // v3.95: يوم ذروة (٨٠ فاتورة) كان التقفيل بيرجع 409 «حدث مش مطابق» لأن الدفع قبل المطابقة
    // كان نداء واحد بس = ٢٠ حدث لكل مستلم، والباقي يفضل في الطابور. بنلف لحد ما الطابورين يصفّوا.
    const __drain = async (ms = 25000) => {
      const t0 = Date.now();
      for (;;) {
        try { await dispatchEvents(); } catch (e) { console.warn('day-close: دفع أحداث التكاليف قبل المطابقة فشل:', e && e.message); }
        try { await pushToAccounting({ db, limit: 500 }); } catch (e) { console.warn('day-close: دفع أحداث الحسابات قبل المطابقة فشل:', e && e.message); }
        let cp = 0, ap = 0;
        try { cp = (outboxHealth().pending || 0); } catch (e) { /* ignore */ }
        try { ap = db.prepare('SELECT COUNT(*) n FROM fh_events e LEFT JOIN acc_sent a ON a.event_id=e.event_id WHERE a.sent_at IS NULL').get().n || 0; } catch (e) { ap = 0; }
        if (cp === 0 && ap === 0) return { cost: cp, acc: ap, ms: Date.now() - t0 };
        if (Date.now() - t0 > ms) return { cost: cp, acc: ap, ms: Date.now() - t0, timeout: true };
        await new Promise((r) => setTimeout(r, 1200));
      }
    };
    z.drained = await __drain();
    let rec = null;
    try { rec = await buildReconcile({ branch, from: String(z.window_from || '').slice(0, 10) || date, to: date, fresh: true }); } catch (e) { rec = { ok: false, unreachable: ['المطابقة'], flows: [], error: String(e.message || e).slice(0, 160) }; }
    if (rec && !rec.ok && !(req.body || {}).accept_reconcile_diff) {
      return res.status(409).json({ code: 'reconcile_diff', error: rec.unreachable && rec.unreachable.length ? `مش قادر أطابق مع ${rec.unreachable.join(' و')} — القفل محتاج مطابقة` : `فيه ${rec.unexplained_n} حدث مش مطابق بين الكاشير والمستلم`, reconcile: rec, hint: '{accept_reconcile_diff:true} للقفل مع تسجيل الفرق' });
    }
    if (rec && !rec.ok) z.reconcile_accepted = { unexplained_n: rec.unexplained_n, flows: (rec.flows || []).map((f) => ({ to: f.to, sent: f.sent, received: f.received, diff: f.diff })) };
    // v3.94: بدل 409 فوري — نستنى نقل الأحداث لحد 20 ثانية ونعيد المحاولة، عشان تقفيلة في نفس
    // ثانية آخر بيع تنجح بدل ما ترمي «فيه فاتورة لسه ما وصلتش». لو لسه معلّق بعد المهلة → 409 بالعدد.
    if (z.outbox && z.outbox.pending > 0 && !(req.body || {}).accept_pending_events) {
      const __t0 = Date.now(), __deadline = __t0 + 20000;
      while (z.outbox.pending > 0 && Date.now() < __deadline) {
        await new Promise((r) => setTimeout(r, 2500));
        try { await dispatchEvents(); } catch (e) { /* retry next tick */ }
        try { await pushToAccounting({ db }); } catch (e) { /* retry next tick */ }
        try { const h = outboxHealth(); z.outbox = { pending: h.pending || 0, failed_permanent: h.failed_permanent || 0, failed_rows: h.failed_rows || [] }; } catch (e) { break; }
      }
      if (z.outbox.pending > 0) {
        return res.status(409).json({ error: `فيه ${z.outbox.pending} فاتورة من الكاشير لسه ما وصلتش للتكاليف بعد انتظار ${Math.round((Date.now() - __t0) / 1000)} ثانية. أعد المحاولة، أو اقفل وانت عارف إن الأرقام ناقصة`, code: 'pending_events', pending: z.outbox.pending, failed_permanent: z.outbox.failed_permanent, failed_rows: z.outbox.failed_rows, waited_ms: Date.now() - __t0, hint: 'POST /api/integrations/retry لإعادة المحاولة، أو {accept_pending_events:true} للقفل مع تسجيل النقص' });
      }
      z.outbox_waited_ms = Date.now() - __t0;
    }
    if (z.outbox && z.outbox.pending > 0) z.pending_accepted = { n: z.outbox.pending, failed_permanent: z.outbox.failed_permanent };
    // v3.78: نفس شرط المعاينة — مكان واحد للحساب، والتنفيذ بيقرا منه.
    const vLimit = Math.max(5000, 0.25 * Math.abs(z.net_sales || 0));
    if (z.net_sales > 0 && Math.abs(z.cash_variance) > vLimit) {
      const note = String((req.body || {}).variance_note || '').trim();
      if (note.length < 10) return res.status(409).json({ error: `فرق الخزنة ${r2(z.cash_variance)} أكبر من المسموح (${r2(vLimit)}). لازم تفسير مكتوب قبل القفل`, code: 'cash_variance_inexplicable', amount: r2(z.cash_variance), limit: r2(vLimit), needs: 'variance_note' });
      z.variance_note = note.slice(0, 300);
    }
    if (z.open_orders) {
      const canDefer = !!req.user && (req.user.role === 'owner' || req.user.role === 'general_manager' || req.user.role === 'manager');
      if (!(req.body || {}).defer_open_orders) return res.status(409).json({ error: `فيه ${z.open_orders} طلب مفتوح لسه ما اتدفعش`, code: 'open_orders', open_orders: z.open_orders, orders: z.open_orders_list, can_defer: canDefer, hint: 'ادفعهم أو الغيهم، أو المدير يضغط «اقفل اليوم وأجّل الأوردرات المفتوحة» (defer_open_orders)' });
      if (!canDefer) return res.status(403).json({ error: 'تأجيل أوردرات مفتوحة محتاج صلاحية مدير', code: 'need_manager' });
      z.deferred_orders = { n: z.open_orders, total: r2(z.open_orders_list.reduce((s2, x) => s2 + (Number(x.total) || 0), 0)), rows: z.open_orders_list };
      z.open_orders = 0;
      z.open_orders_deferred = z.deferred_orders.n;
    }
    if (z.open_shifts) {
      // v3.58: رسالة واضحة بمين فاتح الوردية، وبمسار مقفول: المدير يقفلها بـshift_id من /api/shifts/close
      const rows = db.prepare("SELECT id, cashier_name, opened_at FROM shifts WHERE branch=? AND status='open' ORDER BY id").all(branch);
      return res.status(409).json({ error: 'فيه ' + rows.length + ' وردية مفتوحة. اقفلها الأول بعد عدّ الخزنة', code: 'open_shift', open_shifts: rows,
        hint: 'صاحب الوردية يقفلها من شاشته، أو اللي عنده صلاحية قفل اليوم يبعت {shift_id} لـ/api/shifts/close' });
    }
    { const pc = z.payments_check || {};
      if (pc.mismatch_n || pc.orphan_n) return res.status(409).json({ code: 'payment_mismatch', error: `مجموع الدفعات مش مطابق لإجمالي ${pc.mismatch_n} طلب (فرق ${pc.mismatch_amount} جنيه)${pc.orphan_n ? `، و${pc.orphan_n} دفعة من غير طلب (${pc.orphan_amount} جنيه)` : ''}. راجع الفروق قبل ما تقفل اليوم`, payments_check: pc }); }
    const seq = (db.prepare('SELECT COALESCE(MAX(seq),0) m FROM day_closes WHERE branch=? AND date=?').get(branch, date).m) + 1;
    const id = db.prepare('INSERT INTO day_closes (branch, date, seq, z, closed_by, notes) VALUES (?,?,?,?,?,?)').run(branch, date, seq, JSON.stringify(z), req.user.name || req.user.username || '', String((req.body || {}).notes || '').slice(0, 300)).lastInsertRowid;
    if (z.deferred_orders && z.deferred_orders.n) {
      try { db.prepare("UPDATE orders SET deferred_close_id=?, deferred_from_date=? WHERE branch=? AND status='held' AND COALESCE(deferred_close_id,0)=0").run(id, date, branch); } catch { /* older schema */ }
    }
    audit(req, 'day.close', `${branch} ${date} #${seq} sales ${z.net_sales} variance ${z.cash_variance} deferred ${z.deferred_orders ? z.deferred_orders.n : 0}`);
    let printed = null; try { printed = printZ ? printZ(z, seq, branch, printMode(db)) : null; } catch (_) {}
    // v2.45: mark every paid order this Z swept, so the next close starts clean and nothing is counted twice
    try { db.prepare(`UPDATE orders SET close_id=? WHERE branch=? AND status IN ('paid','partially_returned','returned') AND (close_id IS NULL OR close_id=0) AND paid_at>=?`).run(id, branch, z.window_from || ''); } catch { /* older schema */ }
    const row = db.prepare('SELECT * FROM day_closes WHERE id=?').get(id);
    pushClose(db, row).catch(() => {});
    res.status(201).json({ ok: true, id, seq, z, print: { mode: printMode(db), thermal_job: printed } });
  });
  app.post('/api/day-close/reopen', (req, res) => {
    const b = req.body || {}; const date = dateOf(b.date); if (!date) return res.status(400).json({ error: 'تاريخ غير صالح' });
    const reason = String(b.reason || '').trim(); if (reason.length < 3) return res.status(400).json({ error: 'اكتب سبب إعادة الفتح' });
    const row = (b.date ? db.prepare("SELECT * FROM day_closes WHERE branch=? AND date=? AND status='closed' ORDER BY seq DESC LIMIT 1").get(req.user.branch, date) : null) || lastClose(db, req.user.branch);
    if (!row) return res.status(404).json({ error: 'اليوم ده مش مقفول' });
    db.prepare("UPDATE day_closes SET status='reopened', reopened_by=?, reopened_at=datetime('now','localtime'), reopen_reason=?, acc_reopen_sent=0, cost_sent=0 WHERE id=?").run(req.user.name || req.user.username || '', reason.slice(0, 300), row.id);
    try { db.prepare('UPDATE orders SET close_id=NULL WHERE close_id=?').run(row.id); } catch { /* older schema */ }
    audit(req, 'day.reopen', `${row.branch} ${date} #${row.seq} · ${reason.slice(0, 80)}`);
    pushClose(db, db.prepare('SELECT * FROM day_closes WHERE id=?').get(row.id)).catch(() => {});
    res.json({ ok: true });
  });
}

// refuses new money-affecting writes on a closed day of the user's branch
export function dayLockGuard(db) {
  return (req, res, next) => {
    if (req.method === 'GET' || !req.user) return next();
    if (!/^\/(orders(\/\d+(\/(pay|void|return|waste-table|waste-decision|items\/?.*))?)?|expenses.*|vault.*|returns.*|refunds.*)$/.test(req.path)) return next(); // kitchen, print and read routes stay open
    if (isDayClosed(db, req.user.branch)) return res.status(423).json({ error: 'اليوم مقفول. محتاج مدير عام أو المالك يعيد فتحه', code: 'day_closed' });
    next();
  };
}

const esc = (x) => String(x ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// بنود قائمة اليوم — نفس اللي على الشاشة. البند الجديد يتكتب هنا وفي الشاشة من نفس المصدر.
// بنود قائمة اليوم — مصدر واحد للشاشة والورق وعقد التكاليف. البند الجديد يتكتب هنا بس.
export const CHECKLIST_ITEMS = ['cash_float', 'z_report', 'rider_settlement'];
const CHK_AR = { cash_float: 'عهدة البداية اتعدّت واتطابقت', z_report: 'راجعت تقفيل الوردية وطبعته', rider_settlement: 'تسوية الطيارين اتعملت' };
const PAY_AR = { cash: 'كاش', vodafone_cash: 'فودافون كاش', instapay: 'إنستا باي', deferred: 'آجل', card: 'كارت' };
const TYPE_AR = { dine_in: 'صالة (طاولات)', takeaway: 'تيك أواي', delivery: 'دليفري', retail: 'بيع مباشر' };
// A4 print page of a saved Z report (browser print dialog; the thermal ticket is the default path)
export function zHtml(z, row, branchName, storeName, extra) {
  const m = (n) => (Number(n) || 0).toFixed(2);
  const q = (n) => `${Math.round((Number(n) || 0) * 1000) / 1000}`;
  const rows = (list, f) => list.map(f).join('');
  const negA = (n, extra) => { const v = Number(n) || 0; const ex = extra != null ? ` (${extra})` : ''; return v > 0 ? `-${m(v)}${ex}` : `${m(0)}${ex}`; };
  const kv = (list) => `<table class="kv">${rows(list, ([k, v]) => `<tr><td>${esc(k)}</td><td class="n">${esc(v)}</td></tr>`)}</table>`;
  // sales methods only; refunds are not a payment method and stay in their own line (they are already in the returns section)
  const pays = rows(Object.entries(z.by_method || {}).filter(([k]) => !k.startsWith('refund_')), ([k, v]) => `<tr><td>${esc(PAY_AR[k] || k)}</td><td class="n">${m(v)}</td></tr>`);
  const types = rows(Object.entries(z.by_order_type || {}).filter(([, v]) => v.count), ([k, v]) => `<tr><td>${esc(TYPE_AR[k] || k)}</td><td class="n">${v.count}</td><td class="n">${m(v.total)}</td></tr>`);
  const cats = rows(z.categories || [], (c) => `<tr><td>${esc(c.name)}</td><td class="n">${c.orders}</td><td class="n">${q(c.qty)}</td><td class="n">${m(c.value)}</td></tr>`);
  const items = rows(z.items || [], (i) => `<tr><td>${esc(i.name)}</td><td class="n">${q(i.qty)}</td><td class="n">${m(i.value)}</td></tr>`);
  const rets = rows(z.returns || [], (r) => `<tr><td>${esc(r.reason)}</td><td class="n">${r.n}</td><td class="n">${m(r.amount)}</td></tr>`);
  const shifts = rows(z.shifts || [], (sh) => `<tr><td>${esc(sh.cashier_name || '-')}${sh.status === 'open' ? ' (مفتوحة)' : ''}</td><td class="n">${esc(sh.opened_at || '-')}</td><td class="n">${esc(sh.closed_at || '-')}</td><td class="n">${m(sh.opening_cash)}</td><td class="n">${m(sh.closing_cash)}</td><td class="n">${m(sh.expected_cash)}</td><td class="n">${m(sh.difference)}</td></tr>`);
  const hours = rows(z.hours || [], (h) => `<tr><td class="n">${String(h.hour).padStart(2, '0')}:00</td><td class="n">${h.orders}</td><td class="n">${m(h.total)}</td></tr>`);
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>تقرير إغلاق اليوم</title><style>
@page{size:A4;margin:12mm}body{font-family:Tahoma,Arial,sans-serif;font-size:12px;color:#111}
h1{font-size:21px;margin:0}h2{font-size:13px;margin:0;padding:5px 8px;background:#e9eef0;border-radius:4px 4px 0 0}
.meta{display:grid;grid-template-columns:1fr 1fr 1fr;gap:4px 20px;border:1px solid #bbb;border-radius:6px;padding:8px 10px;margin:8px 0 10px}.meta b{color:#555;margin-inline-end:6px}
.total{font-size:17px;font-weight:700;border:2px solid #111;border-radius:6px;padding:7px 10px;display:flex;justify-content:space-between;margin-bottom:10px}
section{break-inside:avoid;margin-bottom:12px}
table{width:100%;border-collapse:collapse}td,th{border:1px solid #999;padding:3px 8px;text-align:right}th{background:#f2f2f2;font-weight:600}
td.n,th.n{text-align:left;direction:ltr;width:16%}table.kv td.n{width:30%}
.two{display:grid;grid-template-columns:1fr 1fr;gap:12px}
footer{margin-top:14px;border-top:1px solid #999;padding-top:6px;font-size:11px;color:#555;display:flex;justify-content:space-between}
</style></head><body>
<h1>${esc(storeName || 'Nour El Bahr')} - تقرير إغلاق اليوم (Z #${esc(row.seq)})</h1>
<div class="meta"><div><b>الفرع</b>${esc(branchName || z.branch)}</div><div><b>يوم العمل</b>${esc(z.date)}</div><div><b>عدد الطلبات</b>${z.orders}</div>
<div><b>أول عملية</b><span dir="ltr">${esc(z.window_from || '-')}</span></div><div><b>آخر عملية</b><span dir="ltr">${esc(z.window_to || '-')}</span></div><div><b>وقت الطباعة</b><span dir="ltr">${esc(row.closed_at || '-')}</span></div></div>
<div class="total"><span>إجمالي المدفوع</span><span>${m(z.net_sales)}</span></div>
<div class="two">
<section><h2>ملخص المبيعات</h2>${kv([['إجمالي قبل الخصم', m(z.subtotal)], [`الخصومات (${z.disc_n || 0})`, negA(z.discount)], ['رسوم التوصيل', m(z.delivery_fees)], ...(z.service > 0 ? [['الخدمة', m(z.service)]] : []), ['الضريبة', m(z.vat)], ['إجمالي المدفوع', m(z.net_sales)], ['متوسط الفاتورة', m(z.avg_basket)]])}</section>
<section><h2>توزيع المدفوعات</h2><table><tr><th>الطريقة</th><th class="n">المبلغ</th></tr>${pays}<tr><td><b>إجمالي المبيعات المحصّلة</b></td><td class="n"><b>${m(z.pay_total ?? z.net_sales)}</b></td></tr>${z.refunds ? `<tr><td>مرتجعات (خارج الإجمالي)</td><td class="n">-${m(z.refunds)}</td></tr>` : ''}${z.settled && z.settled.n ? `<tr><td>تحصيل آجل (${z.settled.n})</td><td class="n">${m(z.settled.total)}</td></tr>` : ''}</table></section>
</div>
<section><h2>أنواع الطلبات (طاولات اتخدمت: ${z.tables_count ?? 0})</h2><table><tr><th>النوع</th><th class="n">العدد</th><th class="n">الإجمالي</th></tr>${types}</table></section>
<section><h2>الإلغاءات والمرتجعات</h2>${kv([['طلبات ملغية', `${z.voids} · ${m(z.void_total)} · ${z.void_pct || 0}%`], ['مرتجعات', `${z.returns_n || 0} · ${m(z.returns_total || 0)}`]])}
${(z.returns || []).length ? `<table><tr><th>سبب المرتجع</th><th class="n">العدد</th><th class="n">المبلغ</th></tr>${rets}</table>` : ''}</section>
<div class="two">
<section><h2>الخزنة</h2>${kv([['رصيد افتتاحي', m(z.cash?.opening)], ['نقدي من المبيعات (بعد المرتجع)', m(z.cash?.cash_in)], ['نقدي من الآجل', m(z.cash?.settled_cash)], ['توريد للخزنة', negA(z.cash?.collect)], ['مسحوبات', negA(z.cash?.payout)], [`مصروفات (${z.expenses_n || 0})`, negA(z.expenses)], ['المتوقع', m(z.cash?.expected)], ['المعدود', m(z.cash?.counted)], ['الفرق (زيادة/عجز)', m(z.cash_variance)]].concat(
        (z.uncounted && z.uncounted.n) ? [['ورديات اتقفلت من غير عدّ', `${z.uncounted.n} — الفرق مش محسوب (متوقع ${m(z.uncounted.expected)})`]] : [],
        (z.deferred_orders && z.deferred_orders.n) ? [['أوردرات مفتوحة اتأجلت للتقفيلة الجاية', `${z.deferred_orders.n} — بإجمالي ${m(z.deferred_orders.total)}`]] : [],
        (z.deferred_open && z.deferred_open.n) ? [['أوردرات متأجلة من تقفيلة سابقة', `${z.deferred_open.n} — بإجمالي ${m(z.deferred_open.total)}`]] : [],
        (z.pending_accepted && z.pending_accepted.n) ? [['فواتير من الكاشير مش واصلة للتكاليف', `${z.pending_accepted.n} — الأرقام ناقصة بقيمتها`]] : [],
        // v3.77: قائمة اليوم على الورق — نفس بنود الشاشة، واللي مش معلّم بيتقال بالاسم.
        (extra && extra.checklist) ? [['قائمة اليوم', (() => { const c = extra.checklist; const left = c.total - c.done; return left > 0 ? `${left} من ${c.total} غير معلّم — ${c.missing.map((x) => CHK_AR[x] || x).join(' · ')}` : `0 من ${c.total} غير معلّم — كل البنود معلّمة`; })()]] : []
      ))}</section>
<section><h2>ساعات الذروة</h2><table><tr><th class="n">الساعة</th><th class="n">طلبات</th><th class="n">المبيعات</th></tr>${hours}</table></section>
</div>
<section><h2>المبيعات حسب الفئة</h2><table><tr><th>الفئة</th><th class="n">طلبات</th><th class="n">الكمية</th><th class="n">القيمة</th></tr>${cats}</table></section>
<section><h2>مبيعات الأصناف</h2><table><tr><th>الصنف</th><th class="n">الكمية</th><th class="n">القيمة</th></tr>${items}</table></section>
<section><h2>الورديات</h2><table><tr><th>الكاشير</th><th class="n">فتح</th><th class="n">قفل</th><th class="n">افتتاحي</th><th class="n">معدود</th><th class="n">متوقع</th><th class="n">فرق</th></tr>${shifts}</table></section>
<footer><span>توقيع الكاشير: ____________</span><span>توقيع المدير: ____________</span><span>تقرير داخلي - مش فاتورة ضريبية</span></footer>
<div class="noprint" style="position:fixed;inset-inline:0;bottom:0;padding:10px;text-align:center;background:#fff;border-top:1px solid #999">
<button onclick="window.print()" style="font:700 16px Tahoma,sans-serif;padding:10px 28px;border-radius:8px;border:2px solid #111;background:#E8B429;cursor:pointer">اطبع الورقة</button>
<span style="display:block;font:12px Tahoma,sans-serif;color:#555;margin-top:6px">الطباعة بتبدأ لما تدوس الزرار — مش أوتوماتيك، عشان القفل مايتعلّقش على نافذة الطباعة.</span>
</div>
<style>@media print{.noprint{display:none}}</style></body></html>`;
}
