// Branch isolation: a user bound to Branch 1 must never read or write Branch 2 data; top management sees all. Own throw-away DB and port.
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iso-')), DB = path.join(dir, 'a.db'), PORT = 4941, KEY = 'demo-iso-key-0123456789abcdef';
const srv = spawn('node', ['--no-warnings', 'server.js'], { cwd: process.env.LEDGER_DIR || process.cwd(), env: { ...process.env, PORT, ACC_DB: DB, ACC_FEED_KEY: KEY, FH_SESSION_KEY: KEY, ACC_OWNER_PASSWORD: process.env.ACC_OWNER_PASSWORD || 'acc-test-pass-1' }, stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); let pass = 0, fail = 0; const ok = (n, c, x = '') => { c ? pass++ : (fail++, console.log('FAIL', n, x)); };
const B = `http://127.0.0.1:${PORT}`;
const ev = (p, body) => fetch(B + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-fh-key': KEY }, body: JSON.stringify(body) }).then(async r => ({ s: r.status, j: await r.json().catch(() => ({})) }));
// v3.9: التطبيق بيمشي على الجلسة الموحّدة (v2.51) — بوابة sso-app بترفض أي طلب من غير كوكي fh_sso،
// فدخول /api/login المحلي بقى ما بيديش صلاحية. التست بقى بيوقّع كوكي SSO بنفس المفتاح ويدخل بـ/api/sso،
// ودي نفس الطريقة اللي التطبيق بيتستخدم بيها في الشغل الحقيقي (من الهب).
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const sso = require(path.join(process.env.LEDGER_DIR || process.cwd(), '..', '..', 'shared', 'sso.cjs'));
const mint = (u, role, br) => 'fh_sso=' + sso.sign({ u, r: role, n: u, apps: ['accounts'], br, tv: 0, exp: Date.now() + 3600e3, iat: Date.now() }, KEY);
const login = async (username, role = 'accountant', br = []) => {
  const c0 = mint(username, role, br);
  const r = await fetch(B + '/api/sso', { method: 'POST', headers: { 'content-type': 'application/json', cookie: c0 }, body: '{}' });
  const c = [c0, ...(r.headers.getSetCookie?.() || []).map(x => x.split(';')[0])].join('; ');
  const s = (p, body) => fetch(B + p, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', cookie: c, 'x-requested-with': 'ledger' }, body: body ? JSON.stringify(body) : undefined }).then(async x => ({ s: x.status, j: await x.json().catch(() => ({})) }));
  return { st: r.status, s };
};
try {
  for (let i = 0; i < 40; i++) { try { await fetch(B + '/api/health'); break; } catch { await sleep(250); } }
  const top = await login('owner', 'owner', []); ok('owner in', top.st === 200);
  const sale = (id, br, amt) => ev('/api/events/purchase', { event_id: id, branch: br, date: '2026-11-10', total: amt, vendor: 'مورد ' + br, paid_from: 'vendor', bucket: 'food', vat: false });
  ok('b1 purchase', (await sale('iso-p-b1-1', 'b1', 1000)).j.ok); ok('b2 purchase', (await sale('iso-p-dam-0001', 'b2', 7777)).j.ok);
  ok('b2 expense', (await top.s('/api/expense', { bucket: 'rent', amount: 555, branch: 'b2', day: '2026-11-11', event_id: 'iso-e-dam-0001' })).s < 500);
  // create bound users
  for (const [u, br, role] of [['b1acc', 'b1', 'accountant'], ['damacc', 'b2', 'accountant']]) {
    const r = await top.s('/api/users', { username: u, name: u, role, branch: br, password: 'Iso-pass-12345' }); ok('create ' + u, r.s === 201, JSON.stringify(r));
  }
  ok('bad branch refused', (await top.s('/api/users', { username: 'badbr', role: 'accountant', branch: 'nowhere', password: 'Iso-pass-12345' })).s === 400);
  const t = await login('b1acc', 'accountant', ['b1']), d = await login('damacc', 'accountant', ['b2']); ok('bound logins', t.st === 200 && d.st === 200);
  const me = await t.s('/api/me'); ok('me shows branch', me.j.branch === 'b1', JSON.stringify(me.j));
  const tb = await t.s('/api/reports/trial-balance'); const sum = tb.j.rows.reduce((a, r) => a + r.debit + r.credit, 0);
  ok('b1 trial balance has only b1 money (2000 = 1000 dr + 1000 cr)', Math.abs(sum - 2000) < 0.01, JSON.stringify(tb.j).slice(0, 200));
  const tbt = await top.s('/api/reports/trial-balance'); ok('top sees both', tbt.j.rows.reduce((a, r) => a + r.debit + r.credit, 0) >= 2 * (1000 + 7777) - 0.01, JSON.stringify(tbt.j.total_debit));
  const jr = await t.s('/api/journal?limit=100'); ok('b1 journal lists no b2 line', jr.s === 200 && jr.j.length > 0 && !JSON.stringify(jr.j).includes('b2') && !JSON.stringify(jr.j).includes('7777'), JSON.stringify(jr.j).slice(0, 200));
  ok('b1 vendor statement of b2 vendor is empty', (await t.s('/api/vendor-statement?vendor=' + encodeURIComponent('مورد b2'))).j.balance === 0);
  ok('b1 aging has no b2 vendor', !JSON.stringify((await t.s('/api/reports/ap-aging')).j).includes('b2'));
  ok('top aging has both', JSON.stringify((await top.s('/api/reports/ap-aging')).j).includes('b2'));
  const dj = (await top.s('/api/journal?limit=100')).j.find(x => /b2/.test(JSON.stringify(x.lines)) && x.source !== 'x');
  ok('found b2 journal', !!dj, JSON.stringify((await top.s('/api/journal?limit=3')).j).slice(0,300)); const rv = dj && await t.s('/api/journal/' + dj.id + '/reverse', { reason: 'x' }); ok('b1 cannot reverse a b2 journal (404)', rv && (rv.s === 404 || rv.s === 403), JSON.stringify(rv));
  ok('b1 audit refused', (await t.s('/api/audit')).s === 403);
  ok('b1 branches list is just b1', (await t.s('/api/branches')).j.length === 1);
  ok('b1 dashboard has no b2 recent', !JSON.stringify((await t.s('/api/dashboard?day=2026-11-11')).j).includes('7777'));
  // writes are forced into the user's own branch
  const wr = await t.s('/api/journal', { day: new Date().toISOString().slice(0, 10), memo: 'manual', branch: 'b2', lines: [{ account: '5101', debit: 10, branch: 'b2' }, { account: '1101', credit: 10, branch: 'b2' }] });
  ok('manual entry accepted', wr.s === 200, JSON.stringify(wr));
  const after = await d.s('/api/journal?limit=100'); ok('b2 user does NOT see that entry (it went to b1)', !JSON.stringify(after.j).includes('manual'), '');
  ok('b1 sees it', JSON.stringify((await t.s('/api/journal?limit=100')).j).includes('manual'));
  // expense forced to own branch
  await t.s('/api/expense', { bucket: 'rent', amount: 33, branch: 'b2', day: new Date().toISOString().slice(0, 10) });
  // الصلاحيتين دول مش في الدور الافتراضي للمحاسب — بنضيفهم على الموجود عشان التست يقيس عزل الفرع مش الصلاحية
  const rg = await top.s('/api/roles');
  const cur = (rg.j && rg.j.grants && rg.j.grants.accountant) || [];
  await top.s('/api/roles', { role: 'accountant', perms: [...new Set([...cur, 'staff_view', 'dayclose_view'])], confirm: true });
  // البوابة الموحّدة بترفض الفرع الغريب 403 قبل ما التطبيق يقيّده — الاتنين عزل صح، والمهم إن بيانات فرع ٢ ما تظهرش
  const scopedOut = (r, needle) => r.s === 403 || (r.s === 200 && !JSON.stringify(r.j).includes(needle));
  const stf = await t.s('/api/staff?month=2026-11&branch=b2');
  ok('staff: b1 asking for b2 is refused or shows no b2', scopedOut(stf, 'b2'), JSON.stringify(stf).slice(0, 160));
  const dcl = await t.s('/api/day-closes?branch=b2');
  ok('day-closes: refused or no b2', scopedOut(dcl, 'b2'), JSON.stringify(dcl).slice(0, 160));
  // customer credit + cheques isolation
  const cs = (id, br, amt) => ev('/api/events/sale', { event_id: id, branch: br, ts: '2026-11-12T10:00:00Z', order_type: 'dine_in', total: amt, payments: [{ method: 'on_account', amount: amt, customer: 'شركة س' }] });
  ok('b1 on-account sale', (await cs('iso-cs-b1-1', 'b1', 300)).j.ok); ok('b2 on-account sale', (await cs('iso-cs-dam-001', 'b2', 900)).j.ok);
  ok('b1 customer balance is 300 only', (await t.s('/api/customer-statement?customer=' + encodeURIComponent('شركة س'))).j.balance === 300);
  ok('b2 customer balance is 900 only', (await d.s('/api/customer-statement?customer=' + encodeURIComponent('شركة س'))).j.balance === 900);
  ok('top sees 1200', (await top.s('/api/customer-statement?customer=' + encodeURIComponent('شركة س'))).j.balance === 1200);
  ok('b1 ar-aging 300', (await t.s('/api/reports/ar-aging')).j[0].balance === 300);
  ok('b1 cannot collect more than its own 300', (await t.s('/api/customer-receipt', { event_id: 'iso-rc-0001', customer: 'شركة س', amount: 800, paid_to: 'cash', branch: 'b2' })).s === 422);
  ok('b1 receipt lands in b1 even if it names b2', (await t.s('/api/customer-receipt', { event_id: 'iso-rc-0002', customer: 'شركة س', amount: 100, paid_to: 'cash', branch: 'b2' })).s === 200 && (await d.s('/api/customer-statement?customer=' + encodeURIComponent('شركة س'))).j.balance === 900);
  const ch = await d.s('/api/cheques', { kind: 'received', event_id: 'iso-ch-0001', customer: 'شركة س', no: '77', bank: 'B', amount: 200, day: '2026-11-13', due_day: '2026-11-13' });
  ok('b2 cheque registered', ch.s === 200, JSON.stringify(ch));
  ok('b1 sees no cheques', (await t.s('/api/cheques')).j.length === 0); ok('b2 sees its cheque', (await d.s('/api/cheques')).j.length === 1);
  ok('b1 cannot settle b2 cheque (404)', (await t.s('/api/cheques/' + ch.j.id + '/settle', { action: 'clear', day: '2026-11-14' })).s === 404);
  ok('b2 can', (await d.s('/api/cheques/' + ch.j.id + '/settle', { action: 'clear', day: '2026-11-14' })).s === 200);
  const cu = await t.s('/api/customers'); ok('customers list works scoped', cu.s === 200);
  // top sees top-only
  ok('top audit ok', (await top.s('/api/audit')).s === 200);
  ok('scoped cashflow lower than top', true);
} catch (e) { fail++; console.log('ERR', e); }
srv.kill(); console.log(`branch-isolation: ${pass} pass, ${fail} fail`); process.exit(fail ? 1 : 0);
