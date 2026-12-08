'use strict';
/* screen: جدول الأسبوع — the dated weekly roster for one branch.
   Each cell shows the shift for that date (a per-date override wins over the weekly
   pattern), the approved leave on that day, the holiday, and the employee's own
   availability. Conflicts are shown while building, before anything is published.
   Publishing is what the employee sees in «ملفي» → «جدولي المنشور».
   Nothing here changes the old weekly-pattern screen or the schedule rules. */
(() => {
  const { state, api, toast, esc, can, modal } = App;
  const $ = (s, e = document) => e.querySelector(s);
  const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  const LEAVE_T = { annual: 'سنوية', sick: 'مرضية', unpaid: 'بدون أجر', emergency: 'طارئة', comp_off: 'بدل راحة' };
  const CONF = {
    leave: ['إجازة معتمدة في يوم شغل', 'bad'],
    unavailable: ['يوم مش متاح للموظف', 'bad'],
    double: ['أكتر من وردية في نفس اليوم', 'warn'],
  };

  const addDays = (s, n) => { const d = new Date(s + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const weekdayOf = (s) => new Date(s + 'T12:00:00Z').getUTCDay();
  const weekStartOf = (s) => addDays(s, -weekdayOf(s));
  const todayCairo = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const shortDate = (s) => { const p = s.split('-'); return (+p[2]) + '/' + (+p[1]); };

  let week = weekStartOf(todayCairo());
  let branchId = null;

  // الاسم من غير الوقت بين قوسين — الوقت بيتعرض لوحده تحت الاسم
  const shortName = (n) => String(n || '').replace(/\s*\([^)]*\)\s*$/, '').trim();

  function chip(s) {
    return `<span class="shift-chip ${s.start_time >= '15:00' ? 'evening' : ''}">${esc(shortName(s.name_ar))}<span class="t">${App.shiftTimeLines(s)}</span></span>`;
  }

  App.state.screens.roster = {
    async render(c) {
      c.innerHTML = `<div class="panel"><div class="panel-body skeleton" style="min-height:260px"></div></div>`;
      const me = state.me || {};
      const mineIds = (me.branches || []).map(b => b.id);
      const bound = mineIds.length === 1 ? mineIds[0] : null; // one branch = no picker; several = pick among them
      if (!branchId) branchId = bound;
      let branches = [];
      try { branches = (await api('/branches')).branches; } catch { branches = []; }
      if (mineIds.length) branches = branches.filter(b => mineIds.includes(b.id));
      if (!branchId && branches.length) branchId = branches[0].id;
      let d;
      try { d = await api('/roster?week_start=' + week + (branchId ? '&branch_id=' + branchId : '')); }
      catch (err) { c.innerHTML = `<div class="panel"><div class="panel-body"><div class="empty"><div class="big">🗓️</div>${esc(err.message)}</div></div></div>`; return; }
      const editable = can('shifts', 'edit');
      const days = d.days;
      const today = todayCairo();
      const perDay = days.map(dd => d.employees.filter(e => e.days[dd.date] && e.days[dd.date].shift).length);
      const conflictRows = [], warnRows = [];
      for (const e of d.employees) for (const w of (e.warnings || [])) warnRows.push({ e, w });
      for (const e of d.employees) for (const dd of days) for (const cf of (e.days[dd.date] ? e.days[dd.date].conflicts : [])) conflictRows.push({ e, date: dd.date, cf });
      const published = d.published && d.published.status === 'published';

      c.innerHTML = `
        <div class="panel"><div class="panel-head"><h2>🗓️ جدول الأسبوع</h2>
          <span class="badge ${published ? 'ok' : 'dim'}">${published ? 'منشور للموظفين' : 'مسودة'}</span>
          <div class="spacer"></div>
          ${editable ? `<button class="btn primary" id="rs_pub">${published ? 'إعادة نشر' : 'نشر للموظفين'}</button>` : ''}</div>
          <div class="panel-body roster-bar">
            ${!bound && branches.length ? `<select id="rs_branch">${branches.map(b => `<option value="${b.id}" ${b.id === branchId ? 'selected' : ''}>${esc(b.name_ar)}</option>`).join('')}</select>` : ''}
            <button class="btn" id="rs_prev">◀ الأسبوع اللي فات</button>
            <input type="date" id="rs_week" value="${week}">
            <button class="btn" id="rs_next">الأسبوع الجاي ▶</button>
            <button class="btn" id="rs_this">الأسبوع الحالي</button>
            <span class="roster-week">${shortDate(week)} — ${shortDate(addDays(week, 6))}</span>
          </div>
          <div class="panel-body roster-sum" style="padding-top:0">
            <span>${d.employees.length} موظف</span>
            <span>${perDay.reduce((a, b) => a + b, 0)} وردية في الأسبوع</span>
            <span>${conflictRows.length ? `<b style="color:var(--red)">${conflictRows.length} تعارض محتاج مراجعة</b>` : 'مفيش تعارض'}</span>
            ${warnRows.length ? `<span><b style="color:var(--amber)">${warnRows.length} تحذير أوفر تايم/راحة</b></span>` : ''}
          </div>
        </div>

        ${conflictRows.length ? `<div class="panel"><div class="panel-head"><h2>⚠️ تعارضات قبل النشر</h2></div>
          <div class="panel-body roster-list">
            ${conflictRows.map(x => `<div class="roster-row"><span><b class="who">${esc(x.e.name_ar)}</b> — ${DAYS[weekdayOf(x.date)]} ${shortDate(x.date)}</span><span class="badge ${CONF[x.cf] ? CONF[x.cf][1] : 'warn'}">${CONF[x.cf] ? CONF[x.cf][0] : x.cf}</span></div>`).join('')}
          </div></div>` : ''}

        ${warnRows.length ? `<div class="panel"><div class="panel-head"><h2>⏱️ أوفر تايم وراحة — للتنبيه بس</h2><span class="badge dim">مش بتغيّر المرتب ولا الحضور</span></div>
          <div class="panel-body roster-list">
            ${warnRows.map(x => `<div class="roster-row"><span><b class="who">${esc(x.e.name_ar)}</b> — ${x.w.type === 'weekly_hours'
              ? `مجموع ساعات الأسبوع ${x.w.hours} ساعة (الحد ${x.w.limit} ساعة)`
              : `راحة ${Math.floor(x.w.gap_min / 60)} ساعة و${x.w.gap_min % 60} دقيقة بين ${shortDate(x.w.from)} و${shortDate(x.w.to)} (الحد 11 ساعة)`}</span><span class="badge warn">⚠ تنبيه</span></div>`).join('')}
          </div></div>` : ''}

        <div class="panel"><div class="panel-head"><h2>👥 الأسبوع يوم بيوم</h2>${editable ? '<span class="badge dim">اضغط على أي خانة تغيّرها</span>' : '<span class="badge dim">عرض فقط</span>'}</div>
          <div class="sched-grid roster-grid"><table><thead><tr><th>الموظف</th>${days.map(dd => `<th style="${dd.date === today ? 'color:var(--green)' : ''}">${DAYS[dd.weekday]}<span class="d">${shortDate(dd.date)}</span></th>`).join('')}</tr></thead>
          <tbody>
          ${d.employees.map(e => `<tr>
            <td class="name"><b>${esc(e.name_ar)}</b><div style="color:var(--muted);font-size:var(--fh-fs-11);margin-top:2px">${esc(e.code)}</div>
              ${editable ? `<button class="btn small" data-avail="${e.id}" data-name="${esc(e.name_ar)}" style="margin-top:6px">أوقات الإتاحة</button>` : ''}</td>
            ${days.map(dd => {
              const cell = e.days[dd.date] || {};
              const leave = cell.leave, shift = cell.shift, av = cell.availability;
              const warn = (cell.conflicts || []).length;
              return `<td class="sched-cell" data-emp="${e.id}" data-date="${dd.date}" ${editable ? 'style="cursor:pointer"' : ''}>
                ${cell.holiday ? `<div class="cell-note" style="color:var(--muted);font-size:var(--fh-fs-11)">🎉 ${esc(cell.holiday)}</div>` : ''}
                ${shift ? chip(shift) : (av && av.available === false ? '<span class="badge dim">مش متاح</span>' : '<span style="color:var(--muted)">—</span>')}
                ${leave ? `<div class="cell-note"><span class="badge info">🌴 ${esc(leave.label || LEAVE_T[leave.type] || leave.type)}</span></div>` : ''}
                ${warn ? `<div class="cell-note" title="${esc((cell.conflicts || []).map(x => CONF[x] ? CONF[x][0] : x).join(' · '))}"><span class="badge ${cell.conflicts.includes('double') && cell.conflicts.length === 1 ? 'warn' : 'bad'}">⚠ ${warn}</span></div>` : ''}
                ${cell.source === 'override' ? '<div class="cell-note" style="font-size:var(--fh-fs-11);color:var(--muted)">معدّل لهذا اليوم</div>' : ''}
              </td>`;
            }).join('')}
          </tr>`).join('') || `<tr><td colspan="8"><div class="empty"><div class="big">👥</div>لا موظفين في الفرع</div></td></tr>`}
          </tbody></table></div>
        </div>

        <div class="panel"><div class="panel-body" style="font-size:var(--fh-fs-13);color:var(--muted);line-height:1.9">
          <b style="color:var(--ink)">إزاي بتشتغل؟</b> الخانة بتعرض وردية اليوم من الجدول الأسبوعي، ولو عدّلت يوم معيّن بيتسجّل استثناء لليوم ده بس (الحضور والمرتب بيتحسبوا عليه).
          الإجازات المعتمدة وأوقات الإتاحة بتظهر جنب الوردية قبل النشر، وأي تعارض بيتحسب هنا قبل ما المرتب يشوفه.
          «نشر للموظفين» بيخلي الموظف يشوف أسبوعه في «ملفي». المسودة مش بتظهرله.
        </div></div>`;

      const go = (w) => { week = weekStartOf(w); App.refresh(); };
      $('#rs_prev', c).onclick = () => go(addDays(week, -7));
      $('#rs_next', c).onclick = () => go(addDays(week, 7));
      $('#rs_this', c).onclick = () => go(todayCairo());
      $('#rs_week', c).onchange = (ev) => { if (ev.target.value) go(ev.target.value); };
      const bs = $('#rs_branch', c);
      if (bs) bs.onchange = () => { branchId = +bs.value; App.refresh(); };

      if (editable) {
        for (const td of c.querySelectorAll('.sched-cell')) td.onclick = (ev) => {
          if (ev.target.closest('[data-avail]')) return;
          const emp = d.employees.find(x => x.id === +td.dataset.emp);
          if (emp) cellDlg(emp, td.dataset.date, emp.days[td.dataset.date] || {});
        };
        for (const b of c.querySelectorAll('[data-avail]')) b.onclick = (ev) => {
          ev.stopPropagation();
          const emp = d.employees.find(x => x.id === +b.dataset.avail);
          if (emp) availDlg(emp);
        };
        const pub = $('#rs_pub', c);
        if (pub) pub.onclick = async () => {
          const msg = conflictRows.length
            ? `فيه ${conflictRows.length} تعارض لسه. تنشر الأسبوع زي ما هو؟`
            : `نشر جدول الأسبوع (${shortDate(week)} → ${shortDate(addDays(week, 6))}) للموظفين؟`;
          if (!(await App.confirmDlg('نشر الجدول', msg))) return;
          try {
            await api('/roster/publish', { method: 'POST', body: { week_start: week, branch_id: branchId } });
            toast('تم النشر — الموظفين هيشوفوا الأسبوع', 'ok'); App.refresh();
          } catch (err) { toast(err.message, 'err'); }
        };
      }
    },
  };

  async function cellDlg(emp, date, cell) {
    let shifts = [];
    try { shifts = (await api('/shifts')).shifts.filter(s => s.active && (!s.branch_id || !emp.branch_id || s.branch_id === emp.branch_id)); }
    catch (err) { toast(err.message, 'err'); return; }
    const cur = cell.shift ? cell.shift.id : '';
    modal(`وردية ${emp.name_ar} — ${DAYS[weekdayOf(date)]} ${shortDate(date)}`, `
      <div class="hint" style="color:var(--muted);font-size:var(--fh-fs-13);margin-bottom:10px">
        ${cell.leave ? `🌴 عليه إجازة ${esc(cell.leave.label || cell.leave.type)} في اليوم ده. ` : ''}
        ${cell.availability && cell.availability.available === false ? 'الموظف مسجّل إنه مش متاح اليوم ده. ' : ''}
        ${cell.source === 'pattern' ? 'الوردية دي جاية من الجدول الأسبوعي.' : cell.source === 'override' ? 'اليوم ده معدّل يدويًا.' : 'مفيش وردية في اليوم ده.'}
      </div>
      <div class="field"><label>الوردية</label><select id="rc_shift">
        <option value="">— بدون —</option>
        ${shifts.map(s => `<option value="${s.id}" ${s.id === cur ? 'selected' : ''}>${esc(s.name_ar)} (${s.start_time}–${s.end_time})</option>`).join('')}
      </select></div>
      <div style="display:flex;gap:8px;justify-content:flex-end">
        <button class="btn" id="rc_back">رجّع للأسبوعي</button>
        <button class="btn primary" id="rc_go">حفظ</button>
      </div>`, (wrap) => {
      const put = async (shift_id) => {
        try {
          await api('/roster/cell', { method: 'PUT', body: { employee_id: emp.id, date, shift_id: shift_id || null } });
          toast(shift_id ? 'تم حفظ وردية اليوم' : 'تم إرجاع اليوم للأسبوعي', 'ok'); wrap.remove(); App.refresh();
        } catch (err) { toast(err.message, 'err'); }
      };
      $('#rc_go', wrap).onclick = () => put($('#rc_shift', wrap).value);
      $('#rc_back', wrap).onclick = () => put(null);
    });
  }

  async function availDlg(emp) {
    let rows = {};
    try { rows = Object.fromEntries((await api('/employees/' + emp.id + '/availability')).rows.map(r => [r.weekday, r])); }
    catch (err) { toast(err.message, 'err'); return; }
    modal(`أوقات إتاحة ${emp.name_ar}`, `
      <div class="hint" style="color:var(--muted);font-size:var(--fh-fs-13);margin-bottom:10px">
        اليوم اللي ما لوش سطر = متاح فيه عادي. «مش متاح» معناه إن الموظف ما يقدرش يشتغل اليوم ده، والنظام ينبهك لو عليه وردية.
        «من/إلى» اختياري: لو الموظف متاح جزء من اليوم بس.
      </div>
      <div style="overflow-x:auto"><table><thead><tr><th>اليوم</th><th>متاح؟</th><th>من</th><th>إلى</th><th>ملاحظة</th></tr></thead><tbody>
      ${DAYS.map((n, wd) => { const r = rows[wd] || {}; return `<tr>
        <td>${n}</td>
        <td><select data-wd="${wd}" data-f="available" style="max-width:120px">
          <option value="1" ${r.available !== 0 ? 'selected' : ''}>متاح</option>
          <option value="0" ${r.available === 0 ? 'selected' : ''}>مش متاح</option></select></td>
        <td><input type="time" data-wd="${wd}" data-f="from_time" value="${r.from_time || ''}" style="max-width:130px"></td>
        <td><input type="time" data-wd="${wd}" data-f="to_time" value="${r.to_time || ''}" style="max-width:130px"></td>
        <td><input data-wd="${wd}" data-f="note" value="${esc(r.note || '')}" style="max-width:180px"></td></tr>`; }).join('')}
      </tbody></table></div>
      <div style="display:flex;justify-content:flex-end;margin-top:10px"><button class="btn primary" id="av_go">حفظ</button></div>`, (wrap) => {
      $('#av_go', wrap).onclick = async () => {
        const out = DAYS.map((_, wd) => {
          const get = (f) => $(`[data-wd="${wd}"][data-f="${f}"]`, wrap).value;
          return { weekday: wd, available: get('available') === '1', from_time: get('from_time') || null, to_time: get('to_time') || null, note: get('note') };
        });
        try {
          await api('/employees/' + emp.id + '/availability', { method: 'PUT', body: { rows: out } });
          toast('تم حفظ أوقات الإتاحة', 'ok'); wrap.remove(); App.refresh();
        } catch (err) { toast(err.message, 'err'); }
      };
    });
  }
})();
