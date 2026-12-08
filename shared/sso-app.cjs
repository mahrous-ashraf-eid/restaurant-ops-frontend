// v2.51 — بوابة الجلسة الموحّدة لكل تطبيقات المنظومة.
// كل تطبيق بيحمي مساراته بالكوكي fh_sso: مفيش جلسة → 401، تطبيق مش من حقه → 403، فرع مش من حقه → 403.
// الاتصالات الداخلية بين التطبيقات (مفاتيح الربط العشوائية في data/.secrets) بتعدي بدون جلسة، زي ما كانت.
const sso = require('./sso.cjs');
const fs = require('fs');

// v2.56: لقطة حالة المستخدمين اللي الهب بيكتبها — الإيقاف وسحب الصلاحية بيسري على الجلسات القديمة فورًا
const STATE_FILE = process.env.FH_AUTH_STATE || '';
let stCache = { mtime: 0, data: null };
function authState() {
  if (!STATE_FILE) return null;
  try {
    const st = fs.statSync(STATE_FILE);
    if (stCache.data && stCache.mtime === st.mtimeMs) return stCache.data;
    const data = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    stCache = { mtime: st.mtimeMs, data };
    return data;
  } catch (e) { return null; }
}

// v3.91: حارس الجلسة في الواجهة (bfcache) + نقطة فحص جلسة موحّدة لكل التطبيقات
const path_ = require('path');
const GUARD_PATH = path_.join(__dirname, 'fh-session-guard.js');
function serveGuard(res) {
  try {
    const buf = require('fs').readFileSync(GUARD_PATH);
    res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8', 'cache-control': 'no-store' });
    res.end(buf);
  } catch (e) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); res.end('not found'); }
}
function sendSession(res, s) {
  res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify({ ok: true, user: { username: s && s.u, name: s && s.n, role: s && s.r, apps: (s && s.apps) || [], branches: (s && s.br) || [] } }));
}
// صفحات التطبيق وردود الـAPI ما تتخزنش في المتصفح ولا في الـbfcache
function noStore(res) { try { res.setHeader('Cache-Control', 'no-store'); res.setHeader('Pragma', 'no-cache'); } catch (e) {} }

const SERVICE_KEYS = () => ['FH_SESSION_KEY', 'FH_SHARED_KEY', 'ACC_FEED_KEY', 'FH_FEED_KEY', 'COST_KEY', 'COST_READ_KEY', 'OWNER_API_KEY', 'FH_WAREHOUSE_KEY', 'TEMP_ACCESS_KEY', 'FH_COST_KEY', 'FH_HR_KEY', 'FH_HUB_KEY']
  .map((k) => process.env[k] || '').filter(Boolean);

const EXEMPT_EXACT = new Set([
  '/api/health', '/health', '/api/ready', '/api/login', '/api/logout', '/login',
  '/favicon.ico', '/manifest.webmanifest', '/manifest.json', '/sw.js', '/theme-init.js',
  '/fh-ui.js', '/fh-bridge.js', '/fh-ui.css', '/fh-ui-cash.css', '/fh-ui-hub.css',
  '/logo.jpg', '/logo-night.png', '/logo.png', '/logo-white.png', '/logo-gold.png',
  '/icon-192.png', '/icon-512.png', '/apple-touch-icon.png',
]);
const STATIC_DIR = /^\/(assets|fonts|kit|shared|static|public|img|icons|build|shots|media)\//i;
const STATIC_EXT = /\.(css|js|mjs|png|jpe?g|gif|svg|ico|webp|woff2?|ttf|otf|map|webmanifest|mp3|mp4)$/i;

function isExempt(p, extra) {
  if (extra && extra.some((re) => re.test(p))) return true;
  if (p === '/__fh_login') return true;
  if (EXEMPT_EXACT.has(p)) return true;
  // أول تشغيل وتسجيل الدخول القديم لكل تطبيق — مسموحين بدون جلسة موحّدة (بيطلبوا بيانات التطبيق نفسه)
  if (p === '/api/auth/login' || p === '/api/setup' || p.startsWith('/api/setup/')) return true;
  if (STATIC_DIR.test(p)) return true;
  if (STATIC_EXT.test(p)) return true;
  return false;
}

function serviceCall(req) {
  const h = req.headers || {};
  const given = String(h['x-fh-key'] || h['x-fh-service'] || '');
  const auth = String(h.authorization || '');
  const bearer = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  // v2.60: تطبيق المالك بيقرأ من التكاليف بمفتاح الربط في x-api-key — بنقبله هنا بمفتاح المالك بس، والتكاليف بتتحقق منه تاني بنفسها
  const apiKey = String(h['x-api-key'] || '');
  if (apiKey && process.env.OWNER_API_KEY && apiKey.length === process.env.OWNER_API_KEY.length && require('crypto').timingSafeEqual(Buffer.from(apiKey), Buffer.from(process.env.OWNER_API_KEY))) return true;
  const token = given || bearer;
  if (!token) return false;
  return SERVICE_KEYS().some((k) => k.length === token.length && require('crypto').timingSafeEqual(Buffer.from(k), Buffer.from(token)));
}

function branchOf(req) {
  const h = req.headers || {};
  let b = String(h['x-branch'] || '');
  try { const u = new URL(String(req.url || '/'), 'http://x'); b = u.searchParams.get('branch') || b; } catch (e) {}
  return b;
}

// v3.43: شاشة دخول لكل تطبيق. التطبيق اللي مالوش جلسة بيعرض فورم الدخول بتاعه هو
// (مش بيتبعت لدخول الهب)، والفورم بيتحقق من حساب المنظومة ويسلّم كوكي التطبيق ده بس.
const APP_NAMES = { hub: 'الرئيسية', cashier: 'الكاشير', warehouse: 'المخزن', cost: 'التكاليف', accounts: 'الحسابات', owner: 'المالك', taqum: 'طقم' };
function loginPage(appKey, err) {
  const nm = APP_NAMES[appKey] || '';
  const e = err ? '<div class="err">' + String(err).replace(/[<>&]/g, '') + '</div>' : '';
  return '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>دخول ' + nm + '</title>'
    + '<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f4f6f5;color:#1b2320;font-family:"Segoe UI",Tahoma,Arial,sans-serif}'
    + 'form{width:340px;background:#fff;border:1px solid #dfe5e2;border-radius:18px;padding:26px;box-shadow:0 10px 30px rgba(0,0,0,.06)}'
    + 'h1{font-size:19px;margin:0 0 4px}p{color:#6b7772;font-size:13px;margin:0 0 18px}label{display:block;font-size:12.5px;font-weight:700;margin:12px 0 6px}'
    + 'input{width:100%;box-sizing:border-box;height:42px;border:1px solid #cfd8d4;border-radius:11px;padding:0 12px;font:inherit;background:#fbfcfb}'
    + 'button{width:100%;height:44px;margin-top:18px;border:0;border-radius:12px;background:#1d5c45;color:#fff;font:700 15px inherit;cursor:pointer}'
    + '.err{background:#fdecec;color:#a11;border:1px solid #f5c2c2;border-radius:10px;padding:9px 11px;font-size:12.5px;margin-bottom:6px}'
    + '</style></head><body><form method="post" action="/__fh_login"><h1>دخول ' + nm + '</h1><p>سجّل دخولك بحسابك عشان تفتح التطبيق ده.</p>' + e
    + '<label for="u">اسم المستخدم</label><input id="u" name="username" autocomplete="username" required>'
    + '<label for="p">كلمة السر</label><input id="p" name="password" type="password" autocomplete="current-password" required>'
    + '<button type="submit">دخول</button></form></body></html>';
}
function readBody(req, cb) {
  let b = ''; req.on('data', (c) => { b += c; if (b.length > 4000) req.destroy(); });
  req.on('end', () => cb(b));
}
function handleLogin(req, res, appKey) {
  readBody(req, async (raw) => {
    const q = new URLSearchParams(raw || '');
    const username = String(q.get('username') || '').slice(0, 60);
    const password = String(q.get('password') || '').slice(0, 200);
    const send = (code, html) => { res.writeHead(code, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); res.end(html); };
    try {
      const r = await fetch('http://127.0.0.1:' + (process.env.FH_HUB_PORT || '4600') + '/auth/login', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) return send(401, loginPage(appKey, (j && j.message) || 'اليوزر أو كلمة السر غلط.'));
      // v3.52: حساب لسه ما غيّرش كلمة السر — الهب مش بيسلّم كوكي تطبيق، والمستخدم يغيّرها هناك الأول
      if (j && j.must_change) {
        const h = String((req.headers && req.headers.host) || '127.0.0.1:4600').replace(/:\d+$/, '');
        return send(403, loginPage(appKey, 'لازم تغيّر كلمة السر الأول من صفحة الهب: http://' + h + ':4600/change-password'));
      }
      const want = 'fh_sess_' + appKey + '=';
      const cookie = (r.headers.getSetCookie ? r.headers.getSetCookie() : [r.headers.get('set-cookie') || '']).find((c) => c.startsWith(want));
      if (!cookie) return send(403, loginPage(appKey, 'الحساب ده مش مسموح له يفتح التطبيق ده.'));
      res.writeHead(303, { 'set-cookie': cookie.split(';')[0] + '; Path=/; HttpOnly; SameSite=Lax', location: '/' });
      return res.end();
    } catch (e) { return send(500, loginPage(appKey, 'مش قادر أوصل لخادم الحسابات دلوقتي.')); }
  });
}

function deny(req, res, code, why, appKey) {
  const p = String(req.url || '/').split('?')[0];
  const wantsHtml = String((req.headers || {}).accept || '').includes('text/html') && !p.startsWith('/api/');
  if (wantsHtml && code === 401) {
    res.writeHead(401, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    return res.end(loginPage(appKey, ''));
  }
  if (wantsHtml) {
    const nm = APP_NAMES[appKey] || 'التطبيق';
    res.writeHead(403, { 'content-type': 'text/html; charset=utf-8' });
    return res.end('<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><title>مش مسموح</title><body style="font-family:sans-serif;padding:40px;text-align:center"><h2>الحساب ده مش مسموح له يفتح ' + nm + '</h2><p>كلّم المالك أو المهندس لو محتاج صلاحية.</p></body></html>');
  }
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify({ error: why }));
}

// تحقّق واحد يستخدمه الاثنان
function authorize(req, appKey) {
  if (serviceCall(req)) return { ok: true, service: true };
  // v3.52: مفيش مفتاح جلسة = مفيش دخول. التحقق بمفتاح فاضي معناه أي حد يعمل كوكي موقّع.
  const SKEY = process.env.FH_SESSION_KEY || '';
  // v3.90: مفيش مفتاح جلسة = مفيش دخول (401 زي أي طلب من غير جلسة). 503 كان بيخلّي مسارات مفاتيح الأجهزة
  // (اللي مش محتاجة جلسة أصلًا) ترد 503 بدل 401 النضيف، والسبب لسه مكتوب في الرد.
  if (SKEY.length < 16) return { ok: false, code: 401, why: 'session key not configured' };
  // v3.42: كل تطبيق بيقرا كوكي جلسة نفسه بس (fh_sess_<app>) — مفيش تطبيق بياخد جلسة تطبيق تاني
  const s = sso.verify(sso.readCookie(req, sso.cookieName(appKey)), SKEY);
  if (!s) return { ok: false, code: 401, why: 'login required' };
  const state = authState();
  // v3.91: جلسة ملغاة على السيرفر (خروج) = مفيش جلسة، حتى لو الكوكي لسه في المتصفح
  if (s.sid && state && state.revoked && state.revoked[s.sid]) return { ok: false, code: 401, why: 'session ended' };
  // v2.57: قفل آمن — لو الملف متعرّف ومش مقروء، أو الحساب مش موجود في اللقطة، بنرفض
  if (STATE_FILE && !state) return { ok: false, code: 401, why: 'auth state unavailable' };
  const live = state && state.users && state.users[s.u];
  if (state && !live) return { ok: false, code: 401, why: 'account not found' };
  if (live) {
    if (!live.active) return { ok: false, code: 401, why: 'account suspended' };
    if ((live.tv || 0) !== (s.tv || 0)) return { ok: false, code: 401, why: 'session expired, login again' };
    s.r = live.role || s.r; s.apps = live.apps || []; s.br = live.branches || [];
  }
  if (appKey && !sso.canOpen(s, appKey)) return { ok: false, code: 403, why: 'not allowed for this app' };
  const b = branchOf(req);
  if (b && !sso.inBranch(s, b)) return { ok: false, code: 403, why: 'branch not allowed' };
  return { ok: true, session: s };
}

// للخوادم اللي شغالة على http الأصلي (مخزن، تكاليف، حسابات، مالك)
function wrap(handler, appKey, opts) {
  return async function (req, res) {
    const p = String(req.url || '/').split('?')[0];
    if (p === '/__fh_login') return handleLogin(req, res, appKey);
    if (p === '/fh-session-guard.js') return serveGuard(res);
    if (!STATIC_EXT.test(p) && !STATIC_DIR.test(p)) noStore(res);
    if (!isExempt(p, opts && opts.extraExempt)) {
      const a = authorize(req, appKey);
      if (!a.ok) return deny(req, res, a.code, a.why, appKey);
      req.sso = a.session || null;
      if (p === '/api/session') return sendSession(res, a.session);
    }
    return handler(req, res);
  };
}

// لـ Express (كاشير، طقم)
function middleware(appKey, opts) {
  return function (req, res, next) {
    const p = String(req.path || req.url || '/').split('?')[0];
    if (p === '/__fh_login') return handleLogin(req, res, appKey);
    if (p === '/fh-session-guard.js') return serveGuard(res);
    if (!STATIC_EXT.test(p) && !STATIC_DIR.test(p)) noStore(res);
    if (isExempt(p, opts && opts.extraExempt)) return next();
    const a = authorize(req, appKey);
    if (!a.ok) return deny(req, res, a.code, a.why, appKey);
    req.sso = a.session || null;
    if (p === '/api/session') return sendSession(res, a.session);
    next();
  };
}

// للخوادم اللي مش بتقبل ميدلوير: بترجع true لو الطلب مسموح، وغير كده بترد بنفسها وترجع false
function gate(req, res, appKey) {
  const p = String(req.url || '/').split('?')[0];
  if (p === '/__fh_login') { handleLogin(req, res, appKey); return false; }
  if (p === '/fh-session-guard.js') { serveGuard(res); return false; }
  if (!STATIC_EXT.test(p) && !STATIC_DIR.test(p)) noStore(res);
  if (isExempt(p)) return true;
  const a = authorize(req, appKey);
  if (!a.ok) { deny(req, res, a.code, a.why, appKey); return false; }
  req.sso = a.session || null;
  if (p === '/api/session') { sendSession(res, a.session); return false; }
  return true;
}

module.exports = { wrap, middleware, gate, authorize, isExempt, serviceCall, branchOf, loginPage, handleLogin, sendSession, serveGuard };
