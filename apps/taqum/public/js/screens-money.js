'use strict';
/* screens: payroll, advances, devices, reports, settings, integrations */
(() => {
  const { state, api, go, toast, el, esc, fmtMin, fmtMoney, can, modal, confirmDlg } = App;
  const $ = (s, e = document) => e.querySelector(s);
  const thisMonth = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' }).slice(0, 7);

  /* ---------------- payroll ---------------- */
  App.state.screens.payroll = {
    async render(c, param) {
      if (param) return renderRun(c, parseInt(param, 10));
      const d = await api('/payroll/runs');
      /* last 6 months of net payroll as a small local SVG line (needs 2+ monthly runs) */
      const trendRuns = [...d.runs].sort((x, y) => String(x.month).localeCompare(String(y.month))).slice(-6);
      const trend = trendRuns.length < 2 ? '' : (() => {
        const W = 600, H = 130, pad = 26, vals = trendRuns.map(r => Number(r.total_net) || 0), max = Math.max(1, ...vals), lo = Math.min(...vals) * 0.9, span = Math.max(1, max - lo);
        const step = (W - pad * 2) / (trendRuns.length - 1);
        const pts = trendRuns.map((r, i) => [pad + i * step, H - 26 - (((Number(r.total_net) || 0) - lo) / span) * (H - 52)]);
        const line = pts.map((q, i) => (i ? 'L' : 'M') + q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join(' ');
        const area = line + ` L ${pts[pts.length - 1][0].toFixed(1)} ${H - 22} L ${pad} ${H - 22} Z`;
        const dots = pts.map((q, i) => `<circle cx="${q[0].toFixed(1)}" cy="${q[1].toFixed(1)}" r="4" fill="var(--green,#1f7a4d)"><title>${esc(String(trendRuns[i].month))}: ${esc(fmtMoney(trendRuns[i].total_net))}</title></circle><text x="${q[0].toFixed(1)}" y="${H - 6}" font-size="16" text-anchor="middle" fill="currentColor" opacity=".7">${esc(String(trendRuns[i].month).slice(2))}</text>`).join('');
        return `<div class="panel"><div class="panel-head"><h2>📈 صافي المرتبات آخر ${trendRuns.length} شهور</h2></div>
          <div style="padding:6px 18px 14px" dir="ltr"><svg viewBox="0 0 ${W} ${H}" width="100%" style="max-height:170px" role="img" aria-label="صافي المرتبات شهريًا"><path d="${area}" fill="var(--green,#1f7a4d)" opacity=".12"/><path d="${line}" fill="none" stroke="var(--green,#1f7a4d)" stroke-width="2.5" stroke-linejoin="round"/>${dots}</svg></div></div>`;
      })();
      const prorateRoles = ['owner', 'admin', 'hr_manager', 'general_manager'];
      let prorateBox = '';
      if (prorateRoles.includes(state.me.role) || can('settings', 'edit')) {
        const st = await api('/payroll/settings').catch(() => null);
        const row = st && st.settings.find(s => s.key === 'prorate_partial_month');
        if (row) prorateBox = `<div class="panel"><div class="panel-body" style="padding:10px 18px"><label style="display:flex;gap:10px;align-items:center;cursor:pointer"><input type="checkbox" id="prorateSw" ${row.value === '1' ? 'checked' : ''}> <b>تناسب الأساس بأيام الشهر الفعلية</b> <span class="muted" style="font-size:var(--fh-fs-13)">(للموظف اللي اتعين أو انتهت خدمته في نص الشهر: تعيين 25 نوفمبر = 6/30 من الأساس)</span></label></div></div>`;
      }
      c.innerHTML = prorateBox + trend + `
        <div class="panel"><div class="panel-head"><h2>💰 كشوف المرتبات</h2><span class="badge warn">تجهيز فقط — الأرقام القانونية إعدادات قابلة للتعديل</span><div class="spacer"></div>
          ${can('payroll', 'create') ? `<input type="month" lang="ar" id="pm" aria-label="الشهر" value="${thisMonth()}" class="btn small" style="border:1px solid var(--line)">
          <button class="btn primary" id="runBtn">⚙️ جهّز كشف الشهر</button>` : ''}</div>
          <div class="muted" style="padding:10px 18px;font-size:var(--fh-fs-15);line-height:1.7">كشف المرتبات = حساب مرتب كل موظف عن شهر كامل من الحضور الفعلي: الأساسي + الأوفر تايم − خصومات التأخير والغياب − التأمينات والضرائب − السلف. اضغط «عرض الرواتب» لتشوف كل موظف ومرتبه الصافي. ولو الشهر لسه مفيهوش كشف، اضغط «جهّز كشف الشهر».</div>
          <div style="overflow-x:auto"><table><thead><tr><th>الشهر</th><th>الحالة</th><th>عدد الموظفين</th><th>إجمالي الصافي</th><th>أنشأه</th><th></th></tr></thead><tbody>
          ${d.runs.map(r => `<tr><td><b>${r.month}</b></td>
            <td><span class="badge ${r.status === 'final' ? 'ok' : 'warn'}">${r.status === 'final' ? 'معتمد' : 'مسودة'}</span></td>
            <td>${r.employees}</td><td><b>${fmtMoney(r.total_net)}</b></td>
            <td>${esc(r.created_by)}<div class="muted" style="font-size:var(--fh-fs-13)">${esc(r.created_at.slice(0, 10))}</div></td>
            <td><button class="btn small primary" data-run="${r.id}">عرض الرواتب</button></td></tr>`).join('') || '<tr><td colspan="6"><div class="empty"><div class="big">💰</div>لا كشوف بعد — جهّز أول كشف</div></td></tr>'}
          </tbody></table></div>
        </div>`;
      const ps = $('#prorateSw', c);
      if (ps) ps.onchange = async () => { try { await api('/payroll/settings', { method: 'PUT', body: { prorate_partial_month: ps.checked ? '1' : '0' } }); toast(ps.checked ? 'التناسب مفعّل' : 'التناسب مقفول', 'ok'); } catch (e) { ps.checked = !ps.checked; toast((e && e.message) || 'مش مسموح', 'err'); } };
      for (const b of c.querySelectorAll('[data-run]')) b.onclick = () => go('payroll/' + b.dataset.run);
      const rb = $('#runBtn', c);
      if (rb) rb.onclick = async () => {
        rb.disabled = true; rb.textContent = '⏳ بيحسب الحضور والخصومات…';
        try {
          const out = await api('/payroll/run', { method: 'POST', body: { month: $('#pm', c).value } });
          toast(`تم تجهيز كشف ${out.employees} موظف`, 'ok'); go('payroll/' + out.run_id);
        } catch (e) { toast(e.message, 'err'); rb.disabled = false; rb.textContent = '⚙️ جهّز كشف الشهر'; }
      };
    },
  };

  async function renderRun(c, id) {
    const d = await api('/payroll/runs/' + id);
    const { run, items } = d;
    const tot = items.reduce((s, i) => s + i.net, 0);
    c.innerHTML = `
      <div class="panel"><div class="panel-head"><h2>💰 كشف مرتبات ${run.month}</h2>
        <span class="badge ${run.status === 'final' ? 'ok' : 'warn'}">${run.status === 'final' ? 'معتمد' : 'مسودة'}</span>
        <span class="badge warn">تجهيز فقط — راجع المحاسب/المحامي قبل الصرف الفعلي</span><div class="spacer"></div>
        ${can('payroll', 'export') ? `<a class="btn" href="/api/payroll/runs/${id}/csv" download>⬇️ تصدير الكشف</a>` : ''}
        <button class="btn no-print" onclick="window.print()">🖨️ طباعة</button>
        ${can('payroll', 'approve') && run.status === 'draft' ? '<button class="btn primary" id="finalize">✅ اعتماد</button>' : ''}
      </div>
      <div class="cards" style="padding:14px 18px 0">
        <div class="stat"><div class="si">👥</div><div class="num">${items.length}</div><div class="lbl">موظف</div></div>
        <div class="stat ok"><div class="si">💰</div><div class="num">${fmtMoney(tot)}</div><div class="lbl">إجمالي الصافي</div></div>
        <div class="stat warn"><div class="si">⚠️</div><div class="num">${fmtMoney(items.reduce((s, i) => s + i.late_deduct + i.absence_deduct, 0))}</div><div class="lbl">إجمالي الخصومات</div></div>
        <div class="stat info"><div class="si">🕒</div><div class="num">${fmtMoney(items.reduce((s, i) => s + i.ot_pay, 0))}</div><div class="lbl">إجمالي الأوفر تايم</div></div>
      </div>
      <div class="scope-line">${App.scopeChip()} <span class="hint">اضغط على أي موظف تشوف تفاصيل مرتبه.</span></div>
      <div style="overflow-x:auto"><table class="cardm run-table"><thead><tr>
        <th>الموظف</th><th>الحضور</th><th>الأساسي</th><th class="pos">إضافات (+)</th><th class="neg">خصومات (−)</th><th>الصافي</th><th class="no-print"></th>
      </tr></thead><tbody>
      ${items.map(i => { let det = {}; try { det = JSON.parse(i.details || '{}'); } catch { /* keep empty */ }
        const ot = det.ot, neg = det.negative_net_clamped, loan = det.loan;
        const adds = i.ot_pay + i.bonuses, cuts = i.late_deduct + i.absence_deduct + i.penalties + i.insurance_emp + i.tax + i.advances;
        const row = (label, val, cls, note) => val || val === 0 && cls === 'keep' ? `<div class="dg-item ${cls || ''}"><span>${label}</span><b>${fmtMoney(val)}</b>${note ? `<small>${note}</small>` : ''}</div>` : '';
        const otNote = ot && (ot.day_min + ot.night_min + ot.rest_min + ot.holiday_min) > 0
          ? [ot.day_min ? `نهاري ${fmtMin(ot.day_min)} × ${ot.mults.day}` : '', ot.night_min ? `ليلي ${fmtMin(ot.night_min)} × ${ot.mults.night}` : '', ot.rest_min ? `راحة ${fmtMin(ot.rest_min)} × ${ot.mults.rest}` : '', ot.holiday_min ? `عطلة ${fmtMin(ot.holiday_min)} × ${ot.mults.holiday}` : ''].filter(Boolean).join(' · ') : '';
        return `<tr class="run-row" data-toggle="${i.id}">
        <td data-l="الموظف"><div class="emp-line">${App.avatar(i.name)}<div class="emp-cell"><b>${esc(i.name)}</b><small>${esc(i.code)} · ${esc(i.branch)}${loan ? ` <span class="badge info">زائر ${loan.days} يوم</span>` : ''}</small></div></div></td>
        <td data-l="الحضور"><span class="att"><b>${i.days_worked}</b> يوم${i.absent_days ? ` <span class="badge bad">${i.absent_days} غياب</span>` : ''}${i.late_min ? ` <span class="badge warn">تأخير ${fmtMin(i.late_min)}</span>` : ''}</span></td>
        <td data-l="الأساسي">${fmtMoney(i.base)}</td>
        <td data-l="إضافات (+)" class="pos">${adds ? '+ ' + fmtMoney(adds) : '—'}</td>
        <td data-l="خصومات (−)" class="neg">${cuts ? '− ' + fmtMoney(cuts) : '—'}</td>
        <td data-l="الصافي"><span class="net">${fmtMoney(i.net)}</span>${neg != null ? ` <span class="badge bad" title="الصافي قبل التصفير">صافي سالب (${fmtMoney(neg)})</span>` : ''}</td>
        <td class="no-print row-tools"><span class="chev" aria-hidden="true">▾</span> <a class="btn small" href="/payslip/${i.id}/print" target="_blank" rel="noopener" title="طباعة قسيمة" onclick="event.stopPropagation()">🖨️</a></td>
      </tr>
      <tr class="run-detail" id="rd-${i.id}" hidden><td colspan="7"><div class="detail-grid">
        <div class="dg-col"><h4>الإضافات</h4>
          ${row('الأوفر تايم', i.ot_pay, 'pos', otNote)}${row('حوافز', i.bonuses - (loan ? loan.bonus : 0), 'pos')}${row('بدل زيارة لفرع آخر', loan ? loan.bonus : 0, 'pos', loan ? loan.days + ' يوم' : '')}
          ${!adds ? '<div class="dg-item dim">لا إضافات</div>' : ''}</div>
        <div class="dg-col"><h4>الخصومات</h4>
          ${row('تأخير', i.late_deduct, 'neg', i.late_min ? fmtMin(i.late_min) : '')}${row('غياب / إجازة بدون مرتب', i.absence_deduct, 'neg', (i.absent_days + i.unpaid_days) + ' يوم')}${row('جزاءات', i.penalties, 'neg')}
          ${row('تأمينات', i.insurance_emp, 'neg')}${row('ضرائب', i.tax, 'neg')}${row('أقساط سلف', i.advances, 'neg')}
          ${!cuts ? '<div class="dg-item dim">لا خصومات</div>' : ''}</div>
        <div class="dg-col sum"><h4>الخلاصة</h4>
          <div class="dg-item"><span>الأساسي</span><b>${fmtMoney(i.base)}</b></div>
          <div class="dg-item pos"><span>+ إضافات</span><b>${fmtMoney(adds)}</b></div>
          <div class="dg-item neg"><span>− خصومات</span><b>${fmtMoney(cuts)}</b></div>
          <div class="dg-item total"><span>الصافي</span><b>${fmtMoney(i.net)}</b></div></div>
      </div></td></tr>`; }).join('')}</tbody></table></div></div>`;
    for (const tr of c.querySelectorAll('tr.run-row')) tr.onclick = () => {
      const d = c.querySelector('#rd-' + tr.dataset.toggle); d.hidden = !d.hidden; tr.classList.toggle('open', !d.hidden);
    };
    const f = $('#finalize', c);
    if (f) f.onclick = async () => {
      if (await confirmDlg('اعتماد الكشف', `سيتم اعتماد كشف ${run.month} وخصم السلف المفتوحة وإرسال تكلفة العمالة لتطبيق التكاليف. لا يمكن التعديل بعد الاعتماد.\n\nهيتم قفل البصمة من أول الشهر لحد النهارده (${new Date().toLocaleDateString('ar-EG-u-nu-latn')}) — أي بصمة بعد النهارده هتشتغل عادي.`, 'اعتماد')) {
        await api(`/payroll/runs/${id}/finalize`, { method: 'POST' });
        toast('تم الاعتماد وأُرسلت تكلفة العمالة', 'ok'); App.refresh();
      }
    };
  }

  /* ---------------- advances ---------------- */
  /* loan detail: balance, plan, month-by-month schedule (HR can change any month), history, early payoff */
  async function advDetail(id) {
    const d = await api('/advances/' + id); const a = d.advance; const canEdit = can('advances', 'edit') && a.status === 'open';
    const pct = a.amount > 0 ? Math.round(a.paid / a.amount * 100) : 0;
    modal('سلفة ' + esc(a.name_ar), `
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:10px;text-align:center">
        <div class="panel" style="padding:8px"><div class="hint">المبلغ</div><b>${fmtMoney(a.amount)}</b></div>
        <div class="panel" style="padding:8px"><div class="hint">اتسدد</div><b style="color:var(--ok,#0F4A32)">${fmtMoney(a.paid)}</b></div>
        <div class="panel" style="padding:8px"><div class="hint">المتبقي</div><b style="color:#a33">${fmtMoney(a.remaining)}</b></div></div>
      <div style="height:8px;background:#e8e2d3;border-radius:var(--fh-r-btn);overflow:hidden;margin-bottom:10px"><div style="height:100%;width:${pct}%;background:#0F4A32"></div></div>
      <div class="hint" style="margin-bottom:8px">القسط الافتراضي ${a.installment > 0 ? fmtMoney(a.installment) + ' في الشهر' : 'كامل مرة واحدة'}${a.months ? ' · ' + a.months + ' شهر' : ''} · ${esc(a.reason || '')}</div>
      ${a.status === 'open' ? `<h3 style="margin:8px 0">الأقساط الجاية</h3>
      <table class="cardm"><thead><tr><th>الشهر</th><th>اللي هيتخصم (ج)</th><th></th></tr></thead><tbody>
      ${d.schedule.rows.map(r => `<tr><td>${r.month}</td><td>${canEdit ? `<input type="number" inputmode="decimal" min="0" data-m="${r.month}" value="${r.amount}" style="width:110px">` : fmtMoney(r.amount)}</td><td>${r.override ? '<span class="badge warn">عدّلته الموارد البشرية</span>' : ''}</td></tr>`).join('')}
      </tbody></table>
      ${canEdit ? '<div class="hint">غيّر رقم أي شهر واضغط حفظ. اكتب 0 عشان الشهر ده ميتخصمش فيه حاجة. الباقي بيتوزع بالقسط الافتراضي.</div><div style="margin:8px 0"><button class="btn" id="advSave">حفظ الأقساط</button></div>' : ''}` : '<div class="empty">السلفة دي اتسددت بالكامل</div>'}
      <h3 style="margin:10px 0 6px">اللي اتسدد</h3>
      <table class="cardm"><thead><tr><th>التاريخ</th><th>المبلغ</th><th>الطريقة</th></tr></thead><tbody>
      ${d.payments.map(p => `<tr><td>${p.date}</td><td>${fmtMoney(p.amount)}</td><td>${p.kind === 'payroll' ? 'خصم من مرتب ' + (p.month || '') : 'سداد نقدي'}</td></tr>`).join('') || '<tr><td colspan="3"><div class="empty">لسه مفيش سداد</div></td></tr>'}
      </tbody></table>
      ${canEdit ? `<div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap;align-items:center"><input id="po_amt" type="number" inputmode="decimal" min="1" placeholder="مبلغ السداد (ج)" style="width:150px"><button class="btn" id="poPart">سداد جزء نقدًا</button><button class="btn primary" id="poAll">سداد الباقي كله (${fmtMoney(a.remaining)})</button></div>` : ''}`, (wrap) => {
      const done = (m) => { toast(m, 'ok'); wrap.remove(); App.refresh(); };
      const sv = $('#advSave', wrap); if (sv) sv.onclick = async () => {
        try {
          for (const inp of wrap.querySelectorAll('[data-m]')) {
            const row = d.schedule.rows.find(r => r.month === inp.dataset.m);
            if (row && Number(inp.value) !== row.amount) await api(`/advances/${id}/override`, { method: 'POST', body: { month: inp.dataset.m, amount: Number(inp.value) } });
          }
          done('تم حفظ الأقساط');
        } catch (e) { toast(e.message, 'err'); }
      };
      const po = (body) => async () => { try { const x = await api(`/advances/${id}/payoff`, { method: 'POST', body }); done(x.closed ? 'السلفة اتسددت بالكامل' : 'تم تسجيل السداد'); } catch (e) { toast(e.message, 'err'); } };
      const pa = $('#poAll', wrap); if (pa) pa.onclick = () => { if (confirm('تسجيل سداد الباقي كله نقدًا؟')) po({ all: true })(); };
      const pp = $('#poPart', wrap); if (pp) pp.onclick = () => po({ amount: +$('#po_amt', wrap).value })();
    });
  }
  App.state.screens.advances = {
    async render(c) {
      const d = await api('/advances');
      const emps = can('advances', 'create') ? (await api('/employees')).employees : [];
      c.innerHTML = `
        <div class="panel"><div class="panel-head"><h2>💸 السلف</h2><span class="badge warn">${d.advances.filter(a => a.status === 'open').length} لم تُخصم</span><div class="spacer"></div>
          ${can('advances', 'create') ? '<button class="btn primary" id="addAdv">＋ سلفة</button>' : ''}</div>
          <div style="overflow-x:auto"><table class="cardm"><thead><tr><th>الموظف</th><th>المبلغ</th><th>القسط الشهري</th><th>المتبقي</th><th>التاريخ</th><th>السبب</th><th>الحالة</th><th></th></tr></thead><tbody>
          ${d.advances.map(a => `<tr><td><b>${esc(a.name_ar)}</b></td><td>${fmtMoney(a.amount)}</td>
            <td>${a.installment > 0 ? fmtMoney(a.installment) : '<span style="color:var(--muted)">كامل مرة واحدة</span>'}</td>
            <td>${fmtMoney(a.remaining != null ? a.remaining : a.amount)}</td>
            <td>${a.date}</td><td>${esc(a.reason || '—')}</td>
            <td><span class="badge ${a.status === 'open' ? 'warn' : 'ok'}">${a.status === 'open' ? (a.installment > 0 ? 'يُخصم أقساط' : 'لم تُخصم') : 'سُدّدت'}</span></td>
            <td><button class="btn small" data-adv="${a.id}">تفاصيل</button></td></tr>`).join('') || '<tr><td colspan="8"><div class="empty">لا سلف</div></td></tr>'}
          </tbody></table></div></div>
        <div class="panel"><div class="panel-head"><h2>🎁 الحوافز والجزاءات</h2><div class="spacer"></div>
          ${can('advances', 'create') ? '<button class="btn" id="addAdj">＋ حافز / جزاء</button>' : ''}</div>
          <div style="overflow-x:auto"><table class="cardm"><thead><tr><th>الموظف</th><th>النوع</th><th>المبلغ</th><th>الشهر</th><th>السبب</th></tr></thead><tbody>
          ${d.adjustments.map(a => `<tr><td><b>${esc(a.name_ar)}</b></td>
            <td><span class="badge ${a.kind === 'bonus' ? 'ok' : 'bad'}">${a.kind === 'bonus' ? 'حافز' : 'جزاء'}</span></td>
            <td>${fmtMoney(a.amount)}</td><td>${a.month}</td><td>${esc(a.reason || '—')}</td></tr>`).join('') || '<tr><td colspan="5"><div class="empty">لا حوافز أو جزاءات</div></td></tr>'}
          </tbody></table></div></div>`;
      const mk = (kindFixed) => modal(kindFixed ? (kindFixed === 'bonus' ? 'حافز' : 'جزاء') : 'سلفة', `
        <div class="field"><label>الموظف</label><select id="x_emp">${emps.map(e => `<option value="${e.id}">${esc(e.name_ar)} (${esc(e.code)})</option>`).join('')}</select></div>
        ${kindFixed ? `<div class="field"><label>النوع</label><select id="x_kind"><option value="bonus">حافز</option><option value="penalty">جزاء</option></select></div>` : ''}
        <div class="field"><label>المبلغ (ج)</label><input id="x_amount" type="number" inputmode="decimal" min="1"></div>
        ${kindFixed ? '' : '<div class="field"><label>عدد الشهور</label><input id="x_months" type="number" inputmode="numeric" min="1" max="120"><div class="hint">اكتب عدد الشهور والقسط يتحسب لوحده، أو اكتب القسط بنفسك تحت. مثال: 2000 على شهرين = 1000 كل شهر.</div></div><div class="field"><label>القسط الشهري (ج) — اتركه فاضيًا لو كتبت عدد الشهور</label><input id="x_inst" type="number" inputmode="decimal" min="0"></div>'}
        <div class="field"><label>السبب</label><input id="x_reason"></div>
        <div style="display:flex;justify-content:flex-end"><button class="btn primary" id="xGo">حفظ</button></div>`, (wrap) => {
        $('#xGo', wrap).onclick = async () => {
          try {
            if (kindFixed) await api('/adjustments', { method: 'POST', body: { employee_id: +$('#x_emp', wrap).value, kind: $('#x_kind', wrap).value, amount: +$('#x_amount', wrap).value, reason: $('#x_reason', wrap).value } });
            else await api('/advances', { method: 'POST', body: { employee_id: +$('#x_emp', wrap).value, amount: +$('#x_amount', wrap).value, reason: $('#x_reason', wrap).value, installment: +($('#x_inst', wrap)?.value || 0), months: $('#x_months', wrap)?.value ? +$('#x_months', wrap).value : undefined } });
            toast('تم الحفظ', 'ok'); wrap.remove(); App.refresh();
          } catch (e) { toast(e.message, 'err'); }
        };
      });
      c.querySelectorAll('[data-adv]').forEach(btn => btn.onclick = () => advDetail(+btn.dataset.adv));
      const aa = $('#addAdv', c); if (aa) aa.onclick = () => mk(null);
      const aj = $('#addAdj', c); if (aj) aj.onclick = () => mk('bonus');
    },
  };

  /* ---------------- devices ---------------- */
  /* employees linked to one fingerprint device: add, change the number the device knows, remove, link the whole branch, restrict the device */
  async function devEmployees(id) {
    const d = await api(`/devices/${id}/employees`); const emps = (await api('/employees')).employees.filter(e => !d.device.branch_id || e.branch_id === d.device.branch_id);
    const linked = new Set(d.employees.map(e => e.id));
    modal('موظفين جهاز ' + esc(d.device.name || d.device.serial), `
      <p class="hint" style="margin-bottom:10px">الموظف ممكن يتربط بأكتر من جهاز، وليه رقم على كل جهاز (الرقم اللي سجّل بيه بصمته على الجهاز ده). لو الجهاز مفيهوش حد مربوط بيقبل أي موظف زي الأول.</p>
      <label style="display:flex;gap:8px;align-items:center;margin-bottom:10px"><input type="checkbox" id="dv_restrict" ${d.device.restrict_assigned ? 'checked' : ''}> الجهاز ده يقبل الموظفين المربوطين بس</label>
      <table class="cardm"><thead><tr><th>الموظف</th><th>الرقم على الجهاز</th><th></th></tr></thead><tbody>
      ${d.employees.map(e => `<tr><td>${esc(e.name_ar)} <span class="hint">${esc(e.code)}</span></td><td>${esc(e.enroll_id)}</td><td><button class="btn small danger" data-un="${e.id}">فك الربط</button></td></tr>`).join('') || '<tr><td colspan="3"><div class="empty">لسه مفيش موظفين مربوطين</div></td></tr>'}
      </tbody></table>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;align-items:center">
        <select id="dv_emp" style="min-width:180px">${emps.filter(e => !linked.has(e.id)).map(e => `<option value="${e.id}">${esc(e.name_ar)} (${esc(e.code)})</option>`).join('')}</select>
        <input id="dv_enroll" type="number" min="1" placeholder="الرقم على الجهاز" style="width:140px"><button class="btn primary" id="dvAdd">ربط</button>
        <button class="btn" id="dvBranch">ربط كل موظفي الفرع</button></div>`, (wrap) => {
      const run = async (fn, m) => { try { await fn(); toast(m, 'ok'); wrap.remove(); devEmployees(id); } catch (e) { toast(e.message, 'err'); } };
      $('#dvAdd', wrap).onclick = () => run(() => api(`/devices/${id}/employees`, { method: 'POST', body: { employee_id: +$('#dv_emp', wrap).value, enroll_id: $('#dv_enroll', wrap).value || undefined } }), 'تم الربط');
      $('#dvBranch', wrap).onclick = () => run(() => api(`/devices/${id}/employees/branch`, { method: 'POST' }), 'تم ربط موظفي الفرع');
      $('#dv_restrict', wrap).onchange = (e) => api(`/devices/${id}`, { method: 'PATCH', body: { restrict_assigned: e.target.checked } }).then(() => toast('تم', 'ok')).catch(er => toast(er.message, 'err'));
      wrap.querySelectorAll('[data-un]').forEach(b => b.onclick = () => run(() => api(`/devices/${id}/employees/${b.dataset.un}`, { method: 'DELETE' }), 'تم فك الربط'));
    });
  }
  App.state.screens.devices = {
    async render(c) {
      const d = await api('/devices');
      const branches = (await api('/branches')).branches;
      c.innerHTML = `
        <div class="panel"><div class="panel-head"><h2>🖐️ أجهزة البصمة</h2><div class="spacer"></div>
          ${can('devices', 'create') ? '<button class="btn primary" id="addDev">＋ جهاز</button>' : ''}</div>
          <div class="panel-body">
            <p style="color:var(--muted);font-size:var(--fh-fs-13);line-height:1.8;margin-bottom:14px">
              الأجهزة من نوع ZKTeco بتبعت البصمات لحالها (ADMS Push) على العنوان: <code dir="ltr">/iclock/cdata</code> —
              الجهاز الجديد بيتسجل تلقائيًا لكن <b>موقوف</b> لحد ما تعتمده من هنا. القوالب البيومترية تفضل على الجهاز ولا تصل السيرفر أبدًا.
            </p>
          </div>
          <div style="overflow-x:auto"><table><thead><tr><th>الرقم التسلسلي</th><th>الاسم</th><th>الفرع</th><th>النوع</th><th>البصمات</th><th>الموظفين المربوطين</th><th>آخر ظهور</th><th>الحالة</th><th></th></tr></thead><tbody>
          ${d.devices.map(x => `<tr><td><code dir="ltr">${esc(x.serial)}</code>${x.demo ? ' <span class="badge dim">تجريبي</span>' : ''}</td>
            <td>${esc(x.name || '—')}</td><td>${esc(x.branch_name || '—')}</td>
            <td>${({ zk_adms: 'جهاز بصمة ZK', kiosk: 'تابلت كشك', phone: 'موبايل' })[x.type] || x.type}</td>
            <td>${x.punch_count}</td><td>${x.employee_count ? x.employee_count + (x.restrict_assigned ? ' (المربوطين بس)' : '') : '<span style="color:var(--muted)">الكل</span>'}</td><td>${x.last_seen ? esc(x.last_seen.slice(0, 16)) : 'لم يتصل'}</td>
            <td>${x.active ? '<span class="badge ok">نشط</span>' : '<span class="badge warn">بانتظار الاعتماد</span>'}</td>
            <td>${can('devices', 'edit') ? `<button class="btn small ${x.active ? 'danger' : 'primary'}" data-tog="${x.id}" data-a="${x.active ? 0 : 1}">${x.active ? 'إيقاف' : 'اعتماد'}</button> <button class="btn small" data-link="${x.id}">الموظفين</button>` : ''}</td>
          </tr>`).join('')}</tbody></table></div>
        </div>`;
      for (const b of c.querySelectorAll('[data-tog]')) b.onclick = async () => {
        await api('/devices/' + b.dataset.tog, { method: 'PATCH', body: { active: +b.dataset.a } });
        toast('تم', 'ok'); App.refresh();
      };
      c.querySelectorAll('[data-link]').forEach(b => b.onclick = () => devEmployees(+b.dataset.link));
      const ad = $('#addDev', c);
      if (ad) ad.onclick = () => modal('جهاز جديد', `
        <div class="field"><label>الرقم التسلسلي (SN)</label><input id="dv_sn" dir="ltr" placeholder="ZK-XXXX"></div>
        <div class="field"><label>الاسم</label><input id="dv_name" placeholder="بصمة المدخل"></div>
        <div class="field"><label>الفرع</label><select id="dv_branch">${branches.map(b => `<option value="${b.id}">${esc(b.name_ar)}</option>`).join('')}</select></div>
        <div class="field"><label><input type="checkbox" id="dv_active" checked> معتمد (يُقبل منه بصمات فورًا)</label></div>
        <div style="display:flex;justify-content:flex-end"><button class="btn primary" id="dvGo">حفظ</button></div>`, (wrap) => {
        $('#dvGo', wrap).onclick = async () => {
          try {
            await api('/devices', { method: 'POST', body: { serial: $('#dv_sn', wrap).value.trim(), name: $('#dv_name', wrap).value, branch_id: +$('#dv_branch', wrap).value, active: $('#dv_active', wrap).checked } });
            toast('تم الحفظ', 'ok'); wrap.remove(); App.refresh();
          } catch (e) { toast(e.message, 'err'); }
        };
      });
    },
  };

  /* ---------------- reports ---------------- */
  App.state.screens.reports = {
    async render(c) {
      const month = thisMonth();
      const d = await api('/reports/monthly?month=' + month);
      c.innerHTML = `
        <div class="panel"><div class="panel-head"><h2>📊 تقرير الحضور الشهري</h2><div class="spacer"></div>
          <input type="month" lang="ar" id="rm" aria-label="الشهر" value="${d.month}" class="btn small" style="border:1px solid var(--line)">
          ${can('reports', 'export') ? `<a class="btn" href="/api/reports/monthly/csv?month=${d.month}" download>⬇️ CSV</a>` : ''}
          <button class="btn no-print" onclick="window.print()">🖨️ طباعة</button>
        </div>
        <div style="overflow-x:auto"><table><thead><tr>
          <th>الكود</th><th>الاسم</th><th>الفرع</th><th>حضور</th><th>تأخير (مرات)</th><th>غياب</th><th>إجازات</th><th>راحات</th><th>دقائق تأخير</th><th>أوفر تايم</th><th>ساعات العمل</th>
        </tr></thead><tbody>
        ${d.employees.map(e => `<tr>
          <td><code>${esc(e.code)}</code></td><td><b>${esc(e.name)}</b></td><td>${esc(e.branch || '')}</td>
          <td>${e.present}</td><td>${e.late ? `<span class="badge warn">${e.late}</span>` : 0}</td>
          <td>${e.absent ? `<span class="badge bad">${e.absent}</span>` : 0}</td><td>${e.leave}</td><td>${e.off}</td>
          <td>${fmtMin(e.late_min)}</td><td>${fmtMin(e.ot_min)}</td><td>${Math.round(e.worked_min / 60 * 10) / 10}</td>
        </tr>`).join('')}</tbody></table></div></div>`;
      $('#rm', c).onchange = async (e) => {
        const nd = await api('/reports/monthly?month=' + e.target.value);
        App.state.screens.reports.render.call(null, c); // simplest correct: full re-render
      };
    },
  };

  /* ---------------- settings (payroll legal numbers) ---------------- */
  App.state.screens.settings = {
    async render(c) {
      const d = await api('/payroll/settings');
      const branches = (await api('/branches')).branches;
      const golive = await api('/golive').catch(() => null);
      const demoSt = await api('/system/demo-status').catch(() => null);
      const problems = await api('/problems').catch(() => null);
      const feats = await api('/features').catch(() => null);
      const editable = can('settings', 'edit');
      c.innerHTML = `
        <div class="panel"><div class="panel-head"><h2>⚙️ إعدادات احتساب المرتبات</h2><span class="badge warn">أرقام قانونية قابلة للتعديل، راجع محاسبك</span></div>
          <div class="panel-body" style="color:var(--muted);font-size:var(--fh-fs-13);line-height:1.8">الافتراضيات مستندة لقانون العمل المصري (قانون 14 لسنة 2025) وقواعد التأمينات، لكنها <b>غير موثقة قانونيًا</b>. عدّلها بما يطابق رأي المحاسب والمستشار القانوني قبل استخدامها على بيانات حقيقية. كل تغيير يُسجل في سجل المراجعة.</div></div>
        <div id="sxHost"></div>
        ${editable ? '<div class="sx-bar2"><span class="sx-msg" id="sxMsg">مفيش تعديلات</span><span style="display:flex;gap:8px"><button class="btn" id="sxReset" disabled>تراجع</button><button class="btn primary" id="saveSet" disabled>حفظ</button></span></div>' : ''}
        <div class="panel"><div class="panel-head" style="flex-direction:column;align-items:flex-start;gap:2px"><h2>📍 البصمة والفروع (جيوفنس)</h2><div class="sx-sub">اترك الإحداثيات فاضية لإيقاف النطاق، الكود يكفي. لما النطاق مفعّل الموظف لازم يكون جواه ويجيب GPS الموبايل وإلا البصمة تترفض برسالة توضح المسافة.</div></div>
          <div class="panel-body"><div class="sx-geo">
          ${branches.map(b => `<div class="sx-geo-card" data-geo="${b.id}"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px"><b>${esc(b.name_ar)} <span style="color:var(--muted);font-size:var(--fh-fs-13)">${esc(b.code)}</span></b>${b.lat !== null && b.lat !== undefined ? '<span class="badge ok">مفعّل</span>' : '<span class="badge dim">بدون نطاق</span>'}</div>
            <div class="sx-3">
              <div class="field"><label>خط العرض</label><div class="sx-in"><input dir="ltr" data-lat="${b.id}" value="${b.lat ?? ''}" placeholder="30.7865" ${editable ? '' : 'disabled'}><span class="sx-u">°</span></div></div>
              <div class="field"><label>خط الطول</label><div class="sx-in"><input dir="ltr" data-lon="${b.id}" value="${b.lon ?? ''}" placeholder="31.0004" ${editable ? '' : 'disabled'}><span class="sx-u">°</span></div></div>
              <div class="field"><label>النطاق</label><div class="sx-in"><input dir="ltr" data-rad="${b.id}" value="${b.geofence_radius ?? 150}" ${editable ? '' : 'disabled'}><span class="sx-u">متر</span></div></div>
            </div><div class="err" data-geoerr="${b.id}" style="color:var(--red);font-size:var(--fh-fs-13);min-height:1em"></div>
            ${editable ? `<button class="btn small primary" data-save-branch="${b.id}">حفظ نطاق الفرع</button>` : ''}</div>`).join('')}
          </div></div>
        </div>
        ${state.me.role === 'owner' && demoSt ? `<div class="panel"><div class="panel-head"><h2>🧹 البيانات التجريبية</h2>
          <span class="badge ${demoSt.has_demo ? 'warn' : 'ok'}">${demoSt.has_demo ? 'فيه بيانات تجريبية' : 'نظيف — بيانات حقيقية فقط'}</span></div>
          <div class="panel-body">
            <p style="margin-top:0">النسخة دي جاية ببيانات للتجربة (موظفين وحسابات وبصمات وأجهزة عليها علامة «تجريبي»). لما تجهز تشتغل بجد، امسحها بضغطة واحدة. <b>بيتمسح بس اللي عليه علامة تجريبي</b>، وأي موظف أو حساب أو بصمة حقيقية أضفتها مبتتأثرش. الفروع والورديات والإعدادات بتفضل.</p>
            <div class="cards" style="padding:0 0 12px"><div class="stat"><div class="num">${demoSt.counts.employees}</div><div class="lbl">موظف تجريبي</div></div>
              <div class="stat"><div class="num">${demoSt.counts.users}</div><div class="lbl">حساب تجريبي</div></div>
              <div class="stat"><div class="num">${demoSt.counts.punches}</div><div class="lbl">بصمة تجريبية</div></div>
              <div class="stat ok"><div class="num">${demoSt.real.employees}</div><div class="lbl">موظف حقيقي (مش هيتأثر)</div></div></div>
            ${demoSt.has_demo ? (demoSt.real.users ? `<div class="field"><label>للتأكيد اكتب: <b>${esc(demoSt.phrase)}</b></label><input id="clearPhrase" autocomplete="off"></div>
              <button class="btn" id="clearDemo" style="color:#b4452a;border-color:#b4452a">🧹 مسح البيانات التجريبية</button>
              <div class="hint">العملية بتتسجل في سجل المراجعة ومينفعش ترجع. خد نسخة احتياطية الأول لو عايز.</div>` : '<div class="badge warn">اعمل حساب مالك حقيقي الأول من شاشة المستخدمون، وبعدين ارجع هنا.</div>') : ''}
          </div></div>` : ''}
        <div class="panel"><div class="panel-head"><h2>🚀 قائمة التشغيل الحقيقي</h2>
          ${golive ? `<span class="badge ${golive.done === golive.total ? 'ok' : 'warn'}">${golive.done}/${golive.total} تم</span>` : ''}</div>
          <div class="panel-body">
            <p style="color:var(--muted);font-size:var(--fh-fs-13);margin-top:0">قبل ما النظام يشتغل ببيانات حقيقية لازم كل البنود دي تتعلّم ✅. أي بند يتعلّم باسم المستخدم ووقته.</p>
            ${golive ? golive.items.map(i => `<label style="display:flex;gap:10px;align-items:flex-start;padding:7px 0;border-bottom:1px solid var(--line);cursor:${editable && !i.auto ? 'pointer' : 'default'}">
              <input type="checkbox" data-golive="${esc(i.key)}" ${i.done ? 'checked' : ''} ${editable && !i.auto ? '' : 'disabled'} style="margin-top:3px">
              <span style="${i.done ? 'text-decoration:line-through;color:var(--muted)' : ''}">${esc(i.label_ar)}
                ${i.auto ? `<div class="hint">🔒 بند تلقائي — بيتقفل لوحده${i.demo_rows ? ` (فاضل ${i.demo_rows} صف تجريبي)` : ''}</div>` : ''}
                ${i.done && !i.auto ? `<div class="hint">تم بواسطة ${esc(i.done_by_name || '—')} · ${esc(i.done_at || '')}</div>` : ''}</span>
            </label>`).join('') : '<div class="badge dim">غير متاح</div>'}
          </div>
        </div>
        <div class="panel"><div class="panel-head"><h2>🐞 بلاغات المستخدمين</h2>
          ${problems ? `<span class="badge ${problems.problems.some(p => p.status === 'open') ? 'warn' : 'ok'}">${problems.problems.filter(p => p.status === 'open').length} مفتوح</span>` : ''}</div>
          <div class="panel-body" id="pbList">
            ${problems && problems.problems.length ? problems.problems.map(p => `<div style="border-bottom:1px solid var(--line);padding:8px 0;${p.status === 'closed' ? 'opacity:.55' : ''}">
              <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
                <span class="badge ${{ bug: 'bad', suggestion: 'info', question: 'dim' }[p.severity] || 'dim'}">${({ bug: 'مشكلة', suggestion: 'اقتراح', question: 'سؤال' })[p.severity] || p.severity}</span>
                <b>${esc(p.username)}</b><span style="color:var(--muted);font-size:var(--fh-fs-13)" dir="ltr">${esc(p.screen || '')}</span>
                <span style="color:var(--muted);font-size:var(--fh-fs-13)">${esc(p.created_at)}</span><div class="spacer"></div>
                ${p.status === 'open' && editable ? `<button class="btn small primary" data-close-pb="${p.id}">قفل</button>` : `<span class="badge ok">مقفول</span>`}
              </div>
              <div style="margin-top:4px;font-size:var(--fh-fs-15)">${esc(p.message)}</div>
              ${p.reply ? `<div class="hint">رد: ${esc(p.reply)} — ${esc(p.closed_by_name || '')}</div>` : ''}
            </div>`).join('') : '<div class="empty"><div class="big">🐞</div>لا بلاغات — كل حاجة شغالة</div>'}
          </div>
        </div>
        <div class="panel"><div class="panel-head"><h2>💾 النسخ الاحتياطي والاستعادة</h2></div>
          <div class="panel-body" style="display:flex;flex-direction:column;gap:10px">
            <div><a class="btn" href="/api/backup" download>⬇️ تنزيل نسخة احتياطية كاملة (JSON)</a>
              <div class="hint">تشمل كل الجداول: الموظفين والحضور والمرتبات والإعدادات. حمّلها بشكل دوري.</div></div>
            <div><label class="btn" style="cursor:pointer">⬆️ استعادة من ملف<input id="restoreFile" type="file" accept=".json,application/json" style="display:none"></label>
              <div class="hint">الاستعادة تمسح البيانات الحالية وتستبدلها بمحتوى الملف، وتسجّل خروج كل المستخدمين. لا تستخدمها إلا وأنت متأكد.</div></div>
          </div>
        
        ${feats ? `<div class="panel"><div class="panel-head"><h2>🧩 الميزات <span class="badge">${(() => { const n = feats.features.filter(f => !f.locked).length; return n === 1 ? 'ميزة اختيارية واحدة' : n === 2 ? 'ميزتان اختياريتان' : n + ' ميزات اختيارية'; })()}</span></h2></div>
          <div class="panel-body">
            <div class="hint" style="margin-bottom:10px">الإدارة العليا بس تقدر تقفل أو تفتح أي ميزة، وكل تغيير بيتسجل في سجل المراجعة. لما ميزة تتقفل بتختفي شاشتها ومساراتها بترفض، والبيانات القديمة بتفضل في التقارير.</div>
            ${feats.features.filter(f => !f.locked).map(f => `<div class="frow"><div class="fhead"><b>${esc(f.name_ar)}</b><small class="fdesc">${esc(f.desc_ar)}</small></div><span class="fst"><span class="badge ${f.enabled ? 'ok' : 'dim'}">${f.enabled ? 'شغالة' : 'مقفولة'}</span>${f.can_edit ? `<button class="sw${f.enabled ? ' on' : ''}" role="switch" aria-checked="${f.enabled}" aria-label="${f.enabled ? 'إيقاف' : 'تشغيل'} ${esc(f.name_ar)}" data-fk="${esc(f.key)}" data-on="${f.enabled ? 1 : 0}"><span class="knob"></span></button>` : ''}</span></div>`).join('')}
          </div></div>` : ''}
        </div>`;
      for (const sw of c.querySelectorAll('[data-fk]')) sw.onclick = async () => {
        try { await api('/features', { method: 'POST', body: { key: sw.dataset.fk, enabled: sw.dataset.on !== '1' } }); toast('اتغيرت الميزة', 'ok'); state.me = await api('/auth/me'); App.rebuild(); }
        catch (e) { toast((e && e.message) || 'مش مسموح', 'err'); }
      };
      for (const b of c.querySelectorAll('[data-save-branch]')) b.onclick = async () => {
        const id = b.dataset.saveBranch;
        if (!geoCheck(id)) return;
        const lat = c.querySelector(`[data-lat="${id}"]`).value.trim();
        const lon = c.querySelector(`[data-lon="${id}"]`).value.trim();
        const rad = c.querySelector(`[data-rad="${id}"]`).value.trim();
        try {
          await api(`/branches/${id}`, { method: 'PATCH', body: { lat: lat === '' ? null : +lat, lon: lon === '' ? null : +lon, geofence_radius: +rad || 150 } });
          toast('اتحفظ نطاق الفرع', 'ok'); App.refresh();
        } catch (e) { toast(e.message, 'err'); }
      };
      for (const btn of c.querySelectorAll('[data-close-pb]')) btn.onclick = async () => {
        const reply = prompt('رد اختياري يظهر مع البلاغ:') || '';
        try { await api('/problems/' + btn.dataset.closePb + '/close', { method: 'POST', body: { reply } }); App.refresh(); }
        catch (e) { toast(e.message, 'err'); }
      };
      const cd = $('#clearDemo', c);
      if (cd) cd.onclick = async () => {
        if (!await confirmDlg('مسح البيانات التجريبية', 'هتتمسح كل البيانات اللي عليها علامة تجريبي ومينفعش ترجع. أي بيانات حقيقية مش هتتأثر. متأكد؟', 'امسح')) return;
        try { const out = await api('/system/clear-demo', { method: 'POST', body: { confirm: $('#clearPhrase', c).value } }); toast('تم مسح البيانات التجريبية', 'ok'); App.refresh(); }
        catch (e) { toast(e.message, 'err'); }
      };
      for (const cb of c.querySelectorAll('[data-golive]')) cb.onchange = async () => {
        try { await api('/golive/' + cb.dataset.golive, { method: 'POST', body: { done: cb.checked } }); }
        catch (e) { toast(e.message, 'err'); cb.checked = !cb.checked; return; }
        App.refresh();
      };
      const rf = $('#restoreFile', c);
      if (rf) rf.onchange = async () => {
        const f = rf.files[0]; if (!f) return;
        let pre, parsed;
        try { parsed = JSON.parse(await f.text()); pre = await api('/backup/restore?dry_run=1', { method: 'POST', body: { backup: parsed } }); } catch (e) { toast(e.message, 'err'); rf.value = ''; return; }
        if (pre.older && !await confirmDlg('تحذير: نسخة أقدم', pre.message + ' متأكد إنك عايز ترجّع نسخة أقدم؟ هتتاخد نسخة أمان قبلها.', 'استعادة برضه')) { rf.value = ''; return; }
        if (!await confirmDlg('استعادة نسخة احتياطية', pre.message + ' هيتم مسح كل البيانات الحالية واستبدالها بمحتوى الملف (بعد نسخة أمان)، وهتسجّل خروجك فورًا. متأكد؟', 'استعادة')) { rf.value = ''; return; }
        try {
          const text = await f.text();
          const r2 = await api('/backup/restore' + (pre.older ? '?allow_older=yes' : ''), { method: 'POST', body: { backup: JSON.parse(text) } });
          toast(`تمت الاستعادة (${r2.restored_rows} صف) — سجّل دخولك من جديد`, 'ok');
          setTimeout(() => location.reload(), 1500);
        } catch (e) { toast(e.message, 'err'); rf.value = ''; }
      };
      const sxHost = $('#sxHost', c);
      const sx = SettingsUI.build(sxHost, d.settings, editable, () => {
        const sv = $('#saveSet', c); if (!sv) return;
        const n = Object.keys(sx.changes()).length, bad = sx.invalid();
        sv.disabled = !n || bad; $('#sxReset', c).disabled = !n && !bad;
        const m = $('#sxMsg', c); m.className = 'sx-msg' + (bad ? ' bad' : '');
        m.textContent = bad ? 'فيه خطأ في حقل، صلّحه قبل الحفظ' : n ? `${n} تعديل لسه ما اتحفظش` : 'مفيش تعديلات';
      });
      const sv = $('#saveSet', c);
      if (sv) {
        $('#sxReset', c).onclick = () => App.refresh();
        sv.onclick = async () => {
          const body = sx.changes();
          if (sx.invalid() || !Object.keys(body).length) return;
          try { await api('/payroll/settings', { method: 'PUT', body }); toast('تم حفظ الإعدادات', 'ok'); sx.commit(); App.refresh(); }
          catch (e) { toast(e.message, 'err'); }
        };
      }
      const geoCheck = (id) => {
        const g = (k) => c.querySelector(`[data-${k}="${id}"]`).value.trim();
        const lat = g('lat'), lon = g('lon'), rad = Number(g('rad'));
        let m = '';
        if ((lat === '') !== (lon === '')) m = 'اكتب خط العرض وخط الطول مع بعض أو سيبهم فاضيين';
        else if (lat !== '' && !(Number.isFinite(+lat) && +lat >= -90 && +lat <= 90)) m = 'خط العرض من -90 إلى 90';
        else if (lon !== '' && !(Number.isFinite(+lon) && +lon >= -180 && +lon <= 180)) m = 'خط الطول من -180 إلى 180';
        else if (!Number.isInteger(rad) || rad < 50 || rad > 5000) m = 'النطاق من 50 إلى 5000 متر';
        c.querySelector(`[data-geoerr="${id}"]`).textContent = m;
        const b = c.querySelector(`[data-save-branch="${id}"]`); if (b) b.disabled = !!m;
        return !m;
      };
      for (const card of c.querySelectorAll('[data-geo]')) { card.querySelectorAll('input').forEach(i => i.oninput = () => geoCheck(card.dataset.geo)); geoCheck(card.dataset.geo); }
    },
  };

  /* ---------------- integrations ---------------- */
  const INT_APPS = [['cost', 'التكاليف'], ['owner', 'المالك'], ['cashier', 'الكاشير'], ['warehouse', 'المخزن'], ['accounting', 'المحاسبة'], ['ordering', 'الطلبات']];
  const intApp = (k) => (INT_APPS.find(a => a[0] === k) || [0, k])[1];
  const INT_PATH = { '/api/events/attendance': 'الحضور', '/api/events/labor-cost': 'تكلفة العمالة' };
  const INT_STATUS = { sent: ['أُرسل', 'ok'], failed: ['فشل — بيتحاول', 'bad'], dead: ['مرفوض نهائي', 'bad'], pending: ['ينتظر', 'warn'] };
  App.state.screens.integrations = {
    async render(c) {
      const d = await api('/integrations');
      const canEdit = can('integrations', 'edit');
      const lk = canEdit ? await api('/link/pending').catch(() => null) : null;
      const pend = (lk && lk.pending) || [];
      const total = d.queue.reduce((n, x) => n + (x.c || 0), 0);
      c.innerHTML = `
        <div class="panel int-card" id="linkCodePanel"><div class="panel-head"><h2>🔑 كود الربط</h2><span class="badge ${pend.length ? 'warn' : 'dim'}">${pend.length ? pend.length + ' طلب مستني' : 'مفيش طلبات'}</span></div>
          <div class="panel-body int-intro">
            <p>لو تطبيق تاني طلب يربط نفسه بطاقم، كوده هيظهر هنا. اكتب الكود في شاشة «ربط التطبيقات» في التطبيق اللي طلبه. الكود صلاحيته 10 دقايق ولمرة واحدة.</p>
          </div>
          ${pend.length ? `<table class="cardm int-table"><thead><tr><th>التطبيق</th><th>من</th><th>الكود</th><th></th></tr></thead><tbody>
          ${pend.map(r => `<tr><td><b>${esc(intApp(r.client))}</b></td><td>جهاز على نفس الشبكة</td>
            <td><b dir="ltr" class="int-code">${esc(r.code)}</b></td>
            <td><button class="btn" data-lk="${esc(r.request_id)}">إلغاء</button></td></tr>`).join('')}
          </tbody></table>` : '<div class="panel-body int-empty">مفيش طلبات ربط مستنية دلوقتي.</div>'}
        </div>
        <div class="panel int-card"><div class="panel-head"><h2>🔗 الربط مع التطبيقات</h2><span class="badge dim">نسخة تجريبية</span><div class="spacer"></div>
          ${canEdit ? '<button class="btn primary" id="addLink">➕ إضافة ربط</button>' : ''}</div>
          <div class="panel-body int-intro">
            <p>طاقم هو المصدر الرئيسي للموظفين والحضور والمرتبات. الرواتب والأرقام القومية والبصمات <b>لا تغادر هذا النظام أبدًا</b>.</p>
            <p>الربط مع تطبيق التكاليف: <span class="badge ${d.cost_linked ? 'ok' : 'warn'}">${d.cost_linked ? 'مفعّل ومتأكد' : (d.keys.some(k => k.app === 'cost') ? 'المفاتيح موجودة — الربط لسه ما اتأكدش' : 'مفيش مفاتيح للربط')}</span></p>
          </div>
          <table class="cardm int-table"><thead><tr><th>التطبيق</th><th>الاتجاه</th><th>المفتاح</th><th>الحالة</th><th>تاريخ الإنشاء</th></tr></thead><tbody>
          ${d.keys.map(k => `<tr><td><b>${esc(intApp(k.app))}</b></td>
            <td>${k.direction === 'in' ? 'يقرأ من طاقم' : 'طاقم يرسل له'}</td><td><span class="int-key" aria-label="مفتاح مخفي">••••••</span></td>
            <td>${k.active ? '<span class="badge ok">نشط</span>' : '<span class="badge bad">موقوف</span>'}</td><td class="int-date"><span>${esc(k.created_at.slice(0, 10))}</span></td></tr>`).join('') || '<tr><td colspan="5" class="int-empty">لسه مفيش ربط مع تطبيقات تانية</td></tr>'}
          </tbody></table>
        </div>
        <div class="panel int-card"><div class="panel-head"><h2>📤 طابور الإرسال</h2><span class="badge ${total ? 'warn' : 'dim'}">${total} ${total === 1 ? 'حدث' : total > 10 ? 'حدث' : 'أحداث'}</span><div class="spacer"></div>
          ${canEdit ? '<button class="btn" id="pushNow">إرسال تكلفة العمالة الآن</button>' : ''}</div>
          ${d.queue.length ? `<table class="cardm int-table"><thead><tr><th>الهدف</th><th>نوع البيانات</th><th>الحالة</th><th>العدد</th><th>آخر حدث</th></tr></thead><tbody>
          ${d.queue.map(x => { const st = INT_STATUS[x.status] || [x.status, 'dim']; return `<tr><td><b>${esc(intApp(x.target))}</b></td><td>${esc(INT_PATH[x.path] || 'بيانات')}</td>
            <td><span class="badge ${st[1]}">${esc(st[0])}</span></td><td>${x.c}</td><td class="int-date"><span>${esc((x.last || '').replace('T', ' ').slice(0, 16))}</span></td></tr>`; }).join('')}
          </tbody></table>` : '<div class="panel-body int-empty">مفيش أحداث منتظرة. أي حضور أو مرتب جديد هيظهر هنا لحد ما يتبعت.</div>'}
        </div>`;
      c.querySelectorAll('[data-lk]').forEach((b) => { b.onclick = async () => {
        try { await api('/link/cancel', { method: 'POST', body: { request_id: b.dataset.lk } }); toast('اتلغى الطلب', 'ok'); App.refresh(); }
        catch (e) { toast(e.message || 'تعذّر الإلغاء', 'bad'); }
      }; });
      const pn = $('#pushNow', c);
      if (pn) pn.onclick = async () => { await api('/integrations/push-labor-cost', { method: 'POST', body: {} }); toast('أُضيفت للطابور', 'ok'); setTimeout(() => App.refresh(), 2000); };
      const add = $('#addLink', c);
      if (add) add.onclick = () => {
        const m = modal('إضافة ربط', `<div class="field"><label>التطبيق</label><select id="nk_app">${INT_APPS.map(a => `<option value="${a[0]}">${a[1]}</option>`).join('')}</select></div>
          <div class="field"><label>الاتجاه</label><select id="nk_dir"><option value="out">طاقم يرسل له</option><option value="in">يقرأ من طاقم</option></select></div>
          <div class="hint int-hint">هيتعمل مفتاح ربط جديد للتطبيق ده. بيظهر مرة واحدة بس.</div>
          <div class="int-actions"><button class="btn primary" id="nkGo">إنشاء المفتاح</button><button class="btn" data-close>إلغاء</button></div>`);
        $('#nkGo', m).onclick = async () => {
          const btn = $('#nkGo', m); btn.disabled = true;
          try {
            const out = await api('/integrations/keys', { method: 'POST', body: { app: $('#nk_app', m).value, direction: $('#nk_dir', m).value } });
            $('.m-body', m).innerHTML = `<div class="int-warn">⚠ انسخ المفتاح دلوقتي. مش هيتعرض تاني.</div>
              <code dir="ltr" class="int-newkey" id="newKey">${esc(out.api_key)}</code>
              <div class="int-actions"><button class="btn primary" id="copyKey">⧉ نسخ المفتاح</button><button class="btn" data-close>تم</button></div>`;
            $('#copyKey', m).onclick = async () => {
              const t = $('#newKey', m).textContent;
              try { await navigator.clipboard.writeText(t); } catch { const r = document.createRange(); r.selectNodeContents($('#newKey', m)); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); document.execCommand('copy'); }
              toast('اتنسخ', 'ok');
            };
            App.refresh();
          } catch (e) { btn.disabled = false; toast(e.message || 'تعذّر الإنشاء', 'bad'); }
        };
      };
    },
  };
})();
