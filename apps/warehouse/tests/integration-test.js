// Warehouse <-> cost app link test. Needs the patched cost app at $COST_DIR (default /tmp/costcopy).
const { spawn } = require('child_process'), fs = require('fs'), path = require('path'), os = require('os');
const COST_DIR = process.env.COST_DIR || '/tmp/costcopy', d = fs.mkdtempSync(path.join(os.tmpdir(), 'int-'));
const KEY = 'whkey-aaaaaaaaaaaaaaaaaaaaaaaaaa', CP = 3801, WP = 3802; let pass = 0, fail = 0;
const ok = (n, c, i) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' -> ' + i)); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const cost = spawn('node', ['server.js'], { cwd: COST_DIR + '/backend', env: { ...process.env, PORT: CP, COST_DB: d + '/cost.db', COST_PASSWORD: 'demo1234', STAFF_PASSWORD: 'staff1234', COST_KEY_WAREHOUSE: KEY, COST_NO_AUTO_BACKUP: '1' }, stdio: 'ignore' });
const wh = spawn('node', ['server.js'], { cwd: __dirname + '/..', env: { ...process.env, PORT: WP, HOST: '127.0.0.1', WH_DB: d + '/w.db', WH_PW_AMIN: 'Amin12345', COST_URL: 'http://127.0.0.1:' + CP, COST_KEY: KEY, COST_READ_KEY: KEY, WH_NO_AUTO_BACKUP: '1' }, stdio: 'inherit' });
const procs = [cost, wh]; const killAll = () => procs.forEach(x => { try { x.kill('SIGKILL'); } catch {} });
process.on('exit', killAll); process.on('SIGINT', () => process.exit(1)); process.on('uncaughtException', e => { console.error(e); process.exit(1); });
(async () => {
  for (let i = 0; i < 60; i++) { try { await fetch(`http://127.0.0.1:${CP}/api/version`); await fetch(`http://127.0.0.1:${WP}/api/health`); break; } catch { await sleep(200); } }
  const wf = async (m, p, b, c) => { const r = await fetch(`http://127.0.0.1:${WP}${p}`, { method: m, headers: { 'content-type': 'application/json', 'x-requested-with': 'warehouse-app', ...(c ? { cookie: c } : {}) }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => ({})), h: r.headers }; };
  const l = await wf('POST', '/api/login', { username: 'amin', password: 'Amin12345' }); const c = l.h.get('set-cookie').split(';')[0];
  // v2.8 contract: a storekeeper can only issue to their OWN branch — resolve it dynamically instead of assuming branch 1
  const meJ = (await wf('GET', '/api/me', null, c)).j;
  const brsJ = (await wf('GET', '/api/branches', null, c)).j;
  const myBr = brsJ.find(b => b.id === (meJ.branch_id ?? null) || b.slug === meJ.branch);
  if (!myBr) { console.log('FAIL cannot resolve storekeeper branch', JSON.stringify(meJ)); process.exit(1); }
  const BR = myBr.name;
  const cl = await fetch(`http://127.0.0.1:${CP}/api/login`, { method: 'POST', body: JSON.stringify({ password: 'demo1234' }) }); const sid = cl.headers.get('set-cookie').split(';')[0];
  const cbr = async () => (await (await fetch(`http://127.0.0.1:${CP}/api/stock-by-branch`, { headers: { cookie: sid } })).json());
  const centralBefore = (await wf('GET', '/api/stock', null, c)).j.items.find(x => x.id === 4).qty;
  const before = (await cbr()).find(x => x.item === 'أرز').branches.find(b => b.branch === BR).qty;
  const r = await wf('POST', '/api/issue', { item_id: 4, branch_id: myBr.id, qty: 10, idem: 'int-issue-0001' }, c); ok('warehouse issue ok', r.s === 200, JSON.stringify(r.j));
  await sleep(1500);
  const after = (await cbr()).find(x => x.item === 'أرز').branches.find(b => b.branch === BR).qty;
  ok('cost app branch stock rose by 10 (' + before + ' -> ' + after + ')', Math.abs(after - before - 10) < 1e-6, after);
  const ob = await wf('GET', '/api/outbox', null, c); ok('outbox shows sent', ob.j.sent >= 1 && ob.j.pending === 0, JSON.stringify(ob.j));
  const w = await wf('GET', '/api/stock', null, c); ok('central rice reduced by 10', Math.abs(w.j.items.find(x => x.id === 4).qty - (centralBefore - 10)) < 1e-6, w.j.items.find(x => x.id === 4).qty);
  // duplicate event is not applied twice
  const raw = await fetch(`http://127.0.0.1:${CP}/api/events/warehouse-move`, { method: 'POST', headers: { 'x-fh-key': KEY }, body: JSON.stringify({ event_id: 'wh-issue-int-issue-0001', type: 'issue', branch: myBr.slug, item: 'أرز', qty: 10, unit_cost: r.j.value / 10 }) }); const rj = await raw.json(); ok('cost dedupes replayed event', rj.duplicate === true, JSON.stringify(rj));
  const after2 = (await cbr()).find(x => x.item === 'أرز').branches.find(b => b.branch === BR).qty; ok('no double add', after2 === after);
  // abuse on the cost side
  const bad = async (body, key = KEY) => (await fetch(`http://127.0.0.1:${CP}/api/events/warehouse-move`, { method: 'POST', headers: { 'x-fh-key': key }, body: JSON.stringify(body) })).status;
  ok('cost rejects negative qty', await bad({ event_id: 'abuse-neg-00001', type: 'issue', branch: 'b1', item: 'أرز', qty: -5, unit_cost: 1 }) === 400);
  ok('cost rejects unknown item', await bad({ event_id: 'abuse-item-0001', type: 'issue', branch: 'b1', item: 'x', qty: 1, unit_cost: 1 }) === 400);
  ok('cost rejects unknown branch', await bad({ event_id: 'abuse-br-000001', type: 'issue', branch: 'paris', item: 'أرز', qty: 1, unit_cost: 1 }) === 400);
  ok('cost rejects wrong key', await bad({ event_id: 'abuse-key-00001', type: 'issue', branch: 'b1', item: 'أرز', qty: 1, unit_cost: 1 }, 'z'.repeat(30)) === 401);
  const ck = await fetch(`http://127.0.0.1:${CP}/api/events/sale`, { method: 'POST', headers: { 'x-fh-key': KEY }, body: '{}' }); ok('warehouse key cannot post sales to cost', ck.status === 403, ck.status);
  // branch-stock proxy
  const bs = await wf('GET', '/api/branch-stock', null, c); ok('warehouse reads branch stock from cost (live)', bs.j.live === true, JSON.stringify(bs.j).slice(0, 120));
  // cost down -> outbox keeps, then retry delivers
  cost.kill(); await sleep(800);
  const r2 = await wf('POST', '/api/issue', { item_id: 4, branch_id: myBr.id, qty: 5, idem: 'int-issue-0002' }, c); ok('issue still works when cost is down', r2.s === 200);
  await sleep(1000); const ob2 = await wf('GET', '/api/outbox', null, c); ok('event waits in outbox (pending=1)', ob2.j.pending === 1, JSON.stringify(ob2.j));
  const al = await wf('GET', '/api/alerts', null, c);
  const cost2 = spawn('node', ['server.js'], { cwd: COST_DIR + '/backend', env: { ...process.env, PORT: CP, COST_DB: d + '/cost.db', COST_PASSWORD: 'demo1234', STAFF_PASSWORD: 'staff1234', COST_KEY_WAREHOUSE: KEY, COST_NO_AUTO_BACKUP: '1' }, stdio: 'ignore' });
  for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${CP}/api/version`); break; } catch { await sleep(200); } }
  await wf('POST', '/api/outbox/retry', {}, c); const ob3 = await wf('GET', '/api/outbox', null, c); ok('after cost is back, retry delivers (pending=0)', ob3.j.pending === 0, JSON.stringify(ob3.j));
  procs.push(cost2); killAll(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
