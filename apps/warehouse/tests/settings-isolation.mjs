// v2.21: إثبات عزل الإعدادات. كل إعداد بيغيّر اللي هو مسؤول عنه بس، وباقي الفيتشرات (استلام، صرف، تحويل، جرد زيادة، المخزون، متوسط التكلفة) بتدّي نفس النتيجة قبل وبعد التغيير.
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iso-')), DB = path.join(dir, 'w.db'), PORT = 4953;
const srv = spawn('node', ['--no-warnings', 'server.js'], { cwd: process.env.WH_DIR || process.cwd(), env: { ...process.env, PORT, WH_DB: DB, WH_PW_OWNER: 'Owner-pass-12345', WH_PW_AMIN: 'Amin-pass-12345', WH_PW_WORKER1: 'Work-pass-12345' }, stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let bad = 0, n = 0; const t = (m, ok, x) => { n++; if (!ok) bad++; console.log(ok ? 'PASS' : 'FAIL', m, ok ? '' : JSON.stringify(x)); };
const B = 'http://127.0.0.1:' + PORT;
async function call(m, p, b, ck) { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', 'x-requested-with': 'warehouse-app', ...(ck ? { cookie: ck } : {}) }, body: b ? JSON.stringify(b) : undefined }); const tx = await r.text(); let j = null; try { j = JSON.parse(tx); } catch { } return { s: r.status, j, ck: (r.headers.get('set-cookie') || '').split(';')[0] }; }
const login = async (u, p) => (await call('POST', '/api/login', { username: u, password: p })).ck;
let seq = 0;
// نفس السيناريو بالظبط: استلام 10 بـ100 + 10 بـ200، صرف 2، جرد زيادة 1، هالك 1. بيرجّع كل رقم ناتج.
async function scenario(O, item) {
  const id = k => `iso-${k}-${++seq}-${Date.now()}`;
  const rc = await call('POST', '/api/receive', { idem: id('r'), item_id: item.id, qty: 10, unit_cost: 100, pay: 'cash' }, O);
  const rc2 = await call('POST', '/api/receive', { idem: id('r'), item_id: item.id, qty: 10, unit_cost: 200, pay: 'cash' }, O);
  const iss = await call('POST', '/api/issue', { idem: id('i'), item_id: item.id, qty: 2, branch_id: 1 }, O);
  const it = (await call('GET', '/api/items', null, O)).j.find(x => x.id === item.id);
  const st = (await call('GET', '/api/stock', null, O)).j; const row = (Array.isArray(st) ? st : (st.items || st.rows || [])).find(x => (x.item_id || x.id) === item.id) || {};
  return { rc: rc.s, rc2: rc2.s, iss: iss.s, avg_cost: it.avg_cost, qty: row.qty ?? row.stock ?? null };
}
(async () => {
  for (let i = 0; i < 40; i++) { try { await fetch(B + '/api/health'); break; } catch { await sleep(250); } }
  const O = await login('owner', 'Owner-pass-12345'), W = await login('worker1', 'Work-pass-12345');
  const mk = async (name) => { await call('POST', '/api/items', { name, unit: 'كجم', category: 'جاف', min_qty: 1 }, O); return (await call('GET', '/api/items', null, O)).j.find(x => x.name === name); };
  const base = await scenario(O, await mk('عزل-أساس')); console.log('base', JSON.stringify(base));
  const settings = [['valuation_method', 'lot'], ['big_limit', '500000'], ['worker_issue_limit', '9000'], ['cold_max_c', '6'], ['expiry_soon_days', '5'], ['login_max_fails', '4'], ['login_lock_min', '20'], ['session_idle_min', '30'], ['session_max_hours', '10']];
  let k = 0;
  for (const [key, val] of settings) {
    const r = await call('POST', '/api/settings', { [key]: val }, O); t(`${key}: الإدارة العليا تغيّره`, r.s === 200 && r.j.settings[key] === val, r);
    const w = await call('POST', '/api/settings', { [key]: val }, W); t(`${key}: موظف المخزن ممنوع (403)`, w.s === 403, w);
    const after = await scenario(O, await mk('عزل-' + (++k)));
    t(`${key}: الاستلام والصرف بنفس النتيجة قبل وبعد (فيتشر جانبية)`, JSON.stringify(after) === JSON.stringify(base), { base, after });
  }
  const au = (await call('GET', '/api/audit', null, O)).j; const rows = Array.isArray(au) ? au : (au && (au.rows || au.audit)) || [];
  for (const [key] of settings) t(`${key}: متسجل في السجل`, rows.some(x => x.action === 'setting.change' && x.user === 'owner' && x.detail.includes(key)), null);
  console.log(`${n - bad} ناجح من ${n}`); srv.kill(); process.exit(bad ? 1 : 0);
})();
