// v2.29: قفل الدخول بعد محاولات غلط بيتبع إعداد الإدارة العليا. ملف لوحده عشان حد معدل الدخول للـIP.
// v2.29: حدود التشغيل (سقف البند، محاولات الدخول، مدة القفل، مدة الجلسة) إعدادات للإدارة العليا. قيم اختبار بس.
import test from 'node:test';
import assert from 'node:assert/strict';
const B = 'http://localhost:' + (process.env.PORT || 4661) + '/api';
const call = async (m, p, tok, body) => { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { s: r.status, j: await r.json().catch(() => ({})) }; };
const login = async (u, p, branch) => (await call('POST', '/auth/login', null, { username: u, password: p, branch })).j.token;
test('قفل الدخول: بعد 3 غلط (بعد ما الإدارة تشدّد) الباسورد الصح بيتقفل', async () => {
  const own = await login('owner', 'demo-owner-123', 'b2');
  const wrong = async (n) => { for (let i = 0; i < n; i++) await call('POST', '/auth/login', null, { username: 'cashier', password: 'wrong-pw-' + i, branch: 'b1' }); };
  const good = () => call('POST', '/auth/login', null, { username: 'cashier', password: 'demo-cashier-123', branch: 'b1' });
  await wrong(3); assert.equal((await good()).s, 200, 'الافتراضي 5: 3 غلط ثم الصح بيدخل');
  assert.equal((await call('PUT', '/ops-settings', own, { login_max_fails: 3 })).s, 200);
  for (let i = 0; i < 3; i++) assert.equal((await call('POST', '/auth/login', null, { username: 'cashier', password: 'wrong-pw-' + i, branch: 'b1' })).s >= 400, true);
  const r = await call('POST', '/auth/login', null, { username: 'cashier', password: 'demo-cashier-123', branch: 'b1' });
  assert.equal(r.s >= 400, true, 'الحساب مقفول رغم الباسورد الصح: ' + r.s);
  await call('PUT', '/ops-settings', own, { login_max_fails: 5 });
});
