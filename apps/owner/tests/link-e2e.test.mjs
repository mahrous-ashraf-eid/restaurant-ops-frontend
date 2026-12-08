// v2.25: من أول لآخر — ربط من غير .env ولا مفاتيح، والداشبورد يعرض أرقام التكاليف الحقيقية.
// بيشغّل المالك والتكاليف الحقيقي (COST_TREE، افتراضي ../demo-cost) بمتغيرات بيئة فاضية من المفاتيح،
// يربط، ويتأكد إن /api/costs live وإن مفتاح الربط هو اللي اتبعت (مش مفتاح تجريبي)، وبعد الفصل الطلبات ترجع 401 ومفيش بيانات حية.
// لو مجلد التكاليف مش موجود: بيتخطى وبيطبع SKIP صريح (مش نجاح).
import { spawn } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
const src = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const COST_TREE = process.env.COST_TREE || path.resolve(src, '..', 'demo-cost');
if (!fs.existsSync(path.join(COST_TREE, 'backend', 'server.js'))) { console.log('SKIP link-e2e: مجلد التكاليف مش موجود (' + COST_TREE + ')'); process.exit(0); }
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'own-e2e-'));
const skip = /[\\/]node_modules[\\/]|[\\/]data[\\/](owner\.db|\.secret|backups)/;
fs.cpSync(src, dir, { recursive: true, filter: s => !skip.test(s) });
const OPORT = '4941', O = 'http://127.0.0.1:' + OPORT, C = 'http://127.0.0.1:3003';
const clean = { ...process.env };
for (const k of ['OWNER_API_KEY', 'COST_OWNER_KEY', 'FH_KEY', 'COST_FEED_URL', 'COST_FEED_KEY', 'ACC_FEED_KEY', 'WH_FEED_KEY', 'ACC_FEED_URL', 'WH_FEED_URL']) delete clean[k];
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : (fail++, console.log('FAIL', n, x)); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const procs = [];
const cdb = path.join(dir, 'cost-e2e.db');
procs.push(spawn('node', ['--no-warnings', 'backend/server.js'], { cwd: COST_TREE, env: { ...clean, COST_DB: cdb, PORT: '3003', COST_PASSWORD: 'demo1234' }, stdio: 'ignore' }));
procs.push(spawn('node', ['--no-warnings', 'server.js'], { cwd: dir, env: { ...clean, OWNER_DB: path.join(dir, 'data', 'o.db'), PORT: OPORT, OWNER_PASSWORD: 'Owner-pass-12345' }, stdio: 'ignore' }));
const done = (c) => { procs.forEach(p => { try { p.kill(); } catch {} }); console.log(c ? 'فشل' : 'نجح', pass, 'ناجح،', fail, 'فاشل'); process.exit(c); };
let up = false;
for (let i = 0; i < 80 && !up; i++) { try { up = (await fetch(O + '/login.html')).ok && (await fetch(C + '/api/link/identity')).ok; } catch {} if (!up) await sleep(500); }
if (!up) { console.log('FAIL السيرفرين ما قامواش'); done(1); }
await sleep(800);
let ck = '';
const own = async (m, p, b) => { const r = await fetch(O + p, { method: m, headers: { 'content-type': 'application/json', 'x-requested-with': 'owner-app', cookie: ck }, body: b ? JSON.stringify(b) : undefined }); const sc = r.headers.getSetCookie?.() || []; if (sc.length) ck = sc.map(c => c.split(';')[0]).join('; '); const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch {} return { s: r.status, j, t }; };
ok('دخول المالك', (await own('POST', '/api/login', { username: 'owner', password: 'Owner-pass-12345' })).s === 200);
// قبل الربط: مفيش بيانات حية (مفيش مفتاح)
const before = await own('GET', '/api/costs');
ok('قبل الربط: التكاليف مش حية', before.j.live === false, JSON.stringify(before.j.live));
const p = await own('POST', '/api/links', { action: 'pair', app: 'cost' });
ok('الربط من نفس الجهاز', p.s === 200 && p.j.linked === true, p.t.slice(0, 120));
const after = await own('GET', '/api/costs');
ok('بعد الربط: /api/costs حية', after.j.live === true, JSON.stringify(after.j.live));
ok('بعد الربط: أرقام التكاليف موجودة', !!(after.j.feed && after.j.feed.totals && typeof after.j.feed.totals.revenue === 'number' && Array.isArray(after.j.feed.branches)));
const pa = await own('GET', '/api/alerts');
ok('تنبيهات الأسعار شغالة بعد الربط', pa.s === 200);
// المفتاح اللي اتبعت هو مفتاح الربط فعلاً: التكاليف سجّلت استخدامه
const cs = await (await fetch(C + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'cost-app' }, body: JSON.stringify({ password: 'demo1234' }) }));
const cck = (cs.headers.getSetCookie?.() || []).map(c => c.split(';')[0]).join('; ');
const keys = await (await fetch(C + '/api/keys', { headers: { cookie: cck } })).json();
const linked = (keys.sources || []).find(s => /owner/i.test(s.source) && s.has_key);
ok('التكاليف سجّلت استخدام مفتاح الربط (last_used)', !!(linked && linked.last_used), JSON.stringify(linked || keys).slice(0, 200));
ok('مفيش مفتاح في رد /api/costs ولا /api/links', !/[0-9a-f]{64}/.test(after.t) && !/[0-9a-f]{64}/.test((await own('GET', '/api/links')).t));
// المفتاح من قاعدة المالك: نقراه مرة بس عشان نجرب بيه بعد الفصل (من القاعدة مباشرة، مش من أي API)
const { DatabaseSync } = await import('node:sqlite');
const rd = new DatabaseSync(path.join(dir, 'data', 'o.db'), { readOnly: true });
const row = rd.prepare("select key from app_links where app='cost'").get(); rd.close();
const KEY = row && row.key;
ok('المفتاح متخزن في قاعدة المالك', /^[0-9a-f]{64}$/.test(KEY || ''));
const withKey = async () => (await fetch(C + '/api/owner-feed?from=2026-01-01&to=2026-12-31', { headers: { 'x-fh-key': KEY } })).status;
ok('المفتاح شغال قبل الفصل', (await withKey()) === 200);
const d = await own('POST', '/api/links', { action: 'disconnect', app: 'cost' });
ok('الفصل', d.s === 200 && d.j.ok === true, d.t.slice(0, 100));
ok('بعد الفصل: نفس المفتاح 401', (await withKey()) === 401);
ok('بعد الفصل: owner-feed من غير مفتاح 401', (await fetch(C + '/api/owner-feed?from=2026-01-01&to=2026-12-31')).status === 401);
const post = await own('GET', '/api/costs');
ok('بعد الفصل: التكاليف في المالك مش حية', post.j.live === false, JSON.stringify(post.j.live));
done(fail ? 1 : 0);
