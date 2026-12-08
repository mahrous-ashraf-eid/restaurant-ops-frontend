// Full stocktake sheet + month-end close (figures, checks, lock). Own throw-away DB and port.
const { spawn } = require('child_process'); const fs = require('fs'), os = require('os'), path = require('path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stc-')), PORT = 4962;
const srv = spawn(process.execPath, ['--no-warnings', 'server.js'], { cwd: path.join(__dirname, '..', 'backend'), env: { ...process.env, PORT, COST_DB: path.join(dir, 'c.db'), COST_PASSWORD: 'demo1234', STAFF_PASSWORD: 'staff1234' }, stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); let pass = 0, fail = 0; const ok = (n, c, x = '') => { c ? (pass++, console.log('PASS', n)) : (fail++, console.log('FAIL', n, x)); };
const B = 'http://127.0.0.1:' + PORT;
const sess = async (user, password) => { const r = await fetch(B + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'cost-app' }, body: JSON.stringify({ user, username: user, password }) }); const c = (r.headers.getSetCookie ? r.headers.getSetCookie() : []).map((x) => x.split(';')[0]).join('; '); const h0 = { cookie: c, 'x-requested-with': 'cost-app', 'content-type': 'application/json' }; return { st: r.status, g: (p) => fetch(B + p, { headers: h0 }).then(async (x) => ({ s: x.status, j: await x.json().catch(() => null) })), p: (p, b) => fetch(B + p, { method: 'POST', headers: { ...h0, 'x-idempotency-key': 'k' + Math.random().toString(36).slice(2) + Date.now() }, body: JSON.stringify(b) }).then(async (x) => ({ s: x.status, j: await x.json().catch(() => null) })) }; };
(async () => {
  for (let i = 0; i < 40; i++) { try { await fetch(B + '/api/health'); break; } catch { await sleep(250); } }
  const o = await sess('', 'demo1234'); ok('owner login', o.st === 200);
  const brs = (await o.g('/api/branches')).j; const t = brs.find((b) => b.name === 'فرع ١'), d = brs.find((b) => b.name === 'فرع ٢');
  const items = (await o.g('/api/items')).j;
  // full sheet: blind for staff, with system qty for owner
  const sh = await o.g('/api/stocktake-sheet?branch=' + t.id); ok('sheet lists all items', sh.s === 200 && sh.j.items.length === items.length && sh.j.blind === true);
  const shs = await o.g('/api/stocktake-sheet?branch=' + t.id + '&with_system=1'); ok('owner sheet can show system qty', shs.j.items.every((i) => typeof i.system_qty === 'number'));
  // submit a count: two items short, rest equal
  const lines = shs.j.items.map((i) => ({ item_id: i.id, counted_qty: i.id === items[0].id ? i.system_qty - 2 : i.id === items[1].id ? i.system_qty : i.system_qty }));
  const sub = await o.p('/api/stocktake', { branch_id: t.id, note: 'جرد تجريبي', lines });
  ok('stocktake accepted', sub.s === 200 && sub.j.session_id > 0, JSON.stringify(sub.j).slice(0, 200));
  ok('shortage counted', sub.j.short === 1 && sub.j.matched === items.length - 1, JSON.stringify({ s: sub.j.short, m: sub.j.matched }));
  ok('shortage posted as waste', Math.abs(sub.j.diff_cost + 2 * items[0].avg_cost) < 0.01, sub.j.diff_cost);
  const bad = await o.p('/api/stocktake', { branch_id: t.id, lines: [{ item_id: items[0].id, counted_qty: -5 }] }); ok('negative count refused', bad.s === 400);
  const dup = await o.p('/api/stocktake', { branch_id: t.id, lines: [{ item_id: items[0].id, counted_qty: 1 }, { item_id: items[0].id, counted_qty: 2 }] }); ok('duplicate item refused', dup.s === 400);
  const list = await o.g('/api/stocktakes'); ok('session listed', list.s === 200 && list.j.length === 1 && list.j[0].uncounted === 0);
  // month close
  const mc = await o.g('/api/month-close?ym=2026-10&branch=' + t.id); ok('figures come back', mc.s === 200 && typeof mc.j.actual_cogs === 'number' && Array.isArray(mc.j.checks), JSON.stringify(mc.j).slice(0, 200));
  ok('figures balanced: actual = open + purchases + gain - close', Math.abs(mc.j.actual_cogs - (mc.j.open_value + mc.j.purchases_value + mc.j.count_gain_value - mc.j.close_value)) < 0.02, JSON.stringify(mc.j).slice(0, 300));
  const cur = new Date().toISOString().slice(0, 7);
  ok('current month cannot be closed', (await o.p('/api/month-close', { ym: cur, branch_id: t.id })).s === 409);
  const cl = await o.p('/api/month-close', { ym: '2026-10', branch_id: t.id, note: 'قفل تجريبي' }); ok('month closed', cl.s === 200, JSON.stringify(cl));
  const again = await o.g('/api/month-close?ym=2026-10&branch=' + t.id); ok('closed figures are the frozen snapshot', again.j.closed === true && again.j.ym === '2026-10');
  ok('cannot close twice', (await o.p('/api/month-close', { ym: '2026-10', branch_id: t.id })).s === 409);
  ok('reopen works', (await o.p('/api/month-close/reopen', { ym: '2026-10', branch_id: t.id })).s === 200);
  ok('after reopen it is live again', (await o.g('/api/month-close?ym=2026-10&branch=' + t.id)).j.closed === false);
  // staff isolation
  const mk = await o.p('/api/users', { username: 'stt', name: 's', branch_id: t.id, password: 'Staff-pass-12345', role: 'staff' });
  const s = await sess('stt', 'Staff-pass-12345'); await s.p('/api/password', { old: 'Staff-pass-12345', new: 'Staff-pass-12345x9' }); const s2 = await sess('stt', 'Staff-pass-12345x9');
  const ssh = await s2.g('/api/stocktake-sheet?branch=' + d.id); ok('staff sheet is forced to own branch and blind', ssh.s === 200 && ssh.j.branch.id === t.id && ssh.j.blind === true);
  const st2 = await s2.p('/api/stocktake', { branch_id: d.id, lines: [{ item_id: items[0].id, counted_qty: 1 }] }); ok('staff count for another branch refused', st2.s === 403);
  ok('staff cannot close a month', (await s2.p('/api/month-close', { ym: '2026-10', branch_id: t.id })).s === 403);
  console.log(`stocktake-close: ${pass} pass, ${fail} fail`); srv.kill(); process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('ERR', e); srv.kill(); process.exit(1); });
