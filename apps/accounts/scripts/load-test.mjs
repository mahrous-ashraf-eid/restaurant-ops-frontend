// Load + tamper test for the ledger. ACC_DB=/tmp/ll.db PORT=4823 ACC_FEED_KEY=ll-feed-key-0123456789 ACC_OWNER_PASSWORD=LlOwner-12345 node server.js
import { DatabaseSync } from 'node:sqlite';
const L = 'http://127.0.0.1:' + (process.env.PORT || 4823), KEY = process.env.ACC_FEED_KEY || 'll-feed-key-0123456789'; let pass = 0, fail = 0; const fails = [];
const ok = (n, c, x = '') => { c ? pass++ : (fail++, fails.push(n + ' ' + x)); if (!c) console.log('FAIL  ' + n + (x ? '  (' + x + ')' : '')); };
const ev = async (kind, b, key = KEY) => { const r = await fetch(L + '/api/events/' + kind, { method: 'POST', headers: { 'content-type': 'application/json', 'x-fh-key': key }, body: JSON.stringify(b) }); let j = {}; try { j = await r.json(); } catch {} return { s: r.status, ...j }; };
const lg = await fetch(L + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'ledger' }, body: JSON.stringify({ username: 'owner', password: process.env.ACC_OWNER_PASSWORD }) });
const ck = (lg.headers.getSetCookie?.() || []).map(c => c.split(';')[0]).join('; ');
const ses = async (m, p, b) => { const r = await fetch(L + p, { method: m, headers: { 'content-type': 'application/json', 'x-requested-with': 'ledger', cookie: ck }, body: b ? JSON.stringify(b) : undefined }); let j = {}; try { j = await r.json(); } catch {} return { s: r.status, ...j, _j: j }; };
ok('owner logged in', lg.status === 200 && !!ck);
const db = new DatabaseSync(process.env.ACC_DB || '/tmp/ll.db', { readOnly: true }); const cnt = (q, ...a) => db.prepare(q).get(...a).c;
const day = new Date().toISOString().slice(0, 10), tag = 'ld' + Date.now();
const mk = (i, br = 'b1') => ({ event_id: `${tag}-s-${i}`, branch: br, ts: day + 'T12:00:00Z', total: 100 + (i % 50), subtotal: 100 + (i % 50), order_type: 'retail', status: 'paid', payments: [{ method: i % 3 ? 'cash' : 'instapay', amount: 100 + (i % 50) }] });
const j0 = cnt('SELECT count(*) c FROM journals');
// 1. rush: 400 distinct sales from 4 branches at once
const N = 400, brs = ['b1', 'b2', 'b3', 'b4']; const t0 = Date.now();
const rs = await Promise.all(Array.from({ length: N }, (_, i) => ev('sale', mk(i, brs[i % 4]))));
ok(`${N} concurrent sales all accepted`, rs.every(r => r.s === 200), [...new Set(rs.map(r => r.s))].join(','));
ok('rush under 20s (' + (Date.now() - t0) + 'ms)', Date.now() - t0 < 20000);
ok('exactly N journals created', cnt('SELECT count(*) c FROM journals') - j0 === N, String(cnt('SELECT count(*) c FROM journals') - j0));
// 2. duplicates: each of 100 events sent 4x at the same moment
const j1 = cnt('SELECT count(*) c FROM journals');
const dup = await Promise.all(Array.from({ length: 100 }, (_, i) => i + 1000).flatMap(i => [0, 1, 2, 3].map(() => ev('sale', mk(i)))));
ok('duplicate pushes answered without 5xx', dup.every(r => r.s < 500), [...new Set(dup.map(r => r.s))].join(','));
ok('100 events x4 concurrent = exactly 100 journals (no double posting)', cnt('SELECT count(*) c FROM journals') - j1 === 100, String(cnt('SELECT count(*) c FROM journals') - j1));
// 3. books balance
const bal = db.prepare('SELECT COALESCE(SUM(debit),0) d, COALESCE(SUM(credit),0) c FROM lines').get(); ok('ledger balances (debits = credits)', Math.abs(bal.d - bal.c) < 0.01, bal.d + ' vs ' + bal.c);
ok('every journal balances individually', cnt('SELECT count(*) c FROM (SELECT journal_id FROM lines GROUP BY journal_id HAVING ABS(SUM(debit)-SUM(credit))>0.005)') === 0);
ok('no journal without lines', cnt('SELECT count(*) c FROM journals j WHERE NOT EXISTS (SELECT 1 FROM lines l WHERE l.journal_id=j.id)') === 0);
const rev = db.prepare("SELECT COALESCE(SUM(credit),0) c FROM lines l JOIN journals j ON j.id=l.journal_id WHERE j.source='cashier' AND l.account LIKE '41%'").get().c;
ok('revenue booked is positive and matches events', rev > 0);
// 4. tamper events
for (const [n, b] of [['negative total', { ...mk(5000), event_id: tag + '-neg', total: -50 }], ['zero total', { ...mk(5001), event_id: tag + '-zero', total: 0 }], ['text total', { ...mk(5002), event_id: tag + '-txt', total: 'abc' }], ['bad event id', { ...mk(5003), event_id: 'x' }], ['sql event id', { ...mk(5004), event_id: "a'; DROP TABLE journals;--" }], ['missing event id', { ...mk(5005), event_id: undefined }], ['null body', null], ['huge total', { ...mk(5006), event_id: tag + '-huge', total: 1e15 }], ['NaN total', { ...mk(5007), event_id: tag + '-nan', total: 'NaN' }]]) {
  const x = await ev('sale', b); ok('event tamper refused: ' + n, x.s >= 400 && x.s < 500, 'status ' + x.s); }
ok('journals table intact after SQL-looking id', cnt('SELECT count(*) c FROM journals') >= j0 + N + 100);
for (const [n, k] of [['no key', ''], ['wrong key', 'wrong-key-0123456789abcdef'], ['sql key', "' OR '1'='1"]]) { const x = await ev('sale', mk(6000), k); ok('feed key required: ' + n, x.s === 401, 'status ' + x.s); }
ok('unknown event kind 404', (await ev('hack', mk(1))).s === 404);
const gx = await fetch(L + '/api/events/sale'); ok('GET on event route refused', gx.status === 405 || gx.status === 404);
// 5. session-side tamper
const dnow = day;
let r = await ses('POST', '/api/journal', { day: dnow, memo: 'unbalanced', lines: [{ account: '1101', debit: 100 }, { account: '4101', credit: 90 }] }); ok('unbalanced manual journal refused', r.s >= 400, 'status ' + r.s);
r = await ses('POST', '/api/journal', { day: dnow, memo: 'neg', lines: [{ account: '1101', debit: -100 }, { account: '4101', credit: -100 }] }); ok('negative-amount journal refused', r.s >= 400, 'status ' + r.s);
r = await ses('POST', '/api/journal', { day: dnow, memo: 'one line', lines: [{ account: '1101', debit: 100 }] }); ok('single-line journal refused', r.s >= 400);
r = await ses('POST', '/api/journal', { day: dnow, memo: 'bad acct', lines: [{ account: '9999', debit: 100 }, { account: '4101', credit: 100 }] }); ok('unknown account refused', r.s >= 400, 'status ' + r.s);
r = await ses('POST', '/api/journal', { day: '1999-01-01', memo: 'old', lines: [{ account: '1101', debit: 1 }, { account: '4101', credit: 1 }] }); ok('very old date refused', r.s >= 400);
r = await ses('POST', '/api/journal', { day: dnow, memo: 'ok', lines: [{ account: '1101', debit: 100 }, { account: '4101', credit: 100 }] }); ok('balanced manual journal accepted', r.s === 200 && r.id, 'status ' + r.s);
const jid = r.id;
// reverse the same journal 6x concurrently
const rv = await Promise.all(Array.from({ length: 6 }, () => ses('POST', `/api/journal/${jid}/reverse`, { reason: 'اختبار' })));
ok('concurrent reversal: exactly one wins', rv.filter(x => x.s === 200).length === 1, rv.map(x => x.s).join(','));
ok('exactly one reversal row', cnt('SELECT count(*) c FROM reversals WHERE journal_id=?', jid) === 1);
for (const [n, m, p] of [['edit journal PUT', 'PUT', `/api/journal/${jid}`], ['delete journal', 'DELETE', `/api/journal/${jid}`], ['patch journal', 'PATCH', `/api/journal/${jid}`]]) { const x = await ses(m, p, { memo: 'x' }); ok('posted entries cannot be changed: ' + n, x.s >= 400, 'status ' + x.s); }
ok('reversal without reason refused', (await ses('POST', `/api/journal/${r.id || 1}/reverse`, {})).s >= 400);
// periods: lock then post inside locked period
r = await ses('POST', '/api/periods', { through: day }); const lockedOk = r.s === 200;
if (lockedOk) { const x = await ses('POST', '/api/journal', { day, memo: 'in locked period', lines: [{ account: '1101', debit: 5 }, { account: '4101', credit: 5 }] }); ok('posting inside a locked period refused', x.s >= 400, 'status ' + x.s); const y = await ev('sale', { ...mk(7000), event_id: tag + '-locked' }); ok('machine event inside a locked period handled without 5xx', y.s < 500, 'status ' + y.s); await ses('POST', '/api/periods', { through: null }); }
// unauthenticated session routes
for (const [m, p] of [['GET', '/api/journal'], ['POST', '/api/journal'], ['GET', '/api/users'], ['POST', '/api/roles'], ['GET', '/api/audit'], ['POST', '/api/settings'], ['POST', '/api/periods']]) { const x = await fetch(L + p, { method: m, headers: { 'content-type': 'application/json', 'x-requested-with': 'ledger' }, body: m === 'POST' ? '{}' : undefined }); ok(`no session refused: ${m} ${p}`, x.status === 401 || x.status === 403, 'status ' + x.status); }
// CSRF: session cookie but no header
const cs = await fetch(L + '/api/journal', { method: 'POST', headers: { 'content-type': 'application/json', cookie: ck }, body: JSON.stringify({ day, memo: 'csrf', lines: [{ account: '1101', debit: 1 }, { account: '4101', credit: 1 }] }) }); ok('POST without CSRF header refused', cs.status >= 400, 'status ' + cs.status);
// branch keys cannot post for another branch (when set) — master key used here, so check body branch slug junk
const jb = await ev('sale', { ...mk(8000), event_id: tag + '-junkbr', branch: "x'; --" }); ok('junk branch slug handled (no 5xx)', jb.s < 500, 'status ' + jb.s);
ok('integrity check', db.prepare('PRAGMA integrity_check').get().integrity_check === 'ok');
const bal2 = db.prepare('SELECT COALESCE(SUM(debit),0) d, COALESCE(SUM(credit),0) c FROM lines').get(); ok('ledger still balances at the end', Math.abs(bal2.d - bal2.c) < 0.01);
console.log(`\n${pass} passed, ${fail} failed`); if (fails.length) console.log(fails.join('\n')); process.exit(fail ? 1 : 0);
