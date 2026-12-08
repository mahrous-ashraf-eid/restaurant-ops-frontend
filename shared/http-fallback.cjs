'use strict';
// v3.81: قاعدة واحدة لتقديم الملفات في السبعة — بدل ما تتكتب سبع مرات وتتنسى في واحد منهم.
//
// المشكلة اللي القاعدة دي بتقفلها: أي تطبيق كان بيرد صفحته (HTML بـ200) على أي مسار،
// فطلب ملف شِل قديم بعد بناء جديد كان بياخد HTML بـ200، المتصفح يفشل في قراءته كـJS،
// والشاشة تفضل بيضا من غير أي سبب ظاهر.
//
// القاعدة: مسار آخره امتداد ملف (فيه نقطة) ومش موجود = 404 JSON.
//          مسار من غير امتداد = صفحة التطبيق (توجيه داخلي طبيعي).

function lastSegment(pathname) {
  const p = String(pathname || '');
  const q = p.indexOf('?');
  const clean = q >= 0 ? p.slice(0, q) : p;
  const i = clean.lastIndexOf('/');
  return clean.slice(i + 1);
}

// true = الطلب ده لملف (ومش موجود، لأن اللي موجود بيتقدّم قبله)
function isMissingFileRequest(pathname) {
  const last = lastSegment(pathname);
  return last.includes('.');
}

// رد 404 JSON — بيشتغل مع سيرفرات express وعن طريق http.createServer الاتنين
function sendFileNotFound(res, app, pathname) {
  const body = JSON.stringify({ error: 'not found', path: String(pathname || ''), app: String(app || '') });
  try {
    if (!res.headersSent) {
      res.writeHead(404, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      });
    }
    res.end(body);
  } catch (e) {
    try { res.end(); } catch (_) { /* الاتصال قفل خلاص */ }
  }
  return false;
}

// القرار النهائي: رد 404 JSON لو طلب ملف ناقص، وtrue لو المفروض يتقدّم صفحة التطبيق
function allowPage(pathname, res, app) {
  if (isMissingFileRequest(pathname)) return sendFileNotFound(res, app, pathname);
  return true;
}

module.exports = { isMissingFileRequest, sendFileNotFound, allowPage, lastSegment };
