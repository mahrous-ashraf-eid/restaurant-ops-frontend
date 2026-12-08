const pad = document.getElementById('pad');
const dots = document.getElementById('dots');
const err = document.getElementById('err');
let pin = '';
const draw = () => { dots.textContent = '●'.repeat(pin.length) + '○'.repeat(Math.max(0, 4 - pin.length)); };
['1','2','3','4','5','6','7','8','9','مسح','0','دخول'].forEach(k => {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = k;
  b.style.cssText = 'padding:14px 0;font-size:19px;font-weight:700;border-radius:12px;border:1px solid var(--line);background:var(--panel2);color:var(--text);cursor:pointer;font-family:inherit';
  if (k === 'دخول') b.style.background = 'var(--gold)', b.style.color = '#111';
  b.onclick = async () => {
    err.textContent = '';
    if (k === 'مسح') { pin = pin.slice(0, -1); draw(); return; }
    if (k === 'دخول' || (pin.length >= 3 && k !== 'دخول' && pin.length + 1 >= 4)) {
      if (k !== 'دخول') pin += k;
      draw();
      if (pin.length >= 4) {
        const res = await fetch('/api/login', { method: 'POST', body: JSON.stringify({ pin }) });
        const out = await res.json().catch(() => ({}));
        if (out.ok) { location.href = '/'; return; }
        pin = ''; draw();
        err.textContent = res.status === 429 || out.locked ? (window.FH_T ? FH_T('err.lock', '') : '') || 'محاولات كثيرة - انتظر ٥ دقائق وحاول مجدداً' : (window.FH_T ? FH_T('err.pin', '') : '') || 'البين كود غلط - جرّب تاني';
      }
      return;
    }
    pin += k; draw();
  };
  pad.appendChild(b);
});
document.getElementById('classic').onclick = () => { document.getElementById('pin-view').style.display = 'none'; document.getElementById('classic-view').style.display = 'block'; };
document.getElementById('back-pin').onclick = () => { document.getElementById('classic-view').style.display = 'none'; document.getElementById('pin-view').style.display = 'block'; };
document.getElementById('f').addEventListener('submit', async (e) => {
  e.preventDefault();
  const res = await fetch('/api/login', { method: 'POST', body: JSON.stringify({ username: document.getElementById('un').value, password: document.getElementById('pw').value }) });
  const out = await res.json().catch(() => ({}));
  if (out.ok) location.href = '/';
  else if (res.status === 429 || out.locked) err.textContent = (window.FH_T ? FH_T('err.lock', '') : '') || 'محاولات كثيرة - انتظر ٥ دقائق وحاول مجدداً';
  else err.textContent = (window.FH_T ? FH_T('err.cred', '') : '') || 'اسم المستخدم أو كلمة المرور غير صحيحة';
});
