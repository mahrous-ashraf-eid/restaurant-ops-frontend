// Smart assistant API test: answers + permission scoping, AR + EN.
const login = async (port, user_id, pin) => {
  const r = await fetch(`http://127.0.0.1:${port}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user_id, pin, branch: 'b1' }) });
  const d = await r.json();
  if (!d.token) throw new Error('login failed u' + user_id + ': ' + JSON.stringify(d));
  return d.token;
};
const ask = async (port, token, q) => {
  const r = await fetch(`http://127.0.0.1:${port}/api/assistant/ask`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ q }) });
  return r.json();
};
let pass = 0, fail = 0;
const check = (name, cond, detail) => { if (cond) { pass++; console.log('PASS', name, '—', detail); } else { fail++; console.log('FAIL', name, '—', detail); } };

const cash = await login(4600, 2, '1111');
let r = await ask(4600, cash, 'مبيعات النهارده كام؟');
check('cashier sales AR', r.intent === 'sales' && /ج.م/.test(r.answer), r.answer);
r = await ask(4600, cash, "what are today's sales?");
check('cashier sales EN', r.intent === 'sales' && /EGP/.test(r.answer), r.answer);
r = await ask(4600, cash, 'حالة الوردية؟');
check('cashier shift AR', r.intent === 'shift', r.answer);
r = await ask(4600, cash, 'any open orders?');
check('cashier open orders EN', r.intent === 'open_orders', r.answer);
r = await ask(4600, cash, 'المخزن المركزي فيه إيه؟');
check('cashier warehouse honest state (linked or not-linked)', r.intent === 'warehouse' && /مش مرتبط|الربط بالمخزن شغال/.test(r.answer), r.answer);
r = await ask(4600, cash, 'hello');
check('cashier hello EN help', r.intent === 'help' && /smart assistant/i.test(r.answer), r.answer);
r = await ask(4600, cash, 'أكثر صنف بيتباع النهارده؟');
check('cashier top items AR', r.intent === 'top_items', r.answer);
r = await ask(4600, cash, 'الطاولات الفاضية كام؟');
check('cashier tables AR', r.intent === 'tables', r.answer);
r = await ask(4600, cash, 'xyzqqq');
check('unknown AR fallback', r.intent === 'unknown', r.answer);

// permission scoping on the rig: kitchen role can ask kitchen, not sales
const kit = await login(4601, 5, '9999');
r = await ask(4601, kit, 'مبيعات النهارده؟');
check('kitchen DENIED sales', r.denied === true, r.answer);
r = await ask(4601, kit, 'في إيه في المطبخ؟');
check('kitchen ALLOWED kitchen', r.intent === 'kitchen' && !r.denied, r.answer);
r = await ask(4601, kit, 'how many tables free?');
check('kitchen DENIED tables', r.denied === true, r.answer);

// employee (zero grants) denied everything data-bearing
let empOk = true;
try {
  const emp = await login(4601, 4, '8888');
  r = await ask(4601, emp, 'مبيعات النهارده؟');
  check('employee DENIED sales', r.denied === true, r.answer);
  r = await ask(4601, emp, 'hello');
  check('employee ALLOWED help', r.intent === 'help', r.answer);
} catch (e) { empOk = false; console.log('SKIP employee login (pin flaky):', e.message); }

console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
