'use strict';
// حدود اليوم بالتقويم المحلي — نسخة واحدة يستخدمها كل التقارير.
// السبب: أيام تغيير التوقيت الصيفي في مصر مش 24 ساعة (23 يوم الجمعة الأخيرة من أبريل،
// و25 يوم الخميس الأخير من أكتوبر). أي حساب بيعمل «بداية اليوم + 86400000» بيقص ساعة
// من يوم أو بيزوّد ساعة من اليوم اللي بعده، فبتظهر أرقام مبيعات غلط في يومين كل سنة.
function msStart(ds) {
  const p = String(ds).split('-');
  return new Date(+p[0], +p[1] - 1, +p[2]).getTime();
}
function nextDayMs(ds) {
  const p = String(ds).split('-');
  return new Date(+p[0], +p[1] - 1, +p[2] + 1).getTime();
}
// نهاية اليوم (بداية اليوم التالي) — نفس المعنى اللي كل التقارير بتقصده.
function msEnd(ds) { return nextDayMs(ds); }
// يوم القاهرة الفعلي (بالتوقيت الصيفي) بغض النظر عن توقيت جهاز السيرفر
const _day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' });
const _time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
const cairoDay = (t) => _day.format(new Date(t === undefined ? Date.now() : t));
const cairoToday = () => cairoDay();
const cairoNowLocal = () => { const d = new Date(); return _day.format(d) + ' ' + _time.format(d); };
module.exports = { msStart, nextDayMs, msEnd, cairoDay, cairoToday, cairoNowLocal };
