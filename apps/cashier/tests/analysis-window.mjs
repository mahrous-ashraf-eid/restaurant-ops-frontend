// نافذة «آخر N يوم» في تحليل المنيو لازم تتحسب بالوقت المحلي (created_at متخزّن محلي)، مش UTC.
// DB_PATH=<fresh seeded db> TZ=Africa/Cairo PORT=4651 node server/index.js ثم نفس DB_PATH للاختبار.
// طلب عمره 30 يوم إلا ساعة (جوه النافذة) وطلب عمره 30 يوم وساعة (برّه): لازم الكمية = 1 مش 4.
import Database from 'better-sqlite3';
const B = 'http://localhost:4651/api'; const H = (t) => ({ 'content-type': 'application/json', authorization: 'Bearer ' + t });
const api = async (m, p, t, b) => { const r = await fetch(B + p, { method: m, headers: H(t), body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch (_) {} return { s: r.status, j }; };
let pass = 0, tot = 0; const ok = (n, c, d = '') => { tot++; if (c) pass++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' ' + d)); };
const db = new Database(process.env.DB_PATH);
const tok = (await api('POST', '/auth/login', null, { username: 'owner', password: 'demo-owner-123', branch: 'b3' })).j.token;
const fmt = (d) => { const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; };
const prods = (await api('GET', '/products', tok)).j; const p = (prods.products || prods).find((x) => !x.daily_price && x.price > 0);
await api('POST', '/shifts/open', tok, { cashier_name: 'اختبار', opening_cash: 100 });
const mk = async (qty) => { const o = (await api('POST', '/orders', tok, { order_type: 'takeaway', items: [{ product_id: p.id, qty }] })).j; const id = o.id ?? o.order.id, t = o.total ?? o.order.total; const r = await api('POST', `/orders/${id}/pay`, tok, { payments: [{ method: 'cash', amount: t }] }); return { id, s: r.s }; };
const A = await mk(1), Bo = await mk(3);
ok('2 orders paid', A.s < 300 && Bo.s < 300, [A.s, Bo.s]);
const back = (id, when) => db.prepare('UPDATE orders SET paid_at=?, created_at=? WHERE id=?').run(when, when, id);
const H1 = 3600000, D30 = 30 * 86400000;
back(A.id, fmt(new Date(Date.now() - D30 + H1)));
back(Bo.id, fmt(new Date(Date.now() - D30 - H1)));
const r = await api('GET', '/analysis/menu-engineering', tok);
const row = (r.j.items || []).find((i) => i.id === p.id);
ok('menu-engineering answers', r.s === 200 && !!row, r.s);
ok('الطلب اللي عمره 30 يوم وساعة بره النافذة (الكمية 1 مش 4)', row && row.qty === 1, row && row.qty);
console.log(`${pass} ناجح من ${tot}`); process.exit(pass === tot ? 0 : 1);
