'use strict';
/* المساعد: بيجاوب من بيانات طاقم الحية بمطابقة كلمات على السيرفر (مجاني، من غير خدمة خارجية).
   لكل دور مساعد بنطاقه: السيرفر هو اللي بيحدد الأسئلة المسموحة ونطاق البيانات (مش الشاشة). أي دور مش معروف = بياناته هو بس. */
const express = require('express');
const { db } = require('./db');
const { can, branchIds, scopeIn } = require('./permissions');
const { recompute } = require('./rules');
const { todayCairo, weekdayOf, normalizeArabic } = require('./util');

const r = express.Router();
const q = (sql) => db.prepare(sql);
const num = (n) => String(Math.round(+n || 0));
const money = (n) => '\u2067' + (Math.round((+n || 0) * 100) / 100).toLocaleString('en-US') + '\u2069 ج';
const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const norm = (s) => normalizeArabic(String(s || '').toLowerCase()).replace(/[؟?!.,،]/g, ' ');
const has = (t, words) => words.some(w => /^[a-z ]+$/.test(w) ? new RegExp('\\b' + w + '\\b').test(t) : t.includes(normalizeArabic(w)));

/* الأدوار: intents المسموحة + النطاق + الأسئلة الجاهزة. الدور غير المعروف بياخد "employee". */
const SELF = ['my_balance', 'my_shift', 'my_attendance'];
const PROFILES = {
  owner: { label: 'المالك', intents: ['present', 'late', 'absent', 'leaves', 'headcount', 'payroll', 'labor_branch', 'advances', 'swaps', 'missing', 'branches', ...SELF],
    greet: 'أهلًا يا فندم! أجاوبك عن الحضور والفروع والمرتبات وتكلفة العمالة في كل الفروع.',
    chips: ['مين حاضر دلوقتي؟', 'ترتيب الفروع في الحضور', 'تكلفة العمالة حسب الفرع', 'صافي المرتبات'] },
  hr_manager: { label: 'الموارد البشرية', intents: ['present', 'late', 'absent', 'leaves', 'headcount', 'payroll', 'advances', 'swaps', 'missing', ...SELF],
    greet: 'أهلًا! أجاوبك عن شؤون الموظفين: الحضور والإجازات والسلف والتبديلات والمرتبات.',
    chips: ['طلبات الإجازة المعلقة', 'مين متأخر؟', 'السلف المفتوحة', 'بصمات ناقصة'] },
  branch_manager: { label: 'مدير الفرع', intents: ['present', 'late', 'absent', 'leaves', 'headcount', 'swaps', 'missing', ...SELF],
    greet: 'أهلًا! أجاوبك عن فرعك بس: الحضور والإجازات والتبديلات.',
    chips: ['مين حاضر دلوقتي؟', 'مين متأخر؟', 'طلبات الإجازة المعلقة', 'ورديتي النهاردة'] },
  employee: { label: 'موظف', scope: 'self', intents: [...SELF],
    greet: 'أهلًا! أقدر أساعدك في رصيد إجازاتك ووردية يومك وحضورك.',
    chips: ['رصيد إجازاتي', 'ورديتي النهاردة', 'حضوري النهاردة'] },
};
PROFILES.admin = PROFILES.owner;
// الإدارة العليا: نفس أسئلة الموارد البشرية، بس نطاقها فروعها المعيّنة (v0.76: المدير العام مقيّد بفروعه)
PROFILES.general_manager = { label: 'الإدارة العليا', intents: ['present', 'late', 'absent', 'leaves', 'headcount', 'payroll', 'advances', 'swaps', 'missing', ...SELF],
  greet: 'أهلًا! أجاوبك عن الحضور والموظفين والسلف في الفروع المعيّنة ليك.',
  chips: ['مين حاضر دلوقتي؟', 'عدد الموظفين', 'طلبات الإجازة المعلقة', 'بصمات ناقصة'] };
const profileOf = (user) => PROFILES[user.role] || PROFILES.employee;

// intent -> [feature, action] مطلوبة كمان من مصفوفة الصلاحيات (الصلاحية والنطاق الاتنين لازم يتحققوا)
const NEED = { present: ['attendance', 'view'], late: ['attendance', 'view'], absent: ['attendance', 'view'], missing: ['attendance', 'view'],
  leaves: ['leaves', 'view'], headcount: ['employees', 'view'], payroll: ['payroll', 'view'], labor_branch: ['payroll', 'view'],
  advances: ['advances', 'view'], swaps: ['swaps', 'view'], branches: ['attendance', 'view'] };

const WORDS = [
  ['my_balance', ['رصيد', 'اجازاتي', 'اجازتي', 'my leave', 'leave balance', 'balance']],
  ['my_shift', ['ورديتي', 'my shift']],
  ['my_attendance', ['حضوري', 'بصمتي', 'my attendance', 'my punch']],
  ['labor_branch', ['تكلفه العماله', 'تكلفة العمالة', 'labor cost', 'labour cost']],
  ['branches', ['ترتيب الفروع', 'الفروع', 'branches', 'best branch', 'احسن فرع']],
  ['advances', ['سلف', 'سلفه', 'advance']],
  ['swaps', ['تبديل', 'swap']],
  ['missing', ['ناقصه', 'ناقصة', 'missing', 'نسي', 'منسيه']],
  ['payroll', ['مرتب', 'رواتب', 'مرتبات', 'صافي', 'payroll', 'salary', 'salaries', 'net pay']],
  ['headcount', ['عدد الموظفين', 'موظفين', 'headcount', 'employees', 'staff']],
  ['leaves', ['اجازه', 'اجازات', 'leave', 'leaves', 'معلق', 'pending']],
  ['late', ['متاخر', 'late', 'تاخير']],
  ['absent', ['غايب', 'غياب', 'absent']],
  ['present', ['حاضر', 'موجود', 'present', 'who is in', 'attendance', 'حضور']],
];
function detect(t) { for (const [intent, words] of WORDS) if (has(t, words)) return intent; return null; }

const REFUSE = {
  employee: 'أقدر أجاوبك عن بياناتك إنت بس (رصيد الإجازات، الوردية، الحضور). بيانات زمايلك والمرتبات مش متاحة ليك.',
  branch_manager: 'السؤال ده برة نطاق مدير الفرع (فرعك بس: الحضور والإجازات والتبديلات). اسأل الموارد البشرية أو الإدارة.',
  hr_manager: 'السؤال ده من نطاق الإدارة العليا (ترتيب الفروع وتكلفتها) مش شؤون الموظفين.',
};
const helpFor = (p) => 'مش فاهم السؤال ده. جرّب مثلًا:\n' + p.chips.map(c => '• ' + c).join('\n');

r.get('/assistant/profile', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'login_required', message: 'سجّل الدخول أولًا' });
  const p = profileOf(req.user);
  res.json({ label: p.label, greet: p.greet, chips: p.chips });
});

r.post('/assistant', (req, res) => {
  const user = req.user;
  if (!user) return res.status(401).json({ error: 'login_required', message: 'سجّل الدخول أولًا' });
  const P = profileOf(user);
  const roleKey = PROFILES[user.role] ? user.role : 'employee';
  const text = typeof (req.body && req.body.q) === 'string' ? req.body.q.trim().slice(0, 300) : '';
  const date = todayCairo();
  const out = (answer) => res.json({ answer, demo: !!q('SELECT 1 FROM employees WHERE demo=1 LIMIT 1').get(), date });
  if (text.length < 2) return out(helpFor(P));
  const t = norm(text);
  const myId = user.employee_id || null;
  let scope = branchIds(user); // null = كل الفروع (المالك والإدارة)، وإلا الفروع المعيّنة للحساب

  // الفرع المذكور في السؤال
  const branches = q('SELECT id, name_ar FROM branches WHERE active=1').all();
  const mentioned = branches.find(b => t.includes(normalizeArabic(b.name_ar)));
  if (mentioned) {
    if (scope && !scope.includes(mentioned.id)) return out('مقدرش أجاوبك عن فرع تاني. أنا مساعد ' + P.label + ' وبجاوب في نطاقك بس.');
    if (!scope) scope = [mentioned.id];
  }
  // اسم موظف تاني: مش بنجاوب بالأسماء، وبره النطاق ممنوع
  const others = q(`SELECT name_ar, branch_id FROM employees WHERE status='active' AND id<>?`).all(myId || -1);
  const named = others.find(e => { const tk = normalizeArabic(e.name_ar).split(' '); return tk.length >= 2 && t.includes(tk.slice(0, 2).join(' ')); });
  if (named) {
    if (P.scope === 'self' || (scope && !scope.includes(Number(named.branch_id)))) return out(REFUSE[roleKey] || REFUSE.employee);
    return out('بجاوب بالأعداد والقوائم مش بالأسماء الفردية. اسأل مثلًا: مين متأخر النهاردة؟');
  }

  const intent = detect(t);
  if (!intent) return out(helpFor(P));
  if (!P.intents.includes(intent)) return out(REFUSE[roleKey] || REFUSE.employee);
  if (NEED[intent] && !can(user, NEED[intent][0], NEED[intent][1])) return out('مش عندك صلاحية للمعلومة دي. اسأل مديرك أو الموارد البشرية.');

  const w = scopeIn(scope, 'e.branch_id'), where = w.sql;
  const scopeTxt = scope ? (mentioned ? 'في ' + mentioned.name_ar : (scope.length > 1 ? 'في فروعك' : 'في فرعك')) : 'في كل الفروع';
  const todayRows = (extra = '') => {
    recompute(date, scope);
    return q(`SELECT d.*, e.name_ar, e.code FROM attendance_daily d JOIN employees e ON e.id=d.employee_id
      WHERE d.date=? AND e.status='active' ${where} ${extra}`).all(date, ...w.params);
  };

  switch (intent) {
    case 'my_balance': {
      if (!myId) return out('حسابك مش مربوط بموظف، فمفيش رصيد أعرضه. اطلب من الموارد البشرية تربطه.');
      const rows = q('SELECT type, total, used FROM leave_balances WHERE employee_id=? AND year=? AND total>0').all(myId, +date.slice(0, 4));
      if (!rows.length) return out('مفيش رصيد إجازات متسجل ليك للسنة دي.');
      const names = { annual: 'سنوية', sick: 'مرضية', emergency: 'عارضة', comp: 'بدل راحة', unpaid: 'بدون أجر' };
      return out('رصيدك: ' + rows.map(x => `${names[x.type] || 'أخرى'} ${num(x.total - x.used)} من ${num(x.total)}`).join('، '));
    }
    case 'my_shift': {
      if (!myId) return out('حسابك مش مربوط بموظف.');
      const wd = weekdayOf(date);
      const s = q('SELECT s.name_ar, s.start_time, s.end_time FROM employee_shifts es JOIN shifts s ON s.id=es.shift_id WHERE es.employee_id=? AND es.weekday=?').get(myId, wd);
      return out(s ? `ورديتك النهاردة (${DAYS[wd]}): ${s.name_ar}، من ${s.start_time} لـ ${s.end_time}.` : `النهاردة (${DAYS[wd]}) يوم راحتك.`);
    }
    case 'my_attendance': {
      if (!myId) return out('حسابك مش مربوط بموظف.');
      const d = todayRows('AND d.employee_id=' + Number(myId))[0];
      if (!d) return out('مفيش حضور متسجل ليك النهاردة لسه.');
      return out(`النهاردة: ${d.first_in ? 'دخلت ' + String(d.first_in).slice(11, 16) : 'لسه ما بصمتش دخول'}${d.last_out ? '، وخرجت ' + String(d.last_out).slice(11, 16) : ''}.`);
    }
    case 'payroll': {
      const run = q('SELECT * FROM payroll_runs ORDER BY month DESC, id DESC LIMIT 1').get();
      if (!run) return out('لسه مفيش كشف مرتبات متعمل.');
      const s = q(`SELECT COUNT(*) c, SUM(i.base) base, SUM(i.net) net FROM payroll_items i JOIN employees e ON e.id=i.employee_id WHERE i.run_id=?${where}`).get(run.id, ...w.params);
      return out(`كشف ${run.month} (${run.status === 'final' ? 'نهائي' : 'مسودة'}): ${num(s.c)} موظف، الأساسي ${money(s.base)}، الصافي ${money(s.net)}.`);
    }
    case 'labor_branch': {
      const run = q('SELECT * FROM payroll_runs ORDER BY month DESC, id DESC LIMIT 1').get();
      if (!run) return out('لسه مفيش كشف مرتبات متعمل.');
      const rows = q(`SELECT i.branch, COUNT(*) c, SUM(i.net) net FROM payroll_items i JOIN employees e ON e.id=i.employee_id WHERE i.run_id=?${where} GROUP BY i.branch ORDER BY net DESC`).all(run.id, ...w.params);
      return out(`تكلفة العمالة (صافي كشف ${run.month}): ` + rows.map(x => `${x.branch} ${money(x.net)} (${num(x.c)} موظف)`).join('، ') + '.');
    }
    case 'branches': {
      recompute(date, scope);
      const wb = scopeIn(scope, 'b.id');
      const rows = q(`SELECT b.name_ar n, SUM(CASE WHEN d.status IN ('present','late') THEN 1 ELSE 0 END) p, SUM(CASE WHEN d.status='late' THEN 1 ELSE 0 END) l, SUM(CASE WHEN d.status='absent' THEN 1 ELSE 0 END) a, COUNT(d.id) t
        FROM branches b JOIN attendance_daily d ON d.branch_id=b.id AND d.date=? WHERE b.active=1${wb.sql} GROUP BY b.id ORDER BY (1.0*SUM(CASE WHEN d.status IN ('present','late') THEN 1 ELSE 0 END)/COUNT(d.id)) DESC`).all(date, ...wb.params);
      return out('الفروع النهاردة بترتيب الحضور: ' + rows.map(x => `${x.n} حضر ${num(x.p)} من ${num(x.t)} (متأخر ${num(x.l)}، غايب ${num(x.a)})`).join('، ') + '.');
    }
    case 'advances': {
      const s = q(`SELECT COUNT(*) c, SUM(a.amount) s FROM advances a JOIN employees e ON e.id=a.employee_id WHERE a.status='open' ${where}`).get(...w.params);
      return out(s.c ? `السلف المفتوحة ${scopeTxt}: ${num(s.c)} سلفة بإجمالي ${money(s.s)}.` : 'مفيش سلف مفتوحة.');
    }
    case 'swaps': {
      const c = q(`SELECT COUNT(*) c FROM shift_swaps s JOIN employees e ON e.id=s.requester_id WHERE s.status IN ('pending_peer','pending_manager') ${where}`).get(...w.params).c;
      return out(c ? `في ${num(c)} طلب تبديل وردية لسه ما اتحسمش ${scopeTxt}.` : 'مفيش طلبات تبديل معلقة.');
    }
    case 'missing': {
      const a = todayRows().filter(d => (d.flags || '').includes('missing'));
      return out(a.length ? `بصمات ناقصة النهاردة ${scopeTxt}: ${num(a.length)} موظف.` : 'مفيش بصمات ناقصة النهاردة.');
    }
    case 'headcount': {
      const c = q(`SELECT COUNT(*) c FROM employees e WHERE e.status='active' ${where}`).get(...w.params).c;
      return out(`عدد الموظفين الشغالين ${scopeTxt}: ${num(c)}.`);
    }
    case 'leaves': {
      const c = q(`SELECT COUNT(*) c FROM leaves l JOIN employees e ON e.id=l.employee_id WHERE l.status='pending' ${where}`).get(...w.params).c;
      return out(c ? `في ${num(c)} طلب إجازة مستني قرار ${scopeTxt}. افتح "الإجازات" وقرر.` : 'مفيش طلبات إجازة معلقة.');
    }
    default: { // present / late / absent
      const rows = todayRows();
      const by = (st) => rows.filter(d => st.includes(d.status));
      const names = (a) => a.slice(0, 8).map(d => d.name_ar).join('، ') + (a.length > 8 ? ` و${num(a.length - 8)} كمان` : '');
      if (intent === 'late') { const a = by(['late']); return out(a.length ? `المتأخرين النهاردة ${scopeTxt} (${num(a.length)}): ${names(a)}.` : 'مفيش حد متأخر النهاردة.'); }
      if (intent === 'absent') { const a = by(['absent']); return out(a.length ? `الغايبين النهاردة ${scopeTxt} (${num(a.length)}): ${names(a)}.` : 'مفيش غياب النهاردة لحد دلوقتي.'); }
      const p = by(['present', 'late']);
      const codes = new Set(rows.map(d => d.code));
      const lp = q('SELECT p.employee_code c, p.type FROM punches p JOIN (SELECT employee_code, MAX(ts) m FROM punches WHERE ts LIKE ? GROUP BY employee_code) l ON l.employee_code=p.employee_code AND l.m=p.ts').all(date + '%');
      const inNow = lp.filter(x => codes.has(x.c) && (x.type === 'in' || x.type === 'break_end')).length;
      return out(`النهاردة ${DAYS[weekdayOf(date)]} ${scopeTxt}: موجود دلوقتي ${num(inNow)}، واللي حضر النهاردة ${num(p.length)} من ${num(rows.length)} موظف، ${num(by(['late']).length)} متأخر، ${num(by(['absent']).length)} غايب، ${num(by(['leave']).length)} في إجازة.`);
    }
  }
});

module.exports = { router: r };
