// Role-tailored assistant test: real temp accounts per role on the rig,
// scope assertions, then cleanup. User instruction 27 Nov.
const BASE = 'http://127.0.0.1:4601';
const j = (r) => r.json();
const login = async (user_id, pin) => {
  for (let i = 0; i < 3; i++) {
    const r = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user_id, pin, branch: 'b1' }) });
    const d = await r.json();
    if (d.token) return d.token;
    if (r.status === 429) { await new Promise(s => setTimeout(s, 65000)); continue; }
    throw new Error('login failed u' + user_id + ': ' + JSON.stringify(d));
  }
  throw new Error('login retries exhausted u' + user_id);
};
const call = (token, method, path, body) => fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: body ? JSON.stringify(body) : undefined }).then(j);

let pass = 0, fail = 0;
const check = (name, cond, detail) => { if (cond) { pass++; console.log('PASS', name, '—', String(detail).slice(0, 130)); } else { fail++; console.log('FAIL', name, '—', String(detail).slice(0, 200)); } };

const owner = await login(1, '2222');
const roles = [
  { key: 'manager', pin: '4321', expect: ['sales','open_orders','shift','delivery','kitchen','tables','top_items','sold_out','low_stock','attendance','vault','warehouse'], inAr: 'تحصيلات النهارده؟', inEn: "Today's attendance?", outQ: null },
  { key: 'hr_manager', pin: '4322', expect: ['attendance','shift'], inAr: 'حضور النهارده؟', inEn: 'Shift status?', outQ: 'مبيعات النهارده؟' },
  { key: 'stock_keeper', pin: '4323', expect: ['low_stock','sold_out','warehouse'], inAr: 'إيه النواقص؟', inEn: 'Is the warehouse linked?', outQ: 'حالة الوردية؟' },
  { key: 'driver', pin: '4324', expect: ['delivery'], inAr: 'الدليفري شغال إزاي؟', inEn: 'delivery status?', outQ: 'حضور النهارده؟' },
  { key: 'employee', pin: '4325', expect: [], inAr: null, inEn: null, outQ: 'مبيعات النهارده؟' },
];
const created = [];
for (const r of roles) {
  const u = await call(owner, 'POST', '/api/users', { name: 'تست مساعد مؤقت ' + r.key, role: r.key, pin: r.pin });
  if (!u.id) { check('create ' + r.key, false, JSON.stringify(u)); continue; }
  created.push(u.id);
  check('create ' + r.key, true, 'id ' + u.id);
  const tok = await login(u.id, r.pin);
  const topics = (await call(tok, 'GET', '/api/assistant/topics?lang=ar')).topics.map(t => t.id).sort();
  check(r.key + ' topics exact', JSON.stringify(topics) === JSON.stringify([...r.expect].sort()), topics.join(','));
  const help = await call(tok, 'POST', '/api/assistant/ask', { q: 'مساعدة' });
  const bullets = (help.answer.match(/•/g) || []).length;
  check(r.key + ' help scoped', help.intent === 'help' && bullets === r.expect.length, 'intent=' + help.intent + ' bullets=' + bullets + '/' + r.expect.length);
  if (r.inAr) {
    const a = await call(tok, 'POST', '/api/assistant/ask', { q: r.inAr });
    check(r.key + ' in-scope AR answered', !a.denied && a.intent !== 'unknown', a.answer);
  }
  if (r.inEn) {
    const a = await call(tok, 'POST', '/api/assistant/ask', { q: r.inEn });
    check(r.key + ' in-scope EN answered', !a.denied && a.intent !== 'unknown', a.answer);
  }
  if (r.outQ) {
    const a = await call(tok, 'POST', '/api/assistant/ask', { q: r.outQ });
    check(r.key + ' out-of-scope DENIED', a.denied === true, a.answer);
  }
}
// cleanup: deactivate every temp account, then verify
for (const id of created) await call(owner, 'PUT', '/api/users/' + id, { is_active: 0 });
const users = await call(owner, 'GET', '/api/users');
const stillActive = users.filter(u => created.includes(u.id) && u.is_active);
check('cleanup: temp accounts deactivated', stillActive.length === 0, created.length + ' deactivated, active left: ' + stillActive.length);
// verify a deactivated account can no longer log in
try {
  await login(created[0], '4321');
  check('cleanup: deactivated login blocked', false, 'login still worked');
} catch (e) {
  check('cleanup: deactivated login blocked', true, e.message.slice(0, 80));
}
console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
