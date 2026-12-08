'use strict';
/* screens: attendance daily + punches, kiosk, shifts + drag-drop schedule, leaves */
(() => {
  const { state, api, go, toast, beep, el, esc, fmtMin, can, modal } = App;
  const $ = (s, e = document) => e.querySelector(s);
  const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
  // اسم الوردية من غير الوقت بين قوسين — الوقت بيتعرض لوحده في سطر تحت
  const shortName = (n) => String(n || '').replace(/\s*\([^)]*\)\s*$/, '').trim();

  /* ---------------- attendance ---------------- */
  App.state.screens.attendance = {
    async render(c) {
      const date = location.hash.split('?')[1]?.replace('date=', '') || today();
      c.innerHTML = `<div class="panel"><div class="panel-body skeleton" style="min-height:300px"></div></div>`;
      const d = await api('/attendance/daily?date=' + date);
      c.innerHTML = `
        <div class="panel"><div class="panel-head"><h2>🕒 كشف الحضور اليومي</h2><div class="spacer"></div>
          <input type="date" id="attDate" aria-label="التاريخ" value="${d.date}" class="btn small" style="border:1px solid var(--line)">
          ${can('attendance', 'export') ? `<a class="btn" href="/api/attendance/export.csv?from=${d.date}&to=${d.date}" download>⬇️ كشف اليوم</a>
          <a class="btn" href="/api/attendance/export.csv?type=punches&from=${d.date}&to=${d.date}" download>⬇️ البصمات الخام</a>` : ''}
          <a class="btn" href="#/kiosk" id="goKiosk" title="شاشة تسجيل الحضور بالبصمة أو الرقم السري">👆 شاشة البصمة</a> ${can('attendance', 'edit') ? '<button class="btn" id="fixPunch">＋ بصمة يدوية</button>' : ''}
        </div>
        <div style="overflow-x:auto"><table><thead><tr>
          <th>الموظف</th><th>الوردية</th><th>الحالة</th><th>أول بصمة</th><th>آخر بصمة</th><th>العمل</th><th>تأخير</th><th>أوفر تايم</th><th>ملاحظات</th>
        </tr></thead><tbody>
        ${d.rows.map(r => `<tr>
          <td><b>${esc(r.name_ar)}</b> <span style="color:var(--muted);font-size:var(--fh-fs-13)">${esc(r.code)}</span></td>
          <td style="font-size:var(--fh-fs-13)">${r.shift_name ? esc(r.shift_name) : '<span style="color:var(--muted)">—</span>'}</td>
          <td><span class="badge ${App.STATUS_BADGE[r.status] || 'dim'}">${App.STATUS_AR[r.status]}</span></td>
          <td>${r.first_in ? r.first_in.slice(11, 16) : '—'}</td><td>${r.last_out ? r.last_out.slice(11, 16) : '—'}</td>
          <td>${r.worked_min ? fmtMin(r.worked_min) : '—'}</td>
          <td>${r.late_min ? `<span class="badge warn">${fmtMin(r.late_min)}</span>` : '—'}</td>
          <td>${r.ot_min ? `<span class="badge info">${fmtMin(r.ot_min)}</span>` : '—'}</td>
          <td>${r.flags.map(f => `<span class="badge warn">${({ missing_out: 'بدون انصراف', in_without_out: 'حضور مكرر', no_shift: 'بدون وردية', missing_break_end: 'استراحة مفتوحة', double_punch: 'بصمة مكررة' })[f] || 'يحتاج مراجعة'}</span>`).join(' ')}</td>
        </tr>`).join('') || '<tr><td colspan="9"><div class="empty"><div class="big">🕒</div>لا بيانات لهذا اليوم</div></td></tr>'}
        </tbody></table></div></div>
        <div class="panel"><div class="panel-head"><h2>✅ مراجعة الاستثناءات اليومية</h2><span class="badge info" id="exProg"></span><div class="spacer"></div><span class="badge dim">قائمة HR اليومية</span></div>
          <div style="overflow-x:auto" id="exRows"><div class="panel-body skeleton" style="min-height:60px"></div></div>
        </div>
        ${can('attendance', 'edit') ? `<div class="panel" id="fxPanel" style="display:none"><div class="panel-head"><h2>✏️ طلبات تصحيح البصمة</h2><span class="badge warn" id="fxCount"></span></div>
          <div style="overflow-x:auto" id="fxRows"></div>
        </div>` : ''}
        <div class="panel"><div class="panel-head"><h2>🧾 البصمات الخام</h2></div>
          <div style="overflow-x:auto" id="rawPunches"><div class="panel-body skeleton" style="min-height:80px"></div></div>
        </div>`;
      $('#attDate', c).onchange = (e) => App.state.screens.attendance.render(c), $('#attDate', c).value; // re-render
      $('#attDate', c).onchange = async (e) => { location.hash = '#/attendance?date=' + e.target.value; App.state.screens.attendance.render(c); };
      const fp = $('#fixPunch', c); if (fp) fp.onclick = () => fixForm();
      try {
        const ex = await api('/attendance/exceptions?date=' + d.date);
        $('#exProg', c).textContent = `${ex.done} من ${ex.total} اتقفلت${ex.pending_fix_requests ? ' — ' + ex.pending_fix_requests + ' طلب تصحيح مستني' : ''}`;
        const KIND = { absent: ['غياب', 'bad'], missing_out: ['بدون انصراف', 'warn'], late: ['تأخير', 'warn'] };
        $('#exRows', c).innerHTML = ex.items.length ? `<table><thead><tr><th></th><th>الموظف</th><th>الفرع</th><th>الاستثناء</th><th>التفصيل</th><th>اتعاملت؟</th></tr></thead>
          <tbody>${ex.items.map(i => `<tr style="${i.reviewed ? 'opacity:.55' : ''}">
            <td><input type="checkbox" data-ex="${i.employee_id}|${i.kind}" ${i.reviewed ? 'checked' : ''} ${can('attendance', 'edit') ? '' : 'disabled'}></td>
            <td><b>${esc(i.name)}</b> <span style="color:var(--muted);font-size:var(--fh-fs-13)">${esc(i.code)}</span></td>
            <td style="font-size:var(--fh-fs-13)">${esc(i.branch || '')}</td>
            <td><span class="badge ${KIND[i.kind][1]}">${KIND[i.kind][0]}</span></td>
            <td style="font-size:var(--fh-fs-13)">${esc(i.detail)}</td>
            <td style="font-size:var(--fh-fs-13);color:var(--muted)">${i.reviewed ? esc(i.note || i.by) : '—'}</td>
          </tr>`).join('')}</tbody></table>`
          : '<div class="panel-body"><div class="empty"><div class="big">✅</div>لا استثناءات اليوم — كل الحضور سليم</div></div>';
        for (const cb of c.querySelectorAll('[data-ex]')) cb.onchange = () => {
          const [empId, kind] = cb.dataset.ex.split('|');
          const doneIt = cb.checked;
          const finish = async (note) => {
            await api('/attendance/exceptions/review', { method: 'POST', body: { date: d.date, employee_id: Number(empId), kind, note: note || '', done: doneIt } });
            App.refresh();
          };
          if (!doneIt) return finish('');
          modal('قفل الاستثناء', `<div class="field"><label>إزاي اتعاملت معاه؟ (اختياري)</label><input id="exn" placeholder="مثال: كلمته، قدّم إجازة، بصمة اتصلحت"></div>
            <div style="display:flex;justify-content:flex-end;gap:6px"><button class="btn" id="exSkip">بدون ملاحظة</button><button class="btn primary" id="exGo">حفظ</button></div>`, (wrap) => {
            $('#exGo', wrap).onclick = async () => { wrap.remove(); await finish($('#exn', wrap).value.trim()); };
            $('#exSkip', wrap).onclick = async () => { wrap.remove(); await finish(''); };
          });
        };
      } catch { $('#exRows', c).innerHTML = '<div class="panel-body" style="color:var(--muted)">تعذر تحميل الاستثناءات</div>'; }
      if (can('attendance', 'edit')) {
        try {
          const fr = await api('/fix-requests');
          const pend = fr.requests.filter(x => x.status === 'pending');
          if (pend.length) {
            $('#fxPanel', c).style.display = '';
            $('#fxCount', c).textContent = pend.length + ' مستنية';
            $('#fxRows', c).innerHTML = `<table><thead><tr><th>الموظف</th><th>الفرع</th><th>اليوم</th><th>الوقت</th><th>النوع</th><th>السبب</th><th></th></tr></thead>
              <tbody>${pend.map(f => `<tr>
                <td><b>${esc(f.name_ar)}</b> <span style="color:var(--muted);font-size:var(--fh-fs-13)">${esc(f.code)}</span></td>
                <td style="font-size:var(--fh-fs-13)">${esc(f.branch_name || '')}</td>
                <td>${f.date}</td><td dir="ltr">${f.punch_time}</td><td>${f.type === 'in' ? 'حضور' : 'انصراف'}</td>
                <td style="font-size:var(--fh-fs-13)">${esc(f.reason)}</td>
                <td style="white-space:nowrap"><button class="btn small primary" data-ok="${f.id}">اعتماد</button> <button class="btn small danger" data-no="${f.id}">رفض</button></td>
              </tr>`).join('')}</tbody></table>`;
            for (const b of c.querySelectorAll('[data-ok],[data-no]')) b.onclick = () => {
              const id = b.dataset.ok || b.dataset.no, decision = b.dataset.ok ? 'approved' : 'rejected';
              modal(decision === 'approved' ? 'اعتماد التصحيح' : 'رفض الطلب', `
                <div class="field"><label>ملاحظة (اختياري)</label><input id="fxn" placeholder="مثال: اتأكدت من الكاميرا"></div>
                <div style="display:flex;justify-content:flex-end"><button class="btn ${decision === 'approved' ? 'primary' : 'danger'}" id="fxd">${decision === 'approved' ? 'اعتماد وتسجيل البصمة' : 'رفض'}</button></div>`, (wrap) => {
                $('#fxd', wrap).onclick = async () => {
                  await api('/fix-requests/' + id + '/decide', { method: 'POST', body: { decision, note: $('#fxn', wrap).value.trim() } });
                  toast(decision === 'approved' ? 'اتسجلت البصمة واتحسب اليوم من جديد' : 'اترفض الطلب', 'ok'); wrap.remove(); App.refresh();
                };
              });
            };
          }
        } catch { /* panel stays hidden */ }
      }
      const raw = await api('/attendance/punches?date=' + d.date);
      $('#rawPunches', c).innerHTML = `<table><thead><tr><th>الوقت</th><th>الموظف</th><th>النوع</th><th>الطريقة</th><th>المصدر</th><th>الجهاز</th>${can('attendance', 'edit') ? '<th></th>' : ''}</tr></thead>
        <tbody>${raw.rows.map(p => `<tr>
          <td style="white-space:nowrap">${p.ts.slice(11, 16)}</td><td>${esc(p.name_ar)} <span style="color:var(--muted);font-size:var(--fh-fs-13)">${esc(p.employee_code)}</span></td>
          <td><span class="badge ${p.type === 'in' ? 'ok' : p.type === 'out' ? 'dim' : 'info'}">${({ in: 'حضور', out: 'انصراف', break_start: 'بداية استراحة', break_end: 'نهاية استراحة' })[p.type]}</span></td>
          <td>${({ fingerprint: 'بصمة جهاز', passkey: 'بصمة موبايل', pin: 'رقم سري', manual: 'يدوي', face: 'وجه', card: 'كارت' })[p.method] || p.method}</td>
          <td>${({ terminal: 'جهاز بصمة', kiosk: 'كشك', phone: 'موبايل', web: 'ويب', manual: 'يدوي' })[p.source] || p.source}</td>
          <td style="font-size:var(--fh-fs-13);color:var(--muted)">${esc(p.device_id)}</td>
          ${can('attendance', 'edit') ? `<td><button class="btn small danger" data-void="${p.event_id}">إلغاء</button></td>` : ''}
        </tr>`).join('') || '<tr><td colspan="7" style="text-align:center;color:var(--muted)">لا بصمات</td></tr>'}</tbody></table>`;
      for (const b of c.querySelectorAll('[data-void]')) b.onclick = () => {
        modal('إلغاء بصمة', `<div class="field"><label>السبب *</label><input id="v_reason" placeholder="مثال: بصمة مكررة بالخطأ"></div>
          <div style="display:flex;justify-content:flex-end"><button class="btn danger" id="vGo">إلغاء البصمة</button></div>`, (wrap) => {
          $('#vGo', wrap).onclick = async () => {
            const reason = $('#v_reason', wrap).value.trim();
            if (!reason) return toast('اكتب السبب', 'err');
            await api('/attendance/void', { method: 'POST', body: { event_id: b.dataset.void, reason } });
            toast('تم الإلغاء وإعادة الحساب', 'ok'); wrap.remove(); App.refresh();
          };
        });
      };
    },
  };

  function fixForm() {
    modal('بصمة يدوية (تصحيح)', `
      <div class="field"><label>كود الموظف</label><input id="fx_code" placeholder="DEM-0001" dir="ltr"></div>
      <div class="form-grid">
        <div class="field"><label>التاريخ والوقت</label><input id="fx_ts" type="datetime-local"></div>
        <div class="field"><label>النوع</label><select id="fx_type"><option value="in">حضور</option><option value="out">انصراف</option><option value="break_start">بداية استراحة</option><option value="break_end">نهاية استراحة</option></select></div>
      </div>
      <div class="field"><label>السبب *</label><input id="fx_reason" placeholder="نسي يبصم انصراف مثلًا"></div>
      <div class="hint" style="color:var(--muted);font-size:var(--fh-fs-13);margin-bottom:10px">يُسجل في سجل المراجعة باسمك</div>
      <div style="display:flex;justify-content:flex-end"><button class="btn primary" id="fxGo">إضافة وإعادة الحساب</button></div>`, (wrap) => {
      $('#fxGo', wrap).onclick = async () => {
        const ts = $('#fx_ts', wrap).value.replace('T', ' ');
        if (!ts || !$('#fx_reason', wrap).value.trim()) return toast('أكمل الوقت والسبب', 'err');
        try {
          await api('/attendance/fix', { method: 'POST', body: { employee_code: $('#fx_code', wrap).value.trim().toUpperCase(), ts, type: $('#fx_type', wrap).value, reason: $('#fx_reason', wrap).value.trim() } });
          toast('تمت الإضافة', 'ok'); wrap.remove(); App.refresh();
        } catch (e) { toast(e.message, 'err'); }
      };
    });
  }

  /* ---------------- kiosk ---------------- */
  App.state.screens.kiosk = {
    async render(c) {
      let punchType = 'in', code = '', pin = '';
      c.innerHTML = `
        <div class="kiosk-page" id="kpage" style="border-radius:var(--fh-r-card)">
          <div class="kiosk-card">
            <h1>👆 سجّل بصمتك</h1>
            <div style="color:var(--muted);font-size:var(--fh-fs-13)">نسخة تجريبية — بيانات غير حقيقية</div>
            <div class="kiosk-clock" id="kclock"></div>
            <div class="kiosk-actions" id="ktypes">
              <button data-t="in" class="sel">🟢 حضور</button>
              <button data-t="out">🔴 انصراف</button>
              <button data-t="break_start">☕ بداية استراحة</button>
              <button data-t="break_end">↩️ نهاية استراحة</button>
            </div>
            <div class="field" style="text-align:right"><label>كود الموظف</label>
              <input id="kcode" dir="ltr" placeholder="DEM-0001" style="text-align:center;font-size:var(--fh-fs-20);letter-spacing:2px" autocomplete="off"></div>
            <div class="field" style="text-align:right"><label>الرقم السري</label></div>
            <div class="pin-dots" id="kdots"></div>
            <div class="pin-pad">
              ${[1, 2, 3, 4, 5, 6, 7, 8, 9, '⌫', 0, '✓'].map(k => `<button data-k="${k}">${k}</button>`).join('')}
            </div>
            <div class="kiosk-result" id="kresult"></div>
            <div style="margin-top:14px;border-top:1px solid var(--line);padding-top:14px">
              <button class="btn" id="kpass">📱 أو ابصم ببصمة الموبايل</button>
            </div>
          </div>
          <div class="kiosk-card" style="margin-top:16px">
            <h1 style="font-size:var(--fh-fs-20)">📲 بصمة بكود الفرع</h1>
            <div style="color:var(--muted);font-size:var(--fh-fs-13)">الموظف يمسح الكود ده من شاشة «ملفي» على موبايله — الكود بيتغير كل 30 ثانية</div>
            <div class="field" style="text-align:right;margin-top:8px"><label>الفرع</label><select id="kqr-branch" dir="rtl"></select></div>
            <div id="kqr-box" style="display:flex;justify-content:center;padding:12px;background:#fff;border-radius:var(--fh-r-field);margin:8px 0"></div>
            <div id="kqr-count" style="color:var(--muted);font-size:var(--fh-fs-13);text-align:center"></div>
          </div>
        </div>`;
      const clock = $('#kclock', c);
      const tick = () => { clock.textContent = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Africa/Cairo' }).replace('AM', 'ص').replace('PM', 'م'); };
      tick(); const t = setInterval(tick, 1000);
      c.addEventListener('DOMNodeRemoved', () => { clearInterval(t); clearInterval(qrT); }, { once: true });
      // Rotating QR for phone punches
      const qrSel = $('#kqr-branch', c), qrBox = $('#kqr-box', c), qrCount = $('#kqr-count', c);
      let qrT = null, qrLeft = 0;
      let branches = (await api('/branches')).branches;
      const qrMine = ((state.me || {}).branches || []).map(b => b.id);
      if (qrMine.length) branches = branches.filter(b => qrMine.includes(b.id));
      qrSel.innerHTML = branches.map(b => `<option value="${b.id}">${esc(b.name_ar)}</option>`).join('');
      if (state.me && state.me.branch) qrSel.value = state.me.branch.id;
      const drawQr = async () => {
        try {
          const d = await api('/qr-punch/token?branch_id=' + qrSel.value);
          qrBox.innerHTML = '';
          new QRCode(qrBox, { text: d.token, width: 180, height: 180, correctLevel: QRCode.CorrectLevel.M });
          qrLeft = 30;
          qrCount.textContent = `كود فرع «${d.branch}» — بيتجدد خلال ${qrLeft} ثانية`;
        } catch (e) { qrCount.textContent = e.message; }
      };
      qrSel.onchange = drawQr;
      await drawQr();
      qrT = setInterval(async () => {
        qrLeft -= 1;
        if (qrLeft <= 0) { await drawQr(); }
        else if (qrCount.textContent) qrCount.textContent = qrCount.textContent.replace(/\d+ ثانية/, `${qrLeft} ثانية`);
      }, 1000);
      const dots = () => { $('#kdots', c).textContent = '●'.repeat(pin.length) || '—'; };
      dots();
      for (const b of $('#ktypes', c).children) b.onclick = () => {
        punchType = b.dataset.t;
        for (const x of $('#ktypes', c).children) x.classList.toggle('sel', x === b);
      };
      const submit = async () => {
        const res = $('#kresult', c), page = $('#kpage', c);
        try {
          const d = await api('/attendance/punch', { method: 'POST', body: { code: $('#kcode', c).value, pin, type: punchType } });
          beep(true); page.classList.remove('flash-err'); page.classList.add('flash-ok');
          res.style.color = 'var(--green)';
          res.textContent = `✅ ${d.employee.name} — ${({ in: 'حضور', out: 'انصراف', break_start: 'بداية استراحة', break_end: 'نهاية استراحة' })[d.type]} ${d.ts.slice(11, 16)}`;
          pin = ''; dots();
          setTimeout(() => { page.classList.remove('flash-ok'); res.textContent = ''; }, 2500);
        } catch (e) {
          beep(false); page.classList.remove('flash-ok'); page.classList.add('flash-err');
          res.style.color = 'var(--red)'; res.textContent = '❌ ' + e.message;
          pin = ''; dots();
          setTimeout(() => page.classList.remove('flash-err'), 600);
        }
      };
      for (const b of c.querySelectorAll('.pin-pad button')) b.onclick = () => {
        const k = b.dataset.k;
        if (k === '⌫') pin = pin.slice(0, -1);
        else if (k === '✓') return submit();
        else if (pin.length < 6) pin += k;
        dots();
        if (pin.length === 4) setTimeout(submit, 250); // fast path
      };
      $('#kpass', c).onclick = async () => {
        if (window.__noWebAuthnLib || !window.SimpleWebAuthnBrowser) return toast('مكتبة البصمة غير متاحة', 'err');
        const res = $('#kresult', c);
        try {
          const opts = await api('/webauthn/punch/options', { method: 'POST' });
          const resp = await SimpleWebAuthnBrowser.startAuthentication({ optionsJSON: opts });
          const d = await api('/webauthn/punch/verify', { method: 'POST', body: { ...resp, _key: opts._key, type: punchType } });
          beep(true); res.style.color = 'var(--green)';
          res.textContent = `✅ ${d.employee.name} — ${d.ts.slice(11, 16)}`;
        } catch (e) {
          beep(false); res.style.color = 'var(--red)';
          res.textContent = '❌ ' + (e.name === 'NotAllowedError' ? 'اتلغت البصمة' : e.message);
        }
      };
    },
  };

  /* ---------------- shifts + schedule ---------------- */
  App.state.screens.shifts = {
    async render(c) {
      const [sh, sc] = await Promise.all([api('/shifts'), api('/schedule')]);
      c.innerHTML = `
        <div class="panel"><div class="panel-head"><h2>📅 جدول الورديات — اسحب وأفلت</h2><div class="spacer"></div>
          ${can('shifts', 'create') ? '<button class="btn primary" id="addShift">＋ وردية جديدة</button>' : ''}</div>
          <div class="panel-body">
            <div class="palette" id="palette">
              ${sh.shifts.filter(s => s.active).map(s => `<span class="shift-chip ${s.start_time >= '15:00' ? 'evening' : ''}" draggable="true" data-shift="${s.id}">${esc(shortName(s.name_ar))}<span class="t">${App.shiftTimeLines(s)}</span></span>`).join('')}
              <span class="shift-chip" draggable="true" data-shift="" style="background:var(--red-bg);border-color:#f0c8c8;color:var(--red)">بدون وردية ✕</span>
            </div>
            <div class="sched-grid"><table><thead><tr><th>الموظف</th>${DAYS.map(d => `<th>${d}</th>`).join('')}</tr></thead>
            <tbody id="schedBody"></tbody></table></div>
            <p style="color:var(--muted);font-size:var(--fh-fs-13);margin-top:10px">💡 اسحب الوردية من الشريط العلوي وحطها على اليوم. التغيير يُحفظ فورًا ويظهر في سجل المراجعة.</p>
          </div>
        </div>
        <div class="panel"><div class="panel-head"><h2>⏰ تعريفات الورديات</h2></div>
          <div style="overflow-x:auto"><table><thead><tr><th>الاسم</th><th>من</th><th>إلى</th><th>سماح تأخير</th><th>أوفر تايم بعد</th><th>الحالة</th>${can('shifts', 'delete') ? '<th></th>' : ''}</tr></thead>
          <tbody>${sh.shifts.map(s => `<tr><td><b>${esc(s.name_ar)}</b></td><td>${s.start_time}</td><td>${s.end_time}${s.end_time <= s.start_time ? ' <span class="badge info">ليلية</span>' : ''}</td>
            <td>${s.grace_min}د</td><td>${s.ot_after_min}د</td>
            <td>${s.active ? '<span class="badge ok">نشطة</span>' : '<span class="badge dim">موقوفة</span>'}</td>
            ${can('shifts', 'delete') ? `<td><button class="btn small danger" data-delshift="${s.id}">حذف</button></td>` : ''}</tr>`).join('')}</tbody></table></div>
        </div>`;
      const body = $('#schedBody', c);
      const cellOf = (empId, wd) => sc.cells.find(x => x.employee_id === empId && x.weekday === wd);
      for (const e of sc.employees) {
        const tr = el(`<tr><td style="white-space:nowrap"><b>${esc(e.name_ar)}</b><br><span style="color:var(--muted);font-size:var(--fh-fs-11)">${esc(e.code)}</span></td></tr>`);
        for (let wd = 0; wd < 7; wd++) {
          const cell = cellOf(e.id, wd);
          const td = el(`<td class="sched-cell" data-emp="${e.id}" data-wd="${wd}">${cell ? `<span class="shift-chip ${cell.start_time >= '15:00' ? 'evening' : ''}">${esc(shortName(cell.name_ar))}<span class="t">${App.shiftTimeLines(cell)}</span></span>` : ''}</td>`);
          td.ondragover = (ev) => { ev.preventDefault(); td.classList.add('dragover'); };
          td.ondragleave = () => td.classList.remove('dragover');
          td.ondrop = async (ev) => {
            ev.preventDefault(); td.classList.remove('dragover');
            const shiftId = ev.dataTransfer.getData('text/plain');
            try {
              await api('/employees/' + e.id + '/schedule', { method: 'PUT', body: { weekday: wd, shift_id: shiftId ? +shiftId : null } });
              App.refresh();
            } catch (err) { toast(err.message, 'err'); }
          };
          tr.appendChild(td);
        }
        body.appendChild(tr);
      }
      for (const chip of c.querySelectorAll('.palette .shift-chip'))
        chip.ondragstart = (ev) => ev.dataTransfer.setData('text/plain', chip.dataset.shift);
      const as = $('#addShift', c);
      if (as) as.onclick = () => shiftForm();
      for (const b of c.querySelectorAll('[data-delshift]')) b.onclick = async () => {
        if (await App.confirmDlg('حذف وردية', 'ستُحذف من جداول كل الموظفين.')) { await api('/shifts/' + b.dataset.delshift, { method: 'DELETE' }); App.refresh(); }
      };
    },
  };
  function shiftForm() {
    modal('وردية جديدة', `
      <div class="field"><label>الاسم</label><input id="s_name" placeholder="صباحية (10ص - 6م)"></div>
      <div class="form-grid">
        <div class="field"><label>من</label><input id="s_start" type="time" value="10:00"></div>
        <div class="field"><label>إلى</label><input id="s_end" type="time" value="18:00"></div>
        <div class="field"><label>سماح التأخير (دقيقة)</label><input id="s_grace" type="number" inputmode="numeric" value="15"></div>
        <div class="field"><label>الأوفر تايم بعد (دقيقة)</label><input id="s_ot" type="number" inputmode="numeric" value="30"></div>
      </div>
      <div class="hint" style="color:var(--muted);font-size:var(--fh-fs-13);margin-bottom:10px">لو النهاية قبل البداية تُحسب وردية ليلية تعبر منتصف الليل تلقائيًا</div>
      <div style="display:flex;justify-content:flex-end"><button class="btn primary" id="sGo">حفظ</button></div>`, (wrap) => {
      $('#sGo', wrap).onclick = async () => {
        try {
          await api('/shifts', { method: 'POST', body: { name_ar: $('#s_name', wrap).value, start_time: $('#s_start', wrap).value, end_time: $('#s_end', wrap).value, grace_min: +$('#s_grace', wrap).value, ot_after_min: +$('#s_ot', wrap).value } });
          toast('تم الحفظ', 'ok'); wrap.remove(); App.refresh();
        } catch (e) { toast(e.message, 'err'); }
      };
    });
  }

  /* ---------------- leaves ---------------- */
  App.state.screens.leaves = {
    async render(c) {
      const d = await api('/leaves');
      c.innerHTML = `
        <div class="panel"><div class="panel-head"><h2>🌴 طلبات الإجازات</h2><span class="badge warn">${d.rows.filter(l => l.status === 'pending').length} مستني</span><div class="spacer"></div>
          ${can('leaves', 'create') ? '<button class="btn primary" id="newLeave">＋ طلب إجازة</button>' : ''}</div>
          <div style="overflow-x:auto"><table class="cardm"><thead><tr>
            <th>الموظف</th><th>النوع</th><th>من</th><th>إلى</th><th>السبب</th><th>الحالة</th>${can('leaves', 'approve') ? '<th>قرار</th>' : ''}
          </tr></thead><tbody>
          ${[...d.rows].sort((x, y) => (y.status === 'pending') - (x.status === 'pending')).map(l => `<tr>
            <td><b>${esc(l.name_ar)}</b> <span style="color:var(--muted);font-size:var(--fh-fs-13)">${esc(l.code)}</span></td>
            <td>${({ annual: 'سنوية', sick: 'مرضية', unpaid: 'بدون أجر', emergency: 'طارئة', comp_off: 'بدل راحة' })[l.type] || 'أخرى'}</td>
            <td>${l.from_date}</td><td>${l.to_date}</td><td style="font-size:var(--fh-fs-13)">${esc(l.reason || '—')}</td>
            <td><span class="badge ${l.status === 'approved' ? 'ok' : l.status === 'rejected' ? 'bad' : 'warn'}">${({ approved: 'مقبولة', rejected: 'مرفوضة', pending: 'مستنية' })[l.status]}</span></td>
            ${can('leaves', 'approve') ? `<td>${l.status === 'pending' ? `
              <button class="btn small primary" data-ok="${l.id}">قبول</button>
              <button class="btn small danger" data-no="${l.id}">رفض</button>` : ''}</td>` : ''}
          </tr>`).join('') || '<tr><td colspan="7"><div class="empty"><div class="big">🌴</div>لا طلبات</div></td></tr>'}</tbody></table></div>
        </div>`;
      for (const b of c.querySelectorAll('[data-ok]')) b.onclick = async () => { await api(`/leaves/${b.dataset.ok}/decide`, { method: 'POST', body: { decision: 'approved' } }); toast('تم القبول', 'ok'); App.refresh(); };
      for (const b of c.querySelectorAll('[data-no]')) b.onclick = async () => { await api(`/leaves/${b.dataset.no}/decide`, { method: 'POST', body: { decision: 'rejected' } }); toast('تم الرفض', 'ok'); App.refresh(); };
      const nl = $('#newLeave', c);
      if (nl) nl.onclick = async () => {
        const isEmp = state.me && state.me.role === 'employee';
        const emps = isEmp ? [] : (await api('/employees')).employees;
        modal('طلب إجازة', `
          ${isEmp ? '<input type="hidden" id="lv_emp" value="0">' : `<div class="field"><label>الموظف</label><select id="lv_emp">${emps.map(e => `<option value="${e.id}">${esc(e.name_ar)} (${esc(e.code)})</option>`).join('')}</select></div>`}
          <div class="field"><label>النوع</label><select id="lv_type"><option value="annual">سنوية</option><option value="sick">مرضية</option><option value="emergency">طارئة</option><option value="unpaid">بدون أجر</option><option value="comp_off">بدل راحة</option></select></div>
          <div class="form-grid">
            <div class="field"><label>من</label><input id="lv_from" type="date"></div>
            <div class="field"><label>إلى</label><input id="lv_to" type="date"></div>
          </div>
          <div class="field"><label>السبب</label><input id="lv_reason"></div>
          <div style="display:flex;justify-content:flex-end"><button class="btn primary" id="lvGo">إرسال</button></div>`, (wrap) => {
          $('#lvGo', wrap).onclick = async () => {
            try {
              await api('/leaves', { method: 'POST', body: { employee_id: +$('#lv_emp', wrap).value, type: $('#lv_type', wrap).value, from_date: $('#lv_from', wrap).value, to_date: $('#lv_to', wrap).value, reason: $('#lv_reason', wrap).value } });
              toast('تم الإرسال', 'ok'); wrap.remove(); App.refresh();
            } catch (e) { toast(e.message, 'err'); }
          };
        });
      };
    },
  };
})();
