// v2.51 — جلسة موحّدة بين التطبيقات (SSO) بدون أي مكتبات خارجية.
// التوقيع: HMAC-SHA256 على الـpayload بمفتاح FH_SESSION_KEY (بيتولد في data/.secrets).
// v3.42 — جلسة منفصلة لكل تطبيق: الكوكي بقى fh_sess_<app> (fh_sess_cashier · fh_sess_owner …).
// السبب: الكوكي مش بتفرّق بالبورت، فكوكي واحدة كانت معناها إن تسجيل دخول في تطبيق بيلغي جلسة التطبيق التاني.
// كل تطبيق بيقرا كوكيه هو بس؛ مفيش تطبيق بيقرا جلسة تطبيق تاني.
const crypto = require('crypto');

const COOKIE = 'fh_sso'; // قديم — للتوافق مع التركيبات القديمة بس
const APPS = ['hub', 'cashier', 'warehouse', 'cost', 'accounts', 'owner', 'taqum'];
function cookieName(appKey) { const k = String(appKey || 'hub'); return 'fh_sess_' + (APPS.indexOf(k) >= 0 ? k : 'hub'); }
const TTL_MS = 8 * 3600 * 1000; // ٨ ساعات — يومية عمل كاملة

const b64u = (buf) => Buffer.from(buf).toString('base64url');
const unb64u = (s) => Buffer.from(s, 'base64url');

function sign(payload, key) {
  const body = b64u(JSON.stringify(payload));
  const mac = crypto.createHmac('sha256', key).update(body).digest('base64url');
  return body + '.' + mac;
}

function verify(token, key) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const [body, mac] = token.split('.');
  const want = crypto.createHmac('sha256', key).update(body).digest('base64url');
  const a = Buffer.from(mac || '');
  const b = Buffer.from(want);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  let p;
  try { p = JSON.parse(unb64u(body).toString('utf8')); } catch { return null; }
  if (!p || !p.exp || Date.now() > p.exp) return null;
  return p;
}

// قراءة الكوكي من هيدر الطلب
function readCookie(req, name = COOKIE) {
  const raw = String(req.headers?.cookie || '');
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

function setCookieHeader(token, maxAgeSec = TTL_MS / 1000, appKey, secure) {
  // v3.53: Secure بيتحط بس لما الاتصال HTTPS فعلاً — على 127.0.0.1 بيكسر الدخول
  return `${cookieName(appKey)}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure ? '; Secure' : ''}`;
}
function clearCookieHeader(appKey) { return `${cookieName(appKey)}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`; }

// إنشاء جلسة لمستخدم: {id, username, role, apps[], branches[], name}
function issue(user, key) {
  const payload = {
    sub: user.id, u: user.username, r: user.role, n: user.name || user.username,
    apps: user.apps || [], br: user.branches || [],
    tv: user.tv || 0,
    exp: Date.now() + TTL_MS, iat: Date.now(),
    // v3.91: رقم جلسة — الهب بيسجّله في auth.db، والخروج بيلغيه على السيرفر
    sid: crypto.randomBytes(18).toString('base64url'),
  };
  return sign(payload, key);
}

// هل المستخدم مسموح له يدخل التطبيق ده؟ (المالك/الإدارة العليا: كل التطبيقات)
function canOpen(session, appKey) {
  if (!session) return false;
  if (session.r === 'owner' || session.r === 'admin' || session.r === 'engineer') return true;
  return Array.isArray(session.apps) && session.apps.includes(appKey);
}

// هل الفرع داخل نطاق المستخدم؟ (الإدارة العليا: كل الفروع)
function inBranch(session, branch) {
  if (!session) return false;
  if (session.r === 'owner' || session.r === 'admin' || session.r === 'engineer') return true;
  if (!branch) return true;
  return Array.isArray(session.br) && session.br.includes(branch);
}

// ميدلوير جاهز للتطبيقات: بيرجع 401 لو مفيش جلسة، و403 لو التطبيق/الفرع مش مسموح
function guard(req, res, key, appKey) {
  const s = verify(readCookie(req, cookieName(appKey)), key);
  if (!s) { res.writeHead(401, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ error: 'login required' })); return null; }
  if (appKey && !canOpen(s, appKey)) {
    // v2.64: المتصفح كان بيشوف JSON إنجليزي جاف. لو الطلب فتح صفحة من المتصفح نرد بصفحة عربية مفهومة،
    // ولو الطلب من الكود (API) نفضل نرد JSON زي الأول.
    const wantsHtml = String((req.headers && req.headers.accept) || '').includes('text/html');
    if (wantsHtml && req.method === 'GET') {
      const host = String((req.headers && req.headers.host) || 'localhost:4600').replace(/:\d+$/, '');
      const home = `http://${host}:4600/`;
      const html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>مش مسموح</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0d1117;color:#e6edf3;font-family:'Segoe UI',Tahoma,Arial,sans-serif}div{max-width:420px;text-align:center;padding:32px;border:1px solid #30363d;border-radius:16px;background:#161b22}h1{font-size:20px;margin:0 0 10px}p{color:#9aa4b2;line-height:1.7;margin:0 0 20px}a{display:inline-block;padding:11px 22px;border-radius:10px;background:#e0a72e;color:#1a1206;font-weight:700;text-decoration:none}</style></head><body><div><h1>الحساب ده مش مسموح له يفتح التطبيق ده</h1><p>حسابك مش مربوط بالتطبيق ده. كلّم المالك أو المهندس لو محتاج صلاحية، أو ارجع للرئيسية وافتح التطبيقات المسموحة لك.</p><a href="${home}">ارجع للرئيسية</a></div></body></html>`;
      res.writeHead(403, { 'content-type': 'text/html; charset=utf-8' });
      res.end(html);
      return null;
    }
    res.writeHead(403, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ error: 'not allowed for this app' })); return null;
  }
  return s;
}

module.exports = { COOKIE, APPS, cookieName, TTL_MS, sign, verify, readCookie, setCookieHeader, clearCookieHeader, issue, canOpen, inBranch, guard };
