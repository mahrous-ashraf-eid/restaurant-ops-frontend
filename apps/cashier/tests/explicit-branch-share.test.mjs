// v2.19: owner picks branches explicitly when creating a customer/supplier; list shows branches to the owner only.
const B = 'http://localhost:' + (process.env.PORT || 4661) + '/api';
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : (fail++, console.log('FAIL', n, x)); };
const call = async (m, p, tok, body) => { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}) }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} return { s: r.status, j }; };
const login = async (u, p, b) => (await call('POST', '/auth/login', null, { username: u, password: p, branch: b })).j?.token;
try {
  const own = await login('owner', 'demo-owner-123', 'b1');
  ok('owner login', !!own);
  const brs = (await call('GET', '/branches', own)).j.map(b => b.code);
  ok('has >=2 branches', brs.length >= 2, brs.join());
  const mk = await call('POST', '/users', own, { name: 'مدير فرع ١', role: 'manager', username: 'ebs_t', password: 'Branch 1-pass-12345', allowed_branches: [brs[0]] });
  ok('bound manager created', mk.s === 200 || mk.s === 201, mk.s);
  const mgr = await login('ebs_t', 'Branch 1-pass-12345', brs[0]);
  ok('manager login', !!mgr);
  // customer only for branch #2
  const c = await call('POST', '/customers', own, { name: 'عميل فرع تاني', phone: '01000000011', branches: [brs[1]] });
  ok('customer created with explicit branch', c.s === 201, c.s);
  const mc = (await call('GET', '/customers', mgr)).j || [];
  ok('manager of branch 1 does not see it', !mc.some(x => x.id === c.j.id));
  const oc = (await call('GET', '/customers', own)).j || [];
  const mine = oc.find(x => x.id === c.j.id);
  ok('owner list carries branches', mine && JSON.stringify(mine.branches) === JSON.stringify([brs[1]]), JSON.stringify(mine && mine.branches));
  ok('manager list carries no branches field', (await call('GET', '/customers', mgr)).j.every(x => x.branches === undefined));
  const bad = await call('POST', '/customers', own, { name: 'x', branches: ['nope'] });
  ok('unknown branch rejected', bad.s === 400, bad.s);
  const empty = await call('POST', '/customers', own, { name: 'x', branches: [] });
  ok('empty branch list rejected', empty.s === 400, empty.s);
  const mgrTry = await call('POST', '/customers', mgr, { name: 'مدير بيحاول', branches: brs });
  const mt = (await call('GET', '/customers', own)).j.find(x => x.id === mgrTry.j.id);
  ok('manager cannot widen: stays on own branch', mt && JSON.stringify(mt.branches) === JSON.stringify([brs[0]]), JSON.stringify(mt && mt.branches));
  // supplier
  const s = await call('POST', '/suppliers', own, { name: 'مورد فرع تاني', branches: [brs[1]] });
  ok('supplier created with explicit branch', s.s === 201, s.s);
  ok('manager does not see it', !((await call('GET', '/suppliers', mgr)).j || []).some(x => x.id === s.j.id));
  const os = ((await call('GET', '/suppliers', own)).j || []).find(x => x.id === s.j.id);
  ok('owner supplier list carries branches', os && JSON.stringify(os.branches) === JSON.stringify([brs[1]]));
  const sb = await call('POST', '/suppliers', own, { name: 'y', branches: ['nope'] });
  ok('supplier unknown branch rejected', sb.s === 400, sb.s);
  const star = await call('POST', '/suppliers', own, { name: 'مورد كل الفروع', branches: '*' });
  ok('supplier * = all branches', star.s === 201 && ((await call('GET', '/suppliers', mgr)).j || []).some(x => x.id === star.j.id));
} catch (e) { fail++; console.log('ERR', e); }
console.log(`explicit-branch-share: ${pass} ناجح, ${fail} فاشل`);
process.exit(fail ? 1 : 0);
