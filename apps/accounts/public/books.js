'use strict';
/* v3.16 — دفاتر إضافية: شجرة الحسابات، دفتر الأستاذ، السندات، الربط مع التطبيقات + شريط المستخدم/الدور/الفرع.
   إضافة بس فوق app.js: مفيش شاشة قديمة اتغيّرت. */
(function () {
  const BOOK_TABS = ['coa', 'ledger', 'vouchers', 'links'];
  const NEED = { coa: 'reports_view', ledger: 'reports_view', vouchers: 'view', links: 'reports_view' };
  const KIND = { asset: 'أصول', liability: 'التزامات', equity: 'حقوق ملكية', revenue: 'إيرادات', expense: 'مصروفات', cogs: 'تكلفة مبيعات' };
  const SRC = { cashier: 'الكاشير', warehouse: 'المخزن', hr: 'طاقم', ordering: 'الأوردرات', manual: 'يدوي', system: 'النظام', reversal: 'قيد عكس', 'voucher-receipt': 'سند قبض', 'voucher-payment': 'سند صرف', cost: 'التكاليف', payroll: 'المرتبات', depreciation: 'إهلاك' };
  const EVT = { '/api/events/sale': 'مبيعات الكاشير', '/api/events/purchase': 'مشتريات المخزن', '/api/events/stock': 'حركة مخزون', '/api/events/transfer': 'تحويل بين الفروع', '/api/events/transfer-release': 'تسليم تحويل', '/api/events/day-close': 'إقفال يوم الفرع', '/api/events/day-close-reopen': 'إعادة فتح يوم', '/api/events/wh-day-close': 'إقفال يوم المخزن', '/api/events/expense': 'مصروف', '/api/events/payroll': 'مرتبات', '/api/events/salary-payment': 'صرف مرتب', '/api/events/staff-advance': 'سلفة موظف', '/api/events/staff-detail': 'تفاصيل موظف', '/api/events/settlement': 'تسوية', '/api/events/customer-receipt': 'تحصيل من عميل', '/api/events/loan-charge': 'فوائد قرض', '/api/events/branch': 'فرع' };
  const ICONS = {
    coa: '<path d="M4 4h6v6H4z"/><path d="M14 4h6v6h-6z"/><path d="M4 14h6v6H4z"/><path d="M17 14v6M14 17h6"/>',
    ledger: '<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/><path d="M9 7h7M9 11h7"/>',
    vouchers: '<path d="M6 2h12v20l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
    links: '<path d="M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1"/><path d="M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/>',
    who: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/>',
  };
  const ic = (k) => '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">' + ICONS[k] + '</svg>';
  const sideTxt = (n) => (Math.abs(n) < 0.005 ? 'صفر' : (n > 0 ? 'مدين' : 'دائن'));
  let accountsCache = null, branchesCache = null;
  const accounts = async () => (accountsCache = accountsCache || await api('/api/accounts'));
  const branchName = async (slug) => {
    if (!slug) return 'كل الفروع';
    try { branchesCache = branchesCache || await api('/api/branches'); const b = branchesCache.find((x) => x.slug === slug); return b ? b.name_ar : slug; } catch (e) { return slug; }
  };

  /* ترويسة: المستخدم والدور والفرع */
  async function paintWho() {
    const me = state.me; if (!me) return;
    let el = $('#who-chip');
    if (!el) { el = document.createElement('div'); el.id = 'who-chip'; el.className = 'who-chip'; document.body.appendChild(el); }
    const br = await branchName(me.branch);
    try { if (window.FHUI && FHUI.branchChip) FHUI.branchChip(me.branch ? ('فرع ' + br) : 'كل الفروع', true); } catch (e) {}
    el.innerHTML = ic('who') + '<span><b>' + esc(me.who === 'owner' || !me.who ? 'المالك' : me.who) + '</b> · ' + esc(me.role_name || '') + ' · ' + esc(br) + '</span>';
    el.title = 'المستخدم الحالي · الدور · الفرع';
  }
  async function paintAlerts() {
    if (!window.FHShell) return;
    const list = [];
    try {
      if ((state.me.perms || []).includes('reports_view')) {
        const r = await api('/api/reports/linkage');
        if (r.unbalanced_entries > 0) list.push({ t: 'فيه ' + r.unbalanced_entries + ' قيد غير متوازن' });
      }
    } catch (e) { /* مفيش تنبيهات لو الطلب فشل */ }
    window.FHShell.setAlerts(list);
  }
  function applyTabs() {
    const me = state.me; if (!me) return;
    const has = (p) => (me.perms || []).includes(p);
    BOOK_TABS.forEach((t) => { const b = $('.tab[data-tab="' + t + '"]'); if (b) b.hidden = !has(NEED[t]); });
    paintWho(); paintAlerts();
  }

  const leafOptions = (list, filter) => list.filter((a) => !a.is_group && (!filter || filter(a))).map((a) => '<option value="' + esc(a.code) + '">' + esc(a.code + ' — ' + a.name_ar) + '</option>').join('');

  /* ---------- شجرة الحسابات ---------- */
  async function renderCoa() {
    const view = $('#view-coa'); view.innerHTML = skeleton(5);
    accountsCache = null; const list = await accounts();
    const depth = (a) => Math.max(0, String(a.code).length - 2) ;
    view.innerHTML = '<div class="card-head"><h1>شجرة الحسابات</h1><button class="btn btn-sm" data-print="1">طباعة</button></div>' +
      '<p class="muted">كل حسابات الدفتر بالتجميع، والرصيد من القيود. اضغط على حساب عشان تفتح دفتر الأستاذ بتاعه.</p>' +
      '<div class="card"><table><thead><tr><th>الكود</th><th>الحساب</th><th>النوع</th><th class="num">مدين</th><th class="num">دائن</th><th class="num">الرصيد</th></tr></thead><tbody>' +
      list.map((a) => '<tr class="' + (a.is_group ? 'grp' : 'coa-row') + '" data-code="' + esc(a.code) + '"><td dir="ltr">' + esc(a.code) + '</td><td style="padding-inline-start:' + (depth(a) * 10 + 8) + 'px">' + (a.is_group ? '<b>' + esc(a.name_ar) + '</b>' : esc(a.name_ar)) + '</td><td>' + esc(KIND[a.kind] || a.kind) + '</td><td class="num">' + (a.debit ? fmt(a.debit, false) : '') + '</td><td class="num">' + (a.credit ? fmt(a.credit, false) : '') + '</td><td class="num">' + (Math.abs(a.balance) > 0.004 ? fmt(Math.abs(a.balance), false) + ' ' + sideTxt(a.balance) : '') + '</td></tr>').join('') +
      '</tbody></table></div>';
    $$('#view-coa tr.coa-row').forEach((tr) => { tr.style.cursor = 'pointer'; tr.onclick = () => { state.ledgerAccount = tr.dataset.code; setTab('ledger'); }; });
  }

  /* ---------- دفتر الأستاذ ---------- */
  async function renderLedger() {
    const view = $('#view-ledger'); view.innerHTML = skeleton(4);
    const list = await accounts();
    const code = state.ledgerAccount || (list.find((a) => !a.is_group && (a.debit || a.credit)) || list.find((a) => !a.is_group) || {}).code || '';
    view.innerHTML = '<div class="card-head"><h1>دفتر الأستاذ</h1><button class="btn btn-sm" data-print="1">طباعة</button></div>' +
      '<p class="muted">حركة حساب واحد بالتفصيل مع الرصيد بعد كل حركة. الأرقام من نفس قيود الدفتر.</p>' +
      '<div class="form-grid" style="margin-bottom:var(--s5)"><div><label for="lacc">الحساب</label><select id="lacc">' + list.map((a) => '<option value="' + esc(a.code) + '"' + (a.code === code ? ' selected' : '') + '>' + esc(a.code + ' — ' + a.name_ar + (a.is_group ? ' (تجميعي)' : '')) + '</option>').join('') + '</select></div>' +
      '<div><label for="lfrom">من</label><input id="lfrom" type="date" value="' + esc(state.ledgerFrom || monthStart()) + '"></div><div><label for="lto">إلى</label><input id="lto" type="date" value="' + esc(state.ledgerTo || today()) + '"></div>' +
      '<div style="display:flex;align-items:flex-end"><button class="btn" id="lgo">اعرض</button></div></div><div id="lout">' + skeleton(3) + '</div>';
    const load = async () => {
      state.ledgerAccount = $('#lacc').value; state.ledgerFrom = $('#lfrom').value; state.ledgerTo = $('#lto').value;
      const out = $('#lout'); out.innerHTML = skeleton(3);
      try {
        const r = await api('/api/reports/ledger?account=' + encodeURIComponent(state.ledgerAccount) + '&from=' + state.ledgerFrom + '&to=' + state.ledgerTo);
        out.innerHTML = '<div class="card"><h3>' + esc(r.account.code + ' — ' + r.account.name_ar) + '</h3><table><thead><tr><th>التاريخ</th><th>رقم القيد</th><th>البيان</th><th>المصدر</th><th class="num">مدين</th><th class="num">دائن</th><th class="num">الرصيد</th></tr></thead><tbody>' +
          '<tr><td colspan="6"><b>رصيد أول الفترة</b></td><td class="num"><b>' + fmt(Math.abs(r.opening), false) + ' ' + sideTxt(r.opening) + '</b></td></tr>' +
          (r.rows.length ? r.rows.map((x) => '<tr><td dir="ltr">' + esc(x.day) + '</td><td dir="ltr">' + esc(x.no) + '</td><td>' + esc(String(x.memo || '').replace(/\bcash\b/gi,'نقدي').replace(/\bcard\b/gi,'كارت').replace(/\bvisa\b/gi,'فيزا')) + (x.party ? ' <span class="muted">· ' + esc(x.party) + '</span>' : '') + '</td><td>' + esc(SRC[x.source] || x.source) + '</td><td class="num">' + (x.debit ? fmt(x.debit, false) : '') + '</td><td class="num">' + (x.credit ? fmt(x.credit, false) : '') + '</td><td class="num">' + fmt(Math.abs(x.balance), false) + ' ' + sideTxt(x.balance) + '</td></tr>').join('') : '<tr><td colspan="7" class="muted">مفيش حركة في الفترة دي</td></tr>') +
          '<tr><td colspan="4"><b>الإجمالي</b></td><td class="num"><b>' + fmt(r.total_debit, false) + '</b></td><td class="num"><b>' + fmt(r.total_credit, false) + '</b></td><td class="num"><b>' + fmt(Math.abs(r.closing), false) + ' ' + sideTxt(r.closing) + '</b></td></tr></tbody></table>' +
          (r.truncated ? '<p class="muted">اتعرض أول 2000 حركة بس. ضيّق الفترة.</p>' : '') + '</div>';
      } catch (e) { out.innerHTML = '<div class="card"><p class="err">' + esc(e.message) + '</p></div>'; }
    };
    $('#lgo').onclick = load; $('#lacc').onchange = load;
    await load();
  }

  /* ---------- السندات ---------- */
  async function renderVouchers() {
    const view = $('#view-vouchers'); view.innerHTML = skeleton(4);
    const list = await accounts();
    const me = state.me || {}; const canPost = (me.perms || []).includes('post');
    const rows = (await api('/api/journal?from=2000-01-01&to=9999-12-31&limit=200')).filter((j) => /^voucher-/.test(j.source)).slice(0, 40);
    const cashOpts = list.filter((a) => !a.is_group && a.cash_kind).map((a) => '<option value="' + esc(a.code) + '">' + esc(a.code + ' — ' + a.name_ar) + '</option>').join('');
    view.innerHTML = '<h1>سندات القبض والصرف</h1><p class="muted">سند واحد بيعمل قيد متوازن: نقدية أو بنك مقابل حساب تاني. المدين يساوي الدائن دايمًا.</p>' +
      (canPost ? '<div class="card" style="margin-bottom:var(--s5)"><div class="form-grid">' +
        '<div><label for="vtype">نوع السند</label><select id="vtype"><option value="receipt">سند قبض (فلوس داخلة)</option><option value="payment">سند صرف (فلوس خارجة)</option></select></div>' +
        '<div><label for="vday">التاريخ</label><input id="vday" type="date" value="' + today() + '"></div>' +
        '<div><label for="vcash">الخزنة أو البنك</label><select id="vcash">' + cashOpts + '</select></div>' +
        '<div><label for="vacc">الحساب المقابل</label><select id="vacc">' + leafOptions(list, (a) => !a.cash_kind) + '</select></div>' +
        '<div><label for="vamt">المبلغ</label><input id="vamt" type="number" min="0" step="0.01" inputmode="decimal"></div>' +
        '<div><label for="vparty">الاسم (اختياري)</label><input id="vparty" maxlength="80"></div>' +
        '<div style="grid-column:1/-1"><label for="vmemo">البيان</label><input id="vmemo" maxlength="100"></div></div>' +
        '<p id="verr" class="err" role="alert"></p><div class="form-actions"><button class="btn btn-primary" id="vsave">سجّل السند</button></div></div>' : '') +
      '<div class="card"><h3>آخر السندات</h3>' + (rows.length ? '<table><thead><tr><th>التاريخ</th><th>رقم القيد</th><th>البيان</th><th>النوع</th><th class="num">المبلغ</th></tr></thead><tbody>' + rows.map((j) => '<tr><td dir="ltr">' + esc(j.day) + '</td><td dir="ltr">' + esc(j.no) + '</td><td>' + esc(j.memo) + '</td><td>' + esc(SRC[j.source] || j.source) + '</td><td class="num">' + fmt(j.total) + '</td></tr>').join('') + '</tbody></table>' : '<p class="muted">مفيش سندات لسه.</p>') + '</div>';
    if (canPost) $('#vsave').onclick = async () => {
      const err = $('#verr'); err.textContent = '';
      try {
        const out = await api('/api/vouchers', { method: 'POST', body: { type: $('#vtype').value, day: $('#vday').value, cash_account: $('#vcash').value, account: $('#vacc').value, amount: Number($('#vamt').value || 0), party: $('#vparty').value, memo: $('#vmemo').value } });
        toast('اتسجل السند ' + (out.no || '')); renderVouchers();
      } catch (e) { err.textContent = e.message; }
    };
  }

  /* ---------- الربط مع التطبيقات ---------- */
  async function renderLinks() {
    const view = $('#view-links'); view.innerHTML = skeleton(4);
    const r = await api('/api/reports/linkage');
    view.innerHTML = '<div class="card-head"><h1>الربط مع التطبيقات</h1></div><p class="muted">كل قيد في الدفتر جاي من تطبيق: الكاشير (مبيعات وإقفال)، المخزن (مشتريات وتحويلات)، التكاليف، المرتبات، أو يدوي. هنا العدد والإجمالي وآخر يوم لكل مصدر.</p>' +
      (r.unbalanced_entries ? '<div class="card"><p class="err">فيه ' + fmtInt(r.unbalanced_entries) + ' قيد مش متوازن. راجعه فورًا.</p></div>' : '<div class="card" style="margin-bottom:var(--s5)"><p>كل القيود متوازنة (المدين = الدائن).' + (r.scoped ? ' (في نطاق فرعك)' : '') + '</p></div>') +
      '<div class="card" style="margin-bottom:var(--s5)"><h3>القيود حسب المصدر</h3>' + (r.sources.length ? '<table><thead><tr><th>المصدر</th><th class="num">عدد القيود</th><th class="num">الإجمالي</th><th>آخر يوم</th></tr></thead><tbody>' + r.sources.map((x) => '<tr><td>' + esc(SRC[x.source] || x.source) + '</td><td class="num">' + fmtInt(x.journals) + '</td><td class="num">' + fmt(x.total) + '</td><td dir="ltr">' + esc(x.last_day || '') + '</td></tr>').join('') + '</tbody></table>' : '<p class="muted">مفيش قيود لسه.</p>') + '</div>' +
      (r.scoped ? '' : '<div class="card"><h3>الأحداث الواصلة من التطبيقات</h3>' + (r.events.length ? '<table><thead><tr><th>الحدث</th><th class="num">العدد</th><th>آخر وصول</th></tr></thead><tbody>' + r.events.map((x) => '<tr><td>' + esc(EVT[x.kind] || 'حدث من تطبيق') + '</td><td class="num">' + fmtInt(x.n) + '</td><td dir="ltr">' + esc(String(x.last_ts || '').replace('T', ' ').slice(0, 16)) + '</td></tr>').join('') + '</tbody></table>' : '<p class="muted">مفيش أحداث لسه.</p>') + '</div>');
  }

  const RENDER = { coa: renderCoa, ledger: renderLedger, vouchers: renderVouchers, links: renderLinks };
  const _render = render;
  render = async function () {
    applyTabs();
    const fn = RENDER[state.tab];
    if (!fn) return _render();
    try { await fn(); } catch (e) { if (e.message !== 'unauthorized') toast(e.message, true); }
  };
  applyTabs();
})();

/* CSP: الأزرار اللي كانت onclick داخلي بقت data-print/data-reload + مستمع واحد */
if(!window.__fhPrintBound){window.__fhPrintBound=1;document.addEventListener('click',function(e){var b=e.target&&e.target.closest?e.target.closest('[data-print],[data-reload]'):null;if(!b)return;e.preventDefault();if(b.hasAttribute('data-print')){window.print()}else{location.reload()}},true)}
