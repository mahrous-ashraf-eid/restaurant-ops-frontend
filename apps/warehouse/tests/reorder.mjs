// Reorder suggestions: par level per item per warehouse, suggested quantity, supplier grouping and a PO in one step.
// Own throw-away database and port. Demo values only.
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reorder-')), DB = path.join(dir, 'w.db'), PORT = 4951;
const srv = spawn('node', ['--no-warnings', 'server.js'], { cwd: process.env.WH_DIR || process.cwd(), env: { ...process.env, PORT, WH_DB: DB, WH_PW_OWNER: 'Owner-pass-12345', WH_PW_AMIN: 'Amin-pass-12345' }, stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let bad = 0; const t = (n, ok, x) => { if (!ok) bad++; console.log(ok ? 'PASS' : 'FAIL', n, ok ? '' : JSON.stringify(x)); };
const B = 'http://127.0.0.1:' + PORT;
async function call(m, p, b, ck) { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', 'x-requested-with': 'warehouse-app', ...(ck ? { cookie: ck } : {}) }, body: b ? JSON.stringify(b) : undefined }); const c = (r.headers.get('set-cookie') || '').split(';')[0]; return { s: r.status, j: await r.json().catch(() => ({})), ck: c }; }
const login = async (u, p) => (await call('POST', '/api/login', { username: u, password: p })).ck;
(async () => {
  for (let i = 0; i < 40; i++) { try { await fetch(B + '/api/health'); break; } catch { await sleep(250); } }
  const O = await login('owner', 'Owner-pass-12345'); t('owner login', !!O);
  let r = await call('POST', '/api/suppliers', { name: 'مورد فرن تجريبي', terms_days: 15 }, O); const sid = r.j.id; t('supplier', r.s === 200 && !!sid, r);
  r = await call('POST', '/api/items', { name: 'دقيق تجريبي', unit: 'كجم', category: 'جاف', min_qty: 10 }, O); t('item', r.s === 200, r);
  const item = (await call('GET', '/api/items', null, O)).j.find(x => x.name === 'دقيق تجريبي'); t('item id', !!item);
  r = await call('POST', '/api/receive', { idem: 'ro-recv-1', item_id: item.id, qty: 4, unit_cost: 25, supplier_id: sid, pay: 'credit', wh: 'b1' }, O); t('receive 4 kg into b1', r.s === 200, r);

  // fallback par = the item's own minimum
  let d = (await call('GET', '/api/reorder?wh=b1', null, O)).j;
  let line = (d.items || []).find(x => x.item_id === item.id);
  t('suggested from the item minimum (10 - 4 = 6)', line && line.par === 10 && line.suggest === 6 && line.qty === 4, line);
  t('last supplier and price come from the last receipt', line && line.last_supplier === 'مورد فرن تجريبي' && line.last_price === 25, line);
  t('grouped under that supplier', (d.groups || []).some(g => g.supplier === 'مورد فرن تجريبي' && g.lines.some(l => l.item_id === item.id)), d.groups);

  // explicit par for this warehouse
  r = await call('POST', '/api/par', { item_id: item.id, par_qty: 20, wh: 'b1' }, O); t('set par 20 for b1', r.s === 200, r);
  d = (await call('GET', '/api/reorder?wh=b1', null, O)).j;
  line = (d.items || []).find(x => x.item_id === item.id);
  t('par now 20, suggested 16', line && line.par === 20 && line.suggest === 16, line);
  r = await call('POST', '/api/par', { item_id: item.id, par_qty: -5, wh: 'b1' }, O); t('negative par refused', r.s === 400, r);
  r = await call('POST', '/api/par', { item_id: 999999, par_qty: 5, wh: 'b1' }, O); t('unknown item refused', r.s === 404, r);
  r = await call('GET', '/api/reorder', null, O); t('all-branches view asks for a branch first', r.s === 400, r);

  // the par is per warehouse, not global
  d = (await call('GET', '/api/reorder?wh=b2', null, O)).j;
  line = (d.items || []).find(x => x.item_id === item.id);
  t('b2 still uses the item minimum (10), not b1 20', line && line.par === 10, line);

  // a branch-bound user is locked to their own warehouse even when asking for another
  r = await call('POST', '/api/users', { username: 'sk1', name: 'أمين فرع ٢', password: 'Sk-pass-12345', role: 'storekeeper', branch: 'b2' }, O); t('storekeeper for b2', r.s === 200, r);
  const SK0 = await login('sk1', 'Sk-pass-12345'); t('storekeeper login', !!SK0);
  const chg = await call('POST', '/api/password', { old: 'Sk-pass-12345', new: 'Sk-pass-123456' }, SK0); t('storekeeper sets own password', chg.s === 200, chg);
  const SK = await login('sk1', 'Sk-pass-123456'); t('storekeeper login after change', !!SK, SK);
  d = (await call('GET', '/api/reorder?wh=b1', null, SK)).j;
  line = (d.items || []).find(x => x.item_id === item.id);
  t('b1 is never read by a b2 user (scope wins over the wh param)', d.slug === 'b2' && line && line.par === 10 && line.qty === 0, d);
  // v2.12: a par write naming another branch is refused outright (was silently moved to their own)
  r = await call('POST', '/api/par', { item_id: item.id, par_qty: 7, wh: 'b1' }, SK); t('par write on a foreign warehouse refused 403', r.s === 403 && r.j.code === 'foreign_branch', r);
  const tpar = (await call('GET', '/api/reorder?wh=b1', null, O)).j.items.find(x => x.item_id === item.id);
  t('refused par write changed nothing (b1 par still 20)', tpar && tpar.par === 20, tpar);
  r = await call('POST', '/api/par', { item_id: item.id, par_qty: 7 }, SK); t('par write on their own warehouse still works', r.s === 200 && r.j.wh === d.wh, r);
  const t2 = (await call('GET', '/api/reorder?wh=b1', null, O)).j.items.find(x => x.item_id === item.id);
  const d2 = (await call('GET', '/api/reorder?wh=b2', null, O)).j.items.find(x => x.item_id === item.id);
  t('b1 par unchanged at 20, b2 moved to 7', t2 && t2.par === 20 && d2 && d2.par === 7, { t2, d2 });

  // a role without the po permission cannot change pars
  r = await call('POST', '/api/users', { username: 'wr1', name: 'موظف فرع ١', password: 'Wr-pass-12345', role: 'worker', branch: 'b1' }, O); t('worker user', r.s === 200, r);
  const WR0 = await login('wr1', 'Wr-pass-12345');
  await call('POST', '/api/password', { old: 'Wr-pass-12345', new: 'Wr-pass-123456' }, WR0);
  const WR = await login('wr1', 'Wr-pass-123456');
  r = await call('POST', '/api/par', { item_id: item.id, par_qty: 99, wh: 'b1' }, WR); t('worker cannot set pars', r.s === 403, r);
  r = await call('GET', '/api/reorder?wh=b1', null, WR); t('worker still sees the list, without prices', r.s === 200 && (r.j.items[0] || {}).last_price === undefined, r);

  // one-step purchase order from the suggestion
  r = await call('POST', '/api/po', { supplier_id: sid, wh: 'b1', note: 'إعادة طلب', lines: [{ item_id: item.id, qty: 16, price: 25 }] }, O);
  t('purchase order from the suggestion', r.s === 200 && r.j.id, r);
  const po = (await call('GET', '/api/po', null, O)).j.find(p => p.id === r.j.id);
  t('PO carries the note and the line', po && po.note === 'إعادة طلب' && po.lines.length === 1 && po.lines[0].qty === 16, po);

  console.log(bad ? 'FAILED ' + bad : 'ALL PASS');
  srv.kill(); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); srv.kill(); process.exit(2); });
