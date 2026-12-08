'use strict';
/* Printable payslip page (قسيمة مرتب للطباعة). Demo: watermarked "نسخة تجريبية".
   Access: payroll.view permission -> any item; otherwise only the employee's own item from a final run. */
const express = require('express');
const { db, audit } = require('./db');
const { can } = require('./permissions');

const r = express.Router();
const q = (sql) => db.prepare(sql);

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const money = (n) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });

r.get('/payslip/:itemId/print', (req, res) => {
  if (!req.user) return res.status(401).send('سجّل دخول الأول');
  const item = q(`SELECT i.*, r.month, r.status AS run_status FROM payroll_items i JOIN payroll_runs r ON r.id=i.run_id WHERE i.id=?`).get(req.params.itemId);
  if (!item) return res.status(404).send('القسيمة مش موجودة');
  const allowed = can(req.user, 'payroll', 'view')
    || (item.employee_id === req.user.employee_id && item.run_status === 'final');
  if (!allowed) return res.status(403).send('مش مسموح');
  audit(req.user, 'payslip_printed', 'payroll_items', item.id, item.month, req.ip);

  let ot = null, negNet = null;
  try { const d = JSON.parse(item.details || '{}'); ot = d.ot || null; negNet = d.negative_net_clamped ?? null; } catch { ot = null; }
  const emp = q('SELECT job_title, hire_date FROM employees WHERE id=?').get(item.employee_id) || {};
  const otLine = ot && (ot.day_min + ot.night_min + ot.rest_min + ot.holiday_min) > 0
    ? `أوفر تايم: نهاري ${ot.day_min} دقيقة × ${ot.mults.day} — ليلي ${ot.night_min} دقيقة × ${ot.mults.night}`
      + (ot.rest_min ? ` — يوم راحة ${ot.rest_min} دقيقة × ${ot.mults.rest}` : '')
      + (ot.holiday_min ? ` — عطلة رسمية ${ot.holiday_min} دقيقة × ${ot.mults.holiday}` : '')
      + (ot.cap_min ? ` — بحد أقصى ${ot.cap_min} دقيقة في اليوم` : '')
    : '';

  const rows = [
    ['المرتب الأساسي', money(item.base)],
    ot && item.ot_pay ? [`بدل أوفر تايم (${item.ot_min} دقيقة)`, money(item.ot_pay)] : null,
    item.bonuses ? ['حوافز', money(item.bonuses)] : null,
    item.late_deduct ? [`خصم تأخير (${item.late_min} دقيقة)`, '-' + money(item.late_deduct)] : null,
    item.absence_deduct ? [`خصم غياب (${item.absent_days} يوم)`, '-' + money(item.absence_deduct)] : null,
    item.unpaid_days ? [`خصم إجازة بدون أجر (${item.unpaid_days} يوم)`, 'محسوب داخل الأساسي'] : null,
    item.insurance_emp ? ['تأمينات اجتماعية (نصيب الموظف)', '-' + money(item.insurance_emp)] : null,
    item.tax ? ['ضريبة الدخل', '-' + money(item.tax)] : null,
    item.advances ? ['سداد سلف', '-' + money(item.advances)] : null,
    item.penalties ? ['جزاءات', '-' + money(item.penalties)] : null,
  ].filter(Boolean).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${esc(v)}</td></tr>`).join('');

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(`<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<title>قسيمة مرتب ${esc(item.month)} — ${esc(item.name)}</title>
<style>
  * { box-sizing: border-box; margin: 0; }
  body { font-family: 'Segoe UI', Tahoma, Arial, sans-serif; color: #111; padding: 28px; max-width: 700px; margin: auto; }
  .demo { text-align: center; color: #b45309; font-weight: bold; border: 2px dashed #b45309; border-radius: 8px; padding: 6px; margin-bottom: 14px; font-size: .95rem; }
  .head { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 2px solid #111; padding-bottom: 10px; margin-bottom: 14px; }
  h1 { font-size: 1.25rem; } .sub { color: #444; font-size: .9rem; }
  .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 24px; margin-bottom: 14px; font-size: .95rem; }
  .meta b { display: inline-block; min-width: 90px; color: #555; font-weight: normal; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 6px; }
  td { border-bottom: 1px solid #ddd; padding: 7px 4px; font-size: .95rem; }
  td.num { text-align: left; font-variant-numeric: tabular-nums; white-space: nowrap; direction: ltr; }
  .net td { border: 2px solid #111; border-radius: 6px; font-size: 1.1rem; font-weight: bold; padding: 10px; }
  .how { color: #555; font-size: .78rem; margin: 8px 0 20px; line-height: 1.7; }
  .sig { display: flex; justify-content: space-between; margin-top: 40px; font-size: .9rem; }
  .sig div { text-align: center; } .sig .line { border-top: 1px solid #111; width: 180px; margin-top: 34px; padding-top: 4px; }
  .btns { text-align: center; margin-bottom: 16px; }
  .btns button { font-size: 1rem; padding: 8px 22px; cursor: pointer; }
  @media print { .btns { display: none; } body { padding: 0; } }
</style></head><body>
  <div class="btns"><button onclick="window.print()">🖨️ طباعة / حفظ</button></div>
  <div class="demo">نسخة تجريبية — بيانات غير حقيقية</div>
  <div class="head"><div style="display:flex;align-items:center;gap:12px"><img src="/icons/icon-192.png" alt="نور البحر" style="width:52px;height:52px;border-radius:10px"><div><h1>قسيمة مرتب — ${esc(item.month)}</h1><div class="sub">نور البحر — نظام تقيّم للموارد البشرية</div></div></div><div class="sub">${esc(item.run_status === 'final' ? 'معتمدة' : 'مسودة')}</div></div>
  <div class="meta">
    <div><b>الموظف:</b> ${esc(item.name)}</div><div><b>الكود:</b> ${esc(item.code)}</div>
    <div><b>الوظيفة:</b> ${esc(emp.job_title || '—')}</div><div><b>تاريخ التعيين:</b> ${esc(emp.hire_date || '—')}</div>
    <div><b>الفرع:</b> ${esc(item.branch)}</div><div><b>أيام العمل:</b> ${item.days_worked} ${item.absent_days ? `— غياب ${item.absent_days}` : ''}</div>
  </div>
  <table>${rows}
    <tr class="net"><td>صافي المستحق</td><td class="num">${money(item.net)} ج</td></tr>
  </table>
  ${negNet !== null ? `<div style="color:#b91c1c;font-weight:bold;font-size:.9rem;margin:4px 0">تنبيه: صافي الشهر قبل التصفير كان ${money(negNet)} ج (سالب) — صُفّر تلقائيًا. راجع الخصومات مع الموارد البشرية قبل الصرف.</div>` : ''}
  <div class="how">الصافي = الأساسي + أوفر تايم + حوافز − (تأخير + غياب + تأمينات + ضريبة + سلف + جزاءات).${otLine ? '<br>' + esc(otLine) : ''}<br>الأرقام القانونية (تأمينات/ضريبة) إعدادات قابلة للتعديل من شاشة الإعدادات — راجع المحاسب/المحامي قبل الصرف الفعلي.</div>
  <div class="sig"><div><div class="line">توقيع الموظف</div></div><div class="sub" style="margin-top:34px">تاريخ الإصدار: ${require('./util').todayCairo()}</div><div><div class="line">توقيع الموارد البشرية</div></div></div>
</body></html>`);
});

module.exports = { router: r };
