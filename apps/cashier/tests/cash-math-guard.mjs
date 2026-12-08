// v2.24: عهدة افتتاح الوردية وتقفيلة اليوم — حارس على مدخلات الفلوس وتطابق تقريرين لنفس اليوم.
// بيشتغل على قاعدة مؤقتة (DB_PATH من run-with-server) وبقيم اختبار بس.
import test from 'node:test';
import assert from 'node:assert/strict';

const B = 'http://localhost:' + (process.env.PORT || 4664) + '/api';
const call = async (m, p, tok, body) => {
  const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
  return { s: r.status, j };
};
let earlierShiftExpected = 0; // إجمالي متوقع الورديات السابقة في نفس اليوم (تقفيلة اليوم تراكمية)
const login = async () => (await call('POST', '/auth/login', null, { username: 'owner', password: 'demo-owner-123', branch: 'b2' })).j.token;

test('عهدة الوردية: نص مش رقم مرفوض ومابيفتحش وردية', async () => {
  const tok = await login();
  const r = await call('POST', '/shifts/open', tok, { cashier_name: 'كاشير اختبار', opening_cash: 'abc' });
  assert.equal(r.s, 400);
  assert.equal(r.j.code, 'bad_opening_cash');
  const cur = await call('GET', '/shifts/current', tok);
  assert.equal(cur.j, null, 'مفيش وردية اتفتحت بالمدخل الغلط');
});

test('عهدة الوردية: مبلغ سالب مرفوض', async () => {
  const tok = await login();
  const r = await call('POST', '/shifts/open', tok, { cashier_name: 'كاشير اختبار', opening_cash: -5000 });
  assert.equal(r.s, 400);
  assert.equal(r.j.code, 'bad_opening_cash');
});

test('عهدة الوردية: مبلغ صحيح بيتحفظ زي ما هو', async () => {
  const tok = await login();
  const r = await call('POST', '/shifts/open', tok, { cashier_name: 'كاشير اختبار', opening_cash: 500 });
  assert.equal(r.s, 201);
  assert.equal(r.j.opening_cash, 500);
});

test('تقفيلة اليوم وإقفال الوردية بيطلعوا نفس المتوقع لنفس اليوم (الإيداع بيزوّد مش بيقلل)', async () => {
  const tok = await login();
  const prods = (await call('GET', '/products', tok)).j;
  const list = prods.products || prods;
  const p = list.find((x) => x.price > 0 && !x.daily_price && !x.track_stock);
  assert.ok(p, 'محتاج صنف بسعر ثابت وغير متتبع للمخزون');
  const o = await call('POST', '/orders', tok, { order_type: 'takeaway', items: [{ product_id: p.id, qty: 1 }] });
  const id = o.j.id ?? o.j.order?.id;
  const total = o.j.total ?? o.j.order?.total;
  await call('POST', `/orders/${id}/pay`, tok, { payments: [{ method: 'cash', amount: total }] });
  const v = await call('POST', '/vault', tok, { kind: 'collect', method: 'cash', amount: 200, note: 'إيداع اختبار' });
  assert.equal(v.s, 201);
  const counted = 500 + total + 200; // العهدة + بيع كاش + إيداع
  const closed = await call('POST', '/shifts/close', tok, { closing_cash: counted, notes: 'اختبار' });
  assert.equal(closed.s, 200);
  const shiftExpected = closed.j.expected_cash;
  assert.equal(shiftExpected, counted, 'إقفال الوردية: المتوقع = العهدة + الكاش + الإيداع');
  assert.equal(closed.j.difference, 0, 'العدّ الصح مفيش فرق');
  const dc = await call('GET', '/day-close/preview', tok);
  assert.equal(dc.j.z.cash.expected, shiftExpected, 'تقفيلة اليوم لازم تطابق إقفال الوردية');
  assert.equal(dc.j.z.cash_variance, 0, 'مفيش فرق خزنة وهمي في تقفيلة اليوم');
  earlierShiftExpected = shiftExpected;
  const rec = await call('GET', '/cash-recon', tok);
  if (rec.j.breakdown) assert.equal(rec.j.breakdown.expected, counted, 'شاشة استواء الخزنة بنفس الرقم');
});

test('كاش الطيار: اللي مع الطيار ومتسلّمش مابيتحسبش متوقع، واللي اتسلّم بيتحسب', async () => {
  const tok = await login();
  const pr = (await call('GET', '/products', tok)).j; const list = pr.products || pr || [];
  const p = list.find((x) => x.price > 0 && !x.daily_price && !x.track_stock) || list.find((x) => x.price > 0);
  const dr = (await call('GET', '/drivers', tok)).j; const drivers = dr.drivers || dr || [];
  const drv = drivers[0];
  assert.ok(p && drv, 'محتاج صنف وطيار للاختبار');
  await call('POST', '/shifts/open', tok, { cashier_name: 'كاشير اختبار', opening_cash: 500 });
  const o = await call('POST', '/orders', tok, { order_type: 'delivery', items: [{ product_id: p.id, qty: 1 }], delivery_phone: '01000000999', delivery_name: 'عميل اختبار', delivery_address: 'عنوان اختبار' });
  assert.ok(o.s === 200 || o.s === 201, 'إنشاء طلب الدليفري: ' + JSON.stringify(o.j).slice(0, 120));
  const id = o.j.id ?? o.j.order?.id, total = o.j.total ?? o.j.order?.total;
  const paid = await call('POST', `/orders/${id}/pay`, tok, { payments: [{ method: 'cash', amount: total }] });
  assert.equal(paid.s, 200, 'دفع الطلب: ' + JSON.stringify(paid.j).slice(0, 120));
  await call('POST', `/orders/${id}/assign-driver`, tok, { driver_id: drv.id });
  await call('POST', `/orders/${id}/delivery-status`, tok, { status: 'delivered' });
  const closed = await call('POST', '/shifts/close', tok, { closing_cash: 500, notes: 'اختبار طيار' });
  assert.equal(closed.j.expected_cash, 500, 'كاش الطيار بره الخزنة مايتحسبش في المتوقع');
  assert.equal(closed.j.difference, 0, 'مفيش عجز وهمي على الكاشير');
  const dc = await call('GET', '/day-close/preview', tok);
  assert.equal(dc.j.z.cash.expected, earlierShiftExpected + 500, 'تقفيلة اليوم = مجموع الورديات بنفس القاعدة');
  assert.equal(dc.j.z.cash.rider_held, total, 'كاش الطيار ظاهر كرقم منفصل');
  await call('POST', '/shifts/open', tok, { cashier_name: 'كاشير اختبار', opening_cash: 500 });
  await call('POST', `/drivers/${drv.id}/settle`, tok, { counted: total, note: 'تسليم اختبار' });
  const closed2 = await call('POST', '/shifts/close', tok, { closing_cash: 500 + total, notes: 'اختبار تسليم' });
  assert.equal(closed2.j.expected_cash, 500 + total, 'الكاش اللي اتسلّم دخل الخزنة والمتوقع');
  assert.equal(closed2.j.difference, 0, 'مفيش فرق بعد التسليم');
});
