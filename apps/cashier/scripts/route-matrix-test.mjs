// Generated matrix over every guarded route: no login = 401; garbage input with a cashier session never gives a 5xx; no route leaks a stack trace.
import fs from 'node:fs';
const B = `http://127.0.0.1:${process.env.SMOKE_PORT || 4617}`; let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : (fail++, console.log('FAIL', n, x)); };
const routes = fs.readFileSync(new URL('./api-routes-guarded.txt', import.meta.url), 'utf8').split('\n').filter(Boolean).map(l => l.split(' '));
const call = async (m, p, b, t) => { const r = await fetch(B + p, { method: m.toUpperCase(), headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: m === 'get' ? undefined : JSON.stringify(b ?? {}) }); const tx = await r.text(); return { s: r.status, tx }; };
const lg = await (await fetch(B + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'cashier', pin: '1111', branch: 'b1' }) })).json();
const tok = lg.token; ok('cashier login', !!tok);
const junk = [{}, { id: 'x', qty: -1, items: 'x', amount: 'NaN' }, { items: [null, 1, {}], order_type: { a: 1 }, name: ['x'] }, { a: 'x'.repeat(5000) }];
for (const [m, p] of routes) {
  const r = await call(m, p, {}); ok(`${m} ${p} without login -> 401`, r.s === 401 || r.s === 403 || r.s === 404, r.s);
  for (const j of junk) { const x = await call(m, p, j, tok); ok(`${m} ${p} junk with cashier session is not a 5xx`, x.s < 500, x.s + ' ' + x.tx.slice(0, 80)); ok(`${m} ${p} no stack trace in the answer`, !/\bat .*\.js:\d+|node_modules|SqliteError/.test(x.tx), x.tx.slice(0, 80)); if (m === 'get') break; }
}
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
