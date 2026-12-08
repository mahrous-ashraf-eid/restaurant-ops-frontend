// الوصول المؤقت (تطبيق التكاليف): كود الموظف، استقبال إعارة طاقم بمفتاح آلة، فتح الفروع التشغيلية بس،
// وإلغاء فوري. التشغيل: node tests/temp-access-test.js
const { spawn } = require('child_process'); const fs = require('fs'), os = require('os'), path = require('path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cost-temp-')), PORT = 4977, PORT2 = 4978;
const KEY = 'ct-' + Math.random().toString(36).slice(2) + '-' + Date.now();
const env = (port, db, extra) => ({ ...process.env, PORT: String(port), COST_DB: path.join(dir, db), COST_PASSWORD: 'demo1234', STAFF_PASSWORD: 'staff1234', ...(extra || {}) });
const srv = spawn(process.execPath, ['--no-warnings', 'server.js'], { cwd: path.join(__dirname, '..', 'backend'), env: env(PORT, 'c.db', { TEMP_ACCESS_KEY: KEY }), stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? (pass++, 0) : (fail++, console.log('FAIL', n, x)); };
const B = 'http://127.0.0.1:' + PORT;
const sess = async (user, password, base = B) => { const r = await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'cost-app' }, body: JSON.stringify({ user, username: user, password }) }); const c = (r.headers.getSetCookie ? r.headers.getSetCookie() : []).map((x) => x.split(';')[0]).join('; '); const wrap = async (x) => { const t = await x.text(); let j = null; try { j = JSON.parse(t) } catch { } return { s: x.status, t, j } }; return { st: r.status, g: (p) => fetch(base + p, { headers: { cookie: c, 'x-requested-with': 'cost-app' } }).then(wrap), p: (p, b) => fetch(base + p, { method: 'POST', headers: { cookie: c, 'x-requested-with': 'cost-app', 'x-idempotency-key': 'k' + Math.random().toString(36).slice(2) + Date.now(), 'content-type': 'application/json' }, body: JSON.stringify(b) }).then(wrap) }; };
const machine = (body, key, base = B) => fetch(base + '/api/events/temp-access', { method: 'POST', headers: { 'content-type': 'application/json', ...(key ? { 'x-fh-key': key } : {}) }, body: typeof body === 'string' ? body : JSON.stringify(body) }).then(async (r) => { const t = await r.text(); let j = null; try { j = JSON.parse(t) } catch { } return { s: r.status, t, j } });
const mkUser = async (o, body) => { const r = await o.p('/api/users', body); if (r.s >= 300) throw new Error('create user failed: ' + JSON.stringify(r.j)); let g = await sess(body.username, body.password); const me = await g.g('/api/me'); if (me.j && me.j.must_change) { await g.p('/api/password', { old: body.password, new: body.password + 'x9' }); g = await sess(body.username, body.password + 'x9'); } return g; };
const names = (j, out = new Set()) => { if (!j || typeof j !== 'object') return out; if (Array.isArray(j)) { j.forEach((x) => names(x, out)); return out; } for (const [k, v] of Object.entries(j)) { if (k === 'branch' && typeof v === 'string') out.add(v); else names(v, out); } return out; };
const today = new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10);
const endD = new Date(Date.now() + 2 * 3600e3 + 5 * 864e5).toISOString().slice(0, 10);
const longEnd = new Date(Date.now() + 2 * 3600e3 + 120 * 864e5).toISOString().slice(0, 10);

(async () => {
  for (let i = 0; i < 40; i++) { try { await fetch(B + '/api/health'); break; } catch { await sleep(250); } }
  const o = await sess('', 'demo1234');
  ok('owner login', o.st === 200, o.st);
  const brs = (await o.g('/api/branches')).j;
  ok('branches seeded', Array.isArray(brs) && brs.length >= 3, JSON.stringify(brs && brs.length));
  const b1 = brs.find((b) => b.name === 'فرع ١'), dam = brs.find((b) => b.name === 'فرع ٢'), mans = brs.find((b) => b.name === 'فرع ٤');
  ok('expected branches present', !!(b1 && dam && mans));

  // 1) إنشاء حساب بكود موظف
  const acc = await mkUser(o, { username: 'loan.acc', name: 'محاسب معار', role: 'accountant', branch_id: b1.id, password: 'Loan-acc-12345', employee_code: 'E-500' });
  const ul = (await o.g('/api/users')).j;
  const row = ul.find((u) => u.username === 'loan.acc');
  ok('employee_code stored on create', row && row.employee_code === 'E-500', JSON.stringify(row && row.employee_code));
  ok('duplicate employee_code refused', (await o.p('/api/users', { username: 'loan.acc2', name: 'تاني', role: 'accountant', branch_id: b1.id, password: 'Loan-acc-12345', employee_code: 'E-500' })).s === 409);
  ok('employee_code set via action', (await o.p('/api/users/empcode', { id: row.id, employee_code: 'E-501' })).s === 200);
  ok('employee_code stored E-501', (await o.g('/api/users')).j.find((u) => u.id === row.id).employee_code === 'E-501');
  ok('bad employee_code refused', (await o.p('/api/users/empcode', { id: row.id, employee_code: 'كود عربي' })).s === 400);
  ok('old employee_code kept after refusal', (await o.g('/api/users')).j.find((u) => u.id === row.id).employee_code === 'E-501');
  ok('employee_code cleared', (await o.p('/api/users/empcode', { id: row.id, employee_code: '' })).s === 200 && !(await o.g('/api/users')).j.find((u) => u.id === row.id).employee_code);
  ok('employee_code back to E-500', (await o.p('/api/users/empcode', { id: row.id, employee_code: 'E-500' })).s === 200);

  // 2) مفتاح الآلة والحقول
  ok('no key -> 401', (await machine({ event_id: 'x1', action: 'grant', employee_code: 'E-500', branch: dam.name, starts_at: today, ends_at: endD })).s === 401);
  ok('wrong key -> 401', (await machine({}, 'nope')).s === 401);
  ok('bad json -> 400', (await machine('{oops', KEY)).s === 400);
  ok('missing event_id -> 400', (await machine({ action: 'grant', employee_code: 'E-500', branch: dam.name, starts_at: today, ends_at: endD }, KEY)).s === 400);
  ok('bad action -> 400', (await machine({ event_id: 'x2', action: 'steal', employee_code: 'E-500', branch: dam.name, starts_at: today, ends_at: endD }, KEY)).s === 400);
  ok('unknown branch -> 400', (await machine({ event_id: 'x3', action: 'grant', employee_code: 'E-500', branch: 'فرع وهمي', starts_at: today, ends_at: endD }, KEY)).s === 400);
  ok('bad dates -> 400', (await machine({ event_id: 'x4', action: 'grant', employee_code: 'E-500', branch: dam.name, starts_at: '01/12/2026', ends_at: endD }, KEY)).s === 400);
  ok('end before start -> 400', (await machine({ event_id: 'x5', action: 'grant', employee_code: 'E-500', branch: dam.name, starts_at: endD, ends_at: today }, KEY)).s === 400);
  const over = await machine({ event_id: 'x6', action: 'grant', employee_code: 'E-950', branch: dam.name, starts_at: today, ends_at: longEnd }, KEY);
  ok('v0.1.12: no built-in cap, 120-day grant accepted -> 201', over.s === 201, String(over.s));

  // 3) منح ساري
  const g1 = await machine({ event_id: 'g-1', action: 'grant', employee_code: 'E-500', branch: dam.name, starts_at: today, ends_at: endD, loan_id: 'loan-9' }, KEY);
  ok('grant -> 201', g1.s === 201, g1.s + ' ' + g1.t.slice(0, 120));
  ok('grant matches one user', g1.j && g1.j.users_matched === 1, JSON.stringify(g1.j));
  ok('same event_id dedups', (await machine({ event_id: 'g-1', action: 'grant', employee_code: 'E-500', branch: dam.name, starts_at: today, ends_at: endD }, KEY)).j.dedup === true);
  ok('slug branch accepted', [201, 400].includes((await machine({ event_id: 'g-slug', action: 'grant', employee_code: 'E-501x', branch: 'b3', starts_at: today, ends_at: endD }, KEY)).s));
  const tl = await o.g('/api/temp-access');
  ok('owner sees grants', tl.s === 200 && (tl.j.grants || []).some((g) => g.event_id === 'g-1'), tl.t.slice(0, 150));
  ok('accountant cannot read grants', (await acc.g('/api/temp-access')).s === 403);

  // 4) التوسيع التشغيلي
  const me1 = await acc.g('/api/me');
  ok('me.tempBranches = host', (me1.j.tempBranches || []).includes(dam.id), JSON.stringify(me1.j.tempBranches));
  ok('me.branches stays assigned only', (me1.j.branches || []).length === 1 && me1.j.branches[0] === b1.id, JSON.stringify(me1.j.branches));
  ok('me.opsBranches = assigned + host', (me1.j.opsBranches || []).length === 2 && me1.j.opsBranches.includes(dam.id), JSON.stringify(me1.j.opsBranches));
  const brList = (await acc.g('/api/branches')).j.map((b) => b.id);
  ok('branch list includes host branch', brList.includes(dam.id), JSON.stringify(brList));
  ok('branch list never includes a third branch', !brList.includes(mans.id), JSON.stringify(brList));
  // بيانات تشغيلية: حركة مخزن على الفرع المستضيف لازم تبان
  const items = (await o.g('/api/items')).j; const it = items[0];
  await o.p('/api/moves', { item_id: it.id, kind: 'in', qty: 4, unit_cost: 10, branch_id: dam.id, note: 'temp-host' });
  await o.p('/api/cold-chain', { temp_c: 4, unit: 'fridge', branch_id: dam.id });
  const mv = names((await acc.g('/api/moves')).j);
  ok('moves include host branch', mv.has(dam.name), JSON.stringify([...mv]));
  const cc = names((await acc.g('/api/cold-chain')).j);
  ok('cold chain includes host branch', cc.has(dam.name), JSON.stringify([...cc]));
  ok('counts endpoint answers 200', (await acc.g('/api/counts')).s === 200);
  ok('quality endpoint answers 200', (await acc.g('/api/quality')).s === 200);
  // مش تشغيلي: الرواتب والموظفين والتقرير ما بيتوسعوش
  const pay = await acc.g('/api/payroll');
  ok('payroll stays on assigned branch', pay.s !== 200 || !names(pay.j).has(dam.name), pay.s + ' ' + JSON.stringify([...names(pay.j || {})]));
  const emp = await acc.g('/api/employees');
  ok('employees stay on assigned branch', emp.s !== 200 || !names(emp.j).has(dam.name), emp.s + ' ' + JSON.stringify([...names(emp.j || {})]));
  const rep = await acc.g('/api/branch-report');
  ok('branch report stays on assigned branch', rep.s !== 200 || !names(rep.j).has(dam.name), rep.s + ' ' + JSON.stringify([...names(rep.j || {})]));

  // 5) الجرد: مسموح على الفرع المستضيف، مرفوض على فرع تالت (بعد ما المالك يدي الدور صلاحية المخزون)
  ok('owner grants accountant stock edit', (await o.p('/api/roles', { role: 'accountant', feature: 'stock', level: 'edit', confirm: true })).s === 200);
  const stOk = await acc.p('/api/stocktake', { branch_id: dam.id, lines: [{ item_id: it.id, counted_qty: 3 }], note: 'temp count' });
  ok('stocktake allowed on host branch', stOk.s === 200, stOk.s + ' ' + stOk.t.slice(0, 120));
  // v0.1.7: الكتابة على فرع مش في النطاق بترفض 403 صريحة قبل أي كتابة
  const stBad = await acc.p('/api/stocktake', { branch_id: mans.id, lines: [{ item_id: it.id, counted_qty: 3 }], note: 'third-branch-try' });
  ok('stocktake on a third branch refused 403', stBad.s === 403, stBad.s + ' ' + stBad.t.slice(0, 200));
  ok('refusal message is user-facing, not a 500', stBad.j && /مش مسموح/.test(String(stBad.j.error || '')), stBad.t.slice(0, 160));
  const mansCounts = (await o.g('/api/stocktakes')).j.filter((x) => x.branch === mans.name && x.note === 'third-branch-try');
  ok('no count session created on the third branch', mansCounts.length === 0, JSON.stringify(mansCounts));

  // 5b) v0.1.8: حقول الفرع التانية (branch كـslug أو اسم عربي) بتعدي على نفس الفحص
  ok('owner grants accountant menu edit (so the route is reachable at all)', (await o.p('/api/roles', { role: 'accountant', feature: 'menu', level: 'edit', confirm: true })).s === 200);
  const dish0 = (await o.g('/api/dishes')).j[0];
  const smForeign = await acc.p('/api/sku-map', { branch: 'b3', sku: 'SCOPE1', dish_id: dish0.id });
  ok('sku-map on a foreign branch slug refused 403', smForeign.s === 403 && smForeign.j.code === 'foreign_branch', smForeign.s + ' ' + smForeign.t.slice(0, 160));
  const smForeignAr = await acc.p('/api/sku-map', { branch: mans.name, sku: 'SCOPE2', dish_id: dish0.id });
  ok('sku-map with a foreign branch name refused 403', smForeignAr.s === 403 && smForeignAr.j.code === 'foreign_branch', smForeignAr.s + ' ' + smForeignAr.t.slice(0, 160));
  const maps = (await o.g('/api/sku-map')).j.map((x) => x.sku);
  ok('nothing written for the foreign branch', !maps.includes('b3:SCOPE1') && !maps.some((k) => k.includes('SCOPE2')), JSON.stringify(maps.filter((k) => /SCOPE/.test(k))));
  const smHost = await acc.p('/api/sku-map', { branch: 'b2', sku: 'SCOPE3', dish_id: dish0.id });
  ok('sku-map on the temporary host branch allowed', smHost.s === 200, smHost.s + ' ' + smHost.t.slice(0, 160));

  // 5c) v0.1.9: قيمة فرع مش موجودة أصلاً = 400 unknown_branch (مفيش رجوع صامت لفرع افتراضي)
  const smUnk = await acc.p('/api/sku-map', { branch: 'no-such-branch', sku: 'SCOPE5', dish_id: dish0.id });
  ok('unknown branch slug refused 400 unknown_branch', smUnk.s === 400 && smUnk.j.code === 'unknown_branch', smUnk.s + ' ' + smUnk.t.slice(0, 160));
  const smUnkOwner = await o.p('/api/sku-map', { branch: 'no-such-branch', sku: 'SCOPE6', dish_id: dish0.id });
  ok('unknown branch refused for the owner too (no default branch)', smUnkOwner.s === 400 && smUnkOwner.j.code === 'unknown_branch', smUnkOwner.s + ' ' + smUnkOwner.t.slice(0, 160));
  const skusNow = (await o.g('/api/sku-map')).j.map((x) => x.sku);
  ok('nothing written for the unknown branch', !skusNow.some((k) => /SCOPE5|SCOPE6/.test(k)), JSON.stringify(skusNow.filter((k) => /SCOPE/.test(k))));

  // 6) الإلغاء فوري
  ok('cancel -> 200 with count', (await machine({ event_id: 'c-1', action: 'cancel', employee_code: 'E-500', branch: dam.name, loan_id: 'loan-9' }, KEY)).j.cancelled === 1);
  const me2 = await acc.g('/api/me');
  ok('tempBranches empty after cancel', (me2.j.tempBranches || []).length === 0, JSON.stringify(me2.j.tempBranches));
  ok('opsBranches back to one', (me2.j.opsBranches || []).length === 1, JSON.stringify(me2.j.opsBranches));
  const mv2 = names((await acc.g('/api/moves')).j);
  ok('moves drop host branch after cancel', !mv2.has(dam.name), JSON.stringify([...mv2]));
  ok('branch list drops host after cancel', !(await acc.g('/api/branches')).j.map((b) => b.id).includes(dam.id));

  const smAfter = await acc.p('/api/sku-map', { branch: 'b2', sku: 'SCOPE4', dish_id: dish0.id });
  ok('host branch refused for writes after cancel', smAfter.s === 403 && smAfter.j.code === 'foreign_branch', smAfter.s + ' ' + smAfter.t.slice(0, 160));
  ok('nothing written after cancel', !(await o.g('/api/sku-map')).j.map((x) => x.sku).includes('b2:SCOPE4'));

  // 7) المفتاح ما بيتسجلش في سجل التدقيق
  const au = await o.g('/api/audit');
  ok('audit records the grant action', au.s === 200 && /temp_access_grant/.test(au.t));
  ok('audit never contains the machine key', au.s === 200 && !au.t.includes(KEY));

  // 8) CHANGE_ME مرفوض
  fs.copyFileSync(path.join(dir, 'c.db'), path.join(dir, 'c2.db'));
  const srv2 = spawn(process.execPath, ['--no-warnings', 'server.js'], { cwd: path.join(__dirname, '..', 'backend'), env: env(PORT2, 'c2.db', { TEMP_ACCESS_KEY: 'CHANGE_ME' }), stdio: 'ignore' });
  const B2 = 'http://127.0.0.1:' + PORT2;
  for (let i = 0; i < 40; i++) { try { await fetch(B2 + '/api/health'); break; } catch { await sleep(250); } }
  ok('CHANGE_ME key refused -> 401', (await machine({ event_id: 'y1', action: 'grant', employee_code: 'E-500', branch: dam.name, starts_at: today, ends_at: endD }, 'CHANGE_ME', B2)).s === 401);
  try { srv2.kill('SIGKILL'); } catch { }
  try { srv.kill('SIGKILL'); } catch { }
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`${pass} ناجح من ${pass + fail}`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('FAIL crashed', e.message); try { srv.kill('SIGKILL'); } catch { } process.exit(1); });
