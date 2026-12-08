// لوحة نور البحر — شل مشترك (shared/fh-ui) + أرقام حقيقية من التطبيقات.
const http = require('http');
const BS = require('../shared/build-stamp.cjs');
const hr = require('../shared/health-ready.cjs');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const BUILD_ID_JSON = (() => { const r = BS.readStamp(path.join(__dirname, '..', 'kit')); return { build_id: r.stamp, build_reason: r.reason }; })();

const fb = require('../shared/http-fallback.cjs');
const dash = require('./dashboard');
const assistant = require('./assistant');
const cookieSecure = require('../shared/cookie-secure.cjs'); // v3.53: Secure لما HTTPS بس
const auth = require('./auth');
const sso = require('../shared/sso.cjs');
const loginPage = require('./login');
const usersPage = require('./users-page');
const permissionsPage = require('./permissions-page');
const changePwPage = require('./change-pw');
const isEng = (s) => !!s && s.r === 'engineer';
const ROOT = path.resolve(__dirname, '..');
const KIT = path.join(ROOT, 'kit');
const SHARED = path.join(ROOT, 'shared');
// ===== الدخول الموحّد (SSO): الهب هو مزوّد الهوية =====
const AUTH_DB = path.join(ROOT, 'data', 'auth.db');
const SESSION_KEY = process.env.FH_SESSION_KEY || '';
let authDb = null;
try { authDb = auth.openDb(AUTH_DB); } catch (e) { console.log('تحذير: قاعدة المستخدمين مش مفتوحة: ' + e.message); }
if (authDb) auth.writeState(authDb, path.join(ROOT, 'data'));
if (!SESSION_KEY || SESSION_KEY.length < 16) { console.log('FH_SESSION_KEY مش متولّد محليًا — شغّل المشغّل (START-SUITE-WINDOWS.bat / START-SUITE-MAC.command) عشان يتولّد في data/.secrets. السيرفر مش هيقوم.'); process.exit(1); }

const readBody = (req) => new Promise((resolve) => {
  let b = ''; req.on('data', (c) => { b += c; if (b.length > 65536) req.destroy(); });
  req.on('end', () => resolve(b)); req.on('error', () => resolve(''));
});
const sendJson = (res, code, obj, extra) => {
  res.writeHead(code, Object.assign({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }, extra || {}));
  res.end(JSON.stringify(obj));
};
// بعد الدخول: الإدارة العليا على لوحة المركز، والباقي على تطبيقه الوحيد
function homeFor(session) {
  if (!session) return '/login';
  if (session.r === 'owner' || session.r === 'admin' || session.r === 'engineer') return '/';
  const first = (session.apps || [])[0];
  const a = APPS.find((x) => x.key === first);
  return a ? ('http://127.0.0.1:' + a.port + '/') : '/login';
}
const failures = require('../shared/failures.cjs'); // v3.66: عدّاد الفشل الموحّد
const sessionOf = (req) => sso.verify(sso.readCookie(req, sso.cookieName('hub')), SESSION_KEY); // v3.42: جلسة الهب في كوكي fh_sess_hub
const APPS = [
  { key: 'cashier', name: 'الكاشير', port: 4601, icon: 'i-pos' },
  { key: 'warehouse', name: 'المخزن', port: 4602, icon: 'i-box' },
  { key: 'cost', name: 'التكاليف', port: 4603, icon: 'i-cost' },
  { key: 'accounts', name: 'الحسابات', port: 4604, icon: 'i-book' },
  { key: 'taqum', name: 'طاقم', port: 4606, icon: 'i-team' },
  { key: 'owner', name: 'المالك', port: 4605, icon: 'i-chart' },
];
const ICONS = `<svg width="0" height="0" style="position:absolute">
<symbol id="i-home" viewBox="0 0 24 24"><path d="M3 11l9-8 9 8v9a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1z"/></symbol>
<symbol id="i-pos" viewBox="0 0 24 24"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 7h8M8 11h2M12 11h2M16 11h.01M8 15h2M12 15h2M16 15h.01"/></symbol>
<symbol id="i-box" viewBox="0 0 24 24"><path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/></symbol>
<symbol id="i-cost" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M15 9.5c-.6-1-1.6-1.5-3-1.5-1.7 0-3 .8-3 2s1.3 1.8 3 2 3 .8 3 2-1.3 2-3 2c-1.4 0-2.4-.5-3-1.5M12 6v2M12 16v2"/></symbol>
<symbol id="i-book" viewBox="0 0 24 24"><path d="M5 4h11a3 3 0 013 3v13H8a3 3 0 01-3-3z"/><path d="M5 17a3 3 0 013-3h11M9 8h6"/></symbol>
<symbol id="i-team" viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0113 0M16 4.5a3.5 3.5 0 010 7M18 14a6.5 6.5 0 013.5 6"/></symbol>
<symbol id="i-chart" viewBox="0 0 24 24"><path d="M4 20V4M4 20h16M8 16v-5M12 16V8M16 16v-8"/></symbol>
<symbol id="i-warn" viewBox="0 0 24 24"><path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18h.01"/></symbol>
<symbol id="i-dots" viewBox="0 0 24 24"><circle cx="12" cy="5" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="12" cy="19" r="1.4"/></symbol>
<symbol id="i-cal" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></symbol>
<symbol id="i-shop" viewBox="0 0 24 24"><path d="M4 9l1-5h14l1 5M4 9v11h16V9M4 9a3 3 0 006 0 3 3 0 006 0 3 3 0 004 0"/></symbol>
<symbol id="i-filter" viewBox="0 0 24 24"><path d="M3 5h18l-7 8v6l-4 2v-8z"/></symbol>
<symbol id="i-check" viewBox="0 0 24 24"><path d="M4 12l5 5L20 6"/></symbol>
<symbol id="i-clock" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/></symbol>
<symbol id="i-coin" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v10M9.5 9.5h3.2a1.8 1.8 0 010 3.6H9.5"/></symbol>
<symbol id="i-chev" viewBox="0 0 24 24"><path d="M14 6l-6 6 6 6"/></symbol>
<symbol id="i-bell" viewBox="0 0 24 24"><path d="M6 9a6 6 0 1112 0c0 4 1.5 5.5 2 6H4c.5-.5 2-2 2-6z"/><path d="M10 19a2 2 0 004 0"/></symbol>
<symbol id="i-shield" viewBox="0 0 24 24"><path d="M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/></symbol>
<symbol id="i-gear" viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.9l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.9-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.9.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.9 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.9l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.9.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.9-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.9V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"/></symbol>
<symbol id="i-out" viewBox="0 0 24 24"><path d="M15 4h3a2 2 0 012 2v12a2 2 0 01-2 2h-3"/><path d="M10 8l-4 4 4 4M6 12h9"/></symbol>
<symbol id="i-bag" viewBox="0 0 24 24"><path d="M6 8h12l1 12H5z"/><path d="M9 8V6a3 3 0 016 0v2"/></symbol>
</svg>`;

const SIDE = (cur) => `<aside class="side">
  <div class="brand"><img class="fh-logo" src="/kit/logo.png" alt="نور البحر"></div>
  <div class="side-lbl">التطبيقات</div>
  <nav class="nav">
    <a href="/" ${cur === 'hub' ? 'aria-current="page"' : ''}><svg class="i"><use href="#i-home"/></svg><span>الرئيسية</span></a>
    ${APPS.map((a) => `<a href="http://127.0.0.1:${a.port}/" target="_blank" rel="noopener" data-app="${a.key}"><svg class="i"><use href="#${a.icon}"/></svg><span>${a.name}</span><b class="nb" hidden>0</b></a>`).join('')}
  </nav>
  <a class="rail-btn" id="permBtn" href="/permissions" title="الصلاحيات" hidden><svg class="i"><use href="#i-shield"/></svg><span>الصلاحيات</span></a>
  <a class="rail-btn" href="/users" title="الإعدادات والمستخدمون"><svg class="i"><use href="#i-gear"/></svg><span>الإعدادات</span></a>
  <a class="rail-btn" href="/auth/logout" title="خروج"><svg class="i"><use href="#i-out"/></svg><span>خروج</span></a>
  <button class="rail-btn" id="railBtn" type="button" title="طي القائمة"><svg class="i"><use href="#i-chev"/></svg><span>طي القائمة</span></button>
</aside>
<script>fetch('/auth/me').then(function(r){return r.json()}).then(function(j){if(j&&j.user&&j.user.role==='engineer'){var b=document.getElementById('permBtn');if(b)b.hidden=false}}).catch(function(){})</script>`;

const PAGE = `<!doctype html><html lang="ar" dir="rtl" data-mode="light"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>نور البحر · المركز</title>
<link rel="stylesheet" href="/shared/fh-ui.css?v=27">
<style>
/* v2.66: خط Cairo محلي — مفيش أي طلب لـ Google Fonts أو أي CDN. الملف: /kit/fonts/cairo-var.woff2 */
@font-face{font-family:'Cairo';font-style:normal;font-weight:400 800;font-display:swap;src:url('/kit/fonts/cairo-var.woff2') format('woff2')}

/* ===== الفسيفساء — سبك الهب النهائي (اتجاه ج) ===== */
:root{--card2:#F3F6F3;--bd:#DDE6DF;--hero:#0E5A3A}
[data-mode="light"]{--bg:#E8EFE9;--card:#fff;--card2:#F3F6F3;--ink:#12231A;--mu:#5E7064;--g:#0E5A3A;--g2:#DCEBE1;--au:#D9A441;--rd:#C2412D;--rd2:#FBE3DD;--hero:#0E5A3A;--bd:#DDE6DF;--ln:#DDE6DF}
[data-mode="medium"]{--bg:#0d1713;--card:#132019;--card2:#192A21;--ink:#e6f0ea;--mu:#8DA297;--g:#3DB584;--g2:#1B3328;--au:#E3B25A;--rd:#F0715C;--rd2:#3A1D18;--hero:#14683f;--bd:#223329;--ln:#223329}
[data-mode="dark"]{--bg:#080607;--card:#15120D;--card2:#1D1911;--ink:#f2ead8;--mu:#A39A86;--g:#3DB584;--g2:#1E2A1F;--au:#E3B25A;--rd:#F0715C;--rd2:#3A1D18;--hero:#0F6A45;--bd:#2A2418;--ln:#2A2418}
*{box-sizing:border-box}
body{margin:0;font-family:'Cairo',-apple-system,"Segoe UI",Tahoma,Arial,sans-serif;font-size:var(--fh-fs-15);background:var(--bg);color:var(--ink)}
.num,.kpi b,.donut .c b,.toprow .rv{font-family:'IBM Plex Sans Arabic','Cairo',sans-serif;font-weight:700;font-variant-numeric:tabular-nums;direction:ltr}
/* الشريط الجانبي العائم */
.side{position:fixed;inset-inline-start:16px;top:16px;bottom:16px;width:124px;background:var(--card);border:1px solid var(--ln);border-radius:var(--fh-r-card);display:flex;flex-direction:column;align-items:center;gap:6px;padding:14px 8px;box-shadow:var(--fh-shadow);z-index:20;overflow-y:auto;overflow-x:hidden;scrollbar-width:none}.side::-webkit-scrollbar{display:none}
.brand{padding:2px 0 8px}
.brand .fh-logo{width:52px;height:52px;border-radius:var(--fh-r-card);display:block}
.side-lbl{display:none}
.nav{display:flex;flex-direction:column;gap:6px;width:100%;align-items:center}
.nav a{width:74px;height:62px;border-radius:var(--fh-r-card);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;color:var(--mu);text-decoration:none;font-size:var(--fh-fs-13);line-height:1;position:relative}
.nav a span{font-size:var(--fh-fs-13);font-weight:700}
.nav a:hover{background:var(--g2);color:var(--ink)}
.nav a[aria-current="page"]{background:var(--g2);color:var(--g);box-shadow:var(--fh-shadow)}
.nav a[aria-current="page"] span{color:var(--g)}
.nav .nb[hidden]{display:none}
.nav .nb{position:absolute;top:4px;inset-inline-start:6px;min-width:20px;height:20px;border-radius:var(--fh-r-card);background:var(--card2);color:var(--ink);border:1px solid var(--bd);font-size:var(--fh-fs-13);font-weight:700;display:grid;place-items:center;padding:0 5px}
.i{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;flex:none}
.nav a .i{width:24px;height:24px}
.rail-btn{margin-top:auto;width:100%;max-width:106px;min-height:56px;border:1px solid var(--ln);border-radius:var(--fh-r-card);background:transparent;color:var(--mu);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;cursor:pointer;font-family:inherit;padding:6px 2px}
.rail-btn span{font-size:var(--fh-fs-11);font-weight:600;line-height:1.2;text-align:center;display:block;white-space:nowrap}
.rail-btn:hover{background:var(--card2);color:var(--ink)}
.rail-btn .i{width:20px;height:20px}
/* المحتوى */
.main{margin-inline-start:156px;margin-inline-end:0;padding:16px 0 16px 16px;display:flex;flex-direction:column;gap:14px;height:100vh;overflow-x:hidden;overflow-y:auto}
.topbar{display:flex;align-items:center;justify-content:space-between;gap:12px;height:52px;flex:none}
.topbar h1{font-size:var(--fh-fs-20);margin:0;font-weight:800;line-height:1.1}
.topbar h1 small{display:block;font-size:var(--fh-fs-13);color:var(--mu);font-weight:600;margin-top:3px}
.menu-items{display:flex;align-items:center;gap:10px}
.btn{height:40px;padding:0 14px;border-radius:var(--fh-r-card);border:1px solid var(--ln);background:var(--card);color:var(--ink);font:600 14px 'Cairo',sans-serif;cursor:pointer;display:inline-flex;align-items:center;gap:7px}
.btn:hover{border-color:var(--g)}
.kebab{position:relative}
.kebab .pop{display:none;position:absolute;top:46px;inset-inline-end:0;background:var(--card);border:1px solid var(--bd);border-radius:var(--fh-r-card);padding:6px;min-width:180px;box-shadow:var(--fh-shadow);z-index:30}
.kebab.open .pop{display:block}
.kebab .pop a{display:flex;align-items:center;gap:8px;padding:9px 10px;border-radius:var(--fh-r-btn);color:var(--ink);text-decoration:none;font-size:var(--fh-fs-15)}
.kebab .pop a:hover{background:var(--g2)}
/* الشبكة */
.grid{--dn:148px;display:grid;grid-template-columns:540px minmax(0,1fr) minmax(0,1fr);grid-template-rows:minmax(226px,auto) minmax(136px,auto) minmax(136px,auto) minmax(158px,auto);gap:14px;flex:1;min-height:0}
#c-dec{grid-column:1;grid-row:1/-1}
#c-sales{grid-column:2/-1;grid-row:1}
#c-profit{grid-column:2;grid-row:2}
#c-labor{grid-column:3;grid-row:2}
#c-stock{grid-column:2;grid-row:3}
#c-itemcost{grid-column:3;grid-row:3}
#c-top{grid-column:2/-1;grid-row:4}
.card{background:var(--card);border:0;border-radius:var(--fh-r-card);padding:18px 22px;min-width:0;min-height:0;overflow:hidden;display:flex;flex-direction:column;box-shadow:var(--fh-shadow)}
.card.dec{border:1px solid var(--bd);box-shadow:var(--fh-shadow)}
.card.na-tile{background:transparent;border:2px dashed var(--mu);box-shadow:none}
.ch{display:flex;align-items:center;gap:9px;font-size:var(--fh-fs-15);color:var(--mu);margin-bottom:6px;flex:none}
.ch b{font-size:var(--fh-fs-15);color:var(--mu);font-weight:700;white-space:nowrap;flex:none}
.ch .ic{width:30px;height:30px;border-radius:var(--fh-r-btn);background:var(--g2);color:var(--g);display:grid;place-items:center;flex:none}
.ch .ic svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.ch .pill{margin-inline-start:auto;font-size:var(--fh-fs-13);padding:3px 10px;border-radius:var(--fh-r-card);background:var(--g2);color:var(--g);font-weight:700;white-space:nowrap;min-width:0;overflow:hidden;text-overflow:ellipsis;max-width:62%}
.na{font-size:var(--fh-fs-20);font-weight:700;color:var(--mu);opacity:.62}
.na-btn{display:inline-flex;align-items:center;gap:6px;margin-top:10px;padding:8px 16px;border-radius:var(--fh-r-card);background:var(--g);color:#fff;text-decoration:none;font-size:var(--fh-fs-13);font-weight:700}
.na-btn:hover{filter:brightness(1.08)}
.sub{font-size:var(--fh-fs-13);color:var(--mu);margin-top:4px;line-height:1.4}
.card:not(.sales):not(.dec) .sub{white-space:normal;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;line-height:1.45}
.kpi{display:flex;flex-direction:column;gap:2px}
.kpi b{font-size:var(--fh-fs-20);line-height:1.05;color:var(--ink);font-weight:700;margin-top:auto}
.kpi .u{font-size:var(--fh-fs-15);color:var(--mu);font-weight:600;margin-left:10px;margin-right:0;font-family:'Cairo',sans-serif;direction:rtl;display:inline-block;white-space:nowrap}
.kpi .d{font-size:var(--fh-fs-13);color:var(--mu);margin-top:6px;font-weight:600}
/* المبيعات */
.sales{background:var(--hero);border-radius:var(--fh-r-card);color:#fff;box-shadow:var(--fh-shadow);display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,.9fr);gap:20px;align-items:stretch;min-height:0}
.s-main{display:flex;flex-direction:column;align-items:flex-start;min-width:0}
.s-main .ch{margin-bottom:0}
.s-chart{display:flex;flex-direction:column;justify-content:flex-end;min-height:0;padding-top:16px;padding-bottom:2px}
.sales .ch,.sales .ch b,.sales .sub{color:rgba(255,255,255,.8)}
.sales .ch .ic{background:rgba(255,255,255,.16);color:#fff}
.sales .big{font-size:var(--fh-fs-20);line-height:.92;color:#fff;font-weight:700;display:flex;align-items:baseline;gap:10px;margin-top:auto;direction:ltr}
.sales .big .u{font-size:var(--fh-fs-15);font-weight:600;color:rgba(255,255,255,.8);font-family:'Cairo',sans-serif;direction:rtl}
.sales .delta{font-size:var(--fh-fs-13);font-weight:700;padding:3px 10px;border-radius:var(--fh-r-card);background:rgba(255,255,255,.16);color:#fff;align-self:flex-start;margin-top:4px;flex:none}
.bars{flex:1;display:flex;align-items:flex-end;justify-content:center;gap:8px;min-height:70px;margin-top:0;direction:ltr;padding-top:22px}
.bars .brk{flex:none;width:12px}
.bars .col{flex:1 1 0;min-width:0;display:flex;justify-content:center;align-items:flex-end;height:100%}
.bars .b{flex:none;width:100%;max-width:40px;border-radius:var(--fh-r-field);background:rgba(255,255,255,.30);min-height:0;position:relative}
.s-chart{position:relative}
.s-chart .ymax{position:absolute;top:0;inset-inline-start:0;font-size:var(--fh-fs-11);color:rgba(255,255,255,.55);font-weight:600}
.bars .b.peak{background:var(--au)}
.bars .pk{display:none}
.s-chart .pkcap{margin-top:6px;font-size:var(--fh-fs-13);font-weight:700;color:rgba(255,255,255,.75);text-align:center;direction:rtl;min-height:18px;flex:none}
.hours{display:flex;gap:8px;margin-top:4px;direction:ltr;flex:none}
.hours span{flex:1 1 0;min-width:0;text-align:center;font-size:var(--fh-fs-13);color:rgba(255,255,255,.7);direction:ltr}
.hours span.brk{flex:none;width:12px;color:rgba(255,255,255,.5);font-size:var(--fh-fs-11)}
.rest{margin-top:6px;font-size:var(--fh-fs-13);color:var(--mu);font-weight:600}
.spark{width:100%;height:34px;margin:2px 0 0;flex:none}.spark path{fill:none;stroke:var(--ok);stroke-width:2;stroke-linecap:round}
.sales .foot{display:flex;align-items:flex-start;justify-content:flex-start;gap:26px;margin-top:8px;font-size:var(--fh-fs-13);color:rgba(255,255,255,.85);flex:none}
.sales .foot .ft{display:flex;flex-direction:column;gap:1px}
.sales .foot .ft i{font-style:normal;font-size:var(--fh-fs-13);color:rgba(255,255,255,.7);font-weight:600}
.sales .foot .ft b{font-size:var(--fh-fs-15)}
.sales .delta.muted{background:none;padding:0;font-size:var(--fh-fs-13);font-weight:600;color:rgba(255,255,255,.62)}
.sales .foot b{color:#fff;font-weight:700}
/* الأصناف */
.top-wrap{display:grid;grid-template-columns:var(--dn) minmax(0,1fr);gap:20px;align-items:center;flex:1;min-height:0}
.donut{position:relative;display:grid;place-items:center;width:var(--dn);height:var(--dn)}
.donut svg{transform:rotate(-90deg);display:block;width:100%;height:100%}
.donut .c{position:absolute;text-align:center;line-height:1.25}
.donut .c b{display:block;font-size:var(--fh-fs-15);font-weight:700}
.donut .c span{font-size:var(--fh-fs-13);color:var(--mu)}
.toprows{display:grid;grid-template-columns:1fr 1fr;gap:2px 20px;min-width:0}
.toprow{display:flex;align-items:center;gap:8px;padding:4px 6px;border-radius:var(--fh-r-btn);text-decoration:none;color:inherit;font-size:var(--fh-fs-13);min-width:0}
.toprow:hover{background:var(--g2)}
.toprow .dot{width:10px;height:10px;border-radius:var(--fh-r-card);flex:none}
.toprow .nm{flex:1;min-width:0;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;line-height:1.25;font-weight:600;font-size:var(--fh-fs-15);white-space:normal}
.toprow .rv{font-size:var(--fh-fs-15);min-width:0;text-align:left;white-space:nowrap}
.toprow .sh{font-size:var(--fh-fs-13);color:var(--mu);min-width:0;text-align:left;white-space:nowrap}
/* القرارات */
.dec-head{display:flex;align-items:center;gap:10px;margin-bottom:6px}
.dec-head .warn{margin-inline-start:auto;width:34px;height:34px;border-radius:var(--fh-r-field);background:var(--rd2);color:var(--rd);display:grid;place-items:center}
.dec-head .warn svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2}
.dec-head b{font-size:var(--fh-fs-20);font-weight:800}
.dec-head .cnt{min-width:20px;height:20px;border-radius:var(--fh-r-card);background:var(--ink);color:var(--card);font-size:var(--fh-fs-11);font-weight:700;display:grid;place-items:center;padding:0 6px}
.dec-key{font-size:var(--fh-fs-13);color:var(--mu);margin:0 0 10px;display:flex;align-items:center;gap:6px}
.dec-key i{width:9px;height:9px;border-radius:var(--fh-r-card);display:inline-block}
.dec-body{display:flex;flex-direction:column;justify-content:flex-start;flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;gap:16px;padding:6px 0 2px}
.grp{display:flex;flex-direction:column;gap:6px}
.grp-h{display:flex;align-items:center;gap:8px;font-size:var(--fh-fs-13);color:var(--mu);height:30px}
.grp-h .ic{width:28px;height:28px;border-radius:var(--fh-r-btn);background:var(--g2);color:var(--g);display:grid;place-items:center;flex:none}
.grp-h .ic svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.grp-h .nm{font-size:var(--fh-fs-15);font-weight:800;color:var(--ink)}
.grp-h .st{font-size:var(--fh-fs-13);font-weight:600}
.grp-h a{margin-inline-start:auto;color:var(--g);text-decoration:none;font-size:var(--fh-fs-13);font-weight:700;display:inline-flex;align-items:center;gap:3px}
.grp-h a svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2}
.drow{display:flex;align-items:center;gap:10px;min-height:46px;font-size:var(--fh-fs-15);padding:6px 10px;border-radius:var(--fh-r-card);background:var(--card2)}
.drow.urgent{background:var(--rd2)}
.drow .ic{width:28px;height:28px;border-radius:var(--fh-r-card);background:var(--card);color:var(--ink);display:grid;place-items:center;flex:none}
.drow .ic svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8}
.drow .tx{flex:1;min-width:0;white-space:normal;line-height:1.35;font-weight:600;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.drow .act{height:34px;padding:0 14px;border-radius:var(--fh-r-card);border:1px solid var(--bd);background:var(--card);color:var(--ink);font:700 13px 'Cairo',sans-serif;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;white-space:nowrap}
.drow.urgent .act{background:var(--rd);border-color:var(--rd);color:#fff}
.drow{cursor:pointer}
.drow.picked{box-shadow:var(--fh-shadow)}
.dechint{display:flex;align-items:center;justify-content:space-between;gap:10px;height:38px;margin-top:8px;border-top:1px dashed var(--bd);font-size:var(--fh-fs-13);color:var(--mu);flex:none}
.dechint svg{width:15px;height:15px;fill:none;stroke:currentColor;stroke-width:1.8}
.selspace{height:64px;margin-top:10px;border-top:1px dashed var(--bd);display:flex;align-items:center;gap:10px;font-size:var(--fh-fs-13);color:var(--mu)}
.selspace[hidden],.rail-btn[hidden]{display:none!important}
.selspace[hidden]{display:none}
.selspace .sp{margin-inline-start:auto;display:flex;gap:8px}
.selspace button{height:34px;padding:0 14px;border-radius:var(--fh-r-card);border:1px solid var(--bd);background:var(--card);color:var(--ink);font:700 13px 'Cairo',sans-serif;cursor:pointer}
.selspace button.go{background:var(--g);color:#fff;border-color:var(--g)}
.muted{color:var(--mu);font-size:var(--fh-fs-13)}
/* شاشة 1366×768: الشاشة كانت بتعمل scroll والصفحة أطول من الشباك — الصفوف بقت مرنة */
@media(max-height:820px){
  .grid{grid-template-rows:minmax(200px,auto) minmax(124px,auto) minmax(124px,auto) minmax(142px,auto);gap:12px;--dn:96px}
  .donut{width:96px;height:96px}
  .toprow{font-size:var(--fh-fs-13);padding:1px 6px}
  .toprow .nm{font-size:var(--fh-fs-13);-webkit-line-clamp:1}
  .topsub{font-size:var(--fh-fs-13);margin-top:0;line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  #c-top .ch{margin-bottom:2px}
  #c-top .top-wrap{gap:12px}
  #c-top{padding:10px 14px;--dn:76px}
  #c-top .donut{width:76px;height:76px}
  #c-top .donut .c b{font-size:var(--fh-fs-15)}
  #c-top .toprows{grid-template-columns:1fr 1fr 1fr;gap:1px 12px}
  .sales .big{font-size:var(--fh-fs-20)}
  .sales .sub{font-size:var(--fh-fs-13);line-height:1.4}
  .sales .foot{margin-top:2px}
  .sales{padding:14px 18px}
  .kpi b{font-size:var(--fh-fs-20)}
  .card{padding:14px 18px}
  .toprow{padding:3px 6px}
  /* عمود «يحتاج قرارك» هو اللي كان بيحدد طول الشبكة كلها — بيتضغط على الشاشات القصيرة */
  .dec-body{gap:7px;padding:2px 0}
  .grp{gap:2px}
  .grp-h{height:22px;font-size:var(--fh-fs-13)}
  .drow{min-height:31px;font-size:var(--fh-fs-13);padding:2px 10px}
  .dec-head{font-size:var(--fh-fs-15)}
  /* توفير الارتفاع المطلوب عشان آخر كارت (وسطر «باقي الأصناف») يبان كامل من غير قص */
  /* 2026-12-08: مفيش بانر في الهب، فالسطر العلوي بيقف على لاين اللوجو ببادينج من فوق — مش بإزاحة سالبة */
  .main{padding:44px 0 8px 10px;gap:10px}
  .topbar{height:44px}
  .topbar h1{font-size:var(--fh-fs-20)}
  .card{padding:12px 16px}
  .grid{gap:8px;grid-template-rows:minmax(172px,auto) minmax(110px,auto) minmax(110px,auto) minmax(150px,auto);--dn:84px}
  .donut{width:84px;height:84px}
  .donut .c b{font-size:var(--fh-fs-15)}
  .sales .big{font-size:var(--fh-fs-20)}
  .kpi b{font-size:var(--fh-fs-20)}
  .sales{padding:10px 16px}
  /* شريط «نسخة تجريبية» بيتحط فوق الصفحة بيـ44px، وكان بيدفع آخر كارت تحت الشاشة من غير سكرول.
     الحل: الصفحة عمود بارتفاع الشاشة، والشبكة تاخد الباقي بعد الشريط والهيدر. */
  html,body{height:100%;overflow:hidden}
  body{display:flex;flex-direction:column}
  .main{height:auto;flex:1;min-height:0}
  .toprows{grid-template-columns:1fr 1fr;gap:2px 14px}
  .toprow{padding:2px 4px}
  .toprow .nm{font-size:var(--fh-fs-13);-webkit-line-clamp:2}
}
/* الشاشات المتوسطة (821–960px ارتفاع): نفس فكرة التوفير، بدرجة أخف */
@media(min-height:821px) and (max-height:960px){
  html,body{height:100%;overflow:hidden}
  body{display:flex;flex-direction:column}
  .main{height:auto;flex:1;min-height:0;padding:12px 0 10px 12px;gap:12px}
  .topbar{height:46px}
  .card{padding:14px 18px}
  .grid{grid-template-rows:minmax(200px,auto) minmax(126px,auto) minmax(126px,auto) minmax(146px,auto);gap:12px;--dn:110px}
  .donut{width:110px;height:110px}
  .sales .big{font-size:var(--fh-fs-20)}
}
@media(max-width:1300px){
  .side{width:88px;border-radius:var(--fh-r-card)}
  .nav a{width:64px;height:52px}
  .main{margin-inline-start:148px;margin-inline-end:0}
  .grid{grid-template-columns:480px minmax(0,1fr) minmax(0,1fr);grid-template-rows:200px minmax(0,1fr) minmax(0,1fr) 170px}
  .card{padding:14px 20px;border-radius:var(--fh-r-card)}
  .sales .big{font-size:var(--fh-fs-20)}
  /* على الموبايل: الرقم فوق والشارت تحته — الرقم كان بيطلع بره عموده ويمرّ عليه عمود الذروة */
  #c-sales{display:flex;flex-direction:column;gap:10px}
  .s-chart{flex:none;width:100%;height:112px;padding-top:0}
  .bars{padding-top:0;min-height:0}
  .kpi b{font-size:var(--fh-fs-20)}
  .grid{--dn:104px}
  .top-wrap{gap:14px}
  .donut{width:104px;height:104px}
  .donut .c b{font-size:var(--fh-fs-15)}
  .na{font-size:var(--fh-fs-15)}
  .topbar h1{font-size:var(--fh-fs-20)}
  .drow{min-height:44px;height:auto}
}

/* موبايل فقط (حتى 820px): السايد بار شريط سفلي والمحتوى عمود واحد. الديسكتوب ما اتغيرش */
@media(max-width:820px){
  html,body{height:auto;overflow:auto}
  .side{top:auto;bottom:8px;inset-inline:8px;width:auto;height:76px;flex-direction:row;justify-content:flex-start;gap:4px;padding:6px 8px;border-radius:var(--fh-r-card);overflow-x:auto;overflow-y:hidden;z-index:30}
  .brand,.side-lbl,#railBtn{display:none}
  .nav{flex-direction:row;width:auto;gap:4px}
  .nav a{width:62px;height:58px;flex:none;border-radius:var(--fh-r-card)}
  .nav a span{font-size:var(--fh-fs-11)}
  .rail-btn{margin-top:0;width:62px;min-height:58px;flex:none}
  .main{margin-inline-start:0;padding:12px 12px 100px;height:auto;overflow:visible}
  .topbar{height:auto;flex-wrap:wrap;gap:10px}
  .topbar h1{font-size:var(--fh-fs-20)}
  .menu-items{flex-wrap:wrap}
  .grid{display:flex;flex-direction:column;gap:12px;height:auto}
  .grid>*{min-height:150px}
  .card{height:auto}
  /* أسماء الأصناف في «الأكثر مبيعًا» كانت بتتصفّر عرضها على الموبايل */
  .top-wrap{grid-template-columns:1fr;gap:10px}
  .donut{width:126px;height:126px;justify-self:center}
  .toprows{grid-template-columns:1fr;width:100%}
  .toprow .nm{min-width:72px}
}
<style>
/* v3.51: سطر «هب — الاسم» على نفس محور دوائر الترويسة */
#who{position:relative;top:9px;display:inline-block}

.more-tab{display:none}
@media(max-width:820px){
 .side{bottom:0!important;border-radius:var(--fh-r-field)}
 .side .nav{flex:1 1 auto;min-width:0}
 .side .nav a,.side .rail-btn{display:none!important}
 .side .nav a.inbar{display:flex!important;flex:1 1 0;width:auto!important;min-width:0!important;padding:4px 2px!important}
 .side .nav .more-tab{display:flex!important;flex-direction:column;align-items:center;justify-content:center;gap:3px;flex:1 1 0;min-width:0;background:none;border:0;border-radius:var(--fh-r-card);color:var(--mu);font:inherit;cursor:pointer;padding:4px 2px}
 .side .nav .more-tab .i{width:22px;height:22px;stroke:currentColor;fill:none}
 .side .nav .more-tab span{font-size:var(--fh-fs-11)}
 .more-sheet{position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:120;display:flex;align-items:flex-end}
 .more-grid{background:var(--card,#fff);width:100%;border-radius:var(--fh-r-field);padding:18px 14px 26px;display:grid;grid-template-columns:repeat(3,1fr);gap:10px;max-height:70vh;overflow:auto}
 .more-item{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;border:1px solid var(--bd,#dfe7e1);border-radius:var(--fh-r-card);min-height:84px;padding:8px 4px;text-decoration:none;color:var(--ink,#12231A);background:transparent;font:inherit}
 .more-item .i{width:24px;height:24px;stroke:currentColor;fill:none;color:var(--g,#0E5A3A)}
 .more-item span{font-size:var(--fh-fs-13);text-align:center;line-height:1.2}
 .more-item .nb{display:none}
}

@media(max-height:820px){#c-top .toprow .nm{-webkit-line-clamp:1;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}}

/* v3.35: المساعد العائم في لوحة المالك */
#aiF{position:fixed;bottom:16px;left:16px;width:56px;height:56px;border-radius:var(--fh-r-card);border:2px solid var(--hx-bd);
  background:linear-gradient(160deg,#1d5c3f,#0f4a32);color:#f6dc86;font-size:var(--fh-fs-20);line-height:1;cursor:pointer;z-index:60;
  box-shadow:var(--fh-shadow)}
#aiF:active{transform:scale(.96)}
#aiP{position:fixed;bottom:84px;left:16px;width:min(360px,calc(100vw - 28px));max-height:60vh;display:flex;flex-direction:column;
  background:var(--hx-card);color:var(--hx-ink);border:1px solid var(--hx-bd);border-radius:var(--fh-r-card);box-shadow:var(--fh-shadow);z-index:61;overflow:hidden}
#aiP[hidden]{display:none}
#aiP header{display:flex;align-items:center;justify-content:space-between;padding:10px 12px;font-weight:800;border-bottom:1px solid var(--hx-bd)}
#aiX{border:0;background:none;color:inherit;font-size:var(--fh-fs-20);cursor:pointer;line-height:1}
#aiM{padding:10px 12px;overflow:auto;display:flex;flex-direction:column;gap:8px;font-size:var(--fh-fs-15)}
#aiM .m{padding:8px 10px;border-radius:var(--fh-r-field);background:var(--hx-card2,#f3f5f3);white-space:pre-wrap}
#aiM .me{background:#e8efe9;align-self:flex-start}
#aiP form{display:flex;gap:6px;padding:10px 12px;border-top:1px solid var(--hx-bd)}
#aiP input{flex:1;min-width:0;padding:8px 10px;border-radius:var(--fh-r-btn);border:1px solid var(--hx-bd);background:transparent;color:inherit;font:inherit}
#aiP form button{padding:8px 14px;border-radius:var(--fh-r-btn);border:0;background:#176339;color:#fff;font:inherit;cursor:pointer}
@media print{#aiF,#aiP{display:none!important}}
</style><link rel="stylesheet" href="/kit/fh-tokens.css"><style>
/* v-next (Mahrous 11:39): (1) «كل الفروع» والجرس على نفس لاين اللوجو (2) شارة الإشعارات بره الجرس ومش متقصّة */
#demoBar{display:none!important}
.topbar,.topbar .menu-items,.menu-items .kebab{overflow:visible!important}
#bellBtn{overflow:visible!important}
#bellBtn #bellN{top:-7px;inset-inline-start:-7px;z-index:5}
</style><script>/* v-next: صف «كل الفروع» والجرس بيتحاذى على محور لوجو القائمة بالقياس (نفس فكرة v3.51) — مفيش رقم ثابت */
(function(){var n=0;
function go(){try{
 var row=document.querySelector('.topbar .menu-items'), lg=document.querySelector('.fh-logo,.brand-logo,.lgl');
 if(!row||!lg){if(n++<25)setTimeout(go,300);return;}
 var lr=lg.getBoundingClientRect(), rr=row.getBoundingClientRect();
 if(!lr.height||!rr.height){if(n++<25)setTimeout(go,300);return;}
 var d=(lr.top+lr.height/2)-(rr.top+rr.height/2);
 if(getComputedStyle(row).position==='static')row.style.position='relative';
 if(Math.abs(d)>=1){var cur=parseFloat(row.style.top||'0')||0; row.style.top=Math.round(cur+d)+'px'; try{window.dispatchEvent(new Event('resize'))}catch(e){}}
 if(n++<25)setTimeout(go,300);
}catch(e){}}go();})();</script><style>/* v3.93-tokens-all */#fh-fail-chip{font-size:var(--fh-fs-11)!important}#brLbl,#brChipV{font-size:var(--fh-fs-13)}/* v3.93-extra */body{font-size:var(--fh-fs-13)}h1,h2,h3,h4,h5,h6{font-size:var(--fh-fs-15)}small{font-size:var(--fh-fs-11)}button,input,select,textarea{font-family:inherit;font-size:var(--fh-fs-13)}:root{--fh-chip-fs:var(--fh-fs-13);--fh-id-app-fs:var(--fh-fs-13);--fh-id-user-fs:var(--fh-fs-13);--fh-chip-r:var(--fh-r-card);--fh-id-ic-r:var(--fh-r-btn)}button,a[href],select,textarea,[role="button"],[role="tab"],[role="switch"],[role="link"],[role="checkbox"],[tabindex]:not([tabindex="-1"]){min-height:var(--fh-tap)}input:not([type="hidden"]){min-height:var(--fh-tap)}</style></head><body>${ICONS}
<button id="aiF" type="button" aria-label="المساعد" title="المساعد">✦</button>
<div id="aiP" hidden>
  <header><span>✦ مساعد المالك</span><button id="aiX" type="button" aria-label="إغلاق">×</button></header>
  <div id="aiM"></div>
  <form id="aiFm"><input id="aiIn" maxlength="300" placeholder="اسألني عن مبيعات النهاردة أو النواقص…" autocomplete="off"><button type="submit">إرسال</button></form>
</div>
<div class="shell">${SIDE('hub')}
<div class="main">
<header class="topbar">
  <h1><span id="who"></span><small id="sub">المركز · كل الفروع</small></h1>
  <div class="menu-items fh-corner-inline">
    <div class="kebab fh-br" id="brBox"><button class="btn" type="button" id="brBtn" aria-haspopup="true"><svg class="i"><use href="#i-shop"/></svg> <span id="brLbl">كل الفروع</span></button>
      <div class="pop" id="brPop"></div>
    </div>
    <button class="fh-circle fh-bell" type="button" id="bellBtn" aria-label="الإشعارات" title="الإشعارات" style="position:relative"><svg class="i"><use href="#i-bell"/></svg><b id="bellN" hidden style="position:absolute;top:-8px;inset-inline-start:-8px;min-width:17px;height:17px;border-radius:var(--fh-r-card);background:var(--rd);color:#fff;font-size:var(--fh-fs-11);display:grid;place-items:center;padding:0 4px"></b></button>
    <button class="fh-circle mode" type="button" data-fh-mode aria-label="المظهر"></button>
    <button class="fh-circle lang" type="button" data-fh-lang aria-label="اللغة"></button>
    <div class="pop" id="bellPop" style="position:absolute;top:64px;inset-inline-end:16px;min-width:290px;max-width:340px;background:var(--card);border:1px solid var(--bd);border-radius:var(--fh-r-card);padding:8px;box-shadow:var(--fh-shadow);z-index:40;display:none">
      <div style="font-weight:800;font-size:var(--fh-fs-13);color:var(--mu);padding:6px 8px">التنبيهات</div>
      <div id="bellList"></div>
    </div>
  </div>
</header>
<section class="grid">
  <article class="card dec" id="c-dec"></article>
  <article class="card sales" id="c-sales"></article>
  <article class="card" id="c-profit"></article>
  <article class="card" id="c-labor"></article>
  <article class="card" id="c-stock"></article>
  <article class="card" id="c-itemcost"></article>
  <article class="card" id="c-top"></article>
  <article class="card" id="c-rec" style="grid-column:1/-1"></article>
</section>
</div></div>
<script src="/shared/fh-ui.js?v=26" data-fh-app="hub"></script>
<script>
const _q = new URLSearchParams(location.search);
if (_q.get('mode') && window.FHUI) { window.FHUI.setMode(_q.get('mode')); }
const nf = new Intl.NumberFormat('en-EG', { maximumFractionDigits: 0 });
const egp = (n) => nf.format(Math.round(n)) + ' ج.م';
const num = (n) => nf.format(Math.round(n));
function ch(icon, label, pill) {
  return '<div class="ch"><b>' + label + '</b><span class="ic"><svg><use href="#' + icon + '"/></svg></span>' + (pill ? '<span class="pill">' + pill + '</span>' : '') + '</div>';
}
const TONE = [1,.62,.44,.3,.2,.12];
let D = null, FILTER = 'all';

function drawSales(s) {
  const el = document.getElementById('c-sales');
  if (!s || s.error) { el.innerHTML = ch('i-pos', 'إيراد اليوم', 'بدون ضريبة') + '<div class="na">مش قادر أجيب الأرقام دلوقتي</div><div class="sub" style="white-space:normal">الكاشير مش بيرد — حدّث الصفحة بعد شوية</div><a class="na-btn" href="http://127.0.0.1:4601/" target="_blank" rel="noopener">افتح الكاشير</a>'; return; }
  // الرسم على إيراد الساعة من غير ضريبة (net) — نفس أساس الرقم الكبير
  const hrs = (s.byHour || []).slice(0, 10).map((h) => Object.assign({}, h, { v: (h.net !== undefined && h.net !== null) ? Number(h.net) : Number(h.sales) || 0 }));
  const max = Math.max.apply(null, hrs.map((h) => h.v).concat([1]));
  const peakIdx = hrs.reduce((best, h, i) => (h.v > hrs[best].v ? i : best), 0);
  // كل عمود ورقمه في نفس العمود عشان الرقم يقع تحت عموده بالظبط
  let bars = '', labels = '', nCol = 0;
  hrs.forEach((h, i) => {
    const pct = Math.max(6, Math.round((h.v / max) * 100));
    const isPeak = i === peakIdx && h.v > 0;
    if (i && (Number(h.hour) - Number(hrs[i - 1].hour)) > 1) { bars += '<div class="brk"></div>'; labels += '<span class="brk">⁄⁄</span>'; nCol++; }
    bars += '<div class="col"><div class="b' + (isPeak ? ' peak' : '') + '" style="height:' + pct + '%"></div></div>';
    labels += '<span>' + h.hour + '</span>';
    nCol++;
  });
  const colW = nCol * 48;
  // نفس أساس تطبيق التكاليف: إيراد الأصناف من غير رسوم التوصيل، والرسوم في سطر لوحدها
  const itemsS = (s.itemsSales !== undefined && s.itemsSales !== null) ? s.itemsSales : s.sales;
  const feesS = (s.deliveryFees !== undefined && s.deliveryFees !== null) ? Number(s.deliveryFees) || 0 : Math.max(0, (Number(s.sales) || 0) - (Number(itemsS) || 0));
  // الرقم الكبير والرسم والربح كلهم على إيراد من غير ضريبة — الضريبة مش إيراد
  const totalS = (Number(s.sales) || 0);
  const vatS = Number(s.vat) || 0;
  const svcS = Number(s.service) || 0;
  const revS = (s.itemsSales !== undefined && s.itemsSales !== null) ? (itemsS + svcS + feesS) : Math.max(0, totalS - vatS);
  const prevRev = s.prev ? Math.max(0, (Number(s.prev.sales) || 0) - (Number(s.prev.vat) || 0)) : 0;
  const delta = prevRev > 0 ? (function () {
    const d = ((revS - prevRev) / prevRev) * 100;
    return '<span class="delta">' + (d >= 0 ? '▲ ' : '▼ ') + Math.abs(Math.round(d)) + '٪ عن الفترة السابقة</span>';
  })() : '';
  // قاعدة الكود: أي رقم إيراد = من غير ضريبة. الضريبة مكانها واحد بس: التزام على 2201،
  // وبتظهر هنا كسطر منفصل مكتوب عليه إنها مش إيراد. الرسم والرقم الكبير والربح كلهم على الأساس ده.
  const avgItems = s.orders > 0 ? itemsS / s.orders : null;
  el.innerHTML = '<div class="s-main">' + ch('i-pos', 'إيراد اليوم', 'بدون ضريبة') +
    '<div class="big">' + num(revS) + '<span class="u">ج.م</span></div>' + delta +
    '<div class="sub" style="white-space:normal">أصناف <b>' + egp(itemsS) + '</b>' + (svcS > 0 ? ' · خدمة ' + egp(svcS) : '') + (feesS > 0 ? ' · توصيل ' + egp(feesS) : '') + '</div>' +
    (vatS > 0 ? '<div class="sub" style="white-space:normal;opacity:.75">ضريبة محصّلة <b>' + egp(vatS) + '</b> — مش إيراد، مستحقة للمصلحة</div>' : '') +
    '<div class="foot"><span class="ft"><i>الأوردرات</i><b>' + num(s.orders) + '</b></span><span class="ft"><i>متوسط فاتورة الأصناف</i><b>' + (avgItems === null ? '—' : egp(avgItems)) + '</b></span></div></div>' +
    '<div class="s-chart"><div class="bars">' + (bars || '') + '</div><div class="hours">' + labels + '</div>' + (hrs.length && hrs[peakIdx] && hrs[peakIdx].v > 0 ? '<div class="pkcap">الذروة ' + num(hrs[peakIdx].v) + ' · الساعة ' + hrs[peakIdx].hour + '</div>' : '') + '</div>';
}

function drawLabor(c, s) {
  const el = document.getElementById('c-labor');
  const labor = c && !c.error ? c.labor : null;
  const sales = s && !s.error ? s.sales : null;
  const pct7 = c && !c.error && c.laborPct7 !== null && c.laborPct7 !== undefined ? c.laborPct7 * 100 : null;
  // مسار العمالة في التكاليف لسه مش متوحّد مع الشاشة (1.4% مقابل ~22%) — مفيش رقم لحد ما يتوحّد

  if (labor === null || !sales) {
    // مفيش مبيعات النهاردة، بس فيه رقم 7 أيام حقيقي — بنعرضه ببيّلة تغطيته بدل ما نخبّيه
    if (pct7 !== null) {
      const cov = (c.labor7Covered !== null && c.labor7Days) ? Math.round((c.labor7Covered / c.labor7Days) * 100) : null;
      const covTxt = cov === null ? 'التغطية غير معروفة' : ('تغطية ' + cov + '٪ · ' + c.labor7Covered + ' يوم من ' + c.labor7Days);
      el.innerHTML = ch('i-team', 'تكلفة العمالة', 'آخر 7 أيام') +
        '<div class="labor-top"><div class="kpi"><b>' + pct7.toFixed(1) + '٪</b></div><span class="pill">' + covTxt + '</span></div>' +
        '<div class="sub" style="white-space:normal">من إيراد أصناف <b>' + egp(c.revenue7) + '</b> في آخر 7 أيام</div>';
      return;
    }
    const whyL = (c && c.error) ? 'التكاليف مقفولة' : 'مفيش مبيعات متسجلة النهاردة، فنسبة العمالة مش محسوبة';
    el.innerHTML = ch('i-team', 'تكلفة العمالة', 'اليوم') + '<div class="na">غير متاح</div><div class="sub" style="white-space:normal">' + whyL + '</div>';
    return;
  }
  // نسبة العمالة مش حقيقة لو حضور النهاردة مش متسجل لكل الفروع
  const covT = (c && c.laborCoveredToday !== null && c.laborCoveredToday !== undefined) ? Number(c.laborCoveredToday) : null;
  const brT = (c && c.laborBranchesToday) ? Number(c.laborBranchesToday) : null;
  if (covT !== null && brT && covT < brT) {
    el.innerHTML = ch('i-team', 'تكلفة العمالة', 'اليوم') + '<div class="na">غير متاح</div><div class="sub" style="white-space:normal">حضور طاقم النهاردة متسجل في ' + covT + ' من ' + brT + ' فروع — نسبة العمالة مش محسوبة</div>';
    return;
  }
  const pct = sales > 0 ? (labor / sales) * 100 : null;
  // نسبة العمالة أقل من ثلث متوسط آخر 7 أيام = حضور النهاردة ناقص، مش عمالة رخيصة
  if (pct !== null && pct7 !== null && pct7 > 0 && pct < pct7 / 3) {
    el.innerHTML = ch('i-team', 'تكلفة العمالة', 'اليوم') + '<div class="na">غير متاح</div><div class="sub" style="white-space:normal">تكلفة عمالة النهاردة ' + egp(labor) + ' بس (حضور ناقص) مقابل ' + pct7.toFixed(1) + '٪ في آخر 7 أيام — النسبة مش محسوبة</div>';
    return;
  }
  const target = c.benchmark !== null && c.benchmark !== undefined ? c.benchmark : null;
  const deg = pct === null ? 0 : Math.min(100, pct) * 3.6;
  const state = pct === null ? 'المبيعات صفر' : (target === null ? 'الهدف غير متاح' : (pct <= target ? 'في الهدف' : 'فوق الهدف'));
  const ring = '<div class="ring" style="background:conic-gradient(var(--ok) 0 ' + deg + 'deg, var(--g2) ' + deg + 'deg 360deg)"></div>';
  el.innerHTML = ch('i-team', 'تكلفة العمالة', 'اليوم') +
    '<div class="labor-top"><div class="kpi"><b>' + (pct === null ? 'غير متاح' : Math.round(pct) + '٪') + '</b></div>' + ring + '</div>' +
    '<div class="sub">من إيراد أصناف <b>' + egp((s && s.itemsSales !== undefined && s.itemsSales !== null) ? s.itemsSales : sales) + '</b> · <span style="color:' + (pct === null ? 'var(--mu)' : (target === null ? 'var(--mu)' : (pct <= target ? 'var(--ok)' : 'var(--rd)'))) + '">' + state + '</span></div>';
}

function drawProfit(s, c) {
  const el = document.getElementById('c-profit');
  if (!s || s.error) { el.innerHTML = ch('i-coin', 'الربح التقديري', 'قبل مصروفات التشغيل') + '<div class="na">مفيش أرقام — الكاشير مقفول</div><a class="na-btn" href="http://127.0.0.1:4601/" target="_blank" rel="noopener">افتح وردية</a>'; return; }
  // الربح مايتحسبش من بيانات ناقصة: لو التكاليف مش واصلة، الكارت يقول غير متاح بدل هامش وهمي
  if (!c || c.error || c.revenue === 0) {
    el.innerHTML = ch('i-coin', 'الربح التقديري', 'قبل مصروفات التشغيل') + '<div class="na">غير متاح</div><div class="sub" style="white-space:normal">' + (c && c.error ? 'التكاليف مقفولة، فالربح مش محسوب' : 'التكاليف راجعة صفر، فالربح مش محسوب') + '</div>';
    return;
  }
  // قاعدة مكتوبة: رقم العمالة الناقص مايتعرضش كرقم على شاشة المالك (هنا) — بيتعرض «غير متاح» + السبب.
  // شاشة التكاليف (تحليل) بتعرضه بشارة «يوم جاري — الرقم مش نهائي». نفس القاعدة في المكانين.
  const laborKnown = c && !c.error && c.labor !== null && c.labor !== undefined;
  const labor = laborKnown ? c.labor : 0;
  const net = s.gross - labor;
  // المقام = إيراد اليوم من غير ضريبة، نفس أساس كارت المبيعات فوقه (قرار: رقمين على شاشة واحدة مايقسموش على أساسين)
  const baseS = (s.itemsSales !== undefined && s.itemsSales !== null)
    ? (Number(s.itemsSales) + (Number(s.service) || 0) + (Number(s.deliveryFees) || 0))
    : Math.max(0, (Number(s.sales) || 0) - (Number(s.vat) || 0));
  const margin = baseS > 0 ? (net / baseS) * 100 : null;
  const hrs = (s.byHour || []).slice(0, 10);
  let spark = '';
  if (hrs.length > 1) {
    const mx = Math.max.apply(null, hrs.map((h) => h.sales).concat([1]));
    const pts = hrs.map((h, i) => (i * (100 / (hrs.length - 1))).toFixed(1) + ',' + (40 - (h.sales / mx) * 34).toFixed(1)).join(' ');
    spark = '<svg class="spark" viewBox="0 0 100 44" preserveAspectRatio="none"><path d="M' + pts.replace(/ /g, ' L') + '"/></svg>';
  }
  let cmp = 'مفيش مقارنة بأمس';
  if (s.prev && s.prev.gross > 0) {
    const d = ((s.gross - s.prev.gross) / s.prev.gross) * 100;
    cmp = (d >= 0 ? '▲ ' : '▼ ') + Math.abs(Math.round(d)) + '٪ عن أمس';
  }
  // الاسم لازم يوصف اللي اتحسب فعلًا: صافي لو العمالة معروفة، ومجمل لو مش معروفة
  // لو التكلفة ناقصة الرقم ما يظهرش كأنه حقيقة: يتكتب «تقديري» ويهبط لونه، والسبب يبان
  // نفس المصدر اللي المساعد بيقرا منه (noCostRows من الكاشير): رقمين على شاشة واحدة مايختلفوش
  const incomplete = (c.marginReliable === false) || (c.coveragePct !== null && c.coveragePct < 0.995) || (c.unmappedCount || 0) > 0 || (s.noCostRows || 0) > 0;
  const why = (s.noCostRows || 0) > 0 ? ('فيه ' + s.noCostRows + ' صنف اتباع من غير تكلفة مسجّلة') : ((c.unmappedCount || 0) > 0 ? (c.unmappedCount + ' صنف بلا تكلفة مسجلة') : (c.coveragePct !== null && c.coveragePct < 0.995 ? 'تكلفة ' + Math.round((1 - c.coveragePct) * 100) + '٪ من المبيعات مش مسجلة' : 'التكاليف لسه مش كاملة'));
  // قرار ماهروس (8:47 م): الكارت لازم يقول نفس كلام المساعد — رقم على بيانات ناقصة مايتعرضش كرقم
  if (incomplete) {
    el.innerHTML = ch('i-coin', 'الربح التقديري', 'اليوم') +
      '<div class="na">غير متاح بدقة</div>' +
      '<div class="sub" style="white-space:normal">' + why + ' — الهامش مش محسوب من بيانات ناقصة</div>' +
      '<details style="margin-top:6px"><summary style="cursor:pointer;font-size:var(--fh-fs-13);color:var(--mu)">التفاصيل</summary>' +
      '<div class="sub" style="white-space:normal">التقدير المبدئي ' + egp(net) + (margin === null ? '' : ' · هامش ' + margin.toFixed(1) + '٪') +
      ' من ' + egp(baseS) + ((c.coveragePct !== null && c.coveragePct !== undefined) ? ' · تغطية التكلفة ' + Math.round(c.coveragePct * 100) + '٪' : ((s.noCostRows || 0) > 0 ? ' · سطور من غير تكلفة: ' + s.noCostRows : '')) +
      (laborKnown ? '' : ' · من غير العمالة') + '</div></details>';
    return;
  }
  el.innerHTML = ch('i-coin', laborKnown ? 'الربح التقديري' : 'مجمل الربح', 'اليوم') +
    '<div class="kpi"' + (incomplete ? ' style="opacity:.55"' : '') + '><b>' + num(net) + '<span class="u">ج.م</span></b></div>' +
    '<div class="sub" title="' + cmp.replace(/"/g, '') + '">' + (margin === null ? 'الهامش غير متاح' : 'هامش <b>' + margin.toFixed(1) + '٪</b> من إيراد اليوم') + (laborKnown ? '' : ' · من غير العمالة') + (incomplete ? ' · <b style="color:var(--rd)">تقديري</b>: ' + why : '') + '</div>';
}

function drawItemCost(c, s) {
  const el = document.getElementById('c-itemcost');
  el.classList.remove('na-tile');
  // لو التكاليف راجعة بتفصيل أطباق/مستلزمات، الكارت بيتكلم عن الأطباق بس والسطر بيقول المستلزمات لوحدها
  const sp = c && !c.error ? c.split : null;
  if (sp && sp.dish_food_cost_pct !== null && sp.dish_food_cost_pct !== undefined && sp.dish_revenue > 0) {
    el.innerHTML = ch('i-cost', 'نسبة تكلفة الأطباق', 'اليوم') +
      '<div class="num" style="font-size:var(--fh-fs-20)"><span>' + Number(sp.dish_food_cost_pct).toFixed(1) + '٪</span></div>' +
      '<div class="sub" style="white-space:normal">من إيراد الأطباق ' + egp(sp.dish_revenue) +
      ((Number(sp.supplies_revenue) || 0) > 0.5 ? ' · مستلزمات <b>' + Number(sp.supplies_pct).toFixed(1) + '٪</b> من ' + egp(sp.supplies_revenue) : '') + '</div>';
    return;
  }
  const pct = c && !c.error ? c.foodCostPct : null;
  // الأساس لازم يكون مبيعات اليوم نفسها: لو رقم التكاليف لفترة تانية، النسبة ما تظهرش
  const baseS = s ? ((s.itemsSales !== undefined && s.itemsSales !== null) ? s.itemsSales : s.sales) : null;
  // التكلفة الناقصة = النسبة مش حقيقة: تتعرض «غير متاح» + سببها، مش رقم
  const covPct = c ? c.coveragePct : null;
  const unm = (c && c.unmappedCount) || 0;
  if (pct !== null && pct !== undefined && (unm > 0 || (covPct !== null && covPct < 0.995))) {
    const why = unm > 0 ? (unm + ' صنف من غير تكلفة مسجلة') : ('تكلفة ' + Math.round((1 - covPct) * 100) + '٪ من السطور من غير تكلفة');
    el.innerHTML = ch('i-cost', 'نسبة تكلفة الأصناف') + '<div class="na">غير متاح</div><div class="sub" style="white-space:normal">' + why + ' — النسبة مش محسوبة</div>';
    return;
  }
  if (pct !== null && pct !== undefined && c.revenue && baseS !== null && baseS !== undefined && Math.abs(c.revenue - baseS) > Math.max(1, baseS * 0.02)) {
    el.innerHTML = ch('i-cost', 'نسبة تكلفة الأصناف') + '<div class="na">غير متاح</div><div class="sub" style="white-space:normal">مبيعات التكاليف ' + egp(c.revenue) + ' مش مبيعات اليوم ' + egp(baseS) + ' — النسبة مش محسوبة</div>';
    return;
  }
  if (pct === null || pct === undefined || !c.revenue) {
    el.classList.remove('na-tile');
    const whyC = (c && c.revenue === 0) ? 'التكاليف راجعة صفر، فنسبة تكلفة الأصناف مش محسوبة' : 'المخزن مش مربوط بالمبيعات، فنسبة تكلفة الأصناف مش محسوبة';
    el.innerHTML = ch('i-cost', 'نسبة تكلفة الأصناف') + '<div class="na">غير متاح</div><div class="sub" style="white-space:normal">' + whyC + '</div>';
    return;
  }
  // v3.12: لما التفصيل مش راجع من التكاليف، الرقم مختلط (أطباق + مستلزمات) والكارت لازم يقول كده
  el.innerHTML = ch('i-cost', 'نسبة تكلفة الأصناف', 'أطباق ومستلزمات') + '<div class="num" style="font-size:var(--fh-fs-20)"><span>' + pct.toFixed(1) + '٪</span></div><div class="sub">من مبيعات اليوم ' + egp(c.revenue) + '</div>';
}

function drawStock(st) {
  const el = document.getElementById('c-stock');
  if (!st || st.error) { el.innerHTML = ch('i-box', 'أصناف ناقصة') + '<div class="na">غير متاح</div><div class="sub">المخزن مقفول</div>'; return; }
  const n = st.low + st.out;
  el.innerHTML = ch('i-box', 'أصناف ناقصة', 'دلوقتي') +
    '<div class="kpi"><b>' + num(n) + '<span class="u">صنف</span></b></div>' +
    '<div class="sub"><b style="color:var(--rd)">تحتاج طلب شراء</b> · ' + num(st.low) + ' تحت الحد · ' + num(st.out) + ' خلصت</div>';
}

function drawTop(t, s, c) {
  const el = document.getElementById('c-top');
  // v3.12: أساس كارت «الأكثر مبيعًا» = إيراد الأطباق من حساب التكاليف نفسه (نفس رقم كارت نسبة تكلفة الأطباق)،
  // عشان الكارتين ما يقولووش رقمين مختلفين لنفس الحاجة.
  const spT = c && !c.error ? c.split : null;
  if (!t || t.error || !t.items || !t.items.length) {
    // «مش قادر أجيب» ≠ «مفيش»: لو الكاشير مش بيرد نقول كده، مش نقول إن مفيش مبيعات
    const down = !t || !!t.error;
    el.innerHTML = ch('i-bag', 'الأكثر مبيعًا اليوم') + '<div class="na">' + (down ? 'مش قادر أجيب الأرقام دلوقتي' : 'مفيش مبيعات مسجلة') + '</div>' +
      '<div class="sub" style="white-space:normal">' + (down ? 'الكاشير مش بيرد — حدّث الصفحة بعد شوية' : 'لسه مفيش أوردر مدفوع النهاردة') + '</div>';
    return;
  }
  // على الشاشات القصيرة 4 أصناف بدل 6 عشان الكارت يقدر يبان كامل من غير سكرول
  const want = 6; // v3.14: ستة صفوف على الشاشات القصيرة كمان — الصف بقى سطر واحد بدل سطرين
  const items = t.items.slice(0, want);
  const R = 80, C = 2 * Math.PI * R;
  let off = 0, segs = '';
  items.forEach((it, i) => {
    const share = it.share === null ? 0 : it.share;
    const len = C * share;
    segs += '<circle cx="95" cy="95" r="' + R + '" fill="none" stroke="var(--g)" stroke-opacity="' + TONE[i % TONE.length] + '" stroke-width="24" stroke-dasharray="' + len.toFixed(2) + ' ' + (C - len).toFixed(2) + '" stroke-dashoffset="' + (-off).toFixed(2) + '"><title>' + esc(it.name) + ' · ' + Math.round(share * 100) + '٪</title></circle>';
    off += len;
  });
  // الحلقة لازم تجمع للي معروض: باقي الأصناف بتترسم قوس رمادي مكتوب عليه اسمه وقيمته
  const shownSum = items.reduce((a, x) => a + (Number(x.revenue) || 0), 0);
  // الأساس واحد: الحلقة = إيراد الأصناف، والمقاطع + سطر الباقي لازم يساووه بالحرف
  // v3.15: الأساس لازم يكون نفس أساس نسب الصفوف (المحسوبة في dashboard.js من مبيعات الكاشير)،
  // مش رقم حساب التكاليف — التكاليف بتتأخر عن آخر بيعة، فكانت الحلقة تقول 57,990 والصف يقول 38.3٪ من 93,990.
  const totalRev = Math.max(Number(t.total) || 0, shownSum);
  const restSum = Math.max(0, totalRev - shownSum);
  if (restSum > 0.5) {
    const len = C * (restSum / (totalRev || 1));
    segs += '<circle cx="95" cy="95" r="' + R + '" fill="none" stroke="var(--mu)" stroke-opacity=".28" stroke-width="24" stroke-dasharray="' + len.toFixed(2) + ' ' + (C - len).toFixed(2) + '" stroke-dashoffset="' + (-off).toFixed(2) + '"><title>باقي الأصناف · ' + num(restSum) + '</title></circle>';
    off += len;
  }
  let rows = '';
  items.forEach((it, i) => {
    rows += '<a class="toprow" href="' + t.href + '" target="_blank" rel="noopener"><span class="nm">' + esc(it.name) + '</span><span class="dot" style="background:var(--g);opacity:' + TONE[i % TONE.length] + '"></span><span class="rv">' + num(it.revenue) + '</span><span class="sh">' + (it.share === null ? '—' : (it.share * 100).toFixed(1) + '٪') + '</span></a>';
  });
  const hrs = (s && !s.error ? s.byHour : []).slice(0, 10);
  let hb = '', hl = '';
  if (hrs.length) {
    const mx = Math.max.apply(null, hrs.map((h) => h.sales).concat([1]));
    const pk = hrs.reduce((b, h, i) => (h.sales > hrs[b].sales ? i : b), 0);
    hrs.forEach((h, i) => { hb += '<div class="b' + (i === pk ? ' peak' : '') + '" style="height:' + Math.max(8, Math.round((h.sales / mx) * 100)) + '%"></div>'; hl += '<span>' + h.hour + '</span>'; });
  }
  const restRow = restSum > 0.5 ? '<span class="toprow rest-row"><span class="nm">باقي الأصناف</span><span class="dot" style="background:var(--mu);opacity:.35"></span><span class="rv">' + num(restSum) + '</span><span class="sh">' + ((restSum / (totalRev || 1)) * 100).toFixed(1) + '٪</span></span>' : '';
  const totalN = (t.totalItems && t.totalItems > items.length) ? t.totalItems : null;
  const supRev = (spT && Number(spT.supplies_revenue) > 0) ? Number(spT.supplies_revenue) : (Number(t.supplies) || 0);
  const baseSub = 'من إيراد الأصناف بدون مستلزمات ' + num(totalRev) + ' ج.م' + (supRev > 0.5 ? ' · مستلزمات ' + num(supRev) + ' (في كارت الإيراد)' : '');
  el.innerHTML = ch('i-bag', 'الأكثر مبيعًا اليوم', 'أعلى ' + items.length + (totalN ? ' من ' + totalN : '') + ' صنف') +
    '<div class="sub topsub">' + baseSub + '</div>' +
    '<div class="top-wrap"><div class="donut"><svg viewBox="0 0 190 190">' + segs + '</svg><div class="c"><b>' + num(totalRev) + '</b><span>ج.م</span></div></div>' +
    '<div class="toprows">' + rows + restRow + '</div></div>' +

    // سطر «برّه القايمة» اتشال: بقى مكرر — الحلقة بقت على إيراد الأصناف وسطر «باقي الأصناف» هو اللي بيقفل الحساب

    '';
}

// v2.66: أسماء الأصناف جاية من الكاشير وبتتحقن في HTML مباشرة — لازم تتهرّب.
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

function buildDecisions(d) {
  const g = [];
  const s = d.sales, sh = d.shifts, st = d.stock, c = d.cost, ac = d.accounts, tq = d.taqum;
  const ci = [];
  if (sh && !sh.error && sh.open === 0) ci.push({ t: 'مفيش وردية مفتوحة على الكاشير — البيع متوقف', sev: 'u', a: 'افتح وردية', href: 'http://127.0.0.1:4601/' });
  if (s && !s.error && s.noCostRows > 0) ci.push({ t: s.noCostRows + ' سطر متباع من غير تكلفة مسجلة — الربح مش دقيق', sev: 'f', a: 'راجع', href: 'http://127.0.0.1:4603/' });
  if (s && !s.error && s.refunds > 0) ci.push({ t: 'مرتجعات اليوم ' + egp(s.refunds), sev: 'f', a: 'راجع', href: 'http://127.0.0.1:4601/' });
  g.push({ key: 'cashier', name: 'الكاشير', icon: 'i-pos', href: 'http://127.0.0.1:4601/', status: (sh && !sh.error ? sh.open + ' ورديات مفتوحة' : 'غير متاح'), rows: ci });

  const wi = [];
  if (st && !st.error) {
    (st.below || []).forEach((it) => wi.push({ t: it.name + (it.out ? ': خلص من المخزن' : ': الرصيد ' + it.qty + ' من الحد ' + it.min + ' ' + it.unit), sev: it.out ? 'u' : 'f', a: 'اطلب', href: 'http://127.0.0.1:4602/' }));
  }
  g.push({ key: 'warehouse', name: 'المخزن', icon: 'i-box', href: 'http://127.0.0.1:4602/', status: (st && !st.error ? (st.low + st.out) + ' صنف ناقص' : 'غير متاح'), rows: wi });

  const co = [];
  if (c && !c.error) {
    const sales = s && !s.error ? s.sales : 0;
    if (c.labor !== null && sales > 0 && c.benchmark !== null && (c.labor / sales) * 100 > c.benchmark) co.push({ t: 'تكلفة العمالة ' + Math.round((c.labor / sales) * 100) + '٪ فوق الهدف ' + c.benchmark + '٪', sev: 'u', a: 'افتح', href: 'http://127.0.0.1:4603/' });
    if (!c.revenue) co.push({ t: 'التكاليف مش مستلمة مبيعات — نسبة تكلفة الأصناف مش محسوبة', sev: 'f', a: 'اربط', href: 'http://127.0.0.1:4603/' });
  }
  g.push({ key: 'cost', name: 'التكاليف', icon: 'i-cost', href: 'http://127.0.0.1:4603/', status: (c && !c.error ? (co.length ? co.length + ' تنبيه' : 'مفيش تنبيهات') : 'غير متاح'), rows: co });

  const ai = [];
  if (ac && !ac.error && ac.payables > 0) ai.push({ t: 'مستحقات موردين مفتوحة: ' + num(ac.payables), sev: 'u', a: 'ادفع', href: 'http://127.0.0.1:4604/' });
  if (ac && !ac.error && ac.salaries > 0) ai.push({ t: 'مرتبات مستحقة: ' + num(ac.salaries), sev: 'f', a: 'افتح', href: 'http://127.0.0.1:4604/' });
  g.push({ key: 'accounts', name: 'الحسابات', icon: 'i-book', href: 'http://127.0.0.1:4604/', status: (ac && !ac.error ? (ai.length ? ai.length + ' مستحق' : 'مفيش مستحقات') : 'غير متاح'), rows: ai });

  const ti = [];
  if (tq && !tq.error && tq.pendingLeaves > 0) ti.push({ t: 'إجازات تنتظر اعتماد (' + tq.pendingLeaves + ')', sev: 'f', a: 'راجعها', href: 'http://127.0.0.1:4606/' });
  g.push({ key: 'taqum', name: 'طاقم', icon: 'i-team', href: 'http://127.0.0.1:4606/', status: (tq && !tq.error ? (ti.length ? ti.length + ' طلب' : 'مفيش طلبات') : 'غير متاح'), rows: ti });
  return g;
}

function drawDecisions(d) {
  const el = document.getElementById('c-dec');
  const groups = buildDecisions(d);
  const all = [];
  groups.forEach((g) => g.rows.forEach((r) => all.push(r)));
  const urgent = all.filter((r) => r.sev === 'u').length, follow = all.filter((r) => r.sev === 'f').length;
  document.querySelectorAll('.nav a[data-app]').forEach((a) => {
    const g = groups.find((x) => x.key === a.dataset.app);
    const b = a.querySelector('.nb');
    const n = g ? g.rows.length : 0;
    b.hidden = n === 0; b.textContent = n;
  });
  let body = '';
  const calm = groups.filter((g) => !g.rows.length).map((g) => g.name);
  groups.forEach((g) => {
    // الأقسام اللي مفيش فيها بند مابتتعرضش كسطر فاضي — بتتجمّع في سطر واحد تحت
    if (!g.rows.length) return;
    body += '<div class="grp"><div class="grp-h"><span class="ic"><svg><use href="#' + g.icon + '"/></svg></span><span class="nm">' + g.name + '</span><span class="st">' + g.status + '</span>' +
      '<a href="' + g.href + '" target="_blank" rel="noopener">افتح <svg><use href="#i-chev"/></svg></a></div>';
    g.rows.forEach((r) => {
      body += '<div class="drow pickrow' + (r.sev === 'u' ? ' urgent' : '') + '"><span class="ic"><svg><use href="#' + g.icon + '"/></svg></span><span class="tx">' + r.t + '</span>' +
        '<a class="act" href="' + r.href + '" target="_blank" rel="noopener">' + r.a + '</a></div>';
    });
    body += '</div>';
  });
  if (!body) body = '<div class="muted" style="padding:10px 0">مفيش بنود محتاجة قرار دلوقتي.</div>';
  else if (calm.length) body += '<div class="muted" style="padding:6px 2px 0;font-size:var(--fh-fs-13)">مفيش بند محتاج قرار في: ' + calm.join(' · ') + '</div>';
  el.innerHTML = '<div class="dec-head"><span class="cnt">' + all.length + '</span><b>يحتاج قرارك</b><span class="warn"><svg><use href="#i-warn"/></svg></span></div>' +
    '<div class="dec-key"><i style="background:var(--rd)"></i> عاجل ' + urgent + '<i style="background:var(--mu);margin-inline-start:10px"></i> متابعة ' + follow + '</div>' +
    '<div class="dec-body">' + body + '</div>' +
    '<div class="selspace" id="selspace" hidden><span id="selcount">محدد 0</span><span class="sp"><button type="button" id="selclear">إلغاء</button><button type="button" class="go" id="selopen">افتح المحدد</button></span></div>';
  const sp = document.getElementById('selspace');
  const upd = () => {
    const n = el.querySelectorAll('.pickrow.picked').length;
    document.getElementById('selcount').textContent = 'محدد ' + n;
    sp.hidden = n === 0;
  };
  el.querySelectorAll('.pickrow').forEach((row) => row.addEventListener('click', (ev) => {
    if (ev.target.closest('a.act')) return;
    row.classList.toggle('picked'); upd();
  }));
  document.getElementById('selclear').onclick = () => { el.querySelectorAll('.pickrow').forEach((c) => c.classList.remove('picked')); upd(); };
  document.getElementById('selopen').onclick = () => {
    const urls = [];
    el.querySelectorAll('.pickrow.picked').forEach((c) => { const a = c.querySelector('a.act'); if (a) urls.push(a.href); });
    if (!urls.length) return;
    const w = window.open(urls[0], '_blank'); for (let i = 1; i < urls.length; i++) window.open(urls[i], '_blank');
    if (w) w.focus();
  };
  upd();
}

// v3.81: كارت المطابقة — مرسل · مستلم · فرق، بالمبلغ. الفرق غير المفسّر بيقول أسماء الأوردرات وقيمتها.
async function drawRec() {
  const el = document.getElementById('c-rec'); if (!el) return;
  el.innerHTML = '<div class="ch"><b>المطابقة — اللي اتبعت واللي وصل</b></div><div style="color:var(--mu);font-size:var(--fh-fs-13)">بحسب…</div>';
  let j = null;
  try { j = await (await fetch('/api/reconcile' + (BR ? '?branch=' + encodeURIComponent(BR) : ''))).json(); } catch (e) { j = null; }
  if (!j) { el.innerHTML = '<div class="ch"><b>المطابقة — اللي اتبعت واللي وصل</b></div><div style="color:var(--rd);font-size:var(--fh-fs-13)">مش قادر أجيب المطابقة دلوقتي. مفيش رقم بيتعرض بدل رقم مش متأكد منه.</div>'; return; }
  if (j.error) { el.innerHTML = '<div class="ch"><b>المطابقة — اللي اتبعت واللي وصل</b></div><div style="color:var(--rd);font-size:var(--fh-fs-13)">' + j.error + '</div>'; return; }
  const f = (j.flows || []);
  const row = (x) => {
    const st = x.status !== 'ok' ? '<span class="pill" style="background:#fde8e8;color:#a11">مش متاحة</span>' : (x.unexplained ? '<span class="pill" style="background:#fde8e8;color:#a11">فرق غير مفسّر</span>' : '<span class="pill" style="background:#e7f6ec;color:#0a6b2e">مطابق</span>');
    const missing = (x.missing || []).slice(0, 5).map(m => '<div style="font-size:var(--fh-fs-13);color:#a11">' + (m.order_id || m.event_id) + ' · ' + egp(m.amount) + '</div>').join('');
    const mism = (x.mismatched || []).slice(0, 5).map(m => '<div style="font-size:var(--fh-fs-13);color:#a11">' + (m.order_id || m.event_id) + ' · اتبعت ' + egp(m.sent) + ' · وصل ' + egp(m.received) + '</div>').join('');
    return '<tr><td>' + (x.name || x.to) + '</td><td>' + (x.status === 'ok' ? egp(x.sent) : egp(x.sent)) + '</td><td>' + (x.received === null || x.received === undefined ? '—' : egp(x.received)) + '</td><td>' + (x.diff === null || x.diff === undefined ? '—' : egp(x.diff)) + '</td><td>' + st + (x.reason ? '<div style="font-size:var(--fh-fs-13);color:var(--mu)">' + x.reason + '</div>' : '') + missing + mism + '</td></tr>';
  };
  el.innerHTML = '<div class="ch"><b>المطابقة — اللي اتبعت واللي وصل</b><span class="pill">' + (j.from === j.to ? j.from : (j.from + ' → ' + j.to)) + (j.branch ? ' · ' + (FHBranch.names[j.branch] || j.branch) : '') + '</span></div>'
    + '<table style="width:100%;font-size:var(--fh-fs-13);border-collapse:collapse"><tr style="color:var(--mu);text-align:right"><th>المستلم</th><th>مرسل</th><th>مستلم</th><th>فرق</th><th>الحالة</th></tr>'
    + f.map(row).join('') + '</table>'
    + '<div style="font-size:var(--fh-fs-13);color:var(--mu);margin-top:8px">التكاليف بتتقارن بصافي البيع (الأصناف − الخصم)، والحسابات بالإجمالي المدفوع زي الفاتورة. ' + (j.sent_n || 0) + ' حدث · منهم ' + (j.demo_n || 0) + ' ديمو.</div>';
}
async function draw() {
  const r = await fetch('/api/dashboard' + (BR ? '?branch=' + encodeURIComponent(BR) : '')); const d = await r.json();
  D = d;
  drawSales(d.sales); drawLabor(d.cost, d.sales); drawProfit(d.sales, d.cost); drawItemCost(d.cost, d.sales); drawStock(d.stock); drawTop(d.top, d.sales, d.cost); drawDecisions(d);
  drawRec();
  document.getElementById('sub').textContent = 'المركز · ' + new Date().toLocaleDateString('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long' }) ;
}
var BR = '', ALLOWED = [];
(async function(){
  // v3.50: اسم التطبيق ثابت «هب» + اسم المستخدم من الهب
  try {
    var m = await (await fetch('/auth/me')).json();
    ALLOWED = (m.user && m.user.branches) || [];
    if (m.user) { var w = document.getElementById('who'); if (w) w.textContent = 'هب' + (m.user.name ? ' — ' + m.user.name : ''); }
    /* v3.50: نفس محور دوائر الترويسة — بالقياس مش بالتقدير */
    var __tries = 0;
    function alignWhoLoop() {
      __tries++;
      var w = document.getElementById('who'); if (!w) return;
      for (var i = 0; i < 3; i++) {
        var cs = document.querySelectorAll('.fh-corner .fh-circle'); if (!cs.length) return;
        var a = 0, n = 0;
        for (var k = 0; k < cs.length; k++) { var r = cs[k].getBoundingClientRect(); if (!r.height) continue; a += (r.top + r.bottom) / 2; n++; }
        if (!n) return;
        var wr = w.getBoundingClientRect(); if (!wr.height) return;
        var d = (a / n) - (wr.top + wr.bottom) / 2;
        if (Math.abs(d) < 1) return;
        w.style.position = 'relative';
        w.style.top = ((parseFloat(w.style.top || '0') || 0) + d) + 'px';
      }
      if (__tries < 8) setTimeout(alignWhoLoop, 500);
    }
    setTimeout(alignWhoLoop, 600);
  } catch (e) {}
  BR = FHBranch.effective(ALLOWED);
  var list = ALLOWED.length ? ALLOWED.filter(function(b){return FHBranch.names[b]}) : FHBranch.order;
  var box = document.getElementById('brBox'), pop = document.getElementById('brPop'), lbl = document.getElementById('brLbl');
  function paint(){ lbl.textContent = FHBranch.label(BR); pop.innerHTML = (ALLOWED.length ? '' : '<a href="#" data-b=""><svg class="i"><use href="#i-shop"/></svg> كل الفروع</a>') + list.map(function(b){return '<a href="#" data-b="'+b+'"><svg class="i"><use href="#i-shop"/></svg> '+FHBranch.names[b]+'</a>'}).join(''); }
  paint();
  document.getElementById('brBtn').addEventListener('click', function(){ box.classList.toggle('open'); });
  document.addEventListener('click', function(e){ if (!box.contains(e.target)) box.classList.remove('open'); });
  pop.addEventListener('click', function(e){ var a = e.target.closest('a[data-b]'); if (!a) return; e.preventDefault(); FHBranch.set(a.getAttribute('data-b')); BR = FHBranch.effective(ALLOWED); box.classList.remove('open'); paint(); draw(); });
  FHBranch.onChange(function(){ BR = FHBranch.effective(ALLOWED); paint(); draw(); });
  draw(); setInterval(draw, 20000);
})();

// ===== الإشعارات: أرقام حقيقية من نفس داشبورد المركز — مفيش زرار فاضي =====
(function(){
  var bell = document.getElementById('bellBtn'), pop = document.getElementById('bellPop'), list = document.getElementById('bellList'), n = document.getElementById('bellN');
  var last = [];
  function item(txt, href){ return '<a href="'+href+'" style="display:block;padding:9px 10px;border-radius:var(--fh-r-btn);color:var(--ink);text-decoration:none;font-size:var(--fh-fs-13);line-height:1.5">'+txt+'</a>'; }
  async function loadBell(){
    try {
      var r = await fetch('/api/dashboard' + (BR ? '?branch=' + encodeURIComponent(BR) : ''), { headers: { accept: 'application/json' } });
      if (!r.ok) return;
      var d = await r.json(); var out = [];
      var shifts = d.shifts || {};
      if (typeof shifts.open === 'number' && shifts.open > 0) out.push(item('في ' + shifts.open + ' وردية مفتوحة لسه ما اتقفلتش', shifts.href || 'http://127.0.0.1:4601/'));
      var st = d.stock || {};
      if (typeof st.out === 'number' && st.out > 0) out.push(item('في ' + st.out + ' صنف خلص من المخزن', st.href || 'http://127.0.0.1:4602/'));
      if (typeof st.low === 'number' && st.low > 0) out.push(item('في ' + st.low + ' صنف تحت الحد الأدنى', st.href || 'http://127.0.0.1:4602/'));
      var acc = d.accounts || {};
      if (typeof acc.payables === 'number' && acc.payables > 0) out.push(item('مستحقات على المحل: ' + acc.payables.toLocaleString('en-US') + ' ج.م', acc.href || 'http://127.0.0.1:4604/'));
      var tq = d.taqum || {};
      if (typeof tq.pendingLeaves === 'number' && tq.pendingLeaves > 0) out.push(item('في ' + tq.pendingLeaves + ' طلب إجازة مستني موافقة', tq.href || 'http://127.0.0.1:4606/'));
      if (d.sales && d.sales.error) out.push(item('أرقام المبيعات غير متاحة — الكاشير مش متاح دلوقتي', 'http://127.0.0.1:4601/'));
      last = out;
      list.innerHTML = out.length ? out.join('') : '<div style="padding:12px 10px;color:var(--mu);font-size:var(--fh-fs-13)">مفيش تنبيهات دلوقتي — كل حاجة مظبوطة.</div>';
      if (out.length) { n.hidden = false; n.textContent = String(out.length); } else { n.hidden = true; }
      placeBadge();
      if (pop.style.display === 'block') placePop();
    } catch (e) {}
  }
  // v-next (Mahrous 11:39): شارة العدّاد بره زرار الجرس بـ fixed — مش بتتقصّ زي ما كانت
  function placeBadge(){
    try {
      var bb = bell.getBoundingClientRect();
      if (n.parentElement !== document.body) document.body.appendChild(n); // بره أي حاوية بتقص
      n.style.position = 'fixed';
      n.style.insetInlineStart = 'auto';
      n.style.left = 'auto';
      n.style.top = (bb.top - 7) + 'px';
      n.style.right = (window.innerWidth - bb.right - 7) + 'px';
      n.style.zIndex = '1201';
      n.style.pointerEvents = 'none';
    } catch (e) {}
  }
  window.addEventListener('scroll', function(){ placeBadge(); if (pop.style.display === 'block') placePop(); }, true);
  window.addEventListener('resize', function(){ placeBadge(); if (pop.style.display === 'block') placePop(); });
  // v4.2: البانل بيتفك من حاوية المحتوى ويطفو فوق الصفحة تحت زرار الجرس — ميتقصّش وميتحركش مع السكرول
  function placePop(){
    if (pop.parentNode !== document.body) document.body.appendChild(pop);
    pop.style.position = 'fixed';
    pop.style.insetInlineEnd = 'auto';
    pop.style.right = 'auto';
    var r = bell.getBoundingClientRect();
    var w = pop.offsetWidth || 290;
    var h = pop.offsetHeight || 0;
    var top = Math.round(r.bottom + 8);
    var left = Math.round(r.right - w);
    left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
    if (h && top + h > window.innerHeight - 8) top = Math.max(8, window.innerHeight - h - 8);
    pop.style.top = top + 'px';
    pop.style.left = left + 'px';
    pop.style.zIndex = '1200';
  }
  bell.addEventListener('click', function(e){ e.stopPropagation(); var open = pop.style.display !== 'block'; pop.style.display = open ? 'block' : 'none'; if (open) { placePop(); loadBell(); } });
  document.addEventListener('click', function(e){ if (!pop.contains(e.target) && e.target !== bell) pop.style.display = 'none'; });
  window.addEventListener('scroll', function(){ if (pop.style.display === 'block') placePop(); }, true);
  window.addEventListener('resize', function(){ if (pop.style.display === 'block') placePop(); });
  loadBell(); setInterval(loadBell, 20000);
  window.addEventListener('load', placeBadge);
  setTimeout(placeBadge, 400); setTimeout(placeBadge, 1200); setTimeout(placeBadge, 2500);
})();
</script><script>
(function(){
  function go(){
    var side=document.querySelector('.side'); if(!side||side.getAttribute('data-more')) return; side.setAttribute('data-more','1');
    var items=[].slice.call(side.querySelectorAll('.nav a,.rail-btn')).filter(function(a){return a.id!=='railBtn'&&!a.hasAttribute('hidden')});
    items.slice(0,5).forEach(function(a){a.classList.add('inbar')});
    var b=document.createElement('button'); b.type='button'; b.className='more-tab';
    b.innerHTML='<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/></svg><span>المزيد</span>';
    (side.querySelector('.nav')||side).appendChild(b);
    b.addEventListener('click',function(){
      var old=document.getElementById('moreSheet'); if(old){old.remove();return}
      var ov=document.createElement('div'); ov.id='moreSheet'; ov.className='more-sheet';
      var g=document.createElement('div'); g.className='more-grid';
      items.slice(5).forEach(function(a){var c=a.cloneNode(true); c.className='more-item'; g.appendChild(c)});
      ov.appendChild(g);
      ov.addEventListener('click',function(e){if(e.target===ov)ov.remove()});
      document.body.appendChild(ov);
    });
  }
  if(document.readyState!=='loading') go(); else document.addEventListener('DOMContentLoaded',go);
})();

// المساعد العائم — بيقرا من /api/assistant بس
(function(){
  var F=document.getElementById('aiF'), P=document.getElementById('aiP'), M=document.getElementById('aiM'),
      X=document.getElementById('aiX'), FM=document.getElementById('aiFm'), IN=document.getElementById('aiIn');
  if(!F||!P||!M) return;
  var started=false;
  function add(t, me){ var d=document.createElement('div'); d.className='m'+(me?' me':''); d.textContent=t; M.appendChild(d); M.scrollTop=M.scrollHeight; return d; }
  function ask(q){
    if(!q || !q.trim()) return;
    add(q, true); IN.value='';
    var w=add('…');
    fetch('/api/assistant/ask',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({q:q})})
      .then(function(r){return r.json()}).then(function(j){ w.textContent = j && j.answer ? j.answer : 'معلش، مقدرتش أجاوب دلوقتي.'; })
      .catch(function(){ w.textContent='معلش، حصلت مشكلة في الاتصال.'; });
  }
  F.onclick=function(){
    P.hidden=!P.hidden;
    if(!P.hidden && !started){ started=true; add('أنا مساعد لوحة المالك — بجاوب من بيانات اللوحة بس. اسألني عن المبيعات أو الربح أو النواقص أو المستحقات.');
      fetch('/api/assistant/topics').then(function(r){return r.json()}).then(function(j){ (j.topics||[]).forEach(function(t){
        var b=document.createElement('button'); b.type='button'; b.textContent=t.q;
        b.style.cssText='align-self:flex-start;border:1px solid var(--hx-bd);background:transparent;color:inherit;border-radius:var(--fh-r-card);padding:5px 10px;font:inherit;cursor:pointer';
        b.onclick=function(){ ask(t.q); }; M.appendChild(b); }); }); }
  };
  X.onclick=function(){ P.hidden=true; };
  FM.onsubmit=function(e){ e.preventDefault(); ask(IN.value); };
})();
</script><script>fetch('/api/demo').then(function(r){return r.json()}).then(function(j){try{document.cookie='fh_demo='+(j&&j.demo?'1':'0')+';path=/;max-age=31536000;SameSite=Lax'}catch(e){}}).catch(function(){})</script><script>/* v3.51: محاذاة سطر «هب — الاسم» على محور دوائر الترويسة — ستايل مباشر على العنصر */ (function(){var n=0;function go(){var w=document.getElementById('who');var lg=document.querySelector('.fh-logo,.brand-logo,.lgl');if(!w||!lg){if(n++<20)setTimeout(go,400);return;}var lr=lg.getBoundingClientRect();if(!lr.height){if(n++<20)setTimeout(go,400);return;}var wr=w.getBoundingClientRect();var d=lr.top-wr.top;if(Math.abs(d)>=1){w.style.position='relative';w.style.top=((parseFloat(w.style.top||'0')||0)+d)+'px';}if(n++<20)setTimeout(go,400);}go();})();</script><script>/* v3.66: عدّاد الفشل — أي خطأ في السيرفر بيتسجّل وبيظهر هنا، مش بيتبلع بصمت */
(function(){var el=null;function paint(h){var n=(h&&h.count)||0;var un=((h&&h.apps)||[]).filter(function(a){return a.unavailable});if(!el){el=document.createElement('div');el.id='fh-fail-chip';el.style.cssText='position:fixed;inset-inline-start:12px;bottom:12px;z-index:9999;font:12px/1.5 system-ui,sans-serif;padding:6px 10px;border-radius:var(--fh-r-card);box-shadow:var(--fh-shadow)';document.body.appendChild(el);}
if(un.length){el.style.background='#fff3e0';el.style.color='#8a4b00';el.textContent='أخطاء آخر ساعة: '+n+' · مش قادر أجمع: '+un.map(function(a){return a.key+' ('+a.unavailable+')'}).join('، ');}
else if(n){el.style.background='#b3261e';el.style.color='#fff';el.textContent='أخطاء آخر ساعة: '+n+(h.by_code&&h.by_code[0]?(' · '+h.by_code[0].code+' ×'+h.by_code[0].n):'');}
else{el.style.background='#e8f5e9';el.style.color='#1b5e20';el.textContent='مفيش أخطاء مسجّلة آخر ساعة';}
el.title=((h&&h.apps)||[]).map(function(a){return a.key+': '+(a.unavailable?('مش متاح — '+a.unavailable):a.count)}).join(String.fromCharCode(10));}
function tick(){fetch('/api/failures?minutes=60',{credentials:'same-origin'}).then(function(r){return r.json()}).then(paint).catch(function(){if(el){el.style.background='#fff3e0';el.style.color='#8a4b00';el.textContent='عدّاد الفشل مش قادر يقرأ';}});}
setTimeout(tick,900);setInterval(tick,60000);})();
</script></body></html>`;

const TYPES = { '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.ttf': 'font/ttf' };
function serve(res, dir, rel) {
  const f = path.resolve(dir, rel);
  if (!f.startsWith(dir) || !fs.existsSync(f)) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache' });
  return res.end(fs.readFileSync(f));
}
http.createServer(async (req, res) => {
  // v3.88 (أمان): CSP أساسي على صفحات الهب — object-src/base-uri/frame-ancestors مقفولين.
  // v3.90 (أمان): script-src بقى بـnonce لكل طلب، ومفيش 'unsafe-inline' خالص. الوسوم الـ13
  // اللي جوّا القوالب بتاخد nonce وقت الإرسال (مفيش onclick/onchange جوّا HTML — اللي في الملفات
  // دي إسنادات في JS زي el.onclick=fn، ودي مش محتاجة 'unsafe-inline').
  res.__fhNonce = crypto.randomBytes(18).toString('base64');
  {
    const _whCsp = res.writeHead.bind(res), _endCsp = res.end.bind(res);
    let _html = false;
    res.writeHead = function (code, ...a) {
      const h = a.find((x) => x && typeof x === 'object' && !Array.isArray(x));
      if (h) {
        const ct = String(h['content-type'] || h['Content-Type'] || '');
        _html = /text\/html/i.test(ct);
        if (_html && !h['content-security-policy']) {
          h['content-security-policy'] = "default-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'nonce-" + res.__fhNonce + "'";
        }
      }
      return _whCsp(code, ...a);
    };
    res.end = function (chunk, ...r) {
      if (_html && (typeof chunk === 'string' || Buffer.isBuffer(chunk))) {
        chunk = String(chunk).replace(/<script(?![^>]*\bsrc=)(?![^>]*\bnonce=)/gi, '<script nonce="' + res.__fhNonce + '"');
        try { if (res.getHeader('content-length') != null) res.setHeader('content-length', Buffer.byteLength(chunk)); } catch (e) {}
      }
      return _endCsp(chunk, ...r);
    };
  }
  // v2.61: الروابط بين التطبيقات كانت مكتوبة على 127.0.0.1 — لو المستخدم فاتح الهب على localhost الكوكي مش بتروح معاها
  // فكل تطبيق كان يطلب يوزر وباسورد. دلوقتي الروابط بتتبدّل لنفس العنوان اللي المستخدم فاتح بيه الهب.
  {
    const hostName = String(req.headers.host || '').replace(/:\d+$/, '').replace(/[^a-zA-Z0-9.\-\[\]:]/g, '');
    if (hostName && hostName !== '127.0.0.1') {
      const _end = res.end.bind(res), _wh = res.writeHead.bind(res);
      let _txt = false;
      res.writeHead = function (code, ...a) {
        const h = a.find((x) => x && typeof x === 'object' && !Array.isArray(x)) || {};
        const ct = String(h['content-type'] || h['Content-Type'] || '');
        _txt = /text\/html|json|javascript/i.test(ct);
        if (h.location && typeof h.location === 'string') h.location = h.location.split('http://127.0.0.1:').join('http://' + hostName + ':');
        return _wh(code, ...a);
      };
      res.end = function (chunk, ...r) {
        if (_txt && (typeof chunk === 'string' || Buffer.isBuffer(chunk))) chunk = String(chunk).split('http://127.0.0.1:').join('http://' + hostName + ':');
        return _end(chunk, ...r);
      };
    }
  }
  const u = req.url.split('?')[0];
  // v3.54: فحص حياة مفتوح للجميع (بيدق من اللانشر) — مش بيانات
  if (u === '/api/health' || u === '/api/health/') return sendJson(res, 200, Object.assign({ ok: true, app: 'hub', ts: new Date().toISOString() }, BUILD_ID_JSON));
  // v3.81: المتصفح بيطلب /favicon.ico لوحده — 204 صريحة أحسن من 404 بتخلي أي فحص شبكة يبان فيه عيب
  if (u === '/favicon.ico') { res.writeHead(204, { 'cache-control': 'public, max-age=86400' }); return res.end(); }
  // v3.81: جاهزية بتفصيل — مش رقم واحد. health فوق = حياة بس.
  if (u === '/api/ready' || u === '/api/ready/') {
    const checks = [];
    try { const r = authDb ? authDb.prepare('SELECT 1 AS x').get() : null; checks.push({ name: 'users_db', ok: !!r && r.x === 1, detail: r ? 'read ok' : 'قاعدة المستخدمين مش مفتوحة' }); }
    catch (e) { checks.push({ name: 'users_db', ok: false, detail: String(e && e.message || e).slice(0, 90) }); }
    checks.push({ name: 'migrations', ok: true, critical: false, detail: 'hub مفيش عنده جدول ترحيلات (مش بيستخدم قاعدة تطبيق)' });
    const body = hr.ready('hub', checks);
    return sendJson(res, body.ok ? 200 : 503, body);
  }
  const qs = new URLSearchParams((req.url.split('?')[1] || ''));
  // اسم المستخدم من كوكي الهب — للسجل بس (مش للتحقق)
  const s0u = (r0) => { try { const raw = sso.readCookie(r0, sso.cookieName('hub')); const p0 = raw ? sso.verify(raw, SESSION_KEY) : null; return p0 ? p0.u : ''; } catch (e) { return ''; } };

  // ===== الدخول الموحّد =====
  if (u === '/login') {
    // v2.64: داخل بالفعل وبس بيتحوّل لتطبيق مش مسموح له؟ منعرضش فورم دخول تاني — صفحة عربية توضّح السبب.
    const sessNow = sessionOf(req);
    const nextUrl = qs.get('next') || '';
    if (sessNow && nextUrl) {
      const pm = /:(\d{4,5})\b/.exec(nextUrl);
      const appNow = pm ? APPS.find((x) => String(x.port) === pm[1]) : null;
      if (appNow && !sso.canOpen(sessNow, appNow.key)) {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        return res.end(loginPage.denied({ appName: appNow.name, userName: sessNow.n || '' }));
      }
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    const modeQ = qs.get('mode') || '';
    const mode = ['light', 'medium', 'dark'].includes(modeQ) ? modeQ : 'dark';
    return res.end(loginPage({ mode, error: qs.get('e') || '', next: qs.get('next') || '' }));
  }
  if (u === '/auth/login' && req.method === 'POST') {
    if (!authDb) return sendJson(res, 503, { ok: false, message: 'قاعدة المستخدمين مش جاهزة.' });
    let body = {};
    try { body = JSON.parse((await readBody(req)) || '{}'); } catch (e) { return sendJson(res, 400, { ok: false, message: 'طلب غير سليم.' }); }
    const ip = (req.socket && req.socket.remoteAddress) || 'local';
    const r = auth.login(authDb, body.username, body.password, ip);
    if (!r.ok) {
      const msg = r.status === 429 ? 'محاولات كتير — استنى دقيقة وجرّب تاني.'
        : r.status === 423 ? 'الحساب مقفول مؤقتاً بعد محاولات غلط — استنى ربع ساعة أو كلّم الإدارة.'
        : 'اليوزر أو كلمة السر غلط.';
      return sendJson(res, r.status, { ok: false, message: msg });
    }
    const token = sso.issue(r.user, SESSION_KEY);
    const session = sso.verify(token, SESSION_KEY);
    // v3.91: تسجيل رقم الجلسة — الخروج بيلغيه هنا على السيرفر
    try { auth.registerSession(authDb, session.sid, r.user.username, sso.TTL_MS, 'hub', ip); } catch (e) {}
    // v3.52: حساب لسه ما غيّرش كلمة السر (اتولد محليًا) بياخد جلسة الهب بس، ومفيش كوكي تطبيقات
    // لحد ما يغيّرها من /change-password — عشان كلمة السر المطبوعة أول تشغيل ما تفضلش شغالة.
    if (r.user.must_change_password) {
      return sendJson(res, 200, { ok: true, user: r.user, must_change: true, redirect: '/change-password' }, { 'set-cookie': [sso.setCookieHeader(token, undefined, 'hub', cookieSecure.secureFor(req))] });
    }
    const keys = sso.APPS.filter((k) => k === 'hub' || sso.canOpen(session, k));
    return sendJson(res, 200, { ok: true, user: r.user, redirect: homeFor(session) }, { 'set-cookie': keys.map((k) => sso.setCookieHeader(token, undefined, k, cookieSecure.secureFor(req))) });
  }
  // v3.52: تغيير كلمة السر — إجباري بعد أول دخول للحسابات اللي اتولدت محليًا، ومتاح لأي حساب بعد كده
  if (u === '/change-password') {
    const s0 = sessionOf(req);
    if (!s0) { res.writeHead(302, { location: '/login' }); return res.end(); }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    return res.end(changePwPage({ userName: s0.n || s0.u || '', mode: qs.get('mode') || 'dark', error: qs.get('e') || '' }));
  }
  if (u === '/auth/change-password' && req.method === 'POST') {
    const s0 = sessionOf(req);
    if (!s0) return sendJson(res, 401, { ok: false, error: 'login required' });
    if (!authDb) return sendJson(res, 503, { ok: false, error: 'no db' });
    let body = {};
    try { body = JSON.parse((await readBody(req)) || '{}'); } catch (e) { return sendJson(res, 400, { ok: false, error: 'bad json' }); }
    const row = authDb.prepare('SELECT * FROM users WHERE username = ?').get(String(s0.u || ''));
    if (!row || !row.is_active) return sendJson(res, 401, { ok: false, error: 'account not found' });
    if (!auth.verifyPassword(String(body.current || ''), row.password_hash)) return sendJson(res, 400, { ok: false, error: 'كلمة السر الحالية غلط' });
    const next = String(body.next || '');
    if (next.length < 10) return sendJson(res, 400, { ok: false, error: 'كلمة السر الجديدة 10 حروف على الأقل' });
    if (next === String(body.current || '')) return sendJson(res, 400, { ok: false, error: 'كلمة السر الجديدة لازم تختلف عن القديمة' });
    const r = auth.updateUser(authDb, row.id, { password: next, must_change: 0 }, { allowEngineer: true });
    if (!r.ok) return sendJson(res, 400, r);
    auth.writeState(authDb, path.join(ROOT, 'data'));
    try { authDb.prepare('INSERT INTO auth_log (username, event, detail) VALUES (?,?,?)').run(row.username, 'password_change', ''); } catch (e) {}
    const fresh = auth.publicUser(authDb.prepare('SELECT * FROM users WHERE id = ?').get(row.id));
    const token2 = sso.issue(fresh, SESSION_KEY);
    const sess2 = sso.verify(token2, SESSION_KEY);
    try { auth.registerSession(authDb, sess2.sid, fresh.username, sso.TTL_MS, 'hub', (req.socket && req.socket.remoteAddress) || ''); } catch (e) {}
    const keys2 = sso.APPS.filter((k) => k === 'hub' || sso.canOpen(sess2, k));
    return sendJson(res, 200, { ok: true, redirect: homeFor(sess2) }, { 'set-cookie': keys2.map((k) => sso.setCookieHeader(token2, undefined, k, cookieSecure.secureFor(req))) });
  }
  if (u === '/auth/me') {
    const s = sessionOf(req);
    if (!s) return sendJson(res, 401, { ok: false, error: 'login required' });
    return sendJson(res, 200, { ok: true, user: { id: s.sub, username: s.u, name: s.n, role: s.r, apps: s.apps || [], branches: s.br || [] }, home: homeFor(s) });
  }
  // v3.91: الخروج بقى إلغاء جلسة على السيرفر + مسح كل كوكيز المنظومة (مش الهب بس).
  // قبل كده كان بيمسح كوكيز الدخول الموحّد وبس، فجلسات التطبيقات التانية وملفات
  // الجلسات الداخلية (taqum_session / wh_s / fh_owner_sess / acc) كانت بتفضل شغالة.
  if (u === '/auth/logout') {
    const sids = [];
    for (const k of sso.APPS) {
      const raw = sso.readCookie(req, sso.cookieName(k));
      const p0 = raw ? sso.verify(raw, SESSION_KEY) : null;
      if (p0 && p0.sid) sids.push(p0.sid);
    }
    let revoked = 0;
    for (const sid of sids) { try { revoked += auth.revokeSession(authDb, sid); } catch (e) {} }
    try { auth.writeState(authDb, path.join(ROOT, 'data')); } catch (e) {}
    try { authDb.prepare('INSERT INTO auth_log (username, event, detail) VALUES (?,?,?)').run((s0u(req) || ''), 'logout', revoked + ' revoked'); } catch (e) {}
    const clear = sso.APPS.map((k) => sso.clearCookieHeader(k))
      .concat(['taqum_session', 'wh_s', 'fh_owner_sess', 'acc'].map((n) => n + '=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0'));
    res.writeHead(302, { 'set-cookie': clear, 'cache-control': 'no-store', location: '/login' });
    return res.end();
  }
  // v3.91: نقطة إلغاء جلسة محلية للتطبيقات (الخروج من أي تطبيق يلغي الجلسة كلها)
  if (u === '/auth/revoke' && req.method === 'POST') {
    const ip0 = String((req.socket && req.socket.remoteAddress) || '');
    const loop = ip0 === '127.0.0.1' || ip0 === '::1' || ip0 === '::ffff:127.0.0.1';
    if (!loop) return sendJson(res, 403, { ok: false, error: 'local only' });
    let body = {};
    try { body = JSON.parse((await readBody(req)) || '{}'); } catch (e) { return sendJson(res, 400, { ok: false, error: 'bad json' }); }
    const list = Array.isArray(body.sids) ? body.sids.filter((x) => typeof x === 'string' && x.length > 8 && x.length < 90).slice(0, 20) : [];
    let n = 0;
    for (const sid of list) { try { n += auth.revokeSession(authDb, sid); } catch (e) {} }
    try { auth.writeState(authDb, path.join(ROOT, 'data')); } catch (e) {}
    return sendJson(res, 200, { ok: true, revoked: n });
  }
  // v2.59 — شاشة «الصلاحيات»: للمهندس بس (فوق المالك). السيرفر بيرفض أي دور تاني بـ403. بدون حذف: الإيقاف بس.
  if (u === '/permissions' || u.startsWith('/permissions/')) {
    const s = sessionOf(req);
    if (!s) { if (String(req.headers.accept || '').includes('text/html') && u === '/permissions') { res.writeHead(302, { location: '/login' }); return res.end(); } return sendJson(res, 401, { ok: false, error: 'login required' }); }
    if (!isEng(s)) return sendJson(res, 403, { ok: false, error: 'engineer only' });
    if (!authDb) return sendJson(res, 503, { ok: false, error: 'no db' });
    const data = path.join(ROOT, 'data');
    const logEv = (ev, d) => { try { authDb.prepare('INSERT INTO auth_log (username, event, detail) VALUES (?,?,?)').run(s.u, ev, String(d).slice(0, 240)); } catch (e) {} };
    if (u === '/permissions' && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(permissionsPage());
    }
    if (u === '/permissions/api' && req.method === 'GET') {
      const rows = authDb.prepare('SELECT * FROM users ORDER BY id').all().map(auth.publicUser);
      const log = authDb.prepare("SELECT ts, username, event, detail FROM auth_log WHERE event LIKE 'perm_%' ORDER BY id DESC LIMIT 15").all();
      return sendJson(res, 200, { ok: true, users: rows, roles: auth.ROLES, apps: auth.APP_KEYS, log, me: s.u });
    }
    if (u === '/permissions/api' && (req.method === 'POST' || req.method === 'PUT')) {
      let body = {};
      try { body = JSON.parse((await readBody(req)) || '{}'); } catch (e) { return sendJson(res, 400, { ok: false, error: 'bad json' }); }
      if (req.method === 'POST') {
        const r = auth.createUser(authDb, body);
        if (r.ok && body.is_active === false) authDb.prepare('UPDATE users SET is_active = 0 WHERE id = ?').run(r.id || r.user && r.user.id);
        if (r.ok) { auth.writeState(authDb, data); logEv('perm_create', body.username + ' / ' + body.role); }
        return sendJson(res, r.ok ? 200 : 400, r);
      }
      const id = Number(body.id);
      const tgt = authDb.prepare('SELECT username, role FROM users WHERE id = ?').get(id);
      if (!tgt) return sendJson(res, 404, { ok: false, error: 'user not found' });
      if (tgt.username === s.u && body.is_active === false) return sendJson(res, 400, { ok: false, error: 'cannot suspend yourself' });
      if (tgt.role === 'engineer' && ((body.role && body.role !== 'engineer') || body.is_active === false)) return sendJson(res, 400, { ok: false, error: 'engineer role is fixed' });
      const r = auth.updateUser(authDb, id, body, { allowEngineer: true });
      if (r.ok) { auth.writeState(authDb, data); logEv('perm_update', tgt.username + ' ' + Object.keys(body).filter((k) => k !== 'password' && k !== 'id').join(',') + (body.password ? ',password' : '')); }
      return sendJson(res, r.ok ? 200 : 400, r);
    }
    return sendJson(res, 405, { ok: false, error: 'method' });
  }
  // v3.52: ترتيب الأدوار — محدش بيرقّي لدور أعلى من دوره، والأدمن مايعملش ولا يرقّي مالك
  const roleRank = (r) => ({ backup: 10, chef: 20, cashier: 20, hr: 40, cost_control: 40, finance: 40, hall_manager: 40, admin: 60, owner: 100, engineer: 1000 }[String(r || '')] || 0);
  const roleGuard = (sess, role) => {
    if (!role) return { ok: true };
    if (isEng(sess)) return { ok: true };
    if (sess.r === 'owner') return role === 'engineer' ? { ok: false, error: 'engineer بيتعمل من التثبيت بس' } : { ok: true };
    if (sess.r === 'admin') {
      if (role === 'owner' || role === 'engineer') return { ok: false, error: 'الأدمن مايعملش مالك ولا مهندس' };
      if (roleRank(role) > roleRank('admin')) return { ok: false, error: 'الأدمن مايحددش دور أعلى من دوره' };
      return { ok: true };
    }
    return { ok: false, error: 'not allowed' };
  };
  // إدارة المستخدمين — الإدارة العليا بس
  if (u === '/users' || u.startsWith('/users/')) {
    const s = sessionOf(req);
    if (!s) return sendJson(res, 401, { ok: false, error: 'login required' });
    if (!(s.r === 'owner' || s.r === 'admin' || s.r === 'engineer')) return sendJson(res, 403, { ok: false, error: 'not allowed' });
    if (!authDb) return sendJson(res, 503, { ok: false, error: 'no db' });
    if (req.method === 'GET') {
      if (String(req.headers.accept || '').includes('text/html')) {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        return res.end(usersPage());
      }
      const rows = authDb.prepare('SELECT * FROM users ORDER BY id').all().map(auth.publicUser).filter((x) => isEng(s) || x.role !== 'engineer');
      return sendJson(res, 200, { ok: true, users: rows, roles: auth.ROLES, apps: auth.APP_KEYS });
    }
    let body = {};
    try { body = JSON.parse((await readBody(req)) || '{}'); } catch (e) { return sendJson(res, 400, { ok: false, error: 'bad json' }); }
    if (req.method === 'POST') {
      const chk = roleGuard(s, body.role); // v3.52
      if (!chk.ok) return sendJson(res, 403, chk);
      const r = auth.createUser(authDb, body);
      if (r.ok) auth.writeState(authDb, path.join(ROOT, 'data'));
      return sendJson(res, r.ok ? 200 : 400, r);
    }
    if (req.method === 'PUT' || req.method === 'PATCH') {
      const id = Number(body.id || u.split('/')[2]);
      const tgt = authDb.prepare('SELECT role FROM users WHERE id = ?').get(id);
      if (tgt && tgt.role === 'engineer' && !isEng(s)) return sendJson(res, 403, { ok: false, error: 'not allowed' });
      // v3.52: مفيش تعديل على حساب أعلى منك، ومفيش ترقية لدور أعلى من دورك، والأدمن مايقربش حساب مالك
      const own = roleGuard(s, body.role);
      if (!own.ok) return sendJson(res, 403, own);
      if (tgt && !isEng(s) && roleRank(tgt.role) > roleRank(s.r)) return sendJson(res, 403, { ok: false, error: 'مش مسموح تعدّل حساب أعلى منك' });
      const r = auth.updateUser(authDb, id, body, { allowEngineer: isEng(s) });
      if (r.ok) auth.writeState(authDb, path.join(ROOT, 'data'));
      return sendJson(res, r.ok ? 200 : 400, r);
    }
    return sendJson(res, 405, { ok: false, error: 'method' });
  }

  // v3.85: تطبيق بيعمل حساب موظف (الكاشير) — الهوية المركزية لازم تتولد معاه، وإلا الصف
  // بيتعمل محليًا ومحدش يقدر يدخل بيه (الدخول من الهب بس). مفتاح خدمة + أدوار محدودة: مفيش مالك/أدمن من هنا.
  if (u === '/api/identity/user' && req.method === 'POST') {
    if (!authDb) return sendJson(res, 503, { ok: false, error: 'no db' });
    const given = String(req.headers['x-fh-service'] || '');
    const keys = [process.env.FH_SESSION_KEY || '', process.env.FH_SHARED_KEY || ''].filter((k) => k.length >= 16);
    const okKey = keys.some((k) => k.length === given.length && crypto.timingSafeEqual(Buffer.from(k), Buffer.from(given)));
    if (!okKey) return sendJson(res, 403, { ok: false, error: 'service key required' });
    let body = {};
    try { body = JSON.parse((await readBody(req)) || '{}'); } catch (e) { return sendJson(res, 400, { ok: false, error: 'bad json' }); }
    const FROM_APP = { cashier: 'cashier', manager: 'hall_manager', kitchen: 'chef', driver: 'cashier', stock_keeper: 'cashier', hr_manager: 'hr', employee: 'cashier' };
    const hubRole = FROM_APP[String(body.role || 'cashier')];
    if (!hubRole) return sendJson(res, 400, { ok: false, error: 'role not allowed from app' });
    const r = auth.createUser(authDb, { username: body.username, name: body.name, password: body.password, role: hubRole, apps: ['cashier'], branches: Array.isArray(body.branches) ? body.branches : [], must_change: 1 });
    if (r.ok) auth.writeState(authDb, path.join(ROOT, 'data'));
    return sendJson(res, r.ok ? 200 : 400, r);
  }

  if (u === '/api/failures') {
    // v3.67: عقد خدمة — الهب بيجمع عدّاد الفشل من كل تطبيق بمفتاح الخدمة (x-fh-service).
    // تطبيق مش راضي يقرا: بيتقال «مش قادر أجمع» بالاسم على الشاشة، مش صفر مخادع.
    if (!sessionOf(req)) return sendJson(res, 401, { ok: false, error: 'login required' });
    let mins = 60; try { mins = Number(new URL(req.url, 'http://x').searchParams.get('minutes')) || 60; } catch (e) {}
    const own = failures.health(mins);
    const apps = await Promise.all(APPS.map((a) => new Promise((resolve) => {
      const rq = http.get({ host: '127.0.0.1', port: a.port, path: '/api/failures?minutes=' + mins, timeout: 1500, headers: { 'x-fh-service': SESSION_KEY } }, (r2) => {
        let b = ''; r2.on('data', (c) => { b += c; });
        r2.on('end', () => {
          try {
            const j = JSON.parse(b);
            if (typeof j.count !== 'number') return resolve({ key: a.key, unavailable: 'رد ' + r2.statusCode });
            resolve({ key: a.key, count: j.count, by_code: j.by_code || [], first: j.first || [] });
          } catch (e) { resolve({ key: a.key, unavailable: 'رد مش مفهوم' }); }
        });
      });
      rq.on('timeout', () => { rq.destroy(); resolve({ key: a.key, unavailable: 'مش بيرد' }); });
      rq.on('error', () => resolve({ key: a.key, unavailable: 'مش شغال' }));
    })));
    const live = apps.filter((x) => !x.unavailable);
    const by = {};
    for (const x of [own, ...live]) for (const c of (x.by_code || [])) by[c.code] = (by[c.code] || 0) + Number(c.n || 0);
    const first = [].concat(own.first || [])
      .concat(...live.map((x) => (x.first || []).map((f) => ({ ...f, app: x.key }))))
      .sort((a2, b2) => String(b2.at || '').localeCompare(String(a2.at || ''))).slice(0, 5);
    return sendJson(res, 200, {
      ok: true, minutes: mins,
      count: own.count + live.reduce((n, x) => n + x.count, 0),
      own: { count: own.count, by_code: own.by_code || [] },
      apps: apps.map((x) => ({ key: x.key, count: x.count || 0, unavailable: x.unavailable || null })),
      by_code: Object.keys(by).map((k) => ({ code: k, n: by[k] })).sort((a2, b2) => b2.n - a2.n),
      first, last_at: own.last_at || null, total_since_start: own.total_since_start || 0,
    });
  }
  if (u.startsWith('/api/dashboard')) {
    if (!sessionOf(req)) return sendJson(res, 401, { ok: false, error: 'login required' });
    const ss = sessionOf(req);
    // v3.44: أرقام لوحة المركز (مبيعات/أرباح/مستحقات) للمالك والإدارة العليا بس.
    // قبل كده أي حساب داخل — كاشير مثلًا — كان يقدر يقرا أرقام المالك من الـAPI حتى لو الصفحة بتحوّله.
    if (!['owner', 'admin', 'engineer'].includes(ss.r)) return sendJson(res, 403, { ok: false, error: 'not allowed' });
    const allowed = Array.isArray(ss.br) ? ss.br : [];
    let br = ''; try { br = String(new URL(req.url, 'http://x').searchParams.get('branch') || ''); } catch (e) {}
    if (!/^(b1|b2|b3|b4)$/.test(br)) br = '';
    if (allowed.length && !allowed.includes(br)) br = allowed[0]; // مستخدم مقيّد بفرع: السيرفر بيفرض فرعه حتى لو الطلب مختلف
    const d = await dash.collect(br);
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    return res.end(JSON.stringify(d));
  }
  // v3.81: مطابقة المُرسل والمُستلَم — نفس صلاحية اللوحة (أرقام فلوس)
  if (u.startsWith('/api/reconcile')) {
    const ss = sessionOf(req);
    if (!ss) return sendJson(res, 401, { ok: false, error: 'login required' });
    if (!['owner', 'admin', 'engineer'].includes(ss.r)) return sendJson(res, 403, { ok: false, error: 'not allowed' });
    const q2 = new URL(req.url, 'http://x').searchParams;
    const day = /^\d{4}-\d{2}-\d{2}$/.test(String(q2.get('day') || '')) ? String(q2.get('day')) : new Date().toLocaleDateString('sv');
    let br2 = String(q2.get('branch') || '');
    if (!/^(b1|b2|b3|b4)$/.test(br2)) br2 = '';
    const allowed2 = Array.isArray(ss.br) ? ss.br : [];
    if (allowed2.length && !allowed2.includes(br2)) br2 = allowed2[0];
    const out = await dash.reconcile(day, br2);
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    return res.end(JSON.stringify(out));
  }
  if (u.startsWith('/api/status')) {
    // v3.53: حالة التطبيقات (مين شغال ومين واقف) مش معلومة عامة
    const sSt = sessionOf(req);
    if (!sSt) return sendJson(res, 401, { ok: false, error: 'login required' });
    if (!['owner', 'admin', 'engineer'].includes(sSt.r)) return sendJson(res, 403, { ok: false, error: 'not allowed' });
    const apps = await Promise.all(APPS.map((a) => new Promise((resolve) => {
      const t0 = Date.now();
      const rq = http.get({ host: '127.0.0.1', port: a.port, path: '/api/health', timeout: 1500 }, (r2) => { r2.resume(); resolve({ key: a.key, up: r2.statusCode < 500, status: r2.statusCode, ms: Date.now() - t0 }); });
      rq.on('timeout', () => { rq.destroy(); resolve({ key: a.key, up: false, ms: Date.now() - t0 }); });
      rq.on('error', () => resolve({ key: a.key, up: false, ms: Date.now() - t0 }));
    })));
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    return res.end(JSON.stringify({ apps, at: new Date().toISOString() }));
  }
  if (u === '/api/demo') {
    // v3.53: علامة وضع العرض محتاجة جلسة — مفيش رد لأي حد على الشبكة
    if (!sessionOf(req)) return sendJson(res, 401, { ok: false, error: 'login required' });
    let demo = false;
    try {
      const { DatabaseSync } = require('node:sqlite');
      const db = new DatabaseSync(path.join(__dirname, '..', 'data', 'cashier.db'));
      const row = db.prepare("SELECT value FROM settings WHERE key='demo_mode'").get();
      demo = !!(row && String(row.value) === '1');
      db.close();
    } catch (e) { demo = false; }
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    return res.end(JSON.stringify({ demo }));
  }
  // v2.57: قائمة بيضاء — كود السيرفر (sso.cjs · sso-app.cjs · secrets.cjs · gen.py) مايتحمّلش من المتصفح
  // ===== المساعد الذكي بتاع لوحة المالك (بيانات الهب بس) =====
  if (u === '/api/assistant/topics') {
    const s0 = sessionOf(req);
    if (!s0) return sendJson(res, 401, { ok: false, error: 'login required' });
    return sendJson(res, 200, { ok: true, topics: assistant.topics() });
  }
  if (u === '/api/assistant/ask' && req.method === 'POST') {
    const s0 = sessionOf(req);
    if (!s0) return sendJson(res, 401, { ok: false, error: 'login required' });
    // v3.52: نفس صلاحية /api/dashboard بالظبط — أرقام اللوحة مش لأي حساب داخل
    if (!['owner', 'admin', 'engineer'].includes(s0.r)) return sendJson(res, 403, { ok: false, error: 'not allowed' });
    let body = {};
    try { body = JSON.parse((await readBody(req)) || '{}'); } catch (e) { body = {}; }
    const q = String(body.q || '').slice(0, 300);
    if (!q.trim()) return sendJson(res, 400, { ok: false, message: 'اكتب سؤالك الأول.' });
    let data = null;
    try { data = await dash.collect(qs.get('branch') || ''); } catch (e) { data = null; try { failures.record('hub', 'dashboard_collect', e.message, 'GET /api/assistant/ask'); } catch (_) {} }
    return sendJson(res, 200, { ok: true, answer: assistant.answer(q, data || {}) });
  }

  if (u.startsWith('/shared/')) {
    if (!/^(fh-ui\.js|fh-ui\.css)$/.test(u.slice(8))) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); return res.end('not found'); }
    return serve(res, SHARED, u.slice(8));
  }
  if (u.startsWith('/kit/')) {
    const kn = u.slice(5);
    if (!/^(base\.css|tokens\.css|fh-tokens\.css|shell\.js|shell\.html|logo[\w.-]*\.png|fonts\/[\w.-]+)$/.test(kn)) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); return res.end('not found'); }
    return serve(res, KIT, kn);
  }
  if (u === '/logo.png' || u === '/logo-white.png' || u === '/logo-gold.png') return serve(res, KIT, u.slice(1));
  // v3.87: مسار API مش معروف = 404 JSON، مش تحويل لصفحة الدخول
  if (u.startsWith('/api/')) return sendJson(res, 404, { ok: false, error: 'not_found', path: u });
  const sess = sessionOf(req);
  if (!sess) { res.writeHead(302, { location: '/login' }); return res.end(); }
  if (!(sess.r === 'owner' || sess.r === 'admin' || sess.r === 'engineer')) { res.writeHead(302, { location: homeFor(sess) }); return res.end(); }
  // v3.81: مسار فيه امتداد ملف ومش موجود = 404 JSON، مش صفحة الهب بـ200.
  // (200 HTML على ملف شِل قديم = المتصفح يفشل في قراءته كـJS والشاشة تفضل بيضا بلا سبب ظاهر)
  // v3.81: القاعدة المشتركة (shared/http-fallback.cjs) — ملف ناقص = 404 JSON
  if (!fb.allowPage(u, res, 'hub')) return;
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  res.end(PAGE);
// v2.69: علامة جاهزية الهب (قاعدة المستخدمين)
try { if (authDb) require('../shared/schema-ready.cjs').mark(authDb, 'hub', 1); } catch (e) { console.error('schema_ready(hub):', e.message); }
}).listen(4600, process.env.HOST || (process.env.FH_LAN === '1' ? '0.0.0.0' : '127.0.0.1'), () => console.log('hub on http://' + (process.env.HOST || (process.env.FH_LAN === '1' ? '0.0.0.0' : '127.0.0.1')) + ':4600'));

// v3.88 (أمان): إكمال إعداد المخزن الأول وقت الإقلاع — كان بيفضل needs_setup للأبد لحد ما حد يفتح المخزن بنفسه.
// بيعيد المحاولة 20 مرة (40 ثانية) عشان المخزن بيكمل تشغيله بعد الهب بلحظة، والإعداد بيقبل من نفس الجهاز بس.
(async () => {
  const post = (pass) => fetch('http://127.0.0.1:4602/api/setup', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'warehouse-app' },
    body: JSON.stringify({ store_name: 'نور البحر', username: 'owner', password: pass }), signal: AbortSignal.timeout(4000),
  });
  for (let i = 0; i < 20; i++) {
    try {
      const st = await fetch('http://127.0.0.1:4602/api/setup/status', { signal: AbortSignal.timeout(2000) });
      const j = await st.json().catch(() => null);
      if (st.ok && j && j.needs_setup === false) return;
      if (st.ok && j && j.needs_setup) {
        const base = String(process.env.WH_PW_OWNER || process.env.FH_SUITE_PASSWORD || '').trim();
        if (!base) return;
        let r = await post(base);
        if (r.status === 400) r = await post(base + 'Aa9');
        if (r.ok) { console.log('warehouse: first-run completed by hub'); return; }
      }
    } catch (e) {}
    await new Promise((r) => setTimeout(r, 2000));
  }
})();

// v3.89: نسخة احتياطية كل 6 ساعات والمنظومة شغالة (نسخة الإقلاع بيعملها اللانشر لوحده).
setInterval(() => {
  try {
    const b = require('../kit/backup.cjs').runBackup({});
    console.log('backup: ' + require('path').basename(b.dir) + ' (' + b.count + ' files)');
  } catch (e) { console.log('backup failed: ' + (e && e.message)); }
}, 6 * 3600 * 1000).unref();
