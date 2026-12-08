// اختبار تنوّع الأيام — نور البحر (v3.89 r14)
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
const require = createRequire(import.meta.url);

const ROOT = process.env.FH_ROOT || '/tmp/fh/r14/demo-suite';
const CASH = 'http://127.0.0.1:4601/api';
const COST = 'http://127.0.0.1:4603';
const APPS = [['cashier',4601],['warehouse',4602],['cost',4603],['accounts',4604],['owner',4605],['taqum',4606]];
const DAY = Number(process.argv[2] || 1);
const BRANCH = 'b1';

const sec = Object.fromEntries(fs.readFileSync(ROOT + '/data/.secrets', 'utf8').trim().split(/\r?\n/).map(l => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1)]; }));

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const checks = [];
const log = [];
function check(name, ok, detail) { checks.push({ name, ok: !!ok, detail }); console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (detail !== undefined ? '  ' + JSON.stringify(detail).slice(0, 500) : '')); }
function note(name, detail) { log.push({ name, detail }); }

async function api(base, method, p, body, headers = {}) {
  const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const txt = await r.text();
  let j; try { j = JSON.parse(txt); } catch { j = { raw: txt.slice(0, 600) }; }
  return { s: r.status, j };
}

let COOKIE = '';
const auth = () => ({ cookie: COOKIE });
const C = (m, p, b, h) => api(CASH, m, p, b, { ...auth(), ...(h || {}) });

// نفس مسار الدخول اللي البوابة بتستخدمه: كوكي جلسة موقّع بمفتاح المنظومة (مفيش مستخدم بيتخطى)
async function login() {
  // أول تشغيل على تثبيت نضيف: الكاشير مالوش مستخدمين غير بعد الإعداد الأول (نفس اللي الهب بيعمله)
  const stt = await api(CASH, 'GET', '/setup/status');
  if (stt.s === 200 && stt.j && stt.j.needs_setup) {
    const su = await api(CASH, 'POST', '/setup', { store_name: 'نور البحر', username: 'owner', password: sec.PWD, pin: sec.PIN || '1234', keep_demo: true });
    note('setup.first_run', { status: su.s, body: su.j });
  }
  const sso = require(ROOT + '/shared/sso.cjs');
  const st = JSON.parse(fs.readFileSync(ROOT + '/data/auth-state.json', 'utf8'));
  const live = st.users && st.users.owner;
  if (!live || !live.active) throw new Error('owner is not active in auth-state.json');
  const db = dbRO();
  const u = db.prepare("SELECT id FROM users WHERE lower(username)='owner'").get();
  db.close();
  const tok = sso.sign({ sub: u.id, u: 'owner', r: live.role, n: live.name, apps: live.apps,
    br: (live.branches && live.branches.length) ? live.branches : [BRANCH], tv: live.tv || 0,
    exp: Date.now() + 7 * 86400e3, iat: Date.now() }, sec.FH_SESSION_KEY);
  COOKIE = 'fh_sess_cashier=' + tok;
  const me = await C('GET', '/me');
  if (me.s !== 200) throw new Error('session rejected: ' + me.s + ' ' + JSON.stringify(me.j).slice(0, 200));
  note('login', { user: me.j.username || me.j.name, role: me.j.role, branch: me.j.branch });
}

const dbRO = () => new DatabaseSync(ROOT + '/data/cashier.db', { readOnly: true });
const accRO = () => new DatabaseSync(ROOT + '/data/accounts.db', { readOnly: true });
await login();
const prev = await C('GET', '/day-close/preview?real=1');
console.log('preview', prev.s, JSON.stringify({date: prev.j?.z?.date, net: prev.j?.z?.net_sales, cashvar: prev.j?.z?.cash_variance}));
const close = await C('POST', '/day-close', { business_date: prev.j.z.date, notes: 'يوم ذروة' });
console.log('close', close.s, JSON.stringify({code: close.j?.code, err: close.j?.error, drained: close.j?.drained, id: close.j?.id, z: close.j?.z && {net_sales: close.j.z.net_sales, pay_total: close.j.z.pay_total, returns: close.j.z.refunds, cash_variance: close.j.z.cash_variance, orders: close.j.z.orders, by_method: close.j.z.by_method, cash: close.j.z.cash}}).slice(0,1200));
