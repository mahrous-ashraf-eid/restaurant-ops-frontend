'use strict';
/* screen: ملفي — employee self-service profile: my info, my attendance, my leave
   balances, my schedule, my money items. Read-only; requests happen in their own screens. */
(() => {
  const { state, api, esc, fmtMin, fmtMoney, toast, modal } = App;
  const $ = (s, e = document) => e.querySelector(s);
  const AR_DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  const LEAVE_T = { annual: 'سنوية', sick: 'مرضية', unpaid: 'بدون أجر', emergency: 'طارئة', comp_off: 'بدل راحة' };
  const DAY_ST = { present: ['حاضر', 'ok'], scheduled_present: ['حاضر (بدون بصمة)', 'warn'], absent: ['غائب', 'bad'], late: ['متأخر', 'warn'], leave: ['إجازة', 'info'], holiday: ['عطلة', 'dim'], off: ['راحة', 'dim'], rest_worked: ['شغل يوم راحة', 'info'], holiday_worked: ['شغل عطلة', 'info'], post_term: ['بعد إنهاء الخدمة', 'dim'], pre_hire: ['قبل التعيين', 'dim'], upcoming: ['لسه جاي', 'dim'] };

  App.state.screens.my = {
    async render(c) {
      c.innerHTML = `<div class="panel"><div class="panel-body skeleton" style="min-height:280px"></div></div>`;
      let d;
      try { d = await api('/me'); }
      catch (err) {
        c.innerHTML = `<div class="panel"><div class="panel-body"><div class="empty"><div class="big">🙋</div>${esc(err.message || 'هذا الحساب غير مرتبط بموظف')}.<div style="margin-top:8px;color:var(--muted);font-size:var(--fh-fs-13)">شاشة «ملفي» بتفتح للحسابات المرتبطة بملف موظف. كلّم المالك أو مسؤول الموارد البشرية يربط حسابك من شاشة الموظفين.</div></div></div></div>`;
        return;
      }
      const e = d.employee;
      const pubWeek = await api('/me/roster').catch(() => null); // the published dated week, if the branch published one
      const totLate = d.recent.reduce((a, r) => a + (r.late_min || 0), 0);
      const totOt = d.recent.reduce((a, r) => a + (r.ot_min || 0), 0);
      const present = d.recent.filter(r => ['present', 'late'].includes(r.status)).length;
      c.innerHTML = `
        <div class="panel"><div class="panel-head"><h2>📲 بصمة بالموبايل</h2><span class="badge dim">امسح كود الفرع من شاشته</span><div class="spacer"></div><span id="mp_outbox"></span></div>
          <div class="panel-body" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
            <select id="mp_type" style="max-width:170px"><option value="in">🟢 حضور</option><option value="out">🔴 انصراف</option><option value="break_start">☕ بداية استراحة</option><option value="break_end">↩️ نهاية استراحة</option></select>
            <button class="btn primary" id="mp_scan">📷 مسح بالكاميرا</button>
            <span style="color:var(--muted);font-size:var(--fh-fs-13)">أو</span>
            <input id="mp_code" dir="ltr" placeholder="الكود يدويًا" style="max-width:180px;text-align:center">
            <button class="btn" id="mp_go">ابصم</button>
          </div>
          <div class="panel-body" id="mp_msg" style="padding-top:0;font-size:var(--fh-fs-13);color:var(--muted)"></div>
        </div>
        <div class="panel"><div class="panel-head"><h2>🙋 ${esc(e.name_ar)}</h2><span class="badge dim">${esc(e.code)}</span>
          <span class="badge info">${esc(d.branch)}</span><span class="badge dim">${esc(e.job_title || '')}</span></div>
          <div class="panel-body">
            <div class="cards">
              <div class="stat ok"><div class="num">${d.recent.length ? present : 'غير متاح'}</div><div class="lbl">${d.recent.length ? 'يوم حضور (آخر 14 يوم)' : 'مفيش سجلات حضور في آخر 14 يوم'}</div></div>
              <div class="stat warn"><div class="num">${d.recent.length ? fmtMin(totLate) : 'غير متاح'}</div><div class="lbl">إجمالي التأخير</div></div>
              <div class="stat info"><div class="num">${d.recent.length ? fmtMin(totOt) : 'غير متاح'}</div><div class="lbl">إجمالي الأوفر تايم</div></div>
              ${d.balances.map(b => `<div class="stat"><div class="num">${b.total - b.used}<span style="font-size:var(--fh-fs-13);color:var(--muted)">/${b.total}</span></div><div class="lbl">رصيد ${LEAVE_T[b.type] || b.type} ${b.year}</div></div>`).join('')}
            </div>
          </div>
        </div>
        <div class="panel"><div class="panel-head"><h2>🕒 حضوري الأخير</h2></div>
          <div style="overflow-x:auto"><table><thead><tr><th>التاريخ</th><th>أول بصمة</th><th>آخر بصمة</th><th>الشغل</th><th>تأخير</th><th>أوفر تايم</th><th>الحالة</th></tr></thead><tbody>
          ${d.recent.map(r => { const [t, cl] = DAY_ST[r.status] || [r.status, 'dim']; return `<tr>
            <td>${r.date}</td><td>${r.first_in || '—'}</td><td>${r.last_out || '—'}</td>
            <td>${fmtMin(r.worked_min)}</td><td>${r.late_min ? fmtMin(r.late_min) : '—'}</td><td>${r.ot_min ? fmtMin(r.ot_min) : '—'}</td>
            <td><span class="badge ${cl}">${t}</span></td></tr>`; }).join('') || '<tr><td colspan="7"><div class="empty"><div class="big">🕒</div>لا سجل بعد — ابصم من شاشة البصمة</div></td></tr>'}
          </tbody></table></div>
        </div>
        <div class="panel"><div class="panel-head"><h2>📅 جدولي الأسبوعي</h2></div>
          <div class="panel-body" style="display:flex;flex-wrap:wrap;gap:8px">
          ${d.schedule.map(s => `<span class="badge info" style="padding:8px 12px;line-height:1.75">${AR_DAYS[s.weekday]} · ${esc(App.shortShiftName(s.name_ar))}<span class="t" style="display:block;font-size:var(--fh-fs-13);opacity:.85;font-weight:400">${App.shiftTimeLines(s)}</span></span>`).join('') || '<span style="color:var(--muted)">لا ورديات مجدولة</span>'}
          </div>
        </div>
        <div class="panel"><div class="panel-head"><h2>🗓️ جدولي المنشور</h2><span class="badge dim">الأسبوع المنشور من الإدارة</span></div>
          <div class="panel-body roster-chips">
          ${pubWeek && pubWeek.published && pubWeek.published.status === 'published'
            ? pubWeek.days.map(dd => { const cell = (pubWeek.rows || {})[dd.date] || {}; return `<span class="badge ${cell.shift ? 'info' : cell.leave ? 'warn' : 'dim'}" style="padding:9px 13px;line-height:1.75;text-align:start">${AR_DAYS[dd.weekday]} ${+dd.date.slice(8)}/${+dd.date.slice(5, 7)}${cell.shift ? `<span class="t" style="display:block;font-size:var(--fh-fs-13)">${esc(App.shortShiftName(cell.shift.name_ar))}</span><span class="t" style="display:block;font-size:var(--fh-fs-13);opacity:.85;font-weight:400">${App.shiftTimeLines(cell.shift)}</span>` : cell.leave ? `<span class="t" style="display:block;font-size:var(--fh-fs-13)">🌴 ${esc(cell.leave.label || cell.leave.type)}</span>` : '<span class="t" style="display:block;font-size:var(--fh-fs-13)">راحة</span>'}</span>`; }).join('')
            : '<span style="color:var(--muted)">الإدارة لسه ما نشرتش جدول الأسبوع — الجدول الأسبوعي فوق هو المتاح.</span>'}
          </div>
        </div>
        <div class="panel"><div class="panel-head"><h2>✏️ تصحيح بصمة</h2><span class="badge dim">نسيت تبصم؟ اطلب تصحيح والمدير يعتمد</span><div class="spacer"></div><button class="btn" id="fx_new">＋ طلب تصحيح</button></div>
          <div style="overflow-x:auto"><table><thead><tr><th>اليوم</th><th>الوقت</th><th>النوع</th><th>السبب</th><th>الحالة</th><th>ملاحظة المدير</th></tr></thead><tbody>
          ${(d.fix_requests || []).map(f => `<tr>
            <td>${f.date}</td><td dir="ltr">${f.punch_time}</td><td>${f.type === 'in' ? 'حضور' : 'انصراف'}</td>
            <td style="font-size:var(--fh-fs-13)">${esc(f.reason)}</td>
            <td><span class="badge ${f.status === 'approved' ? 'ok' : f.status === 'rejected' ? 'bad' : 'warn'}">${({ approved: 'اتقبلت', rejected: 'اترفضت', pending: 'مستنية' })[f.status]}</span></td>
            <td style="font-size:var(--fh-fs-13);color:var(--muted)">${esc(f.decision_note || '—')}</td></tr>`).join('') || '<tr><td colspan="6"><div class="empty"><div class="big">✏️</div>لا طلبات — لو نسيت بصمة اطلب تصحيحها من هنا</div></td></tr>'}
          </tbody></table></div>
        </div>
        <div class="panel"><div class="panel-head"><h2>💰 قسيمة المرتب</h2><span class="badge dim">المعتمدة بس — المسودات مش بتظهر هنا</span></div>
          ${d.payslips.length ? `<div style="overflow-x:auto"><table><thead><tr>
            <th>الشهر</th><th>الأساسي</th><th>أوفر تايم</th><th>حوافز</th><th>خصم تأخير</th><th>خصم غياب</th><th>تأمينات</th><th>ضريبة</th><th>سلف</th><th>جزاءات</th><th>الصافي</th><th class="no-print"></th></tr></thead><tbody>
            ${d.payslips.map(p => `<tr>
              <td><b>${p.month}</b></td><td>${fmtMoney(p.base)}</td><td>${fmtMoney(p.ot_pay)}</td><td>${fmtMoney(p.bonuses)}</td>
              <td>${p.late_deduct ? '-' + fmtMoney(p.late_deduct) : '—'}</td><td>${p.absence_deduct ? '-' + fmtMoney(p.absence_deduct) : '—'}</td>
              <td>${p.insurance_emp ? '-' + fmtMoney(p.insurance_emp) : '—'}</td><td>${p.tax ? '-' + fmtMoney(p.tax) : '—'}</td>
              <td>${p.advances ? '-' + fmtMoney(p.advances) : '—'}</td><td>${p.penalties ? '-' + fmtMoney(p.penalties) : '—'}</td>
              <td><b style="color:var(--green)">${fmtMoney(p.net)}</b></td>
              <td class="no-print"><a class="btn small" href="/payslip/${p.id}/print" target="_blank" rel="noopener">🖨️</a></td></tr>`).join('')}
          </tbody></table></div>
          <div class="panel-body" style="font-size:var(--fh-fs-13);color:var(--muted)">الصافي = الأساسي + أوفر تايم + حوافز − (تأخير + غياب + تأمينات + ضريبة + سلف + جزاءات). أي سؤال على بند كلم الموارد البشرية.</div>`
          : '<div class="panel-body"><div class="empty"><div class="big">💰</div>لا قسائم معتمدة بعد — بتظهر هنا بعد ما الموارد البشرية يعتمد مرتب الشهر</div></div>'}
        </div>
        <div class="panel"><div class="panel-head"><h2>💸 السلف والحوافز والجزاءات</h2></div>
          <div style="overflow-x:auto"><table><thead><tr><th>البند</th><th>المبلغ</th><th>التاريخ/الشهر</th><th>السبب</th><th>الحالة</th></tr></thead><tbody>
          ${d.advances.map(a => `<tr><td>سلفة</td><td>${fmtMoney(a.amount)}</td><td>${a.date}</td><td style="font-size:var(--fh-fs-13)">${esc(a.reason || '—')}</td><td><span class="badge ${a.status === 'deducted' ? 'ok' : 'warn'}">${a.status === 'deducted' ? 'اتخصمت' : 'مفتوحة'}</span></td></tr>`).join('')}
          ${d.adjustments.map(a => `<tr><td>${a.kind === 'bonus' ? 'حافز' : 'جزاء'}</td><td>${fmtMoney(a.amount)}</td><td>${a.month}</td><td style="font-size:var(--fh-fs-13)">${esc(a.reason || '—')}</td><td>—</td></tr>`).join('')}
          ${(!d.advances.length && !d.adjustments.length) ? '<tr><td colspan="5"><div class="empty"><div class="big">💸</div>لا سلف أو حوافز</div></td></tr>' : ''}
          </tbody></table></div>
        </div>`;

      const fxBtn = $('#fx_new', c);
      if (fxBtn) fxBtn.onclick = () => {
        const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date()); // يوم القاهرة
        modal('طلب تصحيح بصمة', `
          <div class="field"><label>اليوم *</label><input type="date" id="fx_date" max="${today}" value="${today}"></div>
          <div class="field"><label>الوقت *</label><input type="time" id="fx_time"></div>
          <div class="field"><label>نوع البصمة *</label><select id="fx_type"><option value="in">🟢 حضور</option><option value="out">🔴 انصراف</option></select></div>
          <div class="field"><label>السبب *</label><input id="fx_reason" placeholder="مثال: نسيت أبصم خروج، الجهاز كان عطلان"></div>
          <div style="font-size:var(--fh-fs-13);color:var(--muted);margin-bottom:8px">الطلب بيروح للمدير/الـHR — البصمة بتتسجل بعد الاعتماد بس.</div>
          <div style="display:flex;justify-content:flex-end"><button class="btn primary" id="fx_go">إرسال الطلب</button></div>`, (wrap) => {
          $('#fx_go', wrap).onclick = async () => {
            const body = { date: $('#fx_date', wrap).value, punch_time: $('#fx_time', wrap).value, type: $('#fx_type', wrap).value, reason: $('#fx_reason', wrap).value.trim() };
            try { await api('/me/fix-requests', { method: 'POST', body }); toast('اتبعت الطلب — هيوصلك الرد هنا', 'ok'); wrap.remove(); App.refresh(); }
            catch (err) { toast(err.message || 'حصل خطأ', 'err'); }
          };
        });
      };
      // ---- mobile QR punch (with offline outbox, demo) ----
      const OUTBOX_KEY = 'taqum_punch_outbox';
      const outbox = () => { try { return JSON.parse(localStorage.getItem(OUTBOX_KEY) || '[]'); } catch { return []; } };
      const setOutbox = (q2) => localStorage.setItem(OUTBOX_KEY, JSON.stringify(q2));
      const paintOutbox = () => {
        const n = outbox().length;
        const badgeEl = $('#mp_outbox', c);
        if (badgeEl) badgeEl.innerHTML = n ? `<span class="badge warn">📤 ${n} بصمة مستنية إرسال — هتتبعت لما النت يرجع</span>` : '';
      };
      const flushOutbox = async () => {
        const q2 = outbox();
        if (!q2.length || !navigator.onLine) return;
        const remain = [];
        for (const p of q2) {
          try { await api('/me/qr-punch', { method: 'POST', body: p }); }
          catch (e3) { if (/stale_capture|too_far|no_gps|offline_needs_fence/.test(e3.message || '')) continue; remain.push(p); } // permanent errors drop; transient stay
        }
        if (remain.length !== q2.length) { setOutbox(remain); paintOutbox(); if (!remain.length) { toast('اتبعتت البصمات المؤجلة ✅', 'ok'); App.refresh(); } }
      };
      window.addEventListener('online', flushOutbox);
      setTimeout(flushOutbox, 1500);
      const msg = (t, bad) => { const m = $('#mp_msg', c); if (m) { m.textContent = t || ''; m.style.color = bad ? 'var(--red, #c0392b)' : 'var(--muted)'; } };
      const getPos = () => new Promise((resolve) => {
        if (!navigator.geolocation) return resolve(null);
        navigator.geolocation.getCurrentPosition(
          (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
          () => resolve(null), { timeout: 6000, maximumAge: 30000 });
      });
      const doPunch = async (code) => {
        msg('بنسجّل البصمة…');
        const pos = await getPos();
        try {
          const body = { token: code, type: $('#mp_type', c).value };
          if (pos) { body.lat = pos.lat; body.lon = pos.lon; }
          const r = await api('/me/qr-punch', { method: 'POST', body });
          toast(`اتسجّلت: ${r.employee.name}`, 'ok');
          msg(`بصمة ${({ in: 'حضور', out: 'انصراف', break_start: 'بداية استراحة', break_end: 'نهاية استراحة' })[r.type]} الساعة ${r.ts.slice(11)} ✅` + (r.geofence && r.geofence.distance_m !== undefined ? ` (على بُعد ${r.geofence.distance_m}م من الفرع)` : ''));
          App.refresh();
        } catch (e2) {
          // network down -> queue an offline GPS punch (geofence-verified on resend)
          const netDown = !navigator.onLine || /fetch|network|فشل الاتصال|Failed/i.test(e2.message || '');
          if (netDown && pos) {
            const q2 = outbox();
            q2.push({ offline: true, captured_at: new Date().toLocaleString('sv-SE', { timeZone: 'Africa/Cairo' }), lat: pos.lat, lon: pos.lon, type: $('#mp_type', c).value });
            setOutbox(q2); paintOutbox();
            msg('النت مقطوع — البصمة اتحفظت على الموبايل وهتتبعت تلقائيًا لما النت يرجع (بتتحقق بالموقع).', false);
          } else if (netDown) {
            msg('الموقع غير متاح دلوقتي — مش هقدر أحفظ البصمة من غيره. بصم بالكود والرقم السري من تابلت الفرع.', true);
          } else { msg(e2.message, true); }
        }
      };
      const goBtn = $('#mp_go', c);
      paintOutbox();
      if (goBtn) goBtn.onclick = () => {
        const code = $('#mp_code', c).value.trim();
        if (!code) return msg('اكتب الكود أو امسحه بالكاميرا', true);
        doPunch(code);
      };
      const scanBtn = $('#mp_scan', c);
      if (scanBtn) scanBtn.onclick = async () => {
        if (!('BarcodeDetector' in window)) return msg('المتصفح ده مش بيدعم مسح الكود بالكاميرا — اكتب الكود يدويًا', true);
        modal('امسح كود الفرع', `
          <video id="mpv" style="width:100%;border-radius:var(--fh-r-btn)" autoplay playsinline muted></video>
          <div style="font-size:var(--fh-fs-13);color:var(--muted);margin-top:6px">وجّه الكاميرا لشاشة الفرع</div>`, async (wrap) => {
          const video = $('#mpv', wrap);
          let stream;
          try {
            stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
            video.srcObject = stream;
            const det = new BarcodeDetector({ formats: ['qr_code'] });
            const loop = async () => {
              if (!wrap.isConnected) { stream.getTracks().forEach(t2 => t2.stop()); return; }
              try {
                const codes = await det.detect(video);
                if (codes.length) {
                  stream.getTracks().forEach(t2 => t2.stop());
                  wrap.remove();
                  $('#mp_code', c).value = codes[0].rawValue;
                  doPunch(codes[0].rawValue);
                  return;
                }
              } catch { /* frame not ready */ }
              setTimeout(loop, 400);
            };
            loop();
          } catch (e3) { msg('الكاميرا مش متاحة: ' + e3.message, true); wrap.remove(); }
        });
      };
    },
  };
})();
