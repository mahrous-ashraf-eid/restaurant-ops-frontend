// v2.21: طريقة تقييم الهالك وعجز الجرد (متوسط | تكلفة الدفعة) إعداد من الإدارة العليا، الافتراضي متوسط. قاعدة مؤقتة وقيم اختبار.
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'val-')), DB = path.join(dir, 'w.db'), PORT = 4952;
const srv = spawn('node', ['--no-warnings', 'server.js'], { cwd: process.env.WH_DIR || process.cwd(), env: { ...process.env, PORT, WH_DB: DB, WH_PW_OWNER: 'Owner-pass-12345', WH_PW_AMIN: 'Amin-pass-12345' }, stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let bad = 0, n = 0; const t = (m, ok, x) => { n++; if (!ok) bad++; console.log(ok ? 'PASS' : 'FAIL', m, ok ? '' : JSON.stringify(x)); };
const B = 'http://127.0.0.1:' + PORT;
async function call(m, p, b, ck) { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', 'x-requested-with': 'warehouse-app', ...(ck ? { cookie: ck } : {}) }, body: b ? JSON.stringify(b) : undefined }); const tx = await r.text(); let j = null; try { j = JSON.parse(tx); } catch { } return { s: r.status, j, ck: (r.headers.get('set-cookie') || '').split(';')[0] }; }
const login = async (u, p) => (await call('POST', '/api/login', { username: u, password: p })).ck;
(async () => {
  for (let i = 0; i < 40; i++) { try { await fetch(B + '/api/health'); break; } catch { await sleep(250); } }
  const O = await login('owner', 'Owner-pass-12345'), A = await login('amin', 'Amin-pass-12345');
  let r = await call('POST', '/api/items', { name: 'صنف تقييم', unit: 'كجم', category: 'جاف', min_qty: 1 }, O);
  const item = (await call('GET', '/api/items', null, O)).j.find(x => x.name === 'صنف تقييم');
  await call('POST', '/api/receive', { idem: 'val-recv-1', item_id: item.id, qty: 10, unit_cost: 100, pay: 'cash' }, O);
  await call('POST', '/api/receive', { idem: 'val-recv-2', item_id: item.id, qty: 10, unit_cost: 200, pay: 'cash' }, O);
  r = await call('GET', '/api/settings', null, O); t('الافتراضي متوسط', r.j && r.j.settings && r.j.settings.valuation_method === 'average' && r.j.can_edit === true, r);
  r = await call('POST', '/api/waste', { idem: 'val-waste-1', item_id: item.id, qty: 1, reason: 'اختبار هالك' }, O);
  t('الهالك بالمتوسط 150 مش 100', r.s === 200 && r.j.value === 150, r);
  const me = (await call('GET', '/api/me', null, A)).j;
  if (me && me.all_branches !== true) { r = await call('POST', '/api/settings', { valuation_method: 'lot' }, A); t('غير الإدارة العليا 403', r.s === 403, r); }
  r = await call('POST', '/api/settings', { valuation_method: 'bogus' }, O); t('قيمة غلط 400', r.s === 400, r);
  r = await call('POST', '/api/settings', { valuation_method: 'lot' }, O); t('المالك يغيّر لتكلفة الدفعة', r.s === 200 && r.j.settings.valuation_method === 'lot', r);
  r = await call('POST', '/api/waste', { idem: 'val-waste-2', item_id: item.id, qty: 1, reason: 'اختبار هالك 2' }, O);
  t('الهالك بتكلفة الدفعة (الدفعة الأولى 100)', r.s === 200 && r.j.value === 100, r);
  const au = (await call('GET', '/api/audit', null, O)).j; const rows = Array.isArray(au) ? au : (au && (au.rows || au.audit)) || [];
  t('السجل فيه مين غيّر والقيمة قبل وبعد', rows.some(x => x.action === 'setting.change' && x.user === 'owner' && /average/.test(x.detail) && /lot/.test(x.detail)), rows.slice(0, 3));
  r = await call('POST', '/api/settings', { valuation_method: 'average' }, O);
  const avg = (await call('GET', '/api/items', null, O)).j.find(x => x.id === item.id).avg_cost;
  r = await call('POST', '/api/waste', { idem: 'val-waste-3', item_id: item.id, qty: 1, reason: 'اختبار هالك 3' }, O);
  t('رجع متوسط: قيمة الهالك = متوسط الصنف الحالي', r.s === 200 && Math.abs(r.j.value - avg) < 0.01, { r, avg });
  r = await call('POST', '/api/settings', { worker_issue_limit: '-5' }, O); t('حد الموظف قيمة غلط 400', r.s === 400, r);
  r = await call('POST', '/api/settings', { worker_issue_limit: '100', cold_max_c: '6', expiry_soon_days: '5' }, O); t('حد الموظف والحرارة وأيام الصلاحية بتتغير من الإدارة العليا', r.s === 200 && r.j.settings.worker_issue_limit === '100' && r.j.settings.cold_max_c === '6' && r.j.settings.expiry_soon_days === '5', r);
  const au2 = (await call('GET', '/api/audit', null, O)).j; const rows2 = Array.isArray(au2) ? au2 : (au2 && (au2.rows || au2.audit)) || [];
  t('السجل فيه تغيير حد الموظف قبل/بعد', rows2.some(x => x.action === 'setting.change' && /worker_issue_limit/.test(x.detail) && /5000/.test(x.detail) && /100/.test(x.detail)), rows2.slice(0, 3));
  r = await call('POST', '/api/settings', { login_max_fails: '2' }, O); t('قفل الدخول أقل من 3 محاولات مرفوض', r.s === 400, r);
  r = await call('POST', '/api/settings', { login_lock_min: '4' }, O); t('مدة القفل أقل من 5 دقايق مرفوضة', r.s === 400, r);
  r = await call('POST', '/api/settings', { session_max_hours: '13' }, O); t('الجلسة أكتر من 12 ساعة مرفوضة', r.s === 400, r);
  r = await call('POST', '/api/settings', { login_max_fails: '3', login_lock_min: '30', session_max_hours: '8' }, O); t('الإدارة العليا تشدّد (3 محاولات، قفل 30، جلسة 8)', r.s === 200 && r.j.settings.login_max_fails === '3', r);
  for (let i = 0; i < 3; i++) await call('POST', '/api/login', { username: 'amin', password: 'wrong-pass-123' });
  r = await call('POST', '/api/login', { username: 'amin', password: 'Amin-pass-12345' }); t('بعد 3 محاولات غلط الحساب بيتقفل (423) حتى بالباسورد الصح', r.s === 423, r);
  console.log(`${n - bad} ناجح من ${n}`); srv.kill(); process.exit(bad ? 1 : 0);
})();
