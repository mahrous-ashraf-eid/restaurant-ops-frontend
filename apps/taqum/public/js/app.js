/* v0.93: كروت /api/cards — سطر المصدر وشارة «مزروع N» وزرار البيانات التجريبية */
var FH_CARDS = {};
function fhDemoOn() { try { return localStorage.getItem('fh_showdemo') === '1'; } catch (e) { return false; } }
function fhCardVal(k, fb) { var c = FH_CARDS[k]; if (!c) return fb; return c.value == null ? '—' : c.value; }
function fhCardSrc(k, fb) { var c = FH_CARDS[k]; var s = c && c.source ? c.source : fb; return s ? '<div class="lbl" style="opacity:.7;font-size:var(--fh-fs-11)">المصدر: ' + s + '</div>' : ''; }
function fhCardSeed(k) { var c = FH_CARDS[k]; return c && c.has_seeded === true ? '<span class="fh-seed-badge" style="display:inline-block;margin-top:4px;background:#F6E7B4;color:#5a4300;border-radius:var(--fh-r-btn);padding:1px 8px;font-size:var(--fh-fs-11)">مزروع ' + (c.seeded_rows || 0) + '</span>' : ''; }
function fhDemoToggleBtn() { return '<button class="btn" id="fh-demo-toggle" type="button">البيانات التجريبية: ' + (fhDemoOn() ? 'ظاهرة' : 'مخفية') + '</button>'; }
document.addEventListener('click', function (e) {
  var b = e.target && e.target.closest ? e.target.closest('#fh-demo-toggle') : null;
  if (!b) return;
  var nv = fhDemoOn() ? '0' : '1';
  try { localStorage.setItem('fh_showdemo', nv); } catch (err) {}
  try { document.cookie = 'fh_showdemo=' + nv + ';path=/;max-age=31536000;SameSite=Lax'; } catch (err) {}
  location.reload();
});
'use strict';
/* طاقم — app shell: auth, router, nav, search, theme, tour, dashboard. */
window.App = (() => {
  const state = { me: null, branches: [], screens: {}, nav: [] };
  const $ = (sel, el = document) => el.querySelector(sel);
  const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtMin = (m) => m >= 60 ? `${Math.floor(m / 60)}س ${m % 60}د` : `${m}د`;
  /* أرقام لاتينية (0-9) دايمًا، ومعزولة LTR عشان العلامة العشرية والفواصل ما تنعكسش في الصفحة العربية */
  const fmtMoney = (n) => '\u2067' + Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 }) + '\u00a0ج\u2069';

  async function api(path, opts = {}) {
    if ((!opts.method || opts.method === 'GET') && window.FHBranch && FHBranch.get() && window.__tqBr && window.__tqBr[FHBranch.get()] && !/^\/(auth|branches)/.test(path) && !/branch_id=/.test(path)) path += (path.includes('?') ? '&' : '?') + 'branch_id=' + window.__tqBr[FHBranch.get()];
    // v0.102: وضع «البيانات التجريبية: مخفية» — كل قراءة بتطلب real=1 عشان السيرفر يستبعد صفوف الديمو
    if ((!opts.method || opts.method === 'GET') && !/[?&]real=/.test(path)) { let hid = true; try { hid = localStorage.getItem('fh_showdemo') !== '1'; } catch (e) {} if (hid) path += (path.includes('?') ? '&' : '?') + 'real=1'; }
    const doFetch = () => fetch('/api' + path, {
      headers: { 'Content-Type': 'application/json' },
      ...opts, body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    let res = await doFetch();
    // v2.59: الجلسة الموحّدة ممكن تكون لسه ما اتركبتش — بنجرّب الدخول الموحّد مرة قبل ما نعرض شاشة الدخول
    if (res.status === 401 && !path.startsWith('/auth/')) {
      try {
        await fetch('/api/auth/sso', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
        res = await doFetch();
      } catch (e) { /* الشبكة وقعت — نكمل على نفس الرد */ }
      if (res.status === 401) { state.me = null; renderLogin(); throw new Error('login'); }
    }
    const data = res.status === 204 ? {} : await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error(data.message || 'حصل خطأ'); e.data = data; throw e; }
    return data;
  }

  function toast(msg, kind = '') {
    const t = el(`<div class="toast ${kind}">${esc(msg)}</div>`);
    $('#toasts').appendChild(t);
    setTimeout(() => t.remove(), 3500);
  }
  function beep(ok = true) {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.connect(g); g.connect(ctx.destination);
      o.frequency.value = ok ? 880 : 220; g.gain.value = .12;
      o.start(); setTimeout(() => { o.stop(); ctx.close(); }, ok ? 140 : 320);
    } catch { /* no audio */ }
  }
  function confirmDlg(title, body, confirmLabel = 'تأكيد') {
    return new Promise((resolve) => {
      const wrap = el(`<div class="modal-wrap open"><div class="modal">
        <div class="m-head"><h3>${esc(title)}</h3></div>
        <div class="m-body"><p style="color:var(--muted);line-height:1.8">${esc(body)}</p>
        <div style="display:flex;gap:10px;margin-top:18px;justify-content:flex-end">
          <button class="btn ghost" data-x="0">إلغاء</button>
          <button class="btn danger" data-x="1">${esc(confirmLabel)}</button>
        </div></div></div>`);
      wrap.addEventListener('click', (e) => {
        const x = e.target.dataset?.x;
        if (x !== undefined) { wrap.remove(); resolve(x === '1'); }
      });
      document.body.appendChild(wrap);
    });
  }
  function modal(title, bodyHtml, onMount) {
    const wrap = el(`<div class="modal-wrap open"><div class="modal">
      <div class="m-head"><h3>${esc(title)}</h3><button class="icon-btn" data-close>✕</button></div>
      <div class="m-body"></div></div>`);
    $('.m-body', wrap).innerHTML = bodyHtml;
    wrap.addEventListener('click', (e) => { if (e.target === wrap || e.target.dataset.close !== undefined) wrap.remove(); });
    document.body.appendChild(wrap);
    if (onMount) onMount(wrap);
    return wrap;
  }

  const can = (feature, action = 'view') => !!(state.me && state.me.permissions[feature]?.includes(action));

  /* ---------------- nav ---------------- */
  const NAV = [
    ['dashboard', '🏠', 'الرئيسية', 'dashboard', 'view'],
    ['my', '🙋', 'ملفي', 'dashboard', 'view'],
    ['employees', '👥', 'الموظفون', 'employees', 'view'],
    ['attendance', '🕒', 'الحضور', 'attendance', 'view'],
    ['kiosk', '👆', 'شاشة البصمة', 'kiosk', 'use'],
    ['shifts', '📅', 'الورديات', 'shifts', 'view'],
    ['roster', '🗓️', 'جدول الأسبوع', 'shifts', 'view'],
    ['leaves', '🌴', 'الإجازات', 'leaves', 'view'],
    ['swaps', '🔄', 'تبديل الورديات', 'swaps', 'view'],
    ['loans', '🔁', 'إعارة بين الفروع', 'employees', 'view'],
    ['requirements', '📋', 'المستندات والتراخيص', 'requirements', 'view'],
    ['advances', '💸', 'السلف والحوافز', 'advances', 'view'],
    ['payroll', '💰', 'المرتبات', 'payroll', 'view'],
    ['tips', '🪙', 'الإكراميات', 'tips', 'view'],
    ['devices', '🖐️', 'أجهزة البصمة', 'devices', 'view'],
    ['reports', '📊', 'التقارير', 'reports', 'view'],
    ['analytics', '📈', 'التحليلات', 'reports', 'view'],
    ['users', '🔑', 'المستخدمون', 'users', 'view'],
    ['roles', '🛡️', 'الصلاحيات', 'roles', 'view'],
    ['audit', '📜', 'سجل المراجعة', 'audit', 'view'],
    ['integrations', '🔗', 'الربط', 'integrations', 'view'],
    ['settings', '⚙️', 'الإعدادات', 'settings', 'view'],
    ['help', '❓', 'دليلي', 'dashboard', 'view'],
  ];
  const MOBILE_MAIN_STAFF = ['dashboard', 'employees', 'kiosk', 'attendance'];
  const MOBILE_MAIN_EMP = ['my', 'kiosk', 'attendance', 'dashboard'];
  const MOBILE_MAIN = () => (state.me && state.me.role === 'employee') ? MOBILE_MAIN_EMP : MOBILE_MAIN_STAFF;

  // «ملفي» only for accounts tied to an employee file (an owner/admin account has none)
  const featOn = (f) => !(state.me && state.me.features && state.me.features[f] === false);
  function navItems() { return NAV.filter(([id,,, f, a]) => can(f, a) && featOn(f) && (id !== 'my' || (state.me && state.me.employee))); }

  /* ---------------- تنسيق وقت الوردية ----------------
     الترتيب صريح (من ... إلى ...) عشان RTL ما يقلبش البداية والنهاية،
     والوردية اللي بتخلص بعد نص الليل بيتكتب جنبها (اليوم التالي). */
  const t12 = (t) => { const [h, m] = String(t || '0:0').split(':').map(Number); const ap = h < 12 ? 'ص' : 'م'; const hh = h % 12 === 0 ? 12 : h % 12; return hh + ':' + String(m || 0).padStart(2, '0') + ' ' + ap; };
  const shiftTime = (s) => 'من ' + t12(s.start_time) + ' إلى ' + t12(s.end_time) + (String(s.end_time) <= String(s.start_time) ? ' (اليوم التالي)' : '');
  const shiftTimeLines = (s) => { const next = String(s.end_time) <= String(s.start_time); return '<span class="t">من ' + t12(s.start_time) + '</span><span class="t">إلى ' + t12(s.end_time) + (next ? ' (غدًا)' : '') + '</span>'; };
  const shortShiftName = (n) => String(n || '').replace(/\s*\([^)]*\)\s*$/, '').trim();

  /* ---------------- assistant (✦) ---------------- */
  function mountAssistant() {
    if (document.getElementById('aiBox')) return;
    const box = el(`<div id="aiBox" class="ai-box" hidden>
      <div class="ai-head"><img class="ai-logo-day" src="/icons/icon-192.png" alt=""><img class="ai-logo-night" src="/icons/logo-night.png" alt=""><div class="ai-t"><b>✦ المساعد</b><span class="ai-demo">نسخة تجريبية — بيانات غير حقيقية</span></div><button class="ai-x" aria-label="إغلاق">×</button></div>
      <div class="ai-msgs" id="aiMsgs"></div>
      <div class="ai-chips"></div>
      <form class="ai-form"><input id="aiIn" maxlength="300" placeholder="اسألني عن الحضور أو الإجازات…" autocomplete="off"><button class="btn primary" type="submit">اسأل</button></form></div>`);
    document.body.appendChild(box);
    const msgs = box.querySelector('#aiMsgs');
    const add = (t, who) => { const m = el(`<div class="ai-m ${who}"></div>`); m.textContent = t; msgs.appendChild(m); msgs.scrollTop = msgs.scrollHeight; return m; };
    const ask = async (text) => {
      if (!text.trim()) return;
      add(text, 'me'); const w = add('…', 'bot');
      try { const d = await api('/assistant', { method: 'POST', body: { q: text } }); w.textContent = d.answer; }
      catch (e) { w.textContent = e.message || 'حصلت مشكلة، حاول تاني.'; }
    };
    api('/assistant/profile').then(pr => { box.querySelector('.ai-t b').textContent = '✦ مساعد ' + pr.label; add(pr.greet, 'bot'); for (const c of pr.chips) { const b = el('<button type="button" class="ai-chip"></button>'); b.textContent = c; b.onclick = () => ask(c); box.querySelector('.ai-chips').appendChild(b); } }).catch(() => {});
    for (const c of []) { const b = el('<button type="button" class="ai-chip"></button>'); b.textContent = c; b.onclick = () => ask(c); box.querySelector('.ai-chips').appendChild(b); }
    const toggle = () => { box.hidden = !box.hidden; if (!box.hidden) box.querySelector('#aiIn').focus(); };
    window.__aiToggle = toggle;
    if (!document.getElementById('aiFab')) { const fb = el('<button class="ai-fab" id="aiFab" type="button" aria-label="المساعد" title="المساعد">✦</button>'); fb.onclick = toggle; document.body.appendChild(fb); }
    box.querySelector('.ai-x').onclick = () => { box.hidden = true; };
    box.querySelector('form').onsubmit = (ev) => { ev.preventDefault(); const i = box.querySelector('#aiIn'); const v = i.value; i.value = ''; ask(v); };
  }

  function renderShell() {
    const app = $('#app');
    const items = navItems();
    app.innerHTML = '';
    const shell = el(`<div class="shell">
      <aside class="sidebar hx-side">
        <div class="brand hx-brand"><div class="logo logo-real"><img class="logo-day" src="/icons/icon-192.png" alt="شعار نور البحر"><img class="logo-night" src="/icons/logo-night.png" alt="شعار نور البحر"></div><div><h1>طاقم</h1><small>نور البحر — الموارد البشرية</small></div></div>
        <nav class="hx-nav"></nav>
        <div class="hx-side-foot">
          <button class="hx-rail" id="installBtn" type="button" title="تثبيت التطبيق" aria-label="تثبيت التطبيق" style="display:none">⬇️<span>تثبيت</span></button>
          <button class="hx-rail" id="problemBtn" type="button" title="بلّغ عن مشكلة" aria-label="بلّغ عن مشكلة">🐞<span>بلّغ</span></button>
        </div>
        <button class="hx-rail" id="railLogout" type="button" title="تسجيل الخروج" aria-label="تسجيل الخروج"><svg class="ic" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/></svg><span>خروج</span></button>
      </aside>
      <div class="main">
        <header class="topbar">
          <div class="searchbox">
            <span class="ico">🔎</span>
            <input id="globalSearch" placeholder="ابحث عن موظف بالاسم أو الكود…" autocomplete="off">
            <span class="kbd-hint">/</span>
            <div class="search-results" id="searchResults"></div>
          </div>
          <div class="spacer"></div>
          <span class="demo-pill" id="demoPill" hidden>نسخة تجريبية — بيانات غير حقيقية</span>
          <div class="fh-corner" id="fhCorner">
          <button class="fh-circle mode" id="themeBtn" type="button" data-fh-mode aria-label="المظهر" title="المظهر"></button>
          <button class="fh-circle lang" type="button" data-fh-lang aria-label="اللغة" title="اللغة"></button>
          <button class="fh-circle w-bell" type="button" id="bellBtn" aria-label="الإشعارات" title="الإشعارات"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9a6 6 0 1 1 12 0c0 4 1.5 5.5 2 6H4c.5-.5 2-2 2-6z"/><path d="M10 19a2 2 0 0 0 4 0"/></svg><b id="bellN" class="bell-n" hidden></b></button>
          </div>
          <div class="fh-bellpop" id="bellPop"></div>
        </header>
        <div class="content" id="content"></div>
      </div>
      <nav class="bottombar"></nav>
    </div>`);
    // شارة الفرع في الهيدر (إضافة بس)
    function paintBrChip() {
      try {
        const tb = document.querySelector('.topbar');
        const meNow = state.me || {};
        const _brs = meNow.branches || [];
        const brLabel = meNow.all_branches ? 'كل الفروع' : (_brs.length > 1 ? 'فروع: ' + _brs.map(b => b.name_ar).join('، ') : (_brs.length === 1 ? 'فرع ' + _brs[0].name_ar : ''));
        if (!tb || !brLabel) return;
        let chip = tb.querySelector('#brChip');
        if (!chip) {
          chip = el('<span class="hdr-br fh-brchip" id="brChip" title="الفرع الحالي"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 9h16l-1-4.5H5L4 9z"/><path d="M5.5 9v10h13V9"/><path d="M9.5 19v-5h5v5"/></svg><b></b></span>');
          const box = tb.querySelector('#fhCorner') || tb;
          box.appendChild(chip);
        }
        { const _b = chip.querySelector('b'); if (_b) _b.textContent = brLabel; else chip.textContent = brLabel; }
      } catch (e) { /* الشارة اختيارية */ }
    }
    window.__fhPaintBr = paintBrChip;
    paintBrChip();
    const nav = $('nav', shell);
    for (const [id, ico, label] of items) {
      const b = el(`<button class="nav-item hx-item" data-nav="${id}"><span class="ico">${ico}</span>${label}</button>`);
      b.onclick = () => go(id);
      nav.appendChild(b);
    }
    const bb = $('.bottombar', shell);
    for (const id of MOBILE_MAIN().filter(id => items.some(i => i[0] === id))) {
      const [, ico, label] = NAV.find(n => n[0] === id);
      const b = el(`<button data-nav="${id}"><span class="ico">${ico}</span>${label}</button>`);
      b.onclick = () => go(id);
      bb.appendChild(b);
    }
    const moreBtn = el(`<button data-nav="more"><span class="ico">☰</span>المزيد</button>`);
    moreBtn.onclick = () => openMoreSheet();
    bb.appendChild(moreBtn);
    // المساعد على الموبايل: مدخل جوه شريط التنقل، مش زرار عائم فوق المحتوى
    const aiNav = el(`<button id="aiNavBtn" aria-label="المساعد"><span class="ico">✦</span>المساعد</button>`);
    aiNav.onclick = () => { const t = window.__aiToggle; if (t) t(); };
    bb.insertBefore(aiNav, moreBtn);
    // PWA install prompt (appears only when the browser offers it)
    let deferredInstall = null;
    window.addEventListener('beforeinstallprompt', (ev) => {
      ev.preventDefault(); deferredInstall = ev;
      const b = $('#installBtn', shell); if (b) b.style.display = '';
    });
    /* v0.94: علامة الديمو بقت شريط واحد بس (شريط الكروت التابع للزرار) — الشيب ده مش بيظهر خلاص */
    const ib = $('#installBtn', shell);
    if (ib) ib.onclick = async () => {
      if (!deferredInstall) return;
      deferredInstall.prompt(); await deferredInstall.userChoice.catch(() => {});
      deferredInstall = null; ib.style.display = 'none';
    };
    window.addEventListener('appinstalled', () => { const b = $('#installBtn', shell); if (b) b.style.display = 'none'; toast('اتثبت التطبيق ✅', 'ok'); });
    async function doLogout() { await api('/auth/logout', { method: 'POST' }); state.me = null; renderLogin(); }
    { const rl = $('#railLogout', shell); if (rl) rl.onclick = doLogout; }
    applyTheme((window.FHUI && FHUI.mode()) || localStorage.getItem('taqum_theme') || 'light');
    document.addEventListener('fh-mode', (e) => applyTheme(e.detail.mode));
    setTimeout(() => { if (window.FHUI) FHUI.repaint(); }, 0);
    api('/dashboard').then(d => { const L = []; if (d && d.pending_leaves) L.push({ t: d.pending_leaves + ' طلب إجازة مستني', href: '#/leaves' }); if (window.FHShell) FHShell.setAlerts(L); }).catch(() => { if (window.FHShell) FHShell.setAlerts([]); });
    const openProblem = () => {
      modal('بلّغ عن مشكلة أو اقتراح', `
        <div class="field"><label>النوع</label><select id="pb_sev">
          <option value="bug">مشكلة / خطأ</option><option value="suggestion">اقتراح</option><option value="question">سؤال</option>
        </select></div>
        <div class="field"><label>الوصف</label><textarea id="pb_msg" rows="4" placeholder="اكتب اللي حصل، ولو تقدر خطوات الوصول للمشكلة"></textarea>
          <div class="hint">هيتسجل اسمك والشاشة اللي انت فيها مع البلاغ عشان المتابعة.</div></div>
        <div style="display:flex;justify-content:flex-end"><button class="btn primary" id="pb_send">إرسال</button></div>`, async (wrap) => {
        wrap.querySelector('#pb_send').onclick = async () => {
          const message = wrap.querySelector('#pb_msg').value.trim();
          if (message.length < 3) return toast('اكتب وصف المشكلة', 'err');
          try {
            await api('/problems', { method: 'POST', body: { message, severity: wrap.querySelector('#pb_sev').value, screen: location.hash.replace(/^#\//, '') } });
            toast('وصل البلاغ — شكرًا ✅', 'ok'); wrap.remove();
          } catch (e) { toast(e.message, 'err'); }
        };
      });
    };
    window.__fhOpenProblem = openProblem;
    { const pb = $('#problemBtn', shell); if (pb) pb.onclick = openProblem; }
    { const lo = $('#logoutBtn', shell); if (lo) lo.onclick = doLogout; }
    setupSearch(shell);
    app.appendChild(shell);
    // الشارة بتتحسب بعد ما الهيدر يتحط في الصفحة (قبل كده مفيش topbar في المستند)
    try { paintBrChip(); } catch (e) {}
    { let _n = 0; const _iv = setInterval(() => { try { paintBrChip(); } catch (e) {} if (document.getElementById('brChip') || ++_n > 20) clearInterval(_iv); }, 250); }
  }

  function openMoreSheet() {
    const items = navItems().filter(([id]) => !MOBILE_MAIN().includes(id));
    const sheet = el(`<div class="more-sheet open"><div class="sheet">
      <h3 style="margin-bottom:14px">كل الشاشات</h3><div class="grid"></div></div></div>`);
    const grid = $('.grid', sheet);
    for (const [id, ico, label] of items) {
      const b = el(`<button><span class="ico">${ico}</span>${label}</button>`);
      b.onclick = () => { sheet.remove(); go(id); };
      grid.appendChild(b);
    }
    { const pb = el(`<button type="button"><span class="ico">🐞</span>بلّغ عن مشكلة</button>`); pb.onclick = () => { sheet.remove(); if (window.__fhOpenProblem) window.__fhOpenProblem(); }; grid.appendChild(pb); }
    sheet.onclick = (e) => { if (e.target === sheet) sheet.remove(); };
    document.body.appendChild(sheet);
  }

  function setupSearch(shell) {
    const inp = $('#globalSearch', shell), box = $('#searchResults', shell);
    let deb;
    inp.addEventListener('input', () => {
      clearTimeout(deb);
      const qv = inp.value.trim();
      if (qv.length < 2) { box.classList.remove('open'); return; }
      deb = setTimeout(async () => {
        try {
          const d = await api('/employees?q=' + encodeURIComponent(qv));
          box.innerHTML = '';
          if (!d.employees.length) box.appendChild(el(`<div style="padding:14px;color:var(--muted)">لا نتائج لـ «${esc(qv)}»</div>`));
          for (const e of d.employees.slice(0, 8)) {
            const b = el(`<button><span class="ico">👤</span><span><b>${esc(e.name_ar)}</b> <span style="color:var(--muted)">${esc(e.code)} — ${esc(e.branch_name || '')}</span></span></button>`);
            b.onclick = () => { box.classList.remove('open'); inp.value = ''; go('employees/' + e.id); };
            box.appendChild(b);
          }
          box.classList.add('open');
        } catch { /* perm */ }
      }, 250);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); inp.focus(); }
      if (e.key === 'Escape') box.classList.remove('open');
    });
    document.addEventListener('click', (e) => { if (!box.contains(e.target) && e.target !== inp) box.classList.remove('open'); });
  }

  const THEMES = ['light', 'medium', 'dark'], THEME_LABEL = { light: '☀️', medium: '🌗', dark: '🌙' }, THEME_NAME = { light: 'الوضع الفاتح', medium: 'الوضع المتوسط', dark: 'الوضع الداكن' };
  function applyTheme(t) { // light = as before; dark = near-black; medium = the dark-green look (dark rules + the medium palette on top)
    if (!THEMES.includes(t)) t = 'light';
    const r = document.documentElement; r.classList.toggle('dark', t !== 'light'); r.classList.toggle('medium', t === 'medium');
    const b = $('#themeBtn'); if (b && !b.hasAttribute('data-fh-mode')) { b.textContent = THEME_LABEL[t]; b.title = THEME_NAME[t]; b.setAttribute('aria-label', THEME_NAME[t]); }
  }
  function toggleTheme() {
    const cur = document.documentElement.classList.contains('medium') ? 'medium' : document.documentElement.classList.contains('dark') ? 'dark' : 'light';
    const next = THEMES[(THEMES.indexOf(cur) + 1) % 3];
    localStorage.setItem('taqum_theme', next); applyTheme(next);
  }

  /* ---------------- router ---------------- */
  function go(hash) { location.hash = '#/' + hash; }
  /* الجداول العريضة على الموبايل: تتلف في حاوية بتتسحب أفقيًا بدل ما تتقص */
  function wrapTables() {
    const c = document.getElementById('content'); if (!c) return;
    c.querySelectorAll('table').forEach(t => {
      if (t.closest('.tbl-scroll')) return;
      const wide = t.querySelectorAll('thead th').length > 10;
      const mark = (el) => { el.classList.add('tbl-scroll'); if (wide) el.classList.add('tbl-wide'); };
      const par = t.parentElement;
      if (par && /auto|scroll/.test(getComputedStyle(par).overflowX)) { mark(par); return; }
      if (!par) return;
      const w = document.createElement('div'); w.className = 'tbl-scroll';
      par.insertBefore(w, t); w.appendChild(t); mark(w);
    });
  }
  let wrapT = null;
  const scheduleWrap = () => { clearTimeout(wrapT); wrapT = setTimeout(wrapTables, 120); };

  function route() {
    if (!state.me) return;
    if (!window.__tqBr) { window.__tqBr = {}; api('/branches').then(d => { (d.branches || []).forEach(b => { if (b.slug) window.__tqBr[b.slug] = b.id; }); if (window.FHBranch && FHBranch.get()) route(); }).catch(() => {}); }
    if (window.FHBranch && !window.__tqBrHook) { window.__tqBrHook = 1; FHBranch.onChange(() => route()); }
    mountAssistant();
    const hash = location.hash.replace(/^#\//, '') || (state.me.role === 'employee' ? 'my' : 'dashboard');
    const [rawName, ...rest] = hash.split('/');
    const name = rawName.split('?')[0]; // query stays in location.hash for the screen to read
    const scr = state.screens[name] || state.screens.dashboard;
    for (const b of document.querySelectorAll('[data-nav]')) b.classList.toggle('active', b.dataset.nav === name);
    const c = $('#content');
    if (c) { c.innerHTML = ''; scr.render(c, rest.join('/')); scheduleWrap(); setTimeout(wrapTables, 700); }
  }

  /* ---------------- login ---------------- */
  function renderLogin() {
    const app = $('#app');
    app.innerHTML = '';
    const page = el(`<div class="login-page"><div class="login-card">
      <div class="logo logo-real"><img class="logo-day" src="/icons/icon-192.png" alt="شعار نور البحر"><img class="logo-night" src="/icons/logo-night.png" alt="شعار نور البحر"></div>
      <h1>طاقم</h1>
      <div class="sub">نظام الموارد البشرية والبصمة — نور البحر</div>
      <form id="loginForm">
        <div class="field"><label>اسم المستخدم</label><input name="username" autocomplete="username" required></div>
        <div class="field"><label>كلمة السر</label><input name="password" type="password" autocomplete="current-password" required></div>
        <div class="err" id="loginErr" style="color:var(--red);font-size:var(--fh-fs-13);min-height:1.2rem;margin-bottom:8px"></div>
        <button class="btn primary" style="width:100%;padding:12px" type="submit">دخول</button>
      </form>
      <div class="demo-accounts">
        <b>حسابات تجريبية</b> — كلمات السر بتتولّد على الجهاز ده في أول تشغيل ومكتوبة في <code>data/credentials.txt</code><br>
        <code>demo-owner</code> المالك · <code>demo-hr</code> الموارد البشرية · <code>demo-mgr-b1</code> مدير فرع ١ · <code>demo-emp-sara</code> موظفة<br>
        <span style="color:var(--amber)">⚠️ نسخة تجريبية — كل البيانات غير حقيقية</span>
      </div>
    </div></div>`);
    $('#loginForm', page).addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      $('#loginErr', page).textContent = '';
      try {
        const me = await api('/auth/login', { method: 'POST', body: { username: fd.get('username'), password: fd.get('password') } });
        state.me = me;

      try { if (window.__fhPaintBr) window.__fhPaintBr(); } catch (e) {}
        await afterLogin();
      } catch (err) { $('#loginErr', page).textContent = err.message; }
    });
    app.appendChild(page);
  }

  async function afterLogin() {
    if (state.me.must_change) return renderForceChange();
    renderShell();
    go(state.me.role === 'employee' ? 'my' : 'dashboard');
    route();
    maybeTour();
  }

  function renderForceChange() {
    const app = $('#app');
    app.innerHTML = '';
    const page = el(`<div class="login-page"><div class="login-card">
      <div class="logo logo-real"><img class="logo-day" src="/icons/icon-192.png" alt="شعار نور البحر"><img class="logo-night" src="/icons/logo-night.png" alt="شعار نور البحر"></div><h1>غيّر كلمة السر</h1>
      <div class="sub">لازم تختار كلمة سر جديدة قبل أول استخدام</div>
      <form id="pwForm">
        <div class="field"><label>كلمة السر الحالية</label><input name="current" type="password" required></div>
        <div class="field"><label>الجديدة (8 أحرف على الأقل)</label><input name="next" type="password" minlength="8" required></div>
        <div class="err" id="pwErr" style="color:var(--red);font-size:var(--fh-fs-13);min-height:1.2rem;margin-bottom:8px"></div>
        <button class="btn primary" style="width:100%;padding:12px">حفظ ودخول</button>
      </form></div></div>`);
    $('#pwForm', page).addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await api('/auth/change-password', { method: 'POST', body: { current: fd.get('current'), next: fd.get('next') } });
        toast('تم تغيير كلمة السر', 'ok');
        state.me.must_change = false;
        afterLogin();
      } catch (err) { $('#pwErr', page).textContent = err.message; }
    });
    app.appendChild(page);
  }

  /* ---------------- flat vector illustrations (Nour El Bahr palette) ---------------- */
  /* Palette: deep green #0F4A32, ivory #F3EEE2, gold #A98A52 (brighter #E8B62A on dark) - CSS vars in styles.css */
  const ILLU = {
    home: `<svg viewBox="0 0 64 64" role="img" aria-label="الرئيسية"><circle cx="32" cy="32" r="30" class="ill-bg"/><path d="M32 14 L50 28 v16 a2 2 0 0 1 -2 2 H16 a2 2 0 0 1 -2 -2 V28 Z" class="ill-fg"/><path d="M27 46 v-10 h10 v10" class="ill-acc"/></svg>`,
    finger: `<svg viewBox="0 0 64 64" role="img" aria-label="البصمة"><circle cx="32" cy="32" r="30" class="ill-bg"/><rect x="18" y="14" width="28" height="36" rx="6" class="ill-fg"/><path d="M26 30 a6 6 0 0 1 12 0 v6" fill="none" class="ill-acc-s"/><path d="M23 30 a9 9 0 0 1 18 0 v9" fill="none" class="ill-acc-s"/><circle cx="32" cy="34" r="2.2" class="ill-acc"/></svg>`,
    calendar: `<svg viewBox="0 0 64 64" role="img" aria-label="الورديات"><circle cx="32" cy="32" r="30" class="ill-bg"/><rect x="15" y="18" width="34" height="30" rx="5" class="ill-acc"/><rect x="15" y="18" width="34" height="9" rx="4" class="ill-fg"/><rect x="21" y="32" width="6" height="5" rx="1.5" class="ill-fg"/><rect x="29" y="32" width="6" height="5" rx="1.5" class="ill-fg"/><rect x="37" y="32" width="6" height="5" rx="1.5" class="ill-fg"/><rect x="21" y="39" width="6" height="5" rx="1.5" class="ill-fg"/><rect x="29" y="39" width="6" height="5" rx="1.5" class="ill-fg"/></svg>`,
    money: `<svg viewBox="0 0 64 64" role="img" aria-label="المرتبات"><circle cx="32" cy="32" r="30" class="ill-bg"/><rect x="14" y="22" width="36" height="22" rx="5" class="ill-fg"/><circle cx="32" cy="33" r="7" class="ill-acc"/><circle cx="32" cy="33" r="3" class="ill-bg-dot"/><rect x="18" y="30" width="4" height="6" rx="2" class="ill-acc"/><rect x="42" y="30" width="4" height="6" rx="2" class="ill-acc"/></svg>`,
    moon: `<svg viewBox="0 0 64 64" role="img" aria-label="لا بصمات بعد"><circle cx="32" cy="32" r="30" class="ill-bg"/><path d="M40 16 a16 16 0 1 0 8 24 a13 13 0 0 1 -8 -24 Z" class="ill-acc"/><circle cx="22" cy="22" r="2" class="ill-fg"/><circle cx="48" cy="44" r="1.6" class="ill-fg"/></svg>`,
    warn: `<svg viewBox="0 0 64 64" role="img" aria-label="تنبيه"><circle cx="32" cy="32" r="30" class="ill-bg"/><path d="M32 15 L50 46 a3 3 0 0 1 -2.6 4.5 H16.6 A3 3 0 0 1 14 46 Z" class="ill-acc"/><rect x="29.5" y="27" width="5" height="11" rx="2.5" class="ill-fg"/><circle cx="32" cy="43.5" r="2.8" class="ill-fg"/></svg>`,
  };
  const illu = (n) => `<span class="illu">${ILLU[n] || ''}</span>`;

  /* ---------------- tour ---------------- */
  const TOUR = [
    ['home', 'أهلاً بيك في طاقم', 'الرئيسية بتوريك مين موجود دلوقتي، مين اتأخر، مين غايب، وفين البصمات الناقصة — من غير ما تدور.'],
    ['finger', 'شاشة البصمة', 'شاشة كبيرة وواضحة للموظفين: الكود والرقم السري، أو بصمة الموبايل. الجهاز الحقيقي بيبعت لوحده.'],
    ['calendar', 'الورديات بالسحب والإفلات', 'اسحب الوردية وحطها على اليوم — والتأخير والأوفر تايم بيتحسبوا لوحدهم.'],
    ['money', 'المرتبات في دقيقة', 'كشف تجهيز شهري بالحضور والخصومات والسلف، قابل للتعديل والتصدير — وكل الأرقام القانونية إعدادات تقدر تعدلها.'],
  ];
  function tourSeen() { try { return !!localStorage.getItem('taqum_tour_seen'); } catch (e) { return true; } }
  function markTourSeen() { try { localStorage.setItem('taqum_tour_seen', '1'); } catch (e) { /* storage مقفول */ } }
  function maybeTour() {
    if (tourSeen()) return;
    // v3.57: نسخة واحدة بس على الشاشة — قبل كده كل إعادة رسم كانت بتحط طبقة جديدة فوق التطبيق
    // فالجولة كانت بتتقفل مرة وتفضل طبقة تانية بتمنع أي ضغطة.
    const stale = document.querySelector('.tour-wrap'); if (stale) stale.remove();
    let step = 0;
    const show = () => {
      const [ico, h, p] = TOUR[step];
      const wrap = el(`<div class="tour-wrap"><div class="tour-card">
        <div class="big">${illu(ico)}</div><h2>${h}</h2><p>${p}</p>
        <div class="tour-dots">${TOUR.map((_, i) => `<span class="${i === step ? 'on' : ''}"></span>`).join('')}</div>
        <div style="display:flex;gap:10px;justify-content:center">
          <button class="btn ghost" data-x="skip">تخطَّ</button>
          <button class="btn primary" data-x="next">${step === TOUR.length - 1 ? 'ابدأ' : 'التالي'}</button>
        </div></div></div>`);
      wrap.onclick = (e) => {
        const x = e.target.dataset?.x;
        if (!x) {
          // ضغطة بره الكارت = تخطي (قبل كده كانت بتقفل الطبقة وتسيبه محبوس)
          if (e.target === wrap) { wrap.remove(); markTourSeen(); }
          return;
        }
        wrap.remove();
        if (x === 'skip' || step === TOUR.length - 1) markTourSeen();
        else { step++; show(); }
      };
      const onKey = (ev) => { if (ev.key === 'Escape') { wrap.remove(); markTourSeen(); document.removeEventListener('keydown', onKey); } };
      document.addEventListener('keydown', onKey);
      document.body.appendChild(wrap);
    };
    show();
  }

  /* ---------------- dashboard screen ---------------- */
  const STATUS_AR = { present: 'موجود', late: 'متأخر', absent: 'غايب', leave: 'إجازة', off: 'راحة', holiday: 'عطلة', rest_worked: 'شغل يوم راحة', holiday_worked: 'شغل عطلة', post_term: 'بعد إنهاء الخدمة', pre_hire: 'قبل التعيين', upcoming: 'لسه جاي', in: 'موجود الآن', break: 'استراحة', out: 'انصرف' };
  const STATUS_BADGE = { present: 'ok', late: 'warn', absent: 'bad', leave: 'info', off: 'dim', holiday: 'dim', rest_worked: 'info', holiday_worked: 'info', post_term: 'dim', pre_hire: 'dim', upcoming: 'dim', in: 'ok', break: 'info', out: 'dim' };

  state.screens.dashboard = {
    async render(c) {
      c.innerHTML = `<div class="cards">${'<div class="stat skeleton" style="min-height:76px"></div>'.repeat(6)}</div><div class="panel"><div class="panel-body skeleton" style="min-height:200px"></div></div>`;
      let d;
      try { d = await api('/dashboard' + (fhDemoOn() ? '' : '?real=1')); } catch (e) {
        c.innerHTML = `<div class="panel"><div class="empty"><div class="big">${illu('warn')}</div>${esc(e.message)}<br><button class="btn" onclick="App.refresh()">حاول تاني</button></div></div>`;
        return;
      }
      const s = { ...d.sum, pending_leaves: d.pending_leaves };
      FH_CARDS = {};
      try { const cc = await api('/cards' + (fhDemoOn() ? '?demo=1' : '')); (cc && cc.cards || []).forEach(function (x) { FH_CARDS[x.key] = x; }); } catch (e) {}
      c.innerHTML = `
        <div style="display:flex;justify-content:flex-end;margin-bottom:8px">${fhDemoToggleBtn()}</div>
        <div class="cards">
          <div class="stat ok" data-drill="in"><div class="num">${fhCardVal('inNow', s.in_now)}</div><div class="lbl">موجود الآن</div>${fhCardSrc('inNow')}${fhCardSeed('inNow')}</div>
          <div class="stat warn" data-drill="late"><div class="num">${fhCardVal('late', s.late)}</div><div class="lbl">متأخر النهارده</div>${fhCardSrc('late')}${fhCardSeed('late')}</div>
          <div class="stat bad" data-drill="absent"><div class="num">${fhCardVal('absent', s.absent)}</div><div class="lbl">غايب</div>${fhCardSrc('absent')}${fhCardSeed('absent')}</div>
          <div class="stat info" data-drill="leave"><div class="num">${fhCardVal('onLeave', s.on_leave)}</div><div class="lbl">في إجازة</div>${fhCardSrc('onLeave')}${fhCardSeed('onLeave')}</div>
          <div class="stat ${s.missing_punches ? 'warn' : ''}" data-drill="missing"><div class="num">${fhCardVal('missingPunches', s.missing_punches)}</div><div class="lbl">بصمة ناقصة</div>${fhCardSrc('missingPunches')}${fhCardSeed('missingPunches')}</div>
          <div class="stat"><div class="num">${s.pending_leaves}</div><div class="lbl">طلب إجازة مستني</div>${fhCardSrc('pendingLeaves', 'leaves')}</div>
        </div>
        <div class="panel">
          <div class="panel-head"><h2>📋 مين في الشغل دلوقتي</h2><span class="badge dim" id="lastRefresh"></span><div class="spacer"></div>
            ${can('kiosk', 'use') ? '<button class="btn primary" id="goKiosk">👆 شاشة البصمة</button>' : ''}
          </div>
          <div style="overflow-x:auto"><table class="cardm"><thead><tr>
            <th>الموظف</th><th>الفرع</th><th>الحالة</th><th>أول بصمة</th><th>آخر بصمة</th><th>تأخير</th><th>أوفر تايم</th>
          </tr></thead><tbody id="boardBody"></tbody></table></div>
        </div>
        <div class="panel" id="laborPanel" style="display:none"><div class="panel-head"><h2>⚖️ تكلفة العمالة من المبيعات</h2>
          <span class="badge dim">من تطبيق التكاليف</span></div>
          <div class="panel-body" id="laborBody"></div>
        </div>
        <div class="panel"><div class="panel-head"><h2>🏪 الفروع</h2></div>
          <div style="overflow-x:auto"><table><thead><tr><th>الفرع</th><th>موجود</th><th>متأخر</th><th>غايب</th><th>الإجمالي</th></tr></thead>
          <tbody>${d.branches.map(b => `<tr><td><b>${esc(b.name_ar)}</b></td><td>${b.present || 0}</td><td>${b.late || 0}</td><td>${b.absent || 0}</td><td>${b.total}</td></tr>`).join('')}</tbody></table></div>
        </div>`;
      if (can('requirements', 'view')) api('/requirements/summary' + (fhDemoOn() ? '' : '?real=1')).then(q => { // warning only: expired or missing documents show here for the branch manager; payroll and the schedule are not affected
        const n = (q.counts.expired || 0) + (q.counts.missing || 0); const cards = $('.cards', c); if (!cards || !n) return;
        cards.querySelectorAll('#reqStat').forEach(x => x.remove()); // the home screen can render twice (refresh timer): never stack two cards
        const el = document.createElement('a'); el.className = 'stat ' + (q.counts.expired ? 'bad' : 'warn'); el.href = '#/requirements'; el.id = 'reqStat'; el.style.textDecoration = 'none';
        el.innerHTML = `<div class="num">${n}</div><div class="lbl">مستند منتهي أو ناقص عند ${q.people} موظف</div>`; cards.appendChild(el);
      }).catch(() => {});
      const body = $('#boardBody', c);
      const rows = d.board.filter(b => !['off', 'holiday'].includes(b.status));
      if (!rows.length) body.innerHTML = `<tr><td colspan="7"><div class="empty"><div class="big">${illu('moon')}</div>لا بصمات لهذا اليوم بعد</div></td></tr>`;
      for (const b of rows) {
        const flagBadges = b.flags.map(f => `<span class="badge warn">${({ missing_out: 'لم يبصم انصراف', in_without_out: 'لم يبصم انصراف', no_shift: 'بدون وردية', missing_break_end: 'استراحة مفتوحة', double_punch: 'بصمة مكررة' })[f] || 'يحتاج مراجعة'}</span>`).join(' ');
        body.appendChild(el(`<tr>
          <td><b>${esc(b.name)}</b> <span style="color:var(--muted);font-size:var(--fh-fs-13)">${esc(b.code)}</span></td>
          <td>${esc(b.branch || '')}</td>
          <td><span class="badge ${STATUS_BADGE[b.state] || 'dim'}">${STATUS_AR[b.state] || b.state}</span> ${flagBadges}</td>
          <td>${b.first_in ? b.first_in.slice(11, 16) : '—'}</td>
          <td>${b.last_out ? b.last_out.slice(11, 16) : '—'}</td>
          <td>${b.late_min ? fmtMin(b.late_min) : '—'}</td>
          <td>${b.ot_min ? fmtMin(b.ot_min) : '—'}</td>
        </tr>`));
      }
      $('#lastRefresh', c).textContent = 'آخر تحديث ' + new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Cairo' }).replace('AM', 'ص').replace('PM', 'م');
      const kb = $('#goKiosk', c); if (kb) kb.onclick = () => go('kiosk');
      // كل رقم بيفتح السجلات الأصلية: القائمة، وبعدها بصمات الموظف نفسها (الجهاز/الطريقة/المعرّف)
      const FILTERS = { in: [x => x.state === 'in' || x.state === 'break', 'الموجودين دلوقتي'], late: [x => x.status === 'late', 'المتأخرين النهارده'],
        absent: [x => x.status === 'absent', 'الغايبين'], leave: [x => x.status === 'leave', 'اللي في إجازة'], missing: [x => (x.flags || []).some(f => /missing|without/.test(f)), 'البصمات الناقصة'] };
      const METHOD = { device: 'جهاز البصمة', kiosk: 'شاشة البصمة', web: 'من المتصفح', phone: 'من الموبايل', fingerprint: 'بصمة', passkey: 'بصمة الموبايل', pin: 'كود', manual: 'تعديل يدوي' };
      const TYPE = { in: 'دخول', out: 'انصراف', break_start: 'بداية استراحة', break_end: 'نهاية استراحة' };
      const showPunches = async (code, name) => {
        const m = modal('بصمات ' + name + ' النهارده', '<div class="empty">بحمّل…</div>');
        try {
          const pr = await api('/attendance/punches?date=' + encodeURIComponent(d.sum.date));
          const list = (pr.rows || []).filter(x => x.employee_code === code).sort((a, b) => a.ts.localeCompare(b.ts));
          $('.m-body', m).innerHTML = list.length ? `<table><thead><tr><th>الوقت</th><th>النوع</th><th>الطريقة</th><th>المصدر</th></tr></thead><tbody>${list.map(x => `<tr><td>${esc(x.ts.slice(11, 16))}</td><td>${TYPE[x.type] || esc(x.type)}</td><td>${METHOD[x.method] || esc(x.method)}</td><td>${esc(({ 'seed-demo': 'بيانات تجريبية', terminal: 'جهاز البصمة', kiosk: 'شاشة البصمة', web: 'المتصفح', phone: 'الموبايل', manual: 'تعديل يدوي' })[x.source] || x.device_id || '—')}</td></tr>`).join('')}</tbody></table><div class="hint">دي البصمات الأصلية اللي اتحسب منها الحضور.</div>` : '<div class="empty">مفيش بصمات متسجلة له النهارده.</div>';
        } catch (e) { $('.m-body', m).innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
      };
      for (const card of c.querySelectorAll('[data-drill]')) {
        card.style.cursor = 'pointer';
        card.onclick = () => {
          const [fn, title] = FILTERS[card.dataset.drill];
          const list = d.board.filter(fn);
          const m = modal(title + ' (' + list.length + ')', list.length ? `<table><tbody>${list.map(x => `<tr data-code="${esc(x.code)}" data-name="${esc(x.name)}" style="cursor:pointer"><td><b>${esc(x.name)}</b></td><td>${esc(x.branch || '')}</td><td>${x.first_in ? esc(x.first_in.slice(11, 16)) : '—'}</td></tr>`).join('')}</tbody></table><div class="hint">دوس على أي اسم تشوف بصماته الأصلية.</div>` : '<div class="empty">مفيش حد هنا دلوقتي.</div>');
          m.addEventListener('click', (e) => { const tr = e.target.closest('tr[data-code]'); if (tr) { m.remove(); showPunches(tr.dataset.code, tr.dataset.name); } });
        };
      }
      for (const tr of body.querySelectorAll('tr')) { const nm = tr.querySelector('b'); if (!nm) continue; const code = tr.querySelector('span')?.textContent; tr.style.cursor = 'pointer'; tr.onclick = () => showPunches(code, nm.textContent); }
      // labor vs sales from the cost app (it owns the calc; we only display)
      api('/labor/summary?days=7').then((d2) => {
        if (!d2.available || !d2.labor) return;
        const panel = $('#laborPanel', c), body = $('#laborBody', c);
        if (!panel) return;
        panel.style.display = '';
        const L = d2.labor;
        const okPct = (v) => { const n = Number(v); return v !== null && v !== undefined && v !== '' && Number.isFinite(n) && n >= 0 && n < 1000; };
        const pct = okPct(L.labor_pct_of_sales) ? (Math.round(Number(L.labor_pct_of_sales) * 10) / 10) + '%' : 'لا توجد مبيعات';
        body.innerHTML = `
          <div class="cards" style="margin-bottom:12px">
            <div class="stat info"><div class="num">${pct}</div><div class="lbl">نسبة العمالة من المبيعات (7 أيام)</div></div>
            <div class="stat"><div class="num">${App.fmtMoney(L.cost || 0)}</div><div class="lbl">تكلفة العمالة</div></div>
            <div class="stat"><div class="num">${okPct(L.prime_cost_pct) ? (Math.round(Number(L.prime_cost_pct) * 10) / 10) + '%' : '—'}</div><div class="lbl">التكلفة الأولية (بضاعة + عمالة)</div></div>
            <div class="stat ${L.complete ? 'ok' : 'warn'}"><div class="num" style="font-size:var(--fh-fs-20);padding-top:8px">${L.complete ? 'مكتمل' : 'غير مكتمل'}</div><div class="lbl">اكتمال بيانات التكلفة</div></div>
          </div>
          ${(L.by_branch || []).length ? `<table><thead><tr><th>الفرع</th><th>تكلفة العمالة</th><th>المبيعات</th><th>النسبة</th></tr></thead><tbody>
            ${L.by_branch.map(b => `<tr><td><b>${esc(({ b1: 'فرع ١', b2: 'فرع ٢', b3: 'فرع ٤', 'b4': 'فرع ٣' })[b.branch] || b.branch)}</b></td><td>${App.fmtMoney(b.cost)}</td><td>${App.fmtMoney(b.revenue)}</td>
              <td><span class="badge ${!okPct(b.labor_pct) ? 'dim' : b.labor_pct <= 30 ? 'ok' : 'warn'}">${!okPct(b.labor_pct) ? 'لا توجد مبيعات' : b.labor_pct + '%'}</span></td></tr>`).join('')}
          </tbody></table>` : ''}`;
      }).catch(() => {});
      // auto-refresh every 30s while on dashboard
      const timer = setInterval(() => {
        if (!location.hash.includes('dashboard') && location.hash !== '' && !location.hash.includes('#/')) return clearInterval(timer);
        if (document.hidden) return;
        state.screens.dashboard.render(c);
      }, 30000);
    },
  };

  /* ---------------- boot ---------------- */
  async function boot() {
    applyTheme(localStorage.getItem('taqum_theme') || 'light');
    window.addEventListener('hashchange', route);
    try {
      state.me = await api('/auth/me');

      try { if (window.__fhPaintBr) window.__fhPaintBr(); } catch (e) {}
      if (state.me.must_change) return renderForceChange();
      renderShell(); route(); maybeTour();
    } catch {
      // v2.51: لو مفيش جلسة داخلية بس فيه جلسة موحّدة من الهب → بندخل على طول
      try {
        await api('/auth/sso', { method: 'POST', body: {} });
        state.me = await api('/auth/me');

      try { if (window.__fhPaintBr) window.__fhPaintBr(); } catch (e) {}
        if (state.me.must_change) return renderForceChange();
        renderShell(); route(); maybeTour(); return;
      } catch (e2) { renderLogin(); }
    }
  }

  /* chip يوضح نطاق البيانات: فرع واحد (مستخدم الفرع) أو كل الفروع (الإدارة) */
  function scopeChip() {
    const m = state.me || {}, brs = m.branches || [];
    if (m.all_branches) return '<span class="scope-chip all">🏪 كل الفروع — عرض الإدارة</span>';
    if (!brs.length) return '<span class="scope-chip branch">🏪 مفيش فروع معيّنة لحسابك — كلّم المالك</span>';
    if (brs.length > 1) return `<span class="scope-chip branch">🏪 فروع: ${brs.map(b => esc(b.name_ar)).join('، ')} فقط</span>`;
    return `<span class="scope-chip branch">🏪 فرع ${esc(brs[0].name_ar)} فقط</span>`;
  }
  /* دائرة بالحروف الأولى بلون ثابت لكل اسم */
  function avatar() { return ''; } /* لا دوائر حروف: تتعرض فقط لو فيه صورة حقيقية (مفيش حاليًا) */
  function avatarOld(name) {
    const n = String(name || '?').trim(); const parts = n.split(/\s+/);
    const ini = (parts[0][0] || '') + (parts[1] ? parts[1][0] : '');
    let h = 0; for (const ch of n) h = (h * 31 + ch.charCodeAt(0)) % 360;
    return `<span class="avatar" style="background:hsl(${h} 45% 90%);color:hsl(${h} 55% 28%)">${esc(ini)}</span>`;
  }
  return { avatar, scopeChip, state, api, go, toast, beep, confirmDlg, modal, el, esc, fmtMin, fmtMoney, can, boot, refresh: route, rebuild: () => { renderShell(); route(); }, STATUS_AR, STATUS_BADGE, shiftTime, shiftTimeLines, shortShiftName };
})();
