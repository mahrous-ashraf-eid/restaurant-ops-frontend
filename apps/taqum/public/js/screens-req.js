'use strict';
/* screens: employee requirements checklist (documents, insurance, health card, licences) + alerts screen */
(() => {
  const { api, toast, el, esc, can, modal } = App;
  const $ = (s, e = document) => e.querySelector(s);
  const ST = { ok: ['ok', 'تمام'], expiring: ['warn', 'قرّب ينتهي'], expired: ['bad', 'منتهي'], missing: ['bad', 'ناقص'], no_date: ['warn', 'مفيش تاريخ انتهاء'], todo: ['dim', 'اختياري'] };
  const badge = (s) => `<span class="badge ${ST[s][0]}">${ST[s][1]}</span>`;

  // item editor: yes/no + number + dates + note
  function itemForm(empId, it, done) {
    modal(it.name_ar, `
      ${it.hint ? `<p style="color:var(--muted);font-size:var(--fh-fs-13);line-height:1.8;margin-bottom:10px">${esc(it.hint)}</p>` : ''}
      <div class="field"><label><input type="checkbox" id="rq_done" ${it.done ? 'checked' : ''}> تم (موجود ومستوفى)</label></div>
      ${it.has_number ? `<div class="field"><label>الرقم</label><input id="rq_num" dir="ltr" maxlength="40" value="${esc(it.number || '')}"></div>` : ''}
      <div class="field"><label>تاريخ الإصدار</label><input type="date" id="rq_iss" value="${it.issue_date || ''}"></div>
      ${it.has_expiry ? `<div class="field"><label>تاريخ الانتهاء (هيوصلك تنبيه قبله بـ ${it.alert_days} يوم)</label><input type="date" id="rq_exp" value="${it.expiry_date || ''}"></div>` : ''}
      <div class="field"><label>ملاحظة</label><input id="rq_note" maxlength="300" value="${esc(it.note || '')}"></div>
      <div style="display:flex;justify-content:flex-end"><button class="btn primary" id="rqGo">حفظ</button></div>`, (wrap) => {
      $('#rqGo', wrap).onclick = async () => {
        try {
          await api(`/employees/${empId}/requirements/${it.type_id}`, { method: 'PUT', body: {
            done: $('#rq_done', wrap).checked, number: $('#rq_num', wrap) ? $('#rq_num', wrap).value : '', issue_date: $('#rq_iss', wrap).value || null,
            expiry_date: $('#rq_exp', wrap) ? ($('#rq_exp', wrap).value || null) : null, note: $('#rq_note', wrap).value } });
          toast('تم الحفظ', 'ok'); wrap.remove(); done();
        } catch (e) { toast(e.message, 'err'); }
      };
    });
  }

  // panel inside the employee file
  App.reqPanel = async function (box, empId) {
    if (!can('requirements', 'view')) { box.remove(); return; }
    const load = async () => {
      const d = await api(`/employees/${empId}/requirements`);
      const pct = d.required_total ? Math.round(100 * d.required_done / d.required_total) : 100;
      box.innerHTML = `<div class="panel-head"><h2>📋 المستندات والتراخيص</h2><div class="spacer"></div>
        <span class="badge ${d.complete ? 'ok' : 'warn'}">${d.required_done} من ${d.required_total} مطلوب · ${pct}%</span></div>
        <div style="overflow-x:auto"><table><thead><tr><th>البند</th><th>الحالة</th><th>الرقم</th><th>ينتهي</th><th></th></tr></thead><tbody>
        ${d.items.map(i => `<tr><td>${esc(i.name_ar)}${i.required ? ' <span class="badge info">مطلوب</span>' : ''}</td><td>${badge(i.status)}</td>
          <td dir="ltr">${esc(i.number || '—')}</td><td>${i.expiry_date ? esc(i.expiry_date) + (i.days_left !== null && i.days_left >= 0 ? ` (${i.days_left} يوم)` : '') : '—'}</td>
          <td>${can('requirements', 'edit') ? `<button class="btn small" data-rq="${i.type_id}">${i.done ? 'تعديل' : 'تسجيل'}</button>` : ''}</td></tr>`).join('')}
        </tbody></table></div>`;
      box.querySelectorAll('[data-rq]').forEach(b => b.onclick = () => itemForm(empId, d.items.find(x => x.type_id === +b.dataset.rq), load));
    };
    try { await load(); } catch (e) { box.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; }
  };

  function typesDialog() {
    const draw = async (wrap) => {
      const d = await api('/requirements/types');
      $('#rtBody', wrap).innerHTML = d.types.map(t => `<tr style="${t.active ? '' : 'opacity:.5'}"><td>${esc(t.name_ar)}</td><td>${({ all: 'الكل', driver: 'السواقين', kitchen: 'المطبخ' })[t.applies_to]}</td>
        <td>${t.required ? 'مطلوب' : 'اختياري'}</td><td>${t.has_expiry ? t.alert_days + ' يوم' : '—'}</td>
        <td>${can('requirements', 'edit') ? `<button class="btn small" data-rt="${t.id}" data-f="required" data-v="${t.required ? 0 : 1}">${t.required ? 'خليه اختياري' : 'خليه مطلوب'}</button>
        <button class="btn small ${t.active ? 'danger' : ''}" data-rt="${t.id}" data-f="active" data-v="${t.active ? 0 : 1}">${t.active ? 'إخفاء' : 'إظهار'}</button>` : ''}</td></tr>`).join('');
      wrap.querySelectorAll('[data-rt]').forEach(b => b.onclick = async () => {
        try { await api('/requirements/types/' + b.dataset.rt, { method: 'PATCH', body: { [b.dataset.f]: +b.dataset.v } }); draw(wrap); } catch (e) { toast(e.message, 'err'); }
      });
    };
    modal('أنواع المستندات', `<div style="overflow-x:auto"><table><thead><tr><th>البند</th><th>ينطبق على</th><th>النوع</th><th>التنبيه</th><th></th></tr></thead><tbody id="rtBody"></tbody></table></div>
      ${can('requirements', 'create') ? `<h3 style="margin:14px 0 8px">بند جديد</h3>
      <div class="field"><label>الاسم</label><input id="nt_name" maxlength="100" placeholder="مثال: شهادة تحاليل"></div>
      <div class="field"><label>ينطبق على</label><select id="nt_app"><option value="all">الكل</option><option value="driver">السواقين</option><option value="kitchen">المطبخ</option></select></div>
      <div class="field"><label><input type="checkbox" id="nt_req"> مطلوب</label> &nbsp; <label><input type="checkbox" id="nt_exp"> له تاريخ انتهاء</label> &nbsp; <label><input type="checkbox" id="nt_num"> له رقم</label></div>
      <div class="field"><label>التنبيه قبل الانتهاء بـ (يوم)</label><input type="number" id="nt_days" value="30" min="0" max="365"></div>
      <div style="display:flex;justify-content:flex-end"><button class="btn primary" id="ntGo">إضافة</button></div>` : ''}`, (wrap) => {
      draw(wrap);
      const g = $('#ntGo', wrap); if (g) g.onclick = async () => {
        try {
          await api('/requirements/types', { method: 'POST', body: { name_ar: $('#nt_name', wrap).value, applies_to: $('#nt_app', wrap).value, required: $('#nt_req', wrap).checked,
            has_expiry: $('#nt_exp', wrap).checked, has_number: $('#nt_num', wrap).checked, alert_days: parseInt($('#nt_days', wrap).value, 10) } });
          $('#nt_name', wrap).value = ''; toast('تمت الإضافة', 'ok'); draw(wrap);
        } catch (e) { toast(e.message, 'err'); }
      };
    });
  }

  App.state.screens.requirements = {
    async render(c) {
      const d = await api('/requirements/alerts');
      c.innerHTML = `
        <div class="stats">
          <div class="stat bad"><div class="num">${d.counts.expired}</div><div class="lbl">منتهي</div></div>
          <div class="stat bad"><div class="num">${d.counts.missing}</div><div class="lbl">ناقص (مطلوب)</div></div>
          <div class="stat warn"><div class="num">${d.counts.expiring}</div><div class="lbl">قرّب ينتهي</div></div>
          <div class="stat ok"><div class="num">${d.fully_ready}/${d.employees}</div><div class="lbl">موظفين جاهزين</div></div>
        </div>
        <div class="panel"><div class="panel-head"><h2>📋 المستندات والتراخيص</h2><div class="spacer"></div>
          <button class="btn small" id="rqTypes">أنواع المستندات</button></div>
          <div style="overflow-x:auto"><table><thead><tr><th>الموظف</th><th>الفرع</th><th>البند</th><th>الحالة</th><th>ينتهي</th></tr></thead><tbody>
          ${d.alerts.map(a => `<tr><td><a href="#/employees/${a.employee_id}">${esc(a.name_ar)}</a></td><td>${esc(a.branch_name || '—')}</td><td>${esc(a.item)}</td><td>${badge(a.status)}</td>
            <td>${a.expiry_date ? esc(a.expiry_date) + (a.days_left !== null ? ` (${a.days_left} يوم)` : '') : '—'}</td></tr>`).join('') || (d.employees === 0 ? '<tr><td colspan="5" style="text-align:center;color:var(--muted)">مفيش موظفين حقيقيين في النظام — الوضع «مخفية» بيستبعد الموظفين التجريبيين</td></tr>' : '<tr><td colspan="5" style="text-align:center;color:var(--muted)">كل المستندات تمام ✅</td></tr>')}
          </tbody></table></div></div>`;
      $('#rqTypes', c).onclick = typesDialog;
    },
  };
})();
