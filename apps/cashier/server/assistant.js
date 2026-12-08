// Smart assistant (مساعد ذكي): free server-side keyword matching over live
// app data. No external AI calls. Every intent declares the permission it
// needs; a role only ever sees topics inside its scope, and every answer is
// branch-scoped to the signed-in user's branch. A role without the perm gets
// a polite refusal, never data.
import { db } from './db.js';
import { makePermHelpers } from './access.js';
import { warehouseState } from './warehouse.js';

const { hasAnyPerm } = makePermHelpers(db);

const fmt = (n) => (Math.round(Number(n) || 0)).toLocaleString('en-US');
const isAr = (s) => /[؀-ۿ]/.test(s);
const norm = (s) => String(s || '').toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').trim();

const PAID = "('paid','partially_returned','returned')";

const intents = [
  {
    id: 'sales',
    keys: ['مبيعات', 'ايراد', 'دخل', 'حساب النهارده', 'شغل النهارده', 'sales', 'revenue', 'today sales'],
    perm: [['pos', 'view'], ['bills', 'view'], ['reports', 'view']],
    sample: { ar: 'مبيعات النهارده؟', en: "Today's sales?" },
    src: { ar: 'الفواتير', en: 'Bills' },
    run(user) {
      const t = db.prepare(`SELECT COUNT(*) AS orders, COALESCE(SUM(total),0) AS sales, COALESCE(AVG(total),0) AS avg
        FROM orders WHERE branch = ? AND status IN ${PAID} AND date(paid_at) = date('now','localtime')`).get(user.branch);
      return {
        ar: `مبيعات النهارده لحد دلوقتي ${fmt(t.sales)} ج.م من ${fmt(t.orders)} فاتورة` + (t.orders ? ` (متوسط الفاتورة ${fmt(t.avg)} ج.م).` : '.'),
        en: `Today's sales so far: ${fmt(t.sales)} EGP across ${fmt(t.orders)} receipts` + (t.orders ? ` (average receipt ${fmt(t.avg)} EGP).` : '.'),
      };
    },
  },
  {
    id: 'open_orders',
    keys: ['طلبات مفتوحه', 'طلب مفتوح', 'معلقه', 'معلق', 'open order', 'held order', 'open orders'],
    perm: [['pos', 'view'], ['bills', 'view']],
    sample: { ar: 'في طلبات مفتوحة؟', en: 'Any open orders?' },
    src: { ar: 'الفواتير', en: 'Bills' },
    run(user) {
      const t = db.prepare(`SELECT COUNT(*) AS c, COALESCE(SUM(total),0) AS s FROM orders WHERE branch = ? AND status = 'held'`).get(user.branch);
      return {
        ar: t.c ? `في ${fmt(t.c)} طلب مفتوح (معلق) بقيمة إجمالية ${fmt(t.s)} ج.م.` : 'مفيش طلبات مفتوحة دلوقتي.',
        en: t.c ? `There are ${fmt(t.c)} open (held) orders worth ${fmt(t.s)} EGP in total.` : 'No open orders right now.',
      };
    },
  },
  {
    id: 'shift',
    keys: ['ورديه', 'الورديه', 'درج', 'كاش الدرج', 'shift', 'drawer', 'cash drawer'],
    perm: [['shifts', 'view']],
    sample: { ar: 'حالة الوردية؟', en: 'Shift status?' },
    src: { ar: 'الورديات', en: 'Shifts' },
    run(user) {
      const shift = db.prepare("SELECT * FROM shifts WHERE status = 'open' AND branch = ? ORDER BY id DESC LIMIT 1").get(user.branch);
      if (!shift) return { ar: 'مفيش وردية مفتوحة دلوقتي في الفرع ده.', en: 'No open shift in this branch right now.' };
      const cash = db.prepare(`SELECT COALESCE(SUM(CASE WHEN p.method LIKE 'refund_%' THEN -p.amount ELSE p.amount END),0) AS c
        FROM payments p JOIN orders o ON o.id = p.order_id
        WHERE o.shift_id = ? AND REPLACE(p.method, 'refund_', '') = 'cash'`).get(shift.id).c;
      const total = (Number(shift.opening_cash) || 0) + cash;
      return {
        ar: `الوردية مفتوحة مع ${shift.cashier_name} من ${shift.opened_at}. عهدة أول الوردية ${fmt(shift.opening_cash)} ج.م + كاش مبيعات ${fmt(cash)} ج.م = المتوقع في الدرج ${fmt(total)} ج.م.`,
        en: `Shift open with ${shift.cashier_name} since ${shift.opened_at}. Opening float ${fmt(shift.opening_cash)} EGP + cash sales ${fmt(cash)} EGP = expected in drawer ${fmt(total)} EGP.`,
      };
    },
  },
  {
    id: 'delivery',
    keys: ['دليفري', 'طيار', 'توصيل', 'delivery', 'driver', 'rider'],
    perm: [['delivery', 'view']],
    sample: { ar: 'الدليفري شغال إزاي؟', en: 'Delivery status?' },
    src: { ar: 'الدليفري', en: 'Delivery' },
    run(user) {
      const act = db.prepare("SELECT COUNT(*) AS c FROM orders WHERE branch = ? AND order_type = 'delivery' AND delivery_status IN ('assigned','out')").get(user.branch).c;
      const done = db.prepare(`SELECT COUNT(*) AS c FROM orders WHERE branch = ? AND order_type = 'delivery' AND delivery_status = 'delivered' AND date(COALESCE(delivered_at, paid_at)) = date('now','localtime')`).get(user.branch).c;
      return {
        ar: `في ${fmt(act)} طلب دليفري شغال دلوقتي (متسند أو في الطريق)، و${fmt(done)} اتوصلوا النهارده.`,
        en: `${fmt(act)} delivery orders active right now (assigned or on the way), and ${fmt(done)} delivered today.`,
      };
    },
  },
  {
    id: 'kitchen',
    keys: ['مطبخ', 'الشيف', 'kitchen', 'chef'],
    perm: [['kitchen', 'view']],
    sample: { ar: 'في إيه مستني في المطبخ؟', en: 'What is waiting in the kitchen?' },
    src: { ar: 'المطبخ', en: 'Kitchen' },
    run(user) {
      const c = db.prepare(`SELECT COUNT(*) AS c FROM orders o WHERE o.status IN ('held','paid') AND o.kitchen_status = 'pending'
        AND o.order_type IN ('dine_in','takeaway','delivery') AND o.branch = ? AND o.on_waste_table = 0`).get(user.branch).c;
      return {
        ar: c ? `في ${fmt(c)} طلب مستني في المطبخ.` : 'المطبخ فاضي — مفيش طلبات مستنية.',
        en: c ? `${fmt(c)} orders waiting in the kitchen.` : 'Kitchen queue is clear, nothing waiting.',
      };
    },
  },
  {
    id: 'tables',
    keys: ['طاولات', 'طاوله', 'صاله', 'ترابيزات', 'ترابيزه', 'table', 'tables', 'floor', 'dine in'],
    perm: [['tables', 'view']],
    sample: { ar: 'الطاولات الفاضية كام؟', en: 'How many tables are free?' },
    src: { ar: 'الطاولات', en: 'Tables' },
    run(user) {
      const t = db.prepare(`SELECT COUNT(*) AS total, SUM(CASE WHEN current_order_id IS NOT NULL THEN 1 ELSE 0 END) AS busy FROM tables_map`).get();
      const busy = t.busy || 0, free = (t.total || 0) - busy;
      return {
        ar: `الصالة: ${fmt(busy)} طاولة مشغولة و${fmt(free)} فاضية من إجمالي ${fmt(t.total)}.`,
        en: `Floor: ${fmt(busy)} tables occupied and ${fmt(free)} free out of ${fmt(t.total)}.`,
      };
    },
  },
  {
    id: 'top_items',
    keys: ['احسن صنف', 'اكثر صنف', 'الاكثر مبيعا', 'اكثر حاجه بتتباع', 'best sell', 'top sell', 'best item', 'top item'],
    perm: [['pos', 'view'], ['reports', 'view']],
    sample: { ar: 'أكثر صنف بيعاً النهارده؟', en: 'Top-selling items today?' },
    src: { ar: 'الفواتير', en: 'Bills' },
    run(user) {
      const rows = db.prepare(`SELECT oi.name AS name, SUM(oi.qty) AS qty FROM order_items oi
        JOIN orders o ON o.id = oi.order_id
        WHERE o.branch = ? AND o.status IN ${PAID} AND date(o.paid_at) = date('now','localtime')
        GROUP BY oi.name ORDER BY qty DESC LIMIT 3`).all(user.branch);
      if (!rows.length) return { ar: 'لسه مفيش مبيعات النهارده عشان نحسب أكثر صنف.', en: 'No sales yet today to rank items.' };
      const list = rows.map((r, i) => `${i + 1}) ${r.name} (${fmt(r.qty)})`).join('، ');
      const listEn = rows.map((r, i) => `${i + 1}) ${r.name} (${fmt(r.qty)})`).join(', ');
      return {
        ar: `أكثر الأصناف مبيعاً النهارده: ${list}.`,
        en: `Top-selling items today: ${listEn}.`,
      };
    },
  },
  {
    id: 'sold_out',
    keys: ['نافد', 'نفد', 'خلص', 'مش متاح', 'sold out', 'out of stock', 'unavailable'],
    perm: [['pos', 'view'], ['menu', 'view']],
    sample: { ar: 'الأصناف النافدة؟', en: 'Sold-out items?' },
    src: { ar: 'شاشة الكاشير', en: 'Register' },
    run(user) {
      const rows = db.prepare(`SELECT name_ar, name_en FROM products WHERE branch = ? AND is_active = 1 AND sold_out_date = date('now','localtime') LIMIT 6`).all(user.branch);
      if (!rows.length) return { ar: 'مفيش أصناف متعلم عليها نافدة النهارده.', en: 'No items marked sold out today.' };
      return {
        ar: `الأصناف النافدة النهارده (${rows.length}${rows.length === 6 ? '+' : ''}): ${rows.map(r => r.name_ar).join('، ')}.`,
        en: `Sold-out items today (${rows.length}${rows.length === 6 ? '+' : ''}): ${rows.map(r => r.name_en || r.name_ar).join(', ')}.`,
      };
    },
  },
  {
    id: 'low_stock',
    keys: ['مخزون قليل', 'نواقص', 'النواقص', 'stock low', 'low stock', 'running low', 'reorder'],
    perm: [['inventory', 'view']],
    sample: { ar: 'إيه النواقص في المخزون؟', en: 'What is low in stock?' },
    src: { ar: 'المخزون', en: 'Stock' },
    run(user) {
      const rows = db.prepare(`SELECT name_ar, name_en, stock, unit FROM products WHERE branch = ? AND is_active = 1 AND track_stock = 1 AND stock <= low_stock_at ORDER BY stock ASC LIMIT 6`).all(user.branch);
      if (!rows.length) return { ar: 'مفيش أصناف تحت حد الطلب في مخزون الفرع.', en: 'No branch stock items below their reorder level.' };
      return {
        ar: `النواقص في مخزون الفرع (${rows.length}${rows.length === 6 ? '+' : ''}): ${rows.map(r => `${r.name_ar} (${fmt(r.stock)} ${r.unit || ''})`).join('، ')}.`,
        en: `Low branch stock (${rows.length}${rows.length === 6 ? '+' : ''}): ${rows.map(r => `${r.name_en || r.name_ar} (${fmt(r.stock)} ${r.unit || ''})`).join(', ')}.`,
      };
    },
  },
  {
    id: 'attendance',
    keys: ['حضور', 'غياب', 'بصمه', 'بصمة', 'موظفين', 'حضور النهارده', 'attendance', 'present today', 'who is in'],
    perm: [['attendance', 'view']],
    sample: { ar: 'حضور النهارده؟', en: "Today's attendance?" },
    src: { ar: 'سجل الحضور', en: 'Attendance log' },
    run(user) {
      const t = db.prepare(`SELECT COUNT(*) AS punches, COUNT(DISTINCT employee_code) AS people FROM attendance_punches
        WHERE branch = ? AND type = 'in' AND date(ts) = date('now','localtime')`).get(user.branch);
      return {
        ar: t.people ? `النهارده سجل ${fmt(t.people)} موظف حضور في الفرع (${fmt(t.punches)} بصمة).` : 'مفيش بصمات حضور متسجلة النهارده في الفرع.',
        en: t.people ? `${fmt(t.people)} employees checked in at this branch today (${fmt(t.punches)} punches).` : 'No attendance punches recorded at this branch today.',
      };
    },
  },
  {
    id: 'vault',
    keys: ['خزنه', 'الخزنه', 'تحصيلات', 'مدفوعات', 'سندات', 'vault', 'collections', 'payouts'],
    perm: [['vault', 'view']],
    sample: { ar: 'تحصيلات النهارده؟', en: "Today's collections?" },
    src: { ar: 'التحصيلات والمدفوعات', en: 'Vault' },
    run(user) {
      const t = db.prepare(`SELECT
          COALESCE(SUM(CASE WHEN kind = 'collect' THEN amount END),0) AS inn,
          COALESCE(SUM(CASE WHEN kind = 'payout' THEN amount END),0) AS outt
        FROM vault_entries WHERE branch = ? AND date(created_at) = date('now','localtime')`).get(user.branch);
      return {
        ar: `تحصيلات النهارده ${fmt(t.inn)} ج.م والمدفوعات ${fmt(t.outt)} ج.م (صافي ${fmt(t.inn - t.outt)} ج.م).`,
        en: `Today's collections ${fmt(t.inn)} EGP and payouts ${fmt(t.outt)} EGP (net ${fmt(t.inn - t.outt)} EGP).`,
      };
    },
  },
  {
    id: 'warehouse',
    keys: ['مخزن', 'المخزن المركزي', 'warehouse', 'central stock'],
    perm: [['pos', 'view'], ['inventory', 'view'], ['menu', 'view']],
    sample: { ar: 'المخزن المركزي مرتبط؟', en: 'Is the warehouse linked?' },
    src: { ar: 'المخزن المركزي', en: 'Central warehouse feed' },
    run() {
      const s = warehouseState();
      if (!s.linked) {
        const why = s.reason === 'not_configured'
          ? { ar: 'الكاشير مش مرتبط بالمخزن المركزي لسه. أول ما الربط يشتغل هقدر أجاوبك على أرصدة المخزن.', en: 'The cashier is not linked to the central warehouse yet. Once the link is up I can answer warehouse stock questions.' }
          : { ar: 'المخزن المركزي مش متاح دلوقتي — آخر محاولة اتصال فشلت. هنرجع نحاول تلقائياً.', en: 'The central warehouse is unreachable right now; the last check failed. We retry automatically.' };
        return why;
      }
      const low = (s.data?.items || []).filter(i => i.low);
      return {
        ar: low.length ? `الربط بالمخزن شغال. في ${fmt(low.length)} صنف منخفض في المخزن: ${low.slice(0, 4).map(i => i.name).join('، ')}.` : 'الربط بالمخزن شغال ومفيش أصناف منخفضة.',
        en: low.length ? `Warehouse link is up. ${fmt(low.length)} low items: ${low.slice(0, 4).map(i => i.name).join(', ')}.` : 'Warehouse link is up, no low items.',
      };
    },
  },
];

// Narrow-scope roles hear what their slice is; broad roles need no note.
const SCOPE_NOTE = {
  kitchen: { ar: 'نطاقي معاك هو المطبخ بس.', en: 'My scope with you is the kitchen only.' },
  driver: { ar: 'نطاقي معاك هو الدليفري بس.', en: 'My scope with you is delivery only.' },
  stock_keeper: { ar: 'نطاقي معاك هو المخزون والمشتريات بس.', en: 'My scope with you is stock and purchasing only.' },
  hr_manager: { ar: 'نطاقي معاك هو الموارد البشرية والورديات بس.', en: 'My scope with you is HR and shifts only.' },
  employee: { ar: 'مفيش بيانات متاحة لحسابك.', en: 'No data is available for your account.' },
};

const INTRO = {
  ar: 'أنا المساعد الذكي بتاع الكاشير — بجاوب من بيانات الفرع الحية، وكل دور بيشوف بس اللي في نطاقه.',
  en: 'I am the cashier smart assistant — I answer from live branch data, and each role only sees its own scope.',
};

const NO_PERM = {
  ar: 'المعلومة دي مش متاحة لصلاحيات حسابك. اسأل المدير لو محتاجها.',
  en: 'That information is not available for your account permissions. Ask the manager if you need it.',
};

const UNKNOWN = {
  ar: 'مش فاهم السؤال. جرّب واحد من المواضيع اللي تحت.',
  en: 'I did not get that. Try one of the topics below.',
};

// Per the user's instruction (27 Nov): each role gets an assistant tailored
// to its domain. These caps intersect with permissions, so e.g. an HR
// manager's assistant answers HR topics only, even where the role holds
// broader screen permissions in the cashier app. Roles not listed
// (owner/admin/manager/cashier) get the full permission-based set.
const ROLE_SCOPE_CAPS = {
  kitchen: ['kitchen'],
  driver: ['delivery'],
  stock_keeper: ['low_stock', 'sold_out', 'warehouse'],
  hr_manager: ['attendance', 'shift'],
  employee: [],
};

function allowedIntents(user) {
  const cap = ROLE_SCOPE_CAPS[user.role];
  return intents.filter(it => hasAnyPerm(user, it.perm) && (!cap || cap.includes(it.id)));
}

export function assistantTopics(user, lang) {
  const l = lang === 'en' ? 'en' : 'ar';
  return allowedIntents(user).map(it => ({ id: it.id, q: it.sample[l] }));
}

function helpAnswer(user, lang) {
  const topics = assistantTopics(user, lang);
  const scope = SCOPE_NOTE[user.role];
  if (!topics.length) {
    return `${INTRO[lang]} ${scope ? scope[lang] : ''}`.trim();
  }
  const list = topics.map(t => `• ${t.q}`).join('\n');
  return `${INTRO[lang]}${scope ? ' ' + scope[lang] : ''}\n${list}`;
}

export function assistantAnswer(user, q) {
  const lang = isAr(q) ? 'ar' : 'en';
  const n = norm(q);
  if (!n || /^(مرحبا|اهلا|السلام|هاي|hello|hi|hey|help|مساعده|مين انت|ايه ده)(\s|$|[؟?!.])/.test(n)) {
    return { answer: helpAnswer(user, lang), intent: 'help', lang };
  }
  for (const it of intents) {
    if (it.keys.some(k => n.includes(norm(k)))) {
      const cap = ROLE_SCOPE_CAPS[user.role];
      if (!hasAnyPerm(user, it.perm) || (cap && !cap.includes(it.id))) return { answer: NO_PERM[lang], intent: it.id, denied: true, lang };
      const out = it.run(user);
      // every figure names the screen that holds its source records
      const srcLine = it.src ? (lang === 'ar' ? `\nالمصدر: ${it.src.ar}` : `\nSource: ${it.src.en}`) : '';
      return { answer: out[lang] + srcLine, intent: it.id, lang };
    }
  }
  return { answer: UNKNOWN[lang], intent: 'unknown', lang };
}
