/* v3.91: كروت /api/cards — سطر المصدر وشارة «مزروع N» وزرار البيانات التجريبية */
let FH_CARDS = {};
const fhDemoOn = () => { try { return localStorage.getItem('fh_showdemo') === '1'; } catch (e) { return false; } };
const fhCard = (k) => FH_CARDS[k];
const fhCardVal = (k, fb) => { const c = FH_CARDS[k]; if (!c) return fb; return c.value == null ? '—' : fmt(c.value); };
const fhCardSrc = (k) => { const c = FH_CARDS[k]; return c && c.source ? '<span class="note" style="display:block;margin-top:4px;opacity:.75;font-size:var(--fh-fs-13)">المصدر: ' + c.source + '</span>' : ''; };
const fhCardSeed = (k) => { const c = FH_CARDS[k]; return c && c.has_seeded === true ? '<span class="fh-seed-badge" style="display:inline-block;margin-top:4px;background:#F6E7B4;color:#5a4300;border-radius:var(--fh-r-btn);padding:1px 8px;font-size:var(--fh-fs-13)">مزروع ' + (c.seeded_rows || 0) + '</span>' : ''; };
const fhDemoToggle = () => '<button class="btn btn-ghost" id="fh-demo-toggle" type="button" title="البيانات التجريبية: تظهر أو تختفي في كل الشاشات">البيانات التجريبية: ' + (fhDemoOn() ? 'ظاهرة' : 'مخفية') + '</button>';
document.addEventListener('click', (e) => {
  const b = e.target && e.target.closest ? e.target.closest('#fh-demo-toggle') : null;
  if (!b) return;
  const nv = fhDemoOn() ? '0' : '1';
  try { localStorage.setItem('fh_showdemo', nv); } catch (err) {}
  try { document.cookie = 'fh_showdemo=' + nv + ';path=/;max-age=31536000;SameSite=Lax'; } catch (err) {}
  location.reload();
});
'use strict';
/* دفتر نور البحر — الواجهة. Vanilla JS، بدون أي مكتبة. */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* small label table so a term can follow the page language (html lang="en" shows English, anything else Arabic) */
const LBL = { prime_cost: { ar: 'التكلفة الأولية', en: 'Prime cost' } };
const L = (k) => (LBL[k] || {})[String(document.documentElement.lang || 'ar').toLowerCase().startsWith('en') ? 'en' : 'ar'] || k;
const acctName = (a) => (window.FH_LANG === 'en' && a.name_en) ? a.name_en : a.name_ar;
const today = () => new Date().toISOString().slice(0, 10);
const monthStart = () => today().slice(0, 7) + '-01';

const fmt = (n, withCurrency = true) => {
  const v = Number(n || 0);
  const s = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (v < 0 ? '-' : '') + s + (withCurrency ? ' ج.م' : '');
};
const fmtInt = (n) => Number(n || 0).toLocaleString('en-US');

const BUCKETS = {
  rent: 'إيجار', utilities: 'كهرباء ومياه وغاز', repairs: 'صيانة وإصلاحات', cleaning: 'نظافة ومكافحة',
  packaging: 'تغليف ومستهلكات', marketing: 'تسويق وإعلان', transport: 'نقل وانتقالات',
  commissions: 'عمولات منصات', software: 'برامج واشتراكات', professional: 'أتعاب مهنية',
  telecom: 'اتصالات وإنترنت', bank: 'مصروفات بنكية', staff_meals: 'وجبات العاملين',
  waste: 'هالك', cogs: 'تكلفة مبيعات', other: 'مصروفات أخرى',
};
const SOURCE_LABEL = { cashier: 'الكاشير', warehouse: 'المخزن', hr: 'طاقم', ordering: 'الأوردرات', manual: 'يدوي', system: 'النظام' };

let state = { tab: 'today', settings: {}, report: 'income', journalFrom: monthStart(), journalTo: today() };

/* ---------- transport ---------- */
async function api(path, opts = {}) {
  // v2.60: وضع «البيانات التجريبية: مخفية» — كل قراءة بتطلب real=1 عشان السيرفر يستبعد القيود المزروعة
  try { const m = String(opts.method || 'GET').toUpperCase(); if (m === 'GET' && path.indexOf('/api/') === 0 && !/[?&]real=/.test(path) && localStorage.getItem('fh_showdemo') !== '1') path += (path.indexOf('?') >= 0 ? '&' : '?') + 'real=1'; } catch (e) {}
  const res = await fetch(path, {
    credentials: 'same-origin',
    headers: Object.assign({ 'content-type': 'application/json', 'x-requested-with': 'ledger' }, window.FHBranch && FHBranch.get() ? { 'x-fh-branch': FHBranch.get() } : {}),
    ...opts,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (res.status === 401 && path !== '/api/login') { showLogin(); throw new Error('unauthorized'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'حصل خطأ');
  return data;
}

function toast(msg, bad = false) {
  const el = $('#toast');
  el.textContent = msg;
  el.className = 'toast' + (bad ? ' bad' : '');
  el.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { el.hidden = true; }, 4200);
}

/* ---------- shell ---------- */
function showLogin() {
  $('#app').hidden = true;
  $('#login').hidden = false;
  $('#pw').focus();
}
function showApp() {
  $('#login').hidden = true;
  $('#app').hidden = false;
}

function setTab(tab) {
  state.tab = tab;
  $$('.tab').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  $$('.view').forEach((v) => { v.hidden = v.id !== 'view-' + tab; });
  render();
}

async function render() {
  try {
    if (state.tab === 'today') await renderToday();
    if (state.tab === 'journal') await renderJournal();
    if (state.tab === 'expense') await renderExpense();
    if (state.tab === 'reports') await renderReports();
    if (state.tab === 'settings') await renderSettings();
    if (state.tab === 'staff') await renderStaff();
    if (state.tab === 'users') await renderUsers();
    if (state.tab === 'assets') await renderAssets();
  } catch (e) {
    if (e.message !== 'unauthorized') toast(e.message, true);
  }
}

const skeleton = (rows = 4) => `<div class="card">${Array.from({ length: rows }, () => '<div class="skeleton" style="margin-bottom:12px"></div>').join('')}</div>`;

/* ---------- today ---------- */
async function renderToday() {
  const view = $('#view-today');
  view.innerHTML = skeleton(3);
  const d = await api('/api/dashboard?day=' + encodeURIComponent(today()) + (fhDemoOn() ? '' : '&real=1'));
  FH_CARDS = {};
  try { const cc = await api('/api/cards?day=' + encodeURIComponent(today()) + (fhDemoOn() ? '&demo=1' : '')); (cc && cc.cards || []).forEach((c) => { FH_CARDS[c.key] = c; }); } catch (e) {}
  const trend = await trendCard(d.day || today());
  const m = d.month;
  const salesToday = d.digest.sales;
  const cashToday = d.digest.cash_movement;
  const vatDue = d.vat.net_due;
  const profit = m.net_profit;
  // v3.73: تقفيلات الفروع — الوردية اللي اتقفلت من غير عدّ بتظهر باسمها مش كعجز.
  let closes = [];
  try {
    const since = new Date(Date.now() - 7 * 864e5).toLocaleDateString('sv');
    const cr = await api('/api/day-closes?from=' + encodeURIComponent(since));
    closes = (cr && cr.closes) || [];
  } catch (e) { closes = []; }
  const uncountedOf = (c) => Number((c.z && c.z.uncounted_shifts) || 0);
  // v3.77: القاعدة بقت من السيرفر (cogs_known) — مكان واحد. الشاشة بتقرا، مش بتحسب تاني.
  const cogsMissing = m.cogs_known === false || (m.cogs_known === undefined && (Number(m.cogs) || 0) === 0 && (Number(m.net_revenue) || 0) > 0);
  const closesCard = `
      <div class="card" style="margin-top:var(--s6)" data-testid="branch-day-closes">
        <h3 class="h3ic">تقفيلات الفروع (آخر 7 أيام)</h3>
        ${closes.length === 0
          ? '<div class="empty"><b>مفيش تقفيلات مسجلة</b>أول ما فرع يقفل يومه، التقفيلة هتظهر هنا بالفرق اللي فيها.</div>'
          : `<div class="table-wrap compact"><table>
          <thead><tr><th>اليوم</th><th>الفرع</th><th>الحالة</th><th class="num">فرق الخزنة</th><th>ورديات من غير عدّ</th></tr></thead>
          <tbody>${closes.map((c) => `
            <tr>
              <td class="ltr num">${esc(c.day)}${c.seq > 1 ? ' #' + c.seq : ''}</td>
              <td>${esc(c.branch)}</td>
              <td><span class="tag">${c.status === 'reopened' ? 'اتفتح تاني' : 'مقفول'}</span></td>
              <td class="num">${fmt(c.variance)}</td>
              <td>${uncountedOf(c) > 0
                ? `<b>${uncountedOf(c)} وردية اتقفلت من غير عدّ — الفرق مش محسوب${c.z && c.z.uncounted_expected ? ' (متوقع ' + fmt(c.z.uncounted_expected) + ')' : ''}</b>`
                : '—'}</td>
            </tr>`).join('')}
          </tbody></table></div>`}
      </div>`;

  view.innerHTML = `
    <div class="card-head">
      <h1>دفتر اليوم</h1>
      <span class="tag">${esc(new Date().toLocaleDateString(window.FH_LOCALE || 'ar-EG', { weekday: 'long', day: 'numeric', month: 'long' }))}</span>
      ${fhDemoToggle()}
    </div>
    <p class="muted">كل رقم هنا مقيد في دفتر اليومية. اضغط على أي كارت تشوف منين جاله الرقم بالظبط، أو على القيود تشوف الحركة سطر بسطر.</p>

    <div class="grid grid-4" style="margin-bottom:var(--s6)">
      <div class="card card-link" data-card="sales" role="button" tabindex="0">
        <div class="figure">
          <span class="label"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1z"/><path d="M8 8h8M8 12h8M8 16h4"/></svg>مبيعات أصناف النهارده</span>
          <span class="value num">${fhCardVal('salesToday', fmt(salesToday))}</span>${fhCardSrc('salesToday')}${fhCardSeed('salesToday')}
          <span class="note">${d.digest.vat_due > 0 ? 'ضريبة محصّلة ' + fmt(d.digest.vat_due) + ' — مش إيراد، مستحقة للمصلحة' : 'مفيش ضريبة مقيدة النهارده'}</span>
        </div>
      </div>
      <div class="card card-link" data-card="cash" role="button" tabindex="0">
        <div class="figure">
          <span class="label"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><rect width="20" height="14" x="2" y="5" rx="2"/><path d="M2 10h20"/><circle cx="17" cy="14.5" r="1"/></svg>حركة الخزنة</span>
          <span class="value num">${fhCardVal('cashToday', fmt(cashToday))}</span>${fhCardSrc('cashToday')}${fhCardSeed('cashToday')}
          <span class="note">${cashToday >= 0 ? 'داخل أكتر من خارج' : 'خارج أكتر من داخل'}</span>
        </div>
      </div>
      <div class="card card-link" data-card="vat" role="button" tabindex="0">
        <div class="figure">
          <span class="label"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><line x1="19" y1="5" x2="5" y2="19"/><circle cx="6.5" cy="6.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/></svg>ضريبة مستحقة (الشهر)</span>
          <span class="value num">${fhCardVal('vatDue', fmt(vatDue))}</span>${fhCardSrc('vatDue')}${fhCardSeed('vatDue')}
          <span class="note">صافي بعد خصم ضريبة المشتريات</span>
        </div>
      </div>
      <div class="card card-link" data-card="profit" role="button" tabindex="0">
        <div class="figure">
          <span class="label"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M22 7l-8.5 8.5-5-5L2 17"/><path d="M16 7h6v6"/></svg>${profitLabel(m)}</span>
          <span class="value num">${fhCardVal('profitMonth', fmt(profit))}</span>${fhCardSrc('profitMonth')}${fhCardSeed('profitMonth')}
          <span class="note">${cogsMissing ? 'هامش غير مكتمل — تكلفة الأغذية مش متسجلة (تغطية الوصفات 0٪)' : (m.ratios.net_margin_pct === null ? 'مفيش إيراد مسجل بعد' : 'هامش ' + m.ratios.net_margin_pct + '٪' + (opexPosted(m) ? '' : ' · قبل مصروفات التشغيل'))}</span>
        </div>
      </div>
    </div>

    ${monthCharts(m)}
    ${trend}

    <div class="grid grid-2">
      <div class="card">
        <h3 class="h3ic"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><rect width="16" height="20" x="4" y="2" rx="2"/><line x1="8" x2="16" y1="6" y2="6"/><path d="M8 10h.01M12 10h.01M16 10h.01M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01M16 18h.01"/></svg>تكلفة الشهر</h3>
        <table>
          <tbody>
            <tr><td>إيراد صافي (بدون ضريبة)</td><td class="num">${fmt(m.net_revenue)}</td></tr>
            <tr><td>تكلفة الأغذية</td><td class="num">${cogsMissing ? '<b>غير مكتملة (تغطية 0٪ من الوصفات)</b>' : fmt(m.cogs)}</td></tr>
            <tr><td>هالك</td><td class="num">${fmt(m.waste)}</td></tr>
            <tr><td><b>مجمل الربح</b> (بعد تكلفة المبيعات)</td><td class="num"><b>${fmt(m.gross_profit)}</b></td></tr>
            <tr><td>عمالة</td><td class="num">${fmt(m.labor)}</td></tr>
            <tr><td><b>${L('prime_cost')}</b></td><td class="num"><b>${cogsMissing ? 'غير مكتمل' : fmt(m.prime_cost)}</b></td></tr>
            <tr><td>مصروفات تشغيل وإدارية</td><td class="num">${opexPosted(m) ? fmt(m.opex + m.admin) : 'مش متسجلة'}</td></tr>
            <tr><td><b>${profitLabel(m)}</b></td><td class="num"><b>${fmt(m.net_profit)}</b></td></tr>
            ${Number(m.cash_difference) ? `<tr><td>فرق الخزنة (بند منفصل — مش في الربح)</td><td class="num">${fmt(m.cash_difference)}</td></tr>` : ''}
          </tbody>
        </table>
        <p class="muted" style="margin-top:var(--s3);font-size:var(--fh-fs-13)">
          ${m.consistent === false ? `<b class="warnc">التقرير غير متسق:</b> ${esc((m.inconsistent_reasons || []).join(' · ') || 'سبب غير محدد')} — الأرقام فوق مش صالحة للعرض لحد ما تتصلح.<br>` : ''}
          ${L('prime_cost')} = تكلفة الأغذية + الهالك + العمالة. ${m.ratios.prime_cost_pct === null ? '' : 'نسبته ' + m.ratios.prime_cost_pct + '٪ من الإيراد.'}
        </p>
      </div>
      <div class="card">
        <h3 class="h3ic"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>آخر القيود</h3>
        ${d.recent.length === 0 ? '<div class="empty"><b>مفيش قيود لسه</b>أول ما الكاشير يقفل وردية أو تسجل مصروف، القيد هيظهر هنا.</div>' : `
        <div class="table-wrap compact"><table>
          <thead><tr><th>رقم</th><th>البيان</th><th>المصدر</th><th class="num">المبلغ</th></tr></thead>
          <tbody>${d.recent.map((j) => `
            <tr>
              <td class="ltr num">${esc(j.no)}</td>
              <td>${esc(j.memo || '—')}</td>
              <td><span class="tag">${esc(SOURCE_LABEL[j.source] || j.source)}</span></td>
              <td class="num">${fmt(j.total)}</td>
            </tr>`).join('')}
          </tbody>
        </table></div>`}
      </div>
    </div>
    ${closesCard}`;
}


/* ---------- month charts (local SVG, no library, colours come from CSS variables so dark mode follows) ---------- */
/* ---------- daily revenue trend (last 30 days), local SVG ---------- */
async function trendCard(day) {
  let days = [];
  try {
    const from = new Date(Date.parse(day) - 29 * 86400000).toISOString().slice(0, 10);
    days = (await api('/api/reports/daily-revenue?from=' + from + '&to=' + encodeURIComponent(day) + (fhDemoOn() ? '' : '&real=1'))).days || [];
  } catch (e) { return ''; }
  const total = days.reduce((a, x) => a + x.net, 0);
  if (!days.length || total <= 0) return '<div class="card" style="margin-bottom:var(--s6)"><h3 class="h3ic"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="M19 9l-5 5-4-4-3 3"/></svg>اتجاه الإيراد (آخر 30 يوم)</h3><div class="empty"><b>مفيش إيراد مسجل في آخر 30 يوم</b><span>الخط هيظهر أول ما يتسجل إيراد.</span></div></div>';
  const W = 600, H = 190, L = 28, R = 28, T = 14, B = 26, mx = Math.max(...days.map((x) => x.net), 1);
  const X = (i) => L + (i * (W - L - R)) / Math.max(days.length - 1, 1), Y = (v) => T + (H - T - B) * (1 - v / mx);
  const pts = days.map((x, i) => X(i).toFixed(1) + ',' + Y(x.net).toFixed(1)).join(' ');
  const area = L + ',' + (H - B) + ' ' + pts + ' ' + X(days.length - 1).toFixed(1) + ',' + (H - B);
  const best = days.reduce((b, x, i) => (x.net > days[b].net ? i : b), 0);
  const avg = total / days.length;
  const grid = [0, 0.5, 1].map((f) => '<line class="tr-grid" x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(mx * f).toFixed(1) + '" y2="' + Y(mx * f).toFixed(1) + '"/>').join('');
  const lab = (i) => '<text class="tr-lab" x="' + X(i).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="' + ('middle') + '">' + esc(days[i].day.slice(5)) + '</text>';
  return '<div class="card" style="margin-bottom:var(--s6)"><h3 class="h3ic"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="M19 9l-5 5-4-4-3 3"/></svg>اتجاه الإيراد (آخر 30 يوم)</h3>' +
    '<svg viewBox="0 0 ' + W + ' ' + H + '" class="chart-trend" role="img" aria-label="خط الإيراد اليومي لآخر 30 يوم">' + grid +
    '<polygon class="tr-area" points="' + area + '"/><polyline class="tr-line" fill="none" points="' + pts + '"/>' +
    '<circle class="tr-dot" cx="' + X(best).toFixed(1) + '" cy="' + Y(days[best].net).toFixed(1) + '" r="4"/>' + lab(0) + lab(Math.floor(days.length / 2)) + lab(days.length - 1) + '</svg>' +
    '<div class="tr-sum"><span>أعلى يوم: <b class="num">' + fmt(days[best].net) + '</b> (' + esc(days[best].day.slice(5)) + ')</span><span>متوسط اليوم: <b class="num">' + fmt(avg) + '</b></span><span>الإجمالي: <b class="num">' + fmt(total) + '</b></span></div></div>';
}

// مصطلح واحد = رقم واحد: مجمل الربح بعد تكلفة المبيعات فقط، والربح التشغيلي بعد العمالة،
// وصافي الربح مايتكتبش خالص طول ما مصروفات التشغيل مش متسجلة (صفر مصروف مش صفر فلوس).
function opexPosted(m) { return (Number(m && m.opex) || 0) + (Number(m && m.admin) || 0) > 0.004; }
function profitLabel(m) { return opexPosted(m) ? 'صافي ربح الشهر' : 'الربح قبل مصروفات التشغيل'; }

function monthCharts(m) {
  const cogsMissing = m.cogs_known === false || (m.cogs_known === undefined && (Number(m.cogs) || 0) === 0 && (Number(m.net_revenue) || 0) > 0);
  const rev = Number(m.net_revenue) || 0;
  if (rev <= 0) return '<div class="card" style="margin-bottom:var(--s6)"><h3 class="h3ic"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M21.21 15.89A10 10 0 1 1 8 2.83"/><path d="M22 12A10 10 0 0 0 12 2v10z"/></svg>الرسوم البيانية</h3><div class="empty"><b>مفيش إيراد مسجل الشهر ده لسه</b>الرسوم هتظهر أول ما يتسجل إيراد.</div></div>';
  const opex = (Number(m.opex) || 0) + (Number(m.admin) || 0), prime = Number(m.prime_cost) || 0, profit = Number(m.net_profit) || 0;
  const parts = [['تكلفة الأغذية', Number(m.cogs) || 0, 'c1'], ['هالك', Number(m.waste) || 0, 'c2'], ['عمالة', Number(m.labor) || 0, 'c3'], ['مصروفات تشغيل وإدارية', opex, 'c4'], [profitLabel(m), Math.max(profit, 0), 'c5']].filter((x) => x[1] > 0);
  const tot = parts.reduce((a, x) => a + x[1], 0) || 1, R = 15.9155, C = 2 * Math.PI * R;
  let off = 0;
  const arcs = parts.map(([n, v, c]) => { const len = (v / tot) * C, seg = `<circle class="dn ${c}" cx="21" cy="21" r="${R}" fill="none" stroke-width="7" stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}" transform="rotate(-90 21 21)"><title>${esc(n)}: ${fmt(v)}</title></circle>`; off += len; return seg; }).join('');
  const donut = `<svg viewBox="0 0 42 42" class="chart-donut" role="img" aria-label="توزيع الإيراد">${arcs}<text x="21" y="20" text-anchor="middle" class="dn-t1">${profit >= 0 ? (opexPosted(m) ? 'ربح' : 'قبل المصروفات') : 'خسارة'}</text><text x="21" y="26" text-anchor="middle" class="dn-t2">${m.ratios && m.ratios.net_margin_pct !== null ? esc(String(m.ratios.net_margin_pct)) + '٪' : ''}</text></svg>`;
  const legend = parts.map(([n, v, c]) => `<li><i class="sw ${c}"></i><span>${esc(n)}</span><b class="num">${fmt(v)}</b><small class="num">${cogsMissing ? '—' : Math.round((v / tot) * 100) + '٪'}</small></li>`).join('');
  // المصروفات اللي مش متسجلة مابتترسمش كصفر — بتتكتب «مش متسجلة» عشان الصفر يبان رقم مش نسيان
  const bars = [['صافي الإيراد (بدون ض.ق.م)', rev, 'c5'], ['تكلفة الأغذية والعمالة (prime)', prime, 'c1'], [opexPosted(m) ? 'مصروفات تشغيل وإدارية' : 'مصروفات تشغيل وإدارية (مش متسجلة)', opex, 'c4'], [profitLabel(m), profit, profit >= 0 ? 'c3' : 'c2']];
  const mx = Math.max(...bars.map((b) => Math.abs(b[1])), 1);
  const rows = bars.map(([n, v, c], i) => { const w = Math.max(2, Math.round((Math.abs(v) / mx) * 230)); return `<g transform="translate(0 ${i * 36})"><text x="0" y="10" class="bl">${esc(n)}</text><rect class="bar ${c}" x="0" y="15" width="${w}" height="12" rx="3"><title>${esc(n)}: ${fmt(v)}</title></rect><text x="${w + 6}" y="25" class="bv num">${(v === 0 && n.indexOf('مش متسجلة') > -1) ? 'مش متسجلة' : fmt(v)}</text></g>`; }).join('');
  return `<div class="grid grid-2 charts" style="margin-bottom:var(--s6)">
      <div class="card"><h3 class="h3ic"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 3v9h9"/></svg>أين راحت فلوس الإيراد (الشهر)</h3>
        <div class="donut-row">${donut}<ul class="legend">${legend}</ul></div></div>
      <div class="card"><h3 class="h3ic"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="M18 17V9M13 17V5M8 17v-3"/></svg>الإيراد مقابل التكلفة والربح</h3>
        <svg viewBox="0 0 380 ${bars.length * 36}" class="chart-bars" role="img" aria-label="مقارنة الإيراد والتكلفة والربح" preserveAspectRatio="xMidYMid meet" direction="ltr"><g transform="translate(0 0)">${rows}</g></svg></div>
    </div>`;
}

/* ---------- journal ---------- */
async function renderJournal() {
  const view = $('#view-journal');
  view.innerHTML = skeleton(4);
  const q = `?from=${encodeURIComponent(state.journalFrom)}&to=${encodeURIComponent(state.journalTo)}&limit=60`;
  const [rows, accounts] = await Promise.all([api('/api/journal' + q), api('/api/accounts')]);
  const leaf = accounts.filter((a) => !a.is_group);

  view.innerHTML = `
    <h1>دفتر اليومية</h1>
    <p class="muted">كل قيد بسطرين على الأقل، والمدين يساوي الدائن بالقرش.</p>

    <div class="card" style="margin-bottom:var(--s5)">
      <div class="form-grid">
        <div><label for="jfrom">من</label><input id="jfrom" type="date" value="${esc(state.journalFrom)}"></div>
        <div><label for="jto">إلى</label><input id="jto" type="date" value="${esc(state.journalTo)}"></div>
        <div style="display:flex;align-items:flex-end"><button class="btn" id="jfilter">اعرض الفترة</button></div>
      </div>
    </div>

    <div id="jlist">
      ${rows.length === 0 ? '<div class="empty"><b>مفيش قيود في الفترة دي</b>جرّب توسّع الفترة، أو سجل مصروف من تاب «مصروف».</div>' : rows.map(entryHtml).join('')}
    </div>

    <div class="card" style="margin-top:var(--s6)">
      <h3>قيد يدوي</h3>
      <p class="muted" style="font-size:var(--fh-fs-13)">للتسويات والحاجات اللي مش جاية من تطبيق تاني. لازم المدين يساوي الدائن.</p>
      <div class="form-grid">
        <div><label for="mday">التاريخ</label><input id="mday" type="date" value="${today()}"></div>
        <div><label for="mmemo">البيان</label><input id="mmemo" placeholder="مثال: تسوية رصيد البنك"></div>
      </div>
      <div id="mlines" style="margin-top:var(--s3)"></div>
      <div class="form-actions">
        <button class="btn btn-sm" id="addline">أضف سطر</button>
        <button class="btn btn-primary" id="postentry">سجّل القيد</button>
      </div>
      <p class="err" id="merr"></p>
    </div>`;

  const addLine = (acct = '', debit = '', credit = '') => {
    const row = document.createElement('div');
    row.className = 'form-grid';
    row.style.marginBottom = 'var(--s2)';
    row.innerHTML = `
      <div><label>الحساب</label><select class="ml-acct" aria-label="الحساب">${leaf.map((a) => `<option value="${esc(a.code)}"${a.code === acct ? ' selected' : ''}>${esc(a.code)} — ${esc(acctName(a))}</option>`).join('')}</select></div>
      <div><label>مدين</label><input class="ml-dr num" aria-label="مدين" type="number" min="0" step="0.01" value="${esc(debit)}" dir="ltr"></div>
      <div><label>دائن</label><input class="ml-cr num" aria-label="دائن" type="number" min="0" step="0.01" value="${esc(credit)}" dir="ltr"></div>`;
    $('#mlines').appendChild(row);
  };
  addLine('1101'); addLine('4101');
  $('#addline').onclick = () => addLine();
  $('#jfilter').onclick = () => {
    state.journalFrom = $('#jfrom').value || monthStart();
    state.journalTo = $('#jto').value || today();
    render();
  };
  $('#postentry').onclick = async () => {
    const err = $('#merr');
    err.textContent = '';
    const lines = $$('#mlines .form-grid').map((r) => ({
      account: $('.ml-acct', r).value,
      debit: Number($('.ml-dr', r).value || 0),
      credit: Number($('.ml-cr', r).value || 0),
    })).filter((l) => l.debit || l.credit);
    try {
      const out = await api('/api/journal', { method: 'POST', body: { day: $('#mday').value, memo: $('#mmemo').value, lines } });
      toast('اتقيد ' + out.no);
      render();
    } catch (e) { err.textContent = e.message; }
  };
}

function entryHtml(j) {
  const lines = (j.lines || []).map((l) => `
    <div><span>${esc(acctName(l) || l.account)}</span><span class="acct ltr">${esc(l.account)}${l.memo ? ' · ' + esc(String(l.memo).replace(/\bcash\b/gi, 'نقدي')) : ''}</span></div>
    <div>${l.debit ? fmt(l.debit, false) : ''}</div>
    <div>${l.credit ? fmt(l.credit, false) : ''}</div>`).join('');
  return `<article class="entry">
    <div class="entry-head">
      <span class="no">${esc(j.no)}</span>
      <span class="memo">${esc(j.memo || '—')}</span>
      <span class="tag">${esc(SOURCE_LABEL[j.source] || j.source)}</span>
      <span class="muted num">${esc(j.day)}</span>
    </div>
    <div class="entry-lines">
      ${lines}
      <div class="total">الإجمالي</div>
      <div class="total">${fmt(j.total, false)}</div>
      <div class="total">${fmt(j.total, false)}</div>
    </div>
  </article>`;
}

/* ---------- expense ---------- */
async function renderExpense() {
  const view = $('#view-expense');
  view.innerHTML = `
    <h1>تسجيل مصروف</h1>
    <p class="muted">المصروف بيتقيد على بند من بنود التشغيل، وبيتخصم من الخزنة أو البنك أو المورد.</p>
    <div class="card">
      <div class="form-grid">
        <div><label for="eday">التاريخ</label><input id="eday" type="date" value="${today()}"></div>
        <div><label for="ebucket">البند</label><select id="ebucket">${Object.entries(BUCKETS).map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`).join('')}</select></div>
        <div><label for="eamount">المبلغ (ج.م)</label><input id="eamount" type="number" min="0" step="0.01" dir="ltr" inputmode="decimal"></div>
        <div><label for="efrom">مدفوع من</label><select id="efrom">
          <option value="cash">خزنة الفرع — نقدية</option>
          <option value="bank">البنك</option>
          <option value="wallet">محفظة إلكترونية</option>
          <option value="vendor">على حساب المورد (دائن)</option>
        </select></div>
        <div><label for="eben">المستفيد</label><input id="eben" placeholder="اسم المورد أو الجهة"></div>
        <div><label for="edoc">رقم المستند</label><input id="edoc" placeholder="فاتورة / إيصال" dir="ltr"></div>
      </div>
      <label style="display:flex;align-items:center;gap:8px;margin-top:var(--s4)">
        <input id="evat" type="checkbox" style="width:20px;min-height:20px" checked> المبلغ شامل ضريبة القيمة المضافة
      </label>
      <div class="form-actions">
        <button class="btn btn-primary" id="esave">سجّل المصروف</button>
      </div>
      <p class="err" id="eerr"></p>
    </div>
    <div id="elist" style="margin-top:var(--s6)"></div>`;

  const load = async () => {
    const rows = await api('/api/journal?from=' + monthStart() + '&to=' + today() + '&limit=40');
    const exp = rows.filter((j) => j.source === 'manual' && (j.memo || '').startsWith('مصروف'));
    $('#elist').innerHTML = exp.length === 0
      ? '<div class="empty"><b>مفيش مصروفات مسجلة الشهر ده</b>أول مصروف تسجله هيظهر هنا فورًا.</div>'
      : `<h2>مصروفات الشهر</h2><div class="table-wrap"><table><thead><tr><th>رقم</th><th>التاريخ</th><th>البيان</th><th class="num">المبلغ</th></tr></thead><tbody>
        ${exp.map((j) => `<tr><td class="ltr num">${esc(j.no)}</td><td class="num">${esc(j.day)}</td><td>${esc(j.memo)}</td><td class="num">${fmt(j.total)}</td></tr>`).join('')}
      </tbody></table></div>`;
  };
  await load();

  $('#esave').onclick = async () => {
    const err = $('#eerr');
    err.textContent = '';
    const amount = Number($('#eamount').value || 0);
    if (!amount) { err.textContent = 'اكتب المبلغ'; return; }
    try {
      await api('/api/expense', {
        method: 'POST',
        body: {
          date: $('#eday').value, bucket: $('#ebucket').value, amount,
          paid_from: $('#efrom').value, beneficiary: $('#eben').value,
          doc_no: $('#edoc').value, vat: $('#evat').checked,
        },
      });
      toast('اتسجل المصروف');
      render();
    } catch (e) { err.textContent = e.message; }
  };
}

/* ---------- reports ---------- */
const REPORTS = {
  income: 'قائمة الدخل',
  trial: 'ميزان المراجعة',
  balance: 'الميزانية العمومية',
  cash: 'التدفق النقدي',
  vat: 'ضريبة القيمة المضافة',
  ap: 'أعمار الموردين',
  ar: 'أعمار العملاء (آجل)',
  chq: 'الشيكات',
};

async function renderReports() {
  const view = $('#view-reports');
  view.innerHTML = `
    <div class="card-head"><h1>التقارير</h1><button class="btn btn-sm" data-print="1">طباعة</button></div>
    <div class="form-grid" style="margin-bottom:var(--s5)">
      <div><label for="rkind">التقرير</label><select id="rkind">${Object.entries(REPORTS).map(([k, v]) => `<option value="${k}"${k === state.report ? ' selected' : ''}>${v}</option>`).join('')}</select></div>
      <div><label for="rfrom">من</label><input id="rfrom" type="date" value="${monthStart()}"></div>
      <div><label for="rto">إلى</label><input id="rto" type="date" value="${today()}"></div>
      <div style="display:flex;align-items:flex-end"><button class="btn" id="rgo">اعرض</button></div>
    </div>
    <div id="rout">${skeleton(4)}</div>`;
  $('#rkind').onchange = () => { state.report = $('#rkind').value; loadReport(); };
  $('#rgo').onclick = loadReport;
  await loadReport();

  async function loadReport() {
    const out = $('#rout');
    out.innerHTML = skeleton(3);
    const from = $('#rfrom').value, to = $('#rto').value;
    const q = `?from=${from}&to=${to}&as_of=${to}`;
    const kind = state.report;
    try {
      if (kind === 'income') {
        const r = await api('/api/reports/income' + q);
        out.innerHTML = reportCard('قائمة الدخل', `من ${esc(from)} إلى ${esc(to)}`, `
          <table><tbody>
            <tr><td>إيراد المبيعات</td><td class="num">${fmt(r.revenue)}</td></tr>
            <tr><td>خصومات</td><td class="num">(${fmt(r.discounts)})</td></tr>
            <tr><td>مرتجعات</td><td class="num">(${fmt(r.returns)})</td></tr>
            <tr><td><b>إيراد صافي</b></td><td class="num"><b>${fmt(r.net_revenue)}</b></td></tr>
            <tr><td>تكلفة الأغذية</td><td class="num">${fmt(r.cogs)}</td></tr>
            <tr><td>هالك</td><td class="num">${fmt(r.waste)}</td></tr>
            <tr><td><b>ربح إجمالي</b></td><td class="num"><b>${fmt(r.gross_profit)}</b></td></tr>
            <tr><td>عمالة</td><td class="num">${fmt(r.labor)}</td></tr>
            <tr><td>مصروفات تشغيل</td><td class="num">${fmt(r.opex)}</td></tr>
            <tr><td>مصروفات إدارية</td><td class="num">${fmt(r.admin)}</td></tr>
            <tr><td>إهلاك</td><td class="num">${fmt(r.depreciation)}</td></tr>
            <tr><td>فروق خزنة</td><td class="num">${fmt(r.cash_difference)}</td></tr>
            <tr><td><b>صافي الربح</b></td><td class="num"><b>${fmt(r.net_profit)}</b></td></tr>
          </tbody></table>
          <div class="grid grid-4" style="margin-top:var(--s4)">
            ${ratioBox('تكلفة الأغذية', r.ratios.food_cost_pct)}
            ${ratioBox('العمالة', r.ratios.labor_pct)}
            ${ratioBox(L('prime_cost'), r.ratios.prime_cost_pct)}
            ${ratioBox('هامش الربح', r.ratios.net_margin_pct)}
          </div>`);
      }
      if (kind === 'trial') {
        const r = await api('/api/reports/trial-balance' + q);
        out.innerHTML = reportCard('ميزان المراجعة', r.balanced ? '<span class="tag ok">متوازن</span>' : '<span class="tag bad">مش متوازن</span>', `
          <div class="table-wrap"><table><thead><tr><th>الحساب</th><th>الاسم</th><th class="num">مدين</th><th class="num">دائن</th></tr></thead><tbody>
          ${r.rows.map((x) => `<tr><td class="ltr num">${esc(x.code)}</td><td>${esc(x.name)}</td><td class="num">${x.debit ? fmt(x.debit, false) : ''}</td><td class="num">${x.credit ? fmt(x.credit, false) : ''}</td></tr>`).join('')}
          <tr><td></td><td><b>الإجمالي</b></td><td class="num"><b>${fmt(r.total_debit, false)}</b></td><td class="num"><b>${fmt(r.total_credit, false)}</b></td></tr>
          </tbody></table></div>`);
      }
      if (kind === 'balance') {
        const r = await api('/api/reports/balance-sheet' + q);
        out.innerHTML = reportCard('الميزانية العمومية', `في ${esc(to)}`, `
          <div class="grid grid-2">
            <div><h3>الأصول</h3><table><tbody>
              <tr><td>نقدية وخزائن</td><td class="num">${fmt(r.assets.cash)}</td></tr>
              <tr><td>بنك</td><td class="num">${fmt(r.assets.bank)}</td></tr>
              <tr><td>محافظ</td><td class="num">${fmt(r.assets.wallets)}</td></tr>
              <tr><td>مخزون</td><td class="num">${fmt(r.assets.inventory)}</td></tr>
              <tr><td>أرصدة مدينة</td><td class="num">${fmt(r.assets.receivables)}</td></tr>
              <tr><td>أصول ثابتة</td><td class="num">${fmt(r.assets.fixed)}</td></tr>
              <tr><td><b>الإجمالي</b></td><td class="num"><b>${fmt(r.total_assets)}</b></td></tr>
            </tbody></table></div>
            <div><h3>الالتزامات وحقوق الملكية</h3><table><tbody>
              <tr><td>موردون</td><td class="num">${fmt(r.liabilities.vendors)}</td></tr>
              <tr><td>ضريبة قيمة مضافة</td><td class="num">${fmt(r.liabilities.vat)}</td></tr>
              <tr><td>تأمينات</td><td class="num">${fmt(r.liabilities.social)}</td></tr>
              <tr><td>ضريبة كسب العمل</td><td class="num">${fmt(r.liabilities.payroll_tax)}</td></tr>
              <tr><td>مرتبات مستحقة</td><td class="num">${fmt(r.liabilities.salaries)}</td></tr>
              <tr><td>رأس المال</td><td class="num">${fmt(r.equity.capital)}</td></tr>
              <tr><td>أرباح محتجزة</td><td class="num">${fmt(r.equity.retained)}</td></tr>
              <tr><td>أرباح الفترة (غير مقفلة)</td><td class="num">${fmt(r.unclosed_profit)}</td></tr>
              <tr><td><b>الإجمالي</b></td><td class="num"><b>${fmt(r.total_liabilities + r.total_equity + r.unclosed_profit)}</b></td></tr>
            </tbody></table></div>
          </div>`);
      }
      if (kind === 'cash') {
        const r = await api('/api/reports/cash-flow' + q);
        out.innerHTML = reportCard('التدفق النقدي', `من ${esc(from)} إلى ${esc(to)}`, `
          <div class="grid grid-4">
            ${figBox('داخل', r.inflow)}${figBox('خارج', r.outflow)}${figBox('الصافي', r.net)}
          </div>
          <div class="table-wrap" style="margin-top:var(--s4)"><table><thead><tr><th>اليوم</th><th class="num">الصافي</th></tr></thead><tbody>
          ${r.days.map((d) => `<tr><td class="num">${esc(d.day)}</td><td class="num">${fmt(d.net)}</td></tr>`).join('') || '<tr><td colspan="2" class="muted">مفيش حركة نقدية في الفترة</td></tr>'}
          </tbody></table></div>`);
      }
      if (kind === 'vat') {
        const r = await api('/api/reports/vat' + q);
        out.innerHTML = reportCard('ضريبة القيمة المضافة', `من ${esc(from)} إلى ${esc(to)}`, `
          <table><tbody>
            <tr><td>ضريبة المخرجات (مبيعات)</td><td class="num">${fmt(r.output_vat)}</td></tr>
            <tr><td>ضريبة المدخلات (مشتريات ومصروفات)</td><td class="num">${fmt(r.input_vat)}</td></tr>
            <tr><td><b>الصافي المستحق</b></td><td class="num"><b>${fmt(r.net_due)}</b></td></tr>
            <tr><td>النسبة المطبقة</td><td class="num">${esc(r.rate)}٪</td></tr>
            <tr><td>الأسعار شاملة الضريبة؟</td><td>${r.prices_include_vat ? 'أيوه' : 'لأ'}</td></tr>
          </tbody></table>
          <p class="muted" style="margin-top:var(--s3);font-size:var(--fh-fs-13)">${esc(r.note)}</p>`);
      }
      if (kind === 'ap') {
        const r = await api('/api/reports/ap-aging' + q);
        const canPay = (state.me?.perms || []).includes('post');
        out.innerHTML = reportCard('أعمار الموردين', `في ${esc(to)}`, r.length === 0
          ? '<div class="empty"><b>مفيش أرصدة موردين</b>أي مشتريات على الحساب هتظهر هنا.</div>'
          : `<div class="table-wrap"><table><thead><tr><th>المورد</th><th class="num">الرصيد</th><th class="num">أيام</th><th>الفئة</th><th class="num">أقرب استحقاق</th><th class="num">متأخر</th><th></th></tr></thead><tbody>
            ${r.map((x, i) => `<tr><td>${esc(x.vendor)}</td><td class="num">${fmt(x.balance)}</td><td class="num">${x.days_outstanding}</td><td><span class="tag ${x.bucket === '90+' ? 'bad' : x.bucket === '61-90' ? 'warn' : ''}">${esc(x.bucket)}</span></td><td class="num">${esc(x.next_due || '—')}</td><td class="num">${x.overdue > 0 ? `<span class="tag bad">${fmt(x.overdue)}</span>` : '—'}</td><td style="white-space:nowrap"><button class="btn btn-sm" data-st="${i}">كشف حساب</button>${canPay ? ` <button class="btn btn-sm btn-primary" data-pay="${i}">سداد</button>` : ''}</td></tr>`).join('')}
          </tbody></table></div>`);
        out.querySelectorAll('[data-st]').forEach((b) => { b.onclick = () => vendorStatementDialog(r[b.dataset.st].vendor, to); });
        out.querySelectorAll('[data-pay]').forEach((b) => { b.onclick = () => vendorPayDialog(r[b.dataset.pay], () => render()); });
      }
      if (kind === 'ar') {
        const r = await api('/api/reports/ar-aging' + q);
        const canPost = (state.me?.perms || []).includes('post'), canCust = (state.me?.perms || []).includes('vendors');
        out.innerHTML = reportCard('أعمار العملاء (آجل)', `في ${esc(to)}`, `<div style="margin-bottom:var(--s3);display:flex;gap:8px;flex-wrap:wrap">${canCust ? '<button class="btn btn-sm" id="ar-newc">عميل جديد</button>' : ''}${canPost ? '<button class="btn btn-sm" id="ar-inv">فاتورة آجل</button>' : ''}</div>` + (r.length === 0
          ? '<div class="empty"><b>مفيش أرصدة عملاء</b>أي مبيعات آجل هتظهر هنا.</div>'
          : `<div class="table-wrap"><table><thead><tr><th>العميل</th><th class="num">الرصيد</th><th class="num">حد الائتمان</th><th class="num">أيام</th><th>الفئة</th><th class="num">أقرب استحقاق</th><th class="num">متأخر</th><th></th></tr></thead><tbody>
            ${r.map((x, i) => `<tr><td>${esc(x.customer)}${x.over_limit ? ' <span class="tag bad">فوق الحد</span>' : ''}</td><td class="num">${fmt(x.balance)}</td><td class="num">${x.credit_limit ? fmt(x.credit_limit) : '—'}</td><td class="num">${x.days_outstanding}</td><td><span class="tag ${x.bucket === '90+' ? 'bad' : x.bucket === '61-90' ? 'warn' : ''}">${esc(x.bucket)}</span></td><td class="num">${esc(x.next_due || '—')}</td><td class="num">${x.overdue > 0 ? `<span class="tag bad">${fmt(x.overdue)}</span>` : '—'}</td><td style="white-space:nowrap"><button class="btn btn-sm" data-cst="${i}">كشف حساب</button>${canPost ? ` <button class="btn btn-sm btn-primary" data-crc="${i}">تحصيل</button> <button class="btn btn-sm" data-cchq="${i}">شيك</button>` : ''}</td></tr>`).join('')}
          </tbody></table></div>`));
        out.querySelectorAll('[data-cst]').forEach((b) => { b.onclick = () => customerStatementDialog(r[b.dataset.cst].customer, to); });
        out.querySelectorAll('[data-crc]').forEach((b) => { b.onclick = () => customerReceiptDialog(r[b.dataset.crc], () => render()); });
        out.querySelectorAll('[data-cchq]').forEach((b) => { b.onclick = () => chequeDialog({ kind: 'received', party: r[b.dataset.cchq].customer, max: r[b.dataset.cchq].balance }, () => render()); });
        if ($('#ar-newc', out)) $('#ar-newc', out).onclick = () => customerDialog(() => render());
        if ($('#ar-inv', out)) $('#ar-inv', out).onclick = () => customerInvoiceDialog(() => render());
      }
      if (kind === 'chq') {
        const r = await api('/api/cheques');
        const canPost = (state.me?.perms || []).includes('post');
        const KS = { received: 'مستلم', issued: 'صادر' }, SS = { pending: 'تحت التحصيل', cleared: 'اتصرف', bounced: 'مرتد', cancelled: 'ملغي' };
        out.innerHTML = reportCard('الشيكات', 'مستلمة وصادرة', `<div style="margin-bottom:var(--s3)">${canPost ? '<button class="btn btn-sm" id="chq-iss">شيك صادر لمورد</button>' : ''}</div>` + (r.length === 0
          ? '<div class="empty"><b>مفيش شيكات</b>الشيكات المستلمة من العملاء والصادرة للموردين هتظهر هنا.</div>'
          : `<div class="table-wrap"><table><thead><tr><th>النوع</th><th>الرقم</th><th>الطرف</th><th>البنك</th><th class="num">القيمة</th><th class="num">الاستحقاق</th><th>الحالة</th><th></th></tr></thead><tbody>
            ${r.map((x, i) => `<tr><td>${KS[x.kind]}</td><td class="ltr num">${esc(x.no)}</td><td>${esc(x.party)}</td><td>${esc(x.bank || '')}</td><td class="num">${fmt(x.amount)}</td><td class="num">${esc(x.due_day)}${x.status === 'pending' && x.due_day < today() ? ' <span class="tag bad">استحق</span>' : ''}</td><td><span class="tag ${x.status === 'bounced' ? 'bad' : x.status === 'pending' ? 'warn' : ''}">${SS[x.status]}</span></td><td style="white-space:nowrap">${canPost && x.status === 'pending' ? `<button class="btn btn-sm btn-primary" data-qs="${i}:clear">صرف</button> <button class="btn btn-sm" data-qs="${i}:${x.kind === 'received' ? 'bounce' : 'cancel'}">${x.kind === 'received' ? 'ارتد' : 'إلغاء'}</button>` : ''}</td></tr>`).join('')}
          </tbody></table></div>`));
        out.querySelectorAll('[data-qs]').forEach((b) => { b.onclick = async () => {
          const [i, action] = b.dataset.qs.split(':'); const c = r[+i];
          if (!confirm((action === 'clear' ? 'تأكيد صرف الشيك ' : action === 'bounce' ? 'تأكيد ارتداد الشيك ' : 'تأكيد إلغاء الشيك ') + c.no + ' بقيمة ' + c.amount + '؟')) return;
          try { await api('/api/cheques/' + c.id + '/settle', { method: 'POST', body: { action, day: today() } }); toast('تم'); render(); } catch (e) { toast(e.message, true); }
        }; });
        if ($('#chq-iss', out)) $('#chq-iss', out).onclick = () => chequeDialog({ kind: 'issued', party: '' }, () => render());
      }
    } catch (e) {
      out.innerHTML = `<div class="empty"><b>التقرير مش راضي يظهر</b>${esc(e.message)}<div style="margin-top:12px"><button class="btn btn-sm" data-reload="1">حاول تاني</button></div></div>`;
    }
  }
}

const ratioBox = (label, pct) => `<div class="card"><div class="figure"><span class="label">${esc(label)}</span><span class="value num">${pct === null ? '—' : pct + '<small>٪</small>'}</span></div></div>`;
const figBox = (label, v) => `<div class="card"><div class="figure"><span class="label">${esc(label)}</span><span class="value num">${fmt(v)}</span></div></div>`;
const reportCard = (title, sub, body) => `<div class="card"><div class="card-head"><h2>${esc(title)}</h2><span class="muted">${sub}</span></div>${body}</div>`;

/* ---------- settings ---------- */
const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
// الشهر بيتعرض عربي دايمًا: خانات التاريخ في المتصفح بتتكتب بلغة الجهاز، والاختيار ده بيخص الشهور المقفولة
function monthOptions(sel) {
  const now = new Date(), out = [];
  for (let back = 24; back >= -2; back--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1));
    const ym = d.toISOString().slice(0, 7);
    out.push(`<option value="${ym}"${ym === sel ? ' selected' : ''}>${AR_MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}</option>`);
  }
  return out.join('');
}
async function renderSettings() {
  const view = $('#view-settings');
  const [s, periods, feats, rd] = await Promise.all([api('/api/settings'), api('/api/periods'), api('/api/features').catch(() => null), api('/api/readiness').catch(() => null)]);
  state.settings = s;
  view.innerHTML = `
    <h1>الإعدادات</h1>
    <p class="muted">الإعدادات بتأثر على كل القيود الجديدة. تغيير نسبة الضريبة مش بيرجع يصحح قيود قديمة.</p>
    ${rd ? `<div class="card" style="margin-bottom:var(--s4)"><h3>التشغيل الحقيقي</h3><p class="${rd.items.find((i) => i.key === 'demo_data').ok ? 'ok' : 'err'}"><b>${rd.items.find((i) => i.key === 'demo_data').ok ? 'جاهز' : 'مش جاهز'}</b> — ${esc(rd.items.find((i) => i.key === 'demo_data').detail)}</p><p class="muted" style="font-size:var(--fh-fs-13)">لو القاعدة فيها بيانات عرض، التطبيق بيرفض يقوم في وضع الإنتاج لحد ما تتمسح.</p></div>` : ''}
    <div class="grid grid-2">
      <div class="card">
        <h3>البيانات الضريبية</h3>
        <div class="form-grid">
          <div><label for="sname">اسم الشركة</label><input id="sname" value="${esc(s.company_name || '')}"></div>
          <div><label for="svat">نسبة ضريبة القيمة المضافة ٪</label><input id="svat" type="number" min="0" max="100" step="0.5" dir="ltr" value="${esc(s.vat_rate || '14')}"></div>
        </div>
        <label style="display:flex;align-items:center;gap:8px;margin-top:var(--s4)">
          <input id="sinc" type="checkbox" style="width:20px;min-height:20px" ${s.vat_included !== '0' ? 'checked' : ''}> أسعار المنيو شاملة الضريبة
        </label>
        <div class="form-actions"><button class="btn btn-primary" id="ssave">حفظ</button></div>
        <p class="err" id="serr"></p>
      </div>
      <div class="card">
        <h3>تقفيل الشهور</h3>
        <p class="muted" style="font-size:var(--fh-fs-13)">الشهر المقفول بيرفض أي قيد جديد. التقفيل بيتأكد إن ميزان المراجعة متوازن الأول.</p>
        <div class="table-wrap"><table><thead><tr><th>الشهر</th><th>الحالة</th><th></th></tr></thead><tbody>
          ${periods.length === 0 ? '<tr><td colspan="3" class="muted">مفيش شهور مقفولة</td></tr>' : periods.map((p) => `
            <tr><td class="num">${esc(p.ym)}</td><td>${p.status === 'closed' ? '<span class="tag ok">مقفول</span>' : '<span class="tag">مفتوح</span>'}</td>
            <td><button class="btn btn-sm" data-ym="${esc(p.ym)}" data-status="${p.status === 'closed' ? 'open' : 'closed'}">${p.status === 'closed' ? 'افتح' : 'اقفل'}</button></td></tr>`).join('')}
        </tbody></table></div>
        <div class="form-actions">
          <select id="pym" aria-label="الشهر" style="max-width:200px">${monthOptions(today().slice(0, 7))}</select>
          <button class="btn" id="pclose">اقفل الشهر ده</button>
        </div>
      </div>
      <div class="card" style="grid-column:1/-1">
        <h3>كلمة سر المالك</h3>
        <p class="muted" style="font-size:var(--fh-fs-13)">غيّر كلمة سر المالك من هنا. كل تغيير بيتسجل في سجل الإجراءات (مين وامتى).</p>
        <div class="form-grid">
          <div><label for="opwold">كلمة السر الحالية</label><input id="opwold" type="password" autocomplete="current-password"></div>
          <div><label for="opwnew">كلمة السر الجديدة (8 أحرف على الأقل)</label><input id="opwnew" type="password" autocomplete="new-password"></div>
          <div><label for="opwcf">تأكيد كلمة السر الجديدة</label><input id="opwcf" type="password" autocomplete="new-password"></div>
        </div>
        <div class="form-actions"><button class="btn btn-primary" id="opwsave">حفظ كلمة السر</button></div>
        <p class="err" id="opwerr"></p>
      </div>
      ${feats && feats.features ? `<div class="card" style="grid-column:1/-1">
        <h3>الميزات <span class="tag">${(() => { const n = feats.features.filter((f) => !f.locked).length; return n === 1 ? "ميزة اختيارية واحدة" : n === 2 ? "ميزتان اختياريتان" : n + " ميزات اختيارية"; })()}</span></h3>
        <p class="muted" style="font-size:var(--fh-fs-13)">الإدارة العليا بس تقدر تقفل أو تفتح أي ميزة، وكل تغيير بيتسجل في السجل. لما ميزة تتقفل بيختفي تبويبها ومساراتها بترفض، والقيود القديمة بتفضل في الدفاتر وبتتقري من التقارير.</p>
        <div class="feat-list">${feats.features.filter((f) => !f.locked).map((f) => `
          <div class="feat">
            <div class="feat-txt"><b>${esc(f.name_ar)}</b><small class="feat-desc">${esc(f.desc_ar)}</small></div><span class="feat-st"><span class="st${f.enabled ? ' ok' : ''}">${f.enabled ? 'شغالة' : 'مقفولة'}</span>${f.can_edit ? `<button class="sw${f.enabled ? ' on' : ''}" role="switch" aria-checked="${f.enabled}" aria-label="${f.enabled ? 'إيقاف' : 'تشغيل'} ${esc(f.name_ar)}" data-fk="${esc(f.key)}" data-on="${f.enabled ? 1 : 0}"><span class="knob"></span></button>` : ''}</span>
          </div>`).join('')}</div>
      </div>` : ''}
    </div>`;

  $('#ssave').onclick = async () => {
    try {
      await api('/api/settings', { method: 'POST', body: { company_name: $('#sname').value, vat_rate: $('#svat').value, vat_included: $('#sinc').checked ? '1' : '0' } });
      toast('اتحفظت الإعدادات');
      render();
    } catch (e) { $('#serr').textContent = e.message; }
  };
  $('#opwsave').onclick = async () => { // v3.8: تغيير كلمة سر المالك
    const el = $('#opwerr'); el.textContent = '';
    const oldPw = $('#opwold').value, nw = $('#opwnew').value, cf = $('#opwcf').value;
    if (nw.length < 8) { el.textContent = 'كلمة السر الجديدة لازم 8 حروف أو أرقام على الأقل'; return; }
    if (nw !== cf) { el.textContent = 'التأكيد مش مطابق لكلمة السر الجديدة'; return; }
    try {
      await api('/api/owner-password', { method: 'POST', body: { old: oldPw, new: nw } });
      $('#opwold').value = ''; $('#opwnew').value = ''; $('#opwcf').value = '';
      toast('كلمة السر اتغيرت');
    } catch (e) { el.textContent = e.message; }
  };
  $$('[data-fk]').forEach((bt) => { bt.onclick = async () => {
    try { await api('/api/features/' + encodeURIComponent(bt.dataset.fk), { method: 'POST', body: { enabled: bt.dataset.on !== '1' } }); toast('اتغيرت الميزة'); await boot(); }
    catch (e) { toast(e.message, true); }
  }; });
  $('#pclose').onclick = async () => {
    try {
      await api('/api/periods', { method: 'POST', body: { ym: $('#pym').value, status: 'closed' } });
      toast('اتقفل الشهر');
      render();
    } catch (e) { toast(e.message, true); }
  };
  $$('[data-ym]').forEach((b) => { b.onclick = async () => {
    try {
      await api('/api/periods', { method: 'POST', body: { ym: b.dataset.ym, status: b.dataset.status } });
      render();
    } catch (e) { toast(e.message, true); }
  }; });
}

/* ---------- users and permissions (top management only) ---------- */
async function renderUsers() {
  const view = $('#view-users');
  const [users, roles, brs] = await Promise.all([api('/api/users'), api('/api/roles'), api('/api/branches')]);
  const brOpts = (sel) => `<option value="">كل الفروع (إدارة)</option>` + brs.map((b) => `<option value="${esc(b.slug)}"${b.slug === sel ? ' selected' : ''}>${esc(b.name_ar || b.slug)}</option>`).join('');
  const roleOpts = (sel) => Object.entries(roles.roles).filter(([k]) => k !== 'top').map(([k, v]) => `<option value="${k}"${k === sel ? ' selected' : ''}>${esc(v)}</option>`).join('');
  view.innerHTML = `
  <div class="card"><h2>المستخدمين</h2>
    <p class="muted">انت الإدارة العليا وتقدر تعمل كل حاجة. هنا تضيف محاسب أو مدير مالي وتحدد هو يقدر يعمل إيه.</p>
    <table class="tbl"><thead><tr><th>اسم المستخدم</th><th>الاسم</th><th>الدور</th><th>الفرع</th><th>الحالة</th><th></th></tr></thead><tbody>
    ${users.map((u) => `<tr><td dir="ltr">${esc(u.username)}</td><td>${esc(u.name)}</td>
      <td><select data-urole="${u.id}" aria-label="دور ${esc(u.username)}">${roleOpts(u.role)}</select></td>
      <td><select data-ubranch="${u.id}" aria-label="فرع ${esc(u.username)}">${brOpts(u.branch || '')}</select></td>
      <td>${u.active ? 'شغال' : 'موقوف'}</td>
      <td><button class="btn btn-ghost" data-utoggle="${u.id}" data-active="${u.active ? 0 : 1}">${u.active ? 'إيقاف' : 'تشغيل'}</button>
      <button class="btn btn-ghost" data-upw="${u.id}">كلمة مرور جديدة</button></td></tr>`).join('') || '<tr><td colspan="6" class="muted">لسه مفيش مستخدمين</td></tr>'}
    </tbody></table></div>
  <div class="card"><h3>إضافة مستخدم</h3>
    <div class="row"><label for="nu-un">اسم المستخدم</label><input id="nu-un" dir="ltr" maxlength="30"></div>
    <div class="row"><label for="nu-name">الاسم</label><input id="nu-name" maxlength="80"></div>
    <div class="row"><label for="nu-role">الدور</label><select id="nu-role">${roleOpts('accountant')}</select></div>
    <div class="row"><label for="nu-br">الفرع (المستخدم بيشوف بيانات فرعه بس)</label><select id="nu-br">${brOpts('')}</select></div>
    <div class="row"><label for="nu-pw">كلمة المرور (10 حروف على الأقل)</label><input id="nu-pw" type="password" dir="ltr" autocomplete="new-password"></div>
    <button id="nu-add" class="btn btn-primary">إضافة</button></div>
  <div class="card"><h3>صلاحيات كل دور</h3><p class="muted">علّم اللي الدور يقدر يعمله، واضغط حفظ. التغيير بيسري فورًا.</p>
    ${Object.keys(roles.grants).map((r) => `<fieldset class="perm-set"><legend>${esc(roles.roles[r])}</legend>
      ${Object.entries(roles.perms).map(([k, v]) => `<label class="chk"><input type="checkbox" data-role="${r}" value="${k}"${roles.grants[r].includes(k) ? ' checked' : ''}> ${esc(v)}</label>`).join('')}
      <button class="btn btn-primary" data-saveperms="${r}">حفظ صلاحيات ${esc(roles.roles[r])}</button></fieldset>`).join('')}</div>`;
  const act = async (fn, ok) => { try { await fn(); toast(ok); renderUsers(); } catch (e) { toast(e.message, true); } };
  $('#nu-add').onclick = () => act(() => api('/api/users', { method: 'POST', body: { username: $('#nu-un').value, name: $('#nu-name').value, role: $('#nu-role').value, branch: $('#nu-br').value || null, password: $('#nu-pw').value } }), 'اتضاف المستخدم');
  $$('[data-urole]').forEach((s) => { s.onchange = () => act(() => api('/api/users/' + s.dataset.urole, { method: 'POST', body: { role: s.value } }), 'اتغير الدور'); });
  $$('[data-ubranch]').forEach((s) => { s.onchange = () => act(() => api('/api/users/' + s.dataset.ubranch, { method: 'POST', body: { branch: s.value || null } }), 'اتغير الفرع'); });
  $$('[data-utoggle]').forEach((b) => { b.onclick = () => act(() => api('/api/users/' + b.dataset.utoggle, { method: 'POST', body: { active: b.dataset.active === '1' } }), 'تم'); });
  $$('[data-upw]').forEach((b) => { b.onclick = () => { const pw = prompt('كلمة المرور الجديدة (10 حروف على الأقل)'); if (pw) act(() => api('/api/users/' + b.dataset.upw, { method: 'POST', body: { password: pw } }), 'اتغيرت كلمة المرور'); }; });
  $$('[data-saveperms]').forEach((b) => { b.onclick = async () => {
    const body = { role: b.dataset.saveperms, perms: $$(`[data-role="${b.dataset.saveperms}"]:checked`).map((c) => c.value) };
    try { await api('/api/roles', { method: 'POST', body }); toast('اتحفظت الصلاحيات'); renderUsers(); }
    catch (e) {
      if (/^CONFIRM:/.test(e.message)) { if (confirm('⚠️ ' + e.message.replace(/^CONFIRM:\s*/, ''))) act(() => api('/api/roles', { method: 'POST', body: { ...body, confirm: true } }), 'اتحفظت الصلاحيات'); }
      else toast(e.message, true);
    }
  }; });
  view.insertAdjacentHTML('beforeend', `<div class="card"><h3>نسخة احتياطية</h3>
    <p class="muted">نزّل نسخة من كل الحسابات، أو ارجع لنسخة قديمة. الاسترجاع بياخد نسخة أمان من الحالي الأول، وبيتطبق لما تقفل البرنامج وتفتحه تاني.</p>
    <div class="row"><a class="btn btn-ghost" id="bk-dl" href="/api/backup" download>تنزيل نسخة احتياطية</a></div>
    <div class="row"><label for="bk-file">ملف نسخة للاسترجاع</label><input id="bk-file" type="file" accept=".db"></div>
    <p class="muted">الاسترجاع بيمسح البيانات الحالية ويحط النسخة مكانها. للتأكيد اكتب الكلمة الإنجليزية اللي في الخانة (RESTORE) زي ما هي.</p><div class="row"><label for="bk-ok">اكتب RESTORE للتأكيد</label><input id="bk-ok" dir="ltr" autocomplete="off" placeholder="RESTORE"></div>
    <div class="row"><button class="btn btn-danger" id="bk-go">استرجاع النسخة</button></div></div>`);
  $('#bk-go').onclick = async () => {
    const f = $('#bk-file').files[0];
    if (!f) return toast('اختار ملف النسخة الأول', true);
    if ($('#bk-ok').value.trim() !== 'RESTORE') return toast('اكتب RESTORE للتأكيد', true);
    try {
      // v2.59: الأول بنسأل السيرفر بالأرقام (dry_run)، ونطلب تأكيد بيها، والنسخة الأقدم محتاجة موافقة صريحة تانية
      const H = { 'x-requested-with': 'ledger', 'x-confirm-restore': 'RESTORE' };
      const pre = await fetch('/api/backup/restore?dry_run=1', { method: 'POST', credentials: 'same-origin', headers: H, body: f });
      const pd = await pre.json().catch(() => ({}));
      if (!pre.ok) throw new Error(pd.error || 'حصل خطأ');
      if (!confirm(pd.message + '\n\nهيتاخد نسخة أمان بتاريخ اليوم قبل الاسترجاع. تكمّل؟')) return;
      if (pd.older && !confirm('تحذير: النسخة دي أقدم من الدفتر الحالي وهتمسح قيود أحدث منها. متأكد إنك عايز ترجّع نسخة أقدم؟')) return;
      const res = await fetch('/api/backup/restore' + (pd.older ? '?allow_older=yes' : ''), { method: 'POST', credentials: 'same-origin', headers: H, body: f });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'حصل خطأ');
      toast(d.note || 'النسخة جاهزة، أعد تشغيل البرنامج');
    } catch (e) { toast(e.message, true); }
  };
}


/* ---------- staff: advances and salaries per employee ---------- */
async function renderStaff() {
  const view = $('#view-staff');
  const month = state.staffMonth || today().slice(0, 7), branch = state.staffBranch || '';
  const SPAGE = 50, sq = state.staffQ || '', spage = Math.max(0, state.staffPage || 0); // search and 50-per-page, so thousands of employees stay quick
  const [d, brs] = await Promise.all([api('/api/staff?month=' + month + (branch ? '&branch=' + encodeURIComponent(branch) : '') + '&limit=' + SPAGE + '&offset=' + (spage * SPAGE) + (sq ? '&q=' + encodeURIComponent(sq) : '')), api('/api/branches')]);
  const paged = d.all_count > SPAGE || sq; // small companies see the screen exactly as before
  const canPost = (state.me?.perms || []).includes('post');
  view.innerHTML = `
    <h1>الموظفين</h1>
    <p class="muted">المرتبات والسلف والقروض لكل موظف. بيانات الخصم والسلف جاية من برنامج طاقم تلقائيًا، وصرف المرتب بيتسجل من هنا.</p>
    <div class="card"><div class="form-grid">
      <div><label for="smonth">الشهر</label><select id="smonth">${monthOptions(esc(month))}</select></div>
      <div><label for="sbranch">الفرع</label><select id="sbranch"><option value="">كل الفروع</option>${brs.map((b) => `<option value="${esc(b.slug)}"${b.slug === branch ? ' selected' : ''}>${esc(b.name_ar)}</option>`).join('')}</select></div>
    </div></div>
    ${paged ? `<div class="card"><label for="sq">بحث بالاسم أو الكود</label><input id="sq" type="search" value="${esc(sq)}" placeholder="اكتب جزء من الاسم أو الكود" maxlength="60"></div>` : ''}
    <div class="kpis" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:var(--s3);margin:var(--s4) 0">
      <div class="card"><div class="muted">مرتبات مستحقة</div><b>${fmt(d.totals.due)}</b></div>
      <div class="card"><div class="muted">اتصرف</div><b>${fmt(d.totals.paid)}</b></div>
      <div class="card"><div class="muted">لسه مستحق</div><b>${fmt(d.totals.unpaid)}</b></div>
      <div class="card"><div class="muted">أرصدة السلف عند الموظفين</div><b>${fmt(d.totals.advance_balance)}</b></div>
    </div>
    <div class="card"><div class="table-wrap" tabindex="0"><table><thead><tr><th>الموظف</th><th>الفرع</th><th class="num">رصيد السلف</th><th class="num">مرتب الشهر</th><th class="num">اتصرف</th><th class="num">المتبقي</th><th></th></tr></thead><tbody>
      ${d.employees.map((e) => `<tr><td><b>${esc(e.name)}</b><div class="muted" dir="ltr">${esc(e.code)}</div></td><td>${esc((brs.find((b) => b.slug === e.branch) || {}).name_ar || e.branch || '')}</td>
        <td class="num">${fmt(e.advance_balance)}</td><td class="num">${fmt(e.due)}</td><td class="num">${fmt(e.paid)}</td><td class="num">${e.unpaid > 0 ? '<b>' + fmt(e.unpaid) + '</b>' : '—'}</td>
        <td>${canPost && e.unpaid > 0 ? `<button class="btn btn-primary" data-pay="${esc(e.code)}" data-name="${esc(e.name)}" data-br="${esc(e.branch || '')}" data-amt="${e.unpaid}">صرف المرتب</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">لسه مفيش بيانات موظفين. هتظهر أول ما طاقم يبعت مرتبات أو سلف.</td></tr>'}
    </tbody></table></div>${paged ? `<div class="form-actions" style="margin-top:12px"><button class="btn btn-ghost" id="sprev"${spage <= 0 ? ' disabled' : ''}>السابق</button><span class="muted">${d.total ? (d.offset + 1) + '–' + (d.offset + d.employees.length) + ' من ' + d.total : 'مفيش نتايج'}</span><button class="btn btn-ghost" id="snext"${d.offset + d.employees.length >= d.total ? ' disabled' : ''}>التالي</button></div>` : ''}</div>`;
  $('#smonth').onchange = (e) => { state.staffMonth = e.target.value; state.staffPage = 0; renderStaff(); };
  $('#sbranch').onchange = (e) => { state.staffBranch = e.target.value; state.staffPage = 0; renderStaff(); };
  if ($('#sq')) { let tm; $('#sq').oninput = (e) => { clearTimeout(tm); tm = setTimeout(async () => { state.staffQ = e.target.value.trim(); state.staffPage = 0; await renderStaff(); const el = $('#sq'); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }, 300); }; }
  if ($('#sprev')) $('#sprev').onclick = () => { state.staffPage = spage - 1; renderStaff(); };
  if ($('#snext')) $('#snext').onclick = () => { state.staffPage = spage + 1; renderStaff(); };
  $$('[data-pay]').forEach((b) => { b.onclick = () => payDialog({ code: b.dataset.pay, name: b.dataset.name, branch: b.dataset.br, month, due: Number(b.dataset.amt) }); });
}

function payDialog({ code, name, branch, month, due }) {
  const ov = document.createElement('div');
  ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;z-index:50;padding:16px';
  ov.innerHTML = `<div class="card" role="dialog" aria-modal="true" aria-label="صرف مرتب" style="max-width:420px;width:100%">
    <h2 style="margin-top:0">صرف مرتب ${esc(name)}</h2>
    <p class="muted">مرتب ${esc(month)} · المتبقي ${fmt(due)}</p>
    <label for="pay_amt">المبلغ (ج.م)</label><input id="pay_amt" type="number" min="0.01" step="0.01" max="${due}" value="${due}" dir="ltr" inputmode="decimal">
    <label for="pay_from" style="margin-top:12px">يتصرف من</label><select id="pay_from"><option value="cash">خزنة الفرع (نقدي)</option><option value="bank">البنك</option><option value="wallet">محفظة إلكترونية</option></select>
    <p id="pay_err" class="err" role="alert"></p>
    <div class="form-actions"><button class="btn btn-primary" id="pay_go">تأكيد الصرف</button><button class="btn btn-ghost" id="pay_cancel">إلغاء</button></div></div>`;
  document.body.appendChild(ov);
  const close = () => ov.remove();
  $('#pay_cancel', ov).onclick = close; ov.onclick = (e) => { if (e.target === ov) close(); };
  ov.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  $('#pay_amt', ov).focus();
  $('#pay_go', ov).onclick = async () => {
    const amt = Number($('#pay_amt', ov).value);
    if (!(amt > 0) || amt > due + 0.005) { $('#pay_err', ov).textContent = 'المبلغ لازم يكون أكبر من صفر ومايزيدش عن ' + due; return; }
    $('#pay_go', ov).disabled = true; // one click, one payment
    try { await api('/api/salary-payment', { method: 'POST', body: { employee_code: code, employee_name: name, branch, month, amount: amt, paid_from: $('#pay_from', ov).value } }); close(); toast('تم تسجيل صرف المرتب'); renderStaff(); }
    catch (e) { $('#pay_err', ov).textContent = e.message; $('#pay_go', ov).disabled = false; }
  };
}

function vendorOverlay(label, html) {
  const ov = document.createElement('div');
  ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;z-index:50;padding:16px';
  const wide = label === 'كشف حساب مورد' || label === 'مصدر الرقم';
  ov.innerHTML = `<div class="card" role="dialog" aria-modal="true" aria-label="${esc(label)}" style="max-width:${wide ? 920 : 420}px;width:100%;max-height:90vh;overflow:auto">${html}</div>`;
  document.body.appendChild(ov);
  const close = () => ov.remove();
  ov.onclick = (e) => { if (e.target === ov) close(); };
  ov.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  return { ov, close };
}

async function vendorStatementDialog(vendor, asOf) {
  let st;
  try { st = await api('/api/vendor-statement?vendor=' + encodeURIComponent(vendor) + (asOf ? '&as_of=' + encodeURIComponent(asOf) : '')); } catch (e) { return; }
  const { ov, close } = vendorOverlay('كشف حساب مورد', `<h2 style="margin-top:0">كشف حساب ${esc(vendor)}</h2>
    <p class="muted">مهلة السداد ${st.terms_days} يوم · الرصيد المستحق <b class="num">${fmt(st.balance)}</b>${st.overdue > 0 ? ` · متأخر <b class="num">${fmt(st.overdue)}</b>` : ''}</p>
    <div class="table-wrap"><table style="white-space:nowrap"><thead><tr><th>التاريخ</th><th>المستند</th><th>البيان</th><th class="num">مشتريات</th><th class="num">مدفوع</th><th class="num">الرصيد</th><th class="num">الاستحقاق</th></tr></thead><tbody>
    ${st.lines.map((l) => `<tr><td class="num">${esc(l.day)}</td><td class="ltr num">${esc(l.doc)}</td><td>${esc(l.memo || '')}</td><td class="num">${l.credit ? fmt(l.credit) : ''}</td><td class="num">${l.debit ? fmt(l.debit) : ''}</td><td class="num">${fmt(l.balance)}</td><td class="num">${esc(l.due_date || '')}</td></tr>`).join('')}
    </tbody></table></div>
    <div class="form-actions"><button class="btn btn-ghost" id="vs_close">إغلاق</button></div>`);
  $('#vs_close', ov).onclick = close;
}

async function customerStatementDialog(name, asOf) {
  let st;
  try { st = await api('/api/customer-statement?customer=' + encodeURIComponent(name) + (asOf ? '&as_of=' + encodeURIComponent(asOf) : '')); } catch (e) { return; }
  const { ov, close } = vendorOverlay('كشف حساب مورد', `<h2 style="margin-top:0">كشف حساب ${esc(name)}</h2>
    <p class="muted">مهلة السداد ${st.terms_days} يوم${st.credit_limit ? ' · حد الائتمان ' + fmt(st.credit_limit) : ''} · المستحق علينا <b class="num">${fmt(st.balance)}</b>${st.overdue > 0 ? ` · متأخر <b class="num">${fmt(st.overdue)}</b>` : ''}</p>
    <div class="table-wrap"><table style="white-space:nowrap"><thead><tr><th>التاريخ</th><th>المستند</th><th>البيان</th><th class="num">مبيعات آجل</th><th class="num">محصّل</th><th class="num">الرصيد</th><th class="num">الاستحقاق</th></tr></thead><tbody>
    ${st.lines.map((l) => `<tr><td class="num">${esc(l.day)}</td><td class="ltr num">${esc(l.doc)}</td><td>${esc(l.memo || '')}</td><td class="num">${l.debit ? fmt(l.debit) : ''}</td><td class="num">${l.credit ? fmt(l.credit) : ''}</td><td class="num">${fmt(l.balance)}</td><td class="num">${esc(l.due_date || '')}</td></tr>`).join('')}
    </tbody></table></div>
    <div class="form-actions"><button class="btn btn-ghost" id="cs_close">إغلاق</button></div>`);
  $('#cs_close', ov).onclick = close;
}
const newEv = (p) => p + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
async function branchSelectHtml(id) {
  const me = state.me || {};
  if (me.branch) return `<input id="${id}" value="${esc(me.branch)}" disabled>`;
  const brs = await api('/api/branches');
  return `<select id="${id}">${brs.map((b) => `<option value="${esc(b.slug)}">${esc(b.name_ar || b.slug)}</option>`).join('')}</select>`;
}
async function customerReceiptDialog(x, done) {
  const due = x.balance; const bsel = await branchSelectHtml('cr_br');
  const { ov, close } = vendorOverlay('تحصيل', `<h2 style="margin-top:0">تحصيل من ${esc(x.customer)}</h2>
    <p class="muted">المستحق ${fmt(due)}${x.overdue > 0 ? ' · منه متأخر ' + fmt(x.overdue) : ''}. تقدر تحصّل جزء.</p>
    <label for="cr_amt">المبلغ (ج.م)</label><input id="cr_amt" type="number" min="0.01" step="0.01" max="${due}" value="${due}" dir="ltr" inputmode="decimal">
    <label for="cr_to" style="margin-top:12px">يتحصّل في</label><select id="cr_to"><option value="cash">خزنة (نقدي)</option><option value="bank">البنك</option><option value="wallet">محفظة إلكترونية</option></select>
    <label for="cr_br" style="margin-top:12px">الفرع اللي استلم الفلوس</label>${bsel}
    <label for="cr_day" style="margin-top:12px">التاريخ</label><input id="cr_day" type="date" value="${today()}">
    <label for="cr_ref" style="margin-top:12px">مرجع (إيصال / رقم تحويل)</label><input id="cr_ref" maxlength="40" dir="ltr">
    <p id="cr_err" class="err" role="alert"></p>
    <div class="form-actions"><button class="btn btn-primary" id="cr_go">تأكيد التحصيل</button><button class="btn btn-ghost" id="cr_cancel">إلغاء</button></div>`);
  const evid = newEv('cr'); $('#cr_cancel', ov).onclick = close; $('#cr_amt', ov).focus();
  $('#cr_go', ov).onclick = async () => {
    const amt = Number($('#cr_amt', ov).value);
    if (!(amt > 0) || amt > due + 0.005) { $('#cr_err', ov).textContent = 'المبلغ لازم يكون أكبر من صفر ومايزيدش عن ' + due; return; }
    $('#cr_go', ov).disabled = true;
    try { await api('/api/customer-receipt', { method: 'POST', body: { event_id: evid, customer: x.customer, amount: amt, paid_to: $('#cr_to', ov).value, day: $('#cr_day', ov).value, ref: $('#cr_ref', ov).value, branch: $('#cr_br', ov).value } }); close(); toast('تم التحصيل'); done && done(); }
    catch (e) { $('#cr_err', ov).textContent = e.message; $('#cr_go', ov).disabled = false; }
  };
}
async function customerDialog(done) {
  const { ov, close } = vendorOverlay('عميل جديد', `<h2 style="margin-top:0">عميل آجل جديد</h2>
    <label for="cu_name">اسم الشركة</label><input id="cu_name" maxlength="80">
    <label for="cu_ph" style="margin-top:12px">تليفون</label><input id="cu_ph" maxlength="20" dir="ltr">
    <label for="cu_terms" style="margin-top:12px">مهلة السداد (يوم)</label><input id="cu_terms" type="number" min="0" max="365" value="30" dir="ltr">
    <label for="cu_lim" style="margin-top:12px">حد الائتمان (ج.م، 0 = بدون حد)</label><input id="cu_lim" type="number" min="0" step="1" value="0" dir="ltr">
    <p id="cu_err" class="err" role="alert"></p>
    <div class="form-actions"><button class="btn btn-primary" id="cu_go">حفظ</button><button class="btn btn-ghost" id="cu_cancel">إلغاء</button></div>`);
  $('#cu_cancel', ov).onclick = close; $('#cu_name', ov).focus();
  $('#cu_go', ov).onclick = async () => { try { await api('/api/customers', { method: 'POST', body: { name: $('#cu_name', ov).value, phone: $('#cu_ph', ov).value, terms_days: +$('#cu_terms', ov).value, credit_limit: +$('#cu_lim', ov).value } }); close(); toast('اتحفظ العميل'); done && done(); } catch (e) { $('#cu_err', ov).textContent = e.message; } };
}
async function customerInvoiceDialog(done) {
  const custs = await api('/api/customers'); const bsel = await branchSelectHtml('ci_br');
  const { ov, close } = vendorOverlay('فاتورة آجل', `<h2 style="margin-top:0">فاتورة بيع آجل</h2>
    <label for="ci_c">العميل</label><select id="ci_c">${custs.filter((c) => c.active).map((c) => `<option value="${esc(c.name)}">${esc(c.name)}</option>`).join('')}</select>
    <label for="ci_br" style="margin-top:12px">الفرع</label>${bsel}
    <label for="ci_amt" style="margin-top:12px">الإجمالي شامل الضريبة (ج.م)</label><input id="ci_amt" type="number" min="0.01" step="0.01" dir="ltr" inputmode="decimal">
    <label for="ci_day" style="margin-top:12px">التاريخ</label><input id="ci_day" type="date" value="${today()}">
    <label for="ci_ref" style="margin-top:12px">رقم الفاتورة / مرجع</label><input id="ci_ref" maxlength="40" dir="ltr">
    <p id="ci_err" class="err" role="alert"></p>
    <div class="form-actions"><button class="btn btn-primary" id="ci_go">تسجيل الفاتورة</button><button class="btn btn-ghost" id="ci_cancel">إلغاء</button></div>`);
  const evid = newEv('ci'); $('#ci_cancel', ov).onclick = close;
  $('#ci_go', ov).onclick = async () => { $('#ci_go', ov).disabled = true; try { await api('/api/customer-invoice', { method: 'POST', body: { event_id: evid, customer: $('#ci_c', ov).value, amount: Number($('#ci_amt', ov).value), day: $('#ci_day', ov).value, ref: $('#ci_ref', ov).value, branch: $('#ci_br', ov).value } }); close(); toast('اتسجلت الفاتورة'); done && done(); } catch (e) { $('#ci_err', ov).textContent = e.message; $('#ci_go', ov).disabled = false; } };
}
async function chequeDialog(x, done) {
  const rec = x.kind === 'received'; const bsel = await branchSelectHtml('qc_br');
  const { ov, close } = vendorOverlay('شيك', `<h2 style="margin-top:0">${rec ? 'شيك مستلم من ' + esc(x.party) : 'شيك صادر لمورد'}</h2>
    ${rec ? '' : '<label for="qc_p">المورد</label><input id="qc_p" maxlength="80">'}
    <label for="qc_br" style="margin-top:12px">الفرع</label>${bsel}
    <label for="qc_no" style="margin-top:12px">رقم الشيك</label><input id="qc_no" maxlength="30" dir="ltr">
    <label for="qc_bank" style="margin-top:12px">البنك</label><input id="qc_bank" maxlength="60">
    <label for="qc_amt" style="margin-top:12px">القيمة (ج.م)</label><input id="qc_amt" type="number" min="0.01" step="0.01" ${x.max ? 'max="' + x.max + '"' : ''} dir="ltr" inputmode="decimal">
    <label for="qc_day" style="margin-top:12px">تاريخ ${rec ? 'الاستلام' : 'الإصدار'}</label><input id="qc_day" type="date" value="${today()}">
    <label for="qc_due" style="margin-top:12px">تاريخ الاستحقاق (لو الشيك آجل)</label><input id="qc_due" type="date" value="${today()}">
    <p id="qc_err" class="err" role="alert"></p>
    <div class="form-actions"><button class="btn btn-primary" id="qc_go">تسجيل الشيك</button><button class="btn btn-ghost" id="qc_cancel">إلغاء</button></div>`);
  const evid = newEv('q'); $('#qc_cancel', ov).onclick = close;
  $('#qc_go', ov).onclick = async () => { $('#qc_go', ov).disabled = true; try { await api('/api/cheques', { method: 'POST', body: { event_id: evid, kind: x.kind, party: rec ? x.party : $('#qc_p', ov).value, branch: $('#qc_br', ov).value, no: $('#qc_no', ov).value, bank: $('#qc_bank', ov).value, amount: Number($('#qc_amt', ov).value), day: $('#qc_day', ov).value, due_day: $('#qc_due', ov).value } }); close(); toast('اتسجل الشيك'); done && done(); } catch (e) { $('#qc_err', ov).textContent = e.message; $('#qc_go', ov).disabled = false; } };
}

function vendorPayDialog(x, done) {
  const due = x.balance;
  const { ov, close } = vendorOverlay('سداد مورد', `<h2 style="margin-top:0">سداد ${esc(x.vendor)}</h2>
    <p class="muted">المستحق ${fmt(due)}${x.overdue > 0 ? ' · منه متأخر ' + fmt(x.overdue) : ''}. تقدر تسدد جزء.</p>
    <label for="vp_amt">المبلغ (ج.م)</label><input id="vp_amt" type="number" min="0.01" step="0.01" max="${due}" value="${due}" dir="ltr" inputmode="decimal">
    <label for="vp_from" style="margin-top:12px">يتسدد من</label><select id="vp_from"><option value="cash">خزنة الفرع (نقدي)</option><option value="bank">البنك</option><option value="wallet">محفظة إلكترونية</option></select>
    <label for="vp_day" style="margin-top:12px">التاريخ</label><input id="vp_day" type="date" value="${today()}">
    <label for="vp_ref" style="margin-top:12px">مرجع (إيصال / رقم تحويل)</label><input id="vp_ref" maxlength="40" dir="ltr">
    <p id="vp_err" class="err" role="alert"></p>
    <div class="form-actions"><button class="btn btn-primary" id="vp_go">تأكيد السداد</button><button class="btn btn-ghost" id="vp_cancel">إلغاء</button></div>`);
  const evId = 'vp-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); // a retry of the same dialog can never pay twice
  $('#vp_cancel', ov).onclick = close;
  $('#vp_amt', ov).focus();
  $('#vp_go', ov).onclick = async () => {
    const amt = Number($('#vp_amt', ov).value);
    if (!(amt > 0) || amt > due + 0.005) { $('#vp_err', ov).textContent = 'المبلغ لازم يكون أكبر من صفر ومايزيدش عن ' + due; return; }
    $('#vp_go', ov).disabled = true;
    try { await api('/api/vendor-payment', { method: 'POST', body: { event_id: evId, vendor: x.vendor, amount: amt, paid_from: $('#vp_from', ov).value, day: $('#vp_day', ov).value, ref: $('#vp_ref', ov).value } }); close(); toast('اتسجل السداد'); done(); }
    catch (e) { $('#vp_err', ov).textContent = e.message; $('#vp_go', ov).disabled = false; }
  };
}

/* ---------- fixed assets (الأصول الثابتة) ---------- */
async function renderAssets() {
  const view = $('#view-assets');
  view.innerHTML = `
    <h1>الأصول الثابتة والإهلاك</h1>
    <p class="muted">سجل المعدات والأثاث وأجهزة الكاشير: التكلفة والعمر الافتراضي وإهلاك شهري بالقسط الثابت. كل أصل بيتقيد له إهلاك مرة واحدة في الشهر.</p>
    <div class="card">
      <h2>أصل جديد</h2>
      <div class="form-grid">
        <div><label for="a_code">كود الأصل</label><input id="a_code" placeholder="EQ-1" dir="ltr"></div>
        <div><label for="a_name">الاسم</label><input id="a_name" placeholder="فرن بيتزا"></div>
        <div><label for="a_acc">الحساب</label><select id="a_acc">
          <option value="1401">1401 معدات المطبخ</option>
          <option value="1402">1402 أثاث وديكور</option>
          <option value="1403">1403 أجهزة الكاشير والطابعات</option>
        </select></div>
        <div><label for="a_cost">التكلفة (ج.م)</label><input id="a_cost" type="number" min="0" step="0.01" dir="ltr" inputmode="decimal"></div>
        <div><label for="a_salv">القيمة التخريدية</label><input id="a_salv" type="number" min="0" step="0.01" dir="ltr" inputmode="decimal" placeholder="0"></div>
        <div><label for="a_life">العمر (شهور)</label><input id="a_life" type="number" min="1" step="1" dir="ltr" inputmode="numeric" placeholder="60"></div>
        <div><label for="a_start">تاريخ التشغيل</label><input id="a_start" type="date" value="${today()}" dir="ltr"></div>
        <div><label for="a_branch">الفرع</label><select id="a_branch"><option value="">— اختر —</option></select></div>
        <div><label for="a_paid">مدفوع من</label><select id="a_paid">
          <option value="1101">خزنة الفرع — نقدية</option>
          <option value="1110">البنك</option>
          <option value="1120">محفظة إلكترونية</option>
          <option value="2101">على حساب الموردين</option>
          <option value="none">مسجل في مكان تاني (سجل فقط)</option>
        </select></div>
      </div>
      <div class="form-actions"><button class="btn btn-primary" id="a_save">أضف الأصل</button></div>
      <p class="err" id="a_err"></p>
    </div>
    <div class="card" style="margin-top:var(--s6)">
      <h2>إهلاك الشهر</h2>
      <div class="form-grid">
        <div><label for="a_ym">الشهر</label><select id="a_ym">${monthOptions(today().slice(0, 7))}</select></div>
        <div style="display:flex;align-items:end"><button class="btn btn-primary" id="a_dep">شغّل الإهلاك</button></div>
        <div style="display:flex;align-items:end"><span class="muted" id="a_dep_out"></span></div>
      </div>
    </div>
    <div id="a_list" style="margin-top:var(--s6)"></div>`;

  const branches = await api('/api/branches').catch(() => []);
  const blist = (Array.isArray(branches) ? branches : []).filter((b) => b && b.slug);
  if (blist.length) {
    $('#a_branch').innerHTML = '<option value="">— اختر —</option>' +
      blist.map((b) => `<option value="${esc(b.slug)}">${esc(b.name_ar || b.slug)}</option>`).join('');
  } else { // a fresh ledger with no branches yet: type the branch code instead of picking from an empty list
    const inp = document.createElement('input');
    inp.id = 'a_branch'; inp.placeholder = 'كود الفرع، مثال b1'; inp.dir = 'ltr'; inp.setAttribute('autocomplete', 'off');
    $('#a_branch').replaceWith(inp);
  }

  const dispose = async (id) => {
    const day = prompt('تاريخ الاستبعاد (YYYY-MM-DD)', today());
    if (!day) return;
    const proceeds = prompt('قيمة البيع (صفر لو اترمى)', '0');
    if (proceeds === null) return;
    try {
      const r = await api('/api/assets/' + id + '/dispose', { method: 'POST', body: { day, proceeds: Number(proceeds) || 0 } });
      toast(r.gain ? 'اتستبعد — ربح ' + fmt(r.gain) : r.loss ? 'اتستبعد — خسارة ' + fmt(r.loss) : 'اتستبعد');
      render();
    } catch (e) { toast(e.message, true); }
  };

  const bname = (slug) => { const hit = blist.find((b) => b.slug === slug); return hit ? (hit.name_ar || slug) : slug; };
  const load = async () => {
    let rows = [];
    try { rows = await api('/api/assets'); } catch (e) { $('#a_list').innerHTML = `<div class="empty"><b>تعذر تحميل الأصول</b>${esc(e.message)}</div>`; return; }
    $('#a_list').innerHTML = (rows.length === 0)
      ? '<div class="empty"><b>مفيش أصول مسجلة</b>أول أصل تضيفه هيظهر هنا بالقيمة الدفترية والإهلاك الشهري.</div>'
      : `<h2>سجل الأصول</h2><div class="table-wrap"><table><thead><tr>
          <th>الكود</th><th>الأصل</th><th>الفرع</th><th class="num">التكلفة</th><th class="num">إهلاك متراكم</th>
          <th class="num">القيمة الدفترية</th><th class="num">إهلاك شهري</th><th>الحالة</th><th></th>
        </tr></thead><tbody>
        ${rows.map((a) => `<tr>
          <td class="num">${esc(a.code)}</td><td>${esc(a.name_ar)}</td><td>${esc(a.branch ? bname(a.branch) : '')}</td>
          <td class="num">${fmt(a.cost)}</td><td class="num">${fmt(a.accum)}</td><td class="num">${fmt(a.book)}</td>
          <td class="num">${fmt(a.monthly)}</td>
          <td>${a.disposed_day ? 'مستبعد ' + esc(a.disposed_day) : (a.active ? 'شغال' : 'موقوف')}</td>
          <td>${a.disposed_day ? '' : `<button class="btn btn-ghost btn-sm" data-dispose="${esc(a.id)}">استبعاد</button>`}</td>
        </tr>`).join('')}
      </tbody></table></div>`;
    $$('[data-dispose]').forEach((b) => { b.onclick = () => dispose(b.dataset.dispose); });
  };
  await load();

  $('#a_save').onclick = async () => {
    const err = $('#a_err');
    err.textContent = '';
    const body = {
      code: $('#a_code').value, name_ar: $('#a_name').value, account: $('#a_acc').value,
      cost: Number($('#a_cost').value || 0), salvage: Number($('#a_salv').value || 0),
      life_months: Number($('#a_life').value || 0), start_day: $('#a_start').value,
      branch: $('#a_branch').value, paid_from: $('#a_paid').value,
    };
    if (!body.branch) { err.textContent = 'اختر الفرع'; return; }
    try {
      await api('/api/assets', { method: 'POST', body });
      toast('اتضاف الأصل');
      render();
    } catch (e) { err.textContent = e.message; }
  };

  $('#a_dep').onclick = async () => {
    const out = $('#a_dep_out');
    out.textContent = '...';
    try {
      const ym = $('#a_ym').value;
      const r = await api('/api/assets/depreciate', { method: 'POST', body: { ym } });
      const msg = r.assets ? `اتقيد إهلاك ${r.assets} أصل بمبلغ ${fmt(r.total)} لشهر ${ym}` : 'مفيش حاجة تتقيد الشهر ده';
      await render();
      const o = $('#a_dep_out'); if (o) o.textContent = msg;
      toast(msg);
    } catch (e) { out.textContent = ''; toast(e.message, true); }
  };
}

/* ---------- boot ---------- */
async function boot() {
  try {
    const me = await api('/api/me');
    $('#company-line').textContent = me.company || 'الحسابات';
    $('#ver').textContent = '0.1.0';
    state.me = me;
    const has = (p) => (me.perms || []).includes(p);
    const need = { today: 'view', journal: 'view', expense: 'post', reports: 'reports_view', staff: 'staff_view', settings: 'settings_view', users: me.role === 'top' ? 'view' : '-', assets: me.role === 'top' ? 'view' : '-' };
    $$('.tab').forEach((b) => { b.hidden = !has(need[b.dataset.tab] || 'view'); });
    // v3.3: تبويب ميزته مقفولة من الإدارة العليا بيختفي
    const featOfTab = { assets: 'assets', staff: 'staff' };
    $$('.tab').forEach((b) => { const fk = featOfTab[b.dataset.tab]; if (fk && me.features && me.features[fk] === false) b.hidden = true; });
    $('#company-line').textContent = (me.company || 'الحسابات') + ' · ' + (me.role_name || '');
    showApp();
    if ($(`.tab[data-tab="${state.tab}"]`).hidden) state.tab = 'today';
    setTab(state.tab);
  } catch (e) {
    if (e.message === 'unauthorized') showLogin();
  }
}

$('#login-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const err = $('#login-err');
  err.textContent = '';
  try {
    await api('/api/login', { method: 'POST', body: { username: $('#un').value, password: $('#pw').value } });
    $('#pw').value = '';
    await boot();
  } catch (e) { err.textContent = e.message; }
});

$('#logout').addEventListener('click', async () => {
  await fetch('/api/logout', { method: 'POST', headers: { 'x-requested-with': 'ledger' } });
  showLogin();
});

$$('.tab').forEach((b) => { b.onclick = () => setTab(b.dataset.tab); });

// theme: the saved choice wins, else follow the system. Dark uses the dark logo.
const MID = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 18a6 6 0 0 0 0-12v12z"/></svg>';
const MOON = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>';
const SUN = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>';
function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  $$('img[data-logo]').forEach((i) => { i.src = t === 'dark' ? '/logo-dark.png' : '/logo.png'; });
  $$('.theme-btn').forEach((b) => { b.innerHTML = t === 'light' ? SUN : t === 'medium' ? MID : MOON; b.setAttribute('aria-label', { light: 'الوضع الفاتح', medium: 'الوضع المتوسط', dark: 'الوضع الداكن' }[t]); b.title = b.getAttribute('aria-label'); });
  const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = t === 'dark' ? '#0B0A08' : t === 'medium' ? '#0d1713' : '#0F4A32';
}
window.__fhApplyTheme = applyTheme;
(function initTheme() {
  let saved = null; try { saved = localStorage.getItem('fh_theme'); } catch (e) {}
  const sys = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const t = ['light', 'medium', 'dark'].includes(saved) ? saved : (sys ? 'dark' : 'light');
  // الشريط العلوي بقى فيه دايرة المظهر المشتركة؛ الزرار القديم بيفضل في شاشة الدخول بس
  ['.login-card'].forEach((sel) => { const host = document.querySelector(sel); if (!host) return; const b = document.createElement('button'); b.type = 'button'; b.className = 'theme-btn'; b.onclick = () => { const o = ['light', 'medium', 'dark'], n = o[(o.indexOf(document.documentElement.dataset.theme) + 1) % 3]; try { localStorage.setItem('fh_theme', n); } catch (e) {} applyTheme(n); }; host.appendChild(b); });
  applyTheme(t);
})();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

boot();

window.addEventListener('load', () => { if (window.FHBranch) FHBranch.onChange(() => { if (!document.getElementById('app').hidden) render().catch(() => {}); }); });


/* ---------- v2.61: مصدر رقم كارت "دفتر اليوم" ---------- */
async function cardSourceDialog(card) {
  let d;
  try { d = await api('/api/card-source?card=' + encodeURIComponent(card) + '&day=' + encodeURIComponent(today())); }
  catch (e) { if (e.message !== 'unauthorized') toast(e.message, true); return; }
  const { ov, close } = vendorOverlay('مصدر الرقم', `<h2 style="margin-top:0">${esc(d.title)}</h2>
    <p class="muted">${esc(d.formula)}</p>
    <div style="margin:6px 0 10px"><b class="num" style="font-size:var(--fh-fs-20);white-space:nowrap">${fmt(d.total)}</b>
      <div class="muted" style="margin-top:2px">من <span dir="ltr">${esc(d.from)}</span> إلى <span dir="ltr">${esc(d.to)}</span> · ${fmtInt(d.rows.length)} حركة</div></div>
    ${d.groups && d.groups.length ? `<div class="table-wrap" style="margin-bottom:10px"><table style="white-space:nowrap"><thead><tr><th>الحساب</th><th class="num">عدد الحركات</th><th class="num">المجموع</th></tr></thead><tbody>
      ${d.groups.map((g) => `<tr><td>${esc(g.name)}</td><td class="num">${fmtInt(g.count)}</td><td class="num">${fmt(g.amount)}</td></tr>`).join('')}
    </tbody></table></div>` : ''}
    <div class="table-wrap"><table style="white-space:nowrap"><thead><tr><th>التاريخ</th><th>القيد</th><th>البيان</th><th>الحساب</th><th>الفرع</th><th>المصدر</th><th class="num">المبلغ</th></tr></thead><tbody>
      ${d.rows.map((r) => `<tr><td class="num">${esc(r.day)}</td><td class="ltr num">${esc(r.no || '')}</td><td>${esc(r.memo || '')}</td><td>${esc(r.account_name)}</td><td>${esc(r.branch_name || '—')}</td><td>${esc(SOURCE_LABEL[r.source] || 'يدوي')}</td><td class="num">${fmt(r.amount)}</td></tr>`).join('')
        || '<tr><td colspan="7" class="muted">مفيش حركة في الفترة دي — الرقم صفر لأن مفيش قيود مسجلة.</td></tr>'}
    </tbody></table></div>
    <div class="form-actions"><button class="btn btn-ghost" id="cs_close">إغلاق</button></div>`);
  $('#cs_close', ov).onclick = close;
}

document.addEventListener('click', (e) => {
  const c = e.target.closest && e.target.closest('#view-today [data-card]');
  if (c) cardSourceDialog(c.dataset.card);
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const c = e.target.closest && e.target.closest('#view-today [data-card]');
  if (c) { e.preventDefault(); cardSourceDialog(c.dataset.card); }
});

/* CSP: الأزرار اللي كانت onclick داخلي بقت data-print/data-reload + مستمع واحد */
if(!window.__fhPrintBound){window.__fhPrintBound=1;document.addEventListener('click',function(e){var b=e.target&&e.target.closest?e.target.closest('[data-print],[data-reload]'):null;if(!b)return;e.preventDefault();if(b.hasAttribute('data-print')){window.print()}else{location.reload()}},true)}
