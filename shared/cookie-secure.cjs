'use strict';
/* v3.53 — علم Secure على الكوكيز لما الاتصال HTTPS فعلاً.
   مش شرط مطلق: على http://127.0.0.1 علم Secure بيكسر الدخول تمامًا (المتصفح بيرفض يبعت الكوكي).
   بيتفعّل لو: FH_HTTPS=1، أو البروكسي قال x-forwarded-proto: https، أو السوكت نفسه مشفّر. */
function secureFor(req) {
  if (String(process.env.FH_HTTPS || '') === '1') return true;
  if (String(process.env.HTTPS || '') === '1') return true; // توافق مع الإعداد القديم
  const h = (req && req.headers) || {};
  if (String(h['x-forwarded-proto'] || '').toLowerCase() === 'https') return true;
  const s = req && req.socket;
  if (s && (s.encrypted || s.secure)) return true;
  return false;
}
module.exports = { secureFor };
