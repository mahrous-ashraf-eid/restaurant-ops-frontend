// يوم القاهرة (YYYY-MM-DD) بغض النظر عن توقيت الجهاز/المتصفح. offset = كام يوم قبل النهارده.
const F = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' });
export function cairoDay(offset = 0) {
  const t = F.format(new Date()).split('-').map(Number);
  return new Date(Date.UTC(t[0], t[1] - 1, t[2] - offset)).toISOString().slice(0, 10);
}
