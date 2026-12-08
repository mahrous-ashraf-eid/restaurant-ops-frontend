// v3.52 — صفحة تغيير كلمة السر. الحسابات اللي بتتولد محليًا أول تشغيل بتيجي هنا إجباري
// قبل أي تطبيق، عشان كلمة السر المطبوعة في الشباك ما تفضلش شغالة.
const page = ({ userName = '', mode = 'dark', error = '' } = {}) => `<!doctype html><html lang="ar" dir="rtl" data-mode="${mode}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>نور البحر · تغيير كلمة السر</title>
<link rel="stylesheet" href="/shared/fh-ui.css"><link rel="stylesheet" href="/kit/fh-tokens.css">
<style>
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--ink);
 font-family:'Cairo',-apple-system,"Segoe UI",Tahoma,Arial,sans-serif;font-size:var(--fh-fs-15)}
.wrap{width:min(420px,calc(100vw - 32px))}
.card{background:var(--card);border:1px solid var(--ln);border-radius:var(--fh-r-card);padding:26px 24px;box-shadow:var(--fh-shadow)}
.logo{width:74px;height:74px;border-radius:var(--fh-r-card);display:block;margin:0 auto 10px;object-fit:contain;background:#0E5A3A;padding:6px}
h1{margin:0 0 4px;font-size:var(--fh-fs-20);text-align:center;font-weight:800}
.sub{text-align:center;color:var(--mu);font-size:var(--fh-fs-13);margin-bottom:20px;line-height:1.7}
label{display:block;font-size:var(--fh-fs-13);font-weight:700;color:var(--mu);margin:0 0 6px}
input{width:100%;height:46px;border-radius:var(--fh-r-card);border:1.5px solid var(--ln);background:var(--bg);color:var(--ink);
 font:inherit;padding:0 14px;margin-bottom:14px}
input:focus{outline:none;border-color:var(--g);box-shadow:var(--fh-shadow)}
button{width:100%;height:50px;border:0;border-radius:var(--fh-r-card);background:var(--g);color:#fff;font:800 16px 'Cairo',sans-serif;cursor:pointer}
button:disabled{opacity:.6;cursor:default}
.err{background:var(--rd2);color:var(--rd);border:1px solid var(--rd);border-radius:var(--fh-r-field);padding:10px 12px;font-size:var(--fh-fs-13);margin-bottom:14px;line-height:1.5}
.hint{margin-top:14px;font-size:var(--fh-fs-13);color:var(--mu);text-align:center;line-height:1.8}
</style><style>/* v3.93-tokens-all */body{font-size:var(--fh-fs-13)}h1,h2,h3,h4,h5,h6{font-size:var(--fh-fs-15)}small{font-size:var(--fh-fs-11)}button,input,select,textarea{font-family:inherit;font-size:var(--fh-fs-13)}:root{--fh-chip-fs:var(--fh-fs-13);--fh-id-app-fs:var(--fh-fs-13);--fh-id-user-fs:var(--fh-fs-13);--fh-chip-r:var(--fh-r-card);--fh-id-ic-r:var(--fh-r-btn)}button,a[href],select,textarea,[role="button"],[role="tab"],[role="switch"],[role="link"],[role="checkbox"],[tabindex]:not([tabindex="-1"]){min-height:var(--fh-tap)}input:not([type="hidden"]){min-height:var(--fh-tap)}</style></head>
<body><div class="wrap">
  <div class="card">
    <img class="logo" src="/kit/logo.png" alt="نور البحر">
    <h1>غيّر كلمة السر</h1>
    <div class="sub">${userName ? 'أهلاً ' + userName + '. ' : ''}لازم تغيّر كلمة السر اللي اتولدت أول تشغيل قبل ما تفتح التطبيقات.</div>
    ${error ? `<div class="err">${error}</div>` : ''}
    <form id="f" autocomplete="on">
      <label for="c">كلمة السر الحالية</label>
      <input id="c" type="password" autocomplete="current-password" required>
      <label for="n">كلمة السر الجديدة</label>
      <input id="n" type="password" autocomplete="new-password" minlength="10" required>
      <label for="n2">تأكيد كلمة السر الجديدة</label>
      <input id="n2" type="password" autocomplete="new-password" minlength="10" required>
      <button id="b" type="submit">حفظ ودخول</button>
    </form>
    <div class="hint" id="hint">10 حروف على الأقل. مفيش حد تاني بيشوفها.</div>
  </div>
</div>
<script>
(function(){
  var mode = localStorage.getItem('fh-theme') || ${JSON.stringify(mode)};
  if (mode !== 'light' && mode !== 'medium' && mode !== 'dark') mode = 'dark';
  document.documentElement.setAttribute('data-mode', mode);
  var f = document.getElementById('f'), b = document.getElementById('b'), hint = document.getElementById('hint');
  f.addEventListener('submit', async function(e){
    e.preventDefault();
    var cur = document.getElementById('c').value, nx = document.getElementById('n').value, nx2 = document.getElementById('n2').value;
    if (nx !== nx2) { hint.textContent = 'التأكيد مش مطابق.'; return; }
    b.disabled = true; hint.textContent = 'لحظة…';
    try {
      var r = await fetch('/auth/change-password', { method:'POST', headers:{'content-type':'application/json'},
        body: JSON.stringify({ current: cur, next: nx }) });
      var j = await r.json().catch(function(){ return {}; });
      if (r.ok && j.ok) { location.replace(j.redirect || '/'); return; }
      hint.textContent = j.error || 'مش قادر أغيّرها. جرّب تاني.';
    } catch (err) {
      hint.textContent = 'مش قادر أوصل للسيرفر. جرّب تاني.';
    }
    b.disabled = false;
  });
})();
</script></body></html>`;

module.exports = page;
