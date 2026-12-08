// v3.81: مطابقة المُرسل والمُستلَم — بالمبلغ مش بالعدد.
// السؤال اللي الشاشة بتجاوبه: الفاتورة اللي اتكتبت في الكاشير، وصلت للتكاليف وللحسابات
// بنفس القيمة ولا لأ؟ ولو مش واصلة، قيمتها كام بالظبط؟
// المقارنة بالـevent_id، فالتقرير بيقول «2,800 ضاعت» مش «فاتورة واحدة».
// كل مستلم بيتقارن بالتعريف اللي هو بيحسب بيه:
//   التكاليف: صافي البيع = مجموع الأصناف − الخصم (بدون ضريبة/خدمة/توصيل)
//   الحسابات: الإجمالي المدفوع زي ما الفاتورة طلعته
import { db, getSetting } from './db.js';
import { FH_COST_URL } from './fh-events.js';
import { ACC_URL } from './fh-acc.js';

// v3.82: المفتاح اللي التكاليف بتقبله هو COST_KEY. الكاشير كان بيبعت FH_SHARED_KEY بس،
// فالمطابقة كانت 401 → إقفال اليوم مستحيل على تنصيب نضيف. المصدر واحد: نفس القيمة في الاثنين.
const COST_KEY = () => process.env.FH_COST_KEY || process.env.FH_SHARED_KEY || process.env.COST_KEY || '';
const ACC_KEY = () => process.env.ACC_FEED_KEY || getSetting('acc_feed_key') || '';
const dayF = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' });
export const cairoDay = (ts) => { const d = new Date(ts); return isNaN(d.getTime()) ? '' : dayF.format(d); };
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const TOL = 0.011;

const CACHE = new Map();
const TTL_MS = 20000;

// الصفوف اللي الكاشير بعتها في الفترة: بيع ومرتجع فقط (الهالك مش بيع).
export function sentRows(branch, from, to) {
  const rows = db.prepare('SELECT event_id, order_id, status, payload FROM fh_events WHERE branch=?').all(branch);
  const out = [];
  for (const r of rows) {
    let p = {};
    try { p = JSON.parse(r.payload || '{}'); } catch (e) { p = {}; }
    const d = cairoDay(p.ts || '');
    if (!d || d < from || d > to) continue;
    if (r.status !== 'paid' && r.status !== 'refunded') continue;
    const sign = r.status === 'refunded' ? -1 : 1;
    const itemsSum = (Array.isArray(p.items) ? p.items : []).reduce((a, it) => a + (Number(it.qty) || 0) * (Number(it.unit_price) || 0), 0);
    out.push({
      event_id: r.event_id,
      order_id: r.order_id || p.order_id || '',
      status: r.status,
      day: d,
      demo: p.demo === true,
      cost_amount: r2(sign * (itemsSum - (Number(p.discount) || 0))), // تعريف التكاليف
      acc_amount: r2(sign * ((Number(p.total) || 0) + (Number(p.discount) || 0))), // تعريف الحسابات: إجمالي مدين القيد = المدفوع + الخصم
    });
  }
  return out;
}

async function ackOf(url, path, header, key, day, branch) {
  const qs = '?day=' + encodeURIComponent(day) + (branch ? '&branch=' + encodeURIComponent(branch) : '');
  const r = await fetch(String(url).replace(/\/$/, '') + path + qs, { headers: { [header]: key }, signal: AbortSignal.timeout(3000) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = await r.json();
  if (!j || !Array.isArray(j.rows)) throw new Error('رد المستلم مش مفهوم');
  return j;
}

function compare(sent, received, field, label) {
  // v3.82: التكاليف بترجّع المفتاح `<event_id>|<status>` والكاشير بيبعت `event_id` خالي —
  // فكل حدث كان بيتحسب «ضايع» و«زائد» في نفس الوقت، والمطابقة كانت بتقول 22 حدث مش مطابق
  // رغم إن الإجمالي والعدد متطابقين (10 = 10، 10,400 = 10,400) فإقفال اليوم كان مستحيل.
  const norm = (x) => String((x && x.event_id) || '').replace(/\|(paid|refunded|waste)$/, '');
  const pairKey = (x) => String(x.order_id || '') + '|' + String(x.status || '');
  const recvByKey = new Map();
  for (const x of received) recvByKey.set(pairKey(x), x);
  // الحسابات بترجّع المرتجع بقيمة موجبة مع status=refunded، والكاشير بيبعته سالب.
  // التطبيع بالإشارة من الحالة، وإلا كل مرتجع يطلع «فرق 1,800» وهو مطابق.
  // المستلم ممكن يبعت الحالة (status) وممكن لأ. الحسابات بترجّع event_id + المبلغ بس،
  // والمرتجع فيها قيد عكسي مبلغه موجب → المطابقة معاها على **القيمة المطلقة**، والفرق بيعلن
  // `sign_basis: absolute` بدل ما يدّعي مطابقة اتجاه مش مقيس.
  const hasStatus = received.some((x) => x && x.status !== undefined && x.status !== null);
  const amtOf = (x) => { const a = Number(x.amount) || 0; return String(x.status || '') === 'refunded' ? -Math.abs(a) : a; };
  const matched = new Set();
  const recvMap = new Map(received.map((x) => [norm(x), x]));
  const find = (s) => {
    const byId = recvMap.get(norm(s));
    if (byId && !matched.has(byId)) return byId;
    const byPair = recvByKey.get(pairKey(s));
    if (byPair && !matched.has(byPair)) return byPair;
    return null;
  };
  const missing = []; const mismatched = [];
  for (const s of sent) {
    const m = find(s);
    if (!m) { missing.push({ event_id: s.event_id, order_id: s.order_id, amount: s[field], day: s.day }); continue; }
    matched.add(m);
    const sentAmt = hasStatus ? s[field] : Math.abs(s[field]);
    const recvAmt = hasStatus ? amtOf(m) : Math.abs(Number(m.amount) || 0);
    if (Math.abs(recvAmt - sentAmt) > TOL) mismatched.push({ event_id: s.event_id, order_id: s.order_id, sent: r2(sentAmt), received: r2(recvAmt) });
  }
  const extra = received.filter((x) => !matched.has(x)).map((x) => ({ event_id: String(x.event_id), amount: r2(amtOf(x)) }));
  const sentTotal = r2(sent.reduce((a, s) => a + (hasStatus ? s[field] : Math.abs(s[field])), 0));
  const recvTotal = r2(received.reduce((a, x) => a + (hasStatus ? amtOf(x) : Math.abs(Number(x.amount) || 0)), 0));
  return {
    basis: label, sign_basis: hasStatus ? 'signed' : 'absolute', sent: sentTotal, received: recvTotal, diff: r2(sentTotal - recvTotal),
    sent_n: sent.length, received_n: received.length,
    missing: missing.slice(0, 40), missing_n: missing.length, missing_total: r2(missing.reduce((a, x) => a + x.amount, 0)),
    extra: extra.slice(0, 40), extra_n: extra.length,
    mismatched: mismatched.slice(0, 40), mismatched_n: mismatched.length,
    unexplained: missing.length + extra.length + mismatched.length,
  };
}

export async function buildReconcile({ branch, day, from, to, fresh = false } = {}) {
  const f = from || day, t = to || day;
  const key = branch + '|' + f + '|' + t;
  const hit = CACHE.get(key);
  if (!fresh && hit && Date.now() - hit.at < TTL_MS) return hit.data;

  const sent = sentRows(branch, f, t);
  const days = [];
  for (let d = new Date(f + 'T00:00:00Z'); d <= new Date(t + 'T00:00:00Z'); d = new Date(d.getTime() + 864e5)) days.push(d.toISOString().slice(0, 10));

  const flows = [];
  const targets = [
    { key: 'sales_to_cost', to: 'cost', name: 'التكاليف', url: FH_COST_URL, path: '/api/reconcile/ack', header: 'x-fh-key', k: COST_KEY(), field: 'cost_amount', basis: 'صافي البيع: الأصناف − الخصم (بدون ضريبة/خدمة/توصيل)' },
    { key: 'sales_to_accounts', to: 'accounts', name: 'الحسابات', url: ACC_URL, path: '/api/feed/ack', header: 'X-FH-Key', k: ACC_KEY(), field: 'acc_amount', basis: 'إجمالي مدين القيد في الحسابات = المدفوع + الخصم (قبل الخصم)' },
  ];
  for (const tgt of targets) {
    const sentTotal = r2(sent.reduce((a, s) => a + s[tgt.field], 0));
    if (!tgt.url || !tgt.k) {
      flows.push({ key: tgt.key, to: tgt.to, name: tgt.name, status: 'unconfigured', sent: sentTotal, received: null, diff: null, unexplained: null, reason: 'مفيش عنوان أو مفتاح للمستلم في إعدادات الكاشير — مش مطابقة، دي قراءة ناقصة' });
      continue;
    }
    try {
      const all = [];
      for (const d of days) { const j = await ackOf(tgt.url, tgt.path, tgt.header, tgt.k, d, branch); for (const x of j.rows) all.push(x); }
      flows.push({ key: tgt.key, to: tgt.to, name: tgt.name, status: 'ok', ...compare(sent, all, tgt.field, tgt.basis) });
    } catch (e) {
      flows.push({ key: tgt.key, to: tgt.to, name: tgt.name, status: 'unreachable', sent: sentTotal, received: null, diff: null, unexplained: null, reason: String(e.message || e).slice(0, 160) });
    }
  }
  const data = {
    branch, from: f, to: t, at: new Date().toISOString(),
    sent_total_cost: r2(sent.reduce((a, s) => a + s.cost_amount, 0)),
    sent_total_acc: r2(sent.reduce((a, s) => a + s.acc_amount, 0)),
    sent_n: sent.length, demo_n: sent.filter((s) => s.demo).length,
    flows,
    ok: flows.every((x) => x.status === 'ok' && x.unexplained === 0),
    unexplained_n: flows.reduce((a, x) => a + (x.unexplained || 0), 0),
    unreachable: flows.filter((x) => x.status !== 'ok').map((x) => x.name),
  };
  CACHE.set(key, { at: Date.now(), data });
  return data;
}
