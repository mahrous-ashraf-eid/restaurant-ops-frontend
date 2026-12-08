'use strict';
/* screens: employees list + profile, users, roles, audit */
(() => {
  const { state, api, go, toast, el, esc, fmtMin, fmtMoney, can, confirmDlg, modal } = App;
  const $ = (s, e = document) => e.querySelector(s);

  /* ---------------- employees ---------------- */
  App.state.screens.employees = {
    async render(c, param) {
      if (param) return renderProfile(c, parseInt(param, 10));
      c.innerHTML = `<div class="panel"><div class="panel-body skeleton" style="min-height:300px"></div></div>`;
      const d = await api('/employees');
      const brAll = (await api('/branches')).branches;
      const myIds = ((state.me || {}).branches || []).map(b => b.id);
      const branches = myIds.length ? brAll.filter(b => myIds.includes(b.id)) : brAll;
      c.innerHTML = `
        <div class="panel">
          <div class="panel-head"><h2>👥 الموظفون (${(() => { const a = d.employees.filter(x => x.status === 'active').length; return a === d.employees.length ? a : a + ' شغال من ' + d.employees.length; })()})</h2><div class="spacer"></div>
            <select id="fBranch" class="btn small" style="border:1px solid var(--line)" ${myIds.length <= 1 && !(state.me && state.me.all_branches) ? 'hidden' : ''}>
              <option value="">كل الفروع</option>${branches.map(b => `<option value="${b.id}">${esc(b.name_ar)}</option>`).join('')}
            </select>
            <select id="fStatus" class="btn small" style="border:1px solid var(--line)">
              <option value="">الكل</option><option value="active">شغال</option><option value="inactive">موقوف</option>
            </select>
            ${can('employees', 'create') ? '<button class="btn" id="impEmp">📥 استيراد من ملف</button>' : ''}
            ${can('employees', 'create') ? '<button class="btn primary" id="addEmp">＋ موظف جديد</button>' : ''}
          </div>
          <div class="scope-line">${App.scopeChip()}</div>
          <div style="overflow-x:auto"><table><thead><tr>
            <th>الكود</th><th>الاسم</th><th>الفرع</th><th>القسم</th><th>الوظيفة</th><th>المرتب</th><th>الحالة</th><th></th>
          </tr></thead><tbody id="empBody"></tbody></table></div>
        </div>`;
      const draw = (rows) => {
        const body = $('#empBody', c);
        body.innerHTML = '';
        if (body._rows !== rows) { body._rows = rows; body._shown = 0; }
        if (!rows.length) { body.innerHTML = `<tr><td colspan="9"><div class="empty"><div class="big">👥</div>لا يوجد موظفون هنا بعد${can('employees', 'create') ? '<br><button class="btn primary" id="addEmp2">أضف أول موظف</button>' : ''}</div></td></tr>`; const b2 = $('#addEmp2', c); if (b2) b2.onclick = () => empForm(branches); return; }
        // thousands of employees: draw 100 rows, then more on request (small companies see the whole list as before)
        const PAGE = 100, shown = Math.min(rows.length, body._shown || PAGE);
        for (const e of rows.slice(0, shown)) {
          const tr = el(`<tr style="cursor:pointer">
            <td><code>${esc(e.code)}</code></td><td><div class="emp-line">${App.avatar(e.name_ar)}<b>${esc(e.name_ar)}</b>${e.demo ? ' <span class="badge dim">تجريبي</span>' : ''}</div></td>
            <td>${esc(e.branch_name || '—')}</td><td>${esc(e.dept || '—')}</td><td>${esc(e.job_title || '—')}</td>
            <td>${fmtMoney(e.base_salary)}</td>
            <td><span class="badge ${e.status === 'active' ? 'ok' : 'bad'}">${e.status === 'active' ? 'شغال' : 'موقوف'}</span></td>
            <td>›</td></tr>`);
          tr.onclick = () => go('employees/' + e.id);
          body.appendChild(tr);
        }
        if (rows.length > shown) {
          const more = el(`<tr><td colspan="9" style="text-align:center"><button class="btn small" type="button">عرض ${Math.min(PAGE, rows.length - shown)} كمان (${rows.length - shown} متبقي)</button></td></tr>`);
          more.querySelector('button').onclick = () => { body._shown = shown + PAGE; draw(rows); };
          body.appendChild(more);
        }
      };
      draw(d.employees);
      const refilter = async () => {
        const p = new URLSearchParams();
        if ($('#fBranch', c).value) p.set('branch_id', $('#fBranch', c).value);
        if ($('#fStatus', c).value) p.set('status', $('#fStatus', c).value);
        draw((await api('/employees?' + p)).employees);
      };
      $('#fBranch', c).onchange = refilter;
      $('#fStatus', c).onchange = refilter;
      const ab = $('#addEmp', c); if (ab) ab.onclick = () => empForm(branches);
      const ib = $('#impEmp', c); if (ib) ib.onclick = () => importWizard();
    },
  };

  /* ---------------- employees CSV import (template + preview + undo) ---------------- */
  function importWizard() {
    let csvText = '', fileName = '', preview = null; let idemKey = '';
    modal('استيراد موظفين من ملف', `
      <div class="field"><label>1) نزّل القالب واملأه</label>
        <a class="btn small" href="/api/employees/import/template" download>⬇️ تحميل القالب</a>
        <div class="hint">الفرع يتكتب بـ slug بتاع الكاشير (b1 / b2 / b3 / b4) أو كود الفرع. الصفوف الغلط تترفض لوحدها ولا توقف الباقي.</div>
      </div>
      <div class="field"><label>2) ارفع الملف للمعاينة</label><input id="imp_file" type="file" accept=".csv,text/csv"></div>
      <div id="imp_preview"></div>
      <div id="imp_batches"></div>`, async (wrap) => {
      const paintBatches = async () => {
        const d = await api('/employees/import/batches');
        $('#imp_batches', wrap).innerHTML = d.batches.length ? `
          <div class="field" style="margin-top:14px"><label>دفعات سابقة</label>
          <table><thead><tr><th>#</th><th>التاريخ</th><th>بواسطة</th><th>أُدخل</th><th>رُفض</th><th>الحالة</th><th></th></tr></thead><tbody>
          ${d.batches.map(b => `<tr><td>${b.id}</td><td dir="ltr">${esc(b.created_at)}</td><td>${esc(b.created_by_name || '')}</td>
            <td>${b.inserted}</td><td>${b.rejected}</td>
            <td>${b.status === 'undone' ? '<span class="badge dim">متراجع عنها</span>' : '<span class="badge ok">نشطة</span>'}</td>
            <td>${b.status === 'active' && can('employees', 'delete') ? `<button class="btn small danger" data-undo="${b.id}">تراجع</button>` : ''}</td></tr>`).join('')}
          </tbody></table></div>` : '';
        for (const btn of wrap.querySelectorAll('[data-undo]')) btn.onclick = async () => {
          if (!await confirmDlg('التراجع يحذف كل موظفي الدفعة (الممنوع منهم لهم سجلات). متأكد؟')) return;
          try {
            const r2 = await api('/employees/import/batches/' + btn.dataset.undo + '/undo', { method: 'POST' });
            toast(`تم التراجع — حُذف ${r2.deleted} موظف`, 'ok'); paintBatches(); App.refresh();
          } catch (e2) { toast(e2.message, 'err'); }
        };
      };
      paintBatches();
      $('#imp_file', wrap).onchange = async (ev) => {
        const f = ev.target.files[0]; if (!f) return;
        fileName = f.name; csvText = await f.text();
        idemKey = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + '-' + Math.random());
        try {
          preview = await api('/employees/import/preview', { method: 'POST', body: { csv: csvText } });
          const bad = preview.rows.filter(r2 => !r2.ok);
          $('#imp_preview', wrap).innerHTML = `
            <div class="field"><label>المعاينة: ${preview.valid} صالح من ${preview.total}</label>
            ${bad.length ? `<div style="max-height:200px;overflow-y:auto"><table><thead><tr><th>سطر</th><th>الاسم</th><th>الأخطاء</th></tr></thead>
              <tbody>${bad.map(r2 => `<tr><td>${r2.row}</td><td>${esc(r2.name)}</td><td style="color:var(--red,#c0392b)">${esc(r2.errors.join('؛ '))}</td></tr>`).join('')}</tbody></table></div>` : '<div class="badge ok">كل الصفوف صالحة ✅</div>'}
            </div>
            ${preview.valid ? `<button class="btn primary" id="imp_commit">اعتمد استيراد ${preview.valid} موظف</button>` : ''}`;
          const cb = $('#imp_commit', wrap);
          if (cb) cb.onclick = async () => {
            cb.disabled = true;
            try {
              const r2 = await api('/employees/import/commit', { method: 'POST', body: { csv: csvText, file_name: fileName, idem_key: idemKey } });
              toast(`أُدخل ${r2.ok} موظف${r2.rejected ? ` ورُفض ${r2.rejected}` : ''} — دفعة #${r2.batch_id}`, 'ok');
              paintBatches(); App.refresh();
            } catch (e2) { toast(e2.message, 'err'); cb.disabled = false; }
          };
        } catch (e2) { $('#imp_preview', wrap).innerHTML = `<div class="badge bad">${esc(e2.message)}</div>`; }
      };
    });
  }

  function empForm(branches, emp) {
    modal(emp ? 'تعديل موظف' : 'موظف جديد', `
      <div class="form-grid">
        <div class="field"><label>الاسم *</label><input id="f_name" value="${esc(emp?.name_ar || '')}"></div>
        <div class="field"><label>الفرع</label><select id="f_branch">${branches.map(b => `<option value="${b.id}" ${emp?.branch_id === b.id ? 'selected' : ''}>${esc(b.name_ar)}</option>`).join('')}</select></div>
        <div class="field"><label>القسم</label><input id="f_dept" value="${esc(emp?.dept || '')}" placeholder="المطبخ / الكاشير / الدليفري"></div>
        <div class="field"><label>الوظيفة</label><input id="f_title" value="${esc(emp?.job_title || '')}"></div>
        <div class="field"><label>الدور في المنظومة</label><select id="f_role">
          ${[['employee', 'موظف'], ['cashier', 'كاشير'], ['kitchen', 'مطبخ'], ['driver', 'طيار'], ['stock_keeper', 'أمين مخزن'], ['hr_manager', 'موارد بشرية'], ['branch_manager', 'مدير فرع'], ['admin', 'إدارة']].map(([v, l]) => `<option value="${v}" ${emp?.platform_role === v ? 'selected' : ''}>${l}</option>`).join('')}
        </select></div>
        <div class="field"><label>الهاتف</label><input id="f_phone" inputmode="tel" value="${esc(emp?.phone || '')}"></div>
        <div class="field"><label>المرتب الأساسي (ج)</label><input id="f_salary" inputmode="decimal" type="number" min="0" value="${emp?.base_salary ?? ''}"></div>
        <div class="field"><label>أجر التأمينات (ج)</label><input id="f_ins" inputmode="decimal" type="number" min="0" value="${emp?.insurance_salary ?? ''}"><div class="hint">الرقم التأميني لا يغادر هذا النظام</div></div>
        <div class="field"><label>تاريخ التعيين</label><input id="f_hire" type="date" value="${esc(emp?.hire_date || '')}"></div>
        <div class="field"><label>يوم الراحة الأسبوعي</label><select id="f_off">
          ${['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'].map((d, i) => `<option value="${i}" ${(emp?.weekly_day_off ?? 5) === i ? 'selected' : ''}>${d}</option>`).join('')}
        </select></div>
        <div class="field"><label>الرقم السري للكشك (4 أرقام)</label><input id="f_pin" inputmode="numeric" pattern="[0-9]*" maxlength="6" placeholder="${emp ? 'اتركه فارغًا للإبقاء' : '1234'}"><div class="hint">للبصمة من شاشة الكشك</div></div>
      </div>
      <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:10px">
        <button class="btn primary" id="saveEmp">${emp ? 'حفظ' : 'إضافة'}</button>
      </div>`, async (wrap) => {
      $('#saveEmp', wrap).onclick = async () => {
        const body = {
          name_ar: $('#f_name', wrap).value.trim(), branch_id: +$('#f_branch', wrap).value,
          dept: $('#f_dept', wrap).value, job_title: $('#f_title', wrap).value,
          platform_role: $('#f_role', wrap).value, phone: $('#f_phone', wrap).value,
          base_salary: +$('#f_salary', wrap).value || 0, insurance_salary: +$('#f_ins', wrap).value || 0,
          hire_date: $('#f_hire', wrap).value, weekly_day_off: +$('#f_off', wrap).value,
        };
        if ($('#f_pin', wrap).value) body.kiosk_pin = $('#f_pin', wrap).value;
        if (!body.name_ar) return toast('اكتب اسم الموظف', 'err');
        try {
          let made = null;
          if (emp) await api('/employees/' + emp.id, { method: 'PATCH', body });
          else made = await api('/employees', { method: 'POST', body });
          toast(made ? `تم الحفظ. رقم البصمة على الجهاز: ${made.enroll_no}` : 'تم الحفظ', 'ok'); wrap.remove(); App.refresh();
        } catch (e) { toast(e.message, 'err'); }
      };
    });
  }

  /* fingerprint enrollment: the number to type on the device, where it is linked, and a field for a code the device gives */
  async function enrollPanel(el, e) {
    let d; try { d = await api('/employees/' + e.id + '/enrollment'); } catch { el.remove(); return; }
    const canEdit = can('devices', 'edit');
    el.innerHTML = `<div class="panel-head"><h2>👆 تسجيل البصمة على الجهاز</h2></div><div class="panel-body">
      <p style="color:var(--muted);font-size:var(--fh-fs-13);line-height:1.9">الخطوات: روح لجهاز البصمة، اختار «مستخدم جديد»، اكتب رقم الموظف <b style="color:var(--ink);font-size:var(--fh-fs-20)">${esc(d.enroll_no)}</b>، وخلّي الموظف يبصم. لو الجهاز بيدّيك كود خاص بيه، اكتبه هنا قدام الجهاز.</p>
      <div class="chips" style="margin:8px 0">${d.linked.length ? d.linked.map(x => `<span class="badge ok">${esc(x.name || x.serial)} · الرقم ${esc(x.enroll_id)}</span>`).join('') : '<span class="badge dim">لسه مش مربوط بأي جهاز</span>'}</div>
      ${canEdit && (d.free.length || d.linked.length) ? `<div class="row" style="gap:8px;flex-wrap:wrap;align-items:center">
        <select id="en_dev">${[...d.linked.map(x => ({ ...x, mine: 1 })), ...d.free].map(x => `<option value="${x.id}">${esc(x.name || x.serial)}</option>`).join('')}</select>
        <input id="en_code" type="number" min="1" placeholder="كود الجهاز (اختياري)" style="width:170px" value="${esc(d.enroll_no)}">
        <button class="btn primary" id="en_go">ربط / تحديث الكود</button></div>` : ''}
      ${!d.free.length && !d.linked.length ? '<div class="hint" style="color:var(--muted);font-size:var(--fh-fs-13)">مفيش جهاز بصمة معتمد في الفرع لسه. اعتمد الجهاز من شاشة الأجهزة.</div>' : ''}</div>`;
    const go = $('#en_go', el); if (go) go.onclick = async () => {
      try { await api('/devices/' + $('#en_dev', el).value + '/employees', { method: 'POST', body: { employee_id: e.id, enroll_id: $('#en_code', el).value } }); toast('تم ربط البصمة', 'ok'); enrollPanel(el, e); }
      catch (x) { toast(x.message, 'err'); }
    };
  }

  /* ---------------- employee profile ---------------- */
  async function renderProfile(c, id) {
    c.innerHTML = `<div class="panel"><div class="panel-body skeleton" style="min-height:300px"></div></div>`;
    const d = await api('/employees/' + id);
    const e = d.employee;
    const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
    const sched = Array.from({ length: 7 }, (_, wd) => d.schedule.find(s => s.weekday === wd));
    c.innerHTML = `
      <div class="panel"><div class="panel-body">
        <div class="profile-head">
          <div class="avatar">${esc(e.name_ar[0])}</div>
          <div style="flex:1">
            <h2>${esc(e.name_ar)} ${e.demo ? '<span class="badge dim">تجريبي</span>' : ''}</h2>
            <div style="color:var(--muted)">${esc(e.code)} · ${esc(e.job_title || '')} · ${esc(e.branch_name || '')}</div>
            <div class="chips" style="margin-top:8px">
              <span class="badge ${e.status === 'active' ? 'ok' : 'bad'}">${e.status === 'active' ? 'شغال' : 'موقوف'}</span>
              <span class="badge info">${fmtMoney(e.base_salary)}</span>
              <span class="badge dim">معين ${esc(e.hire_date || '—')}</span>
              <span class="badge dim">راحة ${DAYS[e.weekly_day_off]}</span>
            </div>
          </div>
          ${can('employees', 'edit') ? '<button class="btn" id="editEmp">✏️ تعديل</button>' : ''}
          ${can('employees', 'delete') && e.status === 'active' ? '<button class="btn danger" id="delEmp">إيقاف</button>' : ''}
        </div>
      </div></div>
      <div class="cards">
        <div class="stat ok"><div class="num">${d.recent.filter(r => ['present', 'late'].includes(r.status)).length}</div><div class="lbl">أيام حضور (آخر 14 يوم)</div></div>
        <div class="stat warn"><div class="num">${d.recent.filter(r => r.status === 'late').length}</div><div class="lbl">مرات تأخير</div></div>
        <div class="stat bad"><div class="num">${d.recent.filter(r => r.status === 'absent').length}</div><div class="lbl">غياب</div></div>
        <div class="stat info"><div class="num">${fmtMin(d.recent.reduce((s, r) => s + r.ot_min, 0))}</div><div class="lbl">أوفر تايم</div></div>
      </div>
      <div class="panel"><div class="panel-head"><h2>📅 وردياته الأسبوعية</h2></div>
        <div style="overflow-x:auto"><table><thead><tr>${DAYS.map(x => `<th>${x}</th>`).join('')}</tr></thead>
        <tbody><tr>${sched.map((s, wd) => `<td>${wd === e.weekly_day_off ? '<span class="badge dim">راحة</span>' : s ? `<span class="shift-chip ${s.start_time >= '15:00' ? 'evening' : ''}">${esc(s.name_ar)}</span>` : '—'}</td>`).join('')}</tr></tbody></table></div>
      </div>
      <div class="panel"><div class="panel-head"><h2>🕒 آخر الحضور</h2></div>
        <div style="overflow-x:auto"><table><thead><tr><th>اليوم</th><th>الحالة</th><th>أول بصمة</th><th>آخر بصمة</th><th>تأخير</th><th>أوفر تايم</th></tr></thead>
        <tbody>${d.recent.map(r => `<tr><td>${r.date}</td><td><span class="badge ${App.STATUS_BADGE[r.status] || 'dim'}">${App.STATUS_AR[r.status]}</span></td>
          <td>${r.first_in ? r.first_in.slice(11, 16) : '—'}</td><td>${r.last_out ? r.last_out.slice(11, 16) : '—'}</td>
          <td>${r.late_min ? fmtMin(r.late_min) : '—'}</td><td>${r.ot_min ? fmtMin(r.ot_min) : '—'}</td></tr>`).join('') || '<tr><td colspan="6" style="text-align:center;color:var(--muted)">لا سجلات بعد</td></tr>'}</tbody></table></div>
      </div>
      <div class="panel"><div class="panel-head"><h2>🌴 الإجازات</h2><div class="spacer"></div>
        ${can('leaves', 'create') ? '<button class="btn small" id="addLeave">＋ طلب إجازة</button>' : ''}</div>
        <div class="panel-body">
          <div class="chips" style="margin-bottom:12px">${d.balances.map(b => `<span class="badge info">${b.type === 'annual' ? 'سنوية' : b.type}: ${b.total - b.used} من ${b.total}</span>`).join('')}</div>
          ${d.leaves.length ? `<table><thead><tr><th>النوع</th><th>من</th><th>إلى</th><th>الحالة</th></tr></thead><tbody>
            ${d.leaves.map(l => `<tr><td>${({ annual: 'سنوية', sick: 'مرضية', unpaid: 'بدون أجر', emergency: 'طارئة' })[l.type] || l.type}</td>
            <td>${l.from_date}</td><td>${l.to_date}</td>
            <td><span class="badge ${l.status === 'approved' ? 'ok' : l.status === 'rejected' ? 'bad' : 'warn'}">${({ approved: 'مقبولة', rejected: 'مرفوضة', pending: 'مستنية' })[l.status]}</span></td></tr>`).join('')}
          </tbody></table>` : '<div class="empty">لا إجازات</div>'}
        </div>
      </div>
      <div class="panel"><div class="panel-head"><h2>💸 السلف</h2><div class="spacer"></div>
        ${can('advances', 'create') ? '<button class="btn small" id="addAdv">＋ سلفة</button>' : ''}</div>
        <div class="panel-body">${d.advances.length ? `<table><thead><tr><th>المبلغ</th><th>التاريخ</th><th>السبب</th><th>الحالة</th></tr></thead><tbody>
          ${d.advances.map(a => `<tr><td>${fmtMoney(a.amount)}</td><td>${a.date}</td><td>${esc(a.reason || '—')}</td>
          <td><span class="badge ${a.status === 'open' ? 'warn' : 'ok'}">${a.status === 'open' ? 'لم تُخصم' : 'خصمت'}</span></td></tr>`).join('')}
        </tbody></table>` : '<div class="empty">لا سلف</div>'}</div>
      </div>
      <div class="panel" id="reqPanel"></div>
      <div class="panel" id="enrollPanel"></div>
      <div class="panel"><div class="panel-head"><h2>🔐 بصمة الموبايل</h2></div>
        <div class="panel-body">
          <p style="color:var(--muted);font-size:var(--fh-fs-13);line-height:1.8">سجّل موبايل الموظف مرة واحدة — بعدها يبصم ببصمة الموبايل نفسها. السيرفر لا يستقبل أي بيانات بيومترية، مفتاح عام فقط.</p>
          <div class="chips" style="margin:10px 0">${d.passkeys.length ? d.passkeys.map(p => `<span class="badge ok">📱 ${esc(p.device_name || 'جهاز')} · ${esc(p.created_at.slice(0, 10))}</span>`).join('') : '<span class="badge dim">لا أجهزة مسجلة</span>'}</div>
          ${state.me.employee && state.me.employee.id === e.id ? '<button class="btn" id="regKey">📱 سجّل هذا الموبايل</button>' : '<div class="hint" style="color:var(--muted);font-size:var(--fh-fs-13)">التسجيل يتم من حساب الموظف نفسه على موبايله</div>'}
        </div>
      </div>`;
    if (App.reqPanel && $('#reqPanel', c)) App.reqPanel($('#reqPanel', c), e.id);
    if ($('#enrollPanel', c) && can('devices', 'view')) enrollPanel($('#enrollPanel', c), e);
    const branches = (await api('/branches')).branches;
    const eb = $('#editEmp', c); if (eb) eb.onclick = () => empForm(branches, e);
    const db2 = $('#delEmp', c); if (db2) db2.onclick = async () => {
      if (await confirmDlg('إيقاف موظف', `سيتم إيقاف ${e.name_ar} — لن يستطيع البصمة أو الدخول. سجلاته محفوظة.`)) {
        await api('/employees/' + e.id, { method: 'DELETE' }); toast('تم الإيقاف', 'ok'); go('employees');
      }
    };
    const al = $('#addLeave', c); if (al) al.onclick = () => leaveForm(e.id);
    const aa = $('#addAdv', c); if (aa) aa.onclick = () => advanceForm(e.id);
    const rk = $('#regKey', c);
    if (rk) rk.onclick = async () => {
      if (window.__noWebAuthnLib || !window.SimpleWebAuthnBrowser) return toast('مكتبة البصمة غير متاحة', 'err');
      try {
        const opts = await api('/webauthn/register/options', { method: 'POST' });
        const resp = await SimpleWebAuthnBrowser.startRegistration({ optionsJSON: opts });
        await api('/webauthn/register/verify', { method: 'POST', body: { ...resp, deviceName: /iphone/i.test(navigator.userAgent) ? 'آيفون' : /android/i.test(navigator.userAgent) ? 'أندرويد' : 'جهاز' } });
        toast('تم تسجيل بصمة الموبايل', 'ok'); App.refresh();
      } catch (err) { toast(err.name === 'NotAllowedError' ? 'اتلغى التسجيل' : err.message, 'err'); }
    };
  }

  function leaveForm(employeeId) {
    modal('طلب إجازة', `
      <div class="field"><label>النوع</label><select id="lv_type">
        <option value="annual">سنوية</option><option value="sick">مرضية</option><option value="emergency">طارئة</option><option value="unpaid">بدون أجر</option>
      </select></div>
      <div class="form-grid">
        <div class="field"><label>من</label><input id="lv_from" type="date" required></div>
        <div class="field"><label>إلى</label><input id="lv_to" type="date" required></div>
      </div>
      <div class="field"><label>السبب</label><input id="lv_reason"></div>
      <div style="display:flex;justify-content:flex-end"><button class="btn primary" id="lvSave">إرسال الطلب</button></div>`, (wrap) => {
      $('#lvSave', wrap).onclick = async () => {
        try {
          await api('/leaves', { method: 'POST', body: { employee_id: employeeId, type: $('#lv_type', wrap).value, from_date: $('#lv_from', wrap).value, to_date: $('#lv_to', wrap).value, reason: $('#lv_reason', wrap).value } });
          toast('تم إرسال الطلب', 'ok'); wrap.remove(); App.refresh();
        } catch (e) { toast(e.message, 'err'); }
      };
    });
  }
  function advanceForm(employeeId) {
    modal('سلفة جديدة', `
      <div class="field"><label>المبلغ (ج)</label><input id="ad_amount" type="number" inputmode="decimal" min="1"></div>
      <div class="field"><label>السبب</label><input id="ad_reason"></div>
      <div class="hint" style="color:var(--muted);font-size:var(--fh-fs-13);margin-bottom:12px">ستُخصم كاملة من أول كشف مرتب قادم</div>
      <div style="display:flex;justify-content:flex-end"><button class="btn primary" id="adSave">حفظ</button></div>`, (wrap) => {
      $('#adSave', wrap).onclick = async () => {
        try {
          await api('/advances', { method: 'POST', body: { employee_id: employeeId, amount: +$('#ad_amount', wrap).value, reason: $('#ad_reason', wrap).value } });
          toast('تم الحفظ', 'ok'); wrap.remove(); App.refresh();
        } catch (e) { toast(e.message, 'err'); }
      };
    });
  }

  /* ---------------- users ---------------- */
  App.state.screens.users = {
    async render(c) {
      const d = await api('/users');
      const brAll = (await api('/branches')).branches;
      const myIds = ((state.me || {}).branches || []).map(b => b.id);
      const branches = myIds.length ? brAll.filter(b => myIds.includes(b.id)) : brAll;
      c.innerHTML = `
        <div class="panel"><div class="panel-head"><h2>🔑 المستخدمون</h2><div class="spacer"></div>
          ${can('users', 'create') ? '<button class="btn primary" id="addUser">＋ مستخدم جديد</button>' : ''}</div>
          <div style="overflow-x:auto"><table><thead><tr>
            <th>المستخدم</th><th>الاسم</th><th>الدور</th><th>الفرع</th><th>الموظف المرتبط</th><th>آخر دخول</th><th>الحالة</th><th></th>
          </tr></thead><tbody>
          ${d.users.map(u => `<tr>
            <td><code>${esc(u.username)}</code>${u.demo ? ' <span class="badge dim">تجريبي</span>' : ''}</td>
            <td>${esc(u.display_name)}</td>
            <td><span class="badge info">${({ owner: 'مالك', admin: 'إدارة', general_manager: 'الإدارة العليا', hr_manager: 'موارد بشرية', branch_manager: 'مدير فرع', employee: 'موظف' })[u.role] || u.role}</span></td>
            <td>${esc(u.branch_name || 'كل الفروع')}</td>
            <td>${esc(u.employee_name || '—')}</td>
            <td>${u.last_login ? u.last_login.slice(0, 10) : '—'}</td>
            <td>${u.active ? '<span class="badge ok">نشط</span>' : '<span class="badge bad">موقوف</span>'}${u.must_change ? ' <span class="badge warn">يجب تغيير السر</span>' : ''}</td>
            <td>${can('users', 'edit') ? `<button class="btn small" data-u="${u.id}">تعديل</button>` : ''}</td>
          </tr>`).join('')}</tbody></table></div>
        </div>`;
      const au = $('#addUser', c); if (au) au.onclick = () => userForm(branches);
      for (const b of c.querySelectorAll('[data-u]')) b.onclick = () => userForm(branches, d.users.find(u => u.id == b.dataset.u));
    },
  };
  function userForm(branches, u) {
    modal(u ? 'تعديل مستخدم' : 'مستخدم جديد', `
      <div class="form-grid">
        ${u ? '' : '<div class="field"><label>اسم المستخدم *</label><input id="u_name" dir="ltr"></div>'}
        <div class="field"><label>الاسم الظاهر</label><input id="u_disp" value="${esc(u?.display_name || '')}"></div>
        <div class="field"><label>الدور</label><select id="u_role">
          ${[['employee', 'موظف'], ['branch_manager', 'مدير فرع'], ['hr_manager', 'موارد بشرية'], ['general_manager', 'الإدارة العليا'], ['admin', 'إدارة'], ['owner', 'مالك']].map(([v, l]) => `<option value="${v}" ${u?.role === v ? 'selected' : ''}>${l}</option>`).join('')}
        </select></div>
        <div class="field full"><label>الفروع المسموح بها</label>
          <div id="u_branches" class="br-chips" role="group" aria-label="الفروع المسموح بها">
            ${branches.map(b => `<button type="button" class="br-chip" data-br-id="${b.id}" aria-pressed="${(u?.branches || []).includes(b.id) ? 'true' : 'false'}">${esc(b.name_ar)}</button>`).join('')}
          </div>
          <div class="hint" id="u_branch_hint">أي دور غير المالك والإدارة لازم يتعيّن على فرع واحد على الأقل.</div></div>
        <div class="field"><label>${u ? 'كلمة سر جديدة (اتركها فارغة للإبقاء)' : 'كلمة سر مؤقتة *'}</label><input id="u_pass" type="text" dir="ltr" minlength="8">
          <div class="hint">${u ? 'سيُطلب منه تغييرها عند الدخول' : 'سيغيّرها عند أول دخول'}</div></div>
        ${u ? `<div class="field"><label>الحالة</label><select id="u_active"><option value="1" ${u.active ? 'selected' : ''}>نشط</option><option value="0" ${!u.active ? 'selected' : ''}>موقوف</option></select></div>` : ''}
      </div>
      <div style="display:flex;justify-content:flex-end"><button class="btn primary" id="uSave">حفظ</button></div>`, (wrap) => {
      const roleSel = $('#u_role', wrap), boxes = [...wrap.querySelectorAll('#u_branches .br-chip')];
      for (const chip of boxes) chip.onclick = () => { if (!chip.disabled) chip.setAttribute('aria-pressed', chip.getAttribute('aria-pressed') === 'true' ? 'false' : 'true'); };
      const syncRole = () => { // the owner and admin roles are never branch-bound
        const open = !['owner', 'admin'].includes(roleSel.value);
        for (const cb of boxes) { cb.disabled = !open; if (!open) cb.setAttribute('aria-pressed', 'false'); }
        $('#u_branch_hint', wrap).textContent = open ? 'أي دور غير المالك والإدارة لازم يتعيّن على فرع واحد على الأقل.' : 'المالك والإدارة بيشوفوا كل الفروع تلقائيًا.';
      };
      roleSel.onchange = syncRole; syncRole();
      $('#uSave', wrap).onclick = async () => {
        try {
          const role = roleSel.value, picked = boxes.filter(cb => cb.getAttribute('aria-pressed') === 'true').map(cb => +cb.dataset.brId);
          if (!['owner', 'admin'].includes(role) && !picked.length) { toast('اختار فرع واحد على الأقل للدور ده', 'err'); return; }
          if (u) {
            const body = { display_name: $('#u_disp', wrap).value, role, branches: ['owner', 'admin'].includes(role) ? [] : picked, active: +($('#u_active', wrap)?.value ?? 1) };
            if ($('#u_pass', wrap).value) body.reset_password = $('#u_pass', wrap).value;
            await api('/users/' + u.id, { method: 'PATCH', body });
          } else {
            await api('/users', { method: 'POST', body: { username: $('#u_name', wrap).value, display_name: $('#u_disp', wrap).value, role, branches: ['owner', 'admin'].includes(role) ? [] : picked, password: $('#u_pass', wrap).value } });
          }
          toast('تم الحفظ', 'ok'); wrap.remove(); App.refresh();
        } catch (e) { toast(e.message, 'err'); }
      };
    });
  }

  /* ---------------- roles matrix ---------------- */
  App.state.screens.roles = {
    async render(c) {
      const d = await api('/roles');
      const roles = ['owner', 'admin', 'general_manager', 'hr_manager', 'branch_manager', 'employee'];
      const roleAr = { owner: 'المالك', admin: 'الإدارة', general_manager: 'الإدارة العليا', hr_manager: 'الموارد البشرية', branch_manager: 'مدير الفرع', employee: 'الموظف' };
      const perms = {};
      for (const p of d.permissions) { perms[p.role] = perms[p.role] || {}; perms[p.role][p.feature + ':' + p.action] = !!p.allowed; }
      const editable = can('roles', 'edit');
      c.innerHTML = `
        <div class="panel"><div class="panel-head"><h2>🛡️ الصلاحيات لكل دور</h2><div class="spacer"></div>
          ${editable ? '<button class="btn primary" id="saveRoles">حفظ التغييرات</button>' : '<span class="badge dim">عرض فقط</span>'}</div>
          <div class="panel-body" style="overflow-x:auto">
          <p style="color:var(--muted);font-size:var(--fh-fs-13);margin-bottom:12px">كل شاشة × كل إجراء. صلاحيات المالك كاملة دائمًا ولا تتغير. استثناء مكتوب: «الإدارة العليا» تقدر تغيّر مفتاح «تناسب الأساس للشهر الجزئي» فقط (من شاشة كشوف المرتبات) من غير صلاحية «الإعدادات» الكاملة.</p>
          <table><thead><tr><th>الشاشة</th><th>الإجراء</th>${roles.map(r => `<th>${roleAr[r]}</th>`).join('')}</tr></thead>
          <tbody>${d.features.map(([f, fl]) => d.actions.filter(([a]) => roles.some(r => perms[r]?.[f + ':' + a]) || ['view', 'create', 'edit', 'delete', 'export', 'approve', 'use'].includes(a)).map(([a, al], i) => `
            <tr>${i === 0 ? `<td rowspan="${d.actions.length}"><b>${fl}</b></td>` : ''}<td>${al}</td>
            ${roles.map(r => `<td>${r === 'owner' ? '✅' : `<input type="checkbox" data-role="${r}" data-f="${f}" data-a="${a}" ${perms[r]?.[f + ':' + a] ? 'checked' : ''} ${editable ? '' : 'disabled'}>`}</td>`).join('')}
            </tr>`).join('')).join('')}</tbody></table>
          </div>
        </div>`;
      const sv = $('#saveRoles', c);
      if (sv) sv.onclick = async () => {
        const byRole = {};
        for (const cb of c.querySelectorAll('input[type=checkbox]'))
          (byRole[cb.dataset.role] = byRole[cb.dataset.role] || []).push({ feature: cb.dataset.f, action: cb.dataset.a, allowed: cb.checked });
        try {
          let confirmed = false;
          for (const [role, cells] of Object.entries(byRole)) {
            try { await api('/roles/' + role, { method: 'PUT', body: { cells, confirm: confirmed || undefined } }); }
            catch (e) {
              if (e.data && e.data.error === 'confirm_required') {
                if (!window.confirm('⚠️ ' + e.data.message)) { toast('اتلغى الحفظ', 'err'); return; }
                confirmed = true; await api('/roles/' + role, { method: 'PUT', body: { cells, confirm: true } });
              } else throw e;
            }
          }
          toast('تم حفظ الصلاحيات', 'ok');
        } catch (e) { toast(e.message, 'err'); }
      };
    },
  };

  /* ---------------- audit ---------------- */
  App.state.screens.audit = {
    async render(c) {
      const d = await api('/audit');
      const AR = { login_success: 'دخول ناجح', login_failed: 'دخول فاشل', employee_created: 'إضافة موظف', employee_updated: 'تعديل موظف', employee_deactivated: 'إيقاف موظف', punch_fix_added: 'تعديل بصمة', punch_voided: 'إلغاء بصمة', kiosk_punch: 'بصمة كشك', payroll_run_built: 'تجهيز مرتب', payroll_finalized: 'اعتماد مرتب', payroll_exported: 'تصدير مرتب', report_exported: 'تصدير تقرير', user_created: 'إضافة مستخدم', user_updated: 'تعديل مستخدم', role_updated: 'تعديل صلاحيات', password_changed: 'تغيير كلمة سر', leave_requested: 'طلب إجازة', leave_approved: 'قبول إجازة', leave_rejected: 'رفض إجازة', advance_created: 'سلفة', adjustment_created: 'حافز/جزاء', device_created: 'إضافة جهاز', device_updated: 'تعديل جهاز', integration_key_created: 'مفتاح ربط', schedule_updated: 'تعديل وردية', shift_created: 'وردية جديدة', branch_created: 'فرع جديد', payroll_settings_updated: 'إعدادات مرتبات' };
      c.innerHTML = `
        <div class="panel"><div class="panel-head"><h2>📜 سجل المراجعة</h2><span class="badge dim">آخر 300 حدث</span></div>
          <div style="overflow-x:auto"><table><thead><tr><th>الوقت</th><th>المستخدم</th><th>الحدث</th><th>التفاصيل</th></tr></thead>
          <tbody>${d.rows.map(r => `<tr><td style="white-space:nowrap">${esc(r.ts)}</td><td>${esc(r.username || '—')}</td>
            <td><span class="badge ${r.action.includes('failed') || r.action.includes('void') ? 'bad' : 'info'}">${AR[r.action] || esc(r.action)}</span></td>
            <td style="color:var(--muted);font-size:var(--fh-fs-13)">${esc(r.entity)} ${esc(r.entity_id)} ${esc(r.details)}</td></tr>`).join('')}</tbody></table></div>
        </div>`;
    },
  };

  /* ---------------- visiting employees (إعارة بين الفروع) ---------------- */
  App.state.screens.loans = {
    async render(c) {
      const d = await api('/loans');
      const branches = (await api('/branches')).branches;
      const mine = d.mine; // branch id of a branch-bound user, else null (management)
      const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
      const st = (l) => l.status === 'cancelled' ? ['dim', 'ملغي'] : l.end_date < today ? ['ok', 'انتهت'] : l.start_date > today ? ['info', 'قادمة'] : ['warn', 'جارية'];
      c.innerHTML = `
        <div class="panel"><div class="panel-head"><h2>🔁 إعارة موظفين بين الفروع</h2><div class="spacer"></div>
          ${can('employees', 'edit') ? '<button class="btn primary" id="addLoan">＋ إعارة / استلام موظف</button>' : ''}</div>
          <div class="scope-line">${App.scopeChip()} <span class="hint" style="white-space:normal">موظف بيروح فرع تاني كام يوم: أيامه هناك بتتحسب في الفرع المستضيف، وبيتضاف له بدل زيارة (اختياري) في مرتبه. أقصى مدة 90 يوم وقابلة للتجديد.</span></div>
          <div style="overflow-x:auto"><table class="cardm"><thead><tr><th>الموظف</th><th>من فرع</th><th>إلى فرع</th><th>من تاريخ</th><th>إلى تاريخ</th><th>أجر يوم الإعارة</th><th>بدل اليوم</th><th>الحالة</th><th></th></tr></thead><tbody>
          ${d.loans.map(l => { const [cls, txt] = st(l); return `<tr><td data-l="الموظف"><div class="emp-cell"><b>${esc(l.name_ar)}</b><small>${esc(l.code)}</small></div></td>
            <td data-l="من فرع">${esc(l.from_name)}</td><td data-l="إلى فرع"><b>${esc(l.to_name)}</b></td><td data-l="من">${l.start_date}</td><td data-l="إلى">${l.end_date}</td>
            <td data-l="أجر يوم الإعارة">${l.day_rate != null ? fmtMoney(l.day_rate) : '<span class="hint">أجره العادي</span>'}${l.status === 'active' && can('employees', 'edit') && (mine === null || l.to_branch_id === mine) ? ` <button class="btn small" data-rate="${l.id}" data-cur="${l.day_rate != null ? l.day_rate : ''}">تحديد الأجر</button>` : ''}</td>
            <td data-l="بدل اليوم">${l.bonus_per_day ? fmtMoney(l.bonus_per_day) : '—'}</td><td data-l="الحالة"><span class="badge ${cls}">${txt}</span></td>
            <td>${l.status === 'active' && can('employees', 'edit') ? `${l.end_date >= today ? `<button class="btn small" data-cancel="${l.id}">إلغاء</button>` : ''} <button class="btn small" data-renew="${l.id}" data-end="${l.end_date}" data-name="${esc(l.name_ar)}">تجديد</button>` : ''}</td></tr>`; }).join('') || '<tr><td colspan="8"><div class="empty"><div class="big">🔁</div>مفيش إعارات حاليًا</div></td></tr>'}
          </tbody></table></div></div>`;
      for (const b of c.querySelectorAll('[data-rate]')) b.onclick = () => modal('أجر يوم الإعارة', `<div class="hint">الفرع المستضيف هو اللي بيحدد أجر اليوم ده. الموظف مش بياخد أجره في فرعه الأصلي عن أيام الإعارة، وبياخد الأجر ده، والفرع المستضيف بيتحمّل التكلفة.</div><div class="field"><label>أجر اليوم (ج)</label><input id="r_rate" type="number" min="1" inputmode="decimal" value="${b.dataset.cur}"></div><button class="btn primary" id="r_save">حفظ</button>`, (w) => {
        $('#r_save', w).onclick = async () => { try { await api(`/loans/${b.dataset.rate}/rate`, { method: 'POST', body: { day_rate: +$('#r_rate', w).value } }); w.remove(); toast('تم الحفظ', 'ok'); App.refresh(); } catch (e) { toast(e.message, 'err'); } };
      });
      for (const b of c.querySelectorAll('[data-renew]')) b.onclick = () => modal('تجديد الإعارة', `<div class="hint">تجديد إعارة <b>${esc(b.dataset.name)}</b> اللي بتنتهي ${b.dataset.end}. التجديد بيمد النهاية (من غير حد أقصى إلا لو الإدارة حطّت حد من الإعدادات)، وبيتحفظ في سجل التدقيق.</div><div class="field"><label>النهاية الجديدة</label><input id="rn_end" type="date" value="${b.dataset.end}"></div><button class="btn primary" id="rn_save">تجديد</button>`, (w) => {
        $('#rn_save', w).onclick = async () => { try { await api(`/loans/${b.dataset.renew}/renew`, { method: 'POST', body: { new_end_date: $('#rn_end', w).value } }); w.remove(); toast('تم تجديد الإعارة', 'ok'); App.refresh(); } catch (e) { toast(e.message, 'err'); } };
      });
      for (const b of c.querySelectorAll('[data-cancel]')) b.onclick = async () => {
        if (!await confirmDlg('إلغاء الإعارة', 'الإعارة هتتلغي وأيام الموظف هترجع على فرعه الأصلي. متأكد؟', 'إلغاء الإعارة')) return;
        try { await api(`/loans/${b.dataset.cancel}/cancel`, { method: 'POST' }); toast('تم الإلغاء', 'ok'); App.refresh(); } catch (e) { toast(e.message, 'err'); }
      };
      const ab = $('#addLoan', c);
      if (ab) ab.onclick = () => modal('إعارة / استلام موظف', `
        <div class="field"><label>كود الموظف (مثال B1-001 أو DEM-0007)</label><div style="display:flex;gap:8px"><input id="l_code" placeholder="B1-001" style="flex:1"><button class="btn" id="l_find">بحث</button></div><div class="hint" id="l_who"></div></div>
        <div class="field" id="l_to_wrap" hidden><label>الفرع اللي هيشتغل فيه</label><select id="l_to"></select></div>
        <div class="field"><label>من تاريخ</label><input id="l_from" type="date" value="${today}"></div>
        <div class="field"><label>إلى تاريخ</label><input id="l_end" type="date" value="${today}"></div>
        <div class="field" id="l_rate_wrap"><label>أجر يوم الإعارة (ج) — الفرع المستضيف بيحدده، لو فاضي يبقى أجره العادي</label><input id="l_rate" type="number" min="0" inputmode="decimal"></div>
        <div class="field"><label>بدل زيارة عن كل يوم عمل (ج) — اختياري</label><input id="l_bonus" type="number" min="0" inputmode="decimal" value="0"></div>
        <div class="field"><label>ملاحظة</label><input id="l_note" maxlength="200"></div>
        <button class="btn primary" id="l_save" disabled>حفظ</button>`, (w) => {
        let emp = null;
        $('#l_find', w).onclick = async () => {
          try {
            emp = (await api('/loans/lookup?code=' + encodeURIComponent($('#l_code', w).value.trim()))).employee;
            const mineEmp = mine ? emp.branch_id === mine : true;
            $('#l_who', w).innerHTML = `<div class="confirm-card">${App.avatar(emp.name_ar).replace('class="avatar"', 'class="avatar big"')}<div class="cc-body"><b>${esc(emp.name_ar)}</b>
              <div class="cc-row"><span>الكود</span><code>${esc(emp.code)}</code></div>
              <div class="cc-row"><span>الوظيفة</span><span>${esc(emp.job_title || '—')}</span></div>
              <div class="cc-row"><span>القسم</span><span>${esc(emp.dept || '—')}</span></div>
              <div class="cc-row"><span>فرعه الأصلي</span><span>${esc(emp.branch_name || '—')}</span></div>
              ${mineEmp ? '' : '<div class="badge info">هيشتغل في فرعك</div>'}</div></div><div class="hint">اتأكد إنه نفس الشخص قبل ما تحفظ.</div>`;
            $('#l_to_wrap', w).hidden = !mineEmp; $('#l_rate_wrap', w).hidden = mineEmp && !!mine;
            $('#l_to', w).innerHTML = branches.filter(b => b.id !== emp.branch_id).map(b => `<option value="${b.id}">${esc(b.name_ar)}</option>`).join('');
            $('#l_save', w).disabled = false;
          } catch (e) { emp = null; $('#l_who', w).textContent = e.message; $('#l_save', w).disabled = true; }
        };
        $('#l_save', w).onclick = async () => {
          try {
            await api('/loans', { method: 'POST', body: { employee_code: emp.code, to_branch_id: +$('#l_to', w).value || undefined, start_date: $('#l_from', w).value, end_date: $('#l_end', w).value, bonus_per_day: +$('#l_bonus', w).value || 0, day_rate: $('#l_rate', w).value ? +$('#l_rate', w).value : undefined, note: $('#l_note', w).value } });
            w.remove(); toast('تم تسجيل الإعارة', 'ok'); App.refresh();
          } catch (e) { toast(e.message, 'err'); }
        };
      });
    },
  };
})();
