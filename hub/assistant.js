// المساعد الذكي بتاع لوحة المالك — بيجاوب من بيانات الهب نفسها بس (مش من تطبيق تاني مباشرة).
// القاعدة: أي رقم مش موجود = «غير متاح» مع السبب، مش صفر.
'use strict';

const AR = (n) => Number(n || 0).toLocaleString('ar-EG', { maximumFractionDigits: 2 });

function na(what, why) { return `${what}: غير متاح — ${why}.`; }

function topics() {
  return [
    { q: 'مبيعات النهاردة كام؟', k: 'sales' },
    { q: 'الربح التقديري كام؟', k: 'profit' },
    { q: 'إيه الأصناف الناقصة؟', k: 'stock' },
    { q: 'مستحقات الموردين؟', k: 'payables' },
    { q: 'الطلبات اللي محتاجة قرار؟', k: 'decisions' }
  ];
}

function pick(data, key) {
  const v = data && data[key];
  return v && typeof v === 'object' ? v : null;
}

function answer(q, data) {
  const s = String(q || '').trim();
  if (!s) return 'اكتب سؤالك وأنا أجاوب من بيانات اللوحة.';
  const sales = pick(data, 'sales'), stock = pick(data, 'stock'), acc = pick(data, 'accounts');
  const has = (re) => re.test(s);

  if (has(/مبيع|إيراد|ايراد/)) {
    if (!sales) return na('مبيعات النهاردة', 'تطبيق الكاشير مش رادّ دلوقتي');
    const prev = sales.prev ? ` — وقبل كده ${AR(sales.prev.sales)} ج.م` : '';
    return `مبيعات النهاردة ${AR(sales.sales)} ج.م من ${AR(sales.orders)} طلب، متوسط الطلب ${AR(sales.avg)} ج.م${prev}.`;
  }
  if (has(/ربح|هامش/)) {
    if (!sales) return na('الربح التقديري', 'تطبيق الكاشير مش رادّ دلوقتي');
    if (!sales.sales) return na('الربح التقديري', 'مفيش مبيعات مسجّلة النهاردة لسه');
    // قاعدة: رقم مبني على تكلفة ناقصة يبقى «غير متاح» مع السبب، مش رقم يتبني عليه قرار
    if (sales.noCostRows > 0) {
      return `الربح التقديري غير متاح بدقة — فيه ${AR(sales.noCostRows)} صنف اتباع من غير تكلفة مسجّلة، فأي هامش محسوب مش موثوق (الرقم المبدئي ${AR(sales.gross)} ج.م على مبيعات ${AR(sales.sales)} ج.م). سجّل تكلفة الأصناف دي الأول.`;
    }
    const margin = sales.sales ? Math.round((sales.gross / sales.sales) * 1000) / 10 : null;
    return `الربح الإجمالي التقديري ${AR(sales.gross)} ج.م، يعني هامش ${AR(margin)}٪ من مبيعات ${AR(sales.sales)} ج.م.`;
  }
  if (has(/ناقص|نواقص|مخزون|أصناف تحت/)) {
    if (!stock) return na('الأصناف الناقصة', 'تطبيق المخزن مش رادّ دلوقتي');
    if (!stock.low && !stock.out) return `مفيش أصناف تحت الحد الأدنى دلوقتي (من إجمالي ${AR(stock.total)} صنف).`;
    const names = (stock.below || []).slice(0, 4).map((x) => x.name).join(' · ');
    return `عندك ${AR(stock.low)} صنف تحت الحد الأدنى و${AR(stock.out)} صنف خلص خالص${names ? ' — أهمهم: ' + names : ''}.`;
  }
  if (has(/مستحق|مورد|موردين|فلوس علينا/)) {
    if (!acc) return na('مستحقات الموردين', 'تطبيق الحسابات مش رادّ دلوقتي');
    const p = Number(acc.payables);
    if (!Number.isFinite(p)) return na('مستحقات الموردين', 'رقم الموردين مش راجع من دفتر الحسابات');
    return `مستحقات الموردين المفتوحة ${AR(p)} ج.م، وفيه ${AR(acc.todayIn)} ج.م داخل و${AR(acc.todayOut)} ج.م خارج النهاردة.`;
  }
  if (has(/قرار|محتاج|تنبيه/)) {
    const bits = [];
    if (stock && (stock.low || stock.out)) bits.push(`${AR(stock.low)} صنف تحت الحد و${AR(stock.out)} خلص`);
    if (acc && Number.isFinite(Number(acc.payables)) && Number(acc.payables) > 0) bits.push(`مستحقات موردين ${AR(acc.payables)} ج.م`);
    if (!bits.length) return 'مفيش حاجة محتاجة قرار من بيانات اللوحة دلوقتي.';
    return 'محتاج قرارك في: ' + bits.join(' · ') + '.';
  }
  return 'مش فاهم السؤال ده. جرّب تسألني عن: ' + topics().map((t) => t.q).join(' / ');
}

module.exports = { topics, answer };
