'use strict';
const express = require('express');
const BS = require('../../shared/build-stamp.cjs');
const path = require('path');
const BUILD_ID_JSON = (() => { const r = BS.readStamp(path.join(__dirname, 'public')); return { build_id: r.stamp, build_reason: r.reason }; })();

const fb = require('../../shared/http-fallback.cjs');
const hr = require('../../shared/health-ready.cjs');
const { sessionMiddleware } = require('./src/auth');
const { startFlusher, startDailyLaborPush } = require('./src/integration');

const app = express();
// v2.51: بوابة الجلسة الموحّدة
app.use(require('../../shared/sso-app.cjs').middleware('taqum'));
const REAL_RUN = process.env.TAQUM_REAL === '1' || process.env.NODE_ENV === 'production';
const PORT = parseInt(process.env.PORT || '4700', 10);
// production guard: refuses to start with demo or missing secrets (see security/prod-guard.cjs)
require('./security/prod-guard.cjs').guard([{ name: 'QR_SECRET', why: 'signs the attendance QR codes' }, { name: 'FH_KEY', why: 'shared key for the cost feed' }]);

app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(self), microphone=()');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'");
  next();
});
// v3.11: فحص CSRF موحّد — نفس الملف اللي بيستخدمه الكاشير والحسابات والمخزن والتكاليف، بدل نسخة محلية
app.use('/api', require('../../shared/csrf-guard.cjs').guard);
// reject HTML-looking text in any JSON write (stored-XSS guard), except secrets / CSV payloads
const EXEMPT = new Set(['password', 'current', 'next', 'pin', 'csv', 'kiosk_pin']);
const hasHtml = (v, k, d = 0) => {
  if (d > 6) return true;
  if (typeof v === 'string') return !EXEMPT.has(k) && /[<>]/.test(v);
  if (Array.isArray(v)) return v.length > 2000 || v.some((x) => hasHtml(x, k, d + 1));
  if (v && typeof v === 'object') return Object.entries(v).some(([kk, x]) => hasHtml(x, kk, d + 1));
  return false;
};
// simple per-IP rate limit for /api (demo-grade, in memory)
const hits = new Map();
setInterval(() => hits.clear(), 60 * 1000).unref();
app.use('/api', (req, res, next) => {
  // v3.81: فحص الحياة مستثنى من حد الطلبات — اللانشر بيسأل عليه كل شوية،
  // ولما الحد يقع كان بيرجع 429 فيبان التطبيق واقع وهو شغال.
  if (req.path === '/health' || req.path === '/ready' || req.path === '/failures') return next();
  const n = (hits.get(req.ip) || 0) + 1; hits.set(req.ip, n);
  if (n > 600) return res.status(429).json({ error: 'slow_down', message: 'طلبات كتير في وقت قصير، استنى دقيقة وحاول تاني' });
  next();
});
app.use('/api', (req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); }); // personal and payroll data must never sit in a browser or proxy cache
// big JSON answers (employee list, dashboard board, monthly report: 1-2 MB at thousands of employees) are gzipped; small ones are left alone
app.use('/api', (req, res, next) => {
  if (!/\bgzip\b/.test(req.headers['accept-encoding'] || '')) return next();
  const send = res.json.bind(res);
  res.json = (obj) => {
    const body = Buffer.from(JSON.stringify(obj));
    if (body.length < 20000 || res.headersSent) return send(obj);
    require('zlib').gzip(body, { level: 4 }, (err, gz) => {
      if (err) return send(obj);
      res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Content-Encoding', 'gzip'); res.setHeader('Vary', 'Accept-Encoding');
      res.end(gz);
    });
    return res;
  };
  next();
});
app.use(express.json({ limit: '8mb' }));
app.use(express.text({ type: ['text/plain'], limit: '256kb' })); // ADMS devices post text
app.use(sessionMiddleware);
app.use('/api', (req, res, next) => {
  // a database restore posts the app's own backup back; it carries real names/notes that may
  // contain < or > and must not be rejected as user text (it is written straight to the tables,
  // never rendered as HTML without escaping)
  if (req.path === '/backup/restore' || req.path === '/api/backup/restore' || String(req.originalUrl || '').startsWith('/api/backup/restore')) return next();
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.body && typeof req.body === 'object' && hasHtml(req.body, '')) {
    return res.status(400).json({ error: 'bad_text', message: 'النص فيه رموز مش مسموحة (< أو >)، شيلها وحاول تاني' });
  }
  next();
});

app.use('/api/auth', require('./src/auth').router);
app.use('/api/webauthn', require('./src/webauthn').router);
app.use(require('./src/branch-event').router);
app.use('/iclock', require('./src/iclock').router);
app.use('/api', require('./src/feature-flags').gate); // v0.90: ميزة مقفولة = 403 قبل أي صلاحية أو كتابة
app.use('/api', require('./src/routes').router);
app.use(require('./src/payslip-print').router);
app.use('/api', require('./src/import').router);
app.use('/api', require('./src/system').router);
app.use('/api', require('./src/problems').router);
app.use('/api', require('./src/assistant').router);
// v3.81: إشارتين — حياة وجاهزية (shared/health-ready.cjs).
// health: 200 طول ما العملية عايشة، ومفيش أي اعتمادية جواه.
app.get('/api/health', (req, res) => { res.setHeader('cache-control', 'no-store'); res.json(hr.health('taqum', Object.assign({ demo: true }, BUILD_ID_JSON))); });
// ready: تفصيل كل جزء. اللي بيوقف البيع بيتحسب blocking، والباقي بيتعرض بحالته.
app.get('/api/ready', async (req, res) => {
  const checks = [];
  let db = null;
  try { db = require('./src/db').db; checks.push({ name: 'db_open', ok: !!db, detail: db ? 'open' : 'no handle' }); }
  catch (e) { checks.push({ name: 'db_open', ok: false, detail: 'open failed: ' + String((e && e.message) || e).slice(0, 90) }); }
  if (db) {
    try { const row = db.prepare('SELECT 1 AS x').get(); checks.push({ name: 'db_read', ok: !!row && row.x === 1, detail: 'select 1' }); }
    catch (e) { checks.push({ name: 'db_read', ok: false, detail: 'read failed: ' + String((e && e.message) || e).slice(0, 90) }); }
    try {
      // العلامة اللي shared/schema-ready.cjs بيكتبها فعلًا: app_meta(k='schema_ready', v='taqum@<rev>')
      const m = db.prepare("SELECT v FROM app_meta WHERE k='schema_ready'").get();
      const okMark = !!(m && typeof m.v === 'string' && m.v.startsWith('taqum@'));
      checks.push({ name: 'migrations', ok: okMark, detail: m ? ('schema_ready ' + m.v) : 'no schema_ready mark (schema-ready.cjs لم يُشغّل)' });
    } catch (e) { checks.push({ name: 'migrations', ok: false, detail: 'app_meta unreadable: ' + String((e && e.message) || e).slice(0, 90) }); }
    try {
      const t = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE '%outbox%'").all();
      if (!t.length) checks.push({ name: 'outbox', ok: true, critical: false, detail: 'no outbox table in this app' });
      else {
        let pending = null;
        for (const row of t) {
          try { const c = db.prepare('SELECT COUNT(*) c FROM "' + row.name + '" WHERE sent_at IS NULL').get(); if (c && c.c != null) pending = (pending || 0) + c.c; }
          catch (e) { pending = null; break; }
        }
        checks.push({ name: 'outbox', ok: pending === 0, critical: false, detail: pending == null ? 'could not count pending rows' : (pending + ' pending') });
      }
    } catch (e) { checks.push({ name: 'outbox', ok: null, critical: false, detail: 'outbox check failed: ' + String((e && e.message) || e).slice(0, 90) }); }
  }
  // الهب مش شرط للبيع المحلي — بيتعرض بحالته وبيوقف الجاهزية بس لو الكاشير محتاجه
  let hubOk = null, hubDetail = 'hub unreachable';
  try {
    const r = await fetch('http://127.0.0.1:4600/api/health', { signal: AbortSignal.timeout(700) });
    hubOk = r.ok; hubDetail = 'hub ' + r.status;
  } catch (e) { hubOk = false; hubDetail = 'hub unreachable: ' + String((e && e.message) || e).slice(0, 60); }
  checks.push({ name: 'hub', ok: hubOk, critical: false, detail: hubDetail });
  hr.sendReady(res, 'taqum', checks);
});
// v3.68: عقد خدمة — عدّاد الفشل (الهب بيسأل بمفتاح الخدمة)
app.get('/api/failures', (req, res) => {
  const _svcOk = (() => { const s = String(req.headers['x-fh-service'] || ''); const k = String(process.env.FH_SESSION_KEY || ''); try { return !!s && k.length > 0 && s.length === k.length && require('crypto').timingSafeEqual(Buffer.from(s), Buffer.from(k)); } catch (e) { return false; } })();
  if (!_svcOk) return res.status(401).json({ error: 'login required' });
  res.json(require('../../shared/failures.cjs').health(Number(req.query.minutes) || 60));
});
const APP_VERSION = 'v0.96'; // keep in sync with README "الإصدار الحالي"
app.get('/api/version', (req, res) => res.json({ app: 'taqum', version: APP_VERSION, demo: true }));

// gzip static text assets (cached in memory by file mtime), no extra dependency
const zlib = require('zlib'); const fsx = require('fs');
const gzCache = new Map();
app.use((req, res, next) => {
  if (req.method !== 'GET' || !/\.(js|css|html|json|svg)$/.test(req.path) || !/\bgzip\b/.test(req.headers['accept-encoding'] || '')) return next();
  const f = path.join(__dirname, 'public', path.normalize(req.path).replace(/^(\.\.[\/\\])+/, ''));
  if (!f.startsWith(path.join(__dirname, 'public'))) return next();
  fsx.stat(f, (err, st) => {
    if (err || !st.isFile()) return next();
    let c = gzCache.get(f);
    if (!c || c.m !== st.mtimeMs) { c = { m: st.mtimeMs, b: zlib.gzipSync(fsx.readFileSync(f), { level: 9 }) }; gzCache.set(f, c); }
    res.setHeader('Content-Encoding', 'gzip'); res.setHeader('Vary', 'Accept-Encoding');
    res.setHeader('Content-Type', express.static.mime.lookup(f) + (/\.(js|css|html|json|svg)$/.test(f) ? '; charset=utf-8' : ''));
    res.setHeader('Cache-Control', 'public, max-age=3600'); res.setHeader('Content-Length', c.b.length);
    res.end(c.b);
  });
});
// v2.57: مسارات كود السيرفر مايترجعش ليها صفحة التطبيق — 404 صريحة
// v2.hub: ملفين شكل بس من المشترك (نفس باقي التطبيقات)؛ أي مسار تاني في /shared يفضل 404
app.get(['/shared/fh-ui.js', '/shared/fh-ui.css'], (req, res) => res.sendFile(path.join(__dirname, '..', '..', 'shared', path.basename(req.path))));
app.use(['/shared', '/kit'], (req, res) => res.status(404).type('text/plain; charset=utf-8').send('not found'));
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1h', index: 'index.html' }));
app.use(['/api', '/iclock'], (req, res) => res.status(404).json({ error: 'not_found', message: 'العنوان ده مش موجود' })); // an unknown API path is a JSON 404, never the app page
// v3.81: مسار فيه امتداد ملف ومش موجود = 404 JSON، مش صفحة التطبيق بـ200.
// (200 HTML على ملف شِل قديم = المتصفح يفشل في قراءته كـJS والشاشة تفضل بيضا بلا سبب ظاهر)
app.get('*', (req, res) => {
  // القاعدة المشتركة (shared/http-fallback.cjs): ملف ناقص = 404 JSON، غير كده صفحة التطبيق
  if (!fb.allowPage(req.path, res, 'taqum')) return;
  return res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err && (err.type === 'entity.parse.failed' || err.type === 'entity.too.large')) {
    return res.status(err.type === 'entity.too.large' ? 413 : 400).json({ error: 'bad_request', message: 'الطلب مش مفهوم أو كبير زيادة' });
  }
  const m = String((err && err.message) || '');
  if (/cannot be bound|NOT NULL constraint|CHECK constraint|FOREIGN KEY constraint/i.test(m)) return res.status(400).json({ error: 'bad_input', message: 'في بيانات ناقصة أو مش مظبوطة، راجع الحقول وحاول تاني' });
  if (/UNIQUE constraint/i.test(m)) return res.status(409).json({ error: 'duplicate', message: 'ده موجود قبل كده' });
  console.error(err);
  res.status(500).json({ error: 'server_error', message: 'حصل خطأ — جرّب تاني' });
});

const { seedRolePermissions } = require('./src/permissions');
const { seedPayrollSettings } = require('./src/payroll');
seedRolePermissions();
seedPayrollSettings();
// First launch (desktop wrapper): seed the demo dataset so the app opens usable.
if (!REAL_RUN) {
  try {
    const { db: _db } = require('./src/db');
    if (!_db.prepare('SELECT COUNT(*) c FROM branches').get().c) require('./scripts/seed').main().then(() => console.log('demo data seeded'));
  } catch (e) { console.error('seed skipped:', e.message); }
}

// v0.95: الوضع الحقيقي بيرفض يقوم لو لسه فيه بيانات تجريبية في القاعدة
if (REAL_RUN) {
  try {
    const left = require('./src/system').demoTotal();
    if (left > 0) {
      console.error('مرفوض التشغيل في الوضع الحقيقي: فيه ' + left + ' صف بيانات تجريبية في قاعدة البيانات.');
      console.error('امسحها الأول من شاشة النظام («امسح البيانات التجريبية») أو شغّل النسخة التجريبية من غير TAQUM_REAL.');
      process.exit(1);
    }
  } catch (e) {
    console.error('مرفوض التشغيل في الوضع الحقيقي: مش قادر أتأكد من البيانات التجريبية (' + e.message + ').');
    process.exit(1);
  }
}

// Last line of defense: log and stay alive instead of crashing the demo.
process.on('unhandledRejection', (e) => console.error('unhandledRejection:', e));
process.on('uncaughtException', (e) => console.error('uncaughtException:', e));

require('../../shared/schema-ready.cjs').mark(require('./src/db').db, 'taqum', 1); // v2.69: علامة جاهزية بعد كل الترحيلات
// v3.91: مفتاح إرسال طقم للتكاليف لازم يكون نفس المفتاح اللي التكاليف بتقبله من مصدر hr،
// وإلا كل حدث بيرجع 401 ويفضل في الطابور للأبد (وده اللي كان بيخلي نسبة العمالة 0٪).
try {
  const tdb = require('./src/db').db;
  const pushKey = String(process.env.COST_PUSH_KEY || '').trim();
  if (/^[A-Za-z0-9._-]{24,120}$/.test(pushKey)) {
    const cur = tdb.prepare("SELECT id,api_key FROM integration_keys WHERE app='cost' AND direction='out' AND active=1").get();
    if (!cur) tdb.prepare("INSERT INTO integration_keys (app,api_key,direction,target_url) VALUES ('cost',?,'out',?)").run(pushKey, process.env.COST_URL || '');
    else if (cur.api_key !== pushKey) {
      tdb.prepare('UPDATE integration_keys SET api_key=? WHERE id=?').run(pushKey, cur.id);
      const n = tdb.prepare("UPDATE outbound_events SET status='pending', attempts=0, last_error='', next_try_at=NULL WHERE status='failed' AND last_error LIKE 'HTTP 401%'").run();
      console.log('مفتاح التكاليف اتزامن، وأحداث فشلت بـ401 رجعت للطابور: ' + (n.changes || 0));
    }
  }
} catch (e) { console.error('تحذير: مزامنة مفتاح التكاليف فشلت — ' + (e && e.message)); }

const server = app.listen(PORT, () => {
  console.log(`Taqum HR demo server on http://localhost:${PORT} (${APP_VERSION})`);
  startFlusher();
  startDailyLaborPush();
});
// slow-client limits (slowloris)
server.headersTimeout = 15000; server.requestTimeout = 60000; server.keepAliveTimeout = 5000;
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    console.log(`${sig} received — closing gracefully`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref(); // hard cap if a connection hangs
  });
}
