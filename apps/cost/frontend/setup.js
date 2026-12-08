// v0.1.25: شاشة أول تشغيل — التحقق فوري، وبعد الحفظ تدخل على طول من غير إعادة تشغيل.
const pw = document.getElementById('pw'), cf = document.getElementById('cf');
const hp = document.getElementById('hp'), hc = document.getElementById('hc'), bar = document.getElementById('bar');
const err = document.getElementById('err'), go = document.getElementById('go');
const COMMON = ['owner123', '12345678', 'password', '123456789', 'admin123'];
const pwState = () => {
  const v = pw.value;
  if (!v) return { ok: false, msg: '', cls: '' };
  if (v.length < 8) return { ok: false, msg: 'ناقص ' + (8 - v.length) + ' حرف', cls: 'bad' };
  if (COMMON.includes(v.toLowerCase())) return { ok: false, msg: 'كلمة السر دي معروفة وسهلة — اختار غيرها', cls: 'bad' };
  return { ok: true, msg: 'كلمة السر مناسبة', cls: 'ok' };
};
const cfState = () => {
  if (!cf.value) return { ok: false, msg: '', cls: '' };
  return cf.value === pw.value ? { ok: true, msg: 'التأكيد مطابق', cls: 'ok' } : { ok: false, msg: 'التأكيد مش مطابق لكلمة السر', cls: 'bad' };
};
const draw = () => {
  const p = pwState(), c = cfState();
  hp.textContent = p.msg; hp.className = 'hint ' + p.cls;
  hc.textContent = c.msg; hc.className = 'hint ' + c.cls;
  const n = pw.value.length;
  bar.style.width = Math.min(100, (n / 12) * 100) + '%';
  bar.style.background = p.ok ? 'var(--pos)' : (n ? 'var(--g)' : 'var(--line)');
  go.disabled = !(p.ok && c.ok);
};
pw.addEventListener('input', draw); cf.addEventListener('input', draw);
draw();
fetch('/api/setup/status').then(r => r.json()).then(d => { if (d && d.needs_setup === false) location.href = '/'; }).catch(() => {});
document.getElementById('su').addEventListener('submit', async (e) => {
  e.preventDefault();
  err.textContent = '';
  const p = pwState(), c = cfState();
  if (!p.ok) { hp.textContent = p.msg || 'اكتب كلمة السر'; hp.className = 'hint bad'; pw.focus(); return; }
  if (!c.ok) { hc.textContent = c.msg || 'أكد كلمة السر'; hc.className = 'hint bad'; cf.focus(); return; }
  go.disabled = true;
  try {
    const r = await fetch('/api/setup/password', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: pw.value, confirm: cf.value }) });
    const out = await r.json().catch(() => ({}));
    if (r.ok && out.ok) { location.href = '/'; return; }
    if (out.field === 'password') { hp.textContent = out.error || 'كلمة السر مش مقبولة'; hp.className = 'hint bad'; }
    else if (out.field === 'confirm') { hc.textContent = out.error || 'التأكيد مش مطابق'; hc.className = 'hint bad'; }
    else err.textContent = out.error || 'حصلت مشكلة، جرّب تاني';
  } catch (x) { err.textContent = 'مفيش اتصال بالسيرفر'; }
  go.disabled = false;
});
