'use strict';
/* v2.25: ربط التطبيقات بدون ملف وبدون مفاتيح بإيد المستخدم.
   - المالك بيدور على التطبيقات على 127.0.0.1 (بورتات معروفة) ويسأل كل واحد عن هويته.
   - التطبيق التاني هو اللي بيولّد المفتاح (32 بايت) ويحتفظ بالبصمة عنده، ويرجّع النص مرة واحدة.
   - الطلب من نفس الجهاز (127.0.0.1) بيتموافق عليه تلقائياً. من أي IP تاني: كود 6 أرقام يظهر في التطبيق التاني،
     صاحبه بيدخله هنا، صلاحيته 10 دقايق ولمرة واحدة.
   - المفتاح بيتخزن في قاعدة بيانات المالك، ومش بيتعرض في أي شاشة ولا أي رد API بعد كده.
   - لو فيه قيمة في .env هي اللي تكسب (fallback للإنتاج). */

const crypto = require('crypto');

// التطبيقات المعروفة: البورت الافتراضي وقيم .env اللي بتغلب لو موجودة
const KNOWN = [
  { app: 'cost', name_ar: 'مراقبة التكاليف', desc_ar: 'المبيعات والتكلفة والتنبيهات والأصناف', port: 3003, remote: ['demo-cost', 'cost'], envUrl: 'COST_FEED_URL', envKey: ['COST_OWNER_KEY', 'FH_KEY'] },
  { app: 'accounts', name_ar: 'الحسابات والدفتر', desc_ar: 'الخزينة والبنك والدرج والأرصدة', port: 4800, remote: ['demo-accounts', 'demo-ledger', 'accounts', 'ledger'], envUrl: 'ACC_FEED_URL', envKey: ['ACC_FEED_KEY'] },
  { app: 'warehouse', name_ar: 'المخزن', desc_ar: 'أرصدة المخزن المركزي وحركاته', port: 3007, remote: ['demo-warehouse', 'warehouse'], envUrl: 'WH_FEED_URL', envKey: ['WH_FEED_KEY'] },
  { app: 'taqum', name_ar: 'الموارد البشرية (تقم)', desc_ar: 'الحضور والمرتبات وسجل الموظف', port: 4700, remote: ['taqum-hr', 'taqum', 'hr'], envUrl: 'HR_FEED_URL', envKey: ['HR_FEED_KEY'] },
  { app: 'cashier', name_ar: 'الكاشير', desc_ar: 'أحداث البيع وإيصالات الفرع', port: 4600, remote: ['demo-cashier', 'demo-cashier', 'cashier'], envUrl: 'CASHIER_FEED_URL', envKey: ['CASHIER_FEED_KEY'] },
];
const BY_APP = Object.fromEntries(KNOWN.map((k) => [k.app, k]));

const matchApp = (key, remote) => { const k = BY_APP[key]; return !!k && (k.remote || []).includes(String(remote || '')); };
const norm = (u) => String(u || '').trim().replace(/\/+$/, '');
const isLocal = (ip) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(String(ip || ''));
const sha = (k) => crypto.createHash('sha256').update(String(k)).digest('hex');
const newKey = () => crypto.randomBytes(32).toString('hex');

// هوية التطبيق: بيستخدمها الطرفين عشان يعرفوا مين اللي بيرد
const IDENTITY = (app, name_ar) => ({ app, name_ar, contract: 'demo-link-v1' });

// عميل المالك: بيسأل تطبيق عن هويته
async function probe(url, timeoutMs = 1200) {
  const base = norm(url);
  if (!base) return { ok: false, error: 'no_url' };
  try {
    const r = await fetch(base + '/api/link/identity', { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok) return { ok: false, error: 'http_' + r.status };
    const j = await r.json();
    if (!j || j.contract !== 'demo-link-v1' || !j.app) return { ok: false, error: 'not_an_app' };
    return { ok: true, app: j.app, name_ar: j.name_ar || j.app, version: j.version || '', port: j.port || null, base };
  } catch (e) {
    return { ok: false, error: e.name === 'TimeoutError' ? 'timeout' : 'down' };
  }
}

module.exports = { KNOWN, BY_APP, matchApp, norm, isLocal, sha, newKey, IDENTITY, probe };
