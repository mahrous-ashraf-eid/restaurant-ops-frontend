// Branch isolation for accounting roles (owner decision 2026-12-01): every restricted account
// (accountant, general manager, stock keeper, kitchen, manager, staff) is assigned one or more
// branches and sees and writes only those; only the owner sees every branch. A restricted account
// with no branch cannot be created and cannot log in. Suppliers follow the same rule: the owner
// shares a supplier with branches, everyone else sees only the suppliers of their own branches.
// Own throw-away DB and port.
const { spawn } = require('child_process'); const fs = require('fs'), os = require('os'), path = require('path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bia-')), PORT = 4964;
const srv = spawn(process.execPath, ['--no-warnings', 'server.js'], { cwd: path.join(__dirname, '..', 'backend'), env: { ...process.env, PORT, COST_DB: path.join(dir, 'c.db'), COST_PASSWORD: 'demo1234', STAFF_PASSWORD: 'staff1234' }, stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); let pass = 0, fail = 0; const ok = (n, c, x = '') => { c ? (pass++, console.log('PASS', n)) : (fail++, console.log('FAIL', n, x)); };
const B = 'http://127.0.0.1:' + PORT;
const sess = async (user, password) => { const r = await fetch(B + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'cost-app' }, body: JSON.stringify({ user, username: user, password }) }); const c = (r.headers.getSetCookie ? r.headers.getSetCookie() : []).map((x) => x.split(';')[0]).join('; '); const wrap = async (x) => { const t = await x.text(); let j = null; try { j = JSON.parse(t) } catch { } return { s: x.status, t, j } }; return { st: r.status, g: (p) => fetch(B + p, { headers: { cookie: c, 'x-requested-with': 'cost-app' } }).then(wrap), p: (p, b) => fetch(B + p, { method: 'POST', headers: { cookie: c, 'x-requested-with': 'cost-app', 'x-idempotency-key': 'k' + Math.random().toString(36).slice(2) + Date.now(), 'content-type': 'application/json' }, body: JSON.stringify(b) }).then(wrap) }; };
const mkUser = async (o, body) => { const r = await o.p('/api/users', body); if (r.s >= 300) throw new Error('create user failed: ' + JSON.stringify(r.j)); let g = await sess(body.username, body.password); const me = await g.g('/api/me'); if (me.j && me.j.must_change) { await g.p('/api/password', { old: body.password, new: body.password + 'x9' }); g = await sess(body.username, body.password + 'x9'); } return g; };
const leaked = (txt, names) => names.filter((n) => txt.includes(n));
(async () => {
  for (let i = 0; i < 40; i++) { try { await fetch(B + '/api/health'); break; } catch { await sleep(250); } }
  const o = await sess('', 'demo1234'); ok('owner login', o.st === 200, o.st);
  const brs = (await o.g('/api/branches')).j; const b1 = brs.find((b) => b.name === 'فرع ١'), dam = brs.find((b) => b.name === 'فرع ٢');
  if (!b1 || !dam) throw new Error('expected branches missing');
  const otherNames = brs.filter((b) => b.id !== b1.id).map((b) => b.name);
  // known sales: 3 dishes in Branch 1, 9 in Branch 2
  const dishes = (await o.g('/api/dishes')).j; const d0 = dishes[0];
  await o.p('/api/sales', { dish_id: d0.id, qty: 3, branch_id: b1.id });
  await o.p('/api/sales', { dish_id: d0.id, qty: 9, branch_id: dam.id });
  const items = (await o.g('/api/items')).j; const it1 = items[0];
  await o.p('/api/moves', { item_id: it1.id, kind: 'in', qty: 5, unit_cost: 10, branch_id: b1.id, note: 'seed-b1' });
  await o.p('/api/moves', { item_id: it1.id, kind: 'in', qty: 7, unit_cost: 11, branch_id: dam.id, note: 'seed-b2' });
  await o.p('/api/cold-chain', { temp_c: 4, unit: 'fridge', branch_id: dam.id });
  await o.p('/api/cold-chain', { temp_c: 3, unit: 'fridge', branch_id: b1.id });

  // --- bound accountant on Branch 1
  const acc = await mkUser(o, { username: 'acc.b1', name: 'محاسب فرع ١', role: 'accountant', branch_id: b1.id, password: 'Acc-b1-12345' });
  const me = await acc.g('/api/me'); ok('accountant session bound to Branch 1', me.j && me.j.branch === b1.id && me.j.role === 'accountant', JSON.stringify(me.j && { b: me.j.branch, r: me.j.role }));
  ok('owner-only summary stays owner-only', (await acc.g('/api/summary')).s === 401);
  const sumO = await o.g('/api/summary'); ok('owner summary = all branches', sumO.s === 200 && sumO.j.branches.length > 1, sumO.j && sumO.j.branches.length);

  const rpt = await acc.g('/api/report?from=2026-11-01&to=2026-12-31');
  ok('report = own branch only', rpt.s === 200 && leaked(rpt.t, otherNames).length === 0, 'status ' + rpt.s + ' leaked ' + JSON.stringify(leaked(rpt.t, otherNames)) + ' ' + rpt.t.slice(0, 160));
  const rptDam = await acc.g('/api/report?from=2026-11-01&to=2026-12-31&branch=b2');
  ok('report ?branch=other forced back', rptDam.s === 200 && JSON.stringify(rptDam.j) === JSON.stringify(rpt.j), 'differs');
  const rptT = await o.g('/api/report?from=2026-11-01&to=2026-12-31&branch=' + b1.id);
  ok('accountant report equals owner-on-b1', JSON.stringify(rpt.j) === JSON.stringify(rptT.j));
  const daily = await acc.g('/api/daily?from=2026-11-29&to=2026-12-01');
  ok('daily no other branch data', daily.s === 200 && leaked(daily.t, otherNames).length === 0, 'status ' + daily.s + ' leaked ' + JSON.stringify(leaked(daily.t, otherNames)) + ' ' + daily.t.slice(0, 160));
  const brep = await acc.g('/api/branch-report?from=2026-11-01&to=2026-12-31');
  ok('branch-report = own branch only', brep.s === 200 && Array.isArray(brep.j) && brep.j.length === 1 && brep.j[0].branch === b1.id, JSON.stringify(brep.j && brep.j.map((x) => x.branch_name)));
  const brepO = await o.g('/api/branch-report?from=2026-11-01&to=2026-12-31');
  ok('owner branch-report = all branches', brepO.s === 200 && brepO.j.length > 1, brepO.j && brepO.j.length);

  const mv = await acc.g('/api/moves'); ok('moves = own branch only', mv.s === 200 && Array.isArray(mv.j) && mv.j.every((m) => m.branch_id === b1.id) && !mv.t.includes('seed-b2'), JSON.stringify(mv.j && mv.j.map((m) => m.branch)));
  const mvO = await o.g('/api/moves'); ok('owner moves span branches', mvO.s === 200 && mvO.t.includes('seed-b2') && mvO.t.includes('seed-b1'));
  for (const p of ['/api/counts', '/api/production', '/api/wh-transfers', '/api/stocktakes', '/api/cold-chain', '/api/fish-receipts', '/api/quality', '/api/waste-reasons', '/api/waste-top', '/api/unmapped', '/api/events/recent', '/api/integration-status', '/api/variance', '/api/variance-analysis', '/api/menu-engineering', '/api/export.csv']) {
    const r = await acc.g(p); const lk = leaked(r.t, otherNames);
    ok('no other branch in ' + p, r.s === 200 && lk.length === 0, 'status ' + r.s + ' leaked ' + JSON.stringify(lk) + ' ' + r.t.slice(0, 160));
  }
  const sb = await acc.g('/api/stock-by-branch');
  ok('stock-by-branch only own branch', sb.s === 200 && Array.isArray(sb.j) && sb.j.length > 0 && sb.j.every((i) => i.branches.length === 1 && i.branches[0].branch === 'فرع ١'), JSON.stringify(sb.j && sb.j[0]));
  ok('feed-only events endpoint not reachable by accountant', (await acc.g('/api/events')).s === 401);
  ok('owner-only stock-balance not reachable by accountant', (await acc.g('/api/stock-balance')).s === 403);
  for (const p of ['/api/stocktake-sheet?branch=' + dam.id, '/api/month-close?ym=2026-11&branch=' + dam.id]) {
    const r = await acc.g(p); const lk = leaked(r.t, otherNames);
    ok('forced to own branch: ' + p.split('?')[0], r.s === 200 && lk.length === 0, 'status ' + r.s + ' ' + JSON.stringify(lk) + ' ' + r.t.slice(0, 160));
  }
  const pay = await acc.g('/api/payroll?month=' + new Date().toISOString().slice(0, 7));
  ok('payroll only own branch', pay.s === 200 && Array.isArray(pay.j.employees) && pay.j.employees.every((e) => e.branch_id === b1.id) && pay.j.by_branch.every((b) => b.branch === 'فرع ١'), JSON.stringify(pay.j && pay.j.by_branch));
  const emp = await acc.g('/api/employees'); ok('employees list only own branch', emp.s === 200 && Array.isArray(emp.j) && emp.j.every((e) => e.branch_id === b1.id));
  const asst = await acc.p('/api/assistant', { q: 'ايراد الشهر' });
  ok('assistant revenue says own branch', asst.s === 200 && /فرعك/.test(JSON.stringify(asst.j)), JSON.stringify(asst.j && asst.j.answer));
  ok('assistant best-branch denied for bound user', (await acc.p('/api/assistant', { q: 'احسن فرع' })).s === 403);

  // --- cross-branch writes are forced or refused
  const damEmp = await o.p('/api/employees', { name: 'موظف فرع ٢', job: 'test', branch_id: dam.id, salary: 5000, hire_date: '2025-01-01' });
  const damEmpRow = (await o.g('/api/employees')).j.find((e) => e.name === 'موظف فرع ٢');
  await o.p('/api/roles', { role: 'accountant', feature: 'payroll', level: 'edit', confirm: true });
  await o.p('/api/roles', { role: 'accountant', feature: 'stock', level: 'edit', confirm: true });
  const xEmp = await acc.p('/api/employees', { name: 'محاولة تانية', job: 'test', branch_id: dam.id, salary: 4000, hire_date: '2025-01-01' });
  const xEmpRow = (await o.g('/api/employees')).j.find((e) => e.name === 'محاولة تانية');
  ok('accountant employee write on another branch refused 403 (v0.1.7: was a silent rewrite)', xEmp.s === 403 && !xEmpRow, JSON.stringify({ st: xEmp.s, row: xEmpRow }));
  ok('accountant payroll entry on other-branch employee refused', (await acc.p('/api/payroll/entry', { employee_id: damEmpRow.id, amount: 100, kind: 'advance', day: new Date().toISOString().slice(0, 10) })).s === 403);
  ok('accountant cannot update other-branch employee', (await acc.p('/api/employees/update', { id: damEmpRow.id, name: 'تعديل مرفوض' })).s === 403);
  const xMove = await acc.p('/api/moves', { item_id: it1.id, kind: 'in', qty: 2, unit_cost: 9, branch_id: dam.id, note: 'acc-write-dam' });
  const mvAfter = await o.g('/api/moves');
  const moved = (mvAfter.j || []).find((m) => m.note === 'acc-write-dam');
  ok('accountant move write on another branch refused 403 and nothing written (v0.1.7)', xMove.s === 403 && !moved, JSON.stringify({ st: xMove.s, moved }));

  // --- the general manager is branch-bound like everyone else (v0.1.4)
  const gm = await mkUser(o, { username: 'gm1', name: 'مدير عام', role: 'general_manager', branch_id: b1.id, password: 'Gm-pass-12345' });
  const gmB = await gm.g('/api/branch-report?from=2026-11-01&to=2026-12-31');
  ok('general manager with one branch sees only that branch', gmB.s === 200 && Array.isArray(gmB.j) && gmB.j.length === 1 && gmB.j[0].branch === b1.id, JSON.stringify(gmB.j && gmB.j.map((x) => x.branch_name)));
  const gmMv = await gm.g('/api/moves');
  ok('general manager moves carry no other branch', gmMv.s === 200 && !gmMv.t.includes('seed-b2') && gmMv.t.includes('seed-b1'));
  // a restricted account cannot exist without a branch any more
  const noBr = await o.p('/api/users', { username: 'acc.none', name: 'محاسب بلا فرع', role: 'accountant', password: 'Acc-none-12345' });
  ok('accountant without a branch is refused', noBr.s === 400 && noBr.j && noBr.j.code === 'noBranch', JSON.stringify(noBr.j));
  const gmNoBr = await o.p('/api/users', { username: 'gm.none', name: 'مدير عام بلا فرع', role: 'general_manager', password: 'Gm-none-12345' });
  ok('general manager without a branch is refused', gmNoBr.s === 400 && gmNoBr.j && gmNoBr.j.code === 'noBranch', JSON.stringify(gmNoBr.j));

  // --- multi-branch assignment: two branches, never the third
  const multi = await mkUser(o, { username: 'acc.two', name: 'محاسب فرعين', role: 'accountant', branches: [b1.id, dam.id], password: 'Acc-two-12345' });
  const mMv = await multi.g('/api/moves');
  ok('two-branch accountant sees both his branches', mMv.s === 200 && mMv.t.includes('seed-b1') && mMv.t.includes('seed-b2'));
  const mBrep = await multi.g('/api/branch-report?from=2026-11-01&to=2026-12-31');
  ok('two-branch branch-report = exactly his two branches', mBrep.s === 200 && Array.isArray(mBrep.j) && mBrep.j.length === 2 && mBrep.j.every((x) => [b1.id, dam.id].includes(x.branch)), JSON.stringify(mBrep.j && mBrep.j.map((x) => x.branch_name)));
  const mBr = await multi.g('/api/branches');
  ok('two-branch accountant branch list = his two', mBr.s === 200 && Array.isArray(mBr.j) && mBr.j.length === 2, JSON.stringify(mBr.j && mBr.j.map((b) => b.name)));
  const nMv = await multi.g('/api/moves?branch=' + b1.id);
  ok('multi-branch can switch to one of his branches', nMv.s === 200 && nMv.t.includes('seed-b1'));

  // --- suppliers are per branch: the owner shares, everyone else sees only his branches' suppliers
  const supList = (await o.g('/api/suppliers')).j || [];
  const sup0 = supList.find((x) => x.active !== 0) || supList[0];
  ok('owner sees suppliers with their branches', !!sup0 && Array.isArray(sup0.branches) && sup0.branches.length > 1, JSON.stringify(sup0 && sup0.branches));
  ok('bound accountant sees the supplier while it is shared with his branch', ((await acc.g('/api/suppliers')).j || []).some((x) => x.id === sup0.id));
  const shareOther = await acc.p('/api/suppliers/share', { id: sup0.id, branches: [dam.id] });
  ok('accountant cannot share suppliers', shareOther.s === 403, shareOther.s);
  const share = await o.p('/api/suppliers/share', { id: sup0.id, branches: [dam.id] });
  ok('owner narrows the supplier to Branch 2', share.s === 200, JSON.stringify(share.j));
  ok('bound Branch 1 accountant no longer sees it', !((await acc.g('/api/suppliers')).j || []).some((x) => x.id === sup0.id));
  ok('Branch 2-side accountant still sees it', ((await multi.g('/api/suppliers')).j || []).some((x) => x.id === sup0.id));
  ok('Branch 1 accountant cannot update a foreign supplier', (await acc.p('/api/suppliers/update', { id: sup0.id, name: 'محاولة' })).s === 403);
  ok('Branch 1 accountant cannot record a price for it', (await acc.p('/api/supplier-prices', { supplier_id: sup0.id, item_id: it1.id, price: 12 })).s === 403);
  const hist = await acc.g('/api/supplier-history?supplier_id=' + sup0.id);
  ok('supplier history hides a foreign supplier', hist.s === 200 && !(hist.j || []).some((r) => r.supplier === sup0.name));
  ok('owner can share it back to every branch', (await o.p('/api/suppliers/share', { id: sup0.id, branches: '*' })).s === 200);
  ok('Branch 1 accountant sees it again', ((await acc.g('/api/suppliers')).j || []).some((x) => x.id === sup0.id));

  console.log(`branch-isolation-accountant: ${pass} pass, ${fail} fail`); srv.kill(); process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('ERR', e); srv.kill(); process.exit(1); });
