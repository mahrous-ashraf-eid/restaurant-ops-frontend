'use strict';
/* v3.52 — حارس مسارات الربط (demo-link-v1).
   المشكلة قبل كده: /api/link/request و /api/link/confirm كانوا بياخدوا اسم الطرف (client) من جسم الطلب،
   وأي مستخدم داخل التطبيق (حتى عامل الكاشير) كان يقدر يستدعيها ويستبدل مفتاح الربط الموجود.
   دلوقتي: الهوية لازم تكون واحدة من اتنين، والاتنين مش من جسم الطلب:
     1) مكالمة خدمة من تطبيق المالك (مفتاح خدمة معروف للتطبيقات بس) + هيدرز الهوية اللي التطبيق بياخدها من جلسته.
     2) جلسة مستخدم موحّدة (req.sso) بدور عليا.
   والطرف (consumer) ثابت 'owner' لأنه التطبيق اللي بيربط، مش قيمة جاية من العميل.
   ولما يكون فيه مفتاح شغّال بالفعل، تدويره يحتاج مالك — الأدمن مايقدرش يكتب فوق مفتاح موجود. */
const ssoApp = require('./sso-app.cjs');

const clean = (v, n) => String(v || '').toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, n || 40);
const TOP_NO_KEY = ['owner', 'top', 'admin'];
const TOP_WITH_KEY = ['owner', 'top'];
const CONSUMER = 'owner';

function check(req, opts) {
  const hasKey = !!(opts && opts.hasActiveKey);
  const allowed = hasKey ? TOP_WITH_KEY : TOP_NO_KEY;
  const why = hasKey
    ? 'rotating an existing link key needs an owner account'
    : 'link pairing needs an owner-level account';

  if (ssoApp.serviceCall(req)) {
    const h = req.headers || {};
    const app = clean(h['x-fh-actor-app'], 20);
    const actor = clean(h['x-fh-actor']);
    const role = clean(h['x-fh-actor-role'], 20);
    if (app !== 'owner') return { ok: false, code: 403, why: 'link pairing is only allowed from the owner app' };
    if (!actor || !allowed.includes(role)) return { ok: false, code: 403, why };
    return { ok: true, actor, role, via: 'service', consumer: CONSUMER };
  }

  const s = req.sso || null;
  if (!s || !s.u) return { ok: false, code: 401, why: 'login required' };
  const role = clean(s.r, 20);
  if (!allowed.includes(role)) return { ok: false, code: 403, why };
  return { ok: true, actor: clean(s.u), role, via: 'session', consumer: CONSUMER };
}

module.exports = { check, clean, CONSUMER };
