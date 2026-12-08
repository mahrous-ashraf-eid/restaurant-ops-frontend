import { translateServerError } from './i18n.jsx';

const base = '/api';
// فلتر الفرع العام من الهب (كوكي fh_branch): بيتطبق على التقارير والتحليلات بس. السيرفر بيتجاهله للمستخدم المقيّد بفرع.
export function hubBranch() {
  const m = document.cookie.match(/(?:^|;\s*)fh_branch=([^;]*)/); const v = m ? decodeURIComponent(m[1]) : '';
  return /^(b1|b2|b3|b4)$/.test(v) ? v : '';
}
function withHubBranch(p) {
  const b = hubBranch();
  if (!b || !/^\/(reports|analysis)\//.test(p) || /[?&]branch=/.test(p)) return p;
  return p + (p.includes('?') ? '&' : '?') + 'branch=' + encodeURIComponent(b);
}
if (typeof window !== 'undefined' && !window.__hubBrPoll) {
  window.__hubBrPoll = 1; let last = hubBranch();
  const chk = () => { const v = hubBranch(); if (v !== last) { last = v; document.dispatchEvent(new CustomEvent('fh-branch', { detail: { branch: v } })); } };
  setInterval(chk, 3000); window.addEventListener('focus', chk);
}
const CACHE_PREFIX = 'fh-cache:';
const OUTBOX_KEY = 'fh-outbox';

export function isOfflineError(e) {
  return e && e.offline === true;
}

function cacheGet(path) {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + path);
    return raw ? JSON.parse(raw).data : null;
  } catch { return null; }
}

function cacheSet(path, data) {
  try { localStorage.setItem(CACHE_PREFIX + path, JSON.stringify({ t: Date.now(), data })); } catch { }
}

export function getOutbox() {
  try { return JSON.parse(localStorage.getItem(OUTBOX_KEY) || '[]'); } catch { return []; }
}

export function queueSale(sale) {
  const box = getOutbox();
  box.push({ ...sale, queuedAt: new Date().toISOString(), id: 'off-' + Date.now() });
  try { localStorage.setItem(OUTBOX_KEY, JSON.stringify(box)); } catch { }
  return box.length;
}

export function clearOutboxItem(id) {
  const box = getOutbox().filter(x => x.id !== id);
  try { localStorage.setItem(OUTBOX_KEY, JSON.stringify(box)); } catch { }
  return box.length;
}

// replays queued offline sales in order; returns { synced, failed, remaining }
export async function syncOutbox() {
  let synced = 0, failed = 0;
  for (const sale of getOutbox()) {
    try {
      const order = await api.post('/orders', sale.orderBody);
      await api.post(`/orders/${order.id}/pay`, { payments: sale.payments, redeem_points: sale.redeem_points || 0 });
      clearOutboxItem(sale.id);
      synced++;
    } catch (e) {
      if (isOfflineError(e) || !e.status || e.status >= 500) break; // offline, a server hiccup or an unexpected error: keep the sale queued and retry later (never drop it)
      clearOutboxItem(sale.id); // rejected by server (e.g. stock changed): drop and count
      failed++;
    }
  }
  return { synced, failed, remaining: getOutbox().length };
}

function authHeader() {
  try {
    const u = JSON.parse(sessionStorage.getItem('fh-user'));
    return u && u.token ? { Authorization: 'Bearer ' + u.token } : {};
  } catch { return {}; }
}

async function req(path, options = {}) {
  let res;
  const { headers: callerHeaders, ...rest } = options;
  try {
    res = await fetch(base + path, {
      ...rest,
      headers: { 'Content-Type': 'application/json', ...authHeader(), ...(callerHeaders || {}) },
      body: options.body ? JSON.stringify(options.body) : undefined
    });
  } catch (networkErr) {
    // no network: GET falls back to last-good cache; writes must be queued by the caller
    if (!options.method || options.method === 'GET') {
      const cached = cacheGet(path);
      if (cached !== null) return cached;
    }
    throw Object.assign(new Error('offline'), { offline: true });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // session expired or revoked: drop the stored session and return to login
    if (res.status === 401 && (data.error === 'session expired' || data.error === 'login required')) {
      try {
        if (JSON.parse(sessionStorage.getItem('fh-user'))?.token) {
          sessionStorage.removeItem('fh-user');
          window.location.reload();
        }
      } catch { /* ignore */ }
    }
    const lang = (typeof document !== 'undefined' && document.documentElement.lang) || 'ar';
    const msg = translateServerError(data.error || `HTTP ${res.status}`, lang);
    throw Object.assign(new Error(msg), { status: res.status, data });
  }
  if (!options.method || options.method === 'GET') cacheSet(path, data);
  return data;
}

async function reqRaw(path, blob) {
  const res = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', ...authHeader() }, body: blob });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const lang = (typeof document !== 'undefined' && document.documentElement.lang) || 'ar';
    const msg = translateServerError(data.error || `HTTP ${res.status}`, lang);
    throw Object.assign(new Error(msg), { status: res.status, data });
  }
  return data;
}

// v2.56: وضع «مخفية» — كل قراءة بتطلب real=1 عشان السيرفر يستبعد صفوف الديمو، والكاش بيتخزن بمفتاح مختلف لكل وضع
export function demoHidden() { try { return localStorage.getItem('fh_showdemo') !== '1'; } catch (e) { return true; } }
function withReal(p) { return demoHidden() ? p + (p.includes('?') ? '&' : '?') + 'real=1' : p; }

export const api = {
  get: (p) => req(withReal(withHubBranch(p))),
  post: (p, body, headers) => req(p, { method: 'POST', body, headers }),
  postRaw: (p, blob) => reqRaw(p, blob),
  put: (p, body) => req(p, { method: 'PUT', body }),
  del: (p) => req(p, { method: 'DELETE' })
};
