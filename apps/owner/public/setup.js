// v2.28: شاشة أول تشغيل — تختار كلمة السر، تتحقق وهي بتتكتب، وبعد الحفظ تدخل على طول من غير إعادة تشغيل.
const pw = document.getElementById('pw');
const cf = document.getElementById('cf');
const pin = document.getElementById('pin');
const hintPw = document.getElementById('hint-pw');
const hintCf = document.getElementById('hint-cf');
const hintPin = document.getElementById('hint-pin');
const bar = document.getElementById('bar');
const err = document.getElementById('err');
const go = document.getElementById('go');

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
const pinState = () => {
  const v = pin.value.trim();
  if (!v) return { ok: true, msg: '', cls: '' };
  return /^\d{4,8}$/.test(v) ? { ok: true, msg: 'الرقم السري تمام', cls: 'ok' } : { ok: false, msg: 'الرقم السري من 4 لـ8 أرقام', cls: 'bad' };
};
const draw = () => {
  const p = pwState(), c = cfState(), q = pinState();
  hintPw.textContent = p.msg; hintPw.className = 'su-hint ' + p.cls;
  hintCf.textContent = c.msg; hintCf.className = 'su-hint ' + c.cls;
  hintPin.textContent = q.msg; hintPin.className = 'su-hint ' + q.cls;
  const n = pw.value.length;
  bar.style.width = Math.min(100, (n / 12) * 100) + '%';
  bar.style.background = p.ok ? 'var(--green, #2f9e6f)' : (n ? 'var(--gold)' : 'var(--line)');
  go.disabled = !(p.ok && c.ok && q.ok);
};
[pw, cf, pin].forEach((i) => i.addEventListener('input', draw));
document.querySelectorAll('[data-eye]').forEach((b) => b.addEventListener('click', () => {
  const t = document.getElementById(b.dataset.eye);
  t.type = t.type === 'password' ? 'text' : 'password';
}));
pin.addEventListener('input', () => { pin.value = pin.value.replace(/[^\d]/g, ''); });
draw();
// لو الإعداد خلص خلاص، الشاشة دي مش ليها لازمة — نروح على التطبيق
fetch('/api/setup/status').then(r => r.json()).then(d => { if (d && d.needs_setup === false) location.href = '/'; }).catch(() => {});

document.getElementById('su').addEventListener('submit', async (e) => {
  e.preventDefault();
  err.textContent = '';
  const p = pwState(), c = cfState(), q = pinState();
  if (!p.ok) { hintPw.textContent = p.msg || 'اكتب كلمة السر'; hintPw.className = 'su-hint bad'; pw.focus(); return; }
  if (!c.ok) { hintCf.textContent = c.msg || 'أكد كلمة السر'; hintCf.className = 'su-hint bad'; cf.focus(); return; }
  if (!q.ok) { hintPin.textContent = q.msg; hintPin.className = 'su-hint bad'; pin.focus(); return; }
  go.disabled = true;
  try {
    const r = await fetch('/api/setup/password', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: pw.value, confirm: cf.value, pin: pin.value.trim() }) });
    const out = await r.json().catch(() => ({}));
    if (r.ok && out.ok) { location.href = '/'; return; }
    const f = out.field;
    if (f === 'password') { hintPw.textContent = out.error || 'كلمة السر مش مقبولة'; hintPw.className = 'su-hint bad'; }
    else if (f === 'confirm') { hintCf.textContent = out.error || 'التأكيد مش مطابق'; hintCf.className = 'su-hint bad'; }
    else if (f === 'pin') { hintPin.textContent = out.error || 'الرقم السري غلط'; hintPin.className = 'su-hint bad'; }
    else err.textContent = out.error || 'حصلت مشكلة، جرّب تاني';
  } catch (x) { err.textContent = 'مفيش اتصال بالسيرفر'; }
  go.disabled = false;
});
