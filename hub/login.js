// v2.51 — صفحة الدخول الموحّدة للمنظومة (هب = مزوّد الهوية).
// دخول واحد بيوزر/باسورد، وبعدها كل تطبيق بيفتح بالجلسة دي. عربي بالكامل، 3 مودات، الغامق هو الأساس.
// v3.87 (أمان): أي قيمة جاية من الطلب وبتتكتب في HTML أو جوه <script> لازم تتطهّر.
// قبل كده `e` و`next` كانوا بيوصلوا خام: </script> في next أو <img onerror> في e بيشتغلوا فعلاً.
const escHtml = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// مسار داخلي بس: لازم يبدأ بـ/ ومفيهوش // أو \ ولا حروف تحكم ولا علامات HTML
const safeNext = (s) => { const v = String(s == null ? '' : s).trim(); if (!v.startsWith('/') || v.startsWith('//') || /[\\\u0000-\u001f<>"']/.test(v)) return ''; return v.slice(0, 300); };
// جوه <script>: JSON.stringify لوحده مش كفاية — لازم < و > تتكتب \u003c و \u003e
const jsString = (s) => JSON.stringify(String(s == null ? '' : s)).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

const page = ({ mode = 'dark', error = '', next = '' } = {}) => `<!doctype html><html lang="ar" dir="rtl" data-mode="${escHtml(mode)}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>نور البحر · تسجيل الدخول</title>
<link rel="stylesheet" href="/shared/fh-ui.css"><link rel="stylesheet" href="/kit/fh-tokens.css">
<style>
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--ink);
 font-family:'Cairo',-apple-system,"Segoe UI",Tahoma,Arial,sans-serif;font-size:var(--fh-fs-15)}
.wrap{width:min(420px,calc(100vw - 32px))}
.card{background:var(--card);border:1px solid var(--ln);border-radius:var(--fh-r-card);padding:26px 24px;box-shadow:var(--fh-shadow)}
.logo{width:74px;height:74px;border-radius:var(--fh-r-card);display:block;margin:0 auto 10px;object-fit:contain;background:#0E5A3A;padding:6px}
h1{margin:0 0 4px;font-size:var(--fh-fs-20);text-align:center;font-weight:800}
.sub{text-align:center;color:var(--mu);font-size:var(--fh-fs-13);margin-bottom:20px}
label{display:block;font-size:var(--fh-fs-13);font-weight:700;color:var(--mu);margin:0 0 6px}
input{width:100%;height:48px;border-radius:var(--fh-r-card);border:1.5px solid var(--ln);background:var(--bg);color:var(--ink);
 font:inherit;padding:0 14px;margin-bottom:14px}
input:focus{outline:none;border-color:var(--g);box-shadow:var(--fh-shadow)}
button{width:100%;height:50px;border:0;border-radius:var(--fh-r-card);background:var(--g);color:#fff;font:800 16px 'Cairo',sans-serif;cursor:pointer}
button:disabled{opacity:.6;cursor:default}
.err{background:var(--rd2);color:var(--rd);border:1px solid var(--rd);border-radius:var(--fh-r-field);padding:10px 12px;font-size:var(--fh-fs-13);margin-bottom:14px;line-height:1.5}
.foot{text-align:center;color:var(--mu);font-size:var(--fh-fs-13);margin-top:16px;line-height:1.7}
.hint{margin-top:14px;font-size:var(--fh-fs-13);color:var(--mu);text-align:center;line-height:1.8}
</style><style>/* v3.93-tokens-all */body{font-size:var(--fh-fs-13)}h1,h2,h3,h4,h5,h6{font-size:var(--fh-fs-15)}small{font-size:var(--fh-fs-11)}button,input,select,textarea{font-family:inherit;font-size:var(--fh-fs-13)}:root{--fh-chip-fs:var(--fh-fs-13);--fh-id-app-fs:var(--fh-fs-13);--fh-id-user-fs:var(--fh-fs-13);--fh-chip-r:var(--fh-r-card);--fh-id-ic-r:var(--fh-r-btn)}button,a[href],select,textarea,[role="button"],[role="tab"],[role="switch"],[role="link"],[role="checkbox"],[tabindex]:not([tabindex="-1"]){min-height:var(--fh-tap)}input:not([type="hidden"]){min-height:var(--fh-tap)}</style></head>
<body><div class="wrap">
  <div class="card">
    <img class="logo" src="/kit/logo.png" alt="نور البحر">
    <h1>نور البحر</h1>
    <div class="sub">تسجيل الدخول للمنظومة</div>
    ${error ? `<div class="err">${escHtml(error)}</div>` : ''}
    <form id="f" autocomplete="on">
      <label for="u">اسم المستخدم</label>
      <input id="u" name="u" autocomplete="username" autocapitalize="none" spellcheck="false" required>
      <label for="p">كلمة السر</label>
      <input id="p" name="p" type="password" autocomplete="current-password" required>
      <button id="b" type="submit">دخول</button>
    </form>
    <div class="hint" id="hint">لو مش عندك يوزر، كلّم مدير الفرع أو الإدارة العليا.</div>
  </div>
  <div class="foot">المنظومة شغالة على الجهاز ده بس · <span id="tm">نسخة تجريبية</span></div>
</div>
<script>
(function(){
  var mode = localStorage.getItem('fh-theme') || ${JSON.stringify(mode)};
  if (mode !== 'light' && mode !== 'medium' && mode !== 'dark') mode = 'dark';
  document.documentElement.setAttribute('data-mode', mode);
  var f = document.getElementById('f'), b = document.getElementById('b'), hint = document.getElementById('hint');
  var next = ${jsString(safeNext(next))};
  f.addEventListener('submit', async function(e){
    e.preventDefault();
    b.disabled = true; hint.textContent = 'لحظة…';
    try {
      var r = await fetch('/auth/login', { method:'POST', headers:{'content-type':'application/json'},
        body: JSON.stringify({ username: document.getElementById('u').value.trim(), password: document.getElementById('p').value }) });
      var j = await r.json().catch(function(){ return {}; });
      if (r.ok && j.ok) { location.replace(j.redirect || '/'); return; }
      hint.textContent = j.message || 'اليوزر أو كلمة السر غلط.';
    } catch (err) {
      hint.textContent = 'مش قادر أوصل للسيرفر. جرّب تاني.';
    }
    b.disabled = false;
  });
})();
</script></body></html>`;

// v2.64: صفحة «الحساب مش مسموح له» — بتظهر بدل فورم الدخول لما المستخدم داخل بالفعل
// وبس بيتحوّل لتطبيق مش مربوط بحسابه (كان بيشوف يوزر وباسورد تاني ويحس إن التطبيق بايظ).
const denied = ({ appName = '', userName = '' } = {}) => `<!doctype html><html lang="ar" dir="rtl" data-mode="dark">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>نور البحر · مش مسموح</title>
<link rel="stylesheet" href="/shared/fh-ui.css">
<style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--ink);
 font-family:'Cairo',-apple-system,"Segoe UI",Tahoma,Arial,sans-serif;font-size:var(--fh-fs-15)}
.card{width:min(440px,calc(100vw - 32px));background:var(--card);border:1px solid var(--ln);border-radius:var(--fh-r-card);padding:26px 24px;box-shadow:var(--fh-shadow);text-align:center}
.logo{width:64px;height:64px;border-radius:var(--fh-r-card);display:block;margin:0 auto 12px;object-fit:contain;background:#0E5A3A;padding:6px}
h1{margin:0 0 8px;font-size:var(--fh-fs-20);font-weight:800}
p{color:var(--mu);line-height:1.8;margin:0 0 18px;font-size:var(--fh-fs-15)}
.btn{display:inline-block;padding:12px 24px;border-radius:var(--fh-r-card);background:var(--g);color:#fff;font-weight:800;text-decoration:none}
.btn2{display:inline-block;margin-top:12px;color:var(--mu);font-size:var(--fh-fs-13);text-decoration:none}
</style><style>/* v3.93-tokens-all */body{font-size:var(--fh-fs-13)}h1,h2,h3,h4,h5,h6{font-size:var(--fh-fs-15)}small{font-size:var(--fh-fs-11)}button,input,select,textarea{font-family:inherit;font-size:var(--fh-fs-13)}:root{--fh-chip-fs:var(--fh-fs-13);--fh-id-app-fs:var(--fh-fs-13);--fh-id-user-fs:var(--fh-fs-13);--fh-chip-r:var(--fh-r-card);--fh-id-ic-r:var(--fh-r-btn)}button,a[href],select,textarea,[role="button"],[role="tab"],[role="switch"],[role="link"],[role="checkbox"],[tabindex]:not([tabindex="-1"]){min-height:var(--fh-tap)}input:not([type="hidden"]){min-height:var(--fh-tap)}</style></head>
<body><div class="card">
  <img class="logo" src="/kit/logo.png" alt="نور البحر">
  <h1>الحساب ده مش مسموح له يفتح ${escHtml(appName || 'التطبيق ده')}</h1>
  <p>${userName ? 'إنت داخل بحساب ' + escHtml(userName) + '. ' : ''}الحساب مش مربوط بالتطبيق ده. كلّم المالك أو المهندس لو محتاج الصلاحية، أو افتح التطبيقات المسموحة لك من الرئيسية.</p>
  <a class="btn" href="/">ارجع للرئيسية</a>
  <div><a class="btn2" href="/auth/logout">خروج ودخول بحساب تاني</a></div>
</div></body></html>`;

module.exports = page;
module.exports.denied = denied;
