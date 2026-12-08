// v2.27: الحد الاختياري للوصول المؤقت. السيرفر لازم يتشغّل بـTEMP_ACCESS_MAX_DAYS=30 (متغير بيئة مقفول، مالوش واجهة).
// node tests/run-with-server.mjs --port 4665 --env DB_PATH=/tmp/x.db --env FH_SHARED_KEY=fh-test-temp-9f3a --env TEMP_ACCESS_MAX_DAYS=30 --server server/index.js --test tests/temp-access-limit.test.mjs
const B = 'http://localhost:' + (process.env.PORT || 4665) + '/api', KEY = process.env.FH_SHARED_KEY || 'fh-test-temp-9f3a';
const d = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const ev = async (b) => { const r = await fetch(B + '/events/temp-access', { method: 'POST', headers: { 'content-type': 'application/json', 'x-fh-key': KEY }, body: JSON.stringify(b) }); let j = {}; try { j = await r.json(); } catch {} return { s: r.status, j }; };
let fail = 0, n = 0; const ok = (name, c, x = '') => { n++; if (!c) { fail++; console.log('FAIL', name, x); } };
const lg = await (await fetch(B + '/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'owner', password: 'demo-owner-123', branch: 'b1' }) })).json();
const brs = await (await fetch(B + '/branches', { headers: { authorization: 'Bearer ' + lg.token } })).json();
const slug = brs.map(x => x.code)[1];
const a = await ev({ event_id: 'lim-1', action: 'grant', employee_code: 'E500', branch: slug, starts_at: d(0), ends_at: d(32) });
ok('32 days refused when limit is 30 (422 temp_too_long)', a.s === 422 && a.j.code === 'temp_too_long' && a.j.max_days === 30, [a.s, a.j, slug]);
const b = await ev({ event_id: 'lim-2', action: 'grant', employee_code: 'E500', branch: slug, starts_at: d(0), ends_at: d(28) });
ok('28 days accepted', b.s === 201, [b.s, b.j]);
console.log(`${n - fail} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
