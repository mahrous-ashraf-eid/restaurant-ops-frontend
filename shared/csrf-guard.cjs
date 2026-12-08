'use strict';
// v2.72 — حماية CSRF موحّدة: أي طلب كتابة (غير GET/HEAD/OPTIONS) لازم يكون من نفس الأصل.
// الكوكي SameSite=Lax لوحدها مش كفاية: لحظة ما الكوكي تبقى None (HTTPS/دومين تاني) الباب يفتح.
// الطلبات اللي مش من متصفح (سكربتات، تطبيقات، تكامل داخلي بالمفاتيح) مابتبعتش Origin → بتعدّي زي ما هي.
function guard(req, res, next) {
  const m = String(req.method || '').toUpperCase();
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return next();
  const o = String((req.headers && req.headers.origin) || '');
  if (!o) return next();
  try {
    const host = String((req.headers && req.headers.host) || '');
    if (new URL(o).host === host) return next();
  } catch (e) { /* أصل غير صالح */ }
  if (res.headersSent) return;
  res.writeHead ? null : null;
  if (res.status) { res.status(403).json({ error: 'طلب من موقع تاني — اترفض', code: 'bad_origin' }); return; }
  res.writeHead(403, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify({ error: 'طلب من موقع تاني — اترفض', code: 'bad_origin' }));
}
// للسيرفرات اللي مش express: بترجع true لو الطلب مرفوض (ووقتها الرد اتكتب بالفعل).
function checkWrite(req, res) {
  const m = String(req.method || '').toUpperCase();
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return false;
  const o = String((req.headers && req.headers.origin) || '');
  if (!o) return false;
  try {
    const host = String((req.headers && req.headers.host) || '');
    if (new URL(o).host === host) return false;
  } catch (e) {}
  res.writeHead(403, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify({ error: 'طلب من موقع تاني — اترفض', code: 'bad_origin' }));
  return true;
}
module.exports = { guard, checkWrite };

