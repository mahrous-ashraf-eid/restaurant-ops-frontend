// ربط التطبيقات (demo-link-v1) من ناحية المخزن: نفس الجهاز، كود من جهاز تاني، فصل، والمفتاح ما يظهرش في أي رد غير رد الربط.
import { spawn } from 'node:child_process';
import os from 'node:os'; import fs from 'node:fs'; import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0; const ok = (n, c, x = '') => { c ? pass++ : (fail++, console.log('FAIL', n, x)); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const lan = Object.values(os.networkInterfaces()).flat().find(i => i && i.family === 'IPv4' && !i.internal)?.address;
const PORT = 4971, L = `http://127.0.0.1:${PORT}`, R = lan ? `http://${lan}:${PORT}` : null;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whl-'));
const env = { ...process.env, PORT: String(PORT), WH_DB: path.join(dir, 'w.db'), WH_PW_OWNER: 'Owner-pass-12345', WH_PW_AMIN: 'Amin-pass-12345', WH_PW_WORKER1: 'Work-pass-12345', WH_PW_AUDITOR: 'Audit-pass-12345' };
const srv = spawn(process.execPath, ['--no-warnings', 'server.js'], { cwd: root, env, stdio: 'ignore' });
const J = async (u, o = {}) => { const r = await fetch(u, { ...o, headers: { 'content-type': 'application/json', 'x-requested-with': 'warehouse-app', ...(o.headers || {}) }, body: o.body ? JSON.stringify(o.body) : undefined }); let j = {}; try { j = await r.json(); } catch {} return { s: r.status, j, ck: (r.headers.get('set-cookie') || '').split(';')[0] }; };
try {
  for (let i = 0; i < 80; i++) { try { await fetch(L + '/api/health'); break; } catch { await sleep(250); } }
  const id = await J(L + '/api/link/identity');
  ok('identity: عقد الربط واسم عربي', id.s === 200 && id.j.contract === 'demo-link-v1' && /[\u0600-\u06FF]/.test(id.j.name_ar), id.j);
  const lg = await J(L + '/api/login', { method: 'POST', body: { username: 'owner', password: 'Owner-pass-12345' } });
  let A = { cookie: lg.ck };
  const me = await J(L + '/api/me', { headers: A });
  if (me.j.must_change) { const pc = await J(L + '/api/password', { method: 'POST', headers: A, body: { old: 'Owner-pass-12345', new: 'Owner-pass-67890' } }); if (pc.ck) A = { cookie: pc.ck }; }
  const d = await J(L + '/api/link/request', { method: 'POST', body: { client: 'owner', client_name: 'تطبيق المالك' } });
  ok('نفس الجهاز: مفتاح 64 هيكس', d.s === 200 && /^[a-f0-9]{64}$/.test(d.j.key || ''), d.j);
  const key = d.j.key;
  ok('المفتاح بيفتح /api/stock', (await J(L + '/api/stock', { headers: { 'x-fh-key': key } })).s === 200);
  const p0 = await J(L + '/api/link/pending', { headers: A });
  ok('pending للمالك وما فيهوش مفتاح', p0.s === 200 && !JSON.stringify(p0.j).includes(key), p0);
  ok('pending من غير دخول مرفوض', [401, 403].includes((await J(L + '/api/link/pending')).s));
  ok('فصل بمفتاح غلط 401', (await J(L + '/api/link/revoke', { method: 'POST', headers: { 'x-fh-key': 'x'.repeat(64) } })).s === 401);
  ok('فصل بالمفتاح الصح', (await J(L + '/api/link/revoke', { method: 'POST', headers: { 'x-fh-key': key } })).j.ok === 1);
  ok('بعد الفصل المفتاح مرفوض', (await J(L + '/api/stock', { headers: { 'x-fh-key': key } })).s === 401);
  if (!R) ok('مفيش عنوان شبكة للاختبار', false);
  else {
    const q = await J(R + '/api/link/request', { method: 'POST', body: { client: 'owner', client_name: 'تطبيق المالك' } });
    ok('جهاز تاني: طلب معلّق من غير مفتاح', q.s === 200 && q.j.pending === 1 && !q.j.key, q.j);
    const p = await J(L + '/api/link/pending', { headers: A }); const row = (p.j.pending || []).find(x => x.request_id === q.j.request_id);
    ok('الكود ظاهر للمالك (6 أرقام)', row && /^\d{6}$/.test(row.code), p.j);
    ok('كود غلط 400', (await J(R + '/api/link/confirm', { method: 'POST', body: { request_id: q.j.request_id, code: row.code === '000000' ? '111111' : '000000' } })).s === 400);
    const c = await J(R + '/api/link/confirm', { method: 'POST', body: { request_id: q.j.request_id, code: row.code } });
    ok('كود صح: مفتاح', c.s === 200 && /^[a-f0-9]{64}$/.test(c.j.key || ''), c.j);
    ok('الكود لمرة واحدة', (await J(R + '/api/link/confirm', { method: 'POST', body: { request_id: q.j.request_id, code: row.code } })).s === 410);
    ok('المفتاح الجديد شغال', (await J(L + '/api/stock', { headers: { 'x-fh-key': c.j.key } })).s === 200);
    const p2 = await J(L + '/api/link/pending', { headers: A }); ok('المفتاح مش ظاهر في pending', !JSON.stringify(p2.j).includes(c.j.key));
    const keys = await J(L + '/api/keys', { headers: A }); ok('قايمة المفاتيح ما فيهاش المفتاح', !JSON.stringify(keys.j).includes(c.j.key));
    const q2 = await J(R + '/api/link/request', { method: 'POST', body: { client: 'cost', client_name: 'التكاليف' } });
    ok('cancel بيلغي الطلب', (await J(L + '/api/link/cancel', { method: 'POST', headers: A, body: { request_id: q2.j.request_id } })).j.ok === 1);
    const p3 = await J(L + '/api/link/pending', { headers: A }); ok('الطلب الملغي اختفى', !(p3.j.pending || []).some(x => x.request_id === q2.j.request_id));
    const wk = await J(L + '/api/login', { method: 'POST', body: { username: 'worker1', password: 'Work-pass-12345' } });
    ok('عامل عادي ما يشوفش pending', [401, 403].includes((await J(L + '/api/link/pending', { headers: { cookie: wk.ck } })).s));
    const au = await J(L + '/api/audit', { headers: A }); ok('سجل المراجعة ما فيهوش المفتاح', !JSON.stringify(au.j).includes(c.j.key) && !JSON.stringify(au.j).includes(key));
    for (let i = 0; i < 22; i++) await J(R + '/api/link/confirm', { method: 'POST', body: { request_id: 'nope', code: '000000' } });
    ok('محاولات كتير بتتحجب 429', (await J(R + '/api/link/confirm', { method: 'POST', body: { request_id: 'nope', code: '000000' } })).s === 429);
  }
} finally { srv.kill(); await sleep(300); fs.rmSync(dir, { recursive: true, force: true }); }
console.log(pass + ' ناجح من ' + (pass + fail) + '\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
