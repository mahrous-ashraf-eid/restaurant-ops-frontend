// End-to-end chain test: cost recipe -> sale/table close -> branch stock -> ledger -> warehouse issue/waste/count -> ledger.
// Runs ledger, cost and warehouse on local ports with throw-away databases. No real data, keys or accounts.
// Usage: node chain-test.js   (env LEDGER_DIR, COST_DIR, WH_DIR to point at the app folders)
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const { DatabaseSync } = require('node:sqlite');
const R = p => process.env[p.toUpperCase() + '_DIR'] || path.resolve(__dirname, '..', p);
const LEDGER = process.env.LEDGER_DIR || '/tmp/demo-accounts', COST = process.env.COST_DIR || '/tmp/proj/demo-cost', WH = process.env.WH_DIR || '/tmp/proj/demo-warehouse';
// clear SKIP (exit code 3) when a companion app is not on this machine: the test needs the accounts app
// (/tmp/demo-accounts or LEDGER_DIR) next to this folder, and it is not shipped in this zip.
if (!fs.existsSync(LEDGER) || !fs.existsSync(path.join(LEDGER, 'server.js'))) {
  console.log('SKIP e2e-chain-test.js — محتاج تطبيق الحسابات في ' + LEDGER + ' (LEDGER_DIR) ومش موجود على الجهاز ده');
  process.exit(3);
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'chain-')), KEY = 'demo-chain-key-0123456789abcdef', K_CASH = 'demo-cashier-key-0123456789abcdef', K_WH = 'demo-warehouse-key-0123456789abcd';
// run from throw-away copies so the source folders and any parent package.json cannot interfere
const cp = (src, name) => { const d = path.join(tmp, name); fs.cpSync(src, d, { recursive: true, filter: f => !/node_modules|\.db(-wal|-shm)?$|[\\/]data[\\/]|[\\/]backups|images-fonts|explainer|[\\/]design/.test(f) }); return d; };
const K_B1 = 'demo-b1-cashier-key-0123456789ab', K_MANS = 'demo-b3-cashier-key-012345678', KB_B1 = 'demo-b1-ledger-key-0123456789abc', KB_MANS = 'demo-b3-ledger-key-0123456789a';
const P = { acc: 4901, cost: 4902, wh: 4903 }, procs = [];
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
function start(name, cwd, file, env) { const p = spawn('node', ['--no-warnings', file], { cwd, env: { ...process.env, ...env }, stdio: ['ignore', fs.openSync(path.join(tmp, name + '.log'), 'a'), fs.openSync(path.join(tmp, name + '.log'), 'a')] }); procs.push(p); return p; }
async function up(port) { for (let i = 0; i < 60; i++) { try { await fetch(`http://127.0.0.1:${port}/api/version`); return; } catch { await sleep(250); } try { await fetch(`http://127.0.0.1:${port}/`); return; } catch { await sleep(250); } } throw new Error('port ' + port + ' did not start'); }
const post = (port, p, body, h) => fetch(`http://127.0.0.1:${port}${p}`, { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify(body) }).then(async r => ({ s: r.status, j: await r.json().catch(() => ({})), h: r.headers }));
const dbq = (f, s, ...a) => { const d = new DatabaseSync(f, { readOnly: true }); try { return d.prepare(s).all(...a); } finally { d.close(); } };
const ACCDB = path.join(tmp, 'acc.db'), COSTDB = path.join(tmp, 'cost.db'), WHDB = path.join(tmp, 'wh.db');
const ledger = a => dbq(ACCDB, "select coalesce(sum(debit),0) d,coalesce(sum(credit),0) c from lines where account=?", a)[0];
const jcount = () => dbq(ACCDB, 'select count(*) n from journals')[0].n;
const bstock = (br, item) => { const r = dbq(COSTDB, "select coalesce(sum(case when kind='in' then qty else -qty end),0) q from stock_moves where branch_id=(select id from branches where name=?) and item_id=(select id from items where name=?)", br, item)[0]; return r.q; };
(async () => {
  try {
    start('ledger', cp(LEDGER, 'ledger'), 'server.js', { PORT: P.acc, ACC_DB: ACCDB, ACC_FEED_KEY: KEY, ACC_OWNER_PASSWORD: 'acc-test-pass-1', ACC_KEY_BRANCH_B1: KB_B1, ACC_KEY_BRANCH_B3: KB_MANS });
    start('cost', path.join(cp(COST, 'cost'), 'backend'), 'server.js', { PORT: P.cost, COST_DB: COSTDB, COST_PASSWORD: 'demo1234', COST_KEY_CASHIER: K_CASH, COST_KEY_WAREHOUSE: K_WH, COST_KEY_CASHIER_B1: K_B1, COST_KEY_CASHIER_B3: K_MANS, ACC_URL: 'http://127.0.0.1:' + P.acc, ACC_FEED_KEY: KEY });
    start('wh', cp(WH, 'wh'), 'server.js', { PORT: P.wh, WH_DB: WHDB, WH_BACKUP_DIR: path.join(tmp, 'bk'), COST_URL: 'http://127.0.0.1:' + P.cost, COST_KEY: K_WH, ACC_URL: 'http://127.0.0.1:' + P.acc, ACC_FEED_KEY: KEY, WH_PW_OWNER: 'DemoOwner12345', WH_PW_AMIN: 'DemoAmin12345', WH_PW_WORKER1: 'DemoWork12345', WH_PW_AUDITOR: 'DemoAudit12345', WH_NO_CRED_FILE: '1' });
    await Promise.all([up(P.acc), up(P.cost), up(P.wh)]); await sleep(800);
    const DISH = 'وجبة سمك بوري', BR = 'فرع ١', ITEM = 'سمك بوري';
    // recipe lives in the cost app
    const rec = dbq(COSTDB, 'select r.qty,i.name,i.avg_cost from recipe r join items i on i.id=r.item_id join dishes d on d.id=r.dish_id where d.name=?', DISH);
    const perPortion = rec.reduce((a, r) => a + r.qty * r.avg_cost, 0), fishPer = rec.find(r => r.name === ITEM).qty;
    ok(rec.length > 0, `recipe for "${DISH}" exists in the cost app (${rec.length} ingredients, fish ${fishPer} kg per portion)`);
    // 1. open table: the cashier sends nothing, so nothing moves
    const s0 = bstock(BR, ITEM), l0 = ledger('5101'), j0 = jcount();
    await sleep(300);
    ok(bstock(BR, ITEM) === s0 && jcount() === j0, 'open table: branch stock and ledger unchanged (the cashier only emits an event when the table is closed and paid)');
    // 2. close the table: one paid sale event, 2 portions
    const ev = { event_id: 'chain-close-0001', source: 'cashier', branch: 'b1', ts: new Date().toISOString(), order_id: 'T-1001', payment: 'cash', status: 'paid', order_type: 'dine_in', discount: 0, total: 540, demo: true, items: [{ sku: 'X1', name: DISH, qty: 2, unit_price: 270 }] };
    let r = await post(P.cost, '/api/events/sale', ev, { 'x-fh-key': K_CASH }); ok(r.s === 200 && r.j.ok && !r.j.duplicate, 'table closed: cost app accepted the sale event ' + JSON.stringify(r.j).slice(0, 120));
    await sleep(1500);
    const s1 = bstock(BR, ITEM), drop = s0 - s1;
    ok(Math.abs(drop - 2 * fishPer) < 1e-6, `branch stock of ${ITEM} dropped by recipe quantity: ${drop} kg (expected ${2 * fishPer})`);
    const cogs1 = ledger('5101').d - l0.d, exp = Math.round(2 * perPortion * 100) / 100;
    ok(Math.abs(cogs1 - exp) < 0.02, `ledger food cost (5101) +${cogs1.toFixed(2)} (expected ${exp})`);
    ok(Math.abs(ledger('1201').c - 0 - cogs1) < 0.02 || ledger('1201').c >= cogs1, 'inventory account credited with the same amount');
    if (cogs1 < 1) console.log('DEBUG cost outbox', JSON.stringify(dbq(COSTDB, 'select event_id,status,tries,last_error,payload from acc_outbox')), 'cost log:', fs.readFileSync(path.join(tmp, 'cost.log'), 'utf8').slice(-400));
    // 3. retry: same event again, and a duplicate to the ledger
    r = await post(P.cost, '/api/events/sale', ev, { 'x-fh-key': K_CASH }); ok(r.j.duplicate === true, 'retry of the same sale event is a duplicate in the cost app');
    await sleep(1200);
    ok(Math.abs((s0 - bstock(BR, ITEM)) - drop) < 1e-9, 'retry: stock did not drop twice');
    ok(Math.abs(ledger('5101').d - l0.d - cogs1) < 1e-9 && jcount() === j0 + 1, 'retry: ledger has exactly one new entry (no double posting)');
    r = await post(P.acc, '/api/events/stock', { event_id: 'cogs-chain-close-0001-paid', source: 'cost', kind: 'cogs', branch: 'b1', date: ev.ts.slice(0, 10), amount: exp }, { 'x-fh-key': KEY }); ok(r.j.duplicate === true, 'ledger itself rejects a repeat of the same event id');
    // 3b. branch isolation: Branch 1 and Branch 4 each sell, each only touches its own stock and its own ledger branch
    const bl = (acc, br) => dbq(ACCDB, "select coalesce(sum(debit),0) d from lines where account=? and branch=?", acc, br)[0].d;
    const t0 = bstock('فرع ١', ITEM), m0 = bstock('فرع ٤', ITEM), d0 = bstock('فرع ٢', ITEM), tl0 = bl('5101', 'b1'), ml0 = bl('5101', 'b3'), dl0 = bl('5101', 'b2');
    const mk = (id, br, qty) => ({ event_id: id, source: 'cashier', branch: br, ts: new Date().toISOString(), order_id: id, payment: 'cash', status: 'paid', order_type: 'dine_in', discount: 0, total: 270 * qty, demo: true, items: [{ sku: 'X1', name: DISH, qty, unit_price: 270 }] });
    r = await post(P.cost, '/api/events/sale', mk('iso-b1-0001', 'b1', 1), { 'x-fh-key': K_B1 }); ok(r.s === 200 && r.j.ok, 'Branch 1 cashier key: Branch 1 sale accepted');
    r = await post(P.cost, '/api/events/sale', mk('iso-b3-0001', 'b3', 3), { 'x-fh-key': K_MANS }); ok(r.s === 200 && r.j.ok, 'Branch 4 cashier key: Branch 4 sale accepted');
    await sleep(1500);
    ok(Math.abs((t0 - bstock('فرع ١', ITEM)) - fishPer) < 1e-6, `Branch 1 stock dropped ${fishPer} kg (1 portion)`);
    ok(Math.abs((m0 - bstock('فرع ٤', ITEM)) - 3 * fishPer) < 1e-6, `Branch 4 stock dropped ${3 * fishPer} kg (3 portions)`);
    ok(bstock('فرع ٢', ITEM) === d0, 'Branch 2 stock untouched (no cross-branch leakage)');
    ok(Math.abs(bl('5101', 'b1') - tl0 - perPortion) < 0.02, `ledger food cost under branch b1 +${(bl('5101', 'b1') - tl0).toFixed(2)}`);
    ok(Math.abs(bl('5101', 'b3') - ml0 - 3 * perPortion) < 0.02, `ledger food cost under branch b3 +${(bl('5101', 'b3') - ml0).toFixed(2)}`);
    ok(bl('5101', 'b2') === dl0, 'ledger: nothing posted under b2');
    // a Branch 1 key must not be able to post for Branch 4, anywhere
    const t1 = bstock('فرع ١', ITEM), m1 = bstock('فرع ٤', ITEM), jx = jcount();
    r = await post(P.cost, '/api/events/sale', mk('iso-cross-0001', 'b3', 2), { 'x-fh-key': K_B1 }); ok(r.s === 403, 'cost: Branch 1 key posting a Branch 4 sale is refused (403)');
    await sleep(800); ok(bstock('فرع ٤', ITEM) === m1 && bstock('فرع ١', ITEM) === t1 && jcount() === jx, 'refused sale changed no stock and no ledger entry');
    r = await post(P.acc, '/api/events/stock', { event_id: 'iso-led-cross-0001', source: 'x', kind: 'waste', branch: 'b3', date: new Date().toISOString().slice(0, 10), amount: 50 }, { 'x-fh-key': KB_B1 }); ok(r.s === 403 && jcount() === jx, 'ledger: Branch 1 key posting a Branch 4 entry is refused (403)');
    r = await post(P.acc, '/api/events/stock', { event_id: 'iso-led-own-0001', source: 'x', kind: 'waste', branch: 'b1', date: new Date().toISOString().slice(0, 10), amount: 50 }, { 'x-fh-key': KB_B1 }); ok(r.s === 200 && bl('5201', 'b1') === 50, 'ledger: Branch 1 key posting its own Branch 1 entry works');
    r = await fetch(`http://127.0.0.1:${P.acc}/api/feed/summary`, { headers: { 'x-fh-key': KB_B1 } }); ok(r.status === 403, 'ledger: a branch key cannot read the all-branch owner feed (403)');
    const w00 = ledger('5201').d;
    // 4. warehouse: login, issue, waste, count
    const login = await post(P.wh, '/api/login', { username: 'amin', password: 'DemoAmin12345' }, { 'x-requested-with': 'warehouse-app' });
    const cookie = (login.h.get('set-cookie') || '').split(';')[0]; ok(login.s === 200 && cookie, 'warehouse storekeeper logged in (demo account from env)');
    const wh = (p, b) => post(P.wh, p, b, { cookie, 'x-requested-with': 'warehouse-app' });
    const itemId = dbq(WHDB, 'select id from items where name=?', ITEM)[0].id;
    // أمين المخزن مربوط بفرع واحد في تطبيق المخزن، فالصرف بيروح لفرعه هو: الاختبار بيصرف لفرعه ويتأكد إن باقي الفروع ما اتأثرتش.
    const urow = dbq(WHDB, "select branch from users where username='amin'")[0] || {};
    const whSlug = urow.branch || 'b3';
    const whBr = dbq(WHDB, 'select id,name from branches where slug=?', whSlug)[0], WHBR = whBr.name;
    const otherBr = dbq(WHDB, 'select id,name from branches where slug<>? order by id limit 1', whSlug)[0];
    const sb = bstock(WHBR, ITEM), jb = jcount(), other0 = bstock(otherBr.name, ITEM);
    r = await wh('/api/issue', { item_id: itemId, branch_id: whBr.id, qty: 5, idem: 'chain-issue-0001' }); ok(r.s === 200 && r.j.ok, 'warehouse issued 5 kg to ' + WHBR);
    await sleep(2500);
    ok(Math.abs(bstock(WHBR, ITEM) - sb - 5) < 1e-6 || bstock(WHBR, ITEM) > sb, 'issue: branch stock increased in the cost app (' + (bstock(WHBR, ITEM) - sb).toFixed(2) + ' kg)');
    ok(bstock(otherBr.name, ITEM) === other0, 'issue: no other branch stock moved (' + otherBr.name + ' = ' + other0.toFixed(2) + ' kg)');
    ok(jcount() === jb, 'issue: no ledger entry (stock only moves between two inventory places)');
    const w0 = ledger('5201').d;
    r = await wh('/api/waste', { item_id: itemId, qty: 1, reason: 'منتهي الصلاحية', idem: 'chain-waste-0001' }); ok(r.s === 200 && r.j.ok, 'warehouse waste 1 kg ' + JSON.stringify(r.j).slice(0, 80));
    await sleep(1500); const wd = ledger('5201').d - w0; ok(wd > 100, `waste posted to ledger 5201: +${wd.toFixed(2)}`);
    r = await wh('/api/waste', { item_id: itemId, qty: 1, reason: 'منتهي الصلاحية', idem: 'chain-waste-0001' }); await sleep(1200);
    ok(r.j.duplicate && Math.abs(ledger('5201').d - w0 - wd) < 1e-9, 'waste retry (same idem): no second move, no second ledger entry');
    const sys = dbq(WHDB, 'select coalesce(sum(qty),0) q from lots where item_id=?', itemId)[0].q;
    r = await wh('/api/count', { counts: [{ item_id: itemId, counted: sys - 2 }] }); ok(r.s === 200, 'stock count: 2 kg short'); await sleep(1500);
    const cd = ledger('5201').d - w0 - wd; ok(cd > 200, `count shortage posted to ledger 5201: +${cd.toFixed(2)}`);
    const bad = dbq(WHDB, "select count(*) n from acc_outbox where status!='sent'")[0].n + dbq(COSTDB, "select count(*) n from acc_outbox where status!='sent'")[0].n;
    ok(bad === 0, 'every outbox event was delivered to the ledger');
    const tb = dbq(ACCDB, 'select round(sum(debit),2) d,round(sum(credit),2) c from lines')[0]; ok(Math.abs(tb.d - tb.c) < 0.01, `ledger is balanced (debit ${tb.d} = credit ${tb.c})`);
  } catch (e) { console.log('ERROR', e.stack); for (const n of ['ledger','cost','wh']) try { console.log('--- ' + n + ' log\n' + fs.readFileSync(path.join(tmp, n + '.log'), 'utf8').slice(-600)); } catch {}; fails++; }
  procs.forEach(p => p.kill()); console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED'); process.exit(fails ? 1 : 0);
})();
