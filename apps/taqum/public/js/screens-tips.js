'use strict';
/* screens: الإكراميات — توزيع التبس بأربع طرق (ساعات العمل، الأدوار، بالتساوي، بالنقاط).
   المالك/الأدمن بس يختاروا الطريقة ويعدلوا النقاط والأوزان؛ كل حاجة متسجلة في سجل المراجعة.
   الحساب بالقروش الصحيحة: المجموع الموزع = إجمالي الإكراميات بالظبط. */
(() => {
  const { state, api, go, toast, el, esc, fmtMoney, can } = App;
  const $ = (s, e = document) => e.querySelector(s);
  const thisMonth = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' }).slice(0, 7);
  const METHODS = [
    ['hours', '🕒 على ساعات العمل', 'كل موظف ياخد بنسبة دقائق شغله الفعلية في الشهر (من الحضور).'],
    ['roles', '🎭 على الأدوار', 'كل دور ليه وزن (مثلًا كاشير 2 ومطبخ 1)، والتوزيع بنسبة وزن دور كل موظف.'],
    ['equal', '⚖️ بالتساوي', 'المبلغ يتقسم بالتساوي على كل الموظفين النشطين، والقروش الباقية توزع واحد واحد من غير فقد.'],
    ['points', '⭐ بالنقاط', 'كل موظف ليه نقاط (بتقبل كسور زي ربع نقطة)، والتوزيع بنسبة نقاطه. اللي ملوش نقاط متسجلة يتحسب 1.'],
  ];
  const pias = (p) => fmtMoney((p || 0) / 100);
  const ROLE_AR = { cashier: 'كاشير', kitchen: 'مطبخ', driver: 'طيار (دليفري)', stock_keeper: 'أمين مخزن', hr_manager: 'موارد بشرية', branch_manager: 'مدير فرع', general_manager: 'مدير عام', admin: 'أدمن', owner: 'مالك', employee: 'موظف' };
  const roleAr = (r) => (ROLE_AR[r] ? ROLE_AR[r] : r);

  App.state.screens.tips = {
    async render(c, param) {
      if (param) return renderRun(c, parseInt(param, 10));
      const d = await api('/tips/runs');
      let branches = [];
      try { branches = (await api('/branches')).branches || []; } catch { branches = []; }
      const editable = can('tips', 'edit'), creatable = can('tips', 'create');
      c.innerHTML = `
        <div class="panel"><div class="panel-head"><h2>🪙 توزيع الإكراميات</h2><div class="spacer"></div></div>
          <div class="muted" style="padding:10px 18px;font-size:var(--fh-fs-15);line-height:1.7">اختار الشهر والفرع والطريقة والمبلغ، اعمل «معاينة» تشوف نصيب كل موظف قبل الحفظ. الحساب بالقروش: مجموع الأنصبة = إجمالي المبلغ بالظبط، من غير فقد في التقريب.</div>
          ${creatable ? `<div style="display:flex;flex-wrap:wrap;gap:8px;padding:0 18px 14px;align-items:end">
            <div class="field"><label>الشهر</label><input type="month" lang="ar" id="tp_month" value="${thisMonth()}"></div>
            <div class="field"><label>الفرع</label><select id="tp_branch"><option value="0">كل الفروع</option>${branches.map(b => `<option value="${b.id}">${esc(b.name_ar)}</option>`).join('')}</select></div>
            <div class="field" style="min-width:220px"><label>طريقة التوزيع</label><select id="tp_method">${METHODS.map(m => `<option value="${m[0]}">${m[1]}</option>`).join('')}</select></div>
            <div class="field"><label>إجمالي الإكراميات (ج)</label><input id="tp_total" inputmode="decimal" placeholder="مثال: 1500.50" style="max-width:140px"></div>
            <button class="btn" id="tp_preview">👁️ معاينة</button>
          </div>
          <div class="muted" id="tp_mhint" style="padding:0 18px 12px;font-size:var(--fh-fs-13)">${METHODS[0][2]}</div>
          <div id="tp_out"></div>` : '<div class="muted" style="padding:0 18px 14px">عندك صلاحية العرض فقط — المالك أو الأدمن هم اللي بيعملوا التوزيع.</div>'}
        </div>
        <div class="panel"><div class="panel-head"><h2>📜 التوزيعات السابقة</h2></div>
          <div style="overflow-x:auto"><table><thead><tr><th>الشهر</th><th>الفرع</th><th>الطريقة</th><th>الموظفين</th><th>الإجمالي</th><th>أنشأه</th><th></th></tr></thead><tbody>
          ${d.runs.map(r => `<tr><td><b>${r.month}</b></td><td>${esc(r.branch_name)}</td><td>${esc(r.method_ar)}</td>
            <td>${r.employees}</td><td><b>${pias(r.total_piasters)}</b></td>
            <td>${esc(r.created_by)}<div class="muted" style="font-size:var(--fh-fs-13)">${esc((r.created_at || '').slice(0, 10))}</div></td>
            <td><button class="btn small primary" data-run="${r.id}">عرض</button></td></tr>`).join('') || '<tr><td colspan="7"><div class="empty"><div class="big">🪙</div>لا توزيعات بعد</div></td></tr>'}
          </tbody></table></div>
        </div>
        <div id="tp_admin"></div>`;
      for (const b of c.querySelectorAll('[data-run]')) b.onclick = () => go('tips/' + b.dataset.run);
      const mSel = $('#tp_method', c);
      if (mSel) mSel.onchange = () => { $('#tp_mhint', c).textContent = (METHODS.find(m => m[0] === mSel.value) || [])[2] || ''; };
      const pv = $('#tp_preview', c);
      if (pv) pv.onclick = () => runPreview(c, false);
      if (editable) renderAdmin($('#tp_admin', c));
    },
  };

  async function runPreview(c, save) {
    const body = { month: $('#tp_month', c).value, branch_id: parseInt($('#tp_branch', c).value || '0', 10), method: $('#tp_method', c).value, total: $('#tp_total', c).value.trim() };
    const out = $('#tp_out', c);
    try {
      const d = await api(save ? '/tips/runs' : '/tips/preview', { method: 'POST', body });
      if (save) { toast(`اتحفظ التوزيع على ${d.employees} موظف`, 'ok'); return go('tips/' + d.run_id); }
      const tot = d.items.reduce((s, i) => s + i.share_piasters, 0);
      out.innerHTML = `<div style="overflow-x:auto;padding:0 18px 16px"><table><thead><tr><th>الموظف</th><th>الفرع</th><th>الأساس</th><th>النصيب</th></tr></thead><tbody>
        ${d.items.map(i => `<tr><td><b>${esc(i.name)}</b> <small class="muted">${esc(i.code)}</small></td><td>${esc(i.branch)}</td>
          <td>${esc(String(i.basis))}</td><td><b>${pias(i.share_piasters)}</b></td></tr>`).join('')}
        <tr style="border-top:2px solid var(--line)"><td><b>المجموع</b></td><td></td><td></td><td><b>${pias(tot)}</b></td></tr>
        </tbody></table>
        <div style="display:flex;gap:8px;align-items:center;padding-top:10px">
          <span class="badge ok">المجموع الموزع = ${pias(tot)} = الإجمالي بالظبط</span><div class="spacer"></div>
          ${can('tips', 'create') ? '<button class="btn primary" id="tp_save">💾 حفظ التوزيع</button>' : ''}
        </div></div>`;
      const sv = $('#tp_save', c);
      if (sv) sv.onclick = async () => { sv.disabled = true; sv.textContent = '⏳ بيحفظ…'; try { await runPreview(c, true); } catch (e) { toast(e.message, 'err'); sv.disabled = false; sv.textContent = '💾 حفظ التوزيع'; } };
    } catch (e) { toast(e.message, 'err'); }
  }

  async function renderRun(c, id) {
    const d = await api('/tips/runs/' + id);
    const { run, items } = d;
    const tot = items.reduce((s, i) => s + i.share_piasters, 0);
    c.innerHTML = `
      <div class="panel"><div class="panel-head"><h2>🪙 إكراميات ${run.month} — ${esc(run.branch_name)}</h2>
        <span class="badge info">${esc(run.method_ar)}</span><div class="spacer"></div>
        ${can('tips', 'export') ? `<a class="btn" href="/api/tips/runs/${id}/csv" download>⬇️ تصدير</a>` : ''}
        <button class="btn no-print" onclick="window.print()">🖨️ طباعة</button>
      </div>
      <div class="cards" style="padding:14px 18px 0">
        <div class="stat"><div class="si">👥</div><div class="num">${items.length}</div><div class="lbl">موظف</div></div>
        <div class="stat ok"><div class="si">🪙</div><div class="num">${pias(run.total_piasters)}</div><div class="lbl">إجمالي الإكراميات</div></div>
        <div class="stat info"><div class="si">✅</div><div class="num">${pias(tot)}</div><div class="lbl">المجموع الموزع</div></div>
      </div>
      <div class="scope-line">${App.scopeChip()} <span class="hint">أنشأه ${esc(run.created_by)} في ${esc((run.created_at || '').slice(0, 16))}.</span></div>
      <div style="overflow-x:auto"><table><thead><tr><th>الموظف</th><th>الفرع</th><th>الأساس</th><th>النصيب</th></tr></thead><tbody>
        ${items.map(i => `<tr><td><b>${esc(i.name)}</b> <small class="muted">${esc(i.code)}</small></td><td>${esc(i.branch)}</td>
          <td>${esc(String(i.basis))}</td><td><b>${pias(i.share_piasters)}</b></td></tr>`).join('')}
        <tr style="border-top:2px solid var(--line)"><td><b>المجموع</b></td><td></td><td></td><td><b>${pias(tot)}</b></td></tr>
      </tbody></table></div>
      <div style="padding:12px 18px"><button class="btn" id="tp_back">→ رجوع للإكراميات</button></div>
    </div>`;
    $('#tp_back', c).onclick = () => go('tips');
  }

  async function renderAdmin(c) {
    const [pts, wts] = await Promise.all([api('/tips/points'), api('/tips/role-weights')]);
    c.innerHTML = `
      <div class="panel"><div class="panel-head"><h2>⭐ نقاط الموظفين</h2><span class="badge info">بتقبل كسور — ربع نقطة 0.25 مثلًا</span></div>
        <div class="muted" style="padding:10px 18px;font-size:var(--fh-fs-13)">النقاط بتشتغل مع طريقة «بالنقاط». اللي ملوش قيمة متسجلة يتحسب 1. كل تعديل متسجل في سجل المراجعة.</div>
        <div style="overflow-x:auto"><table><thead><tr><th>الموظف</th><th>الفرع</th><th>النقاط</th><th>آخر تعديل</th><th></th></tr></thead><tbody>
        ${pts.employees.map(e => `<tr><td><b>${esc(e.name_ar)}</b> <small class="muted">${esc(e.code)}</small></td><td>${esc(e.branch || '')}</td>
          <td><input data-pts="${e.id}" inputmode="decimal" value="${e.points}" style="max-width:90px"></td>
          <td class="muted" style="font-size:var(--fh-fs-13)">${e.updated_by ? esc(e.updated_by) + ' · ' + esc((e.updated_at || '').slice(0, 10)) : '—'}</td>
          <td><button class="btn small" data-savepts="${e.id}">حفظ</button></td></tr>`).join('')}
        </tbody></table></div>
      </div>
      <div class="panel"><div class="panel-head"><h2>🎭 أوزان الأدوار</h2><span class="badge info">بتشتغل مع طريقة «على الأدوار»</span></div>
        <div style="overflow-x:auto"><table><thead><tr><th>الدور</th><th>الوزن</th><th></th></tr></thead><tbody>
        ${wts.weights.map(w => `<tr><td><b>${esc(roleAr(w.role))}</b></td>
          <td><input data-wt="${esc(w.role)}" inputmode="decimal" value="${w.weight}" style="max-width:90px"></td>
          <td><button class="btn small" data-savewt="${esc(w.role)}">حفظ</button></td></tr>`).join('')}
        </tbody></table></div>
      </div>`;
    for (const b of c.querySelectorAll('[data-savepts]')) b.onclick = async () => {
      const inp = c.querySelector(`[data-pts="${b.dataset.savepts}"]`);
      try { const r = await api('/tips/points', { method: 'PUT', body: { employee_id: parseInt(b.dataset.savepts, 10), points: inp.value.trim() } }); toast(`اتحفظت النقاط: ${r.points}`, 'ok'); }
      catch (e) { toast(e.message, 'err'); }
    };
    for (const b of c.querySelectorAll('[data-savewt]')) b.onclick = async () => {
      const inp = c.querySelector(`[data-wt="${b.dataset.savewt}"]`);
      try { await api('/tips/role-weights', { method: 'PUT', body: { role: b.dataset.savewt, weight: inp.value.trim() } }); toast('اتحفظ الوزن', 'ok'); }
      catch (e) { toast(e.message, 'err'); }
    };
  }
})();
