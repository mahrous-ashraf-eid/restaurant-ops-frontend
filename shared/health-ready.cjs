'use strict';
// v3.81: إشارتين مختلفتين، مش رقم واحد.
//
//   /api/health = حياة. 200 طول ما العملية عايشة. مفيش قاعدة بيانات، مفيش اعتماديات، مفيش حد طلبات.
//                 اللانشر بيسأل عليه كل شوية؛ أي حاجة تبطّيه أو تحبسه بتخلي تطبيق سليم يبان واقع.
//
//   /api/ready  = جاهزية. تفصيل كل جزء بحالته: قاعدة البيانات · الترحيلات · الهب · طابور الأحداث.
//                 «واقف» و«شغال بس مش قادر يبيع» مشكلة مختلفة وعلاجهم مختلف، فالفروق لازم تبان.
//
// check = { name, ok, detail, critical }
//   critical:true  → لو وقع، التطبيق مش قادر يبيع فعلًا → 503
//   critical:false → جزء مساعد وقع، البيع المحلي شغال → 200 مع الحالة ظاهرة
// الحقل اللي مش معروف بيتكتب null وسببه في detail — ممنوع يتحوّل لصفر أو لـ«تمام».

function health(app, extra) {
  return Object.assign({ ok: true, up: true, app: String(app || ''), at: new Date().toISOString() }, extra || {});
}

function ready(app, checks) {
  const list = (Array.isArray(checks) ? checks : []).map((c) => ({
    name: String(c && c.name || ''),
    ok: c && c.ok === true,
    critical: c ? c.critical !== false : true,
    detail: c && c.detail != null ? c.detail : null,
  }));
  const blocking = list.filter((c) => c.critical && !c.ok);
  return {
    ok: blocking.length === 0,
    app: String(app || ''),
    at: new Date().toISOString(),
    blocking: blocking.map((c) => c.name),
    checks: list,
  };
}

function sendReady(res, app, checks) {
  const body = ready(app, checks);
  try {
    res.writeHead(body.ok ? 200 : 503, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  } catch (e) { try { res.end(); } catch (_) {} }
  return body.ok;
}

module.exports = { health, ready, sendReady };
