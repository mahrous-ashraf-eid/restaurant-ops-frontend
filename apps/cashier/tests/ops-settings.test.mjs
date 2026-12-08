// v2.29: حدود التشغيل (سقف البند، محاولات الدخول، مدة القفل، مدة الجلسة) إعدادات للإدارة العليا. قيم اختبار بس.
import test from 'node:test';
import assert from 'node:assert/strict';
const B = 'http://localhost:' + (process.env.PORT || 4661) + '/api';
const call = async (m, p, tok, body) => { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { s: r.status, j: await r.json().catch(() => ({})) }; };
const login = async (u, p, branch) => (await call('POST', '/auth/login', null, { username: u, password: p, branch })).j.token;
// v2.42: a POS sale needs an open shift (each terminal has its own drawer), so the test opens one first
const ensureShift = async (tok) => { const cur = await call('GET', '/shifts/current', tok); if (!(cur.j && (cur.j.id || (cur.j.shift && cur.j.shift.id)))) await call('POST', '/shifts/open', tok, { cashier_name: 'اختبار', opening_cash: 1000 }); };
const sellQty = async (tok, qty) => {
  await ensureShift(tok);
  const list = (await call('GET', '/products', tok)).j; const prods = list.products || list;
  const p = prods.find(x => x.price > 0 && !x.daily_price && !x.track_stock && !x.is_tray && !(x.max_qty > 0));
  return call('POST', '/orders', tok, { order_type: 'takeaway', items: [{ product_id: p.id, qty }] });
};
test('الافتراضي هو الأرقام القديمة', async () => {
  const own = await login('owner', 'demo-owner-123', 'b2');
  const g = (await call('GET', '/ops-settings', own)).j;
  assert.deepEqual([g.line_cap, g.login_max_fails, g.login_lock_min, g.session_hours], [100, 5, 10, 12]);
  assert.equal(g.can_edit, true);
});
test('الموظف والمدير 403 والقيمة ما اتغيرتش', async () => {
  const own = await login('owner', 'demo-owner-123', 'b2');
  for (const [u, p, br] of [['manager', 'demo-manager-123', 'b3'], ['cashier', 'demo-cashier-123', 'b1']]) {
    const t = await login(u, p, br);
    assert.equal((await call('PUT', '/ops-settings', t, { line_cap: 200 })).s, 403);
    assert.equal((await call('GET', '/ops-settings', t)).j.can_edit, false);
  }
  assert.equal((await call('GET', '/ops-settings', own)).j.line_cap, 100);
});
test('الحدود الدنيا في الكود: أقل من الحد أو برا المدى مرفوض ومفيش حاجة بتتغير', async () => {
  const own = await login('owner', 'demo-owner-123', 'b2');
  const before = JSON.stringify((await call('GET', '/ops-settings', own)).j);
  for (const b of [{ line_cap: 19 }, { line_cap: 201 }, { login_max_fails: 2 }, { login_lock_min: 4 }, { session_hours: 13 }, { session_hours: 0 }, { line_cap: 'x' }, { line_cap: 50, login_max_fails: 2 }])
    assert.equal((await call('PUT', '/ops-settings', own, b)).s, 400, JSON.stringify(b));
  assert.equal(JSON.stringify((await call('GET', '/ops-settings', own)).j), before);
});
test('سقف البند: بيتغير والباقي زي ما هو (عزل) والتغيير في السجل', async () => {
  const own = await login('owner', 'demo-owner-123', 'b2');
  const rulesBefore = JSON.stringify((await call('GET', '/charge-rules', own)).j);
  const ok2 = await sellQty(own, 2); assert.equal(ok2.s < 300, true);
  const totalBefore = (ok2.j.order || ok2.j).total;
  assert.equal((await sellQty(own, 101)).s, 400, 'الافتراضي 100 بيرفض 101');
  assert.equal((await call('PUT', '/ops-settings', own, { line_cap: 150 })).s, 200);
  assert.equal((await sellQty(own, 101)).s < 300, true, 'بعد 150 بيقبل 101');
  assert.equal((await call('PUT', '/ops-settings', own, { line_cap: 20 })).s, 200);
  assert.equal((await sellQty(own, 21)).s, 400, 'بعد 20 بيرفض 21');
  const again = await sellQty(own, 2); assert.equal((again.j.order || again.j).total, totalBefore, 'طلب عادي نفس الإجمالي');
  assert.equal(JSON.stringify((await call('GET', '/charge-rules', own)).j), rulesBefore, 'الضريبة والخدمة زي ما هي');
  const log = JSON.stringify((await call('GET', '/audit', own)).j);
  assert.match(log, /ops_line_cap 100 -> 150/);
  await call('PUT', '/ops-settings', own, { line_cap: 100 });
});
