'use strict';
/* v0.87: settings editors: number with unit, switch, rows tables (tax brackets, phase-out) and a 24-hour bar editor.
   Nothing here shows raw JSON: tables are converted to the same JSON string the payroll code already reads. */
(() => {
  const { esc } = App;
  const S = window.SETTINGS_SCHEMA;
  const num = (v) => (String(v).trim() === '' ? NaN : Number(v));
  const pctToFrac = (p) => Number((p / 100).toFixed(6));
  const fracToPct = (f) => Number((f * 100).toFixed(4));
  const parse = (s, d) => { try { const v = JSON.parse(s); return Array.isArray(v) ? v : d; } catch { return d; } };

  function numCheck(f, raw) {
    const n = num(raw);
    if (!Number.isFinite(n)) return 'اكتب رقم';
    if (f.int && !Number.isInteger(n)) return 'رقم صحيح بس';
    if (n < f.min || n > f.max) return `من ${f.min} إلى ${f.max}`;
    return '';
  }
  function bracketsCheck(rows) {
    if (!rows.length) return 'لازم صف واحد على الأقل';
    let prev = -1;
    for (let i = 0; i < rows.length; i++) {
      const [c, p] = rows[i], last = i === rows.length - 1;
      if (!Number.isFinite(p) || p < 0 || p > 100) return `صف ${i + 1}: النسبة من 0 إلى 100`;
      if (last) continue;
      if (!Number.isFinite(c) || c <= 0) return `صف ${i + 1}: اكتب المبلغ`;
      if (c <= prev) return `صف ${i + 1}: المبلغ لازم يكون أكبر من اللي قبله`;
      prev = c;
    }
    return '';
  }
  function phaseCheck(rows) {
    let prev = -1;
    for (let i = 0; i < rows.length; i++) {
      const [t, p] = rows[i];
      if (!Number.isFinite(t) || t <= 0) return `صف ${i + 1}: اكتب المبلغ`;
      if (t <= prev) return `صف ${i + 1}: المبلغ لازم يكون أكبر من اللي قبله`;
      if (!Number.isFinite(p) || p < 0 || p > 100) return `صف ${i + 1}: النسبة من 0 إلى 100`;
      prev = t;
    }
    return '';
  }
  function curveCheck(vals) {
    for (let i = 0; i < 24; i++) { const n = vals[i]; if (!Number.isInteger(n) || n < 0 || n > 9999) return `ساعة ${i}: رقم صحيح من 0 إلى 9999`; }
    return '';
  }

  // Builds the section cards into `host`. `settings` = [{key,value,label_ar}], returns {dirty(), invalid(), changes(), reset(), onchange}
  function build(host, settings, editable, onchange) {
    const cur = Object.fromEntries(settings.map(s => [s.key, s.value]));
    const orig = { ...cur };
    const state = {}; // key -> {get():string|null raw value string for saving, err:''}
    const errs = {};
    const known = new Set(S.SECTIONS.flatMap(s => s.fields.map(f => f.key)));
    const notify = () => onchange && onchange();
    const dis = editable ? '' : 'disabled';

    const fieldHtml = (f) => {
      const id = 'sx_' + f.key;
      const head = `<label for="${id}">${esc(f.label)}</label>`;
      const foot = `<div class="hint">${f.hint ? esc(f.hint) + ' ' : ''}الافتراضي: <bdi>${esc(fmtDef(f))}</bdi></div><div class="err" data-err="${f.key}"></div>`;
      if (f.type === 'bool') return `<div class="field sx-f"><div class="sx-sw"><label for="${id}" style="margin:0">${esc(f.label)}</label><input type="checkbox" id="${id}" data-k="${f.key}" ${dis}></div>${foot}</div>`;
      if (f.type === 'brackets' || f.type === 'phaseout') return `<div class="field sx-f sx-full">${head}<div class="sx-tbl" data-k="${f.key}" data-t="${f.type}"></div>${foot}</div>`;
      if (f.type === 'curve') return `<div class="field sx-f sx-full">${head}<div class="sx-curve" data-k="${f.key}"></div>${foot}</div>`;
      return `<div class="field sx-f">${head}<div class="sx-in"><input id="${id}" data-k="${f.key}" dir="ltr" type="text" inputmode="decimal" ${dis}><span class="sx-u">${esc(f.unit || '')}</span></div>${foot}</div>`;
    };
    const fmtDef = (f) => {
      if (f.type === 'bool') return f.def === '1' ? 'مفعّل' : 'مقفول';
      if (f.type === 'brackets') return parse(f.def, []).length + ' شرائح';
      if (f.type === 'phaseout') return parse(f.def, []).length + ' حدود';
      if (f.type === 'curve') return 'منحنى جاهز';
      return f.def + (f.unit ? ' ' + f.unit : '');
    };
    const others = settings.filter(s => !known.has(s.key));
    host.innerHTML = S.SECTIONS.map(sec => `<section class="panel sx-card" data-sec="${sec.id}"><div class="panel-head" style="flex-direction:column;align-items:flex-start;gap:2px"><h2>${esc(sec.title)}</h2><div class="sx-sub">${esc(sec.sub)}</div></div><div class="panel-body"><div class="sx-grid">${sec.fields.map(fieldHtml).join('')}</div></div></section>`).join('')
      + (others.length ? `<section class="panel sx-card"><div class="panel-head"><h2>إعدادات أخرى</h2></div><div class="panel-body"><div class="sx-grid">${others.map(s => `<div class="field sx-f"><label>${esc(s.label_ar || s.key)}</label><div class="sx-in"><input data-other="${esc(s.key)}" value="${esc(s.value)}" ${dis}></div></div>`).join('')}</div></div></section>` : '');

    const setErr = (k, m) => { errs[k] = m; const e = host.querySelector(`[data-err="${k}"]`); if (e) e.textContent = m; const inp = host.querySelector(`input[data-k="${k}"]`); if (inp) inp.style.borderColor = m ? 'var(--red)' : ''; };

    for (const sec of S.SECTIONS) for (const f of sec.fields) {
      const k = f.key;
      if (f.type === 'bool') {
        const inp = host.querySelector(`input[data-k="${k}"]`); inp.checked = cur[k] === '1';
        inp.onchange = () => { cur[k] = inp.checked ? '1' : '0'; notify(); };
      } else if (f.type === 'brackets' || f.type === 'phaseout') {
        const box = host.querySelector(`.sx-tbl[data-k="${k}"]`);
        let rows = parse(cur[k], []).map(r => [Number(r[0]), fracToPct(Number(r[1]))]);
        const isB = f.type === 'brackets';
        const sync = () => {
          const m = (isB ? bracketsCheck : phaseCheck)(rows); setErr(k, m);
          if (!m) cur[k] = JSON.stringify(rows.map((r, i) => [isB && i === rows.length - 1 ? 0 : r[0], pctToFrac(r[1])]));
          notify();
        };
        const draw = () => {
          box.innerHTML = `<table class="sx-t cardm"><thead><tr><th>#</th><th>${isB ? 'الدخل السنوي حتى (جنيه)' : 'لو الدخل السنوي فوق (جنيه)'}</th><th>${isB ? 'نسبة الضريبة (%)' : 'الشرائح الأقل من (%) بتتشال'}</th><th></th></tr></thead><tbody>${rows.map((r, i) => {
            const last = isB && i === rows.length - 1;
            const L0 = isB ? 'الدخل السنوي حتى (جنيه)' : 'لو الدخل السنوي فوق (جنيه)', L1 = isB ? 'نسبة الضريبة (%)' : 'الشرائح الأقل من (%) بتتشال';
            return `<tr><td data-l="#">${i + 1}</td><td data-l="${L0}">${last ? '<span class="sx-open">وما فوق (بدون حد)</span>' : `<input dir="ltr" inputmode="decimal" data-r="${i}" data-c="0" value="${r[0] || ''}" ${dis}>`}</td><td data-l="${L1}"><input dir="ltr" inputmode="decimal" data-r="${i}" data-c="1" value="${r[1]}" ${dis}></td><td>${editable && rows.length > 1 ? `<button type="button" class="btn small" data-del="${i}" aria-label="حذف الصف">حذف</button>` : ''}</td></tr>`;
          }).join('')}</tbody></table>${editable ? '<button type="button" class="btn small" data-add>+ إضافة صف</button>' : ''}`;
          box.querySelectorAll('input').forEach(inp => inp.oninput = () => { rows[+inp.dataset.r][+inp.dataset.c] = num(inp.value); sync(); });
          box.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { rows.splice(+b.dataset.del, 1); draw(); sync(); });
          const add = box.querySelector('[data-add]');
          if (add) add.onclick = () => {
            if (isB) { const lastRow = rows.pop(); const prev = rows.length ? rows[rows.length - 1][0] : 0; rows.push([prev + 10000, lastRow ? lastRow[1] : 0], lastRow || [0, 0]); }
            else rows.push([(rows.length ? rows[rows.length - 1][0] : 0) + 100000, 0]);
            draw(); sync();
          };
        };
        draw(); setErr(k, (isB ? bracketsCheck : phaseCheck)(rows));
      } else if (f.type === 'curve') {
        const box = host.querySelector(`.sx-curve[data-k="${k}"]`);
        let vals = parse(cur[k], new Array(24).fill(0)).map(Number); while (vals.length < 24) vals.push(0);
        const bars = () => { const mx = Math.max(1, ...vals.map(v => (Number.isFinite(v) ? v : 0))); box.querySelectorAll('.sx-bar i').forEach((b, h) => { b.style.height = Math.round(((Number.isFinite(vals[h]) ? vals[h] : 0) / mx) * 100) + '%'; }); };
        box.innerHTML = `<div class="sx-bars" dir="ltr">${vals.map((v, h) => `<div class="sx-bar"><i></i><span>${h}</span></div>`).join('')}</div><div class="sx-cells" dir="ltr">${vals.map((v, h) => `<label><span>${h}:00</span><input inputmode="numeric" data-h="${h}" value="${v}" ${dis}></label>`).join('')}</div>`;
        bars();
        box.querySelectorAll('input').forEach(inp => inp.oninput = () => { vals[+inp.dataset.h] = num(inp.value); const m = curveCheck(vals); setErr(k, m); if (!m) cur[k] = JSON.stringify(vals); bars(); notify(); });
      } else {
        const inp = host.querySelector(`input[data-k="${k}"]`); inp.value = cur[k] ?? '';
        const check = () => { const m = numCheck(f, inp.value); setErr(k, m); if (!m) cur[k] = String(Number(inp.value)); notify(); };
        inp.oninput = check;
      }
    }
    host.querySelectorAll('input[data-other]').forEach(inp => inp.oninput = () => { cur[inp.dataset.other] = inp.value; notify(); });
    return {
      changes() { const o = {}; for (const k of Object.keys(cur)) if (cur[k] !== orig[k] && !errs[k]) o[k] = cur[k]; return o; },
      invalid() { return Object.values(errs).some(Boolean); },
      errors() { return Object.entries(errs).filter(([, m]) => m); },
      commit() { Object.assign(orig, cur); },
    };
  }

  // Standalone 24-hour curve editor reused by the analytics screen.
  window.SettingsUI = { build, numCheck, bracketsCheck, phaseCheck, curveCheck, pctToFrac, fracToPct };
})();
