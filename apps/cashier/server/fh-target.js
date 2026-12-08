import { getSetting } from './db.js';

// v3.84: عنوان التكاليف ومفتاحها من مصدر واحد معلن لكل الدفعات الصادرة من الكاشير.
// السبب: كل الدفعات (مبيعات/ورديات/منيو) كانت بتقرا FH_COST_URL من متغير بيئة
// اللانشر بس. أي تشغيل للتطبيق لوحده (أو لانشر قديم) كان كل فرع فيه يرجّع {skipped}
// والسجل يحفظ {ok:true,'sent'} — أخضر على الشاشة ومنيو مفيش في التكاليف.
// الترتيب: env → إعداد محفوظ في القاعدة (cost_url) → الافتراضي المعلن (نفس الجهاز).
const DEFAULT_COST_URL = 'http://127.0.0.1:4603';

export function costUrl() {
  const env = process.env.FH_COST_URL || process.env.COST_URL || '';
  let stored = '';
  try { stored = getSetting('cost_url', '') || ''; } catch (e) { stored = ''; }
  return String(env || stored || DEFAULT_COST_URL).trim().replace(/\/+$/, '');
}

export function costKey() {
  return String(process.env.FH_COST_KEY || process.env.FH_SHARED_KEY || process.env.FH_KEY || '').trim();
}

// بترجع نص السبب لو مش متظبط، أو '' لو جاهز — عشان الدفعة تعلن السبب بدل ما تختفي
export function costConfigError() {
  if (!costUrl()) return 'not_configured: no cost url';
  if (!costKey()) return 'not_configured: no shared key (data/.secrets)';
  return '';
}
