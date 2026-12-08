'use strict';
/* screen: تبديل الورديات — self-service for employees (create / accept / cancel),
   approval queue for managers. Swaps apply to ONE date via schedule_overrides. */
(() => {
  const { state, api, toast, esc, can, modal } = App;
  const $ = (s, e = document) => e.querySelector(s);
  const STATUS = {
    pending_peer: ['مستني رد الزميل', 'warn'], pending_manager: ['مستني اعتماد المدير', 'warn'],
    approved: ['مقبول', 'ok'], rejected: ['مرفوض', 'bad'], declined: ['الزميل رفض', 'bad'], cancelled: ['ملغي', 'dim'],
  };
  const badge = (st) => { const [t, c] = STATUS[st] || [st, 'dim']; return `<span class="badge ${c}">${t}</span>`; };

  App.state.screens.swaps = {
    async render(c) {
      c.innerHTML = `<div class="panel"><div class="panel-body skeleton" style="min-height:220px"></div></div>`;
      const mgr = can('swaps', 'approve');
      const d = mgr ? await api('/shift-swaps') : await api('/me/shift-swaps');
      const myEmpId = state.me && state.me.employee ? state.me.employee.id : null;
      c.innerHTML = `
        <div class="panel"><div class="panel-head"><h2>🔄 تبديل الورديات</h2>
          <span class="badge dim">تبديل ليوم واحد — لا يغير الجدول الأسبوعي</span>${mgr ? '<span class="badge dim">الموظف هو اللي بيطلب التبديل من حسابه، والمدير بيعتمد من هنا</span>' : ''}<div class="spacer"></div>
          ${!mgr && myEmpId ? '<button class="btn primary" id="newSwap">＋ طلب تبديل</button>' : ''}</div>
          <div style="overflow-x:auto"><table><thead><tr>
            <th>صاحب الطلب</th><th>الزميل</th><th>التاريخ</th><th>السبب</th><th>الحالة</th><th></th>
          </tr></thead><tbody>
          ${d.swaps.map(s => `<tr>
            <td><b>${esc(s.requester_name)}</b> <span style="color:var(--muted);font-size:var(--fh-fs-13)">${esc(s.requester_code)}</span></td>
            <td><b>${esc(s.target_name)}</b> <span style="color:var(--muted);font-size:var(--fh-fs-13)">${esc(s.target_code)}</span></td>
            <td>${s.date}</td><td style="font-size:var(--fh-fs-13)">${esc(s.reason || '—')}</td>
            <td>${badge(s.status)}${s.decided_by ? `<div style="font-size:var(--fh-fs-11);color:var(--muted)">بواسطة ${esc(s.decided_by)}</div>` : ''}</td>
            <td>${mgr && s.status === 'pending_manager' ? `
              <button class="btn small primary" data-ok="${s.id}">اعتماد</button>
              <button class="btn small danger" data-no="${s.id}">رفض</button>` : ''}
              ${!mgr && s.status === 'pending_peer' && s.target_id === myEmpId ? `
                <button class="btn small" data-peer-ok="${s.id}">أوافق</button>
                <button class="btn small danger" data-peer-no="${s.id}">أرفض</button>` : ''}
              ${!mgr && ['pending_peer', 'pending_manager'].includes(s.status) && s.requester_id === myEmpId ? `
                <button class="btn small" data-cancel="${s.id}">إلغاء</button>` : ''}
            </td>
          </tr>`).join('') || '<tr><td colspan="6"><div class="empty"><div class="big">🔄</div>لا طلبات تبديل</div></td></tr>'}</tbody></table></div>
        </div>
        <div class="panel"><div class="panel-body" style="font-size:var(--fh-fs-13);color:var(--muted);line-height:1.9">
          <b style="color:var(--ink)">إزاي بتشتغل؟</b> تطلب التبديل مع زميل ليوم محدد ← الزميل يوافق ← المدير يعتمد ← النظام يسجّل استثناء لليوم ده بس، ويحسب الحضور على الوردية الجديدة. الاعتماد لا يغيّر أي يوم تاني.
        </div></div>`;

      // manager decisions
      for (const b of c.querySelectorAll('[data-ok]')) b.onclick = async () => {
        try { await api(`/shift-swaps/${b.dataset.ok}/decide`, { method: 'POST', body: { decision: 'approved' } }); toast('تم الاعتماد — اتسجّل استثناء اليوم', 'ok'); App.refresh(); }
        catch (e) { toast(e.message, 'err'); }
      };
      for (const b of c.querySelectorAll('[data-no]')) b.onclick = async () => {
        try { await api(`/shift-swaps/${b.dataset.no}/decide`, { method: 'POST', body: { decision: 'rejected' } }); toast('تم الرفض', 'ok'); App.refresh(); }
        catch (e) { toast(e.message, 'err'); }
      };
      // peer responses (server enforces that only the target can answer)
      for (const b of c.querySelectorAll('[data-peer-ok]')) b.onclick = async () => {
        try { await api(`/me/shift-swaps/${b.dataset.peerOk}/peer`, { method: 'POST', body: { action: 'accept' } }); toast('وافقت — الطلب راح للمدير', 'ok'); App.refresh(); }
        catch (e) { toast(e.message, 'err'); }
      };
      for (const b of c.querySelectorAll('[data-peer-no]')) b.onclick = async () => {
        try { await api(`/me/shift-swaps/${b.dataset.peerNo}/peer`, { method: 'POST', body: { action: 'decline' } }); toast('رفضت الطلب', 'ok'); App.refresh(); }
        catch (e) { toast(e.message, 'err'); }
      };
      for (const b of c.querySelectorAll('[data-cancel]')) b.onclick = async () => {
        try { await api(`/me/shift-swaps/${b.dataset.cancel}/cancel`, { method: 'POST' }); toast('اتلغى الطلب', 'ok'); App.refresh(); }
        catch (e) { toast(e.message, 'err'); }
      };

      const ns = $('#newSwap', c);
      if (ns) ns.onclick = async () => {
        const emps = (await api('/me/colleagues')).employees;
        const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date()); // يوم القاهرة
        modal('طلب تبديل وردية', `
          <div class="field"><label>الزميل</label><select id="sw_emp">${emps.map(e => `<option value="${e.id}">${esc(e.name_ar)} (${esc(e.code)})</option>`).join('')}</select></div>
          <div class="field"><label>التاريخ</label><input id="sw_date" type="date" min="${today}" value="${today}"></div>
          <div class="field"><label>السبب (اختياري)</label><input id="sw_reason"></div>
          <div style="font-size:var(--fh-fs-13);color:var(--muted);margin-bottom:8px">لازم يكون ليك وللزميل وردية مختلفة مجدولة في اليوم ده.</div>
          <div style="display:flex;justify-content:flex-end"><button class="btn primary" id="swGo">إرسال الطلب</button></div>`, (wrap) => {
          $('#swGo', wrap).onclick = async () => {
            try {
              await api('/me/shift-swaps', { method: 'POST', body: { target_id: +$('#sw_emp', wrap).value, date: $('#sw_date', wrap).value, reason: $('#sw_reason', wrap).value } });
              toast('اتبعت الطلب للزميل', 'ok'); wrap.remove(); App.refresh();
            } catch (e) { toast(e.message, 'err'); }
          };
        });
      };
    },
  };
})();
