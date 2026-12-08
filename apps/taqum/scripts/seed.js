'use strict';
// Seed: demo data, clearly labeled. Run: npm run seed
const { db } = require('../src/db');
const { hash } = require('../src/auth');
const { seedRolePermissions } = require('../src/permissions');
const { seedPayrollSettings } = require('../src/payroll');
const { weekdayOf, addDays, todayCairo } = require('../src/util');

async function main() {
  seedRolePermissions();
  seedPayrollSettings();

  const wipe = process.argv.includes('--wipe');
  if (wipe) {
    for (const t of ['punches', 'attendance_daily', 'punch_fixes', 'leaves', 'leave_balances', 'advances', 'adjustments',
      'payroll_items', 'payroll_runs', 'employee_shifts', 'webauthn_credentials', 'outbound_events', 'audit_log',
      'shift_swaps', 'schedule_overrides', 'comp_grants', 'exception_reviews', 'fix_requests',
      'import_batch_rows', 'import_batches', 'problem_reports', 'go_live_items', 'user_overrides',
      'branch_loans', 'sessions', 'users', 'devices', 'shifts', 'employees', 'branches', 'holidays', 'integration_keys'])
      db.prepare(`DELETE FROM ${t}`).run();
    db.prepare(`DELETE FROM sqlite_sequence`).run();
  }

  if (db.prepare('SELECT COUNT(*) c FROM branches').get().c > 0) { console.log('already seeded'); return; }

  // code = display key; slug = cashier master branch key used in every integration push
  const branches = [
    ['B1', 'b1', 'فرع ١', 'Branch 1', 'مصر', 'فرع ١'],
    ['B2', 'b2', 'فرع ٢', 'Branch 2', 'مصر', 'فرع ٢'],
    ['B4', 'b4', 'فرع ٣', 'Branch 3', 'مصر', 'القاهرة'],
    ['B3', 'b3', 'فرع ٤', 'Branch 4', 'مصر', 'فرع ٤'],
  ];
  const insBranch = db.prepare('INSERT INTO branches (code, slug, name_ar, name_en, country, city) VALUES (?,?,?,?,?,?)');
  for (const b of branches) insBranch.run(...b);
  // Demo geofence coords (Branch 1 + Branch 3); others left without a fence.
  db.prepare('UPDATE branches SET lat=?, lon=?, geofence_radius=? WHERE code=?').run(30.7865, 31.0004, 200, 'B1');
  db.prepare('UPDATE branches SET lat=?, lon=?, geofence_radius=? WHERE code=?').run(30.0511, 31.3467, 200, 'B4');

  // Shifts (morning 10:00-18:00, evening 18:00-02:00 overnight)
  const insShift = db.prepare('INSERT INTO shifts (branch_id, name_ar, start_time, end_time, grace_min, ot_after_min) VALUES (?,?,?,?,?,?)');
  for (let b = 1; b <= 4; b++) {
    insShift.run(b, 'صباحية (10ص - 6م)', '10:00', '18:00', 15, 30);
    insShift.run(b, 'مسائية (6م - 2ص)', '18:00', '02:00', 15, 30);
  }

  const staff = [
    // [name, branch, dept, job, platform_role, salary, hire]
    ['محمد أمين', 1, 'الإدارة', 'المدير العام', 'admin', 25000, '2019-01-01'],
    ['أحمد الشريف', 1, 'الإدارة', 'مدير فرع', 'branch_manager', 12000, '2020-03-01'],
    ['سارة عبد الله', 1, 'الكاشير', 'كاشير', 'cashier', 5500, '2022-06-15'],
    ['محمود سيد', 1, 'المطبخ', 'شيف أسماك', 'kitchen', 8000, '2021-02-01'],
    ['كريم فؤاد', 1, 'المطبخ', 'مساعد شيف', 'kitchen', 5000, '2023-01-10'],
    ['حسن علي', 1, 'الدليفري', 'طيار', 'driver', 4500, '2022-09-01'],
    ['مصطفى كامل', 2, 'الإدارة', 'مدير فرع', 'branch_manager', 12000, '2020-07-01'],
    ['منى رأفت', 2, 'الكاشير', 'كاشير', 'cashier', 5500, '2023-04-01'],
    ['طارق حسين', 2, 'المطبخ', 'شيف', 'kitchen', 7500, '2021-11-01'],
    ['إسلام نبيل', 3, 'الإدارة', 'مدير فرع', 'branch_manager', 13000, '2020-01-15'],
    ['دينا سامي', 3, 'الكاشير', 'كاشير', 'cashier', 6000, '2022-02-01'],
    ['شيماء عادل', 3, 'الصالة', 'ويتير', 'employee', 4500, '2023-08-01'],
    ['عمر فاروق', 3, 'الدليفري', 'طيار', 'driver', 4800, '2022-05-20'],
    ['ياسمين حمدي', 4, 'الإدارة', 'مدير فرع', 'branch_manager', 12000, '2021-06-01'],
    ['باسل رمضان', 4, 'المطبخ', 'شيف', 'kitchen', 7000, '2022-03-10'],
    ['نور الدين عاطف', 4, 'المخزن', 'أمين مخزن', 'stock_keeper', 5000, '2023-02-01'],
    ['هدى سالم', 2, 'الصالة', 'ويتير', 'employee', 4800, '2022-10-01'],
    ['فهد محمود', 4, 'الكاشير', 'كاشير', 'cashier', 5800, '2023-05-15'],
  ];
  const insEmp = db.prepare(`INSERT INTO employees (code, name_ar, branch_id, dept, job_title, platform_role,
    hire_date, base_salary, insurance_salary, kiosk_pin_hash, weekly_day_off, notes, name_search, phone, phone_search, demo) VALUES (?,?,?,?,?,?,?,?,?,?,?, 'بيانات تجريبية', ?, ?, ?, 1)`);
  const demoPinHash = await hash('1234'); // demo kiosk PIN, labeled
  let i = 0;
  for (const s of staff) {
    i++;
    const phone = ['010','011','012','015'][i % 4] + String(10000000 + i * 137913).slice(-8); // demo-only synthetic
    insEmp.run('DEM-' + String(i).padStart(4, '0'), s[0], s[1], s[2], s[3], s[4], s[6], s[5], Math.min(s[5], 12700), demoPinHash, [6,0,1,2,3,4][i % 6],
      require('../src/util').normalizeArabic(s[0]), phone, require('../src/util').normalizePhone(phone));
    db.prepare('INSERT INTO leave_balances (employee_id, year, type, total, used) VALUES (?,?,?,?,0)')
      .run(i, 2026, 'annual', 21);
    db.prepare('INSERT INTO leave_balances (employee_id, year, type, total, used) VALUES (?,?,?,?,0)')
      .run(i, 2026, 'comp_off', 0); // بدل راحة: يبدأ بصفر ويكسب يومًا عن كل يوم راحة شغل
  }

  // Weekly schedule: morning shift Sun-Thu for branch 1..2 staff, evening for branch 3-4 (variety)
  const insES = db.prepare('INSERT OR IGNORE INTO employee_shifts (employee_id, weekday, shift_id) VALUES (?,?,?)');
  for (let empId = 1; empId <= staff.length; empId++) {
    const emp = db.prepare('SELECT * FROM employees WHERE id=?').get(empId);
    const morningShift = db.prepare('SELECT id FROM shifts WHERE branch_id=? AND start_time=\'10:00\'').get(emp.branch_id).id;
    const eveningShift = db.prepare('SELECT id FROM shifts WHERE branch_id=? AND start_time=\'18:00\'').get(emp.branch_id).id;
    for (let wd = 0; wd <= 6; wd++) {
      if (wd === emp.weekly_day_off) continue;
      insES.run(empId, wd, empId % 3 === 0 ? eveningShift : morningShift);
    }
  }

  // Devices (demo)
  const insDev = db.prepare('INSERT INTO devices (serial, name, branch_id, type, active, demo) VALUES (?,?,?,?,1,1)');
  insDev.run('ZK-DEMO-B11', 'بصمة فرع ١ - المدخل', 1, 'zk_adms');
  insDev.run('ZK-DEMO-B41', 'بصمة فرع ٣ - المدخل', 3, 'zk_adms');
  insDev.run('KIOSK-B21', 'تابلت فرع ٢', 2, 'kiosk');

  // Users — all demo, clearly labeled; passwords are demo-only.
  const insUser = db.prepare(`INSERT INTO users (username, password_hash, display_name, role, employee_id, branch_id, must_change, demo)
    VALUES (?,?,?,?,?,?,0,1)`);
  insUser.run('demo-owner', await hash('demo-1234'), 'صاحب السلسلة (تجريبي)', 'owner', null, null);
  insUser.run('demo-hr', await hash('demo-1234'), 'مسؤول الموارد البشرية (تجريبي)', 'hr_manager', null, null);
  const bid = (slug) => (db.prepare('SELECT id FROM branches WHERE slug=?').get(slug) || {}).id || null;
  insUser.run('demo-hr-b1', await hash('demo-1234'), 'موارد بشرية فرع ١ (تجريبي)', 'hr_manager', null, bid('b1'));
  insUser.run('demo-hr-b3', await hash('demo-1234'), 'موارد بشرية فرع ٤ (تجريبي)', 'hr_manager', null, bid('b3'));
  insUser.run('demo-mgr-b1', await hash('demo-1234'), 'مدير فرع ١ (تجريبي)', 'branch_manager', 2, 1);
  insUser.run('demo-emp-sara', await hash('demo-1234'), 'سارة - كاشير (تجريبي)', 'employee', 3, 1);
  insUser.run('demo-emp-mahmoud', await hash('demo-1234'), 'محمود - شيف (تجريبي)', 'employee', 4, 1);
  // v0.76: only the owner (and admin) sees every branch; every other account is assigned its branches.
  // The HR lead covers every branch, and the general manager covers two of them - that is the demo of a multi-branch account.
  insUser.run('demo-gm', await hash('demo-1234'), 'المدير العام (تجريبي)', 'general_manager', null, bid('b1'));
  db.prepare("UPDATE users SET branches=? WHERE username='demo-hr'").run(JSON.stringify(db.prepare('SELECT id FROM branches WHERE active=1 ORDER BY id').all().map(b => b.id)));
  db.prepare("UPDATE users SET branches=? WHERE username='demo-gm'").run(JSON.stringify([bid('b1'), bid('b3')].filter(Boolean)));

  // Integration keys: one rotatable key per app/direction (demo)
  const insKey = db.prepare('INSERT INTO integration_keys (app, api_key, direction, target_url) VALUES (?,?,?,?)');
  if (process.env.FH_KEY) insKey.run('cost', process.env.FH_KEY, 'out', process.env.COST_URL || 'http://localhost:3003'); // من غير FH_KEY مفيش مفتاح إرسال لحد الربط
  insKey.run('cost', 'fhk_' + require('crypto').randomBytes(24).toString('hex'), 'in', '');
  insKey.run('owner', 'fhk_' + require('crypto').randomBytes(24).toString('hex'), 'in', '');
  insKey.run('cashier', 'fhk_' + require('crypto').randomBytes(24).toString('hex'), 'in', '');

  // demo: one pending punch-fix request so managers see the workflow (demo data)
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
  db.prepare('INSERT INTO fix_requests (employee_id, date, punch_time, type, reason) VALUES (?,?,?,?,?)')
    .run(4, today, '16:05', 'out', 'نسيت أبصم انصراف، الجهاز كان عطلان (بيانات تجريبية)');

  // Demo punches for the current month up to yesterday (deterministic, realistic):
  // mostly on time, occasional lateness, occasional OT, one absence per employee.
  const { recordPunch } = require('../src/punches');
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const fmtD = (dt) => `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
  for (let empId = 1; empId <= staff.length; empId++) {
    const emp = db.prepare('SELECT * FROM employees WHERE id=?').get(empId);
    for (let d = 1; d < now.getDate(); d++) {
      const dt = new Date(Date.UTC(now.getFullYear(), now.getMonth(), d));
      const shifts = db.prepare(`SELECT s.* FROM employee_shifts es JOIN shifts s ON s.id=es.shift_id
        WHERE es.employee_id=? AND es.weekday=?`).all(empId, dt.getUTCDay());
      if (!shifts.length) continue;
      if ((empId * 31 + d) % 23 === 0) continue; // one realistic absence this month
      for (const s of shifts) {
        const [sh, sm] = s.start_time.split(':').map(Number);
        const [eh, em] = s.end_time.split(':').map(Number);
        const late = (empId * 7 + d * 13) % 9 === 0 ? 8 + ((empId + d) % 18) : 0;
        const inMin = sh * 60 + sm + late;
        const date = fmtD(dt);
        recordPunch({ employeeCode: emp.code, ts: `${date} ${pad(Math.floor(inMin / 60) % 24)}:${pad(inMin % 60)}`, type: 'in', method: 'device', source: 'seed-demo', demo: 1, raw: 'seed' });
        const ot = (empId * 5 + d * 11) % 7 === 0 ? 20 + ((empId + d) % 30) : 0;
        let outMin = eh * 60 + em + ot;
        let outDt = dt;
        if (eh * 60 + em <= sh * 60 + sm) outDt = new Date(Date.UTC(now.getFullYear(), now.getMonth(), d + 1)); // overnight
        recordPunch({ employeeCode: emp.code, ts: `${fmtD(outDt)} ${pad(Math.floor(outMin / 60) % 24)}:${pad(outMin % 60)}`, type: 'out', method: 'device', source: 'seed-demo', demo: 1, raw: 'seed' });
      }
    }
  }

  // Today's punches, relative to seed-run time (Cairo): in-punches for shifts that
  // already started, out-punches only for shifts already ended — the who-is-in board
  // looks right whenever the demo is seeded.
  const { todayCairo, cairoTime, hmToMin, weekdayOf } = require('../src/util');
  const todayStr = todayCairo();
  const nowMin = hmToMin(cairoTime().slice(0, 5));
  for (let empId = 1; empId <= staff.length; empId++) {
    const emp = db.prepare('SELECT * FROM employees WHERE id=?').get(empId);
    const shifts = db.prepare(`SELECT s.* FROM employee_shifts es JOIN shifts s ON s.id=es.shift_id
      WHERE es.employee_id=? AND es.weekday=?`).all(empId, weekdayOf(todayStr));
    if ((empId * 31 + now.getDate()) % 23 === 0 || empId === 7) continue; // today's absence matches the monthly pattern (+ غياب واحد ظاهر في العرض)
    for (const s of shifts) {
      const startMin = hmToMin(s.start_time);
      const endMin = hmToMin(s.end_time) <= startMin ? hmToMin(s.end_time) + 1440 : hmToMin(s.end_time);
      if (nowMin < startMin) continue;
      const late = empId === 16 ? 24 : (empId * 7 + now.getDate() * 13) % 9 === 0 ? 8 + ((empId + now.getDate()) % 18) : 0;
      const inMin = startMin + late;
      recordPunch({ employeeCode: emp.code, ts: `${todayStr} ${pad(Math.floor(inMin / 60) % 24)}:${pad(inMin % 60)}`, type: 'in', method: 'device', source: 'seed-demo', demo: 1, raw: 'seed' });
      if (nowMin > endMin)
        recordPunch({ employeeCode: emp.code, ts: `${todayStr} ${pad(Math.floor(endMin / 60) % 24)}:${pad(endMin % 60)}`, type: 'out', method: 'device', source: 'seed-demo', demo: 1, raw: 'seed' });
    }
  }

  // One realistic open advance (installments) + one bonus, demo-labeled
  const monthStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
  db.prepare(`INSERT INTO advances (employee_id, amount, date, reason, status, installment, remaining) VALUES (5, 600, ?, 'سلفة شخصية على مرتب شهرين (بيانات تجريبية)', 'open', 300, 600)`).run(fmtD(now));
  db.prepare(`INSERT INTO adjustments (employee_id, kind, amount, month, reason) VALUES (9, 'bonus', 250, ?, 'حافز التزام شهر ماضي (بيانات تجريبية)')`).run(monthStr);

  // v0.44 بيانات عرض واقعية (كلها تجريبية): طلبات إجازة بحالات مختلفة، موظف جديد وموظفة مغادرة (للدوران)، كشف مسودة للشهر
  {
    const U = require('../src/util');
    const day = (n) => U.todayCairo(n);
    const insL = db.prepare('INSERT INTO leaves (employee_id, type, from_date, to_date, reason, status, decided_by, decided_at) VALUES (?,?,?,?,?,?,?,?)');
    insL.run(3, 'annual', day(5), day(7), 'سفر عائلي (بيانات تجريبية)', 'pending', '', null);
    insL.run(8, 'sick', day(1), day(2), 'نزلة برد، تقرير طبي (بيانات تجريبية)', 'pending', '', null);
    insL.run(5, 'annual', day(-9), day(-8), 'ظروف عائلية (بيانات تجريبية)', 'approved', 'demo-hr', day(-12) + ' 11:00:00');
    insL.run(14, 'annual', day(-1), day(1), 'إجازة قصيرة (بيانات تجريبية)', 'approved', 'demo-hr', day(-3) + ' 14:30:00');
    insL.run(14, 'unpaid', day(3), day(4), 'مشوار شخصي (بيانات تجريبية)', 'rejected', 'demo-hr', day(-1) + ' 09:15:00');
    db.prepare("UPDATE leave_balances SET used = 2 WHERE employee_id = 5 AND type = 'annual'").run();
    db.prepare('UPDATE employees SET hire_date = ? WHERE id = 16').run(day(-20)); // موظف جديد خلال آخر 30 يوم
    insEmp.run('DEM-0019', 'هبة مجدي', 2, 'الكاشير', 'كاشير', 'cashier', '2024-02-01', 5200, 5200, demoPinHash, [6,0,1,2,3,4][i % 6],
      U.normalizeArabic('هبة مجدي'), '01099990019', U.normalizePhone('01099990019'));
    db.prepare("UPDATE employees SET status = 'inactive', termination_date = ? WHERE code = 'DEM-0019'").run(day(-29)); // موظفة مغادرة (آخر 30 يوم، خارج كشف الشهر)
    // طلبات تبديل ورديات بحالات مختلفة
    const insSw = db.prepare('INSERT INTO shift_swaps (requester_id, target_id, date, reason, status, peer_decided_at, decided_by, decided_at, note) VALUES (?,?,?,?,?,?,?,?,?)');
    insSw.run(4, 5, day(2), 'ظرف عائلي، وهرجّعها له بعدين (بيانات تجريبية)', 'pending_peer', null, null, null, '');
    insSw.run(3, 6, day(3), 'مناسبة عائلية (بيانات تجريبية)', 'pending_manager', day(0) + ' 10:20:00', null, null, '');
    insSw.run(10, 11, day(-4), 'ميعاد دكتور (بيانات تجريبية)', 'approved', day(-5) + ' 13:00:00', 'demo-hr', day(-5) + ' 15:40:00', '');
    // سلف وحوافز وجزاءات إضافية
    const mon = day(0).slice(0, 7);
    db.prepare(`INSERT INTO advances (employee_id, amount, date, reason, status, installment, remaining) VALUES (9, 1500, ?, 'سلفة ظروف طارئة (بيانات تجريبية)', 'open', 500, 1500)`).run(day(-6));
    db.prepare(`INSERT INTO advances (employee_id, amount, date, reason, status, installment, remaining) VALUES (13, 800, ?, 'سلفة بداية الشهر (بيانات تجريبية)', 'open', 0, 800)`).run(day(-3));
    db.prepare(`INSERT INTO adjustments (employee_id, kind, amount, month, reason) VALUES (3, 'bonus', 300, ?, 'تميّز في خدمة العملاء (بيانات تجريبية)')`).run(mon);
    db.prepare(`INSERT INTO adjustments (employee_id, kind, amount, month, reason) VALUES (6, 'penalty', 150, ?, 'تأخير متكرر بدون إذن (بيانات تجريبية)')`).run(mon);
    // سجل مراجعة واقعي
    const insAu = db.prepare('INSERT INTO audit_log (user_id, username, action, entity, entity_id, details, ip, ts) VALUES (?,?,?,?,?,?,?,?)');
    [['demo-owner', 'login_success', '', '', '', day(0) + ' 09:02:11'], ['demo-hr', 'login_success', '', '', '', day(0) + ' 09:14:40'],
     ['demo-hr', 'leave_approved', 'leaves', '3', 'سنوية يومين', day(-12) + ' 11:00:00'], ['demo-hr', 'leave_rejected', 'leaves', '5', 'بدون أجر', day(-1) + ' 09:15:00'],
     ['demo-hr', 'advance_created', 'advances', '2', '1500 ج', day(-6) + ' 12:30:00'], ['demo-hr', 'adjustment_created', 'adjustments', '3', 'حافز 300 ج', day(-2) + ' 14:05:00'],
     ['demo-hr', 'punch_fix_added', 'punches', '', 'نسيان انصراف', day(-1) + ' 18:20:00'], ['demo-owner', 'payroll_settings_updated', 'payroll_settings', '', 'نسب الأوفر تايم', day(-3) + ' 10:45:00'],
     ['demo-hr', 'payroll_run_built', 'payroll_runs', '1', U.todayCairo().slice(0, 7), day(0) + ' 09:30:00'], ['demo-hr', 'report_exported', 'reports', '', 'حضور شهري', day(0) + ' 09:41:00'],
     ['demo-owner', 'login_failed', '', '', 'كلمة سر غلط', day(-2) + ' 22:10:00']]
      .forEach(([u, a, e, id, d, ts]) => insAu.run(null, u, a, e, id, d, '127.0.0.1', ts));
    // بلاغات
    db.prepare(`INSERT INTO problem_reports (username, screen, message, severity, status, reply, closed_at) VALUES ('demo-mgr-b1','attendance','ممكن نضيف فلتر للمتأخرين بس؟ (بيانات تجريبية)','suggestion','open','',NULL)`).run();
    db.prepare(`INSERT INTO problem_reports (username, screen, message, severity, status, reply, closed_at) VALUES ('demo-emp-sara','my','مش لاقية رصيد الإجازة (بيانات تجريبية)','question','closed','موجود في شاشة ملفي تحت الرصيد.', ?)`).run(day(-1) + ' 12:00:00');
    try { require('../src/payroll').buildRun(U.todayCairo().slice(0, 7), null, 'demo-hr'); } catch (e) { console.error('payroll draft skipped:', e.message); }
  }

  // Egyptian public holidays 2026 (approximate, demo)
  const insHol = db.prepare('INSERT OR IGNORE INTO holidays (date, name_ar) VALUES (?,?)');
  for (const h of [['2026-01-07', 'عيد الميلاد المجيد'], ['2026-01-25', 'عيد الشرطة'],
    ['2026-03-20', 'عيد الفطر'], ['2026-03-21', 'عيد الفطر'], ['2026-03-22', 'عيد الفطر'],
    ['2026-04-13', 'شم النسيم'], ['2026-05-01', 'عيد العمال'], ['2026-05-27', 'عيد الأضحى'],
    ['2026-06-16', 'رأس السنة الهجرية'], ['2026-06-30', 'ثورة 30 يونيو'], ['2026-07-23', 'ثورة 23 يوليو'],
    ['2026-08-26', 'المولد النبوي'], ['2026-10-06', 'عيد القوات المسلحة']]) insHol.run(...h);

  console.log('seeded: 4 branches,', staff.length, 'employees, 10 shifts, 4 demo users (password: demo-1234), 3 devices, 4 integration keys');
}

if (require.main === module) main().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
else module.exports = { main };
