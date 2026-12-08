// v3.7: ربط التطبيقات (demo-link-v1) من ناحية الحسابات: من نفس الجهاز، بكود من جهاز تاني، فصل، والمفتاح عمره ما يظهر في أي رد غير رد الربط نفسه.
import { spawn } from 'node:child_process';
import os from 'node:os'; import fs from 'node:fs'; import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = process.env.LEDGER_DIR || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0; const ok = (n, c, x = '') => { c ? pass++ : (fail++, console.log('FAIL', n, x)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lan = Object.values(os.networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal)?.address;
const PORT = 4943, L = `http://127.0.0.1:${PORT}/api`, R = lan ? `http://${lan}:${PORT}/api` : null;
const PW = 'acc-test-pass-1';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'alp-'));
const srv = spawn(process.execPath, ['--no-warnings', 'server.js'], { cwd: root, env: { ...process.env, PORT: String(PORT), ACC_DB: path.join(dir, 'a.db'), ACC_OWNER_PASSWORD: PW, ACC_FEED_KEY: '', HOST: '0.0.0.0' }, stdio: 'ignore' });
const J = async (u, o = {}) => { const r = await fetch(u, { ...o, headers: { 'content-type': 'application/json', ...(o.headers || {}) }, body: o.body ? JSON.stringify(o.body) : undefined }); let j = {}; try { j = await r.json(); } catch {} return { s: r.status, j, cookie: (r.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ') }; };
try {
  for (let i = 0; i < 80; i++) { try { await fetch(L + '/health'); break; } catch { await sleep(250); } }
  const id = await J(L + '/link/identity');
  ok('identity: اسم عربي وعقد الربط', id.s === 200 && id.j.contract === 'demo-link-v1' && /[\u0600-\u06FF]/.test(id.j.name_ar), id.j);
  const lg = await J(L + '/login', { method: 'POST', headers: { 'x-requested-with': 'ledger' }, body: { password: PW } });
  ok('دخول المالك', lg.s === 200, lg.s);
  const A = { cookie: lg.cookie, 'x-requested-with': 'ledger' };
  // 1) نفس الجهاز: مفتاح مباشر
  const d = await J(L + '/link/request', { method: 'POST', headers: { 'x-requested-with': 'ledger' }, body: { client: 'cashier', client_name: 'الكاشير' } });
  ok('نفس الجهاز: مفتاح 64 هيكس', d.s === 200 && /^[a-f0-9]{64}$/.test(d.j.key || ''), d.j);
  const key = d.j.key;
  ok('المفتاح بيفتح مسار التغذية', (await J(L + '/feed/summary', { headers: { 'x-fh-key': key } })).s === 200);
  const pend0 = await J(L + '/link/pending', { headers: A });
  ok('pending للمالك وما فيهوش مفتاح', pend0.s === 200 && !JSON.stringify(pend0.j).includes(key));
  ok('pending من غير تسجيل دخول مرفوض', (await J(L + '/link/pending')).s === 401);
  ok('readiness للمالك فيها وسم بيانات الديمو', (await J(L + '/readiness', { headers: A })).j.items?.some((i) => i.key === 'demo_data'));
  // 2) فصل
  ok('فصل بمفتاح غلط 401', (await J(L + '/link/revoke', { method: 'POST', headers: { 'x-fh-key': 'x'.repeat(64) } })).s === 401);
  ok('فصل بالمفتاح الصح', (await J(L + '/link/revoke', { method: 'POST', headers: { 'x-fh-key': key } })).j.ok === 1);
  ok('بعد الفصل المفتاح مرفوض', (await J(L + '/feed/summary', { headers: { 'x-fh-key': key } })).s === 401);
  // 3) جهاز تاني: كود
  if (!R) { ok('مفيش عنوان شبكة للاختبار من جهاز تاني', false); }
  else {
    const q = await J(R + '/link/request', { method: 'POST', headers: { 'x-requested-with': 'ledger' }, body: { client: 'warehouse', client_name: 'المخزن' } });
    ok('جهاز تاني: طلب معلّق من غير مفتاح', q.s === 200 && q.j.pending === 1 && !q.j.key, q.j);
    const p = await J(L + '/link/pending', { headers: A }); const row = (p.j.pending || []).find((x) => x.request_id === q.j.request_id);
    ok('الكود ظاهر للمالك (6 أرقام)', row && /^\d{6}$/.test(row.code), p.j);
    ok('كود غلط 400', (await J(R + '/link/confirm', { method: 'POST', headers: { 'x-requested-with': 'ledger' }, body: { request_id: q.j.request_id, code: row && row.code === '000000' ? '111111' : '000000' } })).s === 400);
    const c = await J(R + '/link/confirm', { method: 'POST', headers: { 'x-requested-with': 'ledger' }, body: { request_id: q.j.request_id, code: row && row.code } });
    ok('كود صح: مفتاح', c.s === 200 && /^[a-f0-9]{64}$/.test(c.j.key || ''), c.j);
    ok('الكود لمرة واحدة', (await J(R + '/link/confirm', { method: 'POST', headers: { 'x-requested-with': 'ledger' }, body: { request_id: q.j.request_id, code: row && row.code } })).s === 410);
    ok('المفتاح الجديد شغال', (await J(L + '/feed/summary', { headers: { 'x-fh-key': c.j.key } })).s === 200);
    const p2 = await J(L + '/link/pending', { headers: A }); ok('المفتاح مش ظاهر في pending بعد الربط', !JSON.stringify(p2.j).includes(c.j.key));
    const q2 = await J(R + '/link/request', { method: 'POST', headers: { 'x-requested-with': 'ledger' }, body: { client: 'cost', client_name: 'التكاليف' } });
    ok('cancel بيلغي الطلب', (await J(L + '/link/cancel', { method: 'POST', headers: A, body: { request_id: q2.j.request_id } })).j.ok === 1);
    const p3 = await J(L + '/link/pending', { headers: A }); ok('الطلب الملغي اختفى', !(p3.j.pending || []).some((x) => x.request_id === q2.j.request_id));
    ok('cancel من غير مالك مرفوض', (await J(L + '/link/cancel', { method: 'POST', headers: { 'x-requested-with': 'ledger' }, body: { request_id: 'x' } })).s === 401);
    const aud = await J(L + '/audit', { headers: A });
    ok('سجل المراجعة ما فيهوش المفتاح', aud.s === 200 && !JSON.stringify(aud.j).includes(c.j.key) && !JSON.stringify(aud.j).includes(key));
    for (let i = 0; i < 5; i++) await J(R + '/link/confirm', { method: 'POST', headers: { 'x-requested-with': 'ledger' }, body: { request_id: 'nope', code: '000000' } });
    ok('محاولات كتير بتتحجب 429', (await J(R + '/link/confirm', { method: 'POST', headers: { 'x-requested-with': 'ledger' }, body: { request_id: 'nope', code: '000000' } })).s === 429);
  }
} finally { srv.kill(); await sleep(400); fs.rmSync(dir, { recursive: true, force: true }); }
console.log(pass + ' ناجح من ' + (pass + fail));
process.exit(fail ? 1 : 0);
