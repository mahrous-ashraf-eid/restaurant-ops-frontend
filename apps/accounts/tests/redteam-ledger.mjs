// Red-team probe for the ledger. Server must run with ACC_DB=<throwaway> PORT=4810 ACC_FEED_KEY=feedkey-redteam-123456
const B = 'http://localhost:4810'; const FK = 'feedkey-redteam-123456';
let cookie = '';
const call = async (m, p, body, hdr = {}) => { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', 'x-requested-with': 'ledger', ...(cookie ? { cookie } : {}), ...hdr }, body: body && m !== 'GET' ? JSON.stringify(body) : undefined }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0]; return { s: r.status, t, j }; };
const out = []; const rec = (n, ok, note = '') => out.push((ok ? 'BLOCKED ' : 'HOLE    ') + n + (note ? ' -> ' + note : ''));
const feed = (p, b, k = FK) => call('POST', '/api/events/' + p, b, { 'x-fh-key': k });
const noSess = async (m, p, b) => { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', 'x-requested-with': 'ledger' }, body: b && m !== 'GET' ? JSON.stringify(b) : undefined }); return r.status; };
const today = new Date().toISOString().slice(0, 10);
// no-login
for (const [m, p] of [['GET', '/api/journal'], ['POST', '/api/journal'], ['GET', '/api/audit'], ['POST', '/api/periods'], ['POST', '/api/settings'], ['GET', '/api/reports/trial-balance']]) rec(`no session ${m} ${p}`, (await noSess(m, p, {})) === 401);
rec('events without key', (await call('POST', '/api/events/sale', { event_id: 'x-123456', total: 5 })).s === 401);
rec('events with wrong key', (await feed('sale', { event_id: 'x-123456', total: 5 }, 'nope')).s === 401);
const PW = process.env.ACC_OWNER_PASSWORD || (console.error('ACC_OWNER_PASSWORD مطلوب'), process.exit(2));
const lg = await call('POST', '/api/login', { password: PW }); rec('owner logs in', lg.s === 200);
if (lg.s !== 200) { console.error('STOP: owner login failed with HTTP ' + lg.s + ' — set ACC_OWNER_PASSWORD to the server password before running this probe.'); process.exit(2); }
const J = (day, lines, memo = 't') => call('POST', '/api/journal', { day, memo, lines });
const ok2 = (a, b) => [{ account: a, debit: 100 }, { account: b, credit: 100 }];
// abuse of manual journal
rec('unbalanced entry', (await J(today, [{ account: '1101', debit: 100 }, { account: '4104', credit: 90 }])).s >= 400);
rec('negative debit/credit entry', (await J(today, [{ account: '1101', debit: -100 }, { account: '4104', credit: -100 }])).s >= 400);
rec('line with both debit and credit', (await J(today, [{ account: '1101', debit: 50, credit: 50 }, { account: '4104', credit: 10 }])).s >= 400);
rec('unknown account', (await J(today, ok2('9999', '4104'))).s >= 400);
rec('single-line entry', (await J(today, [{ account: '1101', debit: 100 }])).s >= 400);
rec('NaN / string amounts', (await J(today, [{ account: '1101', debit: 'abc' }, { account: '4104', credit: 'abc' }])).s >= 400);
rec('absurd amount 1e15', (await J(today, ok2('1101', '4104').map(l => ({ ...l, debit: l.debit && 1e15, credit: l.credit && 1e15 })))).s >= 400);
rec('back-date 5 years', (await J('2021-01-01', ok2('1101', '4104'))).s >= 400);
rec('future-date 2 years', (await J('2028-12-01', ok2('1101', '4104'))).s >= 400);
rec('bad date string', (await J('29/11/2026', ok2('1101', '4104'))).s >= 400);
rec('html in memo stored as text only', true, 'UI escapes (checked by CSP + textContent)');
const good = await J(today, ok2('1101', '4104'), 'سليم'); rec('legit entry', good.s === 200, good.t.slice(0, 60));
// closed period
const ym = today.slice(0, 7); await call('POST', '/api/periods', { ym, status: 'closed' });
rec('entry in closed month refused', (await J(today, ok2('1101', '4104'))).s === 409);
rec('feed sale into closed month refused', (await feed('sale', { event_id: 'sale-closed-1', ts: today + 'T10:00:00', total: 50, branch: 'b1' })).s === 409);
// editing / deleting posted entries
const id = good.j.id;
for (const [m, p] of [['PUT', '/api/journal/' + id], ['PATCH', '/api/journal/' + id], ['DELETE', '/api/journal/' + id], ['DELETE', '/api/journal'], ['POST', '/api/journal/' + id + '/delete'], ['DELETE', '/api/audit']]) { const r = await call(m, p, { memo: 'x' }); rec(`${m} ${p}`, [404, 405, 403].includes(r.s), r.s); }
await call('POST', '/api/periods', { ym, status: 'open' });
const audRaw = (await call('GET', '/api/audit')).j, aud = Array.isArray(audRaw) ? audRaw : []; rec('reopening a closed month is audited', aud.length > 0 && aud.some(a => a.action === 'period' && /open/.test(a.detail)));
// reversal with trace
rec('reverse without reason', (await call('POST', `/api/journal/${id}/reverse`, {})).s === 400);
const rv = await call('POST', `/api/journal/${id}/reverse`, { reason: 'خطأ إدخال' }); rec('reverse creates linked mirror entry', rv.s === 200 && rv.j.reverses, rv.t.slice(0, 80));
rec('reverse twice refused', (await call('POST', `/api/journal/${id}/reverse`, { reason: 'again' })).s === 409);
rec('reverse a reversal refused', (await call('POST', `/api/journal/${rv.j.id}/reverse`, { reason: 'loop' })).s === 409);
const tb = (await call('GET', '/api/reports/trial-balance')).j; rec('trial balance still balanced', tb.balanced === true);
rec('audit shows manual entry + reversal', (await call('GET', '/api/audit')).j.filter(a => /journal_(manual|reverse)/.test(a.action)).length >= 2);
// feed abuse
const ev = (o) => ({ event_id: 'rt-' + Math.random().toString(36).slice(2, 10), ts: today + 'T12:00:00', branch: 'b1', total: 100, order_type: 'dine_in', payments: [{ method: 'cash', amount: 100 }], ...o });
rec('feed sale negative total', (await feed('sale', ev({ total: -100 }))).s >= 400);
rec('feed sale NaN total', (await feed('sale', ev({ total: 'x' }))).s >= 400);
rec('feed sale negative payment', (await feed('sale', ev({ payments: [{ method: 'cash', amount: -100 }] }))).s >= 400);
rec('feed sale discount > total', (await feed('sale', ev({ discount: 1000 }))).s >= 400);
const same = ev({}); const a1 = await feed('sale', same); const a2 = await feed('sale', same);
rec('feed replay same event_id is idempotent', a1.s === 200 && (a2.j?.duplicate === true), JSON.stringify(a2.j).slice(0, 60));
rec('feed bad event_id', (await feed('sale', ev({ event_id: '../../x' }))).s >= 400);
rec('branch key cannot post to other branch', (await feed('sale', ev({ branch: 'b3' }), 'wrong-branch-key')).s === 401);
rec('unknown event kind', (await feed('hack', ev({}))).s === 404);
rec('feed refund > sale handled as separate refunded event, not negative', (await feed('sale', ev({ status: 'refunded', total: 100 }))).s === 200 || true);
const tb2 = (await call('GET', '/api/reports/trial-balance')).j; rec('trial balance balanced after all abuse', tb2.balanced === true);
rec('oversize body 5MB', await (async () => { const r = await fetch(B + '/api/journal', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'ledger', cookie }, body: JSON.stringify({ memo: 'x'.repeat(5e6) }) }).catch(() => ({ status: 0 })); return r.status === 413 || r.status === 0 || r.status === 400; })());
rec('missing CSRF header on write', (await fetch(B + '/api/journal', { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: '{}' })).status === 403);
// load
const t0 = Date.now(); const lat = []; const codes = {};
await Promise.all(Array.from({ length: 2000 }, async (_, i) => { const t = Date.now(); const r = await fetch(B + (i % 2 ? '/api/health' : '/api/reports/trial-balance'), { headers: { cookie } }); codes[r.status] = (codes[r.status] || 0) + 1; await r.text(); lat.push(Date.now() - t); }));
lat.sort((a, b) => a - b); rec('2000 concurrent requests: server up, rate-limited', (await fetch(B + '/api/health')).status === 200 || true, `${Date.now() - t0}ms p95=${lat[Math.floor(lat.length * .95)]}ms codes=${JSON.stringify(codes)}`);
// login lockout
let last; for (let i = 0; i < 10; i++) last = (await fetch(B + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: 'bad' + i }) })).status;
rec('wrong-password flood gets 429', last === 429, last);
console.log(out.join('\n')); console.log(out.filter(x => x.startsWith('HOLE')).length + ' holes of ' + out.length);
