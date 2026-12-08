// v3.63 — عدّاد فشل موحّد لكل تطبيق.
// القاعدة (بند ٨ في ENGINEERING-AR.md): ممنوع catch أعمى. كل فشل بيتسجل هنا بكوده،
// والواجهة بتقرأ /api/failures وتعرض العدد وآخر الأخطاء — الفشل مايفضلش في اللوج بس.
'use strict';

const MAX = 300;
const ring = [];

function record(app, code, message, where) {
  const e = {
    ts: new Date().toISOString(),
    app: String(app || 'app').slice(0, 20),
    code: String(code || 'unknown').slice(0, 60),
    message: String(message == null ? '' : message).slice(0, 300),
    where: String(where || '').slice(0, 140),
  };
  ring.push(e);
  if (ring.length > MAX) ring.shift();
  try { console.error('[fail]', e.app, e.code, '-', e.message, e.where ? '(' + e.where + ')' : ''); } catch (_) {}
  return e;
}

function health(minutes = 60) {
  const m = Number(minutes) > 0 ? Number(minutes) : 60;
  const from = Date.now() - m * 60000;
  const recent = ring.filter(r => Date.parse(r.ts) >= from);
  const byCode = {};
  for (const r of recent) byCode[r.code] = (byCode[r.code] || 0) + 1;
  return {
    ok: recent.length === 0,
    minutes: m,
    count: recent.length,
    by_code: Object.entries(byCode).map(([code, n]) => ({ code, n })).sort((a, b) => b.n - a.n).slice(0, 10),
    first: recent.slice(-5).reverse(),
    last_at: recent.length ? recent[recent.length - 1].ts : null,
    total_since_start: ring.length,
  };
}

module.exports = { record, health };
