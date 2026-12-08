'use strict';
/* v0.87: description of every payroll setting for the settings screen: section, label, unit, range, default.
   The stored values stay exactly as before (plain strings; the tables are saved in the same JSON shape the payroll code reads).
   A test compares the defaults here with the server's seeded defaults, so there is one set of numbers. */
(function (root) {
  const SECTIONS = [
    { id: 'pay', title: 'الرواتب والأجر', sub: 'أساس احتساب الشهر والأوفر تايم والخصومات.', fields: [
      { key: 'work_days_per_month', label: 'أيام احتساب الشهر', unit: 'يوم', min: 1, max: 31, int: true, def: '30' },
      { key: 'hours_per_day', label: 'ساعات اليوم الواحد', unit: 'ساعة', min: 1, max: 24, step: 0.5, def: '8' },
      { key: 'ot_day_mult', label: 'مضاعف الأوفر تايم النهاري', unit: '×', min: 1, max: 5, step: 0.01, def: '1.35' },
      { key: 'ot_night_mult', label: 'مضاعف الأوفر تايم الليلي', unit: '×', min: 1, max: 5, step: 0.01, def: '1.7' },
      { key: 'ot_restday_mult', label: 'مضاعف العمل يوم الراحة', unit: '×', min: 1, max: 5, step: 0.01, def: '2' },
      { key: 'ot_holiday_mult', label: 'مضاعف العمل في العطلات الرسمية', unit: '×', min: 1, max: 5, step: 0.01, def: '2' },
      { key: 'ot_daily_cap_min', label: 'سقف الأوفر تايم اليومي', unit: 'دقيقة', min: 0, max: 1440, int: true, def: '120', hint: 'صفر يعني بدون سقف.' },
      { key: 'late_deduct_per_min_mult', label: 'خصم دقيقة التأخير', unit: '× سعر الدقيقة', min: 0, max: 10, step: 0.01, def: '1' },
      { key: 'annual_raise_pct', label: 'العلاوة السنوية', unit: '%', min: 0, max: 100, step: 0.01, def: '3' },
      { key: 'loan_max_days', label: 'أقصى مدة للإعارة أو التجديد', unit: 'يوم', min: 0, max: 3650, int: true, def: '0', hint: 'صفر يعني بلا حد.' },
      { key: 'prorate_partial_month', label: 'تناسب الأساس في الشهر الجزئي', type: 'bool', def: '1', hint: 'مفعّل: الأساس بأيام الشهر الفعلية للموظف الجديد أو المنتهية خدمته. مقفول: شهر كامل دايمًا.' },
    ] },
    { id: 'tax', title: 'التأمينات والضرائب', sub: 'نسب التأمينات وشرائح ضريبة كسب العمل السنوية.', fields: [
      { key: 'insurance_employee_pct', label: 'التأمينات على الموظف', unit: '%', min: 0, max: 100, step: 0.01, def: '11' },
      { key: 'insurance_employer_pct', label: 'التأمينات على المنشأة', unit: '%', min: 0, max: 100, step: 0.01, def: '18.75' },
      { key: 'tax_annual_exempt', label: 'الإعفاء السنوي من الضريبة', unit: 'جنيه', min: 0, max: 100000000, def: '20000' },
      { key: 'tax_brackets', type: 'brackets', full: true, label: 'شرائح الضريبة السنوية', hint: 'كل صف: الدخل السنوي لحد مبلغ معين وعليه نسبة. آخر صف «وما فوق» بدون حد.', def: '[[40000,0],[55000,0.10],[70000,0.15],[200000,0.20],[400000,0.225],[1200000,0.25],[0,0.275]]' },
      { key: 'tax_phaseout', type: 'phaseout', full: true, label: 'قاعدة سحب الشرائح الأدنى (فوق 600 ألف)', hint: 'لما الدخل السنوي يعدّي المبلغ، الشرائح اللي نسبتها أقل من النسبة المقابلة بتتشال وبتتحسب بالنسبة الأعلى.', def: '[[600000,0.10],[700000,0.15],[800000,0.20],[900000,0.225],[1200000,0.25]]' },
    ] },
    { id: 'roster', title: 'الورديات والراحة', sub: 'تنبيهات جدول الأسبوع. تقدر ترفعها بس، مش تنزلها تحت الحد.', fields: [
      { key: 'roster_week_limit_h', label: 'أقصى ساعات في الأسبوع', unit: 'ساعة', min: 48, max: 168, int: true, def: '48', hint: 'الحد الأدنى 48.' },
      { key: 'roster_rest_h', label: 'أقل راحة بين وردية والتانية', unit: 'ساعة', min: 11, max: 24, int: true, def: '11', hint: 'الحد الأدنى 11.' },
    ] },
    { id: 'forecast', title: 'توقع الطلبات وقدرة الفريق', sub: 'بتتحسب منها الأعداد المطلوبة في كل ساعة. الأرقام تقديرية لحد ربط مبيعات التكاليف.', fields: [
      { key: 'orders_capacity_per_hour', label: 'قدرة الفرد الواحد', unit: 'طلب/ساعة', min: 1, max: 1000, int: true, def: '6' },
      { key: 'forecast_orders_by_hour', type: 'curve', full: true, label: 'الطلبات المتوقعة في كل ساعة', hint: 'عدّل الأرقام في الجدول وشوف الشكل يتغير.', def: '[0,0,0,0,0,0,0,0,0,0,4,10,18,25,22,12,6,8,14,24,28,20,10,4]' },
    ] },
    { id: 'login', title: 'الدخول والجلسة', sub: 'تقدر تشدّد بس، مش تحت الحد الأدنى.', fields: [
      { key: 'login_max_fails', label: 'محاولات الدخول الغلط قبل القفل', unit: 'محاولة', min: 3, max: 50, int: true, def: '5', hint: 'الحد الأدنى 3.' },
      { key: 'login_lock_min', label: 'مدة قفل الحساب', unit: 'دقيقة', min: 5, max: 1440, int: true, def: '15', hint: 'الحد الأدنى 5.' },
      { key: 'session_hours', label: 'مدة الجلسة', unit: 'ساعة', min: 1, max: 12, int: true, def: '12', hint: 'الحد الأقصى 12.' },
    ] },
  ];
  const api = { SECTIONS, FIELD: Object.fromEntries(SECTIONS.flatMap(s => s.fields).map(f => [f.key, f])) };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SETTINGS_SCHEMA = api;
})(typeof window !== 'undefined' ? window : globalThis);
