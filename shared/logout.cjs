'use strict';
// v3.91 — خروج كامل من أي تطبيق: بنلغي الجلسة على السيرفر (الهب هو اللي بيكتب الإلغاء)
// وبنمسح كل كوكيز المنظومة، مش كوكي التطبيق اللي دوست فيه بس.
// السبب: الكوكيز بتتشارك على نفس الهوست (كل التطبيقات على 127.0.0.1 ببورتات مختلفة)،
// فخروج من تطبيق واحد كان بيسيب ٦ جلسات شغالة، وزرار الرجوع كان بيرجّع المستخدم جوه.
const sso = require('./sso.cjs');

// كوكيز جلسات داخلية بتاعت التطبيقات نفسها (مش كوكيز الدخول الموحّد)
const APP_COOKIE_NAMES = ['taqum_session', 'wh_s', 'fh_owner_sess', 'acc'];

function sidsFrom(req) {
  const key = process.env.FH_SESSION_KEY || '';
  const out = [];
  if (!key) return out;
  for (const k of sso.APPS) {
    const raw = sso.readCookie(req, sso.cookieName(k));
    const p = raw ? sso.verify(raw, key) : null;
    if (p && p.sid) out.push(p.sid);
  }
  return out;
}

function clearHeaders() {
  const out = sso.APPS.map((k) => sso.clearCookieHeader(k));
  for (const n of APP_COOKIE_NAMES) out.push(n + '=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
  return out;
}

async function revoke(req) {
  const sids = sidsFrom(req);
  let ok = true;
  if (sids.length) {
    try {
      const r = await fetch('http://127.0.0.1:' + (process.env.FH_HUB_PORT || '4600') + '/auth/revoke', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sids }), signal: AbortSignal.timeout(2000),
      });
      ok = r.ok;
    } catch (e) { ok = false; }
  }
  return { sids, revokedOnServer: ok, cookies: clearHeaders() };
}

module.exports = { sidsFrom, clearHeaders, revoke, APP_COOKIE_NAMES };
