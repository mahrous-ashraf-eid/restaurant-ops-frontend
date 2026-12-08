// محل (retail) folded into تيك أواي: legacy clients and old rows keep working.
const B = 'http://127.0.0.1:' + (process.env.SMOKE_PORT || 4613) + '/api'; let p = 0, f = 0;
const ok = (n, c, d) => { c ? p++ : (f++, console.log('FAIL', n, d ?? '')); };
const H = t => ({ 'content-type': 'application/json', authorization: 'Bearer ' + t });
const lg = await (await fetch(B + '/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'fh' }, body: JSON.stringify({ username: 'cashier', pin: '1111', branch: 'b1' }) })).json();
const t = lg.token;
const mk = async (body) => (await fetch(B + '/orders', { method: 'POST', headers: H(t), body: JSON.stringify({ items: [{ product_id: 1, qty: 1 }], ...body }) })).json();
const a = await mk({}); ok('default type is takeaway', a.order_type === 'takeaway', JSON.stringify(a).slice(0, 150));
const b = await mk({ order_type: 'retail' }); ok('legacy retail stored as takeaway', b.order_type === 'takeaway', JSON.stringify(b).slice(0, 150));
const c = await mk({ order_type: 'takeaway' }); ok('takeaway stays', c.order_type === 'takeaway');
const d = await mk({ order_type: 'bogus' }); ok('bogus type refused with 400 message', !d.id && /نوع الطلب/.test(d.error || ''), JSON.stringify(d).slice(0, 120));
const { default: Database } = await import('better-sqlite3');
const dbf = process.env.DB_PATH; if (dbf) { const x = new Database(dbf); const n = x.prepare("SELECT COUNT(*) c FROM orders WHERE order_type='retail'").get().c; ok('no retail rows remain after saved orders', n === 0, n); x.close(); }
console.log(p + ' passed, ' + f + ' failed'); process.exit(f ? 1 : 0);
