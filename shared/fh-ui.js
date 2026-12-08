(function () {
  var d = document.documentElement, ls = window.localStorage;
  /* التطبيق بيعرّف نفسه من data-fh-app على وسم السكربت (shared/app-capabilities.json هو مصدر القدرات) */
  var FH_APP = (document.currentScript && document.currentScript.dataset && document.currentScript.dataset.fhApp) || d.getAttribute('data-fh-app') || '';
  var FH_HAS_ASSIST = !(document.currentScript && document.currentScript.dataset && document.currentScript.dataset.fhAssistant === '0');
  var ORDER = ['light', 'medium', 'dark'];
  var NAMES = { light: 'فاتح', medium: 'وسط', dark: 'غامق' };
  var ICON = {
    light: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
    medium: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 010 16z" fill="currentColor" stroke="none"/></svg>',
    dark: '<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 019.5 4 8 8 0 1020 14.5z"/></svg>'
  };
  var FLAG = {
    ar: '<svg viewBox="0 0 40 40"><rect width="40" height="40" fill="#fff"/><rect width="40" height="13.3" fill="#CE1126"/><rect y="13.3" width="40" height="13.4" fill="#fff"/><rect y="26.7" width="40" height="13.3" fill="#000"/><circle cx="20" cy="20" r="4.2" fill="#C9A227"/></svg>',
    en: '<svg viewBox="0 0 40 40"><rect width="40" height="40" fill="#012169"/><path d="M0 0l40 40M40 0L0 40" stroke="#fff" stroke-width="8"/><path d="M0 0l40 40M40 0L0 40" stroke="#C8102E" stroke-width="4"/><path d="M20 0v40M0 20h40" stroke="#fff" stroke-width="13"/><path d="M20 0v40M0 20h40" stroke="#C8102E" stroke-width="8"/></svg>'
  };
  function ck(n) { var m = document.cookie.match('(?:^|; )' + n + '=([^;]*)'); return m ? decodeURIComponent(m[1]) : null; }
  function setCk(n, v) { document.cookie = n + '=' + encodeURIComponent(v) + ';path=/;max-age=31536000;SameSite=Lax'; }
  function mode() { return ck('fh_mode') || ls.getItem('fh-mode') || 'light'; }
  function lang() { return ck('fh_lang') || ls.getItem('fh-lang') || 'ar'; }
  function paintMode() {
    var m = mode(); d.setAttribute('data-mode', m);
    document.querySelectorAll('[data-fh-mode]').forEach(function (b) {
      b.innerHTML = ICON[m] || ICON.light;
      b.title = 'المظهر: ' + (NAMES[m] || 'فاتح');
      b.setAttribute('aria-label', b.title);
    });
    var isDark = m === 'dark' || m === 'medium';
    if (!paintMode._busy) { paintMode._busy = true; try { document.dispatchEvent(new CustomEvent('fh-mode', { detail: { mode: m, dark: isDark } })); } finally { paintMode._busy = false; } }
    document.querySelectorAll('img.fh-logo').forEach(function (img) { img.src = isDark ? '/kit/logo-white.png' : '/kit/logo.png'; });
  }
  function paintLang() {
    var l = lang(); d.lang = l; d.dir = l === 'ar' ? 'rtl' : 'ltr';
    document.querySelectorAll('[data-fh-lang]').forEach(function (b) {
      b.textContent = l === 'en' ? 'EN' : 'AR';
      b.title = l === 'ar' ? 'اللغة: عربي' : 'Language: English';
      b.setAttribute('aria-label', b.title);
    });
    if (!paintLang._busy) { paintLang._busy = true; try { document.dispatchEvent(new CustomEvent('fh-lang', { detail: l })); } finally { paintLang._busy = false; } }
  }
  document.addEventListener('click', function (e) {
    var m = e.target.closest('[data-fh-mode]');
    if (m) { var nx = ORDER[(ORDER.indexOf(mode()) + 1) % ORDER.length]; ls.setItem('fh-mode', nx); setCk('fh_mode', nx); paintMode(); return; }
    var l = e.target.closest('[data-fh-lang]');
    if (l) { var nl = lang() === 'ar' ? 'en' : 'ar'; ls.setItem('fh-lang', nl); setCk('fh_lang', nl); paintLang(); }
  });

  // v2.58: شريحة الفرع في الترويسة جنب أيقونات المظهر واللغة (إضافة بس — مش بتغيّر أي حاجة تانية)
  function branchChip(label, fixed) {
    try {
      if (!label) return;
      var anchor = document.querySelector('[data-fh-mode]') || document.querySelector('[data-fh-lang]');
      if (!anchor || !anchor.parentNode) return;
      var box = anchor.parentNode;
      var chip = box.querySelector('.fh-brchip');
      if (chip && chip.getAttribute('data-fixed') && !fixed) return;
      if (!chip) {
        chip = document.createElement('span');
        chip.className = 'fh-brchip';
        chip.title = 'الفرع الحالي';
        chip.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 9h16l-1-4.5H5L4 9z"/><path d="M5.5 9v10h13V9"/><path d="M9.5 19v-5h5v5"/></svg><b></b>';
        box.insertBefore(chip, anchor);
      }
      if (fixed) chip.setAttribute('data-fixed', '1');
      var b = chip.querySelector('b'); if (b) b.textContent = label;
    } catch (e) {}
  }

  /* v3.41: المساعد الذكي بقى عنصر في الكورنر (مش زرار عايم) — نفس الصف ونفس الترتيب من shared/header-spec.json.
     الزرار بيفتح المساعد الموجود في التطبيق نفسه؛ والزرار العايم بيتشال بـCSS. */
  function assistBtn() {
    try {
      if (!FH_HAS_ASSIST) return; /* capability=false: العنصر مش بيترسم ومفيش زرار بيدوس على الفاضي */
      var anchor0 = document.querySelector('[data-fh-mode],.theme-toggle');
      if (!anchor0 || !anchor0.parentNode) return;
      var box = anchor0.parentNode;
      var hideFabs = function () { document.querySelectorAll('#asst-fab,#aiF,#aiFab,.ai-fab,.asst-fab').forEach(function (f) { try { f.style.display = 'none'; } catch (e) {} }); };
      if (document.querySelector('[data-fh-assist]')) { hideFabs(); return; }
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'fh-circle fh-assist';
      b.setAttribute('data-fh-assist', '1');
      b.title = 'المساعد الذكي'; b.setAttribute('aria-label', 'المساعد الذكي');
      b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 3l1.6 4.1L16.7 8.7l-4.1 1.6L11 14.4 9.4 10.3 5.3 8.7l4.1-1.6z"/><path d="M17.5 14l.9 2.3 2.3.9-2.3.9-.9 2.3-.9-2.3-2.3-.9 2.3-.9z"/></svg>';
      b.addEventListener('click', function (ev) {
        ev.preventDefault();
        if (window.FHAI && typeof window.FHAI.toggle === 'function') { try { window.FHAI.toggle(); return; } catch (e) {} }
        var t = document.getElementById('asst-fab') || document.querySelector('#aiF,#aiFab,.ai-fab,[data-ai-open]');
        if (t && t !== b) { try { t.click(); } catch (e) {} }
      });
      box.insertBefore(b, anchor0);
      /* الزرار العايم بيتشال بس لما زرار الكورنر يتحط فعلًا — مفيش تطبيق يخسر المساعد */
      hideFabs();
    } catch (e) {}
  }
  /* التطبيقات اللي بترسم الترويسة بعد التحميل (SPA زي الكاشير) — بنحاول كذا مرة بدل محاولة واحدة */
  var _aiTries = 0;
  function assistSoon() { assistBtn(); if (++_aiTries < 40 && !document.querySelector('[data-fh-assist]')) setTimeout(assistSoon, 500); }
  /* القدرة معلنة على وسم السكربت نفسه (data-fh-assistant="0")، وملف shared/app-capabilities.json هو المرجع
     اللي scripts/check-header-order.cjs بيتأكد إن الوسم مطابقه — فأي انحراف بينهم بيفشل الفحص. */
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(assistSoon, 60); }); else setTimeout(assistSoon, 60);

  window.FHUI = { mode: mode, lang: lang, setMode: function (m) { ls.setItem('fh-mode', m); setCk('fh_mode', m); paintMode(); }, branchChip: branchChip, assistBtn: assistBtn, repaint: function () { paintMode(); paintLang(); } };

  // v2.60: عرض عربي لأكواد داخلية بتظهر في الجداول (عرض بس: القيمة المخزّنة ما بتتغيّرش)
  var AR = {
    login: 'تسجيل دخول', login_fail: 'محاولة دخول فاشلة', login_failed: 'محاولة دخول فاشلة', sso_provision: 'تجهيز حساب من الدخول الموحّد',
    sso_sync_branches: 'مزامنة فروع الحساب', setup_password: 'ضبط كلمة السر', setup_first_run: 'إعداد أول تشغيل', receive: 'استلام بضاعة', issue: 'صرف لفرع',
    rejected: 'مرفوض', po_create: 'إنشاء أمر شراء', transfer_request: 'طلب تحويل', user_create: 'إضافة مستخدم', targets_update: 'تحديث الأهداف',
    role_perms_update: 'تحديث صلاحيات دور', password_change: 'تغيير كلمة السر', feedback: 'ملاحظة', export_csv: 'تصدير ملف',
    preparing: 'قيد التحضير', out: 'خرج للتوصيل', delivered: 'تم التسليم', confirmed: 'مؤكد', delivery: 'توصيل', pickup: 'استلام من الفرع', 'delivery,pickup': 'توصيل واستلام',
    fry: 'قلي', grill: 'شوي', oven: 'فرن', lemon_oil: 'ليمون وزيت', special: 'أطباق خاصة'
  };
  var SKIP = /^(SCRIPT|STYLE|TEXTAREA|INPUT|CODE|PRE)$/;
  function arabize(root) {
    if (lang() !== 'ar' || !root || !root.querySelectorAll) return;
    var els = root.nodeType === 1 && !root.children.length ? [root] : root.querySelectorAll('td,th,option,span,b,small,li,div');
    for (var i = 0; i < els.length; i++) {
      var e = els[i];
      if (e.children.length || SKIP.test(e.tagName)) continue;
      var t = (e.textContent || '').trim();
      if (t && AR[t] && e.textContent.trim() === t) e.textContent = AR[t];
    }
  }
  var arTimer = 0;
  function arSoon() { if (arTimer) return; arTimer = setTimeout(function () { arTimer = 0; arabize(document.body); }, 120); }
  if (window.MutationObserver) {
    var start = function () { arabize(document.body); new MutationObserver(arSoon).observe(document.body, { childList: true, subtree: true, characterData: true }); };
    if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  }
  paintMode(); paintLang();
})();
/* ركن الإشعارات المشترك: زر الجرس + قايمة التنبيهات. التطبيق بيبعتلها التنبيهات الحقيقية بتاعته: FHShell.setAlerts([{t:'نص', href:'#اختياري'}]) */
(function () {
  var pop, btn, badge;
  function init() {
    btn = document.getElementById('bellBtn'); pop = document.getElementById('bellPop'); badge = document.getElementById('bellN');
    if (!btn || !pop) return;
    btn.addEventListener('click', function (e) { e.stopPropagation(); pop.classList.toggle('open'); });
    document.addEventListener('click', function (e) { if (!pop.contains(e.target)) pop.classList.remove('open'); });
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  window.FHShell = {
    setAlerts: function (list) {
      if (!pop) init(); if (!pop) return;
      list = list || [];
      if (badge) { badge.hidden = !list.length; badge.textContent = list.length > 9 ? '9+' : String(list.length); }
      pop.innerHTML = '<h4>التنبيهات</h4>' + (list.length ? list.map(function (a) { return a.href ? '<a href="' + esc(a.href) + '">' + esc(a.t) + '</a>' : '<div class="it">' + esc(a.t) + '</div>'; }).join('') : '<div class="it" style="color:var(--hx-mu)">مفيش تنبيهات دلوقتي</div>');
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();

/* فلتر الفرع المشترك: الهب بيكتب الاختيار في كوكي fh_branch (نفس الدومين بين كل البورتات)، والتطبيقات بتقراه وبتطبقه على فلترها الحقيقي.
   الكوكي مجرد اختيار عرض: كل تطبيق لسه بيفرض صلاحيات الفرع من السيرفر. FHBranch.get() => slug أو '' (كل الفروع). */
(function () {
  var NAMES = { b1: 'فرع ١', b2: 'فرع ٢', b3: 'فرع ٤', 'b4': 'فرع ٣' };
  var ORDER = ['b1', 'b2', 'b3', 'b4'];
  function read() { var m = document.cookie.match(/(?:^|;\s*)fh_branch=([^;]*)/); var v = m ? decodeURIComponent(m[1]) : ''; return NAMES[v] ? v : ''; }
  var cur = read();
  function fire() { try { document.dispatchEvent(new CustomEvent('fh-branch', { detail: { branch: cur } })); } catch (e) {} }
  function poll() { var v = read(); if (v !== cur) { cur = v; fire(); } }
  window.FHBranch = {
    names: NAMES, order: ORDER,
    get: function () { return cur; },
    label: function (s) { return s ? (NAMES[s] || s) : 'كل الفروع'; },
    set: function (s) { s = NAMES[s] ? s : ''; document.cookie = 'fh_branch=' + encodeURIComponent(s) + '; path=/; max-age=31536000; SameSite=Lax'; cur = s; fire(); },
    /* allowed: قايمة الفروع المسموحة للمستخدم (فاضية = كل الفروع). بيرجع الفرع الفعلي بعد التقييد. */
    effective: function (allowed) { allowed = (allowed || []).filter(function (b) { return NAMES[b]; }); if (!allowed.length) return cur; if (allowed.length === 1) return allowed[0]; return cur && allowed.indexOf(cur) >= 0 ? cur : ''; },
    onChange: function (fn) { document.addEventListener('fh-branch', function (e) { fn(e.detail.branch); }); }
  };
  /* v2.58: شريحة الفرع في الترويسة — بتتحدّث لوحدها مع فلتر الفرع، وأي تطبيق يقدر يثبّتها بنفسه */
  function paintChip() { try { if (!document.documentElement.hasAttribute('data-brchip')) return; if (window.FHUI && FHUI.branchChip) FHUI.branchChip(cur ? ('فرع ' + FHBranch.label(cur)) : 'كل الفروع'); } catch (e) {} }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(paintChip, 80); }); else setTimeout(paintChip, 80);
  document.addEventListener('fh-branch', function () { setTimeout(paintChip, 40); });
  document.addEventListener('visibilitychange', poll); window.addEventListener('focus', poll); setInterval(poll, 3000);
})();

(function () {
  function ck(n) { var m = document.cookie.match('(?:^|; )' + n + '=([^;]*)'); return m ? decodeURIComponent(m[1]) : null; }
  function bar() {
    if (ck('fh_demo') !== '1') return;
    if (ck('fh_showdemo') === '0') return;
    if (document.getElementById('fh-demo-cards-bar')) return;
    if (document.getElementById('demoBar')) return;
    var d = document.createElement('div'); d.id = 'demoBar';
    d.textContent = 'نسخة تجريبية: الأرقام والأسماء دي للتجربة بس مش بيانات المطعم الحقيقية';
    d.style.cssText = 'background:#F6E7B4;color:#5a4300;text-align:center;font-size:13px;padding:4px 8px;position:relative;z-index:9;visibility:hidden'; /* 2026-12-08 — البانر الأصفر مخفي بطلب ماهروس، والمساحة محفوظة عشان الصفحة متتحركش */
    document.body.insertBefore(d, document.body.firstChild);
  }
  function host() {
    var b = document.body; if (!b) return null;
    for (var i = 0; i < b.children.length; i++) {
      var el = b.children[i], tag = el.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'LINK' || el.id === 'demoBar') continue;
      var p = getComputedStyle(el).position;
      if (p === 'fixed' || p === 'absolute') continue;
      return el;
    }
    return null;
  }
  function keep() {
    if (ck('fh_demo') !== '1') return;
    if (ck('fh_showdemo') === '0') return;
    if (document.getElementById('fh-demo-cards-bar')) return;
    if (document.getElementById('demoBar') || !document.body) return;
    var d = document.createElement('div'); d.id = 'demoBar';
    d.textContent = 'نسخة تجريبية: الأرقام والأسماء دي للتجربة بس مش بيانات المطعم الحقيقية';
    d.style.cssText = 'background:#F6E7B4;color:#5a4300;text-align:center;font-size:13px;padding:6px 8px;margin:0 0 8px;border-radius:10px;visibility:hidden'; /* 2026-12-08 — البانر الأصفر مخفي بطلب ماهروس، والمساحة محفوظة عشان الصفحة متتحركش */
    var h = host();
    if (h && h.parentNode) h.parentNode.insertBefore(d, h); else document.body.insertBefore(d, document.body.firstChild);
    var top = 0;
    [].forEach.call(document.body.querySelectorAll('header,nav,div'), function (el) {
      var cs = getComputedStyle(el);
      if (cs.position !== 'fixed' && cs.position !== 'sticky' && cs.position !== 'absolute') return;
      var r = el.getBoundingClientRect();
      if (r.height > 20 && r.top <= 60 && r.width > window.innerWidth * 0.4 && r.bottom > top && r.bottom < 220) top = r.bottom;
    });
    var br = d.getBoundingClientRect();
    if (top > 0 && br.top < top) d.style.marginTop = Math.round(top - br.top + 6) + 'px';
    var br2 = d.getBoundingClientRect();
    if (top > 0 && br2.top < top) { d.style.position = 'relative'; d.style.top = Math.round(top - br2.top + 6) + 'px'; }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', keep); else keep();
  var n = 0, t = setInterval(function () { keep(); if (++n > 20) clearInterval(t); }, 800);
})();

/* v3.49: سطر «<التطبيق> — <الاسم>» — مكوّن واحد في السبعة، على نفس محور دوائر الترويسة (±1px).
   اسم التطبيق ثابت لكل تطبيق، واسم المستخدم من مصدر واحد (الهب) اللي كل تطبيق بيقراه من /api/me بتاعه. */
(function () {
  var NAMES = { hub: 'هب', cashier: 'كاشير', warehouse: 'المخزن', cost: 'التكاليف', accounts: 'الحسابات', owner: 'المالك', taqum: 'طاقم' };
  var tag = document.querySelector('script[data-fh-app]');
  var app = tag ? String(tag.getAttribute('data-fh-app')) : '';
  var label = NAMES[app] || '';
  if (!label) return;
  try { document.documentElement.setAttribute('data-fh-app', app); } catch (e) {}
  /* v3.55: المرجع بقى أعلى اللوجو (الدايرة الخضرا) — مش الدوائر. التلاتة على سطر واحد: الاسم، اللوجو، الكبسولة. */
  function logoTop() {
    var sels = ['.fh-logo', '.brand-logo', '.lgl', '.w2-brand img', '.hx-brand img', '.hx-side img', 'aside img', 'header img', '.brand img'];
    for (var i = 0; i < sels.length; i++) {
      var e = document.querySelector(sels[i]);
      if (!e) continue;
      var r = e.getBoundingClientRect();
      if (r.height > 24 && r.top < 200) return r.top;
    }
    return null;
  }
  function align(el) {
    for (var k = 0; k < 4; k++) {
      var lt = logoTop(); if (lt == null) return;
      var r = el.getBoundingClientRect(); if (!r.height) return;
      var d = lt - r.top;
      if (Math.abs(d) < 1) return;
      var cur = parseFloat(el.style.top || '33') || 33;
      el.style.top = (cur + d) + 'px';
    }
  }
  function hubTitle(name) {
    var h = document.querySelector('header h1,.top h1,h1');
    if (!h) return;
    var cur = (h.textContent || '').trim();
    var nm = name || ((cur.split('—')[1] || '').trim()) || '';
    if (!nm) return;
    /* v3.63: الشيب بيتحط على #who نفسه — h1 فيه كمان <small id=sub> وممنوع يتمسح */
    var who = document.getElementById('who') || h;
    var want = 'هب — ' + nm;
    if (who.getAttribute('data-fh-chip') !== '1' || (who.textContent || '').trim() !== want) {
      who.innerHTML = chipHtml(nm); who.setAttribute('data-fh-chip', '1'); align(who);
    }
  }
  var ID_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9h16l-1-4.5H5L4 9z"/><path d="M5.5 9v10h13V9"/><path d="M9.5 19v-5h5v5"/></svg>';
  function cleanName(v) { return String(v || '').split('·')[0].split('المركز')[0].trim(); }
  function chipHtml(name) {
    name = cleanName(name);
    return '<span class="fh-id-ic">' + ID_ICON + '</span>' +
      '<b class="fh-id-app">' + label + '</b>' +
      '<i class="fh-id-div"></i>' +
      '<span class="fh-id-user">' + name + '</span>' +
      '<span class="fh-id-arrow">‹</span>';
  }
  function put(name) {
    if (!name) return;
    var ex = document.getElementById('app-user-line') || document.querySelector('.app-user-line');
    if (ex && app !== 'hub') { /* v3.62: الشيب نفسه في السبعة — بنعيد بناء محتواه بدل ما نسيب نص عريان */
      if (ex.getAttribute('data-fh-chip') !== '1') { ex.innerHTML = chipHtml(name); ex.setAttribute('data-fh-chip', '1'); align(ex); }
      /* v3.65: React بيعيد كتابة النص بعد الرسم — بنعيد بناء الشيب لحد ما يثبت */
      var g2 = 0, gt2 = setInterval(function () {
        var e2 = document.getElementById('app-user-line') || document.querySelector('.app-user-line');
        if (e2 && e2.getAttribute('data-fh-chip') !== '1') { e2.innerHTML = chipHtml(name); e2.setAttribute('data-fh-chip', '1'); align(e2); }
        if (++g2 > 25) clearInterval(gt2);
      }, 700);
      return;
    }
    if (app === 'hub') {
      hubTitle(cleanName(name));
      /* v3.69: الهب بيكتب سطر المركز جوه اسم المستخدم — بنقصّه */
      var k = 0, kt = setInterval(function () {
        var u = document.querySelector('#who .fh-id-user');
        if (u && /·|المركز/.test(u.textContent)) u.textContent = cleanName(u.textContent);
        if (++k > 30) clearInterval(kt);
      }, 400);
      return;
    }
    var host = document.querySelector('main,#m,.hx-main,.main,.content') || document.body;
    var el = document.createElement('div');
    el.id = 'app-user-line';
    el.innerHTML = chipHtml(name); el.setAttribute('data-fh-chip', '1');
    /* بره حاوية المحتوى: تطبيقات بتبدّل innerHTML بتاعها مع كل تاب، فالسطر لازم يبقى أخ بره ومش بيتمسح */
    var inside = !!(host.matches && host.matches('.main,.content')); /* أعمدة محتوى جوّا شل فيه سايدبار — السطر بيتحط جواها مش برّاها */
    if (inside) { if (host.firstChild) host.insertBefore(el, host.firstChild); else host.appendChild(el); }
    else if (host.parentNode) host.parentNode.insertBefore(el, host);
    else if (host.firstChild) host.insertBefore(el, host.firstChild); else host.appendChild(el);
    align(el);
    /* v3.64: تطبيقات React بتعيد كتابة النص بعد الرسم — بنعيد بناء الشيب لو اتمسح */
    var guard = 0, gt = setInterval(function () {
      var e = document.getElementById('app-user-line') || document.querySelector('.app-user-line');
      if (e && e.getAttribute('data-fh-chip') !== '1') { e.innerHTML = chipHtml(name); e.setAttribute('data-fh-chip', '1'); align(e); }
      if (++guard > 20) clearInterval(gt);
    }, 800);
    setTimeout(function () { align(el); }, 400);
    setTimeout(function () { align(el); }, 1500);
    setTimeout(function () { align(el); }, 3000);
  }
  function boot() {
    fetch('/api/me', { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (!j || !(j.name || j.hub_name || (j.employee && j.employee.name))) {
        /* تطبيق مالوش /api/me بالمفهوم ده (زي طقم للحسابات اللي مش مربوطة بموظف) */
        return fetch('/api/whoami', { credentials: 'same-origin' }).then(function (r2) { return r2.ok ? r2.json() : null; }).then(function (w) { return w || j; });
      }
      return j;
    }).then(function (j) {
      var n = j && (j.name || j.hub_name || (j.employee && j.employee.name) || (j.user && j.user.name) || (j.me && j.me.name) || '');
      /* ممنوع اسم الدور أو اسم المستخدم كاسم عرض — لازم اسم شخص من الهب */
      if (n && /^(owner|admin|user|cashier|manager|المالك|مالك|مدير|مستخدم)$/i.test(String(n).trim())) n = '';
      /* v3.66: لو /api/me مش متاح في التطبيق، بناخد الاسم اللي التطبيق نفسه كتبه بعد الشرطة */
      /* v3.68: اسم الهب جاي معاه سطر المركز — بناخد الاسم بس */
      if (n) n = String(n).split('·')[0].split('المركز')[0].trim();
      if (!n) { var ee = document.getElementById('app-user-line') || document.querySelector('.app-user-line'); var tt = ee ? (ee.textContent || '') : ''; var pp = tt.split('—'); if (pp.length > 1 && pp[1].trim()) n = pp[1].trim(); }
      if (!n && app === 'hub') hubTitle('');
      put(n || '');
      /* v3.67: بعض التطبيقات (React) بتركّب السطر بعد بوت الأبلكيشن وبتعيد كتابته — بنراقب لمدة 20 ثانية */
      if (app !== 'hub') {
        var tries = 0, iv = setInterval(function () {
          var e3 = document.getElementById('app-user-line') || document.querySelector('.app-user-line');
          if (e3 && e3.getAttribute('data-fh-chip') !== '1') {
            var nn = n;
            if (!nn) { var t3 = (e3.textContent || '').split('—'); if (t3.length > 1) nn = t3[1].trim(); }
            if (nn) { e3.innerHTML = chipHtml(nn); e3.setAttribute('data-fh-chip', '1'); align(e3); }
          }
          if (++tries > 50) clearInterval(iv);
        }, 400);
      }
    }).catch(function () { if (app === 'hub') hubTitle(''); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(boot, 120); }); else setTimeout(boot, 120);
  window.addEventListener('resize', function () { var e = document.getElementById('app-user-line'); if (e) { e.style.marginTop = '0px'; align(e); } });
})();

/* v3.53 / v3.82: شريط البيانات المزروعة — القرار من كروت التطبيق (has_seeded) مش من فلاج */
(function () {
  function paint() {
    try {
      if (document.querySelector('.fh-demo-bar')) return;
      var bar = document.createElement('div');
      bar.className = 'fh-demo-bar';
      var _oldBar = document.getElementById('demoBar'); if (_oldBar) _oldBar.remove();
      bar.id = 'fh-demo-cards-bar';
      bar.textContent = 'الشاشة فيها بيانات مزروعة — مش كل الأرقام حقيقية';
      document.body.insertBefore(bar, document.body.firstChild);
    } catch (e) {}
  }
  function pill() {
    var c = document.querySelectorAll('.demo-pill,#demo-flag,#demoBar,.demo-banner');
    for (var i = 0; i < c.length; i++) {
      var e = c[i];
      if (e.hidden || e.offsetParent === null || getComputedStyle(e).display === 'none') continue;
      return e;
    }
    return null;
  }
  // v3.81: مسارات الكروت والديمو موجودة في الكاشير والهب بس. باقي التطبيقات كانت بتناديها
  // فبتاخد 401/404 في الكونسول على كل صفحة — ضوضاء بتخفي الأخطاء الحقيقية.
  var DEMO_ENDPOINT_APPS = ['cashier', 'hub'];
  function hasDemoEndpoints() { return !FH_APP || DEMO_ENDPOINT_APPS.indexOf(FH_APP) >= 0; }
  async function cardsState() {
    if (!hasDemoEndpoints()) return null;
    try {
      var r = await fetch('/api/cards?days=30' + (localStorage.getItem('fh_showdemo') === '1' ? '&demo=1' : ''), { credentials: 'same-origin' });
      if (!r.ok) return null;
      var j = await r.json();
      if (!j || !j.cards || !j.cards.length) return null;
      return j.cards.some(function (c) { return c.has_seeded === true; });
    } catch (e) { return null; }
  }
  async function endpointState() {
    if (!hasDemoEndpoints()) return null;
    var eps = ['/api/demo', '/api/demo/status', '/api/system/demo-status'];
    for (var i = 0; i < eps.length; i++) {
      try {
        var r = await fetch(eps[i], { credentials: 'same-origin' });
        if (!r.ok) continue;
        var j = await r.json();
        return !!(j && (j.demo === true || j.has_demo === true || j.looks_like_demo === true));
      } catch (e) {}
    }
    return null;
  }
  async function demoBar() {
    try {
      if (document.querySelector('.fh-demo-bar') || window.__fhDemoAsked) return;
      window.__fhDemoAsked = true;
      var src = pill();
      var st = await cardsState();
      if (st === null) st = await endpointState();
      if (st === true) paint();
      if (src) src.style.display = 'none';
    } catch (e) {}
  }
  /* v3.83: بادج «مزروع» على الكارت نفسه — من /api/cards، والكارت اللي رقمه حقيقي مبياخدش علامة */
  async function badges() {
    try {
      var r = await fetch('/api/cards?days=30' + (localStorage.getItem('fh_showdemo') === '1' ? '&demo=1' : ''), { credentials: 'same-origin' });
      if (!r.ok) return;
      var j = await r.json();
      if (!j || !j.cards) return;
      var seeded = j.cards.filter(function (c) { return c.has_seeded === true; });
      var clean = j.cards.filter(function (c) { return c.has_seeded === false; });
      /* v3.84: لازم الاسم *والرقم* يطابقوا كارت الـAPI — الاسم لوحده بيلزق علامة على كارت رقمه من استعلام تاني */
      var firstNum = function (s) {
        s = String(s || '').replace(/[\u0660-\u0669]/g, function (d) { return String(d.charCodeAt(0) - 0x0660); });
        var m = s.match(/\d[\d,]*/);
        return m ? Number(m[0].replace(/,/g, '')) : null;
      };
      var nodes = [].slice.call(document.querySelectorAll('.kpi,.card,.stat,.metric,.tile'));
      nodes.forEach(function (el) {
        if (el.querySelector('.fh-seed-badge')) return;
        var txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
        var hit = seeded.filter(function (c) { return txt.indexOf(c.label) >= 0; })[0];
        if (!hit) return;
        if (clean.some(function (c) { return c.label.length > hit.label.length && txt.indexOf(c.label) >= 0; })) return;
        var vEl = el.querySelector('.h-value,.k-value,.v-value') || el;
        var shown = firstNum(vEl.textContent);
        if (shown === null || Number(hit.value) !== shown) return;
        var b = document.createElement('span');
        b.className = 'fh-seed-badge';
        b.textContent = 'مزروع';
        b.title = 'الرقم ده جاي من بيانات مزروعة (' + (hit.seeded_rows || 0) + ' صف)';
        el.appendChild(b);
      });
    } catch (e) {}
  }
  var nb = 0, tb = setInterval(function () { badges(); if (++nb > 10) clearInterval(tb); }, 900);
  var n = 0, t = setInterval(function () { demoBar(); if (++n > 12 || document.querySelector('.fh-demo-bar')) clearInterval(t); }, 700);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', demoBar); else demoBar();
})();

/* v3.83: شكل بادج «مزروع» */
(function(){var s=document.createElement('style');s.textContent='.fh-seed-badge{display:inline-block;margin-inline-start:6px;padding:1px 7px;border-radius:99px;background:#F6E7B4;color:#5a4300;font-size:11px;font-weight:700;vertical-align:middle;line-height:1.6}';document.head.appendChild(s)})();
