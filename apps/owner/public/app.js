/* in-page dialogs (Nov 29): replace the browser's confirm()/prompt() boxes. askConfirm(msg)->Promise<bool>, askForm(title,[{k,label,value,type}])->Promise<values|null> */
const cairoMonth = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date()).slice(0, 7); // شهر القاهرة YYYY-MM
function fhDlg(build){return new Promise(res=>{const bg=document.createElement('div');bg.style.cssText='position:fixed;inset:0;background:#0007;z-index:9999;display:flex;align-items:center;justify-content:center;padding:14px';const bx=document.createElement('div');bx.setAttribute('role','dialog');bx.setAttribute('aria-modal','true');bx.style.cssText='background:var(--c,#fff);color:var(--t,#14261c);border:1px solid var(--l,#ddd);border-radius:var(--fh-r-card);padding:18px;max-width:420px;width:100%;box-shadow:var(--fh-shadow);direction:rtl;font-family:inherit';bg.appendChild(bx);document.body.appendChild(bg);const done=v=>{bg.remove();res(v)};build(bx,done);bg.addEventListener('keydown',e=>{if(e.key==='Escape')done(null)});bg.addEventListener('click',e=>{if(e.target===bg)done(null)})})}
function fhBtns(ok,okLabel,cancel){const w=document.createElement('div');w.style.cssText='display:flex;gap:10px;margin-top:14px';const a=document.createElement('button');a.type='button';a.textContent=okLabel;a.style.cssText='flex:1;padding:11px;border-radius:var(--fh-r-field);border:0;background:var(--g,#0f4a32);color:var(--on,#fff);font-weight:800;cursor:pointer;font-family:inherit';a.onclick=ok;const c=document.createElement('button');c.type='button';c.textContent='إلغاء';c.style.cssText='flex:1;padding:11px;border-radius:var(--fh-r-field);border:1px solid var(--l,#ccc);background:transparent;color:inherit;font-weight:700;cursor:pointer;font-family:inherit';c.onclick=cancel;w.append(a,c);return {w,a}}
function askConfirm(msg){return fhDlg((bx,done)=>{const p=document.createElement('p');p.style.cssText='margin:0 0 4px;line-height:1.7;font-weight:700';p.textContent=msg;bx.appendChild(p);const b=fhBtns(()=>done(true),'تأكيد',()=>done(false));bx.appendChild(b.w);b.a.focus()}).then(v=>v===true)}
function askForm(title,fields){return fhDlg((bx,done)=>{const h=document.createElement('h3');h.style.margin='0 0 10px';h.textContent=title;bx.appendChild(h);const ins={};fields.forEach(f=>{const l=document.createElement('label');l.style.cssText='display:block;font-weight:700;margin-top:8px;font-size:var(--fh-fs-15)';l.textContent=f.label;const i=document.createElement('input');i.type=f.type||'text';i.value=f.value||'';i.autocomplete='off';i.style.cssText='display:block;width:100%;box-sizing:border-box;margin-top:4px;padding:10px;border-radius:var(--fh-r-btn);border:1px solid var(--bd,#999);background:var(--b,#fff);color:inherit;font-family:inherit';ins[f.k]=i;l.appendChild(i);bx.appendChild(l)});const go=()=>{const v={};for(const k in ins)v[k]=ins[k].value;done(v)};const b=fhBtns(go,'حفظ',()=>done(null));bx.appendChild(b.w);bx.addEventListener('keydown',e=>{if(e.key==='Enter')go()});const first=Object.values(ins)[0];first&&first.focus()})}
const $ = (s) => document.querySelector(s);
let PERIOD = parseInt(localStorage.getItem('fh_period') || '30', 10);
const FILTER_TABS = ['analytics', 'overview', 'finance', 'compare', 'hr', 'orders', 'customers', 'quality', 'production', 'inventory'];
const PERIODS = { today: 'اليوم', yesterday: 'امبارح', '7d': 'آخر 7 أيام', month: 'الشهر ده', '30d': 'آخر 30 يوم', custom: 'فترة مخصصة' };
let PKEY = localStorage.getItem('fh_pkey') || 'today';
let PCUSTOM = null; try { PCUSTOM = JSON.parse(localStorage.getItem('fh_pcustom') || 'null'); } catch (e) {}
const toISOd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function periodRange() {
  const t = new Date(), today = toISOd(t);
  if (PKEY === 'today') return { from: today, to: today };
  if (PKEY === 'yesterday') { const y = new Date(t); y.setDate(y.getDate() - 1); return { from: toISOd(y), to: toISOd(y) }; }
  if (PKEY === '7d') { const f = new Date(t); f.setDate(f.getDate() - 6); return { from: toISOd(f), to: today }; }
  if (PKEY === 'month') return { from: today.slice(0, 8) + '01', to: today };
  if (PKEY === 'custom' && PCUSTOM && PCUSTOM.from && PCUSTOM.to) return PCUSTOM;
  const f30 = new Date(t); f30.setDate(f30.getDate() - 29); return { from: toISOd(f30), to: today };
}
const periodLabel = () => PKEY === 'custom' && PCUSTOM ? `من ${PCUSTOM.from} إلى ${PCUSTOM.to}` : (PERIODS[PKEY] || 'آخر 30 يوم');
const PL = () => FILTER_TABS.includes(currentTab) ? periodLabel() : (PERIOD === 7 ? '7 أيام' : PERIOD === 90 ? '90 يوم' : '30 يوم');
const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const arDate = (iso) => { const m = String(iso || '').match(/(\d{4})-(\d{2})-(\d{2})/); return m ? `${+m[3]} ${AR_MONTHS[+m[2] - 1]} ${m[1]}` : String(iso || ''); };
const BR_AR = { b1: 'فرع ١', b2: 'فرع ٢', b3: 'فرع ٤', 'b4': 'فرع ٣', mahalla: 'المحلة' };
const userAr = (u) => {
  if (u === 'owner') return 'المالك';
  const simple = { admin: 'المشرف العام', hr: 'مسؤول الموارد البشرية', viewer: 'مشاهد' };
  if (simple[u]) return simple[u];
  const m = String(u || '').match(/^([a-z]+)_(.+)$/);
  if (m) { const roles = { manager: 'مدير فرع', cashier: 'كاشير فرع', hr: 'موارد بشرية فرع', viewer: 'مشاهد فرع' }; if (roles[m[1]] && BR_AR[m[2]]) return roles[m[1]] + ' ' + BR_AR[m[2]]; }
  return u;
};
function periodBarHTML() {
  return `<div class="period-bar">
    <div class="period-pills">${Object.keys(PERIODS).map(k => `<button class="chip p-pill ${PKEY === k ? 'on' : ''}" data-p="${k}">${PERIODS[k]}</button>`).join('')}</div>
    <button class="chip" id="demo-toggle" title="الأرقام الافتراضية حقيقية بس — دوس تشوف المزروع">${localStorage.getItem('fh_showdemo') === '1' ? 'البيانات التجريبية: ظاهرة' : 'البيانات التجريبية: مخفية'}</button>
    <div class="period-custom" id="period-custom" style="display:${PKEY === 'custom' ? 'flex' : 'none'}">
      <input type="date" id="pc-from" value="${PCUSTOM ? PCUSTOM.from : ''}"><span>←</span><input type="date" id="pc-to" value="${PCUSTOM ? PCUSTOM.to : ''}"><button class="chip on" id="pc-apply">تطبيق</button>
    </div>
  </div>`;
}
function bindPeriodBar(el) {
  const dt = el.querySelector('#demo-toggle');
  if (dt) dt.addEventListener('click', () => {
    const on = localStorage.getItem('fh_showdemo') === '1';
    localStorage.setItem('fh_showdemo', on ? '0' : '1');
    try { document.cookie = 'fh_showdemo=' + (on ? '0' : '1') + ';path=/;max-age=31536000;SameSite=Lax'; } catch (e) {}
    location.reload();
  });
  el.querySelectorAll('.p-pill').forEach(b => b.addEventListener('click', () => {
    PKEY = b.dataset.p; localStorage.setItem('fh_pkey', PKEY);
    if (PKEY === 'custom') { const pc = document.getElementById('period-custom'); if (pc) pc.style.display = 'flex'; el.querySelectorAll('.p-pill').forEach(x => x.classList.toggle('on', x === b)); return; }
    renderTab(currentTab, false);
  }));
  const ap = el.querySelector('#pc-apply');
  if (ap) ap.addEventListener('click', () => {
    const f = document.getElementById('pc-from').value, t = document.getElementById('pc-to').value;
    if (!f || !t || f > t) return;
    PCUSTOM = { from: f, to: t }; localStorage.setItem('fh_pcustom', JSON.stringify(PCUSTOM));
    renderTab(currentTab, false);
  });
}
const fmtN = (n, dec = 0) => new Intl.NumberFormat('ar-EG-u-nu-latn', { maximumFractionDigits: dec }).format(n || 0);
const curLbl = (c) => c === 'KWD' ? 'د.ك' : 'ج.م';
// سعر تحويل الدينار بقى إعداد في الداتابيز (fx_egp_per_kwd) وبيتحمّل في boot() قبل الرسم — مفيش رقم مكتوب هنا
let FX_RATE = null;
const money = (n, c, dec) => c === 'KWD' ? (FX_RATE == null ? '—' : egpMoney((n || 0) * FX_RATE)) : fmtN(n, dec !== undefined ? dec : 0) + ' ' + curLbl(c);
const egpMoney = (n) => fmtN(Math.round(n || 0)) + ' ج.م';
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const FLAG = { EG: '', KW: '' };
const STATUS = { 'حاضر': 'ok', 'متأخر': 'warn', 'غائب': 'bad', 'إجازة': 'info', 'نشط': 'ok', 'إجازة مطولة': 'warn', 'تم الحل': 'ok', 'قيد المعالجة': 'warn', 'مفتوحة': 'bad', 'مستلمة': 'ok', 'قيد التوريد': 'warn', 'تمت': 'ok', 'في الطريق': 'warn', 'delivered': 'ok', 'cancelled': 'bad', 'new': 'info', 'confirmed': 'info', 'preparing': 'warn', 'ready': 'warn', 'out': 'warn' };
const OT_LBL = { retail: 'محل', takeaway: 'تيك أواي', dine_in: 'صالة', delivery: 'دليفري', unspecified: 'غير محدد' };
const badge = (s) => `<span class="badge ${STATUS[s] || 'info'}">${esc(s)}</span>`;
const rag = (b) => {
  const margin = b.revenue ? (b.revenue - b.cost) / b.revenue : 1;
  const issues = (b.low_stock || 0) + (b.open_complaints || 0);
  const red = margin < 0.22 || issues >= 8 || (b.rating && b.rating < 3.5);
  const amber = !red && (margin < 0.32 || issues > 0 || (b.rating && b.rating < 3.9));
  return `<span class="badge ${red ? 'bad' : amber ? 'warn' : 'ok'}">${red ? 'خطر' : amber ? 'انتباه' : 'ممتاز'}</span>`;
};

function bars(rows, { lblW = 130, valFmt = fmtN } = {}) {
  const max = Math.max(...rows.map(r => r.value), 1);
  return rows.map(r => `
    <div class="bar-row">
      <div class="lbl" style="width:${lblW}px">${esc(r.label)}</div>
      <div class="bar" style="width:${Math.max(2, r.value / max * 55)}%"></div>
      <div class="val">${valFmt(r.value)}</div>
    </div>`).join('');
}

function lineChart(series, { w = 520, h = 180 } = {}) {
  if (!series.length) return '';
  const padL = 55, padR = 10, padT = 12, padB = 26;
  const max = Math.max(...series.map(s => s.value), 1);
  const x = (i) => padL + (w - padL - padR) * (series.length === 1 ? 0.5 : i / (series.length - 1));
  const y = (v) => padT + (h - padT - padB) * (1 - v / max);
  const pts = series.map((s, i) => `${x(i)},${y(s.value)}`).join(' ');
  const area = series.length === 1 ? `${x(0)},${h - padB} ${pts} ${x(0)},${h - padB}` : `${padL},${h - padB} ${pts} ${w - padR},${h - padB}`;
  const ticks = [0, 0.5, 1].map(t => `<line class="grid-line" x1="${padL}" x2="${w - padR}" y1="${y(max * t)}" y2="${y(max * t)}"/><text x="${padL - 6}" y="${y(max * t) + 3}" text-anchor="end">${fmtN(Math.round(max * t / 1000))}k</text>`).join('');
  const step = Math.ceil(series.length / 7);
  const labels = series.map((s, i) => i % step ? '' : `<text x="${x(i)}" y="${h - 8}" text-anchor="middle">${esc(s.label.slice(5))}</text>`).join('');
  const dots = series.map((s, i) => `<circle cx="${x(i)}" cy="${y(s.value)}" r="2.5" fill="#f0c440"/>`).join('');
  return `<div class="chart-wrap"><svg class="chart-svg" viewBox="0 0 ${w} ${h}" width="100%">
    <defs><linearGradient id="goldgrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f0c440"/><stop offset="1" stop-color="#0b0b0d"/></linearGradient></defs>
    ${ticks}<polygon class="area" points="${area}"/><polyline class="line" points="${pts}"/>${dots}${labels}</svg></div>`;
}

const daysAgoLocal = (dStr, n) => { const d = new Date(dStr + 'T00:00:00'); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
function spark(series, w = 110, h = 26) {
  if (!series.length) return '';
  const max = Math.max(...series, 1), min = Math.min(...series, 0);
  const rng = max - min || 1;
  const pts = series.map((v, i) => `${(i / Math.max(series.length - 1, 1)) * w},${h - 3 - (v - min) / rng * (h - 6)}`).join(' ');
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><polyline points="${pts}" fill="none" stroke="#f0c440" stroke-width="1.5" opacity=".85"/></svg>`;
}

async function load(tab) {
  let qs = FILTER_TABS.includes(tab) ? (() => { const r = periodRange(); return 'from=' + r.from + '&to=' + r.to; })() : 'days=' + PERIOD;
  // فلتر الفرع بيتبعت مع كل تاب، والسيرفر هو اللي بيطبقه (مش فلترة في الشاشة)
  if (window.FHBranch && FHBranch.get()) qs += '&branch=' + encodeURIComponent(FHBranch.get());
  if (localStorage.getItem('fh_showdemo') === '1') qs += '&demo=1';
  const res = await fetch('/api/' + tab + '?' + qs);
  if (res.status === 401) { location.href = '/login.html'; throw new Error('auth'); }
  if (!res.ok) {   // v3.68: نحتفظ بكلام السيرفر نفسه بدل ما نخترع سبب
    let detail = '';
    try { const j = await res.clone().json(); detail = (j && (j.error || j.message)) || ''; } catch (e2) { /* رد مش JSON */ }
    throw new Error('http ' + res.status + (detail ? ' — ' + detail : ''));
  }
  offlineBadge(res.headers.get('x-fh-offline') === '1' ? (res.headers.get('date') || '') : null);
  return res.json();
}
// shows "offline, last saved numbers" while the service worker serves a saved copy; removed on the next live load
function offlineBadge(savedAt) {
  let b = document.getElementById('offline-badge');
  if (savedAt === null) { if (b) b.remove(); return; }
  if (!b) { b = document.createElement('div'); b.id = 'offline-badge'; b.setAttribute('role', 'status'); document.body.appendChild(b); }
  let when = ''; try { const d = new Date(savedAt), p = (n) => String(n).padStart(2, '0'); if (!isNaN(d)) when = p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()); } catch (e) { /* no date */ }
  b.textContent = (document.documentElement.lang === 'en' ? 'Offline. Showing the last saved numbers' : 'مفيش اتصال. دي آخر أرقام اتحفظت') + (when ? ' · ' + when : '');
}

const TABS = {
  customers: {
    title: 'العملاء والموردون',
    async render(el) {
      const d = await load('customers');
      const k = d.kpis;
      el.innerHTML = `
      <div class="kpi-row">
        <div class="kpi"><div class="k-label">عملاء الفترة</div><div class="k-value">${fmtN(k.total)}</div><div class="k-sub">${fmtN(k.newCust)} عميل جديد</div></div>
        <div class="kpi"><div class="k-label">معدل الاحتفاظ</div><div class="k-value">${(k.repeatRate * 100).toFixed(0)}٪</div><div class="k-sub">${fmtN(k.repeat)} عميل متكرر</div></div>
        <div class="kpi"><div class="k-label">متوسط إنفاق العميل</div><div class="k-value">${egpMoney(k.avgSpend)}</div></div>
      </div>
      <div class="panel"><h2>الاحتفاظ بالعملاء (${PL()})</h2>${bars(d.buckets.map(b => ({ label: b.label, value: b.n })), { lblW: 110 })}
        <div class="note">توزيع العملاء حسب عدد الطلبات - من سجل الطلبات مباشرة، أعداد فقط</div></div>
      <div class="panel"><h2>أعلى العملاء إنفاقاً (${PL()})</h2>
        <div class="scroll-x"><table>
        <tr><th>العميل</th><th>الهاتف</th><th>طلبات</th><th>إجمالي الإنفاق</th><th>متوسط الطلب</th><th>آخر طلب</th></tr>
        ${d.top.map(c => `<tr><td><b>${esc(c.name)}</b></td><td class="num">${esc(c.phone)}</td><td class="num">${fmtN(c.orders)}</td><td class="num">${egpMoney(c.total)}</td><td class="num">${egpMoney(c.avg)}</td><td class="num">${esc(c.last)}</td></tr>`).join('')}
        </table></div>
        <div class="note">من سجل الطلبات - الاسم والهاتف كما سُجلا عند الطلب</div></div>
      <div class="panel"><h2>الموردون وكشف الحساب</h2>
        ${d.suppliers.map(sp => `<div class="branch-card" data-sup="${sp.id}" style="cursor:pointer;margin-bottom:8px">
          <div class="b-row"><span><b>${esc(sp.name)}</b> · ${esc(sp.category || '')}</span><b>${egpMoney(sp.total_egp)}</b></div>
          <div class="b-row"><span>أوامر شراء: ${fmtN(sp.pos)} · مفتوح: ${fmtN(sp.open_pos)} · آخر أمر: ${esc(sp.last_po || '—')}</span><span>${sp.rating ? sp.rating.toFixed(1) + ' ★' : ''}</span></div>
          <div class="sup-st" hidden></div>
        </div>`).join('')}
        <div class="note">اضغط على المورد لعرض كشف الحساب · الكشف = أوامر الشراء المسجلة، والمدفوعات الفعلية في تطبيق الحسابات</div></div>`;
      el.querySelectorAll('[data-sup]').forEach(c => c.addEventListener('click', async () => {
        const box = c.querySelector('.sup-st');
        if (!box.hidden) { box.hidden = true; return; }
        box.hidden = false; box.innerHTML = '<div class="note">جار التحميل…</div>';
        const st = await fetch('/api/supplier-statement?id=' + c.dataset.sup).then(r => r.json()).catch(() => null);
        if (!st || !st.supplier) { box.innerHTML = '<div class="note">تعذر تحميل كشف الحساب</div>'; return; }
        box.innerHTML = `<div class="scroll-x"><table>
          <tr><th>أمر</th><th>التاريخ</th><th>الفرع</th><th>القيمة</th><th>الحالة</th></tr>
          ${st.pos.map(p => `<tr><td class="num">#${p.id}</td><td class="num">${esc(p.date)}</td><td>فرع ${esc(p.branch)}</td><td class="num">${money(p.total, p.currency)}</td><td>${badge(p.status)}</td></tr>`).join('')}
        </table></div><div class="note">إجمالي ${fmtN(st.totals.count)} أمر ≈ ${egpMoney(st.totals.egp)} · مفتوح ${fmtN(st.totals.open)}</div>`;
      }));
    },
  },
  overview: {
    title: 'نظرة عامة',
    async render(el) {
      const d = await load('overview');
      window._ov = d;
      const k = d.kpis;
      const cmp = await load('compare');
      window._cmp = cmp;
      const alertD = await load('alerts');
      window._al = alertD;
      const tg = await fetch('/api/targets').then(r => r.ok ? r.json() : null).catch(() => null);
      window._tg = tg;
      // الأهداف بتيجي من تطبيق التكاليف (/api/targets) — مفيش أرقام افتراضية مكتوبة في الكود
      const tgG = tg && tg.global ? tg.global : null;
      const pctT = (v) => (tgG && Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) * 100 : null);
      const foodTarget = pctT(tgG && tgG.food_cost_pct);
      const laborTarget = pctT(tgG && tgG.labor_pct);
      const primeTarget = pctT(tgG && tgG.prime_cost_pct);
      const tgtNote = tgG ? 'مباشر من تطبيق التكاليف' : 'مفيش هدف متظبط في تطبيق التكاليف';
      // صياغة واحدة واضحة: الهدف هو الرقم، ولو الفعلي عدّاه بنقول «أعلى من الهدف» — مفيش «أقل من» مضللة
      const tgtLbl = (t, actual) => (t == null ? 'الهدف مش متظبط' : (actual != null && actual > t ? 'أعلى من الهدف ' : 'الهدف ') + t.toFixed(0) + '٪ · ' + tgtNote);
      const live = !!d.liveSales;
      window.__ovLive = live;
      // v3.44: شريط «نسخة تجريبية» المشترك بيظهر بس لما الأرقام المعروضة فيها مزروع فعلاً
      try { document.cookie = 'fh_demo=' + (live ? '0' : '1') + ';path=/;max-age=31536000;SameSite=Lax'; } catch (e) {}
      if (live) { const __db = document.getElementById('demoBar'); if (__db) __db.remove(); }
      const liveBadge = live ? `<span class="badge ok">${icon('check', 12)} مباشر</span>` : '';
      // v3.84: مفيش تكلفة موثقة = «—» مش 0.0٪ — الصفر بيوهم إن التكلفة مقاسة
      const costKnown = (k.cost30 || 0) > 0;
      const foodCost = costKnown && k.revenue30 ? k.cost30 / k.revenue30 * 100 : null;
      const prime = costKnown && k.revenue30 ? (k.cost30 + (k.payroll30 || 0)) / k.revenue30 * 100 : null;
      const primeFeed = typeof k.primePct === 'number' && k.primePct > 0 ? k.primePct * 100 : null; // v3.84: صفر من التكاليف = مفيش بيانات مش تكلفة 0٪
      const __fb = FHBN(); const __sel = __fb ? cmp.branches.filter(x => x.name === __fb) : [];
      // v3.44: المقارنة بين الفروع على الأرقام المباشرة بس — فرع بياناته غير مباشرة ميدخلش مقارنة
      const __allB = [...(__sel.length ? __sel : cmp.branches)];
      const __liveB = __allB.filter(x => x.live === true);
      const lb = (d.liveSales ? __liveB : __allB).sort((a, b) => (b.rev_day * (b.currency === 'KWD' ? k.egpPerKwd : 1)) - (a.rev_day * (a.currency === 'KWD' ? k.egpPerKwd : 1)));
      const __cmpEnough = lb.length >= 2;
      const best = lb[0], worst = __cmpEnough ? lb[lb.length - 1] : null;
      const maxRevEgp = Math.max(...lb.map(b => b.rev_day * (b.currency === 'KWD' ? k.egpPerKwd : 1)), 1);
      const medal = (i) => i === 0 ? '<span class="rank gold">1</span>' : i === 1 ? '<span class="rank silver">2</span>' : i === 2 ? '<span class="rank bronze">3</span>' : `<span class="rank">${i + 1}</span>`;
      const exc = alertD.alerts || [];
      const todayStr = d.daily.length ? d.daily[d.daily.length - 1].d : null;
      const lastWeekEntry = todayStr ? d.daily.find(x => x.d === daysAgoLocal(todayStr, 7)) : null;
      const lwBase = (k.revenueTodayLw > 0 ? k.revenueTodayLw : (lastWeekEntry && lastWeekEntry.revenue) || 0);
      const wow = lwBase > 0 && k.revenueToday != null ? (k.revenueToday - lwBase) / lwBase * 100 : null;
      const wowTxt = wow == null ? '' : `${wow >= 0 ? '▲' : '▼'} ${Math.abs(wow).toFixed(1)}٪ عن الأسبوع الماضي`;
      const wowCls = wow == null ? '' : wow >= 0 ? ' class="up"' : ' class="down"';
      // v3.44: ممنوع نخلط رواتب مزروعة مع إيراد حقيقي — لو الإيراد مباشر ومفيش رواتب حقيقية، النسبة تفضل «—»
      const laborPct = k.laborPct != null ? k.laborPct * 100 : ((!d.liveSales && k.revenue30 && k.payroll30 != null) ? k.payroll30 / k.revenue30 * 100 : null);
      const laborBadge = k.laborPct != null ? (k.laborComplete ? liveBadge : '<span class="badge warn">غير مكتمل</span>') : '<span class="badge warn">رواتب للعرض فقط</span>';
      // v3.84: علامة «مزروع» من الـAPI لكل كارت على حدة (d.seeded) — مش من الدوم
      // v3.85: العلامة من d.cards — كل كارت شايل has_seeded من نفس الاستعلام/المصدر بتاع رقمه
      const __cards = {};
      (d.cards || []).forEach((c) => { __cards[c.key] = c; });
      // v3.86: كل كارت يقول مصدره — ممنوع رقم بلا مصدر
      const SRC_LBL = { 'cost.summary': 'تطبيق التكاليف', 'cost.summary(today)': 'تطبيق التكاليف', 'cost.summary(events)': 'تطبيق التكاليف (أحداث مدفوعة)', 'owner.orders': 'طلبات المالك' };
      const srcLine = (key) => {
        const c = __cards[key];
        const lbl = c && SRC_LBL[c.source] ? SRC_LBL[c.source] : null;
        return lbl ? '<div class="h-src">المصدر: ' + lbl + '</div>' : '';
      };
      const seedTag = (key, val) => {
        const c = __cards[key];
        return (c && c.has_seeded === true && val != null ? '<span class="badge warn fh-seed-badge" title="' + (c.seeded_rows || 0) + ' صف مزروع من ' + (c.source || '') + '">مزروع</span>' : '');
      };
      el.innerHTML = `
      <div class="hero-grid">
        <div class="hero"><div class="h-label">${icon('banknote', 15)} ${PKEY === 'today' ? 'إيراد اليوم' : 'إيراد ' + periodLabel()}${PKEY === 'today' ? seedTag('revenueToday', k.revenueToday) : seedTag('revenue', k.revenue30)}</div><div class="h-value">${egpMoney(PKEY === 'today' ? k.revenueToday : k.revenue30)}</div>${PKEY === 'today' ? srcLine('revenueToday') : srcLine('revenue')}<div class="h-sub"><span${wowCls}>${PKEY === 'today' ? wowTxt : 'إجمالي الفترة المختارة'}</span></div></div>
        <div class="hero"><div class="h-label">${icon('scale', 15)} تكلفة الأكل${seedTag('foodCost', foodCost)}</div><div class="h-value ${foodTarget != null && foodCost != null && foodCost > foodTarget ? 'red' : ''}">${foodCost != null ? foodCost.toFixed(1) + '٪' : '—'}</div>${srcLine('foodCost')}<div class="h-sub">${foodCost != null ? tgtLbl(foodTarget, foodCost) : 'مفيش تكلفة موثقة من تطبيق التكاليف'}</div></div>
        <div class="hero"><div class="h-label">${icon('wallet', 15)} التكلفة الأولية${seedTag('primeCost', primeFeed != null ? primeFeed : prime)}</div><div class="h-value ${primeTarget != null && (primeFeed != null ? primeFeed : prime) != null && (primeFeed != null ? primeFeed : prime) > primeTarget ? 'red' : ''}">${primeFeed != null ? primeFeed.toFixed(1) + '٪' : (prime != null ? prime.toFixed(1) + '٪' : '—')}</div>${srcLine('primeCost')}<div class="h-sub">${tgtLbl(primeTarget, primeFeed != null ? primeFeed : prime)}</div></div>
        <div class="hero"><div class="h-label">${icon('wallet', 15)} نسبة العمالة${seedTag('laborPct', laborPct)}</div><div class="h-value ${laborTarget != null && laborPct != null && laborPct > laborTarget ? 'red' : ''}">${laborPct != null ? laborPct.toFixed(1) + '٪' : '—'}</div>${srcLine('laborPct')}<div class="h-sub">${laborPct != null ? tgtLbl(laborTarget, laborPct) : 'تتصل لما الرواتب تتربط'}</div></div>
        <div class="hero" style="flex-basis: 100%"><div class="h-label">${icon(__sel.length ? 'store' : 'trending-down', 15)} ${__sel.length ? 'الفرع المختار' : 'أضعف فرع'}</div><div class="h-value" style="font-size:var(--fh-fs-20)">${worst ? 'فرع ' + esc(worst.name) : '—'}</div><div class="h-sub">${worst ? egpMoney(worst.rev_day * (worst.currency === 'KWD' ? k.egpPerKwd : 1)) + (__sel.length ? '/يوم' : '/يوم مقابل ' + egpMoney(best.rev_day * (best.currency === 'KWD' ? k.egpPerKwd : 1)) + ' للأفضل') : (d.liveSales ? 'مفيش بيانات كافية للمقارنة (محتاج فرعين مباشرين على الأقل)' : '')}</div></div>
      </div>
      <div class="panel"><h2>${icon('chart-bar', 20)} مؤشرات الفترة (${PL()})</h2>
        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:stretch">
          <div class="hero" style="padding:10px;flex:1 1 105px;min-width:0"><div class="h-label">فواتير الفترة${seedTag('orders', k.orders30)}</div><div class="h-value" style="font-size:var(--fh-fs-20)">${fmtN(k.orders30 || 0)}</div>${srcLine('orders')}</div>
          <div class="hero" style="padding:10px;flex:1 1 105px;min-width:0"><div class="h-label">متوسط الفاتورة${seedTag('avgTicket', k.orders30)}</div><div class="h-value" style="font-size:var(--fh-fs-20)">${(__cards.avgTicket && __cards.avgTicket.value != null) ? egpMoney(__cards.avgTicket.value) : '—'}</div>${srcLine('avgTicket')}</div>
          <div class="hero" style="padding:10px;flex:1 1 105px;min-width:0"><div class="h-label">طلبات ملغية${seedTag('cancelled', d.liveSales ? null : k.cancelled30)}</div><div class="h-value ${!d.liveSales && k.cancelled30 ? 'red' : ''}" style="font-size:var(--fh-fs-20)">${d.liveSales ? '—' : fmtN(k.cancelled30 || 0)}</div>${d.liveSales ? '<div class="h-sub">مش متاح من الكاشير لسه</div>' : ''}</div>
          ${Array.isArray(d.dayClose) && d.dayClose.length ? `<div class="hero" style="padding:10px;flex:1 1 105px;min-width:0"><div class="h-label">فروع لم تقفل اليوم</div><div class="h-value ${d.dayClose.filter(x => !x.z).length ? 'red' : ''}" style="font-size:var(--fh-fs-20)">${fmtN(d.dayClose.filter(x => !x.z).length)}</div>${srcLine('dayClose')}</div>` : ''}
        </div>
        <div class="note">من سجل الطلبات مباشرة${Array.isArray(d.dayClose) && d.dayClose.length ? ' · إغلاق اليوم من تقرير الكاشير' : ''}</div>
      </div>
      <details class="panel hx-fold-o"><summary>${icon('layout-dashboard', 20)} الوصول السريع (مختصرات)</summary>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(88px,1fr));gap:8px;margin-top:12px">
          ${[['finance', 'المالية'], ['orders', 'الطلبات'], ['inventory', 'المخزون'], ['menu', 'المنيو'], ['hr', 'الموظفون'], ['quality', 'الجودة'], ['compare', 'مقارنة الفروع'], ['alerts', 'التنبيهات']].map(([t, l]) => `<button class="chip" data-qgo="${t}" style="justify-content:center;padding:10px 6px">${l}</button>`).join('')}
        </div>
      </details>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin:-4px 0 12px">
        <button class="chip" id="ov-share">${icon('message-circle', 14)} نسخ ملخص اليوم (واتساب)</button>
      </div>
      <div class="panel"><h2>${icon('trophy', 20)} ترتيب الفروع - ${PL()} ${live ? liveBadge : '<span class="badge warn">للعرض فقط</span>'}</h2>
        <div class="league">${lb.map((b, i) => `
          <div class="league-row">
            ${medal(i)}
            <div class="lg-name">فرع ${esc(b.name)} ${b.live ? `<span class="badge ok">${icon('check', 11)} مباشر</span>` : ''}</div>
            <div class="lg-bar-wrap"><div class="lg-bar" style="width:${Math.max(3, (b.rev_day * (b.currency === 'KWD' ? k.egpPerKwd : 1)) / maxRevEgp * 100)}%"></div></div>
            <div class="lg-val">${egpMoney(b.rev_day * (b.currency === 'KWD' ? k.egpPerKwd : 1))}<span class="lg-unit">/يوم</span></div>
          </div>`).join('')}
        </div>
        <div class="note">الترتيب حسب متوسط الإيراد اليومي · ${live ? 'الفروع المباشرة من أحداث الكاشير عبر تطبيق التكاليف' : 'بيانات تجريبية - يتصل بتطبيق التكاليف'}</div>
      </div>
      ${Array.isArray(d.dayClose) && d.dayClose.length ? `<div class="panel"><h2>${icon('check', 20)} إغلاق اليوم ${d.dayClose[0].live ? '<span class="badge ok">مباشر من الكاشير</span>' : '<span class="badge warn">للعرض فقط</span>'}</h2>
        ${d.dayClose.map(x => `<div class="exc-row"><span class="badge ${x.z ? 'ok' : 'warn'}">${x.z ? 'تم Z' : 'لم يُقفل'}</span><span class="exc-type">فرع ${esc(x.branch)} · ${esc(x.date)}</span><span class="exc-text">فرق الكاش ${fmtN(x.variance)} · طلبات مفتوحة ${fmtN(x.open)} · ${x.checklist ? 'قائمة الإغلاق تمت' : 'قائمة الإغلاق ناقصة'} · ${x.stock ? 'الجرد تم' : 'الجرد لم يتم'} · ${x.waste ? 'الهالك مسجل' : 'الهالك غير مسجل'}</span></div>`).join('')}
        <div class="note">عرض فقط من تقرير الإغلاق اليومي للكاشير (day-close v1.4) - الإغلاق والتعديل من تطبيق الكاشير</div>
      </div>` : ''}
      ${exc.length ? `<div class="panel alerts-strip"><h2>${icon('bell', 20)} استثناءات تحتاج تدخل <span class="badge bad">${fmtN(exc.filter(a => a.severity === 'bad').length)}</span> <span class="badge warn">${fmtN(exc.filter(a => a.severity === 'warn').length)}</span></h2>
        ${exc.slice(0, 3).map(a => `<div class="exc-row"><span class="badge ${a.severity === 'bad' ? 'bad' : 'warn'}">${a.severity === 'bad' ? 'خطر' : 'انتباه'}</span><span class="exc-type">${esc(a.type)}</span><span class="exc-text">${esc(a.text)}</span></div>`).join('')}
        ${exc.length > 3 ? `<div class="note">+ ${fmtN(exc.length - 3)} تنبيه آخر في تبويب التنبيهات</div>` : ''}
      </div>` : `<div class="panel alerts-strip ok-strip">${icon('check', 20)} لا توجد استثناءات - كل الفروع تعمل طبيعي</div>`}
      ${(() => {
        if (!cmp.revenue) return '';
        const revBy = {}; cmp.revenue.forEach(r => { revBy[r.branch_id] = r; });
        const rows = cmp.branches.map(b => { const r = revBy[b.id]; const v = r && r.rev > 0 && typeof r.cogs === 'number' ? r.cogs / r.rev : null; return v != null ? { name: b.name, value: v } : null; }).filter(Boolean);
        if (!rows.length || foodTarget == null) return '';
        const maxV = Math.max(...rows.map(r => r.value), foodTarget / 100, 0.01);
        return `<div class="panel"><h2>${icon('scale', 20)} تكلفة الأكل حسب الفرع (${PL()})</h2>
        <div class="league">${rows.sort((x, y) => x.value - y.value).map(r => `
          <div class="league-row">
            <div class="lg-name">${esc(r.name)}</div>
            <div class="lg-bar-wrap" style="position:relative"><div class="lg-bar${r.value > foodTarget / 100 ? ' over' : ''}" style="width:${Math.max(3, r.value / maxV * 100)}%"></div><span class="lg-target" style="inset-inline-start:${(foodTarget / 100 / maxV * 100).toFixed(1)}%"></span></div>
            <div class="lg-val${r.value > foodTarget / 100 ? ' red' : ''}">${(r.value * 100).toFixed(1)}٪</div>
          </div>`).join('')}
        </div>
        <div class="note">الهدف ${foodTarget.toFixed(0)}٪ مباشر من تطبيق التكاليف · العلامة على الشريط هي الهدف</div></div>`;
      })()}
      ${(() => {
        const todayD = d.daily.length ? d.daily[d.daily.length - 1].d : null;
        const todayRev = todayD ? (d.daily.find(x => x.d === todayD) || {}).revenue : null;
        const swa = todayD ? Calc.sameWeekdayAvg(d.daily, todayD) : null;
        const wowD = todayD ? Calc.wowDelta(d.daily, todayD) : null;
        const ins = [];
        if (swa && todayRev != null && todayRev > 0) { const pct = (todayRev - swa.avg) / swa.avg * 100; ins.push(`مبيعات اليوم ${egpMoney(todayRev)} - ${pct >= 0 ? 'أعلى' : 'أقل'} بنسبة ${Math.abs(pct).toFixed(0)}٪ عن متوسط يوم ${swa.weekday} في آخر ${swa.n} أسابيع (${egpMoney(swa.avg)})`); }
        const nextD = todayD ? daysAgoLocal(todayD, -1) : null;
        const fswa = nextD ? Calc.sameWeekdayAvg(d.daily, nextD) : null;
        if (fswa) { ins.push(`تقدير بكرة (${fswa.weekday}): ${egpMoney(fswa.avg)} - تقدير مش وعد، من متوسط نفس اليوم آخر ${fswa.n} أسابيع`); }
        if (wowD) { const pct = wowD.delta * 100; ins.push(`إيراد آخر 7 أيام ${egpMoney(wowD.cur)} - ${pct >= 0 ? 'أعلى' : 'أقل'} بنسبة ${Math.abs(pct).toFixed(0)}٪ عن الأسبوع السابق (${egpMoney(wowD.prev)})`); }
        return `<div class="panel"><h2>الإيراد اليومي - ${PL()}${d.dailyLive ? ' ' + liveBadge : ` (محوّل للجنيه)`}</h2>
        ${lineChart(d.daily.map(x => ({ label: x.d, value: x.revenue })))}
        ${ins.length ? `<div class="note" style="margin-top:8px">${icon('trending-down', 14)} ${ins.join(' · ')}</div>` : '<div class="note" style="margin-top:8px">مقارنة أسبوعية غير متاحة بعد - تحتاج بيانات أسبوعين على الأقل</div>'}
        <div class="note">إزاي اتحسبت: متوسط نفس اليوم = متوسط إيراد نفس يوم الأسبوع في آخر 4 أسابيع (يحتاج نقطتين على الأقل) · المقارنة الأسبوعية = مجموع آخر 7 أيام ÷ الـ7 قبلها · أرقام اقتراحية للمتابعة فقط</div>
      </div>`;
      })()}
      <div style="margin-bottom:14px"><button class="btn-save" id="copy-summary">${icon('message-circle', 17)} نسخ ملخص اليوم للواتساب</button></div>
      ${(d.dataSources || d.readiness) ? `<div class="panel"><h2>${icon('info', 20)} إيه اللي مباشر وإيه اللي تجريبي</h2>
        ${d.readiness ? `<div class="exc-row"><span class="badge ${d.readiness.real_run_ready ? 'ok' : 'warn'}">${d.readiness.real_run_ready ? 'جاهز' : 'مش جاهز'}</span><span class="exc-type">التشغيل الحقيقي</span><span class="exc-text">${d.readiness.real_run_ready ? 'القاعدة دي فيها بيانات شغلك، والتطبيق بيقوم في وضع الإنتاج.' : 'القاعدة دي فيها بيانات عرض، والتطبيق بيرفض يقوم في وضع الإنتاج لحد ما تدخل بياناتك الحقيقية.'}</span></div>` : ''}
        ${(d.dataSources || []).map(s => `<div class="exc-row"><span class="badge ${s.status === 'live' ? 'ok' : 'warn'}">${s.status === 'live' ? 'مباشر' : 'تجريبي'}</span><span class="exc-type">${esc(s.section)}</span><span class="exc-text">${esc(s.note)}</span></div>`).join('')}
      </div>` : ''}
      ${d.accounts ? `<div class="panel" id="ov-accounts"><h2>${icon('info', 20)} الخزنة والحسابات <span class="badge ok">مباشر</span></h2>
        <div class="branch-grid">
          <div class="branch-card"><div class="b-row"><span>الخزنة الرئيسية</span><b>${egpMoney(d.accounts.treasury)}</b></div></div>
          <div class="branch-card"><div class="b-row"><span>البنك</span><b>${egpMoney(d.accounts.bank)}</b></div></div>
          <div class="branch-card"><div class="b-row"><span>الأدراج (كل الفروع)</span><b>${egpMoney(d.accounts.drawers)}</b></div></div>
          <div class="branch-card"><div class="b-row"><span>داخل اليوم</span><b style="color:var(--green)">+${egpMoney(d.accounts.today_in)}</b></div><div class="b-row"><span>خارج اليوم</span><b style="color:var(--red)">−${egpMoney(d.accounts.today_out)}</b></div></div>
          <div class="branch-card"><div class="b-row"><span>سلف مفتوحة</span><b>${egpMoney(d.accounts.advances_open)}</b></div><div class="b-row"><span>مستحقات موظفين</span><b>${egpMoney(d.accounts.payables_open)}</b></div></div>
          <div class="branch-card"><div class="b-row"><span>تقفيلات منتظرة التوريد</span><b>${fmtN(d.accounts.pending_settlements)}</b></div></div>
        </div>
        <div class="note">من نظام الحسابات والخزنة · التوريد اليومي يتأكد هناك بعد تقفيل الكاشير</div></div>` : ''}
      <h2 style="font-size:var(--fh-fs-15);color:var(--gold-bright);margin-bottom:12px">الفروع اليوم</h2>
      <div class="branch-grid">
        ${d.byBranch.map(b => `
        <div class="branch-card" data-branch="${esc(b.name)}" title="اضغط للمقارنة مع باقي الفروع" style="cursor:pointer">
          <div class="b-head"><div class="b-name">فرع ${esc(b.name)}</div><div class="b-flag">${rag(b)} ${b.country === 'KW' ? 'الكويت' : 'مصر'}</div></div>
          <div class="b-rev">${money(b.revenue_today, b.currency)}</div>
          <div class="b-row"><span>طلبات اليوم</span><b>${fmtN(b.orders_today)}</b></div>
          <div class="b-row"><span>قيد التنفيذ الآن</span><b>${fmtN(b.in_progress)}</b></div>
          <div class="b-row"><span>إيراد ${PL()}</span><b>${money(b.revenue, b.currency)}</b></div>
          <div class="b-row"><span>تقييم العملاء</span><b>${b.rating ? b.rating.toFixed(1) + ' ★' : '—'}</b></div>
          <div class="b-row"><span>جودة</span><b>${b.quality ? b.quality.toFixed(0) + '٪' : '—'}</b></div>
          <div class="b-row"><span>الحضور اليوم</span><b>${fmtN(b.staff_today)} / ${fmtN(b.staff_total)}</b></div>
          <div class="b-row"><span>تنبيهات</span><b>${b.low_stock + b.low_products > 0 ? `<span class="badge warn">${fmtN(b.low_stock + b.low_products)} مخزون</span>` : ''} ${b.open_complaints > 0 ? `<span class="badge bad">${fmtN(b.open_complaints)} شكوى</span>` : ''}</b></div>
        </div>`).join('')}
      </div>
      <div class="grid-2">
        <div class="panel"><h2>الأصناف الأكثر مبيعاً (${PL()})</h2>${bars(d.topItems.map(t => ({ label: t.name, value: t.qty })), { lblW: 170 })}</div>
        <div class="panel"><h2>طلبات كل فرع (${PL()})</h2>${bars(d.byBranch.map(b => ({ label: 'فرع ' + b.name, value: b.orders })), { lblW: 130 })}</div>
      </div>
      ${(d.orderTypes || d.newVsReturning) ? `<div class="grid-2">
        ${d.orderTypes ? `<div class="panel"><h2>${icon('receipt', 20)} المبيعات حسب نوع الطلب (${PL()}) ${Object.values(d.orderTypes).some(o => o.live) ? liveBadge : '<span class="badge warn">للعرض فقط</span>'}</h2>
          <div class="scroll-x"><table>
          <tr><th>النوع</th><th>طلبات</th><th>إيراد الأصناف</th><th>رسوم التوصيل</th><th>تكلفة الأكل</th></tr>
          ${Object.entries(d.orderTypes).map(([t, o]) => `<tr><td><b>${esc(OT_LBL[t] || t)}</b></td><td class="num">${fmtN(o.orders)}</td><td class="num">${egpMoney(o.revenue)}</td><td class="num">${o.delivery_fees ? egpMoney(o.delivery_fees) : '—'}</td><td class="num">${o.revenue ? (o.cogs / o.revenue * 100).toFixed(1) + '٪' : '—'}</td></tr>`).join('')}
          </table></div>
          <div class="note">إيراد الأصناف بدون رسوم التوصيل حتى تبقى نسبة تكلفة الأكل صحيحة · من أحداث الكاشير عبر تطبيق التكاليف</div></div>` : ''}
        ${d.newVsReturning && (d.newVsReturning.live || d.newVsReturning.new + d.newVsReturning.returning > 0) ? `<div class="panel"><h2>${icon('users', 20)} عملاء جدد ومتكررون (${PL()}) ${d.newVsReturning.live ? liveBadge : '<span class="badge warn">للعرض فقط</span>'}</h2>
          <div class="kpi-row">
            <div class="kpi"><div class="k-label">طلبات جديدة</div><div class="k-value">${fmtN(d.newVsReturning.new)}</div></div>
            <div class="kpi"><div class="k-label">طلبات متكررة</div><div class="k-value">${fmtN(d.newVsReturning.returning)}</div></div>
            <div class="kpi"><div class="k-label">معدل التكرار</div><div class="k-value">${d.newVsReturning.repeat_rate != null ? (d.newVsReturning.repeat_rate * 100).toFixed(0) + '٪' : '—'}</div></div>
          </div>
          <div class="note">أعداد فقط من الكاشير - لا تصلنا أسماء ولا أرقام عملاء</div></div>` : ''}
      </div>` : ''}
      <div class="grid-2">
        <div class="panel"><h2>مواعيد الذروة - طلبات حسب الساعة (${PL()})</h2>${bars(d.peakHours.map(h => ({ label: 'الساعة ' + fmtN(h.h), value: h.c })), { lblW: 90 })}</div>

        
        <div class="panel"><h2>أداء الكوبونات والعروض (${PL()})</h2>
          ${d.coupons.length ? `<div class="scroll-x"><table>
          <tr><th>الكوبون</th><th>مرات الاستخدام</th><th>إجمالي الخصم</th><th>إيراد الطلبات</th></tr>
          ${d.coupons.map(c => `<tr><td><b>${esc(c.coupon)}</b></td><td class="num">${fmtN(c.c)}</td><td class="num">${fmtN(c.disc)}</td><td class="num">${egpMoney(c.rev)}</td></tr>`).join('')}
          </table></div>` : '<div class="note">لا توجد كوبونات مستخدمة في الفترة</div>'}
          <div class="note">إيراد الطلبات محوّل للجنيه · إدارة العروض الجديدة من تطبيق العملاء</div></div>
      </div>`;
      el.querySelectorAll('.branch-card[data-branch]').forEach(c => c.addEventListener('click', () => renderTab('compare')));
      const accP = el.querySelector('#ov-accounts');
      if (accP) accP.querySelectorAll('.branch-card').forEach(c => { c.style.cursor = 'pointer'; c.title = 'افتح الحسابات والمالية'; c.addEventListener('click', () => renderTab('finance')); });
      el.querySelectorAll('[data-qgo]').forEach(b => b.addEventListener('click', () => renderTab(b.dataset.qgo, true)));
      const shareBtn = el.querySelector('#ov-share');
      if (shareBtn) shareBtn.addEventListener('click', async () => {
        const ov = window._ov || {}, cm = window._cmp || {}, al = window._al || {};
        const kk = ov.kpis || {};
        const lines = [];
        lines.push('نور البحر - ملخص ' + new Date().toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long' }));
        lines.push(ov.liveSales ? '(أرقام مباشرة من الكاشير)' : '(بيانات تجريبية)');
        if (kk.revenueToday != null) lines.push('إيراد اليوم: ' + egpMoney(kk.revenueToday));
        lines.push('إيراد ' + PL() + ': ' + egpMoney(kk.revenue30) + (kk.revenue30 ? ' | تكلفة الأكل: ' + (kk.cost30 / kk.revenue30 * 100).toFixed(1) + '٪' : ''));
        const bs = [...(cm.branches || [])].sort((a, b) => (b.rev_day || 0) - (a.rev_day || 0));
        if (bs.length) {
          lines.push('أفضل فرع: ' + bs[0].name + ' (' + egpMoney(bs[0].rev_day * (bs[0].currency === 'KWD' ? k.egpPerKwd : 1)) + '/يوم)');
          if (bs.length > 1) { const w = bs[bs.length - 1]; lines.push('أضعف فرع: ' + w.name + ' (' + egpMoney(w.rev_day * (w.currency === 'KWD' ? k.egpPerKwd : 1)) + '/يوم)'); }
        }
        const alerts = al.alerts || [];
        const bad = alerts.filter(a => a.severity === 'bad').length;
        lines.push(alerts.length ? 'تنبيهات مفتوحة: ' + alerts.length + (bad ? ' (منها ' + bad + ' خطر)' : '') : 'لا توجد تنبيهات مفتوحة');
        lines.push('- من لوحة تحكم المالك');
        const txt = lines.join('\n');
        try { await navigator.clipboard.writeText(txt); toast('اتنسخ الملخص - ابعته في واتساب'); }
        catch (e) {
          const ta = document.createElement('textarea'); ta.value = txt; document.body.appendChild(ta); ta.select();
          try { document.execCommand('copy'); toast('اتنسخ الملخص'); } catch (e2) { toast('النسخ مش متاح في المتصفح ده', false); }
          ta.remove();
        }
      });
    },
  },
  costs: {
    title: 'مراقبة التكاليف',
    async render(el) {
      const d = await load('costs');
      // cross-app contract: 4 Egyptian branches only (Kuwait removed from the whole suite)
      if (d.feed && Array.isArray(d.feed.branches)) {
        d.feed.branches = d.feed.branches.filter(b => b.cur === 'EGP');
        const t0 = d.feed.totals || {};
        const s = (k) => d.feed.branches.reduce((a, b) => a + (typeof b[k] === 'number' ? b[k] : 0), 0);
        d.feed.totals = { ...t0, purchases: s('purchases'), usage: s('usage'), waste: s('waste'), revenue: s('revenue'), cogs: s('cogs'), units: s('units'), gross_profit: s('gross_profit') };
        d.feed.totals.margin = d.feed.totals.revenue ? d.feed.totals.gross_profit / d.feed.totals.revenue : t0.margin;
      }
      const t = d.feed.totals;
      const curOf = (b) => b.cur || 'EGP';
      el.innerHTML = `
      <div class="note" style="margin-bottom:12px">المصدر: ${d.live ? '<b style="color:var(--green)">مباشر من تطبيق مراقبة التكاليف</b>' : '<b style="color:var(--amber)">عينة تجريبية محلية (تطبيق مراقبة التكاليف غير متصل بعد)</b>'} · الفترة المعروضة: آخر 30 يوم (من ${arDate(d.feed.period.from)} إلى ${arDate(d.feed.period.to)})</div>
      ${t.valuation ? `<div class="note" style="margin-bottom:12px">أساس التقييم: ${esc(t.valuation.basis === 'booked cost at transaction time' ? 'تكلفة محجوزة وقت الحركة' : t.valuation.basis)}${t.valuation.revalued_rows ? ` · <b style="color:var(--amber)">${fmtN(t.valuation.revalued_rows)} صف بدون تكلفة محجوزة قيّمت بمتوسط التكلفة الحالي</b>` : ''}</div>` : ''}
      <div class="chip-row" id="cost-chips" style="margin-bottom:12px">
        <button class="chip on" data-b="">كل الفروع</button>
        ${d.feed.branches.map(b => `<button class="chip" data-b="${esc(String(b.branch))}">فرع ${esc(b.branch_name || fmtN(b.branch))}</button>`).join('')}
      </div>
      <div class="kpi-grid">
        <div class="kpi"><div class="k-label">المشتريات</div><div class="k-value" id="ck-purch">${egpMoney(t.purchases)}</div></div>
        <div class="kpi"><div class="k-label">الاستهلاك الفعلي</div><div class="k-value" id="ck-usage">${egpMoney(t.usage)}</div></div>
        <div class="kpi"><div class="k-label">الهالك</div><div class="k-value red" id="ck-waste">${egpMoney(t.waste)}</div></div>
        <div class="kpi"><div class="k-label">تكلفة المبيعات</div><div class="k-value" id="ck-cogs">${egpMoney(t.cogs)}</div><div class="k-sub" id="ck-units">${fmtN(t.units)} وحدة</div></div>
        <div class="kpi"><div class="k-label">مجمل الربح (بعد الهالك)</div><div class="k-value green" id="ck-gp">${egpMoney(t.gross_profit)}</div><div class="k-sub" id="ck-margin">هامش مجمل ${(t.margin * 100).toFixed(1)}٪ قبل المصروفات التشغيلية</div></div>
      </div>
      ${d.wasteOrders && d.wasteOrders.count ? `<div class="panel"><h2>مرتجعات وهالك الأوردرات <span class="badge ok">مباشر</span></h2>
      <div class="note" style="margin-bottom:8px">${fmtN(d.wasteOrders.count)} أوردر · القيمة المعلنة ${egpMoney(d.wasteOrders.declared_value)}${d.wasteOrders.cost ? ` · التكلفة ${egpMoney(d.wasteOrders.cost)}` : ' · التكلفة تُحسب بعد ربط الوصفات'}</div>
      <div class="scroll-x"><table>
        <tr><th>السبب</th><th>عدد الأوردرات</th><th>القيمة المعلنة</th></tr>
        ${(d.wasteOrders.by_reason || []).map(r => `<tr><td>${esc(r.reason || 'بدون سبب')}</td><td class="num">${fmtN(r.count)}</td><td class="num">${egpMoney(r.declared_value)}</td></tr>`).join('')}
      </table></div></div>` : ''}
      <div class="panel"><h2>التكاليف لكل فرع<button class="chip csv-btn" style="float:left">تصدير جدول إكسل</button></h2>
      <div class="scroll-x"><table>
        <tr><th>الفرع</th><th>المشتريات</th><th>الاستهلاك</th><th>الهالك</th><th>الإيراد</th><th>تكلفة المبيعات</th><th>مجمل الربح (قبل المصروفات)</th><th>الهامش٪</th></tr>
        ${d.feed.branches.map(b => `<tr data-brow="${esc(String(b.branch))}"><td><b>فرع ${esc(b.branch_name || fmtN(b.branch))}</b></td><td class="num">${money(b.purchases, curOf(b))}</td><td class="num">${money(b.usage, curOf(b))}</td>
        <td class="num" style="color:var(--red)">${money(b.waste, curOf(b))}</td><td class="num">${money(b.revenue, curOf(b))}</td><td class="num">${money(b.cogs, curOf(b))}</td>
        <td class="num" style="color:var(--green)">${money(b.gross_profit, curOf(b))}</td><td class="num">${(b.margin * 100).toFixed(1)}٪</td></tr>`).join('')}
      </table></div></div>
      ${d.priceAlerts && d.priceAlerts.length ? `<div class="panel"><h2>${icon('trending-down', 20)} تنبيهات أسعار الخامات ${d.live ? '<span class="badge ok">مباشر</span>' : '<span class="badge warn">للعرض فقط</span>'}</h2>
      <div class="scroll-x"><table>
        <tr><th>الخامة</th><th>التغير</th><th>آخر سعر</th><th>متوسط سابق</th><th>الأصناف المتأثرة</th><th>أسوأ هامش لو استمر السعر</th></tr>
        ${d.priceAlerts.slice(0, 12).map(a => { const worst = (a.dishes || [])[0]; return `<tr><td><b>${esc(a.item)}</b> (${esc(a.unit)})</td>
          <td class="num" style="color:${a.direction === 'up' ? 'var(--red)' : 'var(--green)'}">${a.direction === 'up' ? '+' : '−'}${Math.abs(a.change * 100).toFixed(0)}٪</td>
          <td class="num">${fmtN(Math.round(a.last * 100) / 100)}</td><td class="num">${fmtN(Math.round(a.avg_prev * 100) / 100)}</td>
          <td class="num">${fmtN(a.dishes_affected)}</td>
          <td class="num">${worst ? `${esc(worst.dish)}: ${worst.margin_if_last_price != null ? (worst.margin_if_last_price * 100).toFixed(0) + '٪' : '—'} بدلًا من ${(worst.margin_now * 100).toFixed(0)}٪` : '—'}</td></tr>`; }).join('')}
      </table></div>
      <div class="note">تنبيه فقط - لا يوجد تغيير تلقائي في الأسعار · راجع المورد والأسعار بنفسك في تطبيق التكاليف</div></div>` : ''}
      ${d.variance && d.variance.length ? `<div class="panel"><h2>${icon('scale', 20)} تكلفة فرق الجرد حسب الصنف (محوّل للجنيه) ${d.live ? '<span class="badge ok">مباشر</span>' : '<span class="badge warn">للعرض فقط</span>'}</h2>
      ${bars([...d.variance].sort((a, b) => Math.abs(b.variance_cost) - Math.abs(a.variance_cost)).slice(0, 10).map(v => ({ label: v.item, value: Math.max(0, Math.round(Math.abs(v.variance_cost))) })), { lblW: 150, valFmt: egpMoney })}
      <div class="note">القيمة المطلقة للفرق · الموجب = فاقد غير مسجل · التفاصيل بالجدول أدناه</div></div>` : ''}
      <div class="grid-2">
        <div class="panel"><h2>ربحية الأصناف</h2>${bars((t.byDish || []).map(x => ({ label: x.name, value: x.profit })), { lblW: 180, valFmt: egpMoney })}</div>
        <div class="panel"><h2>فرق الجرد (نظري مقابل فعلي)</h2>
        <div class="scroll-x"><table>
          <tr><th>الصنف</th><th>النظري</th><th>الفعلي</th><th>الهالك</th><th>الفرق</th><th>تكلفة الفرق</th></tr>
          ${d.variance.map(v => `<tr><td>${esc(v.item)}</td><td class="num">${fmtN(v.theoretical)} ${esc(v.unit)}</td><td class="num">${fmtN(v.actual)}</td>
          <td class="num">${fmtN(v.waste)}</td><td class="num" style="color:${v.variance > 0 ? 'var(--red)' : 'var(--green)'}">${fmtN(Math.round(v.variance))}</td>
          <td class="num" style="color:${v.variance_cost > 0 ? 'var(--red)' : 'var(--green)'}">${egpMoney(Math.abs(v.variance_cost))}</td></tr>`).join('')}
        </table></div>
        <div class="note">الفرق الموجب = استهلاك فعلي أعلى من النظري (فاقد غير مسجل)</div></div>
      </div>`;
      el.insertAdjacentHTML('beforeend', `<div class="panel"><h2>${icon('scale', 20)} سجلات مصدر أرقام التكاليف <span class="badge ok">مباشر من تطبيق التكاليف</span></h2>
        <div class="note">اضغط على رقم عشان تشوف السجلات الأصلية اللي اتحسب منها، كل سجل بمرجعه (رقم الإيصال أو الحركة). الطلب اللي رقمه من الكاشير بيفتح إيصاله الأصلي.</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">${[['revenue', 'الإيراد'], ['cogs', 'تكلفة المبيعات'], ['waste', 'الهالك'], ['stock_in', 'استلام الخامات'], ['labor', 'العمالة']].map(([m, l]) => `<button class="chip" data-ct="${m}">${l}</button>`).join('')}</div></div>`);
      el.querySelectorAll('[data-ct]').forEach(b => b.addEventListener('click', () => window.FHREC && window.FHREC.openCost(b.dataset.ct)));
      el.querySelectorAll('#cost-chips .chip').forEach(ch => ch.addEventListener('click', () => {
        el.querySelectorAll('#cost-chips .chip').forEach(x => x.classList.toggle('on', x === ch));
        const bid = ch.dataset.b;
        const br = d.feed.branches.find(x => String(x.branch) === bid);
        const cur = br ? curOf(br) : 'EGP';
        const m = (v) => br ? money(v, cur) : egpMoney(v);
        const s = br || t;
        el.querySelector('#ck-purch').textContent = m(s.purchases);
        el.querySelector('#ck-usage').textContent = m(s.usage);
        el.querySelector('#ck-waste').textContent = m(s.waste);
        el.querySelector('#ck-cogs').textContent = m(s.cogs);
        el.querySelector('#ck-units').textContent = s.units != null ? fmtN(s.units) + ' وحدة' : '—';
        el.querySelector('#ck-gp').textContent = m(s.gross_profit);
        el.querySelector('#ck-margin').textContent = 'هامش مجمل ' + (s.margin * 100).toFixed(1) + '٪ قبل المصروفات التشغيلية';
        el.querySelectorAll('tr[data-brow]').forEach(tr => { tr.style.display = (!bid || tr.dataset.brow === bid) ? '' : 'none'; });
      }));
    },
  },
  finance: {
    title: 'الحسابات والمالية',
    async render(el) {
      const d = await load('finance');
      const pay = {}; d.payroll.forEach(p => pay[p.branch_id] = p);
      const exp = {}; d.expByBranch.forEach(e => { (exp[e.branch_id] = exp[e.branch_id] || []).push(e); });
      const expSum = (bid) => (exp[bid] || []).reduce((s, e) => s + e.total, 0);
      const rows = d.revByBranch.map(b => {
        const payroll = pay[b.id] ? pay[b.id].total : 0;
        const otherExp = expSum(b.id);
        const gross = b.revenue - b.cogs;
        const net = gross - payroll - otherExp;
        return { b, payroll, otherExp, gross, net, laborPct: b.revenue ? payroll / b.revenue * 100 : 0 };
      });
      const catBars = d.catTotals.map(c => ({ label: c.category + ' (مصروفات)', value: c.total }));
      const totalPayrollEgp = d.payroll.reduce((s, p) => s + p.total * (p.currency === 'KWD' ? 150 : 1), 0);
      catBars.push({ label: 'رواتب (شهري)', value: totalPayrollEgp });
      catBars.sort((a, b) => b.value - a.value);
      const expMap = {}; d.dailyExp.forEach(x => expMap[x.d] = x.exp);
      el.innerHTML = `
      <div class="panel"><h2>الربح والخسارة لكل فرع - ${PL()}<button class="chip csv-btn" style="float:left">تصدير جدول إكسل</button></h2>
      <div>
        ${rows.map((r) => { const { b, payroll, otherExp, gross, net, laborPct } = r; const R = b.currency === 'KWD' ? (d.kpis && d.kpis.egpPerKwd || 160) : 1; return `
        <div style="border:1px solid var(--border);border-radius:var(--fh-r-field);padding:12px 14px;margin-bottom:10px">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px"><b>فرع ${esc(b.name)}</b><span class="badge ${net >= 0 ? 'ok' : 'bad'}">${b.revenue ? Math.round(net / b.revenue * 100) : 0}٪ صافي بعد كل المصروفات</span></div>
          <div class="fin-stats">
            <div><div class="note">الإيراد</div><div class="h-value" style="font-size:var(--fh-fs-20)">${egpMoney(b.revenue * R)}</div></div>
            <div><div class="note">صافي الربح</div><div class="h-value" style="font-size:var(--fh-fs-20);color:${net >= 0 ? 'var(--green)' : 'var(--red)'}">${egpMoney(net * R)}</div></div>
          </div>
          <details class="fin-det"><summary>التفاصيل الكاملة</summary>
            <div class="rt-row"><span>تكلفة الطلبات</span><span class="num">${egpMoney(b.cogs * R)}</span></div>
            <div class="rt-row"><span>مجمل الربح (قبل المصروفات)</span><span class="num">${egpMoney(gross * R)} (${b.revenue ? Math.round(gross / b.revenue * 100) : 0}٪)</span></div>
            <div class="rt-row"><span>رواتب</span><span class="num">${egpMoney(payroll * R)} (${laborPct.toFixed(1)}٪ من الإيراد)</span></div>
            <div class="rt-row"><span>مصروفات تشغيل</span><span class="num">${egpMoney(otherExp * R)}</span></div>
          </details>
        </div>`; }).join('')}
      </div>
      <div class="note">تكلفة الطلبات من تكلفة الأصناف المسجلة في الطلبات الفعلية · الرواتب شهرية · الإيراد من الطلبات المكتملة فقط${d.coverage && d.coverage.reliable === false ? ` · <b style="color:var(--amber)">مجمل الربح غير مكتمل: تغطية التكلفة ${d.coverage.pct != null ? (d.coverage.pct * 100).toFixed(0) + '٪' : 'غير متاحة'} من مبيعات الفروع المباشرة - آخر 30 يوم (${fmtN(d.coverage.unmapped)} صنف بلا تكلفة موثقة - اربط الأصناف بالوصفات في الكاشير)</b>` : ''}</div></div>
      ${d.labor ? `<div class="panel"><h2>${icon('wallet', 20)} تكلفة العمالة - من تطبيق التكاليف (قراءة فقط) ${d.labor.live ? '<span class="badge ok">مباشر</span>' : '<span class="badge warn">للعرض فقط</span>'}</h2>
      <div class="scroll-x"><table>
        <tr><th>الفرع</th><th>تكلفة العمالة (${PL()})</th><th>ساعات العمل</th><th>الورديات</th><th>الحالة</th></tr>
        ${d.labor.branches.map(l => { const ar = { b1: 'فرع ١', b2: 'فرع ٢', b3: 'فرع ٤', 'b4': 'فرع ٣' }[l.branch] || l.branch; return `<tr><td><b>فرع ${esc(ar)}</b></td><td class="num">${money(l.labor_cost, 'EGP')}</td><td class="num">${l.labor_hours ? l.labor_hours.toFixed(1) : '—'}</td><td class="num">${fmtN(l.shifts)}</td><td>${l.labor_live ? '<span class="badge ok">حقيقي</span>' : '<span class="badge warn">للعرض فقط</span>'}</td></tr>`; }).join('')}
        <tr style="font-weight:700"><td>الإجمالي (فروع مصر)</td><td class="num">${money(d.labor.labor_cost, 'EGP')}</td><td class="num">${d.labor.branches.reduce((s, l) => s + (l.labor_hours || 0), 0).toFixed(1)}</td><td class="num">${fmtN(d.labor.branches.reduce((s, l) => s + (l.shifts || 0), 0))}</td><td>${d.labor.labor_pct != null ? (d.labor.labor_pct * 100).toFixed(1) + '٪ من الإيراد' : ''}</td></tr>
      </table></div>
      <div class="note">الرواتب تُقدَّر استحقاقًا: الراتب الشهري × الأيام ÷ 30 · بدون تأمينات أو ضرائب · التكلفة الأولية ${d.labor.prime_cost_pct != null ? (d.labor.prime_cost_pct * 100).toFixed(1) + '٪' : '—'} · إدارة الموظفين والرواتب من تطبيق التكاليف</div></div>` : ''}
      ${d.codPending || d.poOpen ? (() => {
        const out = Calc.cashOutlook(d.codPending || [], d.poOpen || []);
        const tot = (arr, c, k) => arr.filter(r => r.currency === c).reduce((s, r) => s + (r[k] || 0), 0);
        return `<div class="panel"><h2>${icon('wallet', 20)} نظرة التدفق النقدي <span class="badge warn">تقديري</span></h2>
        <div class="scroll-x"><table>
          <tr><th></th><th>متوقع تحصيله (كاش مع الديليفري)</th><th>مستحق للموردين (أوامر شراء قيد التوريد)</th><th>الصافي</th></tr>
          ${(() => { const t = out.reduce((s, r) => ({ rec: s.rec + r.receivable * (r.currency === 'KWD' ? 150 : 1), pay: s.pay + r.payable * (r.currency === 'KWD' ? 150 : 1) }), { rec: 0, pay: 0 }); const net = t.rec - t.pay; return `<tr><td><b>جنيه مصري</b></td><td class="num" style="color:var(--green);font-weight:700">${egpMoney(t.rec)}</td><td class="num" style="color:${t.pay > 0 ? 'var(--red)' : 'inherit'}">${egpMoney(t.pay)}</td><td class="num" style="font-weight:700;color:${net >= 0 ? 'var(--green)' : 'var(--red)'}">${net >= 0 ? '+' : ''}${egpMoney(net)}</td></tr>`; })()}
        </table></div>
        ${(d.poOpen || []).length ? `<div class="scroll-x"><table style="margin-top:8px"><tr><th>أمر الشراء</th><th>المورد</th><th>الفرع</th><th>التاريخ</th><th>القيمة</th></tr>
          ${d.poOpen.map(p => `<tr><td class="num">#${p.id}</td><td>${esc(p.supplier)}</td><td>فرع ${esc(p.branch)}</td><td class="num">${esc(p.date)}</td><td class="num">${money(p.total, p.currency)}</td></tr>`).join('')}
        </table></div>` : ''}
        <div class="note">إزاي اتحسبت: متوقع التحصيل = طلبات التوصيل قيد التنفيذ الآن (جديدة + مؤكدة، الكاش لسه مع الطيار) · مستحق الموردين = أوامر الشراء قيد التوريد · الصافي = تحصيل − مستحق لكل عملة منفصلة · تقدير للمتابعة فقط - لا يشمل محافظ غير مؤكدة ولا يغيّر أي مدفوعات</div></div>`;
      })() : ''}
      <div class="grid-2">
      <div class="panel"><h2>${icon('check', 20)} إقفالات الأيام لكل فرع <span class="badge ${d.dayClose && d.dayClose.length ? 'ok' : 'warn'}">${d.dayClose && d.dayClose.length ? 'مسجل' : 'لا يوجد'}</span></h2>
      ${d.dayClose && d.dayClose.length ? `<div class="scroll-x"><table>
        <tr><th>الفرع</th><th>اليوم</th><th>Z</th><th>فرق الكاش</th><th>طلبات مفتوحة</th><th>الشيك ليست</th><th>الجرد</th><th>الهالك</th></tr>
        ${d.dayClose.map(x => `<tr><td><b>فرع ${esc(x.branch)}</b></td><td class="num">${esc(x.date)}</td><td>${x.z ? '✓' : '—'}</td><td class="num" style="color:${x.variance ? 'var(--red)' : 'inherit'}">${x.variance == null ? '—' : money(x.variance, 'EGP')}</td><td class="num">${x.open == null ? '—' : fmtN(x.open)}</td><td>${x.checklist ? '✓' : '—'}</td><td>${x.stock ? '✓' : '—'}</td><td>${x.waste ? '✓' : '—'}</td></tr>`).join('')}
      </table></div>` : '<div class="note">لا إقفالات مسجلة في الفترة دي · الإقفال بيتم من الكاشير (تقفيل الورديات + تقرير Z + عد الكاش + تسوية الطيارين) وبيوصل هنا تلقائي</div>'}
      <div class="note">رصيد الافتتاح = عهدة أول وردية، والمتوقع = الافتتاح + مبيعات الكاش − المرتجعات + المسحوبات للخزنة − المصروفات · إقفال النهارده بيفتح بكرة · التفاصيل الكاملة في الكاشير</div></div>
        <div class="panel"><h2>الإيراد مقابل المصروفات اليومية (محوّل للجنيه)</h2>
          ${lineChart(d.daily.map(x => ({ label: x.d, value: x.revenue })))}
          <div class="note">الخط = الإيراد اليومي · إجمالي مصروفات التشغيل في الفترة: ${egpMoney(d.dailyExp.reduce((s, x) => s + x.exp, 0))}</div>
        </div>
        <div class="panel"><h2>المصروفات حسب البند (${PL()}، محوّل للجنيه)</h2>${bars(catBars.slice(0, 8), { lblW: 170, valFmt: egpMoney })}</div>
      </div>
      <div class="grid-2">
        <div class="panel"><h2>طرق الدفع (${PL()})</h2>${bars(d.payMix.map(p => ({ label: { cash: 'كاش', vcash: 'فودافون كاش', instapay: 'إنستا باي', knet: 'كي نت' }[p.pay] || p.pay, value: p.total })), { lblW: 120, valFmt: egpMoney })}</div>
        <div class="panel"><h2>أوامر الشراء الأخيرة</h2>
          <div class="scroll-x"><table>
          <tr><th>التاريخ</th><th>المورد</th><th>الفرع</th><th>القيمة</th><th>الحالة</th></tr>
          ${d.po.map(p => `<tr><td class="num">${esc(p.date)}</td><td>${esc(p.supplier)}</td><td>فرع ${esc(p.branch)}</td><td class="num">${money(p.total, p.currency)}</td><td>${badge(p.status)}</td></tr>`).join('')}
          </table></div>
        </div>
      </div>
      ${d.gl && d.gl.live ? `
      <div class="grid-2">
        <div class="panel"><h2>التدفقات النقدية اليومية <span class="badge ok">مباشر من الحسابات</span></h2>
          ${lineChart(d.gl.cashflow.map(x => ({ label: x.d.slice(5), value: x.tin })))}
          <div class="note">الخط = النقد الداخل يومياً · إجمالي الخارج في الفترة: ${egpMoney(d.gl.cashflow.reduce((t, x) => t + x.tout, 0))} · من حركات الخزنة والبنك والأدراج</div></div>
        <div class="panel"><h2>ميزان المراجعة - صافي الحسابات (${PL()})</h2>
          <div class="scroll-x"><table><tr><th>الحساب</th><th>الصافي</th></tr>
          ${d.gl.trial.map(t => `<tr><td><b>${esc(t.account)}</b></td><td class="num" style="color:${t.net < 0 ? 'var(--red)' : 'inherit'}">${egpMoney(t.net)}</td></tr>`).join('')}
          </table></div>
          <div class="note">من قيود الحركات غير الملغاة في تطبيق الحسابات والخزنة</div></div>
      </div>
      <div class="grid-2">
        <div class="panel"><h2>سندات القبض (${PL()})</h2>
          <div class="scroll-x"><table><tr><th>التاريخ</th><th>الحساب</th><th>البند</th><th>المبلغ</th></tr>
          ${d.gl.vouchersIn.map(v => `<tr><td class="num">${esc(v.date)}</td><td>${esc(v.account)}</td><td>${esc(v.category)}</td><td class="num">${egpMoney(v.amount)}</td></tr>`).join('') || '<tr><td colspan="4" class="note">لا توجد سندات قبض</td></tr>'}
          </table></div></div>
        <div class="panel"><h2>سندات الصرف (${PL()})</h2>
          <div class="scroll-x"><table><tr><th>التاريخ</th><th>الحساب</th><th>البند</th><th>المبلغ</th></tr>
          ${d.gl.vouchersOut.map(v => `<tr><td class="num">${esc(v.date)}</td><td>${esc(v.account)}</td><td>${esc(v.category)}${v.note ? ' · ' + esc(v.note) : ''}</td><td class="num">${egpMoney(v.amount)}</td></tr>`).join('') || '<tr><td colspan="4" class="note">لا توجد سندات صرف</td></tr>'}
          </table></div></div>
      </div>
      <div class="panel"><h2>قيود اليومية (${PL()}) <span class="badge ok">مباشر</span></h2>
        <div class="scroll-x"><table><tr><th>التاريخ</th><th>النوع</th><th>من حساب</th><th>إلى حساب</th><th>البند</th><th>المبلغ</th></tr>
        ${d.gl.journal.map(j => `<tr><td class="num">${esc(j.date)}</td><td>${j.kind === 'in' ? 'قبض' : j.kind === 'out' ? 'صرف' : 'تحويل'}</td><td>${esc(j.account)}</td><td>${esc(j.to_account)}</td><td>${esc(j.category)}</td><td class="num">${egpMoney(j.amount)}</td></tr>`).join('')}
        </table></div>
        <div class="note">كل الحركات غير الملغاة من تطبيق الحسابات والخزنة - عرض للقراءة فقط، التسجيل يتم هناك</div></div>` : ''}`;
    },
  },
  alerts: {
    title: 'التنبيهات',
    async render(el) {
      const d = await load('alerts');
      el.innerHTML = `
      <div class="note" style="margin-bottom:12px">${d.alerts.length ? `إجمالي التنبيهات النشطة: <b>${fmtN(d.alerts.length)}</b>` : 'لا توجد تنبيهات - كل الفروع تعمل بشكل طبيعي'} · ${d.live ? 'بيانات التكاليف مباشرة' : 'بيانات التكاليف تجريبية'}</div>
      <div class="note" style="margin-bottom:12px">إزاي تقرأ التنبيهات: <b>خطر</b> = يتصرف فيه النهاردة · <b>انتباه</b> = راجعة لما تقدر · سطر عليه علامة <b>تجريبي</b> يعني من بيانات تدريب مش من فروعك الحقيقية</div>
      ${d.alerts.length ? `<div class="grid-2">
        <div class="panel"><h2>${icon('bell', 20)} التنبيهات حسب النوع</h2>${bars(Object.entries(d.alerts.reduce((m, a) => { m[a.type] = (m[a.type] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]).map(([t, c]) => ({ label: t, value: c })), { lblW: 160 })}</div>
        <div class="panel"><h2>${icon('bell', 20)} التنبيهات حسب الفرع</h2>${bars(Object.entries(d.alerts.reduce((m, a) => { m[a.branch] = (m[a.branch] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]).map(([t, c]) => ({ label: t, value: c })), { lblW: 140 })}</div>
      </div>` : ''}
      <div class="panel"><h2>مركز التنبيهات<button class="chip csv-btn" style="float:left">تصدير جدول إكسل</button></h2>
      <div id="alert-chips" style="margin-bottom:12px"></div>
      ${d.alerts.length ? `<div class="scroll-x"><table>
        <thead><tr><th>الخطورة</th><th>النوع</th><th>الفرع</th><th>التفاصيل</th></tr></thead>
        <tbody id="alert-tbody">${d.alerts.map(a => `<tr data-sev="${a.severity}" data-branch="${esc(a.branch)}"><td>${a.severity === 'bad' ? '<span class="badge bad">خطر</span>' : '<span class="badge warn">انتباه</span>'}</td><td>${esc(a.type)}</td><td>${esc(a.branch)}</td><td>${esc(a.text)}${a.demo ? ' <span class="badge info">للعرض فقط</span>' : ''}</td></tr>`).join('')}</tbody>
      </table></div>` : '<div class="note">لا تنبيهات حالياً</div>'}
      </div>`;
      const branches = [...new Set(d.alerts.map(a => a.branch))];
      let fSev = '', fBr = branches.includes(FHBN()) ? FHBN() : '';
      const chipBox = el.querySelector('#alert-chips');
      const applyF = () => el.querySelectorAll('#alert-tbody tr').forEach(tr => {
        tr.style.display = (!fSev || tr.dataset.sev === fSev) && (!fBr || tr.dataset.branch === fBr) ? '' : 'none';
      });
      const draw = () => {
        chipBox.innerHTML =
          ['', 'bad', 'warn'].map(s => `<button class="chip ${fSev === s ? 'on' : ''}" data-sev="${s}">${s === '' ? 'كل المستويات' : s === 'bad' ? 'خطر' : 'انتباه'}</button>`).join('') +
          `<span style="color:var(--line);margin:0 4px">|</span>` +
          `<button class="chip ${fBr === '' ? 'on' : ''}" data-br="">كل الفروع</button>` +
          branches.map(b => `<button class="chip ${fBr === b ? 'on' : ''}" data-br="${esc(b)}">${esc(b)}</button>`).join('');
        chipBox.querySelectorAll('button').forEach(c => c.onclick = () => {
          if (c.dataset.sev !== undefined) { fSev = c.dataset.sev; } else { fBr = c.dataset.br; }
          draw(); applyF();
        });
      };
      if (d.alerts.length) { draw(); applyF(); }
    },
  },
  compare: {
    title: 'مقارنة الفروع',
    async render(el) {
      const d = await load('compare');
      const tg2 = await fetch('/api/targets').then(r => r.ok ? r.json() : null).catch(() => null);
      const wasteMax = tg2 && tg2.global ? tg2.global.waste_pct_max * 100 : 3;
      const laborMax2 = tg2 && tg2.global ? tg2.global.labor_pct * 100 : 25;
      const waste = {}; d.waste.forEach(w => waste[w.branch_id] = w.waste_pct);
      const qual = {}; d.quality.forEach(x => qual[x.branch_id] = x.score);
      const pay = {}; d.payroll.forEach(p => pay[p.branch_id] = p.total);
      const rev = {}; d.revenue.forEach(r => rev[r.branch_id] = r);
      const rev30 = {}; (d.rev30 || []).forEach(r => rev30[r.branch_id] = r.rev);
      const best = (arr, fn, high = true) => { let bi = 0; arr.forEach((b, i) => { if (high ? fn(b) > fn(arr[bi]) : fn(b) < fn(arr[bi])) bi = i; }); return bi; };
      const biRev = best(d.branches, b => b.rev_day), biOrd = best(d.branches, b => b.ord_day), biAov = best(d.branches, b => b.aov || 0), biRate = best(d.branches, b => b.rating || 0);
      const hi = (cond) => cond ? 'style="color:var(--green);font-weight:700"' : '';
      el.innerHTML = `
      <div class="note" style="margin-bottom:12px">${d.liveSales ? '<b style="color:var(--green)">الإيراد والتكلفة مباشرة من تطبيق التكاليف (يشمل مبيعات الكاشير)</b> · الجودة والتقييم والحضور بيانات للعرض فقط' : '<span class="badge warn">للعرض فقط</span>'}</div>
      ${(() => {
        const rev2 = {}; d.revenue.forEach(r => rev2[r.branch_id] = r);
        const q2 = {}; d.quality.forEach(x => q2[x.branch_id] = x.score);
        const w2 = {}; d.waste.forEach(x => w2[x.branch_id] = x.waste_pct);
        const hs = d.branches.map(b => {
          const r = rev2[b.id] || { rev: 0, cogs: 0 };
          const margin = r.rev ? (r.rev - r.cogs) / r.rev * 100 : 0;
          const health = Math.round(Math.min(Math.max(margin, 0), 60) / 60 * 40 + ((b.rating || 0) / 5) * 20 + ((q2[b.id] || 0) / 100) * 20 + Math.max(0, 20 - (w2[b.id] || 0) * 2.5));
          return { b, margin, health };
        });
        const cmpBadge = d.liveSales ? '<span class="badge ok">مباشر</span>' : '<span class="badge warn">للعرض فقط</span>';
        return `<div class="grid-2">
        <div class="panel"><h2>${icon('check', 20)} درجة الصحة لكل فرع ${cmpBadge}</h2>${bars(hs.map(x => ({ label: 'فرع ' + x.b.name, value: x.health })), { valFmt: v => fmtN(v) + '٪' })}
        <div class="note">40٪ هامش + 20٪ تقييم + 20٪ جودة + 20٪ انخفاض الهالك</div></div>
        <div class="panel"><h2>${icon('scale', 20)} مجمل الربح قبل المصروفات لكل فرع ${cmpBadge}</h2>${bars(hs.map(x => ({ label: 'فرع ' + x.b.name, value: Math.max(0, Math.round(x.margin * 10) / 10) })), { valFmt: v => fmtN(v) + '٪' })}
        <div class="note">قبل المصروفات التشغيلية · نسب مئوية قابلة للمقارنة بين كل الفروع</div></div>
      </div>`;
      })()}
      <div class="panel"><h2>مقارنة أداء الفروع - ${PL()} (الأفضل بالأخضر)<button class="chip csv-btn" style="float:left">تصدير جدول إكسل</button>${(window.ME || {}).role === 'owner' ? ` <a class="chip" style="float:left" href="/api/export/sales.csv?days=${PERIOD}" download>تقرير المبيعات الكامل (إكسل)</a>` : ''}</h2>
      <div class="scroll-x"><table>
        <tr><th>الفرع</th><th>درجة الصحة</th><th>إيراد/يوم</th><th>طلبات/يوم</th><th>متوسط الطلب</th><th>التقييم</th><th>الجودة</th><th>نسبة الهالك</th><th>نسبة العمالة (30 يوم)</th><th>مجمل الربح (قبل المصروفات)</th></tr>
        ${d.branches.map((b, i) => {
          const r = rev[b.id] || { rev: 0, cogs: 0 };
          // الرواتب شهرية: الأساس إيراد آخر 30 يوم (مش إيراد الفترة المختارة، اللي ممكن يكون يوم واحد)
          const r30 = rev30[b.id] || 0;
          const labor = b.live ? null : (r30 ? (pay[b.id] || 0) / r30 * 100 : null);
          const margin = r.rev ? (r.rev - r.cogs) / r.rev * 100 : 0;
          const health = Math.round(
            Math.min(Math.max(margin, 0), 60) / 60 * 40 +
            ((b.rating || 0) / 5) * 20 +
            ((qual[b.id] || 0) / 100) * 20 +
            Math.max(0, 20 - (waste[b.id] || 0) * 2.5)
          );
          const hCls = health >= 70 ? 'ok' : health >= 45 ? 'warn' : 'bad';
          return `<tr><td><b>فرع ${esc(b.name)}</b>${b.live ? ' <span class="badge ok">مباشر</span>' : ''}</td>
          <td><span class="badge ${hCls}">${health}٪</span></td>
          <td class="num" ${hi(i === biRev)}>${money(b.rev_day, b.currency)}</td>
          <td class="num" ${hi(i === biOrd)}>${fmtN(b.ord_day)}</td>
          <td class="num" ${hi(i === biAov)}>${money(b.aov, b.currency)}</td>
          <td class="num" ${hi(i === biRate)}>${b.rating ? b.rating.toFixed(1) + ' ★' : '—'}</td>
          <td class="num">${qual[b.id] ? qual[b.id].toFixed(0) + '٪' : '—'}</td>
          <td class="num" style="color:${(waste[b.id] || 0) > wasteMax ? 'var(--red)' : 'inherit'}" title="الهدف: أقل من ${wasteMax.toFixed(0)}٪">${waste[b.id] ? waste[b.id].toFixed(1) + '٪' : '—'}</td>
          <td class="num" style="color:${labor > laborMax2 ? 'var(--red)' : 'inherit'}" title="الهدف: أقل من ${laborMax2.toFixed(0)}٪">${labor == null ? '—' : labor.toFixed(1) + '٪'}</td>
          <td class="num">${margin.toFixed(1)}٪${b.live && d.gpStatus === 'incomplete' ? ' <span class="badge warn">غير مكتمل</span>' : ''}</td></tr>`;
        }).join('')}
      </table></div>
      <div class="note">نسبة العمالة = الرواتب الشهرية / إيراد آخر 30 يوم${d.liveSales ? ' (تُخفى للفروع المباشرة لأن الرواتب ما زالت تجريبية)' : ''} · هامش مجمل الربح قبل المصروفات التشغيلية · درجة الصحة = 40٪ هامش + 20٪ تقييم + 20٪ جودة + 20٪ انخفاض الهالك${d.gpStatus === 'incomplete' ? ' · <b style="color:var(--amber)">هامش مجمل الربح غير مكتمل: أصناف بدون وصفة أو تكلفة موثقة - لا يُعتمد كهامش نهائي حتى تكتمل التغطية من تطبيق التكاليف</b>' : (d.gpStatus === 'no_data' ? ' · لا توجد بيانات مبيعات كافية لحساب الهامش' : '')}</div></div>
      ${(() => {
        const staff = {}; (d.staff || []).forEach(s => staff[s.branch_id] = s.c);
        const rows = d.branches.map(b => {
          const r = rev[b.id] || { rev: 0, cogs: 0 };
          return { name: b.name, currency: b.currency, live: b.live, rev: r.rev, cogs: r.cogs, aov: b.aov, waste_pct: waste[b.id], staff: staff[b.id] || 0 };
        });
        const ms = rows.map(Calc.normMetrics);
        const gapTxt = (g) => g == null ? '' : `<br><span style="color:var(--muted);font-size:var(--fh-fs-11)">${g > 0 ? '+' : ''}${(g * 100).toFixed(0)}٪ عن الأفضل</span>`;
        const rSph = Calc.rankVsBest(ms, x => x.salesPerHour);
        const rFc = Calc.rankVsBest(ms, x => x.foodCostPct, true);
        const rW = Calc.rankVsBest(ms, x => x.wastePct, true);
        const rAov = Calc.rankVsBest(ms, x => x.aov);
        const cell = (i, ri, val, txt) => `<td class="num" ${hi(i === ri.best)}>${txt}${i === ri.best ? '' : gapTxt(ri.gap[i])}</td>`;
        const insights = [];
        if (rSph.best >= 0) insights.push(`أعلى مبيعات لكل ساعة عمل: فرع ${esc(rows[rSph.best].name)}`);
        if (rFc.best >= 0) insights.push(`أقل تكلفة أكل: فرع ${esc(rows[rFc.best].name)} (${((ms[rFc.best].foodCostPct || 0) * 100).toFixed(1)}٪)`);
        if (rW.best >= 0 && ms[rW.best].wastePct != null) insights.push(`أقل هالك: فرع ${esc(rows[rW.best].name)} (${ms[rW.best].wastePct.toFixed(1)}٪)`);
        return `<div class="panel"><h2>${icon('scale', 20)} المقارنة المُوحَّدة - نفس المقاييس لكل الفروع (الأفضل بالأخضر)</h2>
        <div class="scroll-x"><table>
          <tr><th>الفرع</th><th>مبيعات/ساعة عمل <span class="badge warn">تقديري</span></th><th>تكلفة الأكل</th><th>نسبة الهالك</th><th>متوسط الطلب</th></tr>
          ${rows.map((b, i) => `<tr><td><b>فرع ${esc(b.name)}</b>${b.live ? ' <span class="badge ok">مباشر</span>' : ''}</td>
          ${cell(i, rSph, ms[i].salesPerHour, ms[i].salesPerHour == null ? '—' : egpMoney(ms[i].salesPerHour))}
          ${cell(i, rFc, ms[i].foodCostPct, ms[i].foodCostPct == null ? '—' : (ms[i].foodCostPct * 100).toFixed(1) + '٪')}
          ${cell(i, rW, ms[i].wastePct, ms[i].wastePct == null ? '—' : ms[i].wastePct.toFixed(1) + '٪')}
          ${cell(i, rAov, ms[i].aov, ms[i].aov == null ? '—' : money(ms[i].aov, b.currency))}
          </tr>`).join('')}
        </table></div>
        <div class="note">${insights.join(' · ')}</div>
        <div class="note">إزاي اتحسبت: مبيعات/ساعة = إيراد ${PL()} ÷ (عدد الموظفين × 8 ساعات × 30 يوم) - تقديري حتى تتربط ساعات الحضور من تقويم · تكلفة الأكل = تكلفة المبيعات ÷ الإيراد · الهالك = كمية الهالك ÷ الإنتاج · متوسط الطلب = الإيراد ÷ عدد الطلبات · مقارنة اقتراحية فقط، لا تغيّر أي أسعار أو مخزون</div></div>`;
      })()}`;
    },
  },
  orders: {
    title: 'الطلبات والتوصيل',
    async render(el) {
      const d = await load('orders');
      const k = d.kpis || {};
      const done = (k.del || 0) + (k.pick || 0);
      const cancelRate = k.total ? k.cancelled / k.total * 100 : 0;
      const br = {};
      d.byBranch.forEach(r => {
        const b = br[r.id] = br[r.id] || { name: r.name, currency: r.currency };
        b[r.mode] = r;
      });
      const branches = Object.values(br);
      const days = [...new Set(d.daily.map(x => x.d))].slice(-14);
      const dayRow = days.map(dd => {
        const del = d.daily.find(x => x.d === dd && x.mode === 'delivery');
        const pick = d.daily.find(x => x.d === dd && x.mode === 'pickup');
        return { d: dd, del: del ? del.c : 0, pick: pick ? pick.c : 0 };
      });
      const maxDay = Math.max(...dayRow.map(x => x.del + x.pick), 1);
      el.innerHTML = `
      <div class="kpi-grid">
        <div class="kpi"><div class="k-label">طلبات التوصيل (${PL()})</div><div class="k-value">${fmtN(k.del)}</div><div class="k-sub">${done ? Math.round(k.del / done * 100) : 0}٪ من الطلبات المكتملة</div></div>
        <div class="kpi"><div class="k-label">طلبات الاستلام (${PL()})</div><div class="k-value">${fmtN(k.pick)}</div><div class="k-sub">${done ? Math.round(k.pick / done * 100) : 0}٪ من الطلبات المكتملة</div></div>
        <div class="kpi"><div class="k-label">متوسط زمن التوصيل</div><div class="k-value">${k.avg_del_min ? k.avg_del_min.toFixed(0) : '—'} دقيقة</div><div class="k-sub">من الطلب حتى التسليم</div></div>
        <div class="kpi"><div class="k-label">متوسط زمن تجهيز الاستلام</div><div class="k-value">${k.avg_pick_min ? k.avg_pick_min.toFixed(0) : '—'} دقيقة</div><div class="k-sub">من الطلب حتى التجهيز</div></div>
        <div class="kpi"><div class="k-label">رسوم التوصيل المحصلة</div><div class="k-value">${egpMoney(k.fees_egp)}</div><div class="k-sub">محوّل للجنيه، ${PL()}</div></div>
        <div class="kpi"><div class="k-label">نسبة الإلغاء</div><div class="k-value ${cancelRate > 10 ? 'red' : ''}">${cancelRate.toFixed(1)}٪</div><div class="k-sub">${fmtN(k.cancelled)} ملغي من ${fmtN(k.total)}</div></div>
      </div>
      <div class="panel"><h2>التوصيل مقابل الاستلام لكل فرع (${PL()})<button class="chip csv-btn" style="float:left">تصدير جدول إكسل</button></h2>
      <div>
        ${branches.map(b => { const dl = b.delivery || {}, pk = b.pickup || {}; const R = b.currency === 'KWD' ? (d.kpis && d.kpis.egpPerKwd || 160) : 1; const canc = (dl.cancelled || 0) + (pk.cancelled || 0); return `
        <div style="border:1px solid var(--border);border-radius:var(--fh-r-field);padding:12px 14px;margin-bottom:10px">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px"><b>فرع ${esc(b.name)}</b><span class="badge ${canc > (dl.orders || 0) * 0.12 ? 'bad' : 'ok'}" data-rec-kind="orders" data-rec-status="cancelled" data-rec-branch="${esc(b.name)}" data-rec-title="الطلبات الملغية · ${esc(b.name)}">${fmtN(canc)} ملغي</span></div>
          <div class="fin-stats">
            <div data-rec-kind="orders" data-rec-status="delivered" data-rec-mode="delivery" data-rec-branch="${esc(b.name)}" data-rec-title="طلبات التوصيل · ${esc(b.name)}"><div class="note">طلبات التوصيل</div><div class="h-value" style="font-size:var(--fh-fs-20)">${fmtN(dl.orders)}</div></div>
            <div data-rec-kind="orders" data-rec-status="delivered" data-rec-mode="delivery" data-rec-branch="${esc(b.name)}" data-rec-title="إيراد التوصيل · ${esc(b.name)}"><div class="note">إيراد التوصيل</div><div class="h-value" style="font-size:var(--fh-fs-20)">${egpMoney((dl.revenue || 0) * R)}</div></div>
          </div>
          <details class="fin-det"><summary>التفاصيل الكاملة</summary>
            <div class="rt-row"><span>متوسط التوصيل</span><span class="num">${dl.orders ? egpMoney(dl.revenue / dl.orders * R) : '—'}</span></div>
            <div class="rt-row"><span>زمن التوصيل</span><span class="num">${dl.avg_min ? dl.avg_min.toFixed(0) + ' د' : '—'}</span></div>
            <div class="rt-row" data-rec-kind="orders" data-rec-status="delivered" data-rec-mode="pickup" data-rec-branch="${esc(b.name)}" data-rec-title="طلبات الاستلام · ${esc(b.name)}"><span>طلبات الاستلام</span><span class="num">${fmtN(pk.orders)}</span></div>
            <div class="rt-row" data-rec-kind="orders" data-rec-status="delivered" data-rec-mode="pickup" data-rec-branch="${esc(b.name)}" data-rec-title="إيراد الاستلام · ${esc(b.name)}"><span>إيراد الاستلام</span><span class="num">${egpMoney((pk.revenue || 0) * R)}</span></div>
            <div class="rt-row"><span>زمن التجهيز</span><span class="num">${pk.avg_min ? pk.avg_min.toFixed(0) + ' د' : '—'}</span></div>
          </details>
        </div>`; }).join('')}
      </div>
      <div class="note">الزمن = الفرق بين وقت الطلب وآخر تحديث للحالة (بيانات تجريبية)</div></div>
      <div class="panel" id="live-ord"><h2>${icon('package', 20)} الطلبات الحية من تطبيق الطلبات <span class="badge ok">مباشر</span></h2>
        <div class="note">دي سجلات الطلبات الأصلية من تطبيق الطلبات نفسه (مش النسخة التجريبية اللي في الأرقام اللي فوق). الضغط على أي طلب يفتح إيصاله وسبب الإلغاء المسجّل.</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><button class="chip" id="lo-all">كل الطلبات الحية</button><button class="chip" id="lo-can">الملغية الحية</button><button class="chip" id="lo-cash">إيصالات الكاشير الحية</button></div></div>
      <div class="panel"><h2>توصيل مقابل استلام يومياً (آخر 14 يوم)</h2>
        ${dayRow.map(x => `
        <div class="bar-row"><div class="lbl" style="width:90px">${esc(x.d.slice(5))}</div>
          <div class="bar" style="width:${Math.max(2, x.del / maxDay * 45)}%"></div>
          <div class="bar" style="width:${Math.max(2, x.pick / maxDay * 45)}%;background:var(--gold)"></div>
          <div class="val">${fmtN(x.del)} / ${fmtN(x.pick)}</div></div>`).join('')}
        <div class="note">الشريط الأول توصيل · الثاني (ذهبي) استلام</div></div>
      ${d.deliveryFeed ? `<div class="panel"><h2>${icon('package', 20)} أداء مناطق التوصيل والطيارين - من الكاشير عبر التكاليف ${d.deliveryFeed.live ? '<span class="badge ok">مباشر</span>' : '<span class="badge warn">للعرض فقط</span>'}</h2>
      <div class="grid-2">
        <div class="scroll-x"><table>
          <tr><th>المنطقة</th><th>الطلبات</th><th>تم التسليم</th><th>فشل</th><th>في الموعد</th><th>متوسط الدقائق</th><th>الرسوم</th></tr>
          ${d.deliveryFeed.by_zone.map(z => `<tr><td><b>${esc(z.zone)}</b></td><td class="num">${fmtN(z.orders)}</td><td class="num">${fmtN(z.delivered)}</td><td class="num" style="color:${z.failed > 0 ? 'var(--red)' : 'inherit'}">${fmtN(z.failed)}</td><td class="num">${z.on_time != null && z.delivered ? Math.round(z.on_time / z.delivered * 100) + '٪' : '—'}</td><td class="num">${z.avg_minutes != null ? z.avg_minutes.toFixed(0) + ' د' : '—'}</td><td class="num">${egpMoney(z.fees_total)}</td></tr>`).join('') || '<tr><td colspan="7" style="text-align:center;color:var(--muted)">لا توجد مناطق بعد</td></tr>'}
        </table></div>
        <div class="scroll-x"><table>
          <tr><th>الطيار</th><th>الطلبات</th><th>تم التسليم</th><th>متوسط الدقائق</th><th>قيمة الطلبات</th><th>كاش محصل</th><th>كاش مسلّم</th></tr>
          ${d.deliveryFeed.by_driver.map(r => `<tr><td><b>${esc(r.driver_ref)}</b></td><td class="num">${fmtN(r.orders)}</td><td class="num">${fmtN(r.delivered)}</td><td class="num">${r.avg_minutes != null ? r.avg_minutes.toFixed(0) + ' د' : '—'}</td><td class="num">${egpMoney(r.order_value)}</td><td class="num">${egpMoney(r.cod_collected)}</td><td class="num" style="color:${r.cod_collected > 0 && (r.cod_returned || 0) < r.cod_collected ? 'var(--amber)' : 'inherit'}">${egpMoney(r.cod_returned)}</td></tr>`).join('') || '<tr><td colspan="7" style="text-align:center;color:var(--muted)">لا يوجد طيارون بعد</td></tr>'}
        </table></div>
      </div>
      <div class="grid-2">
        <div class="panel"><h2>طلبات الطيارين (${PL()}) ${d.deliveryFeed.live ? '<span class="badge ok">مباشر</span>' : '<span class="badge warn">للعرض فقط</span>'}</h2>${bars(d.deliveryFeed.by_driver.map(r => ({ label: r.driver_ref, value: r.orders })), { lblW: 110, valFmt: v => fmtN(v) + ' طلب' })}</div>
        <div class="panel"><h2>الالتزام بالمواعيد حسب المنطقة ${d.deliveryFeed.live ? '<span class="badge ok">مباشر</span>' : '<span class="badge warn">للعرض فقط</span>'}</h2>${bars(d.deliveryFeed.by_zone.filter(z => z.delivered && z.on_time != null).map(z => ({ label: z.zone, value: Math.round(z.on_time / z.delivered * 100) })), { lblW: 130, valFmt: v => fmtN(v) + '٪' })}</div>
      </div>
      <div class="note">أكواد طيارين فقط - بدون أسماء أو بيانات شخصية · يُرسل من الكاشير كل 15 دقيقة وعند قفل الوردية</div></div>` : ''}
      <div class="grid-2">
        <div class="panel"><h2>أكثر مناطق التوصيل طلباً</h2>
          ${bars(d.zones.map(z => ({ label: z.zone, value: z.c })), { lblW: 120 })}
          <div class="note">الرسوم المحصلة لكل منطقة بالجدول التالي</div>
          <div class="scroll-x"><table>
            <tr><th>المنطقة</th><th>الطلبات</th><th>الرسوم (محوّلة للجنيه)</th><th>الإيراد (محوّل)</th></tr>
            ${d.zones.map(z => `<tr><td>${esc(z.zone)}</td><td class="num">${fmtN(z.c)}</td><td class="num">${egpMoney(z.fees_egp)}</td><td class="num">${egpMoney(z.rev_egp)}</td></tr>`).join('')}
          </table></div></div>
        ${(() => {
          const hm = d.heatmap || [];
          if (!hm.length) return '';
          const brs = [...new Set(hm.map(x => x.branch))];
          const hrs = [...new Set(hm.map(x => x.h))].sort((a, b) => a - b);
          const cell = {}; let mx = 1;
          hm.forEach(x => { cell[x.branch + '|' + x.h] = x.c; if (x.c > mx) mx = x.c; });
          return `<div class="panel"><h2>${icon('chart-bar', 20)} خريطة الذروة - ساعات × فروع (${PL()})</h2>
          <div class="scroll-x"><table><thead><tr><th>الساعة</th>${brs.map(b => `<th>${esc(b)}</th>`).join('')}</tr></thead>
          <tbody>${hrs.map(h => `<tr><td>${fmtN(h)}:00</td>${brs.map(b => { const v = cell[b + '|' + h] || 0; const op = v ? 0.12 + 0.83 * v / mx : 0; return `<td style="background:rgba(13,124,78,${op.toFixed(2)});${op > 0.55 ? 'color:#fff' : ''};text-align:center">${v ? fmtN(v) : ''}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>
          <div class="note">عدد الطلبات المسلّمة حسب الساعة والفرع - من سجل الطلبات مباشرة</div></div>`;
        })()}
        <div class="panel"><h2>أحدث الطلبات</h2>
          <div class="scroll-x"><table>
            <tr><th>الطلب</th><th>الفرع</th><th>النوع</th><th>الحالة</th><th>القيمة</th><th>التقييم</th><th>الزمن</th></tr>
            ${d.recent.map(o => `<tr><td class="num">#${esc(o.code)}</td><td>فرع ${esc(o.branch)}</td><td>${o.mode === 'delivery' ? 'توصيل' : 'استلام'}</td>
              <td>${badge(o.status)}</td><td class="num">${money(o.total, o.currency)}</td>
              <td class="num">${o.rating ? o.rating + ' ★' : '—'}</td><td class="num">${o.prep_min ? o.prep_min + ' د' : '—'}</td></tr>`).join('')}
          </table></div></div>
      </div>`;
      const lo = (id, st) => { const b = el.querySelector(id); if (b) b.addEventListener("click", () => window.FHREC && window.FHREC.openLive(st)); };
      lo("#lo-all", ""); lo("#lo-can", "cancelled"); { const cb = el.querySelector("#lo-cash"); if (cb) cb.addEventListener("click", () => window.FHREC && window.FHREC.openCashier()); }
    },
  },
  hr: {
    title: 'الموارد البشرية',
    async render(el) {
      const d = await load('hr');
      const att7 = {}; d.att7.forEach(a => { (att7[a.branch_id] = att7[a.branch_id] || {})[a.status] = a.c; });
      el.innerHTML = `
      ${d.laborBlock ? `<div class="panel"><h2>${icon('wallet', 20)} نسبة العمالة من المبيعات - من تطبيق التكاليف <span class="badge info">قراءة فقط</span> ${d.laborBlock.complete ? '<span class="badge ok">مباشر</span>' : '<span class="badge warn">غير مكتمل</span>'}</h2>
      <div class="scroll-x"><table>
        <tr><th>الفرع</th><th>الإيراد</th><th>تكلفة العمالة</th><th>نسبة العمالة</th></tr>
        ${d.laborBlock.by_branch.map(l => { const ar = { b1: 'فرع ١', b2: 'فرع ٢', b3: 'فرع ٤', 'b4': 'فرع ٣', b5: 'فرع ٥', b6: 'فرع ٦' }[l.branch] || l.branch; const cur = (l.branch === 'b5' || l.branch === 'b6') ? 'KWD' : 'EGP'; return `<tr><td><b>فرع ${esc(ar)}</b></td><td class="num">${l.revenue != null ? money(l.revenue, cur) : '—'}</td><td class="num">${money(l.cost, cur)}</td><td class="num" style="color:${l.labor_pct != null && l.labor_pct * 100 > 30 ? 'var(--red)' : 'inherit'}">${l.labor_pct != null ? (l.labor_pct * 100).toFixed(1) + '٪' : '—'}</td></tr>`; }).join('')}
        <tr style="font-weight:700"><td>الإجمالي</td><td class="num">${d.laborBlock.by_branch.reduce((s, l) => s + (l.revenue || 0), 0) ? money(d.laborBlock.by_branch.reduce((s, l) => s + (l.revenue || 0), 0), 'EGP') : '—'}</td><td class="num">${money(d.laborBlock.cost, 'EGP')}</td><td class="num">${d.laborBlock.labor_pct != null ? (d.laborBlock.labor_pct * 100).toFixed(1) + '٪' : '—'}</td></tr>
      </table></div>
      <div class="note">نسبة العمالة = تكلفة العمالة ÷ صافي الإيراد (الأصناف بعد الخصومات والمرتجعات، بدون رسوم توصيل) · التكلفة الأولية = تكلفة المبيعات + العمالة ${d.laborBlock.prime_cost_pct != null ? '= ' + (d.laborBlock.prime_cost_pct * 100).toFixed(1) + '٪' : ''} · ${d.laborBlock.complete ? 'مكتملة' : 'غير مكتملة - تكتمل بربط الأصناف بالوصفات وإدخال تكلفة العمالة'} · رواتب الموظفين الفردية في تطبيق تقويم فقط</div></div>` : ''}
      ${d.costPayroll ? `<div class="panel"><h2>${icon('wallet', 20)} الرواتب الشهرية - من تطبيق التكاليف (${esc(d.costPayroll.month)}) ${d.costPayroll.live ? '<span class="badge ok">مباشر</span>' : '<span class="badge warn">للعرض فقط</span>'} <span class="badge info">قراءة فقط</span></h2>
      <div class="scroll-x"><table>
        <tr><th>الفرع</th><th>الموظفون</th><th>الرواتب</th><th>السلف</th><th>صافي المستحق</th></tr>
        ${d.costPayroll.by_branch.map(r => `<tr><td><b>فرع ${esc(r.branch)}</b></td><td class="num">${fmtN(r.staff)}</td><td class="num">${money(r.salaries, 'EGP')}</td><td class="num">${money(r.advances, 'EGP')}</td><td class="num">${money(r.net_pay, 'EGP')}</td></tr>`).join('')}
        <tr style="font-weight:700"><td>الإجمالي</td><td class="num">${fmtN(d.costPayroll.employees.length)}</td><td class="num">${money(d.costPayroll.totals.salaries, 'EGP')}</td><td class="num">${money(d.costPayroll.totals.advances, 'EGP')}</td><td class="num">${money(d.costPayroll.totals.net_pay, 'EGP')}</td></tr>
      </table></div>
      <div class="note">صافي المستحق = الراتب + المكافآت - الخصومات - السلف · التأمينات والضرائب غير محسوبة · رواتب الموظفين الفردية في تطبيق تقويم فقط (خصوصية)</div></div></div>` : ''}
      <div class="panel"><h2>الرواتب والحضور لكل فرع<button class="chip csv-btn" style="float:left">تصدير جدول إكسل</button> <span class="badge warn">للعرض فقط</span></h2>
      <div>
        ${d.branches.map(b => {
          const p = d.payroll.find(x => x.branch_id === b.id) || {};
          const a = att7[b.id] || {};
          return `<div style="border:1px solid var(--border);border-radius:var(--fh-r-field);padding:12px 14px;margin-bottom:10px">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px"><b>فرع ${esc(b.name)}</b><span class="badge info">${fmtN(p.headcount)} موظف</span></div>
          <div class="fin-stats">
            <div data-rec-kind="employees" data-rec-branch="${esc(b.name)}" data-rec-title="موظفو ${esc(b.name)}"><div class="note">إجمالي الرواتب الشهرية</div><div class="h-value" style="font-size:var(--fh-fs-20)">${egpMoney((p.total || 0) * (b.currency === 'KWD' ? (d.kpis && d.kpis.egpPerKwd || 160) : 1))}</div></div>
            <div data-rec-kind="attendance" data-rec-branch="${esc(b.name)}" data-rec-from="${toISOd(new Date(Date.now() - 6 * 864e5))}" data-rec-to="${toISOd(new Date())}" data-rec-status="حاضر" data-rec-title="حضور ${esc(b.name)} (7 أيام)"><div class="note">حاضر (7 أيام)</div><div class="h-value" style="font-size:var(--fh-fs-20)">${fmtN(a['حاضر'])}</div></div>
          </div>
          <details class="fin-det"><summary>تفاصيل الحضور</summary>
            <div class="rt-row" data-rec-kind="attendance" data-rec-branch="${esc(b.name)}" data-rec-from="${toISOd(new Date(Date.now() - 6 * 864e5))}" data-rec-to="${toISOd(new Date())}" data-rec-status="متأخر" data-rec-title="متأخر · ${esc(b.name)} (7 أيام)"><span>متأخر</span><span class="num">${fmtN(a['متأخر'])}</span></div>
            <div class="rt-row" data-rec-kind="attendance" data-rec-branch="${esc(b.name)}" data-rec-from="${toISOd(new Date(Date.now() - 6 * 864e5))}" data-rec-to="${toISOd(new Date())}" data-rec-status="غائب" data-rec-title="غائب · ${esc(b.name)} (7 أيام)"><span>غائب</span><span class="num">${fmtN(a['غائب'])}</span></div>
            <div class="rt-row"><span>إجازة</span><span class="num">${fmtN(a['إجازة'])}</span></div>
          </details>
        </div>`;
        }).join('')}
      </div></div>
      <div class="panel"><h2>حضور اليوم لكل فرع (${esc(d.today)})</h2>
      <div class="scroll-x"><table>
        <thead><tr><th>الفرع</th><th>عدد الموظفين</th><th>حاضر اليوم</th><th>متأخر</th><th>غائب</th></tr></thead>
        <tbody>
        ${d.branches.map(b => {
          const emps = d.employees.filter(e => e.branch_name === b.name);
          const att = emps.map(e => d.attToday[e.id]).filter(Boolean);
          return `<tr><td><b>فرع ${esc(b.name)}</b></td><td class="num">${fmtN(emps.length)}</td><td class="num">${fmtN(att.filter(x => x.status === 'حاضر').length)}</td><td class="num">${fmtN(att.filter(x => x.status === 'متأخر').length)}</td><td class="num">${fmtN(att.filter(x => x.status === 'غائب').length)}</td></tr>`;
        }).join('')}
        </tbody>
      </table></div>
      <div class="note">إجماليات فروع فقط - بيانات الموظفين الفردية (الأسماء والرواتب والحضور التفصيلي) في تطبيق تقويم حفاظًا على الخصوصية <span class="badge warn">للعرض فقط حتى ربط تقويم</span></div></div>
      <div class="grid-2">
        ${d.laborBlock ? `<div class="panel"><h2>${icon('wallet', 20)} نسبة العمالة لكل فرع ${d.laborBlock.complete ? '<span class="badge ok">مباشر</span>' : '<span class="badge warn">للعرض فقط</span>'}</h2>${bars(d.laborBlock.by_branch.map(l => ({ label: 'فرع ' + (({ b1: 'فرع ١', b2: 'فرع ٢', b3: 'فرع ٤', 'b4': 'فرع ٣', b5: 'فرع ٥', b6: 'فرع ٦' })[l.branch] || l.branch), value: l.labor_pct != null ? Math.round(l.labor_pct * 1000) / 10 : 0 })), { valFmt: v => fmtN(v) + '٪' })}
        <div class="note">تكلفة العمالة ÷ صافي الإيراد (${PL()}) · التفاصيل بالجدول أعلاه</div></div>` : ''}
        <div class="panel"><h2>${icon('users', 20)} حضور آخر 7 أيام لكل فرع <span class="badge warn">للعرض فقط</span></h2>${bars(d.branches.map(b => { const a = att7[b.id] || {}; return { label: 'فرع ' + b.name, value: a['حاضر'] || 0 }; }), { lblW: 120, valFmt: v => fmtN(v) + ' حضور' })}
        <div class="note">عدد مرات الحضور المسجلة خلال آخر 7 أيام · التفاصيل بالجداول أعلاه</div></div>
      </div>
      <div class="panel"><h2>${icon('users', 20)} سجل تكلفة العمالة الأصلي <span class="badge ok">مباشر من الموارد البشرية</span></h2>
        <div class="note">اضغط على فرع لعرض سجل الحضور الأصلي اللي اتحسبت منه تكلفة العمالة هذا الشهر (أكواد الموظفين وأيام الحضور والغياب والتأخير والإضافي، من غير أسماء ولا رواتب).</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">${[['b1', 'فرع ١'], ['b2', 'فرع ٢'], ['b3', 'فرع ٤'], ['b4', 'فرع ٣']].map(([s, n]) => `<button class="chip" data-hrt="lc-${s}-${cairoMonth()}" data-hrn="${n}">${n}</button>`).join('')}</div></div>`;
      el.querySelectorAll('[data-hrt]').forEach(b => b.addEventListener('click', () => window.FHREC && window.FHREC.openHr(b.dataset.hrt, b.dataset.hrn)));
    },
  },
  quality: {
    title: 'الجودة',
    async render(el) {
      const d = await load('quality');
      const fs = d.foodSafety;
      const fsBadge = fs ? (fs.live ? '<span class="badge ok">مباشر</span>' : '<span class="badge warn">للعرض فقط</span>') : '<span class="badge warn">للعرض فقط</span>';
      el.innerHTML = `
      ${fs ? `<div class="grid-2">
        <div class="panel"><h2>${icon('fish', 20)} استلام السمك (${PL()}) ${fsBadge}</h2>
          <div class="kpi-row">
            <div class="kpi"><div class="k-label">استلامات</div><div class="k-value">${fmtN(fs.receiving.receipts)}</div></div>
            <div class="kpi"><div class="k-label">مرفوضة</div><div class="k-value ${fs.receiving.rejected > 0 ? 'red' : ''}">${fmtN(fs.receiving.rejected)}</div></div>
            <div class="kpi"><div class="k-label">وصلت دافئة</div><div class="k-value ${fs.receiving.warm_arrival > 0 ? 'red' : ''}">${fmtN(fs.receiving.warm_arrival)}</div></div>
            <div class="kpi"><div class="k-label">كجم مرفوضة</div><div class="k-value">${fmtN(fs.receiving.rejected_kg, 1)}</div></div>
          </div>
          <div class="note">حد الاستلام ${fmtN(fs.receiving.arrival_limit_c)}°م · ${esc(fs.demo_note || '')}</div></div>
        <div class="panel"><h2>${icon('clipboard-check', 20)} سلسلة التبريد (${PL()}) ${fsBadge}</h2>
          <div class="kpi-row">
            <div class="kpi"><div class="k-label">قراءات</div><div class="k-value">${fmtN(fs.cold_chain.readings)}</div></div>
            <div class="kpi"><div class="k-label">خارج النطاق</div><div class="k-value ${fs.cold_chain.out_of_range > 0 ? 'red' : ''}">${fmtN(fs.cold_chain.out_of_range)}</div></div>
          </div>
          ${fs.cold_chain.alerts.length ? `<div class="scroll-x"><table><tr><th>الوقت</th><th>الفرع</th><th>الوحدة</th><th>الحرارة</th></tr>
            ${fs.cold_chain.alerts.map(a => `<tr><td class="num">${esc(a.ts.slice(5, 16).replace('T', ' '))}</td><td>${esc(a.branch)}</td><td>${a.unit === 'fridge' ? 'ثلاجة' : 'فريزر'}</td><td class="num" style="color:var(--red);font-weight:700">${fmtN(a.temp_c, 1)}°م</td></tr>`).join('')}
          </table></div>` : '<div class="note">كل القراءات داخل النطاق</div>'}
          <div class="note">${esc(fs.cold_chain.ranges)}</div></div>
      </div>
      <div class="panel"><h2>${icon('package', 20)} تشغيلات الأسماك - الأول صلاحية يُصرف أول (${PL()}) ${fsBadge}</h2>
        ${fs.batches.length ? `<div class="scroll-x"><table>
          <tr><th>التشغيلة</th><th>الصنف</th><th>الفرع</th><th>الاستلام</th><th>الصلاحية</th><th>متبقي (تقديري)</th><th>الحالة</th></tr>
          ${fs.batches.map(b => `<tr><td><b>${esc(b.batch)}</b></td><td>${esc(b.item)}</td><td>${esc(b.branch)}</td><td class="num">${esc(b.received)}</td><td class="num">${b.expiry ? esc(b.expiry) : '—'}</td><td class="num">${fmtN(b.remaining_kg_est, 1)} كجم</td><td>${b.status === 'expired' ? '<span class="badge bad">منتهية</span>' : b.status === 'use_first' ? '<span class="badge warn">يُصرف أولاً</span>' : b.status === 'no_expiry' ? '<span class="badge info">بدون صلاحية</span>' : '<span class="badge ok">سليمة</span>'}</td></tr>`).join('')}
        </table></div>` : '<div class="note">لا توجد تشغيلات مفتوحة</div>'}
      </div>` : `<div class="panel alerts-strip ok-strip">${icon('info', 20)} بيانات سلامة الغذاء (سلسلة التبريد واستلام السمك) تظهر هنا فور وصولها من تطبيق التكاليف <span class="badge warn">للعرض فقط</span></div>`}
      <div class="grid-2">
        <div class="panel"><h2>متوسط تفتيش الجودة لكل فرع</h2>${bars(d.avgByBranch.map(b => ({ label: 'فرع ' + b.name, value: Math.round(b.avg_score) })), { valFmt: v => fmtN(v) + '٪' })}</div>
        <div class="panel"><h2>تقييم العملاء لكل فرع (${PL()})</h2>${bars(d.ratings.map(r => ({ label: 'فرع ' + r.name, value: r.avg_rating })), { valFmt: v => v.toFixed(2) + ' ★' })}
        <h2 style="margin-top:18px">توزيع التقييمات</h2>${bars(d.ratingDist.map(r => ({ label: r.rating + ' ★', value: r.c })), { lblW: 60 })}</div>
      </div>
      <div class="grid-2">
        <div class="panel"><h2>الشكاوى حسب النوع (${PL()})</h2>${bars(d.compByType.map(c => ({ label: c.type, value: c.c })), { lblW: 150 })}
        <h2 style="margin-top:18px">حالة الشكاوى</h2>${d.compByStatus.map(s => `<div class="bar-row"><div class="lbl" style="width:130px">${esc(s.status)}</div>${badge(s.status)}<div class="val">${fmtN(s.c)}</div></div>`).join('')}</div>
        <div class="panel"><h2>آخر تقارير التفتيش</h2>
        <div class="scroll-x"><table>
          <tr><th>التاريخ</th><th>الفرع</th><th>الدرجة</th><th>المفتش</th><th>ملاحظات</th></tr>
          ${d.inspections.slice(0, 12).map(i => `<tr><td class="num">${esc(i.date)}</td><td>فرع ${esc(i.branch)}</td><td class="num" style="color:${i.score >= 85 ? 'var(--green)' : i.score >= 75 ? 'var(--amber)' : 'var(--red)'};font-weight:700">${fmtN(i.score)}٪</td><td>${esc(i.inspector)}</td><td>${esc(i.notes)}</td></tr>`).join('')}
        </table></div></div>
      </div>
      <div class="panel"><h2>الشكاوى الأخيرة<button class="chip csv-btn" style="float:left">تصدير جدول إكسل</button></h2>
      <div class="scroll-x"><table>
        <tr><th>التاريخ</th><th>الفرع</th><th>النوع</th><th>الحالة</th></tr>
        ${d.complaints.slice(0, 20).map(c => `<tr><td class="num">${esc(c.date)}</td><td>فرع ${esc(c.branch)}</td><td>${esc(c.type)}</td><td>${badge(c.status)}</td></tr>`).join('')}
      </table></div></div>`;
    },
  },
  production: {
    title: 'الإنتاج',
    async render(el) {
      const d = await load('production');
      el.innerHTML = `
      <div class="panel"><h2>الإنتاج لكل فرع - ${PL()}<button class="chip csv-btn" style="float:left">تصدير جدول إكسل</button></h2>
      <div class="scroll-x"><table>
        <tr><th>الفرع</th><th>الكمية المنتجة</th><th>المباع</th><th>الهالك</th><th>نسبة الهالك</th><th>نسبة البيع</th></tr>
        ${d.byBranch.map(b => `<tr><td><b>فرع ${esc(b.name)}</b></td><td class="num">${fmtN(b.produced)}</td><td class="num">${fmtN(b.sold)}</td>
        <td class="num" style="color:var(--red)">${fmtN(b.wasted)}</td><td class="num">${(b.wasted / b.produced * 100).toFixed(1)}٪</td>
        <td class="num">${(b.sold / b.produced * 100).toFixed(1)}٪</td></tr>`).join('')}
      </table></div></div>
      <div class="panel"><h2>الإنتاج اليومي ونسبة الهالك</h2>
        ${lineChart(d.dailyWaste.map(x => ({ label: x.d, value: x.produced })))}
      </div>
      <div class="grid-2">
        <div class="panel"><h2>نسبة الهالك لكل فرع <span class="badge warn">للعرض فقط</span></h2>${bars(d.byBranch.map(b => ({ label: 'فرع ' + b.name, value: b.produced ? Math.round(b.wasted / b.produced * 1000) / 10 : 0 })), { valFmt: v => fmtN(v) + '٪' })}
        <div class="note">الهالك ÷ الكمية المنتجة (${PL()}) · التفاصيل بالجدول أعلاه</div></div>
        <div class="panel"><h2>نسبة البيع لكل فرع <span class="badge warn">للعرض فقط</span></h2>${bars(d.byBranch.map(b => ({ label: 'فرع ' + b.name, value: b.produced ? Math.round(b.sold / b.produced * 1000) / 10 : 0 })), { valFmt: v => fmtN(v) + '٪' })}
        <div class="note">المباع ÷ الكمية المنتجة (${PL()})</div></div>
      </div>
      <div class="grid-2">
        <div class="panel"><h2>الإنتاج حسب الصنف (${PL()})</h2>
        <div class="scroll-x"><table>
          <tr><th>الصنف</th><th>القسم</th><th>المنتج</th><th>المباع</th><th>الهالك</th><th>نسبة الهالك</th></tr>
          ${d.byItem.map(i => `<tr><td>${esc(i.name)}</td><td>${esc(i.category || '')}</td><td class="num">${fmtN(i.produced)}</td><td class="num">${fmtN(i.sold)}</td>
          <td class="num" style="color:var(--red)">${fmtN(i.wasted)}</td><td class="num">${(i.wasted / i.produced * 100).toFixed(1)}٪</td></tr>`).join('')}
        </table></div></div>
        <div class="panel"><h2>الأكثر بيعاً حسب الفرع</h2>
        <div class="scroll-x"><table>
          <tr><th>الصنف</th><th>الفرع</th><th>الكمية المباعة</th></tr>
          ${d.topSelling.map(t => `<tr><td>${esc(t.name)}</td><td>فرع ${esc(t.branch)}</td><td class="num">${fmtN(t.sold)}</td></tr>`).join('')}
        </table></div></div>
      </div>`;
    },
  },
  inventory: {
    title: 'المخزون والموردين',
    async render(el) {
      const d = await load('inventory');
      const wh = d.warehouse || { live: false };
      const whPanel = wh.live ? `
      <div class="panel"><h2>المخزن المركزي ${wh.demo ? '<span class="badge warn">بيانات تجريبية</span>' : '<span class="badge live">مباشر</span>'}</h2>
      <div class="grid-2">
        <div><div class="note">قيمة المخزون المركزي</div><div class="h-value">${fmtN(wh.central.total_value)} ج.م</div></div>
        <div><div class="note">تكلفة فرق الجرد هذا الشهر</div><div class="h-value" style="color:${(wh.month.count_variance_cost || 0) > 0 ? 'var(--red)' : 'var(--green)'}">${fmtN(wh.month.count_variance_cost || 0)} ج.م</div></div>
      </div>
      <div class="note">واردات اليوم: ${fmtN(wh.today.receipts_value || 0)} ج.م · صادر اليوم: ${fmtN(wh.today.issues_value || 0)} ج.م · هالك اليوم: ${fmtN(wh.today.waste_value || 0)} ج.م</div>
      ${wh.alerts.length ? `<h2 style="margin-top:14px">تنبيهات المخزن (${fmtN(wh.alerts.length)})</h2>
      <div class="scroll-x"><table>
        <tr><th>النوع</th><th>الخطورة</th><th>التنبيه</th></tr>
        ${wh.alerts.map(a => `<tr><td>${esc({ low: 'منخفض', expired: 'منتهي', expiring: 'قرب الانتهاء', cold: 'سلسلة تبريد', variance: 'فرق جرد', sync: 'مزامنة' }[a.type] || a.type)}</td><td>${badge(a.severity === 'high' ? 'خطر' : 'انتباه')}</td><td>${esc(a.text)}</td></tr>`).join('')}
      </table></div>` : '<div class="note" style="margin-top:10px">لا توجد تنبيهات من المخزن المركزي</div>'}
      <h2 style="margin-top:14px">أصناف المخزن المركزي (${fmtN(wh.central.items.length)})</h2>
      <div class="scroll-x"><table>
        <tr><th>الصنف</th><th>الفئة</th><th>المتاح</th><th>الوحدة</th><th>متوسط التكلفة</th><th>القيمة</th><th>أقرب انتهاء</th></tr>
        ${wh.central.items.map(i => `<tr><td>${esc(i.name)}</td><td>${esc(i.category || '')}</td><td class="num" style="color:${i.low ? 'var(--red)' : 'inherit'};font-weight:${i.low ? '700' : '400'}">${fmtN(i.qty)}</td><td>${esc(i.unit)}</td><td class="num">${fmtN(i.avg_cost)}</td><td class="num">${fmtN(i.value)}</td><td class="num">${i.nearest_expiry ? esc(i.nearest_expiry) + ((i.expired_qty || 0) > 0 ? ' (منتهي: ' + fmtN(i.expired_qty) + ')' : '') : '—'}</td></tr>`).join('')}
      </table></div>
      ${(wh.open_po || []).length ? `<h2 style="margin-top:14px">أوامر شراء مفتوحة (${fmtN(wh.open_po.length)})</h2>
      <div class="scroll-x"><table>
        <tr><th>رقم الأمر</th><th>المورد</th><th>الحالة</th></tr>
        ${wh.open_po.map(p => `<tr><td class="num">${fmtN(p.id)}</td><td>${esc(p.supplier)}</td><td>${badge(p.status === 'open' ? 'مفتوح' : 'توريد جزئي')}</td></tr>`).join('')}
      </table></div>` : ''}
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px"><button class="chip" data-wh="">حركات المستودع الأصلية</button><button class="chip" data-wh="waste">الهالك</button><button class="chip" data-wh="in">الاستلام</button></div>
      </div>` : `
      <div class="panel"><h2>المخزن المركزي <span class="badge warn">غير مربوط</span></h2>
      <div class="note">تطبيق المخزن غير متصل حاليًا - تظهر هنا قيمة المخزون المركزي والتنبيهات وأوامر الشراء فور الربط. أرقام الفروع بالأسفل من تطبيق التكاليف كالمعتاد.</div></div>`;
      el.innerHTML = `
      ${whPanel}
      <div class="panel"><h2>تنبيهات: خامات تحت الحد الأدنى (${fmtN(d.low.length)})</h2>
      ${d.low.length ? `<div class="scroll-x"><table>
        <tr><th>الصنف</th><th>الفرع</th><th>المتاح</th><th>الحد الأدنى</th><th>الوحدة</th></tr>
        ${d.low.map(i => `<tr><td>${esc(i.name_ar)}</td><td>فرع ${esc(i.branch)}</td><td class="num" style="color:var(--red);font-weight:700">${fmtN(i.qty)}</td><td class="num">${fmtN(i.min_qty)}</td><td>${esc(i.unit)}</td></tr>`).join('')}
      </table></div>` : '<div class="note">لا توجد خامات تحت الحد الأدنى</div>'}
      <h2 style="margin-top:16px">منتجات القائمة بمخزون منخفض (${fmtN(d.lowProd.length)})</h2>
      ${d.lowProd.length ? `<div class="scroll-x"><table>
        <tr><th>المنتج</th><th>الفرع</th><th>المتاح</th></tr>
        ${d.lowProd.map(s => `<tr><td>${esc(s.name)}</td><td>فرع ${esc(s.branch)}</td><td class="num" style="color:var(--red);font-weight:700">${fmtN(s.stock)}</td></tr>`).join('')}
      </table></div>` : '<div class="note">كل المنتجات متوفرة</div>'}
      </div>
      <div class="grid-2">
        <div class="panel"><h2>قيمة المخزون لكل فرع</h2>${bars(d.value.map(v => ({ label: 'فرع ' + v.branch, value: v.total })), { valFmt: v => fmtN(v, v < 1000 ? 1 : 0) })}
        <div class="note">بعملة كل فرع (ج.م / د.ك)</div>
        <h2 style="margin-top:16px">الخامات حسب الفئة</h2>${bars(d.byCat.map(c => ({ label: c.category + (c.low ? ` (${fmtN(c.low)} منخفض)` : ''), value: c.items })), { lblW: 170 })}</div>
        <div class="panel"><h2>الموردون</h2>
        <div class="scroll-x"><table>
          <tr><th>المورد</th><th>الفئة</th><th>الدولة</th><th>التليفون</th><th>التقييم</th></tr>
          ${d.suppliers.map(s => `<tr><td>${esc(s.name_ar)}</td><td>${esc(s.category)}</td><td>${s.country === 'KW' ? 'الكويت' : 'مصر'}</td><td class="num">${esc(s.phone)}</td><td class="num">${s.rating.toFixed(1)} ★</td></tr>`).join('')}
        </table></div></div>
      </div>
      <div class="grid-2">
        <div class="panel"><h2>أوامر الشراء</h2>
        <div class="scroll-x"><table>
          <tr><th>التاريخ</th><th>المورد</th><th>الفرع</th><th>القيمة</th><th>الحالة</th></tr>
          ${d.po.map(p => `<tr><td class="num">${esc(p.date)}</td><td>${esc(p.supplier)}</td><td>فرع ${esc(p.branch)}</td><td class="num">${money(p.total, p.currency)}</td><td>${badge(p.status)}</td></tr>`).join('')}
        </table></div></div>
        <div class="panel"><h2>التحويلات بين الفروع</h2>
        <div class="scroll-x"><table>
          <tr><th>التاريخ</th><th>الصنف</th><th>الكمية</th><th>من</th><th>إلى</th><th>الحالة</th></tr>
          ${d.transfers.map(t => `<tr><td class="num">${esc(t.date)}</td><td>${esc(t.item_name)}</td><td class="num">${fmtN(t.qty)} ${esc(t.unit)}</td><td>فرع ${esc(t.from_branch)}</td><td>فرع ${esc(t.to_branch)}</td><td>${badge(t.status)}</td></tr>`).join('')}
        </table></div></div>
      </div>
      <div class="panel"><h2>كل الخامات</h2>
      <div class="scroll-x"><table>
        <tr><th>الصنف</th><th>الفئة</th><th>الفرع</th><th>المتاح</th><th>الحد الأدنى</th><th>تكلفة الوحدة</th><th>الحالة</th></tr>
        ${d.items.map(i => `<tr><td>${esc(i.name_ar)}</td><td>${esc(i.category)}</td><td>فرع ${esc(i.branch)}</td><td class="num">${fmtN(i.qty)} ${esc(i.unit)}</td><td class="num">${fmtN(i.min_qty)}</td><td class="num">${money(i.unit_cost, i.currency, i.currency === 'KWD' ? 2 : 0)}</td><td>${i.qty < i.min_qty ? badge('منخفض') : badge('متوفر')}</td></tr>`).join('')}
      </table></div></div>`;
      el.querySelectorAll("[data-wh]").forEach(b => b.addEventListener("click", () => window.FHREC && window.FHREC.openWh(b.dataset.wh)));
    },
  },
  menu: {
    title: 'قائمة الطعام والأسعار',
    async render(el) {
      const d = await load('menu');
      let me = null; try { me = await load('menu-engineering'); } catch (e) {}
      el.innerHTML = `
      ${me && me.items && me.items.length ? `<div class="panel"><h2>${icon('chart-bar', 20)} هندسة المنيو - آخر ${me.days || 30} يوم <span class="badge warn">بيانات للعرض فقط</span></h2>
      <div class="note" style="margin-bottom:10px">تصنيف الأصناف حسب الشهرة (عدد الطلبات مقابل المتوسط) والهامش (السعر ناقص التكلفة مقابل متوسط المنيو) - منهجية هندسة المنيو</div>
      <div class="quad-grid">${[['نجمة', 'الأعلى طلباً وهامشاً - ابرزها في المنيو', 'ok'], ['حصان', 'مطلوبة بهامش ضعيف - راجع التكلفة أو السعر', 'info'], ['لغز', 'هامشها عالي ومبيعاتها ضعيفة - سوّقها', 'warn'], ['كلب', 'ضعيفة في الاتنين - فكّر تشيلها', 'bad']].map(([q0, rec, cls]) => { const list = (me.quadrants[q0] || []).sort((x, y) => y.rev - x.rev); const shown = list.slice(0, 3); return `<div class="panel quad-cell"><h2><span class="badge ${cls}">${q0}</span><span class="note">${fmtN(list.length)} صنف</span></h2><div class="note" style="margin:-4px 0 8px">${rec}</div>${shown.map(it => `<div class="quad-item"><span>${esc(it.name)}</span><span class="num">${fmtN(it.margin)} ج.م${it.trend != null ? ` <i class="tr">${it.trend >= 0 ? '▲' : '▼'}${Math.round(Math.abs(it.trend) * 100)}٪</i>` : ''}</span></div>`).join('')}${list.length > 3 ? `<button class="quad-more" data-q="${q0}">عرض الكل (${fmtN(list.length - 3)})</button><div class="quad-rest" data-q="${q0}" style="display:none">${list.slice(3).map(it => `<div class="quad-item"><span>${esc(it.name)}</span><span class="num">${fmtN(it.margin)} ج.م${it.trend != null ? ` <i class="tr">${it.trend >= 0 ? '▲' : '▼'}${Math.round(Math.abs(it.trend) * 100)}٪</i>` : ''}</span></div>`).join('')}</div>` : ''}</div>`; }).join('')}</div>
      <div class="note" style="margin-top:8px">المصدر: أصناف مباعة فعلاً في آخر ${me.days || 30} يوم من تطبيق الكاشير (الأصناف بدون تكلفة موثقة مستبعدة)</div></div>` : ''}
      ${d.menuFeed ? `<div class="panel"><h2>${icon('fish', 20)} المنيو الرئيسي - من الكاشير (المصدر الوحيد) ${d.menuFeed.live ? '<span class="badge ok">مباشر</span>' : '<span class="badge warn">للعرض فقط</span>'} <span class="badge info">قراءة فقط</span> <a class="chip csv-btn" style="float:left" href="/api/menu/recipe-template">تحميل قالب الوصفات (إكسل)</a></h2>
      <div class="note" style="margin-bottom:12px">الإصدار ${esc(String(d.menuFeed.menu_version))} · آخر تحديث ${esc(String(d.menuFeed.updated_at || '').slice(0, 16).replace('T', ' '))} · ${fmtN(d.menuFeed.items_active)} نشط من ${fmtN(d.menuFeed.items_total)}${d.menuFeed.unmapped ? ` · <span style="color:var(--red)">${fmtN(d.menuFeed.unmapped)} غير مربوط</span>` : ''}${d.menuFeed.no_recipe ? ` · <span style="color:var(--amber)">${fmtN(d.menuFeed.no_recipe)} بدون وصفة</span>` : ''} · تعديل الأسعار من الكاشير · القالب يُملأ ويُستورد في تطبيق التكاليف (معاينة أولاً، لا حفظ تلقائي)</div>
      <input type="text" class="search-inp" id="mf-search" placeholder="ابحث في المنيو…" style="margin-bottom:12px;margin-left:8px">
      <select id="mf-cat" style="background:var(--panel2);color:var(--text);border:1px solid var(--line);border-radius:var(--fh-r-btn);padding:6px 10px;font-family:inherit;margin-bottom:12px">
        <option value="">كل الأقسام</option>${[...new Set(d.menuFeed.items.map(it => it.category || ''))].sort().map(c => `<option value="${esc(c)}">${esc(c || 'بدون قسم')}</option>`).join('')}</select>
      <div class="scroll-x"><table id="mf-table">
        <tr><th>الصنف</th><th>القسم</th><th>الأسعار حسب الفرع</th><th>الحالة</th></tr>
        ${d.menuFeed.items.map(it => { const pr = it.prices || {}; const entries = Object.entries(pr); const ar = { b1: 'فرع ١', b2: 'فرع ٢', b3: 'فرع ٤', 'b4': 'فرع ٣', all: 'كل الفروع' }; const priceTxt = entries.length ? entries.map(([k, v]) => `${ar[k] || k}: ${fmtN(v)}`).join(' · ') : '—'; const st = it.status === 'ok' ? '<span class="badge ok">نشط</span>' : it.status === 'inactive' ? '<span class="badge warn">غير نشط</span>' : it.status === 'no_recipe' ? '<span class="badge warn">بدون وصفة</span>' : '<span class="badge warn">غير مربوط</span>'; return `<tr data-cat="${esc(it.category || '')}"><td><b>${esc(it.name)}</b></td><td>${esc(it.category || '')}</td><td class="num">${priceTxt}</td><td>${st}</td></tr>`; }).join('')}
      </table></div></div>` : ''}
      ${!d.menuFeed ? `<div class="panel"><h2>قوائم الفروع (تعديل السعر أو التكلفة أو الإتاحة يحدّث تطبيق العملاء فوراً) <span class="badge warn">نسخة محلية مؤقتة</span><button class="chip csv-btn" style="float:left">تصدير جدول إكسل</button></h2>
      <select class="branch-sel" style="background:var(--panel2);color:var(--text);border:1px solid var(--line);border-radius:var(--fh-r-btn);padding:6px 10px;font-family:inherit;margin-bottom:12px">
        <option value="">كل الفروع</option>${d.branches.map(b => `<option value="${b.id}">فرع ${esc(b.name)}</option>`).join('')}</select>
      <input type="text" class="search-inp" id="menu-search" placeholder="ابحث عن صنف…" style="margin-bottom:12px;margin-right:8px">
      <div class="scroll-x"><table class="menu-edit">
        <tr><th>الصنف</th><th>الفرع</th><th>القسم</th><th>السعر</th><th>التكلفة</th><th>الهامش</th><th>متاح</th><th></th></tr>
        ${d.products.map(p => `
        <tr data-id="${p.id}" data-branch="${p.branch_id}">
          <td>${esc(p.name)}</td>
          <td>فرع ${esc(p.branch_name)}</td>
          <td>${esc(p.category || '')}</td>
          <td><input type="number" step="0.25" class="f-price" aria-label="${esc(p.name)} - السعر" value="${p.price}"> ${curLbl(p.currency)}</td>
          <td><input type="number" step="1" class="f-cost" aria-label="${esc(p.name)} - التكلفة" value="${p.cost}"></td>
          <td class="num">${p.price ? Math.round((p.price - p.cost) / p.price * 100) : 0}٪</td>
          <td><input type="checkbox" class="f-active" ${p.active ? 'checked' : ''}></td>
          <td><button class="btn-save btn-prod-save">حفظ</button><span class="save-msg"></span></td>
        </tr>`).join('')}
      </table></div></div>` : ''}
      <div class="panel"><h2>العروض النشطة (${fmtN(d.offers.length)})</h2>
      <div class="scroll-x"><table>
        <tr><th>الصنف</th><th>الفرع</th><th>سعر العرض</th><th>العرض</th><th>القنوات</th></tr>
        ${d.offers.map(o => `<tr><td>${esc(o.product_name)}</td><td>فرع ${esc(o.branch_name)}</td><td class="num">${money(o.price, o.currency)}</td><td>${esc(o.label || '')}</td><td>${esc(String(o.channels || '').split(',').map(c => ({ delivery: 'توصيل', pickup: 'استلام', dinein: 'صالة', all: 'الكل' }[c.trim()] || c.trim())).join('، '))}</td></tr>`).join('')}
      </table></div></div>`;
    },
  },
};
// ===== التحليلات v2: رسوم SVG مخصصة بهوية نور البحر (الأرقام من سجل طلبات التطبيق - طلبات مُسلّمة) =====
const FHBN = () => (window.FHBranch && FHBranch.get() ? FHBranch.names[FHBranch.get()] : '');
const ANA = { branch: FHBN(), cmp: true, heat: 'orders' };
if (window.FHBranch) FHBranch.onChange(() => { ANA.branch = FHBN(); if (typeof currentTab !== 'undefined') renderTab(currentTab, false); });
// شريحة الفرع في الترويسة: نفس فلتر fh_branch المشترك — الاختيار بيتكتب في كوكي والسيرفر بيطبقه
(function () {
  const sel = document.getElementById('brSel');
  if (!sel || !window.FHBranch) return;
  const paint = () => {
    sel.innerHTML = '<option value="">كل الفروع</option>' + FHBranch.order.map(k => '<option value="' + k + '">فرع ' + FHBranch.label(k) + '</option>').join('');
    sel.value = FHBranch.get() || '';
  };
  paint();
  sel.addEventListener('change', () => { FHBranch.set(sel.value); });
  FHBranch.onChange(() => { sel.value = FHBranch.get() || ''; });
})();
const WEEKDAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const anaChg = (c, p) => (p > 0 ? (c - p) / p * 100 : null);
function anaBadge(pct, ok, invert) {
  if (pct == null || !ok) return '';
  if (Math.abs(pct) < 0.5) return '<span class="ana-chg flat">ثابت</span>';
  const up = pct > 0, good = invert ? !up : up;
  return `<span class="ana-chg ${good ? 'good' : 'bad'}">${up ? '▲' : '▼'} ${fmtN(Math.abs(pct), 1)}٪</span>`;
}
const hrLbl = (h) => (h % 12 || 12) + (h < 12 ? ' ص' : ' م');
function anaSummary(d) {
  const c = d.cur, p = d.prev, S = d.daily.filter(s => s.orders > 0);
  const scope = ANA.branch ? 'فرع ' + ANA.branch : 'كل الفروع';
  let t = `${scope}: بِعتوا ${egpMoney(c.revenue)} في ${fmtN(c.orders)} طلب (متوسط الطلب ${egpMoney(c.avg)}).`;
  if (d.prevOk && p.revenue > 0) { const g = anaChg(c.revenue, p.revenue); t += ` ${g >= 0 ? 'أعلى' : 'أقل'} من الفترة اللي قبلها بـ ${fmtN(Math.abs(g), 1)}٪.`; }
  else t += ' مفيش مقارنة موثوقة لأن سجل الطلبات مش مغطّي الفترة السابقة كلها.';
  if (S.length > 1) { const best = [...S].sort((a, b) => b.revenue - a.revenue)[0]; t += ` أحسن يوم ${arDate(best.d)}.`; }
  if (c.cancelPct >= 8) t += ` انتبه: نسبة الإلغاء ${fmtN(c.cancelPct, 1)}٪.`;
  return t;
}
const heatColor = (t) => { const a = [30, 156, 104], b = [242, 200, 76], k = Math.min(1, Math.max(0, t)); const m = a.map((v, i) => Math.round(v + (b[i] - v) * k)); return `rgba(${m[0]},${m[1]},${m[2]},${(.14 + .86 * k).toFixed(2)})`; };
TABS.analytics = {
  title: 'التحليلات',
  async render(el) {
    if (PKEY === 'today' || PKEY === 'yesterday') { PKEY = '7d'; localStorage.setItem('fh_pkey', PKEY); const pb = document.querySelector('.period-bar'); if (pb) pb.querySelectorAll('.p-pill').forEach(x => x.classList.toggle('on', x.dataset.p === PKEY)); }
    const r = periodRange();
    const qs = new URLSearchParams({ from: r.from, to: r.to, branch: ANA.branch });
    const [res, tg, st] = await Promise.all([fetch('/api/analytics?' + qs), fetch('/api/targets').then(x => x.ok ? x.json() : null).catch(() => null), fetch('/api/settings').then(x => x.ok ? x.json() : null).catch(() => null)]);
    const setNum = (k, dflt) => (st && st.settings && st.settings[k] && Number.isFinite(Number(st.settings[k].value)) ? Number(st.settings[k].value) : dflt);
    const warnBand = setNum('target_warn_band_pct', 3);   // هامش التحذير حول الهدف (نقاط مئوية) — إعداد في الداتابيز
    const chartMax = setNum('chart_max_factor', 1.6);      // أقصى مدى للرسم مقارنة بالهدف — إعداد في الداتابيز
    if (res.status === 401) { location.href = '/login.html'; throw new Error('auth'); }
    if (!res.ok) {   // v3.68: نفس القاعدة — كود السيرفر وكلامه بيوصلوا للشاشة
      let detail = '';
      try { const j = await res.clone().json(); detail = (j && (j.error || j.message)) || ''; } catch (e2) { /* رد مش JSON */ }
      throw new Error('http ' + res.status + (detail ? ' — ' + detail : ''));
    }
    const d = await res.json();
    d.prevOk = !!d.dataFrom && d.prevRange.from >= d.dataFrom;
    window._ana = d;
    const c = d.cur, p = d.prev, scoped = d.branches.length === 1, bc = d.byBranch;
    const foodTarget = tg && tg.live && tg.global && tg.global.food_cost_pct ? tg.global.food_cost_pct * 100 : null;
    const today = d.today || new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date()); // يوم القاهرة من السيرفر
    const chips = scoped ? '' : `<div class="ana-chips">${['', ...d.branches].map(b => `<button class="chip ${ANA.branch === b ? 'on' : ''}" data-br="${esc(b)}">${b ? esc(b) : 'كل الفروع'}</button>`).join('')}</div>`;
    // KPI cards with sparklines / rings
    const sv = (k) => d.daily.map(x => k === 'avg' ? (x.orders ? x.revenue / x.orders : 0) : x[k]);
    const kp = (label, val, pct, inv, sub, viz) => `<div class="kpi"><div class="k-label">${label}</div><div class="k-value">${val}</div><div class="k-sub">${anaBadge(pct, d.prevOk, inv)}${sub ? ' <span>' + sub + '</span>' : ''}</div>${viz ? `<div class="ana-viz">${viz}</div>` : ''}</div>`;
    const cancelCol = c.cancelPct >= 10 ? '#e05b5b' : c.cancelPct >= 7 ? '#E8B429' : '#5bc98a';
    // notes
    const priced = d.topItems.filter(x => x.pricedQty > 0 && x.revenue > 0).map(x => ({ ...x, mp: (x.revenue - x.cost) / x.revenue * 100, profit: x.revenue - x.cost, unit: (x.revenue - x.cost) / x.pricedQty }));
    const unpriced = d.topItems.filter(x => !(x.pricedQty > 0));
    const byProfit = [...priced].sort((a, b) => b.profit - a.profit);
    const lowM = [...priced].filter(x => x.qty >= 20).sort((a, b) => a.mp - b.mp).slice(0, 4);
    const notes = [];
    const act = d.daily.filter(x => x.orders > 0 && x.d !== today);
    if (act.length >= 5) {
      const m = act.reduce((t, x) => t + x.revenue, 0) / act.length, sd = Math.sqrt(act.reduce((t, x) => t + (x.revenue - m) ** 2, 0) / act.length) || 1;
      act.forEach(x => { const z = (x.revenue - m) / sd; if (z <= -1.6) notes.push({ sev: 'bad', t: `مبيعات ${arDate(x.d)} (${egpMoney(x.revenue)}) أقل من المعتاد بـ ${fmtN((1 - x.revenue / m) * 100, 0)}٪ عن متوسط الفترة.` }); else if (z >= 1.6) notes.push({ sev: 'ok', t: `مبيعات ${arDate(x.d)} (${egpMoney(x.revenue)}) أعلى من المعتاد بـ ${fmtN((x.revenue / m - 1) * 100, 0)}٪.` }); });
    }
    if (d.prevOk) bc.forEach(b => { const g = anaChg(b.revenue, b.prevRevenue); if (g != null && g <= -10) notes.push({ sev: 'bad', t: `فرع ${b.name} نازل ${fmtN(Math.abs(g), 0)}٪ عن الفترة السابقة.` }); });
    bc.forEach(b => { if (b.cancelPct >= 10) notes.push({ sev: 'bad', t: `نسبة الإلغاء في فرع ${b.name} ${fmtN(b.cancelPct, 1)}٪، أعلى من 10٪.` }); });
    if (foodTarget) bc.forEach(b => { const fc = b.revenue ? b.cost / b.revenue * 100 : 0; if (fc > foodTarget + warnBand) notes.push({ sev: 'warn', t: `تكلفة الأكل في فرع ${b.name} ${fmtN(fc, 1)}٪ وهدفك ${fmtN(foodTarget, 0)}٪.` }); });
    lowM.filter(x => x.mp < 55).forEach(x => notes.push({ sev: 'warn', t: `صنف ${x.name} هامشه ${fmtN(x.mp, 0)}٪ فقط، راجع سعره أو تكلفته.` }));
    const sevL = { bad: 'خطر', warn: 'انتباه', ok: 'إيجابي' };
    const notesPanel = `<div class="panel"><h2>${icon('bell', 20)} ملاحظات غير معتادة <span class="badge ${notes.some(n => n.sev === 'bad') ? 'bad' : 'ok'}">${fmtN(notes.length)}</span></h2>
      ${notes.length ? notes.slice(0, 8).map(n => `<div class="exc-row"><span class="badge ${n.sev}">${sevL[n.sev]}</span><span class="exc-text">${esc(n.t)}</span></div>`).join('') : '<div class="note">مفيش حاجة خارجة عن المعتاد في الفترة دي.</div>'}
      <div class="ana-note">الكشف تلقائي: يوم بعيد عن المتوسط، فرع نازل 10٪ فأكتر، إلغاء فوق 10٪، تكلفة أكل فوق الهدف، أو هامش صنف ضعيف. اقتراحي بس.</div></div>`;
    const fc = (() => { const done = d.daily.filter(x => x.d < today && x.orders > 0).slice(-7); if (done.length < 3 || d.range.to !== today) return ''; const avg = done.reduce((t, x) => t + x.revenue, 0) / done.length, dt = new Date(today + 'T00:00:00'), left = new Date(dt.getFullYear(), dt.getMonth() + 1, 0).getDate() - dt.getDate(); return `<div class="panel ana-fc"><div><div class="k-label">توقع تقريبي لآخر الشهر <span class="badge warn">تقدير</span></div><div class="ana-big">${egpMoney(avg * left)}</div></div><div class="ana-note" style="margin:0">لو المبيعات فضلت زي متوسط آخر ${fmtN(done.length)} أيام كاملة (${egpMoney(avg)}/يوم) في الـ ${fmtN(left)} يوم الباقيين. تقدير حسابي مش وعد.</div></div>`; })();
    // bridge
    const br = d.bridge, bal = br.total - (br.gross - br.discount + br.fee + br.pack);
    const wf = ANC.waterfall([{ label: 'إجمالي الأصناف قبل الخصم', v: br.gross, total: true }, { label: 'خصومات وكوبونات', v: -br.discount }, { label: 'رسوم توصيل', v: br.fee }, { label: 'تغليف', v: br.pack }, ...(Math.abs(bal) > 1 ? [{ label: 'فروق وتسويات في السجل', v: bal }] : []), { label: 'الإيراد', v: br.total, total: true }, { label: 'تكلفة الأصناف', v: -br.cost }, { label: 'مجمل الربح', v: br.total - br.cost, total: true }], (v) => egpMoney(v));
    // branches: donut + small multiples + bullet
    const donutItems = bc.map((b, i) => ({ value: b.revenue, color: ANC.COLORS[i % ANC.COLORS.length], b }));
    const btot = bc.reduce((t, b) => t + b.revenue, 0) || 1;
    const branchPanel = scoped ? '' : `<div class="panel"><h2>${icon('trophy', 20)} الفروع: النصيب والاتجاه</h2>
      <div class="ana-bwrap">${ANC.donut(donutItems, { top: egpMoney(btot), sub: 'إجمالي الفروع' })}
      <div class="ana-bl-list">${bc.map((b, i) => { const g = anaChg(b.revenue, b.prevRevenue); return `<div class="ana-bm ${ANA.branch === b.name ? 'sel' : ''}" data-br="${esc(b.name)}" data-i="${i}" role="button" tabindex="0"><i class="dot" style="background:${ANC.COLORS[i % ANC.COLORS.length]}"></i><div class="bm-n"><b>${esc(b.name)}</b><small>${egpMoney(b.revenue)} · ${fmtN(b.share, 1)}٪</small></div><div class="bm-s">${ANC.spark(d.branchDaily[b.name] || [], ANC.COLORS[i % ANC.COLORS.length])}${anaBadge(g, d.prevOk)}</div></div>`; }).join('')}</div></div>
      <div class="ana-note">اضغط على جزء من الدونات أو على فرع عشان تشوف تفاصيله، وضغطة تانية بتفلتر الشاشة عليه. الخط الصغير هو اتجاه إيراد الفرع يوم بيوم.</div></div>`;
    const bulletPanel = foodTarget ? `<div class="panel"><h2>${icon('scale', 20)} تكلفة الأكل مقابل هدفك <span class="badge ok">الهدف من تطبيق التكاليف</span></h2>
      ${bc.map(b => { const v = b.revenue ? b.cost / b.revenue * 100 : 0, col = v <= foodTarget ? '#5bc98a' : v <= foodTarget + warnBand ? '#E8B429' : '#e05b5b'; return `<div class="ana-bu"><div class="bu-h"><b>${esc(b.name)}</b><span style="color:${col}">${fmtN(v, 1)}٪</span></div>${ANC.bullet(v, foodTarget, Math.max(foodTarget * chartMax, v * 1.1), col)}</div>`; }).join('')}
      <div class="ana-note">العلامة البيضاء هي الهدف (${fmtN(foodTarget, 0)}٪). الأخضر داخل الهدف، الأصفر قريب، الأحمر فوق الهدف.</div></div>` : '';
    // heat (hour x weekday), averaged per day occurrence
    const days = {}; d.byWeekday.forEach(x => days[x.w] = x.days || 1);
    const cell = {}; let hmax = 0; d.heat.forEach(x => { const v = (ANA.heat === 'revenue' ? x.r : x.n) / (days[x.w] || 1); cell[x.w + '_' + x.h] = v; hmax = Math.max(hmax, v); });
    const hrs = d.byHour.map(x => x.h);
    const top3 = Object.entries(cell).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => { const [w, h] = k.split('_'); return `${WEEKDAYS[w]} ${hrLbl(+h)}`; });
    const heatPanel = `<div class="panel"><h2>${icon('layout-dashboard', 20)} خريطة الذروة: الساعة × اليوم</h2>
      <div class="ana-seg"><button class="chip ${ANA.heat === 'orders' ? 'on' : ''}" data-heat="orders">الطلبات</button><button class="chip ${ANA.heat === 'revenue' ? 'on' : ''}" data-heat="revenue">الإيراد</button></div>
      <div class="ana-hm"><div class="hm-h"><span></span>${WEEKDAYS.map(w => `<span>${w.replace('ال', '').slice(0, 4)}</span>`).join('')}</div>
      ${hrs.map(h => `<div class="hm-r"><span class="hm-l">${hrLbl(h)}</span>${WEEKDAYS.map((w, wi) => { const v = cell[wi + '_' + h] || 0; return `<button class="ana-hc" data-w="${wi}" data-h="${h}" style="background:${v ? heatColor(v / (hmax || 1)) : 'transparent'}" aria-label="${w} ${hrLbl(h)}">${v ? (ANA.heat === 'revenue' ? fmtN(v / 1000, 1) + 'k' : fmtN(v, 1)) : ''}</button>`; }).join('')}</div>`).join('')}</div>
      <div class="ana-scale"><span>أقل</span><i></i><span>أكتر</span></div>
      <div class="ana-detail" id="ana-heat-d">اضغط على أي خانة عشان تشوف التفاصيل.</div>
      <div class="ana-note">الأرقام متوسط ${ANA.heat === 'revenue' ? 'الإيراد' : 'الطلبات'} لكل يوم من نفس النوع في الفترة (يعني بنقسم على عدد مرات الأسبوع، عشان المقارنة تبقى عادلة). أقوى الأوقات: ${esc(top3.join('، '))}.</div></div>`;
    // hour columns + weekday columns
    const maxH = Math.max(1, ...d.byHour.map(x => x.orders)), peak = [...d.byHour].sort((a, b) => b.orders - a.orders).slice(0, 3);
    const hoursPanel = `<div class="panel"><h2>${icon('bell', 20)} أكتر ساعات فيها طلبات</h2>
      <div class="ana-cols" id="ana-hours">${d.byHour.map(x => `<button class="ana-col ${peak.some(q => q.h === x.h) ? 'peak' : ''}" data-h="${x.h}"><b>${peak.some(q => q.h === x.h) ? fmtN(x.orders) : ''}</b><i style="height:${Math.max(6, x.orders / maxH * 100)}%"></i><span>${hrLbl(x.h)}</span></button>`).join('')}</div>
      <div class="ana-detail" id="ana-hour">اضغط على عمود عشان تشوف الطلبات والإيراد في الساعة دي.</div>
      <div class="ana-note">ذروة الطلبات: ${peak.map(q => hrLbl(q.h)).join('، ')}. الأعمدة الذهبية هي الأعلى.</div></div>`;
    const wdAvg = d.byWeekday.map(x => ({ w: x.w, avg: x.days ? x.revenue / x.days : 0, days: x.days })), maxW = Math.max(1, ...wdAvg.map(x => x.avg));
    const bestW = [...wdAvg].sort((a, b) => b.avg - a.avg)[0], worstW = [...wdAvg].sort((a, b) => a.avg - b.avg)[0];
    const wdPanel = `<div class="panel"><h2>${icon('layout-dashboard', 20)} متوسط الإيراد حسب يوم الأسبوع</h2>
      <div class="ana-cols wd">${wdAvg.map(x => `<button class="ana-col ${bestW && x.w === bestW.w ? 'peak' : ''}" data-wd="${x.w}"><b>${fmtN(x.avg / 1000, 0)}k</b><i style="height:${Math.max(6, x.avg / maxW * 100)}%"></i><span>${WEEKDAYS[x.w].replace('ال', '')}</span></button>`).join('')}</div>
      <div class="ana-detail" id="ana-wd">اضغط على يوم عشان تشوف التفاصيل.</div>
      <div class="ana-note">${bestW && worstW && bestW.w !== worstW.w ? `أحسن يوم ${WEEKDAYS[bestW.w]} وأضعفهم ${WEEKDAYS[worstW.w]} (متوسط كل يوم فعلي).` : ''}</div></div>`;
    // menu engineering quadrant
    const qpts = [...priced].sort((a, b) => b.qty - a.qty).slice(0, 40);
    const med = (arr) => { const s = [...arr].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };
    const mq = med(qpts.map(x => x.qty)), mu = med(qpts.map(x => x.unit));
    const quad = (x) => x.qty >= mq ? (x.unit >= mu ? 'star' : 'horse') : (x.unit >= mu ? 'puzzle' : 'dog');
    const QN = { star: 'نجم', horse: 'حصان عمل', puzzle: 'لغز', dog: 'ضعيف' };
    const scat = qpts.length >= 6 ? ANC.scatter(qpts.map(x => ({ x: x.qty, y: x.unit, r: 6 + Math.min(6, x.profit / (byProfit[0].profit || 1) * 8), q: quad(x) })), { xl: 'الكمية المباعة', yf: v => fmtN(v) }) : '';
    const itemsPanel = `<div class="panel"><h2>${icon('utensils', 20)} هندسة المنيو: أي صنف يستاهل؟</h2>
      ${scat ? `<div class="ana-quad" id="ana-quad">${scat}</div><div class="ana-legend q"><span><i class="qd star"></i>نجم: بيتباع كتير وربحه عالي</span><span><i class="qd horse"></i>حصان عمل: بيتباع كتير بربح قليل</span><span><i class="qd puzzle"></i>لغز: ربحه عالي ومبيعه قليل</span><span><i class="qd dog"></i>ضعيف: قليل في الاتنين</span></div>
      <div class="ana-detail" id="ana-q">اضغط على أي نقطة عشان تعرف الصنف.</div>` : ''}
      <div class="ana-h3">الأكتر ربحًا (إيراد - تكلفة)</div>${byProfit.slice(0, 5).map(x => `<div class="ana-brow" data-item="${esc(x.name)}" role="button" tabindex="0"><div class="ana-bl"><b>${esc(x.name)}</b></div><div class="ana-bar"><i style="width:${Math.max(2, x.profit / (byProfit[0].profit || 1) * 100)}%"></i></div><div class="ana-bv">${egpMoney(x.profit)} · هامش ${fmtN(x.mp, 0)}٪ · ${fmtN(x.qty)} قطعة</div></div>`).join('')}
      <div class="ana-note">المحور الأفقي الكمية، والرأسي الربح للقطعة الواحدة (سعر - تكلفة)، وحجم النقطة إجمالي الربح، والخطوط الوسيطة بتقسم الأصناف لأربع مجموعات. ${unpriced.length ? `${fmtN(unpriced.length)} صنف بيتباع بالوزن بدون سعر ثابت (زي ${esc(unpriced.slice(0, 3).map(x => x.name).join('، '))}) فمش داخلين هنا.` : ''}</div></div>`;
    const payAr = { cash: 'كاش', instapay: 'إنستاباي', vcash: 'فودافون كاش' }, payTot = d.pay.reduce((t, x) => t + x.n, 0) || 1;
    const payPanel = `<div class="panel"><h2>${icon('banknote', 20)} طرق الدفع</h2><div class="ana-stack">${d.pay.map((x, i) => `<button class="seg" data-pay="${esc(x.p)}" style="flex:${x.n};background:${ANC.COLORS[i % ANC.COLORS.length]}" aria-label="${esc(payAr[x.p] || x.p)}">${fmtN(x.n / payTot * 100, 0)}٪</button>`).join('')}</div>
      <div class="ana-legend q">${d.pay.map((x, i) => `<span><i class="qd" style="background:${ANC.COLORS[i % ANC.COLORS.length]}"></i>${esc(payAr[x.p] || x.p)}: ${fmtN(x.n)} طلب</span>`).join('')}</div></div>`;
    const shareRow = `<div class="ana-actions"><button class="chip" id="ana-copy">${icon('message-circle', 14)} نسخ ملخص للواتساب</button><button class="chip" id="ana-print">${icon('note', 14)} طباعة / حفظ كملف</button></div>`;
    el.innerHTML = `
    ${shareRow}
    <div class="ana-src"><span class="badge ok">حقيقي</span> من سجل طلبات التطبيق (الطلبات المُسلّمة فقط). فترة المقارنة: ${arDate(d.prevRange.from)} إلى ${arDate(d.prevRange.to)}${d.prevOk ? '' : ` · <b>السجل يبدأ من ${arDate(d.dataFrom)} فالمقارنة غير مكتملة وتم إخفاؤها</b>`}</div>
    ${chips}
    <div class="panel ana-top">
      <div class="at-h"><div><div class="k-label">إيراد ${esc(periodLabel())}${ANA.branch ? ' · ' + esc(ANA.branch) : ''}</div><div class="at-v">${egpMoney(c.revenue)}</div></div><div class="at-d">${anaBadge(anaChg(c.revenue, p.revenue), d.prevOk)}${ANC.spark(sv('revenue'))}</div></div>
      <p class="at-s" id="ana-sum-t">${esc(anaSummary(d))}</p>
      <div class="ana-tgl-row"><span class="ana-ttl">الإيراد يوم بيوم</span><label class="ana-tgl"><input type="checkbox" id="ana-cmp" ${ANA.cmp ? 'checked' : ''} ${d.prevOk ? '' : 'disabled'}> قارن بالفترة السابقة</label></div>
      <div id="ana-line">${ANC.hero(d, ANA.cmp && d.prevOk, null)}</div>
      <div class="ana-legend"><span><i class="lg cur"></i> الفترة الحالية</span>${ANA.cmp && d.prevOk ? '<span><i class="lg prev"></i> الفترة السابقة</span>' : ''}<span><i class="lg avg"></i> المتوسط</span></div>
      <div class="ana-detail" id="ana-day">حرّك صباعك على الرسم أو اضغط على يوم عشان تشوف تفاصيله.</div>
    </div>
    <div class="kpi-row ana-kpis">
      ${kp('عدد الطلبات', fmtN(c.orders), anaChg(c.orders, p.orders), false, '', ANC.spark(sv('orders'), '#1E9C68'))}
      ${kp('متوسط الطلب', egpMoney(c.avg), anaChg(c.avg, p.avg), false, '', ANC.spark(sv('avg'), '#F2C84C'))}
      ${kp('هامش الربح الأولي', c.marginPct == null ? '—' : fmtN(c.marginPct, 1) + '٪', c.marginPct == null || p.marginPct == null ? null : c.marginPct - p.marginPct, false, 'قبل الرواتب', ANC.ring(c.marginPct || 0, '#5bc98a'))}
      ${kp('نسبة الإلغاء', fmtN(c.cancelPct, 1) + '٪', p.cancelPct ? anaChg(c.cancelPct, p.cancelPct) : null, true, fmtN(c.cancelled) + ' طلب', ANC.ring(Math.min(100, c.cancelPct * 5), cancelCol))}
    </div>
    ${notesPanel}${fc}
    <div class="panel"><h2>${icon('chart-bar', 20)} من الإيراد لمجمل الربح</h2><div id="ana-wf">${wf}</div><div class="ana-detail" id="ana-wf-d">اضغط على أي خطوة عشان تفهمها.</div>
      <div class="ana-note">كل رقم من سجل الطلبات${Math.abs(bal) > 1 ? ` (فيه فرق ${egpMoney(Math.abs(bal))} بين إجمالي الطلبات وجمع مكوّناته في السجل، ظاهر كبند "فروق وتسويات" عشان الحساب يتقفل بصراحة)` : ''}. مجمل الربح قبل الرواتب والمصاريف.</div></div>
    ${branchPanel}${bulletPanel}${heatPanel}${hoursPanel}${wdPanel}${itemsPanel}${payPanel}
    <div class="ana-note" style="margin-top:6px">كل الأرقام حقيقية من سجل الطلبات ماعدا التوقع (تقدير). هامش الربح الأولي = (الإيراد - تكلفة الأصناف) ÷ الإيراد.</div>`;
    // ---- wiring ----
    const reload = () => renderTab('analytics', false);
    el.querySelectorAll('.ana-chips [data-br]').forEach(b => b.addEventListener('click', () => { ANA.branch = b.dataset.br; reload(); }));
    const cmp = el.querySelector('#ana-cmp'); if (cmp) cmp.addEventListener('change', () => { ANA.cmp = cmp.checked; reload(); });
    el.querySelectorAll('[data-heat]').forEach(b => b.addEventListener('click', () => { ANA.heat = b.dataset.heat; reload(); }));
    const addRec = (host, title, p) => { if (!host || !window.FHREC) return; host.querySelectorAll('.rec-go').forEach(x => x.remove()); const b = document.createElement('button'); b.className = 'chip rec-go'; b.textContent = 'شوف الطلبات الأصلية ◂'; b.addEventListener('click', () => FHREC.open(title, Object.assign({ status: 'delivered', from: r.from, to: r.to }, ANA.branch ? { branch: ANA.branch } : {}, p))); host.appendChild(b); };
    const box = el.querySelector('#ana-day'), lineWrap = () => el.querySelector('#ana-line .anc-hero');
    const pick = async (i) => {
      const s = d.daily[i]; el.querySelector('#ana-line').innerHTML = ANC.hero(d, ANA.cmp && d.prevOk, i); bindHero();
      const g = anaChg(s.revenue, s.prevRevenue);
      box.innerHTML = `<b>${arDate(s.d)}</b> · ${egpMoney(s.revenue)} · ${fmtN(s.orders)} طلب ${d.prevOk ? `<div class="ana-sub">مقابل ${arDate(s.prevD)}: ${egpMoney(s.prevRevenue)} ${anaBadge(g, true)}</div>` : ''}<div class="ana-sub" id="ana-day-x">بنحمّل تفاصيل اليوم…</div>`;
      try {
        const x = await (await fetch('/api/analytics?' + new URLSearchParams({ from: r.from, to: r.to, branch: ANA.branch, day: s.d }))).json();
        const bx = box.querySelector('#ana-day-x'); if (!bx) return;
        bx.innerHTML = (x.branches.length > 1 ? 'حسب الفرع: ' + x.branches.map(b => `${esc(b.branch)} ${egpMoney(b.revenue)}`).join(' · ') + '<br>' : '') + (x.items.length ? 'أكتر الأصناف: ' + x.items.map(i2 => `${esc(i2.name)} (${fmtN(i2.qty)})`).join('، ') + '<br>' : '') + (x.peakHours.length ? 'ذروة اليوم: ' + x.peakHours.map(h => hrLbl(h.h)).join('، ') : '');
      } catch (e) { const bx = box.querySelector('#ana-day-x'); if (bx) bx.textContent = ''; }
      addRec(box, 'طلبات ' + arDate(s.d), { day: s.d, from: s.d, to: s.d });
    };
    function bindHero() { const w = lineWrap(); if (w) ANC.bindHero(w, d, ANA.cmp && d.prevOk, pick, { date: arDate }); }
    bindHero();
    // donut + branch list
    const selBranch = (i, filter) => { const b = bc[i]; if (!b) return; if (filter) { ANA.branch = ANA.branch === b.name ? '' : b.name; reload(); return; } el.querySelectorAll('.anc-seg').forEach(z => z.classList.toggle('sel', +z.dataset.i === i)); el.querySelectorAll('.ana-bm').forEach(z => z.classList.toggle('sel', +z.dataset.i === i)); const g = el.querySelector('.anc-dc'); if (g) g.innerHTML = `<text class="anc-d1" x="90" y="80" text-anchor="middle">${esc(b.name)}</text><text class="anc-d2" x="90" y="98" text-anchor="middle">${fmtN(b.share, 1)}٪ من الإيراد</text><text class="anc-d2" x="90" y="114" text-anchor="middle">${fmtN(b.orders)} طلب</text>`; let rh = el.querySelector('#ana-br-rec'); if (!rh) { rh = document.createElement('div'); rh.id = 'ana-br-rec'; rh.style.marginTop = '10px'; (el.querySelector('.ana-bwrap') || el).insertAdjacentElement('afterend', rh); } addRec(rh, 'طلبات فرع ' + b.name, { branch: b.name }); };
    let lastSel = -1;
    el.querySelectorAll('.anc-seg').forEach(z => z.addEventListener('click', () => { const i = +z.dataset.i; selBranch(i, lastSel === i); lastSel = i; }));
    el.querySelectorAll('.ana-bm').forEach(z => { const go = () => { const i = +z.dataset.i; selBranch(i, lastSel === i); lastSel = i; }; z.addEventListener('click', go); z.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } }); });
    el.querySelectorAll('.ana-hc').forEach(b => b.addEventListener('click', () => { const w = +b.dataset.w, h = +b.dataset.h, v = cell[w + '_' + h] || 0; el.querySelectorAll('.ana-hc.sel').forEach(z => z.classList.remove('sel')); b.classList.add('sel'); el.querySelector('#ana-heat-d').innerHTML = `<b>${WEEKDAYS[w]} ${hrLbl(h)}</b> · متوسط ${ANA.heat === 'revenue' ? egpMoney(v) : fmtN(v, 1) + ' طلب'} في اليوم ${v && hmax ? `(${fmtN(v / hmax * 100, 0)}٪ من أقوى خانة)` : ''}`; addRec(el.querySelector('#ana-heat-d'), 'طلبات ' + WEEKDAYS[w] + ' ' + hrLbl(h), { dow: w, hour: h }); }));
    el.querySelectorAll('#ana-hours .ana-col').forEach(b => b.addEventListener('click', () => { const x = d.byHour.find(q => q.h === +b.dataset.h); el.querySelectorAll('#ana-hours .ana-col').forEach(z => z.classList.toggle('sel', z === b)); el.querySelector('#ana-hour').innerHTML = `<b>${hrLbl(x.h)}</b> · ${fmtN(x.orders)} طلب · ${egpMoney(x.revenue)} (${fmtN(x.orders / (c.orders || 1) * 100, 1)}٪ من طلبات الفترة)`; addRec(el.querySelector('#ana-hour'), 'طلبات الساعة ' + hrLbl(x.h), { hour: x.h }); }));
    el.querySelectorAll('.ana-col[data-wd]').forEach(b => b.addEventListener('click', () => { const x = wdAvg.find(q => q.w === +b.dataset.wd); el.querySelectorAll('.ana-col[data-wd]').forEach(z => z.classList.toggle('sel', z === b)); el.querySelector('#ana-wd').innerHTML = `<b>${WEEKDAYS[x.w]}</b> · متوسط ${egpMoney(x.avg)} في اليوم · ${fmtN(x.days)} ${x.days > 2 ? 'أيام' : 'يوم'} في الفترة`; addRec(el.querySelector('#ana-wd'), 'طلبات ' + WEEKDAYS[x.w], { dow: x.w }); }));
    el.querySelectorAll('.anc-wf').forEach(g => g.addEventListener('click', () => { const i = +g.dataset.i; const lbls = ['الإجمالي قبل أي خصم من أسعار الأصناف.', 'الخصومات والكوبونات اللي اتطبقت على الطلبات.', 'رسوم التوصيل المحصّلة من العملاء.', 'رسوم التغليف.', 'فرق حسابي في السجل بين الإجمالي ومكوّناته.', 'الإيراد المسجّل للطلبات المُسلّمة.', 'تكلفة الأصناف المباعة حسب تكلفة الوصفة المسجلة.', 'اللي فاضل بعد تكلفة الأصناف، قبل الرواتب والمصاريف.']; const names = [...el.querySelectorAll('.anc-wf')].map(z => z.querySelector('.anc-wl').textContent); const k = names[i]; const txt = k.startsWith('إجمالي') ? lbls[0] : k.startsWith('خصومات') ? lbls[1] : k.startsWith('رسوم') ? lbls[2] : k.startsWith('تغليف') ? lbls[3] : k.startsWith('فروق') ? lbls[4] : k === 'الإيراد' ? lbls[5] : k.startsWith('تكلفة') ? lbls[6] : lbls[7]; el.querySelector('#ana-wf-d').innerHTML = `<b>${esc(k)}</b> · ${esc(g.querySelector('.anc-wv').textContent)}<div class="ana-sub">${txt}</div>`; }));
    el.querySelectorAll('.anc-bub').forEach(b => b.addEventListener('click', () => { const x = qpts[+b.dataset.i]; el.querySelectorAll('.anc-bub.sel').forEach(z => z.classList.remove('sel')); b.classList.add('sel'); el.querySelector('#ana-q').innerHTML = `<b>${esc(x.name)}</b> · <span class="qtag ${quad(x)}">${QN[quad(x)]}</span><div class="ana-sub">${fmtN(x.qty)} قطعة · ربح القطعة ${egpMoney(x.unit)} · إجمالي الربح ${egpMoney(x.profit)} · هامش ${fmtN(x.mp, 0)}٪</div>`; addRec(el.querySelector('#ana-q'), 'طلبات ' + x.name, { item: x.name }); }));
    qpts.forEach((x, i) => { const b = el.querySelector(`.anc-bub[data-i="${i}"]`); if (b) b.classList.add(quad(x)); });
    el.querySelectorAll('.ana-brow[data-item],.seg[data-pay]').forEach(b => b.addEventListener('click', () => { if (b.dataset.item && window.FHREC) FHREC.open('طلبات ' + b.dataset.item, Object.assign({ status: 'delivered', from: r.from, to: r.to, item: b.dataset.item }, ANA.branch ? { branch: ANA.branch } : {})); else if (b.dataset.pay && window.FHREC) FHREC.open('طلبات حسب الدفع', Object.assign({ status: 'delivered', from: r.from, to: r.to, pay: b.dataset.pay }, ANA.branch ? { branch: ANA.branch } : {})); b.classList.add('flash'); setTimeout(() => b.classList.remove('flash'), 1200); toast((b.getAttribute('aria-label') || '') + ' ' + b.textContent.replace(/\s+/g, ' ').trim()); }));
    el.querySelector('#ana-print').addEventListener('click', () => window.print());
    el.querySelector('#ana-copy').addEventListener('click', async () => {
      const L = ['نور البحر - ملخص التحليلات', arDate(d.range.from) + ' إلى ' + arDate(d.range.to) + (ANA.branch ? ' · فرع ' + ANA.branch : ' · كل الفروع'), '', anaSummary(d)];
      if (byProfit.length) L.push('الأكتر ربحًا: ' + byProfit.slice(0, 3).map(x => x.name).join('، '));
      if (peak.length) L.push('ذروة الطلبات: ' + peak.map(q => hrLbl(q.h)).join('، '));
      if (notes.length) { L.push('', 'ملاحظات:'); notes.slice(0, 5).forEach(n => L.push('- ' + n.t)); }
      L.push('', '- من لوحة تحكم المالك (أرقام من سجل الطلبات)');
      const txt = L.join('\n');
      try { await navigator.clipboard.writeText(txt); toast('اتنسخ الملخص - الصقه في واتساب'); }
      catch (e) { const ta = document.createElement('textarea'); ta.value = txt; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); toast('اتنسخ الملخص'); } catch (e2) { toast('النسخ مش متاح في المتصفح ده', false); } ta.remove(); }
    });
  }
};


window.saveProduct = async function (btn) {
  const tr = btn.closest('tr');
  const body = {
    id: tr.dataset.id,
    price: tr.querySelector('.f-price').value,
    cost: tr.querySelector('.f-cost').value,
    active: tr.querySelector('.f-active').checked,
  };
  const res = await fetch('/api/menu/update', { method: 'POST', body: JSON.stringify(body) });
  const out = await res.json();
  const msg = tr.querySelector('.save-msg');
  msg.textContent = out.ok ? 'تم الحفظ ✓' : 'خطأ';
  msg.style.color = out.ok ? 'var(--green)' : 'var(--red)';
  setTimeout(() => msg.textContent = '', 2500);
};

Object.assign(TABS, {
  targets: {
    title: 'أهداف الإدارة',
    async render(el) {
      const r = await fetch('/api/targets');
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.global) { const errAr = (d.error === 'unauthorized' || d.error === 'forbidden') ? 'صلاحية تطبيق المالك عند التكاليف محتاجة تتجدد — كلّم الدعم' : (r.status === 502 ? '' : (/[\u0600-\u06FF]/.test(d.error || '') ? d.error : '')) || 'تطبيق التكاليف مش متاح دلوقتي. اتأكد إن تطبيق التكاليف شغال وجرب «تحديث».'; el.innerHTML = `<div class="panel"><h2>أهداف الإدارة</h2><div class="note">${esc(errAr)}</div></div>`; return; }
      const pct = k => k !== 'low_stock_days';
      const FIELDS = Object.keys(d.ranges || {});
      const lab = k => (d.labels_ar || {})[k] || k;
      const show = (k, v) => pct(k) ? String(Math.round(v * 1000) / 10) : String(v);
      const parse = (k, s) => { const n = parseFloat(s); if (!isFinite(n)) return null; return pct(k) ? n / 100 : n; };
      const row = (k, val, scope) => {
        const [mn, mx] = d.ranges[k];
        const rng = pct(k) ? `${mn * 100}٪ - ${mx * 100}٪` : `${mn} - ${mx} يوم`;
        const def = pct(k) ? `الافتراضي ${Math.round(d.defaults[k] * 100)}٪` : `الافتراضي ${d.defaults[k]} يوم`;
        return `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid var(--line)">
          <div style="flex:1"><b>${esc(lab(k))}</b><div class="note">${def} · المدى المقبول ${rng}</div></div>
          <div style="display:flex;align-items:center;gap:6px;min-width:150px"><input type="number" step="any" data-k="${k}" data-scope="${scope}" value="${show(k, val)}" style="width:90px;text-align:center"><span>${pct(k) ? '٪' : 'يوم'}</span></div>
        </div>`;
      };
      const branches = d.branches || {};
      const slugs = d.slugs || {};
      el.innerHTML = `
      <div class="note" style="margin-bottom:12px"><b style="color:var(--green)">مباشر من تطبيق التكاليف</b> · الأهداف بتتخزن هناك وكل التطبيقات بتقراها منه · النِسَب تُكتب كأرقام (مثال: 32 يعني 32٪)</div>
      <div class="panel"><h2>${icon('trophy', 20)} الأهداف العامة (كل الفروع)</h2>
        ${FIELDS.map(k => row(k, d.global[k], 'global')).join('')}
        <div style="margin-top:10px;display:flex;gap:8px;align-items:center"><button class="chip" id="tg-save-global" style="min-height:44px">حفظ الأهداف العامة</button><span class="note" id="tg-msg-global"></span></div>
      </div>
      <div class="panel"><h2>${icon('store', 20)} تخصيص فرع معين (اختياري)</h2>
        <div class="note" style="margin-bottom:8px">لو فرع له ظروف مختلفة (إيجار أعلى، منطقة أغلى) حدد له هدف مختلف. الفرع بدون تخصيص يتبع الهدف العام.</div>
        ${Object.keys(slugs).map(sl => {
          const ov = branches[sl] || null;
          const eff = k => ov && ov[k] !== undefined ? ov[k] : d.global[k];
          const has = ov ? Object.keys(ov).filter(k => ov[k] !== undefined && ov[k] !== null).length : 0;
          return `<details style="border:1px solid var(--line);border-radius:var(--fh-r-btn);padding:10px;margin-bottom:8px">
            <summary style="cursor:pointer;font-weight:700">فرع ${esc(slugs[sl])} ${has ? `<span class="badge info">${has} هدف مخصص</span>` : '<span class="badge">الهدف العام</span>'}</summary>
            <div style="margin-top:8px">${FIELDS.map(k => row(k, eff(k), sl)).join('')}</div>
            <div style="margin-top:10px;display:flex;gap:8px;align-items:center;flex-wrap:wrap">
              <button class="chip" data-save-branch="${sl}" style="min-height:44px">حفظ تخصيص ${esc(slugs[sl])}</button>
              ${has ? `<button class="chip" data-clear-branch="${sl}" style="min-height:44px">إزالة التخصيص</button>` : ''}
              <span class="note" id="tg-msg-${sl}"></span>
            </div>
          </details>`;
        }).join('')}
      </div>`;
      const saveTargets = async (payload, msgEl) => {
        const r = await fetch('/api/targets', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
        const j = await r.json().catch(() => ({}));
        if (r.ok && j.ok) { msgEl.textContent = 'تم الحفظ في تطبيق التكاليف'; setTimeout(() => renderTab('targets'), 800); }
        else msgEl.textContent = 'فشل: ' + ((j.errors || []).join(' · ') || j.error || 'خطأ');
      };
      el.querySelector('#tg-save-global').addEventListener('click', () => {
        const g = {};
        el.querySelectorAll('input[data-scope="global"]').forEach(i => { const v = parse(i.dataset.k, i.value); if (v !== null) g[i.dataset.k] = v; });
        saveTargets({ global: g }, el.querySelector('#tg-msg-global'));
      });
      el.querySelectorAll('[data-save-branch]').forEach(btn => btn.addEventListener('click', () => {
        const sl = btn.dataset.saveBranch;
        const ov = {};
        el.querySelectorAll(`input[data-scope="${sl}"]`).forEach(i => {
          const v = parse(i.dataset.k, i.value);
          if (v !== null && Math.abs(v - d.global[i.dataset.k]) > 1e-9) ov[i.dataset.k] = v;
        });
        if (!Object.keys(ov).length) { el.querySelector('#tg-msg-' + sl).textContent = 'لا فرق عن الهدف العام - لا يوجد تخصيص للحفظ'; return; }
        saveTargets({ branches: { [sl]: ov } }, el.querySelector('#tg-msg-' + sl));
      }));
      el.querySelectorAll('[data-clear-branch]').forEach(btn => btn.addEventListener('click', async () => {
        if (!(await askConfirm('إزالة كل التخصيصات لهذا الفرع؟ يرجع للهدف العام.'))) return;
        saveTargets({ branches: { [btn.dataset.clearBranch]: null } }, el.querySelector('#tg-msg-' + btn.dataset.clearBranch));
      }));
    }
  },
  users: {
    title: 'المستخدمون',
    async render(el) {
      const d = await (await fetch('/api/users')).json();
      const roleLbl = Object.fromEntries(d.roles.map(r => [r.id, r.label]));
      const temps = d.temp || [];
      const tempOf = code => code ? temps.filter(t => t.employee_code === code) : [];
      el.innerHTML = `
      <div class="note" style="margin-bottom:12px">حسابات الدخول للوحة المالك. المستخدم الجديد بيستلم كلمة مرور مؤقتة ولازم يغيّرها أول دخول.</div>
      <div class="panel"><h2>${icon('users', 20)} الحسابات</h2>
      <div class="scroll-x"><table>
        <thead><tr><th>المستخدم</th><th>الاسم</th><th>الدور</th><th>الفرع</th><th>كود الموظف</th><th>الحالة</th><th></th></tr></thead>
        <tbody>${d.users.map(u => `<tr><td><b>${esc(u.username)}</b>${u.must_change ? ' <span class="badge warn">لم يغيّر كلمة المرور</span>' : ''}</td><td>${esc(u.name)}</td><td>${esc(roleLbl[u.role] || u.role)}</td><td>${u.role === 'owner' ? 'كل الفروع' : (u.branches === '*' ? 'كل الفروع <span class="badge warn">تعيين صريح</span>' : (u.branches ? esc(u.branches.split(',').join('، ')) : '<span class="badge bad">بدون فرع — الدخول موقوف</span>'))}</td><td>${u.active ? '<span class="badge ok">نشط</span>' : '<span class="badge bad">معطّل</span>'}</td>
          <td>${u.employee_code ? '<b dir="ltr">' + esc(u.employee_code) + '</b>' + (tempOf(u.employee_code).length ? ' <span class="badge warn">وصول مؤقت</span>' : '') : '<span style="color:#888">—</span>'} <details style="display:inline-block;vertical-align:middle"><summary class="chip" style="cursor:pointer">كود</summary><div style="margin-top:8px;font-size:var(--fh-fs-13);min-width:180px"><input class="search-inp" data-empinp="${u.id}" value="${esc(u.employee_code || '')}" placeholder="كود الموظف" dir="ltr" style="max-width:150px"><div style="margin-top:6px"><button class="chip" data-empsave="${u.id}">حفظ الكود</button></div></div></details></td>
          <td><button class="chip" data-uid="${u.id}" data-act="toggle">${u.active ? 'تعطيل' : 'تفعيل'}</button> <button class="chip" data-uid="${u.id}" data-act="password">كلمة مرور جديدة</button>${u.role === 'owner' ? '' : ` <details style="display:inline-block;vertical-align:middle"><summary class="chip" style="cursor:pointer">الفروع</summary><div style="margin-top:8px;font-size:var(--fh-fs-13)"><div class="br-chips">${d.branches.map(b => `<button type="button" class="br-chip" data-br="${esc(b)}" aria-pressed="${(u.branches === '*' || (u.branches || '').split(',').includes(b)) ? 'true' : 'false'}">${esc(b)}</button>`).join('')}<button type="button" class="br-chip" data-brall aria-pressed="${u.branches === '*' ? 'true' : 'false'}">كل الفروع</button></div><button class="chip" data-brsave="${u.id}" style="margin-top:8px">حفظ الفروع</button></div></details>`}</td></tr>`).join('')}</tbody>
      </table></div></div>
      <div class="panel"><h2>إضافة مستخدم</h2>
        <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px">
          <input id="nu-username" class="search-inp" placeholder="اسم المستخدم (إنجليزي)" style="max-width:180px">
          <input id="nu-name" class="search-inp" placeholder="الاسم" style="max-width:160px">
          <select id="nu-role">${d.roles.filter(r => r.id !== 'owner').map(r => `<option value="${r.id}">${esc(r.label)}</option>`).join('')}</select>
          <span id="nu-branches" class="br-chips">${d.branches.map(b => `<button type="button" class="br-chip" data-nubr data-br="${esc(b)}" aria-pressed="false">${esc(b)}</button>`).join('')}<button type="button" class="br-chip" id="nu-brall" aria-pressed="false">كل الفروع</button></span>
          <input id="nu-empcode" class="search-inp" placeholder="كود الموظف (اختياري)" dir="ltr" style="max-width:170px">
          <input id="nu-password" class="search-inp" placeholder="كلمة مرور مؤقتة" style="max-width:160px">
          <button class="btn-save" id="nu-save">إضافة</button>
        </div>
        <div class="note">كل حساب مقيّد لازم يتعين على فرع واحد أو أكتر — مفيش حساب من غير فروع، والدخول بيتوقف لحد ما تحدد فروعه. "كل الفروع" تعيين صريح للمحاسب لو انت عايزه. المالك على كل الفروع دايماً؛ المدير العام (الإدارة العليا) مقيّد بفروعه زي المحاسب. الصلاحيات التفصيلية من شاشة "الصلاحيات".</div>
      </div>
      <div class="panel"><h2>${icon('users', 20)} وصول مؤقت (موظف معار من طاقم)</h2>
        ${temps.length ? `<div class="scroll-x"><table><thead><tr><th>كود الموظف</th><th>الحساب</th><th>الفرع المستضيف</th><th>من</th><th>إلى</th><th>الإعارة</th></tr></thead><tbody>${temps.map(t => `<tr><td><b dir="ltr">${esc(t.employee_code)}</b></td><td>${esc((d.users.find(u => u.employee_code === t.employee_code) || {}).username || '—')}</td><td>${esc(t.branch)}</td><td>${esc(t.starts_at)}</td><td>${esc(t.ends_at)}</td><td>${t.loan_id ? esc(t.loan_id) : '—'}</td></tr>`).join('')}</tbody></table></div>` : '<div class="note">مفيش وصول مؤقت ساري دلوقتي. الإعارات بتيجي من طاقم على كود الموظف.</div>'}
        <div class="note">الوصول المؤقت بيفتح للفرع المستضيف الشاشات التشغيلية بس (الطلبات، الجودة، المخزن) — مش الرواتب ولا السلف ولا التكاليف. بينتهي تلقائي في تاريخ النهاية، والإلغاء بيسحب الصلاحية فوراً.</div>
      </div>`;
      el.querySelector('#nu-save').addEventListener('click', async () => {
        const body = { action: 'create', username: el.querySelector('#nu-username').value, name: el.querySelector('#nu-name').value, role: el.querySelector('#nu-role').value, branches: el.querySelector('#nu-brall').getAttribute('aria-pressed') === 'true' ? '*' : [...el.querySelectorAll('[data-nubr]')].filter(x => x.getAttribute('aria-pressed') === 'true').map(x => x.dataset.br), employee_code: el.querySelector('#nu-empcode').value, password: el.querySelector('#nu-password').value };
        const r = await (await fetch('/api/users', { method: 'POST', body: JSON.stringify(body) })).json();
        if (r.ok) { toast('تمت الإضافة'); renderTab('users'); } else toast(r.error || 'خطأ', false);
      });
      // branch chips: press to toggle; "كل الفروع" clears the individual picks
      el.querySelectorAll('.br-chip').forEach(c => c.addEventListener('click', () => {
        const on = c.getAttribute('aria-pressed') === 'true';
        if (c.hasAttribute('data-brall') || c.id === 'nu-brall') {
          c.setAttribute('aria-pressed', on ? 'false' : 'true');
          const scope = c.closest('details') || c.parentElement;
          if (!on) scope.querySelectorAll('[data-br]').forEach(x => x.setAttribute('aria-pressed', 'false'));
        } else {
          c.setAttribute('aria-pressed', on ? 'false' : 'true');
          if (!on) { const scope = c.closest('details') || c.parentElement; const all = scope.querySelector('[data-brall],#nu-brall'); if (all) all.setAttribute('aria-pressed', 'false'); }
        }
      }));
      el.querySelectorAll('[data-brsave]').forEach(btn => btn.addEventListener('click', async () => {
        const box = btn.closest('details');
        const all = box.querySelector('[data-brall]').getAttribute('aria-pressed') === 'true';
        const list = all ? '*' : [...box.querySelectorAll('[data-br]')].filter(x => x.getAttribute('aria-pressed') === 'true').map(x => x.dataset.br);
        const r = await (await fetch('/api/users', { method: 'POST', body: JSON.stringify({ action: 'branches', id: +btn.dataset.brsave, branches: list }) })).json();
        if (r.ok) { toast('تم تحديث الفروع'); renderTab('users'); } else toast(r.error || 'خطأ', false);
      }));
      el.querySelectorAll('[data-empsave]').forEach(btn => btn.addEventListener('click', async () => {
        const id = +btn.dataset.empsave;
        const inp = el.querySelector('[data-empinp="' + id + '"]');
        const r = await (await fetch('/api/users', { method: 'POST', body: JSON.stringify({ action: 'empcode', id, employee_code: inp ? inp.value : '' }) })).json();
        if (r.ok) { toast('تم حفظ كود الموظف'); renderTab('users'); } else toast(r.error || 'خطأ', false);
      }));
      el.querySelectorAll('[data-uid]').forEach(btn => btn.addEventListener('click', async () => {
        const act = btn.dataset.act;
        let body = { action: act, id: +btn.dataset.uid };
        if (act === 'password') { const pf = await askForm('كلمة مرور جديدة', [{ k: 'p', label: 'كلمة المرور الجديدة (مؤقتة، 10 أحرف على الأقل)', type: 'password' }]); if (!pf || !pf.p) return; body.password = pf.p; }
        const r = await (await fetch('/api/users', { method: 'POST', body: JSON.stringify(body) })).json();
        if (r.ok) { toast('تم'); renderTab('users'); } else toast(r.error || 'خطأ', false);
      }));
    }
  },
  roles: {
    title: 'الصلاحيات',
    async render(el) {
      const d = await (await fetch('/api/roles')).json();
      const perm = {};
      d.perms.forEach(p => { perm[p.role + '|' + p.feature] = (p.actions || '').split(/\s+/); });
      const ACTS = [['view', 'عرض'], ['edit', 'تعديل'], ['export', 'تصدير']];
      el.innerHTML = `
      <div class="note" style="margin-bottom:12px">تحكم في صلاحيات كل دور على كل شاشة — بما فيها الإدارة العليا (مدير عام). دور "مالك" دايمًا كامل الصلاحيات ولا يتعدّل، وشاشات المستخدمين والنسخ الاحتياطي والصلاحيات وسجل الإجراءات تفضل للمالك فقط ومش بتتفتح لأي دور تاني.</div>
      <div class="panel"><h2>${icon('clipboard-check', 20)} مصفوفة الصلاحيات</h2>
      <div class="scroll-x"><table>
        <thead><tr><th>الشاشة</th>${d.roles.filter(r => r.id !== 'owner').map(r => `<th>${esc(r.label)}</th>`).join('')}</tr></thead>
        <tbody>${d.features.map(f => `<tr><td>${esc(f.label)}${f.id === 'users' ? ' <span class="badge warn">مالك فقط</span>' : ''}</td>${d.roles.filter(r => r.id !== 'owner').map(r => f.id === 'users' ? `<td style="color:#888;font-size:var(--fh-fs-13)">مالك فقط</td>` : `<td data-role="${r.id}" data-feat="${f.id}">${ACTS.map(([a, lbl]) => `<label style="margin-left:8px;font-size:var(--fh-fs-13);white-space:nowrap"><input type="checkbox" data-act="${a}" ${perm[r.id + '|' + f.id] && perm[r.id + '|' + f.id].includes(a) ? 'checked' : ''}> ${lbl}</label>`).join('')}</td>`).join('')}</tr>`).join('')}</tbody>
      </table></div>
      <button class="btn-save" id="roles-save">حفظ الصلاحيات</button></div>`;
      el.querySelector('#roles-save').addEventListener('click', async () => {
        const rows = {};
        el.querySelectorAll('td[data-role]').forEach(td => {
          const acts = [...td.querySelectorAll('input:checked')].map(i => i.dataset.act).join(' ');
          rows[td.dataset.role + '|' + td.dataset.feat] = { role: td.dataset.role, feature: td.dataset.feat, actions: acts };
        });
        let ok = true, confirmed = false;
        for (const k of Object.keys(rows)) {
          let r = await (await fetch('/api/roles', { method: 'POST', body: JSON.stringify({ ...rows[k], confirm: confirmed || undefined }) })).json();
          if (!r.ok && r.code === 'confirm_required') {
            if (!confirm('⚠️ ' + r.error.replace(/^CONFIRM:\s*/, ''))) { ok = false; toast('اتلغى الحفظ', false); break; }
            confirmed = true; r = await (await fetch('/api/roles', { method: 'POST', body: JSON.stringify({ ...rows[k], confirm: true }) })).json();
          }
          if (!r.ok) { ok = false; toast(r.error || 'خطأ', false); break; }
        }
        if (ok) toast('اتحفظت الصلاحيات');
      });
    }
  },
  settings: {
    title: 'إعدادات التشغيل',
    async render(el) {
      const d = await (await fetch('/api/settings')).json();
      const S = d.settings || {};
      // v2.21: grouped cards, one row per setting: name, wide field with its unit inside, default and range under it, instant validation
      const META = {
        alert_stock_min: ['تنبيه المخزون المنخفض', 'لو رصيد صنف أقل من الرقم ده يظهر تنبيه', 'وحدة'],
        alert_quality_min: ['تنبيه الجودة', 'لو درجة الجودة أقل من الرقم ده', '%'],
        alert_waste_pct: ['تنبيه الهالك', 'لو الهالك أعلى من النسبة دي من الإنتاج', '%'],
        alert_waste_min_made: ['أقل إنتاج لحساب الهالك', 'تحت الكمية دي مفيش تنبيه هالك (عشان الكميات الصغيرة)', 'وحدة'],
        alert_drop_pct: ['تنبيه هبوط المبيعات', 'لو مبيعات الأسبوع أقل من النسبة دي من الأسبوع اللي قبله', '%'],
        alert_drop_min_prev: ['أقل مبيعات للأسبوع السابق', 'تحت الكمية دي مفيش تنبيه هبوط', 'وحدة'],
        alert_margin_min: ['تنبيه هامش الربح', 'لو هامش ربح الصنف أقل من النسبة دي', '%'],
        alert_variance_max: ['تنبيه فرق الجرد', 'لو فرق الجرد أكبر من المبلغ ده', 'جنيه'],
        alert_cogs_cov_pct: ['تنبيه تغطية التكلفة', 'لو نسبة الأصناف اللي ليها تكلفة أقل من النسبة دي', '%'],
        login_max_fails: ['محاولات الدخول الغلط قبل القفل', 'تقدر تشدّد بس. الحد الأدنى 3 محاولات', 'محاولة'],
        login_lock_min: ['مدة قفل الحساب', 'تقدر تزودها بس. الحد الأدنى 5 دقايق', 'دقيقة'],
        session_hours: ['مدة الجلسة', 'الأقصى 168 ساعة (7 أيام)', 'ساعة'],
      };
      const GROUPS = [
        ['المخزون', 'متى ينبّه النظام على نقص الأصناف.', ['alert_stock_min']],
        ['الجودة والهالك', 'حدود الجودة ونسبة الهالك من الإنتاج.', ['alert_quality_min', 'alert_waste_pct', 'alert_waste_min_made']],
        ['المبيعات', 'متى يعتبر النظام إن المبيعات هبطت.', ['alert_drop_pct', 'alert_drop_min_prev']],
        ['التكلفة والربح', 'هامش الربح وفرق الجرد وتغطية التكلفة.', ['alert_margin_min', 'alert_variance_max', 'alert_cogs_cov_pct']],
        ['الدخول والجلسة', 'تقدر تشدّد بس، مش تحت الحد الأدنى.', ['login_max_fails', 'login_lock_min', 'session_hours']],
      ];
      const fmt = (n) => Number(n).toLocaleString('en-US');
      const row = (k) => { const m = META[k], x = S[k]; return x ? `<div class="sx-row"><div class="sx-name"><strong>${esc(m[0])}</strong><small>${esc(m[1])}</small></div><div class="sx-ctl"><div class="sx-in"><input type="text" inputmode="decimal" dir="ltr" data-set="${k}" value="${x.value}" data-orig="${x.value}" data-min="${x.min}" data-max="${x.max}" aria-label="${esc(m[0])}"><span class="sx-u">${esc(m[2])}</span></div><small class="sx-def">الافتراضي <bdi>${fmt(x.default)}</bdi> · المسموح من <bdi>${fmt(x.min)}</bdi> إلى <bdi>${fmt(x.max)}</bdi></small><small class="sx-err" data-err="${k}"></small></div></div>` : ''; };
      el.innerHTML = `<div class="note" style="margin-bottom:12px">للمالك بس. كل تغيير بيتسجل في سجل الإجراءات (مين، قبل، بعد). حدود الدخول والجلسة الدنيا ثابتة في الكود.</div>`
        + GROUPS.map(g => `<div class="panel sx-card"><h2>${esc(g[0])}</h2><div class="note" style="margin:0 0 6px">${esc(g[1])}</div>${g[2].map(row).join('')}</div>`).join('')
        + `<div class="panel sx-card fx-card"><h2>الميزات</h2><div class="note" style="margin:0 0 6px">قفل ميزة بيشيل تبويبها من الشريط ويمنع مساراتها، وأي بيانات قديمة بتفضل في التقارير والتصدير. اللي مكتوب عليه «أساسية» مينفعش يتقفل.</div><div id="fxList"><div class="note">بيتحمّل…</div></div></div>`
        + `<div class="panel sx-card"><h2>كلمة السر</h2><div class="note" style="margin:0 0 6px">غيّر كلمة سر المالك من هنا. كل تغيير بيتسجل في سجل الإجراءات (مين وامتى).</div>`
        + `<div class="sx-row"><div class="sx-name"><strong>كلمة السر الحالية</strong><small>لازم تتأكد إنك المالك</small></div><div class="sx-ctl"><div class="sx-in"><input type="password" id="pwCur" autocomplete="current-password" aria-label="كلمة السر الحالية"></div></div></div>`
        + `<div class="sx-row"><div class="sx-name"><strong>كلمة السر الجديدة</strong><small>8 حروف أو أرقام على الأقل</small></div><div class="sx-ctl"><div class="sx-in"><input type="password" id="pwNew" autocomplete="new-password" aria-label="كلمة السر الجديدة"></div><small class="sx-err" id="pwErr"></small></div></div>`
        + `<div class="sx-row"><div class="sx-name"><strong>تأكيد كلمة السر</strong><small>اكتب الجديدة تاني</small></div><div class="sx-ctl"><div class="sx-in"><input type="password" id="pwCf" autocomplete="new-password" aria-label="تأكيد كلمة السر"></div></div></div>`
        + `<div class="sx-row"><div class="sx-name"><strong>الرقم السري السريع</strong><small>اختياري — 4 لـ8 أرقام للدخول السريع</small></div><div class="sx-ctl"><div class="sx-in"><input type="text" id="pinNew" inputmode="numeric" maxlength="8" dir="ltr" aria-label="الرقم السري السريع"></div><small class="sx-err" id="pinErr"></small></div></div>`
        + `<div class="sx-bar" style="justify-content:flex-end"><span id="pwMsg" class="sx-msg"></span><span><button class="btn-save" id="pwSave">حفظ كلمة السر</button> <button class="btn-save" id="pinSave" style="background:transparent;color:inherit;border:1px solid var(--line,#ccc)">حفظ الرقم السري</button></span></div></div>`
        + `<div class="sx-bar"><span id="sxMsg" class="sx-msg">مفيش تعديلات</span><span><button class="btn-save" id="sxReset" disabled style="background:transparent;color:inherit;border:1px solid var(--line,#ccc)">تراجع</button> <button class="btn-save" id="setSave" disabled>حفظ</button></span></div>`;
      const inputs = [...el.querySelectorAll('[data-set]')];
      const check = (i) => { const v = i.value.trim(), n = Number(v), lo = Number(i.dataset.min), hi = Number(i.dataset.max); let m = ''; if (v === '' || !Number.isFinite(n)) m = 'اكتب رقم'; else if (n < lo || n > hi) m = `الرقم لازم من ${fmt(lo)} إلى ${fmt(hi)}`; el.querySelector(`[data-err="${i.dataset.set}"]`).textContent = m; i.closest('.sx-in').classList.toggle('bad', !!m); return !m; };
      const refresh = () => { let dirty = 0, bad = 0; inputs.forEach(i => { const ok = check(i); if (!ok) bad++; if (i.value.trim() !== String(i.dataset.orig)) dirty++; }); el.querySelector('#setSave').disabled = !dirty || bad > 0; el.querySelector('#sxReset').disabled = !dirty; const m = el.querySelector('#sxMsg'); m.classList.toggle('bad', bad > 0); m.textContent = bad ? 'فيه خطأ في حقل، صلّحه قبل الحفظ' : dirty ? `${dirty} تعديل لسه ما اتحفظش` : 'مفيش تعديلات'; };
      inputs.forEach(i => i.addEventListener('input', refresh)); refresh();
      el.querySelector('#sxReset').addEventListener('click', () => { inputs.forEach(i => { i.value = i.dataset.orig; }); refresh(); });
      el.querySelector('#setSave').addEventListener('click', async () => {
        const body = {};
        inputs.forEach(i => { if (i.value.trim() !== String(i.dataset.orig)) body[i.dataset.set] = Number(i.value); });
        if (!Object.keys(body).length) return toast('مفيش تعديل');
        const r = await (await fetch('/api/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
        if (r.ok) { toast('اتحفظت الإعدادات'); TABS.settings.render(el); } else toast(r.error || 'خطأ', false);
      });
      // v2.28: تغيير كلمة السر والرقم السري من الإعدادات
      const pwMsg = el.querySelector('#pwMsg');
      el.querySelector('#pwSave').addEventListener('click', async (ev) => {
        const btn = ev.currentTarget;
        const cur = el.querySelector('#pwCur').value, nw = el.querySelector('#pwNew').value, cf = el.querySelector('#pwCf').value;
        const e1 = el.querySelector('#pwErr'); e1.textContent = ''; pwMsg.textContent = '';
        if (!cur) { e1.textContent = 'اكتب كلمة السر الحالية'; return; }
        if (nw.length < 8) { e1.textContent = 'كلمة السر الجديدة لازم 8 حروف أو أرقام على الأقل'; return; }
        if (nw !== cf) { e1.textContent = 'التأكيد مش مطابق لكلمة السر الجديدة'; return; }
        btn.disabled = true;
        try {
          const r = await (await fetch('/api/password', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ current: cur, password: nw, confirm: cf }) })).json();
          if (r && r.ok) { el.querySelector('#pwCur').value = ''; el.querySelector('#pwNew').value = ''; el.querySelector('#pwCf').value = ''; toast('كلمة السر اتغيرت'); }
          else e1.textContent = (r && r.error) || 'مش اتحفظ';
        } catch (x) { e1.textContent = 'مفيش اتصال بالسيرفر'; }
        btn.disabled = false;
      });
      el.querySelector('#pinSave').addEventListener('click', async (ev) => {
        const btn = ev.currentTarget;
        const cur = el.querySelector('#pwCur').value, pin = el.querySelector('#pinNew').value.trim();
        const e2 = el.querySelector('#pinErr'); e2.textContent = '';
        if (!/^\d{4,8}$/.test(pin)) { e2.textContent = 'الرقم السري من 4 لـ8 أرقام'; return; }
        if (!cur) { e2.textContent = 'اكتب كلمة السر الحالية فوق الأول'; return; }
        btn.disabled = true;
        try {
          const r = await (await fetch('/api/pin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ current: cur, pin }) })).json();
          if (r && r.ok) { el.querySelector('#pinNew').value = ''; toast('الرقم السري اتغير'); }
          else e2.textContent = (r && r.error) || 'مش اتحفظ';
        } catch (x) { e2.textContent = 'مفيش اتصال بالسيرفر'; }
        btn.disabled = false;
      });
      el.querySelector('#pinNew').addEventListener('input', (ev) => { ev.target.value = ev.target.value.replace(/[^\d]/g, ''); });
      // v2.24: سجل الميزات — الاسم والوصف يمين، الحالة والسويتش على الشمال
      const fxList = el.querySelector('#fxList');
      const fxRow = (f) => `<div class="fx-row" data-k="${esc(f.key)}">`
        + `<div class="fx-name"><strong>${esc(f.name_ar)}</strong><small>${esc(f.desc_ar)}</small></div>`
        + `<div class="fx-side"><span class="fx-state${f.enabled ? ' on' : ''}">${f.enabled ? 'شغالة' : 'مقفولة'}</span>`
        + (f.locked
          ? `<span class="fx-lock">أساسية</span><button class="fx-sw" role="switch" aria-checked="true" aria-label="${esc(f.name_ar)}" disabled></button>`
          : `<button class="fx-sw" role="switch" aria-checked="${f.enabled ? 'true' : 'false'}" aria-label="${esc(f.name_ar)}" data-fx="${esc(f.key)}"></button>`)
        + `</div></div>`;
      fetch('/api/features').then(r => r.json()).then(fd => {
        if (!fxList) return;
        const list = (fd && fd.features) || [];
        fxList.innerHTML = list.map(fxRow).join('') || '<div class="note">مفيش ميزات مسجلة</div>';
        if (!fd.canManage) fxList.querySelectorAll('.fx-sw').forEach(b => { b.disabled = true; });
        fxList.querySelectorAll('.fx-sw[data-fx]').forEach(btn => btn.addEventListener('click', async () => {
          const key = btn.dataset.fx, want = btn.getAttribute('aria-checked') !== 'true';
          btn.disabled = true;
          const r = await (await fetch('/api/features', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key, enabled: want }) })).json();
          if (r && r.ok) {
            btn.setAttribute('aria-checked', want ? 'true' : 'false');
            const st = btn.closest('.fx-row').querySelector('.fx-state');
            st.textContent = want ? 'شغالة' : 'مقفولة'; st.classList.toggle('on', want);
            if (window.ME && window.ME.flags) window.ME.flags[key] = want;
            const me2 = await (await fetch('/api/me')).json();
            window.ME = me2; applyNav(me2);
            toast(want ? 'الميزة بقت شغالة' : 'الميزة اتقفلت');
          } else toast((r && r.error === 'locked_feature') ? 'الميزة دي أساسية' : 'مش اتحفظ', false);
          btn.disabled = false;
        }));
      }).catch(() => { if (fxList) fxList.innerHTML = '<div class="note">مقدرناش نحمّل الميزات</div>'; });
    }
  },
  links: {
    title: 'ربط التطبيقات',
    async render(el) {
      const st = { linked: ['متربط', 'on'], unlinked: ['مش متربط', ''], down: ['مش شغال', 'bad'] };
      const row = (l) => {
        const [txt, cls] = st[l.state] || st.unlinked;
        const btn = l.state === 'linked'
          ? `<button class="lk-btn" data-act="disconnect" data-app="${esc(l.app)}">فصل</button>`
          : `<button class="lk-btn go" data-act="pair" data-app="${esc(l.app)}"${l.state === 'down' ? ' disabled' : ''}>ربط</button>`;
        return `<div class="fx-row" data-app="${esc(l.app)}">`
          + `<div class="fx-name"><strong>${esc(l.name_ar)}</strong><small>${esc(l.desc_ar)}${l.version ? ' · ' + esc(l.version) : ''}${l.from_env ? ' · من ملف الإعداد' : ''}</small></div>`
          + `<div class="fx-side"><span class="fx-state ${cls}">${txt}</span>${btn}</div></div>`
          + `<div class="lk-code" data-for="${esc(l.app)}" hidden><input class="lk-in" inputmode="numeric" maxlength="6" placeholder="كود 6 أرقام من التطبيق التاني" aria-label="كود الربط"><button class="lk-btn go" data-act="confirm" data-app="${esc(l.app)}">تأكيد</button><span class="lk-msg"></span></div>`;
      };
      const paint = (d) => {
        el.querySelector('#lkList').innerHTML = (d.links || []).map(row).join('') || '<div class="note">مفيش تطبيقات معروفة</div>';
        bind();
      };
      const bind = () => {
        const syncCustom = () => { const has = !!(el.querySelector('#lkUrl').value || '').trim(); el.querySelectorAll('[data-act="pair"]').forEach(x => { const down = x.closest('.fx-row').querySelector('.fx-state.bad'); x.disabled = !!down && !has; }); };
        el.querySelector('#lkUrl').oninput = syncCustom; syncCustom();
        el.querySelectorAll('[data-act="pair"]').forEach(b => b.addEventListener('click', async () => {
          const app = b.dataset.app; const custom = (el.querySelector('#lkUrl').value || '').trim();
          b.disabled = true;
          const r = await (await fetch('/api/links', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'pair', app, url: custom || undefined }) })).json().catch(() => ({}));
          b.disabled = false;
          if (r.ok && r.linked) { toast('اتربط'); await refresh(); return; }
          if (r.ok && r.pending) {
            const box = el.querySelector(`.lk-code[data-for="${app}"]`);
            if (box) { box.dataset.rid = r.request_id || ''; box.hidden = false; box.querySelector('.lk-msg').textContent = r.code_hint || 'الكود ظاهر في التطبيق التاني'; box.querySelector('input').focus(); }
            return;
          }
          toast(r.error === 'down' ? 'التطبيق مش شغال' : r.error === 'app_mismatch' ? 'العنوان ده لتطبيق تاني' : 'مش اتربط', false);
        }));
        el.querySelectorAll('[data-act="confirm"]').forEach(b => b.addEventListener('click', async () => {
          const app = b.dataset.app; const box = b.closest('.lk-code'); const code = (box.querySelector('input').value || '').replace(/[^0-9]/g, '');
          const custom = (el.querySelector('#lkUrl').value || '').trim();
          if (code.length !== 6) { box.querySelector('.lk-msg').textContent = 'الكود 6 أرقام'; return; }
          b.disabled = true;
          const r = await (await fetch('/api/links', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'confirm', app, code, request_id: box.dataset.rid || '', url: custom || undefined }) })).json().catch(() => ({}));
          b.disabled = false;
          if (r.ok && r.linked) { toast('اتربط'); await refresh(); return; }
          box.querySelector('.lk-msg').textContent = r.error === 'bad_code' ? 'الكود غلط' : 'الكود انتهى أو اتستخدم، اطلب ربط تاني';
        }));
        el.querySelectorAll('[data-act="disconnect"]').forEach(b => b.addEventListener('click', async () => {
          if (!confirm('فصل التطبيق يلغي المفتاح عند الطرفين. نكمل؟')) return;
          b.disabled = true;
          const r = await (await fetch('/api/links', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'disconnect', app: b.dataset.app }) })).json().catch(() => ({}));
          b.disabled = false;
          toast(r.ok ? (r.revoked ? 'اتفصل والمفتاح اتلغى عند الطرفين' : 'اتفصل من عندنا، التطبيق كان مقفول') : 'مش اتفصل', !!r.ok);
          await refresh();
        }));
      };
      const refresh = async () => { el.querySelector('#lkList').innerHTML = '<div class="note">بيدوّر على التطبيقات…</div>'; try { paint(await (await fetch('/api/links')).json()); } catch (e) { el.querySelector('#lkList').innerHTML = '<div class="note">مقدرناش نقرا حالة التطبيقات</div>'; } };
      el.innerHTML = `<div class="panel"><h2>${icon('link', 20)} ربط التطبيقات</h2>`
        + `<div class="note" style="margin:0 0 10px">التطبيقات على نفس الجهاز بتظهر لوحدها: لو شغالة ولسه مش مربوطة اضغط «ربط». الربط بيعمل مفتاح خاص بيك جوّه قاعدة بياناتنا، مش في ملف، ومش بيظهر في أي شاشة تاني. تطبيق على جهاز تاني: اكتب عنوانه تحت الأول.</div>`
        + `<div class="lk-url"><input id="lkUrl" class="lk-in" placeholder="عنوان تطبيق على جهاز تاني (اختياري) — مثال http://192.168.1.20:3003" aria-label="عنوان التطبيق"><button class="lk-btn" id="lkScan">دوّر تاني</button></div>`
        + `<div id="lkList"><div class="note">بيدوّر على التطبيقات…</div></div></div>`;
      el.querySelector('#lkScan').addEventListener('click', () => refresh());
      await refresh();
    }
  },
  auditlog: {
    title: 'سجل الإجراءات',
    async render(el) {
      const d = await (await fetch('/api/auditlog')).json();
      const ACT_AR = { login: 'تسجيل دخول', login_failed: 'محاولة دخول فاشلة', setting_change: 'تعديل إعداد', password_change: 'تغيير كلمة المرور', user_create: 'إضافة مستخدم', user_toggle: 'تفعيل/تعطيل مستخدم', user_password_reset: 'إعادة تعيين كلمة مرور', role_perms_update: 'تعديل صلاحيات', feedback: 'ملاحظة من فرع', backup_download: 'تنزيل نسخة احتياطية', backup_restore: 'استعادة نسخة احتياطية', targets_update: 'تحديث أهداف الإدارة', menu_update: 'تحديث قائمة الطعام', export_csv: 'تصدير جدول إكسل' };
      el.innerHTML = `
      <div class="note" style="margin-bottom:12px">آخر 100 إجراء: تسجيل دخول، تعديل صلاحيات، إدارة مستخدمين، تعديل أسعار.</div>
      <div class="panel"><h2>${icon('note', 20)} السجل</h2>
      <div class="scroll-x"><table>
        <thead><tr><th>الوقت</th><th>المستخدم</th><th>الإجراء</th><th>التفاصيل</th></tr></thead>
        <tbody>${d.rows.map(r => `<tr><td style="white-space:nowrap">${esc(String(r.ts).slice(0, 16).replace('T', ' '))}</td><td>${esc(userAr(r.username))}</td><td>${esc(ACT_AR[r.action] || r.action)}</td><td>${esc(r.details || '')}</td></tr>`).join('') || '<tr><td colspan="4" style="text-align:center;color:var(--muted)">لا يوجد</td></tr>'}</tbody>
      </table></div></div>`;
    }
  },
  profile: {
    title: 'حسابي',
    async render(el) {
      const me = await (await fetch('/api/me')).json();
      const GUIDES = {
        owner: ['تبدأ يومك من "نظرة عامة": 5 أرقام أول شاشة وتحتها الاستثناءات بس - مفيش حاجة تستاهل انتباهك مش هتظهر.', '"مقارنة الفروع" بترتب الفروع على نفس المقاييس: مبيعات/ساعة، تكلفة أكل٪، هالك٪. الأحمر يعني أضعف من باقي الفروع.', '"التنبيهات" فيها بس اللي محتاج قرار أو تدخل. التحليلات كلها اقتراحية - مفيش حاجة بتتغير لوحدها.', 'الأرقام اللي عليها "تجريبي" لسه من بيانات العرض، واللي عليها "مباشر" جاية من الكاشير والتكاليف لحظيًا.'],
        admin: ['"الحسابات والمالية" فيها ربح/خسارة والتدفق النقدي: كاش الديليفري مقابل مستحقات الموردين.', '"مراقبة التكاليف" بتقارن التكلفة النظرية بالفعلية وبتبين الهالك وأسبابه.', 'تقدر تصدّر من أي شاشة فيها زرار تصدير - التصدير بيتسجل في سجل الإجراءات.'],
        branch_manager: ['شاشاتك مقصورة على فرعك بس: الطلبات والتوصيل، الموارد البشرية (إجماليات)، المخزون، والتنبيهات.', 'تابع "الطلبات والتوصيل" للتأخيرات، و"المخزون" للنواقص - أي حاجة محتاجة تدخل هتلاقيها في "التنبيهات".'],
        hr_manager: ['"الموارد البشرية" هنا إجماليات فروع بس - بيانات الموظفين الفردية والرواتب في تطبيق تقويم (خصوصية).', 'لو نسبة العمالة عدّت الهدف هتلاقيها في الاستثناءات.'],
        viewer: ['شاشة "نظرة عامة" للمتابعة بس، و"التنبيهات" للاستثناءات. مفيش صلاحية تعديل أو تصدير.'],
      };
      const guide = GUIDES[me.role] || GUIDES.viewer;
      el.innerHTML = `<div class="acct-grid">
      <div class="panel" style="max-width:420px"><h2>${icon('user', 20)} ${esc(me.name)} <span class="badge info">${esc(me.roleLabel)}</span></h2>
      ${me.mustChange ? '<div class="note" style="color:var(--amber)">لازم تغيّر كلمة المرور قبل استخدام اللوحة.</div>' : ''}
      <div class="note" style="margin-bottom:10px">اسم المستخدم: <b>${esc(me.username)}</b>${me.branch ? ' · الفرع: <b>' + esc(me.branch) + '</b>' : ''}</div>
      <div style="display:flex;flex-direction:column;gap:8px;max-width:280px">
        <input type="password" id="pf-current" class="search-inp" placeholder="كلمة المرور الحالية">
        <input type="password" id="pf-next" class="search-inp" placeholder="كلمة المرور الجديدة (10 أحرف فأكثر)">
        <button class="btn-save" id="pf-save">تغيير كلمة المرور</button>
        <button class="chip" id="pf-tour" style="min-height:44px">إعادة جولة التطبيق</button>
      </div></div>
      <div class="panel" style="max-width:420px"><h2>${icon('bell', 20)} الإبلاغ عن مشكلة</h2>
        <div class="note" style="margin-bottom:8px">وصف المشكلة يوصل للمالك في سجل الإجراءات مع اسم الشاشة. مفيش بيانات تتبعت غير الوصف.</div>
        <div style="display:flex;flex-direction:column;gap:8px">
          <textarea id="fb-msg" class="search-inp" rows="3" placeholder="اكتب المشكلة اللي قابلتك..." style="resize:vertical"></textarea>
          <button class="btn-save" id="fb-send">إرسال البلاغ</button>
        </div></div>
      <div class="panel" style="max-width:420px"><h2>${icon('trophy', 20)} دليل الشغل - دور ${esc(me.roleLabel || me.role)}</h2>
        ${guide.map(g => `<div class="note" style="margin-bottom:8px">• ${esc(g)}</div>`).join('')}
        <div class="note">الجولة التفاعلية بتوضح كل شاشة بسرعة - زرار "إعادة جولة التطبيق" فوق.</div></div>
      ${me.role === 'owner' ? `<div class="panel" style="max-width:420px"><h2>${icon('scale', 20)} النسخ الاحتياطي</h2>
        <div class="note" style="margin-bottom:8px">نسخة كاملة من قاعدة بيانات التطبيق (المستخدمون، الصلاحيات، السجل). حمّلها دوريًا قبل أي تحديث.</div>
        <div style="display:flex;flex-direction:column;gap:8px;max-width:280px">
          <a class="chip" href="/api/backup" download style="text-align:center;min-height:44px;display:flex;align-items:center;justify-content:center">تنزيل نسخة احتياطية</a>
          <input type="file" id="bk-file" aria-label="ملف النسخة الاحتياطية" accept=".db" style="font-size:var(--fh-fs-13)">
          <button class="chip" id="bk-restore" style="min-height:44px">استعادة من ملف</button>
          <div class="note" id="bk-note"></div>
        </div></div>` : ''}</div>`;
      el.querySelector('#pf-tour').addEventListener('click', () => window.startTour());
      el.querySelector('#fb-send').addEventListener('click', async () => {
        const msg = el.querySelector('#fb-msg').value.trim();
        if (msg.length < 3) { toast('اكتب وصف المشكلة أولاً', false); return; }
        const r = await (await fetch('/api/feedback', { method: 'POST', body: JSON.stringify({ message: msg, screen: 'حسابي' }) })).json();
        if (r.ok) { toast('وصل البلاغ، شكراً'); el.querySelector('#fb-msg').value = ''; } else toast(r.error || 'خطأ', false);
      });
      const bkBtn = el.querySelector('#bk-restore');
      if (bkBtn) bkBtn.addEventListener('click', async () => {
        const f = el.querySelector('#bk-file').files[0];
        const note = el.querySelector('#bk-note');
        if (!f) { note.textContent = 'اختار ملف النسخة الأول'; return; }
        if (!(await askConfirm('استعادة النسخة هتبدل كل بيانات التطبيق الحالية. متأكد؟'))) return;
        const r = await fetch('/api/backup/restore', { method: 'POST', body: await f.arrayBuffer() });
        const j = await r.json().catch(() => ({}));
        note.textContent = j.ok ? ('تمت الاستعادة. ' + (j.note || '')) : ('فشل: ' + (j.error || ''));
        if (j.ok) setTimeout(() => location.href = '/login.html', 1500);
      });
      el.querySelector('#pf-save').addEventListener('click', async () => {
        const r = await (await fetch('/api/profile', { method: 'POST', body: JSON.stringify({ current: el.querySelector('#pf-current').value, next: el.querySelector('#pf-next').value }) })).json();
        if (r.ok) { toast('تم تغيير كلمة المرور'); location.href = '/'; } else toast(r.error || 'خطأ', false);
      });
    }
  },
});
let menuBranch = '', menuQ = '';
window.filterMenu = function (bid) { menuBranch = bid; applyMenuFilter(); };
window.filterMf = function () {
  const q = (document.getElementById('mf-search') || { value: '' }).value.trim();
  const c = (document.getElementById('mf-cat') || { value: '' }).value;
  document.querySelectorAll('#mf-table tr[data-cat]').forEach(tr => {
    tr.style.display = (!q || tr.textContent.includes(q)) && (!c || tr.dataset.cat === c) ? '' : 'none';
  });
};
window.searchMenu = function (q) { menuQ = q.trim(); applyMenuFilter(); };
function applyMenuFilter() {
  document.querySelectorAll('.menu-edit tr[data-id]').forEach(tr => {
    const okB = !menuBranch || tr.dataset.branch === menuBranch;
    const okQ = !menuQ || tr.children[0].textContent.includes(menuQ);
    tr.style.display = okB && okQ ? '' : 'none';
  });
}
window.searchEmp = function (q) {
  q = q.trim();
  document.querySelectorAll('#emp-tbody tr').forEach(tr => {
    tr.style.display = !q || tr.textContent.includes(q) ? '' : 'none';
  });
};
window.copySummary = async function () {
  const d = window._ov; if (!d) return;
  const k = d.kpis;
  const liveTag = d.liveSales ? '(مباشر من التكاليف)' : '(بيانات تجريبية)';
  const lb = window._cmp ? [...window._cmp.branches].sort((a, b) => b.rev_day - a.rev_day) : [];
  const best = lb[0], worst = lb[lb.length - 1];
  const foodCost = (k.cost30 || 0) > 0 && k.revenue30 ? (k.cost30 / k.revenue30 * 100).toFixed(1) : '—';
  const lines = [
    `ملخص نور البحر - ${new Intl.DateTimeFormat('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date())}`,
    `• إيراد اليوم: ${egpMoney(k.revenueToday)} ${d.dailyLive ? liveTag : ''}`,
    `• إيراد ${PL()}: ${egpMoney(k.revenue30)} ${liveTag}`,
    `• تكلفة الأكل: ${foodCost}٪`,
    k.primePct != null ? `• التكلفة الأولية: ${(k.primePct * 100).toFixed(1)}٪ ${k.laborLive ? '(تكلفة مباشرة + رواتب حقيقية)' : '(تكلفة مباشرة + رواتب تجريبية)'}` : '',
    best ? `• أفضل فرع: فرع ${best.name} (${money(best.rev_day, best.currency)}/يوم)` : '',
    worst && worst !== best ? `• أضعف فرع: فرع ${worst.name} (${money(worst.rev_day, worst.currency)}/يوم)` : '',
    d.orderTypes && d.liveSales ? '• المبيعات حسب النوع: ' + Object.entries(d.orderTypes).filter(([, o]) => o.orders > 0).map(([t, o]) => `${OT_LBL[t] || t} ${fmtN(o.orders)} (${egpMoney(o.revenue)})`).join(' · ') : '',
    d.newVsReturning && d.newVsReturning.live ? `• عملاء: ${fmtN(d.newVsReturning.new)} جديد · ${fmtN(d.newVsReturning.returning)} متكرر${d.newVsReturning.repeat_rate != null ? ` (تكرار ${(d.newVsReturning.repeat_rate * 100).toFixed(0)}٪)` : ''}` : '',
    `• تنبيهات: ${fmtN(k.lowStock + k.lowProducts)} مخزون منخفض · ${fmtN(k.openComplaints)} شكوى مفتوحة`,
    d.liveSales ? '' : '(بيانات تجريبية للعرض)',
  ].filter(Boolean).join('\n');
  try { await navigator.clipboard.writeText(lines); toast('تم نسخ الملخص - الصقه في واتساب'); }
  catch {
    const ta = document.createElement('textarea');
    ta.value = lines; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast('تم نسخ الملخص - الصقه في واتساب'); } catch { toast('تعذر النسخ', false); }
    ta.remove();
  }
};
function animateKpis() {
  document.querySelectorAll('.kpi .k-value, .hero .h-value').forEach(el => {
    const txt = el.textContent;
    const m = txt.match(/^([\d,]+(\.\d+)?)(.*)$/);
    if (!m) return;
    const target = parseFloat(m[1].replace(/,/g, ''));
    if (!isFinite(target) || target <= 0) return;
    const suffix = m[3];
    const dec = m[2] ? m[2].length - 1 : 0;
    const t0 = performance.now(), dur = 600;
    const stepFn = (t) => {
      const p = Math.min(1, (t - t0) / dur);
      const v = target * (1 - Math.pow(1 - p, 3));
      el.textContent = fmtN(dec ? Number(v.toFixed(dec)) : Math.round(v), dec) + suffix;
      if (p < 1) requestAnimationFrame(stepFn); else el.textContent = txt;
    };
    requestAnimationFrame(stepFn);
  });
}
function toast(msg, ok = true) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  t.style.borderColor = ok ? 'var(--gold)' : 'var(--red)';
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2600);
}
async function refreshAlertBadge() {
  try {
    const res = await fetch('/api/alerts?days=' + PERIOD);
    if (res.status === 401) return;
    const d = await res.json();
    const btn = document.querySelector('.nav-btn[data-tab="alerts"]');
    const n = (d.alerts || []).filter(a => a.severity === 'bad').length;
    btn.innerHTML = icon('bell', 17) + ' التنبيهات' + (n ? ` <span class="nav-badge">${n}</span>` : '');
    if (window.FHShell) FHShell.setAlerts((d.alerts || []).slice(0, 12).map(x => ({ t: (x.branch ? 'فرع ' + x.branch + ': ' : '') + (x.text || x.type || '') })));
  } catch {}
}



/* first-run tour (skippable, persisted per browser) */
(function initTour() {
  const STEPS = [
    { ic: 'layout-dashboard', t: 'أهلاً بيك في لوحة نور البحر', p: 'أول 5 أرقام مهمين بيظهروا قدامك فورًا: إيراد اليوم، تكلفة الأكل، الرواتب، أضعف فرع، ونسبة العمالة. وتحتهم ملخص كل فرع.' },
    { ic: 'search', t: 'البحث السريع', p: 'اضغط / في أي وقت واكتب اسم شاشة أو فرع أو صنف من القايمة — هتوصله في ثانية.' },
    { ic: 'bell', t: 'التنبيهات', p: 'بنوريك الاستثناءات بس: تأخير التوصيل، هامش الربح، الجودة. لو مفيش حاجة تستاهل انتباهك، مش هنزعجك.' },
    { ic: 'refresh-cw', t: 'تحديث تلقائي وبيانات صادقة', p: 'الأرقام بتتحدث لوحدها كل دقيقة. وعلامة «تجريبي» معناها البيانات لسه تجريبية لحد ما الأنظمة الحقيقية توصل — مفيش رقم بيتعرض من غير مصدر واضح.' }
  ];
  const STEPS_EN = [
    { ic: 'layout-dashboard', t: 'Welcome to the Nour El Bahr dashboard', p: 'The first 5 key numbers appear right away: today\'s revenue, food cost, payroll, weakest branch, and labor %. Below them is a summary of each branch.' },
    { ic: 'search', t: 'Quick search', p: 'Press / anytime and type a screen, branch or item name - you will get there in a second.' },
    { ic: 'bell', t: 'Alerts', p: 'We only show you exceptions: delivery delays, profit margin, quality. If nothing needs your attention, we will not bother you.' },
    { ic: 'refresh-cw', t: 'Auto refresh and honest data', p: 'Numbers refresh by themselves every minute. A "Demo" badge means the data is still demo until the real systems connect - no number is shown without a clear source.' }
  ];
  const EN = () => window.FH_LANG === 'en';
  let overlay = null, idx = 0;
  function draw() {
    const s = (EN() ? STEPS_EN : STEPS)[idx];
    overlay.innerHTML = '<div class="tour-card">'
      + '<div class="tour-ic">' + icon(s.ic, 34) + '</div>'
      + '<h3>' + s.t + '</h3><p>' + s.p + '</p>'
      + '<div class="tour-steps">' + STEPS.map((_, i) => '<i class="' + (i === idx ? 'on' : '') + '"></i>').join('') + '</div>'
      + '<div class="tour-actions">'
      + '<button class="tour-skip" id="tour-skip">' + (EN() ? 'Skip tour' : 'تخطي الجولة') + '</button>'
      + '<button class="btn-save" id="tour-next">' + (idx === STEPS.length - 1 ? (EN() ? 'Start working' : 'ابدأ الشغل') : (EN() ? 'Next' : 'التالي')) + '</button>'
      + '</div></div>';
    overlay.querySelector('#tour-skip').onclick = close;
    overlay.querySelector('#tour-next').onclick = () => { idx++; idx >= STEPS.length ? close() : draw(); };
  }
  function open() {
    if (overlay) return;
    overlay = document.createElement('div');
    overlay.className = 'tour-overlay';
    overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
    idx = 0; draw();
    document.body.appendChild(overlay);
  }
  function close() {
    localStorage.setItem('fh_tour_done', '1');
    overlay?.remove(); overlay = null;
  }
  window.startTour = () => { localStorage.removeItem('fh_tour_done'); open(); };
  window.maybeStartTour = () => { if (!localStorage.getItem('fh_tour_done')) open(); };
})();

function skeletonHTML(tabName) {
  let inner;
  if (tabName === 'overview') {
    inner = '<div class="skel-hero">' + '<div class="skel"></div>'.repeat(6) + '</div>'
      + '<div class="skel-cards">' + '<div class="skel"></div>'.repeat(2) + '</div>';
  } else {
    inner = '<div class="skel-chips">' + '<div class="skel"></div>'.repeat(4) + '</div>'
      + '<div class="skel-rows">' + '<div class="skel"></div>'.repeat(8) + '</div>';
  }
  return inner + '<div class="skel-note">جاري تحميل البيانات…</div>';
}


// KPI / hero cards drill down: open the tab that holds the detail, or scroll to the detail panel on the same tab
const DRILL_MAP = [
  [/عملاء|احتفاظ|إنفاق العميل/, 'customers'],
  [/أضعف فرع|أفضل فرع|إيراد اليوم/, 'compare'],
  [/العمالة|الرواتب/, 'finance'],
  [/تكلفة|استهلاك|مشتريات|هالك|مجمل الربح|التكلفة الأولية|هامش/, 'costs'],
  [/فواتير|الفاتورة|ملغية|إلغاء|توصيل|استلام|زمن|رسوم/, 'orders'],
  [/مخزون|أصناف|صلاحية/, 'inventory'],
  [/شكاوى|تقييم|جودة/, 'quality'],
  [/حضور|موظف/, 'hr'],
  [/تنبيه/, 'alerts'],
];
function makeCardsDrill(tabName) {
  const c = document.getElementById('content'); if (!c) return;
  c.querySelectorAll('.kpi, .hero').forEach(card => {
    if (card.dataset.drill || card.closest('button,a,[role=button]') || getComputedStyle(card).cursor === 'pointer') return;
    const label = ((card.querySelector('.k-label,.h-label') || card).textContent || '').trim();
    const hit = DRILL_MAP.find(([re]) => re.test(label));
    if (!hit) return;
    const target = hit[1];
    if (target !== tabName && !(document.querySelector(`.nav-btn[data-tab="${target}"]`))) return; // role has no access to that tab
    card.dataset.drill = target;
    card.classList.add('drill'); card.setAttribute('role', 'button'); card.tabIndex = 0;
    const go = () => {
      if (target !== tabName) { currentTab = target; renderTab(target); return; }
      let row = card; while (row.parentElement && row.parentElement !== c) row = row.parentElement;
      let p = row.nextElementSibling; while (p && !p.classList.contains('panel')) p = p.nextElementSibling;
      p = p || c.querySelector('.panel'); if (!p) return;
      p.scrollIntoView({ behavior: 'smooth', block: 'start' });
      p.classList.add('flash'); setTimeout(() => p.classList.remove('flash'), 1400);
    };
    card.addEventListener('click', go);
    card.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
  });
}
// rows / bars / list items drill down (exceptions, bar rows, table rows): go to the related tab, or flash the row when already there
const NO_ROW_DRILL = new Set(['users', 'roles', 'targets', 'settings', 'auditlog', 'profile', 'menu']);
function makeRowsDrill(tabName) {
  const c = document.getElementById('content'); if (!c || NO_ROW_DRILL.has(tabName)) return;
  const brs = ((window._cmp && window._cmp.branches) || []).map(b => b.name).filter(Boolean);
  const hasTab = t => !!document.querySelector(`.nav-btn[data-tab="${t}"]`) && getComputedStyle(document.querySelector(`.nav-btn[data-tab="${t}"]`)).display !== 'none';
  c.querySelectorAll('.exc-row, .bar-row, .league-row, tbody tr, .alerts-strip .note').forEach(row => {
    if (row.dataset.drill || row.dataset.rowdrill || row.querySelector('th,button,a,input,select,textarea') || getComputedStyle(row).cursor === 'pointer') return;
    const txt = (row.textContent || '').trim();
    if (!txt) return;
    let target = null;
    if (row.matches('.alerts-strip .note')) target = 'alerts';
    else if (row.closest('.alerts-strip') && row.querySelector('.exc-type')) target = /جودة|تفتيش|شكو/.test(row.querySelector('.exc-type').textContent) ? 'quality' : /مخزون|صلاحية/.test(txt) ? 'inventory' : 'alerts';
    else { const hit = DRILL_MAP.find(([re]) => re.test(txt)); if (hit) target = hit[1]; else if (brs.some(n => txt.includes(n))) target = 'compare'; }
    if (target && target !== tabName && !hasTab(target)) target = null;
    row.dataset.rowdrill = target || 'flash';
    row.classList.add('drill-row'); row.setAttribute('role', 'button'); row.tabIndex = 0;
    const go = () => {
      if (target && target !== tabName) { currentTab = target; renderTab(target); return; }
      row.classList.add('flash'); setTimeout(() => row.classList.remove('flash'), 1400);
      if (row.matches('.exc-row,.bar-row')) { const t = txt.replace(/\s+/g, ' ').slice(0, 140); if (t) toast(t); }
    };
    row.addEventListener('click', go);
    row.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
  });
}
async function renderTab(name, push, silent) {
  // v2.24: تبويب ميزته مقفولة مش بيتفتح حتى من الرابط
  const fxFlags = (window.ME && window.ME.flags) || {};
  if (name !== 'profile' && fxFlags[name] === false && TABS[name]) { toast('الميزة دي مقفولة', false); name = 'overview'; push = false; }
  name = TABS[name] ? name : 'overview';
  if (push !== false && ('#' + name) !== location.hash) { try { history.pushState(null, '', '#' + name); } catch {} }
  const tab = TABS[name];
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
  $('#page-title').textContent = window.FH_T ? FH_T('tab.' + name, tab.title) : tab.title;
  if (!silent) $('#content').innerHTML = skeletonHTML(name);
  try {
    await tab.render($('#content'));
    if (window.FH_APPLY_CONTENT) FH_APPLY_CONTENT();
  } catch (e) {
    if (e && e.message === 'auth') return;
    $('#content').innerHTML = '<div class="panel" style="text-align:center;padding:36px 20px">'
      + '<div style="font-size:var(--fh-fs-15);font-weight:700;margin-bottom:8px">مقدرناش نحمّل البيانات</div>'
      + '<div style="color:var(--muted,#888);font-size:var(--fh-fs-13);margin-bottom:18px">خطأ في السيرفر: ' + String((e && e.message) || 'خطأ غير معروف').replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c])) + '</div>'
      + '<button class="btn-save" id="tab-retry" style="padding:10px 28px">حاول تاني</button></div>';
    const rb = document.getElementById('tab-retry');
    if (rb) rb.addEventListener('click', () => renderTab(name, false));
    return;
  }
  const __df = document.getElementById('demo-flag'); if (__df) __df.hidden = !(name === 'overview' && window.__ovLive === false);
  if (FILTER_TABS.includes(name)) { $('#content').insertAdjacentHTML('afterbegin', periodBarHTML()); bindPeriodBar($('#content')); if (window.FH_APPLY_CONTENT) FH_APPLY_CONTENT(); }
  document.querySelectorAll('#content .panel table:not(.ana-heat):not(.ana-cmp)').forEach(t => { const hs = [...t.querySelectorAll('tr:first-child th')].map(h => h.textContent.trim()); if (!hs.length) return; t.classList.add('rt'); t.querySelectorAll('tr').forEach(tr => { [...tr.children].forEach((td, i) => { if (td.tagName === 'TD' && hs[i]) td.setAttribute('data-label', hs[i]); }); }); });
  animateKpis();
  if (window.FHREC) FHREC.attach(name);
  makeCardsDrill(name); makeRowsDrill(name);
  refreshAlertBadge();
  if (window.syncBottomBar) window.syncBottomBar();
  if (name === 'overview' && window.maybeStartTour) window.maybeStartTour();
  localStorage.setItem('fh_tab', name);
  $('#updated').textContent = (window.FH_T ? FH_T('updated', 'آخر تحديث: ') : 'آخر تحديث: ') + new Intl.DateTimeFormat(window.FH_LOCALE ? FH_LOCALE() : 'ar-EG-u-nu-latn', { hour: 'numeric', minute: '2-digit' }).format(new Date());
}
document.querySelectorAll('.nav-btn').forEach(btn => {
  if (btn.dataset.icon && !btn.querySelector('.ic')) btn.insertAdjacentHTML('afterbegin', icon(btn.dataset.icon, 17) + ' ');
  if (!btn.dataset.tab) return; // زرار المساعد مش تاب - له معالج لوحده
  btn.addEventListener('click', () => { currentTab = btn.dataset.tab; renderTab(currentTab); });
});
// mobile bottom bar: quick tabs + "المزيد" sheet listing the rest (respects role visibility)
(function initBottomBar() {
  const bb = document.getElementById('bottombar');
  if (!bb) return;
  const sheet = document.getElementById('bb-sheet'), list = document.getElementById('bb-sheet-list');
  const quick = ['overview', 'orders', 'alerts', 'finance'];
  bb.querySelectorAll('.bb-btn[data-icon]').forEach(btn => {
    const ic = btn.querySelector('.bb-ic');
    if (ic && !ic.innerHTML) ic.innerHTML = icon(btn.dataset.icon, 20);
  });
  bb.querySelectorAll('.bb-btn[data-tab]').forEach(btn => {
    btn.addEventListener('click', () => { currentTab = btn.dataset.tab; renderTab(currentTab); });
  });
  window.syncBottomBar = () => {
    bb.querySelectorAll('.bb-btn[data-tab]').forEach(btn => {
      const nav = document.querySelector(`.nav-btn[data-tab="${btn.dataset.tab}"]`);
      btn.style.display = nav && nav.style.display === 'none' ? 'none' : '';
      btn.classList.toggle('active', currentTab === btn.dataset.tab);
    });
    const badge = document.getElementById('bb-alert-count');
    if (badge) { const n = (window._al && window._al.alerts ? window._al.alerts.filter(a => a.severity === 'bad').length : 0); badge.hidden = !n; badge.textContent = n > 99 ? '99+' : String(n); }
  };
  document.getElementById('bb-more').addEventListener('click', () => {
    list.innerHTML = '';
    // المساعد الذكي أول حاجة في القائمة على الموبايل (الشريط الجانبي مخفي هناك)
    const aiNav = document.getElementById('ai-nav-btn');
    if (aiNav && !aiNav.hidden) {
      const c = aiNav.cloneNode(true);
      c.removeAttribute('id'); c.hidden = false; c.style.display = '';
      c.addEventListener('click', () => { sheet.hidden = true; aiNav.click(); });
      list.appendChild(c);
    }
    document.querySelectorAll('.nav-btn[data-tab]').forEach(nb => {
      if (nb.style.display === 'none' || quick.includes(nb.dataset.tab)) return;
      const c = nb.cloneNode(true);
      if (c.dataset.icon && !c.querySelector('svg.ic')) c.insertAdjacentHTML('afterbegin', icon(c.dataset.icon, 18));
      c.addEventListener('click', () => { sheet.hidden = true; currentTab = c.dataset.tab; renderTab(currentTab); });
      list.appendChild(c);
    });
    sheet.hidden = false;
  });
  document.getElementById('bb-sheet-close').addEventListener('click', () => { sheet.hidden = true; });
  sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.hidden = true; });
})();
$('#content').addEventListener('click', (e) => {
  if (e.target.classList.contains('quad-more')) { const q0 = e.target.dataset.q; const rest = document.querySelector('.quad-rest[data-q="' + q0 + '"]'); if (rest) { const open = rest.style.display !== 'none'; rest.style.display = open ? 'none' : 'block'; e.target.textContent = open ? e.target.textContent.replace('إخفاء', 'عرض الكل ') : 'إخفاء الباقي'; } }
  if (e.target.id === 'copy-summary') copySummary();
  if (e.target.classList.contains('btn-prod-save')) saveProduct(e.target);
});
$('#content').addEventListener('input', (e) => {
  if (e.target.id === 'menu-search') searchMenu(e.target.value);
  if (e.target.id === 'mf-search' || e.target.id === 'mf-cat') filterMf();
  if (e.target.id === 'emp-search') searchEmp(e.target.value);
});
$('#content').addEventListener('change', (e) => {
  if (e.target.classList.contains('branch-sel')) filterMenu(e.target.value);
});

function exportCSV(btn) {
  const panel = btn.closest('.panel');
  const table = panel && panel.querySelector('table');
  if (!table) { toast('لا يوجد جدول للتصدير', false); return; }
  const rows = [...table.querySelectorAll('tr')].filter(tr => tr.style.display !== 'none');
  const csv = '\ufeff' + rows.map(tr =>
    [...tr.querySelectorAll('th,td')].map(c => '"' + c.textContent.trim().replace(/"/g, '""') + '"').join(',')
  ).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const title = (panel.querySelector('h2') ? panel.querySelector('h2').textContent.trim().replace(/تصدير جدول إكسل/, '') : 'بيانات');
  a.download = 'بيت-الأسماك-' + title.replace(/\s+/g, '-') + '.csv';
  a.click();
  URL.revokeObjectURL(a.href);
  toast('تم تنزيل الجدول (يفتح في إكسل)');
}
$('#content').addEventListener('click', (e) => {
  if (e.target.classList.contains('csv-btn')) exportCSV(e.target);
});

let autoTimer = null;
// اللحظية: التحديث التلقائي شغال افتراضيًا على النظرة العامة (كان مقفول افتراضيًا وكل 60 ثانية)
// الفاصل بقى 15 ثانية، وبيتوقف وهو مشغّل تاب تاني أو الصفحة مش ظاهرة، والزرار لسه بيقفل/يفتح زي الأول
const AUTO_MS = 15000;
function setAuto(on) {
  localStorage.setItem('fh_autorefresh', on ? '1' : '0');
  $('#autorefresh').classList.toggle('on', on);
  clearInterval(autoTimer);
  if (on) autoTimer = setInterval(() => { if (document.hidden) return; if (currentTab !== 'overview') return; renderTab(currentTab, false, true); }, AUTO_MS);
}
$('#autorefresh').addEventListener('click', () => setAuto(!$('#autorefresh').classList.contains('on')));
if (localStorage.getItem('fh_autorefresh') !== '0') setAuto(true);
// المظهر بقى في الدايرة المشتركة (shared/fh-ui.js): زرار الثيم القديم اتشال
$('#refresh').addEventListener('click', () => renderTab(currentTab));
$('#today').textContent = new Intl.DateTimeFormat(window.FH_LOCALE ? FH_LOCALE() : 'ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
let currentTab = new URLSearchParams(location.search).get('tab') || location.hash.slice(1) || localStorage.getItem('fh_tab') || 'overview';
window.addEventListener('popstate', () => {
  const n = location.hash.slice(1);
  if (n && n !== currentTab) { currentTab = n; renderTab(currentTab, false); }
});
// v2.24: الشريط بيتبع سجل الميزات — ميزة مقفولة = تبويبها مش موجود
function applyNav(me) {
  document.querySelectorAll('.nav-btn[data-tab]').forEach(b => {
    const t = b.dataset.tab;
    const ownerOnly = b.dataset.role === 'owner';
    const roleOk = ownerOnly ? me.role === 'owner' : true;
    const featOk = t === 'profile' ? true : (!me.features || me.features.includes(t));
    b.style.display = (roleOk && featOk) ? '' : 'none';
  });
}
async function boot() {
  try { const j = await fetch('/api/settings').then(r => r.ok ? r.json() : null); const v = j && j.settings && j.settings.fx_egp_per_kwd; if (v && Number(v.value) > 0) FX_RATE = Number(v.value); } catch (e) {}
  try {
    const res = await fetch('/api/me');
    if (res.status === 401) { location.href = '/login.html'; return; }
    const me = await res.json();
    window.ME = me;
    applyNav(me);
    const chip = $('#user-chip');
    if (chip) chip.textContent = me.branch ? me.branch : 'المركز';
    setTimeout(() => { const n = document.getElementById('bellN'); if (n && !n.hidden) n.dataset.wide = (n.textContent.trim().length >= 3 ? '1' : '0'); }, 800);
    const __bs = document.getElementById('brSel');
    if (__bs) __bs.addEventListener('change', () => { const l = document.getElementById('brLbl'); if (l) l.textContent = __bs.options[__bs.selectedIndex].text; });  // v3.44: المكان بدل تكرار «الاسم · الدور» (الاسم بقى في سطر العنوان زي الهب)
    const __aul = document.getElementById('app-user-line');
    if (__aul) __aul.textContent = 'المالك' + (me.name && me.name !== (me.roleLabel || '') ? ' — ' + me.name : '');  // v3.44: نفس نمط الهب «اسم التطبيق — اسم اليوزر»
    /* v3.56: المحاذاة بقت من الستايل المشترك (top ثابت = أعلى اللوجو) */
    if (me.mustChange) currentTab = 'profile';
    else if (me.features && !me.features.includes(currentTab) && currentTab !== 'profile') currentTab = me.features[0] || 'profile';
    renderTab(currentTab);
  } catch (e) { renderTab(currentTab); }
}
$('#logout-btn').addEventListener('click', async () => { await fetch('/api/logout', { method: 'POST' }); location.href = '/login.html'; });
// global search (/): screens, branches, menu items, alerts - navigates to the right tab
(function initGlobalSearch() {
  const inp = $('#gsearch'), box = $('#gsearch-results');
  if (!inp || !box) return;
  let idx = null, sel = 0, items = [];
  const build = async () => {
    if (idx) return idx;
    idx = [];
    const feats = (window.ME && window.ME.features) || Object.keys(TABS);
    Object.entries(TABS).forEach(([id, t]) => { if (feats.includes(id) || id === 'profile') idx.push({ type: 'شاشة', label: t.title, tab: id }); });
    const safe = async (tab, fn) => { try { fn(await load(tab)); } catch (e) {} };
    await safe('overview', d => (d.byBranch || []).forEach(b => idx.push({ type: 'فرع', label: 'فرع ' + b.name, tab: 'compare' })));
    await safe('menu', d => (d.products || []).forEach(p => idx.push({ type: 'صنف', label: p.name, tab: 'menu', extra: p.branch_name || '' })));
    await safe('alerts', d => (d.alerts || []).slice(0, 60).forEach(x => idx.push({ type: 'تنبيه', label: x.details || x.type, tab: 'alerts', extra: x.branch || '' })));
    return idx;
  };
  const recent = () => { try { return JSON.parse(localStorage.getItem('fh_gs_recent') || '[]'); } catch (e) { return []; } };
  const favs = () => { try { return JSON.parse(localStorage.getItem('fh_gs_favs') || '[]'); } catch (e) { return []; } };
  const toggleFav = (label) => { const f = favs(); const i = f.indexOf(label); if (i >= 0) f.splice(i, 1); else f.unshift(label); localStorage.setItem('fh_gs_favs', JSON.stringify(f.slice(0, 6))); };
  const pushRecent = (it) => { const r = recent().filter(x => x.label !== it.label); r.unshift(it.label); localStorage.setItem('fh_gs_recent', JSON.stringify(r.slice(0, 5))); };
  const render = () => {
    const q = inp.value.trim();
    if (!idx) { box.hidden = false; box.innerHTML = '<div class="gs-empty">جاري التحميل…</div>'; return; }
    if (q) items = idx.filter(x => x.label.includes(q)).slice(0, 8);
    else { const fl = favs(), rl = recent().filter(l => !fl.includes(l)); items = [...fl, ...rl].map(l => idx.find(x => x.label === l)).filter(Boolean).slice(0, 8); }
    sel = 0;
    box.hidden = false;
    const fl2 = favs();
    box.innerHTML = items.length ? items.map((x, i) => `<div class="gs-item${i === sel ? ' sel' : ''}" data-i="${i}"><span class="badge info gs-type">${x.type}</span><span>${esc(x.label)}${x.extra ? ` <span style="color:var(--muted);font-size:var(--fh-fs-11)">${esc(x.extra)}</span>` : ''}</span>${x.type === 'شاشة' ? `<span class="gs-fav${fl2.includes(x.label) ? ' on' : ''}" data-fav="${esc(x.label)}" title="تثبيت في المفضلة">${icon('star', 13)}</span>` : ''}</div>`).join('') : `<div class="gs-empty">${q ? 'لا نتائج - جرّب اسم فرع أو صنف أو شاشة' : 'اكتب للبحث في الشاشات والفروع والأصناف والتنبيهات'}</div>`;
  };
  const go = (it) => { if (!it) return; pushRecent(it); box.hidden = true; inp.value = ''; inp.blur(); currentTab = it.tab; renderTab(it.tab); };
  inp.addEventListener('focus', () => { build().then(render); });
  inp.addEventListener('input', render);
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { box.hidden = true; inp.blur(); }
    else if (e.key === 'Enter') { go(items[sel]); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % Math.max(items.length, 1); render(); }
  });
  box.addEventListener('mousedown', (e) => {
    const f = e.target.closest('.gs-fav');
    if (f) { e.preventDefault(); toggleFav(f.dataset.fav); render(); return; }
    const it = e.target.closest('.gs-item'); if (it) go(items[+it.dataset.i]);
  });
  document.addEventListener('keydown', (e) => { if (e.key === '/' && document.activeElement !== inp && !['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName)) { e.preventDefault(); inp.focus(); } });
  document.addEventListener('click', (e) => { if (!e.target.closest('.gsearch-wrap')) box.hidden = true; });
})();

boot();

// smart assistant (rule-based, answers from live app data - free, no external services); chips/scope come from the server per role
(async function initAssistant() {
  const sheet = document.getElementById('asst-sheet'), log = document.getElementById('asst-log');
  if (!sheet || !log) return;
  let meta = null;
  try { const r = await fetch('/api/assistant?meta=1'); if (r.ok) meta = await r.json(); } catch (e) {}
  if (!meta || !meta.ok) { sheet.remove(); return; }
  // مكان المساعد المحجوز: مدخل في الشريط الجانبي (وعلى الموبايل من قائمة المزيد) - مش زرار عايم فوق المحتوى
  // v3.50: الزرار العائم القديم بيفضل مخفي — المساعد بيتفتح من زرار الترويسة بس
  const fab = document.getElementById('asst-fab');
  const openers = [document.getElementById('ai-nav-btn'), fab, document.querySelector('[data-fh-assist]')].filter((o, i, a) => o && a.indexOf(o) === i);
  openers.forEach(o => { if (o.id !== 'asst-fab') o.hidden = false; });
  const head = sheet.querySelector('.asst-head b'); if (head && meta.title) head.textContent = meta.title;
  const chips = sheet.querySelector('.asst-chips'); chips.innerHTML = '';
  meta.chips.forEach(c => { const b = document.createElement('button'); b.textContent = c; b.dataset.q = c; chips.appendChild(b); });
  const add = (cls, txt) => { const m = document.createElement('div'); m.className = 'asst-msg ' + cls; m.textContent = txt; log.appendChild(m); log.scrollTop = log.scrollHeight; };
  const ask = async (q) => {
    if (!q) return;
    add('q', q);
    try {
      const r = await fetch('/api/assistant?q=' + encodeURIComponent(q));
      if (r.status === 401) { location.reload(); return; }
      const d = await r.json();
      add('a', (d.answer || d.error || 'مقدرش أرد دلوقتي') + (d.demo ? '\n(مبني على بيانات تجريبية)' : ''));
    } catch (e) { add('a', 'حصل خطأ في الاتصال - حاول تاني'); }
  };
  const toggle = () => { sheet.hidden = !sheet.hidden; if (!sheet.hidden && !log.children.length) add('a', 'أهلاً! اختار سؤال من تحت أو اكتب سؤالك.'); };
  openers.forEach(o => o.addEventListener('click', toggle));
  window.FHAI = { toggle: toggle, open: () => { sheet.hidden = false; if (!log.children.length) add('a', 'أهلاً! اختار سؤال من تحت أو اكتب سؤالك.'); }, close: () => { sheet.hidden = true; } };
  document.getElementById('asst-close').addEventListener('click', () => { sheet.hidden = true; });
  chips.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) ask(b.dataset.q); });
  document.getElementById('asst-form').addEventListener('submit', (e) => { e.preventDefault(); const inp = document.getElementById('asst-in'); const q = inp.value.trim(); inp.value = ''; ask(q); });
})();



// v2.23: theme + language buttons live in the page header on desktop (not beside the logo); phones keep the old place.
(() => {
  const ba = document.querySelector('.brand-actions'), brand = document.querySelector('.brand'), hdr = document.querySelector('.hdr-actions');
  if (!ba || !brand || !hdr) return;
  const mq = window.matchMedia('(min-width: 721px)');
  const place = () => { if (mq.matches) { if (ba.parentNode !== hdr) hdr.appendChild(ba); } else if (ba.parentNode !== brand) brand.appendChild(ba); };
  place(); if (mq.addEventListener) mq.addEventListener('change', place);
})();

document.getElementById('rail-logout')?.addEventListener('click', () => document.getElementById('logout-btn')?.click());
