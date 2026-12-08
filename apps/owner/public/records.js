// Source-records drill-down: tap any number / badge / card / row -> the records behind it, then the original receipt.
(function () {
  const BRS = ['فرع ١', 'فرع ٢', 'فرع ٤', 'فرع ٣', 'فرع ٥', 'فرع ٦'];
  const ST = { delivered: 'تم التسليم', cancelled: 'ملغي', new: 'جديد', confirmed: 'تم التأكيد', preparing: 'قيد التجهيز', ready: 'جاهز', out: 'خرج للتوصيل' };
  const MODE = { delivery: 'توصيل', pickup: 'استلام' };
  const PAY = { cash: 'كاش', vcash: 'فودافون كاش', instapay: 'إنستاباي' };
  const fmt = (v, cur) => fmtN(v, v % 1 ? 2 : 0) + ' ' + (cur === 'KWD' ? 'د.ك' : 'ج.م');
  const dt = (ms) => new Intl.DateTimeFormat('ar-EG-u-nu-latn', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(ms));
  const dtl = (ms) => new Intl.DateTimeFormat('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(ms));
  let box = null, state = null, lastFocus = null;
  const range = () => {
    if (FILTER_TABS.includes(currentTab)) return periodRange();
    const f = new Date(); f.setDate(f.getDate() - (PERIOD - 1)); return { from: toISOd(f), to: toISOd(new Date()) };
  };
  function ensure() {
    if (box) return box;
    box = document.createElement('div'); box.id = 'rec-sheet'; box.hidden = true;
    box.innerHTML = '<div class="rec-back"></div><div class="rec-in" role="dialog" aria-modal="true"><div class="rec-hd"><button class="rec-x" aria-label="رجوع">‹</button><div class="rec-ttl"></div><button class="rec-c" aria-label="إغلاق">✕</button></div><div class="rec-body"></div></div>';
    document.body.appendChild(box);
    box.querySelector('.rec-back').addEventListener('click', close);
    box.querySelector('.rec-c').addEventListener('click', close);
    box.querySelector('.rec-x').addEventListener('click', back);
    document.addEventListener('keydown', e => { if (!box.hidden && e.key === 'Escape') close(); });
    return box;
  }
  function close() { if (!box) return; box.hidden = true; document.body.classList.remove('rec-open'); state = null; if (lastFocus && lastFocus.focus) try { lastFocus.focus(); } catch (e) {} }
  function back() { if (state && state.view === 'creceipt') { state.view = state.fromCost ? 'ctlist' : 'clist'; if (state.fromCost) { state.off = 0; state.acc = []; } render(); } else if (state && state.view === 'wtrace') { state.view = 'wlist'; render(); } else if (state && state.view === 'lreceipt') { state.view = 'llist'; render(); } else if (state && state.view === 'receipt' && state.params) { state.view = 'list'; render(); } else close(); }
  async function api(path, params) {
    const u = new URLSearchParams(); Object.entries(params).forEach(([k, v]) => { if (v !== '' && v != null) u.set(k, v); });
    const r = await fetch(path + '?' + u.toString(), { credentials: 'same-origin' });
    if (r.status === 401) { location.reload(); throw new Error('auth'); }
    const j = await r.json(); if (!r.ok) throw new Error(j.error || 'خطأ'); return j;
  }
  function open(title, params, opts) {
    ensure(); lastFocus = document.activeElement;
    const rg = range();
    params = Object.assign({ kind: 'orders', from: rg.from, to: rg.to }, params);
    state = { title, params, view: params.kind === 'raw' ? 'raw' : 'list', data: null, opts: opts || {} };
    box.hidden = false; document.body.classList.add('rec-open'); render();
  }
  async function render() {
    const body = box.querySelector('.rec-body'), ttl = box.querySelector('.rec-ttl'), bk = box.querySelector('.rec-x');
    bk.style.visibility = (state.view === 'receipt' || state.view === 'lreceipt' || state.view === 'wtrace') ? 'visible' : 'hidden';
    if (state.view === 'ctlist') { ttl.textContent = state.title; bk.style.visibility = 'hidden'; return ctList(body); }
    if (state.view === 'clist') { ttl.textContent = state.title; bk.style.visibility = 'hidden'; return cList(body); }
    if (state.view === 'creceipt') { ttl.textContent = 'إيصال الكاشير #' + state.no; bk.style.visibility = 'visible'; return cReceipt(body); }
    if (state.view === 'hr') { ttl.textContent = state.title; bk.style.visibility = 'hidden'; return hrView(body); }
    if (state.view === 'wlist') { ttl.textContent = state.title; return whList(body); }
    if (state.view === 'wtrace') { ttl.textContent = 'سجل الحركة #' + state.mid; return whTrace(body); }
    if (state.view === 'llist') { ttl.textContent = state.title; return liveList(body); }
    if (state.view === 'lreceipt') { ttl.textContent = 'الإيصال الأصلي #' + state.code + ' (حي)'; return liveReceipt(body); }
    if (state.view === 'raw') { ttl.textContent = state.title; bk.style.visibility = 'hidden'; return rawView(body); }
    if (state.view === 'receipt') { ttl.textContent = 'الإيصال الأصلي #' + state.code; return receipt(body); }
    ttl.textContent = state.title;
    body.innerHTML = '<div class="rec-load">جاري تحميل السجلات…</div>';
    try { state.data = await api('/api/records', state.params); } catch (e) { if (e.message !== 'auth') body.innerHTML = '<div class="rec-empty">' + esc(e.message) + '</div>'; return; }
    list(body);
  }
  const chip = (k, label, on) => `<button class="chip rec-f ${on ? 'on' : ''}" data-v="${k}">${label}</button>`;
  function list(body) {
    const d = state.data, p = state.params, rg = { from: p.from, to: p.to };
    const per = rg.from === rg.to ? arDate(rg.from) : arDate(rg.from) + ' ← ' + arDate(rg.to);
    let head = `<div class="rec-sum"><b>${fmtN(d.total)}</b> سجل${d.sum_egp != null ? ' · إجمالي ' + egpMoney(d.sum_egp) : ''}<small>${esc(per)}${p.branch ? ' · فرع ' + esc(p.branch) : ''}</small></div>`;
    if (d.kind === 'orders') {
      head += '<div class="rec-fl">' + [['', 'الكل'], ['delivered', 'تم التسليم'], ['cancelled', 'ملغي'], ['open', 'جاري']].map(([k, l]) => chip(k, l, (p.status || '') === k)).join('') + '</div>';
      head += '<input class="rec-q" type="search" placeholder="ابحث برقم الطلب أو الاسم أو التليفون" value="' + esc(p.q || '') + '">';
    }
    let rows;
    if (!d.rows.length) rows = '<div class="rec-empty">مفيش سجلات بالفلتر ده في الفترة دي.</div>';
    else if (d.kind === 'orders') {
      rows = d.rows.map(r => `<button class="rec-row ord ${r.status}" data-code="${esc(r.code)}">
        <div class="r1"><b>#${esc(r.code)}</b><span class="badge ${r.status === 'cancelled' ? 'bad' : r.status === 'delivered' ? 'ok' : 'warn'}">${ST[r.status] || esc(r.status)}</span><span class="tot">${fmt(r.total, r.currency)}</span></div>
        <div class="r2">${esc(r.name || '—')} · ${MODE[r.mode] || ''}${r.zone && r.mode === 'delivery' ? ' · ' + esc(r.zone) : ''} · ${PAY[r.pay] || esc(r.pay || '')}</div>
        <div class="r3">${esc(r.branch)} · ${dt(r.created)}${r.discount > 0 ? ' · خصم ' + fmt(r.discount, r.currency) : ''}${r.rating ? ' · تقييم ' + r.rating + '/5' : ''}</div>
        ${r.status === 'cancelled' ? `<div class="r4">${r.cancel_reason ? 'سبب الإلغاء: ' + esc(r.cancel_reason) : 'سبب الإلغاء: غير مسجّل في النظام'}</div>` : ''}</button>`).join('');
    } else rows = generic(d);
    const srcN = d.source ? `<div class="rec-src">المصدر: ${esc(d.source)}</div>` : '';
    const foot = d.total > d.rows.length ? `<div class="rec-note">معروض أحدث ${fmtN(d.rows.length)} من ${fmtN(d.total)}. ضيّق الفلتر أو الفترة لباقي السجلات.</div>` : '';
    const rn = d.kind === 'orders' && p.status === 'cancelled' && d.total ? `<div class="rec-note warn">${d.reasons_recorded ? 'سبب الإلغاء مسجّل في ' + fmtN(d.reasons_recorded) + ' من ' + fmtN(d.rows.length) + '.' : 'نظام الطلبات الحالي مش بيبعت سبب الإلغاء للمالك، فالسبب ظاهر "غير مسجّل" بدل ما نخمّنه.'}</div>` : '';
    body.innerHTML = head + srcN + rn + '<div class="rec-list">' + rows + '</div>' + foot;
    body.querySelectorAll('.rec-f').forEach(b => b.addEventListener('click', () => { state.params.status = b.dataset.v; render(); }));
    const qi = body.querySelector('.rec-q'); if (qi) { let t; qi.addEventListener('input', () => { clearTimeout(t); t = setTimeout(async () => { state.params.q = qi.value.trim(); const pos = qi.selectionStart; await render(); const n = box.querySelector('.rec-q'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } }, 350); }); }
    body.querySelectorAll('.rec-row.ord').forEach(b => b.addEventListener('click', () => { state.view = 'receipt'; state.code = b.dataset.code; render(); }));
  }
  const G = {
    complaints: r => [r.type, `${r.branch} · ${arDate(r.date)}`, r.status + (r.rating ? ' · تقييم ' + r.rating + '/5' : '')],
    inspections: r => [`درجة ${r.score}٪ · ${r.branch}`, `${arDate(r.date)} · ${esc(r.inspector || '')}`, r.notes || ''],
    expenses: r => [r.category + ' · ' + fmt(r.amount, r.currency), `${r.branch} · ${arDate(r.date)}`, r.description || ''],
    po: r => [`${r.supplier} · ${fmt(r.total, r.currency)}`, `${r.branch} · ${arDate(r.date)}`, r.status],
    inventory: r => [`${r.name} · ${fmtN(r.qty, 1)} ${r.unit}`, `${r.branch} · ${r.category}`, `الحد الأدنى ${fmtN(r.min_qty, 1)}${r.qty <= r.min_qty ? ' · تحت الحد' : ''} · تكلفة الوحدة ${fmt(r.unit_cost, r.currency)}`],
    employees: r => [r.name + ' · ' + r.role, r.branch, `${r.status} · تعيين ${arDate(r.hire_date)}`],
    attendance: r => [`${r.name} · ${r.status}`, `${r.branch} · ${arDate(r.date)}`, `${r.check_in || '—'} ← ${r.check_out || '—'}`],
    production: r => [`${r.product || '—'} · أُنتج ${fmtN(r.qty_produced)}`, `${r.branch} · ${arDate(r.date)}`, `بيع ${fmtN(r.qty_sold)} · هالك ${fmtN(r.qty_wasted)}`],
    transfers: r => [`${r.item_name} · ${fmtN(r.qty, 1)} ${r.unit}`, `من ${r.branch} · ${arDate(r.date)}`, r.status],
  };
  function generic(d) { const f = G[d.kind]; return d.rows.map(r => { const [a, b, c] = f(r); return `<div class="rec-row"><div class="r1"><b>${esc(a)}</b></div><div class="r2">${esc(b)}</div>${c ? `<div class="r3">${esc(c)}</div>` : ''}</div>`; }).join(''); }
  function rawView(body) {
    const kv = state.opts.raw || [];
    body.innerHTML = '<div class="rc"><div class="rc-top"><b>السجل الأصلي</b></div>' + kv.map(([k, v]) => `<div class="rc-r"><span>${esc(k)}</span><span class="num">${esc(v)}</span></div>`).join('') + '</div><div class="rec-note">ده السطر زي ما وصل لتطبيق المالك من مصدره' + (state.opts.src ? ' (' + esc(state.opts.src) + ')' : '') + '. مفيش تفاصيل أعمق متخزنة عندنا لنوع السجل ده.</div>';
  }
  async function receipt(body) {
    body.innerHTML = '<div class="rec-load">جاري تحميل الإيصال…</div>';
    let j; try { j = await api('/api/receipt', { code: state.code }); } catch (e) { body.innerHTML = '<div class="rec-empty">' + esc(e.message) + '</div>'; return; }
    const o = j.order, c = o.currency, cx = o.status === 'cancelled';
    const row = (a, b, cls) => `<div class="rc-r ${cls || ''}"><span>${a}</span><span class="num">${b}</span></div>`;
    const prof = j.canSeeCost && o.cost != null && !cx ? row('تكلفة الأصناف (للمالك فقط)', fmt(o.cost, c)) + row('ربح الطلب', fmt(o.total - o.cost, c)) : '';
    body.innerHTML = `<div class="rc" id="rc-print">
      <div class="rc-top"><b>نور البحر · فرع ${esc(o.branch)}</b><span class="badge ${cx ? 'bad' : o.status === 'delivered' ? 'ok' : 'warn'}">${ST[o.status] || esc(o.status)}</span></div>
      <div class="rc-meta">طلب #${esc(o.code)} · ${dtl(o.created)}</div>
      <div class="rc-box"><div>${esc(o.name || '—')}${o.phone ? ' · <span dir="ltr">' + esc(o.phone) + '</span>' : ''}</div>
        <div>${MODE[o.mode] || ''}${o.mode === 'delivery' ? ' · ' + esc(o.zone || '') + (o.address ? ' · ' + esc(o.address) : '') : ''}</div>
        <div>الدفع: ${PAY[o.pay] || esc(o.pay || '')}</div>${o.notes ? '<div>ملاحظة العميل: ' + esc(o.notes) + '</div>' : ''}</div>
      ${cx ? `<div class="rc-cx"><b>سبب الإلغاء</b><div>${o.cancel_reason ? esc(o.cancel_reason) : 'غير مسجّل في النظام'}</div>${o.cancel_reason ? '' : '<small>مفيش سبب اتبعت لتطبيق المالك مع الطلب ده. وقت الإلغاء كمان مش مسجّل.</small>'}${o.pay !== 'cash' ? '<small>الدفع كان إلكتروني (' + PAY[o.pay] + '): راجع إن المبلغ اتردّ للعميل.</small>' : ''}</div>` : ''}
      <div class="rc-items">${j.items.map(i => `<div class="rc-i"><span>${esc(i.name)}</span><span class="num">${fmtN(i.qty)} × ${fmtN(i.price, i.price % 1 ? 2 : 0)}</span><span class="num">${fmt(i.qty * i.price, c)}</span></div>`).join('') || '<div class="rec-empty">مفيش أصناف مسجّلة</div>'}</div>
      ${j.items.some(i => !i.price) ? '<div class="rec-note">فيه صنف سعره مش مسجّل في بيانات الطلب (صنف بالوزن)، فمجموعه ظاهر صفر.</div>' : ''}${row('المجموع الفرعي', fmt(o.subtotal, c))}${o.discount > 0 ? row('خصم' + (o.coupon ? ' (' + esc(o.coupon) + ')' : ''), '-' + fmt(o.discount, c)) : ''}${o.fee > 0 ? row('رسوم التوصيل', fmt(o.fee, c)) : ''}${o.pack > 0 ? row('تعبئة', fmt(o.pack, c)) : ''}
      ${row('الإجمالي', fmt(o.total, c), 'tot')}${prof}
      ${o.rating ? row('تقييم العميل', o.rating + ' / 5') : ''}
      ${j.messages.length ? '<div class="rc-sec">رسائل الطلب</div>' + j.messages.map(m => `<div class="rc-msg"><small>${dt(m.created)} · ${esc(m.kind || '')}</small><div>${esc(m.body)}</div></div>`).join('') : ''}
      <div class="rc-foot">المصدر: ${esc(j.source || '')}</div><div class="rc-foot">آخر تحديث للحالة: ${dtl(o.updated)}</div></div>
      <div class="rc-act"><button class="chip" id="rc-copy">نسخ ملخص</button><button class="chip" id="rc-print-b">طباعة</button></div>`;
    body.querySelector('#rc-print-b').addEventListener('click', () => { document.body.classList.add('rec-printing'); window.print(); setTimeout(() => document.body.classList.remove('rec-printing'), 500); });
    body.querySelector('#rc-copy').addEventListener('click', async () => {
      const t = `إيصال #${o.code} · فرع ${o.branch}\n${dtl(o.created)}\n${ST[o.status] || o.status} · ${MODE[o.mode] || ''} · ${PAY[o.pay] || o.pay}\n` + j.items.map(i => `${i.qty} × ${i.name} = ${fmt(i.qty * i.price, c)}`).join('\n') + `\nالإجمالي: ${fmt(o.total, c)}` + (cx ? `\nسبب الإلغاء: ${o.cancel_reason || 'غير مسجّل'}` : '');
      try { await navigator.clipboard.writeText(t); toast('اتنسخ الملخص'); } catch (e) { toast('النسخ مش متاح في المتصفح ده', false); }
    });
  }


  // ---- live ordering-app records (real source, side by side with the demo copy) ----
  function openLive(status) {
    ensure(); lastFocus = document.activeElement;
    state = { title: status === 'cancelled' ? 'الطلبات الملغية · حيّ من تطبيق الطلبات' : 'الطلبات · حيّ من تطبيق الطلبات', view: 'llist', lstatus: status || '', params: null, opts: {} };
    box.hidden = false; document.body.classList.add('rec-open'); render();
  }
  async function liveList(body) {
    body.innerHTML = '<div class="rec-load">جاري تحميل الطلبات من تطبيق الطلبات…</div>';
    let d; try { d = await api('/api/live-orders', { status: state.lstatus }); } catch (e) { if (e.message !== 'auth') body.innerHTML = '<div class="rec-empty">تطبيق الطلبات الحي مش متاح دلوقتي: ' + esc(e.message) + '</div>'; return; }
    const rows = d.rows.map(o => `<button class="rec-row ord" data-code="${esc(o.code)}"><div class="r1"><b>#${esc(o.code)}</b><span class="badge ${o.status === 'cancelled' ? 'bad' : o.status === 'delivered' ? 'ok' : 'warn'}">${ST[o.status] || esc(o.status)}</span></div><div class="r2">${esc(o.branch)} · ${MODE[o.mode] || ''} · ${fmt(o.total)}</div><div class="r3">${o.status === 'cancelled' ? 'السبب: ' + (o.cancel_reason ? esc(o.cancel_reason) : 'غير مسجّل') : dtl(Date.parse(o.created))}</div></button>`).join('');
    body.innerHTML = `<div class="rec-src">المصدر: ${esc(d.source)}${d.demo ? ' · بيانات تجريبية' : ''}</div><div class="rec-n">${fmtN(d.total)} طلب</div><div class="rec-list">${rows || '<div class="rec-empty">مفيش طلبات</div>'}</div>`;
    body.querySelectorAll('.rec-row.ord').forEach(b => b.addEventListener('click', () => { state.view = 'lreceipt'; state.code = b.dataset.code; render(); }));
  }
  async function liveReceipt(body) {
    body.innerHTML = '<div class="rec-load">جاري تحميل الإيصال…</div>';
    let j; try { j = await api('/api/live-order', { code: state.code }); } catch (e) { body.innerHTML = '<div class="rec-empty">' + esc(e.message) + '</div>'; return; }
    const o = j.order, cx = o.status === 'cancelled';
    const row = (a, b, cls) => `<div class="rc-r ${cls || ''}"><span>${a}</span><span class="num">${b}</span></div>`;
    body.innerHTML = `<div class="rc">
      <div class="rc-top"><b>نور البحر · فرع ${esc(o.branch)}</b><span class="badge ${cx ? 'bad' : o.status === 'delivered' ? 'ok' : 'warn'}">${ST[o.status] || esc(o.status)}</span></div>
      <div class="rc-meta">طلب #${esc(o.code)} · ${dtl(Date.parse(o.created))}</div>
      <div class="rc-box"><div>${esc(o.name || '—')}${o.phone ? ' · <span dir="ltr">' + esc(o.phone) + '</span>' : ''}</div><div>${MODE[o.mode] || ''}${o.address ? ' · ' + esc(o.address) : ''}</div><div>الدفع: ${PAY[o.pay] || esc(o.pay || '')}</div></div>
      ${cx ? `<div class="rc-cx"><b>سبب الإلغاء</b><div>${o.cancel_reason ? esc(o.cancel_reason) : 'غير مسجّل في تطبيق الطلبات'}</div></div>` : ''}
      <div class="rc-items">${o.items.map(i => `<div class="rc-i"><span>${esc(i.name)}</span><span class="num">${fmtN(i.qty)} × ${fmtN(i.price)}</span><span class="num">${fmt(i.qty * i.price)}</span></div>`).join('')}</div>
      ${row('المجموع الفرعي', fmt(o.subtotal))}${o.discount > 0 ? row('خصم', '-' + fmt(o.discount)) : ''}${o.fee > 0 ? row('رسوم التوصيل', fmt(o.fee)) : ''}${o.pack > 0 ? row('تعبئة', fmt(o.pack)) : ''}${row('الإجمالي', fmt(o.total), 'tot')}
      ${o.sale_events.length ? '<div class="rc-sec">أحداث البيع المرتبطة</div>' + o.sale_events.map(e => `<div class="rc-msg"><small>${esc(typeof e === 'string' ? e : (e.event_key || e.id || JSON.stringify(e)))}</small></div>`).join('') : ''}
      <div class="rc-foot">المصدر: ${esc(j.source)}${j.demo ? ' · بيانات تجريبية' : ''}</div><div class="rc-foot">آخر تحديث للحالة: ${dtl(Date.parse(o.updated))}</div></div>`;
  }

  // ---- live warehouse moves -> trace ----
  const WK = { in: 'استلام', out: 'صرف لفرع', waste: 'هالك', count: 'جرد', adjust: 'تسوية' };
  function openWh(kind) {
    ensure(); lastFocus = document.activeElement;
    state = { title: 'حركات المستودع · حيّ من تطبيق المستودع', view: 'wlist', wkind: kind || '', params: null, opts: {} };
    box.hidden = false; document.body.classList.add('rec-open'); render();
  }
  async function whList(body) {
    body.innerHTML = '<div class="rec-load">جاري تحميل الحركات من المستودع…</div>';
    let d; try { d = await api('/api/wh-moves', { kind: state.wkind }); } catch (e) { if (e.message !== 'auth') body.innerHTML = '<div class="rec-empty">تطبيق المستودع مش متاح دلوقتي: ' + esc(e.message) + '</div>'; return; }
    const rows = d.moves.map(m => `<button class="rec-row wm" data-id="${m.id}"><div class="r1"><b>#${m.id} · ${esc(m.item)}</b><span class="badge ${m.kind === 'waste' ? 'bad' : m.kind === 'in' ? 'ok' : 'warn'}">${WK[m.kind] || esc(m.kind)}</span></div><div class="r2">${fmtN(m.qty)} ${esc(m.unit || '')}${m.value != null ? ' · ' + fmt(m.value) : ''}${m.branch ? ' · ' + esc(m.branch) : ''}</div><div class="r3">${dtl(Date.parse(m.ts))}${m.reason ? ' · ' + esc(m.reason) : ''}</div></button>`).join('');
    body.innerHTML = `<div class="rec-src">المصدر: ${esc(d.source)}${d.demo ? ' · بيانات تجريبية' : ''}</div><div class="rec-n">${fmtN(d.total)} حركة</div><div class="rec-list">${rows || '<div class="rec-empty">مفيش حركات مسجّلة لسه</div>'}</div>`;
    body.querySelectorAll('.rec-row.wm').forEach(b => b.addEventListener('click', () => { state.view = 'wtrace'; state.mid = b.dataset.id; render(); }));
  }
  async function whTrace(body) {
    body.innerHTML = '<div class="rec-load">جاري تحميل السجل…</div>';
    let j; try { j = await api('/api/wh-trace', { move: state.mid }); } catch (e) { body.innerHTML = '<div class="rec-empty">' + esc(e.message) + '</div>'; return; }
    const m = j.move || {}, row = (a, b) => b == null || b === '' ? '' : `<div class="rc-r"><span>${a}</span><span class="num">${b}</span></div>`;
    const push = j.cost_app_push;
    body.innerHTML = `<div class="rc"><div class="rc-top"><b>${esc(m.item || '')}</b><span class="badge ${m.kind === 'waste' ? 'bad' : 'ok'}">${WK[m.kind] || esc(m.kind)}</span></div>
      <div class="rc-meta">${esc(j.source_ref || '')} · ${dtl(Date.parse(m.ts))}</div>
      ${row('الكمية', fmtN(m.qty) + ' ' + esc(m.unit || ''))}${row('تكلفة الوحدة', m.unit_cost != null ? fmt(m.unit_cost) : '')}${row('السبب', esc(m.reason || ''))}${row('الفرع', esc(m.branch || ''))}${row('المورّد', esc(m.supplier || ''))}${row('بواسطة', esc(m.user || ''))}${row('ملاحظة', esc(m.note || ''))}
      ${j.lot ? '<div class="rc-sec">الدفعة</div>' + row('رقم الدفعة', '#' + j.lot.id) + row('تاريخ الاستلام', dtl(Date.parse(j.lot.received_at))) + row('الصلاحية', j.lot.expires_at ? dtl(Date.parse(j.lot.expires_at)) : 'لا يوجد') : ''}
      ${j.po ? '<div class="rc-sec">أمر الشراء</div>' + row('رقم الأمر', '#' + esc(j.po.id || '')) : '<div class="rec-note">الحركة دي مش مربوطة بأمر شراء.</div>'}
      ${push ? '<div class="rc-sec">وصولها لتطبيق التكاليف</div><div class="rc-msg">' + esc(typeof push === 'string' ? push : JSON.stringify(push)) + '</div>' : ''}
      ${(j.audit || []).length ? '<div class="rc-sec">سجل التدقيق</div>' + j.audit.map(a => `<div class="rc-msg"><small>${dt(Date.parse(a.ts))} · ${esc(a.user)} (${esc(a.role)})</small><div>${esc(a.action)}</div></div>`).join('') : ''}
      <div class="rc-foot">المصدر: ${esc(j.source)}${j.demo ? ' · بيانات تجريبية' : ''}</div></div>`;
  }

  // ---- HR labor-cost trace ----
  function openHr(id, name) {
    ensure(); lastFocus = document.activeElement;
    state = { title: 'سجل العمالة · ' + name, view: 'hr', hid: id, params: null, opts: {} };
    box.hidden = false; document.body.classList.add('rec-open'); render();
  }
  async function hrView(body) {
    body.innerHTML = '<div class="rec-load">جاري تحميل السجل من الموارد البشرية…</div>';
    let j; try { j = await api('/api/hr-trace', { id: state.hid }); } catch (e) { if (e.message !== 'auth') body.innerHTML = '<div class="rec-empty">تطبيق الموارد البشرية مش متاح دلوقتي: ' + esc(e.message) + '</div>'; return; }
    const t = j.trace || {}, emps = t.employees || [];
    const tot = (k) => emps.reduce((a, e) => a + (+e[k] || 0), 0);
    body.innerHTML = `<div class="rec-src">المصدر: ${esc(j.source)} · ${esc(j.id)}</div>
      <div class="rc"><div class="rc-top"><b>${esc(t.month || '')} · ${esc(t.branch || '')}</b><span class="badge warn">${esc(t.run_status || '')}</span></div>
      <div class="rc-meta">عدد الموظفين: ${fmtN(t.headcount || emps.length)}</div>
      ${emps.length ? emps.map(e => `<div class="rec-row"><div class="r1"><b>${esc(e.employee_code)}</b></div><div class="r2">حضور ${fmtN(e.days_worked)} يوم · غياب ${fmtN(e.absent_days)} · تأخير ${fmtN(e.late_min)} د · إضافي ${fmtN(e.ot_min)} د</div></div>`).join('') : '<div class="rec-empty">مفيش سجلات تفصيلية</div>'}
      ${emps.length ? `<div class="rc-r tot"><span>الإجمالي</span><span class="num">${fmtN(tot('days_worked'))} يوم · ${fmtN(tot('absent_days'))} غياب</span></div>` : ''}
      <div class="rc-foot">بيانات تجريبية · بدون أسماء أو رواتب</div></div>`;
  }

  // ---- cashier receipts (events from cost, originals from cashier) ----
  function openCashier() {
    ensure(); lastFocus = document.activeElement;
    state = { title: 'إيصالات الكاشير · حيّ', view: 'clist', params: null, opts: {} };
    box.hidden = false; document.body.classList.add('rec-open'); render();
  }
  async function cList(body) {
    body.innerHTML = '<div class="rec-load">جاري تحميل أحداث الكاشير…</div>';
    let d; try { d = await api('/api/cashier-events', {}); } catch (e) { if (e.message !== 'auth') body.innerHTML = '<div class="rec-empty">' + esc(e.message) + '</div>'; return; }
    state.ev = {}; d.rows.forEach(e => { state.ev[e.order_id] = e; });
    body.innerHTML = `<div class="rec-src">المصدر: ${esc(d.source)} · الضغط يفتح الإيصال الأصلي من الكاشير</div><div class="rec-n">${fmtN(d.total)} حدث</div><div class="rec-list">${d.rows.map(e => `<button class="rec-row cr" data-no="${esc(e.order_id)}"><div class="r1"><b>#${esc(e.order_id)}</b><span class="badge ${e.status === 'paid' ? 'ok' : 'warn'}">${esc(e.status)}</span></div><div class="r2">${esc(e.branch)} · ${PAY[e.payment] || esc(e.payment || '')} · ${fmt(e.net)}</div><div class="r3">${dtl(Date.parse(e.ts))}${e.demo ? ' · تجريبي' : ''}</div></button>`).join('') || '<div class="rec-empty">مفيش أحداث</div>'}</div>`;
    body.querySelectorAll('.rec-row.cr').forEach(b => b.addEventListener('click', () => { state.view = 'creceipt'; state.no = b.dataset.no; render(); }));
  }
  async function cReceipt(body) {
    body.innerHTML = '<div class="rec-load">جاري تحميل الإيصال…</div>';
    let j; try { j = await api('/api/cashier-receipt', { no: state.no }); } catch (e) { body.innerHTML = '<div class="rec-empty">' + esc(e.message) + '</div>'; return; }
    const o = j.order, ev = (state.ev || {})[o.receipt_no];
    const row = (a, b, cls) => `<div class="rc-r ${cls || ''}"><span>${a}</span><span class="num">${b}</span></div>`;
    const diff = ev && (ev.status !== o.status || Math.abs((+ev.net || 0) - (+o.total || 0)) > 0.5) ? `<div class="rec-note">تنبيه: حدث البيع اللي وصل للتكاليف (${esc(ev.status)} · ${fmt(ev.net)}) مش مطابق لحالة الإيصال في الكاشير (${esc(o.status)} · ${fmt(o.total)}). افتح الاثنين وراجع قبل ما تعتمد على الرقم.</div>` : '';
    body.innerHTML = `<div class="rc"><div class="rc-top"><b>نور البحر · فرع ${esc(o.branch)}</b><span class="badge ${o.status === 'paid' ? 'ok' : 'warn'}">${esc(o.status)}</span></div>
      <div class="rc-meta">إيصال ${esc(o.receipt_no)} · ${esc(o.created_at)}</div>${diff}
      <div class="rc-box"><div>الكاشير: ${esc(o.cashier || '—')} · وردية ${esc(o.shift_id || '—')}</div><div>${esc(o.order_type || '')}</div></div>
      <div class="rc-items">${o.items.map(i => `<div class="rc-i"><span>${esc(i.name)}</span><span class="num">${fmtN(i.qty)} × ${fmtN(i.unit_price)}</span><span class="num">${fmt(i.total)}</span></div>`).join('')}</div>
      ${row('المجموع الفرعي', fmt(o.subtotal))}${o.discount > 0 ? row('خصم', '-' + fmt(o.discount)) : ''}${o.delivery_fee > 0 ? row('رسوم التوصيل', fmt(o.delivery_fee)) : ''}${row('الإجمالي', fmt(o.total), 'tot')}
      ${o.payments.length ? o.payments.map(p => row('دفع: ' + (PAY[p.method] || esc(p.method)), fmt(p.amount))).join('') : '<div class="rec-note">مفيش دفعات مسجّلة على الإيصال ده في الكاشير.</div>'}
      <div class="rc-foot">المصدر: ${esc(j.source)} · بيانات تجريبية</div></div>`;
  }

  // ---- cost-app trace (tap a cost number -> its source records) ----
  const CT = { revenue: 'الإيراد', cogs: 'تكلفة المبيعات', waste: 'الهالك', stock_in: 'استلام الخامات', labor: 'العمالة' };
  function openCost(metric, demo) {
    ensure(); lastFocus = document.activeElement;
    state = { title: (CT[metric] || metric) + ' · سجلات المصدر', view: 'ctlist', metric, demo: demo || 'all', off: 0, acc: [], params: null, opts: {} };
    box.hidden = false; document.body.classList.add('rec-open'); render();
  }
  async function ctList(body) {
    body.innerHTML = '<div class="rec-load">جاري تحميل السجلات من التكاليف…</div>';
    let d; try { d = await api('/api/cost-trace', { metric: state.metric, demo: state.demo, offset: state.off, limit: 100 }); } catch (e) { if (e.message !== 'auth') body.innerHTML = '<div class="rec-empty">تطبيق التكاليف مش متاح دلوقتي: ' + esc(e.message) + '</div>'; return; }
    state.acc = state.off ? state.acc.concat(d.records || []) : (d.records || []); state.d = d;
    paintCt(body);
  }
  function paintCt(body) {
    const d = state.d, recs = state.acc;
    const sec = (d.real_total != null || d.demo_total != null) ? `<div class="rec-sum"><div>الإجمالي: <b>${fmt(d.total)}</b> · ${fmtN(d.count)} سجل</div>${d.real_total != null ? `<div>حقيقي من الكاشير: <b>${fmt(d.real_total)}</b> · تجريبي: ${fmt(d.demo_total || 0)}</div>` : ''}<div class="note">${esc(d.from || '')} → ${esc(d.to || '')}</div></div>` : `<div class="rec-sum"><div>الإجمالي: <b>${fmt(d.total)}</b> · ${fmtN(d.count)} سجل</div><div class="note">${esc(d.from || '')} → ${esc(d.to || '')}</div></div>`;
    const flt = (d.real_total != null) ? `<div class="rec-filters">${[['all', 'الكل'], ['0', 'حقيقي فقط'], ['1', 'تجريبي فقط']].map(([k, l]) => `<button class="chip rec-f ${state.demo === k ? 'on' : ''}" data-dm="${k}">${l}</button>`).join('')}</div>` : '';
    const nl = (d.not_linked || []).map(t => `<div class="rec-note">غير مربوط: ${esc(t)}</div>`).join('');
    const title = (r) => r.order_id ? '#' + r.order_id : r.item ? r.item : r.branch || r.source_ref;
    const val = (r) => r.net != null ? fmt(r.net) : r.cogs != null ? fmt(r.cogs) : r.cost != null ? fmt(r.cost) : r.estimated_cost != null ? fmt(r.estimated_cost) : r.qty != null && r.unit_cost != null ? fmt(r.qty * r.unit_cost) : '';
    const det = (r) => [r.branch, r.item && r.order_id ? r.item : '', r.qty != null ? fmtN(r.qty) + ' وحدة' : '', r.reason, r.payment ? (PAY[r.payment] || r.payment) : '', r.status, r.revenue != null && r.cogs != null ? 'إيراد ' + fmt(r.revenue) : '', r.employees != null ? r.employees + ' موظف' : '', r.note].filter(Boolean).map(esc).join(' · ');
    const rows = recs.map((r, i) => { const tap = r.order_id && /^[A-Z]{2}-\d+$/.test(r.order_id); return `<${tap ? 'button' : 'div'} class="rec-row ${tap ? 'ctap' : ''}" ${tap ? `data-no="${esc(r.order_id)}"` : ''}><div class="r1"><b>${esc(title(r))}</b><span class="badge ${r.demo === true ? 'warn' : r.demo === false ? 'ok' : ''}">${r.demo === true ? 'تجريبي' : r.demo === false ? 'حقيقي' : esc(String(r.source_app || '').slice(0, 28))}</span></div><div class="r2">${val(r)}${det(r) ? ' · ' + det(r) : ''}</div><div class="r3">${r.ts ? dtl(Date.parse(r.ts)) + ' · ' : ''}<small dir="ltr">${esc(String(r.source_ref || '').slice(0, 60))}</small> · ${esc(String(r.source_app || '').slice(0, 30))}</div></${tap ? 'button' : 'div'}>`; }).join('');
    const more = recs.length < d.count ? `<button class="chip" id="ct-more">عرض المزيد (${fmtN(d.count - recs.length)})</button>` : '';
    body.innerHTML = `<div class="rec-src">المصدر: ${esc(d.source)} · كل سجل بمرجعه الأصلي</div>${sec}${flt}${nl}<div class="rec-list">${rows || '<div class="rec-empty">مفيش سجلات</div>'}</div>${more}`;
    body.querySelectorAll('[data-dm]').forEach(b => b.addEventListener('click', () => { state.demo = b.dataset.dm; state.off = 0; render(); }));
    const mb = body.querySelector('#ct-more'); if (mb) mb.addEventListener('click', () => { state.off = recs.length; ctList(body); });
    body.querySelectorAll('.rec-row.ctap').forEach(b => b.addEventListener('click', () => { state.ev = {}; state.view = 'creceipt'; state.no = b.dataset.no; state.fromCost = true; render(); }));
  }

  // ---- wiring ----
  const nm = (t) => BRS.concat(((window._cmp && window._cmp.branches) || []).map(b => b.name)).find(n => n && t.includes(n)) || '';
  // KPI / hero card label -> records
  const KPI = [
    [/طلبات ملغية|نسبة الإلغاء|ملغي/, { status: 'cancelled' }, 'الطلبات الملغية'],
    [/طلبات التوصيل/, { status: 'delivered', mode: 'delivery' }, 'طلبات التوصيل المكتملة'],
    [/رسوم التوصيل|زمن التوصيل/, { status: 'delivered', mode: 'delivery' }, 'طلبات التوصيل المكتملة'],
    [/طلبات الاستلام|زمن تجهيز الاستلام/, { status: 'delivered', mode: 'pickup' }, 'طلبات الاستلام المكتملة'],
    [/إيراد اليوم|فواتير الفترة|متوسط الفاتورة|عدد الطلبات|متوسط الطلب|تكلفة الأكل|التكلفة الأولية|تكلفة المبيعات|مجمل الربح|هامش الربح|عملاء الفترة|متوسط إنفاق/, { status: 'delivered' }, 'الطلبات المكتملة'],
    [/المشتريات/, { kind: 'po' }, 'أوامر الشراء'],
    [/الهالك|الاستهلاك/, { kind: 'production' }, 'سجل الإنتاج والهالك'],
    [/نسبة العمالة/, { kind: 'employees' }, 'الموظفين'],
  ];
  const KIND_T = { orders: 'الطلبات', po: 'أوامر الشراء', production: 'سجل الإنتاج', employees: 'الموظفين', attendance: 'الحضور', expenses: 'المصروفات', complaints: 'الشكاوى', inspections: 'تقارير التفتيش', inventory: 'المخزون', transfers: 'التحويلات بين الفروع' };
  const bind = (el, title, params, extra) => {
    if (el.dataset.rec) return; el.dataset.rec = '1'; el.dataset.drill = 'rec'; el.dataset.rowdrill = 'rec';
    el.classList.add('drill', 'drill-row', 'has-rec'); el.setAttribute('role', 'button'); el.tabIndex = 0;
    const go = (e) => { if (e) { e.stopPropagation(); } open(title, Object.assign({}, params), extra); };
    el.addEventListener('click', go);
    el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(e); } });
  };
  const H2 = (el) => ((el.closest('.panel') || {}).querySelector && el.closest('.panel').querySelector('h2') || {}).textContent || '';
  const norm = (t) => String(t || '').replace(/\s+/g, '');
  const AR_M = { 'يناير': 1, 'فبراير': 2, 'مارس': 3, 'أبريل': 4, 'مايو': 5, 'يونيو': 6, 'يوليو': 7, 'أغسطس': 8, 'سبتمبر': 9, 'أكتوبر': 10, 'نوفمبر': 11, 'ديسمبر': 12 };
  const dayIn = (t) => { const m = String(t).match(/(\d{1,2})\s+(يناير|فبراير|مارس|أبريل|مايو|يونيو|يوليو|أغسطس|سبتمبر|أكتوبر|نوفمبر|ديسمبر)\s+(\d{4})/); return m ? `${m[3]}-${String(AR_M[m[2]]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}` : ''; };
  const HDR = [
    [/ملغ/, 'orders', { status: 'cancelled' }], [/مصروف|مصاريف/, 'expenses', {}], [/الشكاو/, 'complaints', {}], [/الهالك|مُنتج|منتج/, 'production', {}],
    [/الحضور|حاضر|غياب|غائب/, 'attendance', {}], [/الرواتب|راتب/, 'employees', {}], [/تفتيش|جودة|صحة/, 'inspections', {}],
    [/توصيل/, 'orders', { status: 'delivered', mode: 'delivery' }], [/استلام/, 'orders', { status: 'delivered', mode: 'pickup' }],
    [/إيراد|مبيعات|طلبات|فواتير|الطلب|متوسط|ربح|هامش|كوبون|خصم|رسوم|عملاء/, 'orders', { status: 'delivered' }],
  ];
  const rawOf = (tr, hs) => [...tr.children].map((td, i) => [hs[i] || ('عمود ' + (i + 1)), td.textContent.trim().replace(/\s+/g, ' ')]).filter(x => x[1]);
  function tables(tabName, c) {
    c.querySelectorAll('.panel table').forEach(t => {
      if (t.closest('.ana-hm')) return;
      const h2 = H2(t), hs = [...t.querySelectorAll('tr:first-child th')].map(h => h.textContent.trim());
      t.querySelectorAll('tr').forEach(tr => {
        if (tr.querySelector('th') || tr.dataset.rec || tr.querySelector('button,a,input,select') || tr.children.length < 2) return;
        const cells = [...tr.children], txt = tr.textContent, first = cells[0].textContent.trim();
        if (/لا توجد|لا يوجد/.test(txt)) return;
        const b = nm(txt); let kind = null, p = {}, title = '';
        const code = (first.match(/^#?(\d{3,6})$/) || [])[1];
        if (code && tabName === 'orders' && /الطلب/.test(hs[0] || '')) { kind = 'orders'; p = { q: code }; title = 'الطلب #' + code; }
        else if (tabName === 'costs' && !b && /أسعار الخامات|فرق الجرد|ربحية|الخامات/.test(h2)) { kind = 'raw'; title = first || 'السجل'; }
        else if (/أوامر الشراء/.test(h2)) { kind = 'po'; p = b ? { branch: b } : {}; const sup = cells.map(x => x.textContent.trim())[hs.findIndex(x => /المورد/.test(x))]; if (sup) p.q = sup; title = 'أوامر الشراء' + (sup ? ' · ' + sup : ''); }
        else if (/التحويلات/.test(h2)) { kind = 'transfers'; p = {}; title = 'التحويلات بين الفروع'; }
        else if (/[:：]|منخفض|انتباه/.test(first) && /تنبيهات/.test(h2)) { kind = 'raw'; title = first.slice(0, 40); }
        else if (/أسعار الخامات|فرق الجرد|الخامات|المخزن|المخزون/.test(h2)) { kind = 'inventory'; p = b ? { branch: b } : { q: first.replace(/\s*\(.*$/, '').replace(/\s*[+\-−‎].*$/, '').trim() }; title = 'المخزون · ' + (b || first); }
        else if (/المبيعات حسب|ربحية الأصناف/.test(h2)) { kind = 'orders'; p = { status: 'delivered', item: first }; title = 'الطلبات اللي فيها ' + first; }
        else if (/أعلى العملاء/.test(h2)) { kind = 'orders'; p = { status: '', q: (cells[1] && cells[1].textContent.trim()) || first }; title = 'طلبات ' + first; }
        else if (/مناطق|منطقة/.test(h2) || /^المنطقة$/.test(hs[0] || '')) { kind = 'orders'; p = { status: 'delivered', mode: 'delivery', zone: first }; title = 'طلبات منطقة ' + first; }
        else if (/كوبون|العروض/.test(h2) && /^[A-Z0-9]{4,}$/i.test(first)) { kind = 'orders'; p = { status: 'delivered', coupon: first }; title = 'طلبات الكوبون ' + first; }
        else if (/الذروة/.test(h2) && /^\d{1,2}:00$/.test(first)) { kind = 'orders'; p = { status: 'delivered', hour: parseInt(first, 10) }; title = 'طلبات الساعة ' + first; }
        else if (/الإنتاج حسب الصنف/.test(h2)) { kind = 'production'; p = { q: first }; title = 'سجل إنتاج ' + first; }
        else if (/الأكثر بيعاً حسب الفرع/.test(h2)) { kind = 'orders'; const f = new Date(); f.setDate(f.getDate() - 29); p = { status: 'delivered', item: first, from: toISOd(f), to: toISOd(new Date()) }; if (b) p.branch = b; title = 'طلبات ' + first; }
        else if (/تفتيش/.test(h2)) { kind = 'inspections'; p = b ? { branch: b } : {}; title = 'تقارير التفتيش' + (b ? ' · ' + b : ''); }
        else if (/الشكاوى/.test(h2)) { kind = 'complaints'; p = b ? { branch: b } : {}; title = 'الشكاوى' + (b ? ' · ' + b : ''); }
        else if (/سندات|قيود|ميزان|التدفق|نقد/.test(h2) || tabName === 'finance' && !b) { kind = 'raw'; title = first || 'السجل'; }
        else if (tabName === 'hr' && b) { kind = 'employees'; p = { branch: b }; title = 'موظفو ' + b; }
        else if (tabName === 'production' && b) { kind = 'production'; p = { branch: b }; title = 'سجل إنتاج ' + b; }
        else if (b) { kind = 'orders'; p = { status: 'delivered', branch: b }; title = 'طلبات ' + b; }
        else { kind = 'raw'; title = first || 'السجل'; }
        if (kind !== 'raw') { const dm = first.match(/^(\d{4}-\d{2}-\d{2})$/); if (dm && ['complaints', 'inspections', 'po', 'expenses', 'attendance', 'production', 'transfers'].includes(kind)) { p.from = dm[1]; p.to = dm[1]; } else if (/الأخيرة|آخر|أحدث|حسب الفرع/.test(h2) && !['orders'].includes(kind)) { const f = new Date(); f.setDate(f.getDate() - 89); p.from = toISOd(f); p.to = toISOd(new Date()); } }
        if (kind === 'raw') { bind(tr, title, { kind: 'raw' }, { raw: rawOf(tr, hs), src: tabName === 'finance' ? 'تطبيق الحسابات' : tabName === 'costs' ? 'تطبيق التكاليف' : '' }); return; }
        bind(tr, title, Object.assign({ kind }, p));
        // tapping a specific numeric column opens that column's records for the same branch/row
        if (b) cells.forEach((td, i) => { if (i === 0) return; const hit = HDR.find(([re]) => re.test(hs[i] || '')); if (!hit || (hit[1] === kind && JSON.stringify(hit[2]) === JSON.stringify({ status: 'delivered' }) && kind === 'orders')) return; td.addEventListener('click', e => { e.stopPropagation(); open((KIND_T[hit[1]] || 'السجلات') + ' · ' + b, Object.assign({ kind: hit[1], branch: b }, hit[2])); }, true); });
      });
    });
  }
  function badges(c) {
    c.querySelectorAll('.badge').forEach(bd => {
      if (bd.dataset.rec || bd.closest('[data-rec]') && !bd.closest('[data-rec]').matches('tr,.bar-row,.league-row,.exc-row') ) return;
      const t = bd.textContent.trim(); if (!/\d/.test(t)) return;
      const ctx = bd.closest('tr,.league-row,.branch-card,[style*="border-radius:var(--fh-r-field)"],.rt-row') || bd.parentElement; const b = nm(ctx ? ctx.textContent : '');
      let kind = null, p = {}, title = '';
      if (/ملغي/.test(t)) { kind = 'orders'; p = { status: 'cancelled' }; title = 'الطلبات الملغية'; }
      else if (/مخزون/.test(t)) { kind = 'inventory'; p = { low: 1 }; title = 'خامات تحت الحد الأدنى'; }
      else if (/شكوى/.test(t)) { kind = 'complaints'; p = { notstatus: 'تم الحل', from: '2000-01-01', to: toISOd(new Date()) }; title = 'الشكاوى المفتوحة'; }
      else if (/موظف/.test(t)) { kind = 'employees'; title = 'الموظفون'; }
      if (!kind) return; if (!b && kind !== 'inventory' && kind !== 'complaints' && kind !== 'employees' && kind !== 'orders') return;
      if (b) { p.branch = b; title += ' · ' + b; }
      bind(bd, title, Object.assign({ kind }, p));
    });
  }
  function attach(tabName) {
    const c = document.getElementById('content'); if (!c || ['users', 'roles', 'targets', 'settings', 'auditlog', 'profile', 'menu', 'assistant'].includes(tabName)) return;
    c.querySelectorAll('.kpi, .hero').forEach(card => {
      if (card.dataset.rec || card.closest('button,a,[role=button]')) return;
      const label = ((card.querySelector('.k-label,.h-label') || card).textContent || '').trim();
      let hit = KPI.find(([re]) => re.test(label));
      if (!hit && /أضعف فرع|أفضل فرع/.test(label)) hit = [0, { status: 'delivered' }, 'طلبات الفرع'];
      if (!hit) return;
      const p = Object.assign({}, hit[1]), kind = p.kind || 'orders'; const b = nm(label) || (/أضعف فرع|أفضل فرع/.test(label) ? nm(card.textContent) : ''); if (b) p.branch = b;
      bind(card, hit[2] + ' · ' + label.replace(/\(.*\)/, '').trim(), Object.assign({ kind }, p));
    });
    c.querySelectorAll('[data-rec-kind]').forEach(el => { const p = {}; Object.keys(el.dataset).forEach(k => { if (k.startsWith('rec') && !['rec', 'recKind', 'recTitle'].includes(k)) p[k.charAt(3).toLowerCase() + k.slice(4)] = el.dataset[k]; }); bind(el, el.dataset.recTitle || KIND_T[el.dataset.recKind] || 'السجلات', Object.assign({ kind: el.dataset.recKind }, p)); });
    c.querySelectorAll('.bar-row,.league-row').forEach(row => {
      if (row.dataset.rec) return;
      const lbl = ((row.querySelector('.lbl') || row.firstElementChild || row).textContent || '').trim(), h2 = H2(row), rowTxt = row.textContent;
      const b = nm(lbl) || nm(rowTxt); let kind = 'orders', p = { status: 'delivered' }, title = '';
      if (row.classList.contains('league-row')) { if (!b) return; p.branch = b; title = 'طلبات ' + b; bind(row, title, Object.assign({ kind }, p)); return; }
      if (!lbl) return;
      if (tabName === 'costs' && !b && /جرد|الخامات|ربحية|الأصناف/.test(h2)) { bind(row, lbl, { kind: 'raw' }, { raw: [[lbl, rowTxt.replace(lbl, '').trim()]], src: 'تطبيق التكاليف' }); return; }
      if (/مصروف|المصروفات/.test(h2)) { const cat = lbl.replace(/\s*\(.*\)\s*$/, '').trim(); if (/^رواتب/.test(cat)) { kind = 'employees'; p = {}; } else { kind = 'expenses'; p = { category: cat }; } }
      else if (/الشكاوى/.test(h2)) { kind = 'complaints'; p = /حالة/.test(h2) ? { status: lbl } : { type: lbl }; }
      else if (/تقييم|التقييمات/.test(h2)) { const d = (lbl.match(/\d/) || [])[0]; if (!d) return; p = { status: 'delivered', rating: d }; }
      else if (/طرق الدفع/.test(h2)) { const pk = Object.entries(PAY).find(([, v]) => norm(lbl).includes(norm(v))); if (!pk) return; p.pay = pk[0]; }
      else if (/مناطق|منطقة/.test(h2)) p = { status: 'delivered', mode: 'delivery', zone: lbl };
      else if (/ربحية|الأصناف الأكثر|الأكثر بيعاً|الأكثر مبيعاً/.test(h2)) p = { status: 'delivered', item: lbl };
      else if (/ساعة|الذروة/.test(h2)) { const hh = (lbl.match(/\d+/) || [])[0]; if (hh == null) return; p = { status: 'delivered', hour: +hh }; }
      else if (/كوبون|العروض/.test(h2)) p = { status: 'delivered', coupon: '1' };
      else if (/حسب الفئة/.test(h2)) { kind = 'inventory'; p = { category: lbl.replace(/\s*\(.*\)\s*/g, '').trim() }; }
      else if (/جرد|الخامات|مخزون/.test(h2)) { kind = 'inventory'; p = { q: lbl }; }
      else if (/الهالك|الإنتاج|البيع/.test(h2)) { kind = 'production'; p = b ? { branch: b } : {}; }
      else if (/عمالة|رواتب|حضور/.test(h2)) { if (!b) return; kind = 'employees'; p = { branch: b }; }
      else if (/يومي|يومياً/.test(h2)) { const m = lbl.match(/(\d{2})-(\d{2})/); if (!m) return; p = { status: 'delivered', day: new Date().getFullYear() + '-' + m[1] + '-' + m[2] }; }
      else if (/الاحتفاظ/.test(h2)) { bind(row, lbl, { kind: 'raw' }, { raw: [[lbl, rowTxt.replace(lbl, '').trim()]], src: 'تقرير الاحتفاظ بالعملاء' }); return; }
      else if (!b) { bind(row, lbl, { kind: 'raw' }, { raw: [[lbl, rowTxt.replace(lbl, '').trim()]], src: tabName === 'costs' ? 'تطبيق التكاليف' : '' }); return; }
      if (b) p.branch = b;
      bind(row, (KIND_T[kind] || 'السجلات') + ' · ' + lbl, Object.assign({ kind }, p));
    });
    c.querySelectorAll('.exc-row').forEach(row => {
      if (row.dataset.rec) return; const t = row.textContent, ty = (row.querySelector('.exc-type') || {}).textContent || '', b = nm(t);
      let kind = null, p = {}, title = '';
      if (/تفتيش|جودة/.test(ty + t)) { kind = 'inspections'; title = 'تقارير التفتيش'; }
      else if (/شكو/.test(ty + t)) { kind = 'complaints'; title = 'الشكاوى'; }
      else if (/مخزون|صلاحية/.test(ty + t)) { kind = 'inventory'; p = { low: 1 }; title = 'خامات تحت الحد الأدنى'; }
      else if (tabName === 'analytics') { const d = dayIn(t); if (d) { kind = 'orders'; p = { status: 'delivered', day: d, from: d, to: d }; title = 'طلبات ' + arDate(d); } }
      if (!kind) return; if (b) { p.branch = b; title += ' · ' + b; }
      bind(row, title, Object.assign({ kind }, p));
    });
    tables(tabName, c); badges(c);
  }
  window.FHREC = { open, attach, openLive, openWh, openHr, openCashier, openCost };
})();
