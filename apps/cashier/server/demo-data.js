// v2.37: بيان بيانات العرض في قاعدة الكاشير: حسابات نشطة بكلمات سر/أرقام سرية تجريبية معروفة،
// ومفاتيح ربط لسه بالقيمة التجريبية. الغرض: التشغيل الحقيقي (NODE_ENV=production أو FH_PROD=1)
// يرفض يقوم على قاعدة فيها بيانات عرض، وقائمة التشغيل الحقيقي (/api/go-live) تقول نفس الحاجة.
import crypto from 'crypto';

export const DEMO_PASSWORDS = ['demo-owner-123', 'demo-manager-123', 'demo-cashier-123', 'demo-gm-123'];
export const DEMO_PINS = ['2222', '1111', '3333'];
export const DEMO_KEY_VALUES = ['demo-ordering-read-key', 'CHANGE_ME'];

export function hashMatches(stored, candidate) {
  if (!stored) return false;
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  return crypto.scryptSync(String(candidate), salt, 32).toString('hex') === hash;
}

// بيرجع أسماء الحسابات اللي لسه بكلمة سر أو رقم سري تجريبي، وأسماء مفاتيح الربط اللي بالقيمة التجريبية.
export function demoData(db) {
  const users = db.prepare('SELECT name, pin_hash, password_hash FROM users WHERE is_active = 1').all();
  // v3.53: كلمات السر والـPIN بقوا عشوائيين، فالحساب التجريبي بيتعرف كمان من اسمه
  const accounts = users.filter((u) =>
    DEMO_PASSWORDS.some((p) => hashMatches(u.password_hash, p)) ||
    DEMO_PINS.some((p) => hashMatches(u.pin_hash, p)) ||
    /تجريبي|demo/i.test(String(u.name || ''))
  ).map((u) => u.name);
  const keys = db.prepare("SELECT app, key FROM api_keys WHERE active = 1").all()
    .filter((k) => DEMO_KEY_VALUES.includes(String(k.key))).map((k) => k.app);
  return { accounts, keys, total: accounts.length + keys.length };
}

export function demoRefusalMessage({ accounts, keys }) {
  const parts = [];
  if (accounts.length) parts.push(`${accounts.length} حساب نشط بكلمة سر أو رقم سري تجريبي (${accounts.join('، ')})`);
  if (keys.length) parts.push(`${keys.length} مفتاح ربط بالقيمة التجريبية (${keys.join('، ')})`);
  return [
    'مرفوض التشغيل في الوضع الحقيقي: قاعدة البيانات فيها بيانات عرض — ' + parts.join(' و') + '.',
    'غيّر كلمات السر والأرقام السرية من شاشة المستخدمين، وولّد مفاتيح ربط جديدة من الإعدادات، وبعدين شغّل تاني.',
  ];
}

export function realRunRefusal(db) {
  const d = demoData(db);
  return d.total > 0 ? demoRefusalMessage(d) : null;
}
