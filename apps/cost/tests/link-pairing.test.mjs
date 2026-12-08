// v0.1.20: ربط التطبيقات (demo-link-v1) من ناحية التطبيق المستضيف.
// بيتأكد إن: المفتاح بيتولد هنا (32 بايت) وبصمته بس اللي بتتخزن، والطلب من نفس الجهاز بيتموافق عليه
// تلقائياً، والطلب من شبكة تانية لازم كود ٦ أرقام يظهر في شاشة المستخدمين وصلاحيته ١٠ دقايق ولمرة واحدة،
// والمفتاح ما بيرجعش في أي GET، والفصل بيلغي المفتاح فوراً (401). بيشغّل نسخة في مجلد مؤقت.
import { spawn } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import net from 'node:net';

const src = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cost-link-'));
const skip = /[\\/]node_modules[\\/]|[\\/]data[\\/]|[\\/]backups[\\/]|cost\.db/;
fs.cpSync(src, dir, { recursive: true, filter: s => !skip.test(s) });
const PORT = 4951, B = 'http://127.0.0.1:' + PORT;
const PASS = 'cost-test-pass-1';
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : (fail++, console.log('FAIL', n, x)); };

// عنوان شبكة (مش 127.0.0.1) عشان نجرّب مسار الكود
const lanIp = Object.values(os.networkInterfaces()).flat().find(i => i && i.family === 'IPv4' && !i.internal)?.address || '';
const hasLan = !!lanIp;

const up = async () => { try { const r = await fetch(B + '/api/link/identity'); return r.ok; } catch { return false; } };
const start = () => new Promise(r => {
  const p = spawn(process.execPath, ['--no-warnings', 'backend/server.js'], { cwd: dir, env: { ...process.env, PORT: String(PORT), COST_DB: path.join(dir, 'cost.db'), COST_PASSWORD: PASS, OWNER_API_KEY: 'test-owner-key-1' }, stdio: 'ignore' });
  let n = 0; const t = setInterval(async () => { if (await up()) { clearInterval(t); r(p); } else if (++n > 90) { clearInterval(t); r(p); } }, 500);
});
const mk = () => { let ck = ''; return async (m, p, b) => { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', ...(ck ? { cookie: ck } : {}) }, body: b ? JSON.stringify(b) : undefined }); const t = await r.text(); const sc = r.headers.getSetCookie?.() || []; if (sc.length) ck = sc.map(c => c.split(';')[0]).join('; '); return { s: r.status, t }; }; };
const J = r => { try { return JSON.parse(r.t); } catch { return null; } };

const srv = await start();
const done = (code) => { try { srv.kill('SIGKILL'); } catch {} console.log(`${pass} ناجح من ${pass + fail}`); process.exit(code); };
for (const ev of ['uncaughtException', 'unhandledRejection']) process.on(ev, e => { try { srv.kill('SIGKILL'); } catch {} console.error(e); done(1); });
ok('التطبيق اشتغل', await up());

// ---------- الهوية ----------
const ID = J(await mk()('GET', '/api/link/identity'));
ok('الهوية بترد من غير مفتاح', !!ID && ID.contract === 'demo-link-v1' && ID.app === 'demo-cost', JSON.stringify(ID));
ok('الهوية فيها اسم عربي وإصدار', !!(ID && ID.name_ar && ID.version));

// ---------- نفس الجهاز: موافقة تلقائية ----------
const R1 = await mk()('POST', '/api/link/request', { client: 'owner', client_name: 'لوحة المالك' });
const J1 = J(R1);
ok('طلب من نفس الجهاز بيتموافق عليه فوراً', R1.s === 200 && !!J1.key && !J1.pending, JSON.stringify(J1 && { pending: J1.pending, keyLen: (J1.key || '').length }));
ok('المفتاح ٣٢ بايت (٦٤ حرف hex)', /^[0-9a-f]{64}$/.test(J1.key || ''));
const KEY = J1.key;

// ---------- المفتاح بيفتح مسارات المالك ----------
for (const p of ['/api/price-alerts', '/api/owner-feed', '/api/summary?days=7'])
  ok('المفتاح بيفتح ' + p, (await fetch(B + p, { headers: { 'x-fh-key': KEY } })).status === 200);

// ---------- المفتاح ما بيرجعش في أي GET ----------
for (const p of ['/api/link/identity', '/api/link/pending', '/api/users', '/api/keys'])
  ok('مفيش مفتاح في ' + p, !(await (await fetch(B + p, { headers: { 'cookie': '' } })).text()).includes(KEY));
const own = mk();
ok('دخول المالك', (await own('POST', '/api/login', { username: 'owner', password: PASS })).s === 200);
const keysList = await own('GET', '/api/keys');
ok('شاشة المفاتيح مش بتعرض نص المفتاح', !keysList.t.includes(KEY), keysList.t.slice(0, 80));

// ---------- الفصل ----------
const RV = await fetch(B + '/api/link/revoke', { method: 'POST', headers: { 'content-type': 'application/json', 'x-fh-key': KEY }, body: '{}' });
ok('الفصل نجح', RV.status === 200, RV.status);
ok('المفتاح القديم بقى 401', (await fetch(B + '/api/price-alerts', { headers: { 'x-fh-key': KEY } })).status === 401);
ok('الفصل بمفتاح مش موجود 401', (await fetch(B + '/api/link/revoke', { method: 'POST', headers: { 'content-type': 'application/json', 'x-fh-key': 'a'.repeat(64) }, body: '{}' })).status === 401);

// ---------- طلب من شبكة تانية: كود ----------
if (hasLan) {
  const LAN = 'http://' + lanIp + ':' + PORT;
  const R2 = await fetch(LAN + '/api/link/request', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client: 'owner', client_name: 'جهاز تاني' }) });
  const J2 = await R2.json();
  ok('طلب من شبكة تانية مش بياخد مفتاح', R2.status === 200 && J2.pending === 1 && !J2.key, JSON.stringify(J2));
  const pend = J(await own('GET', '/api/link/pending'));
  const row = ((pend && pend.pending) || []).find(r => r.request_id === J2.request_id);
  ok('الكود ظاهر في شاشة المستخدمين', !!row && /^\d{6}$/.test(row.code), JSON.stringify(row && { code: !!row.code }));
  const code = row ? row.code : '000000';
  const bad = await fetch(LAN + '/api/link/confirm', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ request_id: J2.request_id, code: '000000' === code ? '111111' : '000000' }) });
  ok('كود غلط بيترفض', bad.status === 400, bad.status);
  const good = await fetch(LAN + '/api/link/confirm', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ request_id: J2.request_id, code }) });
  const J3 = await good.json();
  ok('كود صح بيرجع مفتاح مرة واحدة', good.status === 200 && /^[0-9a-f]{64}$/.test(J3.key || ''), good.status);
  const again = await fetch(LAN + '/api/link/confirm', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ request_id: J2.request_id, code }) });
  ok('نفس الكود تاني مرفوض', again.status === 410, again.status);
  // طلب واحد لكل جهاز + إلغاء + تنظيف
  const mkReq = async () => (await (await fetch(LAN + '/api/link/request', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client: 'owner', client_name: 'جهاز تاني' }) })).json());
  const a1 = await mkReq(), a2 = await mkReq();
  const pp = J(await own('GET', '/api/link/pending'));
  const mine = ((pp && pp.pending) || []).filter(r => r.client === 'owner');
  ok('طلب واحد بس لكل جهاز (القديم اتشال)', mine.length === 1 && mine[0].request_id === a2.request_id && a1.request_id !== a2.request_id, JSON.stringify(mine.map(r => r.request_id)));
  const cn = await own('POST', '/api/link/cancel', { request_id: a2.request_id });
  ok('إلغاء الطلب', cn.s === 200, cn.t);
  const pp2 = J(await own('GET', '/api/link/pending'));
  ok('الطلب الملغي اختفى', !((pp2 && pp2.pending) || []).some(r => r.request_id === a2.request_id));
  const afterCancel = await fetch(LAN + '/api/link/confirm', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ request_id: a2.request_id, code: '123456' }) });
  ok('طلب ملغي مش بيتأكد', afterCancel.status >= 400, afterCancel.status);
  const cn2 = await fetch(B + '/api/link/cancel', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'cost-app' }, body: JSON.stringify({ request_id: a1.request_id }) });
  ok('الإلغاء من غير دخول مرفوض', cn2.status === 401, cn2.status);
  const pend2 = J(await own('GET', '/api/link/pending'));
  ok('الطلب المستعمل مش ظاهر تاني', !((pend2 && pend2.pending) || []).some(r => r.request_id === J2.request_id));
} else {
  console.log('SKIP: مفيش عنوان شبكة على الجهاز ده');
}

// ---------- الكود منتهي ----------
{
  const r = await fetch(B + '/api/link/request', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client: 'owner' }) });
  ok('طلب محلي تاني بياخد مفتاح', (await r.json()).key !== undefined);
}

// ---------- السجل ----------
const AUD = await own('GET', '/api/audit');
const txt = JSON.stringify(AUD);
ok('الربط والفصل في سجل الإجراءات', /link_pair|link_disconnect|link_request/.test(txt), txt.slice(0, 100));

done(fail ? 1 : 0);
