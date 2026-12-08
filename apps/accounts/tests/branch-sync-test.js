// Branch propagation test: the cashier (branch master) adds, closes and reopens a branch; ledger, cost, warehouse, ordering and HR must follow.
// Local ports and throw-away databases only. Dirs: CASHIER_DIR (with node_modules), LEDGER_DIR, COST_DIR, WH_DIR, ORD_DIR, HR_DIR (with node_modules).
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const { DatabaseSync } = require('node:sqlite');
const D = { cash: process.env.CASHIER_DIR || '/tmp/cash-iso', acc: process.env.LEDGER_DIR || '/tmp/demo-accounts', cost: process.env.COST_DIR || '/tmp/proj/demo-cost', wh: process.env.WH_DIR || '/tmp/proj/demo-warehouse', ord: process.env.ORD_DIR || '/tmp/proj2/demo-ordering', hr: process.env.HR_DIR || '/tmp/taq-run' };
process.env.BRANCH_SYNC_SECRET = 'demo-branch-sync-secret-0123456789';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bsync-')), SECRET = 'demo-branch-sync-secret-0123456789';
const cp = (src, name, keepNM) => { const d = path.join(tmp, name); fs.cpSync(src, d, { recursive: true, filter: f => (keepNM || !/node_modules/.test(f)) && !/\.db(-wal|-shm)?$|[\\/]data[\\/]|[\\/]backups|\.git[\\/]/.test(f) }); return d; };
const P = { cash: 4951, acc: 4952, cost: 4953, wh: 4954, ord: 4955, hr: 4956 }, procs = [], sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const start = (n, cwd, file, env) => { const p = spawn('node', ['--no-warnings', file], { cwd, env: { ...process.env, ...env }, stdio: ['ignore', fs.openSync(path.join(tmp, n + '.log'), 'a'), fs.openSync(path.join(tmp, n + '.log'), 'a')] }); procs.push(p); };
const up = async port => { for (let i = 0; i < 60; i++) { try { await fetch(`http://127.0.0.1:${port}/api/version`); return; } catch { await sleep(250); } try { await fetch(`http://127.0.0.1:${port}/health`); return; } catch {} } };
const dbq = (f, s, ...a) => { const d = new DatabaseSync(f, { readOnly: true }); try { return d.prepare(s).all(...a); } finally { d.close(); } };
const J = async (m, port, p, body, h) => { const r = await fetch(`http://127.0.0.1:${port}/api${p}`, { method: m, headers: { 'content-type': 'application/json', ...h }, body: body ? JSON.stringify(body) : undefined }); return { s: r.status, t: await r.text() }; };
(async () => {
  try {
    const F = { acc: path.join(tmp, 'acc.db'), cost: path.join(tmp, 'cost.db'), wh: path.join(tmp, 'wh.db'), hr: path.join(tmp, 'hr.db'), cash: path.join(tmp, 'cash.db') };
    fs.mkdirSync(path.join(tmp, 'ord-data'));
    start('ledger', cp(D.acc, 'ledger'), 'server.js', { PORT: P.acc, ACC_DB: F.acc, ACC_FEED_KEY: 'demo-chain-key-0123456789abcdef' });
    start('cost', path.join(cp(D.cost, 'cost'), 'backend'), 'server.js', { PORT: P.cost, COST_DB: F.cost, COST_PASSWORD: 'demo1234', COST_KEY_CASHIER: 'demo-cashier-key-0123456789abcdef', BRANCH_SYNC_SECRET: SECRET });
    start('wh', cp(D.wh, 'wh'), 'server.js', { PORT: P.wh, WH_DB: F.wh, WH_BACKUP_DIR: path.join(tmp, 'bk') });
    const ord = cp(D.ord, 'ord'); start('ord', ord, 'server.js', { PORT: P.ord });
    start('hr', cp(D.hr, 'hr', true), 'server.js', { PORT: P.hr, TAQUUM_DB: F.hr });
    start('cash', D.cash, 'server/index.js', { PORT: P.cash, DB_PATH: F.cash, BRANCH_SYNC_SECRET: SECRET, BRANCH_SYNC_TARGETS: JSON.stringify(['acc', 'cost', 'wh', 'ord', 'hr'].map(a => ({ app: a, url: 'http://127.0.0.1:' + P[a] }))) });
    // receivers that need the secret in their env too (restart with it): simplest is to set it for all at spawn
    await sleep(100);
    for (const k of Object.keys(P)) await up(P[k]); await sleep(1500);
    const lg = await J('POST', P.cash, '/auth/login', { username: 'owner', password: 'demo-owner-123', branch: 'b1' }); const tok = JSON.parse(lg.t).token, H = { authorization: 'Bearer ' + tok };
    const seen = () => ({
      acc: dbq(F.acc, 'select active from branches where slug=?', 'giza')[0],
      cost: dbq(F.cost, 'select active from branches where slug=?', 'giza')[0],
      wh: dbq(F.wh, 'select active from branches where slug=?', 'giza')[0],
      ord: dbq(path.join(ord, 'data', 'app.db'), 'select visible active from branches where slug=?', 'giza')[0],
      hr: dbq(F.hr, 'select active from branches where slug=?', 'giza')[0] });
    let r = await J('POST', P.cash, '/branches', { code: 'giza', name_ar: 'الجيزة', name_en: 'Giza' }, H); ok(r.s === 201, 'cashier: owner adds branch giza (' + r.s + ')');
    await sleep(2500); let s = seen();
    for (const a of ['acc', 'cost', 'wh', 'ord', 'hr']) ok(s[a] && s[a].active === 1, a + ': branch giza arrived and is active');
    r = await J('PUT', P.cash, '/branches/giza', { visible: false, confirm: 'giza' }, H); ok(r.s === 200, 'cashier: owner closes giza');
    await sleep(2500); s = seen();
    for (const a of ['acc', 'cost', 'wh', 'ord', 'hr']) ok(s[a] && s[a].active === 0, a + ': giza is closed');
    // a closed branch takes no new sales (ledger and cost)
    let c1 = await J('POST', P.acc, '/events/sale', { event_id: 'closed-test-0001', branch: 'giza', ts: new Date().toISOString() }, { 'x-fh-key': 'demo-chain-key-0123456789abcdef' }); ok(c1.s === 409, 'ledger: sale event for the closed branch refused (' + c1.s + ')');
    c1 = await J('POST', P.cost, '/events/sale', { event_id: 'closed-test-0002', source: 'cashier', branch: 'giza', ts: new Date().toISOString(), items: [] }, { 'x-fh-key': 'demo-cashier-key-0123456789abcdef' }); ok(c1.s === 409, 'cost: sale event for the closed branch refused (' + c1.s + ')');
    r = await J('PUT', P.cash, '/branches/giza', { visible: true }, H); await sleep(2500); s = seen();
    for (const a of ['acc', 'cost', 'wh', 'ord', 'hr']) ok(s[a] && s[a].active === 1, a + ': giza reopened');
    // forged / replayed events are refused
    const bad = { event_id: 'x', action: 'close', slug: 'giza', name_ar: 'x', ts: Date.now() };
    for (const a of ['acc', 'cost', 'wh', 'ord', 'hr']) { const rr = await J('POST', P[a], '/events/branch', bad, { 'x-fh-ts': String(bad.ts), 'x-fh-sig': 'deadbeef'.repeat(8) }); ok(rr.s === 401, a + ': unsigned/forged branch event refused (' + rr.s + ')'); }
    s = seen(); ok(['acc', 'cost', 'wh', 'ord', 'hr'].every(a => s[a].active === 1), 'forged events changed nothing');
  } catch (e) { console.log('ERROR', e.stack || e); fails++; }
  procs.forEach(p => p.kill()); console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED'); console.log('logs in', tmp); process.exit(fails ? 1 : 0);
})();
