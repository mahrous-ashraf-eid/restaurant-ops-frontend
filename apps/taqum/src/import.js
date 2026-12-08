'use strict';
/* Employees CSV import — HR-owned (coordinator contract): template + preview-with-errors + undo. */
const express = require('express');
const argon2 = require('argon2');
const { db, audit } = require('./db');
const { requirePerm } = require('./permissions');
const { todayCairo, normalizeArabic, normalizePhone, aw } = require('./util');

const r = express.Router();
const q = (sql) => db.prepare(sql);

/* ---------------- CSV parsing (no deps) ---------------- */
function parseCsv(text) {
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  const rows = [];
  let row = [], field = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQ) {
      if (ch === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else inQ = false; }
      else field += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some(c => c.trim() !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some(c => c.trim() !== '')) rows.push(row);
  return rows;
}

/* Header aliases: Arabic template headers and English equivalents → canonical keys */
const HEADERS = {
  'الاسم': 'name_ar', 'name': 'name_ar', 'name_ar': 'name_ar',
  'الاسم إنجليزي': 'name_en', 'الاسم انجليزي': 'name_en', 'name_en': 'name_en',
  'الهاتف': 'phone', 'phone': 'phone',
  'الرقم القومي': 'national_id', 'national_id': 'national_id',
  'الفرع': 'branch', 'branch': 'branch',
  'القسم': 'dept', 'dept': 'dept', 'department': 'dept',
  'الوظيفة': 'job_title', 'job_title': 'job_title',
  'تاريخ التعيين': 'hire_date', 'hire_date': 'hire_date',
  'نوع العقد': 'contract_type', 'contract_type': 'contract_type',
  'المرتب الأساسي': 'base_salary', 'base_salary': 'base_salary', 'salary': 'base_salary',
  'أجر التأمينات': 'insurance_salary', 'اجر التأمينات': 'insurance_salary', 'insurance_salary': 'insurance_salary',
  'يوم الراحة': 'weekly_day_off', 'weekly_day_off': 'weekly_day_off',
  'الرقم السري للكشك': 'kiosk_pin', 'kiosk_pin': 'kiosk_pin', 'pin': 'kiosk_pin',
  'ملاحظات': 'notes', 'notes': 'notes',
};

const TEMPLATE_HEADERS = ['الاسم', 'الاسم إنجليزي', 'الهاتف', 'الرقم القومي', 'الفرع', 'القسم', 'الوظيفة',
  'تاريخ التعيين', 'نوع العقد', 'المرتب الأساسي', 'أجر التأمينات', 'يوم الراحة', 'الرقم السري للكشك', 'ملاحظات'];

function csvEscape(v) { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }

r.get('/employees/import/template', requirePerm('employees', 'create'), (req, res) => {
  const example = ['أحمد محمد علي', 'Ahmed Mohamed', '01000000000', '', 'b1', 'المطبخ', 'طاهٍ',
    todayCairo(), 'دوام كامل', '6000', '0', '5', '', 'موظف تجريبي'];
  const body = '﻿' + [TEMPLATE_HEADERS, example].map(rw => rw.map(csvEscape).join(',')).join('\r\n') + '\r\n';
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="taqum-employees-template.csv"');
  res.send(body);
});

/* Validate parsed rows → per-row results. Shared by preview and commit. */
function validateRows(text) {
  const rows = parseCsv(String(text || ''));
  if (!rows.length) return { error: 'الملف فارغ' };
  const header = rows[0].map(h => HEADERS[h.trim().toLowerCase()] || HEADERS[h.trim()] || null);
  if (!header.includes('name_ar')) return { error: 'عمود «الاسم» مفقود في السطر الأول' };
  const branches = q('SELECT id, code, slug, name_ar FROM branches WHERE active=1').all();
  const bySlug = {}, byCode = {};
  for (const b of branches) { if (b.slug) bySlug[b.slug.toLowerCase()] = b; if (b.code) byCode[b.code.toLowerCase()] = b; }
  const dbNatIds = new Set(q(`SELECT national_id FROM employees WHERE national_id != ''`).all().map(x => x.national_id));
  const fileNatIds = new Set(), filePhones = new Set();
  const out = [];
  for (let i = 1; i < rows.length; i++) {
    const raw = rows[i], rec = {}, errors = [];
    header.forEach((key, j) => { if (key) rec[key] = (raw[j] ?? '').trim(); });
    if (!rec.name_ar) errors.push('الاسم مطلوب');
    if (rec.branch) {
      const b = bySlug[rec.branch.toLowerCase()] || byCode[rec.branch.toLowerCase()];
      if (!b) errors.push(`فرع غير معروف «${rec.branch}» — استخدم slug مثل b1`);
      else rec.branch_id = b.id;
    }
    if (rec.base_salary && (isNaN(+rec.base_salary) || +rec.base_salary < 0)) errors.push('المرتب ليس رقمًا صحيحًا');
    if (rec.insurance_salary && (isNaN(+rec.insurance_salary) || +rec.insurance_salary < 0)) errors.push('أجر التأمينات ليس رقمًا صحيحًا');
    if (rec.hire_date && !/^\d{4}-\d{2}-\d{2}$/.test(rec.hire_date)) errors.push('تاريخ التعيين بصيغة YYYY-MM-DD');
    if (rec.weekly_day_off && !/^[0-6]$/.test(rec.weekly_day_off)) errors.push('يوم الراحة رقم 0-6 (0=الأحد)');
    if (rec.kiosk_pin && !/^\d{4,6}$/.test(rec.kiosk_pin)) errors.push('الرقم السري 4-6 أرقام');
    if (rec.national_id) {
      if (dbNatIds.has(rec.national_id)) errors.push('الرقم القومي مسجل لموظف موجود');
      else if (fileNatIds.has(rec.national_id)) errors.push('الرقم القومي مكرر داخل الملف');
      else fileNatIds.add(rec.national_id);
    }
    if (rec.phone) {
      if (filePhones.has(rec.phone)) errors.push('الهاتف مكرر داخل الملف');
      else filePhones.add(rec.phone);
    }
    out.push({ row: i + 1, name: rec.name_ar || '(بدون اسم)', ok: errors.length === 0, errors, data: rec });
  }
  return { rows: out, total: out.length, valid: out.filter(x => x.ok).length };
}

r.post('/employees/import/preview', requirePerm('employees', 'create'), (req, res) => {
  const v = validateRows(req.body && req.body.csv);
  if (v.error) return res.status(400).json({ error: 'bad_csv', message: v.error });
  res.json({ total: v.total, valid: v.valid, rows: v.rows.map(({ row, name, ok, errors }) => ({ row, name, ok, errors })) });
});

r.post('/employees/import/commit', requirePerm('employees', 'create'), aw(async (req, res, next) => {
  const v = validateRows(req.body && req.body.csv);
  if (v.error) return res.status(400).json({ error: 'bad_csv', message: v.error });
  const good = v.rows.filter(x => x.ok);
  const rejected_items = v.rows.filter(x => !x.ok).map(x => ({ row: x.row, name: x.name, reason: x.errors.join('؛ ') }));
  if (!good.length) return res.status(422).json({ ok: 0, rejected: rejected_items.length, rejected_items });
  // Idempotency: a retry/double-post with the same key returns the original batch instead of duplicating employees.
  const idem = String((req.body && req.body.idem_key) || '').slice(0, 80);
  if (idem) {
    const prev = q(`SELECT * FROM import_batches WHERE idem_key=?`).get(idem);
    if (prev) return res.json({ ok: prev.inserted, rejected: prev.rejected, batch_id: prev.id, deduped: true });
  }
  db.exec('BEGIN IMMEDIATE');
  try {
    const batch = q(`INSERT INTO import_batches (created_by, file_name, total_rows, inserted, rejected, status, idem_key)
      VALUES (?,?,?,?,?,'active',?)`).run(req.user.id, String((req.body && req.body.file_name) || '').slice(0, 120), v.total, good.length, rejected_items.length, idem || null);
    const batchId = batch.lastInsertRowid;
    let maxId = q('SELECT COALESCE(MAX(id),0) m FROM employees').get().m;
    for (const g of good) {
      const d = g.data;
      const code = require('./codes').nextEmployeeCode(d.branch_id || null);
      const pinHash = d.kiosk_pin ? await argon2.hash(d.kiosk_pin) : '';
      const info = q(`INSERT INTO employees (code, name_ar, name_en, phone, national_id, branch_id, dept, job_title,
        platform_role, hire_date, contract_type, base_salary, insurance_salary, weekly_day_off, kiosk_pin_hash, notes, import_batch_id, name_search, phone_search, demo)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0)`)
        .run(code, d.name_ar, d.name_en || '', d.phone || '', d.national_id || '', d.branch_id || null, d.dept || '',
          d.job_title || '', 'employee', d.hire_date || todayCairo(), d.contract_type || 'دوام كامل',
          +d.base_salary || 0, +d.insurance_salary || 0, d.weekly_day_off ? +d.weekly_day_off : 6, pinHash,
          d.notes || '', batchId, normalizeArabic(d.name_ar), normalizePhone(d.phone));
      q('INSERT INTO import_batch_rows (batch_id, employee_id) VALUES (?,?)').run(batchId, info.lastInsertRowid);
    }
    audit(req.user, 'employees_imported', 'import_batches', batchId, `${good.length}/${v.total} rows`, req.ip);
    db.exec('COMMIT');
    res.json({ ok: good.length, batch_id: batchId, rejected: rejected_items.length, rejected_items });
  } catch (e) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: 'import_failed', message: 'فشل الاستيراد — لم يُحفظ أي صف' });
  }
}));

r.get('/employees/import/batches', requirePerm('employees', 'view'), (req, res) => {
  const rows = q(`SELECT b.*, u.username AS created_by_name FROM import_batches b LEFT JOIN users u ON u.id=b.created_by ORDER BY b.id DESC LIMIT 50`).all();
  res.json({ batches: rows });
});

r.post('/employees/import/batches/:id/undo', requirePerm('employees', 'delete'), (req, res) => {
  const batch = q(`SELECT * FROM import_batches WHERE id=?`).get(req.params.id);
  if (!batch) return res.status(404).json({ error: 'not_found', message: 'الدفعة غير موجودة' });
  if (batch.status === 'undone') return res.status(409).json({ error: 'already_undone', message: 'هذه الدفعة تراجعت بالفعل' });
  const empIds = q('SELECT employee_id FROM import_batch_rows WHERE batch_id=?').all(batch.id).map(x => x.employee_id);
  const blocked = [];
  for (const id of empIds) {
    const e = q('SELECT code, name_ar FROM employees WHERE id=?').get(id);
    if (!e) continue;
    const used = q(`SELECT (SELECT COUNT(*) FROM punches WHERE employee_code=?) +
      (SELECT COUNT(*) FROM attendance_daily WHERE employee_id=?) +
      (SELECT COUNT(*) FROM payroll_items WHERE employee_id=?) +
      (SELECT COUNT(*) FROM employee_requirements WHERE employee_id=? AND done=1) AS n`).get(e.code, id, id, id).n;
    if (used > 0) blocked.push(`${e.name_ar} (${e.code}) — له سجلات حضور/مرتبات/مستندات`);
  }
  if (blocked.length) return res.status(409).json({ error: 'undo_blocked', message: 'لا يمكن التراجع: بعض الموظفين لهم سجلات. أوقفهم بدلًا من الحذف.', blocked });
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const id of empIds) q('DELETE FROM employees WHERE id=?').run(id);
    q(`UPDATE import_batches SET status='undone', undone_at=datetime('now'), undone_by=? WHERE id=?`).run(req.user.id, batch.id);
    audit(req.user, 'employees_import_undone', 'import_batches', batch.id, `${empIds.length} employees deleted`, req.ip);
    db.exec('COMMIT');
    res.json({ ok: true, deleted: empIds.length });
  } catch (e) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: 'undo_failed', message: 'فشل التراجع' });
  }
});

module.exports = { router: r, parseCsv, validateRows };
