'use strict';
/* screen: التحليلات — lateness/absence/OT/turnover/labor-by-hour + staffing suggestion.
   Every metric shows its formula and inputs ("إزاي اتحسبت"). Suggestions only. */
(() => {
  const { state, api, toast, esc, fmtMin, fmtMoney, can } = App;
  const $ = (s, e = document) => e.querySelector(s);
  const pct = (x) => (x === null || x === undefined) ? '—' : (Math.round(x * 1000) / 10) + '%';
  const AR_DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

  const howBox = (title, lines) => `
    <details style="margin-top:8px"><summary style="cursor:pointer;color:var(--green);font-size:var(--fh-fs-13);font-weight:700">إزاي اتحسبت؟</summary>
    <div style="background:var(--bg);border:1px solid var(--line);border-radius:var(--fh-r-btn);padding:10px 12px;margin-top:6px;font-size:var(--fh-fs-13);color:var(--muted);line-height:1.9">
      <b style="color:var(--ink)">${title}</b><br>${lines.join('<br>')}
    </div></details>`;


  /* Small dependency-free SVG bar charts (RTL page, LTR hour axis). series: [{label, vals[], color}] */
  const ar = (x) => (typeof x === 'number' || /^[0-9.]+$/.test(String(x))) ? Number(x).toLocaleString('en-US', { maximumFractionDigits: 1, useGrouping: false }) : String(x);
  const barChart = (labels, series, title) => {
    const n = labels.length, W = Math.max(560, n * 34), H = 196, pl = 44, pb = 30, pt = 10;
    const max = Math.max(1, ...series.flatMap(x => x.vals.map(v => Number(v) || 0)));
    const bw = (W - pl) / n, gw = bw * 0.78, sw = gw / series.length;
    let g = '';
    for (let i = 0; i <= 4; i++) {
      const y = pt + (H - pt - pb) * (1 - i / 4);
      g += `<line x1="${pl}" x2="${W}" y1="${y}" y2="${y}" stroke="var(--line)" stroke-width="1"/><text x="${pl - 4}" y="${y + 4}" font-size="12" text-anchor="end" fill="var(--muted)">${ar(Math.round(max * i / 4))}</text>`;
    }
    series.forEach((se, si) => se.vals.forEach((v, i) => {
      const h = (H - pt - pb) * ((Number(v) || 0) / max);
      g += `<rect x="${pl + i * bw + (bw - gw) / 2 + si * sw}" y="${H - pb - h}" width="${sw - 1}" height="${h}" rx="2" fill="${se.color}"><title>${esc(se.label)} - ${esc(String(labels[i]))}: ${ar(Math.round(v * 100) / 100)}</title></rect>`;
    }));
    labels.forEach((l, i) => { if (n > 12 && i % 2) return; g += `<text x="${pl + i * bw + bw / 2}" y="${H - 10}" font-size="12" text-anchor="middle" fill="var(--muted)">${esc(ar(l))}</text>`; });
    const legend = series.map(se => `<span style="display:inline-flex;align-items:center;gap:5px;margin-inline-end:14px;font-size:var(--fh-fs-13)"><i style="width:11px;height:11px;border-radius:var(--fh-r-btn);background:${se.color};display:inline-block"></i>${esc(se.label)}</span>`).join('');
    return `<div class="panel-body" style="padding-bottom:0"><div style="font-weight:700;margin-bottom:6px">${esc(title)} <span class="badge dim">للعرض فقط</span></div>${legend}
      <div style="overflow-x:auto" dir="ltr"><svg viewBox="0 0 ${W} ${H}" width="100%" style="min-width:${Math.min(W, 560)}px;max-height:220px" role="img" aria-label="${esc(title)}">${g}</svg></div></div>`;
  };

  const lineChart = (labels, series, title) => {
    const n = labels.length, W = 620, H = 196, pl = 44, pb = 30, pt = 10;
    const max = Math.max(1, ...series.flatMap(x => x.vals.map(v => Number(v) || 0)));
    const X = (i) => pl + (W - pl - 8) * i / (n - 1), Y = (v) => pt + (H - pt - pb) * (1 - (Number(v) || 0) / max);
    let g = '';
    for (let i = 0; i <= 4; i++) { const y = pt + (H - pt - pb) * (1 - i / 4); g += `<line x1="${pl}" x2="${W}" y1="${y}" y2="${y}" stroke="var(--line)"/><text x="${pl - 4}" y="${y + 4}" font-size="12" text-anchor="end" fill="var(--muted)">${ar(Math.round(max * i / 4))}</text>`; }
    series.forEach(se => {
      const pts = se.vals.map((v, i) => `${X(i)},${Y(v)}`).join(' ');
      g += `<polygon points="${X(0)},${Y(0)} ${pts} ${X(n - 1)},${Y(0)}" fill="${se.color}" opacity=".12"/><polyline points="${pts}" fill="none" stroke="${se.color}" stroke-width="2.4" stroke-linejoin="round"/>`;
      se.vals.forEach((v, i) => { g += `<circle cx="${X(i)}" cy="${Y(v)}" r="2.6" fill="${se.color}"><title>${esc(se.label)} - ${esc(ar(labels[i]))}: ${ar(v)}</title></circle>`; });
    });
    labels.forEach((l, i) => { if (i % 2) return; g += `<text x="${X(i)}" y="${H - 10}" font-size="12" text-anchor="middle" fill="var(--muted)">${esc(ar(l))}</text>`; });
    const legend = series.map(se => `<span style="display:inline-flex;align-items:center;gap:5px;margin-inline-end:14px;font-size:var(--fh-fs-13)"><i style="width:14px;height:3px;border-radius:var(--fh-r-btn);background:${se.color};display:inline-block"></i>${esc(se.label)}</span>`).join('');
    return `<div class="panel-body" style="padding-bottom:0"><div style="font-weight:700;margin-bottom:6px">${esc(title)} <span class="badge dim">للعرض فقط</span></div>${legend}
      <div style="overflow-x:auto" dir="ltr"><svg viewBox="0 0 ${W} ${H}" width="100%" style="min-width:480px;max-height:220px" role="img" aria-label="${esc(title)}">${g}</svg></div></div>`;
  };
  const rateBars = (rows) => `<div class="panel-body">${rows.map(r => `<div style="margin:8px 0"><div style="display:flex;justify-content:space-between;font-size:var(--fh-fs-13)"><span>${r.l}</span><b>${pct(r.v)}</b></div>
    <div style="background:var(--green-soft);border-radius:var(--fh-r-btn);height:12px;overflow:hidden"><div style="width:${Math.min(100, Math.max(0, (r.v || 0) * 100))}%;height:100%;background:${r.c}"></div></div></div>`).join('')}</div>`;

  App.state.screens.analytics = {
    async render(c) {
      c.innerHTML = `<div class="panel"><div class="panel-body skeleton" style="min-height:300px"></div></div>`;
      const [o, st] = await Promise.all([api('/analytics/overview?days=30'), api('/analytics/staffing')]);
      const I = o.inputs;
      c.innerHTML = `
        <div class="panel"><div class="panel-head"><h2>📈 التحليلات (آخر 30 يوم)</h2>
          <span class="badge dim">تقديري — بيانات تجريبية</span><span class="badge dim">اقتراحات فقط — لا يتغير شيء تلقائيًا</span></div>
        </div>
        <div class="cards">
          <div class="stat warn"><div class="num">${pct(o.lateness.lateRate)}</div><div class="lbl">معدل التأخير</div></div>
          <div class="stat bad"><div class="num">${pct(o.absenteeism.rate)}</div><div class="lbl">معدل الغياب</div></div>
          <div class="stat info"><div class="num">${fmtMin(o.overtime.totalOtMin)}</div><div class="lbl">إجمالي الأوفر تايم</div></div>
          <div class="stat"><div class="num">${pct(o.turnover.rate)}</div><div class="lbl">معدل دوران العمالة</div></div>
        </div>
        <div class="panel"><div class="panel-head"><h2>📊 النسب في رسم</h2><span class="badge dim">للعرض فقط</span></div>
          ${rateBars([{ l: 'معدل التأخير', v: o.lateness.lateRate, c: 'var(--ch-b)' }, { l: 'معدل الغياب', v: o.absenteeism.rate, c: '#c0392b' }, { l: 'معدل دوران العمالة', v: o.turnover.rate, c: 'var(--ch-a)' }])}</div>
        <div class="panel"><div class="panel-head"><h2>🔍 الشرح والأرقام</h2></div><div class="panel-body">
          <p style="line-height:2">${esc(o.lateness.explain)}<br>${esc(o.absenteeism.explain)}<br>${esc(o.overtime.explain)}<br>${esc(o.turnover.explain)}</p>
          ${howBox('المدخلات والمعادلات', [
            `أيام مجدولة = ${o.lateness.daysScheduled} | معدل التأخير = أيام التأخير ÷ الأيام المجدولة = ${o.lateness.daysLate} ÷ ${o.lateness.daysScheduled}`,
            `معدل الغياب = أيام الغياب ÷ الأيام المجدولة = ${o.absenteeism.daysAbsent} ÷ ${o.absenteeism.daysScheduled}`,
            `الأوفر تايم = مجموع دقائق ما بعد نهاية الوردية + سماح = ${o.overtime.totalOtMin} دقيقة`,
            `الدوران = المغادرون ÷ متوسط العدد = ${I.inactive} ÷ ${I.headcount} (${o.turnover.estimated ? `تقديري — ${I.exitsUndated} مغادر بلا تاريخ إنهاء مسجل` : `من تواريخ إنهاء الخدمة الفعلية (${I.exitsDated} مغادر)`})`,
            `سعر الساعة التقديري = متوسط المرتب اليومي ÷ ساعات اليوم = ${fmtMoney(I.avgHourly)}/ساعة`,
          ])}
        </div></div>
        <div class="panel"><div class="panel-head"><h2>🕐 تكلفة العمالة بالساعة</h2><span class="badge dim">توزيع تقديري — النسبة من المبيعات تحسبها منظومة التكاليف</span></div>
          ${barChart(o.laborByHour.map(h => h.hour), [{ label: 'التكلفة (ج)', vals: o.laborByHour.map(h => h.cost || 0), color: 'var(--ch-a)' }], 'تكلفة العمالة بالساعة')}
          <div style="overflow-x:auto"><table><thead><tr><th>الساعة</th>${o.laborByHour.map(h => `<th>${h.hour}</th>`).join('')}</tr></thead>
          <tbody><tr><td><b>دقائق عمل</b></td>${o.laborByHour.map(h => `<td>${h.worked_min ? Math.round(h.worked_min) : '—'}</td>`).join('')}</tr>
          <tr><td><b>التكلفة</b></td>${o.laborByHour.map(h => `<td>${h.cost ? fmtMoney(h.cost) : '—'}</td>`).join('')}</tr></tbody></table></div>
          <div class="panel-body">${howBox('إزاي اتحسبت', [
            'نقرن كل بصمة حضور بأول انصراف بعدها ونوزع الدقائق على الساعات',
            `التكلفة = الدقائق ÷ 60 × ${fmtMoney(I.avgHourly)}/ساعة (متوسط تقديري)`,
          ])}</div>
        </div>
        <div class="panel"><div class="panel-head"><h2>👥 هل الجدولة تغطي الطلب؟</h2>
          <span class="badge ${st.suggestion.understaffedHours ? 'warn' : 'ok'}">${esc(st.suggestion.explain)}</span></div>
          ${lineChart(st.scheduled.map((_, h) => h), [{ label: 'مطلوب', vals: st.suggestion.rows.map(r => r.required), color: 'var(--ch-b)' }, { label: 'مجدول', vals: st.scheduled, color: 'var(--ch-a)' }], 'المطلوب مقابل المجدول بالساعة')}
          <div style="overflow-x:auto"><table><thead><tr><th>الساعة</th>${st.scheduled.map((_, h) => `<th>${h}</th>`).join('')}</tr></thead>
          <tbody>
            <tr><td><b>طلبات متوقعة</b></td>${st.forecast.map(f => `<td>${f || '—'}</td>`).join('')}</tr>
            <tr><td><b>مطلوب</b></td>${st.suggestion.rows.map(r => `<td>${r.required || '—'}</td>`).join('')}</tr>
            <tr><td><b>مجدول (${AR_DAYS[st.weekday]})</b></td>${st.scheduled.map(n => `<td>${n || '—'}</td>`).join('')}</tr>
            <tr><td><b>الفارق</b></td>${st.suggestion.rows.map(r => `<td>${r.required === 0 && r.scheduled === 0 ? '—' : r.gap < 0 ? `<span class="badge bad" dir="ltr">${r.gap}</span>` : r.gap > 0 ? `<span class="badge warn" dir="ltr">+${r.gap}</span>` : '<span class="badge ok">0</span>'}</td>`).join('')}</tr>
          </tbody></table></div>
          <div class="panel-body">
            ${howBox('إزاي اتحسبت', [
              `المطلوب = الطلبات المتوقعة ÷ قدرة الفرد (${st.capacity} طلب/ساعة) مقربًا لأعلى`,
              'المجدول = عدد الموظفين أصحاب ورديات تغطي الساعة (ورديات هذا اليوم من الأسبوع)',
              'التوقع الحالي منحنى تقديري — عند الربط الحقيقي سيأتي من مبيعات تطبيق التكاليف',
            ])}
            ${can('settings', 'edit') ? `<div class="form-grid" style="margin-top:12px">
              <div class="field"><label>قدرة الفرد (طلب/ساعة)</label><input id="an_cap" aria-label="قدرة الفرد (طلب/ساعة)" type="number" inputmode="numeric" value="${st.capacity}"></div>
              <div class="field sx-full" style="grid-column:1/-1"><label>الطلبات المتوقعة في كل ساعة</label><div class="sx-cells" dir="ltr" id="an_curve">${st.forecast.map((v, h) => `<label><span>${h}:00</span><input inputmode="numeric" data-h="${h}" value="${v}"></label>`).join('')}</div><div class="err" id="an_err" style="color:var(--red);font-size:var(--fh-fs-13)"></div></div>
            </div><button class="btn" id="anSave">حفظ التقديرات</button>` : ''}
          </div>
        </div>`;
      const sv = $('#anSave', c);
      if (sv) sv.onclick = async () => {
        const curve = [...c.querySelectorAll('#an_curve input')].map(i => Number(i.value.trim() === '' ? NaN : i.value));
        const bad = curve.findIndex(n => !Number.isInteger(n) || n < 0 || n > 9999);
        if (bad >= 0) { $('#an_err', c).textContent = `ساعة ${bad}: رقم صحيح من 0 إلى 9999`; return toast('في رقم غلط في المنحنى', 'err'); }
        await api('/payroll/settings', { method: 'PUT', body: { orders_capacity_per_hour: $('#an_cap', c).value, forecast_orders_by_hour: JSON.stringify(curve) } });
        toast('تم الحفظ', 'ok'); App.refresh();
      };
    },
  };
})();
