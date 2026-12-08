// PUT /api/settings refuses bad numbers (VAT -100, text, huge, objects) and changes nothing; good values save. Throwaway server only.
const B = `http://127.0.0.1:${process.env.SMOKE_PORT || 4619}`; let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : (fail++, console.log('FAIL', n, x)); };
const call = async (m, p, b, t) => { const r = await fetch(B + p, { method: m, headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch (e) {} return { s: r.status, j }; };
const L = await call('POST', '/api/auth/login', { username: 'owner', pin: '2222', branch: 'b1' }); const t = L.j.token;
const before = JSON.stringify((await call('GET', '/api/settings', null, t)).j);
for (const b of [{ vat_rate: '-100' }, { vat_rate: 'abc' }, { vat_rate: 5000 }, { default_delivery_fee: -5 }, { daily_sales_target: 'x' }, { fraud_window_days: 0 }, { store_name_ar: { a: 1 } }, { vat_rate: '14', default_delivery_fee: '-1' }]) {
  const r = await call('PUT', '/api/settings', b, t); ok('refused ' + JSON.stringify(b), r.s === 400, r.s);
}
ok('nothing changed', JSON.stringify((await call('GET', '/api/settings', null, t)).j) === before);
let r = await call('PUT', '/api/settings', { vat_rate: '14', default_delivery_fee: '25', daily_sales_target: '' }, t); ok('good values save', r.s === 200 && String(r.j.vat_rate) === '14', r.s);
console.log(pass + ' pass ' + fail + ' fail'); process.exit(fail ? 1 : 0);
