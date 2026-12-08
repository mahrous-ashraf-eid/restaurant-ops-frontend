// v2.25: ربط التطبيقات في المالك — بيفشل على v2.24 (مفيش links.js ولا /api/links).
// بيشغّل نسخة من التطبيق في مجلد مؤقت + تطبيق مستضيف مزيّف (demo-link-v1) على بورت عشوائي،
// وبيغطي: الاكتشاف، الربط من نفس الجهاز، الربط بكود، الكود الغلط، تطبيق مش شغال، تطبيق تاني على العنوان،
// إن المفتاح ما بيظهرش في أي رد، والفصل وإلغاء المفتاح عند الطرفين.
import { spawn } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import http from 'node:http';
import crypto from 'node:crypto';

const src = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'own-links-'));
const skip = /[\\/]node_modules[\\/]|[\\/]data[\\/](owner\.db|\.secret|backups)/;
fs.cpSync(src, dir, { recursive: true, filter: s => !skip.test(s) });
const PORT = '4940', B = 'http://127.0.0.1:' + PORT;
const OWNER_PW = 'Owner-pass-12345';
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : (fail++, console.log('FAIL', n, x)); };

// ---------- تطبيق مستضيف مزيّف ----------
const HOST_PORT = 3999, HOST = 'http://127.0.0.1:' + HOST_PORT;
let issuedKey = '', revoked = 0, lastSeenKey = '', mode = 'local', pendingCode = '135790', pendingId = 'req-1', usedOnce = false;
const host = http.createServer((req, res) => {
  let body = '';
  req.on('data', c => body += c);
  req.on('end', () => {
    const send = (o, code = 200) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    const u = req.url.split('?')[0];
    if (u === '/api/link/identity') return send({ app: 'demo-cost', name_ar: 'مراقبة التكاليف', version: 'test-1', port: HOST_PORT, contract: 'demo-link-v1' });
    if (u === '/api/link/identity-other') return send({ app: 'demo-warehouse', name_ar: 'المخزن', contract: 'demo-link-v1' });
    if (u === '/api/link/request') {
      if (mode === 'down') return send({ error: 'nope' }, 500);
      if (mode === 'pending') return send({ ok: 1, pending: 1, request_id: pendingId });
      issuedKey = crypto.randomBytes(32).toString('hex');
      return send({ ok: 1, key: issuedKey });
    }
    if (u === '/api/link/confirm') {
      let b = {}; try { b = JSON.parse(body); } catch {}
      if (b.request_id !== pendingId || String(b.code) !== pendingCode) return send({ error: 'wrong code' }, 400);
      if (usedOnce) return send({ error: 'used' }, 410);
      usedOnce = true;
      issuedKey = crypto.randomBytes(32).toString('hex');
      return send({ ok: 1, key: issuedKey });
    }
    if (u === '/api/link/revoke') { revoked++; return send({ ok: 1 }); }
    if (u === '/api/feed') { lastSeenKey = String(req.headers['x-fh-key'] || ''); return send({ ok: 1, live: true }); }
    send({ error: 'not found' }, 404);
  });
});
await new Promise(r => host.listen(HOST_PORT, '127.0.0.1', r));

// ---------- التطبيق ----------
const runSeed = () => new Promise(r => { const p = spawn(process.execPath, ['seed.js'], { cwd: dir, stdio: 'ignore', env: { ...process.env } }); p.on('exit', r); });
const up = async () => { try { const r = await fetch(B + '/login.html'); return r.ok; } catch { return false; } };
const start = () => new Promise(r => {
  const p = spawn(process.execPath, ['--no-warnings', 'server.js'], { cwd: dir, env: { ...process.env, PORT, OWNER_PASSWORD: OWNER_PW }, stdio: 'ignore' });
  let n = 0; const t = setInterval(async () => { if (await up()) { clearInterval(t); r(p); } else if (++n > 90) { clearInterval(t); r(p); } }, 500);
});
const mk = () => { let ck = ''; return async (m, p, b) => { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', ...(ck ? { cookie: ck } : {}) }, body: b ? JSON.stringify(b) : undefined }); const t = await r.text(); const sc = r.headers.getSetCookie?.() || []; if (sc.length) ck = sc.map(c => c.split(';')[0]).join('; '); return { s: r.status, t }; }; };
const J = r => { try { return JSON.parse(r.t); } catch { return null; } };

await runSeed();
const srv = await start();
const done = (code) => { try { srv.kill('SIGKILL'); } catch {} host.close(); console.log(`${pass} ناجح من ${pass + fail}`); process.exit(code); };
for (const ev of ['uncaughtException', 'unhandledRejection']) process.on(ev, e => { try { srv.kill('SIGKILL'); } catch {} console.error(e); done(1); });
ok('السيرفر اشتغل', await up());

const own = mk();
ok('دخول المالك', (await own('POST', '/api/login', { username: 'owner', password: OWNER_PW })).s === 200);

// ---------- الاكتشاف ----------
const L0 = J(await own('GET', '/api/links'));
ok('GET /api/links بيرد', !!L0 && L0.ok === true, L0 && L0.links && L0.links.length);
ok('فيه ٥ تطبيقات معروفة', (L0.links || []).length === 5);
const cost0 = (L0.links || []).find(l => l.app === 'cost');
ok('التكاليف مش شغالة في الأول (مفيش سيرفر على ٣٠٠٣)', cost0 && cost0.state === 'down', cost0 && cost0.state);
ok('مفيش مفتاح معروض', (L0.links || []).every(l => l.key_present === false));

// ---------- الربط من نفس الجهاز ----------
const P1 = J(await own('POST', '/api/links', { action: 'pair', app: 'cost', url: HOST }));
ok('ربط من نفس الجهاز نجح', !!P1 && P1.ok === true && P1.linked === true, JSON.stringify(P1));
ok('المفتاح اتولد عند الطرف التاني', /^[0-9a-f]{64}$/.test(issuedKey));
const L1 = J(await own('GET', '/api/links'));
const cost1 = L1.links.find(l => l.app === 'cost');
ok('الحالة بقت متربط', cost1.state === 'linked' && cost1.key_present === true);
ok('المفتاح مش راجع في قائمة الروابط', !JSON.stringify(L1).includes(issuedKey));
for (const p of ['/api/me', '/api/settings', '/api/features', '/api/auditlog', '/api/users'])
  ok('مفيش مفتاح في ' + p, !(await own('GET', p)).t.includes(issuedKey));

// ---------- المفتاح المحفوظ = اللي الطرف التاني ولّده ----------
const stored = (() => { try { const { DatabaseSync } = process.getBuiltinModule('node:sqlite'); const db = new DatabaseSync(path.join(dir, 'data', 'owner.db')); const r = db.prepare('SELECT key FROM app_links WHERE app=?').get('cost'); db.close(); return r && r.key; } catch { return null; } })();
ok('المفتاح المحفوظ في القاعدة هو اللي الطرف التاني ولّده', stored === issuedKey && /^[0-9a-f]{64}$/.test(String(stored)), String(stored).slice(0, 8));

// ---------- تطبيق تاني على نفس العنوان ----------
const PM = J(await own('POST', '/api/links', { action: 'pair', app: 'warehouse', url: HOST }));
ok('عنوان تطبيق مختلف بيترفض', !!PM && PM.ok === false && PM.error === 'app_mismatch', JSON.stringify(PM));

// ---------- تطبيق مش شغال ----------
const PD = J(await own('POST', '/api/links', { action: 'pair', app: 'cost', url: 'http://127.0.0.1:3998' }));
ok('تطبيق مش شغال بيترفض برسالة', !!PD && PD.ok === false && PD.error === 'down', JSON.stringify(PD));

// ---------- الربط بكود ----------
mode = 'pending';
const PC = J(await own('POST', '/api/links', { action: 'pair', app: 'cost', url: HOST }));
ok('من برّه الجهاز بيطلب كود', !!PC && PC.ok === true && PC.pending === true && PC.request_id === pendingId, JSON.stringify(PC));
const bad = J(await own('POST', '/api/links', { action: 'confirm', app: 'cost', url: HOST, request_id: pendingId, code: '000000' }));
ok('كود غلط بيترفض', !!bad && bad.ok === false, JSON.stringify(bad));
const shortCode = J(await own('POST', '/api/links', { action: 'confirm', app: 'cost', url: HOST, request_id: pendingId, code: '12' }));
ok('كود ناقص بيترفض', !!shortCode && shortCode.ok === false);
const good = J(await own('POST', '/api/links', { action: 'confirm', app: 'cost', url: HOST, request_id: pendingId, code: pendingCode }));
ok('كود صح بيربط', !!good && good.ok === true && good.linked === true, JSON.stringify(good));
const again = J(await own('POST', '/api/links', { action: 'confirm', app: 'cost', url: HOST, request_id: pendingId, code: pendingCode }));
ok('نفس الكود تاني بيترفض (مرة واحدة)', !!again && again.ok === false, JSON.stringify(again));
mode = 'local';

// ---------- الفصل ----------
const D1 = J(await own('POST', '/api/links', { action: 'disconnect', app: 'cost' }));
ok('الفصل نجح والمفتاح اتلغى عند الطرفين', !!D1 && D1.ok === true && D1.revoked === true && revoked > 0, JSON.stringify(D1));
const L2 = J(await own('GET', '/api/links'));
ok('الرابط اتشال من القاعدة', L2.links.find(l => l.app === 'cost').key_present === false);
const D2 = J(await own('POST', '/api/links', { action: 'disconnect', app: 'cost' }));
ok('فصل تطبيق مش مربوط = ٤٠٤', !!D2 && D2.ok === false);

// ---------- السجل ----------
const AUD = J(await own('GET', '/api/auditlog'));
const rows = JSON.stringify((AUD && (AUD.rows || AUD.entries || AUD.log)) || []);
ok('الربط والفصل في سجل الإجراءات', rows.includes('link_pair') && rows.includes('link_disconnect'), rows.slice(0, 120));
ok('السجل مكتوب فيه مين عملها', rows.includes('owner'));

// ---------- موظف مش المالك ----------
const br = (J(await own('GET', '/api/users')).branches || [])[0];
await own('POST', '/api/users', { action: 'create', username: 'adm9', name: 'adm', role: 'admin', branch: br, password: 'Acc-pass-12345678' });
const adm = mk();
await adm('POST', '/api/login', { username: 'adm9', password: 'Acc-pass-12345678' });
await adm('POST', '/api/profile', { current: 'Acc-pass-12345678', next: 'Acc-pass-12345678x' });
const adm2 = mk();
await adm2('POST', '/api/login', { username: 'adm9', password: 'Acc-pass-12345678x' });
ok('المدير مرفوض يقرا الروابط', (await adm2('GET', '/api/links')).s === 403);
ok('المدير مرفوض يربط', (await adm2('POST', '/api/links', { action: 'pair', app: 'cost', url: HOST })).s === 403);

done(fail ? 1 : 0);
